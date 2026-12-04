import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openDatabase} from '../server/sqlite.ts';
import {syncCdekPaidReview} from '../lib/cdek-paid-review.ts';
import {initRedemption,inRedemptionTab} from '../lib/redemption.ts';

const db=openDatabase(':memory:');
const evening=new Date('2026-12-04T18:00:00Z'),time='2026-12-04T12:00:00Z',entities=new Map();
const order=async id=>JSON.parse((await db.prepare('SELECT data FROM orders WHERE id=?').bind(id).first()).data);
const entry=async id=>JSON.parse((await db.prepare('SELECT data FROM redemption_entries WHERE order_id=?').bind(id).first()).data);
async function make(id,code='NOT_DELIVERED',extra={},result='delivered'){
 const uuid=crypto.randomUUID(),number='t-'+id;
 const data={id,clientId:'test',status:'redeemed',delivery:'cdek_courier',shippedAt:time,redeemedAt:time,cdekStatus:{code:'DELIVERED',at:evening.toISOString()},...extra};
 await db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').bind(id,'test',JSON.stringify(data)).run();
 await db.prepare('INSERT INTO settings VALUES(?,?)').bind('cdek-shipment-'+id,JSON.stringify({state:'ready',slot:2,uuid,number})).run();
 await db.prepare('INSERT INTO redemption_entries(order_id,entered_at,data) VALUES(?,?,?)').bind(id,time,JSON.stringify({result,notes:'keep'})).run();
 const remote={entity:{uuid,cdek_number:number,number:id,statuses:[{date_time:time,code},{date_time:evening.toISOString(),code:'DELIVERED',deleted:true}]}};
 entities.set(uuid,remote);return remote;
}
function link(original,valid){
 const uuid=crypto.randomUUID(),number='r-'+original.entity.number;
 original.related_entities=[{type:'return_order',uuid,cdek_number:number}];
 entities.set(uuid,{entity:{uuid,cdek_number:number,is_return:true,statuses:[{code:'CREATED',date_time:time}]},
  related_entities:[{type:'direct_order',uuid:valid?original.entity.uuid:'another',cdek_number:original.entity.cdek_number}]});
}
let calls=0,outage=true;
async function api(input,opts){
 const url=new URL(input);
 if(url.pathname.endsWith('/token'))return Response.json({access_token:opts.body.get('client_id')});
 assert.equal(opts.method,undefined);calls++;
 const data=url.search?Array.from(entities.values()).find(x=>x.entity.cdek_number===url.searchParams.get('cdek_number')):entities.get(url.pathname.split('/').at(-1));
 if(!data||opts.headers.Authorization==='Bearer account1')return Response.json({errors:[{code:'v2_entity_not_found'}]},{status:400});
 if(data.entity.number==='outage'&&outage)return Response.json({},{status:503});
 return Response.json(data);
}
try{
 for(const sql of readFileSync('drizzle/0000_cynical_monster_badoon.sql','utf8').split('--> statement-breakpoint'))await db.prepare(sql).run();
 await initRedemption(db);
 await db.prepare("INSERT INTO clients(id,phone,data) VALUES('test','synthetic','{}')").run();
 for(const k of [1,2])await db.prepare('INSERT INTO settings VALUES(?,?)').bind('cdek-'+k,JSON.stringify({clientId:'account'+k,clientSecret:'test'})).run();
 await make('shipping');await make('manual','TAKEN_BY_COURIER',{},'to_return');
 link(await make('return'),true);link(await make('wrong'),false);
 await make('actual','DELIVERED');await make('outage');await make('unknown','FUTURE');
 await make('money','NOT_DELIVERED',{paymentReceivedAt:time});await make('bonus');
 await db.prepare('INSERT INTO settings VALUES(?,?)').bind('premium-paid-history',JSON.stringify({orders:[{externalId:'bonus'}]})).run();
 await make('bank');await db.prepare('INSERT INTO settings VALUES(?,?)').bind('cdek-bank-registry:test',JSON.stringify({rows:[{tracking:'t-bank',basis:'ORDER',transferred:100,collected:100}]})).run();
 const imported=await make('legacy','NOT_DELIVERED',{legacyLv:{trial:false,track:'t-legacy',orderId:'old'}});
 imported.entity.number='merchant-old';imported.entity.packages=[{items:[{payment:{value:100}}]}];
 await db.prepare("DELETE FROM settings WHERE id='cdek-shipment-legacy'").run();link(imported,true);
 await syncCdekPaidReview(db,api,new Date(evening-1));assert.equal(calls,0);
 const result=await syncCdekPaidReview(db,api,evening);
 assert.deepEqual(result.counts,{delivered:1,protected:1,returned:2,shipping:2});
 assert.equal(result.errors,3);
 for(const id of ['unknown','outage','actual','wrong','money','bonus','bank'])assert.equal((await order(id)).status,'redeemed',id);
 assert.equal((await order('shipping')).status,'shipping');assert.equal((await order('shipping')).redeemedAt,undefined);
 const active=await entry('shipping');assert.equal(active.notes,'keep');assert.equal(active.result,'');assert.ok(inRedemptionTab({...active,entered_at:time},'work','2026-12-05'));
 assert.equal((await entry('manual')).result,'to_return');
 assert.equal((await entry('return')).returnWaybill,'r-return');assert.equal((await order('return')).warehouseReturnedAt,undefined);
 assert.equal((await order('legacy')).cdekReturn.number,'r-merchant-old');assert.equal((await order('legacy')).legacyLv.cdekOrderNumber,'merchant-old');
 const saved=await db.prepare("SELECT data FROM settings WHERE id='cdek-shipment-legacy'").first();assert.equal(JSON.parse(saved.data).slot,2);
 const firstCalls=calls;await syncCdekPaidReview(db,api,evening);assert.equal(calls,firstCalls);
 outage=false;await syncCdekPaidReview(db,api,new Date('2026-12-05T00:01:00Z'));assert.equal((await order('outage')).status,'shipping');
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM events').first()).n,5);
 await make('new');await syncCdekPaidReview(db,api,new Date('2026-12-05T17:59:59Z'));assert.equal((await order('new')).status,'redeemed');
 await syncCdekPaidReview(db,api,new Date('2026-12-05T18:00:00Z'));assert.equal((await order('new')).status,'shipping');
 console.log('Nightly CDEK review, verified returns, finance guards, redemption, retries and next-day restart passed.');
}finally{db.close();}
