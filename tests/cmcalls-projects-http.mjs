import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {authSchema} from '../lib/auth-schema.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
import {initialBaseSettings} from '../lib/base-policy.ts';
const dir=mkdtempSync(join(tmpdir(),'crmcalls-http-')),database=join(dir,'test.sqlite'),d=new DatabaseSync(database);
const port=process.env.CRMCALLS_TEST_PORT||'3497',origin='http://127.0.0.1:'+port,password='synthetic-test-only',key='crmc_live_synthetic_secret';
let server,logs='';
try{
 d.exec(readFileSync('drizzle/0000_cynical_monster_badoon.sql','utf8'));
 for(const sql of authSchema)d.exec(sql);
 const hash=await hashPassword(password);
 for(const role of ['admin','operator','department_head','chief_logistic','logistic','courier','redemption','purchasing']){
  const e={id:role,login:role,name:'Тест '+role,role,department:'test',version:1};
  d.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(role,JSON.stringify(e));
  d.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(role,hash);
 }
 d.prepare('INSERT INTO settings VALUES(?,?)').run('base-settings',JSON.stringify({config:initialBaseSettings()}));
 d.prepare('INSERT INTO settings VALUES(?,?)').run('crmcalls-connection',JSON.stringify({apiKey:key,revision:'v1'}));
 for(let i=0;i<5;i++)d.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run('c'+i,'7999000010'+i,JSON.stringify({id:'c'+i,phone:'7999000010'+i,name:'Клиент '+i,city:'Москва',address:'Тестовая улица',baseType:'M',sheet:'П',owner:''}));
 server=spawn(process.execPath,['--import',resolve('tests/fixtures/crmcalls-api.mjs'),resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_ORIGIN:origin,CRM_DATABASE_PATH:database,PORT:port,HOSTNAME:'127.0.0.1'},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 let ready=false;for(let i=0;i<100;i++){try{await fetch(origin+'/login');ready=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}assert.ok(ready,logs);
 async function call(path,cookie,body,headers={}){const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,headers:r.headers,text:await r.text()};}
 const cookies={};for(const role of ['admin','operator','department_head','chief_logistic','logistic','courier','redemption','purchasing']){const r=await call('/api/auth/login',null,{login:role,password});assert.equal(r.status,200,r.text);cookies[role]=r.headers.get('set-cookie').split(';')[0];}

 assert.equal((await call('/api/cmcalls')).status,401);
 for(const role of Object.keys(cookies).filter(r=>r!=='admin')){
  assert.equal((await call('/api/cmcalls?actorId=admin',cookies[role])).status,403,role);
  assert.equal((await call('/api/cmcalls',cookies[role],{action:'create',project:{name:'Forbidden',base:'M'}})).status,403,role);
 }
 const created=await call('/api/cmcalls',cookies.admin,{action:'create',project:{name:'Тестовый проект',base:'M'}});assert.equal(created.status,200,created.text);let project=JSON.parse(created.text).project;
 assert.equal((await call('/api/cmcalls?actorId=operator',cookies.admin)).status,403);
 assert.equal((await call('/api/cmcalls',cookies.admin,{action:'create',project:{name:'No',base:'J'}},{Origin:'https://evil.test'})).status,403);
 const schedule={sheet:'П',cycleDays:2,sendTime:'09:00',enabled:false};
 const preview=await call('/api/cmcalls',cookies.admin,{action:'preview',id:project.id,schedule});assert.equal(preview.status,200,preview.text);assert.equal(JSON.parse(preview.text).available,5);assert.ok(!preview.text.includes('7999000'));
 const saved=await call('/api/cmcalls',cookies.admin,{action:'save',id:project.id,schedule,revision:project.revision});assert.equal(saved.status,200,saved.text);project=JSON.parse(saved.text);
 assert.equal(d.prepare('SELECT COUNT(*) AS n FROM cmcalls_members').get().n,0);
 assert.equal((await call('/api/cmcalls',cookies.admin,{action:'load',id:project.id,revision:project.revision,requestId:crypto.randomUUID(),confirmed:false})).status,400);
 const load={action:'load',id:project.id,revision:project.revision,requestId:crypto.randomUUID(),confirmed:true};
 const loaded=await call('/api/cmcalls',cookies.admin,load);assert.equal(loaded.status,200,loaded.text);assert.equal(JSON.parse(loaded.text).loaded,2);
 assert.equal(JSON.parse((await call('/api/cmcalls',cookies.admin,load)).text).repeated,true);
 assert.equal(JSON.parse((await call('/api/cmcalls',cookies.admin)).text).projects[0].loaded,2);

 const control={action:'control',id:project.id,revision:project.revision,requestId:crypto.randomUUID(),operation:'start'};
 const blocked=await call('/api/cmcalls',cookies.admin,control);assert.equal(blocked.status,400);assert.match(blocked.text,/не подключена/);
 assert.equal((await call('/api/cmcalls',cookies.operator,{...control,operation:'delete',confirmed:true})).status,403);
 assert.equal((await call('/api/cmcalls',cookies.admin,{...control,operation:'clear'})).status,400);
 assert.equal((await call('/api/cmcalls',cookies.admin,{...control,operation:'clear',confirmed:true})).status,200);
 project=JSON.parse((await call('/api/cmcalls',cookies.admin)).text).projects[0];assert.equal(project.loaded,0);assert.equal(d.prepare('SELECT COUNT(*) n FROM clients').get().n,5);
 assert.equal((await call('/api/cmcalls',cookies.admin,{...control,operation:'delete',revision:project.revision,requestId:crypto.randomUUID(),confirmed:true})).status,200);
 assert.equal(JSON.parse((await call('/api/cmcalls',cookies.admin)).text).projects.length,0);
 console.log('CMCalls HTTP role, persistence, confirmation and idempotency passed');
}finally{server?.kill();d.close();rmSync(dir,{recursive:true,force:true});}
