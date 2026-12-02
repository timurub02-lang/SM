import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {authSchema} from '../lib/auth-schema.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
const dir=mkdtempSync(join(tmpdir(),'crm-merge-')),file=join(dir,'db.sqlite'),db=new DatabaseSync(file),port='3598',origin='https://crm.test',base='http://127.0.0.1:'+port;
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
 async function call(cookie,body,validOrigin=origin){const r=await fetch(base+'/api/crm',{method:'POST',headers:{cookie,Origin:validOrigin,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};}
 const cookie=await login('admin');
 const client={id:'c',name:'Тестовый клиент',phone:'+79990000001',owner:'two',sheet:'К',source:'test',createdAt:new Date().toISOString(),assignedUntil:'',version:1};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run('c',client.phone,JSON.stringify(client));
 // Initialize normal CRM storage before inserting the guarded shipment row.
 await fetch(base+'/api/crm',{headers:{cookie}});
 const order={id:'TEST-ROLLBACK',clientId:'c',manager:'two',logistic:'chief',status:'packing',delivery:'cdek_courier',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),items:[],comment:'',reason:'',contact:'none',due:'',round:1,extra:false,version:1};
 db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(order.id,'c',JSON.stringify(order));
 for(const [i,text] of ['Оформление → Подтверждение','Подтверждение → Проверка','Проверка → Упаковка'].entries())db.prepare('INSERT INTO events(id,client_id,order_id,at,data) VALUES(?,?,?,?,?)').run('e'+i,'c',order.id,order.createdAt,JSON.stringify({id:'e'+i,clientId:'c',orderId:order.id,at:order.createdAt,actor:'Тест',text:'Статус: '+text}));
 const version=()=>db.prepare('SELECT version FROM orders WHERE id=?').get(order.id).version;
 const payload=()=>({action:'rollbackOrder',id:order.id,version:version(),to:'check',reason:'Исправить ошибку',responseMode:'entity-patch'});
 for(const role of ['two','head','chief'])assert.notEqual((await call(await login(role),payload())).status,200,'Only admin');
 assert.notEqual((await call(cookie,payload(),'https://evil.test')).status,200);
 db.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('cdek-shipment-'+order.id,JSON.stringify({state:'sending'}));
 assert.notEqual((await call(cookie,payload())).status,200,'Export in progress blocks rollback');
 assert.equal(JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(order.id).data).status,'packing');
 db.prepare('DELETE FROM settings WHERE id=?').run('cdek-shipment-'+order.id);
 const oldVersion=version(),result=await call(cookie,payload());assert.equal(result.status,200,JSON.stringify(result.data));
 let saved=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(order.id).data);assert.equal(saved.status,'check');assert.deepEqual(saved.items,order.items);assert.equal(saved.manager,order.manager);
 assert.notEqual((await call(cookie,{...payload(),version:oldVersion,to:'draft'})).status,200,'Stale version blocked');
 assert.equal((await call(cookie,{...payload(),to:'draft'})).status,200);
 saved=JSON.parse(db.prepare('SELECT data FROM orders WHERE id=?').get(order.id).data);assert.ok(saved.draftRestartedUntil);assert.equal(saved.createdAt,order.createdAt);
 assert.ok(db.prepare("SELECT count(*) n FROM events WHERE order_id=? AND data LIKE '%Возврат администратором%'").get(order.id).n>=2);
 console.log('Rollback HTTP: admin-only, CSRF, export barrier, stale version, audit and data preservation passed');
}catch(e){console.error(logs);throw e;}finally{if(server&&server.exitCode===null){server.kill('SIGTERM');await once(server,'exit');}db.close();rmSync(dir,{recursive:true,force:true});}
