import assert from 'node:assert/strict';
import {openDatabase} from '../server/sqlite.ts';
import {initBaseDispatch,queueBaseDispatch,runBaseDispatch} from '../lib/base-dispatch.ts';
import {initialBaseSettings} from '../lib/base-policy.ts';
import {planImport} from '../lib/base-import.ts';
const d=openDatabase(':memory:');
await d.prepare('CREATE TABLE clients(id TEXT PRIMARY KEY,phone TEXT UNIQUE,data TEXT,version INTEGER DEFAULT 1)').run();
await d.prepare('CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)').run();
const config=initialBaseSettings();config.M.sheets.find(s=>s.name==='П').cycleDays=2;
await d.prepare('INSERT INTO settings VALUES(?,?)').bind('base-settings',JSON.stringify({config,revision:'v'})).run();
await d.prepare('INSERT INTO settings VALUES(?,?)').bind('skorozvon',JSON.stringify({})).run();
for(const [id,owner,releasedAt] of [['a','',''],['b','op',''],['c','','2026-10-02T10:00:00Z']])await d.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').bind(id,'7999000000'+({a:1,b:2,c:3}[id]),JSON.stringify({id,phone:'7999000000'+({a:1,b:2,c:3}[id]),sheet:'П',baseType:'M',name:id,owner,releasedAt})).run();
await initBaseDispatch(d);
await assert.rejects(()=>queueBaseDispatch(d,{base:'M',sheet:'К',project:'1',count:3}));
const queued=await queueBaseDispatch(d,{base:'M',sheet:'П',project:'1',count:3},new Date('2026-10-02T18:00:00Z'));
assert.equal(queued.queued,1);assert.equal(queued.date,'2026-10-02');
await assert.rejects(()=>d.prepare("UPDATE clients SET data=json_set(data,'$.owner','op') WHERE id='a'").run());
function mockImport(){const calls=[];let rows=[];return {calls,request:async(url,options)=>{calls.push([url,options]);if(url.includes('oauth'))return Response.json({access_token:'test'});if(options.method==='POST'){assert.ok(url.endsWith('/leads/import'));const body=JSON.parse(options.body);assert.equal(body.duplicates,'ignore');rows=body.data.map((r,i)=>({...r,id:i+1,phones:r.phones.join(',')}));return Response.json({id:123});}if(url.includes('/leads/import/'))return Response.json({state:'loaded',inserted_count:rows.length});return Response.json({data:new URL(url).searchParams.get('page')==='1'?rows:[]});}};}
const mock=mockImport(),calls=mock.calls,request=mock.request;
assert.deepEqual(await runBaseDispatch(d,request,new Date('2026-10-02T18:01:00Z')),{sent:1});
assert.equal(JSON.parse((await d.prepare("SELECT data FROM clients WHERE id='a'").first()).data).distributedAt,'2026-10-02');
assert.equal(calls.filter(([url,o])=>url.endsWith('/leads/import')&&o.method==='POST').length,1);
const callCount=calls.length;await runBaseDispatch(d,request,new Date('2026-10-02T18:02:00Z'));assert.equal(calls.length,callCount);
const existing=[{id:'a',phone:'79990000001',baseType:'M',sheet:'К',version:1},{id:'b',phone:'79990000002',baseType:'J',sheet:'Ж2',version:1},{id:'c',phone:'79990000003',baseType:'M',sheet:'Т2',version:1}];
const rows=['79990000001','79990000002','79990000003','79990000004','8 (999) 000-00-04','bad'].map((phone,i)=>({phone,row:i+2,name:'test'}));
let p=planImport(rows,existing,'M','Т1');assert.equal(p.skipped,3);assert.equal(p.conflicts.length,0);assert.equal(p.added.length,1);assert.equal(p.moved.length,0);assert.equal(p.duplicates,1);assert.equal(p.invalid.length,1);
p=planImport(rows,existing,'M','Т1',{b:'M'});assert.equal(p.conflicts.length,0);assert.equal(p.moved.length,0);assert.equal(p.skipped,3);
d.close();console.log('Dispatch eligibility, ownership lock, successful acknowledgement, no resend, import priority and cross-base choices passed');
const {initBaseStorage}=await import('../lib/base-storage.ts');
const phonesDb=openDatabase(':memory:');await phonesDb.prepare('CREATE TABLE clients(id TEXT PRIMARY KEY,phone TEXT UNIQUE,data TEXT,version INTEGER DEFAULT 1)').run();await phonesDb.prepare('CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)').run();await initBaseStorage(phonesDb);
await phonesDb.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').bind('a','+79990000001',JSON.stringify({linkedPhones:['+79990000002']})).run();
await assert.rejects(()=>phonesDb.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').bind('b','79990000002','{}').run());
assert.equal((await phonesDb.prepare('SELECT COUNT(*) AS count FROM clients').first()).count,1);phonesDb.close();
const autoDb=openDatabase(':memory:');await autoDb.prepare('CREATE TABLE clients(id TEXT PRIMARY KEY,phone TEXT UNIQUE,data TEXT,version INTEGER DEFAULT 1)').run();await autoDb.prepare('CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)').run();
const autoConfig=initialBaseSettings();Object.assign(autoConfig.M.sheets.find(s=>s.name==='П'),{automatic:true,projectId:'123',cycleDays:2});
await autoDb.prepare('INSERT INTO settings VALUES(?,?)').bind('base-settings',JSON.stringify({config:autoConfig})).run();await autoDb.prepare('INSERT INTO settings VALUES(?,?)').bind('skorozvon','{}').run();
for(let i=0;i<5;i++)await autoDb.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').bind('auto'+i,'7999333300'+i,JSON.stringify({phone:'7999333300'+i,baseType:'M',sheet:'П',owner:''})).run();
const autoMock=mockImport(),autoRequest=autoMock.request;
await runBaseDispatch(autoDb,autoRequest,new Date('2026-10-02T18:00:00Z'));
assert.equal((await autoDb.prepare('SELECT distribution_date FROM base_dispatch_jobs').first()).distribution_date,'2026-10-05');
assert.equal((await autoDb.prepare("SELECT COUNT(*) AS n FROM base_dispatch_items WHERE state='sent'").first()).n,2);assert.equal(autoMock.calls.filter(([u,o])=>u.endsWith('/leads/import')&&o.method==='POST').length,1);
await runBaseDispatch(autoDb,autoRequest,new Date('2026-10-02T18:01:00Z'));assert.equal(autoMock.calls.filter(([u,o])=>u.endsWith('/leads/import')&&o.method==='POST').length,1);
await queueBaseDispatch(autoDb,{base:'M',sheet:'П',project:'123',count:1},new Date('2026-10-03T09:00:00Z'));
const timeoutRequest=async(url,options)=>{if(url.includes('oauth'))return Response.json({access_token:'test'});if(options.method==='GET')return Response.json([]);throw Error('network timeout');};
await runBaseDispatch(autoDb,timeoutRequest,new Date('2026-10-03T09:01:00Z'));
assert.equal((await autoDb.prepare("SELECT COUNT(*) AS n FROM base_dispatch_items WHERE state='unknown'").first()).n,1);
// A delayed import survives subsequent worker runs without another POST.
await queueBaseDispatch(autoDb,{base:'M',sheet:'П',project:'123',count:1},new Date('2026-10-03T10:00:00Z'));
const delayed=mockImport();let loaded=false,bad=false;
const delayedRequest=async(u,o)=>{if(u.includes('/leads/import/')&&!loaded)return Response.json({state:'processing'});const response=await delayed.request(u,o);if(bad&&u.includes('stored_file_id')&&new URL(u).searchParams.get('page')==='1'){const data=await response.json();data.data[0].name='Wrong';return Response.json(data);}return response;};
await runBaseDispatch(autoDb,delayedRequest,new Date('2026-10-03T10:01:00Z'));
assert.equal((await autoDb.prepare("SELECT count(*) AS n FROM base_dispatch_imports WHERE state='submitted'").first()).n,1);
await runBaseDispatch(autoDb,delayedRequest,new Date('2026-10-03T10:20:00Z'));
loaded=true;bad=true;await assert.rejects(()=>runBaseDispatch(autoDb,delayedRequest),/проверку/);
assert.equal((await autoDb.prepare("SELECT count(*) AS n FROM base_dispatch_imports WHERE state='submitted'").first()).n,1);
bad=false;await runBaseDispatch(autoDb,delayedRequest);
assert.equal(delayed.calls.filter(([u,o])=>u.endsWith('/leads/import')&&o.method==='POST').length,1);
autoDb.close();console.log('Friday scheduling, floor quantity, one automatic run per day and uncertain-write protection passed');

// SK may return HTML entities even though the import payload contains plain text.
for(const [name,city,returnedName,returnedCity,valid] of [
 ['Иванов','Россия. Курская ооласть. Железногорск городской <','Иванов','Россия. Курская ооласть. Железногорск городской &lt;',true],
 ['"Иван" & Пётр',"дом > 1, O'Нил",'&quot;Иван&quot; &amp; Пётр','дом &gt; 1, O&#39;Нил',true],
 ['Иванов','буквально &lt;','Иванов','буквально &amp;lt;',true],
 ['Иванов','город <','Другой','город &lt;',false],
 ['Иванов','город <','Иванов','другой город &lt;',false],
 ['Иванов','город <','Иванов','город &amp;lt;',false],
]){
 const db=openDatabase(':memory:');
 await db.prepare('CREATE TABLE clients(id TEXT PRIMARY KEY,phone TEXT UNIQUE,data TEXT,version INTEGER DEFAULT 1)').run();
 await db.prepare('CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)').run();
 await db.prepare('INSERT INTO settings VALUES(?,?)').bind('skorozvon','{}').run();
 await db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').bind('escaped','79990000001',JSON.stringify({phone:'79990000001',name,city,sheet:'П',baseType:'M',owner:''})).run();
 await queueBaseDispatch(db,{base:'M',sheet:'П',project:'1',count:1},new Date('2026-10-03T09:00:00Z'));
 const mock=mockImport();
 const request=async(u,o)=>{
  const response=await mock.request(u,o);
  if(u.includes('stored_file_id')&&new URL(u).searchParams.get('page')==='1'){
   const result=await response.json();Object.assign(result.data[0],{name:returnedName,city:returnedCity});return Response.json(result);
  }
  return response;
 };
 const run=()=>runBaseDispatch(db,request,new Date('2026-10-03T09:01:00Z'));
 if(valid){assert.deepEqual(await run(),{sent:1});await run();}
 else {await assert.rejects(run,/проверку/);await assert.rejects(run,/проверку/);}
 assert.equal(mock.calls.filter(([u,o])=>u.endsWith('/leads/import')&&o.method==='POST').length,1);
 assert.equal((await db.prepare('SELECT state FROM base_dispatch_items').first()).state,valid?'sent':'sending');
 const saved=JSON.parse((await db.prepare('SELECT data FROM clients').first()).data);assert.equal(saved.name,name);assert.equal(saved.city,city);
 db.close();
}
console.log('HTML-escaped SK text accepted; real mismatches blocked; no resend or CRM text changes');

// A large project must never be scanned to verify a single uploaded file.
{
 const db=openDatabase(':memory:');
 await db.prepare('CREATE TABLE clients(id TEXT PRIMARY KEY,phone TEXT UNIQUE,data TEXT,version INTEGER DEFAULT 1)').run();
 await db.prepare('CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)').run();
 await db.prepare("INSERT INTO settings VALUES('skorozvon','{}')").run();
 for(let i=0;i<1000;i++){
  const phone=String(79990000000+i);
  await db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').bind(phone,phone,JSON.stringify({phone,name:phone,sheet:'П',baseType:'M',owner:''})).run();
 }
 const now=new Date('2026-10-03T09:00:00Z');
 await queueBaseDispatch(db,{base:'M',sheet:'П',project:'321',count:1000},now);
 let uploads=0,rows=[],missing=true,pages=0;
 const request=async(url,options)=>{
  if(url.includes('oauth'))return Response.json({access_token:'test'});
  if(options.method==='POST'){
   uploads++;
   rows=JSON.parse(options.body).data.map((r,i)=>({...r,id:i+1}));
   assert.equal(rows.length,1000);
   return Response.json({id:123});
  }
  if(url.endsWith('/import/123'))return Response.json({state:'loaded',inserted_count:1000});
  const q=new URL(url).searchParams;
  assert.equal(q.get('stored_file_id'),'123');
  assert.equal(q.get('call_project_id'),'321');
  const start=(Number(q.get('page'))-1)*100;
  pages++;
  return Response.json({data:rows.slice(start,start+100).filter(r=>!missing||r.id!==500)});
 };
 await assert.rejects(()=>runBaseDispatch(db,request,now),/Количество карточек/);
 assert.equal((await db.prepare("SELECT count(*) n FROM base_dispatch_items WHERE state='sending'").first()).n,1000);
 missing=false;pages=0;
 assert.equal((await runBaseDispatch(db,request,now)).sent,1000);
 assert.equal(pages,11);
 await runBaseDispatch(db,request,now);
 assert.equal(uploads,1);
 assert.equal((await db.prepare("SELECT count(*) n FROM base_dispatch_items WHERE state='sent'").first()).n,1000);
 await db.prepare("UPDATE clients SET data=json_set(data,'$.owner','op') WHERE id='79990000000'").run();
 db.close();
}

// Terminal failed imports must release the queue, with bounded retries only after zero-result proof.
for(const scenario of ['empty','partial','listed','missing-count','proof-error']){
 const db=openDatabase(':memory:');
 await db.prepare('CREATE TABLE clients(id TEXT PRIMARY KEY,phone TEXT UNIQUE,data TEXT,version INTEGER DEFAULT 1)').run();
 await db.prepare('CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)').run();
 await db.prepare("INSERT INTO settings VALUES('skorozvon','{}')").run();
 for(const id of ['a','b'])await db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').bind(id,id,JSON.stringify({name:id,phone:id==='a'?'79990000001':'79990000002',sheet:'П',baseType:'M',owner:''})).run();
 await queueBaseDispatch(db,{base:'M',sheet:'П',project:'1',count:1},new Date('2026-10-03T09:00:00Z'));
 await queueBaseDispatch(db,{base:'M',sheet:'П',project:'2',count:1},new Date('2026-10-03T09:01:00Z'));
 let posts=0;
 const request=async(u,o)=>{
  if(u.includes('oauth'))return Response.json({access_token:'test'});
  if(o.method==='POST'){posts++;return Response.json({id:posts});}
  if(u.includes('/leads/import/'))return Response.json({state:'failed',...(scenario==='missing-count'?{}:{inserted_count:scenario==='partial'?1:0})});
  assert.ok(new URL(u).searchParams.has('stored_file_id'));assert.ok(!new URL(u).searchParams.has('call_project_id'));
  if(scenario==='proof-error')return new Response('unavailable',{status:503});
  return Response.json({data:scenario==='listed'&&new URL(u).searchParams.get('page')==='1'?[{id:99}]:[]});
 };
 await runBaseDispatch(db,request,new Date('2026-10-03T09:02:00Z'));
 assert.equal((await db.prepare("SELECT state FROM base_dispatch_items WHERE client_id='a'").first()).state,scenario==='empty'?'pending':'unknown');
 await runBaseDispatch(db,request,new Date('2026-10-03T09:03:00Z'));
 assert.equal(posts,2,'other job progresses without resending the first job');
 if(scenario==='empty'){
  for(let i=0;i<4;i++)await runBaseDispatch(db,request,new Date('2026-10-03T09:04:00Z'));
  assert.equal(posts,6);assert.equal((await db.prepare("SELECT count(*) n FROM base_dispatch_items WHERE state='failed'").first()).n,2);
  await runBaseDispatch(db,request,new Date('2026-10-03T09:05:00Z'));assert.equal(posts,6);
 }else{await runBaseDispatch(db,request,new Date('2026-10-03T09:04:00Z'));assert.equal(posts,2);}
 assert.equal((await db.prepare("SELECT count(*) n FROM clients WHERE json_extract(data,'$.distributedAt') IS NOT NULL").first()).n,0);
 db.close();
}
console.log('Failed import queue isolation, empty proof, partial-result protection and bounded retry passed');
