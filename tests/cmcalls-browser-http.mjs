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
const port=process.env.CRMCALLS_TEST_PORT||'3508',origin='http://127.0.0.1:'+port,password='synthetic-test-only',key='crmc_live_synthetic_secret';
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
 const artem={id:'E-74ee9a8f-99d',login:'artem',name:'Test head',role:'department_head',department:'test',version:1};
 d.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(artem.id,JSON.stringify(artem));
 d.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(artem.id,hash);
 d.prepare('INSERT INTO settings VALUES(?,?)').run('base-settings',JSON.stringify({config:initialBaseSettings()}));
 d.prepare('INSERT INTO settings VALUES(?,?)').run('crmcalls-connection',JSON.stringify({apiKey:key,revision:'v1'}));
 for(let i=0;i<5;i++)d.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run('c'+i,'7999000010'+i,JSON.stringify({id:'c'+i,phone:'7999000010'+i,name:'Клиент '+i,city:'Москва',address:'Тестовая улица',baseType:'M',sheet:'П',owner:''}));
 server=spawn(process.execPath,['--import',resolve('tests/fixtures/crmcalls-api.mjs'),resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_ORIGIN:origin,CRM_DATABASE_PATH:database,PORT:port,HOSTNAME:'127.0.0.1'},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 let ready=false;for(let i=0;i<100;i++){try{await fetch(origin+'/login');ready=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}assert.ok(ready,logs);
 async function call(path,cookie,body,headers={}){const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,headers:r.headers,text:await r.text()};}
 const cookies={};for(const role of ['admin','operator','department_head','chief_logistic','logistic','courier','redemption','purchasing']){const r=await call('/api/auth/login',null,{login:role,password});assert.equal(r.status,200,r.text);cookies[role]=r.headers.get('set-cookie').split(';')[0];}


 assert.equal((await call('/api/cmcalls-agent',null,{action:'connect'})).status,401);
 for(const role of Object.keys(cookies))assert.equal((await call('/api/cmcalls-agent',cookies[role],{action:'connect'})).status,403,role);
 const op=JSON.parse(d.prepare('SELECT data FROM employees WHERE id=?').get('operator').data);op.cmcallsAccess=true;op.baseAccess='M';d.prepare('UPDATE employees SET data=? WHERE id=?').run(JSON.stringify(op),'operator');
 const c=await call('/api/cmcalls-agent',cookies.operator,{action:'connect'});assert.equal(c.status,200,c.text);const credential=JSON.parse(c.text);assert(credential.token&&credential.password);assert.equal(c.headers.get('cache-control'),'no-store');
 assert.equal((await call('/api/cmcalls-agent',cookies.operator,{action:'connect'})).status,409);
 assert.equal((await call('/api/cmcalls-agent?actorId=admin',cookies.operator,{action:'heartbeat',token:credential.token})).status,403);
 assert.equal((await call('/api/cmcalls-agent',cookies.operator,{action:'heartbeat',token:credential.token},{Origin:'https://evil.test'})).status,403);
 assert.equal((await call('/api/cmcalls-agent',cookies.operator,{action:'ready',token:credential.token})).status,409);
 assert.equal((await call('/api/cmcalls-agent',cookies.operator,{action:'heartbeat',token:'wrong'})).status,409);
 const status=await call('/api/cmcalls-agent',cookies.operator,{action:'heartbeat',token:credential.token});assert.equal(status.status,200,status.text);assert(!status.text.includes(credential.password));

 assert.equal((await call('/api/cmcalls-activity',null)).status,401);
 for(const role of Object.keys(cookies).filter(r=>r!=='admin'))assert.equal((await call('/api/cmcalls-activity',cookies[role])).status,403);
 const activity=await call('/api/cmcalls-activity',cookies.admin);assert.equal(activity.status,200,activity.text);assert.equal(activity.headers.get('cache-control'),'no-store');assert(!activity.text.includes(credential.password));assert(!activity.text.includes(credential.token));
 assert.equal((await call('/api/cmcalls-activity?actorId=admin',cookies.operator)).status,403);
 const artemLogin=await call('/api/auth/login',null,{login:'artem',password});assert.equal(artemLogin.status,200);const artemCookie=artemLogin.headers.get('set-cookie').split(';')[0];
 for(const path of ['/api/cmcalls','/api/cmcalls-activity']){assert.equal((await call(path+'?actorId='+artem.id,artemCookie)).status,200);assert.equal((await call(path+'?actorId='+artem.id,cookies.department_head)).status,403);}
 assert.equal((await call('/api/cmcalls?actorId='+artem.id,artemCookie,{action:'create',project:{name:'Forbidden',base:'M'}})).status,403);
 assert.equal((await call('/api/cmcalls?actorId=admin',artemCookie,{action:'create',project:{name:'Forbidden',base:'M'}})).status,403);
 assert.equal((await call('/api/cmcalls-agent',artemCookie,{action:'connect'})).status,403);

 assert.equal((await call('/api/cmcalls-work',null)).status,401);
 for(const role of Object.keys(cookies).filter(r=>r!=='operator'))assert.equal((await call('/api/cmcalls-work',cookies[role])).status,403);
 assert.equal((await call('/api/cmcalls-work',cookies.operator)).status,200);
 const workId=crypto.randomUUID();d.prepare("INSERT INTO cmcalls_work(call_id,employee_id,client_id,created_at) VALUES(?,?,?,?)").run(workId,'operator','c0',Date.now());
 let card=await call('/api/cmcalls-work?callId='+workId,cookies.operator);assert.equal(card.status,200,card.text);assert.equal(JSON.parse(card.text).clients.length,1);assert.equal(JSON.parse(card.text).clients[0].id,'c0');
 assert.equal((await call('/api/cmcalls-work?callId='+crypto.randomUUID(),cookies.operator)).status,403);
 assert.equal((await call('/api/cmcalls-work',cookies.operator,{action:'result',callId:workId,result:'refusal'},{Origin:'https://evil.test'})).status,403);
 const saved=await call('/api/cmcalls-work',cookies.operator,{action:'result',callId:workId,result:'refusal'});assert.equal(saved.status,200,saved.text);
 assert.equal((await call('/api/cmcalls-work',cookies.operator,{action:'result',callId:workId,result:'robot'})).status,409);
 assert.equal((await call('/api/cmcalls-work',cookies.operator,{action:'order',callId:workId})).status,409);
 op.cmcallsAccess=false;d.prepare('UPDATE employees SET data=? WHERE id=?').run(JSON.stringify(op),'operator');
 assert.equal((await call('/api/cmcalls-agent',cookies.operator,{action:'heartbeat',token:credential.token})).status,403);
 console.log('CMCalls browser HTTP: session auth, enablement, actor isolation, CSRF, secret privacy and revocation passed');
}finally{server?.kill();d.close();rmSync(dir,{recursive:true,force:true});}
