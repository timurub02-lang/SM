import {accountRowsWhere} from './cdek-accounts.ts';
import {withOrderChanges} from './order-change-history.ts';
import {initCdekUnmatched,saveCdekUnmatched,resolveCdekUnmatched} from './cdek-unmatched.ts';
import {initCdekHistoryRecovery,recoverCdekHistory} from './cdek-history-recovery.ts';
import {registryDay as day,registryResponse as responseSchema,bankRegistries,saveBankRegistries} from './cdek-bank-registry.ts';
import {cdekToken} from './cdek.ts';
import {sameRemittance,hasRemittanceConflict,type CdekRemittance} from './cdek-remittance.ts';
import type {Order} from './crm.ts';
import type {ActivityDb as Db} from './activity-store.ts';
export function registryPayments(data:unknown,slot:number):CdekRemittance[]{
 const parsed=responseSchema.parse(data);
 if(parsed.errors?.length)throw Error('СДЭК не подтвердил получение реестров');
 const result:CdekRemittance[]=[];
 for(const r of parsed.registries||[])for(const o of r.orders){
  // Delivery charges, service refunds and zero rows do not prove receipt of COD proceeds.
  if(o.transfer_sum<=0||o.payment_sum<=0||o.basis_type&&o.basis_type!=='ORDER')continue;
  if(!r.payment_date)throw Error('В положительном реестре отсутствует дата перечисления');
  const receipt={slot,registry:r.registry_number,tracking:o.cdek_number,paymentDate:r.payment_date,amountCents:Math.round(o.transfer_sum*100),collectedCents:Math.round(o.payment_sum*100)};
  if(!result.some(x=>sameRemittance(x,receipt)))result.push(receipt);
 }
 return result;
}
export async function applyCdekRegistries(d:Db,slot:number,data:unknown,at=new Date().toISOString(),dryRun=false,allowedIds?:Set<string>){
 if(!Number.isFinite(Date.parse(at)))throw Error('Некорректное время получения реестра');
 const payments=registryPayments(data,slot);
 const bankRows=allowedIds?[]:bankRegistries(data,slot,at);
 if(!dryRun&&!allowedIds)await saveBankRegistries(d,bankRows);
 await initCdekHistoryRecovery(d);
 await initCdekUnmatched(d);
 const rows=(await d.prepare(`SELECT o.id,o.data,o.version,s.data shipment FROM orders o LEFT JOIN settings s ON s.id='cdek-shipment-'||o.id WHERE (json_extract(o.data,'$.delivery') IN ('cdek_pickup','cdek_courier') OR (json_extract(o.data,'$.delivery') IS NULL AND json_extract(o.data,'$.cdekHistoryRecovery') IS NOT NULL))`).all()).results;
 const ledgerRow:{data:string}|null=await d.prepare("SELECT data FROM settings WHERE id='premium-ledger'").first();
 const historyRow:{data:string}|null=await d.prepare("SELECT data FROM settings WHERE id='premium-paid-history'").first();
 const ledger=ledgerRow?JSON.parse(ledgerRow.data) as import('./premium-ledger.ts').PremiumLedger:null;
 const history=historyRow?JSON.parse(historyRow.data) as import('./premium-paid-history.ts').PaidHistory:null;
 const paidIds=new Set(Object.values(ledger?.periods||{}).filter(p=>p.status==='paid').flatMap(p=>(p.orders||[]).map(o=>o.externalId)));
 const historicalPaidIds=new Set((history?.orders||[]).map(o=>o.externalId));
 const byTracking=new Map<string,{id:string;data:string;version:number;shipment:string|null;order:Order;slot?:number}[]>();
 for(const row of rows){
  const order=JSON.parse(row.data) as Order,shipment=row.shipment?JSON.parse(row.shipment):null;
  const tracking=String(shipment?.number||order.cdekTrackingNumber||order.legacyLv?.track||'').trim();
  if(!tracking)continue;
  const list=byTracking.get(tracking)||[];list.push({...row,order,slot:shipment?.slot||order.cdekTariff?.slot});byTracking.set(tracking,list);
 }
 const result={recovered:0,archived:0,added:0,conflicts:0,unchanged:0,unmatched:0,ambiguous:0,races:0,orderIds:[] as string[]};
 // Group all positive evidence before writing: two positives in the same answer are never silently collapsed.
 const grouped=new Map<string,CdekRemittance[]>();
 for(const receipt of payments){const list=grouped.get(receipt.tracking)||[];list.push(receipt);grouped.set(receipt.tracking,list);}
 for(const [tracking,receipts] of grouped){
  const candidates=byTracking.get(tracking)||[];
  if(candidates.length>1){result.ambiguous++;continue;}
  if(!candidates.length&&!allowedIds){
   const recovery=await recoverCdekHistory(d,tracking,receipts.map(r=>({...r,receivedAt:at})),at,dryRun);
   if(recovery.status==='created'){if(!dryRun)await resolveCdekUnmatched(d,receipts);result.recovered++;result.orderIds.push(recovery.id);if(recovery.conflict)result.conflicts++;else result.added++;continue;}
   if(recovery.status==='archived'){if(!dryRun)await resolveCdekUnmatched(d,receipts);result.archived++;continue;}
   if(recovery.status==='ambiguous'){result.ambiguous++;continue;}
   if(recovery.status==='race'){result.races++;continue;}
   if(!dryRun)await saveCdekUnmatched(d,receipts,at);
  }
  const row=candidates[0];
  if(!row||row.slot&&row.slot!==slot||row.order.status!=='redeemed'||row.order.testOnly||allowedIds&&!allowedIds.has(row.id)){result.unmatched++;continue;}
  const externalId=row.order.legacyLv?.orderId||row.id.replace(/^LV-/,'');
  const premiumPaid=paidIds.has(externalId)||!row.order.importedPayment&&historicalPaidIds.has(externalId);
  const previous:CdekRemittance[]=row.order.cdekRemittances||[];
  const next=[...previous];for(const receipt of receipts)if(!next.some(x=>sameRemittance(x,receipt)))next.push({...receipt,receivedAt:at,...(receipt.paymentDate>='2026-11-16'&&premiumPaid?{afterPremiumPaid:true as const}:{})});
  if(next.length===previous.length){if(!dryRun)await resolveCdekUnmatched(d,receipts);result.unchanged++;continue;}
  const conflict=hasRemittanceConflict({cdekRemittances:next});
  const mutation=crypto.randomUUID(),text=conflict?'СДЭК: несколько положительных перечислений по заказу — требуется проверка администратора':`СДЭК: деньги получены, реестр №${next[0].registry}, дата перечисления ${next[0].paymentDate}${next.length>1?' · дубль сохранён без повторного начисления':''}`;
  if(!dryRun){
   const updated={...row.order,cdekRemittances:next,updatedAt:at,_mutation:mutation};
   const event={id:mutation,orderId:row.id,clientId:row.order.clientId,at,actor:'СДЭК',text:withOrderChanges(text,row.order,updated)};
   const batch=await d.batch([
    d.prepare(`UPDATE orders SET data=json_set(data,'$.cdekRemittances',json(?),'$.updatedAt',?,'$._mutation',?),version=version+1 WHERE id=? AND version=? AND data=? AND COALESCE((SELECT data FROM settings WHERE id=?),'')=?`).bind(JSON.stringify(updated.cdekRemittances),at,mutation,row.id,row.version,row.data,'cdek-shipment-'+row.id,row.shipment||''),
    d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(mutation,row.order.clientId,row.id,at,JSON.stringify(event),row.id,mutation)
   ]);
   if(!batch[0].meta.changes){result.races++;continue;}
  }
  if(!dryRun)await resolveCdekUnmatched(d,receipts);
  result.orderIds.push(row.id);if(conflict)result.conflicts++;else result.added++;
 }
 return result;
}
const datePlus=(s:string,n:number)=>new Date(Date.parse(s)+n*86400000).toISOString().slice(0,10);
export async function syncCdekRemittances(d:Db,request:typeof fetch=fetch,now=Date.now(),requestedDates?:string[]){
 // Keep manual requests below the public proxy's 120-second limit, including retries.
 const deadline=requestedDates?AbortSignal.timeout(110000):undefined;
 const read:typeof fetch=deadline?(url,options)=>request(url,{...options,signal:AbortSignal.any([deadline,...(options?.signal?[options.signal]:[])])}):request;
 const started=performance.now();
 const today=new Date(now+3*3600000).toISOString().slice(0,10),at=new Date(now).toISOString();
 const accounts=(await d.prepare(`SELECT id,data FROM settings WHERE ${accountRowsWhere}`).all()).results;
 const totals={checked:0,added:0,conflicts:0,failed:0,errors:[] as {slot:number;name:string;message:string}[]};
 // Recheck the recent eight days hourly: CDEK can publish a registry after its payment date.
 // plus one rotating historical day so late documents and newly imported orders are picked up.
 await Promise.all(accounts.map(async(a:{id:string;data:string})=>{
  const slot=Number(a.id.slice(5)),key='cdek-registry-sync-'+slot,keys=JSON.parse(a.data);
  const fail=(message:string)=>{totals.failed++;totals.errors.push({slot,name:keys.name||'Аккаунт '+slot,message});};
  const previous=await d.prepare('SELECT data FROM settings WHERE id=?').bind(key).first();
  const state=previous?JSON.parse(previous.data):{};
  if(Date.parse(state.retryAt||'')>now){if(requestedDates)fail('Пауза после ошибки СДЭК. Повтор после '+new Date(state.retryAt).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК');return;}
  const oldest=await d.prepare(`SELECT MIN(substr(json_extract(data,'$.redeemedAt'),1,10)) day FROM orders WHERE json_extract(data,'$.delivery') IN ('cdek_pickup','cdek_courier') AND json_extract(data,'$.status')='redeemed' AND COALESCE(json_extract(data,'$.testOnly'),0)<>1`).first();
  const start=day.safeParse(oldest?.day).success&&oldest.day<=today?oldest.day:today;
  const cursor=day.safeParse(state.nextDay).success&&state.nextDay>=start&&state.nextDay<=today?state.nextDay:start;
  const recentFresh=now-Date.parse(state.recentCheckedAt||'')<3600000&&new Date(Date.parse(state.recentCheckedAt)+3*3600000).toISOString().slice(0,10)===today;
  const recent=Array.from({length:8},(_,i)=>datePlus(today,-i));
  const dates=requestedDates??[...new Set([...(recentFresh?[]:recent),...(recentFresh&&recent.includes(cursor)?[]:[cursor])])];
  if(!dates.length)return;
  let retryAt=now+5*60000;
  try{
   const token=await cdekToken(keys.clientId,keys.clientSecret,read,60000);
   for(const date of dates){
    let data:unknown;
    // Retry only the read, before validation or any financial writes.
    for(let attempt=0;;attempt++){
     let response:Response;
     try{
      response=await read('https://api.cdek.ru/v2/registries?date='+date,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(60000)});
      if(response.ok){data=await response.json();break;}
     }catch(e){
      if(attempt||!(e instanceof TypeError||e instanceof Error&&e.name==='TimeoutError'))throw e;
      await new Promise(r=>setTimeout(r,500));continue;
     }
     if(response.status===429){const header=response.headers.get('Retry-After'),advised=header===null?NaN:/^\d+$/.test(header)?now+Number(header)*1000:Date.parse(header);if(Number.isFinite(advised))retryAt=Math.max(retryAt,advised);}
     await response.body?.cancel();
     if(!attempt&&[502,503,504].includes(response.status)){await new Promise(r=>setTimeout(r,500));continue;}
     throw Error(`СДЭК: реестры недоступны (${response.status})`);
    }
    const result=await applyCdekRegistries(d,slot,data,new Date(now+Math.floor(performance.now()-started)).toISOString());
    totals.checked++;totals.added+=result.added;totals.conflicts+=result.conflicts;
    if(result.races)throw Error('Заказы изменились во время сверки, будет повтор');
    if(date===today)state.todayCheckedAt=at;
    if(date===cursor)state.nextDay=date>=today?start:datePlus(date,1);
   }
   if(!requestedDates&&!recentFresh)state.recentCheckedAt=at;
   state.error=undefined;state.retryAt=undefined;
  }catch(e){fail(deadline?.aborted?'СДЭК не завершил проверку за 110 секунд с учётом повторной попытки':e instanceof Error&&e.name==='TimeoutError'?'СДЭК не ответил за 60 секунд':e instanceof TypeError?'Не удалось соединиться с СДЭК':e instanceof Error&&/^СДЭК (отклонил|временно|не выдал)|^СДЭК: реестры недоступны/.test(e.message)?e.message:'Не удалось обработать реестры; требуется повторная проверка');state.retryAt=new Date(retryAt).toISOString();state.error=e instanceof Error?e.message:'Ошибка чтения реестров СДЭК';}
  if(requestedDates)return;
  state.checkedAt=at;
  await d.prepare('INSERT INTO settings(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').bind(key,JSON.stringify(state)).run();
 }));
 return totals;
}
