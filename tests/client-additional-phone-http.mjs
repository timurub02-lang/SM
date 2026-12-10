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
 for(const [id,role] of [['admin','admin'],['head','department_head'],['E-51a2a15a-0a6','operator'],['two','operator'],['chief','chief_logistic'],['logistic','logistic'],['redemption','redemption']]){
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
 const before=()=>JSON.parse(db.prepare('SELECT data FROM clients WHERE id=?').get('c').data);
 const version=()=>db.prepare('SELECT version FROM clients WHERE id=?').get('c').version;
 const payload=()=>({action:'addClientPhone',id:'c',version:version(),phone:'8 (4822) 55-07-87',responseMode:'entity-patch'});
 for(const role of ['two','head','chief'])assert.notEqual((await call(await login(role),payload())).status,200);
 assert.notEqual((await call(cookie,payload(),'https://evil.test')).status,200);
 for(const phone of ['123','+79990000001'])assert.notEqual((await call(cookie,{...payload(),phone})).status,200);
 const old=before(),v=version(),result=await call(cookie,payload());assert.equal(result.status,200,JSON.stringify(result.data));
 const saved=before();assert.deepEqual(saved.linkedPhones,['+74822550787']);assert.equal(saved.phone,old.phone);assert.equal(saved.owner,old.owner);assert.equal(saved.assignedUntil,old.assignedUntil);
 assert.equal(db.prepare('SELECT client_id FROM client_phone_index WHERE phone=?').get('74822550787').client_id,'c');
 assert.notEqual((await call(cookie,payload())).status,200);
 assert.notEqual((await call(cookie,{...payload(),version:v,phone:'79990000003'})).status,200);
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run('other','+79990000002',JSON.stringify({...client,id:'other',phone:'+79990000002',linkedPhones:['+79990000003']}));
 for(const phone of ['79990000002','89990000003']){const r=await call(cookie,{...payload(),phone});assert.notEqual(r.status,200);assert.match(r.data.error,/Номер уже указан/);}
 assert.deepEqual(before().linkedPhones,['+74822550787']);
 assert.equal(db.prepare("SELECT count(*) n FROM events WHERE client_id='c' AND data LIKE '%Добавлен дополнительный телефон%'").get().n,1);
 const update=(sheet,blacklistReason)=>({action:'updateClient',id:'c',version:version(),client:{...before(),sheet,blacklistReason},responseMode:'entity-patch'});
 for(const reason of [undefined,'  '])assert.notEqual((await call(cookie,update('ЧС',reason))).status,200);
 assert.equal(before().sheet,'К');
 const black=await call(cookie,update('ЧС','  Просит не звонить  '));assert.equal(black.status,200);assert.equal(black.data.entityPatch.state.clients.find(c=>c.id==='c').blacklistReason,'Просит не звонить');
 assert.equal(before().blacklistReason,'Просит не звонить');assert.equal(before().owner,'');
 assert.equal((await call(cookie,update('П'))).status,200);assert.equal(before().blacklistReason,undefined);
 // Logistics may change only the client address, including cards without active orders.
 const address={address:'  Тестовый город, ул. Тестовая, д. 2  ',city:'Тестовый город',addressParts:{postalCode:'123456',region:'Тестовый регион',city:'Тестовый город',street:'ул. Тестовая',house:'2',flat:'3'}};
 const addressPayload=()=>({action:'updateClient',id:'c',version:version(),client:address,responseMode:'entity-patch'});
 for(const role of ['logistic','chief']){
  const actor=await login(role),prior=before(),oldVersion=version();
  const result=await call(actor,addressPayload());assert.equal(result.status,200,JSON.stringify(result.data));
  assert.equal(result.data.entityPatch.state.clients.find(c=>c.id==='c').address,address.address.trim());
  for(const key of ['name','phone','linkedPhones','owner','sheet','assignedUntil','source','biography'])assert.deepEqual(before()[key],prior[key],key);
  assert.deepEqual(before().addressParts,address.addressParts);
  assert.notEqual((await call(actor,{...addressPayload(),version:oldVersion})).status,200);
  for(const extra of [{owner:'two'},{phone:'+79990000099'},{name:'Другое имя'},{sheet:'ЧС'},{biography:'Подмена'},{address:'x'.repeat(501)}]){
   const snapshot=before();assert.notEqual((await call(actor,{...addressPayload(),client:{...address,...extra}})).status,200);assert.deepEqual(before(),snapshot);
  }
 }
 assert.notEqual((await call(await login('redemption'),addressPayload())).status,200);
 assert.equal(db.prepare("SELECT count(*) n FROM events WHERE client_id='c' AND data LIKE '%Логист изменил адрес клиента%'").get().n,2);
 console.log('Additional phone HTTP: roles, CSRF, normalization, duplicates, stale version, index and audit passed');
}catch(e){console.error(logs);throw e;}finally{if(server&&server.exitCode===null){server.kill('SIGTERM');await once(server,'exit');}db.close();rmSync(dir,{recursive:true,force:true});}
