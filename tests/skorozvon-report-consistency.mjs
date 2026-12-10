import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {openDatabase} from '../server/sqlite.ts';
import {readSkEmployeeReport} from '../lib/skorozvon-report-reader.ts';
const d=openDatabase(':memory:');
for(const sql of ['CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE employees(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE sk_order_transfers(id TEXT PRIMARY KEY,data TEXT,state TEXT,order_id TEXT)','CREATE TABLE orders(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE events(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE sk_report_snapshots(cache_key TEXT PRIMARY KEY,data TEXT,updated_at INTEGER,lease_token TEXT,lease_until INTEGER)'])await d.prepare(sql).run();
const config={login:'test',apiKey:'test',clientId:'test',clientSecret:'test'},staff={id:'one',role:'operator',department:'D',name:'One',skLogin:'SK One'},admin={id:'admin',role:'admin'};
await d.prepare('INSERT INTO settings VALUES(?,?)').bind('skorozvon',JSON.stringify(config)).run();await d.prepare('INSERT INTO employees VALUES(?,?)').bind(staff.id,JSON.stringify(staff)).run();
const key=createHash('sha256').update(JSON.stringify(['report-calls-v1',config,'2026-12-10','2026-12-10'])).digest('hex');
const morning='2026-12-10T06:00:00Z',afternoon='2026-12-10T13:00:00Z',through=Date.parse('2026-12-10T06:34:36.600Z');
const calls=[{id:1,user:{id:10,name:'SK One'},user_id:10,started_at:morning,call_project_id:'1',talkSeconds:60},{id:2,user:{id:10,name:'SK One'},user_id:10,started_at:afternoon,call_project_id:'1',talkSeconds:120}];
await d.prepare('INSERT INTO sk_report_snapshots VALUES(?,?,?,?,?)').bind(key,JSON.stringify({calls,through}),Date.now(),'',0).run();
for(const [id,sent,confirmed] of [['1',morning,morning],['2',afternoon,afternoon],['3','2026-12-09T12:00:00Z',morning],['4','2026-12-09T12:00:00Z',afternoon]]){
 await d.prepare('INSERT INTO sk_order_transfers VALUES(?,?,?,?)').bind(id,JSON.stringify({projectId:'1'}),'imported','o'+id).run();
 await d.prepare('INSERT INTO orders VALUES(?,?)').bind('o'+id,JSON.stringify({createdAt:sent,confirmedAt:confirmed})).run();
 await d.prepare('INSERT INTO events VALUES(?,?)').bind('SK-ORDER-'+id,JSON.stringify({actorId:'one'})).run();
}
const request=async url=>{if(String(url).includes('/oauth/token'))return Response.json({access_token:'test'});if(String(url).includes('/call_projects'))return Response.json({data:[{id:1,title:'Sales'}],pagination:{total_pages:1}});throw Error('Saved projection must not reload calls');};
let r=await readSkEmployeeReport(d,admin,'2026-12-10','2026-12-10','all',request,undefined,undefined,true);
assert.equal(r.total,1);assert.equal(r.funnel.total.sent,1,'afternoon orders must not inflate morning conversion');assert.equal(r.funnel.total.confirmed,2,'event-date confirmations remain independent, but share cutoff');assert.equal(r.funnel.total.sentRate,100);
await d.prepare('UPDATE sk_report_snapshots SET data=? WHERE cache_key=?').bind(JSON.stringify({calls,through:Date.parse('2026-12-10T20:59:59.999Z')}),key).run();
r=await readSkEmployeeReport(d,admin,'2026-12-10','2026-12-10','all',request,undefined,undefined,true);
assert.equal(r.total,2);assert.equal(r.funnel.total.sent,2);assert.equal(r.funnel.total.confirmed,4);assert.equal(r.funnel.total.averageTalkSeconds,90);
d.close();console.log('Saved report: consistent call/order cutoff, no inflated stale conversion, independent event dates and complete-day totals passed');
