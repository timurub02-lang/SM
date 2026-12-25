from pathlib import Path
import importlib.util
import sys
import types

# audioop is supplied by the PBX Python 3.12 runtime.
if sys.version_info >= (3, 13):
    sys.modules['audioop'] = types.ModuleType('audioop')
spec = importlib.util.spec_from_file_location('watch', 'scripts/pbx/crm-mask-stop.py')
watch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(watch)
words = [{'word': 'звонок', 'conf': .99}, {'word': 'сегодня', 'conf': .96}]
assert watch.match(words, ['звон']) is None
assert watch.match(words, ['звонок сегодня']) == 'звонок сегодня'
words[0]['conf'] = .4
assert watch.match(words, ['звонок сегодня']) is None
cid = '1' * 32
job = {'rules': {'revision': 'v1'}, 'channel': 'PJSIP/test-00000001'}
commands = []
def cli(command):
    commands.append(command)
    return '  CRM_CALL_ID=' + cid + '\n'
watch.cli = cli
watch.api = lambda payload: {'hangup': False}
watch.report(cid, job, 'фраза')
assert not commands
watch.api = lambda payload: {'hangup': True}
watch.report('2' * 32, job, 'фраза')
assert len(commands) == 1
watch.report(cid, job, 'фраза')
assert commands[-1] == 'channel request hangup ' + job['channel']
dialplan = Path('scripts/pbx/crm-incoming-dialplan.conf').read_text()
assert 'b${CRM_STOP_TRACK})' in dialplan and '(denied),Hangup(21)' in dialplan

import tempfile
with tempfile.TemporaryDirectory() as folder:
    watch.ROOT = Path(folder)
    path = watch.ROOT / (cid + '.live')
    path.write_text(job['channel'])
    watch.api = lambda payload: {'finished': [], 'blocked': payload['ids']}
    commands.clear()
    watch.check_manual()
    assert commands[-1] == 'channel request hangup ' + job['channel']
    assert not path.exists()

import io,json,time
class Speech:
    def __init__(self, early='', final=''):
        self.early, self.final = early, final
    def AcceptWaveform(self, pcm):
        return False
    def PartialResult(self):
        return json.dumps({'partial_result': [{'word': s} for s in self.early.split()]})
    def FinalResult(self):
        return json.dumps({'result': [{'word': s} for s in self.final.split()]})

watch.audioop.ratecv=lambda chunk,*args:(chunk,None)
job['rules'].update(seconds=30,words=['сдэк','курьер','транспортная компания'])
events=[]
watch.api=lambda p: events.append(p) or {'hangup': p['action']=='missingWord'}
def try_required(duration,recognizer,age):
    commands.clear()
    events.clear()
    def status(command):
        commands.append(command)
        return 'CRM_CALL_ID='+cid+' CRM_ANSWERED='+str(int(time.time())-age)
    watch.cli=status
    audio=io.BytesIO(bytes(duration*16000))
    if duration<30:
        now=watch.time.monotonic
        ticks=iter(range(0,10000,5))
        watch.time.monotonic=lambda:next(ticks)
    try:
        phrase,n=watch.required_result(audio,recognizer,job['rules'])
        watch.report_required(cid,job,phrase,n)
    finally:
        if duration<30:watch.time.monotonic=now

try_required(35, Speech('Здравствуйте курьер курьер'),30)
assert len(events)==1 and events[0]['phrase']=='курьер' and events[0]['action']=='foundWord' and not commands
try_required(35, Speech(final='Транспортная компания'),30)
assert events[0]['phrase']=='транспортная компания' and events[0]['elapsedMs']==30000
try_required(18, Speech(),18)
assert not events and not commands
try_required(35, Speech(),20)
assert not events
try_required(35, Speech('курьерский'),30)
assert events[0]['action']=='missingWord' and commands[-1].startswith('channel request hangup')
print('Required words, late match, caller time limit, early end, no partial word: passed')

from concurrent.futures import Future
active, finished = Future(), Future()
finished.set_result(None)
trims = []
watch.malloc_trim = trims.append
running = {'a': active, 'b': finished, 'c': finished}
assert watch.reap_finished(running) == {'a': active}
assert watch.reap_finished({'a': active}) == {'a': active}
assert watch.reap_finished({}) == {}
assert trims == [0]
active.set_result(None)
assert watch.reap_finished({'a': active}) == {}
assert trims == [0, 0]
watch.malloc_trim = None
assert watch.reap_finished(running) == {}
print('Release native memory after completed calls only: passed')
