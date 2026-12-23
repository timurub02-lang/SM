import assert from 'node:assert/strict';
import {openDatabase} from '../server/sqlite.ts';
import {initialBaseSettings} from '../lib/base-policy.ts';
import {runBaseDispatch} from '../lib/base-dispatch.ts';
const d=openDatabase(':memory:');
await d.prepare('CREATE TABLE clients(id TEXT PRIMARY KEY,data TEXT,version INTEGER DEFAULT 1)').run();
await d.prepare('CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)').run();
const config=initialBaseSettings();
Object.assign(config.J.sheets.find(s=>s.name==='П'),{refill:true,projectId:'123'});
await d.prepare("INSERT INTO settings VALUES('base-settings',?),('skorozvon','{}')").bind(JSON.stringify({config})).run();
const phone=i=>String(79000000000+i);
for(let i=0;i<1505;i++)await d.prepare('INSERT INTO clients(id,data) VALUES(?,?)').bind(String(i),JSON.stringify({name:String(i),phone:phone(i),baseType:'J',sheet:'П',linkedPhones:i===501?[phone(2000)]:[]})).run();
let remaining=501,checks=0,writes=0,broken=false;
const request=async(url,opt)=>{
 const u=new URL(url);
 if(url.includes('oauth'))return Response.json({access_token:'test'});
 if(url.endsWith('/statistic')){checks++;return Response.json({id:123});}
 if(opt.method==='POST'){
  const rows=JSON.parse(opt.body).data;
  assert.equal(rows.length,1000);
  assert(rows.every(row=>Number(row.name)>=502));
  writes++;
  return Response.json({id:99});
 }
 if(url.endsWith('/import/99'))return Response.json({state:'loading'});
 assert.equal(u.searchParams.get('call_project_id'),'123');
 const page=Number(u.searchParams.get('page')),start=(page-1)*100;
 const called=u.searchParams.get('case_state')==='called',total=called?2:remaining;
 const data=Array.from({length:Math.min(100,total-start)},(_,k)=>({id:start+k+1,phones:[phone(called?[500,2000][k]:start+k)]}));
 return Response.json(broken?{data:[]}:{data,pagination:{total,page}});
};
const run=m=>runBaseDispatch(d,request,new Date(Date.UTC(2026,11,23,9,m)));
await run(0);assert.equal(writes,0);assert.equal(checks,1);
remaining=500;await run(29);assert.equal(checks,1);
broken=true;await run(30);assert.equal(writes,0);
broken=false;await run(60);assert.equal(writes,1);
await run(91);assert.equal(checks,3);assert.equal(writes,1);
d.close();
console.log('SK refill threshold, interval, malformed response, exclusion, cap and pending import passed');
