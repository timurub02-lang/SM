import assert from 'node:assert/strict';
import {openDatabase} from '../server/sqlite.ts';
import {initReplacement} from '../lib/phone-replacement.ts';
import {maskedCallHistory} from '../lib/masked-call-history.ts';
import {premiumReleaseGroups,premiumReleaseStatements} from '../lib/replacement-premium-release.ts';
const d=openDatabase(':memory:');
try {
 await d.batch(['CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE orders(id TEXT PRIMARY KEY,data TEXT)'].map(sql=>d.prepare(sql)));
 await initReplacement(d);
 const stages={'a':{periodId:'p',status:'accrued'},'p':{periodId:'q',status:'paid'}};
 for(const [index,id] of ['a','p','regular','legacy'].entries()){
  const number=String(index);
  await d.prepare('INSERT INTO orders VALUES(?,?)').bind(id,JSON.stringify({id,status:'redeemed',legacyLv:id==='legacy'?{status:'Выплачен'}:undefined})).run();
  await d.prepare("INSERT INTO replacement_numbers(number,added_at) VALUES(?,'2026-01-01')").bind(number).run();
  await d.prepare("INSERT INTO replacement_assignments(id,number,order_id,client_id,client_name,assigned_at) VALUES(?,?,?,'c','Test','2026-01-01')").bind(id,number,id).run();
 }
 const now=Date.parse('2026-12-02T12:00:00Z');
 for(const [i,seconds] of [0,1,59,60,61,119,120,121,122].entries()){
  const at=i===7?'2026-12-01T20:59:59.999Z':'2026-12-01T21:00:00.000Z';
  await d.prepare("INSERT INTO replacement_calls(id,assignment_id,order_id,caller_number,destination,direction,claimed_at,bill_seconds,recording) VALUES(?,'a','a','1','2',?,?,?,?)").bind(String(i),i===8?'to_courier':'to_client',at,seconds,Number(seconds>0)).run();
 }
 assert.deepEqual({...await maskedCallHistory(d,now)},{total:7,long:3});
 for(const [range,length] of [['all',7],['short',2],['medium',3],['long',1]]){
  const page=await maskedCallHistory(d,now,{range,query:'',offset:0});
  assert.equal(page.rows.length,length);assert.deepEqual(page.counts,{all:7,short:2,medium:3,long:1});
 }
 const groups=await premiumReleaseGroups(d,stages);
 assert.deepEqual(groups['Начислено'],['a']);assert.deepEqual(groups['Выплачено'].sort(),['legacy','p']);
 await d.batch(premiumReleaseStatements(d,groups));
 assert.deepEqual(await premiumReleaseGroups(d,stages),{});
 assert.equal((await d.prepare("SELECT id FROM replacement_assignments WHERE released_at IS NULL").first()).id,'regular');
 const history=await maskedCallHistory(d,now,{range:'all',query:'A',offset:0});
 assert.deepEqual(history.counts,{all:8,short:2,medium:3,long:2});
 const beyond=await maskedCallHistory(d,now,{range:'long',query:'A',offset:30});
 assert.deepEqual(beyond,{rows:[],more:false,counts:history.counts});
 const missing=await maskedCallHistory(d,now,{range:'all',query:'missing',offset:0});
 assert.deepEqual(missing.counts,{all:0,short:0,medium:0,long:0});
 assert.equal(history.rows.length,8);assert.ok(history.rows.every(c=>c.number==='0'));assert.equal(history.rows.filter(c=>c.recording).length,7);
} finally {d.close();}
