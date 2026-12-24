import {groupCourierHistory} from '../lib/courier-rewards.ts';
import {applyPremiumStages,payPeriod,nextPremiumPreview} from '../lib/premium-ledger.ts';
import {orderFinancialGroup} from '../lib/order-premium-stage.ts';
import {premiumOrders} from '../lib/premium-orders.ts';
import {intercomScope} from '../lib/courier-intercom.ts';
import {checkedHandoff} from './confirmation-review-fixture.mjs';
import {packingStage,deliveryQueue} from '../lib/crm.ts';
import {operatorStats} from '../lib/operator-stats.ts';
import {confirmationStats} from '../lib/confirmation-stats.ts';
import {shipmentStats,shipmentDay} from '../lib/shipment-stats.ts';
import {pickupPointContext} from '../lib/order-pickup-point.ts';
import {addWeekdayMilliseconds} from '../lib/internal-timers.ts';
import {courierDeadline} from '../lib/courier.ts';
// Full API flow against temporary data; never uses the live CRM or carrier services.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {authSchema} from '../lib/auth-schema.ts';
import {inventorySQL} from '../lib/inventory-sql.ts';
import {hashPassword} from '../lib/auth-crypto.ts';
import {defaultOrderPolicy} from '../lib/order-policy.ts';
import {courierBalance,courierReminderNeedsAction} from '../lib/courier.ts';
const dir=mkdtempSync(join(tmpdir(),'crm-courier-')),db=new DatabaseSync(join(dir,'test.sqlite')),origin='https://crm.test',port='3098',base='http://127.0.0.1:'+port,password='synthetic-password-123';
let server,logs='';
try{
 db.exec(readFileSync(new URL('../drizzle/0000_cynical_monster_badoon.sql',import.meta.url),'utf8'));
 for(const sql of [...authSchema,...inventorySQL])db.exec(sql);
 const hash=await hashPassword(password),cookies={};
 for(const [id,role] of [['admin','admin'],['operator','operator'],['logistic','logistic'],['second','logistic'],['chief','chief_logistic'],['courier','courier'],['stranger','courier'],['head','department_head'],['foreign-head','department_head']]){
  const e={id,login:id,name:'Test '+id,alias:'',skLogin:'',role,department:role==='department_head'?(id==='head'?'1':'2'):['admin','operator'].includes(role)?'1':undefined,salary:0,bonus:0,version:1};db.prepare('INSERT INTO employees VALUES(?,?,1)').run(id,JSON.stringify(e));db.prepare('INSERT INTO auth_accounts VALUES(?,?,1)').run(id,hash);
 }
 db.prepare("INSERT INTO settings VALUES('main',?)").run(JSON.stringify({retentionDays:35}));
 db.prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').run('p','product',JSON.stringify({id:'p',name:'Product'}));db.prepare("INSERT INTO stock_movements VALUES('initial','p',100,'test','admin',?)").run(new Date().toISOString());
 server=spawn(process.execPath,[resolve('.next/standalone/server.js')],{env:{...process.env,CRM_RUNTIME:'miran',CRM_ORIGIN:origin,CRM_DATABASE_PATH:join(dir,'test.sqlite'),HOSTNAME:'127.0.0.1',PORT:port},stdio:['ignore','pipe','pipe']});server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
 let ready=false;for(let i=0;i<100;i++){try{await fetch(base+'/login');ready=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}assert.ok(ready,logs);
 async function call(actor,path='/api/crm',body,expected=200){const response=await fetch(base+path,{method:body?'POST':'GET',headers:{...(cookies[actor]?{cookie:cookies[actor]}:{}),...(body?{'Content-Type':'application/json',Origin:origin}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();assert.equal(response.status,expected,JSON.stringify(data));return {data,headers:response.headers};}
 for(const id of ['admin','operator','logistic','second','chief','courier','stranger','head','foreign-head']){const r=await call(id,'/api/auth/login',{login:id,password});cookies[id]=r.headers.get('set-cookie').split(';')[0];}
 const order=id=>{const r=db.prepare('SELECT data,version FROM orders WHERE id=?').get(id);return {...JSON.parse(r.data),version:r.version};};
 const stock=()=>db.prepare("SELECT available FROM product_stock WHERE id='p'").get().available;
 const hours=n=>new Date(Date.now()+n*3600000).toISOString();
 let count=0;
 async function create(){
  const r=await call('admin','/api/crm',{action:'createClient',baseType:'M',client:{name:'Test client '+(++count),phone:'+79990000'+String(count).padStart(3,'0'),city:'Москва',address:'125009, Москва, Тверская, дом 1',owner:'operator',source:'Synthetic'}});
  const c=r.data.state.clients.find(c=>c.name==='Test client '+count);
  const created=await call('operator','/api/crm',{action:'createOrder',clientId:c.id,delivery:'moscow_courier',items:[{name:'Product',quantity:1,price:10000}],addressConfirmed:true});
  const o=created.data.state.orders.find(o=>o.clientId===c.id);assert.equal(o.status,'draft');return o.id;
 }
 // Unrelated delivery-switch fixtures start with a previously selected PVZ; the selection API has its own HTTP suite.
 function fixturePickupPoint(id){const o=order(id);o.cdekPickupPoint={code:'TEST',address:'Test PVZ',workTime:'',context:pickupPointContext(o),by:'operator',selectedAt:new Date().toISOString()};db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(o),id);}
 async function act(id,actor,body,expected=200){const result=await call(actor,'/api/crm',{id,version:order(id).version,...(['transition','confirmByHead'].includes(body.action)?checkedHandoff(db,id):{}),...body},expected);return result.data;}
 async function receipt(id,title,amount,{visible=true,read=true}={}){
  const state=(await call('courier')).data,notices=state.reminders.filter(r=>r.kind==='courier-receipt'&&r.orderId===id);
  assert.equal(notices.length,1,'Receipt is delivered exactly once');const notice=notices[0];
  assert.equal(notice.title,title);assert.ok(notice.text.includes(amount+' ₽'));assert.ok(notice.text.includes('Test '));
  assert.equal(state.orders.some(o=>o.id===id),visible);assert.equal(courierReminderNeedsAction(notice,state.orders.find(o=>o.id===id)),false);
  assert.ok(!state.tasks.some(t=>t.orderId===id),"Completed receipt must not create a task");
  assert.ok(!(await call('stranger')).data.reminders.some(r=>r.id===notice.id));
  if(read){await call('courier','/api/crm',{action:'readReminder',id:notice.id});const seen=(await call('courier')).data.reminders.find(r=>r.id===notice.id);assert.ok(seen.readAt);assert.equal(courierReminderNeedsAction(seen,order(id)),false);}
  return notice.id;
 }
 const reward=(amount=600)=>({action:'saveOrder',changes:[{action:'saveCourierReward',amount}]});
 async function assembled(id){await act(id,'operator',{action:'transition',to:'confirm'});await act(id,'logistic',{action:'transition',to:'extra'},400);await act(id,'logistic',{action:'transition',to:'refused',reason:'No'},400);await act(id,'logistic',{action:'transition',to:'packing'});await act(id,'logistic',{action:'transition',to:'shipping',courierId:'courier'},400);await act(id,'logistic',reward());await act(id,'logistic',{action:'markPackingWaybill'});await act(id,'logistic',{action:'transition',to:'shipping',courierId:'courier'});assert.equal(order(id).status,'packing');assert.equal(order(id).shippedAt,undefined);}
 const reviewId=await create();
 await act(reviewId,'operator',{action:'transition',to:'confirm'});
 const reviewOrder=order(reviewId),reviewClient=reviewOrder.clientId;
 db.prepare("UPDATE clients SET data=json_set(data,'$.name','Тест Имя'),version=version+1 WHERE id=?").run(reviewClient);
 for(const fields of [{},{amountConfirmed:true,reviewedRecipient:'Старое Имя',incompleteNameConfirmed:true},{amountConfirmed:true,reviewedRecipient:'Тест Имя'}]){
  await call('logistic','/api/crm',{action:'transition',id:reviewId,version:reviewOrder.version,to:'packing',...fields},400);
  assert.equal(order(reviewId).version,reviewOrder.version);
 }
 await act(reviewId,'logistic',{action:'transition',to:'packing'});
 const withoutHouse=await create();const missingAddress={...order(withoutHouse),address:'Москва, ул. 7 Ноября',addressParts:{postalCode:'125009',region:'Москва',city:'Москва',street:'7 Ноября',house:'',flat:'15'}};
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(missingAddress),withoutHouse);
 const missingEvents=db.prepare('SELECT COUNT(*) n FROM events WHERE order_id=?').get(withoutHouse).n;
 for(const actor of ['operator','admin']){
  const response=await act(withoutHouse,actor,{action:'transition',to:'confirm',addressConfirmed:true},400);assert.match(response.error,/номер дома/);
 }
 assert.equal(order(withoutHouse).status,'draft');assert.equal(db.prepare('SELECT COUNT(*) n FROM events WHERE order_id=?').get(withoutHouse).n,missingEvents);
 console.log('Courier handoff HTTP: no house cannot be bypassed by admin or manual address confirmation; no status/history mutation.');
 const id=await create();await assembled(id);const before=stock();
 const handoffTitle='Передан курьеру · ожидает приёма посылки · заказ остаётся Принят';
 assert.ok(db.prepare("SELECT 1 FROM events WHERE order_id=? AND json_extract(data,'$.text') LIKE ?").get(id,handoffTitle+'%'));
 assert.equal(db.prepare("SELECT count(*) n FROM reminders WHERE json_extract(data,'$.orderId')=? AND json_extract(data,'$.title') LIKE ?").get(id,handoffTitle+'%').n,0);
 const privatePath='/api/courier-notes',setPrivate=(field,value,previous='')=>({orderId:id,field,value,previous});
 const originalOrder=order(id);
 await call('courier',privatePath,setPrivate('note','Use the side entrance'));
 await call('courier',privatePath,setPrivate('intercom','00#1*'));
 await call('courier',privatePath,setPrivate('note','stale replacement'),409);
 assert.deepEqual((await call('courier',privatePath)).data.sort((a,b)=>a.field.localeCompare(b.field)),[
  {orderId:id,field:'intercom',value:'00#1*',scope:intercomScope(originalOrder)},{orderId:id,field:'note',value:'Use the side entrance'}]);
 for(const role of ['logistic','operator','admin']){
  await call(role,privatePath,undefined,403);
  await call(role,privatePath,setPrivate('note','forbidden'),403);
 }
 await call('admin','/api/auth/impersonation',{action:'start',employeeId:'courier'});
 await call('admin',privatePath,undefined,403);
 await call('admin','/api/auth/impersonation',{action:'stop'});
 assert.deepEqual((await call('stranger',privatePath)).data,[]);
 await call('stranger',privatePath,setPrivate('note','not assigned'),409);
 db.prepare("UPDATE orders SET data=json_set(data,'$.courier.id','stranger') WHERE id=?").run(id);
 for(const actor of ['stranger','courier'])assert.deepEqual((await call(actor,privatePath)).data,[]);
 db.prepare("UPDATE orders SET data=json_set(data,'$.courier.id','courier') WHERE id=?").run(id);
 await call('courier',privatePath,setPrivate('note','','Use the side entrance'));
 assert.deepEqual((await call('courier',privatePath)).data,[{orderId:id,field:'intercom',value:'00#1*',scope:intercomScope(originalOrder)}]);
 assert.deepEqual(order(id),originalOrder);
 const corrected='123456, Москва, Тестовая улица, д. 5, кв. 2',addressChange={action:'courierWorkflow',operation:'editAddress',address:corrected,addressParts:{postalCode:'123456',region:'',city:'Москва',street:'Тестовая улица',house:'д. 5',flat:'кв. 2'}};
 const clientAddress=()=>db.prepare("SELECT json_extract(data,'$.address') AS address FROM clients WHERE id=?").get(originalOrder.clientId).address;
 const beforeAddress=clientAddress();
 await act(id,'stranger',addressChange,400);await act(id,'logistic',addressChange,400);
 await act(id,'courier',addressChange);
 assert.equal(order(id).address,corrected);assert.deepEqual(order(id).addressParts,addressChange.addressParts);
 assert.equal(order(id).status,originalOrder.status);assert.deepEqual(order(id).courier,originalOrder.courier);assert.equal(clientAddress(),beforeAddress);
 assert.equal(db.prepare("SELECT count(*) n FROM events WHERE order_id=? AND json_extract(data,'$.text') LIKE 'Курьер изменил адрес доставки%'").get(id).n,1);
 {
  const fields=async(actor='courier')=>(await call(actor,privatePath)).data;
  assert.deepEqual(await fields(),[],'An address edit hides the old code');
  await call('courier',privatePath,{...setPrivate('intercom','stale'),scope:intercomScope(originalOrder)},409);
  const source=order(id),scope=intercomScope(source);
  await call('courier',privatePath,{...setPrivate('intercom','002#'),scope});
  await call('courier',privatePath,setPrivate('note','Only this delivery'));
  const copies=[];
  function repeat(overrides={},delta=copies.length+1){
   const key='repeat-'+copies.length;
   const o={...source,id:key,createdAt:new Date(Date.parse(source.createdAt)+delta*1000).toISOString(),...overrides};
   db.prepare('INSERT INTO orders(id,client_id,data) VALUES(?,?,?)').run(key,o.clientId,JSON.stringify(o));
   copies.push(key);return key;
  }
  const next=repeat({address:corrected.toUpperCase().replaceAll(', ', ' ,  ')});
  repeat({addressParts:{...source.addressParts,flat:'кв. 3'}});
  repeat({address:corrected.replace('д. 5','д. 6')});
  repeat({clientId:reviewClient});
  repeat({courier:{...source.courier,id:'stranger'}});
  repeat({},-1);
  const inherited=async()=> (await fields()).filter(r=>r.orderId!==id);
  assert.deepEqual(await inherited(),[{orderId:next,field:'intercom',value:'002#',scope}]);
  assert.deepEqual(await fields('stranger'),[]);
  const update=(orderId,value,previous)=>call('courier',privatePath,{orderId,field:'intercom',value,previous,scope});
  await update(next,'009*','002#');
  await call('courier',privatePath,{orderId:next,field:'intercom',value:'stale',previous:'002#',scope},409);
  const third=repeat();
  assert.equal((await fields()).find(r=>r.orderId===third).value,'009*');
  await update(third,'','009*');
  const fourth=repeat();
  assert.ok(!(await fields()).some(r=>r.orderId===fourth||r.orderId===third),'Clearing suppresses older codes');
  const legacy=repeat({clientId:reviewClient});
  db.prepare("INSERT INTO courier_private_fields VALUES('courier',?,'intercom','013#')").run(legacy);
  const later=repeat({clientId:reviewClient});
  assert.equal((await fields()).find(r=>r.orderId===later).value,'013#');
  for(const key of copies){
   db.prepare('DELETE FROM courier_intercoms WHERE order_id=?').run(key);
   db.prepare('DELETE FROM courier_private_fields WHERE order_id=?').run(key);
   db.prepare('DELETE FROM orders WHERE id=?').run(key);
  }
  await call('courier',privatePath,setPrivate('note','','Only this delivery'));
  console.log('Private intercom: repeat orders, legacy codes, isolation, address changes, edits, conflicts and clearing passed.');
 }
 await call('courier','/api/crm',{...addressChange,id,version:originalOrder.version},400);
 await act(id,'courier',{action:'courierWorkflow',operation:'confirm'},400);
 await act(id,'stranger',{action:'courierAccept',confirmed:true},400);
 await act(id,'courier',{action:'courierAccept',confirmed:true});assert.equal(order(id).courier.phase,'confirmation');
 await act(id,'courier',{action:'contact',contact:'missed',reason:'No answer'},400);
 await act(id,'courier',{action:'contact',contact:'missed',reason:'No answer',due:hours(24)},400);
 await act(id,'courier',{action:'contact',contact:'missed',reason:'No answer',due:hours(-1)},400);
 const nextMinute=new Date(Math.ceil((Date.now()+60000)/60000)*60000).toISOString();
 if(new Date(Date.parse(nextMinute)+3*3600000).toISOString().slice(0,10)===new Date(Date.now()+3*3600000).toISOString().slice(0,10)){
  const r=await act(id,'courier',{action:'contact',contact:'missed',reason:'No answer',due:nextMinute});
  assert.equal(order(id).due,nextMinute);const reminder=r.state.reminders.find(r=>r.kind==='call'&&r.orderId===id);
  assert.ok(reminder);await call('courier','/api/crm',{action:'readReminder',id:reminder.id});
  const saved=(await call('courier')).data.reminders.find(r=>r.id===reminder.id);assert.ok(saved.readAt);assert.equal(courierReminderNeedsAction(saved,order(id)),true);
 }
 await act(id,'courier',{action:'courierOutcome',to:'redeemed',confirmed:true},400);
 await act(id,'logistic',{action:'contact',contact:'missed',reason:'Test'},400);
 await act(id,'courier',{action:'contact',contact:'callback',reason:'Later',due:new Date(Date.parse(courierDeadline(order(id)))+1000).toISOString()},400);
 await act(id,'courier',{action:'contact',contact:'callback',reason:'Later',due:hours(1)});
 for(const operation of ['toLogistic','requestPostpone','approvePostpone','rejectPostpone'])await act(id,'courier',{action:'courierWorkflow',operation,reason:'Test',at:hours(200)},400);
 await act(id,'courier',{action:'courierWorkflow',operation:'toOperator',reason:'Недозвон'});
 assert.equal(order(id).courier.phase,'operator');assert.equal(order(id).status,'rework');assert.equal(order(id).noAnswerDeadline,undefined);
 const inbox=(await call('operator')).data;assert.equal(inbox.tasks.filter(t=>t.orderId===id).length,1);
 await call('operator','/api/crm',{action:'readReminder',id:inbox.tasks.find(t=>t.orderId===id).id});
 assert.equal((await call('operator')).data.tasks.filter(t=>t.orderId===id).length,1,'Viewing a task does not complete it');
 assert.equal((await call('head')).data.tasks.filter(t=>t.orderId===id).length,1);
 assert.equal((await call('foreign-head')).data.tasks.filter(t=>t.orderId===id).length,0);assert.equal(order(id).contactAuthor,undefined);assert.equal(stock(),before);
 await act(id,'operator',{action:'contact',contact:'callback',reason:'Later',due:hours(1)});
 assert.ok((await call('operator')).data.reminders.some(r=>r.kind==='call'&&r.orderId===id&&!r.resolved));
 for(const employee of ['logistic','second','chief']){
  await act(id,employee,{action:'contact',contact:'callback',reason:'Later',due:hours(1)},400);
  await act(id,employee,{action:'courierWorkflow',operation:'confirm'},400);
  assert.ok(!(await call(employee)).data.reminders.some(r=>r.kind==='call'&&r.orderId===id&&!r.resolved));
 }
 await act(id,'operator',{action:'courierWorkflow',operation:'confirm'},400);
 await act(id,'operator',{action:'courierWorkflow',operation:'confirm',deliveryInstruction:{day:'2026-02-31',details:''}},400);
 await act(id,'operator',{action:'courierWorkflow',operation:'confirm',deliveryInstruction:{day:'2026-12-14',details:'Позвонить за час'}});assert.equal(order(id).courier.phase,'resume');assert.ok(!(await call('operator')).data.tasks.some(t=>t.orderId===id),'Handoff completes the operator task');
 assert.deepEqual((await call('courier')).data.orders.find(o=>o.id===id).courier.deliveryInstruction,{day:'2026-12-14',details:'Позвонить за час'});

 await act(id,'courier',{action:'courierAccept',confirmed:true},400);
 await act(id,'courier',{action:'courierWorkflow',operation:'resume'});
 await act(id,'courier',{action:'courierWorkflow',operation:'toOperator',reason:'Questions during delivery'});assert.equal(order(id).status,'rework');assert.equal(order(id).courier.atDoor,false);
 assert.ok((await call('operator')).data.reminders.some(r=>r.orderId===id&&r.title.includes('Возврат с доставки')));
 const working=order(id);working.courier.operatorStartedAt=addWeekdayMilliseconds(Date.now(),-2*3600000);working.reworkDeadline=hours(94);db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(working),id);
 await act(id,'operator',{action:'courierWorkflow',operation:'confirm',deliveryInstruction:{day:'2026-12-14',details:'Позвонить за час'}});assert.ok(Math.abs(order(id).courier.operatorBudgetMs-94*3600000)<10000);
 const remaining=order(id).courier.operatorBudgetMs;
 await act(id,'courier',{action:'courierWorkflow',operation:'resume'});
 await act(id,'courier',{action:'courierWorkflow',operation:'toOperator',reason:'One more question'});assert.equal(order(id).courier.operatorBudgetMs,remaining);
 await act(id,'operator',{action:'courierWorkflow',operation:'confirm',deliveryInstruction:{day:'2026-12-14',details:'Позвонить за час'}});await act(id,'courier',{action:'courierWorkflow',operation:'resume'});
 await act(id,'courier',{action:'courierOutcome',to:'redeemed',confirmed:true});assert.equal(stock(),before);
 const paidAssignment=order(id).courier;
 await act(id,'courier',{...addressChange,address:corrected.replace('кв. 2','кв. 3'),addressParts:{...addressChange.addressParts,flat:'кв. 3'}});
 assert.equal(order(id).status,'redeemed');assert.deepEqual(order(id).courier,paidAssignment);
 await act(id,'logistic',{action:'receivePayment'});await act(id,'logistic',{action:'receivePayment'},400);
 const moneyReceipt=await receipt(id,'Деньги приняты логистом',10000,{read:false});
 assert.equal(db.prepare('SELECT amount FROM cash_operations WHERE order_id=?').get(id).amount,1000000);
 // Editable price/address while operator works: custody follows amount, physical contents stay locked.
 const editId=await create();await assembled(editId);await act(editId,'courier',{action:'courierAccept',confirmed:true});await act(editId,'courier',{action:'courierWorkflow',operation:'toOperator',reason:'Change order'});
 const editStock=stock(),editableVersion=order(editId).version;
 const edit={action:'updateOrder',items:[{name:'Product',quantity:1,price:9000}],address:'125009, Москва, Тверская, дом 2',comment:'New price and address',addressConfirmed:true};
 await act(editId,'operator',edit);assert.equal(order(editId).courier.amount,9000);assert.equal(courierBalance([order(editId)],'courier').parcels,9000);assert.equal(stock(),editStock);
 assert.equal(JSON.parse(db.prepare('SELECT data FROM clients WHERE id=?').get(order(editId).clientId).data).address,edit.address);
 assert.ok((await call('courier')).data.reminders.some(r=>r.orderId===editId&&r.title.includes('9000')));
 await act(editId,'operator',{...edit,version:editableVersion},400);
 await act(editId,'operator',{...edit,items:[{name:'Product',quantity:2,price:9000}]},400);
 await act(editId,'operator',{...edit,delivery:'russian_post'},400);
 await act(editId,'logistic',edit,400);
 await act(editId,'operator',{action:'courierWorkflow',operation:'requestRepack',reason:'Add one more item'});
 for(const e of ['logistic','second','chief'])assert.ok((await call(e)).data.reminders.some(r=>r.orderId===editId&&r.title.includes('запросил пересборку')));
 await act(editId,'operator',{action:'courierWorkflow',operation:'confirm'},400);
 await act(editId,'courier',{action:'courierWorkflow',operation:'recall',reason:'Invalid'},400);
 await act(editId,'logistic',{action:'courierWorkflow',operation:'recall',reason:'Add one more item'});
 const recallBudget=order(editId).courier.operatorBudgetMs;assert.equal(order(editId).courier.phase,'recall');assert.equal(stock(),editStock);
 await act(editId,'operator',edit,400);await act(editId,'logistic',{action:'courierWorkflow',operation:'receiveRecall',confirmed:true},400);
 await act(editId,'courier',{action:'courierOutcome',to:'redeemed',confirmed:true},400);
 await act(editId,'courier',{action:'courierWorkflow',operation:'returnRecall'},400);
 await act(editId,'courier',{action:'courierWorkflow',operation:'returnRecall',confirmed:true});
 assert.equal(order(editId).courier.phase,'recall_returned');assert.equal(courierBalance([order(editId)],'courier').parcels,9000);assert.equal(stock(),editStock);
 await act(editId,'logistic',{action:'transition',to:'rework',returnKind:'refusal',reason:'Client refuses'},400);
 await act(editId,'logistic',{action:'markPackingWaybill'},400);
 await act(editId,'chief',{action:'courierWorkflow',operation:'receiveRecall',confirmed:true});
 assert.equal(order(editId).courier,undefined);assert.equal(order(editId).status,'packing');assert.equal(order(editId).packingWaybillAt,undefined);assert.equal(stock(),editStock);assert.equal(courierBalance([order(editId)],'courier').parcels,0);
 assert.ok((await call('operator')).data.reminders.some(r=>r.orderId===editId&&r.title.includes('принял отозванную')));
 await act(editId,'chief',{action:'courierWorkflow',operation:'receiveRecall',confirmed:true},400);
 await receipt(editId,'Посылка принята на пересборку',9000,{visible:false});
 await act(editId,'courier',{action:'courierAccept',confirmed:true},400);
 await act(editId,'logistic',{action:'transition',to:'rework'},400);
 await act(editId,'logistic',{action:'transition',to:'rework',returnKind:'refusal',reason:'Клиент отказывается'});
 assert.equal(order(editId).status,'rework');assert.equal(stock(),editStock);assert.equal(order(editId).courierRecall.operatorBudgetMs,recallBudget);
 assert.ok((await call('operator')).data.reminders.some(r=>r.orderId===editId&&r.title.includes('После пересборки')));
 await act(editId,'logistic',{action:'transition',to:'packing'},400);
 await act(editId,'operator',{action:'transition',to:'confirm',finalHandoffConfirmed:true},400);
 await act(editId,'operator',{action:'transition',to:'packing'},400);
 await act(editId,'operator',{action:'contact',contact:'callback',reason:'Discuss refusal',due:hours(1)});
 await act(editId,'logistic',{action:'contact',contact:'callback',reason:'Wrong owner',due:hours(1)},400);
 await act(editId,'logistic',{action:'markPackingWaybill'},400);
 await act(editId,'operator',{...edit,items:[{name:'Product',quantity:2,price:9000}]});assert.equal(stock(),editStock-1);assert.ok(order(editId).courierRepackRequest.completedAt);
 assert.ok((await call('logistic')).data.reminders.some(r=>r.orderId===editId&&r.title.includes('правки для пересборки сохранены')));
 const afterRework=order(editId);afterRework.courierRecall.operatorStartedAt=addWeekdayMilliseconds(Date.now(),-2*3600000);afterRework.reworkDeadline=new Date(Date.now()+recallBudget-2*3600000).toISOString();db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(afterRework),editId);
 await act(editId,'operator',{action:'transition',to:'packing'});
 const repackedBudget=order(editId).courierRecall.operatorBudgetMs;assert.ok(Math.abs(repackedBudget-(recallBudget-2*3600000))<10000);assert.equal(order(editId).reworkDeadline,undefined);assert.equal(order(editId).packingWaybillAt,undefined);
 await act(editId,'logistic',{action:'markPackingWaybill'});
 await act(editId,'operator',edit,400);
 await act(editId,'logistic',{action:'transition',to:'shipping',courierId:'courier'});assert.equal(order(editId).courier.amount,18000);assert.equal(order(editId).courier.operatorBudgetMs,repackedBudget);
 await act(editId,'courier',{action:'courierAccept',confirmed:true});assert.equal(order(editId).courier.phase,'confirmation');
 await act(editId,'courier',{action:'courierWorkflow',operation:'confirm'});await act(editId,'courier',{action:'courierOutcome',to:'redeemed',confirmed:true});
 await act(editId,'operator',edit,400);await act(editId,'admin',edit,400);await act(editId,'logistic',{action:'receivePayment'});assert.equal(db.prepare('SELECT amount FROM cash_operations WHERE order_id=?').get(editId).amount,1800000);
 // Before physical acceptance, recall immediately resets to assembly and an obsolete courier click cannot win.
 const pendingId=await create();await assembled(pendingId);const pendingVersion=order(pendingId).version;
 await act(pendingId,'logistic',{action:'courierWorkflow',operation:'recall',reason:'Wrong handoff'});assert.equal(order(pendingId).courier,undefined);assert.equal(order(pendingId).packingWaybillAt,undefined);
 await act(pendingId,'courier',{action:'courierAccept',confirmed:true,version:pendingVersion},400);
 await act(pendingId,'logistic',{action:'transition',to:'rework',returnKind:'refusal',reason:'Not physically recalled'},400);
 // At the warehouse, cancellation and expiry release stock once without another courier receipt.
 for(const expire of [false,true]){
  const cancelledId=await create();await assembled(cancelledId);await act(cancelledId,'courier',{action:'courierAccept',confirmed:true});
  await act(cancelledId,'logistic',{action:'courierWorkflow',operation:'recall',reason:'Repack'});await act(cancelledId,'courier',{action:'courierWorkflow',operation:'returnRecall',confirmed:true});await act(cancelledId,'logistic',{action:'courierWorkflow',operation:'receiveRecall',confirmed:true});
  await act(cancelledId,'chief',{action:'transition',to:'rework',returnKind:'refusal',reason:'Client refuses'});const reservedStock=stock();
  if(expire){const expired=order(cancelledId);expired.reworkDeadline=hours(-1);expired.courierRecall.operatorStartedAt=hours(-169);db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(expired),cancelledId);await call('operator');}
  else await act(cancelledId,'operator',{action:'transition',to:'refused',reason:'Client confirmed refusal'});
  assert.equal(order(cancelledId).status,'refused');assert.equal(stock(),reservedStock+1);assert.equal(courierBalance([order(cancelledId)],'courier').total,0);
  await act(cancelledId,'operator',{action:'transition',to:'refused',reason:'Duplicate'},400);await act(cancelledId,'logistic',{action:'returnToWarehouse'},400);await call('operator');assert.equal(stock(),reservedStock+1);
 }
 // Logistics extra confirmation is dropped only on a switch to Moscow, not on the first confirmation.
 for(const from of ['russian_post','cdek_pickup']){
  const switchId=await create();await act(switchId,'operator',{action:'updateOrder',delivery:from,...(from==='russian_post'?{postalReason:'unavailable'}:{}),items:order(switchId).items,addressConfirmed:true});if(from==='cdek_pickup')fixturePickupPoint(switchId);await act(switchId,'operator',{action:'transition',to:'confirm'});
  await act(switchId,'logistic',{action:'transition',to:'extra'},400);await act(switchId,'logistic',{action:'transition',to:'check'});await act(switchId,'logistic',{action:'transition',to:'packing'},400);await act(switchId,'admin',{action:'transition',to:'extra'});const scheduled=order(switchId);assert.equal(scheduled.contact,'callback');assert.equal(scheduled.confirmationStartedAt,scheduled.extraCallbackAt);assert.equal(scheduled.due,scheduled.extraCallbackAt);assert.equal(new Date(scheduled.due).toISOString().slice(11,16),'06:00');
  await act(switchId,'logistic',{action:'contact',contact:'callback',reason:'Later',due:hours(1)});
  const action=from==='russian_post'?{action:'updateDelivery',delivery:'moscow_courier'}:{action:'updateOrder',delivery:'moscow_courier',addressConfirmed:true};
  await act(switchId,'logistic',action);const switched=order(switchId);assert.equal(switched.status,'packing');assert.equal(switched.extra,false);assert.equal(switched.due,'');assert.equal(switched.noAnswerDeadline,undefined);assert.equal(switched.confirmationStartedAt,undefined);assert.equal(switched.packingWaybillAt,undefined);assert.equal(switched.deliveryChange.to,'moscow_courier');
  await act(switchId,'logistic',reward());await act(switchId,'logistic',{action:'markPackingWaybill'});await act(switchId,'logistic',{action:'transition',to:'shipping',courierId:'courier'});await act(switchId,'courier',{action:'courierAccept',confirmed:true});assert.equal(order(switchId).courier.phase,'confirmation');
 }
 const firstId=await create();
 await act(firstId,'operator',{action:'updateOrder',delivery:'russian_post',items:order(firstId).items,addressConfirmed:true},400);
 assert.equal(order(firstId).delivery,'moscow_courier');
 await act(firstId,'operator',{action:'updateOrder',delivery:'russian_post',postalReason:'refused',items:order(firstId).items,addressConfirmed:true});assert.equal(order(firstId).postalReason,'refused');await act(firstId,'operator',{action:'transition',to:'confirm'});await act(firstId,'logistic',{action:'updateDelivery',delivery:'moscow_courier'});assert.equal(order(firstId).status,'confirm');assert.equal(order(firstId).postalReason,undefined);
 console.log('Courier recall/repack, guarded editing, stale clicks, custody, price/stock/cash and delivery-switch regressions passed.');
 // Department heads share the existing confirmation flow, never the courier's own stage.
 for(const [delivery,to] of [['cdek_pickup','check'],['russian_post','check'],['moscow_courier','packing']]){
  const headId=await create();await act(headId,'operator',{action:'updateOrder',delivery,...(delivery==='russian_post'?{postalReason:'unavailable'}:{}),items:order(headId).items,addressConfirmed:true});if(delivery==='cdek_pickup')fixturePickupPoint(headId);await act(headId,'operator',{action:'transition',to:'confirm'});
  assert.ok(!(await call('head')).data.tasks.some(t=>t.orderId===headId));assert.ok(!(await call('foreign-head')).data.tasks.some(t=>t.orderId===headId));
  await act(headId,'foreign-head',{action:'transition',to},403);
  const token=crypto.randomUUID();assert.equal((await call('head','/api/order-access',{orderId:headId,token,action:'acquire'})).data.editable,true);
  assert.equal((await call('logistic','/api/order-access',{orderId:headId,token:crypto.randomUUID(),action:'acquire'})).data.editable,false);
  await act(headId,'logistic',{action:'transition',to},409);
  const started=order(headId).confirmationStartedAt,deadline=order(headId).noAnswerDeadline;
  await act(headId,'head',{action:'contact',contact:'missed',reason:'No answer'});assert.equal(order(headId).contactAuthor.role,'department_head');
  await act(headId,'head',{action:'contact',contact:'callback',reason:'Later',due:new Date(Date.parse(order(headId).noAnswerDeadline)+1000).toISOString()},400);
  await act(headId,'head',{action:'contact',contact:'callback',reason:'Later',due:hours(-1)},400);
  await act(headId,'head',{action:'contact',contact:'callback',reason:'Later',due:hours(1)});assert.equal(order(headId).confirmationStartedAt,started);assert.equal(order(headId).noAnswerDeadline,deadline);
  await act(headId,'head',{action:'updateOrder',items:order(headId).items,comment:'Forbidden edit',addressConfirmed:true},400);
  if(to==='packing'){await act(headId,'head',{action:'transition',to},400);assert.equal(order(headId).status,'confirm');}
  await act(headId,'head',{action:'confirmByHead',clientConfirmed:true},400);await act(headId,'head',{action:'contact',contact:'missed',reason:'No answer'});await act(headId,'head',{action:'confirmByHead'},400);await act(headId,'head',{action:'confirmByHead',clientConfirmed:true,amountConfirmed:false},400);await act(headId,'head',{action:'confirmByHead',clientConfirmed:true,incompleteNameConfirmed:false});assert.equal(order(headId).status,to);assert.equal(order(headId).confirmationAuthor.id,'head');assert.equal(order(headId).manager,'operator');assert.equal(order(headId).deliveryConfirmationAuthor?.id,'head');
  await call('head','/api/order-access',{orderId:headId,token,action:'release'});
  if(to==='extra'){await act(headId,'head',{action:'transition',to:'packing'},400);assert.equal(order(headId).status,'extra');await act(headId,'head',{action:'contact',contact:'missed',reason:'No answer'});await act(headId,'head',{action:'confirmByHead',clientConfirmed:true});assert.equal(order(headId).status,'packing');assert.equal(order(headId).deliveryConfirmationAuthor.id,'head');}
  else if(to==='check'){await act(headId,'head',{action:'transition',to:'packing'},400);const consent=order(headId).deliveryConfirmationAuthor;const pendingStats=await call('head','/api/operator-statistics?section=confirmation&scope=own&actorId=head');assert.ok(pendingStats.data.rows.every(row=>!row.orderIds.includes(headId)));await act(headId,'admin',{action:'transition',to:'packing'});assert.deepEqual(order(headId).deliveryConfirmationAuthor,consent);assert.equal(order(headId).deliveryPackingAt,order(headId).updatedAt);assert.ok(Date.parse(order(headId).deliveryPackingAt)>Date.parse(consent.at));if(delivery==='russian_post'){assert.equal(deliveryQueue(order(headId),'post'),true);assert.equal(deliveryQueue(order(headId),'shipping'),false);assert.equal(packingStage(order(headId)),'new');}}
  else await act(headId,'head',{action:'markPackingWaybill'},400);
 }
 // Returned confirmation orders can be corrected and confirmed without another logistics call.
 for(const delivery of ['cdek_pickup','cdek_courier','moscow_courier','russian_post']){
  const rid=await create();await act(rid,'operator',{action:'updateOrder',delivery,...(delivery==='russian_post'?{postalReason:'unavailable'}:{}),items:order(rid).items,addressConfirmed:true});if(delivery==='cdek_pickup')fixturePickupPoint(rid);
  await act(rid,'operator',{action:'transition',to:'confirm'});await act(rid,'logistic',{action:'transition',to:'rework',returnKind:'clarification',reason:'Check address'});
  const unchanged=JSON.stringify(order(rid));
  await act(rid,'operator',{action:'confirmByHead',clientConfirmed:true,correctionsConfirmed:true},400);
  await act(rid,'foreign-head',{action:'confirmByHead',clientConfirmed:true,correctionsConfirmed:true},403);
  await act(rid,'head',{action:'confirmByHead',clientConfirmed:true},400);
  assert.equal(JSON.stringify(order(rid)),unchanged);
  await act(rid,'head',{action:'confirmByHead',clientConfirmed:true,correctionsConfirmed:true});
  assert.equal(order(rid).status,delivery!=='moscow_courier'?'check':'packing');assert.equal(order(rid).confirmationAuthor.id,'head');assert.equal(order(rid).reworkDeadline,undefined);
  assert.ok(db.prepare('SELECT data FROM events WHERE order_id=?').all(rid).some(r=>JSON.parse(r.data).text.includes('Check address')));
 }
 const requestId=await create();await act(requestId,'operator',{action:'transition',to:'confirm'});
 await act(requestId,'head',{action:'requestOrderEdit',reason:'Correct recipient'});assert.equal(order(requestId).editRequest.status,'pending');
 await act(requestId,'head',{action:'confirmByHead',clientConfirmed:true},400);
 await act(requestId,'logistic',{action:'resolveOrderEdit',requestId:order(requestId).editRequest.id,decision:'edit'});
 await act(requestId,'head',{action:'confirmByHead',clientConfirmed:true,correctionsConfirmed:true},400);
 await act(requestId,'head',{action:'updateOrder',items:order(requestId).items,addressConfirmed:true});
 await act(requestId,'head',{action:'confirmByHead',clientConfirmed:true,correctionsConfirmed:true});assert.equal(order(requestId).editRequest.status,'completed');assert.equal(order(requestId).status,'packing');
 // Ordinary logistics returns resolve a saved request too; moving stages alone keeps it actionable.
 for(const actor of ['operator','head']){
  const id=await create();await act(id,'operator',{action:'transition',to:'confirm'});
  await act(id,'head',{action:'requestOrderEdit',reason:'Correct amount'});
  await act(id,'logistic',{action:'transition',to:'rework',returnKind:'clarification',reason:'Correct amount'});
  assert.equal(order(id).editRequest.status,'pending');
  await act(id,actor,{action:'updateOrder',items:[{name:'Product',quantity:1,price:14500}],addressConfirmed:true});
  assert.ok(order(id).editRequest.savedAt);
  await act(id,actor,actor==='head'?{action:'confirmByHead',clientConfirmed:true,correctionsConfirmed:true}:{action:'transition',to:'confirm'});
  assert.equal(order(id).editRequest.status,'completed');assert.ok(order(id).editRequest.completedAt);
 }
 const movedRequest=await create();await act(movedRequest,'operator',{action:'updateOrder',delivery:'russian_post',postalReason:'refused',items:order(movedRequest).items,addressConfirmed:true});
 await act(movedRequest,'operator',{action:'transition',to:'confirm'});
 await act(movedRequest,'head',{action:'requestOrderEdit',reason:'Correct recipient'});
 await act(movedRequest,'logistic',{action:'transition',to:'check'});
 assert.equal(order(movedRequest).editRequest.status,'pending');assert.equal(order(movedRequest).editRequest.from,'check');
 await act(movedRequest,'admin',{action:'transition',to:'packing'});
 assert.equal(order(movedRequest).editRequest.status,'pending');assert.equal(order(movedRequest).editRequest.from,'packing');
 await act(movedRequest,'logistic',{action:'resolveOrderEdit',requestId:order(movedRequest).editRequest.id,decision:'edit'});
 assert.equal(order(movedRequest).editRequest.status,'editing');
 await act(movedRequest,'head',{action:'updateOrder',items:order(movedRequest).items,addressConfirmed:true});
 await act(movedRequest,'head',{action:'confirmByHead',clientConfirmed:true,correctionsConfirmed:true});
 assert.equal(order(movedRequest).status,'packing');assert.equal(order(movedRequest).editRequest.status,'completed');
 const ownConfirmations=await call('head','/api/operator-statistics?section=confirmation&actorId=head&scope=own');
 assert.ok(ownConfirmations.data.rows.some(row=>row.id==='head'&&row.confirmed>=2&&row.orderIds.length===row.confirmed));
 const summaryConfirmations=await call('head','/api/operator-statistics?section=confirmation&actorId=head');
 assert.ok(summaryConfirmations.data.rows.every(row=>!('orderIds' in row)&&!('orders' in row)));
 const cancelId=await create();await act(cancelId,'operator',{action:'transition',to:'confirm'});const cancelStock=stock();
 await act(cancelId,'head',{action:'transition',to:'refused',reason:' '},400);
 await act(cancelId,'head',{action:'transition',to:'refused',reason:'Client refused'});assert.equal(order(cancelId).cancellationAuthor.role,'department_head');assert.equal(stock(),cancelStock+1);
 const reworkId=await create();await act(reworkId,'operator',{action:'transition',to:'confirm'});await act(reworkId,'logistic',{action:'transition',to:'rework',returnKind:'refusal',reason:'Question'});
 const lease=crypto.randomUUID();await call('operator','/api/order-access',{orderId:reworkId,token:lease,action:'acquire'});
 await act(reworkId,'head',{action:'contact',contact:'missed',reason:'No answer'},409);await call('head','/api/mainsms',{action:'send',orderId:reworkId},409);await call('operator','/api/order-access',{orderId:reworkId,token:lease,action:'release'});
 const deadline=order(reworkId).reworkDeadline;await act(reworkId,'head',{action:'contact',contact:'callback',reason:'Discuss',due:hours(1)});assert.equal(order(reworkId).reworkDeadline,deadline);
 await act(reworkId,'head',{action:'contact',contact:'callback',reason:'Too late',due:new Date(Date.parse(order(reworkId).reworkDeadline)+1000).toISOString()},400);
 await act(reworkId,'head',{action:'transition',to:'confirm',finalHandoffConfirmed:true});assert.equal(order(reworkId).confirmationAuthor.id,'head');assert.equal(order(reworkId).round,2);
 for(const cancel of [false,true]){
  const headId=await create();await assembled(headId);await act(headId,'courier',{action:'courierAccept',confirmed:true});
  await act(headId,'head',{action:'courierWorkflow',operation:'confirm'},400);await act(headId,'head',{action:'transition',to:'refused',reason:'Forbidden'},400);
  await act(headId,'courier',{action:'courierWorkflow',operation:'toOperator',reason:'Questions'});
  const acceptedAt=order(headId).courier.acceptedAt,budget=order(headId).courier.operatorBudgetMs,reserve=stock();
  await act(headId,'head',{action:'contact',contact:'missed',reason:'Calling'});assert.equal(order(headId).courier.operatorBudgetMs,budget);
  if(cancel){
   await act(headId,'head',{action:'transition',to:'refused',reason:'Client refused'});assert.equal(order(headId).cancellationAuthor.id,'head');assert.equal(order(headId).shippedAt,undefined);const physicalDay=shipmentDay(order(headId));assert.ok(physicalDay);const countPhysical=()=>shipmentStats({employees:[{id:'operator',role:'operator',login:'operator'}],orders:[order(headId)]},{role:'admin'},physicalDay,physicalDay)[0];assert.equal(countPhysical().sentMoscow,1);assert.equal(countPhysical().returned,0);assert.equal(stock(),reserve);assert.equal(order(headId).courier.acceptedAt,acceptedAt);
   await act(headId,'head',{action:'returnToWarehouse'},400);await act(headId,'logistic',{action:'returnToWarehouse'});assert.equal(order(headId).status,'returned');assert.equal(order(headId).returnedAt,order(headId).warehouseReturnedAt);assert.equal(countPhysical().sentMoscow,1);assert.equal(countPhysical().returned,1);assert.equal(stock(),reserve+1);
  }else{
   await act(headId,'head',{action:'courierWorkflow',operation:'confirm',deliveryInstruction:{day:'2026-12-14',details:'Позвонить за час'}});assert.equal(order(headId).courier.phase,'resume');assert.equal(order(headId).courier.confirmedBy,'department_head');assert.equal(order(headId).deliveryConfirmationAuthor.id,'head');assert.equal(order(headId).confirmationAuthor.id,'head');assert.equal(order(headId).courier.acceptedAt,acceptedAt);assert.equal(stock(),reserve);assert.ok(order(headId).courier.operatorBudgetMs<=budget);
   await act(headId,'courier',{action:'courierAccept',confirmed:true},400);await act(headId,'courier',{action:'courierWorkflow',operation:'resume'});
  }
 }
 console.log('Department scope, head marks, unchanged timers, shared editing leases, cancellation stock and exclusive courier confirmation passed.');
 // An existing pending logistic request is transferred to the operator without another physical acceptance.
 const legacyId=await create();await assembled(legacyId);await act(legacyId,'courier',{action:'courierAccept',confirmed:true});
 const legacy=order(legacyId),legacyStock=stock();legacy.courier.phase='logistic';legacy.courier.workHours=null;legacy.courier.operatorBudgetMs=4*3600000;legacy.courier.postponement={state:'pending',at:hours(200),reason:'Old request',requestedAt:hours(-1)};
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(legacy),legacyId);
 const migratedState=(await call('operator')).data,migrated=order(legacyId);
 assert.equal(migrated.status,'rework');assert.equal(migrated.courier.phase,'operator');assert.equal(migrated.courier.postponement.state,'rejected');assert.equal(migrated.courier.operatorBudgetMs,4*3600000);assert.equal(stock(),legacyStock);
 assert.ok(migratedState.reminders.some(r=>r.orderId===legacyId&&r.title.includes('Заказ передан оператору')));
 await call('operator');assert.equal(order(legacyId).version,migrated.version);
 await act(legacyId,'operator',{action:'courierWorkflow',operation:'confirm',deliveryInstruction:{day:'2026-12-14',details:'Позвонить за час'}});await act(legacyId,'courier',{action:'courierWorkflow',operation:'resume'});
 // Expired confirmation returns work, expired shared budget cancels sale but keeps the parcel reserved.
 const returnedId=await create();await assembled(returnedId);await act(returnedId,'courier',{action:'courierAccept',confirmed:true});
 const accepted=order(returnedId);accepted.courier.workStartedAt=addWeekdayMilliseconds(Date.now(),-49*3600000);db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(accepted),returnedId);await call('operator');assert.equal(order(returnedId).status,'rework');
 const reserved=stock(),rework=order(returnedId);rework.reworkDeadline=hours(-1);rework.courier.operatorStartedAt=hours(-169);db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(rework),returnedId);await call('courier');assert.equal(order(returnedId).status,'refused');assert.equal(stock(),reserved);
 await act(returnedId,'courier',{action:'returnToWarehouse'},403);await act(returnedId,'logistic',{action:'returnToWarehouse'});assert.equal(order(returnedId).status,'returned');assert.equal(order(returnedId).returnedAt,order(returnedId).warehouseReturnedAt);assert.equal(stock(),reserved+1);await act(returnedId,'logistic',{action:'returnToWarehouse'},400);
 await receipt(returnedId,'Возврат принят на склад',10000);
 // Explicit doorstep refusal: two human decisions, no timer-driven cancellation.
 for(const result of ['deliver','return']){
  const doorId=await create();await assembled(doorId);
  await act(doorId,'courier',{action:'courierAccept',confirmed:true});
  await act(doorId,'courier',{action:'courierWorkflow',operation:'doorRefusal',reason:'Клиент отказывается',confirmed:true},400);
  await act(doorId,'courier',{action:'courierWorkflow',operation:'confirm'});
  await act(doorId,'courier',{action:'courierWorkflow',operation:'doorRefusal',reason:'Клиент отказывается'},400);
  await act(doorId,'courier',{action:'courierWorkflow',operation:'doorRefusal',reason:'Клиент отказывается',confirmed:true});
  const reserve=stock(),opened=order(doorId),door=opened.courier.doorRefusal;
  assert.equal(opened.status,'rework');assert.equal(opened.courier.atDoor,true);
  assert.equal(Date.parse(door.claimDueAt)-Date.parse(door.at),120000);assert.equal(Date.parse(door.decisionDueAt)-Date.parse(door.at),600000);
  for(const who of ['operator','head','courier'])assert.ok((await call(who)).data.reminders.some(r=>r.kind==='courier-door'&&r.orderId===doorId&&!r.resolved));
  for(const who of ['admin','foreign-head','stranger','logistic'])assert.ok(!(await call(who)).data.reminders.some(r=>r.kind==='courier-door'&&r.orderId===doorId));
  await act(doorId,'foreign-head',{action:'courierWorkflow',operation:'claimDoor'},403);
  await act(doorId,'head',{action:'updateOrder',comment:'Not an edit permission'},400);
  await act(doorId,'operator',{action:'courierWorkflow',operation:'resolveDoor',result,confirmed:true},400);
  for(const body of [{action:'contact',contact:'missed',reason:'No answer'},{action:'contact',contact:'callback',reason:'Later',due:hours(1)},{action:'transition',to:'refused',reason:'No'},{action:'courierWorkflow',operation:'confirm'},{action:'courierWorkflow',operation:'requestRepack',reason:'Change product'}])await act(doorId,'operator',body,400);
  await act(doorId,'logistic',{action:'courierWorkflow',operation:'recall',reason:'Recall'},400);
  await act(doorId,'courier',{action:'courierOutcome',to:'returned',reason:'No',confirmed:true},400);
  const waiting=(await call('operator')).data.reminders.find(r=>r.kind==='courier-door'&&r.orderId===doorId&&!r.resolved);
  await call('operator','/api/crm',{action:'readReminder',id:waiting.id});assert.ok(!(await call('operator')).data.reminders.find(r=>r.id===waiting.id).resolved);
  await act(doorId,'operator',{action:'courierWorkflow',operation:'claimDoor'});
  assert.equal((await call('courier')).data.orders.find(o=>o.id===doorId).courier.doorRefusal.claimedName,'Test operator');
  const oldVersion=order(doorId).version;
  await act(doorId,'head',{action:'courierWorkflow',operation:'claimDoor'});
  await call('operator','/api/crm',{action:'courierWorkflow',operation:'resolveDoor',id:doorId,version:oldVersion,result,confirmed:true},400);
  await act(doorId,'operator',{action:'courierWorkflow',operation:'resolveDoor',result,confirmed:true},400);
  const overdue=order(doorId);overdue.courier.doorRefusal.decisionDueAt=hours(-1);overdue.reworkDeadline=hours(-1);overdue.courier.operatorStartedAt=hours(-169);db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify(overdue),doorId);
  const late=(await call('head')).data;assert.equal(order(doorId).status,'rework');assert.equal(stock(),reserve);
  assert.ok(late.reminders.some(r=>r.kind==='courier-door'&&r.orderId===doorId&&!r.resolved&&r.title.includes('решение задерживается')));
  await act(doorId,'head',{action:'courierWorkflow',operation:'resolveDoor',result},400);
  await act(doorId,'head',{action:'courierWorkflow',operation:'resolveDoor',result,confirmed:true});
  assert.equal(order(doorId).courier.operatorBudgetMs,0);assert.equal(order(doorId).courier.doorRefusal.result,result);assert.equal(stock(),reserve);
  assert.ok(!(await call('courier')).data.reminders.some(r=>r.kind==='courier-door'&&r.orderId===doorId&&!r.resolved));
  await act(doorId,'head',{action:'courierWorkflow',operation:'resolveDoor',result,confirmed:true},400);
  if(result==='deliver'){
   assert.equal(order(doorId).status,'shipping');assert.equal(order(doorId).courier.phase,'resume');
   await act(doorId,'courier',{action:'courierOutcome',to:'redeemed',confirmed:true},400);
   await act(doorId,'courier',{action:'courierWorkflow',operation:'resume'});
   await act(doorId,'courier',{action:'courierOutcome',to:'redeemed',confirmed:true});assert.equal(order(doorId).status,'redeemed');
  }else{
   assert.equal(order(doorId).status,'refused');assert.equal(order(doorId).warehouseReturnedAt,undefined);
   const beforeReceipt=order(doorId),statsState=o=>({employees:[{id:'operator',role:'operator',login:'operator',department:'1'}],orders:[o]}),day=shipmentDay(beforeReceipt);
   const beforeSent=shipmentStats(statsState(beforeReceipt),{role:'admin'},day,day)[0],beforeConfirm=confirmationStats(statsState(beforeReceipt),{role:'admin'},'','')[0];
   assert.equal(beforeSent.sentMoscow,1);assert.equal(beforeSent.returned,0);assert.equal(beforeConfirm.cancelled,1);
   await act(doorId,'logistic',{action:'returnToWarehouse'});assert.equal(stock(),reserve+1);
   const received=order(doorId),afterSent=shipmentStats(statsState(received),{role:'admin'},day,day)[0],afterConfirm=confirmationStats(statsState(received),{role:'admin'},'','')[0];
   assert.equal(received.status,'returned');assert.equal(received.returnedAt,received.warehouseReturnedAt);assert.equal(received.shippedAt,beforeReceipt.shippedAt);assert.equal(received.cancelledAt,beforeReceipt.cancelledAt);assert.equal(received.reason,beforeReceipt.reason);assert.equal(received.deliveryConfirmationAuthor.id,beforeReceipt.deliveryConfirmationAuthor.id);
   assert.deepEqual([afterSent.sentMoscow,afterSent.sent,afterSent.returned],[1,beforeSent.sent,1]);
   assert.deepEqual([afterConfirm.confirmed,afterConfirm.cancelled,afterConfirm.returned],[beforeConfirm.confirmed,0,1]);
   const createdStats=operatorStats(statsState(received),{role:'admin'},'','')[0];assert.equal(createdStats.created,1);assert.equal(createdStats.confirmed,1);assert.equal(createdStats.sent,1);assert.equal(createdStats.cancelled,0);assert.deepEqual(createdStats.orderLists.cancelled,[]);
   const receivedVersion=received.version;
   await call('logistic','/api/crm',{action:'returnToWarehouse',id:doorId,version:beforeReceipt.version},400);assert.equal(order(doorId).version,receivedVersion);
   assert.ok(db.prepare('SELECT data FROM events WHERE order_id=?').all(doorId).some(r=>JSON.parse(r.data).text.includes('Статус: Отказ → Возврат')));

   await act(doorId,'logistic',{action:'returnToWarehouse'},400);assert.equal(stock(),reserve+1);
  }
 }
 console.log('Door refusal: explicit presence, claim and takeover, department boundaries, two decisions, forbidden deferrals, overdue escalation without cancellation, custody and stock passed.');
 const pendingIds=[];
 for(let i=0;i<22;i++){const newId=await create();await assembled(newId);pendingIds.push(newId);}
 function courierNotices(state){return {active:state.reminders.filter(r=>courierReminderNeedsAction(r,state.orders.find(o=>o.id===r.orderId))),history:state.reminders.filter(r=>!courierReminderNeedsAction(r,state.orders.find(o=>o.id===r.orderId)))};}
 let noticeState=(await call('courier')).data,notices=courierNotices(noticeState);
 for(const newId of pendingIds)assert.ok(notices.active.some(r=>r.orderId===newId));assert.ok(notices.active.length>=22);assert.ok(notices.history.length<=20);
 const oldest=notices.active.find(r=>r.orderId===pendingIds[0]);await call('courier','/api/crm',{action:'readReminder',id:oldest.id});assert.ok(courierNotices((await call('courier')).data).active.some(r=>r.id===oldest.id&&r.readAt));
 db.prepare("DELETE FROM reminders WHERE employee_id='courier' AND json_extract(data,'$.orderId')=?").run(pendingIds[0]);
 notices=courierNotices((await call('courier')).data);assert.ok(notices.active.some(r=>r.orderId===pendingIds[0]),'Restore missing active task');
 await act(pendingIds[0],'courier',{action:'courierAccept',confirmed:true});notices=courierNotices((await call('courier')).data);assert.ok(!notices.active.some(r=>r.orderId===pendingIds[0]));assert.ok(notices.history.length<=20);
 for(const newId of pendingIds){if(!order(newId).courier.acceptedAt)await act(newId,'courier',{action:'courierAccept',confirmed:true});await act(newId,'courier',{action:'contact',contact:'callback',reason:'Scheduled test call',due:hours(1)});}
 notices=courierNotices((await call('courier')).data);for(const newId of pendingIds)assert.ok(notices.active.some(r=>r.kind==='call'&&r.orderId===newId));assert.ok(notices.history.length<=20);
 assert.ok(!noticeState.tasks.some(r=>r.id===moneyReceipt),'Unread receipt never counts as a task');
 await call('courier','/api/crm',{action:'readReminder',id:moneyReceipt});
 notices=courierNotices((await call('courier')).data);assert.ok(!notices.active.some(r=>r.id===moneyReceipt));assert.ok(notices.history.length<=20);
 const editableMoscow=await create();await assembled(editableMoscow);await act(editableMoscow,'courier',{action:'courierAccept',confirmed:true});
 const clientRow=()=>db.prepare('SELECT data,version FROM clients WHERE id=?').get(order(editableMoscow).clientId);
 const details=()=>({action:'updateMoscowDetails',responseMode:'entity-patch',clientVersion:clientRow().version,name:'Updated recipient',address:'Москва, ул. Тверская, д. 22, кв. 5',addressParts:{postalCode:'125009',region:'Москва',city:'Москва',street:'Тверская',house:'22',flat:'5'},logisticComment:'Entrance 2, call before arrival',addressConfirmed:true});
 const snapshot=order(editableMoscow),oldClient=clientRow();
 for(const actor of ['operator','head','courier','stranger'])await act(editableMoscow,actor,details(),['courier','stranger'].includes(actor)?403:400);
 await act(editableMoscow,'logistic',{...details(),clientVersion:oldClient.version+100},400);
 assert.deepEqual(order(editableMoscow),snapshot,'Client conflict must not partially update order');
 await call('logistic','/api/crm',{id:editableMoscow,version:snapshot.version+100,...details()},400);
 assert.deepEqual(clientRow(),oldClient,'Order conflict must not partially update client');
 for(const actor of ['logistic','chief','admin']){
  const response=await act(editableMoscow,actor,{...details(),name:'Updated '+actor,items:[{name:'Injected',price:1,quantity:1}],delivery:'russian_post'});
  assert.equal(response.entityPatch.state.clients.find(c=>c.id===snapshot.clientId).name,'Updated '+actor);
  const next=order(editableMoscow);assert.deepEqual(next.courier,snapshot.courier);assert.deepEqual(next.items,snapshot.items);assert.equal(next.delivery,'moscow_courier');assert.equal(next.status,snapshot.status);assert.equal(next.manualDeliveryCost,snapshot.manualDeliveryCost);
  assert.equal(next.address,details().address);assert.equal(next.logisticComment,details().logisticComment);
 }
 const courierState=(await call('courier')).data;
 assert.equal(courierState.clients.find(c=>c.id===snapshot.clientId).name,'Updated admin');assert.equal(courierState.orders.find(o=>o.id===editableMoscow).address,details().address);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM events WHERE order_id=? AND json_extract(data,'$.text') LIKE 'Логист уточнил данные получателя%' ").get(editableMoscow).n,3);
 const beforePolicy=order(editableMoscow);db.prepare("INSERT OR REPLACE INTO settings VALUES('order-policy',?)").run(JSON.stringify({revision:'test',policy:{...defaultOrderPolicy,logisticDetailsEdit:false}}));
 await act(editableMoscow,'logistic',details(),400);assert.deepEqual(order(editableMoscow),beforePolicy);
 db.prepare("DELETE FROM settings WHERE id='order-policy'").run();
 for(const status of ['redeemed','returned','refused']){
  db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...beforePolicy,status}),editableMoscow);
  await act(editableMoscow,'logistic',details(),400);
 }
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...beforePolicy,delivery:'russian_post'}),editableMoscow);await act(editableMoscow,'logistic',details(),400);
 console.log('Moscow recipient edits: logistics/chief/admin, courier visibility, client/order CAS, audit, policy and terminal/other-delivery guards; basket, money and courier state unchanged.');
 // Logistics can correct the shared client's name before dispatch, including confirmation.
 const nameOrder=await create(),nameClientId=order(nameOrder).clientId;
 const nameClient=()=>db.prepare('SELECT data,version FROM clients WHERE id=?').get(nameClientId);
 const rename=(name='Corrected recipient')=>({action:'updateRecipientName',responseMode:'entity-patch',clientVersion:nameClient().version,name});
 const originalNameOrder=order(nameOrder);
 for(const delivery of ['', 'cdek_pickup','cdek_courier','russian_post','moscow_courier'])for(const status of ['confirm','extra','packing','phone']){
  db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...originalNameOrder,delivery,status}),nameOrder);
  await call('logistic'); // Initialize the existing stage timers before capturing optimistic versions.
  const before=order(nameOrder),clientBefore=JSON.parse(nameClient().data),name='Corrected '+delivery+' '+status;
  const response=await act(nameOrder,status==='extra'?'chief':'logistic',{...rename(name),address:'Injected address',items:[],delivery:'russian_post'});
  assert.equal(response.entityPatch.state.clients.find(c=>c.id===nameClientId).name,name);
  const after=order(nameOrder);assert.deepEqual(after.items,before.items);assert.equal(after.delivery,before.delivery);assert.equal(after.status,before.status);assert.equal(after.address,before.address);
  assert.equal(JSON.parse(nameClient().data).address,clientBefore.address,'Name-only edits preserve client address');
 }
 db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...originalNameOrder,delivery:'cdek_pickup',status:'confirm'}),nameOrder);
 for(const actor of ['operator','head','courier','stranger'])await act(nameOrder,actor,rename(),['courier','stranger'].includes(actor)?403:400);
 const beforeNameConflict=order(nameOrder),beforeClientConflict=nameClient();
 await act(nameOrder,'logistic',{...rename(),clientVersion:nameClient().version+100},400);assert.deepEqual(order(nameOrder),beforeNameConflict);
 await act(nameOrder,'logistic',{...rename(),version:order(nameOrder).version+100},400);assert.deepEqual(nameClient(),beforeClientConflict);
 for(const name of ['', '   ', 'X'.repeat(201)])await act(nameOrder,'logistic',rename(name),400);
 db.prepare("INSERT OR REPLACE INTO settings VALUES('order-policy',?)").run(JSON.stringify({revision:'name-test',policy:{...defaultOrderPolicy,logisticDetailsEdit:false}}));
 await act(nameOrder,'logistic',rename(),400);db.prepare("DELETE FROM settings WHERE id='order-policy'").run();
 for(const blocked of [{status:'shipping'},{status:'pickup'},{status:'redeemed'},{status:'returned'},{status:'refused'},{status:'check'},{shippedAt:new Date().toISOString()},...['sending','pending','ready','unknown','deleting'].map(shipmentState=>({shipmentState})),{courier:{id:'courier'}}]){
  db.prepare('UPDATE orders SET data=? WHERE id=?').run(JSON.stringify({...originalNameOrder,status:'packing',...blocked}),nameOrder);
  if(blocked.shipmentState)db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run('cdek-shipment-'+nameOrder,JSON.stringify({state:blocked.shipmentState,number:blocked.shipmentState==='ready'?'SYNTHETIC':undefined}));
  await act(nameOrder,'logistic',rename(),400);
  db.prepare('DELETE FROM settings WHERE id=?').run('cdek-shipment-'+nameOrder);
 }
 assert.equal(db.prepare("SELECT COUNT(*) n FROM events WHERE order_id=? AND json_extract(data,'$.text') LIKE 'Логист изменил ФИО клиента%' ").get(nameOrder).n,20);
 console.log('Recipient name: all delivery methods, confirmation/reconfirmation/packing, chief logistic, optimistic conflicts, validation, policy, unchanged address/basket and dispatched-order guards passed.');
 const handoverId=await create();await assembled(handoverId);await act(handoverId,'courier',{action:'courierAccept',confirmed:true});await act(handoverId,'courier',{action:'courierWorkflow',operation:'confirm'});
 await act(handoverId,'courier',{action:'courierWorkflow',operation:'handoverMoney',confirmed:true},400);
 await act(handoverId,'courier',{action:'courierOutcome',to:'redeemed',confirmed:true});
 const moneyBefore=order(handoverId),handover={action:'courierWorkflow',operation:'handoverMoney',confirmed:true};
 await act(handoverId,'stranger',handover,400);await act(handoverId,'logistic',handover,400);await act(handoverId,'courier',{...handover,confirmed:false},400);
 const handed=await act(handoverId,'courier',{...handover,amount:1});assert.ok(order(handoverId).courier.cashHandoverAt);assert.equal(order(handoverId).courier.amount,10000);assert.equal(order(handoverId).status,'redeemed');assert.equal(order(handoverId).paymentReceivedAt,undefined);
 assert.equal(courierBalance([moneyBefore],'courier').cash,courierBalance([order(handoverId)],'courier').cash,'Handover does not settle money');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM cash_operations WHERE order_id=?').get(handoverId).n,0);
 const handoverEvents=db.prepare('SELECT COUNT(*) n FROM events WHERE order_id=?').get(handoverId).n;
 await act(handoverId,'courier',handover,400);assert.equal(db.prepare('SELECT COUNT(*) n FROM events WHERE order_id=?').get(handoverId).n,handoverEvents);
 assert.ok((await call('logistic')).data.reminders.some(r=>r.orderId===handoverId&&r.title.includes('передачу денег')));
 await act(handoverId,'courier',{action:'receivePayment'},403);
 await act(handoverId,'chief',{action:'receivePayment'});assert.ok(order(handoverId).paymentReceivedAt);assert.equal(courierBalance([order(handoverId)],'courier').cash,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM cash_operations WHERE order_id=?').get(handoverId).n,1);
 await act(handoverId,'courier',handover,400);
 {
  const plan={action:'courierWorkflow',operation:'planCardPayment',cardExpected:true};
  const paid={action:'courierOutcome',to:'redeemed',confirmed:true,paymentMethod:'card'};
  const cardId=await create();
  await act(cardId,'operator',{action:'transition',to:'confirm'});
  await act(cardId,'logistic',{action:'transition',to:'packing'});
  await act(cardId,'logistic',plan,400);
  await act(cardId,'chief',plan);
  assert.equal(order(cardId).moscowCardExpected,true);
  assert.equal(order(cardId).paymentReceivedAt,undefined);
  await act(cardId,'logistic',{action:'markPackingWaybill'});
  await act(cardId,'logistic',{action:'transition',to:'shipping',courierId:'courier'},400);
  await act(cardId,'logistic',{action:'saveOrder',changes:[{action:'updateLogisticComment',text:'missing fee'}]},400);
  await act(cardId,'logistic',reward(0),400);
  await act(cardId,'operator',reward(),400);
  await act(cardId,'chief',reward(625.5));
  assert.equal(order(cardId).courierReward,625.5);
  await act(cardId,'logistic',{action:'transition',to:'shipping',courierId:'courier'});
  const courierOrder=async()=> (await call('courier')).data.orders.find(o=>o.id===cardId);
  assert.equal((await courierOrder()).moscowCardExpected,true);
  await act(cardId,'courier',paid,400);
  await act(cardId,'courier',{action:'courierAccept',confirmed:true});
  await act(cardId,'courier',{action:'courierWorkflow',operation:'confirm'});
  await act(cardId,'courier',{...plan,cardExpected:false},400);
  const oldVersion=order(cardId).version;
  await act(cardId,'chief',{...plan,cardExpected:false});
  assert.equal((await courierOrder()).moscowCardExpected,undefined);
  await act(cardId,'courier',paid,400);
  await act(cardId,'chief',plan);
  await call('courier','/api/crm',{...paid,id:cardId,version:oldVersion},400);
  for(const override of [{paymentMethod:undefined},{paymentMethod:'other'},{confirmed:false},{to:'returned',reason:'No'}])await act(cardId,'courier',{...paid,...override},400);
  assert.equal(courierBalance([order(cardId)],'courier').parcels,10000);
  const cardStock=stock();
  await act(cardId,'courier',{...paid,amount:1});
  const received=order(cardId);
  assert.equal(received.courierPaidByCard,true);
  assert.equal(received.paymentReceivedBy,'courier');
  assert.equal(received.paymentReceipt.amount,10000);
  assert.equal(received.paymentReceivedAt,received.redeemedAt);
  assert.equal(packingStage(received),'payment_received');
  assert.equal(courierBalance([received],'courier').total,0);
  assert.equal(stock(),cardStock);
  await act(cardId,'chief',{action:'receivePayment'},400);
  await act(cardId,'courier',handover,400);
  await act(cardId,'courier',paid,400);
  await act(cardId,'chief',plan,400);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM cash_operations WHERE order_id=?').get(cardId).n,0);
  assert.ok(db.prepare("SELECT 1 FROM events WHERE order_id=? AND json_extract(data,'$.text') LIKE 'Курьер подтвердил оплату картой%'").get(cardId));
  assert.ok((await call('courier')).data.reminders.some(r=>r.orderId===cardId&&r.title==='Оплачено картой'));
  const staff=db.prepare('SELECT data FROM employees').all().map(row=>JSON.parse(row.data));
  const operator=staff.find(e=>e.id==='operator');
  assert.equal(premiumOrders([received],operator,staff)[0].amount,10000);
  const first='2026-11-1',second='2026-11-2';
  const open={activePeriod:first,periods:{[first]:{status:'open',signatures:{}}}};
  const group=(ledger,at)=>orderFinancialGroup(applyPremiumStages(ledger,[{...received,paymentReceivedAt:at}],staff)[0]).id;
  assert.equal(group(open,'2026-11-04T12:00:00Z'),'accrued');
  const late='2026-11-16T12:00:00Z';
  assert.equal(group(open,late),'paid');
  assert.ok(nextPremiumPreview(open,[{...received,paymentReceivedAt:late}],staff).orderIds.has(cardId));
  const frozen={...open,periods:{[first]:{status:'frozen',orders:[],signers:[{id:'head'}],signatures:{head:{at:late}}}}};
  const rolled=payPeriod(frozen,first,'admin',late);
  assert.equal(rolled.activePeriod,second);
  assert.equal(group(rolled,late),'accrued');
  const cashId=await create();await assembled(cashId);
  await act(cashId,'chief',plan);
  await act(cashId,'courier',{action:'courierAccept',confirmed:true});
  await act(cashId,'courier',{action:'courierWorkflow',operation:'confirm'});
  await act(cashId,'courier',{...paid,paymentMethod:'cash'});
  assert.equal(order(cashId).paymentReceivedAt,undefined);
  assert.equal(courierBalance([order(cashId)],'courier').cash,10000);
  assert.equal(premiumOrders([order(cashId)],operator,staff).length,0);
  await act(cashId,'chief',{action:'receivePayment'});
  assert.equal(db.prepare('SELECT amount FROM cash_operations WHERE order_id=?').get(cashId).amount,1000000);
  const ledger=async()=> (await call('chief','/api/cash')).data;
  const before=await ledger();
  const taskId='task:courier-fee:'+cardId;
  assert.ok((await call('chief')).data.tasks.some(t=>t.id===taskId&&t.title.includes(cardId)&&t.text.includes('625')));
  assert.ok(!(await call('logistic')).data.tasks.some(t=>t.id===taskId));
  const pending=before.rewards.find(r=>r.order_id===cardId);
  assert.equal(pending.fee,62550);
  assert.equal(pending.method,'card');
  assert.equal(before.rewards.find(r=>r.order_id===cashId).fee,60000);
  assert.equal(groupCourierHistory(before.operations,before.rewards)[0].pending,true);
  const pay=(id,fee)=>({action:'payCourier',orderId:id,courierId:'courier',paidAt:order(id).redeemedAt,fee,confirmed:true});
  await call('chief','/api/cash',pay(cardId,1),400);
  await call('chief','/api/cash',{...pay(cardId,62550),confirmed:false},400);
  await call('logistic','/api/cash',pay(cardId,62550),403);
  assert.equal((await ledger()).balance,before.balance);
  await call('chief','/api/cash',pay(cardId,62550));
  await call('chief','/api/cash',pay(cardId,62550),400);
  assert.ok(!(await call('chief')).data.tasks.some(t=>t.id===taskId));
  await call('chief','/api/cash',pay(cashId,60000));
  const after=await ledger();
  assert.equal(after.balance,before.balance-62550-60000);
  const rows=groupCourierHistory(after.operations,after.rewards);
  const pair=rows.find(r=>r.reward?.order_id===cashId);
  assert.equal(pair.receipt.amount,1000000);assert.equal(pair.expense.amount,60000);
  assert.equal(pair.pending,false);
  const direct=rows.find(r=>r.reward?.order_id===cardId);
  assert.equal(direct.receipt,undefined);assert.equal(direct.expense.amount,62550);
  assert.equal(after.operations.filter(o=>o.id==='courier-fee:'+cardId).length,1);
  // Parcels already dispatched before rollout can still be delivered. A chief
  // enters the missing amount once, without re-opening the paid order.
  const legacy=await create();await assembled(legacy);
  db.prepare("UPDATE orders SET data=json_remove(data,'$.courierReward'),version=version+1 WHERE id=?").run(legacy);
  await act(legacy,'courier',{action:'courierAccept',confirmed:true});
  await act(legacy,'courier',{action:'courierWorkflow',operation:'confirm'});
  await act(legacy,'courier',{...paid,paymentMethod:'cash'});
  const oldLedger=await ledger();
  assert.equal(oldLedger.rewards.find(r=>r.order_id===legacy).fee,null);
  await call('chief','/api/cash',pay(legacy,0),400);
  await call('chief','/api/cash',pay(legacy,40000));
  await call('chief','/api/cash',pay(legacy,45000),400);
  assert.equal((await ledger()).balance,oldLedger.balance-40000);
  assert.equal(courierBalance([order(legacy)],'courier').cash,10000);
  await act(legacy,'chief',{action:'receivePayment'});
  const legacyLedger=await ledger();
  const legacyPair=groupCourierHistory(legacyLedger.operations,legacyLedger.rewards).find(r=>r.reward?.order_id===legacy);
  assert.equal(legacyPair.receipt.amount,1000000);assert.equal(legacyPair.expense.amount,40000);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM courier_rewards r JOIN orders o ON o.id=r.order_id WHERE json_extract(o.data,'$.status')='returned'").get().n,0);
  console.log('Courier rewards: required fee, permissions, tasks, grouping, exact amount and one expense per order passed.');
  console.log('Moscow card payment: permissions, changes, cash fallback, direct receipt, duplicate guards and premium period rollover passed.');
 }
 console.log('Cash handover: assigned courier only, confirmation, unchanged accountability/cash, duplicate protection, logistics notice and separate chief receipt passed.');
 console.log('Money, warehouse and repacking receipts: one notification, correct recipient, read/history and revoked order access passed.');
 console.log('All active courier tasks persist, viewed tasks stay actionable, missing tasks recover, completed history limited to 20.');
 console.log('Moscow API: real create/handoff/accept, operator-only returns, forbidden retired actions, operator calls, shared budget and legacy migration, money, expiry, physical return and stock passed.');
}finally{if(server&&server.exitCode===null){const exited=once(server,'exit');server.kill('SIGTERM');await exited;}db.close();rmSync(dir,{recursive:true,force:true});}
