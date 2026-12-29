import {orderPickupPoint,pickupPointContext} from '../lib/order-pickup-point.ts';
import {pathToFileURL} from 'node:url';
// Run after the Miran standalone build. No real CDEK requests or customer data.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {inventorySQL} from '../lib/inventory-sql.ts';
import {authSchema} from '../lib/auth-schema.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
const dir=mkdtempSync(join(tmpdir(),'crm-cdek-delete-')),file=join(dir,'upstream.json'),db=new DatabaseSync(join(dir,'test.sqlite'));
const port=process.env.CDEK_TEST_PORT||'3096',base='http://127.0.0.1:'+port,origin='https://crm.test',password='synthetic-password-123';
const upstream=()=>JSON.parse(readFileSync(file,'utf8')),change=fn=>{const s=upstream();fn(s);writeFileSync(file,JSON.stringify(s));};
writeFileSync(file,JSON.stringify({mode:'pending',orders:{},calls:[],cities:[{city:'Другой',code:33},{city:'Москва',code:44}]}));
let server,logs='';
try{
 db.exec(readFileSync(new URL('../drizzle/0000_cynical_monster_badoon.sql',import.meta.url),'utf8'));for(const sql of [...authSchema,...inventorySQL])db.exec(sql);
 const hash=await hashPassword(password),cookies={};
 for(const role of ['admin','chief_logistic','logistic','operator','department_head']){
  const e={id:role,login:role,name:role,role,department:'1',salary:0,bonus:0,alias:'Fixture '+role,skLogin:'',version:1};
  db.prepare('INSERT INTO employees(id,data) VALUES(?,?)').run(role,JSON.stringify(e));db.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(role,hash);
 }
 db.prepare('INSERT INTO settings VALUES(?,?)').run('main',JSON.stringify({retentionDays:35}));
 db.prepare('INSERT INTO settings VALUES(?,?)').run('cdek-1',JSON.stringify({name:'Synthetic CDEK',clientId:'synthetic-client',clientSecret:'synthetic-secret'}));
 const client={id:'client',name:'Synthetic client',phone:'+79990000001',owner:'operator',sheet:'К',base:'M',createdAt:new Date().toISOString(),address:'Москва, ул. Тестовая, д. 1',city:'Москва',source:'Test',version:1};
 db.prepare('INSERT INTO clients(id,phone,data) VALUES(?,?,?)').run(client.id,client.phone,JSON.stringify(client));
 const product={id:'product',name:'Synthetic product',sku:'TEST',weight:100,cost:100,payment:100,version:1};db.prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').run(product.id,product.name.toLowerCase(),JSON.stringify(product));
 db.prepare('INSERT INTO stock_movements VALUES(?,?,?,?,?,?)').run('initial',product.id,100,'Test stock','admin',new Date().toISOString());
 server=spawn(process.execPath,['--import',pathToFileURL(resolve('tests/fixtures/cdek-fetch.mjs')).href,resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_ORIGIN:origin,CRM_DATABASE_PATH:join(dir,'test.sqlite'),CDEK_TEST_FIXTURE:file,HOSTNAME:'127.0.0.1',PORT:port},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 for(let i=0;i<100;i++){try{await fetch(base+'/login');break;}catch{await new Promise(r=>setTimeout(r,100));}}
 async function call(path,role='admin',body){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(cookies[role]?{cookie:cookies[role]}:{}),...(body?{Origin:origin,'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const text=await r.text();let data;try{data=JSON.parse(text);}catch{}return {status:r.status,data,text,headers:r.headers};}
 for(const role of ['admin','chief_logistic','logistic','operator','department_head']){const r=await call('/api/auth/login',role,{login:role,password});assert.equal(r.status,200,r.text);cookies[role]=r.headers.get('set-cookie').split(';')[0];}
 async function worker(){
  const process=spawn(globalThis.process.execPath,['--experimental-strip-types','--import',pathToFileURL(resolve('tests/fixtures/cdek-fetch.mjs')).href,resolve('scripts/sync-cdek-deletions.mjs')],{env:{...globalThis.process.env,CRM_DATABASE_PATH:join(dir,'test.sqlite'),CDEK_TEST_FIXTURE:file},stdio:['ignore','pipe','pipe']});
  let output='',errors='';process.stdout.on('data',x=>output+=x);process.stderr.on('data',x=>errors+=x);const [code]=await once(process,'exit');
  assert.ok(output.trim(),errors);return {code,...JSON.parse(output.trim())};
 }
 const notices=id=>db.prepare("SELECT employee_id,data,read_at FROM reminders WHERE json_extract(data,'$.orderId')=? AND json_extract(data,'$.kind')='cdek-deletion' ORDER BY employee_id").all(id);
 const path='/api/cdek/shipment',readOrder=id=>{const r=db.prepare('SELECT data,version FROM orders WHERE id=?').get(id);return {...JSON.parse(r.data),version:r.version};};
 const shipment=id=>{const r=db.prepare('SELECT data FROM settings WHERE id=?').get('cdek-shipment-'+id);return r&&JSON.parse(r.data);};
 function fixture(id){
  const now=new Date().toISOString(),uuid=crypto.randomUUID();
  const order={id,clientId:'client',manager:'operator',logistic:'logistic',status:'shipping',delivery:'cdek_courier',items:[{name:product.name,quantity:1,price:100}],address:client.address,addressParts:{postalCode:'101000',region:'',city:'Москва',street:'Тестовая',house:'1',flat:''},comment:'',reason:'',contact:'none',due:'',extra:false,round:1,createdAt:now,updatedAt:now,shippedAt:now,cdekTransferredAt:now,cdekStatus:{code:'CREATED',at:now,revision:''},packingWaybillAt:now,cdekTariff:{code:139,slot:1,account:'Synthetic CDEK',name:'Test',amount:100,min:1,max:2,calculatedAt:now,params:{delivery:'cdek_courier',originPostalCode:'101000',originMode:'door',weight:0.875,length:10,width:10,height:10}},version:1};
  db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(id,'client',JSON.stringify(order));
  db.prepare('INSERT INTO settings VALUES(?,?)').run('cdek-shipment-'+id,JSON.stringify({attempt:crypto.randomUUID(),slot:1,account:'Synthetic CDEK',state:'ready',uuid,number:'OLD-'+id,createdAt:now,downloadedAt:now,printId:crypto.randomUUID(),form:{shipmentPoint:'',deliveryPoint:'',senderAddress:'Москва, ул. Складская, д. 1',payment:'cod',deliveryCost:0}}));
  change(s=>{s.orders[uuid]={number:id,cdek_number:'OLD-'+id,status:'CREATED'};s.mode='pending';});return {order,uuid};
 }
 const f=fixture('SM-DELETE');
 const remove=(id,role='admin',extra={})=>call(path,role,{action:'delete',orderId:id,version:readOrder(id).version,confirmed:true,reason:'Correct address',...extra});
 for(const role of ['admin','chief_logistic','logistic']){
  const info=await call(path+'?orderId='+f.order.id,role);
  assert.equal(info.status,200,info.text);assert.equal(info.data.canDelete,true,role);
 }
 for(const role of ['operator','department_head'])assert.equal((await remove(f.order.id,role)).status,403,role);
 assert.equal((await remove(f.order.id,'admin',{confirmed:false})).status,400);
 assert.equal((await remove(f.order.id,'admin',{reason:''})).status,400);
 assert.equal((await remove(f.order.id,'admin',{version:99})).status,400);
 assert.equal(upstream().calls.length,0,'Rejected actions never contact CDEK');
 let r=await remove(f.order.id,'logistic');assert.equal(r.status,200,r.text);assert.equal(r.data.shipment.state,'deleting');assert.equal(readOrder(f.order.id).status,'shipping');
 r=await call('/api/crm');const o=r.data.orders.find(o=>o.id===f.order.id);assert.equal(o.cdekExported,true);assert.equal(o.cdekDeleting,true);
 const held=db.prepare('SELECT * FROM order_stock WHERE order_id=?').all(f.order.id);
 assert.equal((await call(path,'admin',{action:'print',orderId:f.order.id})).status,400);
 assert.equal((await call('/api/crm','admin',{action:'comment',id:f.order.id,version:1,text:'Blocked'})).status,400);
 assert.equal((await call('/api/crm','admin',{action:'updateDelivery',id:f.order.id,version:1,delivery:'cdek_pickup'})).status,400);
 r=await call(path,'admin',{action:'create',orderId:f.order.id,version:1,form:shipment(f.order.id).form});assert.equal(r.data.shipment.state,'deleting');assert.equal(upstream().calls.filter(x=>x.path==='/v2/orders'&&x.method==='POST').length,0);
 r=await call(path,'logistic',{action:'refresh',orderId:f.order.id});assert.equal(r.data.shipment.state,'deleting','CREATE success must not count as DELETE success');
 const pendingCount=await worker();assert.equal(pendingCount.pending,1);assert.equal(notices(f.order.id).length,0,'No final notification for ACCEPTED');
 change(s=>s.orders[f.uuid].deletion='SUCCESSFUL');assert.equal((await worker()).completed,1);
 assert.deepEqual(notices(f.order.id).map(n=>n.employee_id),['admin','chief_logistic']);
 for(const role of ['admin','chief_logistic']){
  const bell=await call('/api/crm',role),notice=bell.data.reminders.find(n=>n.kind==='cdek-deletion'&&n.orderId===f.order.id);assert.ok(notice);assert.match(notice.title,/подтвердил/);assert.equal(notice.readAt,undefined);
 }
 assert.equal((await call('/api/crm','logistic')).data.reminders.some(n=>n.kind==='cdek-deletion'),false);
 const notification=JSON.parse(notices(f.order.id)[0].data);
 r=await call('/api/crm','admin',{action:'readReminder',id:notification.id});assert.equal(r.status,200,r.text);
 assert.ok(r.data.state.reminders.find(n=>n.id===notification.id).readAt);
 assert.equal((await worker()).checked,0,'Completed shipment removed from background queue');
 assert.equal(notices(f.order.id).length,2);assert.ok(notices(f.order.id)[0].read_at);
 assert.equal(notices(f.order.id)[1].read_at,null,'Read state is personal');
 const returned=readOrder(f.order.id);assert.equal(returned.status,'packing');assert.ok(returned.cdekReturnedAt);assert.equal(returned.cdekStatus,undefined);assert.equal(returned.shippedAt,undefined);assert.ok(returned.packingWaybillAt);assert.equal(returned.clientId,'client');assert.equal(shipment(f.order.id),undefined);
 assert.deepEqual(db.prepare('SELECT * FROM order_stock WHERE order_id=?').all(f.order.id),held,'Returning the shipment must not free stock');
 const archived=db.prepare("SELECT data FROM settings WHERE id LIKE 'cdek-archive-%'").all();assert.equal(archived.length,1);assert.equal(JSON.parse(archived[0].data).uuid,f.uuid);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM settings WHERE id LIKE 'cdek-shipment-%'").get().n,0,'Archived shipment no longer consumes routing quota');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM events WHERE order_id=?').get(f.order.id).n,1);
 assert.equal((await call(path,'admin',{action:'refresh',orderId:f.order.id})).status,400,'Old shipment is no longer active');
 // After confirmed deletion, the unexported packing basket is editable by chief logistics.
 r=await call('/api/crm','chief_logistic',{action:'updateOrder',id:f.order.id,version:returned.version,items:[{name:product.name,quantity:2,price:100}],addressConfirmed:true});assert.equal(r.status,200,r.text);assert.equal(readOrder(f.order.id).items[0].quantity,2);
 r=await call('/api/crm','admin',{action:'updateOrder',id:f.order.id,version:readOrder(f.order.id).version,items:returned.items,address:client.address,comment:'Corrected',addressConfirmed:true});assert.equal(r.status,200,r.text);

 assert.equal(readOrder(f.order.id).cdekTariff,undefined,'Basket edits invalidate the old delivery quote');
 // The later provider retry uses a fresh fixture quote for the restored original basket.
 db.prepare("UPDATE orders SET data=json_set(data,'$.cdekTariff',json(?),'$.packingWaybillAt',?) WHERE id=?").run(JSON.stringify(f.order.cdekTariff),new Date().toISOString(),f.order.id);
 await call('/api/phone-replacement');
 db.prepare("UPDATE settings SET data=? WHERE id='phone-replacement'").run(JSON.stringify({enabled:true,threshold:500,enable:{crm:['shipping'],cdek:[]},disable:{crm:[],cdek:[]},release:{crm:['refused'],cdek:['REMOVED']}}));
 db.prepare('INSERT INTO replacement_numbers(number,added_at) VALUES(?,?)').run('79000000098',new Date().toISOString());
 const outage=await call(path,'admin',{action:'create',orderId:f.order.id,version:readOrder(f.order.id).version,form:JSON.parse(archived[0].data).form});assert.equal(outage.status,400,outage.text);
 assert.equal(upstream().calls.filter(x=>x.path==='/v2/orders'&&x.method==='POST').length,0,'Masking outage must block CDEK create');
 db.prepare("INSERT INTO settings VALUES('phone-replacement-health',?)").run(JSON.stringify({at:new Date().toISOString(),numbers:['79000000098']}));
 const corrected=readOrder(f.order.id);r=await call(path,'admin',{action:'create',orderId:f.order.id,version:corrected.version,form:JSON.parse(archived[0].data).form});assert.equal(r.status,200,r.text);assert.equal(r.data.shipment.state,'ready');assert.notEqual(r.data.shipment.uuid,f.uuid);assert.equal(r.data.shipment.printId,undefined);assert.equal(r.data.shipment.downloadedAt,undefined);
 const created=upstream().calls.find(x=>x.path==='/v2/orders'&&x.method==='POST');assert.equal(created.body.to_location.code,44,'Legacy quote must also export with the verified code');assert.equal(created.body.number,f.order.id,'Reuse CRM number after confirmed deletion');assert.equal(created.body.recipient.phones[0].number,'+79000000098');assert.equal(shipment(f.order.id).recipientPhone,'+79000000098');assert.equal(db.prepare('SELECT uses FROM replacement_numbers').get().uses,1);
 db.prepare("UPDATE settings SET data=json_set(data,'$.enabled',json('false')) WHERE id='phone-replacement'").run();
 // CDEK refusal leaves the order, invoice and stock unchanged.
 const reject=fixture('SM-REJECT');change(s=>s.mode='reject');r=await remove(reject.order.id);assert.equal(r.data.shipment.state,'ready');assert.match(r.data.shipment.error,/Warehouse/);assert.equal(readOrder(reject.order.id).status,'shipping');assert.equal(readOrder(reject.order.id).cdekReturnedAt,undefined);assert.equal(notices(reject.order.id).length,2);assert.match(JSON.parse(notices(reject.order.id)[0].data).text,/Warehouse/);
 const moved=fixture('SM-MOVED');change(s=>s.orders[moved.uuid].status='RECEIVED_AT_SHIPMENT_WAREHOUSE');const callsBefore=upstream().calls.filter(x=>x.method==='DELETE').length;r=await remove(moved.order.id,'logistic');assert.equal(r.status,400);assert.equal(upstream().calls.filter(x=>x.method==='DELETE').length,callsBefore);
 // Unknown response remains blocked until GET explicitly confirms the deletion.
 const timeout=fixture('SM-TIMEOUT');change(s=>s.mode='timeout');r=await remove(timeout.order.id);assert.equal(r.data.shipment.state,'deleting');change(s=>s.orders[timeout.uuid].deletion='SUCCESSFUL');r=await call(path,'admin',{action:'refresh',orderId:timeout.order.id});assert.equal(r.data.changed,true);
 const immediate=fixture('SM-IMMEDIATE');change(s=>s.mode='immediate');r=await remove(immediate.order.id);assert.equal(r.data.changed,true);assert.equal(readOrder(immediate.order.id).status,'packing');assert.equal(notices(immediate.order.id).length,2,'Immediate DELETE responses also notify');
 // A refresh already on the wire cannot resurrect an old shipment after rollback.
 const race=fixture('SM-RACE');change(s=>{s.mode='immediate';s.delayNextGet=true;});const before=upstream().calls.length;
 const stale=call(path,'admin',{action:'refresh',orderId:race.order.id});while(upstream().calls.length<before+2)await new Promise(r=>setTimeout(r,10));
 r=await remove(race.order.id);assert.equal(r.data.changed,true,r.text);assert.equal((await stale).status,400);assert.equal(shipment(race.order.id),undefined);assert.equal(readOrder(race.order.id).status,'packing');
 // Retry a failed deletion: a new result gets its own notification, older read flags remain.
 change(s=>{s.mode='pending';s.orders[reject.uuid].deletion=undefined;});
 r=await remove(reject.order.id);assert.equal(r.data.shipment.state,'deleting');
 change(s=>s.orders[reject.uuid].deletion='INVALID');assert.equal((await worker()).completed,1);
 assert.equal(notices(reject.order.id).length,4,'Each deletion attempt is distinct');
 assert.match(JSON.parse(notices(reject.order.id)[3].data).text,/Warehouse/);
 // Production CDEK no longer returns deleted entities; never accept unrelated or unacknowledged missing responses.
 const gone=fixture('SM-GONE');r=await remove(gone.order.id);assert.ok(r.data.shipment.deletion.requestId);
 change(s=>{s.orders[gone.uuid].gone=true;s.orders[gone.uuid].goneCode='v2_entity_forbidden';});
 assert.equal((await worker()).failed,1);assert.equal(notices(gone.order.id).length,0);
 change(s=>{delete s.orders[gone.uuid].goneCode;s.orders[gone.uuid].goneUuid=crypto.randomUUID();});
 assert.equal((await worker()).failed,1);assert.equal(shipment(gone.order.id).state,'deleting');
 change(s=>delete s.orders[gone.uuid].goneUuid);
 assert.equal((await worker()).completed,1);assert.equal(readOrder(gone.order.id).status,'packing');assert.equal(notices(gone.order.id).length,2);
 const goneRefresh=fixture('SM-GONE-REFRESH');await remove(goneRefresh.order.id);change(s=>s.orders[goneRefresh.uuid].gone=true);
 r=await call(path,'admin',{action:'refresh',orderId:goneRefresh.order.id});assert.equal(r.data.changed,true,r.text);assert.equal(notices(goneRefresh.order.id).length,2);
 const unknownGone=fixture('SM-UNKNOWN-GONE');change(s=>s.mode='timeout');await remove(unknownGone.order.id);change(s=>s.orders[unknownGone.uuid].gone=true);
 assert.equal((await worker()).failed,1);assert.equal(notices(unknownGone.order.id).length,0);
 change(s=>{delete s.orders[unknownGone.uuid].gone;s.orders[unknownGone.uuid].deletion='SUCCESSFUL';});
 assert.equal((await worker()).completed,1);
 console.log('Deleted-entity responses passed: acknowledged exact UUID only, API refresh and worker; forbidden, wrong UUID and unacknowledged deletion stay blocked.');
 // Select a recipient point during the quote, keep it through confirmation, and enforce it on export.
 const pickup=fixture('SM-QUOTE-PVZ');
 db.prepare('DELETE FROM settings WHERE id=?').run('cdek-shipment-'+pickup.order.id);
 const pickupOrder={...pickup.order,legacyLv:{orderId:'synthetic-import',track:'',trial:false,status:'Отправка БП'},cdekStatus:undefined,cdekTransferredAt:undefined,status:'confirm',delivery:'cdek_pickup',cdekTariff:undefined,cdekExported:false,cdekWaybillReceived:false};
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(pickupOrder),pickupOrder.id);
 change(s=>{s.points=[
  {code:'PVZ-ONE',status:'ACTIVE',is_handout:true,is_reception:true,allowed_cod:true,work_time:'09:00–21:00',location:{address_full:'Москва, ул. Тестовая, д. 2',postal_code:'101000'}},
  {code:'CLOSED',status:'INACTIVE',is_handout:true},
  {code:'SENDER',status:'ACTIVE',is_handout:false},
  {code:'NO-COD',status:'ACTIVE',is_handout:true,allowed_cod:false}
 ];});
 const quoteInput={orderId:pickupOrder.id,slot:1,delivery:'cdek_pickup',originPostalCode:'101000',originMode:'warehouse',weight:.875,length:10,width:10,height:10};
 const pointList=await call('/api/cdek/calculate','logistic',{...quoteInput,action:'points'});
 assert.equal(pointList.status,200,pointList.text);
 assert.deepEqual(pointList.data.points.map(p=>p.code),['PVZ-ONE']);
 assert.equal(db.prepare('SELECT data FROM settings WHERE id=?').get('cdek-quote-'+pickupOrder.id),undefined,'Listing points does not save a quote');
 for(const deliveryPoint of [undefined,'CLOSED','SENDER','NO-COD','UNKNOWN'])assert.equal((await call('/api/cdek/calculate','logistic',{...quoteInput,deliveryPoint})).status,400);
 const quote=await call('/api/cdek/calculate','logistic',{...quoteInput,deliveryPoint:'PVZ-ONE'});
 assert.equal(quote.status,200,quote.text);
 assert.equal(upstream().calls.filter(c=>c.path==='/v2/calculator/tarifflist').at(-1).body.to_location.postal_code,'101000');
 await call('/api/crm','logistic');
 const selected=await call('/api/crm','logistic',{action:'selectCdekTariff',id:pickupOrder.id,version:readOrder(pickupOrder.id).version,quoteId:quote.data.quoteId,code:136});
 assert.equal(selected.status,200,selected.text);
 const savedPoint=readOrder(pickupOrder.id).cdekTariff.deliveryPoint;
 assert.equal(readOrder(pickupOrder.id).cdekPickupPoint.code,'PVZ-ONE');
 assert.equal(readOrder(pickupOrder.id).cdekPickupPoint.context,pickupPointContext(readOrder(pickupOrder.id)));
 assert.equal(orderPickupPoint({...readOrder(pickupOrder.id),cdekTariff:undefined}).code,'PVZ-ONE','Logistics point stays selected when a later recalculation clears the tariff');
 assert.equal(orderPickupPoint({...readOrder(pickupOrder.id),cdekTariff:undefined}).postalCode,'101000');
 assert.deepEqual(savedPoint,{code:'PVZ-ONE',postalCode:'101000',address:'Москва, ул. Тестовая, д. 2',workTime:'09:00–21:00'});
 assert.equal(readOrder(pickupOrder.id).cdekTariff.needsConfirmation,false);
 const packing={...readOrder(pickupOrder.id),status:'packing'};
 // Orders saved before this change may still carry the obsolete confirmation flag.
 packing.cdekTariff={...packing.cdekTariff,needsConfirmation:true};
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(packing),packing.id);
 const assembly=await call('/api/warehouse/waybill?orderId='+packing.id,'logistic');
 assert.equal(assembly.status,200,assembly.text);
 const marked=await call('/api/crm','logistic',{action:'markPackingWaybill',id:packing.id,version:readOrder(packing.id).version});
 assert.equal(marked.status,200,marked.text);
 assert.deepEqual(readOrder(packing.id).cdekTariff.deliveryPoint,savedPoint);
 db.prepare("INSERT INTO settings(id,data) VALUES('warehouse-address',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(JSON.stringify({address:'Synthetic warehouse',shipmentPoint:{code:'PVZ-ONE'}}));
 const exported=await call(path,'logistic',{action:'create',orderId:packing.id,version:readOrder(packing.id).version,form:{shipmentPoint:'',deliveryPoint:'TAMPERED',senderAddress:'Synthetic warehouse',payment:'prepaid',deliveryCost:0}});
 assert.equal(exported.status,200,exported.text);
 assert.equal(exported.data.shipment.form.deliveryPoint,'PVZ-ONE');
 assert.equal(upstream().calls.filter(c=>c.path==='/v2/orders'&&c.method==='POST').at(-1).body.delivery_point,'PVZ-ONE');
 console.log('Quote PVZ passed: available points, required selection, saved address/hours, confirmation and authoritative export point.');
 // Shared index: never create a shipment by postal code alone or trust a client-supplied code.
 const locality=fixture('SM-LOCALITY').order;
 db.prepare('DELETE FROM settings WHERE id=?').run('cdek-shipment-'+locality.id);
 const door={...locality,address:'610010, г Киров, мкр Радужный, ул Тестовая, д 1',
  addressParts:{...locality.addressParts,postalCode:'610010',city:'г Киров, мкр Радужный'},status:'packing',delivery:'cdek_courier',cdekStatus:undefined,cdekTransferredAt:undefined,shippedAt:undefined,cdekTariff:undefined};
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(door),door.id);
 const doorInput={...quoteInput,orderId:door.id,delivery:'cdek_courier',recipientCityCode:999};
 const cityRows=[{city:'Радужный',code:33},{city:'Киров',code:415}];
 const count=path=>upstream().calls.filter(c=>c.path===path&&c.method==='POST').length;
 const quotesBefore=count('/v2/calculator/tarifflist'),shipmentsBefore=count('/v2/orders');
 change(s=>{s.cities=cityRows.slice(0,1);s.tariffs=[{tariff_code:137,tariff_name:'Courier',delivery_mode:3,delivery_sum:400,period_min:1,period_max:2}]});
 const mismatch=await call('/api/cdek/calculate','logistic',doorInput);
 assert.equal(mismatch.status,400,mismatch.text);assert.match(mismatch.data.error,/совпадений нет/);
 assert.equal(count('/v2/calculator/tarifflist'),quotesBefore);
 change(s=>s.cities=cityRows);
 const deliveryQuote=await call('/api/cdek/calculate','logistic',doorInput);
 assert.equal(deliveryQuote.status,200,deliveryQuote.text);
 assert.equal(upstream().calls.filter(c=>c.path==='/v2/calculator/tarifflist').at(-1).body.to_location.code,415);
 const deliverySelection=await call('/api/crm','logistic',{action:'selectCdekTariff',id:door.id,version:readOrder(door.id).version,quoteId:deliveryQuote.data.quoteId,code:137});
 assert.equal(deliverySelection.status,200,deliverySelection.text);
 assert.equal(readOrder(door.id).cdekTariff.params.recipientCityCode,415);
 const sendDoor=()=>call(path,'logistic',{action:'create',orderId:door.id,version:readOrder(door.id).version,form:{shipmentPoint:'',deliveryPoint:'',senderAddress:'Synthetic warehouse',payment:'cod',deliveryCost:0,recipientCityCode:999}});
 for(const cities of [[],[...cityRows,{city:'Киров',code:99}],[{city:'Киров',code:99}]]){
  change(s=>s.cities=cities);
  const refused=await sendDoor();
  assert.equal(refused.status,400,refused.text);assert.match(refused.data.error,/СДЭК (не подтвердил|определил другой)/);
  assert.equal(shipment(door.id),undefined);assert.equal(count('/v2/orders'),shipmentsBefore);
 }
 change(s=>s.cities=cityRows);
 const sentDoor=await sendDoor();assert.equal(sentDoor.status,200,sentDoor.text);
 assert.equal(count('/v2/orders'),shipmentsBefore+1);
 const destination=upstream().calls.filter(c=>c.path==='/v2/orders'&&c.method==='POST').at(-1).body.to_location;
 assert.equal(destination.code,415);assert.equal(destination.address,door.address);
 assert.equal(readOrder(door.id).addressParts.city,door.addressParts.city);
 console.log('Courier locality: ambiguous and changed destinations blocked before booking, exact quote and first shipment verified.');
 // Legacy orders: resolve by locality only and recheck the same ID before booking.
 const old=fixture('SM-FIAS').order;
 const region='Пермский край',city='г Березники',fias=crypto.randomUUID();
 const legacyDoor={...door,id:old.id,address:'618400, Пермский край, г Березники, ул Тестовая, д 1',
  addressParts:{...door.addressParts,postalCode:'618400',region,city}};
 db.prepare('DELETE FROM settings WHERE id=?').run('cdek-shipment-'+old.id);
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(legacyDoor),old.id);
 db.prepare('INSERT INTO settings VALUES(?,?)').run('dadata',JSON.stringify({token:'synthetic'}));
 change(s=>{
  s.suggestions=[{data:{region_with_type:region,city_with_type:city,city_fias_id:fias}}];
  s.cities=[{city:'Березники',code:1869567,fias_guid:crypto.randomUUID()},{city:'Березники',code:564,fias_guid:fias}];
 });
 const fq=await call('/api/cdek/calculate','logistic',{...doorInput,orderId:old.id});
 assert.equal(fq.status,200,fq.text);
 assert.equal(upstream().lastSuggestion.query,region+', '+city);
 assert.equal(upstream().calls.filter(c=>c.path==='/v2/location/cities').at(-1).fias,fias);
 assert.equal(upstream().calls.filter(c=>c.path==='/v2/calculator/tarifflist').at(-1).body.to_location.code,564);
 const fs=await call('/api/crm','logistic',{action:'selectCdekTariff',id:old.id,version:readOrder(old.id).version,quoteId:fq.data.quoteId,code:137});
 assert.equal(fs.status,200,fs.text);
 const book=()=>call(path,'logistic',{action:'create',orderId:old.id,version:readOrder(old.id).version,form:{shipmentPoint:'',deliveryPoint:'',senderAddress:'Synthetic warehouse',payment:'cod',deliveryCost:0}});
 const beforeFias=count('/v2/orders');
 change(s=>s.cities[1].fias_guid=crypto.randomUUID());
 assert.equal((await book()).status,400);
 assert.equal(count('/v2/orders'),beforeFias);
 change(s=>s.cities[1].fias_guid=fias);
 const booked=await book();
 assert.equal(booked.status,200,booked.text);
 const dest=upstream().calls.filter(c=>c.path==='/v2/orders'&&c.method==='POST').at(-1).body.to_location;
 assert.equal(dest.code,564);
 assert.equal(dest.address,legacyDoor.address);
 db.prepare("DELETE FROM settings WHERE id='dadata'").run();
 change(s=>s.cities=cityRows);
 console.log('FIAS: exact legacy quote, mismatched booking blocked, address preserved on export.');
 // Old cached two-copy PDFs are regenerated once, then reused for repeat and batch downloads.
 const printing=fixture('SYNTHETIC-PRINT');
 const previousPrint=shipment(printing.order.id);
 db.prepare('UPDATE settings SET data=? WHERE id=?').run(JSON.stringify({...previousPrint,printAt:new Date().toISOString()}),'cdek-shipment-'+printing.order.id);
 const printCalls=()=>upstream().calls.filter(c=>c.path==='/v2/print/orders'&&c.method==='POST');
 const beforePrint=printCalls().length;
 const printedPdf=await call(path,'logistic',{action:'print',orderId:printing.order.id});
 assert.equal(printedPdf.status,200,printedPdf.text);
 assert(printedPdf.text.startsWith('%PDF-'));
 assert.deepEqual(printCalls().at(-1).body,{orders:[{order_uuid:printing.uuid}],copy_count:1,type:'tpl_russia'});
 assert.equal(printCalls().length,beforePrint+1);
 assert.equal(shipment(printing.order.id).printCopyCount,1);
 assert.notEqual(shipment(printing.order.id).printId,previousPrint.printId);
 assert.equal((await call(path,'logistic',{action:'print',orderId:printing.order.id})).status,200);
 assert.equal(printCalls().length,beforePrint+1,'The new single-copy PDF is reused');
 console.log('Single-order CDEK printing passed: one copy, old cache renewal and repeated download.');
 // A quote keeps its tariff/PVZ when current routing selects a different account.
 const reroute=fixture('SM-REROUTE'),saved={...reroute.order,status:'packing',delivery:'cdek_pickup',shippedAt:undefined,cdekTransferredAt:undefined,cdekStatus:undefined,cdekTariff:{...reroute.order.cdekTariff,code:136,deliveryPoint:{code:'TEST-PVZ',address:'Saved pickup point'},params:{...reroute.order.cdekTariff.params,delivery:'cdek_pickup'}}};
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(saved),saved.id);
 db.prepare('DELETE FROM settings WHERE id=?').run('cdek-shipment-'+saved.id);
 db.prepare('INSERT INTO settings VALUES(?,?)').run('cdek-2',JSON.stringify({name:'Current routing account',clientId:'synthetic-client-2',clientSecret:'synthetic-secret-2'}));
 db.prepare('INSERT INTO settings VALUES(?,?)').run('cdek-routing',JSON.stringify({enabled:true,revision:'reroute',rules:[{id:'current',name:'Current rule',enabled:true,slot:2,from:'',to:'',departments:[],products:[],weekdays:[],period:'day',maxCount:1,maxAmount:null}]}));
 change(s=>s.points=[{code:'TEST-PVZ',status:'ACTIVE',is_handout:true,allowed_cod:true}]);
 r=await call(path,'logistic',{action:'create',orderId:saved.id,version:readOrder(saved.id).version,form:{shipmentPoint:'',deliveryPoint:'OTHER-PVZ',senderAddress:'Москва, ул. Складская, д. 1',payment:'cod',deliveryCost:0}});
 assert.equal(r.status,200,r.text);assert.equal(r.data.shipment.slot,2);assert.equal(r.data.shipment.account,'Current routing account');assert.equal(r.data.shipment.routingRuleId,'current');
 const sent=upstream().calls.filter(x=>x.path==='/v2/orders'&&x.method==='POST').at(-1).body;
 assert.equal(sent.tariff_code,136);assert.equal(sent.delivery_point,'TEST-PVZ');assert.equal(sent.packages[0].items[0].payment.value,100);
 assert.deepEqual(readOrder(saved.id).cdekTariff,saved.cdekTariff,'Saved quote is not rewritten');
 // Current limits still protect the actual destination account.
 const blocked=fixture('SM-QUOTA');db.prepare('DELETE FROM settings WHERE id=?').run('cdek-shipment-'+blocked.order.id);
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...blocked.order,status:'packing',shippedAt:undefined,cdekTransferredAt:undefined,cdekStatus:undefined}),blocked.order.id);
 const beforeQuota=upstream().calls.length;
 r=await call(path,'logistic',{action:'create',orderId:blocked.order.id,version:readOrder(blocked.order.id).version,form:{shipmentPoint:'',deliveryPoint:'',senderAddress:'Москва, ул. Складская, д. 1',payment:'cod',deliveryCost:0}});
 assert.equal(r.status,400);assert.match(r.data.error,/лимиты исчерпаны/);assert.equal(upstream().calls.length,beforeQuota);
 db.prepare("DELETE FROM settings WHERE id='cdek-routing'").run();
 console.log('Account changes do not require recalculation; current account, quota, saved tariff, PVZ and amounts verified.');
 // A CDEK read updates just the payable total and its journal entry.
 db.prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').run('total','итого',JSON.stringify({...product,id:'total',name:'ИТОГО'}));
 db.prepare('INSERT INTO stock_movements VALUES(?,?,?,?,?,?)').run('total-stock','total',100,'Test stock','admin',new Date().toISOString());
 const cod=fixture('SM-COD'),sync=(role,version=readOrder(cod.order.id).version)=>call(path,role,{orderId:cod.order.id,version,action:'syncAmount'});
 db.prepare("UPDATE orders SET data=json_set(data,'$.items',json(?)) WHERE id=?").run(JSON.stringify([{...cod.order.items[0],price:0},{name:'ИТОГО',quantity:1,price:100}]),cod.order.id);
 const allocation=()=>db.prepare('SELECT product_id,quantity FROM order_stock WHERE order_id=? ORDER BY product_id').all(cod.order.id);
 const previousAllocation=allocation();
 const journal=()=>db.prepare('SELECT data FROM events WHERE order_id=?').all(cod.order.id);
 const amountFields={packages:[{items:[{amount:2,payment:{value:4000}},{amount:1,payment:{value:2000}}]}],delivery_recipient_cost:{value:0}};
 change(s=>{s.orders[cod.uuid].amountFields=amountFields;});
 assert.equal((await sync('operator')).status,403);
 db.prepare("UPDATE employees SET data=json_set(data,'$.department','2') WHERE id='department_head'").run();
 assert.equal((await sync('department_head')).status,403);
 db.prepare("UPDATE employees SET data=json_set(data,'$.department','1') WHERE id='department_head'").run();
 r=await sync('department_head');assert.equal(r.status,200,r.text);assert.equal(r.data.changed,true);
 assert.deepEqual(readOrder(cod.order.id).items,[{name:product.name,quantity:1,price:0},{name:'ИТОГО',quantity:1,price:10000}]);
 assert.equal(readOrder(cod.order.id).status,'shipping');assert.equal(shipment(cod.order.id).uuid,cod.uuid);
 assert.equal(journal().length,1);assert.equal(JSON.parse(journal()[0].data).actorId,'department_head');
 for(const role of ['logistic','chief_logistic']){r=await sync(role);assert.equal(r.status,200,r.text);assert.equal(r.data.changed,false);}
 assert.equal(journal().length,1);assert.equal((await sync('logistic',1)).status,400);
 change(s=>{s.orders[cod.uuid].amountFields.delivery_recipient_cost.value=250;});
 r=await sync('logistic');assert.equal(r.status,200,r.text);assert.equal(readOrder(cod.order.id).items.at(-1).price,10250);
 change(s=>{delete s.orders[cod.uuid].amountFields.packages;});
 assert.equal((await sync('chief_logistic')).status,400);
 assert.equal(readOrder(cod.order.id).items.at(-1).price,10250);assert.equal(journal().length,2);
 change(s=>{s.orders[cod.uuid].amountFields={...amountFields,recipient_currency:'KZT'};});
 assert.equal((await sync('chief_logistic')).status,400);assert.equal(journal().length,2);assert.deepEqual(allocation(),previousAllocation);
 const legacyCod=fixture('LV-SYNC');
 db.prepare("UPDATE orders SET data=json_set(data,'$.items[0].quantity',3) WHERE id=?").run(legacyCod.order.id);
 db.prepare("DELETE FROM settings WHERE id=?").run('cdek-shipment-'+legacyCod.order.id);
 db.prepare("UPDATE orders SET data=json_set(data,'$.legacyLv',json(?)) WHERE id=?").run(JSON.stringify({track:'OLD-LV-SYNC',cdekOrderNumber:'old-reference'}),legacyCod.order.id);
 change(s=>{s.orders[legacyCod.uuid].amountFields=amountFields;s.orders[legacyCod.uuid].number='unrelated';});
 const legacySync=()=>call(path,'chief_logistic',{orderId:legacyCod.order.id,version:1,action:'syncAmount'});
 assert.equal((await legacySync()).status,400);
 change(s=>{s.orders[legacyCod.uuid].number='old-reference';});
 r=await legacySync();assert.equal(r.status,200,r.text);assert.deepEqual(readOrder(legacyCod.order.id).items,[{name:product.name,quantity:2,price:3333.33},{name:product.name,quantity:1,price:3333.34}]);
 // A network outage must not create a rejection; the next worker resumes after the web app stops.
 const background=fixture('SM-BACKGROUND');r=await remove(background.order.id);assert.equal(r.data.shipment.state,'deleting');
 change(s=>s.getFailureUuid=background.uuid);assert.equal((await worker()).failed,1);assert.equal(notices(background.order.id).length,0);assert.equal(readOrder(background.order.id).status,'shipping');
 change(s=>{delete s.getFailureUuid;s.orders[background.uuid].deletion='SUCCESSFUL';});
 server.kill('SIGTERM');await once(server,'exit');server=undefined;
 assert.equal((await worker()).completed,1);assert.equal(readOrder(background.order.id).status,'packing');assert.equal(notices(background.order.id).length,2);
 assert.equal((await worker()).checked,0);assert.equal(notices(background.order.id).length,2);
 console.log('Background and bell checks passed: no browser/server, pending, recovery, success/refusal, exact recipients, distinct retries, personal read history and no duplicates.');
 console.log('CDEK deletion HTTP passed: roles, async confirmation, rollback, stock, archive, quota, edits, same-number re-export, refusals, timeout and stale refresh.');
}catch(e){console.error(logs.slice(-6000));throw e;}finally{if(server){server.kill('SIGTERM');await once(server,'exit');}db.close();if(process.env.CDEK_TEST_KEEP)console.log("Preview fixture: "+dir);else rmSync(dir,{recursive:true,force:true});}
