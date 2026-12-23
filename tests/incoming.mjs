import {moscowWorkDay} from '../lib/head-vacation.ts';
import {readIncomingWorkGate} from '../lib/incoming-work-gate.ts';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/sqlite.ts';
import {initIncoming,readIncoming,seesIncoming,visibleIncoming,canReadIncomingClient,incomingForAction,incomingCloseStatement,activeIncomingOrder,sharedIncomingClientAccess} from '../lib/incoming.ts';
const d=openDatabase(':memory:');
try{
 await d.batch(['CREATE TABLE auth_accounts(employee_id TEXT,enabled INTEGER)','CREATE TABLE clients(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE orders(id TEXT PRIMARY KEY,client_id TEXT,data TEXT,version INTEGER DEFAULT 1)','CREATE TABLE employees(id TEXT PRIMARY KEY,data TEXT)'].map(s=>d.prepare(s)));
 const staff=[{id:'admin',role:'admin'},{id:'head1',role:'department_head',department:'1'},{id:'head2',role:'department_head',department:'2'},{id:'head0',role:'department_head',department:''},{id:'one',role:'operator',department:'1'},{id:'two',role:'operator',department:'2'},{id:'logistic',role:'logistic'},{id:'courier',role:'courier'}];
 for(const e of staff)await d.prepare('INSERT INTO employees VALUES(?,?)').bind(e.id,JSON.stringify(e)).run();
 await d.prepare('INSERT INTO clients VALUES(?,?)').bind('known',JSON.stringify({id:'known',name:'Known'})).run();
 await initIncoming(d);
 const unknown={id:'unknown',client_id:null,assignee_id:null,department_id:''};
 const known={id:'known',client_id:'known',assignee_id:'one',department_id:'1'};
 const unassigned={id:'unassigned',client_id:'known',assignee_id:null,department_id:''};
 for(const r of [unknown,known,unassigned])await d.prepare('INSERT INTO incoming_calls(id,client_id,assignee_id,department_id,at,phone,called_number) VALUES(?,?,?,?,?,?,?)').bind(r.id,r.client_id,r.assignee_id,r.department_id,'2026-10-13T10:00:00Z','+79990000001','+79990000002').run();
 for(const e of staff){
  const items=await readIncoming(d,e,staff,[]);
  for(const item of items){
   const hidden=['operator','department_head'].includes(e.role);
   assert.equal(item.phone,hidden?'':'+79990000001',e.id+' caller phone privacy');
   assert.equal(item.calledNumber,hidden?'':'+79990000002',e.id+' receiving phone privacy');
  }
  assert.equal(items.some(i=>i.id==='unknown'),['admin','department_head'].includes(e.role),e.id+' unknown caller visibility');
  for(const r of [unknown,known,unassigned])assert.equal(items.some(i=>i.id===r.id),seesIncoming(r,e,staff),e.id+' read/action consistency');
 }
 await assert.rejects(incomingForAction(d,'unknown',staff[4],staff),/недоступно/);
 await incomingForAction(d,'unknown',staff[2],staff);
 const first=await incomingCloseStatement(d,'unknown','head2','2026-10-13T11:00:00Z','Связались, вопрос решён',null).run();
 const second=await incomingCloseStatement(d,'unknown','head1','2026-10-13T11:01:00Z','Другой ответ',null).run();
 assert.equal(first.meta.changes,1);assert.equal(second.meta.changes,0,'Concurrent close must not overwrite first result');
 for(const e of staff.filter(e=>['admin','department_head'].includes(e.role))){
  const row=(await readIncoming(d,e,staff,[])).find(i=>i.id==='unknown');assert.ok(row.closedAt,'Closed for everyone');assert.equal(row.reason,'Связались, вопрос решён');
  await assert.rejects(incomingForAction(d,'unknown',e,staff),/уже закрыто/);
 }
 const buyer={id:'buyer',role:'redemption',name:'Buyer',alias:'North'},otherBuyer={id:'other-buyer',role:'redemption'};
 for(const e of [buyer,otherBuyer])await d.prepare('INSERT INTO employees VALUES(?,?)').bind(e.id,JSON.stringify(e)).run();
 const buyerStaff=[...staff,buyer,otherBuyer];
 for(const [id,client,shared] of [['buyer-known','known',0],['buyer-shared','known',1],['buyer-unknown',null,0]]){
  await d.prepare('INSERT INTO incoming_calls(id,client_id,assignee_id,department_id,at,phone,called_number,shared_queue) VALUES(?,?,?,?,?,?,?,?)').bind(id,client,buyer.id,'1','2026-11-16T10:00:00Z','+79990000003','+79990000004',shared).run();
  const row={client_id:client,assignee_id:buyer.id,department_id:'1',shared_queue:shared};
  for(const e of buyerStaff){
   const expected=e.role==='admin'||e.role==='redemption';
   assert.equal(seesIncoming(row,e,buyerStaff),expected,e.id+' buyer pure access');
   for(const scoped of [false,true])assert.equal((await readIncoming(d,e,buyerStaff,[],scoped)).some(i=>i.id===id),expected,e.id+' buyer SQL scope');
   if(expected)await incomingForAction(d,id,e,buyerStaff);
   else await assert.rejects(incomingForAction(d,id,e,buyerStaff),/недоступно/);
  }
  await assert.rejects(incomingForAction(d,id,staff[1],[]),/недоступно/,'Direct client-card checks with no staff list still deny heads');
 }
 assert.equal(activeIncomingOrder({status:'draft'}),true);assert.equal(activeIncomingOrder({status:'redeemed'}),false);
 const chief={id:'chief',role:'chief_logistic'},logistic2={id:'logistic2',role:'logistic'};
 for(const e of [chief,logistic2])await d.prepare('INSERT INTO employees VALUES(?,?)').bind(e.id,JSON.stringify(e)).run();
 const logisticsStaff=[...buyerStaff,chief,logistic2];
 for(const assignee of ['logistic','chief']){
  const id='team-'+assignee;
  await d.prepare('INSERT INTO incoming_calls(id,client_id,assignee_id,department_id,at,phone,called_number) VALUES(?,?,?,?,?,?,?)').bind(id,'known',assignee,'','2026-11-16T10:00:00Z','1','2').run();
  for(const e of logisticsStaff){
   const expected=['admin','logistic','chief_logistic'].includes(e.role);
   assert.equal(seesIncoming({client_id:'known',assignee_id:assignee,department_id:''},e,logisticsStaff),expected,e.id+' logistics team pure scope');
   for(const scoped of [false,true])assert.equal((await readIncoming(d,e,logisticsStaff,[],scoped)).some(i=>i.id===id),expected,e.id+' logistics SQL scope');
   if(expected)await incomingForAction(d,id,e,[]);
   else await assert.rejects(incomingForAction(d,id,e,[]),/недоступно/);
  }
 }
 assert.equal((await readIncoming(d,otherBuyer,[],[])).find(i=>i.id==='buyer-known').assigneeAlias,'North');
 assert.equal((await readIncoming(d,otherBuyer,[],[])).find(i=>i.id==='buyer-known').assigneeName,'Buyer','Assignee name survives a scoped staff list');
 assert.equal(await sharedIncomingClientAccess(d,staff[1],'known'),false,'Buyer queue cannot grant shared client-card access to heads');
 const orders=[{id:'a-own',clientId:'known',manager:'one',status:'draft'},{id:'z-foreign',clientId:'known',manager:'two',status:'confirm'},{id:'m-own',clientId:'known',manager:'one',status:'shipping'},{id:'closed',clientId:'known',manager:'one',status:'redeemed'},{id:'unrelated',clientId:'elsewhere',manager:'one',status:'draft'}];
 const namedStaff=staff.map(e=>({...e,name:'Name '+e.id}));
 for(const order of orders)await d.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').bind(order.id,order.clientId,JSON.stringify(order)).run();
 const full=await readIncoming(d,namedStaff[4],namedStaff,orders),scoped=await readIncoming(d,namedStaff[4],namedStaff,[],true);
 assert.deepEqual(full.find(i=>i.id==='known').orderIds,['a-own','m-own'],'global order input order is retained');
 assert.deepEqual(scoped.find(i=>i.id==='known').orderIds,['m-own','a-own'],'scoped SQL order is retained');
 assert.equal(full.find(i=>i.id==='known').phone,'');assert.equal(full.find(i=>i.id==='known').assigneeName,'Name one');
 const hidden=(await readIncoming(d,namedStaff[4],namedStaff,[orders[1]])).find(i=>i.id==='known');
 assert.equal(hidden.hasActiveOrder,true,'a hidden active order still prevents treating the incoming client as idle');assert.deepEqual(hidden.orderIds,[],'hidden order identifiers remain private');
 const firstRead=await readIncoming(d,namedStaff[0],namedStaff,orders);firstRead.find(i=>i.id==='known').orderIds.push('mutated');
 assert.ok(!(await readIncoming(d,namedStaff[0],namedStaff,orders)).find(i=>i.id==='known').orderIds.includes('mutated'),'each response owns its order ID array');
 let statusReads=0;await readIncoming(d,namedStaff[0],namedStaff,orders.map(order=>({...order,get status(){statusReads++;return order.status;}})));
 assert.equal(statusReads,4,'active status is evaluated once per relevant order, not once per incoming row');
 // The vacation toggle grants work in both departments, even for calls without a staff snapshot.
 const head=staff[1],substitute=staff[2],day=moscowWorkDay();
 const vacation={department:head.department,substitute:substitute.id,substituteDepartment:substitute.department,from:day,until:day,enabled:true};
 const saveVacation=async changes=>d.prepare('UPDATE employees SET data=? WHERE id=?')
  .bind(JSON.stringify({...head,vacation:{...vacation,...changes}}),head.id).run();
 const coveringStaff=staff.map(e=>e===head?{...head,vacation}:e);
 for(const [id,assignee,department] of [['own','two','2'],['by-operator','one',''],['unrelated',null,'3'],['by-department',null,'1']]){
  await d.prepare("INSERT INTO incoming_calls(id,client_id,assignee_id,department_id,at,phone,called_number) VALUES(?,'known',?,?,'2026-10-13T10:00:00Z','','')").bind(id,assignee,department).run();
 }
 await saveVacation({});
 assert.equal(seesIncoming(known,substitute,coveringStaff),true);
 for(const scoped of [false,true]){
  const inbox=await readIncoming(d,substitute,coveringStaff,orders,scoped);
  for(const id of ['own','known','by-operator','by-department']){
   const item=inbox.find(r=>r.id===id);
   assert.ok(item,id);assert.equal(item.phone,'');assert.equal(item.calledNumber,'');
   await incomingForAction(d,id,substitute,[]);
   assert.ok(await visibleIncoming(d,substitute,id));
  }
  assert.ok(!inbox.some(i=>i.id==='unrelated'||i.id.startsWith('buyer-')));
 }
 assert.ok(await canReadIncomingClient(d,substitute,'known','known'));
 await assert.rejects(incomingForAction(d,'unrelated',substitute,[]),/недоступно/);
 await assert.rejects(incomingForAction(d,'buyer-known',substitute,[]),/недоступно/);
 await assert.rejects(incomingForAction(d,'own',head,[]),/недоступно/);
 await assert.rejects(incomingForAction(d,'known',staff[5],[]),/недоступно/);
 const midnight=Date.parse(day+'T00:00:00+03:00');
 const gateFlag=process.env.NEXT_PUBLIC_CRM_INCOMING_WORK_GATE;
 try{
  process.env.NEXT_PUBLIC_CRM_INCOMING_WORK_GATE='1';
  for(const [time,enabled] of [[midnight-1,false],[midnight,true],[midnight+86400000-1,true],[midnight+86400000,false]]){
   const gate=await readIncomingWorkGate(d,substitute,time);
   assert.equal(gate.incomingIds.includes('known'),enabled);
   assert.ok(gate.incomingIds.includes('own')&&!gate.incomingIds.includes('unrelated'));
  }
 }finally{
  if(gateFlag===undefined)delete process.env.NEXT_PUBLIC_CRM_INCOMING_WORK_GATE;
  else process.env.NEXT_PUBLIC_CRM_INCOMING_WORK_GATE=gateFlag;
 }
 for(const change of [{enabled:false},{from:'2999-01-01'},{until:'2000-01-01'},{substitute:'other'},{department:'3'},{substituteDepartment:'3'}]){
  await saveVacation(change);
  const items=await readIncoming(d,substitute,coveringStaff,[],true);
  assert.ok(items.some(i=>i.id==='own')&&!items.some(i=>i.id==='known'));
  await assert.rejects(incomingForAction(d,'known',substitute,coveringStaff),/недоступно/);
  assert.equal(await visibleIncoming(d,substitute,'known'),null);
  assert.equal(await canReadIncomingClient(d,substitute,'known','known'),false);
 }
 console.log('Incoming: unknown callers visible to all heads, including no department; known clients scoped; read/action parity; shared atomic closure passed.');
}finally{d.close();}
