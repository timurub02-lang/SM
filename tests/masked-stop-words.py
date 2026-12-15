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
