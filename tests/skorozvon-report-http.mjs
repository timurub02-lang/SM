import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {authSchema} from '../lib/auth-schema.ts';
import {createHash} from 'node:crypto';
import {hashPassword} from '../lib/auth-crypto.ts';
const dir=mkdtempSync(join(tmpdir(),'stats-access-')),file=join(dir,'test.sqlite'),base='http://127.0.0.1:3396',origin='https://crm.test';
const db=new DatabaseSync(file);let server,logs='';
async function call(path,cookie,body){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(cookie?{cookie}:{}),...(body?{'Content-Type':'application/json',Origin:origin}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,headers:r.headers,text:await r.text()};}
try{
 db.exec(readFileSync('drizzle/0000_cynical_monster_badoon.sql','utf8'));for(const sql of authSchema)db.exec(sql);
 const hash=await hashPassword('synthetic-statistics-2026');
 for(const [id,role,department] of [['admin','admin','1'],['head','department_head','1'],['operator','operator','1'],['other','operator','2'],['buyer','redemption','']]){
  db.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(id,JSON.stringify({id,login:id,name:id,role,department}));
  db.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(id,hash);
 }
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run('private-client','+79990000001',JSON.stringify({id:'private-client',phone:'+79990000001',name:'PRIVATE CLIENT',owner:'other'}));
 const order={id:'PRIVATE-ORDER',clientId:'private-client',manager:'other',createdAt:'2026-11-11T10:00:00Z',status:'confirm',items:[{name:'PRIVATE ITEM',price:12345,quantity:1}]};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(order.id,order.clientId,JSON.stringify(order));
 const paid={...order,shippedAt:'2026-11-10T21:00:00Z',id:'PRIVATE-PAID',legacyLv:{orderId:'old'},status:'redeemed',delivery:'cdek_pickup',redeemedAt:'2026-11-11T10:00:00Z'};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(paid.id,paid.clientId,JSON.stringify(paid));
 const mock=join(dir,'provider.mjs');writeFileSync(mock,`const original=globalThis.fetch;globalThis.fetch=async(url,init)=>{if(!String(url).startsWith('https://api.skorozvon.ru/'))return original(url,init);if(String(url).includes('/oauth/token'))return Response.json({access_token:'synthetic'});if(String(url).includes('/call_projects'))return Response.json({data:[{id:10,title:'Sales'}],pagination:{total_pages:1}});await new Promise(r=>setTimeout(r,15000));return Response.json({data:[],total_pages:0});};`);
 server=spawn(process.execPath,[resolve('.next/standalone/server.js')],{env:{PATH:process.env.PATH,NODE_OPTIONS:'--import='+mock,CRM_RUNTIME:'miran',CRM_ORIGIN:origin,CRM_DATABASE_PATH:file,HOSTNAME:'127.0.0.1',PORT:'3396'},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 for(let i=0;i<100;i++){try{if((await fetch(base+'/login')).status===200)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const cookies={};for(const id of ['admin','head','operator','buyer']){const r=await call('/api/auth/login',null,{login:id,password:'synthetic-statistics-2026'});assert.equal(r.status,200,r.text);cookies[id]=r.headers.get('set-cookie').split(';')[0];}
 const path='/api/skorozvon-report?from=2026-12-09&to=2026-12-09';
 assert.equal((await call(path)).status,401);
 for(const role of ['operator','buyer'])assert.equal((await call(path,cookies[role])).status,403);
 assert.equal((await call(path+'&actorId=admin',cookies.head)).status,403);
 for(const role of ['admin','head']){const r=await call(path,cookies[role]);assert.equal(r.status,400,r.text);assert.match(r.text,/Сначала настройте/);assert.equal(r.headers.get('cache-control'),'no-store');}
 const catalog='/api/skorozvon-report?part=projects';
 assert.equal((await call(catalog)).status,401);
 for(const role of ['operator','buyer'])assert.equal((await call(catalog,cookies[role])).status,403);
 assert.equal((await call(catalog+'&actorId=admin',cookies.head)).status,403);
 for(const role of ['admin','head']){const r=await call(catalog,cookies[role]);assert.equal(r.status,400);assert.match(r.text,/Сначала настройте/);assert.equal(r.headers.get('cache-control'),'no-store');}
 const streamed=await call(path+'&stream=1',cookies.admin);assert.equal(streamed.status,200);assert.equal(streamed.headers.get('x-accel-buffering'),'no');assert.match(streamed.text,/Сначала настройте/);assert.equal((await call(path+'&stream=1',cookies.operator)).status,403);
 const config={login:'test',apiKey:'test',clientId:'test',clientSecret:'test'};
 db.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('skorozvon',JSON.stringify(config));
 db.exec("CREATE TABLE sk_report_snapshots(cache_key TEXT PRIMARY KEY,data TEXT,updated_at INTEGER NOT NULL DEFAULT 0,lease_token TEXT NOT NULL DEFAULT '',lease_until INTEGER NOT NULL DEFAULT 0)");
 const key=createHash('sha256').update(JSON.stringify(['report-calls-v1',config,'2026-12-09','2026-12-09'])).digest('hex');
 db.prepare('INSERT INTO sk_report_snapshots(cache_key,data,updated_at) VALUES(?,?,?)').run(key,JSON.stringify({calls:[{id:1,user_id:1,user:{id:1,name:'Cached operator'},started_at:'2026-12-09 07:00:00',talkSeconds:60,call_project_id:'10'}],through:Date.parse('2026-12-09T12:00:00Z')}),Date.now()-600000);
 const quickStart=Date.now(),saved=await call(path+'&part=saved',cookies.admin);assert.equal(saved.status,200);assert.match(saved.text,/Cached operator/);assert.ok(Date.now()-quickStart<4000);
 const missing=await call(path.replaceAll('2026-12-09','2026-12-08')+'&part=saved',cookies.admin);assert.equal(missing.status,204);assert.equal(missing.text,'');
 assert.equal((await call(path+'&part=saved',cookies.operator)).status,403);
 const began=Date.now(),fast=await fetch(base+path+'&stream=1',{headers:{cookie:cookies.admin,'Accept-Encoding':'gzip'},signal:AbortSignal.timeout(4000)}),reader=fast.body.getReader();let text='';
 for(;;){const part=await reader.read();if(part.done)throw Error('Missing cached result');text+=new TextDecoder().decode(part.value);if(text.includes('Cached operator'))break;}
 assert.ok(Date.now()-began<4000,'saved table must arrive before slow provider refresh');await reader.cancel();
 console.log('Skorozvon report HTTP: sessions, role denials, impersonated actor rejection and no-store passed');
}catch(error){console.error(logs);throw error;}finally{if(server&&server.exitCode===null){server.kill();await once(server,'exit');}db.close();rmSync(dir,{recursive:true,force:true});}
