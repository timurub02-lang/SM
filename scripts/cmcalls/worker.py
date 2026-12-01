#!/usr/bin/python3
"""VM106-only pull dispatcher. Customer commands are durable and never redialled."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import secrets
import sqlite3
import subprocess
import time
import urllib.request
import uuid
from diagnostic import identity, health

ROOT = Path('/var/lib/cmcalls')
CONFIG = Path('/etc/cmcalls/worker.json')
ENDPOINT = re.compile(r'cm-[a-f0-9]{24}')


def valid_command(c):
    return (str(uuid.UUID(c['id'])) == c['id'] and c['base'] in ('M', 'J')
            and ENDPOINT.fullmatch(c['endpoint']) and re.fullmatch(r'7\d{10}', c['phone'])
            and time.time() * 1000 <= c['expiresAt'] <= time.time() * 1000 + 15000)


class Worker:
    def __init__(self):
        self.instance, _ = identity()
        self.config = json.loads(CONFIG.read_text())
        if self.config['url'] != 'https://crm.smanalytics.ru/api/cmcalls-worker':
            raise ValueError('CRM address rejected')
        self.db = sqlite3.connect(ROOT / 'worker.sqlite')
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.executescript('CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY,data TEXT,state TEXT); CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,data TEXT); CREATE TABLE IF NOT EXISTS agents(endpoint TEXT PRIMARY KEY,secret TEXT NOT NULL);')
        self.ami = None
        self.buffer = b''
        self.bridge = {}
        self.provisioned = {}
        for (call_id,) in self.db.execute("SELECT id FROM calls WHERE state NOT IN ('ended','failed')").fetchall():
            self.event(call_id, 'unknown', 'worker_restarted')

    def api(self, action, data=None):
        body = json.dumps({'instanceId': self.instance, 'action': action, 'data': data}).encode()
        req = urllib.request.Request(self.config['url'], data=body, headers={
            'Content-Type': 'application/json', 'Authorization': 'Bearer ' + self.config['token']})
        with urllib.request.urlopen(req, timeout=5) as response:
            raw = response.read(262145)
            if len(raw) > 262144:
                raise ValueError('CRM response limit')
            return json.loads(raw)

    def event(self, call_id, kind, reason=''):
        event = {'id': str(uuid.uuid4()), 'callId': call_id, 'type': kind, 'reason': reason}
        with self.db:
            self.db.execute('INSERT INTO outbox VALUES(?,?)', (event['id'], json.dumps(event)))
            self.db.execute('UPDATE calls SET state=? WHERE id=?', (kind, call_id))

    def flush(self):
        for event_id, payload in self.db.execute('SELECT id,data FROM outbox ORDER BY rowid LIMIT 100').fetchall():
            self.api('event', json.loads(payload))
            with self.db:
                self.db.execute('DELETE FROM outbox WHERE id=?', (event_id,))

    def send(self, fields):
        message = ''.join(k + ': ' + str(v) + '\r\n' for k, v in fields) + '\r\n'
        self.ami.sendall(message.encode('ascii'))

    def connect(self):
        self.ami = socket.create_connection(('127.0.0.1', 5038), timeout=3)
        self.ami.settimeout(.2)
        self.buffer = b''
        self.send([('Action', 'Login'), ('Username', 'cmcalls'), ('Secret', self.config['amiSecret']), ('Events', 'on'), ('ActionID', 'login')])
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            for msg in self.messages():
                if msg.get('ActionID') == 'login':
                    if msg.get('Response') != 'Success':
                        raise ValueError('AMI login rejected')
                    return
        raise TimeoutError('AMI login timeout')

    def messages(self):
        try:
            chunk = self.ami.recv(65536)
        except socket.timeout:
            return []
        if not chunk:
            raise ConnectionError('AMI disconnected')
        self.buffer += chunk
        if len(self.buffer) > 1048576:
            raise ValueError('AMI frame limit')
        messages = []
        while b'\r\n\r\n' in self.buffer:
            frame, self.buffer = self.buffer.split(b'\r\n\r\n', 1)
            messages.append(dict(line.split(': ', 1) for line in frame.decode('utf-8', 'replace').split('\r\n') if ': ' in line))
        return messages

    def receive(self):
        for m in self.messages():
            call_id = m.get('Linkedid') or m.get('Uniqueid') or m.get('ActionID')
            if not call_id or not self.db.execute('SELECT 1 FROM calls WHERE id=?', (call_id,)).fetchone():
                continue
            kind = m.get('Event')
            if kind == 'OriginateResponse' and m.get('Response') == 'Failure':
                self.event(call_id, 'failed', 'originate_failed')
            elif kind == 'UserEvent' and m.get('UserEvent') == 'CMCallsAnswered':
                self.event(call_id, 'answered')
            elif kind == 'BridgeEnter':
                channels = self.bridge.setdefault(call_id, set())
                channels.add(m.get('Uniqueid'))
                if len(channels) == 2:
                    self.event(call_id, 'bridged')
            elif kind == 'Hangup' and m.get('Uniqueid') == call_id:
                self.event(call_id, 'ended', m.get('Cause', '')[:50])
            elif m.get('Response') == 'Error':
                self.event(call_id, 'failed', 'originate_rejected')

    def availability(self):
        h = health()
        output = subprocess.run(['/usr/sbin/asterisk', '-rx', 'pjsip show contacts'], capture_output=True, timeout=3, check=True).stdout.decode()
        endpoints = sorted(set(re.findall(r'Contact:\s+(cm-[a-f0-9]{24})/\S+\s+\S+\s+Avail\b', output)))
        trunk = bool(self.config.get('trunkEnabled') is True and re.search(r'Contact:\s+cmcalls-trunk/\S+\s+\S+\s+Avail\b', output))
        return {'provisioned': self.provisioned, 'instanceId': self.instance, 'reachable': True, 'trunkReady': trunk, 'endpoints': endpoints, 'version': h['asteriskVersion']}

    def sync_agents(self, agents):
        blocks = ['; Generated for enabled CMCalls employees only.']
        for a in agents:
            endpoint = a['endpoint']
            if not ENDPOINT.fullmatch(endpoint) or a['base'] not in ('M', 'J'):
                raise ValueError('Invalid operator')
            password = a.get('phonePassword', '')
            if not re.fullmatch(r'[a-f0-9]{64}', password):
                raise ValueError('Invalid browser credential')
            blocks.append(f"[{endpoint}]\ntype=endpoint\ntransport=cmcalls-ws\ncontext=cmcalls-browser\ndisallow=all\nallow=ulaw,alaw\nwebrtc=yes\ndtls_auto_generate_cert=yes\nmedia_use_received_transport=yes\nauth={endpoint}-auth\naors={endpoint}\ndirect_media=no\nrtp_symmetric=yes\nforce_rport=yes\nrewrite_contact=yes\n[{endpoint}-auth]\ntype=auth\nauth_type=userpass\nusername={endpoint}\npassword={password}\n[{endpoint}]\ntype=aor\nmax_contacts=1\nremove_existing=yes\nqualify_frequency=15\n")
        text = '\n'.join(blocks)
        path = Path('/etc/asterisk/cmcalls-agents.conf')
        provisioned = {a['endpoint']: hashlib.sha256(a['phonePassword'].encode()).hexdigest() for a in agents}
        if path.exists() and path.read_text() == text:
            self.provisioned = provisioned
            return
        temporary = path.with_suffix('.tmp')
        temporary.write_text(text)
        os.chmod(temporary, 0o640)
        import grp
        os.chown(temporary, 0, grp.getgrnam('asterisk').gr_gid)
        os.replace(temporary, path)
        subprocess.run(['/usr/sbin/asterisk', '-rx', 'pjsip reload'], capture_output=True, timeout=5, check=True)
        self.provisioned = provisioned

    def originate(self, c):
        if not valid_command(c):
            raise ValueError('Invalid command')
        # Persist before authorization/AMI. A crash or uncertain reply never retries Originate.
        with self.db:
            inserted = self.db.execute("INSERT OR IGNORE INTO calls VALUES(?,?,'received')", (c['id'], json.dumps(c))).rowcount
        if not inserted:
            return
        if not self.api('authorize', c['id'])['authorized']:
            self.event(c['id'], 'failed', 'authorization_expired')
            return
        h = self.availability()
        if not h['trunkReady'] or c['endpoint'] not in h['endpoints'] or not valid_command(c):
            self.event(c['id'], 'failed', 'line_or_operator_unavailable')
            return
        self.event(c['id'], 'dialing')
        self.send([('Action', 'Originate'), ('ActionID', c['id']), ('ChannelId', c['id']),
                   ('Channel', 'PJSIP/' + c['phone'] + '@cmcalls-trunk'),
                   ('Context', 'cmcalls-connected'), ('Exten', c['endpoint']),
                   ('Priority', '1'), ('Timeout', '25000'), ('Async', 'true')])

    def run(self):
        next_poll = 0
        while True:
            try:
                if self.ami is None:
                    self.connect()
                self.receive()
                if time.monotonic() >= next_poll:
                    self.flush()
                    manifest = self.api('heartbeat', self.availability())
                    self.sync_agents(manifest['agents'])
                    public_manifest = {**manifest, 'agents': [{k: v for k, v in a.items() if k != 'phonePassword'} for a in manifest['agents']]}
                    (ROOT / 'projects.json.tmp').write_text(json.dumps(public_manifest, ensure_ascii=False))
                    os.replace(ROOT / 'projects.json.tmp', ROOT / 'projects.json')
                    if manifest['readiness']['ready']:
                        c = self.api('claim')['command']
                        if c:
                            self.originate(c)
                    next_poll = time.monotonic() + 2
            except Exception:
                # No raw errors: HTTP tokens, SIP accounts and customer data stay private.
                print('CMCalls connection unavailable; new calls suspended', flush=True)
                if self.ami:
                    self.ami.close()
                self.ami = None
                for (call_id,) in self.db.execute("SELECT id FROM calls WHERE state NOT IN ('ended','failed','unknown')").fetchall():
                    self.event(call_id, 'unknown', 'connection_lost')
                time.sleep(3)


if __name__ == '__main__':
    os.umask(0o077)
    ROOT.mkdir(mode=0o700, exist_ok=True)
    lock = (ROOT / 'worker.lock').open('w')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    Worker().run()
