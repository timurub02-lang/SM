#!/usr/bin/python3
"""Local diagnostics for the isolated CMCalls lab. No listener or calling commands."""
import json
import os
from pathlib import Path
import re
import selectors
import socket
import stat
import subprocess
import sys
import time
import uuid
from datetime import datetime, timezone

IDENTITY = Path('/etc/cmcalls/identity.json')
PRODUCT_UUID = Path('/sys/class/dmi/id/product_uuid')
BOOT_ID = Path('/proc/sys/kernel/random/boot_id')
PRODUCTION_CONFIG = Path('/etc/asterisk/crm-history.json')
COMMANDS = {'version': 'core show version', 'channels': 'core show channels count'}
LIMIT = 8192
TIMEOUT = 5


class DiagnosticError(Exception):
    pass


def read_small(path, limit=1024):
    with path.open('rb') as source:
        value = source.read(limit + 1)
    if len(value) > limit:
        raise DiagnosticError('identity_rejected')
    return value.decode('ascii').strip()


def canonical_uuid(value):
    parsed = str(uuid.UUID(value))
    if parsed != value:
        raise ValueError('uuid')
    return parsed


def identity():
    try:
        info = IDENTITY.lstat()
        if (socket.gethostname() != 'cmcalls-lab' or
                not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or
                info.st_mode & 0o022 or PRODUCTION_CONFIG.exists()):
            raise ValueError('guard')
        marker = json.loads(read_small(IDENTITY))
        if marker.get('role') != 'cmcalls-lab' or marker.get('vmId') != 106:
            raise ValueError('role')
        if canonical_uuid(marker['productUuid']) != canonical_uuid(read_small(PRODUCT_UUID).lower()):
            raise ValueError('machine')
        return canonical_uuid(marker['instanceId']), canonical_uuid(read_small(BOOT_ID))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, UnicodeError):
        raise DiagnosticError('identity_rejected') from None


def command(name):
    if name not in COMMANDS:
        raise DiagnosticError('command_rejected')
    try:
        with subprocess.Popen(['/usr/sbin/asterisk', '-rx', COMMANDS[name]],
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, env={'LANG': 'C', 'LC_ALL': 'C'},
                              close_fds=True) as process:
            try:
                output = bytearray()
                deadline = time.monotonic() + TIMEOUT
                with selectors.DefaultSelector() as selector:
                    selector.register(process.stdout, selectors.EVENT_READ)
                    while True:
                        remaining = deadline - time.monotonic()
                        if remaining <= 0 or not selector.select(remaining):
                            raise DiagnosticError('asterisk_timeout')
                        chunk = os.read(process.stdout.fileno(), min(4096, LIMIT + 1 - len(output)))
                        if not chunk:
                            break
                        output.extend(chunk)
                        if len(output) > LIMIT:
                            raise DiagnosticError('asterisk_output_limit')
                if process.wait(timeout=max(.01, deadline - time.monotonic())) != 0:
                    raise DiagnosticError('asterisk_unavailable')
                return output.decode('ascii').strip()
            finally:
                if process.poll() is None:
                    process.kill()
                    process.wait()
    except subprocess.TimeoutExpired:
        raise DiagnosticError('asterisk_timeout') from None
    except (OSError, UnicodeError):
        raise DiagnosticError('asterisk_unavailable') from None


def health():
    instance_id, boot_id = identity()
    version = re.fullmatch(r'Asterisk ([0-9][A-Za-z0-9.+~_-]{0,79})(?: [^\r\n]*)?', command('version'))
    counts = command('channels')
    channels = re.search(r'^([0-9]{1,7}) active channels?$', counts, re.M)
    calls = re.search(r'^([0-9]{1,7}) active calls?$', counts, re.M)
    if not version or not channels or not calls:
        raise DiagnosticError('asterisk_invalid_response')
    return {'ok': True, 'protocolVersion': 1, 'instanceId': instance_id, 'bootId': boot_id,
            'observedAt': datetime.now(timezone.utc).isoformat(), 'asteriskVersion': version[1],
            'activeChannels': int(channels[1]), 'activeCalls': int(calls[1]),
            'capabilities': {'health': True, 'probe': True, 'dial': False, 'agents': False},
            'dialReady': False, 'readinessReasons': ['diagnostics_only']}


def execute(args):
    if args == ['health']:
        return health()
    if len(args) == 3 and args[0] == 'probe':
        try:
            command_id = canonical_uuid(args[1])
        except (ValueError, TypeError, AttributeError):
            raise DiagnosticError('invalid_arguments') from None
        if not re.fullmatch(r'[A-Za-z0-9_-]{8,128}', args[2]):
            raise DiagnosticError('invalid_arguments')
        return {**health(), 'commandId': command_id, 'nonce': args[2]}
    raise DiagnosticError('invalid_arguments')


def main(args):
    try:
        result = execute(args)
    except DiagnosticError as error:
        result = {'ok': False, 'protocolVersion': 1, 'error': str(error), 'dialReady': False}
    print(json.dumps(result, separators=(',', ':')))
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
