import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {authSchema} from '../lib/auth-schema.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
const dir=mkdtempSync(join(tmpdir(),'cdek-costs-http-')),path=join(dir,'db.sqlite'),d=new DatabaseSync(path),base='http://127.0.0.1:3149',origin='https://crm.test',password='synthetic-registry-only';let server,logs='';
try{
 d.exec(readFileSync(new URL('../drizzle/0000_cynical_monster_badoon.sql',import.meta.url),'utf8'));for(const sql of authSchema)d.exec(sql);
 const hash=await hashPassword(password);
 for(const [id,role] of [['a','admin'],['o','operator'],['h','department_head'],['l','logistic']]){d.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(id,JSON.stringify({id,login:id,name:id,role,department:'5'}));d.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(id,hash);}
 server=spawn(process.execPath,[resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_DATABASE_PATH:path,CRM_ORIGIN:origin,HOSTNAME:'127.0.0.1',PORT:'3149'},stdio:['ignore','pipe','pipe']});server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);for(let i=0;i<200;i++){try{await fetch(base+'/login');break;}catch{await new Promise(r=>setTimeout(r,100));}}
 const cookies={};for(const login of ['a','o','h','l']){const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({login,password})});assert.equal(r.status,200,await r.clone().text());cookies[login]=r.headers.get('set-cookie').split(';')[0];}

 const url=base+'/api/cdek/cost-statistics',query='?from=2026-11-01&to=2026-11-30',get=(who,q=query)=>fetch(url+q,{headers:{cookie:cookies[who]}});
 assert.equal((await fetch(url+query)).status,401);for(const who of ['o','h','l'])assert.equal((await get(who)).status,403);
 assert.equal((await get('h',query+'&actorId=a')).status,403);
 for(const q of ['?from=bad','?from=2026-02-30&to=2026-03-01','?from=2026-12-04&to=2026-12-01'])assert.equal((await get('a',q)).status,400);
 d.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run('c','79999999999','{}');
 d.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run('SYNTHETIC','c',JSON.stringify({id:'SYNTHETIC',manager:'o',delivery:'cdek_pickup',status:'returned',cdekTransferredAt:'2026-11-10T12:00:00Z',cdekTariff:{slot:1},cdekTrackingNumber:'123456789',items:[{name:'Test',quantity:1,price:10000}]}));
 d.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('cdek-1',JSON.stringify({clientId:'PRIVATE_TEST_ID',clientSecret:'PRIVATE_TEST_SECRET'}));
 d.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('cdek-bank-registry:synthetic',JSON.stringify({slot:1,registry:'late',date:'2026-12-12',receivedAt:'2026-12-12',rows:[{tracking:'123456789',collected:0,transferred:-150000,basis:'ORDER'}]}));
 const before=d.prepare('SELECT * FROM orders').all(),response=await get('a');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const text=await response.text();assert(!text.includes('PRIVATE_TEST'));const result=JSON.parse(text);
 assert.equal(result.totals.sent,1);assert.equal(result.totals.withheld,150000);assert.equal(result.totals.transferred,-150000);assert.equal(result.totals.covered,0);assert.equal(result.details[0].hasEvidence,false);assert.equal((await (await get('a','?from=2026-12-01&to=2026-12-31')).json()).totals.sent,0);
 const post=(who,q=query,originHeader=origin)=>fetch(url+q,{method:'POST',headers:{cookie:cookies[who],Origin:originHeader,'Content-Type':'application/json'},body:'{}'});
 for(const who of ['o','h','l'])assert.equal((await post(who)).status,403);
 assert.equal((await post('a',query,'https://evil.test')).status,403);
 assert.equal((await post('a',query+'&offset=-1')).status,400);
 const empty=await post('a',query+'&offset=100');assert.equal(empty.status,200);assert.equal((await empty.json()).total,1);
 assert.equal((await (await post('a',query+'&operator=not-in-period')).json()).total,0);
 assert.equal((await (await post('a',query+'&department=MNV_')).json()).total,0);
 assert.deepEqual(d.prepare('SELECT * FROM orders').all(),before);
 console.log('CDEK cost HTTP: admin-only, spoof/CSRF, dates, late registry cohort, missing evidence, no secrets and unchanged orders passed');
}catch(error){console.error(logs);throw error;}finally{if(server&&server.exitCode===null){server.kill();await once(server,'exit');}d.close();rmSync(dir,{recursive:true,force:true});}
