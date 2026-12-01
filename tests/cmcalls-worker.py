import importlib.util
import json
from pathlib import Path
import sqlite3
import sys
import time
import unittest
import uuid
sys.path.insert(0,str(Path('scripts/cmcalls').resolve()))
from worker import Worker, valid_command

class WorkerTests(unittest.TestCase):
 def setUp(self):
  self.w=Worker.__new__(Worker);self.w.db=sqlite3.connect(':memory:');self.w.db.executescript('CREATE TABLE calls(id TEXT PRIMARY KEY,data TEXT,state TEXT);CREATE TABLE outbox(id TEXT PRIMARY KEY,data TEXT);');self.sent=[];self.w.send=self.sent.append;self.w.api=lambda action,data=None:{'authorized':True};self.w.availability=lambda:{'trunkReady':True,'endpoints':['cm-'+'a'*24]}
  self.c={'id':str(uuid.uuid4()),'base':'M','endpoint':'cm-'+'a'*24,'phone':'79990000001','expiresAt':int(time.time()*1000)+10000}
 def test_no_repeat(self):
  self.w.originate(self.c);self.w.originate(self.c);self.assertEqual(len(self.sent),1);self.assertIn(('Channel','PJSIP/79990000001@cmcalls-trunk'),self.sent[0])
 def test_uncertain_send_not_repeated(self):
  def fail(fields):raise OSError()
  self.w.send=fail
  with self.assertRaises(OSError):self.w.originate(self.c)
  self.w.send=self.sent.append;self.w.originate(self.c);self.assertEqual(self.sent,[])
 def test_no_trunk(self):
  self.w.availability=lambda:{'trunkReady':False,'endpoints':[self.c['endpoint']]};self.w.originate(self.c);self.assertEqual(self.sent,[])
 def test_pause_fence(self):
  self.w.api=lambda action,data=None:{'authorized':False};self.w.originate(self.c);self.assertEqual(self.sent,[])
 def test_unavailable_operator(self):
  self.w.availability=lambda:{'trunkReady':True,'endpoints':[]};self.w.originate(self.c);self.assertEqual(self.sent,[])
 def test_injection_and_expiry(self):
  for field,value in [('phone','79990000001\r\nAction: Command'),('endpoint','production'),('base','both'),('expiresAt',0)]:
   c={**self.c,field:value};self.assertFalse(valid_command(c))

unittest.main()
