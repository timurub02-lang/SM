"""Synthetic local processes only: no Asterisk, network or phone configuration."""
import importlib.util
import io
import json
from contextlib import redirect_stdout
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('diagnostic', Path(__file__).resolve().parents[1] / 'scripts/cmcalls/diagnostic.py')
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)
instance = '00000000-0000-4000-8000-000000000001'
boot = '00000000-0000-4000-8000-000000000002'
product = '00000000-0000-4000-8000-000000000003'

def rejects(code, fn):
    try:
        fn()
    except d.DiagnosticError as error:
        assert str(error) == code, (code, str(error))
    else:
        raise AssertionError('Expected ' + code)

with tempfile.TemporaryDirectory() as temp:
    root = Path(temp)
    d.IDENTITY, d.PRODUCT_UUID, d.BOOT_ID, d.PRODUCTION_CONFIG = [root / name for name in ['identity', 'product', 'boot', 'production']]
    d.PRODUCT_UUID.write_text(product)
    d.BOOT_ID.write_text(boot)
    marker = {'role': 'cmcalls-lab', 'vmId': 106, 'instanceId': instance, 'productUuid': product}
    d.IDENTITY.write_text(json.dumps(marker)); d.IDENTITY.chmod(0o600)
    actual_lstat = d.IDENTITY.lstat
    def root_stat(path):
        value = list(actual_lstat())
        value[4] = 0
        return __import__('os').stat_result(value)
    with patch.object(d.socket, 'gethostname', return_value='cmcalls-lab'), patch.object(Path, 'lstat', root_stat):
        assert d.identity() == (instance, boot)
        with patch.object(d.socket, 'gethostname', return_value='sm-pbx'):
            rejects('identity_rejected', d.identity)
        d.PRODUCTION_CONFIG.write_text('secret must never print')
        rejects('identity_rejected', d.identity)
        d.PRODUCTION_CONFIG.unlink()
        d.PRODUCT_UUID.write_text(boot)
        rejects('identity_rejected', d.identity)
        d.PRODUCT_UUID.write_text(product)
        d.IDENTITY.chmod(0o666)
        rejects('identity_rejected', d.identity)
        d.IDENTITY.chmod(0o600)
        d.IDENTITY.write_text('X' * 1025)
        rejects('identity_rejected', d.identity)

answers = {'version': 'Asterisk 20.6.0~dfsg-2 built by nobody @ private-host', 'channels': '0 active channels\n0 active calls\n297 calls processed'}
with patch.object(d, 'identity', return_value=(instance, boot)), patch.object(d, 'command', side_effect=lambda name: answers[name]):
    h = d.execute(['health']); assert h['activeCalls'] == 0 and h['asteriskVersion'] == '20.6.0~dfsg-2'
    assert not h['dialReady'] and not h['capabilities']['dial'] and 'private-host' not in json.dumps(h)
    assert d.execute(['probe', instance, 'test_nonce'])['nonce'] == 'test_nonce'
    for args in [[], ['originate'], ['probe', 'bad', 'test_nonce'], ['probe', instance, 'bad\nnonce'], ['health', 'extra']]:
        rejects('invalid_arguments', lambda: d.execute(args))
    answers['channels'] = 'unknown (private destination)'
    rejects('asterisk_invalid_response', d.health)

real_popen = subprocess.Popen
spawned = []
def fixture(source):
    def start(args, **kwargs):
        assert args in [['/usr/sbin/asterisk', '-rx', text] for text in d.COMMANDS.values()]
        assert kwargs['stderr'] == subprocess.DEVNULL and kwargs['stdin'] == subprocess.DEVNULL
        child = real_popen([sys.executable, '-c', source], **kwargs)
        spawned.append(child)
        return child
    return start

with patch.object(d.subprocess, 'Popen', fixture("print('fixture')")):
    assert d.command('version') == 'fixture'
    rejects('command_rejected', lambda: d.command('originate'))
with patch.object(d.subprocess, 'Popen', fixture("import sys; print('secret',file=sys.stderr); sys.exit(2)")):
    rejects('asterisk_unavailable', lambda: d.command('channels'))
with patch.object(d.subprocess, 'Popen', fixture("print('x'*20000)")):
    rejects('asterisk_output_limit', lambda: d.command('channels'))
with patch.object(d.subprocess, 'Popen', fixture("import time; time.sleep(10)")), patch.object(d, 'TIMEOUT', .05):
    rejects('asterisk_timeout', lambda: d.command('channels'))
assert all(child.poll() is not None for child in spawned)
with patch.object(d, 'identity', side_effect=d.DiagnosticError('identity_rejected')):
    out = io.StringIO()
    with redirect_stdout(out):
        assert d.main(['health']) == 1
    assert json.loads(out.getvalue()) == {'ok': False, 'protocolVersion': 1, 'error': 'identity_rejected', 'dialReady': False}
print('CMCalls diagnostic guards, sanitized JSON, command allowlist, limits, timeout and cleanup passed.')
