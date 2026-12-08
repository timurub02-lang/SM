import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {authSchema} from '../lib/auth-schema.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
const dir=mkdtempSync('/tmp/cdek-phone-http-'),path=dir+'/test.db',db=new DatabaseSync(path),base='http://127.0.0.1:39188',password='SyntheticHistoryOnly123';
let mode='rows',calls=0,lastBody;
const bridge=http.createServer(async(req,res)=>{assert.equal(req.headers.authorization,'Bearer '+'x'.repeat(64));calls++;let raw='';for await(const chunk of req)raw+=chunk;lastBody=JSON.parse(raw);res.setHeader('content-type','application/json');if(mode==='error'){res.writeHead(502);res.end(JSON.stringify({error:'Войдите в СДЭК в серверном браузере.'}));return;}res.end(JSON.stringify(req.url==='/status'?{connected:true}:{rows:mode==='empty'?[]:[{number:'TEST-1',date:'2026-08-03',status:'Не вручено',kopecks:490000},{number:'TEST-2',date:'2025-05-14',status:'Вручено',kopecks:1499000}],count:mode==='empty'?0:2,checkedAt:new Date().toISOString()}));});
await new Promise(r=>bridge.listen(39189,'127.0.0.1',r));
db.exec(readFileSync('drizzle/0000_cynical_monster_badoon.sql','utf8'));for(const sql of authSchema)db.exec(sql);
const hash=await hashPassword(password);
for(const [id,role] of [['admin','admin'],['operator','operator'],['head','department_head'],['logistic','logistic']]){db.prepare('insert into employees(id,data) values(?,?)').run(id,JSON.stringify({id,role,name:id,login:id,department:'1',version:1,baseAccess:'both'}));db.prepare('insert into auth_accounts values(?,?,1)').run(id,hash);}
db.prepare('insert into settings(id,data) values(?,?)').run('main',JSON.stringify({retentionDays:30}));
db.prepare('insert into clients(id,phone,data) values(?,?,?)').run('c','+79990009901',JSON.stringify({id:'c',name:'Тестовый клиент',phone:'+79990009901',sheet:'П',baseType:'M',owner:'',createdAt:new Date().toISOString(),version:1,address:'Тестовая улица'}));
db.prepare('insert into orders(id,client_id,data) values(?,?,?)').run('TEST-ORDER','c',JSON.stringify({id:'TEST-ORDER',clientId:'c',manager:'operator',status:'check',delivery:'cdek_courier',address:'Тестовая улица',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),version:1,items:[{name:'Тестовый товар',price:100,quantity:1}]}));
const server=spawn(process.execPath,[resolve('node_modules/next/dist/bin/next'),'start','-p','39188','-H','127.0.0.1'],{env:{...process.env,CRM_RUNTIME:'miran',CRM_ORIGIN:base,CRM_DATABASE_PATH:path,CDEK_HISTORY_URL:'http://127.0.0.1:39189',CDEK_HISTORY_TOKEN:'x'.repeat(64)},stdio:'ignore'});
try{
 for(let i=0;i<200;i++){try{await fetch(base+'/login');break}catch{await new Promise(r=>setTimeout(r,150))}}
 const cookies={};for(const login of ['admin','operator','head','logistic']){const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({login,password})});assert.equal(r.status,200);cookies[login]=r.headers.get('set-cookie').split(';')[0];}
 const url=base+'/api/cdek/phone-history',get=(who,q='')=>fetch(url+q,{headers:{cookie:cookies[who]}});
 const authUrl=base+'/api/cdek/browser-auth';assert.equal((await fetch(authUrl)).status,401);for(const who of ['operator','head','logistic'])assert.equal((await fetch(authUrl,{headers:{cookie:cookies[who]}})).status,403);assert.equal((await fetch(authUrl,{headers:{cookie:cookies.admin}})).status,204);
 assert.equal((await fetch(url)).status,401);for(const who of ['operator','head','logistic'])assert.equal((await get(who,'?orderId=TEST-ORDER')).status,403);
 assert.equal(calls,0);assert.equal((await get('admin','?actorId=operator')).status,403);
 assert.equal((await get('admin','?orderId=missing')).status,403);
 assert.equal((await get('admin')).status,200);
 let result=await get('admin','?orderId=TEST-ORDER&phone=79991111111');assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'no-store');assert.equal((await result.json()).rows.length,2);assert.equal(lastBody.phone,'+79990009901');
 mode='empty';assert.equal((await(await get('admin','?orderId=TEST-ORDER')).json()).count,0);
 mode='error';result=await get('admin','?orderId=TEST-ORDER');assert.equal(result.status,502);assert.ok((await result.json()).error.includes('Войдите'));
 mode='rows';console.log('PASS: anonymous/roles/spoofing/order access/derived phone/no-store/empty/auth error');
 if(process.env.KEEP_PREVIEW){writeFileSync('/tmp/cdek-history-preview.json',JSON.stringify({base,password,dir}));console.log('Preview running at '+base);await new Promise(()=>{});}
}finally{server.kill();bridge.close();db.close();}
