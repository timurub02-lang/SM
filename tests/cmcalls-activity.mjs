import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openDatabase} from '../server/sqlite.ts';
import {cmActivity} from '../lib/cmcalls-activity.ts';
import {initCMDispatch,cmEndpoint,cmManifest} from '../lib/cmcalls-dispatch.ts';
import {createCMProject} from '../lib/cmcalls-projects.ts';
const d=openDatabase(':memory:'),now=Date.now();
for(const sql of readFileSync(new URL('../drizzle/0000_cynical_monster_badoon.sql',import.meta.url),'utf8').split('--> statement-breakpoint'))await d.prepare(sql).run();
await d.prepare('CREATE TABLE auth_accounts(employee_id TEXT PRIMARY KEY,enabled INTEGER)').run();
await initCMDispatch(d);
const m=await createCMProject(d,{name:'М проект',base:'M'}),j=await createCMProject(d,{name:'Ж проект',base:'J'});m.desiredState='running';j.desiredState='running';
for(const p of [m,j])await d.prepare('UPDATE cmcalls_projects SET data=? WHERE id=?').bind(JSON.stringify(p),p.id).run();
for(const id of ['wait','talk','dial','post','break','stale','disabled','unregistered','dismissed']){
 const e={id,name:id,login:id,role:'operator',baseAccess:id==='break'?'J':'M',cmcallsAccess:id!=='disabled',...(id==='dismissed'?{dismissedAt:'2026-01-01'}:{})};
 await d.prepare('INSERT INTO employees(id,data) VALUES(?,?)').bind(id,JSON.stringify(e)).run();await d.prepare('INSERT INTO auth_accounts VALUES(?,1)').bind(id).run();
 await d.prepare('INSERT INTO cmcalls_agents VALUES(?,?,?)').bind(id,id==='break'?'break':'ready',id==='stale'?now-60000:now).run();
 await d.prepare('INSERT INTO cmcalls_browser_sessions VALUES(?,?,?,?)').bind(id,'secret-token-'+id,'secret-password-'+id,now+45000).run();
}
await d.prepare('UPDATE cmcalls_agent_timing SET since=? WHERE employee_id=?').bind(now-180000,'wait').run();
await d.prepare('UPDATE cmcalls_agents SET seen_at=? WHERE employee_id=?').bind(now+1,'wait').run();assert.equal((await d.prepare('SELECT since FROM cmcalls_agent_timing WHERE employee_id=?').bind('wait').first()).since,now-180000,'heartbeat must not reset duration');
process.env.CMCALLS_INSTANCE_ID=crypto.randomUUID();process.env.CMCALLS_DIAL_ENABLED='0';
await cmManifest(d,{instanceId:process.env.CMCALLS_INSTANCE_ID,reachable:true,trunkReady:false,endpoints:['wait','talk','dial','post','break','stale'].map(cmEndpoint),version:'test'},now);
for(const [id,state,closed] of [['talk','bridged',null],['dial','answered',null],['post','ended',now-20000]]){
 await d.prepare('INSERT INTO cmcalls_attempts VALUES(?,?,?,?,?,?,?,?,?,?,NULL)').bind(id,process.env.CMCALLS_INSTANCE_ID,m.id,'v','client-'+id,id,'{}',state,now-60000,closed).run();
 if(id!=='dial')await d.prepare("INSERT INTO cmcalls_work(call_id,employee_id,client_id,created_at,result,manual,order_id) VALUES(?,?,?,?,?,?,?)").bind(id,id,'client-'+id,now-50000,id==='post'?'order':'',id==='post'?1:0,id==='post'?'SM-1':'').run();
}
let result=await cmActivity(d,now),by=Object.fromEntries(result.operators.map(o=>[o.id,o]));assert.equal(result.operators.length,8);
assert.equal(by.wait.state,'waiting');assert.equal(by.wait.since,now-180000);assert.deepEqual(by.wait.eligibleProjects,[m.id]);assert.equal(by.wait.project,'');assert.equal(by.wait.detail,'Транк CMCalls ещё не подключён');
assert.equal(by.talk.state,'talking');assert.equal(by.talk.project,m.name);assert.equal(by.talk.since,now-50000);assert.equal(by.dial.state,'dialing','client answer alone is not operator conversation');
assert.equal(by.post.state,'processing');assert.equal(by.post.since,now-20000);assert.match(by.post.detail,/SM-1/);assert.equal(by.break.state,'break');assert.deepEqual(by.break.eligibleProjects,[j.id]);
assert.equal(by.stale.state,'offline');assert.equal(by.disabled.state,'disabled');assert.deepEqual(by.disabled.eligibleProjects,[]);assert.equal(by.unregistered.state,'connecting');assert(!JSON.stringify(result).includes('secret-'));
result=await cmActivity(d,now+16000);by=Object.fromEntries(result.operators.map(o=>[o.id,o]));assert.equal(by.talk.state,'unknown');assert.notEqual(by.wait.state,'waiting','stale PBX must not appear ready');
await d.prepare("UPDATE cmcalls_agents SET state='break' WHERE employee_id='wait'").run();assert.notEqual((await d.prepare("SELECT since FROM cmcalls_agent_timing WHERE employee_id='wait'").first()).since,now-180000);
d.close();console.log('CMCalls activity: states, durations, heartbeat, M/J queues, actual projects, stale PBX, secret exclusion passed');
