// Run after the Miran standalone build. Uses only a temporary, synthetic database.
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {authSchema} from '../lib/auth-schema.ts';
import {createHmac} from 'node:crypto';
import {hashPassword} from '../lib/auth-crypto.ts';
const dir=mkdtempSync(join(tmpdir(),'crm-auth-')), db=new DatabaseSync(join(dir,'test.sqlite'));
const password='test-password-only-123',pbxKey='fixture-pbx-result-key-not-a-real-secret';
const origin='https://crm.test',port=process.env.AUTH_TEST_PORT||'3109',base=`http://127.0.0.1:${port}`;
let server,logs='';
try{
 db.exec(readFileSync(new URL('../drizzle/0000_cynical_monster_badoon.sql',import.meta.url),'utf8'));
 for(const sql of authSchema)db.exec(sql);
 const hash=await hashPassword(password);
 const staff=[['admin','admin','1'],['one','operator','1'],['two','operator','2'],['debtor','operator','2'],['head','department_head','1'],['head2','department_head','2'],['head0','department_head',''],['logistic','logistic',''],['chief','chief_logistic',''],['redemption','redemption',''],['courier','courier','']].map(([id,role,department])=>({id,login:id,name:'Test '+id,alias:'',skLogin:'',role,department,salary:100,bonus:10,sz:id==='two',version:1}));
 for(const e of staff){db.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(e.id,JSON.stringify(e));db.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(e.id,hash);}
 db.prepare('INSERT INTO settings VALUES(?,?)').run('main',JSON.stringify({retentionDays:30}));
 for(const id of ['one','two']){
  const c={id:'c-'+id,name:'Client '+id,phone:id==='one'?'+79990000001':'+79990000002',city:'',address:'',source:'Test',owner:id,assignedUntil:new Date(Date.now()+86400000).toISOString(),assignmentStartedAt:new Date().toISOString(),createdAt:new Date().toISOString(),version:1};
  db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(c.id,c.phone,JSON.stringify(c));
  const o={id:'o-'+id,clientId:c.id,manager:id,logistic:'',status:'draft',items:[],comment:'',reason:'',contact:'none',due:'',round:0,extra:false,createdAt:c.createdAt,updatedAt:c.createdAt,version:1};
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(o.id,c.id,JSON.stringify(o));
 }
 server=spawn(process.execPath,[resolve('.next/standalone/server.js')],{env:{...process.env,CRM_PHONE_STAFF_ENABLED:'1',CRM_PHONE_RESULT_KEY:pbxKey,CRM_PHONE_RECORDINGS_DIR:join(dir,'recordings'),CRM_PHONE_USER:'pilot-test',CRM_PHONE_PASSWORD:'fixture-secret',CRM_PHONE_TEST_NUMBER:'79990000001',CRM_PHONE_CALLER_ID:'79000000000',CRM_PHONE_EMPLOYEE:'admin',CRM_RUNTIME:'miran',CRM_ORIGIN:origin,CRM_DATABASE_PATH:join(dir,'test.sqlite'),HOSTNAME:'127.0.0.1',PORT:port},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 let ready=false;for(let i=0;i<100;i++){try{await fetch(base+'/login');ready=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}
 assert.ok(ready,'Server failed to start');
 async function call(path,{cookie,body,headers={},method}={}){const r=await fetch(base+path,{method:method||(body?'POST':'GET'),redirect:'manual',headers:{...(cookie?{cookie}:{}),...(body?{'Content-Type':'application/json',Origin:origin}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});const text=await r.text();let data;try{data=JSON.parse(text);}catch{}return {status:r.status,data,headers:r.headers,text};}
 async function login(name,pw=password){return call('/api/auth/login',{body:{login:name,password:pw}});}
 const cookies={};for(const {id} of staff){const r=await login(id);assert.equal(r.status,200,r.text);cookies[id]=r.headers.get('set-cookie').split(';')[0];}



 const sheet='/api/timesheet?period=2026-11-1';
 assert.equal((await call(sheet)).status,401);
 for(const who of ['one','logistic','chief','courier','redemption'])assert.equal((await call(sheet,{cookie:cookies[who]})).status,403);
 const hours={employeeId:'one',revision:'',days:{'2026-10-27':9,'2026-11-09':'ОТ'}};
 const saved=await call(sheet,{cookie:cookies.head,body:hours});assert.equal(saved.status,200,saved.text);
 assert.equal((await call(sheet,{cookie:cookies.head,body:hours})).status,409);
 assert.equal((await call(sheet,{cookie:cookies.head2,body:{...hours,revision:saved.data.row.revision}})).status,403);
 assert.equal((await call(sheet,{cookie:cookies.head,body:{...hours,revision:saved.data.row.revision,days:{'2026-11-10':8}}})).status,400);
 assert.equal((await call(sheet,{cookie:cookies.head,body:{...hours,revision:saved.data.row.revision,days:{'2026-10-27':25}}})).status,400);
 const own=await call(sheet,{cookie:cookies.head});assert.deepEqual(Object.keys(own.data.rows),['one']);assert(own.data.employees.every(e=>e.department==='1'));
 assert.deepEqual((await call(sheet,{cookie:cookies.head2})).data.rows,{});
 assert.equal((await call(sheet,{cookie:cookies.admin})).data.rows.one.days['2026-10-27'],9);
 assert.deepEqual((await call('/api/timesheet?period=2026-11-2',{cookie:cookies.head})).data.rows,{});
 assert.equal((await call(sheet,{cookie:cookies.admin,body:{...hours,revision:saved.data.row.revision,days:{'2026-10-27':0}}})).status,200);
 const period='2026-10-2';
 for(const id of ['head','head2'])db.prepare("UPDATE employees SET data=json_set(data,'$.leaderPremium',json(?)) WHERE id=?").run(JSON.stringify({model:'salary_bonus',fixedPerPeriod:100,links:[]}),id);
 for(const id of ['o-one','o-two'])db.prepare("UPDATE orders SET data=json_set(data,'$.status','redeemed','$.delivery','russian_post','$.paymentReceivedAt','2026-10-25T10:00:00Z','$.paymentReceivedAmount',1000) WHERE id=?").run(id);
 const history={source:'verified.xlsx',sha256:'a'.repeat(64),orders:[{externalId:'already-paid',period:'2026-09-1'}]};
 db.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('premium-paid-history',JSON.stringify(history));
 const initial={revision:'initial',initialPeriod:period,activePeriod:period,historyReconciled:false,periods:{[period]:{status:'open',signatures:{}}}};
 db.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('premium-ledger',JSON.stringify(initial));
 const draft={salary:0,vacation:0,official:0,debt:12.34,penalty:0,extra:0,sz:false,firstHalfBonus:null,revision:'debt'};
 db.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('premium-draft:'+period+':one',JSON.stringify({...draft,debt:0,official:10}));
 db.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('premium-draft:'+period+':debtor',JSON.stringify(draft));
 db.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('premium-draft:2026-11-1:debtor',JSON.stringify({...draft,debt:5}));
 const ledger=()=>JSON.parse(db.prepare("SELECT data FROM settings WHERE id='premium-ledger'").get().data);
 const act=(who,action,revision=ledger().revision)=>call('/api/premium/lifecycle',{cookie:cookies[who],body:{period,revision,action}});
 const stages=async()=>{const r=await call('/api/crm',{cookie:cookies.admin});assert.equal(r.status,200,r.text);return Object.fromEntries(r.data.orders.map(o=>[o.id,o.premiumStage?.status]));};
 // Admin exclusion removes both operator and linked head commission atomically.
 const savedOrder=db.prepare("SELECT data,version FROM orders WHERE id='o-one'").get();
 const savedHeads=['head','head2'].map(id=>({id,...db.prepare('SELECT data,version FROM employees WHERE id=?').get(id)}));
 for(const {id} of savedHeads)db.prepare("UPDATE employees SET data=json_set(data,'$.leaderPremium.links',json(?)) WHERE id=?").run(JSON.stringify([{operatorId:'one',rate:id==='head'?5:3}]),id);
 const exclude=(who,excluded,reason='Client return',version=db.prepare("SELECT version FROM orders WHERE id='o-one'").get().version)=>call('/api/premium/exclusion',{cookie:cookies[who],body:{id:'o-one',version,exclude:excluded,reason}});
 assert.equal((await exclude('one',true)).status,403);
 assert.equal((await exclude('head',true)).status,403);
 assert.equal((await exclude('admin',true,' ')).status,400);
 assert.equal((await exclude('admin',true,'return',-1)).status,409);
 assert.equal((await act('head','sign')).status,200);
 assert.equal((await act('head2','sign')).status,200);
 const snapshot=structuredClone(ledger().periods[period]);
 const fromList=(who,selectedPeriod,orderId='o-one')=>call('/api/premium/exclusion',{cookie:cookies[who],body:{
  id:orderId,version:db.prepare('SELECT version FROM orders WHERE id=?').get(orderId).version,exclude:true,period:selectedPeriod,reason:'Client return'
 }});
 assert.equal((await fromList('head',period)).status,403);
 assert.equal((await fromList('admin','2026-11-1')).status,409);
 assert.deepEqual(ledger().periods[period],snapshot);
 const excluded=await fromList('admin',period);assert.equal(excluded.status,200,excluded.text);
 assert.equal((await fromList('admin',period)).status,409);
 assert.equal(db.prepare("SELECT count(*) n FROM finance_journal WHERE json_extract(data,'$.target')='o-one' AND json_extract(data,'$.note')='Client return'").get().n,1);
 const ep=ledger().periods[period];assert(!ep.orders.some(o=>o.id==='o-one'));assert.equal(ep.excludedOrders.length,1);
 assert.deepEqual(ep.signatures,{});
 for(const id of ['one','head','head2'])assert.equal(ep.rows.find(r=>r.employeeId===id).commission,0);
 assert.equal(JSON.parse(db.prepare("SELECT data FROM orders WHERE id='o-one'").get().data).paymentReceivedAmount,1000);
 assert(db.prepare("SELECT data FROM events WHERE order_id='o-one' AND data LIKE '%Client return%'").get());
 assert.equal((await exclude('admin',true)).status,400);
 assert.equal((await exclude('admin',false,'Mistake')).status,200);
 assert.deepEqual(ledger().periods[period].rows.map(r=>r.payout),snapshot.rows.map(r=>r.payout));
 assert.equal((await act('head','sign')).status,200);assert.equal((await act('head2','sign')).status,200);
 const paidTest=ledger();paidTest.periods[period].status='paid';db.prepare("UPDATE settings SET data=? WHERE id='premium-ledger'").run(JSON.stringify(paidTest));
 assert.equal((await exclude('admin',true)).status,400);
 db.prepare("UPDATE settings SET data=? WHERE id='premium-ledger'").run(JSON.stringify(initial));
 db.prepare("UPDATE orders SET data=?,version=? WHERE id='o-one'").run(savedOrder.data,savedOrder.version);
 for(const h of savedHeads)db.prepare('UPDATE employees SET data=?,version=? WHERE id=?').run(h.data,h.version,h.id);
 for(const id of ['one','two']){
  const future={...JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get('o-'+id).data),id:'future-'+id,paymentReceivedAt:'2026-10-28T10:00:00Z'};
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(future.id,future.clientId,JSON.stringify(future));
 }
 for(const who of ['one','head']){
  const preview=await call('/api/crm',{cookie:cookies[who]});assert.equal(preview.status,200);
  assert.equal(preview.data.premiumNextPeriod,'2026-11-1');
  assert.equal(preview.data.orders.find(o=>o.id==='future-one').premiumNextPeriod,'2026-11-1');
  assert(!preview.data.orders.some(o=>o.id==='future-two'));
  assert(!preview.data.orders.find(o=>o.id==='future-one').premiumStage);
 }
 assert.equal((await stages())['o-one'],'accrued');
 assert.equal((await act('one','freeze')).status,403);
 assert.equal((await act('head','freeze')).status,403);
 assert.equal((await act('admin','freeze')).status,400);
 db.prepare("UPDATE orders SET data=json_set(data,'$.legacyLv',json(?)) WHERE id='o-one'").run(JSON.stringify({orderId:'legacy-one'}));
 assert.equal((await act('head','sign')).status,200);
 for(const who of ['head','admin']){const signed=await call('/api/premium?period='+period,{cookie:cookies[who]});assert.equal(signed.status,200,signed.text);assert(signed.data.lifecycle.signedIds.includes('head'),'Signature visible to '+who);}
 assert.equal((await act('admin','pay')).status,400);
 const blockedEdit=await call('/api/premium?period='+period,{cookie:cookies.admin,body:{employeeId:'one',employeeVersion:1,revision:'',adjustment:{salary:0,vacation:0,official:0,debt:0,penalty:0,extra:0,sz:false,firstHalfBonus:null}}});
 assert.equal(blockedEdit.status,409,blockedEdit.text);
 assert.equal((await act('one','sign')).status,403);
 assert.equal((await act('head','pay')).status,403);
 assert.equal((await act('head','sign','stale')).status,409);
 // A first signature fixes the order list, but only its own department's roster.
 const hire=who=>call('/api/crm',{cookie:cookies[who],body:{action:'saveEmployee',employee:{
  login:'hire-'+who,name:'Hire '+who,alias:'',skLogin:'',role:'operator',salary:20000,bonus:5,sz:true,accessEnabled:true,password
 }}});
 const prior=ledger(),priorPeriod=prior.periods[period];
 const signedHire=await hire('head');
 assert.equal(signedHire.status,200,signedHire.text);
 assert.deepEqual(ledger(),prior,'Hiring in the signed department leaves the ledger intact');
 db.exec("CREATE TRIGGER test_hire_failure BEFORE UPDATE ON settings WHEN OLD.id='premium-ledger' BEGIN SELECT RAISE(ABORT,'Test payroll failure'); END");
 assert.notEqual((await hire('head2')).status,200);
 assert.equal(db.prepare("SELECT count(*) n FROM employees WHERE json_extract(data,'$.login')='hire-head2'").get().n,0);
 db.exec('DROP TRIGGER test_hire_failure');
 const unsignedHire=await hire('head2');
 assert.equal(unsignedHire.status,200,unsignedHire.text);
 const afterHire=ledger(),current=afterHire.periods[period],added=current.rows.at(-1);
 assert.notEqual(afterHire.revision,prior.revision);
 assert.deepEqual({...current,rows:current.rows.slice(0,-1)},priorPeriod);
 assert.deepEqual([added.login,added.department,added.rate,added.input.sz,added.volume,added.salary,added.payout],['hire-head2','2',5,true,0,0,0]);
 assert.equal(db.prepare("SELECT count(*) n FROM finance_journal WHERE area='premium' AND json_extract(data,'$.target') LIKE '%hire-head2%'").get().n,1);
 assert.equal((await act('head2','sign',prior.revision)).status,409,'The head must see the updated roster before signing');
 const hireEdit={employeeId:added.employeeId,employeeVersion:1,revision:'',adjustment:{...added.input,salary:500}};
 const hireSaved=await call('/api/premium?period='+period,{cookie:cookies.head2,body:hireEdit});
 assert.equal(hireSaved.status,200,hireSaved.text);
 assert.equal(hireSaved.data.payroll.find(r=>r.employeeId===added.employeeId).payout,500);
 assert.equal((await call('/api/premium?period='+period,{cookie:cookies.head2,body:{...hireEdit,revision:hireSaved.data.adjustments[added.employeeId].revision,adjustment:added.input}})).status,200);
 const late={...JSON.parse(db.prepare("SELECT data FROM orders WHERE id='o-one'").get().data),id:'late',legacyLv:undefined,paymentReceivedAt:'2026-10-25T12:00:00Z'};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(late.id,late.clientId,JSON.stringify(late));
 assert.equal((await stages()).late,undefined);
 assert.equal((await act('head','sign')).status,200);
 assert.equal((await act('admin','pay')).status,400);

 const editTwo={employeeId:'two',employeeVersion:1,revision:'',adjustment:{...draft,sz:true,debt:0,salary:100}};
 assert.equal((await call('/api/premium?period='+period,{cookie:cookies.head,body:editTwo})).status,403,'Head cannot edit another department');
 const editOther=await call('/api/premium?period='+period,{cookie:cookies.head2,body:editTwo});
 assert.equal(editOther.status,200,editOther.text);
 assert.equal(editOther.data.payroll.find(r=>r.employeeId==='two').payout,200);
 assert.equal(ledger().periods[period].signatures.head.by,'head');
 const resetOther=await call('/api/premium?period='+period,{cookie:cookies.head2,body:{...editTwo,revision:editOther.data.adjustments.two.revision,adjustment:{...editTwo.adjustment,salary:0}}});
 assert.equal(resetOther.status,200,resetOther.text);
 assert.equal((await act('head2','sign')).status,200);
 assert.equal((await act('head','reopen')).status,403);
 const reopenDept=(who,department)=>call('/api/premium/lifecycle',{cookie:cookies[who],body:{period,revision:ledger().revision,action:'reopen',department}});
 assert.equal((await reopenDept('head','2')).status,403);
 assert.equal((await reopenDept('head2','2')).status,200);
 assert.deepEqual(Object.keys(ledger().periods[period].signatures),['head']);
 assert.equal((await act('admin','pay')).status,400);
 assert.equal((await act('head2','sign')).status,200);

 assert.equal((await act('admin','reopen')).status,200);
 assert.equal(ledger().periods[period].status,'frozen');
 assert.deepEqual(ledger().periods[period].signatures,{});
 assert.equal(ledger().periods[period].returns.length,2);
 assert.equal((await act('admin','freeze')).status,400);
 assert.equal((await act('head','sign')).status,200);
 assert.equal((await act('head','sign')).status,200);
 assert.equal((await act('head2','sign')).status,200);
 const delegated=ledger();delegated.periods[period].signatures.head2={at:new Date().toISOString(),by:'admin',note:'Подтверждено по поручению администратора'};
 db.prepare("UPDATE settings SET data=? WHERE id='premium-ledger'").run(JSON.stringify(delegated));
 const approval=await call('/api/premium?period='+period,{cookie:cookies.admin});
 assert.deepEqual(approval.data.lifecycle.administrativeIds,['head2']);
 assert.equal(approval.data.lifecycle.allSigned,true);
 const frozen=JSON.stringify(ledger());
 assert.equal((await call('/api/cash',{cookie:cookies.admin})).status,200);
 db.exec("CREATE TRIGGER test_cash_failure BEFORE INSERT ON cash_operations WHEN NEW.sender='head2' BEGIN SELECT RAISE(ABORT,'Test storage failure'); END");
 assert.equal((await act('admin','pay')).status,400,'Second cash write failure must roll back first debit');
 assert.equal(JSON.stringify(ledger()),frozen);
 assert.equal(db.prepare("SELECT count(*) AS n FROM cash_operations WHERE kind='spend'").get().n,0);
 assert.equal(JSON.parse(db.prepare("SELECT data FROM settings WHERE id='premium-draft:2026-11-1:debtor'").get().data).debt,5,'Failed cash must not carry debt');
 db.exec('DROP TRIGGER test_cash_failure');
 // An existing installation still has this trigger until the cash initializer migrates it.
 db.exec("CREATE TRIGGER cash_no_overdraft BEFORE INSERT ON cash_operations BEGIN SELECT RAISE(ABORT,'Old overdraft guard'); END");
 assert.equal((await act('admin','pay','stale')).status,409);
 assert.equal((await act('admin','pay')).status,200);
 const spends=db.prepare("SELECT sender,amount FROM cash_operations WHERE kind='spend' ORDER BY sender").all();
 assert.deepEqual(spends.map(r=>({...r})),[{sender:'head',amount:20000},{sender:'head2',amount:10000}],'Н includes head/operator, SZ excluded');

 assert.deepEqual(db.prepare('SELECT employee,balance FROM cash_balances ORDER BY employee').all().map(r=>({...r})),[{employee:'head',balance:-20000},{employee:'head2',balance:-10000}]);
 assert.equal(ledger().activePeriod,'2026-11-1');
 assert.equal(ledger().periods[period].rows.filter(r=>r.login==='hire-head2').length,1);
 assert.ok(!ledger().periods[period].rows.some(r=>r.login==='hire-head'));
 const following=await call('/api/premium?period=2026-11-1',{cookie:cookies.admin});
 for(const login of ['hire-head','hire-head2'])assert.equal(following.data.payroll.filter(r=>r.login===login).length,1);
 const result=await stages();assert.equal(result['o-one'],'paid');assert.equal(result['o-two'],'paid');assert.equal(result.late,'accrued');
 assert.equal((await act('admin','pay')).status,400);
 assert.equal(db.prepare("SELECT count(*) AS n FROM cash_operations WHERE kind='spend'").get().n,2,'Retry never debits twice');
 assert.equal((await act('admin','reopen')).status,400,'Paid period cannot reopen');
 assert.equal(JSON.parse(db.prepare("SELECT data FROM settings WHERE id='premium-draft:2026-11-1:debtor'").get().data).debt,17.34,'Exact debt carried once and adds to existing advance');
 for(const who of ['admin','head','one']){
  const stats=await call('/api/premium/statistics?month=2026-10',{cookie:cookies[who]});
  assert.equal(stats.status,who==='one'?403:200);
  if(who==='head')assert(stats.data.rows.every(r=>r.department==='1'));
  if(who==='admin'){assert.equal(stats.data.rows.find(r=>r.id==='head').second,100);assert.equal(stats.data.rows.find(r=>r.id==='one').second,110,'Statistics add official part');}
 }
 for(const who of ['admin','head','one']){
  const response=await fetch(base+'/api/premium/export?period='+period+'&department=2',{headers:{cookie:cookies[who]}});
  assert.equal(response.status,who==='one'?403:200);
  if(who==='one')continue;
  assert(response.headers.get('content-type').includes('spreadsheetml'));
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
  const values=workbook.worksheets.flatMap(sheet=>sheet.getSheetValues()).flat(3);
  assert(values.includes('one'));assert(values.includes('head'));
  assert.equal(values.includes('two'),who==='admin','Workbook must not contain another department');
  assert.equal(workbook.worksheets.length,who==='admin'?5:3);
  const summary=workbook.getWorksheet('Итоги'),total=summary.lastRow;
  assert.equal(total.getCell(2).value,who==='admin'?2:1);
  assert.equal(total.getCell(3).value,who==='admin'?2000:1000);
  assert.equal(total.getCell(4).value,who==='admin'?300:200);
  assert.equal(total.getCell(5).value,who==='admin'?100:0);
 }
 assert.equal((await call('/api/premium/export?period='+period+'&actorId=admin',{cookie:cookies.head})).status,403);
 for(const who of ['admin','head','one','logistic']){
  const r=await call('/api/premium/archive',{cookie:cookies[who]});
  assert.equal(r.status,who==='logistic'?403:200);
  if(who==='logistic')continue;
  assert.deepEqual(r.data.periods.map(p=>p.id),[period],'Paid period automatically enters archive');
  const p=r.data.periods[0];assert.equal(p.count,who==='admin'?2:1);
  const calculation=await call('/api/premium?period='+period,{cookie:cookies[who]});
  assert.equal(calculation.data.periodCounts[period],p.count,'Period selector counts the saved worksheet, using the same role scope as archive');
  if(who!=='admin')assert(p.orders.every(o=>o.employeeId==='one'),'No other operators in scoped archive');
  assert.equal(p.payout,who==='admin'?400:who==='head'?200:100);
 }
 assert.equal((await call('/api/premium/archive?actorId=admin',{cookie:cookies.one})).status,403);
 const operatorState=await call('/api/crm',{cookie:cookies.one});assert.equal(operatorState.status,200,operatorState.text);
 assert(operatorState.data.orders.some(o=>o.id==='o-one'&&o.status==='redeemed'&&o.premiumStage.status==='paid'));
 assert(!operatorState.data.orders.some(o=>o.id==='o-two'));
 const historical=ledger();historical.periods[period].orders.push({externalId:'archive-only',employeeId:'one',login:'one',department:'1',amount:300});
 db.prepare("UPDATE settings SET data=? WHERE id='premium-ledger'").run(JSON.stringify(historical));
 for(const who of ['admin','head','one']){
  const r=await call('/api/premium?period='+period,{cookie:cookies[who]});
  assert.equal(r.data.periodCounts[period],who==='admin'?3:2,'Saved orders missing from CRM still count in the worksheet');
 }
 historical.periods[period].orders.push({externalId:'legacy-paid-only',login:'',department:'',amount:0,amountUnknown:true,historyOnly:true});
 db.prepare("UPDATE settings SET data=? WHERE id='premium-ledger'").run(JSON.stringify(historical));
 const confirmed=await call('/api/premium?period='+period,{cookie:cookies.admin});assert.equal(confirmed.data.periodCounts[period],3);
 const archive=await call('/api/premium/archive',{cookie:cookies.admin});assert.equal(archive.data.periods[0].count,3);assert.equal(archive.data.periods[0].historyOrders[0].externalId,'legacy-paid-only');
 const expense={id:'10000000-0000-4000-8000-000000000001',kind:'spend',amount:10,purpose:'Зарплата',date:'2026-01-01'};
 const expenseRequest={cookie:cookies.head,body:{action:'create',operation:expense}};
 assert.equal((await call('/api/cash',expenseRequest)).status,200);
 assert.equal((await call('/api/cash',expenseRequest)).data.balance,-21000,'Retry must not debit twice');
 const transfer={...expense,id:'10000000-0000-4000-8000-000000000002',kind:'transfer',recipient:'head2',purpose:'Перевод другому сотруднику'};
 assert.equal((await call('/api/cash',{cookie:cookies.head,body:{action:'create',operation:transfer}})).data.balance,-22000);
 assert.equal((await call('/api/cash',{cookie:cookies.head2})).data.balance,-10000,'Unaccepted transfer is not credited');
 assert.equal((await call('/api/cash',{cookie:cookies.head2,body:{action:'accept',id:transfer.id}})).data.balance,-9000);
 // Disabled cash remains excluded from operations and survives an ordinary employee edit.
 db.prepare("UPDATE employees SET data=json_set(data,'$.cashDisabled',json('true')),version=version+1 WHERE id='head2'").run();
 const disabledBefore=db.prepare('SELECT count(*) AS n FROM cash_operations').get().n;
 const disabled=await call('/api/cash',{cookie:cookies.head2});assert.equal(disabled.data.cashDisabled,true);assert.equal(disabled.data.balance,0);
 assert.equal((await call('/api/cash',{cookie:cookies.head2,body:{action:'create',operation:expense}})).status,403);
 assert.equal((await call('/api/cash',{cookie:cookies.head,body:{action:'create',operation:{...transfer,id:'10000000-0000-4000-8000-000000000003'}}})).status,400);
 assert.equal((await call('/api/cash',{cookie:cookies.head2,body:{action:'accept',id:transfer.id}})).status,403);
 assert(!(await call('/api/cash',{cookie:cookies.head})).data.recipients.some(e=>e.id==='head2'));
 const account=(await call('/api/cash?scope=all',{cookie:cookies.admin})).data.accounts.find(e=>e.id==='head2');assert(account.cashDisabled);assert.equal(account.balance,0);
 const employeeRow=db.prepare("SELECT data,version FROM employees WHERE id='head2'").get();
 const employeeEdit=await call('/api/crm',{cookie:cookies.admin,body:{action:'saveEmployee',id:'head2',version:employeeRow.version,employee:{...JSON.parse(employeeRow.data),cashDisabled:false}}});assert.equal(employeeEdit.status,200,employeeEdit.text);
 assert.equal(JSON.parse(db.prepare("SELECT data FROM employees WHERE id='head2'").get().data).cashDisabled,true);
 assert.equal(db.prepare('SELECT count(*) AS n FROM cash_operations').get().n,disabledBefore);
 console.log('Payroll HTTP: roles, signatures, reopen audit, cash rollback, exact debt carry, repeat protection, scoped statistics, official part and order rollover passed. Synthetic data only.');
}catch(error){console.error(logs);throw error;}
finally{if(server){server.kill('SIGTERM');await once(server,'exit');}db.close();rmSync(dir,{recursive:true,force:true});}
