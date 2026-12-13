#!/usr/bin/env python3
"""Import verified Baza dispatch receipts, without uploading or approving orders.

Run export inside the source VM, import inside the CRM VM, and relay on the
hypervisor. All paths/VM IDs are supplied by the administrator, never credentials.
"""
import argparse
import datetime
import fcntl
import hashlib
import json
import re
import sqlite3
import subprocess
import sys


def normalized(value):
    value = re.sub(r'\D', '', str(value or ''))
    if len(value) == 10:
        value = '7' + value
    if len(value) == 11 and value.startswith('8'):
        value = '7' + value[1:]
    if not re.fullmatch(r'7\d{10}', value):
        raise ValueError('Invalid receipt phone')
    return value


def export_receipt(path, since, completed, destinations=None):
    db = sqlite3.connect('file:' + path + '?mode=ro', uri=True)
    candidates = []
    for (raw,) in db.execute("SELECT value FROM jobs WHERE state IN ('done','verified')"):
        job = json.loads(raw)
        if job.get('kind') != 'export' or job.get('created', '') < since or job['id'] in completed:
            continue
        if destinations is not None and [job.get('rule', {}).get('sheet'), str(job.get('rule', {}).get('project_id'))] not in destinations:
            continue
        receipt = job.get('import_receipt', {})
        accepted = job.get('accepted', [])
        if receipt.get('state') != 'loaded' or receipt.get('id') != job.get('upload_id'):
            continue
        if receipt.get('inserted_count') != len(accepted) or receipt.get('duplicates_count') != 0:
            continue
        phones = [normalized(row['phone']) for row in accepted]
        if len(set(phones)) != len(phones):
            raise ValueError('Duplicate phones in verified receipt')
        candidates.append(dict(source='baza-program', id=job['id'], created=job['created'],
                               date=job['date'], project=str(job['rule']['project_id']),
                               sheet=job['rule']['sheet'], upload_id=str(job['upload_id']),
                               count=len(phones), phones=phones))
    db.close()
    return min(candidates, key=lambda row: (row['created'], row['id'])) if candidates else None


def import_receipt(path, receipt):
    if receipt is None:
        return {'idle': True}
    if receipt.get('source') != 'baza-program' or not re.fullmatch(r'[a-f0-9]{32}', receipt['id']):
        raise ValueError('Invalid receipt source')
    if not re.fullmatch(r'[1-9]\d{0,19}', receipt['project']) or not re.fullmatch(r'[1-9]\d{0,19}', receipt['upload_id']):
        raise ValueError('Invalid provider IDs')
    datetime.date.fromisoformat(receipt['date'])
    datetime.datetime.fromisoformat(receipt['created'])
    phones = [normalized(p) for p in receipt['phones']]
    if len(phones) != receipt['count'] or len(set(phones)) != len(phones):
        raise ValueError('Receipt count mismatch')
    job_id = 'BD-BAZA-' + receipt['id']
    fingerprint = hashlib.sha256(json.dumps(receipt, sort_keys=True).encode()).hexdigest()
    marker = 'baza-dispatch-receipt-' + receipt['id']
    db = sqlite3.connect(path, timeout=30)
    try:
        db.execute('BEGIN IMMEDIATE')
        db.execute('''CREATE TABLE IF NOT EXISTS baza_dispatch_receipts(
            source_job_id TEXT NOT NULL,phone TEXT NOT NULL,base TEXT NOT NULL,
            sheet TEXT NOT NULL,project TEXT NOT NULL,upload_id TEXT NOT NULL,
            verified_at TEXT NOT NULL,PRIMARY KEY(source_job_id,phone))''')
        db.execute('CREATE INDEX IF NOT EXISTS baza_dispatch_receipt_phone ON baza_dispatch_receipts(phone)')
        prior = db.execute('SELECT data FROM settings WHERE id=?', (marker,)).fetchone()
        if prior:
            previous = json.loads(prior[0])
            if previous.get('fingerprint') != fingerprint:
                raise ValueError('Conflicting receipt replay')
            if db.execute('SELECT count(*) FROM baza_dispatch_receipts WHERE source_job_id=?', (receipt['id'],)).fetchone()[0] == len(phones):
                db.rollback()
                return {'id': receipt['id'], 'replayed': True, 'matched': previous['matched']}
        settings = db.execute("SELECT data FROM settings WHERE id='base-settings'").fetchone()
        config = json.loads(settings[0])['config'] if settings else {}
        targets = [(base, sheet['name']) for base in ('M', 'J')
                   for sheet in config.get(base, {}).get('sheets', [])
                   if str(sheet.get('projectId')) == receipt['project']
                   and sheet['name'] == receipt['sheet'] and sheet['name'] not in ('К', 'ЧС', 'ПВ')]
        if len(targets) != 1:
            db.rollback()
            return {'id': receipt['id'], 'skipped': 'Project is not a unique active destination'}
        base, sheet = targets[0]
        # Match the immutable sent phone to the current canonical client index.
        # Ownership, client sheet, orders and their review reasons are untouched.
        matched = []
        matched_phones = set()
        for phone in phones:
            row = db.execute('SELECT c.id,c.data FROM client_phone_index p JOIN clients c ON c.id=p.client_id WHERE p.phone=?', (phone,)).fetchone()
            if row and json.loads(row[1]).get('baseType', 'M') == base:
                matched.append(row[0])
                matched_phones.add(phone)
        ids = sorted(set(matched))
        db.execute('INSERT OR IGNORE INTO base_dispatch_jobs(id,base,sheet,project,distribution_date,created_at,automatic_key) VALUES(?,?,?,?,?,?,NULL)',
                   (job_id, base, sheet, receipt['project'], receipt['date'], receipt['created']))
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        db.executemany("INSERT OR IGNORE INTO base_dispatch_items(job_id,client_id,state,error,updated_at) VALUES(?,?,'sent','',?)",
                       [(job_id, client_id, now) for client_id in ids])
        db.executemany('INSERT OR IGNORE INTO baza_dispatch_receipts VALUES(?,?,?,?,?,?,?)',
                       [(receipt['id'], p, base, sheet, receipt['project'], receipt['upload_id'], now) for p in phones])
        refreshed = 0
        has_transfers = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sk_order_transfers'").fetchone()
        if has_transfers:
            for transfer_id, raw, reason in db.execute("SELECT id,data,reason FROM sk_order_transfers WHERE state='pending'").fetchall():
                data = json.loads(raw)
                if data.get('source') in ('CMCalls', 'CRMCalls') or data.get('dispatchVerified') is not False:
                    continue
                try:
                    number = normalized(data.get('phone'))
                except ValueError:
                    continue
                if number not in set(phones):
                    continue
                data.update(dispatchVerified=True, projectCheckedAt=now,
                            projectMembership=dict(projectId=receipt['project'], leadId=str(data['leadId']), jobId=job_id, checkedAt=now))
                remaining = '; '.join(part for part in reason.split('; ') if part != 'Создан не из Проекта')
                # Resume normal intake checks; never set imported or create an order here.
                db.execute("UPDATE sk_order_transfers SET data=?,reason=? WHERE id=? AND state='pending' AND data=?", (json.dumps(data), remaining, transfer_id, raw))
                refreshed += 1
        audit = dict(source='baza-program', jobId=job_id, sourceJobId=receipt['id'],
                     fingerprint=fingerprint,
                     uploadId=receipt['upload_id'], projectId=receipt['project'], count=len(phones),
                     matched=len(ids), unmatched=len(phones)-len(matched), importedAt=now)
        audit['refreshedTransfers'] = refreshed
        db.execute('INSERT INTO settings(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', (marker, json.dumps(audit)))
        db.commit()
        return {'id': receipt['id'], 'matched': len(ids), 'unmatched': audit['unmatched'], 'refreshedTransfers': refreshed}
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def guest(vm, command, payload=None):
    args = ['qm', 'guest', 'exec', str(vm), '--timeout', '0']
    if payload is not None:
        args += ['--pass-stdin', '1']
    args += ['--', *command]
    result = subprocess.run(args, input=payload, text=True, capture_output=True, timeout=90)
    if result.returncode:
        raise RuntimeError('Guest command failed')
    response = json.loads(result.stdout)
    if not response.get('exited') or response.get('exitcode') != 0 or response.get('out-truncated'):
        raise RuntimeError('Incomplete guest receipt response')
    return json.loads(response.get('out-data', 'null'))


def main():
    p = argparse.ArgumentParser()
    p.add_argument('mode', choices=['export', 'import', 'completed', 'relay'])
    p.add_argument('--db')
    p.add_argument('--since', default='')
    p.add_argument('--source-vm', type=int)
    p.add_argument('--target-vm', type=int)
    p.add_argument('--source-db')
    p.add_argument('--target-db')
    p.add_argument('--guest-script')
    p.add_argument('--lock', default='/run/lock/baza-dispatch-receipts.lock')
    args = p.parse_args()
    if args.mode == 'export':
        request = json.load(sys.stdin)
        result = export_receipt(args.db, args.since, set(request['completed']), request['destinations'])
    elif args.mode == 'import':
        result = import_receipt(args.db, json.load(sys.stdin))
    elif args.mode == 'completed':
        db = sqlite3.connect('file:' + args.db + '?mode=ro', uri=True)
        has_receipts = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='baza_dispatch_receipts'").fetchone()
        completed = [row[0].removeprefix('baza-dispatch-receipt-') for row in db.execute("SELECT s.id FROM settings s WHERE id LIKE 'baza-dispatch-receipt-%' AND json_extract(s.data,'$.count')=(SELECT count(*) FROM baza_dispatch_receipts r WHERE r.source_job_id=json_extract(s.data,'$.sourceJobId'))")] if has_receipts else []
        row = db.execute("SELECT data FROM settings WHERE id='base-settings'").fetchone()
        config = json.loads(row[0])['config'] if row else {}
        destinations = [[s['name'], str(s.get('projectId'))] for base in ('M', 'J') for s in config.get(base, {}).get('sheets', []) if s.get('projectId') and s['name'] not in ('К', 'ЧС', 'ПВ')]
        result = dict(completed=completed, destinations=destinations)
    else:
        with open(args.lock, 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            completed = guest(args.target_vm, ['python3', args.guest_script, 'completed', '--db', args.target_db])
            receipt = guest(args.source_vm, ['python3', args.guest_script, 'export', '--db', args.source_db, '--since', args.since], json.dumps(completed))
            result = guest(args.target_vm, ['python3', args.guest_script, 'import', '--db', args.target_db], json.dumps(receipt)) if receipt else {'idle': True}
    print(json.dumps(result))


if __name__ == '__main__':
    main()
