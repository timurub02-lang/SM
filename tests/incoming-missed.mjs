import assert from 'node:assert/strict';
import {openDatabase} from '../server/sqlite.ts';
import {initIncoming,markIncomingMissed,readIncoming,canPlayMissedRecording} from '../lib/incoming.ts';
import {incomingCallHistory,canPlayIncomingCall} from '../lib/incoming-call-history.ts';
import {createPhoneCall} from '../lib/phone-store.ts';
import {initMissedHistory} from '../lib/incoming-missed-history.ts';
import {incomingCounts,incomingIsMissed,isNewIncoming} from '../lib/incoming-status.ts';
const d=openDatabase(':memory:'),now='2026-11-17T10:00:00.000Z',until='2026-11-17T11:00:00.000Z';
try{
 for(const sql of ['CREATE TABLE employees(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE clients(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE orders(id TEXT PRIMARY KEY,client_id TEXT,data TEXT,version INTEGER DEFAULT 1)','CREATE TABLE auth_accounts(employee_id TEXT,enabled INTEGER)','CREATE TABLE events(id TEXT PRIMARY KEY,client_id TEXT,order_id TEXT,at TEXT,data TEXT)'])await d.prepare(sql).run();
 const staff=['admin','operator','department_head','logistic','chief_logistic','redemption','courier','purchasing'].map(role=>({id:role,role,name:'Test '+role,department:'1'}));
 for(const e of staff)await d.prepare('INSERT INTO employees VALUES(?,?)').bind(e.id,JSON.stringify(e)).run();
 await d.prepare("INSERT INTO clients VALUES('c',?)").bind(JSON.stringify({id:'c',owner:'operator'})).run();
 await d.prepare("INSERT INTO orders(id,client_id,data) VALUES('o','c',?)").bind(JSON.stringify({id:'o',clientId:'c',manager:'operator',status:'shipping'})).run();
 await initIncoming(d);
 const beforeOrders=JSON.stringify((await d.prepare('SELECT * FROM orders').all()).results),beforeClients=JSON.stringify((await d.prepare('SELECT * FROM clients').all()).results);
 for(const e of staff.slice(0,6)){
  await d.prepare('INSERT INTO incoming_calls(id,client_id,assignee_id,department_id,at,phone,called_number) VALUES(?,?,?,?,?,?,?)').bind(e.id,'c',e.id,'1',now,'1','2').run();
  assert.equal(await markIncomingMissed(d,e.id,e,staff,now),until);
  assert.equal(await markIncomingMissed(d,e.id,e,staff,'2026-11-17T10:15:00.000Z'),until,'Retry never extends the cooldown');
  const item=(await readIncoming(d,e,staff,[])).find(i=>i.id===e.id);
  assert.deepEqual(item.missedHistory.map(m=>[m.at,m.name]),[[now,e.name]]);assert.equal(item.missedAt,now);assert.equal(item.missedBy,e.id);assert.equal(item.missedName,e.name);assert.equal(item.closedAt,'');assert.equal(item.assigneeId,e.id);
  assert.equal(item.missedCallCount,0,"Postponing the request is not a call");
  assert.equal(incomingIsMissed(item,Date.parse(until)-1),true);assert.equal(incomingIsMissed(item,Date.parse(until)),false);
 }
 assert.equal((await d.prepare('SELECT count(*) n FROM events').first()).n,6,'One audit entry per attempt');
 const e=staff[1],recording='1'.repeat(32),unrelated='2'.repeat(32);
 for(const [id,request] of [[recording,e.id],[unrelated,'other']]){
  await d.prepare("INSERT INTO phone_calls(id,client_id,actor_id,actor_name,caller_number,started_at,status,recording) VALUES(?,'c',?,?,'',?,'completed',0)").bind(id,e.id,e.name,'2026-11-17T10:59:00.000Z').run();
  await d.prepare('INSERT INTO phone_call_incoming VALUES(?,?)').bind(id,request).run();
 }
 await markIncomingMissed(d,e.id,e,staff,until,unrelated);
 assert.equal(await canPlayMissedRecording(d,e,e.id,recording),false);
 await d.prepare('UPDATE phone_calls SET recording=1').run();
 let history=(await readIncoming(d,e,staff,[])).find(i=>i.id===e.id).missedHistory;
 assert.deepEqual(history.map(m=>[m.at,m.recording]),[[until,recording],[now,undefined]]);
 assert.equal(await canPlayMissedRecording(d,e,e.id,recording),true);
 assert.equal(await canPlayMissedRecording(d,e,e.id,unrelated),false);
 assert.equal(await canPlayMissedRecording(d,{...e,id:'foreign'},e.id,recording),false);

 assert.equal((await d.prepare('SELECT count(*) n FROM events').first()).n,7,'New attempt after one hour is recorded');
 for(const denied of [staff[6],staff[7],{...e,id:'foreign'}])await assert.rejects(markIncomingMissed(d,'operator',denied,staff,now),/недоступно/);
 await d.prepare("UPDATE incoming_calls SET closed_at=? WHERE id='operator'").bind(now).run();await assert.rejects(markIncomingMissed(d,'operator',e,staff,now),/закрыто/);
 await d.prepare("UPDATE incoming_calls SET spam=1 WHERE id='admin'").run();await assert.rejects(markIncomingMissed(d,'admin',staff[0],staff,now),/спама/);
 await d.prepare("INSERT INTO incoming_calls(id,assignee_id,department_id,at,phone,called_number) VALUES('unknown','department_head','1',?,'1','2')").bind(now).run();
 await markIncomingMissed(d,'unknown',staff[2],staff,now);
 assert.ok((await readIncoming(d,staff[2],staff,[])).some(i=>i.id==='unknown'&&i.missedUntil===until&&!i.clientId),'Unknown client is kept in its category');
 // The same client can call again after closure. Attempts and recordings belong to each request.
 const tomorrow='2026-11-18T10:00:00.000Z';
 await d.prepare("INSERT INTO incoming_calls(id,client_id,assignee_id,department_id,at,phone,called_number) VALUES('next','c','operator','1',?,'1','2')").bind(tomorrow).run();
 const page=(actor,id,before=Number.MAX_SAFE_INTEGER)=>incomingCallHistory(d,actor,id,before);
 assert.equal(await page({...e,id:'foreign'},'operator'),null);
 assert.deepEqual((await page(e,'operator')).calls.map(c=>c.id),[recording]);
 assert.equal(await canPlayIncomingCall(d,e,'operator',recording),true);
 assert.equal(await canPlayIncomingCall(d,e,'next',recording),false);
 assert.equal(await canPlayIncomingCall(d,staff[0],'operator',unrelated),false);
 assert.equal(await page(e,'unknown'),null);
 assert.equal(await page(staff[2],'admin'),null);
 assert.deepEqual((await page(staff[2],'unknown')).received,[now]);
 assert.equal((await readIncoming(d,e,staff,[])).find(i=>i.id==='next').missedCallCount,0,'A new request for the same client starts at zero');
 const cardCall={id:'4'.repeat(32),clientId:'c',orderId:'o',actor:e,echo:true,historyRequestId:'next'};
 await assert.rejects(createPhoneCall(d,{...cardCall,clientId:'other'}),/другому клиенту/);
 await createPhoneCall(d,cardCall);
 assert.deepEqual((await page(staff[2],'next')).calls.map(c=>c.id),[cardCall.id]);
 assert.equal(await canPlayIncomingCall(d,staff[2],'operator',cardCall.id),false);
 const next=async()=>(await readIncoming(d,e,staff,[])).find(i=>i.id==='next');
 assert.equal((await next()).missedHistory?.length||0,0);
 // A failed call counts even without a manual hold; count both sources only once per call.
 const missedPage=(actor,id,before=Number.MAX_SAFE_INTEGER)=>incomingCallHistory(d,actor,id,before,true);
 await d.prepare("UPDATE phone_calls SET status='failed' WHERE id=?").bind(cardCall.id).run();
 assert.equal((await next()).missedCallCount,1);
 await d.prepare("INSERT INTO phone_call_incoming VALUES(?,'next')").bind(cardCall.id).run();
 const addCall=async(id,status,request='next')=>{
  await d.prepare("INSERT INTO phone_calls(id,actor_id,actor_name,caller_number,started_at,status) VALUES(?,?,?,'',?,?)").bind(id,staff[2].id,staff[2].name,tomorrow,status).run();
  await d.prepare('INSERT INTO phone_call_incoming VALUES(?,?)').bind(id,request).run();
 };
 for(const [index,status] of ['no_answer','cancelled','no_answer','no_answer','completed','preparing','dialing','connected','unknown'].entries())await addCall('attempt'+index,status);
 await addCall('previous','no_answer','operator');
 await addCall('unknown-client','busy','unknown');
 assert.equal((await next()).missedCallCount,10,'All statuses count once per linked call, excluding other requests');
 assert.equal((await next()).missedUntil,'','A failed attempt does not postpone the request');
 assert.equal((await readIncoming(d,staff[2],staff,[])).find(i=>i.id==='unknown').missedCallCount,1);
 assert.equal(await missedPage({...e,id:'foreign'},'next'),null);
 const filtered=await missedPage(e,'next');
 assert.deepEqual(filtered.calls,(await page(e,'next')).calls,'The ND view lists every outgoing attempt');
 assert.deepEqual(filtered.received,[]);
 assert.equal((await page(e,'next')).calls.length,10,'Full history retains all outcomes');
 await d.prepare("UPDATE phone_calls SET status='busy' WHERE id='attempt8'").run();
 assert.equal((await next()).missedCallCount,10);
 await d.prepare("UPDATE phone_calls SET status='completed' WHERE id='attempt8'").run();
 assert.equal((await next()).missedCallCount,10,'A revised result never removes or duplicates an attempt');
 const clientCall='3'.repeat(32);
 await d.prepare("INSERT INTO phone_calls(id,client_id,actor_id,actor_name,caller_number,started_at,status,recording) VALUES(?,'c',?,?,'',?,'completed',1)").bind(clientCall,e.id,e.name,tomorrow).run();
 await markIncomingMissed(d,'next',e,staff,tomorrow,clientCall);
 assert.equal((await next()).missedCallCount,10,'The ND button only starts the hold');
 for(let i=0;i<48;i++)await addCall('page'+i,'busy');
 const first=await missedPage(e,'next'),second=await missedPage(e,'next',first.next);
 assert.equal(first.calls.length,50);
 assert.equal(second.calls.length,8);
 assert.equal(second.next,null);
 assert.equal((await next()).missedCallCount,58,'Counter includes calls outside the first page');
 assert.deepEqual((await next()).missedHistory,[{at:tomorrow,name:e.name,recording:clientCall}]);
 assert.equal(await canPlayMissedRecording(d,e,'next',recording),false);
 // Five connections (including possible voicemail) and six provider errors on a single request.
 await d.prepare("INSERT INTO incoming_calls(id,assignee_id,department_id,at,phone,called_number) VALUES('mixed','department_head','1',?,'3','2')").bind(tomorrow).run();
 for(let i=0;i<11;i++)await addCall('callback'+i,i<5?'completed':'failed','mixed');
 await d.prepare("UPDATE incoming_calls SET closed_at=? WHERE id='mixed'").bind(tomorrow).run();
 const closed=(await readIncoming(d,staff[2],staff,[])).find(i=>i.id==='mixed');
 assert.equal(closed.missedCallCount,11,'Closing retains all eleven attempts');
 assert.equal((await missedPage(staff[2],'mixed')).calls.length,11);
 // Simulate the pre-history schema and recover only uniquely attributable old events.
 await d.prepare('DROP TRIGGER incoming_log_missed').run();
 await d.prepare('DROP TABLE incoming_missed_history').run();
 await initMissedHistory(d);
 await initMissedHistory(d);
 assert.equal((await next()).missedHistory.length,1);
 const early='2026-11-18T10:30:00.000Z';
 await d.prepare("UPDATE incoming_calls SET missed_at=? WHERE id='next'").bind('2026-11-18T12:00:00.000Z').run();
 await d.prepare("INSERT INTO events VALUES('INCOMING-ND-old','c','',?,?)").bind(early,JSON.stringify({actorId:e.id,actor:e.name})).run();
 await d.prepare('DROP TRIGGER incoming_log_missed').run();await initMissedHistory(d);
 assert.deepEqual((await next()).missedHistory.map(m=>m.at),['2026-11-18T12:00:00.000Z',early,tomorrow]);
 const oldUnknown=(await readIncoming(d,staff[2],staff,[])).find(i=>i.id==='unknown');
 assert.equal(oldUnknown.missedHistory.length,1);
 const sample=[...Array.from({length:3},()=>({})),...Array.from({length:4},()=>({missedUntil:until})),{closedAt:now},{spam:true}];
 const arrivals=[{at:now},{at:now,closedAt:until},{at:now,spam:true},{at:now,blocked:true},
  {at:now,missedAt:now,missedUntil:until},{at:now,handoff:{at:until}},
  {at:now,missedAt:until,lastAt:tomorrow},{at:now,handoff:{at:until},lastAt:tomorrow}];
 assert.deepEqual(arrivals.filter(isNewIncoming),[arrivals[0],arrivals[6],arrivals[7]]);
 assert.deepEqual(incomingCounts(sample,Date.parse(now)),{ready:3,missed:4});assert.deepEqual(incomingCounts(sample,Date.parse(until)),{ready:7,missed:0});
 assert.equal(JSON.stringify((await d.prepare('SELECT * FROM orders').all()).results),beforeOrders);assert.equal(JSON.stringify((await d.prepare('SELECT * FROM clients').all()).results),beforeClients);
 console.log('Incoming ND: all six roles, one-hour boundary, 3/4 counters, retry, repeat attempt, permissions, unknown, closed/spam and unchanged clients/orders passed');
}finally{d.close();}
