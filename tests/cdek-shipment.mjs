import {courierCityCode} from '../lib/cdek-locality.ts';
import assert from 'node:assert/strict';
import {shipmentPayload,shipmentFormSchema,shipmentResult,shipmentDeletionResult} from '../lib/cdek-shipment.ts';
const client={name:'Получатель',phone:'+79991234567'};
const order={id:'SM-1',status:'packing',delivery:'cdek_pickup',items:[{name:'Кроссовки',quantity:2,price:15000}],address:'Москва, ул. Тестовая, д. 1',addressParts:{postalCode:'101000',house:'1'},cdekTariff:{code:136,params:{delivery:'cdek_pickup',originPostalCode:'127422',originMode:'warehouse',weight:2.4,length:35,width:25,height:30}}};
const products=[{name:'Кроссовки',sku:'SHOES-001',weight:1000,cost:15000,payment:15000}];
const form=shipmentFormSchema.parse({shipmentPoint:'MSK1',deliveryPoint:'KSD1',payment:'cod',deliveryCost:410});
const payload=shipmentPayload(order,client,products,form);
assert.equal(payload.comment,'Прошу звонить клиенту лично (НЕ РОБОТОМ). Разрешен осмотр вложения. При доставке до двери, в случае недозвона либо отсутствии клиента, НЕ ПЕРЕМЕЩАТЬ НА ПВЗ И НЕ СТАВИТЬ НА ВОЗВРАТ.');
assert.equal(shipmentPayload(order,client,products,form,'Alias','Текст').comment,'Текст');
assert.ok(!('comment' in shipmentPayload(order,client,products,form,'Alias','')));
assert.equal(payload.recipient.phones[0].number,'+79991234567');
const injected=shipmentFormSchema.parse({...form,recipientPhone:'+79990000000'});
assert.ok(!('recipientPhone' in injected),'Browser cannot select a delivery phone');
assert.equal(shipmentPayload(order,client,products,{...injected,recipientPhone:'+79990000000'}).recipient.phones[0].number,client.phone);
assert.equal(shipmentPayload(order,{...client,phone:'8 (999) 123-45-68'},products,form).recipient.phones[0].number,'+79991234568');
assert.throws(()=>shipmentPayload(order,{...client,phone:''},products,form),/телефон в карточке клиента/);
assert.throws(()=>shipmentPayload(order,{...client,phone:'invalid'},products,form),/телефон в карточке клиента/);
assert.equal(payload.packages[0].weight,2400);
assert.equal(payload.packages[0].items[0].amount,2);
assert.equal(payload.packages[0].items[0].payment.value,15000);
assert.equal(payload.delivery_recipient_cost.value,410);
// COD follows this order's negotiated basket price, never the warehouse/default or declared value.
for(const payment of [0,null,8000]){
 const goods=[{...products[0],cost:100,payment}];
 const o={...order,items:[{name:'Кроссовки',quantity:2,price:4990}]};
 const items=shipmentPayload(o,client,goods,form).packages[0].items;
 assert.equal(items.reduce((n,i)=>n+i.payment.value*i.amount,0),9980);
 assert.equal(items[0].cost,100);
 assert.equal(shipmentPayload(o,client,goods,{...form,payment:'prepaid'}).packages[0].items[0].payment.value,0);
}
const second={...products[0],name:'Носки',sku:'SOCKS',weight:100,cost:50,payment:null};
const mixed=shipmentPayload({...order,items:[{name:'Кроссовки',quantity:1,price:4990},{name:'Носки',quantity:3,price:199.99}]},client,[products[0],second],form);
assert.equal(Math.round(mixed.packages[0].items.reduce((n,i)=>n+i.amount*i.payment.value,0)*100),558997);
assert.equal(mixed.delivery_recipient_cost.value,410);
assert.equal(shipmentPayload({...order,items:[{name:"Кроссовки",quantity:1,price:0}]},client,products,form).packages[0].items[0].payment.value,0);
for(const price of [-1,NaN])assert.throws(()=>shipmentPayload({...order,items:[{name:'Кроссовки',quantity:1,price}]},client,products,form));
assert(!('to_location' in payload));assert(!('from_location' in payload));
assert.equal(shipmentPayload(order,client,products,{...form,payment:'prepaid'}).packages[0].items[0].payment.value,0);
assert.throws(()=>shipmentPayload(order,client,products,{...form,deliveryPoint:''}),/ПВЗ/);
assert.throws(()=>shipmentPayload({...order,status:'draft'},client,products,form),/упаковке/);
assert.throws(()=>shipmentPayload(order,client,[],form),/артикул/);
const courierOrder={...order,delivery:'cdek_courier',cdekTariff:{...order.cdekTariff,params:{...order.cdekTariff.params,delivery:'cdek_courier',originMode:'door'}}};
const send=code=>shipmentPayload(courierOrder,client,products,{...form,senderAddress:'Москва, ул. Складская, д. 1'},undefined,undefined,code);
for(const invalid of [undefined,0,-1,'44',2.5])assert.throws(()=>send(invalid),/код населённого пункта/);
const courier=send(44);
assert.deepEqual(courier.to_location,{code:44,country_code:'RU',postal_code:'101000',address:order.address});
assert.equal(courier.comment,payload.comment);assert(!('delivery_point' in courier));assert(!('shipment_point' in courier));assert(courier.to_location);assert(courier.from_location);
assert.equal(shipmentResult({entity:{uuid:'x'},requests:[{type:'CREATE',state:'ACCEPTED'}]}).state,'pending');
assert.equal(shipmentResult({entity:{uuid:'x',cdek_number:'123'},requests:[{type:'CREATE',state:'SUCCESSFUL'}]}).state,'ready');
assert.equal(shipmentResult({requests:[{type:'CREATE',state:'INVALID',errors:[{code:'bad',message:'Ошибка'}]}]}).state,'invalid');
assert.equal(shipmentResult({entity:{cdek_number:'123'},requests:[{type:'CREATE',state:'ACCEPTED'}]}).state,'pending');
console.log('CDEK payload, pickup/courier, payment and asynchronous status checks passed');
assert.equal(shipmentResult({entity:{uuid:'x',cdek_number:'123'},requests:[{type:'CREATE',state:'SUCCESSFUL'},{type:'UPDATE',state:'INVALID',errors:[{code:'unrelated'}]}]}).state,'ready');
const deletion={at:new Date().toISOString(),actor:'admin',reason:'Correct order',previousRequests:['old-delete']};
assert.equal(shipmentDeletionResult({requests:[{type:'CREATE',state:'SUCCESSFUL'}]},deletion).state,'pending');
assert.equal(shipmentDeletionResult({requests:[{type:'DELETE',state:'SUCCESSFUL',request_uuid:'old-delete'}]},deletion).state,'pending');
assert.equal(shipmentDeletionResult({requests:[{type:'DELETE',state:'SUCCESSFUL',request_uuid:'new-delete'}]},deletion).state,'deleted');
assert.equal(shipmentDeletionResult({requests:[{type:'DELETE',state:'SUCCESSFUL',request_uuid:'other'}]},{...deletion,requestId:'new-delete'}).state,'pending');
assert.equal(shipmentDeletionResult({requests:[{type:'DELETE',state:'INVALID',request_uuid:'new-delete',errors:[{message:'Parcel moved'}]}]},deletion).state,'rejected');
for(const state of ['ACCEPTED','WAITING'])assert.equal(shipmentDeletionResult({requests:[{type:'DELETE',state,request_uuid:'new-delete'}]},deletion).state,'pending');
console.log('CDEK asynchronous deletion request identity and confirmation checks passed');

const named=shipmentPayload(order,client,products,form,'Псевдоним');
assert.equal(named.sender.company,'Псевдоним');assert.equal(named.sender.name,'Псевдоним');assert.equal(named.seller.name,'Псевдоним');

const {importedCdekShipment}=await import('../lib/cdek-shipment.ts');
const imported={legacyLv:{orderId:'synthetic-import',track:''}};
assert.equal(importedCdekShipment(imported),false);
for(const patch of [{legacyLv:{...imported.legacyLv,track:'123'}},{legacyLv:{...imported.legacyLv,cdekOrderNumber:'old'}},{cdekTrackingNumber:'123'},{cdekExported:true},{cdekWaybillReceived:true},{cdekTransferredAt:'2026-11-10'},{cdekStatus:{code:'CREATED'}}])assert.equal(importedCdekShipment({...imported,...patch}),true);
assert.equal(importedCdekShipment({}),false);
console.log('Imported unshipped orders permit first export; existing imported shipments stay protected.');

assert.equal(shipmentResult({entity:{to_location:{address:'Адрес ПВЗ'},delivery_point:'TEST'}}).deliveryAddress,'Адрес ПВЗ');
assert.equal(shipmentResult({entity:{to_location:{address:'Адрес курьера'}}}).deliveryAddress,'Адрес курьера');
assert.equal(shipmentResult({entity:{delivery_point:'TEST'}}).deliveryPoint,'TEST');

const retryAddress={postalCode:'123456',city:'г Тестовый'};
const directoryCity={city:'Тестовый',code:42};
assert.equal(await courierCityCode(retryAddress,async path=>{
 const params=new URL(path,'https://example.com').searchParams;
 assert.equal(params.get('postal_code'),retryAddress.postalCode);
 assert.equal(params.get('country_codes'),'RU');
 return [directoryCity];
}),42);
for(const cities of [[],[{city:'Другой',code:42}],[directoryCity,{...directoryCity,code:43}]]){
 await assert.rejects(courierCityCode(retryAddress,async()=>cities),/не подтвердил/);
}

// A microdistrict belongs in the door address, even if a town with its name exists.
const kirov={postalCode:'610010',region:'Кировская обл',city:'г Киров, мкр Радужный'};
const sharedIndex=[{city:'Кузнецы',code:77},{city:'Киров',code:415},{city:'Радужный',code:99}];
for(const city of [kirov.city,'г. Киров, МКР. Радужный','Киров, микрорайон Радужный','г Киров, мкр.Радужный','г Киров, мкр 1','Киров, м-н Радужный','г Киров мкр-н Радужный','Киров, Радужный мкр.','г Киров, мкрн. Радужный','г Киров (мкр Радужный)']){
 assert.equal(await courierCityCode({...kirov,city},async()=>sharedIndex),415,city);
}
assert.equal(await courierCityCode({...kirov,city:'г Киров, пос Радужный, мкр Южный'},async()=>sharedIndex),99);
assert.equal(await courierCityCode({...kirov,city:'г Киров, пос Радужный'},async()=>sharedIndex),99);
assert.equal(await courierCityCode({...kirov,city:'мкр Радужный',region:'г Москва'},async()=>[{city:'Москва',code:44}]),44);
await assert.rejects(courierCityCode({...kirov,city:'мкр Радужный'},async()=>sharedIndex),/населённый пункт/);
await assert.rejects(courierCityCode(kirov,async()=>[{city:'Радужный',code:99}]),/совпадений нет/);
await assert.rejects(courierCityCode(kirov,async()=>[...sharedIndex,{city:'Киров',code:88}]),/несколько совпадений/);
const locations=[{city:'Заборье',code:1},{city:'Требухино',code:2},{city:'Кельцы',code:3},{city:'Ласково',code:4},{city:'Ласковский',code:5},{city:'Передельцы',code:6}];
for(const city of ['поселок Ласковский','посёлок Ласковский','п. Ласковский','пос.ЛАСКОВСКИЙ','р-н Тестовый, пос Ласковский']){
 assert.equal(await courierCityCode({...retryAddress,city},async()=>locations),5);
}
assert.equal(await courierCityCode({...retryAddress,city:'с Ласково'},async()=>locations),4);
assert.equal(await courierCityCode({postalCode:'101000',region:'г Москва'},async()=>[{city:'Москва',code:44}]),44);
for(const city of ['п Ласковый','тер. СНТ Самородок','г Тестовый, д Другая']){
 await assert.rejects(courierCityCode({...retryAddress,city},async()=>locations),/совпадений нет/);
}
await assert.rejects(courierCityCode(retryAddress,async()=>{throw Error('offline')}),/Повторите попытку/);
await assert.rejects(courierCityCode({city:'город'},async()=>locations),/индекс/);
const pickup=shipmentPayload({...order,addressParts:{postalCode:'184382',city:'нп Песчаный'}},client,products,{...form,deliveryPoint:'MUR9'});
assert.equal(pickup.delivery_point,'MUR9');
assert.ok(!('to_location' in pickup));

// A postcode may point to a namesake or an entirely different locality.
{
 const {lookupLocalityId}=await import('../lib/cdek-fias.ts');
 const {suggestionParts,changeAddressField,addressPartsSchema}=await import('../lib/address.ts');
 const town=crypto.randomUUID(),village=crypto.randomUUID(),district=crypto.randomUUID();
 const data={region_with_type:'Пермский край',city_with_type:'г Березники',city_fias_id:town,
  settlement_with_type:'мкр Южный',settlement_fias_id:district,postal_code:'618400'};
 const parts=addressPartsSchema.parse(suggestionParts(data));
 assert.equal(parts.localityFiasId,town);
 assert.equal(changeAddressField(parts,'house','7').localityFiasId,town);
 for(const key of ['postalCode','region','city'])assert.equal(changeAddressField(parts,key,'новое').localityFiasId,undefined);
 assert.equal(suggestionParts({...data,settlement_with_type:'д Березники',settlement_fias_id:village}).localityFiasId,village);
 assert.equal(suggestionParts({...data,settlement_with_type:'д Березники',settlement_fias_id:null}).localityFiasId,undefined);
 const wrong={code:1869567,city:'Березники',fias_guid:village};
 const right={code:564,city:'Березники',fias_guid:town.toUpperCase()};
 assert.equal(await courierCityCode(parts,async path=>{
  const query=new URL(path,'https://test.invalid').searchParams;
  assert.equal(query.get('fias_guid'),town);
  assert(!query.has('postal_code'));
  return [wrong,right];
 },async()=>assert.fail('saved identity must be used')),564);
 for(const rows of [[wrong],[right,{...right,code:777}],[{...right,city:'Пермь'}],[{city:'Березники',code:564}]]){
  await assert.rejects(courierCityCode(parts,async()=>rows),/по ФИАС/);
 }
 const legacy={region:'Пензенская обл',city:'село Сухановка',postalCode:'442530',street:'Тестовая',house:'1'};
 const suggestion={region_with_type:legacy.region,settlement_with_type:legacy.city,settlement_fias_id:village};
 const find=(region,place)=>lookupLocalityId(region,place,'test',async(_,init)=>{
  const body=JSON.parse(init.body);
  assert.equal(body.query,'Пензенская обл, село Сухановка');
  assert.equal(body.to_bound.value,'settlement');
  return Response.json({suggestions:[{data:suggestion},{data:{...suggestion,region_with_type:'Другая обл',settlement_fias_id:town}}]});
 });
 assert.equal(await courierCityCode(legacy,async path=>{
  assert(path.includes('fias_guid='+village));
  return [{city:'Сухановка',code:74959,fias_guid:village}];
 },find),74959);
 await assert.rejects(lookupLocalityId(legacy.region,legacy.city,'test',async()=>Response.json({suggestions:[
  {data:suggestion},{data:{...suggestion,settlement_fias_id:town}}]})),/несколько/);
}
