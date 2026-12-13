import importlib.util
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('bridge', Path(__file__).parents[1] / 'scripts/baza-dispatch-receipts.py')
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


class Receipts(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = str(Path(self.tmp.name) / 'crm.sqlite')
        self.db = sqlite3.connect(self.path)
        self.db.executescript('''
            CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT);
            CREATE TABLE clients(id TEXT PRIMARY KEY,data TEXT);
            CREATE TABLE client_phone_index(phone TEXT PRIMARY KEY,client_id TEXT);
            CREATE TABLE base_dispatch_jobs(id TEXT PRIMARY KEY,base TEXT,sheet TEXT,project TEXT,distribution_date TEXT,created_at TEXT,automatic_key TEXT);
            CREATE TABLE base_dispatch_items(job_id TEXT,client_id TEXT,state TEXT,error TEXT,updated_at TEXT,PRIMARY KEY(job_id,client_id));
            CREATE TABLE sk_order_transfers(id TEXT PRIMARY KEY,state TEXT,data TEXT,reason TEXT);
        ''')
        self.db.execute('INSERT INTO settings VALUES(?,?)', ('base-settings', json.dumps({'config': {'J': {'sheets': [{'name': 'Ж3', 'projectId': '123'}]}}})))
        self.db.execute('INSERT INTO clients VALUES(?,?)', ('client', json.dumps({'baseType': 'J', 'owner': 'operator', 'sheet': 'К'})))
        self.db.execute('INSERT INTO client_phone_index VALUES(?,?)', ('70000000000', 'client'))
        self.db.commit()
        self.receipt = dict(source='baza-program', id='a'*32, created='2026-12-10T21:05:00+03:00', date='2026-12-10', project='123', sheet='Ж3', upload_id='456', count=2, phones=['+70000000000', '+71111111111'])

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_import_idempotent_and_preserves_client(self):
        before = self.db.execute('SELECT data FROM clients').fetchone()
        result = bridge.import_receipt(self.path, self.receipt)
        self.assertEqual((result['matched'], result['unmatched']), (1, 1))
        self.assertEqual(self.db.execute('SELECT state FROM base_dispatch_items').fetchall(), [('sent',)])
        self.assertEqual(self.db.execute('SELECT count(*) FROM baza_dispatch_receipts').fetchone()[0], 2)
        self.assertEqual(self.db.execute('SELECT data FROM clients').fetchone(), before)
        self.assertTrue(bridge.import_receipt(self.path, self.receipt)['replayed'])
        self.assertEqual(self.db.execute('SELECT count(*) FROM base_dispatch_items').fetchone()[0], 1)

    def test_existing_receipt_backfills_unmatched_phone_evidence(self):
        bridge.import_receipt(self.path, self.receipt)
        self.db.execute('DROP TABLE baza_dispatch_receipts')
        self.db.commit()
        bridge.import_receipt(self.path, self.receipt)
        self.assertEqual(self.db.execute('SELECT count(*) FROM baza_dispatch_receipts').fetchone()[0], 2)
        self.assertEqual(self.db.execute('SELECT count(*) FROM base_dispatch_items').fetchone()[0], 1)

    def test_conflicting_replay(self):
        bridge.import_receipt(self.path, self.receipt)
        changed = {**self.receipt, 'phones': ['+70000000000', '+72222222222']}
        with self.assertRaises(ValueError): bridge.import_receipt(self.path, changed)

    def test_pending_refresh_keeps_other_reviews_and_decisions(self):
        data = json.dumps({'phone': '+70000000000', 'leadId': '999', 'dispatchVerified': False})
        for id, state, reason in [('a', 'pending', 'Создан не из Проекта'), ('b', 'pending', 'Есть действующие заказы; Создан не из Проекта'), ('c', 'rejected', 'Создан не из Проекта')]:
            self.db.execute('INSERT INTO sk_order_transfers VALUES(?,?,?,?)', (id, state, data, reason))
        self.db.commit()
        result = bridge.import_receipt(self.path, self.receipt)
        self.assertEqual(result['refreshedTransfers'], 2)
        rows = self.db.execute('SELECT state,data,reason FROM sk_order_transfers ORDER BY id').fetchall()
        self.assertEqual(rows[0][0], 'pending')
        self.assertTrue(json.loads(rows[0][1])['dispatchVerified'])
        self.assertEqual(rows[0][2], '')
        self.assertEqual(rows[1][2], 'Есть действующие заказы')
        self.assertEqual(rows[2][1], data)

    def test_wrong_project_does_not_import(self):
        result = bridge.import_receipt(self.path, {**self.receipt, 'project': '999'})
        self.assertIn('skipped', result)
        self.assertEqual(self.db.execute('SELECT count(*) FROM base_dispatch_jobs').fetchone()[0], 0)

    def test_duplicate_and_invalid_counts(self):
        for change in [{'count': 1}, {'phones': ['+70000000000', '+70000000000']}]:
            with self.assertRaises(ValueError): bridge.import_receipt(self.path, {**self.receipt, **change})

    def test_only_confirmed_export_jobs(self):
        path = str(Path(self.tmp.name) / 'source.sqlite')
        db = sqlite3.connect(path)
        db.execute('CREATE TABLE jobs(state TEXT,value TEXT)')
        job = dict(id='b'*32, kind='export', created=self.receipt['created'], date=self.receipt['date'],
                   rule={'sheet': 'Ж3', 'project_id': 123}, upload_id=456,
                   import_receipt={'id': 456, 'state': 'loaded', 'inserted_count': 1, 'duplicates_count': 0},
                   accepted=[{'phone': '+70000000000'}])
        db.execute('INSERT INTO jobs VALUES(?,?)', ('submitted', json.dumps(job)))
        db.commit()
        self.assertIsNone(bridge.export_receipt(path, '', set()))
        db.execute("UPDATE jobs SET state='done'")
        db.commit()
        self.assertEqual(bridge.export_receipt(path, '', set())['count'], 1)
        self.assertIsNone(bridge.export_receipt(path, '', set(), [['Ж3', '999']]))
        self.assertEqual(bridge.export_receipt(path, '', set(), [['Ж3', '123']])['count'], 1)
        self.assertIsNone(bridge.export_receipt(path, '', {job['id']}))
        job['import_receipt']['inserted_count'] = 2
        db.execute('UPDATE jobs SET value=?', (json.dumps(job),))
        db.commit()
        self.assertIsNone(bridge.export_receipt(path, '', set()))
        db.close()


if __name__ == '__main__': unittest.main()
