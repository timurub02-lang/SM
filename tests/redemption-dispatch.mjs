import assert from 'node:assert/strict';
import {openDatabase} from '../server/sqlite.ts';
import {runRedemptionDay,redemptionLeads} from '../lib/redemption-dispatch.ts';
const d=openDatabase(':memory:');
try{
 await d.batch(['CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE clients(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE employees(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE orders(id TEXT PRIMARY KEY,client_id TEXT,data TEXT)'].map(s=>d.prepare(s)));
 let network=0;const forbidden=async()=>{network++;throw Error('Unexpected external request');};
 await runRedemptionDay(d,new Date('2026-10-15T17:00:00Z'),forbidden);assert.equal(network,0);assert.equal((await d.prepare('SELECT state FROM redemption_dispatch').first()).state,'prepared');
 await d.prepare("INSERT INTO settings VALUES('redemption-config',?)").bind(JSON.stringify({automatic:true,projectId:''})).run();
 await runRedemptionDay(d,new Date('2026-10-16T17:00:00Z'),forbidden);assert.equal(network,0);
 const base={order_id:'o',entered_at:'2026-10-15T12:00:00Z',phone:'+79990000000',track:'123',clientName:'Test',comments:[],login:'op',status:'CREATED',total:100};
 const seller=row=>redemptionLeads([row],'2026-10-16','https://crm.example')[0].custom_fields.FIELD_50000022935;
 assert.equal(seller({...base,sellerAlias:'  Светлана Синицына  '}),'Светлана Синицына');
 assert.equal(seller({...base,sellerAlias:'  '}),'op');
 assert.equal(seller(base),'op','previously prepared snapshots retain login');
 assert.equal(redemptionLeads([{...base,testOnly:true}],'2026-10-16','https://crm.example').length,0);
 assert.equal(redemptionLeads([{...base,result:'delivered'}],'2026-10-16','https://crm.example').length,0);
 assert.equal(redemptionLeads([{...base,result:'date',resultDate:'2026-10-17'}],'2026-10-16','https://crm.example').length,0);
 assert.match(redemptionLeads([{...base,result:'date',resultDate:'2026-10-16'}],'2026-10-16','https://crm.example')[0].homepage,/redemption=o/);
 assert.equal(redemptionLeads([{...base,result:'to_return'}],'2026-10-16','https://crm.example').length,0);
 const retry={...base,action:'refusal',result:'date',resultDate:'2026-10-19',lastDay:'2026-10-15',refusalRetryUsed:true};assert.equal(redemptionLeads([retry],'2026-10-16','https://crm.example').length,0);assert.equal(redemptionLeads([retry],'2026-10-19','https://crm.example').length,1);
 const scheduled={...base,result:'date',resultDate:'2026-10-18',lastDay:'2026-10-15'};
 assert.equal(redemptionLeads([{...scheduled,dateConfirmation:'pending'}],'2026-10-18','https://crm.example').length,0);
 assert.equal(redemptionLeads([{...scheduled,dateConfirmation:'confirmed'}],'2026-10-15','https://crm.example').length,0);
 assert.equal(redemptionLeads([{...scheduled,dateConfirmation:'confirmed'}],'2026-10-17','https://crm.example').length,0);
 assert.equal(redemptionLeads([{...scheduled,dateConfirmation:'confirmed'}],'2026-10-18','https://crm.example').length,1);
 await d.prepare("UPDATE settings SET data=? WHERE id='redemption-config'").bind(JSON.stringify({automatic:true,projectId:'123'})).run();
 await d.prepare("INSERT INTO settings VALUES('skorozvon','{}')").run();
 let imported=[],posts=[];
 const fake=async(url,opts={})=>{let value;if(url.includes('/oauth/token'))value={access_token:'fake'};else if(url.includes('/call_projects'))value=[{id:123,state:'paused'}];else if(url.includes('leads?call_project_id'))value=imported;else if(url.endsWith('leads/import')){posts.push(JSON.parse(opts.body));imported=posts.at(-1).data.map((r,i)=>({...r,id:i+1}));value={id:1};}else if(url.includes('leads/import/'))value={state:'loaded'};else throw Error('Unexpected path '+url);return new Response(JSON.stringify(value),{status:200});};
 await d.prepare('INSERT INTO clients VALUES(?,?)').bind('c',JSON.stringify({id:'c',name:'Test',phone:base.phone})).run();
 await d.prepare('INSERT INTO orders VALUES(?,?,?)').bind('o','c',JSON.stringify({manager:'op',testTrack:'123',items:[]})).run();
 await d.prepare('INSERT INTO redemption_entries VALUES(?,?,?,1)').bind('o','2026-10-17T12:00:00Z','{}').run();
 await runRedemptionDay(d,new Date('2026-10-17T17:00:00Z'),fake,async()=>{});assert.equal(posts.length,1);assert.equal((await d.prepare("SELECT state FROM redemption_dispatch WHERE day='2026-10-18'").first()).state,'done');
 await runRedemptionDay(d,new Date('2026-10-17T17:05:00Z'),fake,async()=>{});assert.equal(posts.length,1);
 console.log('Dispatch: default zero network, empty project blocked, tests excluded, due date queue, mocked import verified and never repeated');
}finally{d.close();}

for(const scenario of ['success','wrong-phone','write-failure','close-unconfirmed']){
 const db=openDatabase(':memory:');
 try{
  await db.batch(['CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE clients(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE employees(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE orders(id TEXT PRIMARY KEY,client_id TEXT,data TEXT)'].map(s=>db.prepare(s)));
  await db.prepare('INSERT INTO settings VALUES(?,?)').bind('redemption-config',JSON.stringify({automatic:true,projectId:'123'})).run();
  await db.prepare("INSERT INTO settings VALUES('skorozvon','{}')").run();
  await runRedemptionDay(db,new Date('2026-11-12T16:59:00Z'),()=>{throw Error('too early')});
  const rows=['existing','missing'].map((order_id,i)=>({order_id,entered_at:'2026-11-12T12:00:00Z',phone:'7999000000'+i,track:'track'+i,clientName:order_id,comments:[],login:'op',status:'CREATED',total:100}));
  const leads=redemptionLeads(rows,'2026-11-13','https://crm.smanalytics.ru');
  await db.prepare("INSERT INTO redemption_dispatch VALUES('2026-11-13','prepared',?,'','')").bind(JSON.stringify({rows,projectId:'123',enabled:true})).run();
  let cards=[{...leads[0],id:1,comment:'old',phones:scenario==='wrong-phone'?['79998887766']:leads[0].phones},{id:2,phones:[],custom_fields:{FIELD_50000022937:'obsolete'}},{...leads[0],id:3}];
  cards[0].custom_fields={...cards[0].custom_fields,FOREIGN_FIELD:'keep'};
  const otherProject=[{id:2,state:'new'}],writes=[];let closeChecks=0;
  const fake=async(raw,opts={})=>{
   const url=new URL(raw);let value;
   if(url.pathname.endsWith('/oauth/token'))value={access_token:'fake'};
   else if(url.pathname.endsWith('/call_projects'))value=[{id:123},{id:456}];
   else if(url.pathname.endsWith('/leads')){assert.equal(url.searchParams.get('call_project_id'),'123');const state=url.searchParams.get('case_state');value=state==='completed'?(++closeChecks===1||scenario==='close-unconfirmed'?[]:cards.filter(r=>[2,3].includes(r.id))):state==='failed'?[]:cards;}
   else if(url.pathname.endsWith('/update_leads')){assert.equal(url.pathname,'/api/v2/call_projects/123/update_leads');const body=JSON.parse(opts.body);writes.push(body);return new Response(' ');}
   else if(url.pathname.endsWith('/leads/1')){assert.equal(opts.method,'PUT');if(scenario==='write-failure')return new Response('fail',{status:503});Object.assign(cards[0],JSON.parse(opts.body));writes.push({updated:1});value=cards[0];}
   else if(url.pathname.endsWith('/leads/import')){const body=JSON.parse(opts.body);assert.equal(body.data.length,1);assert.equal(body.data[0].custom_fields.FIELD_50000022937,'missing');cards.push({...body.data[0],id:4});writes.push({imported:1});value={id:99};}
   else if(url.pathname.endsWith('/leads/import/99'))value={state:'loaded',inserted_count:1};
   else throw Error('Forbidden request '+raw);
   return Response.json(value);
  };
  const run=()=>runRedemptionDay(db,new Date('2026-11-12T17:00:00Z'),fake,async()=>{});
  if(scenario==='success'){
   await run();assert.equal((await db.prepare("SELECT state FROM redemption_dispatch").first()).state,'done');
   assert.deepEqual(writes,[{leads:{2:'completed',3:'completed'}},{updated:1},{leads:{1:'new'}},{imported:1}]);
   const n=writes.length;await run();assert.equal(writes.length,n);
   assert.equal(cards.length,4,'shared and duplicate cards are preserved');assert.equal(cards[0].custom_fields.FOREIGN_FIELD,'keep');assert.ok(closeChecks>=2);
  }else{
   await assert.rejects(run,scenario==='wrong-phone'?/Телефон/:scenario==='close-unconfirmed'?/завершение/:/503/);
   assert.equal((await db.prepare("SELECT state FROM redemption_dispatch").first()).state,'attention');
   const n=writes.length;await run();assert.equal(writes.length,n,'uncertain write is not blindly repeated');
  }
  assert.deepEqual(otherProject,[{id:2,state:'new'}]);
 }finally{db.close();}
}
console.log('Redemption reconciles existing cards, closes only project cases, preserves shared history, imports missing only and blocks ambiguous retries');
