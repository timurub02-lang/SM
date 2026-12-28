import {officialPdfFixture} from './fixtures/official-pdf.mjs';
import {checkedHandoff} from './confirmation-review-fixture.mjs';
import {setRedemptionClock} from './fixtures/redemption-clock.mjs';
import {internalDeadline,internalElapsed,addWeekdayMilliseconds} from '../lib/internal-timers.ts';
// Run after the Miran standalone build. Uses only a temporary, synthetic database.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync,renameSync,writeFileSync,existsSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {courierBalance} from '../lib/courier.ts';
import {moscowDate} from '../lib/base-distribution.ts';
import {authSchema} from '../lib/auth-schema.ts';
import {orderMutationActions,mergeOrderEntityPatch} from '../lib/order-entity-patch.ts';
import {cashSpendPurposes} from '../lib/cash.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
import {mergeOrderSavePatch} from '../lib/order-save-patch.ts';
const dir=mkdtempSync(join(tmpdir(),'crm-auth-')), db=new DatabaseSync(join(dir,'test.sqlite'));
const password='test-password-only-123',changed='changed-password-only-456';
const origin='https://crm.test',port=process.env.AUTH_TEST_PORT||'3097',base=`http://127.0.0.1:${port}`;
let server,logs='';
try{
 db.exec(readFileSync(new URL('../drizzle/0000_cynical_monster_badoon.sql',import.meta.url),'utf8'));
 for(const sql of authSchema)db.exec(sql);
 const hash=await hashPassword(password);
 const staff=[['admin','admin','1'],['one','operator','1'],['two','operator','2'],['head','department_head','1']].map(([id,role,department])=>({id,login:id,name:'Test '+id,alias:'',skLogin:'',role,department,salary:100,bonus:1,version:1}));
 for(const e of staff){db.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(e.id,JSON.stringify(e));db.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(e.id,hash);}
 db.prepare('INSERT INTO settings VALUES(?,?)').run('main',JSON.stringify({retentionDays:30}));
 for(const id of ['one','two']){
  const c={id:'c-'+id,name:'Client '+id,phone:id==='one'?'+79990000001':'+79990000002',linkedPhones:[id==='one'?'+79990000101':'+79990000102'],importFields:{Phone:id==='one'?'+79990000001':'+79990000002'},city:'',address:'',source:'Test',owner:id,assignedUntil:new Date(Date.now()+86400000).toISOString(),assignmentStartedAt:new Date().toISOString(),createdAt:new Date().toISOString(),version:1};
  db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(c.id,c.phone,JSON.stringify(c));
  const o={id:'o-'+id,clientId:c.id,manager:id,logistic:'',status:'draft',items:[],comment:'',reason:'',contact:'none',due:'',round:0,extra:false,createdAt:c.createdAt,updatedAt:c.createdAt,version:1};
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(o.id,c.id,JSON.stringify(o));
 }
 server=spawn(process.execPath,['--import',resolve('tests/fixtures/redemption-clock.mjs'),resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_ORIGIN:origin,CRM_ADDITIONAL_ORIGINS:' https://crm-alias.test, ',CRM_DATABASE_PATH:join(dir,'test.sqlite'),HOSTNAME:'127.0.0.1',PORT:port},stdio:['ignore','pipe','pipe','ipc']});
 server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 let ready=false;for(let i=0;i<100;i++){try{await fetch(base+'/login');ready=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}
 assert.ok(ready,'Server failed to start');
 async function call(path,{cookie,body,headers={},method}={}){
  const bounded=process.env.CRM_TEST_ENTITY_PATCH==='1'&&path==='/api/crm'&&cookie&&body&&!body.responseMode&&orderMutationActions.has(body.action);
  const before=bounded?await call('/api/crm',{cookie}):null;
  if(bounded)body={...body,responseMode:'entity-patch'};
  const r=await fetch(base+path,{method:method||(body?'POST':'GET'),redirect:'manual',headers:{...(cookie?{cookie}:{}),...(body?{'Content-Type':'application/json',Origin:origin}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});const text=await r.text();let data;try{data=JSON.parse(text);}catch{}
  if(bounded&&r.ok){
   assert.ok(data.entityPatch,'successful order mutation must use a bounded response');
   const patch=data.entityPatch;assert(patch.state.clients.every(c=>c.id===patch.clientId));assert(patch.state.orders.every(o=>o.clientId===patch.clientId));
   data.state=mergeOrderEntityPatch(before.data,patch);
   const check=await call('/api/crm',{cookie});
   const sort=rows=>[...rows].sort((a,b)=>a.id.localeCompare(b.id));
   assert.deepEqual(sort(data.state.orders.filter(o=>o.clientId===patch.clientId)),sort(check.data.orders.filter(o=>o.clientId===patch.clientId)),'scoped save and full read agree');
   assert.deepEqual(sort(data.state.clients.filter(c=>c.id===patch.clientId)),sort(check.data.clients.filter(c=>c.id===patch.clientId)));
  }
  return {status:r.status,data,headers:r.headers,text};
 }
 async function login(name,pw=password){return call('/api/auth/login',{body:{login:name,password:pw}});}
 const unauth=await call('/api/crm',{headers:{'oai-authenticated-user-id':'admin','oai-authenticated-user-email':'admin@test.local'}});assert.equal(unauth.status,401);
 assert.equal((await call('/')).status,307);
 assert.equal((await login('admin','wrong-password')).status,401);
 const aliasLogin=await call('/api/auth/login',{body:{login:'admin',password},headers:{Origin:'https://crm-alias.test','Sec-Fetch-Site':'same-origin'}});
 assert.equal(aliasLogin.status,200,aliasLogin.text);
 assert.equal((await call('/api/auth/me',{cookie:aliasLogin.headers.get('set-cookie').split(';')[0]})).data.employee.id,'admin');
 for(const badOrigin of ['', 'null', 'https://evil.test', 'https://crm-alias.test.evil.test', 'https://crm-alias.test/', origin+', https://crm-alias.test'])
  assert.equal((await call('/api/auth/login',{body:{login:'admin',password},headers:{Origin:badOrigin}})).status,403,badOrigin);
 assert.equal((await call('/api/auth/login',{body:{login:'admin',password},headers:{Origin:'https://crm-alias.test','Sec-Fetch-Site':'cross-site'}})).status,403);
 const cookies={};for(const id of ['admin','one','two','head']){const r=await login(id);assert.equal(r.status,200,r.text);const c=r.headers.get('set-cookie');for(const flag of ['HttpOnly','Secure','SameSite=strict'])assert.ok(c.toLowerCase().includes(flag.toLowerCase()),flag);cookies[id]=c.split(';')[0];}
 for(let i=0;i<3;i++){const r=await call('/api/auth/me',{cookie:cookies.admin});assert.equal(r.data.employee.role,'admin');}
 for(const id of ['one','head']){const r=await call('/api/crm',{cookie:cookies[id]});assert.equal(r.status,200,r.text);assert.equal(r.data.currentEmployeeId,id);assert.deepEqual(r.data.orders.map(o=>o.id),['o-one']);assert.deepEqual(r.data.clients.map(c=>c.id),['c-one']);assert.equal(r.data.clients[0].phone,'');assert.ok(!r.text.includes('password_hash'));assert.ok(!JSON.stringify(r.data.clients).includes('+7999'));}
 const snapshot=await call('/api/crm',{cookie:cookies.one});
 const compressedSnapshot=await call('/api/crm',{cookie:cookies.one,headers:{'Accept-Encoding':'gzip, deflate, br'}});
 assert.equal(compressedSnapshot.headers.get('content-encoding'),'gzip');
 assert.deepEqual(compressedSnapshot.data,snapshot.data,'HTTP compression must preserve all authorized snapshot fields');
 assert.equal((await call('/api/crm',{cookie:cookies.one,headers:{'Accept-Encoding':'br','If-None-Match':compressedSnapshot.headers.get('etag')}})).status,304);
 assert.equal((await call('/api/crm',{cookie:cookies.two,headers:{'Accept-Encoding':'br','If-None-Match':compressedSnapshot.headers.get('etag')}})).status,200);
 assert.equal((await call('/api/crm',{headers:{'Accept-Encoding':'br','If-None-Match':compressedSnapshot.headers.get('etag')}})).status,401);
 assert.equal((await call('/api/crm',{cookie:cookies.one,headers:{'If-None-Match':snapshot.headers.get('etag')}})).status,304);
 assert.equal((await call('/api/crm',{headers:{'If-None-Match':snapshot.headers.get('etag')}})).status,401);
 assert.equal((await call('/api/crm',{cookie:cookies.two,headers:{'If-None-Match':snapshot.headers.get('etag')}})).status,200);
 assert.equal((await call('/api/crm',{cookie:cookies.one,body:{actorId:'admin',action:'settings',retentionDays:2}})).status,403);
 assert.equal((await call('/api/crm',{cookie:cookies.one,body:{action:'updateClient',id:'c-two'}})).status,400);
 assert.equal((await call('/api/crm',{cookie:cookies.admin,body:{action:'settings',retentionDays:2},headers:{Origin:'https://evil.test'}})).status,403);
 assert.equal((await call('/api/crm',{cookie:cookies.admin,body:{action:'settings',retentionDays:2},headers:{Origin:''}})).status,403);
 for(const cookie of [cookies.one,cookies.head]){
  const warehouse=await call('/api/warehouse',{cookie});
  assert.equal(warehouse.status,200);assert.ok(Array.isArray(warehouse.data.products));
  assert.equal((await call('/api/warehouse?movements=test',{cookie})).status,200);
  for(const action of ['stock','saveAddress','saveProduct'])assert.equal((await call('/api/warehouse',{cookie,body:{action}})).status,403);
 }
 for(const role of ['one','head']){
  assert.equal((await call('/api/lv-warehouse',{cookie:cookies[role]})).status,403);
  assert.equal((await call('/api/lv-warehouse',{cookie:cookies[role],body:{action:'sync'}})).status,403);
 }
 assert.equal((await call('/api/lv-warehouse')).status,401);
 assert.equal((await call('/api/lv-warehouse',{cookie:cookies.admin})).data.configured,false);
 const lvConfig={action:'save',host:'fixture.leadvertex.ru',token:'private-lv-token',enabled:false,trackCrm:false};
 assert.equal((await call('/api/lv-warehouse',{cookie:cookies.admin,body:{...lvConfig,host:'127.0.0.1'}})).status,400);
 assert.equal((await call('/api/lv-warehouse',{cookie:cookies.admin,body:lvConfig,headers:{Origin:'https://evil.test'}})).status,403);
 assert.equal((await call('/api/lv-warehouse',{cookie:cookies.admin,body:lvConfig})).status,200);
 const lvView=await call('/api/lv-warehouse',{cookie:cookies.admin});assert.equal(lvView.data.configured,true);assert.ok(!lvView.text.includes('private-lv-token'));
 assert.equal((await call('/api/lv-warehouse',{cookie:cookies.admin,body:{action:'sync'}})).status,200);
 assert.equal((await call('/api/lv-warehouse',{cookie:cookies.admin,body:{action:'delete',confirmed:false}})).status,400);
 assert.equal((await call('/api/lv-warehouse',{cookie:cookies.admin,body:{action:'delete',confirmed:true}})).status,200);
 assert.equal(db.prepare("SELECT id FROM settings WHERE id='lv-warehouse'").get(),undefined);
 assert.equal((await call('/api/skorozvon',{cookie:cookies.one})).status,403);
 assert.equal((await call('/api/skorozvon',{cookie:cookies.head,body:{revision:''}})).status,403);
 assert.equal((await call('/api/skorozvon',{cookie:cookies.admin})).data.configured,false);
 assert.equal((await call('/api/skorozvon',{cookie:cookies.admin,body:{revision:''}})).status,400);
 db.prepare('INSERT INTO settings VALUES(?,?)').run('skorozvon',JSON.stringify({login:'test@example.invalid',apiKey:'private-api-key',clientId:'private-client-id',clientSecret:'private-secret',checkedAt:new Date().toISOString(),revision:'test'}));
 const sk=await call('/api/skorozvon',{cookie:cookies.admin});assert.equal(sk.status,200);assert.equal(sk.data.configured,true);assert.equal(sk.data.syncEnabled,false);assert.ok(!sk.text.includes('private-'));
 assert.equal((await call('/api/skorozvon',{cookie:cookies.admin,body:{revision:'stale'}})).status,409);

 assert.equal((await call('/api/cdek',{cookie:cookies.one,body:{action:'save'}})).status,403);
 assert.equal((await call('/api/mainsms',{cookie:cookies.one,body:{action:'preview',orderId:'o-two'}})).status,403);
 assert.equal((await call('/api/sk-client-link?orderId=o-one')).status,401);
 assert.equal((await call('/api/sk-client-link?orderId=o-two',{cookie:cookies.one})).status,403);
 assert.equal((await call('/api/sk-client-link?orderId=o-one&actorId=admin',{cookie:cookies.one})).status,403);
 db.prepare("UPDATE orders SET data=json_set(data,'$.skLeadId','51054288060') WHERE id='o-one'").run();
 for(const id of ['one','head','admin']){const link=await call('/api/sk-client-link?orderId=o-one',{cookie:cookies[id]});assert.equal(link.status,200,link.text);assert.deepEqual(link.data,{url:'https://app1.skorozvon.ru/#/leads/51054288060'});}
 assert.equal((await call('/api/sk-client-link',{cookie:cookies.one})).status,400);
 db.prepare("UPDATE orders SET data=json_set(data,'$.status','refused') WHERE id='o-one'").run();
 db.prepare("UPDATE clients SET data=json_set(data,'$.owner','two') WHERE id='c-one'").run();
 assert.equal((await call('/api/sk-client-link?orderId=o-one',{cookie:cookies.one})).status,403,'SK link must not bypass closed-order calling restrictions');
 assert.equal((await call('/api/sk-client-link?orderId=o-one',{cookie:cookies.admin})).status,200);
 db.prepare("UPDATE orders SET data=json_set(data,'$.status','draft') WHERE id='o-one'").run();
 db.prepare("UPDATE clients SET data=json_set(data,'$.owner','one') WHERE id='c-one'").run();

 db.prepare("UPDATE orders SET data=json_remove(data,'$.skLeadId') WHERE id='o-one'").run();
 const linkedHistory=JSON.parse(db.prepare("SELECT data FROM orders WHERE id='o-one'").get().data);
 for(const [id,clientId,skLeadId] of [['sk-link-history','c-one','51000000001'],['sk-link-foreign','c-two','51000000002']])db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(id,clientId,JSON.stringify({...linkedHistory,id,clientId,skLeadId}));
 const inheritedSk=await call('/api/sk-client-link?orderId=o-one',{cookie:cookies.one});assert.equal(inheritedSk.status,200,inheritedSk.text);assert.deepEqual(inheritedSk.data,{url:'https://app1.skorozvon.ru/#/leads/51000000001'});
 db.prepare("DELETE FROM orders WHERE id IN ('sk-link-history','sk-link-foreign')").run();


 // Department rounding settings: admin-only writes, strict values and revision protection.
 const roundingBackup=db.prepare("SELECT data FROM settings WHERE id='premium-ledger'").get();
 const roundingLedger={revision:'rounding-test',activePeriod:'2026-11-1',initialPeriod:'2026-11-1',periods:{'2026-11-1':{status:'open',signatures:{}}}};
 db.prepare("INSERT INTO settings(id,data) VALUES('premium-ledger',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(JSON.stringify(roundingLedger));
 const roundingPath='/api/premium/rounding';
 const roundingRead=await call(roundingPath,{cookie:cookies.admin});assert.equal(roundingRead.status,200,roundingRead.text);assert.equal(roundingRead.data.rounding['4'],false);
 assert.equal((await call(roundingPath,{cookie:cookies.one})).status,200);
 const roundingBody={revision:'rounding-test',rounding:{'1':false,'2':true,'3':true,'4':false,'5':true}};
 assert.equal((await call(roundingPath,{cookie:cookies.one,body:roundingBody})).status,403);
 assert.equal((await call(roundingPath,{cookie:cookies.head,body:roundingBody})).status,403);
 assert.equal((await call(roundingPath,{cookie:cookies.admin,body:{...roundingBody,rounding:{...roundingBody.rounding,'4':'false'}}})).status,400);
 const roundingSaved=await call(roundingPath,{cookie:cookies.admin,body:roundingBody});assert.equal(roundingSaved.status,200,roundingSaved.text);
 assert.equal((await call(roundingPath,{cookie:cookies.one})).data.roundTo50,false);
 assert.deepEqual(JSON.parse(db.prepare("SELECT data FROM settings WHERE id='premium-ledger'").get().data).periods,roundingLedger.periods,'settings do not rewrite existing payroll');
 assert.equal((await call(roundingPath,{cookie:cookies.admin,body:roundingBody})).status,409);

 // PDF preview and confirmed import through the packaged runtime.
 const pdfBody={action:'preview',period:'2026-11-1',files:[{name:'synthetic.pdf',data:await officialPdfFixture()}]};
 const pdfPath='/api/premium/official-pdf';
 assert.equal((await call(pdfPath,{cookie:cookies.one,body:pdfBody})).status,403);
 assert.equal((await call(pdfPath,{cookie:cookies.head,body:pdfBody})).status,403);
 const pdfPreview=await call(pdfPath,{cookie:cookies.admin,body:pdfBody});assert.equal(pdfPreview.status,200,pdfPreview.text);assert.equal(pdfPreview.data.rows.length,2);assert.equal(pdfPreview.data.documents[0].total,1931400);
 assert.equal(db.prepare("SELECT id FROM settings WHERE id='premium-draft:2026-11-1:one'").get(),undefined);
 const pdfApply={...pdfBody,action:'apply',revision:pdfPreview.data.revision,choices:pdfPreview.data.rows.map((r,i)=>({key:r.key,employeeId:i===0?'one':null}))};
 const pdfSaved=await call(pdfPath,{cookie:cookies.admin,body:pdfApply});assert.equal(pdfSaved.status,200,pdfSaved.text);assert.equal(pdfSaved.data.updated,1);
 assert.equal(JSON.parse(db.prepare("SELECT data FROM settings WHERE id='premium-draft:2026-11-1:one'").get().data).official,11484);
 assert.equal((await call(pdfPath,{cookie:cookies.admin,body:pdfApply})).status,400);
 db.prepare("DELETE FROM settings WHERE id='premium-draft:2026-11-1:one' OR id LIKE 'premium-official-%'").run();
 if(roundingBackup)db.prepare("UPDATE settings SET data=? WHERE id='premium-ledger'").run(roundingBackup.data);else db.prepare("DELETE FROM settings WHERE id='premium-ledger'").run();

 // Period adjustments and the shared operator rate are atomic and scoped.
 const premiumEmployee={...staff[1],id:'premium-op',login:'premium-op',sentinel:'preserve'};
 db.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(premiumEmployee.id,JSON.stringify(premiumEmployee));
 const premiumPath='/api/premium?period=2026-10-2';
 const adjustments={salary:1234,vacation:100,official:99,debt:20,penalty:10,extra:50,sz:false,firstHalfBonus:null};
 const premiumBody={employeeId:'premium-op',employeeVersion:1,rate:7,revision:'',adjustment:adjustments};
 assert.equal((await call(premiumPath,{cookie:cookies.one,body:premiumBody})).status,403);
 assert.equal((await call(premiumPath,{cookie:cookies.head,body:{...premiumBody,employeeId:'two'}})).status,403);
 let premiumResponse=await call(premiumPath,{cookie:cookies.admin,body:premiumBody});assert.equal(premiumResponse.status,200,premiumResponse.text);
 let premiumRevision=premiumResponse.data.adjustments['premium-op'].revision;
 let premiumRow=db.prepare('SELECT data,version FROM employees WHERE id=?').get('premium-op');
 assert.equal(JSON.parse(premiumRow.data).bonus,7);assert.equal(JSON.parse(premiumRow.data).sentinel,'preserve');assert.equal(JSON.parse(premiumRow.data).salary,100);assert.equal(premiumRow.version,2);
 assert.equal((await call(premiumPath,{cookie:cookies.admin,body:premiumBody})).status,409);
 assert.equal((await call(premiumPath,{cookie:cookies.one})).data.adjustments['premium-op'],undefined);
 assert.equal((await call('/api/premium?period=2026-11-1',{cookie:cookies.head})).data.adjustments['premium-op'],undefined);
 const headChange={...premiumBody,employeeVersion:2,revision:premiumRevision,rate:8};
 assert.equal((await call(premiumPath,{cookie:cookies.head,body:{...headChange,adjustment:{...adjustments,official:100}}})).status,403);
 assert.equal((await call(premiumPath,{cookie:cookies.head,body:{...headChange,adjustment:{...adjustments,penalty:-1}}})).status,400);
 premiumResponse=await call(premiumPath,{cookie:cookies.head,body:headChange});assert.equal(premiumResponse.status,200,premiumResponse.text);
 assert.equal(JSON.parse(db.prepare('SELECT data FROM employees WHERE id=?').get('premium-op').data).bonus,8);
 {
  const path='/api/finance-journal?area=premium&search=premium-op';
  assert.equal((await call(path)).status,401);
  for(const cookie of [cookies.one,cookies.head])assert.equal((await call(path+'&actorId=admin',{cookie})).status,403);
  const audit=await call(path,{cookie:cookies.admin});assert.equal(audit.status,200,audit.text);
  assert.equal(audit.data.total,2,'Only the two successful edits appear');
  const [last,first]=audit.data.rows;
  assert.equal(last.period,'2026-10-2');assert.match(last.author,/Test head/);
  assert.deepEqual(last.changes,[{label:'Ставка',before:'7 %',after:'8 %'}]);
  assert.match(first.author,/Test admin/);assert.ok(first.changes.some(c=>c.label==='Штраф'&&c.before==='0 ₽'&&c.after==='10 ₽'));
  assert.ok(!audit.text.includes('sentinel'));
  for(const args of ['area=bogus','area=premium&from=2026-02-31','area=cash&page=-1','area=premium&from=2026-01-01&to=2026-12-31'])
   assert.equal((await call('/api/finance-journal?'+args,{cookie:cookies.admin})).status,400);
 }
 const premiumCard=(await call('/api/crm',{cookie:cookies.admin})).data.employees.find(e=>e.id==='premium-op');assert.equal(premiumCard.bonus,8);
 assert.equal((await call('/api/premium?period=2028-01-1',{cookie:cookies.admin})).status,400);
 db.prepare('DELETE FROM employees WHERE id=?').run('premium-op');db.prepare('DELETE FROM settings WHERE id=?').run('premium-draft:2026-10-2:premium-op');
 async function save(actor,e,patch={},id=e.id){return call('/api/crm',{cookie:cookies[actor],body:{action:'saveEmployee',...(id?{id,version:e.version}:{}),employee:{...e,accessEnabled:true,...patch}}});}
 const leaderTerms={model:'udl_guarantee',fixedPerPeriod:0,monthlyGuarantee:100000,firstPeriod:50000,links:[{operatorId:'one',login:'one',rate:7}]};
 db.prepare('UPDATE employees SET data=? WHERE id=?').run(JSON.stringify({...staff[3],leaderPremium:leaderTerms}),'head');
 const savedHead=await save('admin',staff[3],{leaderPremium:{model:'forged'}});
 assert.equal(savedHead.status,200,savedHead.text);
 assert.deepEqual(savedHead.data.state.employees.find(e=>e.id==='head').leaderPremium,leaderTerms);
 staff[3].version=savedHead.data.state.employees.find(e=>e.id==='head').version;
 // An old editor sending a rate as the first-period amount cannot change the archived commission.
 {
  const prior={employeeId:'head',id:'head',role:'department_head',department:staff[3].department,commission:125000.25,payout:45000};
  const udlLedger={revision:'udl-test',activePeriod:'2026-11-2',initialPeriod:'2026-11-1',periods:{
   '2026-11-1':{status:'paid',rows:[prior],orders:[],signatures:{}},
   '2026-11-2':{status:'open',signatures:{}}
  }};
  db.prepare("INSERT INTO settings(id,data) VALUES('premium-ledger',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(JSON.stringify(udlLedger));
  const saved=await call('/api/premium?period=2026-11-2',{cookie:cookies.admin,body:{employeeId:'head',employeeVersion:staff[3].version,revision:'',adjustment:{...adjustments,firstHalfBonus:7}}});
  assert.equal(saved.status,200,saved.text);
  assert.equal(saved.data.adjustments.head.firstHalfBonus,prior.commission);
  assert.equal(saved.data.payroll.find(r=>r.employeeId==='head').input.firstHalfBonus,prior.commission);
  assert.deepEqual(JSON.parse(db.prepare("SELECT data FROM settings WHERE id='premium-ledger'").get().data),udlLedger);
  db.prepare("DELETE FROM settings WHERE id='premium-draft:2026-11-2:head'").run();
  if(roundingBackup)db.prepare("UPDATE settings SET data=? WHERE id='premium-ledger'").run(roundingBackup.data);
  else db.prepare("DELETE FROM settings WHERE id='premium-ledger'").run();
 }
 assert.equal((await save('head',staff[2],{password:changed})).status,400);
 assert.equal((await save('head',staff[0],{password:changed})).status,400);
 const fresh={...staff[1],id:undefined,login:'new-member',name:'New member'};
 assert.equal((await save('admin',fresh,{},null)).status,400);
 let r=await save('head',fresh,{role:'admin',department:'2',password},null);assert.equal(r.status,200,r.text);let member=r.data.state.employees.find(e=>e.login==='new-member');assert.equal(member.role,'operator');assert.equal(member.department,'1');
 // CMCalls opt-in uses the existing employee ID and never provisions a phone account.
 assert.equal(member.cmcallsAccess,false);
 assert.equal((await save('head',member,{cmcallsAccess:true})).status,400);
 assert.equal((await save('admin',member,{cmcallsAccess:'true'})).status,400);
 const oldOktell={requested:true,status:'linked',login:member.login,userId:'existing-oktell-user',requestId:'existing-link',requestedAt:'2026-01-01T00:00:00Z',requestedBy:'admin'};
 db.prepare("UPDATE employees SET data=json_set(data,'$.oktell',json(?)) WHERE id=?").run(JSON.stringify(oldOktell),member.id);
 const beforeCMCalls={...member};
 r=await save('admin',member,{cmcallsAccess:true});assert.equal(r.status,200,r.text);member=r.data.state.employees.find(e=>e.id===member.id);
 assert.equal(member.cmcallsAccess,true);assert.equal(member.baseAccess,beforeCMCalls.baseAccess);assert.deepEqual(member.oktell,oldOktell);
 let reopenedCMCalls=(await call('/api/crm',{cookie:cookies.admin})).data.employees.find(e=>e.id===member.id);assert.equal(reopenedCMCalls.cmcallsAccess,true);
 assert.equal((await save('admin',beforeCMCalls,{cmcallsAccess:false})).status,400,'stale form cannot overwrite access');
 assert.equal((await save('head',member,{cmcallsAccess:false})).status,400);
 r=await save('head',member,{cmcallsAccess:undefined,alias:'Edited by head'});assert.equal(r.status,200,r.text);member=r.data.state.employees.find(e=>e.id===member.id);assert.equal(member.cmcallsAccess,true);assert.deepEqual(member.oktell,oldOktell);
 r=await save('admin',member,{cmcallsAccess:false});assert.equal(r.status,200,r.text);member=r.data.state.employees.find(e=>e.id===member.id);
 reopenedCMCalls=(await call('/api/crm',{cookie:cookies.admin})).data.employees.find(e=>e.id===member.id);assert.equal(reopenedCMCalls.cmcallsAccess,false);assert.deepEqual(reopenedCMCalls.oktell,oldOktell);
 const first=await login('new-member');assert.equal(first.status,200);const old=first.headers.get('set-cookie').split(';')[0];
 r=await save('admin',member,{password:changed});assert.equal(r.status,200,r.text);member=r.data.state.employees.find(e=>e.id===member.id);
 assert.equal((await call('/api/auth/me',{cookie:old})).status,401);assert.equal((await login('new-member')).status,401);
 let newLogin=await login('new-member',changed);assert.equal(newLogin.status,200);let current=newLogin.headers.get('set-cookie').split(';')[0];
 r=await save('admin',member,{department:'2'});assert.equal(r.status,200,r.text);member=r.data.state.employees.find(e=>e.id===member.id);assert.equal((await call('/api/auth/me',{cookie:current})).status,401);
 newLogin=await login('new-member',changed);current=newLogin.headers.get('set-cookie').split(';')[0];
 r=await save('admin',member,{accessEnabled:false});assert.equal(r.status,200,r.text);assert.equal((await call('/api/auth/me',{cookie:current})).status,401);assert.equal((await login('new-member',changed)).status,401);
 assert.equal((await save('admin',staff[0],{accessEnabled:false})).status,400);
 assert.equal((await call('/api/auth/logout',{cookie:cookies.one,body:{}})).status,200);assert.equal((await call('/api/auth/me',{cookie:cookies.one})).status,401);
 for(let i=0;i<10;i++)assert.equal((await login('missing')).status,401);assert.equal((await login('missing')).status,429);
 for(const row of db.prepare('SELECT data FROM employees').all()){assert.ok(!row.data.includes('password'));}
 // Assign an existing free client through its card: deadline starts once, not on every edit.
 const trialClient={id:'trial-card',name:'Trial client',phone:'+79990000099',owner:'',source:'Manual',city:'',address:'',createdAt:new Date().toISOString(),version:1};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(trialClient.id,trialClient.phone,JSON.stringify(trialClient));
 let assigned=await call('/api/crm',{cookie:cookies.admin,body:{action:'updateClient',id:trialClient.id,version:1,client:{...trialClient,owner:'one'}}});assert.equal(assigned.status,200,assigned.text);
 let assignedClient=assigned.data.state.clients.find(c=>c.id===trialClient.id);assert.equal(assignedClient.sheet,'К');assert.ok(Math.abs(Date.parse(assignedClient.trialUntil)-Date.now()-86400000)<10000);
 const deadline=assignedClient.trialUntil;
 assigned=await call('/api/crm',{cookie:cookies.admin,body:{action:'updateClient',id:trialClient.id,version:assignedClient.version,client:{...assignedClient,name:'Edited client'}}});assert.equal(assigned.status,200,assigned.text);assert.equal(assigned.data.state.clients.find(c=>c.id===trialClient.id).trialUntil,deadline);
 // Employee deletion: exercise the real API and transaction against every order status.
 const statuses=['draft','confirm','rework','check','extra','packing','phone','shipping','pickup','redeemed','refused','returned'];
 async function fixture(id,department='1',role='operator'){
  const e={...staff[1],id,login:id,department,role};db.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(id,JSON.stringify(e));db.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(id,hash);
  const loginResult=await login(id);assert.equal(loginResult.status,200);return {e,cookie:loginResult.headers.get('set-cookie').split(';')[0]};
 }
 {
  const replacement=await fixture('vacation-rk','2','department_head');
  const owner=await fixture('vacation-owner','1','department_head');
  const vacation=(cookie,operation,params={})=>call('/api/crm',{cookie,body:{action:'headVacation',operation,id:owner.e.id,version:db.prepare('SELECT version FROM employees WHERE id=?').get(owner.e.id).version,...params}});
  const schedule={from:moscowDate(),until:moscowDate(),substitute:replacement.e.id};
  assert.notEqual((await vacation(replacement.cookie,'schedule',schedule)).status,200);
  assert.equal((await vacation(owner.cookie,'schedule',schedule)).status,200);
  const check=async allowed=>{
   const state=(await call('/api/crm',{cookie:replacement.cookie})).data;
   assert.equal(state.clients.some(c=>c.id==='c-one'),allowed);
   assert.equal(state.orders.some(o=>o.id==='o-one'),allowed);
   assert(state.clients.some(c=>c.id==='c-two'));
  };
  await check(false);
  assert.equal((await vacation(replacement.cookie,'toggle',{enabled:true})).status,200);
  await check(true);
  assert.equal((await vacation(cookies.admin,'end')).status,200);
  await check(false);
 }
 function records(id){
  for(const [i,status] of [...statuses,'none'].entries()){
   const c={id:id+'-c-'+status,name:'Client',phone:'+7'+String(8000000000+db.prepare('SELECT COUNT(*) AS n FROM clients').get().n),city:'',address:'',source:'test.xlsx · Т3',sheet:'К',returnSheet:'Т3',trialReturnSheet:'Т1',owner:id,createdAt:new Date().toISOString(),version:1};db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(c.id,c.phone,JSON.stringify(c));
   if(status==='none')continue;
   const o={timerCalendar:'weekdays-v1',id:id+'-o-'+status,clientId:c.id,manager:id,logistic:'',status,delivery:'cdek_courier',items:[],comment:'Original comment',reason:'',contact:'none',due:'',round:1,extra:false,createdAt:c.createdAt,updatedAt:c.createdAt,redeemedAt:c.createdAt,...(['confirm','extra'].includes(status)?{confirmationStartedAt:c.createdAt,confirmationHours:48,noAnswerDeadline:internalDeadline(c.createdAt,48)}:{}),...(status==='rework'?{reworkDeadline:new Date(Date.now()+86400000).toISOString()}:{}),version:1};db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(o.id,c.id,JSON.stringify(o));
  }
 }
 async function remove(actor,e,mode,targetId,version=e.version){return call('/api/crm',{cookie:cookies[actor],body:{action:'deleteEmployee',id:e.id,version,mode,targetId}});}
 const transfer=await fixture('transfer');records('transfer');
 assert.equal((await remove('head',staff[2],'release')).status,400);
 assert.equal((await remove('head',staff[0],'release')).status,400);
 assert.equal((await remove('admin',staff[0],'release')).status,400);
 assert.equal((await remove('head',transfer.e,'transfer','two')).status,400);
 assert.equal((await remove('head',transfer.e,'transfer','one',99)).status,400);
 assert.ok(db.prepare('SELECT id FROM employees WHERE id=?').get('transfer'));
 assert.equal((await remove('head',transfer.e,'transfer','one')).status,400);
 let deleted=await remove('admin',transfer.e,'transfer','one');assert.equal(deleted.status,200,deleted.text);
 assert.equal((await call('/api/auth/me',{cookie:transfer.cookie})).status,401);
 assert.equal((await login('transfer')).status,401);
 for(const row of db.prepare("SELECT data FROM orders WHERE id LIKE 'transfer-o-%'").all()){const o=JSON.parse(row.data);assert.equal(o.manager,'one');assert.equal(o.premiumManager,'transfer');assert.equal(o.status,o.id.replace('transfer-o-',''));assert.equal(o.comment,'Original comment');}
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM clients WHERE id LIKE 'transfer-c-%' AND json_extract(data,'$.owner')='one'").get().n,11); // Refused/returned-only clients were already freed by normal retention before deletion.
 assert.equal((await remove('head',transfer.e,'transfer','one')).status,400);
 const release=await fixture('release');records('release');
 deleted=await remove('head',release.e,'release');assert.equal(deleted.status,200,deleted.text);
 const live=['draft','confirm','rework','check','extra','packing','phone','shipping','pickup'];
 for(const row of db.prepare("SELECT data FROM clients WHERE id LIKE 'release-c-%'").all()){const c=JSON.parse(row.data),status=c.id.replace('release-c-','');assert.equal(c.owner,live.includes(status)?'release':'');if(live.includes(status))assert.equal(c.dismissedOwner,'release');}
 for(const row of db.prepare("SELECT data FROM orders WHERE id LIKE 'release-o-%'").all()){const o=JSON.parse(row.data);assert.equal(o.manager,'release');assert.equal(o.premiumManager,'release');assert.equal(o.status,o.id.replace('release-o-',''));}
 assert.equal((await call('/api/auth/me',{cookie:release.cookie})).status,401);
 const archivedEmployee=JSON.parse(db.prepare("SELECT data FROM employees WHERE id='release'").get().data);
 assert.ok(archivedEmployee.dismissedAt);assert.equal(archivedEmployee.dismissedBy,'head');
 assert.equal((await call('/api/crm',{cookie:cookies.admin,body:{action:'saveEmployee',id:'release',version:2,employee:{...archivedEmployee,accessEnabled:true}}})).status,400);
 assert.equal((await call('/api/crm',{cookie:cookies.head,body:{action:'updateOrder',id:'release-o-draft',version:2,addressConfirmed:true,address:'Test address',items:[],comment:'Head continues the dismissed operator order'}})).status,200);
 assert.ok(JSON.parse(db.prepare("SELECT data FROM employees WHERE id='release'").get().data).dismissedAt);
 assert.ok(db.prepare("SELECT data FROM settings WHERE id='deleted-employee-release'").get());
 assert.ok(db.prepare("SELECT data FROM events WHERE client_id='release-c-shipping'").get());
 {
  const concurrent=await Promise.all(['A','B'].map(suffix=>save('admin',fresh,{
   name:'Concurrent '+suffix,login:'unique-race-'+suffix,alias:suffix==='A'?'Общий Псевдоним':' общий  ПСЕВДОНИМ ',accessEnabled:false,
  },null)));
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,400]);
  assert.equal(db.prepare("SELECT count(*) n FROM employees WHERE json_extract(data,'$.login') LIKE 'unique-race-%'").get().n,1);
  const prior=await fixture('rehire');
  assert.equal((await save('admin',prior.e,{name:'Архив Оператор',alias:'Архив Тест',skLogin:'СK_Архив'})).status,200);
  assert.equal((await remove('admin',prior.e,'release',undefined,2)).status,200);
  const old=JSON.parse(db.prepare("SELECT data FROM employees WHERE id='rehire'").get().data);
  const body={action:'saveEmployee',id:'rehire',version:3,restore:true,employee:{...old,department:'2',login:'returned-login',accessEnabled:true,password:changed}};
  const restore=(actor='admin',patch={})=>call('/api/crm',{cookie:cookies[actor],body:{...body,employee:{...body.employee,...patch}}});
  assert.equal((await restore('head')).status,400);
  for(const patch of [{password:undefined},{role:'admin'},{login:' ONE '},{name:' TEST  two '},{accessEnabled:false}])assert.equal((await restore('admin',patch)).status,400);
  const duplicate=await save('admin',fresh,{name:'архив  оператор',login:'new-archive-copy',password},null);
  assert.equal(duplicate.status,400);assert.match(duplicate.text,/архиве/);
  const restored=await restore();assert.equal(restored.status,200,restored.text);
  const operator=restored.data.state.employees.find(e=>e.id==='rehire');
  assert.equal(operator.dismissedAt,undefined);assert.equal(operator.department,'2');assert.equal(operator.accessEnabled,true);
  assert.equal((await restore()).status,400);
  assert.equal((await login('returned-login',password)).status,401);
  assert.equal((await login('returned-login',changed)).status,200);
  assert.equal((await call('/api/auth/me',{cookie:prior.cookie})).status,401);
  assert.equal((await remove('admin',operator,'release')).status,200);
  assert.ok(db.prepare("SELECT id FROM settings WHERE id LIKE 'employee-restoration-rehire-%'").get());
 }
 // The guard must roll back all writes if any statement fails, including access revocation.
 const rollback=await fixture('rollback');records('rollback');
 db.exec("CREATE TRIGGER fail_delete BEFORE UPDATE ON employees WHEN OLD.id='rollback' BEGIN SELECT RAISE(ABORT,'test rollback'); END");
 assert.equal((await remove('admin',rollback.e,'release')).status,400);
 assert.ok(db.prepare("SELECT id FROM employees WHERE id='rollback'").get());
 assert.equal(db.prepare("SELECT json_extract(data,'$.owner') AS owner FROM clients WHERE id='rollback-c-shipping'").get().owner,'rollback');
 assert.ok(!db.prepare("SELECT id FROM settings WHERE id='deleted-employee-rollback'").get());
 assert.equal((await call('/api/auth/me',{cookie:rollback.cookie})).status,200);
 db.exec('DROP TRIGGER fail_delete');
 const logistic=await fixture('removed-logistic',undefined,'logistic');assert.equal((await remove('admin',logistic.e,'release')).status,200);
 console.log('Employee deletion passed: all statuses, same-department transfer, release routing, role restrictions, stale versions, session revocation, audit history and atomic rollback.');
 const editor=await fixture('editing-logistic','1','logistic');records('one');
 for(const status of statuses){
  const id='one-o-'+status;
  const body={action:'updateOrder',addressConfirmed:true,id,version:1,address:'Corrected address',delivery:'cdek_courier',comment:'Confirmed with client'};
  const r=await call('/api/crm',{cookie:editor.cookie,body});
  assert.equal(r.status,['redeemed','returned'].includes(status)?400:200,status+': '+r.text);
  const saved=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(id).data);
  assert.deepEqual(saved.items,[]);
  // Logistics may correct delivery details, but must preserve the operator's comment.
  if(r.status===200){assert.equal(saved.address,body.address);assert.equal(saved.comment,'Original comment');assert.equal(saved.status,status);}
 }
 const noticeId='one-o-packing';
 const savedOrder=()=>JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(noticeId).data);
 assert.equal(savedOrder().deliveryReset,undefined);
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...savedOrder(),manualDeliveryCost:0,packingWaybillAt:new Date().toISOString()}),noticeId);
 async function editNotice(body){const version=db.prepare('SELECT version FROM orders WHERE id=?').get(noticeId).version;const r=await call('/api/crm',{cookie:editor.cookie,body:{id:noticeId,version,...body}});assert.equal(r.status,200,r.text);return savedOrder();}
 let notice=await editNotice({action:'updateOrder',addressConfirmed:true,address:'New address',delivery:'moscow_courier',comment:'Correction'});
 const editHistory=JSON.parse(db.prepare('SELECT data FROM events WHERE order_id=? ORDER BY at DESC LIMIT 1').get(noticeId).data);
 assert.match(editHistory.text,/Адрес: Corrected address → New address/);
 assert.match(editHistory.text,/Способ доставки: СДЭК · Курьер → Москва · Курьер/);
 const eventCount=db.prepare('SELECT count(*) n FROM events WHERE order_id=?').get(noticeId).n;
 const staleEdit=await call('/api/crm',{cookie:editor.cookie,body:{action:'updateOrder',id:noticeId,version:1,addressConfirmed:true,address:'Must not be saved'}});
 assert.notEqual(staleEdit.status,200);
 assert.equal(db.prepare('SELECT count(*) n FROM events WHERE order_id=?').get(noticeId).n,eventCount,'failed save creates no history');
 assert.equal(notice.deliveryReset.calculation,true);assert.equal(notice.deliveryReset.waybill,true);assert.equal(notice.manualDeliveryCost,undefined);assert.equal(notice.packingWaybillAt,undefined);
 notice=await editNotice({action:'updateOrder',addressConfirmed:true,address:'New address',delivery:'moscow_courier',comment:'Another comment'});assert.equal(notice.deliveryReset.waybill,true);
 notice=await editNotice({action:'saveManualDeliveryCost',amount:0});assert.equal(notice.deliveryReset.calculation,false);assert.equal(notice.deliveryReset.waybill,true);
 notice=await editNotice({action:'markPackingWaybill'});assert.equal(notice.deliveryReset,undefined);
 console.log('Delivery reset notice: absent before calculation, persists after edits, clears only after replacements.');
 const returnOperator=await fixture('return-flow');records('return-flow');
 const flowId='return-flow-o-confirm';
 db.prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').run('return-product','test',JSON.stringify({name:'Test'}));
 db.prepare('INSERT INTO stock_movements VALUES(?,?,?,?,?,?)').run('return-stock','return-product',10,'Fixture','admin',new Date().toISOString());
 const flow=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(flowId).data);
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...flow,address:'101000, Москва, ул. Тестовая, дом 1',addressParts:undefined,delivery:'cdek_courier',items:[{name:'Test',quantity:1,price:1}]}),flowId);
 // The warehouse hides completed LV goods even when they retain a positive balance.
 for(const [id,active] of [['warehouse-active',1],['warehouse-completed',0]]){
  db.prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').run(id,id,JSON.stringify({name:id}));
  db.prepare('INSERT INTO lv_stock(product_id,lv_id,lv_name,active,available,synced_at) VALUES(?,?,?,?,?,?)').run(id,id,id,active,10,new Date().toISOString());
 }
 for(const role of ['admin','operator','department_head','logistic']){
  const {cookie}=await fixture('warehouse-reader-'+role,'1',role);
  const warehouse=await call('/api/warehouse',{cookie});
  assert.equal(warehouse.status,200);
  assert(warehouse.data.products.some(p=>p.id==='warehouse-active'));
  assert(warehouse.data.products.some(p=>p.id==='return-product'));
  assert(!warehouse.data.products.some(p=>p.id==='warehouse-completed'));
 }
 assert(db.prepare("SELECT id FROM products WHERE id='warehouse-completed'").get(),'Completed goods remain stored');
 // Operators see current free stock in the picker, never product prices or integration secrets.
 db.prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').run('catalog-zero','empty catalog product',JSON.stringify({name:'Empty catalog product',cost:100,payment:500}));
 for(const cookie of [returnOperator.cookie,cookies.head]){
  const catalog=await call('/api/warehouse?catalog=1',{cookie});assert.equal(catalog.status,200);
  assert.deepEqual(catalog.data.products.find(p=>p.id==='catalog-zero'),{id:'catalog-zero',name:'Empty catalog product',tag:'',available:0,blocked:false});
  assert.equal(catalog.data.products.find(p=>p.id==='return-product').available,9,'Catalog must subtract existing reservations');
 }
 db.prepare("INSERT INTO lv_stock_operations(id,product_id,lv_id,quantity,after_quantity,state,at,comment) VALUES('catalog-unknown','return-product','1',-1,1,'unknown','2026-10-05','Fixture')").run();
 const blockedCatalog=await call('/api/warehouse?catalog=1',{cookie:returnOperator.cookie});
 assert.equal(blockedCatalog.data.products.find(p=>p.id==='return-product').blocked,true);
 assert.equal(blockedCatalog.data.products.find(p=>p.id==='return-product').available,-1);
 db.prepare("DELETE FROM lv_stock_operations WHERE id='catalog-unknown'").run();
 db.prepare("DELETE FROM products WHERE id='catalog-zero'").run();
 console.log('Product picker catalog: zero stock, reserved stock and reconciliation block passed.');
 async function step(cookie,to,expected=200,kind="refusal"){
  const version=db.prepare('SELECT version FROM orders WHERE id=?').get(flowId).version;
  const r=await call('/api/crm',{cookie,body:{action:'transition',id:flowId,version,to,...checkedHandoff(db,flowId),returnKind:to==='rework'?kind:undefined,reason:'Test reason',incompleteNameReason:'Клиент пожелал не указывать фамилию',finalHandoffConfirmed:true}});
  assert.equal(r.status,expected,r.text);return JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(flowId).data);
 }
 const postalBefore=db.prepare('SELECT data,version FROM orders WHERE id=?').get(flowId);
 const noPostal={...JSON.parse(postalBefore.data),status:'rework',returnKind:'clarification',reworkDeadline:undefined,address:'Москва, ул. Тестовая, дом 1',addressParts:undefined};
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(noPostal),flowId);
 await call('/api/crm',{cookie:returnOperator.cookie});
 const postalRejectedBefore=db.prepare('SELECT data,version FROM orders WHERE id=?').get(flowId);
 const postalRejected=await call('/api/crm',{cookie:returnOperator.cookie,body:{action:'transition',id:flowId,version:postalRejectedBefore.version,to:'confirm',incompleteNameReason:'Клиент так пожелал',finalHandoffConfirmed:true}});
 assert.equal(postalRejected.status,400,postalRejected.text);assert.match(postalRejected.data.error,/индекс/);
 assert.deepEqual(db.prepare('SELECT data,version FROM orders WHERE id=?').get(flowId),postalRejectedBefore);
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(postalBefore.data,flowId);
 await step(editor.cookie,'rework',400,null);
 await step(editor.cookie,'rework',400,'unknown');
 for(let i=0;i<5;i++){
  const returned=await step(editor.cookie,'rework',200,'clarification');
  assert.equal(returned.returnKind,'clarification');
  const version=db.prepare('SELECT version FROM orders WHERE id=?').get(flowId).version;
  for(const incompleteNameReason of [undefined,'   ']){
   const rejected=await call('/api/crm',{cookie:returnOperator.cookie,body:{action:'transition',id:flowId,version,to:'confirm',incompleteNameReason}});
   assert.equal(rejected.status,400,rejected.text);
   assert.equal(db.prepare('SELECT version FROM orders WHERE id=?').get(flowId).version,version);
  }
  const response=await call('/api/crm',{cookie:returnOperator.cookie,body:{action:'transition',id:flowId,version,to:'confirm',incompleteNameReason:'Клиент так пожелал'}});
  assert.equal(response.status,200,response.text);
  const updated=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(flowId).data);
  assert.equal(updated.incompleteNameExplanation.text,'Клиент так пожелал');assert.equal(updated.incompleteNameExplanation.by,returnOperator.e.id);
  assert.ok(db.prepare("SELECT data FROM events WHERE order_id=? AND data LIKE '%ФИО неполное%'").get(flowId));
  assert.equal(updated.round,1);assert.equal(updated.finalHandoffAt,undefined);assert.ok(updated.confirmationStartedAt);
  await step(editor.cookie,'refused',400);
 }
 await step(editor.cookie,'refused',400);
 await step(editor.cookie,'rework');let flowOrder=await step(returnOperator.cookie,'confirm');assert.equal(flowOrder.round,2);assert.ok(flowOrder.finalHandoffAt);
 await step(editor.cookie,'rework',400);
 const refusalHandoffAt=flowOrder.refusalHandoffAt;assert.ok(refusalHandoffAt);
 for(let i=0;i<3;i++){
  await step(editor.cookie,'rework',200,'clarification');
  flowOrder=await step(returnOperator.cookie,'confirm');assert.equal(flowOrder.round,2);assert.equal(flowOrder.refusalHandoffAt,refusalHandoffAt);
  await step(editor.cookie,'rework',400,'refusal');
 }
 await step(editor.cookie,'check');flowOrder=await step(cookies.admin,'extra');assert.equal(flowOrder.contact,'callback');assert.equal(flowOrder.due,flowOrder.extraCallbackAt);assert.equal(flowOrder.confirmationStartedAt,flowOrder.due);assert.equal(new Date(flowOrder.due).toLocaleTimeString('en-GB',{timeZone:'Europe/Moscow'}),'09:00:00');assert.ok(Date.parse(flowOrder.due)>Date.now());assert.equal(flowOrder.round,2);assert.equal(flowOrder.finalHandoffAt,undefined);assert.equal(flowOrder.refusalHandoffAt,refusalHandoffAt);assert.equal(flowOrder.confirmationHours,48);assert.equal(flowOrder.noAnswerDeadline,internalDeadline(flowOrder.confirmationStartedAt,48));
 await step(editor.cookie,'rework',400,'refusal');
 await step(editor.cookie,'rework',200,'clarification');flowOrder=await step(returnOperator.cookie,'extra');assert.equal(flowOrder.round,2);assert.equal(flowOrder.refusalHandoffAt,refusalHandoffAt);assert.ok(flowOrder.finalHandoffAt);
 await step(editor.cookie,'rework',400,'refusal');await step(editor.cookie,'refused');
 console.log('Return workflow: cancellation denied before return in each stage; second return permits cancellation.');
 const redemptionLead=await fixture('redemption-lead',undefined,'redemption');
 db.prepare("UPDATE employees SET data=json_set(data,'$.canCreateRedemptionStaff',json('true')) WHERE id=?").run(redemptionLead.e.id);
 const redemptionOrdinary=await fixture('redemption-ordinary',undefined,'redemption');
 // Card details expose the client phone only to redemption staff, not operators or list responses.
 assert.equal((await call('/api/redemption',{cookie:redemptionOrdinary.cookie})).status,200);
 const detailOperator=await fixture('redemption-detail-operator');
 const detailOrder={id:'redemption-details',clientId:'c-one',manager:detailOperator.e.id,status:'shipping',delivery:'cdek_pickup',items:[],createdAt:new Date().toISOString(),address:'Recipient home',cdekTariff:{deliveryPoint:{code:'TEST',address:'Pickup address'}}};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(detailOrder.id,detailOrder.clientId,JSON.stringify(detailOrder));
 db.prepare('INSERT INTO redemption_entries(order_id,entered_at,data) VALUES(?,?,?)').run(detailOrder.id,detailOrder.createdAt,'{}');
 const detailUrl='/api/redemption?id='+detailOrder.id;
 const creationEvent={id:'CC-ORDER-test-detail',clientId:detailOrder.clientId,orderId:detailOrder.id,at:detailOrder.createdAt,actor:'Первоначальный оператор',text:'Создана карточка из CRMCalls · СМ СРМ'};
 db.prepare('INSERT INTO events(id,client_id,order_id,at,data) VALUES(?,?,?,?,?)').run(creationEvent.id,creationEvent.clientId,creationEvent.orderId,creationEvent.at,JSON.stringify(creationEvent));
 assert.equal((await call(detailUrl,{cookie:redemptionOrdinary.cookie})).data.rows[0].orderCreatedBy,'Псевдоним не указан');
 db.prepare("UPDATE employees SET data=json_set(data,'$.alias','Автор теста') WHERE id=?").run(detailOperator.e.id);
 db.prepare("UPDATE events SET data=json_set(data,'$.actorId',?) WHERE id=?").run(detailOperator.e.id,creationEvent.id);
 assert.equal((await call(detailUrl,{cookie:redemptionOrdinary.cookie})).data.rows[0].orderCreatedBy,'Автор теста');
 const futureDate=new Date(Date.now()+3*86400000).toISOString().slice(0,10),oldDate=new Date(Date.now()-86400000).toISOString();
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...detailOrder,testOnly:true,cdekStorageUntil:futureDate}),detailOrder.id);
 db.prepare('UPDATE redemption_entries SET data=? WHERE order_id=?').run(JSON.stringify({action:'date',result:'date',resultDate:futureDate,dateConfirmation:'confirmed',dateConfirmedAt:oldDate,author:'Earlier result'}),detailOrder.id);
 assert(!(await call('/api/redemption',{cookie:redemptionOrdinary.cookie})).data.rows.some(r=>r.order_id===detailOrder.id),'Future confirmed order stays out of the working queue');
 for(const cookie of [redemptionOrdinary.cookie,cookies.admin]){const allOrders=await call('/api/redemption?tab=all',{cookie});assert.equal(allOrders.status,200,allOrders.text);assert(allOrders.data.rows.some(r=>r.order_id===detailOrder.id));assert(!allOrders.data.rows.some(r=>r.phone||r.clientPhone));}
 const searchHead=await fixture('redemption-search-head','1','department_head');
 for(const cookie of [detailOperator.cookie,searchHead.cookie]){const found=await call('/api/redemption?tab=all',{cookie});assert.equal(found.status,200,found.text);assert(found.data.rows.some(r=>r.order_id===detailOrder.id));assert(!found.data.rows.some(r=>r.phone||r.clientPhone));}
 const unrelatedOperator=await fixture('redemption-search-unrelated','2');
 assert(!(await call('/api/redemption?tab=all',{cookie:unrelatedOperator.cookie})).data.rows.some(r=>r.order_id===detailOrder.id),'Project-wide search preserves operator ownership');
 const unrelatedHead=await fixture('redemption-search-other-head','2','department_head');
 const scopedSearch=await call('/api/redemption?tab=all',{cookie:unrelatedHead.cookie});
 assert.equal(scopedSearch.status,200,scopedSearch.text);
 assert.equal(scopedSearch.data.rows.some(r=>r.order_id===detailOrder.id),scopedSearch.data.config.headsAll);
 assert(Number.isFinite(scopedSearch.data.headScopeMs));
 assert.equal((await call('/api/redemption',{cookie:redemptionOrdinary.cookie,body:{operation:'heads',value:false}})).status,403);
 db.prepare('UPDATE redemption_entries SET data=? WHERE order_id=?').run(JSON.stringify({action:'date',result:'delivered',lastDay:oldDate.slice(0,10)}),detailOrder.id);
 for(const cookie of [cookies.admin,detailOperator.cookie,searchHead.cookie])assert((await call('/api/redemption?tab=all',{cookie})).data.rows.some(r=>r.order_id===detailOrder.id),'Completed older orders remain searchable');
 db.prepare('UPDATE redemption_entries SET data=? WHERE order_id=?').run(JSON.stringify({action:'date',result:'date',resultDate:futureDate,dateConfirmation:'confirmed',dateConfirmedAt:oldDate,author:'Earlier result'}),detailOrder.id);
 let version=db.prepare('SELECT version FROM redemption_entries WHERE order_id=?').get(detailOrder.id).version;
 const replacement={id:detailOrder.id,version,action:'courier',result:'courier',comment:'Changed after project-wide search'};
 await setRedemptionClock(server,'00:00');
 for(const cookie of [cookies.admin,detailOperator.cookie,searchHead.cookie,redemptionOrdinary.cookie]){
  const read=await call('/api/redemption?tab=all',{cookie});assert.equal(read.status,200);assert.equal(read.data.closed,true);
  const write=await call('/api/redemption',{cookie,body:{...replacement,replaceConfirmed:true}});
  assert.equal(write.status,400);assert.match(write.data.error,/только для просмотра/);
 }
 assert.equal(db.prepare('SELECT version FROM redemption_entries WHERE order_id=?').get(detailOrder.id).version,version);
 await setRedemptionClock(server,'08:00');
 assert.equal((await call('/api/redemption',{cookie:redemptionOrdinary.cookie,body:replacement})).status,400,'Future result replacement still needs confirmation');
 const changedResult=await call('/api/redemption',{cookie:redemptionOrdinary.cookie,body:{...replacement,replaceConfirmed:true}});assert.equal(changedResult.status,200,changedResult.text);
 assert.equal(JSON.parse(db.prepare('SELECT data FROM redemption_entries WHERE order_id=?').get(detailOrder.id).data).result,'courier');
 assert(db.prepare("SELECT id FROM redemption_history WHERE order_id=? AND json_extract(data,'$.resultDate')=?").get(detailOrder.id,futureDate),'Prior scheduled result remains in history');

 await setRedemptionClock(server,null);
 const buyerDetails=await call(detailUrl,{cookie:redemptionOrdinary.cookie});assert.equal(buyerDetails.status,200,buyerDetails.text);
 assert.equal(buyerDetails.data.rows[0].deliveryAddress,'Pickup address');assert.equal(buyerDetails.data.rows[0].clientPhone,'+79990000001');
 const operatorDetails=await call(detailUrl,{cookie:detailOperator.cookie});assert.equal(operatorDetails.status,200,operatorDetails.text);assert.equal(operatorDetails.data.rows[0].clientPhone,undefined);
 assert(!(await call('/api/redemption',{cookie:redemptionOrdinary.cookie})).data.rows.some(r=>r.clientPhone));
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...detailOrder,delivery:'cdek_courier'}),detailOrder.id);
 assert.equal((await call(detailUrl,{cookie:redemptionOrdinary.cookie})).data.rows[0].deliveryAddress,'Recipient home');
 db.prepare('DELETE FROM redemption_history WHERE order_id=?').run(detailOrder.id);db.prepare('DELETE FROM redemption_entries WHERE order_id=?').run(detailOrder.id);db.prepare('DELETE FROM orders WHERE id=?').run(detailOrder.id);
 const redemptionInput={...staff[1],id:undefined,name:'Fixture redemption-created',login:'redemption-created',role:'admin',department:undefined,canCreateRedemptionStaff:true,password,accessEnabled:true};
 const redemptionCreated=await call('/api/crm',{cookie:redemptionLead.cookie,body:{action:'saveEmployee',employee:redemptionInput}});
 assert.equal(redemptionCreated.status,200,redemptionCreated.text);
 const redemptionNew=redemptionCreated.data.state.employees.find(e=>e.login==='redemption-created');
 assert.equal(redemptionNew.accessEnabled,true);assert.equal(redemptionNew.hasPassword,true);
 assert.equal(redemptionNew.role,'redemption');assert.equal(redemptionNew.department,undefined);assert.equal(redemptionNew.canCreateRedemptionStaff,undefined);
 assert.equal((await login('redemption-created')).status,200);
 for(const cookie of [redemptionOrdinary.cookie,(await login('redemption-created')).headers.get('set-cookie').split(';')[0]])assert.equal((await call('/api/crm',{cookie,body:{action:'saveEmployee',employee:{...redemptionInput,login:'denied'}}})).status,400);
 assert.equal((await call('/api/crm',{cookie:redemptionLead.cookie,body:{action:'saveEmployee',id:staff[0].id,version:1,employee:redemptionInput}})).status,400);
 assert.equal((await call('/api/crm',{cookie:redemptionLead.cookie,body:{action:'deleteEmployee',id:redemptionNew.id,version:1,mode:'release'}})).status,400);
 const chief=await fixture('chief-logistic',undefined,'chief_logistic');
 const dispatchCourier=await fixture('dispatch-courier',undefined,'courier'),strangerCourier=await fixture('stranger-courier',undefined,'courier');
 for(const [delivery,section] of [['moscow_courier','moscow'],['russian_post','post']]){
  const id='manual-'+delivery,clientId='one-c-confirm';
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(id,clientId,JSON.stringify({...flow,id,clientId,status:'confirm',delivery,address:'101000, Москва, ул. Тестовая, дом 1',addressParts:undefined,items:[{name:'Test',quantity:1,price:1}]}));
  async function manualStep(to,expected=200,cookie=editor.cookie){const version=db.prepare('SELECT version FROM orders WHERE id=?').get(id).version;const r=await call('/api/crm',{cookie,body:{action:'transition',id,version,to,...checkedHandoff(db,id),reason:'Test',courierId:dispatchCourier.e.id}});assert.equal(r.status,expected,r.text);return JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(id).data);}
  if(delivery==='moscow_courier')await manualStep('check',400);else await manualStep('extra',400);await manualStep('refused',400);
  let saved=await manualStep(delivery==='moscow_courier'?'packing':'check');assert.equal(saved.adminReviewedAt,undefined);assert.ok(saved.confirmedAt);assert.equal(saved.finalHandoffAt,undefined);
  await manualStep('refused',400);if(delivery==='russian_post'){await manualStep('packing',400);saved=await manualStep('packing',200,cookies.admin);assert.ok(saved.adminReviewedAt);}assert.equal(saved.delivery,delivery);assert.equal(saved.cdekTariff,undefined);assert.equal(saved.manualDeliveryCost,undefined);assert.equal(saved.packingWaybillAt,undefined);
  if(delivery==='moscow_courier'){
   const version=db.prepare('SELECT version FROM orders WHERE id=?').get(id).version;
   const fee=await call('/api/crm',{cookie:editor.cookie,body:{action:'saveOrder',id,version,changes:[{action:'saveCourierReward',amount:600}]}});
   assert.equal(fee.status,200,fee.text);
  }
  await manualStep('shipping',400);
  const version=db.prepare('SELECT version FROM orders WHERE id=?').get(id).version;
  assert.equal((await call('/api/crm',{cookie:editor.cookie,body:{action:'markPackingWaybill',id,version}})).status,200);
  saved=await manualStep('shipping');assert.equal(saved.status,delivery==='moscow_courier'?'packing':'shipping');if(delivery==='russian_post')assert.ok(saved.shippedAt);else assert.equal(saved.shippedAt,undefined);
  await manualStep('shipping',400);
  async function receive(expected,amount){const version=db.prepare('SELECT version FROM orders WHERE id=?').get(id).version;const r=await call('/api/crm',{cookie:editor.cookie,body:{action:'receivePayment',id,version,amount}});assert.equal(r.status,expected,r.text);return JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(id).data);}
  await receive(400);
  if(delivery==='russian_post')saved=await manualStep('redeemed');
  else {
   await manualStep('redeemed',400);
   let courierView=(await call('/api/crm',{cookie:dispatchCourier.cookie})).data;
   assert.equal(courierBalance(courierView.orders,dispatchCourier.e.id).pending,1);
   assert.equal(courierBalance(courierView.orders,dispatchCourier.e.id).total,0);
   const beforeAccept=db.prepare('SELECT version FROM orders WHERE id=?').get(id).version;
   assert.equal((await call('/api/crm',{cookie:dispatchCourier.cookie,body:{action:'courierOutcome',id,version:beforeAccept,to:'redeemed',confirmed:true}})).status,400);
   const acceptance={action:'courierAccept',id,version:beforeAccept,confirmed:true};
   assert.equal((await call('/api/crm',{cookie:strangerCourier.cookie,body:acceptance})).status,400);
   const accepted=await call('/api/crm',{cookie:dispatchCourier.cookie,body:acceptance});assert.equal(accepted.status,200,accepted.text);
   assert.ok(accepted.data.state.orders.find(o=>o.id===id).courier.acceptedAt);
   assert.equal(courierBalance(accepted.data.state.orders,dispatchCourier.e.id).parcels,1);
   assert.equal((await call('/api/crm',{cookie:dispatchCourier.cookie,body:acceptance})).status,400);
   const confirmVersion=db.prepare('SELECT version FROM orders WHERE id=?').get(id).version;
   const confirmDelivery=await call('/api/crm',{cookie:dispatchCourier.cookie,body:{action:'courierWorkflow',operation:'confirm',id,version:confirmVersion}});assert.equal(confirmDelivery.status,200,confirmDelivery.text);
   const version=db.prepare('SELECT version FROM orders WHERE id=?').get(id).version;
   const body={action:'courierOutcome',id,version,to:'redeemed',confirmed:true};
   assert.equal((await call('/api/crm',{cookie:strangerCourier.cookie,body})).status,400);
   assert.equal((await call('/api/crm',{cookie:editor.cookie,body})).status,400);
   assert.equal((await call('/api/crm',{cookie:dispatchCourier.cookie,body:{...body,action:'updateOrder',items:[]}})).status,403);
   assert.equal((await call('/api/crm',{cookie:dispatchCourier.cookie,body:{...body,confirmed:false}})).status,400);
   const paid=await call('/api/crm',{cookie:dispatchCourier.cookie,body});assert.equal(paid.status,200,paid.text);
   assert.equal(courierBalance(paid.data.state.orders,dispatchCourier.e.id).cash,1);
   assert.equal((await call('/api/crm',{cookie:dispatchCourier.cookie,body})).status,400);
   assert.equal((await call('/api/crm',{cookie:returnOperator.cookie})).data.orders.find(o=>o.id===id).status,'redeemed');
   saved=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(id).data);
  }
  assert.ok(saved.redeemedAt);
  const paidAt=saved.redeemedAt;
  saved=await receive(200,delivery==='moscow_courier'?99999:undefined);assert.equal(saved.status,'redeemed');assert.equal(saved.redeemedAt,paidAt);assert.ok(saved.paymentReceivedAt);assert.equal(saved.paymentReceivedBy,editor.e.id);assert.equal(saved.paymentReceipt.amount,1);assert.equal(saved.paymentReceipt.receivedByName,editor.e.name);assert.equal(saved.paymentReceipt.delivery,delivery);assert.equal(saved.paymentReceipt.operatorLogin,JSON.parse(db.prepare("SELECT data FROM employees WHERE id=?").get(saved.manager).data).login);
  const receiptEvent=JSON.parse(db.prepare('SELECT data FROM events WHERE order_id=? ORDER BY at DESC LIMIT 1').get(id).data);
  assert.match(receiptEvent.text,/Приём оплаты:/,'history retains full payment change');
  for(const row of db.prepare('SELECT data FROM reminders WHERE employee_id=?').all(saved.manager))assert.doesNotMatch(row.data,/Приём оплаты:|Логин оператора:/,'history details are not broadcast as notifications');
  await receive(400);
 }

 assert.equal(courierBalance((await call('/api/crm',{cookie:dispatchCourier.cookie})).data.orders,dispatchCourier.e.id).total,0);
 const courierReturnId='courier-return';
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(courierReturnId,'one-c-confirm',JSON.stringify({...flow,id:courierReturnId,clientId:'one-c-confirm',status:'packing',delivery:'moscow_courier',address:'101000, Москва, ул. Тестовая, дом 1',addressParts:undefined,packingWaybillAt:new Date().toISOString(),items:[{name:'Test',quantity:1,price:1}]}));
 async function courierAction(cookie,body,expected=200){const version=db.prepare('SELECT version FROM orders WHERE id=?').get(courierReturnId).version;const r=await call('/api/crm',{cookie,body:{id:courierReturnId,version,...body}});assert.equal(r.status,expected,r.text);return r;}
 await courierAction(editor.cookie,{action:'saveOrder',changes:[{action:'saveCourierReward',amount:600}]});
 await courierAction(editor.cookie,{action:'transition',to:'shipping'},400);
 await courierAction(editor.cookie,{action:'transition',to:'shipping',courierId:editor.e.id},400);
 db.prepare("UPDATE employees SET data=json_set(data,'$.role','operator') WHERE id=?").run(strangerCourier.e.id);
 await courierAction(editor.cookie,{action:'transition',to:'shipping'});
 assert.equal(JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(courierReturnId).data).courier.id,dispatchCourier.e.id);
 db.prepare("UPDATE employees SET data=json_set(data,'$.role','courier') WHERE id=?").run(strangerCourier.e.id);
 await courierAction(editor.cookie,{action:'updateDelivery',delivery:'russian_post'},400);
 assert.equal((await call('/api/crm',{cookie:cookies.admin,body:{action:'deleteEmployee',id:dispatchCourier.e.id,version:1,mode:'release'}})).status,400);
 await courierAction(dispatchCourier.cookie,{action:'returnToWarehouse'},403);
 await courierAction(dispatchCourier.cookie,{action:'receivePayment'},403);
 await courierAction(dispatchCourier.cookie,{action:'courierOutcome',to:'returned',confirmed:true,reason:'Client refused'},400);
 await courierAction(dispatchCourier.cookie,{action:'courierAccept',confirmed:false},400);
 await courierAction(dispatchCourier.cookie,{action:'courierAccept',confirmed:true});
 await courierAction(dispatchCourier.cookie,{action:'courierAccept',confirmed:true},400);
 await courierAction(dispatchCourier.cookie,{action:'courierWorkflow',operation:'confirm'});
 await courierAction(dispatchCourier.cookie,{action:'courierOutcome',to:'returned',confirmed:true,reason:''},400);
 const stockBeforeReturn=db.prepare("SELECT available FROM product_stock WHERE id='return-product'").get().available;
 const returned=await courierAction(dispatchCourier.cookie,{action:'courierOutcome',to:'returned',confirmed:true,reason:'Client refused'});
 assert.equal(courierBalance(returned.data.state.orders,dispatchCourier.e.id).parcels,1);
 assert.equal(db.prepare("SELECT available FROM product_stock WHERE id='return-product'").get().available,stockBeforeReturn);
 assert.equal((await call('/api/crm',{cookie:returnOperator.cookie})).data.orders.find(o=>o.id===courierReturnId).status,'returned');
 await courierAction(editor.cookie,{action:'returnToWarehouse'});
 assert.equal(db.prepare("SELECT available FROM product_stock WHERE id='return-product'").get().available,stockBeforeReturn+1);
 await courierAction(editor.cookie,{action:'returnToWarehouse'},400);
 assert.equal(courierBalance((await call('/api/crm',{cookie:dispatchCourier.cookie})).data.orders,dispatchCourier.e.id).total,0);
 console.log('Courier: assignment, scoped mobile data, payment, return, warehouse stock and settlement passed.');
 console.log('Manual routes: Moscow confirms after parcel acceptance; Post uses extra confirmation; cancellation blocked before return.');
 const legacyReturnCash=db.prepare('SELECT count(*) n FROM cash_operations').get().n;
 for(const delivery of ['russian_post','moscow_courier']){
  const oid='legacy-physical-return-'+delivery;
  const baseOrder=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(courierReturnId).data);
  const order={...baseOrder,id:oid,delivery,status:'returned',courier:undefined,warehouseReturnedAt:undefined,legacyLv:{trial:false,orderId:oid,importedAt:new Date().toISOString()},items:[{name:'ИТОГО',quantity:1,price:100},{name:'Test',quantity:2,price:0}]};
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(oid,order.clientId,JSON.stringify(order));
  const version=()=>db.prepare('SELECT version FROM orders WHERE id=?').get(oid).version;
  const request=async(cookie,extra={},expected=200)=>{const r=await call('/api/crm',{cookie,body:{action:'returnToWarehouse',id:oid,version:version(),...extra}});assert.equal(r.status,expected,r.text);return r;};
  const before=db.prepare("SELECT available FROM product_stock WHERE id='return-product'").get().available;
  await request(returnOperator.cookie,{confirmed:true},400);
  await request(editor.cookie,{},400);
  const bad={...order,id:oid+'-bad',items:[...order.items,{name:'Missing physical product',quantity:1,price:0}]};
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(bad.id,bad.clientId,JSON.stringify(bad));
  const failed=await call('/api/crm',{cookie:editor.cookie,body:{action:'returnToWarehouse',id:bad.id,version:db.prepare('SELECT version FROM orders WHERE id=?').get(bad.id).version,confirmed:true}});
  assert.equal(failed.status,400);assert.equal(JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(bad.id).data).warehouseReturnedAt,undefined);
  await request(editor.cookie,{confirmed:true,version:version()-1},400);
  assert.equal(db.prepare("SELECT available FROM product_stock WHERE id='return-product'").get().available,before);
  await request(editor.cookie,{confirmed:true});
  assert.equal(db.prepare("SELECT available FROM product_stock WHERE id='return-product'").get().available,before+2);
  assert.equal(db.prepare('SELECT count(*) n FROM stock_movements WHERE id=?').get('legacy-return:'+oid+':return-product').n,1);
  await request(editor.cookie,{confirmed:true},400);
  assert.equal(db.prepare("SELECT available FROM product_stock WHERE id='return-product'").get().available,before+2);
 }
 assert.equal(db.prepare('SELECT count(*) n FROM cash_operations').get().n,legacyReturnCash);
 console.log('Legacy Post/Moscow physical returns: role, confirmation, stale version, one stock credit and unchanged cash passed.');
 const historicCashCount=db.prepare('SELECT count(*) n FROM cash_operations').get().n;
 for(const delivery of ['russian_post','moscow_courier']){
  const id='historic-paid-'+delivery;
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(id,'one-c-confirm',JSON.stringify({...flow,id,clientId:'one-c-confirm',status:'redeemed',delivery,items:[],courier:undefined,paymentReceivedAt:undefined,priorPremiumPaid:{at:new Date().toISOString(),source:'Explicit historical confirmation',paymentAccepted:true}}));
  const version=db.prepare('SELECT version FROM orders WHERE id=?').get(id).version;
  for(const person of [editor,chief])assert.equal((await call('/api/crm',{cookie:person.cookie,body:{action:'receivePayment',id,version}})).status,400);
 }
 assert.equal(db.prepare('SELECT count(*) n FROM cash_operations').get().n,historicCashCount,'Historical acceptance cannot create a cash receipt');
 console.log('Historical manual acceptance blocks a second cash receipt for logistics and chief.');
 const editId='one-o-confirm';
 assert.equal((await call('/api/crm',{cookie:editor.cookie,body:{action:'updateOrder',id:editId,version:2,items:[{name:'Injected',quantity:1,price:1}]}})).status,400);
 for(const state of ['creating','ready']){
  db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('cdek-shipment-'+editId,JSON.stringify({state,number:'test-number'}));
  for(const action of ['updateOrder','updateWaybillComment'])assert.equal((await call('/api/crm',{cookie:editor.cookie,body:{action,id:editId,version:2,address:'Blocked',text:'Blocked'}})).status,400,state+' '+action);
 }
 assert.equal(JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(editId).data).address,'Corrected address');
 console.log('Logistic edits passed: every status, basket protected outside assembly, exported and in-flight shipment guards.');
 const courier=await fixture('courier',undefined,'courier');
 const chiefState=await call('/api/crm',{cookie:chief.cookie});assert.equal(chiefState.status,200);assert.ok(chiefState.data.employees.some(e=>e.id===editor.e.id&&e.hasPassword));
 for(const e of [staff[0],staff[1],chief.e])assert.equal((await call('/api/crm',{cookie:chief.cookie,body:{action:'saveEmployee',id:e.id,version:1,employee:{...e,accessEnabled:false}}})).status,400);
 const created=await call('/api/crm',{cookie:chief.cookie,body:{action:'saveEmployee',employee:{...staff[1],id:undefined,name:'Fixture chief-created',login:'chief-created',role:'admin',accessEnabled:false}}});assert.equal(created.status,200,created.text);const managed=created.data.state.employees.find(e=>e.login==='chief-created');assert.equal(managed.role,'logistic');assert.equal(managed.department,undefined);
 assert.equal((await call('/api/crm',{cookie:editor.cookie,body:{action:'saveEmployee',employee:{...staff[1],login:'forbidden'}}})).status,400);
 assert.equal((await call('/api/crm',{cookie:chief.cookie,body:{action:'deleteEmployee',id:managed.id,version:managed.version,mode:'release'}})).status,400);
 assert.equal((await call('/api/warehouse',{cookie:chief.cookie})).status,200);
 const courierState=await call('/api/crm',{cookie:courier.cookie});assert.equal(courierState.status,200);assert.equal(courierState.data.orders.length,0);assert.equal(courierState.data.clients.length,0);assert.deepEqual(courierState.data.employees.map(e=>e.id),[courier.e.id]);
 assert.equal((await call('/api/warehouse',{cookie:courier.cookie})).status,403);
 assert.equal((await call('/api/crm',{cookie:courier.cookie,body:{action:'saveEmployee',employee:{...staff[1],login:'forbidden'}}})).status,403);

 const cashHead=await fixture('cash-head','1','department_head');
 async function cash(cookie,body){return call('/api/cash',{cookie,body});}
 assert.equal((await cash(editor.cookie)).status,403);assert.equal((await cash(courier.cookie)).status,403);
 assert.equal((await cash(returnOperator.cookie)).status,403);
 assert.equal((await cash(chief.cookie)).data.balance,200,'Both delivery receipts credited chief, not accepting logistic');
 const date=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
 const add={action:'create',operation:{id:crypto.randomUUID(),kind:'add',amount:1000,date,purpose:'Opening cash'}};
 let cashResult=await cash(cookies.admin,add);assert.equal(cashResult.status,200,cashResult.text);assert.equal(cashResult.data.balance,100000);
 assert.equal((await cash(cookies.admin,add)).data.balance,100000,'Retry cannot duplicate cash');
 assert.equal((await cash(cookies.admin,{...add,operation:{...add.operation,amount:2000}})).status,400);
 for(const amount of [-1,0,0.001])assert.equal((await cash(cookies.admin,{...add,operation:{...add.operation,id:crypto.randomUUID(),amount}})).status,400);
 const cashTransfer={action:'create',operation:{id:crypto.randomUUID(),kind:'transfer',amount:300,date,purpose:'Перевод другому сотруднику',recipient:cashHead.e.id}};
 cashResult=await cash(cookies.admin,cashTransfer);assert.equal(cashResult.status,200,cashResult.text);assert.equal(cashResult.data.balance,70000);
 let incoming=await cash(cashHead.cookie);assert.equal(incoming.data.balance,0);assert.equal(incoming.data.operations.length,1);assert.equal(incoming.data.operations[0].accepted_at,null);assert.ok(!incoming.text.includes('manual-russian_post'));
 const overview=await call('/api/cash?scope=all',{cookie:cookies.admin});assert.equal(overview.status,200,overview.text);assert.ok(overview.data.accounts.every(a=>['admin','department_head','chief_logistic','courier'].includes(a.role)));assert.ok(!overview.data.accounts.some(a=>a.id===editor.e.id));
 assert.ok(overview.data.accounts.some(a=>a.id===dispatchCourier.e.id&&a.balance===0&&a.accountable===0));
 const courierHistory=await call('/api/cash?employeeId='+dispatchCourier.e.id,{cookie:cookies.admin});assert.equal(courierHistory.status,200);assert.equal(courierHistory.data.courierOrders.length,2);
 const headCash=overview.data.accounts.find(a=>a.id===cashHead.e.id);assert.equal(headCash.balance,0);assert.equal(headCash.pending,30000);assert.equal(headCash.name,cashHead.e.name);
 const adminHistory=await call('/api/cash?employeeId='+cashHead.e.id,{cookie:cookies.admin});assert.equal(adminHistory.status,200);assert.equal(adminHistory.data.operations.length,1);assert.equal(adminHistory.data.operations[0].id,cashTransfer.operation.id);
 for(const cookie of [cashHead.cookie,chief.cookie,editor.cookie])for(const query of ['scope=all','employeeId='+cashHead.e.id])assert.equal((await call('/api/cash?'+query,{cookie})).status,403);
 assert.equal((await call('/api/cash?employeeId='+cashHead.e.id,{cookie:cookies.admin,body:add})).status,403);

 assert.equal((await cash(chief.cookie,{action:'accept',id:cashTransfer.operation.id})).status,400);
 incoming=await cash(cashHead.cookie,{action:'accept',id:cashTransfer.operation.id});assert.equal(incoming.data.balance,30000);assert.ok(incoming.data.operations[0].accepted_at);
 {
  const path='/api/finance-journal?area=cash';
  assert.equal((await call(path+'&actorId=admin',{cookie:cashHead.cookie})).status,403);
  const audit=await call(path,{cookie:cookies.admin});assert.equal(audit.status,200,audit.text);
  const movement=id=>audit.data.rows.find(r=>r.id===id+':'+cashTransfer.operation.id);
  assert.match(movement('operation').author,/Test admin/);
  assert.equal(movement('operation').changes[0].after,'−300 ₽');
  assert.ok(movement('accepted').author.includes(cashHead.e.name));
  assert.equal(movement('accepted').changes[0].after,'+300 ₽');
  assert.equal(audit.data.rows.filter(r=>r.note?.includes('Opening cash')).length,1);
  assert.ok(audit.data.rows.every(r=>r.area==='cash'));
 }
 const confirmedCash=(await call('/api/cash?scope=all',{cookie:cookies.admin})).data.accounts.find(a=>a.id===cashHead.e.id);assert.equal(confirmedCash.balance,30000);assert.equal(confirmedCash.pending,0);
 assert.equal((await cash(cashHead.cookie,{action:'accept',id:cashTransfer.operation.id})).data.balance,30000);
 {
  const before=(await cash(cookies.admin)).data;
  const transfer=(await cash(cashHead.cookie)).data;
  const mark=(id,employeeId)=>db.prepare('INSERT OR REPLACE INTO settings(id,data) VALUES(?,?)').run('cash-balance-adjustment:'+id,JSON.stringify({employeeId}));
  mark(add.operation.id,cashHead.e.id);
  assert.deepEqual((await cash(cookies.admin)).data.operations,before.operations);
  mark(add.operation.id,'admin');
  mark(cashTransfer.operation.id,cashHead.e.id);
  const expected=before.operations.filter(o=>o.id!==add.operation.id);
  assert.ok(expected.some(o=>o.id===cashTransfer.operation.id));
  assert.equal(expected.length,before.operations.length-1);
  for(const response of [await cash(cookies.admin),await cash(cookies.admin,add)]){
   assert.equal(response.status,200,response.text);
   assert.equal(response.data.balance,before.balance);
   assert.deepEqual(response.data.operations,expected);
  }
  assert.deepEqual((await cash(cashHead.cookie)).data,transfer);
  assert.deepEqual((await call('/api/cash?employeeId=admin',{cookie:cookies.admin})).data.operations,before.operations);
  for(const id of [add.operation.id,cashTransfer.operation.id])db.prepare('DELETE FROM settings WHERE id=?').run('cash-balance-adjustment:'+id);
  assert.deepEqual((await cash(cookies.admin)).data.operations,before.operations);
 }
 const spend={action:'create',operation:{id:crypto.randomUUID(),kind:'spend',amount:800,date,purpose:'Зарплата'}};
 assert.equal((await cash(cookies.admin,spend)).status,200);assert.equal((await cash(cookies.admin)).data.balance,-10000);
 const spends=await Promise.all([1,2].map(()=>cash(cookies.admin,{...spend,operation:{...spend.operation,id:crypto.randomUUID(),amount:500}})));
 assert.deepEqual(spends.map(x=>x.status).sort(),[200,200]);assert.equal((await cash(cookies.admin)).data.balance,-110000);
 assert.equal((await call('/api/cash?actorId='+cashHead.e.id,{cookie:cookies.admin})).status,403);
 let remaining=30000;
 for(const purpose of cashSpendPurposes){
  const expense={action:'create',operation:{id:crypto.randomUUID(),kind:'spend',amount:10,date,purpose}};
  remaining-=1000;
  const result=await cash(cashHead.cookie,expense);assert.equal(result.status,200,result.text);assert.equal(result.data.balance,remaining);assert.ok(result.data.operations.some(o=>o.id===expense.operation.id&&o.purpose===purpose));
  assert.equal((await cash(cashHead.cookie,expense)).data.balance,remaining);
 }
 const customExpense={action:'create',operation:{id:crypto.randomUUID(),kind:'spend',amount:100,date,purpose:'  Ремонт принтера  '}};
 const customResult=await cash(cashHead.cookie,customExpense);assert.equal(customResult.status,200,customResult.text);assert.equal(customResult.data.balance,remaining-10000);assert.ok(customResult.data.operations.some(o=>o.id===customExpense.operation.id&&o.purpose==='Ремонт принтера'));
 assert.equal((await cash(cashHead.cookie,customExpense)).data.balance,remaining-10000,'Custom expense retry must not spend twice');
 const beforeInvalidReasons=(await cash(cashHead.cookie)).data;
 for(const kind of ['add','spend'])for(const purpose of [undefined,'','   ',' \t\n ', 'x'.repeat(501)]){
  const invalid=await cash(cashHead.cookie,{...customExpense,operation:{...customExpense.operation,id:crypto.randomUUID(),kind,purpose}});assert.equal(invalid.status,400,invalid.text);
  if(purpose===undefined||!purpose.trim())assert.match(invalid.data.error,/Укажите причину операции/);
 }
 const afterInvalidReasons=(await cash(cashHead.cookie)).data;
 assert.equal(afterInvalidReasons.balance,beforeInvalidReasons.balance,'Invalid reasons must not change the balance');
 assert.equal(afterInvalidReasons.operations.length,beforeInvalidReasons.operations.length,'Invalid reasons must not create any receipt or expense');
 const expenseHistory=await call('/api/cash?employeeId='+cashHead.e.id,{cookie:cookies.admin});assert.ok(expenseHistory.data.operations.some(o=>o.id===customExpense.operation.id&&o.purpose==='Ремонт принтера'));
 const cashNoticeId='cash:'+customExpense.operation.id+':created';
 let cashNotices=(await call('/api/crm',{cookie:cookies.admin})).data.reminders;
 assert.ok(cashNotices.some(r=>r.id===cashNoticeId&&r.kind==='cash-change'));
 assert.ok(!(await call('/api/crm',{cookie:cashHead.cookie})).data.reminders.some(r=>r.id===cashNoticeId),'Cash notices are admin-only');
 assert.equal((await call('/api/crm',{cookie:cashHead.cookie,body:{action:'readReminder',id:cashNoticeId,acknowledge:true}})).status,400);
 assert.equal((await call('/api/crm',{cookie:cookies.admin,body:{action:'readReminder',id:cashNoticeId}})).status,200);
 assert.ok((await call('/api/crm',{cookie:cookies.admin})).data.reminders.some(r=>r.id===cashNoticeId),'Opening never acknowledges cash');
 const cashBeforeAck=JSON.stringify(db.prepare('SELECT * FROM cash_operations ORDER BY id').all());
 assert.equal((await call('/api/crm',{cookie:cookies.admin,body:{action:'readReminder',id:cashNoticeId,acknowledge:true}})).status,200);
 for(let i=0;i<2;i++)assert.ok(!(await call('/api/crm',{cookie:cookies.admin})).data.reminders.some(r=>r.id===cashNoticeId),'Cash acknowledgement persists');
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM cash_operations ORDER BY id').all()),cashBeforeAck,'Acknowledgement does not modify cash');

 console.log('Cash purposes: all ten choices, custom text, trimming, history, empty/long text validation and idempotent retries passed.');
 console.log('Cash: delivery receipts, private balances, pending transfers, confirmation, retries, insufficient funds and concurrent spending passed.');
 console.log('Chief logistics and courier: scoped employee management, no role escalation, logistics access and courier isolation passed.');

 const reminderActor=await fixture('reminder-operator');records('reminder-operator');
 const reminderOrder='reminder-operator-o-draft';
 for(let i=0;i<25;i++){
  const o=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(reminderOrder).data);
  o.contact='callback';o.due=new Date(Date.now()+86400000+i*60000).toISOString();o.updatedAt=new Date(Date.now()+i*60000).toISOString();
  db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(o),reminderOrder);
  assert.equal((await call('/api/crm',{cookie:reminderActor.cookie})).status,200);
 }
 let reminderState=(await call('/api/crm',{cookie:reminderActor.cookie})).data;
 assert.equal(reminderState.reminders.length,22);
 const reminderId=reminderState.reminders[0].id;
 assert.equal((await call('/api/crm',{cookie:reminderActor.cookie,body:{action:'readReminder',id:reminderId}})).status,200);
 reminderState=(await call('/api/crm',{cookie:reminderActor.cookie})).data;
 assert.ok(reminderState.reminders[0].readAt);assert.equal(reminderState.reminders.length,22);
 const unreadId=reminderState.reminders[1].id;
 await call('/api/crm',{cookie:chief.cookie,body:{action:'readReminder',id:unreadId}});
 assert.equal((await call('/api/crm',{cookie:reminderActor.cookie})).data.reminders.find(r=>r.id===unreadId).readAt,undefined);
 db.prepare("UPDATE orders SET data=json_set(data,'$.due','','$.status','confirm') WHERE id=?").run(reminderOrder);
 reminderState=(await call('/api/crm',{cookie:reminderActor.cookie})).data;
 assert.equal(reminderState.reminders.length,20);assert.ok(reminderState.reminders.find(r=>r.id===reminderId).readAt);
 assert.ok(!(await call('/api/crm',{cookie:chief.cookie})).data.reminders.some(r=>r.id===reminderId));
 console.log('Reminders: 20 history plus active call and draft, read persistence, rescheduled-call history and employee isolation passed.');
 const colleague=await fixture('shared-reminder-logistic','1','logistic');
 colleague.e.name='Shared reminder colleague';
 db.prepare('UPDATE employees SET data=? WHERE id=?').run(JSON.stringify(colleague.e),colleague.e.id);
 const logistics=[editor,chief,colleague];
 let sharedOrderId,sharedReminderId;
 for(const [status,delivery] of [['confirm','cdek_pickup'],['extra','moscow_courier'],['pickup','russian_post']]){
  const orderId='reminder-operator-o-'+status;
  db.prepare("UPDATE orders SET data=json_set(data,'$.delivery',?) WHERE id=?").run(delivery,orderId);
  const version=db.prepare('SELECT version FROM orders WHERE id=?').get(orderId).version;
  const due=new Date(Date.now()+120000).toISOString();
  const result=await call('/api/crm',{cookie:editor.cookie,body:{action:'contact',id:orderId,version,contact:'callback',reason:'Shared test call',due,contactAuthor:{id:'forged',name:'Forged'}}});
  assert.equal(result.status,200,result.text);
  const reminderId='call:'+orderId+':'+due;
  // Fanout is committed before any colleague fetches the CRM.
  for(const employee of logistics){
   const saved=JSON.parse(db.prepare('SELECT data FROM reminders WHERE employee_id=? AND id=?').get(employee.e.id,reminderId).data);
   assert.ok(saved.text.includes(editor.e.name));assert.ok(!saved.text.includes('Forged'));
   const state=(await call('/api/crm',{cookie:employee.cookie})).data;
   const reminder=state.reminders.find(r=>r.id===reminderId);
   assert.ok(reminder);assert.equal(reminder.resolved,false);
  }
  assert.ok(!(await call('/api/crm',{cookie:reminderActor.cookie})).data.reminders.some(r=>r.id===reminderId));
  sharedOrderId=orderId;sharedReminderId=reminderId;
 }
 // Acknowledgement is explicit, personal to a head, and limited to a future department call.
 db.prepare("UPDATE orders SET data=json_set(data,'$.status','draft','$.contact','callback','$.due',?) WHERE id=?").run(new Date(Date.now()+86400000).toISOString(),reminderOrder);
 const plannedOrder=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get('reminder-operator-o-draft').data);
 const plannedId='call:'+plannedOrder.id+':'+plannedOrder.due;
 const ack=async(cookie,id=plannedId)=>call('/api/crm',{cookie,body:{action:'readReminder',id,acknowledge:true}});
 assert.equal((await ack(reminderActor.cookie)).status,400,'operator cannot acknowledge for a head');
 assert.equal((await ack(unrelatedHead.cookie)).status,400,'foreign department cannot acknowledge');
 assert.equal((await call('/api/crm',{cookie:cashHead.cookie,body:{action:'readReminder',id:plannedId}})).status,200);
 assert.equal((await call('/api/crm',{cookie:cashHead.cookie})).data.reminders.find(r=>r.id===plannedId).acknowledgedAt,undefined,'opening is not acknowledgement');
 assert.equal((await ack(cashHead.cookie)).status,200);
 for(let i=0;i<2;i++)assert.ok((await call('/api/crm',{cookie:cashHead.cookie})).data.reminders.find(r=>r.id===plannedId).acknowledgedAt,'refresh keeps acknowledgement');
 assert.equal((await call('/api/crm',{cookie:reminderActor.cookie})).data.reminders.find(r=>r.id===plannedId).acknowledgedAt,undefined,'operator schedule is unchanged');
 assert.equal((await ack(cashHead.cookie,'call:missing:future')).status,400);
 const legacy=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(sharedOrderId).data);
 assert.equal(legacy.contactAuthor.id,editor.e.id);
 await call('/api/crm',{cookie:colleague.cookie,body:{action:'readReminder',id:sharedReminderId}});
 assert.ok((await call('/api/crm',{cookie:colleague.cookie})).data.reminders.find(r=>r.id===sharedReminderId).readAt);
 assert.equal((await call('/api/crm',{cookie:chief.cookie})).data.reminders.find(r=>r.id===sharedReminderId).readAt,undefined);
 // Reassigning the same scheduled time updates the author without clearing each person's read marker.
 let sharedVersion=db.prepare('SELECT version FROM orders WHERE id=?').get(sharedOrderId).version;
 let changedCall=await call('/api/crm',{cookie:colleague.cookie,body:{action:'contact',id:sharedOrderId,version:sharedVersion,contact:'missed',reason:'Colleague retry',due:legacy.due}});
 assert.equal(changedCall.status,200,changedCall.text);
 for(const employee of logistics){
  const r=(await call('/api/crm',{cookie:employee.cookie})).data.reminders.find(r=>r.id===sharedReminderId);
  assert.ok(r.text.includes(colleague.e.name));assert.equal(!!r.readAt,employee.e.id===colleague.e.id);
 }
 sharedVersion=db.prepare('SELECT version FROM orders WHERE id=?').get(sharedOrderId).version;
 const rescheduledDue=new Date(Date.now()+240000).toISOString();
 changedCall=await call('/api/crm',{cookie:chief.cookie,body:{action:'contact',id:sharedOrderId,version:sharedVersion,contact:'callback',reason:'New time',due:rescheduledDue}});
 assert.equal(changedCall.status,200,changedCall.text);
 const newReminderId='call:'+sharedOrderId+':'+rescheduledDue;
 for(const employee of logistics){
  const reminders=(await call('/api/crm',{cookie:employee.cookie})).data.reminders;
  assert.equal(reminders.find(r=>r.id===sharedReminderId).resolved,true);
  assert.ok(reminders.find(r=>r.id===sharedReminderId).text.includes(colleague.e.name));
  assert.equal(reminders.find(r=>r.id===newReminderId).resolved,false);
  assert.equal(reminders.find(r=>r.id===newReminderId).readAt,undefined);
 }
 // A completed stage resolves the common task, but keeps the bell history.
 db.prepare("UPDATE orders SET data=json_set(data,'$.contact','none','$.due','','$.status','shipping') WHERE id=?").run(sharedOrderId);
 for(const employee of logistics)assert.equal((await call('/api/crm',{cookie:employee.cookie})).data.reminders.find(r=>r.id===newReminderId).resolved,true);
 console.log('Shared reminders: all logistics recipients, authenticated author, personal read state, reschedule history and completion passed.');
 const accessPath='/api/order-access',lockOrder='reminder-operator-o-confirm';
 const lease=(employee,token,action='acquire',orderId=lockOrder)=>call(accessPath,{cookie:employee.cookie,body:{orderId,token,action}});
 const firstToken=crypto.randomUUID(),secondToken=crypto.randomUUID();
 const simultaneous=await Promise.all([lease(editor,firstToken),lease(colleague,secondToken)]);
 assert.deepEqual(simultaneous.map(r=>r.status),[200,200]);
 assert.equal(simultaneous.filter(r=>r.data.editable).length,1,'Only one logistic wins simultaneous opening');
 const winner=simultaneous[0].data.editable?editor:colleague,loser=winner===editor?colleague:editor;
 const winnerToken=winner===editor?firstToken:secondToken,loserToken=winner===editor?secondToken:firstToken;
 assert.equal((await lease(loser,loserToken)).data.holder,winner.e.name);
 assert.equal((await lease(chief,crypto.randomUUID())).data.editable,false);
 assert.equal((await call(accessPath,{cookie:reminderActor.cookie,body:{orderId:lockOrder,token:crypto.randomUUID(),action:'acquire'}})).status,403);
 const readOrder=(await call('/api/crm',{cookie:loser.cookie})).data.orders.find(o=>o.id===lockOrder);
 assert.ok(readOrder,'A busy order remains readable');
 const beforeLockedWrite=db.prepare('SELECT data,version FROM orders WHERE id=?').get(lockOrder);
 for(const action of ['contact','comment','transition','updateOrder','updateDelivery','selectCdekTariff','saveManualDeliveryCost','markPackingWaybill','updateWaybillComment','receivePayment','returnToWarehouse']){
  const denied=await call('/api/crm',{cookie:loser.cookie,body:{action,id:lockOrder,version:readOrder.version}});
  assert.equal(denied.status,409,action+': '+denied.text);assert.ok(denied.data.error.includes(winner.e.name));
 }
 for(const path of ['/api/cdek/calculate','/api/cdek/shipment','/api/mainsms']){
  const denied=await call(path,{cookie:loser.cookie,body:{orderId:lockOrder,action:'create'}});
  assert.equal(denied.status,409,path+': '+denied.text);
 }
 assert.deepEqual(db.prepare('SELECT data,version FROM orders WHERE id=?').get(lockOrder),beforeLockedWrite);
 const winnerComment=await call('/api/crm',{cookie:winner.cookie,body:{action:'comment',id:lockOrder,version:readOrder.version,text:'Current logistic may act'}});
 assert.equal(winnerComment.status,200,winnerComment.text);
 assert.equal((await lease(loser,winnerToken,'release')).status,200);
 assert.equal((await lease(loser,loserToken)).data.editable,false,'Another employee cannot release the holder');
 // Closing one of the same employee's tabs does not release the other tab.
 const extraTab=crypto.randomUUID();assert.equal((await lease(winner,extraTab)).data.editable,true);
 await lease(winner,winnerToken,'release');
 assert.equal((await lease(loser,loserToken)).data.editable,false);
 await lease(winner,extraTab,'release');
 assert.equal((await lease(loser,loserToken)).data.editable,true);
 const latestVersion=db.prepare('SELECT version FROM orders WHERE id=?').get(lockOrder).version;
 assert.equal((await call('/api/crm',{cookie:loser.cookie,body:{action:'comment',id:lockOrder,version:latestVersion,text:'Next logistic may act'}})).status,200);
 // A disconnected/closed tab's expired lease must not block the next colleague.
 db.prepare('UPDATE order_edit_leases SET expires_at=? WHERE order_id=?').run(Date.now()-1,lockOrder);
 assert.equal((await lease(chief,secondToken)).data.editable,true);
 assert.equal((await lease(winner,firstToken)).data.editable,false);
 await lease(chief,secondToken,'release');
 assert.equal((await lease(winner,firstToken)).data.editable,true);
 await lease(winner,firstToken,'release');
 assert.equal(db.prepare('SELECT count(*) AS n FROM order_edit_leases WHERE order_id=?').get(lockOrder).n,0,'Transient action leases are released');
 console.log('Order access: atomic competing opens, chief logistics, readonly API, all order actions, CDEK/SMS guards, independent tabs, release and expiry passed.');


 // Routing settings are admin-only; previews reveal only the selected rule, never credentials.
 for(const slot of [1,2,4])db.prepare('INSERT OR REPLACE INTO settings(id,data) VALUES(?,?)').run('cdek-'+slot,JSON.stringify({name:slot===4?'ИП Аскеров':'Account '+slot,clientId:'private-client',clientSecret:'private-secret'}));
 const routePath='/api/cdek/routing';
 assert.equal((await call(routePath,{cookie:editor.cookie})).status,403);
 assert.equal((await call(routePath,{cookie:reminderActor.cookie})).status,403);
 assert.equal((await call(routePath,{cookie:editor.cookie,body:{enabled:true}})).status,403);
 let routeSettings=await call(routePath,{cookie:cookies.admin});assert.equal(routeSettings.status,200,routeSettings.text);assert.ok(!routeSettings.text.includes('private-'));
 const routeConfig={...routeSettings.data.config,enabled:true,rules:[{id:'product',name:'Main product',enabled:true,slot:2,from:'',to:'',departments:[],products:['Expensive'],weekdays:[],period:'week',maxCount:null,maxAmount:null}]};
 let routeSave=await call(routePath,{cookie:cookies.admin,body:routeConfig});assert.equal(routeSave.status,200,routeSave.text);
 assert.equal((await call(routePath,{cookie:cookies.admin,body:routeConfig})).status,400,'Stale settings cannot overwrite new rules');
 const routeOrderId=reminderOrder;
 for(const name of ['Cheap','Expensive']){db.prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').run('routing-'+name,name.toLowerCase(),JSON.stringify({name}));db.prepare('INSERT INTO stock_movements VALUES(?,?,?,?,?,?)').run('routing-stock-'+name,'routing-'+name,200,'Fixture','admin',new Date().toISOString());}
 db.prepare("UPDATE orders SET data=json_set(data,'$.items',json(?)) WHERE id=?").run(JSON.stringify([{name:'Cheap',price:100,quantity:100},{name:'Expensive',price:200,quantity:1}]),routeOrderId);
 let preview=await call(routePath+'?orderId='+routeOrderId,{cookie:editor.cookie});assert.equal(preview.status,200,preview.text);assert.equal(preview.data.choice.slot,2);assert.ok(!preview.text.includes('private-'));assert.equal(preview.data.config,undefined);
 assert.equal((await call(routePath+'?orderId='+routeOrderId,{cookie:reminderActor.cookie})).status,403);
 db.prepare("UPDATE employees SET data=json_set(data,'$.department','5') WHERE id=?").run(reminderActor.e.id);
 preview=await call(routePath+'?orderId='+routeOrderId,{cookie:editor.cookie});assert.equal(preview.data.choice.slot,4);
 db.prepare("UPDATE employees SET data=json_set(data,'$.department','1') WHERE id=?").run(reminderActor.e.id);
 const capped={...routeSave.data.config,rules:routeSave.data.config.rules.map(r=>({...r,maxAmount:1}))};
 routeSave=await call(routePath,{cookie:cookies.admin,body:capped});assert.equal(routeSave.status,200);
 preview=await call(routePath+'?orderId='+routeOrderId,{cookie:editor.cookie});assert.equal(preview.status,400);assert.match(preview.data.error,/лимиты/);
 assert.equal((await call(routePath,{cookie:cookies.admin,body:{...routeSave.data.config,rules:[{...capped.rules[0],from:'2026-02-30'}]}})).status,400);
 console.log('CDEK routing HTTP: admin-only settings, stale saves, logistic preview, credentials privacy, expensive item, mandatory A_ and quota denial passed.');
 // Order settings: real API, stored stage deadlines, and editing enforcement.
 const policyPath='/api/order-settings';
 for(const cookie of [editor.cookie,reminderActor.cookie,chief.cookie]){
  assert.equal((await call(policyPath,{cookie})).status,403);
  assert.equal((await call(policyPath,{cookie,body:{}})).status,403);
 }
 let savedPolicy=(await call(policyPath,{cookie:cookies.admin})).data;
 assert.equal(savedPolicy.policy.reworkHours,96);assert.equal(savedPolicy.policy.finalHours,24);
 const originalPolicy=savedPolicy.policy;
 const stalePolicy={...savedPolicy};
 async function setPolicy(patch){const r=await call(policyPath,{cookie:cookies.admin,body:{revision:savedPolicy.revision,policy:{...savedPolicy.policy,...patch}}});assert.equal(r.status,200,r.text);savedPolicy=r.data;}
 await setPolicy({reworkHours:2,finalHours:3,operatorDraftEdit:false,operatorReworkEdit:false,logisticDetailsEdit:false});
 assert.equal((await call(policyPath,{cookie:cookies.admin,body:stalePolicy})).status,409);
 assert.equal((await call(policyPath,{cookie:cookies.admin,body:{...savedPolicy,policy:{...savedPolicy.policy,reworkHours:0}}})).status,400);
 const policyOperator=await fixture('policy-operator');records('policy-operator');
 const policyId='policy-operator-o-confirm';
 db.prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').run('policy-product','policy product',JSON.stringify({name:'Policy product'}));
 db.prepare('INSERT INTO stock_movements VALUES(?,?,?,?,?,?)').run('policy-stock','policy-product',10,'Fixture','admin',new Date().toISOString());
 let policyOrder=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(policyId).data);
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...policyOrder,address:'101000, Москва, ул. Тестовая, дом 1',addressParts:undefined,delivery:'cdek_courier',items:[{name:'Policy product',quantity:1,price:100}]}),policyId);
 async function policyAction(cookie,body,status=200){const version=db.prepare('SELECT version FROM orders WHERE id=?').get(body.id||policyId).version;const r=await call('/api/crm',{cookie,body:{id:policyId,version,...checkedHandoff(db,body.id||policyId),incompleteNameReason:"Клиент так пожелал",...body}});assert.equal(r.status,status,r.text);return JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(body.id||policyId).data);}
 await policyAction(editor.cookie,{action:'updateOrder',address:'Changed'},400);
 await policyAction(editor.cookie,{action:'updateDelivery',delivery:'moscow_courier'},400);
 await policyAction(policyOperator.cookie,{action:'updateOrder',id:'policy-operator-o-draft',items:[]},400);
 await policyAction(editor.cookie,{action:'transition',to:'rework',returnKind:'refusal',reason:'  '},400);
 const selectedReturnReason='Клиент отказывается — дорого · Просит обсудить меньшую корзину';
 policyOrder=await policyAction(editor.cookie,{action:'transition',to:'rework',returnKind:'refusal',reason:selectedReturnReason});
 assert.equal(policyOrder.returnReason,selectedReturnReason);
 const operatorReturnView=(await call('/api/crm',{cookie:policyOperator.cookie})).data;
 assert.equal(operatorReturnView.orders.find(o=>o.id===policyId).returnReason,selectedReturnReason);
 assert.ok(operatorReturnView.events.some(e=>e.orderId===policyId&&e.text.includes(selectedReturnReason)));
 assert.equal(policyOrder.reworkHours,2);assert.ok(Math.abs(internalElapsed(Date.now(),Date.parse(policyOrder.reworkDeadline))-2*3600000)<10000);
 await policyAction(policyOperator.cookie,{action:'updateOrder',items:policyOrder.items},400);
 const frozenDeadline=policyOrder.reworkDeadline;
 await setPolicy({reworkHours:null,finalHours:null});
 let policyState=(await call('/api/crm',{cookie:cookies.admin})).data;
 assert.equal(policyState.orders.find(o=>o.id===policyId).reworkDeadline,frozenDeadline);
 policyOrder=await policyAction(policyOperator.cookie,{action:'transition',to:'confirm',reason:'Test',finalHandoffConfirmed:true});assert.equal(policyOrder.finalConfirmHours,null);assert.equal(policyOrder.noAnswerDeadline,undefined);
 assert.equal((await call('/api/crm',{cookie:cookies.admin})).data.orders.find(o=>o.id===policyId).noAnswerDeadline,undefined);
 await policyAction(editor.cookie,{action:'transition',to:'rework',returnKind:'refusal',reason:'Test'},400);
 await policyAction(editor.cookie,{action:'transition',to:'check',reason:'Test'});
 if(Date.now()<Date.parse('2027-01-11T00:00:00+03:00')){
   const stream=await fetch(base+'/api/crm/changes',{headers:{cookie:policyOperator.cookie},signal:AbortSignal.timeout(6000)});
   assert.equal(stream.status,200);
   const reader=stream.body.getReader();
   let data='';
   try{
     while(!data.includes('event: winter-sale') || !data.includes('"actor":"policy-operator"')){
       const chunk=await reader.read();
       assert.ok(!chunk.done);
       data+=Buffer.from(chunk.value).toString();
     }
   }finally{await reader.cancel();}
 }

 await policyAction(cookies.admin,{action:'transition',to:'extra',reason:'Test'});
 policyOrder=await policyAction(editor.cookie,{action:'transition',to:'rework',returnKind:'clarification',reason:'Своя причина возврата'});assert.equal(policyOrder.returnReason,'Своя причина возврата');assert.equal(policyOrder.reworkHours,null);assert.equal(policyOrder.reworkDeadline,undefined);
 await setPolicy({...originalPolicy,finalHours:3});
 assert.equal((await call('/api/crm',{cookie:cookies.admin})).data.orders.find(o=>o.id===policyId).reworkDeadline,undefined);
 policyOrder=await policyAction(policyOperator.cookie,{action:'updateOrder',addressConfirmed:true,items:policyOrder.items,address:'101000, Updated address, дом 1'});assert.equal(policyOrder.address,'101000, Updated address, дом 1');
 policyOrder=await policyAction(policyOperator.cookie,{action:'transition',to:'extra',reason:'Test',finalHandoffConfirmed:true});assert.equal(policyOrder.finalConfirmHours,3);assert.ok(Math.abs(internalElapsed(Date.now(),Date.parse(policyOrder.noAnswerDeadline))-3*3600000)<10000);
 const frozenFinal=policyOrder.noAnswerDeadline;await setPolicy({finalHours:1});
 assert.equal((await call('/api/crm',{cookie:cookies.admin})).data.orders.find(o=>o.id===policyId).noAnswerDeadline,frozenFinal);
 db.prepare("UPDATE orders SET data=json_set(data,'$.finalHandoffAt',?) WHERE id=?").run(addWeekdayMilliseconds(Date.now(),-4*3600000),policyId);
 assert.equal((await call('/api/crm',{cookie:cookies.admin})).data.orders.find(o=>o.id===policyId).status,'refused');
 // New drafts freeze the configured duration; both call outcomes respect their deadline.
 const timerClient={id:'timer-client',name:'Timer client',phone:'+79990000987',owner:policyOperator.e.id,source:'Test',sheet:'К',returnSheet:'Т2',address:'101000, Test address',createdAt:new Date().toISOString()};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(timerClient.id,timerClient.phone,JSON.stringify(timerClient));
 const missingPostalReason=await call('/api/crm',{cookie:policyOperator.cookie,body:{action:'createOrder',clientId:timerClient.id,items:[{name:'Policy product',quantity:1,price:100}],addressConfirmed:true,delivery:'russian_post'}});
 assert.equal(missingPostalReason.status,400);assert.match(missingPostalReason.data.error,/причину выбора Почты России/);
 let timerResult=await call('/api/crm',{cookie:policyOperator.cookie,body:{action:'createOrder',clientId:timerClient.id,items:[{name:'Policy product',quantity:1,price:100}],addressConfirmed:true,delivery:'russian_post',postalReason:'unavailable'}});assert.equal(timerResult.status,200,timerResult.text);
 let timerOrder=timerResult.data.state.orders.find(o=>o.clientId===timerClient.id);assert.equal(timerOrder.draftHours,24);
 const timerReminder=timerResult.data.state.reminders.find(r=>r.kind==='draft'&&r.orderId===timerOrder.id);assert.ok(timerReminder);assert.equal(timerReminder.resolved,false);assert.equal(timerReminder.due,internalDeadline(timerOrder.createdAt,24));
 assert.ok(!(await call('/api/crm',{cookie:chief.cookie})).data.reminders.some(r=>r.id===timerReminder.id));
 assert.equal((await call('/api/crm',{cookie:policyOperator.cookie,body:{action:'readReminder',id:timerReminder.id}})).status,200);
 const reread=(await call('/api/crm',{cookie:policyOperator.cookie})).data.reminders.filter(r=>r.id===timerReminder.id);assert.equal(reread.length,1);assert.ok(reread[0].readAt);
 await setPolicy({draftHours:2});
 for(const contact of ['missed','callback']){
  const body={action:'contact',id:timerOrder.id,version:timerOrder.version,contact,reason:'Test',due:new Date(Date.parse(internalDeadline(timerOrder.createdAt,24))+1).toISOString()};
  const rejected=await call('/api/crm',{cookie:policyOperator.cookie,body});assert.equal(rejected.status,400,rejected.text);assert.match(rejected.data.error,/позже срока оформления/);
  const accepted=await call('/api/crm',{cookie:policyOperator.cookie,body:{...body,due:internalDeadline(timerOrder.createdAt,24)}});assert.equal(accepted.status,200,accepted.text);timerOrder=accepted.data.state.orders.find(o=>o.id===timerOrder.id);assert.equal(timerOrder.draftHours,24);
 }
 const pastCreated=addWeekdayMilliseconds(Date.now(),-25*3600000);
 db.prepare("UPDATE orders SET data=json_set(data,'$.createdAt',?) WHERE id=?").run(pastCreated,timerOrder.id);
 db.prepare("UPDATE clients SET data=json_set(data,'$.assignmentStartedAt',?) WHERE id=?").run(pastCreated,timerClient.id);
 const expiredDraft=(await call('/api/crm',{cookie:cookies.admin})).data.orders.find(o=>o.id===timerOrder.id);assert.equal(expiredDraft.status,'refused');assert.equal(expiredDraft.cancelledAt,internalDeadline(pastCreated,24));
 assert.equal(JSON.parse(db.prepare('SELECT data FROM clients WHERE id=?').get(timerClient.id).data).owner,'');
 const completedReminder=(await call('/api/crm',{cookie:policyOperator.cookie})).data.reminders.find(r=>r.id===timerReminder.id);assert.equal(completedReminder.resolved,true);assert.equal(completedReminder.text,'Заказ отменён');assert.ok(completedReminder.readAt);
 // A handoff resolves the existing reminder; disabled timers create no reminder.
 const noticeClient={...timerClient,id:'notice-client',phone:'+79990000988',createdAt:new Date().toISOString()};
 const noticeOrder={...timerOrder,id:'notice-order',clientId:noticeClient.id,status:'draft',draftHours:24,createdAt:noticeClient.createdAt,updatedAt:noticeClient.createdAt};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(noticeClient.id,noticeClient.phone,JSON.stringify(noticeClient));
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(noticeOrder.id,noticeClient.id,JSON.stringify(noticeOrder));
 const handoffReminder=(await call('/api/crm',{cookie:policyOperator.cookie})).data.reminders.find(r=>r.kind==='draft'&&r.orderId===noticeOrder.id);assert.ok(handoffReminder);assert.equal(handoffReminder.resolved,false);
 let confirmed=await policyAction(policyOperator.cookie,{action:'transition',id:noticeOrder.id,to:'confirm'});
 assert.equal(confirmed.confirmationHours,48);assert.equal(confirmed.noAnswerDeadline,internalDeadline(confirmed.confirmationStartedAt,48));
 const firstDeadline=confirmed.noAnswerDeadline;
 for(const contact of ['missed','callback']){
  await policyAction(editor.cookie,{action:'contact',id:noticeOrder.id,contact,reason:'Test',due:new Date(Date.parse(firstDeadline)+1).toISOString()},400);
  confirmed=await policyAction(editor.cookie,{action:'contact',id:noticeOrder.id,contact,reason:'Test',due:firstDeadline});assert.equal(confirmed.noAnswerDeadline,firstDeadline);
 }
 confirmed=await policyAction(editor.cookie,{action:'updateOrder',id:noticeOrder.id,comment:'Changed during confirmation',addressConfirmed:true});assert.equal(confirmed.noAnswerDeadline,firstDeadline);
 await setPolicy({confirmationHours:1,extraConfirmationHours:2,finalHours:24});
 assert.equal((await call('/api/crm',{cookie:cookies.admin})).data.orders.find(o=>o.id===noticeOrder.id).noAnswerDeadline,firstDeadline);
 await policyAction(editor.cookie,{action:'transition',id:noticeOrder.id,to:'check'});
 confirmed=await policyAction(cookies.admin,{action:'transition',id:noticeOrder.id,to:'extra'});assert.equal(confirmed.confirmationHours,2);assert.equal(confirmed.noAnswerDeadline,internalDeadline(confirmed.confirmationStartedAt,2));
 for(const contact of ['missed','callback'])await policyAction(editor.cookie,{action:'contact',id:noticeOrder.id,contact,reason:'Test',due:new Date(Date.parse(confirmed.noAnswerDeadline)+1).toISOString()},400);
 await policyAction(editor.cookie,{action:'transition',id:noticeOrder.id,to:'rework',returnKind:'refusal',reason:'Test'});
 confirmed=await policyAction(policyOperator.cookie,{action:'transition',id:noticeOrder.id,to:'extra',finalHandoffConfirmed:true});assert.equal(confirmed.finalConfirmHours,24);assert.equal(confirmed.noAnswerDeadline,internalDeadline(confirmed.finalHandoffAt,24));
 // Client-requested first confirmation: validate on handoff, preserve timers and the original request.
 await setPolicy({confirmationHours:48});
 const scheduledDraft={...noticeOrder,id:'scheduled-confirmation',createdAt:new Date().toISOString(),status:'draft'};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(scheduledDraft.id,scheduledDraft.clientId,JSON.stringify(scheduledDraft));
 const handoff={action:'transition',id:scheduledDraft.id,to:'confirm'};
 for(const confirmationAt of ['invalid',new Date(Date.now()-60000).toISOString(),new Date(Date.now()+24*3600000).toISOString(),new Date(Date.now()+49*3600000).toISOString()]){
  const rejected=await policyAction(policyOperator.cookie,{...handoff,confirmationAt},400);assert.equal(rejected.status,'draft');assert.equal(rejected.confirmationRequest,undefined);
 }
 const requestedAt=new Date(moscowDate()+'T23:59:59.999+03:00').toISOString();
 const headScheduled={...scheduledDraft,id:'head-scheduled-confirmation'};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(headScheduled.id,headScheduled.clientId,JSON.stringify(headScheduled));
 const byHead=await policyAction(cookies.head,{...handoff,id:headScheduled.id,confirmationAt:requestedAt});
 assert.deepEqual(byHead.confirmationRequest,{at:requestedAt,by:'head'});assert.equal(byHead.manager,scheduledDraft.manager);
 let scheduled=await policyAction(policyOperator.cookie,{...handoff,confirmationAt:requestedAt});
 assert.deepEqual(scheduled.confirmationRequest,{at:requestedAt,by:policyOperator.e.id});
 assert.equal(scheduled.contact,'none');assert.equal(scheduled.due,'');assert.equal(scheduled.confirmationHours,48);
 const scheduledDeadline=scheduled.noAnswerDeadline;
 assert.equal(scheduledDeadline,internalDeadline(scheduled.confirmationStartedAt,48));
 assert.ok((await call('/api/crm',{cookie:editor.cookie})).data.orders.some(o=>o.id===scheduled.id&&o.confirmationRequest.at===requestedAt));
 assert.ok(JSON.parse(db.prepare('SELECT data FROM events WHERE order_id=? ORDER BY at DESC LIMIT 1').get(scheduled.id).data).text.includes('Просил подтверждения ко времени'));
 await policyAction(policyOperator.cookie,{action:'transition',id:scheduled.id,to:'check'},400);
 scheduled=await policyAction(editor.cookie,{action:'updateOrder',id:scheduled.id,addressConfirmed:true,comment:'Clarified'});
 assert.equal(scheduled.confirmationRequest.handledAt,undefined);assert.equal(scheduled.noAnswerDeadline,scheduledDeadline);
 scheduled=await policyAction(editor.cookie,{action:'contact',id:scheduled.id,contact:'missed',reason:'No answer',due:new Date(Date.now()+600000).toISOString()});
 assert.ok(scheduled.confirmationRequest.handledAt);assert.equal(scheduled.confirmationRequest.at,requestedAt);assert.equal(scheduled.noAnswerDeadline,scheduledDeadline);
 await policyAction(editor.cookie,{action:'transition',id:scheduled.id,to:'rework',returnKind:'refusal',reason:'Correct order'});
 await policyAction(policyOperator.cookie,{...handoff,confirmationAt:requestedAt,finalHandoffConfirmed:true},400);
 scheduled=await policyAction(policyOperator.cookie,{...handoff,finalHandoffConfirmed:true});
 assert.ok(scheduled.confirmationRequest.handledAt);assert.equal(scheduled.finalConfirmHours,24);
 // Advancing without a call result also consumes the request, so it cannot reappear on a later stage.
 const directDraft={...scheduledDraft,id:'scheduled-direct'};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(directDraft.id,directDraft.clientId,JSON.stringify(directDraft));
 await policyAction(policyOperator.cookie,{...handoff,id:directDraft.id,confirmationAt:requestedAt});
 // A broken decoration must not turn a committed order into an HTTP error.
 db.exec(`CREATE TRIGGER fail_winter_marker BEFORE INSERT ON settings
   WHEN NEW.id LIKE 'winter-sale:%' BEGIN SELECT RAISE(ABORT,'simulated marker failure'); END`);
 const flagDir=join(dir,'test.sqlite.winter-2027');
 if(existsSync(flagDir))renameSync(flagDir,flagDir+'.saved');
 writeFileSync(flagDir,'simulate unavailable marker directory');
 const logStart=logs.length;
 const advanced=await policyAction(editor.cookie,{action:'transition',id:directDraft.id,to:'check'});
 assert.ok(advanced.confirmationRequest.handledAt);assert.equal(advanced.status,'check');
 if(Date.now()<Date.parse('2027-01-11T00:00:00+03:00')){
   for(let i=0;i<100&&!logs.slice(logStart).includes('winter-sale: marker write skipped');i++)
     await new Promise(resolve=>setTimeout(resolve,20));
   assert.match(logs.slice(logStart),/winter-sale: marker write skipped/);
 }
 unlinkSync(flagDir);
 if(existsSync(flagDir+'.saved'))renameSync(flagDir+'.saved',flagDir);
 db.exec('DROP TRIGGER fail_winter_marker');
 assert.equal(JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(directDraft.id).data).status,'check');
 console.log('Requested confirmation HTTP: future time today in Moscow, tomorrow blocked even without a timer, permissions, initial handoff only, visible origin, stable timers and normal logistic follow-up passed.');
 // Disabled initial and repeated stages remain disabled even after their settings change.
 await setPolicy({confirmationHours:null,extraConfirmationHours:null});
 const untimed={...noticeOrder,id:'untimed-confirmation',status:'draft'};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(untimed.id,untimed.clientId,JSON.stringify(untimed));
 await policyAction(policyOperator.cookie,{action:'transition',id:untimed.id,to:'confirm',confirmationAt:new Date(Date.now()+24*3600000).toISOString()},400);
 let noTimer=await policyAction(policyOperator.cookie,{action:'transition',id:untimed.id,to:'confirm',confirmationAt:requestedAt});assert.equal(noTimer.confirmationHours,null);assert.equal(noTimer.noAnswerDeadline,undefined);
 await policyAction(editor.cookie,{action:'transition',id:untimed.id,to:'check'});
 noTimer=await policyAction(cookies.admin,{action:'transition',id:untimed.id,to:'extra'});assert.equal(noTimer.confirmationHours,null);assert.equal(noTimer.noAnswerDeadline,undefined);
 await setPolicy(originalPolicy);
 assert.equal((await call('/api/crm',{cookie:cookies.admin})).data.orders.find(o=>o.id===untimed.id).noAnswerDeadline,undefined);

 const handed=(await call('/api/crm',{cookie:policyOperator.cookie})).data.reminders.find(r=>r.id===handoffReminder.id);assert.equal(handed.resolved,true);assert.equal(handed.text,'Заказ передан логисту');
 db.prepare("UPDATE orders SET data=json_set(data,'$.status','draft','$.draftHours',NULL) WHERE id=?").run(noticeOrder.id);
 const disabledReminders=(await call('/api/crm',{cookie:policyOperator.cookie})).data.reminders.filter(r=>r.kind==='draft'&&r.orderId===noticeOrder.id);assert.equal(disabledReminders.length,1);assert.equal(disabledReminders[0].resolved,true);
 await setPolicy(originalPolicy);
 console.log('Order settings HTTP: admin access, stale writes, edit restrictions, custom and disabled timers, frozen deadlines and automatic cancellation passed.');

 // Packing return: reason and uncertain-result guards, operator agreement, one logistic confirmation.
 for(const [kind,source,target] of [['clarification','cdek_courier','cdek_courier'],['clarification','russian_post','russian_post'],['clarification','moscow_courier','moscow_courier'],['delivery','cdek_courier','russian_post'],['refusal','cdek_courier','cdek_courier'],['refusal','russian_post','russian_post'],['refusal','moscow_courier','moscow_courier']]){
  const pid='packing-return-'+target+kind;
  const packingBase={...policyOrder,id:pid,status:'packing',delivery:source,extra:true,refusalHandoffAt:undefined,finalHandoffAt:undefined,packingWaybillAt:new Date().toISOString(),reworkDeadline:undefined,shippedAt:undefined,courier:undefined,packingReworkDelivery:undefined};
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(pid,packingBase.clientId,JSON.stringify(packingBase));
  const step=(cookie,body,status=200)=>policyAction(cookie,{id:pid,...body},status);
  await step(editor.cookie,{action:'transition',to:'rework',returnKind:kind,reason:''},400);
  for(const state of ['unknown','pending','ready']){
   db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('cdek-shipment-'+pid,JSON.stringify({state,number:'synthetic-track'}));
   await step(editor.cookie,{action:'transition',to:'rework',returnKind:kind,reason:'Согласовать доставку или отработать отказ'},400);
  }
  db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('cdek-shipment-'+pid,JSON.stringify({state:'invalid',error:'Rejected'}));
  let returned=await step(editor.cookie,{action:'transition',to:'rework',returnKind:kind,reason:'Согласовать доставку или отработать отказ'});
  const event=JSON.parse(db.prepare('SELECT data FROM events WHERE order_id=? ORDER BY at DESC LIMIT 1').get(pid).data);assert.ok(event.text.includes(kind==='delivery'?'Согласовать смену доставки с клиентом':kind==='clarification'?'Уточнить данные / связаться с клиентом':'Отработать отказ клиента'));
  assert.equal(returned.status,'rework');assert.equal(returned.returnKind,kind);assert.equal(returned.packingReworkDelivery,source);assert.equal(returned.extra,false);assert.equal(returned.finalHandoffAt,undefined);assert.equal(returned.packingWaybillAt,undefined);
  if(kind==='delivery')await step(policyOperator.cookie,{action:'transition',to:'confirm'},400);
  returned=await step(policyOperator.cookie,{action:'updateOrder',delivery:target,...(source!==target&&target==="russian_post"?{postalReason:"refused"}:{}),address:packingBase.address,items:packingBase.items,addressConfirmed:true});
  returned=await step(policyOperator.cookie,{action:'transition',to:'confirm',finalHandoffConfirmed:true});assert.equal(returned.status,'confirm');
  returned=await step(editor.cookie,{action:'transition',to:'packing'});assert.equal(returned.status,'packing');assert.equal(returned.delivery,target);
  if(kind==='refusal'){await step(editor.cookie,{action:'transition',to:'rework',returnKind:'refusal',reason:'Повторный отказ'},400);assert.equal(JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(pid).data).status,'packing');}
  if(target==='cdek_courier')for(const [status,person] of [['packing',editor],['phone',chief]]){
   db.prepare("UPDATE orders SET data=json_set(data,'$.status',?,'$.cdekTariff',json(?),'$.packingWaybillAt',?) WHERE id=?").run(status,JSON.stringify({amount:10}),new Date().toISOString(),pid);
   const changedItems=returned.items.map(item=>({...item,price:item.price+1}));
   returned=await step(person.cookie,{action:'updateOrder',items:changedItems,addressConfirmed:true});
   assert.deepEqual(returned.items,changedItems);assert.equal(returned.cdekTariff,undefined);assert.equal(returned.packingWaybillAt,undefined);
  }
  if(kind==='refusal'){await step(editor.cookie,{action:'transition',to:'refused',reason:''},400);const cancelled=await step(editor.cookie,{action:'transition',to:'refused',reason:'Повторный отказ клиента'});assert.equal(cancelled.status,'refused');}
  db.prepare('DELETE FROM settings WHERE id=?').run('cdek-shipment-'+pid);
 }
 console.log('Packing return and one logistic reconfirmation HTTP passed for delivery change and refusal.');

 // Replies belong to the requester and survive closing the form, retries and using permission.
 const approvalClient={...noticeClient,id:'approval-client',phone:'+79990000989',createdAt:new Date().toISOString()};
 const approvalOrder={...noticeOrder,timerCalendar:'weekdays-v1',id:'approval-existing',clientId:approvalClient.id,items:[],createdAt:approvalClient.createdAt,status:'extra',extra:true,confirmationStartedAt:approvalClient.createdAt,confirmationHours:48,noAnswerDeadline:internalDeadline(approvalClient.createdAt,48)};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(approvalClient.id,approvalClient.phone,JSON.stringify(approvalClient));
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(approvalOrder.id,approvalClient.id,JSON.stringify(approvalOrder));
 const approvalPeer=await fixture('approval-peer');
 async function approvalCall(cookie,body,status=200){const r=await call('/api/crm',{cookie,body:{clientId:approvalClient.id,...body}});assert.equal(r.status,status,r.text);return r.data;}
 let requested=await approvalCall(policyOperator.cookie,{action:'requestOrder'});
 let request=requested.state.clients.find(c=>c.id===approvalClient.id).orderRequest;
 assert.ok(!(requested.state.reminders||[]).some(r=>r.requestId===request.id));
 assert.ok((await call('/api/crm',{cookie:cookies.head})).data.reminders.some(r=>r.requestId===request.id));
 await approvalCall(policyOperator.cookie,{action:'decideOrderRequest',requestId:request.id,decision:'approved'},400);
 const hourAgo=new Date(Date.now()-3600000).toISOString();
 db.prepare("UPDATE clients SET data=json_set(data,'$.orderRequest.at',?) WHERE id=?").run(hourAgo,approvalClient.id);
 await approvalCall(cookies.admin,{action:'decideOrderRequest',requestId:request.id,decision:'rejected'});
 const protectedOrder=db.prepare('SELECT data,version FROM orders WHERE id=?').get(approvalOrder.id);
 await approvalCall(policyOperator.cookie,{action:'updateOrder',id:approvalOrder.id,version:protectedOrder.version,address:'Cannot edit',addressConfirmed:true},400);
 assert.deepEqual(db.prepare('SELECT data,version FROM orders WHERE id=?').get(approvalOrder.id),protectedOrder,'Opening a rejected request never grants editing of an existing confirmation');
 const rejectionId='decision:'+request.id;
 const persisted=JSON.parse(db.prepare('SELECT data FROM reminders WHERE employee_id=? AND id=?').get(policyOperator.e.id,rejectionId).data);
 assert.equal(persisted.decision,'rejected');assert.ok(Date.parse(persisted.at)>Date.parse(hourAgo)+3500000);
 let decisionReminders=(await call('/api/crm',{cookie:policyOperator.cookie})).data.reminders;
 assert.equal(decisionReminders.filter(r=>r.id===rejectionId).length,1);assert.equal(decisionReminders.find(r=>r.id===rejectionId).readAt,undefined);
 assert.ok(!(await call('/api/crm',{cookie:approvalPeer.cookie})).data.reminders.some(r=>r.id===rejectionId));
 await call('/api/crm',{cookie:approvalPeer.cookie,body:{action:'readReminder',id:rejectionId}});
 assert.equal(db.prepare('SELECT read_at FROM reminders WHERE employee_id=? AND id=?').get(policyOperator.e.id,rejectionId).read_at,null);
 await call('/api/crm',{cookie:policyOperator.cookie,body:{action:'readReminder',id:rejectionId}});
 requested=await approvalCall(policyOperator.cookie,{action:'requestOrder'});request=requested.state.clients.find(c=>c.id===approvalClient.id).orderRequest;
 // A notification failure must roll back the decision, so the requester cannot miss it.
 db.exec("CREATE TRIGGER fail_decision BEFORE INSERT ON reminders WHEN NEW.id LIKE 'decision:%' BEGIN SELECT RAISE(ABORT,'test decision rollback'); END;");
 await approvalCall(cookies.head,{action:'decideOrderRequest',requestId:request.id,decision:'approved'},400);
 assert.equal(JSON.parse(db.prepare('SELECT data FROM clients WHERE id=?').get(approvalClient.id).data).orderRequest.status,'pending');
 db.exec('DROP TRIGGER fail_decision');
 await approvalCall(cookies.head,{action:'decideOrderRequest',requestId:request.id,decision:'approved'});
 await approvalCall(cookies.admin,{action:'decideOrderRequest',requestId:request.id,decision:'rejected'},400);
 const approvalId='decision:'+request.id;
 const createdExtra=await approvalCall(policyOperator.cookie,{action:'createOrder',items:[],addressConfirmed:true,delivery:'moscow_courier'});
 assert.equal(createdExtra.state.clients.find(c=>c.id===approvalClient.id).orderRequest,undefined);
 const history=createdExtra.state.reminders;
 assert.ok(history.find(r=>r.id===rejectionId).readAt);assert.equal(history.find(r=>r.id===approvalId).decision,'approved');
 await approvalCall(policyOperator.cookie,{action:'createOrder',items:[],addressConfirmed:true},400);
 // Recover a decision made before notifications were added.
 db.prepare("UPDATE clients SET data=json_set(data,'$.orderRequest',json(?)) WHERE id=?").run(JSON.stringify({...request,id:'legacy-rejected',status:'rejected',at:new Date().toISOString()}),approvalClient.id);
 assert.ok((await call('/api/crm',{cookie:policyOperator.cookie})).data.reminders.some(r=>r.id==='decision:legacy-rejected'&&r.decision==='rejected'));
 console.log('Order decisions: delayed admin rejection, head approval, requester isolation, atomic notification, read history, one-use permission and legacy recovery passed.');

 const baseOverview=await call('/api/base',{cookie:cookies.admin});assert.equal(baseOverview.status,200,baseOverview.text);assert.ok(baseOverview.data.config.M.sheets.some(s=>s.name==='П'));assert.equal('clients' in baseOverview.data,false);
 assert.equal((await call('/api/base',{cookie:policyOperator.cookie})).status,403);
 const baseImport={action:'import',base:'J',filename:'test.xlsx',revision:baseOverview.data.revision,session:crypto.randomUUID(),rows:[{row:2,name:'Import test',phone:'8 (999) 123-98-76',city:'Тула',linkedPhones:['79991239875'],fields:{custom:'preserved'}}]};
 let imported=await call('/api/base',{cookie:cookies.admin,body:baseImport});assert.equal(imported.status,200,imported.text);assert.equal(imported.data.added,1);assert.equal(imported.data.applied,false);

 const beforePreview=db.prepare('SELECT COUNT(*) AS n FROM clients').get().n;
 const fullPreview=await call('/api/base',{cookie:cookies.admin,body:{...baseImport,fullPreview:true,routeByName:true,rows:[{...baseImport.rows[0],name:'Иванов Иван Иванович'},{...baseImport.rows[0],row:3,name:'Иванов Иван Иванович'}]}});
 assert.equal(fullPreview.status,200,fullPreview.text);assert.equal(fullPreview.data.applied,false);assert.equal(fullPreview.data.previewRows.length,2);assert.equal(fullPreview.data.added,2);assert.deepEqual(fullPreview.data.previewRows[0].identities,fullPreview.data.previewRows[1].identities);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM clients').get().n,beforePreview,'Whole-file preview must not import clients');
 imported=await call('/api/base',{cookie:cookies.admin,body:{...baseImport,apply:true}});assert.equal(imported.status,200,imported.text);assert.equal(imported.data.applied,true);assert.ok(imported.data.backupId);
 assert.ok(db.prepare('SELECT COUNT(*) AS n FROM base_import_snapshots WHERE session=?').get(baseImport.session).n>0);
 imported=await call('/api/base',{cookie:cookies.admin,body:{...baseImport,apply:true}});assert.equal(imported.data.added,1,'Retry must return the original result');
 const importHistory=await call('/api/base?importHistory=1',{cookie:cookies.admin});assert.equal(importHistory.status,200,importHistory.text);assert.equal(importHistory.data.imports.find(x=>x.id===baseImport.session).added,1);assert.equal((await call('/api/base?importHistory=1',{cookie:policyOperator.cookie})).status,403);
 imported=await call('/api/base',{cookie:cookies.admin,body:{...baseImport,session:crypto.randomUUID(),apply:true}});assert.equal(imported.data.skipped,1);
 const originalImport=db.prepare("SELECT id,data,version FROM clients WHERE phone='+79991239876'").get();
 assert.equal(JSON.parse(originalImport.data).city,'Тула');assert.deepEqual(JSON.parse(originalImport.data).linkedPhones,['+79991239875']);
 const conflict=await call('/api/base',{cookie:cookies.admin,body:{...baseImport,session:crypto.randomUUID(),base:'M',apply:true,copyFields:true}});assert.equal(conflict.data.conflicts.length,0);assert.equal(conflict.data.skipped,1);assert.equal(conflict.data.moved,0);assert.equal(conflict.data.fieldsUpdated,0);
 assert.deepEqual(db.prepare('SELECT id,data,version FROM clients WHERE id=?').get(originalImport.id),originalImport,'Existing client must remain unchanged even with old copyFields enabled');
 const importedId=originalImport.id;assert.equal((await call('/api/crm',{cookie:cookies.admin})).data.clients.some(c=>c.id===importedId),false,'Free database records must not enter the CRM card payload');
 const denied=await call('/api/base',{cookie:cookies.admin,body:{action:'dispatch',base:'J',sheet:'К',project:'1',count:1}});assert.equal(denied.status,400);
 const baseAssigned=await call('/api/base',{cookie:cookies.admin,body:{action:'assign',base:'J',sheet:'Т1',operator:'one',count:1}});assert.equal(baseAssigned.status,200,baseAssigned.text);assert.equal(baseAssigned.data.assigned,1);
 console.log('Base HTTP: aggregate response, admin guard, Excel import preview/apply/backup/duplicates, cross-base conflicts, no free cards, blocked dispatch and manual assignment passed.');

 // Operator weeks: persisted policy, department listing, authorization and stale writes.
 const retentionBase=await call('/api/base',{cookie:cookies.admin});
 assert.equal(retentionBase.data.operators.find(e=>e.id==='one').department,'1');
 for(const operator of retentionBase.data.operators)assert.equal(operator.assignedClients,db.prepare("SELECT COUNT(*) AS n FROM clients WHERE json_extract(data,'$.owner')=?").get(operator.id).n);
 assert.match(retentionBase.data.statsPeriod.from,/^\d{4}-\d{2}-\d{2}$/);
 assert.ok(retentionBase.data.statsPeriod.to>=retentionBase.data.statsPeriod.from);

 const retentionConfig=structuredClone(retentionBase.data.config);
 retentionConfig.retention.operators.one={mode:'fixed',days:14,defaultWeeks:2,bands:[]};
 const retentionBody={config:retentionConfig,revision:retentionBase.data.revision};
 assert.equal((await call('/api/base',{cookie:policyOperator.cookie,body:retentionBody})).status,403);
 const retentionSaved=await call('/api/base',{cookie:cookies.admin,body:retentionBody});assert.equal(retentionSaved.status,200,retentionSaved.text);
 assert.equal((await call('/api/base',{cookie:cookies.admin})).data.config.retention.operators.one.days,14);
 assert.equal((await call('/api/base',{cookie:cookies.admin,body:retentionBody})).status,409);
 const invalidRetention=structuredClone(retentionConfig);invalidRetention.retention.operators.one.days=-7;
 assert.equal((await call('/api/base',{cookie:cookies.admin,body:{config:invalidRetention,revision:retentionSaved.data.revision}})).status,400);
 const retentionClient={id:'retention-client',name:'Retention test',phone:'+79998887766',owner:'one',sheet:'К',baseType:'M',returnSheet:'Т1',createdAt:new Date(Date.now()-30*86400000).toISOString(),assignmentStartedAt:new Date(Date.now()-30*86400000).toISOString(),importRetentionUntil:new Date(Date.now()+30*86400000).toISOString(),assignedUntil:'',version:1};
 retentionClient.assignmentStartedAt=retentionClient.createdAt;
 const retentionOrder={id:'retention-order',clientId:retentionClient.id,manager:'one',status:'redeemed',createdAt:retentionClient.createdAt,redeemedAt:new Date(Date.now()-20*86400000).toISOString(),updatedAt:retentionClient.createdAt,items:[],version:1};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(retentionClient.id,retentionClient.phone,JSON.stringify(retentionClient));
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(retentionOrder.id,retentionClient.id,JSON.stringify(retentionOrder));
 await call('/api/crm',{cookie:cookies.admin});
 const beforePayout=JSON.parse(db.prepare('SELECT data FROM clients WHERE id=?').get(retentionClient.id).data);
 assert.equal(beforePayout.owner,'','Expired assignment releases before commission payout');
 assert.equal(beforePayout.sheet,'П');assert.ok(beforePayout.releasedAt);
 const savedLedger=db.prepare("SELECT data FROM settings WHERE id='premium-ledger'").get();
 const retentionLedger=savedLedger?JSON.parse(savedLedger.data):{periods:{}};
 retentionLedger.periods['2026-01-1']={status:'paid',signatures:{},orders:[{externalId:retentionOrder.id,employeeId:'one',login:'one',department:'1',amount:0}]};
 db.prepare("INSERT INTO settings(id,data) VALUES('premium-ledger',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(JSON.stringify(retentionLedger));
 await call('/api/crm',{cookie:cookies.admin});
 const releasedRetention=JSON.parse(db.prepare('SELECT data FROM clients WHERE id=?').get(retentionClient.id).data);
 assert.equal(releasedRetention.owner,'');assert.equal(releasedRetention.releasedAt,beforePayout.releasedAt,'Payout must not restart the export pause');assert.equal(releasedRetention.sheet,'П');
 console.log('Operator retention: departments, persisted weeks, admin guard, conflict, validation and actual release overriding imported deadline passed.');
 // Manual creation uses the selected base and its configured entry sheet.
 const manualBase=await call('/api/base',{cookie:cookies.admin});
 const config=manualBase.data.config;config.J.importSheet='Ж1';config.J.sheets.push({...config.J.sheets.find(s=>s.name==='Т1'),name:'Ж1'});
 const manualConfig=await call('/api/base',{cookie:cookies.admin,body:{config,revision:manualBase.data.revision}});assert.equal(manualConfig.status,200,manualConfig.text);
 const manualClient={name:'Manual client',phone:'+79991237701',owner:'',source:'Вручную'};
 for(const [baseType,phone,sheet] of [['J','+79991237701','Ж1'],['M','+79991237702','Т1']]){
  const created=await call('/api/crm',{cookie:cookies.admin,body:{action:'createClient',baseType,client:{...manualClient,phone}}});assert.equal(created.status,200,created.text);
  const c=JSON.parse(db.prepare('SELECT data FROM clients WHERE phone=?').get(phone).data);assert.equal(c.baseType,baseType);assert.equal(c.sheet,sheet);assert.equal(c.owner,'');assert.ok(!c.distributedAt);
 }
 const manualOverview=await call('/api/base',{cookie:cookies.admin});assert.equal(manualOverview.data.summary.J['Ж1'].total,1);
 const duplicateManual=await call('/api/crm',{cookie:cookies.admin,body:{action:'createClient',baseType:'M',client:manualClient}});assert.equal(duplicateManual.status,400,duplicateManual.text);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM clients WHERE phone=?').get(manualClient.phone).n,1);assert.equal(JSON.parse(db.prepare('SELECT data FROM clients WHERE phone=?').get(manualClient.phone).data).baseType,'J');
 assert.equal((await call('/api/crm',{cookie:cookies.admin,body:{action:'createClient',baseType:'unknown',client:{...manualClient,phone:'+79991237703'}}})).status,400);
 assert.equal((await call('/api/crm',{cookie:policyOperator.cookie,body:{action:'createClient',client:{...manualClient,phone:'+79991237703'}}})).status,400);
 const headClient=await call('/api/crm',{cookie:cookies.head,body:{action:'createClient',client:{...manualClient,phone:'+79991237703',owner:'one'}}});assert.equal(headClient.status,200,headClient.text);
 const headAdded=JSON.parse(db.prepare('SELECT data FROM clients WHERE phone=?').get('+79991237703').data);assert.equal(headAdded.baseType,'M');assert.equal(headAdded.sheet,'К');assert.equal(headAdded.owner,'one');assert.ok(Math.abs(Date.parse(headAdded.trialUntil)-Date.now()-86400000)<10000);
 console.log('Manual client HTTP: admin M/J creation, configured entry sheet, counts, duplicate protection, invalid base, role guards and head assignment passed.');
 // A suspicious address must be explicitly reviewed before any order/client write.
 const suspectAddress={postalCode:'',region:'Московская обл',city:'г Подольск',street:'пр-кт Ленина',house:'д 16, к 15',flat:''};
 const suspectCreate={action:'createOrder',clientId:headAdded.id,items:[],address:'Московская обл, г Подольск, пр-кт Ленина, д 16 к 15',addressParts:suspectAddress};
 const ordersBefore=db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
 for(const addressConfirmed of [undefined,false,'true']){
  const warning=await call('/api/crm',{cookie:cookies.admin,body:{...suspectCreate,addressConfirmed}});assert.equal(warning.status,400,warning.text);assert.match(warning.data.error,/Индекс не определён/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,ordersBefore);
  assert.equal(JSON.parse(db.prepare('SELECT data FROM clients WHERE id=?').get(headAdded.id).data).address||'','');
 }
 const confirmedAddress=await call('/api/crm',{cookie:cookies.admin,body:{...suspectCreate,addressConfirmed:true}});assert.equal(confirmedAddress.status,200,confirmedAddress.text);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,ordersBefore+1);
 const reviewedOrder=confirmedAddress.data.state.orders.find(o=>o.clientId===headAdded.id);assert.deepEqual(reviewedOrder.addressParts,suspectAddress);
 assert.ok(confirmedAddress.data.state.events.some(e=>e.orderId===reviewedOrder.id&&e.text.includes('адрес проверен вручную')));
 assert.equal(JSON.parse(db.prepare('SELECT data FROM clients WHERE id=?').get(headAdded.id).data).address,suspectCreate.address);
 const cleanClient=await call('/api/crm',{cookie:cookies.head,body:{action:'createClient',client:{...manualClient,phone:'+79991237704',owner:'one'}}});assert.equal(cleanClient.status,200,cleanClient.text);
 const cleanId=JSON.parse(db.prepare('SELECT data FROM clients WHERE phone=?').get('+79991237704').data).id;
 const cleanAddress=await call('/api/crm',{cookie:cookies.admin,body:{...suspectCreate,clientId:cleanId,address:'142106, Московская обл, г Подольск, пр-кт Ленина, д 16, кв 15',addressParts:{...suspectAddress,postalCode:'142106',house:'д 16',flat:'кв 15'}}});assert.equal(cleanAddress.status,200,cleanAddress.text);
 console.log('Order address HTTP: warning without writes, explicit boolean confirmation, audit, client synchronization and normal creation passed.');
 // Regression: an operator removes a postcode from an existing order.
 const addressEditor=await fixture('address-edit-operator');
 const editClient=await call('/api/crm',{cookie:cookies.admin,body:{action:'createClient',client:{...manualClient,phone:'+79991237705',owner:addressEditor.e.id}}});assert.equal(editClient.status,200,editClient.text);
 const addressClient=JSON.parse(db.prepare('SELECT data FROM clients WHERE phone=?').get('+79991237705').data);
 const validParts={...suspectAddress,postalCode:'142106',house:'д 16',flat:'кв 15'};
 const createdForEdit=await call('/api/crm',{cookie:addressEditor.cookie,body:{...suspectCreate,clientId:addressClient.id,address:'142106, г Подольск, пр-кт Ленина, д 16, кв 15',addressParts:validParts}});assert.equal(createdForEdit.status,200,createdForEdit.text);
 let orderForEdit=createdForEdit.data.state.orders.find(o=>o.clientId===addressClient.id);
 const withoutPostcode={action:'updateOrder',id:orderForEdit.id,version:orderForEdit.version,items:[],address:'г Подольск, пр-кт Ленина, д 16, кв 15',addressParts:{...validParts,postalCode:''}};
 const orderBeforeEdit=db.prepare('SELECT * FROM orders WHERE id=?').get(orderForEdit.id);
 const clientBeforeEdit=db.prepare('SELECT * FROM clients WHERE id=?').get(addressClient.id);
 for(const addressConfirmed of [undefined,false,'true']){
  const failedEdit=await call('/api/crm',{cookie:addressEditor.cookie,body:{...withoutPostcode,addressConfirmed}});assert.equal(failedEdit.status,400,failedEdit.text);assert.match(failedEdit.data.error,/Индекс не определён/);
  assert.deepEqual(db.prepare('SELECT * FROM orders WHERE id=?').get(orderForEdit.id),orderBeforeEdit);
  assert.deepEqual(db.prepare('SELECT * FROM clients WHERE id=?').get(addressClient.id),clientBeforeEdit);
 }
 const confirmedEdit=await call('/api/crm',{cookie:addressEditor.cookie,body:{...withoutPostcode,addressConfirmed:true}});assert.equal(confirmedEdit.status,200,confirmedEdit.text);
 orderForEdit=confirmedEdit.data.state.orders.find(o=>o.id===orderForEdit.id);assert.equal(orderForEdit.addressParts.postalCode,'');
 assert.ok(confirmedEdit.data.state.events.some(e=>e.orderId===orderForEdit.id&&e.text.includes('сохранение подтверждено несмотря на предупреждение')));
 assert.equal(JSON.parse(db.prepare('SELECT data FROM clients WHERE id=?').get(addressClient.id).data).addressParts.postalCode,'');
 const fixedEdit=await call('/api/crm',{cookie:addressEditor.cookie,body:{...withoutPostcode,version:orderForEdit.version,address:'142106, г Подольск, пр-кт Ленина, д 16, кв 15',addressParts:validParts}});assert.equal(fixedEdit.status,200,fixedEdit.text);
 orderForEdit=fixedEdit.data.state.orders.find(o=>o.id===orderForEdit.id);
 const basketOnly=await call('/api/crm',{cookie:addressEditor.cookie,body:{action:'updateOrder',id:orderForEdit.id,version:orderForEdit.version,items:[],comment:'Only comment changes'}});assert.equal(basketOnly.status,200,basketOnly.text);assert.deepEqual(basketOnly.data.state.orders.find(o=>o.id===orderForEdit.id).addressParts,validParts);
 console.log('Order editing address HTTP: operator postcode removal blocked, order/client unchanged, explicit override audited, correction accepted and omitted address parts preserved.');
 // Delivery changes must save the new route and admin handoff atomically.
 for(const action of ['updateDelivery','updateOrder'])for(const [from,to] of [
  ['russian_post','cdek_pickup'],['moscow_courier','cdek_courier'],
  ['cdek_pickup','moscow_courier'],['cdek_courier','russian_post'],
  ['moscow_courier','russian_post'],['russian_post','moscow_courier'],
  ['cdek_pickup','cdek_courier']
 ]){
  const id=`delivery-review-${action}-${from}-${to}`,at=new Date().toISOString();
  const original={...flow,id,clientId:cleanId,status:'extra',delivery:from,address:'142106, г Подольск, пр-кт Ленина, д 16, кв 15',addressParts:validParts,items:[{name:'Test',quantity:1,price:100}],extra:true,finalHandoffAt:at,confirmationStartedAt:at,confirmationHours:48,noAnswerDeadline:internalDeadline(at,24),packingWaybillAt:at,manualDeliveryCost:100,contact:'callback',due:new Date(Date.now()+3600000).toISOString()};
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(id,cleanId,JSON.stringify(original));
  const snapshot=db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  const body={action,id,version:snapshot.version,delivery:to,addressConfirmed:true};
  const needsReview=!from.startsWith('cdek_')&&to.startsWith('cdek_');
  const channelChanged=!(from.startsWith('cdek_')&&to.startsWith('cdek_'));
  if(needsReview){
   for(const adminReviewConfirmed of [undefined,false,'true']){
    const denied=await call('/api/crm',{cookie:editor.cookie,body:{...body,adminReviewConfirmed}});assert.equal(denied.status,400,denied.text);assert.match(denied.data.error,/проверка администратора/);
    assert.deepEqual(db.prepare('SELECT * FROM orders WHERE id=?').get(id),snapshot);
   }
  }
  const saved=await call('/api/crm',{cookie:editor.cookie,body:{...body,adminReviewConfirmed:true}});assert.equal(saved.status,200,id+": "+saved.text);
  const next=saved.data.state.orders.find(o=>o.id===id);assert.equal(next.delivery,to);assert.equal(next.status,needsReview?'check':to==='moscow_courier'?'packing':'extra');
  assert.equal(next.packingWaybillAt,undefined);assert.equal(next.manualDeliveryCost,undefined);
  if(channelChanged){assert.deepEqual(next.deliveryChange,{from,to,at:next.deliveryChange.at,by:editor.e.id,name:editor.e.name});assert.ok(saved.data.state.events.some(e=>e.orderId===id&&e.text.includes('Способ доставки изменён:')));}
  else assert.equal(next.deliveryChange,undefined,'CDEK subtype change is not a channel change');
  assert.equal((await call('/api/crm',{cookie:editor.cookie,body:{...body,adminReviewConfirmed:true}})).status,400,'stale save cannot overwrite admin handoff');
  if(needsReview){
   assert.equal(next.noAnswerDeadline,undefined);assert.equal(next.finalHandoffAt,undefined);assert.equal(next.confirmationStartedAt,undefined);assert.equal(next.contact,'none');assert.equal(next.due,'');assert.equal(next.extra,false);
   assert.equal((await call('/api/crm',{cookie:editor.cookie,body:{action:'transition',id,version:next.version,to:'packing'}})).status,400,'logistic cannot pass admin review');
   const decision=action==='updateOrder'?'extra':'packing';
   const reviewed=await call('/api/crm',{cookie:cookies.admin,body:{action:'transition',id,version:next.version,to:decision}});assert.equal(reviewed.status,200,reviewed.text);
   const after=reviewed.data.state.orders.find(o=>o.id===id);assert.equal(after.status,decision);assert.ok(after.adminReviewedAt);assert.deepEqual(after.deliveryChange,next.deliveryChange);
   if(decision==='extra'){
    assert.ok(after.confirmationStartedAt);assert.ok(after.noAnswerDeadline);assert.equal(after.finalHandoffAt,undefined);
    const packed=await call('/api/crm',{cookie:editor.cookie,body:{action:'transition',id,version:after.version,to:'packing',...checkedHandoff(db,id)}});assert.equal(packed.status,200,packed.text);
   }
  }
  db.prepare('DELETE FROM orders WHERE id=?').run(id);
 }
 console.log('Delivery review and badge HTTP: both save paths, six channel directions, explicit confirmation, no writes on cancel, stale versions, cleared timers, admin packing/extra, preserved marker and unchanged CDEK subtype passed.');
 const secondAdminSession=(await login('admin')).headers.get('set-cookie').split(';')[0];
 const adminRaw=db.prepare("SELECT data,version FROM employees WHERE id='admin'").get();
 const adminCard={...JSON.parse(adminRaw.data),version:adminRaw.version};
 const adminReset=await save('admin',adminCard,{department:undefined,password:changed});
 assert.equal(adminReset.status,200,adminReset.text);
 assert.equal((await call('/api/auth/me',{cookie:cookies.admin})).status,401);
 assert.equal((await call('/api/auth/me',{cookie:secondAdminSession})).status,401);
 assert.equal((await login('admin')).status,401);
 assert.equal((await login('admin',changed)).status,200);
 console.log('Admin password save without department passed; all previous admin sessions revoked. Synthetic credentials only.');
 // A head can continue drafts and rework for their own department, with normal stage/lease guards.
 const draftHead=await fixture('draft-head','draft-dept','department_head'),draftOp=await fixture('draft-op','draft-dept');
 const draftClient={id:'head-draft-client',phone:'+79990000991',name:'Draft client',source:'Test',city:'',address:'',owner:draftOp.e.id,createdAt:new Date().toISOString(),version:1};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(draftClient.id,draftClient.phone,JSON.stringify(draftClient));
 const headDraft={id:'head-draft-order',clientId:draftClient.id,manager:draftOp.e.id,status:'draft',delivery:'',items:[],address:'',comment:'',contact:'none',due:'',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),version:1};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(headDraft.id,draftClient.id,JSON.stringify(headDraft));
 const editDraft=()=>call('/api/crm',{cookie:draftHead.cookie,body:{action:'updateOrder',id:headDraft.id,version:db.prepare('SELECT version FROM orders WHERE id=?').get(headDraft.id).version,delivery:'moscow_courier',items:[],address:'Москва, тестовый адрес, дом 1',addressConfirmed:true,newOrderComment:'Head checked draft'}});
 const draftSaved=await editDraft();assert.equal(draftSaved.status,200,JSON.stringify(draftSaved.data));
 assert.equal(JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(headDraft.id).data).manager,draftOp.e.id);
 for(const status of ['confirm','packing','shipping','redeemed']){
  db.prepare("UPDATE orders SET data=json_set(data,'$.status',?) WHERE id=?").run(status,headDraft.id);
  assert.equal((await editDraft()).status,400,status);
 }
 db.prepare("UPDATE orders SET data=json_set(data,'$.status','draft','$.manager','two') WHERE id=?").run(headDraft.id);
 assert.equal((await editDraft()).status,403,'Foreign department draft denied');
 db.prepare("UPDATE orders SET data=json_set(data,'$.manager',?) WHERE id=?").run(draftOp.e.id,headDraft.id);
 const draftLease=crypto.randomUUID();
 assert.equal((await call('/api/order-access',{cookie:draftOp.cookie,body:{action:'acquire',orderId:headDraft.id,token:draftLease}})).data.editable,true);
 assert.equal((await editDraft()).status,409,'Operator active editor protects draft');
 await call('/api/order-access',{cookie:draftOp.cookie,body:{action:'release',orderId:headDraft.id,token:draftLease}});
 db.prepare("UPDATE orders SET data=json_set(data,'$.status','rework','$.reworkHours',NULL) WHERE id=?").run(headDraft.id);
 const reworkSaved=await editDraft();assert.equal(reworkSaved.status,200,JSON.stringify(reworkSaved.data));
 db.prepare("UPDATE orders SET data=json_set(data,'$.status','confirm','$.contact','missed','$.confirmationHours',NULL) WHERE id=?").run(headDraft.id);
 const followup=await call('/api/crm',{cookie:draftHead.cookie,body:{action:'updateOrder',id:headDraft.id,version:db.prepare('SELECT version FROM orders WHERE id=?').get(headDraft.id).version,operatorFollowup:true,items:[],addressConfirmed:true,logisticMessage:'Head reached client'}});
 assert.equal(followup.status,400,JSON.stringify(followup.data));
 const continued=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(headDraft.id).data);
 assert.equal(continued.clientWaiting,undefined);assert.equal(continued.manager,draftOp.e.id);
 db.prepare("UPDATE orders SET data=json_remove(json_set(data,'$.status','draft','$.contact','none'),'$.clientWaiting') WHERE id=?").run(headDraft.id);
 console.log('Head draft/rework/followup, scope, author and editor lease passed');
 for(const [id,name] of [['basket-goods','Basket goods'],['basket-total','ИТОГО']]){
  db.prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').run(id,name.toLowerCase(),JSON.stringify({name,sku:id,weight:1,cost:1}));
  db.prepare('INSERT INTO stock_movements(id,product_id,quantity,reason,actor_id,at) VALUES(?,?,?,?,?,?)').run(id,id,100,'Synthetic fixture','admin',new Date().toISOString());
 }
 const saveTotal=(quantity,price=5000)=>call('/api/crm',{cookie:draftHead.cookie,body:{action:'updateOrder',id:headDraft.id,version:db.prepare('SELECT version FROM orders WHERE id=?').get(headDraft.id).version,items:[{name:'Basket goods',quantity,price:0},{name:'ИТОГО',quantity:1,price}],addressConfirmed:true}});
 assert.equal((await saveTotal(3,5000.01)).status,400);
 for(const quantity of [3,5]){
  const saved=await saveTotal(quantity);assert.equal(saved.status,200,JSON.stringify(saved.data));
  const items=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(headDraft.id).data).items;
  assert.equal(items[0].quantity,quantity);assert.equal(items.at(-1).name,'ИТОГО');
  assert.equal(items.reduce((sum,item)=>sum+Math.round(item.price*100)*item.quantity,0),500000);
  assert.equal(db.prepare("SELECT reserved FROM product_stock WHERE id='basket-goods'").get().reserved,quantity);
 }
 const basketClient={...draftClient,id:'basket-new-client',phone:'+79990000992'};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(basketClient.id,basketClient.phone,JSON.stringify(basketClient));
 const fractionalBasket=await call('/api/crm',{cookie:draftOp.cookie,body:{action:'createOrder',clientId:basketClient.id,addressConfirmed:true,items:[{name:'Basket goods',quantity:2,price:0},{name:'ИТОГО',quantity:1,price:1234.56}]}});
 assert.equal(fractionalBasket.status,400);
 const newBasket=await call('/api/crm',{cookie:draftOp.cookie,body:{action:'createOrder',clientId:basketClient.id,addressConfirmed:true,items:[{name:'Basket goods',quantity:2,price:0},{name:'ИТОГО',quantity:1,price:1234}]}});
 assert.equal(newBasket.status,200,JSON.stringify(newBasket.data));
 const createdBasket=JSON.parse(db.prepare('SELECT data FROM orders WHERE client_id=?').get(basketClient.id).data);
 assert.equal(createdBasket.items.at(-1).price,1234);
 console.log('Basket total HTTP: zero-priced goods, exact total, quantity edits and warehouse reservation passed');

 // Cancellation requests from incoming calls preserve stage until logistics resolves them.
 const cancelLog=await fixture('cancel-log','','logistic'),cancelOtherLog=await fixture('cancel-other-log','','logistic');
 let cancelIndex=0;
 function cancellationFixture(patch={}){
  const id='cancel-order-'+(++cancelIndex),incomingId='cancel-incoming-'+cancelIndex;
  const o={...headDraft,id,clientId:draftClient.id,status:'packing',delivery:'russian_post',manager:draftOp.e.id,items:[{name:'Basket goods',quantity:1,price:100}],round:1,...patch};
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(id,o.clientId,JSON.stringify(o));
  db.prepare('INSERT INTO incoming_calls(id,client_id,assignee_id,department_id,at,phone,called_number) VALUES(?,?,?,?,?,?,?)').run(incomingId,o.clientId,draftOp.e.id,draftHead.e.department,new Date().toISOString(),draftClient.phone,'+79990000000');
  return {id,incomingId};
 }
 const cancelOrder=id=>({...JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(id).data),version:db.prepare('SELECT version FROM orders WHERE id=?').get(id).version});
 const requestCancel=(f,cookie=draftOp.cookie,extra={})=>call('/api/crm',{cookie,body:{action:'requestOrderCancellation',id:f.id,version:cancelOrder(f.id).version,incomingId:f.incomingId,reason:'Client called and requested cancellation',...extra}});
 const resolveCancel=(f,cookie=cancelLog.cookie,extra={})=>call('/api/crm',{cookie,body:{action:'resolveOrderCancellation',id:f.id,version:cancelOrder(f.id).version,requestId:cancelOrder(f.id).cancellationRequest?.id,decision:'cancel',...extra}});
 const cancelF=cancellationFixture();
 assert.equal((await requestCancel(cancelF,cookies.two)).status,403);
 assert.equal((await requestCancel(cancelF,draftOp.cookie,{reason:''})).status,400);
 const stockBeforeCancel=db.prepare("SELECT reserved FROM product_stock WHERE id='basket-goods'").get().reserved;
 const requestedCancel=await requestCancel(cancelF);assert.equal(requestedCancel.status,200,JSON.stringify(requestedCancel.data));
 assert.equal(cancelOrder(cancelF.id).status,'packing');
 assert.equal(cancelOrder(cancelF.id).cancellationRequest.by,draftOp.e.id);
 assert(db.prepare('SELECT closed_at FROM incoming_calls WHERE id=?').get(cancelF.incomingId).closed_at);
 assert.equal((await requestCancel(cancelF)).status,400);
 const cancelLogState=await call('/api/crm',{cookie:cancelLog.cookie});
 assert(cancelLogState.data.tasks.some(r=>r.orderId===cancelF.id&&r.kind==='order-cancellation'));
 assert(cancelLogState.data.reminders.some(r=>r.orderId===cancelF.id&&r.kind==='order-cancellation'&&!r.resolved));
 assert.equal((await resolveCancel(cancelF,draftOp.cookie)).status,400);
 assert.equal((await resolveCancel(cancelF,cancelLog.cookie,{version:0})).status,400);
 assert.equal((await resolveCancel(cancelF)).status,200);
 assert.equal(cancelOrder(cancelF.id).status,'refused');assert.equal(cancelOrder(cancelF.id).manager,draftOp.e.id);
 assert.equal(cancelOrder(cancelF.id).cancellationAuthor.id,cancelLog.e.id);
 const cancelNotices=db.prepare("SELECT employee_id,data FROM reminders WHERE json_extract(data,'$.kind')='order-cancelled' AND json_extract(data,'$.orderId')=?").all(cancelF.id);
 assert(cancelNotices.some(r=>r.employee_id===draftOp.e.id));assert(cancelNotices.some(r=>r.employee_id===draftHead.e.id));assert(cancelNotices.every(r=>r.employee_id!==cancelLog.e.id));
 assert.match(JSON.parse(cancelNotices[0].data).text,/Client called and requested cancellation/);
 assert.equal(db.prepare("SELECT reserved FROM product_stock WHERE id='basket-goods'").get().reserved,stockBeforeCancel-1);
 assert.equal((await resolveCancel(cancelF)).status,400);
 for(const patch of [{testOnly:true,cdekExported:true,delivery:'cdek_pickup'},{cdekTransferredAt:new Date().toISOString(),delivery:'cdek_pickup'},{status:'shipping',delivery:'russian_post'},{courier:{id:'synthetic-courier',phase:'pending'},delivery:'moscow_courier'}]){
  const f=cancellationFixture(patch);assert.equal((await requestCancel(f)).status,200);
  const before=cancelOrder(f.id);assert.equal((await resolveCancel(f)).status,400);
  assert.equal(cancelOrder(f.id).status,before.status);assert.equal(cancelOrder(f.id).cancellationRequest.status,'pending');
  assert.equal((await resolveCancel(f,cancelLog.cookie,{decision:'reject',reason:'Already handed to delivery'})).status,200);
  assert.equal(cancelOrder(f.id).cancellationRequest.status,'rejected');
 }
 const raceF=cancellationFixture({delivery:'cdek_pickup'});assert.equal((await requestCancel(raceF)).status,200);
 db.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('cdek-shipment-'+raceF.id,JSON.stringify({state:'sending'}));
 assert.equal((await resolveCancel(raceF)).status,400);assert.equal(cancelOrder(raceF.id).status,'packing');
 const duplicateF=cancellationFixture();assert.equal((await requestCancel(duplicateF)).status,200);
 const concurrentCancel=await Promise.all([resolveCancel(duplicateF),resolveCancel(duplicateF,cancelOtherLog.cookie)]);
 assert.equal(concurrentCancel.filter(r=>r.status===200).length,1);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM events WHERE order_id=? AND json_extract(data,'$.text') LIKE 'Заказ отменён по просьбе клиента%'").get(duplicateF.id).n,1);
 const closedF=cancellationFixture();db.prepare("UPDATE incoming_calls SET closed_at=? WHERE id=?").run(new Date().toISOString(),closedF.incomingId);
 assert.equal((await requestCancel(closedF)).status,400);assert.equal(cancelOrder(closedF.id).cancellationRequest,undefined);
 console.log('Incoming cancellation: scope, reason, request/decision notifications, carrier guards, stock release, stale and concurrent writes passed');

 // Historical LV snapshots use 1.0; saving contact serializes them as 1.
 const legacyLog=await fixture('legacy-contact-log','1','logistic');
 const legacyOrder={id:'lv-contact-normalization',clientId:'c-one',manager:'one',logistic:'',status:'extra',legacyLv:{orderId:'fixture'},items:[{name:'Historical missing catalog good',quantity:1,price:13000}],comment:'',reason:'',contact:'none',due:'',round:0,extra:true,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),version:1};
 const rawLegacy=JSON.stringify(legacyOrder).replace('"quantity":1,','"quantity":1.0,').replace('"price":13000','"price":13000.0');
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(legacyOrder.id,legacyOrder.clientId,rawLegacy);
 const oldGuard=db.prepare("SELECT sql FROM sqlite_master WHERE name='stock_order_update'").get().sql.replace("json_extract(old_i.value,'$.name') IS json_extract(i.value,'$.name') AND json_extract(old_i.value,'$.quantity') IS json_extract(i.value,'$.quantity') AND json_extract(old_i.value,'$.price') IS json_extract(i.value,'$.price')",'old_i.value=i.value');
 db.exec('DROP TRIGGER stock_order_update');db.exec(oldGuard);db.exec("DELETE FROM settings WHERE id='order-catalog-comparison-v2'");
 assert.throws(()=>db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(legacyOrder),legacyOrder.id),/Выберите товар/);
 const legacySnapshot=await call('/api/crm',{cookie:legacyLog.cookie});
 const legacyVersion=legacySnapshot.data.orders.find(o=>o.id===legacyOrder.id).version;
 const legacyContact=await call('/api/crm',{cookie:legacyLog.cookie,body:{action:'contact',id:legacyOrder.id,version:legacyVersion,contact:'missed',reason:'Автоответчик',due:''}});
 assert.equal(legacyContact.status,200,legacyContact.text);
 const legacySaved=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(legacyOrder.id).data);
 assert.equal(legacySaved.contact,'missed');assert.equal(legacySaved.reason,'Автоответчик');assert.deepEqual(legacySaved.items,legacyOrder.items);
 assert.ok(db.prepare("SELECT id FROM settings WHERE id='order-catalog-comparison-v2'").get());
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM events WHERE order_id=? AND json_extract(data,'$.text') LIKE 'Недозвон%'").get(legacyOrder.id).n,1);
 const cheatOperator=await fixture('cheat-operator','2');
 db.prepare("UPDATE employees SET data=json_set(data,'$.alias',?) WHERE id=?").run('Courier alias',cheatOperator.e.id);
 const cheatOrder={...legacyOrder,id:'moscow-cheatsheet',manager:cheatOperator.e.id,delivery:'moscow_courier',status:'packing',logisticComment:'Bring after 12',courier:{id:'missing-courier',name:'Assigned courier'}};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(cheatOrder.id,cheatOrder.clientId,JSON.stringify(cheatOrder));
 const cheat=await call('/api/warehouse/waybill?format=cheatsheet&orderId='+cheatOrder.id,{cookie:legacyLog.cookie});
 assert.equal(cheat.status,200,cheat.text);assert.equal(cheat.data.amount,13000);assert.equal(cheat.data.author,'POD_ Courier alias');assert.equal(cheat.data.courier,'Assigned courier');assert.equal(cheat.data.comment,'Bring after 12');
 const form=await call('/api/warehouse/waybill?orderId='+cheatOrder.id,{cookie:legacyLog.cookie});
 assert.equal(form.status,200,form.text);assert.equal(form.data.operator,cheat.data.author);
 assert.equal(JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(cheatOrder.id).data).packingWaybillAt,undefined);
 assert.equal((await call('/api/warehouse/waybill?format=cheatsheet&orderId='+legacyOrder.id,{cookie:legacyLog.cookie})).status,400);
 assert.equal((await call('/api/warehouse/waybill?format=cheatsheet&orderId='+cheatOrder.id,{cookie:cheatOperator.cookie})).status,403);
 console.log('Legacy contact migration, unchanged basket, event and Moscow cheatsheet permissions passed');
 const fastAdmin=await fixture('fast-save-admin','1','admin');
 const fastOrder={...legacyOrder,id:'fast-save-order',status:'check',address:'Test address'};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(fastOrder.id,fastOrder.clientId,JSON.stringify(fastOrder));
 const fastBefore=await call('/api/crm',{cookie:fastAdmin.cookie});
 const fastVersion=fastBefore.data.orders.find(o=>o.id===fastOrder.id).version;
 const fastSaved=await call('/api/crm',{cookie:fastAdmin.cookie,body:{action:'transition',id:fastOrder.id,version:fastVersion,to:'packing',responseMode:'order-patch'}});
 assert.equal(fastSaved.status,200,fastSaved.text);assert.equal(fastSaved.data.state,undefined);
 assert.equal(fastSaved.data.statePatch.orders.find(o=>o.id===fastOrder.id).status,'packing');
 assert(fastSaved.data.statePatch.clients.some(c=>c.id===fastOrder.clientId));assert(fastSaved.data.statePatch.events.some(e=>e.orderId===fastOrder.id));
 assert(fastSaved.text.length<fastBefore.text.length/2,'Saving one order must not resend the full database');
 assert.equal((await call('/api/crm',{cookie:fastAdmin.cookie,body:{action:'transition',id:fastOrder.id,version:fastVersion,to:'packing',responseMode:'order-patch'}})).status,400,'Stale writes still fail');
 const fastRead=await call('/api/crm',{cookie:fastAdmin.cookie});assert.equal(fastRead.data.orders.find(o=>o.id===fastOrder.id).status,'packing');
 const mergedFast=mergeOrderSavePatch(fastBefore.data,fastSaved.data.statePatch);
 for(const key of ['orders','clients','events'])assert.deepEqual([...mergedFast[key]].sort((a,b)=>a.id.localeCompare(b.id)),[...fastRead.data[key]].sort((a,b)=>a.id.localeCompare(b.id)),key+' patch must match the next full read');
 for(const key of ['tasks','reminders','incoming','clientReminders','clientWork'])assert.deepEqual(mergedFast[key],fastRead.data[key],key+' must be refreshed by the POST response');
 const fastEvents=db.prepare('SELECT COUNT(*) AS n FROM events WHERE order_id=?').get(fastOrder.id).n;
 const fastCurrent=fastRead.data.orders.find(o=>o.id===fastOrder.id);
 const competing=await Promise.all(['first','second'].map(text=>call('/api/crm',{cookie:fastAdmin.cookie,body:{action:'comment',id:fastOrder.id,version:fastCurrent.version,text,responseMode:'order-patch'}})));
 assert.equal(competing.filter(r=>r.status===200).length,1,'One optimistic version has only one successful writer');
 assert.equal(competing.filter(r=>r.status===400).length,1);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM events WHERE order_id=?').get(fastOrder.id).n,fastEvents+1,'Rejected writes leave no ghost event');
 const scoped=await fixture('patch-scope-operator','patch-scope');
 const scopedClient={id:'patch-scope-client',owner:scoped.e.id,name:'Synthetic scoped client',phone:'+79999999801',source:'Synthetic',sheet:'К',createdAt:new Date().toISOString(),version:1};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(scopedClient.id,scopedClient.phone,JSON.stringify(scopedClient));
 const scopedOrder={...fastOrder,id:'patch-scope-order',clientId:scopedClient.id,manager:scoped.e.id,status:'draft',items:[],createdAt:new Date().toISOString()};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(scopedOrder.id,scopedOrder.clientId,JSON.stringify(scopedOrder));
 const scopedRead=await call('/api/crm',{cookie:scoped.cookie});
 const scopedCommand={action:'comment',id:scopedOrder.id,version:scopedRead.data.orders.find(o=>o.id===scopedOrder.id).version,text:'Synthetic scoped comment',responseMode:'order-patch'};
 assert.equal((await call('/api/crm',{cookie:scoped.cookie,body:{...scopedCommand,actorId:fastAdmin.e.id}})).status,403,'Spoofing an actor is rejected, including compact requests');
 const scopedSaved=await call('/api/crm',{cookie:scoped.cookie,body:scopedCommand});
 assert.equal(scopedSaved.status,200,scopedSaved.text);assert.equal(scopedSaved.data.statePatch,undefined,'A requested patch never grants admin scope');
 assert.equal(scopedSaved.data.state.currentEmployeeId,scoped.e.id);assert(!scopedSaved.data.state.orders.some(o=>o.id===fastOrder.id));
 assert(scopedSaved.data.state.clients.every(c=>!c.phone),'Operator fallback still redacts phones');
 assert.equal((await call('/api/crm',{cookie:scoped.cookie,body:{action:'comment',id:fastOrder.id,version:fastCurrent.version+1,text:'Forbidden',responseMode:'order-patch'}})).status,403);
 const callbackDue=new Date(Date.now()+3600000).toISOString();
 const callbackSaved=await call('/api/crm',{cookie:fastAdmin.cookie,body:{action:'contact',id:scopedOrder.id,version:scopedSaved.data.state.orders.find(o=>o.id===scopedOrder.id).version,contact:'callback',reason:'Synthetic callback',due:callbackDue,responseMode:'order-patch'}});
 assert.equal(callbackSaved.status,200,callbackSaved.text);
 assert.equal(callbackSaved.data.statePatch.orders.find(o=>o.id===scopedOrder.id).due,callbackDue);
 const callbackId='call:'+scopedOrder.id+':'+callbackDue;
 assert(db.prepare('SELECT id FROM reminders WHERE employee_id=? AND id=?').get(scoped.e.id,callbackId),'Compact response still fans reminders out to the operator without an extra GET');
 const callbackVersion=callbackSaved.data.statePatch.orders.find(o=>o.id===scopedOrder.id).version;
 const callbackClosed=await call('/api/crm',{cookie:fastAdmin.cookie,body:{action:'contact',id:scopedOrder.id,version:callbackVersion,contact:'missed',reason:'Synthetic no callback',due:'',responseMode:'order-patch'}});
 assert.equal(callbackClosed.status,200,callbackClosed.text);
 const callbackRead=await call('/api/crm',{cookie:scoped.cookie});
 assert.equal(callbackRead.data.reminders.find(r=>r.id===callbackId).resolved,true,'Resolved callback remains consistent after a compact save');
 console.log('Compact admin order save, history, payload size and version guard passed');
 {
  const viewer=await fixture('E-45fa4ec3-eac','','purchasing');
  const head=await fixture('E-e6ff2801-067','MNV_','department_head');
  const buyer=await fixture('ordinary-purchasing','','purchasing');
  const operator=await fixture('delegated-op','MNV_');
  for(const employee of [operator.e,buyer.e]){
   records(employee.id);
   db.prepare("UPDATE orders SET data=json_set(data,'$.importedPayment',json(?)) WHERE id=?").run(JSON.stringify({periodId:'2026-10-2',amount:125,source:'fixture'}),employee.id+'-o-redeemed');
  }
  for(const path of [premiumPath,'/api/premium/archive','/api/premium/statistics?month=2026-10']){
   const actual=await call(path,{cookie:viewer.cookie}),expected=await call(path,{cookie:head.cookie});
   assert.equal(actual.status,200,actual.text);
   assert.equal(expected.status,200,expected.text);
   const {calculatedPayroll,editableVersions,...report}=actual.data;
   if(path===premiumPath)assert.deepEqual(editableVersions,{[operator.e.id]:1});
   assert.deepEqual(report,expected.data);
   if(calculatedPayroll)assert.ok(calculatedPayroll.every(row=>row.department==='MNV_'));
   assert.equal((await call(path,{cookie:buyer.cookie})).status,403);
  }
  for(const section of ['created','buyouts','shipped','confirmation']){
   const path='/api/operator-statistics?section='+section;
   const scoped=await call(path+'&scope=own',{cookie:viewer.cookie});
   const expected=await call(path+'&department=MNV_&scope=all',{cookie:head.cookie});
   assert.equal(scoped.status,200,scoped.text);assert.equal(expected.status,200,expected.text);
   assert.deepEqual(scoped.data.rows,expected.data.rows);
   if(section==='created')assert.ok(scoped.data.rows.some(r=>r.id===operator.e.id));
   assert.equal((await call(path+'&department=SKP_',{cookie:viewer.cookie})).status,403);
   assert.equal((await call(path,{cookie:buyer.cookie})).status,403);
  }
  assert.equal((await call('/api/operator-statistics?section=base',{cookie:viewer.cookie})).status,403);
  const orderReport=await call('/api/premium?scope=orders',{cookie:viewer.cookie});
  assert.equal(orderReport.status,200,orderReport.text);
  assert.deepEqual(orderReport.data.rows.map(row=>row.id),[operator.e.id+'-o-redeemed']);
  assert.equal((await call(premiumPath+'&actorId='+head.e.id,{cookie:viewer.cookie})).status,403);
  const edit={...premiumBody,employeeId:operator.e.id,adjustment:{...adjustments,official:0}};
  for(const id of [head.e.id,buyer.e.id,'two']){
   assert.equal((await call(premiumPath,{cookie:viewer.cookie,body:{...edit,employeeId:id}})).status,403);
  }
  assert.equal((await call(premiumPath,{cookie:viewer.cookie,body:{...edit,adjustment:adjustments}})).status,403);
  const edited=await call(premiumPath,{cookie:viewer.cookie,body:edit});
  assert.equal(edited.status,200,edited.text);
  assert.equal(edited.data.editableVersions[operator.e.id],2);
  const changed=(await call(premiumPath,{cookie:head.cookie})).data.adjustments[operator.e.id];
  assert.equal(changed.salary,edit.adjustment.salary);
  assert.equal(changed.updatedBy,viewer.e.id);
  assert.equal((await call(premiumPath,{cookie:viewer.cookie,body:edit})).status,409);
  assert.equal((await call('/api/premium/lifecycle',{cookie:viewer.cookie,body:{}})).status,403);
  // The first signature fixes membership, but only locks the signing department.
  const period='2026-10-2';
  const priorLedger=db.prepare("SELECT data FROM settings WHERE id='premium-ledger'").get().data;
  const setLedger=db.prepare("UPDATE settings SET data=? WHERE id='premium-ledger'");
  const terms={model:'salary_bonus',fixedPerPeriod:0,monthlyGuarantee:0,firstPeriod:0,links:[]};
  db.prepare("UPDATE employees SET data=json_set(data,'$.leaderPremium',json(?)),version=version+1 WHERE id=?").run(JSON.stringify(terms),head.e.id);
  const preview=(await call(premiumPath,{cookie:viewer.cookie})).data;
  assert.equal(preview.editableVersions[head.e.id],2);
  const frozen={status:'frozen',orders:[],rows:preview.calculatedPayroll,
   signers:[{id:'head',department:'1',name:'First'},{id:head.e.id,department:'MNV_',name:'MNV'}],
   signatures:{head:{by:'head',at:new Date().toISOString()}}};
  frozen.rows.find(r=>r.employeeId===operator.e.id).volume=10000;
  setLedger.run(JSON.stringify({revision:'partial',initialPeriod:period,activePeriod:period,periods:{[period]:frozen}}));
  const revise={...edit,employeeVersion:2,revision:changed.revision,adjustment:{...edit.adjustment,salary:2500}};
  const delegatedEdit=body=>call(premiumPath,{cookie:viewer.cookie,body});
  assert.equal((await delegatedEdit({...revise,employeeId:'two'})).status,403);
  assert.equal((await delegatedEdit({...revise,adjustment:adjustments})).status,403);
  const revised=await delegatedEdit(revise);
  assert.equal(revised.status,200,revised.text);
  assert.equal(revised.data.adjustments[operator.e.id].updatedBy,viewer.e.id);
  const headInput=revised.data.payroll.find(r=>r.employeeId===head.e.id).input;
  const payHead={employeeId:head.e.id,employeeVersion:2,revision:'',adjustment:{...headInput,salary:5000,official:1000},
   leaderRates:[{operatorId:operator.e.id,rate:5}]};
  for(const cookie of [buyer.cookie,head.cookie,cookies.head]){
   assert.equal((await call(premiumPath,{cookie,body:payHead})).status,403);
  }
  for(const field of ['penalty','extra','vacation','debt','firstHalfBonus','sz']){
   assert.equal((await delegatedEdit({...payHead,adjustment:{...payHead.adjustment,[field]:field==='sz'?true:100}})).status,403);
  }
  assert.equal((await delegatedEdit({...revise,leaderRates:payHead.leaderRates})).status,403);
  assert.equal((await delegatedEdit({...payHead,leaderRates:[{operatorId:'two',rate:5}]})).status,400);
  assert.equal((await delegatedEdit({...payHead,leaderRates:[{operatorId:operator.e.id,rate:101}]})).status,400);
  assert.equal((await delegatedEdit({...payHead,employeeVersion:1})).status,409);
  const headSaved=await delegatedEdit(payHead);
  assert.equal(headSaved.status,200,headSaved.text);
  assert.equal(headSaved.data.editableVersions[head.e.id],3);
  assert.equal(headSaved.data.adjustments[head.e.id].updatedBy,viewer.e.id);
  assert.equal((await delegatedEdit(payHead)).status,409);
  const readEmployee=id=>JSON.parse(db.prepare('SELECT data FROM employees WHERE id=?').get(id).data);
  assert.equal(readEmployee(operator.e.id).bonus,7);
  assert.equal(readEmployee(head.e.id).leaderPremium.links[0].rate,5);
  const check=(await call(premiumPath,{cookie:head.cookie})).data;
  const headRow=check.payroll.find(row=>row.employeeId===head.e.id);
  assert.deepEqual([headRow.salary,headRow.input.official,headRow.commission,headRow.payout],[5000,1000,500,4500]);
  assert.equal(check.payroll.find(row=>row.employeeId===operator.e.id).salary,2500);
  assert.deepEqual(check.lifecycle.signedIds,['head']);
  const ledgerData=()=>db.prepare("SELECT data FROM settings WHERE id='premium-ledger'").get().data;
  const beforeSign=ledgerData();
  const actMnv=(patch={},cookie=viewer.cookie)=>call('/api/premium/lifecycle',{cookie,body:{action:'sign',period,department:'MNV_',revision:check.lifecycle.revision,...patch}});
  for(const patch of [{action:'pay'},{action:'freeze'},{action:'reopen'},{department:'1'},{actorId:head.e.id}]){
   assert.equal((await actMnv(patch)).status,403);
  }
  assert.equal((await actMnv({},buyer.cookie)).status,403);
  assert.equal((await actMnv({revision:'stale'})).status,409);
  assert.equal(ledgerData(),beforeSign);
  const delegatedSign=await actMnv();
  assert.equal(delegatedSign.status,200,delegatedSign.text);
  const afterSign=ledgerData(),byDelegate=JSON.parse(afterSign).periods[period];
  assert.deepEqual(byDelegate.signers,frozen.signers);
  assert.equal(byDelegate.signatures[head.e.id].by,viewer.e.id);
  assert.deepEqual(byDelegate.signatures.head,frozen.signatures.head);
  assert.equal(byDelegate.signatures[viewer.e.id],undefined);
  const approval=(await call(premiumPath,{cookie:viewer.cookie})).data.lifecycle;
  assert.equal(approval.allSigned,true);
  assert.equal(approval.signers[0].delegateName,viewer.e.name||viewer.e.login);
  assert.deepEqual(approval.administrativeIds,[]);
  assert.equal((await delegatedEdit({...revise,revision:check.adjustments[operator.e.id].revision})).status,409);
  assert.equal((await actMnv({action:'reopen',revision:approval.revision})).status,403);
  assert.equal((await actMnv({},head.cookie)).status,409);
  assert.equal((await actMnv({revision:approval.revision},head.cookie)).status,200);
  assert.equal(ledgerData(),afterSign);
  setLedger.run(beforeSign);
  const sign=await call('/api/premium/lifecycle',{cookie:head.cookie,body:{action:'sign',period,revision:check.lifecycle.revision}});
  assert.equal(sign.status,200,sign.text);
  const byHead=ledgerData();
  assert.equal((await actMnv({revision:JSON.parse(byHead).revision})).status,200);
  assert.equal(ledgerData(),byHead);
  assert.equal(JSON.parse(byHead).periods[period].signatures[head.e.id].by,head.e.id);
  const lockedHead={...payHead,employeeVersion:3,revision:check.adjustments[head.e.id].revision,leaderRates:[{operatorId:operator.e.id,rate:null}]};
  assert.equal((await delegatedEdit(lockedHead)).status,409);
  assert.equal(readEmployee(head.e.id).leaderPremium.links[0].rate,5);
  const locked={...revise,revision:check.adjustments[operator.e.id].revision,adjustment:edit.adjustment};
  const denied=await delegatedEdit(locked);
  assert.equal(denied.status,409,denied.text);
  assert.match(denied.data.error,/подпись этого отдела/);
  const signed=JSON.parse(db.prepare("SELECT data FROM settings WHERE id='premium-ledger'").get().data);
  assert.deepEqual(signed.periods[period].signatures.head,frozen.signatures.head);
  assert.equal(signed.periods[period].rows.find(row=>row.employeeId===operator.e.id).salary,2500);
  assert.equal(signed.periods[period].rows.find(row=>row.employeeId===head.e.id).payout,4500);
  signed.periods[period].status='paid';
  setLedger.run(JSON.stringify(signed));
  assert.equal((await delegatedEdit(locked)).status,409);
  assert.equal((await delegatedEdit(lockedHead)).status,409);
  setLedger.run(priorLedger);
  const deposit=await cash(viewer.cookie,{...add,operation:{...add.operation,id:crypto.randomUUID(),amount:123}});
  assert.equal(deposit.status,200,deposit.text);
  assert.equal((await cash(viewer.cookie)).data.balance,12300);
  assert.equal((await cash(head.cookie)).data.balance,0);
  assert.equal((await call('/api/cash?employeeId='+head.e.id,{cookie:viewer.cookie})).status,403);
  const scopedTeam=(await call('/api/crm',{cookie:viewer.cookie})).data;
  assert.deepEqual(scopedTeam.employees.map(e=>e.id).sort(),[viewer.e.id,operator.e.id].sort());
  assert.equal(scopedTeam.employees.find(e=>e.id===operator.e.id).hasPassword,true);
  assert.ok(scopedTeam.teamCounts[operator.e.id].related>0);
  assert.deepEqual(scopedTeam.clients,[]);assert.deepEqual(scopedTeam.orders,[]);
  const sheet='/api/timesheet?period=2026-10-2',sheetRow={employeeId:operator.e.id,days:{},revision:''};
  assert.deepEqual((await call(sheet,{cookie:viewer.cookie})).data.employees.map(e=>e.id),[operator.e.id]);
  assert.equal((await call(sheet,{cookie:viewer.cookie,body:sheetRow})).data.row.updatedBy,viewer.e.id);
  assert.equal((await call(sheet,{cookie:viewer.cookie,body:{...sheetRow,employeeId:'two'}})).status,403);
  assert.equal((await call(sheet,{cookie:buyer.cookie})).status,403);
  const teamAction=(body,cookie=viewer.cookie)=>call('/api/crm',{cookie,body});
  db.prepare('INSERT OR IGNORE INTO settings VALUES(?,?)').run('team-department:MNV_',JSON.stringify('MNV_'));
  const employee={...operator.e,login:'team-fixture-op',name:'Team fixture',role:'admin',department:'2',password};
  const created=await teamAction({action:'saveEmployee',employee});
  assert.equal(created.status,200,created.text);
  const newOp=created.data.state.employees.find(person=>person.login===employee.login);
  assert.equal(newOp.role,'operator');assert.equal(newOp.department,'MNV_');
  const update={action:'saveEmployee',id:newOp.id,version:newOp.version,employee:{...newOp,alias:'Updated team alias'}};
  const updated=await teamAction(update);assert.equal(updated.status,200,updated.text);
  const changedOp=updated.data.state.employees.find(person=>person.id===newOp.id);
  assert.equal(changedOp.alias,update.employee.alias);
  assert.notEqual((await teamAction({...update,id:'two',version:1})).status,200);
  assert.equal((await teamAction(update,buyer.cookie)).status,403);
  assert.equal((await call('/api/crmcalls-employee?employeeId=two',{cookie:viewer.cookie})).status,403);
  const removeOperator={action:'deleteEmployee',id:newOp.id,version:changedOp.version,mode:'release'};
  assert.notEqual((await teamAction({...removeOperator,id:'two'})).status,200);
  assert.notEqual((await teamAction({...removeOperator,mode:'transfer',targetId:operator.e.id})).status,200);
  const removed=await teamAction(removeOperator);assert.equal(removed.status,200,removed.text);
  assert.equal(removed.data.state.employees.find(person=>person.id===newOp.id).dismissedBy,viewer.e.id);
  console.log('MNV team: roster, counts, create/update/archive and timesheet isolation passed.');
  console.log('Delegated MNV finance: scoped reports and orders, independent cash and scoped payroll edits passed.');
 }
 console.log('HTTP auth passed: login, refresh, scopes, actor spoofing, CSRF, account creation/reset/disable, session revocation, logout and rate limiting.');
}catch(e){console.error(logs);throw e;}finally{if(server){server.kill();await once(server,'exit');}db.close();rmSync(dir,{recursive:true,force:true});}
