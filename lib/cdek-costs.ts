import type {ActivityDb} from './activity-store.ts';
import type {Order,Employee} from './crm.ts';
import {total} from './crm.ts';
import {shipmentDay} from './shipment-stats.ts';
import {readBankRegistries,type BankRegistry} from './cdek-bank-registry.ts';
import {cdekToken} from './cdek.ts';
export const costCategories=['delivery','returnDelivery','storage','insurance','redelivery','warehouse','other'] as const;
export type CostCategory=typeof costCategories[number];
export type Costs=Record<CostCategory,number>;
const empty=():Costs=>({delivery:0,returnDelivery:0,storage:0,insurance:0,redelivery:0,warehouse:0,other:0});
const cents=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e9?Math.round(v*100):null;
export type CostEvidence={slot:number;tracking:string;uuid:string;at:string;isReturn:boolean;original?:{uuid:string;tracking:string};costs:Costs;total:number;services:{code:string;amount:number;parameter?:string}[];returns:{uuid:string;tracking:string}[]};
export const costKey=(slot:number,tracking:string)=>`cdek-cost:${slot}:${tracking}`;
// Retain financial evidence only: no recipient, address, phone, token or API response.
export function costEvidence(data:any,slot:number,tracking:string,isReturn=false,original?:{uuid:string;tracking:string},at=new Date().toISOString()):CostEvidence{
 const e=data?.entity;
 if(!e||String(e.cdek_number)!==tracking||typeof e.uuid!=='string'||!e.uuid||!Number.isInteger(slot)||slot<1)throw Error('СДЭК вернул другую накладную');
 if(isReturn?e.is_return!==true||!original||!(data.related_entities||[]).some((r:any)=>r.type==='direct_order'&&r.uuid===original.uuid&&String(r.cdek_number)===original.tracking):e.is_return===true)throw Error('Не подтверждена связь возвратной накладной');
 const dd=e.delivery_detail,amount=cents(dd?.total_sum);
 if(amount===null||amount<0||!Array.isArray(e.services))throw Error('СДЭК пока не предоставил полную стоимость услуг');
 const costs=empty(),services:CostEvidence['services']=[];
 for(const s of e.services){const n=cents(s.total_sum);if(n===null||n<0||typeof s.code!=='string')throw Error('Нет расшифровки услуги СДЭК');
  const category:CostCategory=({WAREHOUSING:'storage',INSURANCE:'insurance',REPEATED_DELIVERY:'redelivery',MOVING_TO_WAREHOUSE:'warehouse'} as Record<string,CostCategory>)[s.code]||'other';
  costs[category]+=n;services.push({code:s.code,amount:n,...(typeof s.parameter==='string'||typeof s.parameter==='number'?{parameter:String(s.parameter).slice(0,100)}:{})});
 }
 const delivery=cents(dd.delivery_sum),discount=cents(dd.delivery_discount_sum??0),vat=cents(dd.delivery_vat_sum??0);
 if(delivery===null||discount===null||vat===null)throw Error('Нет стоимости доставки СДЭК');
 costs[isReturn?'returnDelivery':'delivery']=delivery-discount+vat;
 const residual=amount-Object.values(costs).reduce((a,b)=>a+b,0);
 if(Math.abs(residual)>2)throw Error('Стоимость услуг СДЭК не сходится с итогом');
 costs[isReturn?'returnDelivery':'delivery']+=residual;
 return {slot,tracking,uuid:e.uuid,at,isReturn,...(original?{original}:{}),costs,total:amount,services,returns:(data.related_entities||[]).filter((r:any)=>r.type==='return_order'&&typeof r.uuid==='string'&&r.uuid&&r.cdek_number!=null).map((r:any)=>({uuid:r.uuid,tracking:String(r.cdek_number)}))};
}
export async function saveCostEvidence(d:ActivityDb,e:CostEvidence){await d.prepare('INSERT INTO settings(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').bind(costKey(e.slot,e.tracking),JSON.stringify(e)).run();}
export type CostInput={order:Order;slot:number;tracking:string;uuid?:string;identityConflict?:boolean};
export async function costInputs(d:ActivityDb,from:string,to:string):Promise<CostInput[]>{
 const rows=(await d.prepare(`SELECT o.id,o.data,s.data shipment FROM orders o LEFT JOIN settings s ON s.id='cdek-shipment-'||o.id WHERE json_extract(o.data,'$.delivery') IN ('cdek_pickup','cdek_courier') AND COALESCE(json_extract(o.data,'$.testOnly'),0)<>1`).all()).results;
 const inputs:CostInput[]=rows.map((r:any)=>{const order={...JSON.parse(r.data),id:r.id} as Order,s=r.shipment?JSON.parse(r.shipment):{};return {order,slot:s.slot||order.cdekTariff?.slot||0,tracking:String(s.number||order.cdekTrackingNumber||order.legacyLv?.track||''),uuid:s.uuid};});
 const owners=new Map<string,Set<string>>();for(const i of inputs)for(const t of [i.tracking,i.order.cdekReturn?.number].filter(Boolean) as string[]){const key=costKey(i.slot,t),ids=owners.get(key)||new Set<string>();ids.add(i.order.id);owners.set(key,ids);}
 return inputs.map(i=>({...i,identityConflict:[i.tracking,i.order.cdekReturn?.number].filter(Boolean).some(t=>(owners.get(costKey(i.slot,t!))?.size||0)>1)})).filter((r:CostInput)=>{const day=shipmentDay(r.order);return day&&day>=from&&day<=to;}).sort((a:CostInput,b:CostInput)=>a.order.id.localeCompare(b.order.id));
}
export function costReport(inputs:CostInput[],staff:Employee[],registries:BankRegistry[],evidence:CostEvidence[]){
 const cache=new Map(evidence.map(e=>[costKey(e.slot,e.tracking),e])),identities=new Map<string,Set<string>>();
 // A waybill attached to two CRM orders cannot be silently charged twice.
 for(const i of inputs){const original=cache.get(costKey(i.slot,i.tracking));for(const t of [i.tracking,...(original?.returns.map(r=>r.tracking)||[]),i.order.cdekReturn?.number].filter(Boolean) as string[]){const key=costKey(i.slot,t),ids=identities.get(key)||new Set<string>();ids.add(i.order.id);identities.set(key,ids);}}
 const details=inputs.map(i=>{
  const {order,slot,tracking}=i,cached=cache.get(costKey(slot,tracking)),original=cached&&!cached.isReturn&&(!i.uuid||cached.uuid===i.uuid)?cached:undefined;
  const returnTracks=[...new Set([...(original?.returns.map(r=>r.tracking)||[]),order.cdekReturn?.number].filter(Boolean) as string[])];
  const tracks=[...new Set([tracking,...returnTracks].filter(Boolean))],ambiguous=!!i.identityConflict||!slot||!tracking||tracks.some(t=>(identities.get(costKey(slot,t))?.size||0)>1);
  const docs=ambiguous?[]:[original,...returnTracks.map(t=>cache.get(costKey(slot,t)))].filter((e):e is CostEvidence=>!!e&&(!e.isReturn||e.original?.uuid===original?.uuid&&e.original?.tracking===tracking));
  const expectsReturn=returnTracks.length>0||order.status==='returned'||!!order.cdekReturnedAt;
  const complete=!ambiguous&&!!original&&(!expectsReturn||returnTracks.length>0&&returnTracks.every(t=>docs.some(e=>e.tracking===t&&e.isReturn)));
  const costs=empty();for(const e of docs)for(const k of costCategories)costs[k]+=e.costs[k];
  const rows=ambiguous?[]:registries.flatMap(r=>r.slot===slot?r.rows.filter(v=>tracks.includes(v.tracking)).map(v=>({...v,registry:r.registry,date:r.date})):[]);
  const collected=rows.reduce((n,r)=>n+r.collected,0),transferred=rows.reduce((n,r)=>n+r.transferred,0),withheld=collected-transferred;
  const commissionRows=rows.filter(r=>r.commission!==undefined),commission=commissionRows.reduce((n,r)=>n+(r.commission||0),0);
  const invoiced=docs.reduce((n,e)=>n+e.total,0),employee=staff.find(e=>e.id===order.manager);
  return {id:order.id,manager:order.manager,operator:employee?.alias||employee?.name||order.manager,login:employee?.login||'',department:employee?.department||'',day:shipmentDay(order),status:order.status==='redeemed'?'Выкуплен':order.status==='returned'?'Возврат':'В пути / иной статус',sentAmount:Math.round(total(order)*100),redeemed:order.status==='redeemed',returned:order.status==='returned',slot,tracking,returnTracks,costs,invoiced,complete,ambiguous,hasEvidence:docs.length>0,hasRegistry:rows.length>0,collected,transferred,withheld,commission,hasCommission:commissionRows.length>0,unclassified:complete&&rows.length?withheld-invoiced-commission:null,at:docs.map(e=>e.at).sort()[0]||'',documents:docs,registries:rows};
 });
 const groups=new Map<string,typeof details>();for(const r of details){const group=groups.get(r.manager)||[];group.push(r);groups.set(r.manager,group);}
 function summary(id:string,list:typeof details){return {id,operator:list[0]?.operator||'Итого',login:list[0]?.login||'',department:list[0]?.department||'',sent:list.length,sentAmount:list.reduce((n,r)=>n+r.sentAmount,0),redeemed:list.filter(r=>r.redeemed).length,redeemedAmount:list.filter(r=>r.redeemed).reduce((n,r)=>n+r.sentAmount,0),returned:list.filter(r=>r.returned).length,inTransit:list.filter(r=>!r.redeemed&&!r.returned).length,costs:Object.fromEntries(costCategories.map(k=>[k,list.reduce((n,r)=>n+r.costs[k],0)])) as Costs,invoiced:list.reduce((n,r)=>n+r.invoiced,0),withheld:list.reduce((n,r)=>n+r.withheld,0),collected:list.reduce((n,r)=>n+r.collected,0),transferred:list.reduce((n,r)=>n+r.transferred,0),commission:list.reduce((n,r)=>n+r.commission,0),commissionKnown:list.filter(r=>r.hasCommission).length,covered:list.filter(r=>r.complete).length,registryCovered:list.filter(r=>r.hasRegistry).length,unclassified:list.reduce((n,r)=>n+(r.unclassified||0),0)};}
 return {details,rows:[...groups].map(([id,list])=>summary(id,list)).sort((a,b)=>b.sent-a.sent),totals:summary('all',details),at:new Date().toISOString()};
}
export async function readCostReport(d:ActivityDb,from:string,to:string){
 const inputs=await costInputs(d,from,to),staff=(await d.prepare('SELECT data FROM employees').all()).results.map((r:any)=>JSON.parse(r.data)),{registries}=await readBankRegistries(d),evidence=(await d.prepare("SELECT data FROM settings WHERE id LIKE 'cdek-cost:%'").all()).results.map((r:any)=>JSON.parse(r.data));
 return costReport(inputs,staff,registries,evidence);
}
// Explicit, bounded financial refresh. Never changes orders, statuses or premium records.
export async function refreshCosts(d:ActivityDb,inputs:CostInput[],request:typeof fetch=fetch){
 const tokens=new Map<number,Promise<string>>(),errors:{id:string;error:string}[]=[];let checked=0,cursor=0;
 async function work(){while(cursor<inputs.length){const i=inputs[cursor++];try{
  if(i.identityConflict)throw Error('Неоднозначная связь накладной');
  if(!i.slot||!/^\d{5,30}$/.test(i.tracking))throw Error('Нет надёжной связи с аккаунтом и накладной СДЭК');
  let token=tokens.get(i.slot);if(!token){token=(async()=>{const row=await d.prepare('SELECT data FROM settings WHERE id=?').bind('cdek-'+i.slot).first();if(!row)throw Error('Аккаунт СДЭК не подключён');const k=JSON.parse(row.data);return cdekToken(k.clientId,k.clientSecret,request,8000);})();tokens.set(i.slot,token);}
  async function get(path:string){const r=await request('https://api.cdek.ru/v2'+path,{headers:{Authorization:'Bearer '+await token},signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('СДЭК временно не предоставил данные: '+r.status);return r.json();}
  const data:any=await get('/orders?cdek_number='+encodeURIComponent(i.tracking)),e=costEvidence(data,i.slot,i.tracking);
  if(i.uuid&&e.uuid!==i.uuid)throw Error('Идентификатор накладной изменился');
  await saveCostEvidence(d,e);
  const refs=[...e.returns];if(i.order.cdekReturn&&!refs.some(r=>r.tracking===i.order.cdekReturn!.number))refs.push({uuid:i.order.cdekReturn.uuid,tracking:i.order.cdekReturn.number});
  if(refs.length>3)throw Error('Требуется проверка нескольких возвратных накладных');
  for(const r of refs){if(!/^[0-9a-f-]{36}$/i.test(r.uuid))throw Error('Нет идентификатора возвратной накладной');await saveCostEvidence(d,costEvidence(await get('/orders/'+r.uuid),i.slot,r.tracking,true,{uuid:e.uuid,tracking:e.tracking}));}
  checked++;
 }catch{errors.push({id:i.order.id,error:'Расшифровка не получена. Проверьте накладную и повторите загрузку позже.'});}}}
 await Promise.all(Array.from({length:Math.min(3,inputs.length)},work));return {checked,errors};
}
