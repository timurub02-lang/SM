import {z} from 'zod';
import type {Order,Client} from './crm.ts';
import {itemsSchemaFor,normalizePhone} from './crm.ts';
import type {Product} from './warehouse.ts';
export const shipmentFormSchema=z.object({shipmentPoint:z.string().trim().max(255).prefault(''),deliveryPoint:z.string().trim().max(255).prefault(''),senderAddress:z.string().trim().max(255).prefault(''),payment:z.enum(['cod','prepaid']),deliveryCost:z.number().min(0).max(1000000)});
export type ShipmentForm=z.infer<typeof shipmentFormSchema>;
export type ShipmentDeletion={at:string;reason:string;actor:string;requestId?:string;previousRequests:string[]};
export type Shipment={deliveryAddress?:string;deliveryPoint?:string;replacementAssignmentId?:string;replacementFallback?:boolean;checkedAt?:string;syncError?:string;deletion?:ShipmentDeletion;recipientPhone?:string;routingAmountCents?:number;routingRuleId?:string;routingReason?:string;attempt:string;slot:number;account:string;state:'sending'|'pending'|'ready'|'invalid'|'unknown'|'deleting';uuid?:string;number?:string;error?:string;createdAt:string;form:ShipmentForm;downloadedAt?:string;printId?:string;printAt?:string;printCopyCount?:number};
export function importedCdekShipment(order:Order){
 return !!order.legacyLv&&!!(order.legacyLv.track?.trim()||order.legacyLv.cdekOrderNumber?.trim()||order.cdekTrackingNumber?.trim()||order.cdekExported||order.cdekWaybillReceived||order.cdekTransferredAt||order.cdekStatus);
}
export async function courierRetryCityCode(address:Order['addressParts'],load:(path:string)=>Promise<unknown>){
 const postalCode=address?.postalCode?.trim();
 if(!postalCode||!address?.city?.trim())throw Error('Укажите индекс и населённый пункт получателя');
 const params=new URLSearchParams({country_codes:'RU',postal_code:postalCode,size:'1000'});
 const cities=await load('/location/cities?'+params);
 const normalize=(name:string)=>name.trim().toLowerCase().replace(/ё/g,'е').replace(/^(?:город|г|село|с|деревня|д|поселок|пос|п)\.?\s+/,'');
 const city=normalize(address.city);
 const matches=Array.isArray(cities)?cities.filter(row=>typeof row?.city==='string'&&normalize(row.city)===city):[];
 if(matches.length!==1||!Number.isSafeInteger(matches[0].code)||matches[0].code<=0)
  throw Error('СДЭК не подтвердил населённый пункт по индексу. Уточните адрес получателя');
 return matches[0].code as number;
}
export const defaultShipmentComment='Прошу звонить клиенту лично (НЕ РОБОТОМ). Разрешен осмотр вложения. При доставке до двери, в случае недозвона либо отсутствии клиента, НЕ ПЕРЕМЕЩАТЬ НА ПВЗ И НЕ СТАВИТЬ НА ВОЗВРАТ.';
export function shipmentPayload(order:Order,client:Client,products:Product[],form:ShipmentForm,senderAlias?:string,comment=defaultShipmentComment){
 const recipientPhone=normalizePhone(client.phone||'');if(!recipientPhone)throw Error('Укажите корректный телефон в карточке клиента перед выгрузкой в СДЭК');
 const tariff=order.cdekTariff;if(!tariff||tariff.params.delivery!==order.delivery)throw Error('Сначала сохраните тариф доставки');
 if(!['packing','phone'].includes(order.status))throw Error('Выгрузка доступна на упаковке или подготовке отправления');
 const p=tariff.params;
 if(p.originMode==='warehouse'&&!form.shipmentPoint)throw Error('Выберите пункт сдачи посылки');
 if(p.originMode==='door'&&(!form.senderAddress||!/[а-яa-z]/i.test(form.senderAddress)||!/[0-9]/.test(form.senderAddress)))throw Error('Укажите полный адрес склада с домом');
 if(order.delivery==='cdek_pickup'&&!form.deliveryPoint)throw Error('Выберите ПВЗ получателя');
 if(order.delivery==='cdek_courier'&&(!order.addressParts?.house||!order.address))throw Error('Укажите полный адрес получателя с домом в заказе');
 if(!order.items.length)throw Error('Корзина заказа пуста');
 const items=itemsSchemaFor(true).parse(order.items).map(item=>{
  const product=products.find(x=>x.name.trim().toLowerCase()===item.name.trim().toLowerCase());
  if(!product?.sku||!product.weight||product.cost===null)throw Error(`Заполните артикул, вес и объявленную стоимость товара «${item.name}» на складе`);
  return {name:item.name,ware_key:product.sku,payment:{value:form.payment==='prepaid'?0:Math.round(item.price*100)/100},cost:product.cost,weight:product.weight,amount:item.quantity};
 });
 if(new Set(items.map(i=>i.ware_key)).size!==items.length)throw Error('Объедините одинаковые товары в одну строку корзины');
 if(items.reduce((n,i)=>n+i.weight*i.amount,0)>Math.ceil(p.weight*1000))throw Error('Вес посылки меньше суммарного веса товаров. Пересчитайте доставку');
 return {...(comment?{comment}:{}),...(senderAlias?{sender:{name:senderAlias,company:senderAlias},seller:{name:senderAlias}}:{}),type:1,number:order.id,tariff_code:tariff.code,recipient:{name:client.name,phones:[{number:recipientPhone}]},
  ...(p.originMode==='warehouse'?{shipment_point:form.shipmentPoint}:{from_location:{country_code:'RU',postal_code:p.originPostalCode,address:form.senderAddress}}),
  ...(order.delivery==='cdek_pickup'?{delivery_point:form.deliveryPoint}:{to_location:{country_code:'RU',postal_code:order.addressParts?.postalCode,address:order.address}}),
  delivery_recipient_cost:{value:form.deliveryCost},packages:[{number:'1',weight:Math.ceil(p.weight*1000),length:p.length,width:p.width,height:p.height,items}]};
}
export function cdekErrors(data:any){return [...(data.errors||[]),...(data.requests||[]).flatMap((r:any)=>r.errors||[])].map((e:any)=>[e.code,e.message].filter(Boolean).join(': ')).join('; ').slice(0,1200);}
export function shipmentResult(data:any):Pick<Shipment,'state'|'uuid'|'number'|'error'|'deliveryAddress'|'deliveryPoint'>{
 const request=(data.requests||[]).filter((r:any)=>r.type==='CREATE').sort((a:any,b:any)=>String(b.date_time||'').localeCompare(String(a.date_time||'')))[0]||data.requests?.[0];
 const error=cdekErrors({errors:data.errors,requests:request?[request]:[]});const uuid=typeof data.entity?.uuid==='string'?data.entity.uuid:undefined;
 const number=data.entity?.cdek_number?String(data.entity.cdek_number):undefined;
 if(request?.state==='INVALID'||error)return {state:'invalid',uuid,error:error||'СДЭК отклонил отправление'};
 return {state:request?.state==='SUCCESSFUL'&&number?'ready':'pending',uuid,number,...(typeof data.entity?.to_location?.address==='string'?{deliveryAddress:data.entity.to_location.address}:{}),...(typeof data.entity?.delivery_point==='string'?{deliveryPoint:data.entity.delivery_point}:{})};
}
export const deletionRequestKey=(r:any)=>String(r.request_uuid||r.date_time||'');
export function shipmentDeletionResult(data:any,deletion:ShipmentDeletion,direct=false){
 const request=(data.requests||[]).filter((r:any)=>r.type==='DELETE'&&(direct||(deletion.requestId?r.request_uuid===deletion.requestId:!deletion.previousRequests.includes(deletionRequestKey(r))))).sort((a:any,b:any)=>String(b.date_time||'').localeCompare(String(a.date_time||'')))[0];
 const error=cdekErrors({errors:data.errors,requests:request?[request]:[]});
 return {state:request?.state==='SUCCESSFUL'&&!error?'deleted':request?.state==='INVALID'?'rejected':'pending',error:error||undefined,requestId:request?.request_uuid as string|undefined} as const;
}
export function returnedFromCdek(order:Order,at:string):Order{
 const next={...order,status:'packing' as const,contact:'none' as const,due:'',reason:'',cdekReturnedAt:at,updatedAt:at};
 delete next.cdekAcceptedAt;delete next.cdekStatus;delete next.cdekTransferredAt;delete next.cdekExported;delete next.cdekWaybillReceived;delete next.cdekDeleting;delete next.shippedAt;delete next.contactAuthor;
 return next;
}

export function cdekExportMessage(error:string){
 return /ev_cash_on_delivery_is_not_available_in_receiver_city|Наложенный плат[её]ж недоступен в городе получателя/i.test(error)?'СДЭК: наложенный платёж недоступен в населённом пункте получателя. Согласуйте с клиентом предоплату или получение в ПВЗ, который принимает наложенный платёж. Повторная выгрузка с прежними условиями не поможет.':error;
}
