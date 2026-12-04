import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {authSchema} from '../lib/auth-schema.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
const dir=mkdtempSync(join(tmpdir(),'cdek-finance-http-')),path=join(dir,'db.sqlite'),d=new DatabaseSync(path),base='http://127.0.0.1:3147',origin='https://crm.test',password='synthetic-registry-only';let server,logs='';
try{
 d.exec(readFileSync(new URL('../drizzle/0000_cynical_monster_badoon.sql',import.meta.url),'utf8'));for(const sql of authSchema)d.exec(sql);
 const hash=await hashPassword(password);
 for(const [id,role] of [['a','admin'],['o','operator'],['h','department_head'],['l','logistic']]){d.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(id,JSON.stringify({id,login:id,name:id,role,department:'5'}));d.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(id,hash);}
 server=spawn(process.execPath,[resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_DATABASE_PATH:path,CRM_ORIGIN:origin,HOSTNAME:'127.0.0.1',PORT:'3147'},stdio:['ignore','pipe','pipe']});server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);for(let i=0;i<200;i++){try{await fetch(base+'/login');break;}catch{await new Promise(r=>setTimeout(r,100));}}
 const cookies={};for(const login of ['a','o','h','l']){const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({login,password})});assert.equal(r.status,200,await r.clone().text());cookies[login]=r.headers.get('set-cookie').split(';')[0];}
 const url=base+'/api/cdek/finance-registries',get=(who,q='?from=2026-12-01&to=2026-12-04')=>fetch(url+q,{headers:{cookie:cookies[who]}});
 assert.equal((await fetch(url)).status,401);for(const who of ['o','h','l'])assert.equal((await get(who)).status,403);
 assert.equal((await get('h','?actorId=a')).status,403);
 for(const query of ['?from=bad','?from=2026-02-30','?from=2026-12-04&to=2026-12-01'])assert.equal((await get('a',query)).status,400);
 d.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('cdek-1',JSON.stringify({name:'Test account',clientId:'PRIVATE_TEST_ID',clientSecret:'PRIVATE_TEST_SECRET'}));
 d.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('cdek-2',JSON.stringify({name:'Empty account'}));
 for(const date of ['2026-11-30','2026-12-01','2026-12-04','2026-12-05']){const registry={slot:1,registry:date,date,receivedAt:date,rows:[{tracking:'TEST',basis:'ORDER',collected:10000,transferred:9000},{tracking:'FEE',basis:'ORDER',collected:0,transferred:-100}]};d.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('cdek-bank-registry:'+date,JSON.stringify(registry));}
 const response=await get('a');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const text=await response.text();assert(!text.includes('PRIVATE_TEST'));const result=JSON.parse(text);
 assert.equal(result.accounts.length,2);assert.equal(result.accounts[0].registries.length,2);assert.equal(result.accounts[0].collected,20000);assert.equal(result.accounts[0].transferred,17800);assert.equal(result.accounts[1].count,0);
 assert.equal((await fetch(url,{method:'POST',headers:{cookie:cookies.a,Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,400);
 for(const who of ['o','h','l'])assert.equal((await fetch(url,{method:'POST',headers:{cookie:cookies[who],Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({date:'2026-12-03'})})).status,403);
 d.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('cdek-registry-sync-1',JSON.stringify({retryAt:new Date(Date.now()+300000).toISOString()}));
 d.prepare('DELETE FROM settings WHERE id=?').run('cdek-2');
 const failed=await fetch(url,{method:'POST',headers:{cookie:cookies.a,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({date:'2026-12-01'})});
 assert.equal(failed.status,502);const detail=await failed.text();assert(detail.includes('Test account'));assert(!detail.includes('PRIVATE_TEST'));assert.equal((await (await get('a')).json()).accounts[0].registries.length,2,'Stored report remains readable after a failed refresh');
 assert.equal(d.prepare("SELECT count(*) n FROM settings WHERE id LIKE 'cdek-bank-registry:%'").get().n,4);
 console.log('CDEK finance HTTP: admin-only, spoof protection, date bounds, totals, no secrets and read-only passed');
}catch(error){console.error(logs);throw error;}finally{if(server&&server.exitCode===null){server.kill();await once(server,'exit');}d.close();rmSync(dir,{recursive:true,force:true});}
