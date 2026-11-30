import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {authSchema} from '../lib/auth-schema.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
const dir=mkdtempSync(join(tmpdir(),'crm-merge-')),file=join(dir,'db.sqlite'),db=new DatabaseSync(file),port='3397',origin='https://crm.test',base='http://127.0.0.1:'+port;
let server,logs='';
try{
 db.exec(readFileSync('drizzle/0000_cynical_monster_badoon.sql','utf8'));for(const sql of authSchema)db.exec(sql);
 const password='SyntheticMergePassword123',hash=await hashPassword(password);
 for(const [id,role] of [['admin','admin'],['head','department_head'],['E-51a2a15a-0a6','operator'],['two','operator'],['chief','chief_logistic']]){
  db.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(id,JSON.stringify({id,role,name:id,login:id,department:'1',salary:0,bonus:0,version:1}));db.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(id,hash);
 }
 server=spawn(process.execPath,[resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_ORIGIN:origin,CRM_DATABASE_PATH:file,HOSTNAME:'127.0.0.1',PORT:port},stdio:['ignore','pipe','pipe']});server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 for(let i=0;i<100;i++){try{await fetch(base+'/login');break;}catch{await new Promise(r=>setTimeout(r,100));}}
 async function login(login){const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({login,password})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}
 async function call(cookie,body,validOrigin=origin){const r=await fetch(base+'/api/client-merge',{method:'POST',headers:{cookie,Origin:validOrigin,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};}
 const owner='E-51a2a15a-0a6',cookie=await login(owner);
 const get=async(cookie,suffix='')=>fetch(base+'/api/operator-release-history'+suffix,{headers:{cookie}});
 assert.equal((await get(cookie)).status,200);
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run('c1','+79990000001',JSON.stringify({id:'c1',name:'Тестовый клиент',owner}));
 db.prepare("UPDATE clients SET data=json_set(data,'$.owner',''),version=version+1 WHERE id='c1'").run();
 const response=await get(cookie);assert.equal(response.status,200);const data=await response.json();assert.equal(data.clients.length,1);assert.equal(data.clients[0].name,'Тестовый клиент');assert.equal(data.clients[0].phone,undefined);
 for(const role of ['admin','head','two','chief'])assert.equal((await get(await login(role),'?employeeId='+owner)).status,403);
 assert.equal((await fetch(base+'/api/operator-release-history',{method:'POST',headers:{cookie,Origin:origin}})).status,405);
 console.log('Release history HTTP: designated operator only, spoof protection, read-only projection passed');
}catch(e){console.error(logs);throw e;}finally{if(server&&server.exitCode===null){server.kill('SIGTERM');await once(server,'exit');}db.close();rmSync(dir,{recursive:true,force:true});}
