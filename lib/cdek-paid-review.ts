import type {ActivityDb as Db} from './activity-store.ts';
import {accountRowsWhere} from './cdek-accounts.ts';
import {cdekToken} from './cdek.ts';
import {cdekStatuses} from './cdek-statuses.ts';
import {verifiedReturn} from './cdek-return-verification.ts';
import {initCdekUnmatched} from './cdek-unmatched.ts';
import {cashSchema} from './cash.ts';
import {orderDatesForTransition, type Order} from './crm.ts';
import {orderKey} from './premium-ledger.ts';
import {initRedemption} from './redemption.ts';

const key='cdek-paid-nightly-review';
const paidScope=`json_extract(o.data,'$.status')='redeemed'
 AND json_extract(o.data,'$.delivery') IN ('cdek_pickup','cdek_courier')
 AND NOT COALESCE(json_extract(o.data,'$.testOnly'),0)
 AND NOT COALESCE(json_extract(o.data,'$.legacyLv.trial'),0)
 AND NOT COALESCE(json_extract(o.data,'$.legacyLv.paymentPendingReview'),0)
 AND COALESCE(json_extract(o.data,'$.legacyLv.status'),'')<>'Выплачен'
 AND COALESCE(json_array_length(o.data,'$.cdekRemittances'),0)=0
 AND COALESCE(json_extract(o.data,'$.warehouseReturnedAt'),'')=''
 AND COALESCE(json_extract(o.data,'$.paymentReceivedAt'),'')=''
 AND json_extract(o.data,'$.priorPremiumPaid') IS NULL AND json_extract(o.data,'$.importedPayment') IS NULL
 AND json_extract(o.data,'$.paymentReceipt') IS NULL AND json_extract(o.data,'$.premiumStage') IS NULL
 AND json_extract(o.data,'$.cdekReturn') IS NULL`;

// Evaluate these again inside the transaction. A receipt or payroll can arrive during the carrier request.
const noFinance=`NOT EXISTS(SELECT 1 FROM cash_operations WHERE order_id=o.id AND kind='receipt')
 AND NOT EXISTS(SELECT 1 FROM cdek_unmatched_remittances WHERE tracking=?)
 AND NOT EXISTS(SELECT 1 FROM settings b,json_each(b.data,'$.rows') r WHERE b.id GLOB 'cdek-bank-registry:*'
   AND r.value->>'$.tracking'=? AND r.value->>'$.basis'='ORDER' AND r.value->>'$.transferred'>0 AND r.value->>'$.collected'>0)
 AND NOT EXISTS(SELECT 1 FROM settings b,json_each(b.data,'$.orders') r WHERE b.id='premium-paid-history'
   AND (CAST(r.value->>'$.externalId' AS TEXT)=? OR r.value->>'$.id'=o.id))
 AND NOT EXISTS(SELECT 1 FROM settings b,json_each(b.data,'$.periods') p,json_each(p.value,'$.orders') r
   WHERE b.id='premium-ledger' AND (CAST(r.value->>'$.externalId' AS TEXT)=? OR r.value->>'$.id'=o.id))`;

function latest(entity:any){
 const events=entity?.statuses;
 if(!Array.isArray(events))return;
 const live=events.filter(s=>!s.deleted);
 if(live.some(s=>!s.code||!Number.isFinite(Date.parse(s.date_time))))return;
 live.sort((a,b)=>Date.parse(b.date_time)-Date.parse(a.date_time));
 if(live.some(s=>Date.parse(s.date_time)===Date.parse(live[0].date_time)&&s.code!==live[0].code))return;
 return live[0] as {code:string;date_time:string}|undefined;
}

const transport=new Set<string>(cdekStatuses.map(s=>s.code).filter(code=>
 !['ACCEPTED','CREATED','INVALID','REMOVED','DELIVERED','POSTOMAT_RECEIVED'].includes(code)));

type Account={slot:number;name:string;clientId:string;clientSecret:string};
function carrierReader(request:typeof fetch){
 const tokens=new Map<number,Promise<string>>();
 return async(a:Account,path:string)=>{
  if(!tokens.has(a.slot))tokens.set(a.slot,cdekToken(a.clientId,a.clientSecret,request));
  const r=await request('https://api.cdek.ru/v2/orders'+path,{headers:{Authorization:'Bearer '+await tokens.get(a.slot)},signal:AbortSignal.timeout(15000)});
  if(r.status===404)return null;
  if(!r.ok&&r.status!==400)throw Error('HTTP '+r.status);
  const data:any=await r.json();
  const errors=[...(data.errors||[]),...(data.requests||[]).flatMap((x:any)=>x.errors||[])];
  if(!data.entity&&errors.length&&errors.every(e=>['v2_entity_not_found','v2_order_not_found'].includes(e.code)))return null;
  if(!r.ok)throw Error('HTTP '+r.status);
  if(!data.entity||errors.length||data.requests?.some((x:any)=>x.type==='DELETE'&&['ACCEPTED','PROCESSING','SUCCESSFUL'].includes(x.state)))throw Error('СДЭК не подтвердил действующее отправление');
  return data;
 };
}

async function review(d:Db,id:string,accounts:Account[],get:ReturnType<typeof carrierReader>,at:string){
 const row=await d.prepare(`SELECT o.data,o.version,s.data shipment FROM orders o LEFT JOIN settings s ON s.id='cdek-shipment-'||o.id WHERE o.id=? AND ${paidScope}`).bind(id).first();
 if(!row)return 'skipped';
 const order=JSON.parse(row.data) as Order,shipment=JSON.parse(row.shipment||'null');
 const track=String(shipment?.number||order.cdekTrackingNumber||order.legacyLv?.track||'').trim();
 if(!track||shipment&&(!shipment.uuid||shipment.state!=='ready'))throw Error('Нет подтверждённой исходной накладной');
 const matches=shipment?accounts.filter(a=>a.slot===shipment.slot):accounts;
 let original:any,account:Account|undefined;
 for(const a of matches){
  let data;
  try{data=await get(a,shipment?'/'+encodeURIComponent(shipment.uuid):'?cdek_number='+encodeURIComponent(track));}
  catch(error){if(!shipment&&a!==matches.at(-1))continue;throw error;}
  if(!data)continue;
  original=data;account=a;break;
 }
 const e=original?.entity;
 if(!account||!e?.uuid||!e.number||String(e.cdek_number)!==track||e.is_return||e.is_reverse||e.is_client_return
  ||shipment&&shipment.uuid!==e.uuid||(!order.legacyLv||order.legacyLv.cdekOrderNumber)&&e.number!==(order.legacyLv?.cdekOrderNumber||id))
  throw Error('СДЭК не подтвердил исходную накладную');
 const last=latest(e);
 if(!last)throw Error('Неизвестен текущий статус');
 if(original.related_entities!=null&&!Array.isArray(original.related_entities))throw Error('Неизвестны связанные накладные');
 const links=(original.related_entities||[]).filter((r:any)=>r.type==='return_order');
 if(links.length>1)throw Error('Несколько возвратных накладных');
 let returned:Order['cdekReturn'];
 if(links.length){
  const link=links[0];
  if(!link.uuid||!link.cdek_number)throw Error('Неполная связь возврата');
  const number=String(link.cdek_number),answer=await get(account,'/'+encodeURIComponent(link.uuid));
  if(!answer||verifiedReturn(original,answer,e.uuid,track,number)!==link.uuid)throw Error('Связь возврата не подтверждена');
  const state=latest(answer.entity)?.code;
  if(!state||!['ACCEPTED','CREATED','DELIVERED',...transport].includes(state)||state==='NOT_DELIVERED')throw Error('Не подтверждён действующий возврат');
  returned={number,uuid:link.uuid,originalUuid:e.uuid,verifiedAt:at};
 }else if(['DELIVERED','POSTOMAT_RECEIVED'].includes(last.code))return 'delivered';
 else if(!transport.has(last.code))throw Error('Требуется проверка статуса '+last.code);

 const financial=[track,track,orderKey(order),orderKey(order)];
 if(!await d.prepare(`SELECT 1 FROM orders o WHERE o.id=? AND ${noFinance}`).bind(id,...financial).first())return 'protected';
 const status=returned?'returned':'shipping',mutation=crypto.randomUUID();
 const config=await d.prepare("SELECT json_extract(data,'$.revision') revision FROM settings WHERE id='cdek-status-mapping'").first();
 const next={...order,...orderDatesForTransition(order,status,at),status,redeemedAt:undefined,cdekReturn:returned,
  cdekStatus:{at:new Date(last.date_time).toISOString(),code:last.code,revision:config?.revision||''},
  contact:'none',due:'',updatedAt:at,_mutation:mutation,...(!shipment&&order.legacyLv?{legacyLv:{...order.legacyLv,cdekOrderNumber:e.number}}:{})};
 const gate="EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)";
 const shipmentKey='cdek-shipment-'+id;
 const trackSql="COALESCE(NULLIF(s.data->>'$.number',''),NULLIF(other.data->>'$.cdekTrackingNumber',''),other.data->>'$.legacyLv.track')";
 const ops=[d.prepare(`UPDATE orders AS o SET data=?,version=version+1 WHERE id=? AND version=? AND data=?
  AND (SELECT data FROM settings WHERE id=?) IS ? AND ${noFinance}
  AND NOT EXISTS(SELECT 1 FROM orders other LEFT JOIN settings s ON s.id='cdek-shipment-'||other.id
    WHERE other.id<>o.id AND other.data->>'$.delivery' IN ('cdek_pickup','cdek_courier') AND ${trackSql}=?)`)
  .bind(JSON.stringify(next),id,row.version,row.data,shipmentKey,row.shipment,...financial,track)];
 if(!shipment){
  const charges=(e.packages||[]).flatMap((p:any)=>(p.items||[]).map((item:any)=>item.payment?.value));
  if(!charges.length||charges.some((v:unknown)=>typeof v!=='number'||!Number.isFinite(v)))throw Error('Не подтверждена форма оплаты накладной');
  const form={shipmentPoint:e.shipment_point||'',deliveryPoint:e.delivery_point||'',senderAddress:e.from_location?.address||'',payment:charges.some((v:number)=>v>0)?'cod':'prepaid',deliveryCost:e.delivery_recipient_cost?.value||0};
  const record={slot:account.slot,account:account.name,attempt:mutation,uuid:e.uuid,number:track,state:'ready',createdAt:order.cdekTransferredAt||order.shippedAt||order.createdAt,checkedAt:at,form};
  ops.push(d.prepare('INSERT INTO settings(id,data) SELECT ?,? WHERE '+gate).bind(shipmentKey,JSON.stringify(record),id,mutation));
 }
 const actor='Вечерняя сверка СДЭК';
 const entryPatch=returned?{result:'returned',returnWaybill:returned.number,returnConfirmedAt:at,returnVerifiedAt:at,returnVerifiedBy:actor,returnCheck:{state:'verified',at}}:
  {result:'',resultDate:'',action:'work',author:actor,authorId:'system',pendingEnrollment:false};
 ops.push(d.prepare(`UPDATE redemption_entries SET data=json_patch(data,?),version=version+1 WHERE order_id=? ${returned?'':"AND json_extract(data,'$.result')='delivered'"} AND ${gate}`)
  .bind(JSON.stringify({...entryPatch,dateConfirmation:null,updatedAt:at,changedBy:actor,changeKind:'cdek_paid_review'}),id,id,mutation));
 const text='Сверка по исходной накладной '+track+' ('+last.code+'). Оплачен → '+(returned?'Возврат. Подтверждена возвратная накладная '+returned.number:'Отправлен. Возвратной накладной нет.')+(order.redeemedAt?' Прежняя дата выкупа '+order.redeemedAt+'.':'');
 const event={id:mutation,orderId:id,clientId:order.clientId,actor,at,text};
 ops.push(d.prepare('INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE '+gate).bind(mutation,order.clientId,id,at,JSON.stringify(event),id,mutation));
 const result=await d.batch(ops);
 if(!result[0].meta.changes)throw Error('Изменились данные или трек неоднозначен');
 return status;
}

type Job={day:string;pending:{id:string;after?:number}[];counts:Record<string,number>;errors:Record<string,string>};
export async function syncCdekPaidReview(d:Db,request:typeof fetch=fetch,now=new Date()){
 // 18:00 UTC is 21:00 Moscow. An interrupted evening scan resumes after midnight.
 const day=new Date(now.getTime()-18*3600000).toISOString().slice(0,10);
 const saved=await d.prepare('SELECT data FROM settings WHERE id=?').bind(key).first();
 let job:Job=saved&&JSON.parse(saved.data);
 if(!job&&now.getUTCHours()<18)return;
 if(job?.day!==day){
  const rows=await d.prepare(`WITH payroll(external_id) AS (
    SELECT CAST(r.value->>'$.externalId' AS TEXT) FROM settings b,json_each(b.data,'$.orders') r WHERE b.id='premium-paid-history'
    UNION SELECT CAST(r.value->>'$.externalId' AS TEXT) FROM settings b,json_each(b.data,'$.periods') p,json_each(p.value,'$.orders') r WHERE b.id='premium-ledger')
   SELECT o.id FROM orders o WHERE ${paidScope} AND COALESCE(o.data->>'$.legacyLv.orderId',CASE WHEN o.id LIKE 'LV-%' THEN substr(o.id,4) ELSE o.id END)
   NOT IN (SELECT external_id FROM payroll WHERE external_id IS NOT NULL) ORDER BY o.id`).all();
  job={day,pending:rows.results.map((r:{id:string})=>({id:r.id})),counts:{},errors:{}};
  const persisted=saved?await d.prepare('UPDATE settings SET data=? WHERE id=? AND data=?').bind(JSON.stringify(job),key,saved.data).run()
   :await d.prepare('INSERT OR IGNORE INTO settings VALUES(?,?)').bind(key,JSON.stringify(job)).run();
  if(!persisted.meta.changes)return;
 }
 const before=JSON.stringify(job),batch=job.pending.filter(r=>(r.after||0)<=now.getTime()).slice(0,24);
 if(!batch.length)return;
 await initRedemption(d);await initCdekUnmatched(d);await d.prepare(cashSchema[0]).run();
 const rows=await d.prepare('SELECT id,data FROM settings WHERE '+accountRowsWhere+' ORDER BY id').all();
 const accounts:Account[]=rows.results.map((r:{id:string;data:string})=>({...JSON.parse(r.data),slot:Number(r.id.slice(5))})).filter((a:Account)=>a.clientId&&a.clientSecret);
 const get=carrierReader(request);
 let cursor=0;
 async function worker(){
  while(cursor<batch.length){
   const item=batch[cursor++];
   try{
    const outcome=await review(d,item.id,accounts,get,now.toISOString());
    job.counts[outcome]=(job.counts[outcome]||0)+1;
    job.pending=job.pending.filter(r=>r.id!==item.id);
    delete job.errors[item.id];
   }catch(error){
    item.after=now.getTime()+30*60000;
    job.errors[item.id]=error instanceof Error?error.message:'Ошибка сверки';
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(3,batch.length)},worker));
 await d.prepare('UPDATE settings SET data=? WHERE id=? AND data=?').bind(JSON.stringify(job),key,before).run();
 return {day,remaining:job.pending.length,counts:job.counts,errors:Object.keys(job.errors).length};
}
