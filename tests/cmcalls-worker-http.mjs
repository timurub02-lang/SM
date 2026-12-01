import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {authSchema} from '../lib/auth-schema.ts';
import {initialBaseSettings} from '../lib/base-policy.ts';
const dir=mkdtempSync(join(tmpdir(),'cmcalls-worker-http-')),path=join(dir,'test.sqlite'),d=new DatabaseSync(path),origin='http://127.0.0.1:3506',instance=crypto.randomUUID(),token='synthetic-worker-secret-for-testing-only';
let server,logs='';
try{
 d.exec(readFileSync('drizzle/0000_cynical_monster_badoon.sql','utf8'));for(const sql of authSchema)d.exec(sql);
 d.prepare('INSERT INTO settings VALUES(?,?)').run('base-settings',JSON.stringify({config:initialBaseSettings()}));
 server=spawn(process.execPath,[resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_ORIGIN:origin,CRM_DATABASE_PATH:path,PORT:'3506',HOSTNAME:'127.0.0.1',CMCALLS_INSTANCE_ID:instance,CMCALLS_WORKER_TOKEN:token,CMCALLS_DIAL_ENABLED:'0'},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 let ready=false;for(let i=0;i<100;i++){try{await fetch(origin+'/login');ready=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}assert(ready,logs);
 async function request(body,secret=token){const r=await fetch(origin+'/api/cmcalls-worker',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};}
 const body={action:'heartbeat',instanceId:instance,data:{instanceId:instance,reachable:true,trunkReady:false,endpoints:[],version:'20.6'}};
 assert.equal((await request(body,'wrong')).status,403);
 assert.equal((await request({...body,instanceId:crypto.randomUUID()})).status,403);
 const response=await request(body);assert.equal(response.status,200,JSON.stringify(response));assert.equal(response.data.readiness.connected,true);assert.equal(response.data.readiness.ready,false);assert.match(response.data.readiness.reason,/Транк/);
 assert.deepEqual((await request({action:'claim',instanceId:instance})).data,{command:null});
 assert.equal((await request({...body,data:{...body.data,endpoints:['production']}})).status,400);
 assert.equal(d.prepare('SELECT COUNT(*) n FROM cmcalls_attempts').get().n,0);
 console.log('CMCalls HTTP: machine authentication, identity, manifest and no-trunk gate passed');
}finally{server?.kill();d.close();rmSync(dir,{recursive:true,force:true});}
