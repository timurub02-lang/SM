import {costEvidence,saveCostEvidence} from './cdek-costs.ts';
import {initRedemption} from './redemption.ts';
import {withOrderChanges} from './order-change-history.ts';
import {cancelledOrderNotices} from './client-lifecycle-notice.ts';
import {paidOrderNoticeStatements} from './paid-order-notice.ts';
import {initReplacement} from './phone-replacement.ts';
import {z} from 'zod';
import type {ActivityDb as Db} from './activity-store.ts';
import {statuses,type Order} from './crm.ts';
import {cdekToken} from './cdek.ts';
import {cdekStatusPatch} from './cdek-sync.ts';
import {shipmentResult,cdekErrors,type Shipment} from './cdek-shipment.ts';

// The card and worker share identity checks and one atomic status/history write.
export async function applyCdekShipment(d:Db,order:Order,stored:Shipment,previous:string,data:any,uuid=stored.uuid,trackingOnly=false){
 if(stored.state==='deleting')throw Error('СДЭК обрабатывает удаление');
 if(!uuid||data.entity?.uuid!==uuid)throw Error('СДЭК вернул другой идентификатор отправления');
 if(data.entity?.number!==(order.legacyLv?.cdekOrderNumber||order.id))throw Error('СДЭК не подтвердил номер заказа');
 const rules=await d.prepare("SELECT data FROM settings WHERE id='cdek-status-mapping'").first();
 const config=rules?JSON.parse(rules.data):{mapping:{},revision:''};
 let patch=cdekStatusPatch(order,data.entity,config.mapping,config.revision);
 // Terminal orders added solely for the buyout table need only the carrier status.
 if(trackingOnly)patch=patch?.cdekStatus?{cdekStatus:patch.cdekStatus}:null;
 const at=new Date().toISOString(),mutation=crypto.randomUUID(),key='cdek-shipment-'+order.id;
 const shipment:Shipment={...stored,...shipmentResult(data),checkedAt:at,syncError:undefined};
 const next=JSON.stringify(shipment),statements=[];
 if(patch)statements.push(d.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM settings WHERE id=? AND data=?)').bind(JSON.stringify({...order,...patch,updatedAt:at,_mutation:mutation}),order.id,order.version,key,previous));
 statements.push(d.prepare(`UPDATE settings SET data=? WHERE id=? AND data=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND version=?${patch?" AND json_extract(data,'$._mutation')=?":""})`).bind(next,key,previous,order.id,order.version+(patch?1:0),...(patch?[mutation]:[])));
 if(patch){
  const event={id:mutation,clientId:order.clientId,orderId:order.id,at,actor:'СДЭК',text:patch.status?`СДЭК: ${patch.cdekStatus?.code} → ${statuses[patch.status]}`:patch.cdekStatus?`Обновлён статус СДЭК: ${patch.cdekStatus.code}`:patch.cdekAcceptedAt?'СДЭК принял посылку на склад отправителя':patch.cdekStorageUntil?'Обновлён срок бесплатного хранения СДЭК: '+patch.cdekStorageUntil:'Уточнена дата регистрации отправления в СДЭК'};
  event.text=withOrderChanges(event.text,order,{...order,...patch});
  statements.push(d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(event.id,event.clientId,event.orderId,at,JSON.stringify(event),order.id,mutation));
  statements.push(...await cancelledOrderNotices(d,order,{...order,...patch},event));
 }
 if(patch)statements.push(...await paidOrderNoticeStatements(d,order,{...order,...patch},mutation,at));
 const result=await d.batch(statements);
 if(!result[0].meta.changes)throw Error('Заказ или отправление изменились. Повторите проверку статуса');
 try{if(shipment.number)await saveCostEvidence(d,costEvidence(data,shipment.slot,String(shipment.number)));}catch{/* Missing financial detail must not block carrier status synchronization. */}
 return {shipment,changed:!!patch};
}

export async function syncCdekShipments(d:Db,request:typeof fetch=fetch){
 // A bounded oldest-first queue limits load and gives failures a turn again next cycle.
 await initReplacement(d);
 await initRedemption(d);
 const rows=(await d.prepare(`WITH shipments AS (
  SELECT s.id,s.data shipment,o.id order_id,o.data order_data,o.version,
   (json_extract(o.data,'$.status') NOT IN ('redeemed','returned','refused') OR EXISTS(
    SELECT 1 FROM replacement_assignments a WHERE a.order_id=o.id AND a.released_at IS NULL
   )) normal_sync
  FROM settings s JOIN orders o ON s.id='cdek-shipment-'||o.id
  WHERE json_extract(s.data,'$.uuid') IS NOT NULL AND json_extract(s.data,'$.state') IN ('sending','pending','ready','unknown')
   AND COALESCE(json_extract(o.data,'$.testOnly'),0)<>1
 ) SELECT * FROM shipments WHERE normal_sync OR (
  COALESCE(json_extract(order_data,'$.warehouseReturnedAt'),'')='' AND EXISTS(
   SELECT 1 FROM redemption_entries r WHERE r.order_id=shipments.order_id AND json_extract(r.data,'$.result') IN ('to_return','returned')
  )
 ) ORDER BY COALESCE(json_extract(shipment,'$.checkedAt'),''),id LIMIT 200`).all()).results;
 const tokens=new Map<number,Promise<string>>(),pausedSlots=new Set<number>();
 const counts={checked:0,changed:0,failed:0};let cursor=0;
 async function work(){
  while(cursor<rows.length){
   const row=rows[cursor++],shipment=JSON.parse(row.shipment) as Shipment,order={...JSON.parse(row.order_data),version:row.version} as Order;
   try{
    if(pausedSlots.has(shipment.slot))throw Error('СДЭК временно ограничил запросы аккаунта');
    const uuid=z.string().uuid().parse(shipment.uuid);
    let token=tokens.get(shipment.slot);
    if(!token){token=(async()=>{const account=await d.prepare('SELECT data FROM settings WHERE id=?').bind('cdek-'+shipment.slot).first();if(!account)throw Error('Аккаунт СДЭК не подключён');const keys=JSON.parse(account.data);return cdekToken(keys.clientId,keys.clientSecret,request);})();tokens.set(shipment.slot,token);}
    const response=await request('https://api.cdek.ru/v2/orders/'+uuid,{headers:{Authorization:'Bearer '+await token},signal:AbortSignal.timeout(20000)});
    if(response.status===429||response.status===401)pausedSlots.add(shipment.slot);
    const data=await response.json() as any;
    if(!response.ok)throw Error(cdekErrors(data)||`СДЭК: ошибка ${response.status}`);
    const result=await applyCdekShipment(d,order,shipment,row.shipment,data,uuid,!row.normal_sync);
    counts.checked++;if(result.changed)counts.changed++;
   }catch(e){
    counts.failed++;
    const next={...shipment,checkedAt:new Date().toISOString(),syncError:e instanceof Error?e.message:'Не удалось проверить статус'};
    await d.prepare('UPDATE settings SET data=? WHERE id=? AND data=?').bind(JSON.stringify(next),row.id,row.shipment).run();
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(4,rows.length)},work));
 await d.prepare("INSERT INTO settings(id,data) VALUES('cdek-sync-health',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").bind(JSON.stringify({...counts,at:new Date().toISOString()})).run();
 return counts;
}
