#!/opt/sm-call-analysis/bin/python
"""Read only the caller's bridged receive track. Never pass recognized text to the CLI."""
import audioop
import ctypes
import json
import logging
import re
import runpy
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

replacement = runpy.run_path(str(Path(__file__).with_name('crm-replacement.py')))
ROOT = replacement['STOP_DIR']
api = replacement['api']
# Vosk releases its native buffers, but glibc may retain them in worker arenas.
# The PBX uses glibc. Other runtimes need not expose malloc_trim.
malloc_trim = getattr(ctypes.CDLL(None), 'malloc_trim', None)
if malloc_trim is not None:
    malloc_trim.argtypes = [ctypes.c_size_t]
    malloc_trim.restype = ctypes.c_int


def match(words, phrases):
    # Keep uncertain words as separators so they cannot join unrelated phrases.
    speech = ' ' + ' '.join(
        item['word'].lower().replace('ё', 'е') if item.get('conf', 0) >= .9 else '?'
        for item in words
    ) + ' '
    return next((phrase for phrase in phrases if ' ' + phrase + ' ' in speech), None)


def cli(command):
    return subprocess.run(['/usr/sbin/asterisk', '-rx', command], text=True,
                          capture_output=True, timeout=3, check=True).stdout


def report(call_id, job, phrase):
    payload = {'action': 'stopHit', 'callId': call_id, 'phrase': phrase,
               'revision': job['rules']['revision']}
    send_event(call_id, job, payload)


def send_event(call_id, job, payload):
    for attempt in range(3):
        try:
            result = api(payload)
            break
        except (OSError, ValueError):
            if attempt == 2:
                raise
            time.sleep(.5)
    if result.get('hangup'):
        hangup(call_id, job['channel'])


def hangup(call_id, channel):
    if not re.fullmatch(r'PJSIP/[a-zA-Z0-9_.-]+-[0-9a-fA-F]+', channel):
        return
    # The channel may have closed while CRM committed the block.
    info = cli('core show channel ' + channel)
    if 'CRM_CALL_ID=' + call_id in info.split():
        cli('channel request hangup ' + channel)
    elif 'CRM_CALL_ID=' in info:
        logging.warning('Call identity mismatch for %s', call_id)


def detect(source, recognizer, phrases):
    last_audio = time.monotonic()
    resample = None
    while time.monotonic() - last_audio < 4:
        chunk = source.read(8000)
        if not chunk:
            time.sleep(.15)
            continue
        last_audio = time.monotonic()
        pcm, resample = audioop.ratecv(chunk, 2, 1, 8000, 16000, resample)
        if recognizer.AcceptWaveform(pcm):
            words = json.loads(recognizer.Result()).get('result', [])
        else:
            words = json.loads(recognizer.PartialResult()).get('partial_result', [])
        phrase = match(words, phrases)
        if phrase:
            return phrase
    return match(json.loads(recognizer.FinalResult()).get('result', []), phrases)


def required_result(source, recognizer, rules):
    # MixMonitor b+r supplies only bridged caller audio, 8000 signed 16-bit samples/s.
    # Require the full window before a negative decision, including the last syllable.
    budget = rules['seconds'] * 16000
    consumed = 0
    resample = None
    last_audio = time.monotonic()
    tail = []
    while consumed < budget:
        chunk = source.read(min(4000, budget - consumed))
        if not chunk:
            if time.monotonic() - last_audio >= 4:
                break
            time.sleep(.1)
            continue
        consumed += len(chunk)
        last_audio = time.monotonic()
        pcm, resample = audioop.ratecv(chunk, 2, 1, 8000, 16000, resample)
        complete = recognizer.AcceptWaveform(pcm)
        words = (json.loads(recognizer.Result()).get('result', []) if complete else
                 json.loads(recognizer.PartialResult()).get('partial_result', []))
        # Prefer allowing a possible courier when the configured word is uncertain.
        phrase = required_match(tail + words, rules['words'])
        if phrase:
            return phrase, consumed
        if complete:
            tail = (tail + words)[-50:]
    words = json.loads(recognizer.FinalResult()).get('result', [])
    return required_match(tail + words, rules['words']), consumed


def required_match(words, phrases):
    heard = ' ' + ' '.join(x['word'].lower().replace('ё', 'е') for x in words) + ' '
    return next((phrase for phrase in phrases if ' ' + phrase + ' ' in heard), None)


def report_required(call_id, job, phrase, consumed):
    rules = job['rules']
    payload = {'callId': call_id, 'revision': rules['revision']}
    if phrase:
        payload.update(action='foundWord', phrase=phrase, elapsedMs=consumed // 16)
    else:
        seconds = rules['seconds']
        if consumed < seconds * 16000:
            return
        channel = job['channel']
        if not re.fullmatch(r'PJSIP/[a-zA-Z0-9_.-]+-[0-9a-fA-F]+', channel):
            return
        # A stale job, a dropped call or an unanswered dial must never cause a ban.
        info = cli('core show channel ' + channel).split()
        answered = next((v.split('=')[1] for v in info if v.startswith('CRM_ANSWERED=')), '')
        if ('CRM_CALL_ID=' + call_id not in info or not answered.isdigit() or
                int(answered) <= 0 or time.time() < int(answered) + seconds):
            return
        payload.update(action='missingWord', seconds=seconds, answered=int(answered))
    send_event(call_id, job, payload)


def watch(path, model):
    from vosk import KaldiRecognizer
    try:
        job = json.loads(path.read_text())
        recognizer = KaldiRecognizer(model, 16000)
        recognizer.SetWords(True)
        recognizer.SetPartialWords(True)
        with path.with_suffix('.sln').open('rb') as source:
            if 'seconds' in job['rules']:
                phrase, consumed = required_result(source, recognizer, job['rules'])
                report_required(path.stem, job, phrase, consumed)
                return
            phrase = detect(source, recognizer, job['rules']['words'])
        if phrase:
            report(path.stem, job, phrase)
    except Exception as error:
        logging.warning('Monitor failed for %s: %s', path.stem, type(error).__name__)
    finally:
        path.unlink(missing_ok=True)
        path.with_suffix('.sln').unlink(missing_ok=True)


def check_manual():
    jobs = {}
    for path in ROOT.glob('*.live'):
        if not re.fullmatch('[a-f0-9]{32}', path.stem):
            continue
        if time.time() - path.stat().st_mtime > 1860:
            path.unlink(missing_ok=True)
        else:
            jobs[path.stem] = path
    if not jobs:
        return
    result = api({'action': 'manualCheck', 'ids': list(jobs)[:100]})
    for call_id in result['finished']:
        jobs[call_id].unlink(missing_ok=True)
    for call_id in result['blocked']:
        hangup(call_id, jobs[call_id].read_text())
        jobs[call_id].unlink(missing_ok=True)


def reap_finished(running):
    active = {p: task for p, task in running.items() if not task.done()}
    # A completed future has returned from watch and dropped its recognizer.
    # Trim once per batch, never for individual audio chunks or manual polls.
    if len(active) != len(running) and malloc_trim is not None:
        malloc_trim(0)
    return active


def main():
    from vosk import Model, SetLogLevel
    SetLogLevel(-1)
    model = Model('/opt/sm-call-analysis/models/vosk-model-small-ru-0.22')
    running = {}
    next_check = 0
    check = None
    with ThreadPoolExecutor(max_workers=13) as pool:
        while True:
            (ROOT/'ready').touch()
            if time.monotonic() >= next_check and (check is None or check.done()):
                if check and check.exception():
                    logging.warning('Cannot refresh manual blocks')
                check = pool.submit(check_manual)
                next_check = time.monotonic() + 4
            running = reap_finished(running)
            for path in ROOT.glob('*.json'):
                if path in running or not re.fullmatch('[a-f0-9]{32}', path.stem):
                    continue
                audio = path.with_suffix('.sln')
                try:
                    if audio.exists() and audio.stat().st_size:
                        running[path] = pool.submit(watch, path, model)
                    elif time.time() - path.stat().st_mtime > 90:
                        path.unlink(missing_ok=True)
                        audio.unlink(missing_ok=True)
                except FileNotFoundError:
                    continue
            time.sleep(.25)


if __name__ == '__main__':
    main()
