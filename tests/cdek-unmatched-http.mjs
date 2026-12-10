import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {authSchema} from '../lib/auth-schema.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
const dir=mkdtempSync(join(tmpdir(),'cdek-unmatched-http-')),path=join(dir,'db.sqlite'),d=new DatabaseSync(path),base='http://127.0.0.1:3139',origin='https://crm.test',password='synthetic-registry-only';let server,logs='';
try{
 d.exec(readFileSync(new URL('../drizzle/0000_cynical_monster_badoon.sql',import.meta.url),'utf8'));for(const sql of authSchema)d.exec(sql);
 const hash=await hashPassword(password);
 for(const [id,role] of [['a','admin'],['o','operator'],['h','department_head'],['l','logistic']]){d.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(id,JSON.stringify({id,login:id,name:id,role,department:'5'}));d.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(id,hash);}
 server=spawn(process.execPath,[resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_DATABASE_PATH:path,CRM_ORIGIN:origin,HOSTNAME:'127.0.0.1',PORT:'3139'},stdio:['ignore','pipe','pipe']});server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);for(let i=0;i<200;i++){try{await fetch(base+'/login');break;}catch{await new Promise(r=>setTimeout(r,100));}}
 const cookies={};for(const login of ['a','o','h','l']){const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({login,password})});assert.equal(r.status,200,await r.clone().text());cookies[login]=r.headers.get('set-cookie').split(';')[0];}
 const url=base+'/api/cdek/unmatched-remittances',get=(who,q='')=>fetch(url+q,{headers:{cookie:cookies[who]}});
 assert.equal((await fetch(url)).status,401);for(const who of ['o','h','l'])assert.equal((await get(who)).status,403);
 const empty=await get('a');assert.equal(empty.status,200,await empty.clone().text());assert.deepEqual(await empty.json(),{total:0,rows:[]});
 for(let i=0;i<51;i++){const receipt={slot:1,registry:'r'+i,tracking:'t'+i,paymentDate:'2026-11-10',amountCents:9000,collectedCents:10000};d.prepare('INSERT INTO cdek_unmatched_remittances VALUES(?,?,?,?,?)').run(JSON.stringify(receipt),1,receipt.tracking,receipt.paymentDate,new Date().toISOString());}

 for(const date of ['2026-02-16','2026-09-30','2026-10-01']){const receipt={slot:1,registry:date,tracking:date,paymentDate:date,amountCents:9000,collectedCents:10000};d.prepare('INSERT INTO cdek_unmatched_remittances VALUES(?,?,?,?,?)').run(JSON.stringify(receipt),1,date,date,new Date().toISOString());}
 assert.equal(d.prepare('SELECT COUNT(*) n FROM cdek_unmatched_remittances').get().n,54);
 let result=await (await get('a')).json();assert.equal(result.total,52);assert.equal(result.rows.length,50);assert.equal((await (await get('a','?page=1')).json()).rows.length,2);
 assert.ok(result.rows.every(r=>r.paymentDate>='2026-10-01'));assert.equal((await (await get('a','?page=1')).json()).rows.at(-1).paymentDate,'2026-10-01');

 const reviewedReceipt=JSON.stringify(result.rows[0]);
 d.prepare('INSERT INTO settings(id,data) VALUES(?,?)').run('cdek-unmatched-reviewed-paid',JSON.stringify([{receipt:reviewedReceipt,externalId:'synthetic-paid',period:'2026-11-1'}]));
 const reviewed=await (await get('a')).json();assert.equal(reviewed.total,51);assert.ok(!reviewed.rows.some(r=>JSON.stringify(r)===reviewedReceipt));
 assert.equal(d.prepare('SELECT COUNT(*) n FROM cdek_unmatched_remittances').get().n,54);

 const exportRows={}, orders=[
  ['301','10100000001'],['302','10100000002'],['303','10100000003'],
  ['304','10100000004'],['305','10100000004'],['306','10100000005'],['307','10100000006']
 ];
 for(const [id,tracking] of orders)exportRows[id]={statusGroup:'paid',total:100,cdekTrack:tracking};
 Object.assign(exportRows['302'],{cdekTrack:'',additional16:'СДЭК 2д\n10100000002'});
 writeFileSync(join(dir,'orders-40-0.json'),JSON.stringify(exportRows));
 execFileSync('python3',['scripts/index-cdek-archive-waybills.py',dir,path,'--apply']);
 const put=(key,value)=>d.prepare('INSERT OR REPLACE INTO settings(id,data) VALUES(?,?)').run(key,JSON.stringify(value));
 put('premium-paid-history',{orders:[{externalId:'301'},{externalId:'304'},{externalId:'306'}]});
 const periods={old:{status:'paid',orders:[{externalId:'302'}],excludedOrders:[{externalId:'307'}]},next:{status:'open',orders:[{externalId:'303'}]}};
 put('premium-ledger',{periods});
 const addReceipt=(tracking,registry,collectedCents=10000)=>{
  const receipt={slot:3,registry,tracking,paymentDate:'2026-12-01',amountCents:9000,collectedCents};
  d.prepare('INSERT INTO cdek_unmatched_remittances VALUES(?,?,?,?,?)').run(JSON.stringify(receipt),3,tracking,receipt.paymentDate,new Date().toISOString());
 };
 for(const tracking of new Set(orders.map(([,track])=>track)))addReceipt(tracking,'new',tracking==='10100000005'?9900:10000);
 addReceipt('10100000001','another');
 const current=await (await get('a')).json();
 assert.equal(current.total,55);
 assert.deepEqual(current.rows.filter(r=>r.registry==='new').map(r=>r.tracking).sort(),['10100000003','10100000004','10100000005','10100000006']);
 assert.ok(!current.rows.some(r=>r.registry==='another'));
 periods.next.status='paid';put('premium-ledger',{periods});
 assert.equal((await (await get('a')).json()).total,54);
 assert.equal(d.prepare('SELECT COUNT(*) n FROM cdek_unmatched_remittances').get().n,61);
 const manual={slot:3,registry:'previous',tracking:'manual-track',paymentDate:'2026-11-10',amountCents:8500,collectedCents:10000};
 put('cdek-unmatched-reviewed-paid',[{receipt:reviewedReceipt},{receipt:JSON.stringify(manual),externalId:'301'}]);
 addReceipt('manual-track','later');addReceipt('manual-track','amount-differs',11000);
 const afterReview=await (await get('a')).json();
 assert.equal(afterReview.total,55);
 assert.deepEqual(afterReview.rows.filter(r=>r.tracking==='manual-track').map(r=>r.registry),['amount-differs']);
 // A uniquely linked waybill may have a different original price from the actual buyout.
 periods.old.orders.push({externalId:'306',amount:99});
 put('premium-ledger',{periods});
 addReceipt('10100000005','different-buyout',9800);
 addReceipt('unlinked-waybill','same-buyout',9900);
 const statementMatch=await (await get('a')).json();
 assert.ok(!statementMatch.rows.some(r=>r.tracking==='10100000005'&&r.collectedCents===9900));
 assert.ok(statementMatch.rows.some(r=>r.registry==='different-buyout'));
 assert.ok(statementMatch.rows.some(r=>r.registry==='same-buyout'));
 assert.equal(statementMatch.total,afterReview.total+1);
 for(const page of ['-1','NaN','1.5','100001'])assert.equal((await get('a','?page='+page)).status,400);
 assert.equal((await get('h','?actorId=a')).status,403);
 assert.equal((await fetch(url,{method:'POST',headers:{cookie:cookies.a,Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,405);
 console.log('Unmatched receipts API: admin-only, pagination, validation and read-only access passed');
}catch(error){console.error(logs);throw error;}finally{if(server&&server.exitCode===null){server.kill();await once(server,'exit');}d.close();rmSync(dir,{recursive:true,force:true});}
