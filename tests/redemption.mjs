import assert from 'node:assert/strict';
import {openDatabase} from '../server/sqlite.ts';
import {redemptionEditHours,redemptionDateLimit,redemptionHeadScope,setRedemptionHeadVisibility,storedRedemptionHeadScope,redemptionNdCount,compareRedemptionRows,redemptionDayAuthor,operatorReturnScheduled,awaitingOperator,initRedemption,syncRedemption,editRedemption,redemptionRows,archiveRedemption,inWorkday,allowedResults,refusalRetryDate,awaitingReturn,canSeeRedemption,dayOf,closedTime} from '../lib/redemption.ts';
assert.equal(redemptionDayAuthor({author:'Иван',lastDay:'2026-10-18'},'2026-10-19'),'');
assert.equal(redemptionDayAuthor({author:'Мария',lastDay:'2026-10-19'},'2026-10-19'),'Мария');
assert.equal(redemptionDayAuthor({author:'API',lastDay:'2026-10-19'},'2026-10-19'),'API');
const d=openDatabase(':memory:'),now=new Date('2026-10-15T12:00:00Z');
const admin={id:'a',name:'Админ',role:'admin'},buyer={id:'b',name:'Выкуп',role:'redemption'},op={id:'op',name:'Оператор',role:'operator',department:'1'},head={id:'h',role:'department_head',department:'1'};
try{
 await d.batch(['CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE clients(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE employees(id TEXT PRIMARY KEY,data TEXT)','CREATE TABLE orders(id TEXT PRIMARY KEY,client_id TEXT,data TEXT)'].map(s=>d.prepare(s)));
 await initRedemption(d);
 for(const [time,all,next] of [
  ['2026-11-19T11:00:59.999+03:00',true,'2026-11-19T11:01:00+03:00'],
  ['2026-11-19T11:01:00+03:00',false,'2026-11-20T00:00:00+03:00'],
  ['2026-11-19T23:59:59.999+03:00',false,'2026-11-20T00:00:00+03:00'],
  ['2026-11-20T00:00:00+03:00',true,'2026-11-20T11:01:00+03:00'],
 ])assert.deepEqual(redemptionHeadScope(new Date(time)),{headsAll:all,until:Date.parse(next)});
 const afternoon=new Date('2026-11-19T11:01:00+03:00'),switchDay=dayOf(afternoon);
 const switchScope=(time=afternoon)=>storedRedemptionHeadScope(d,time);
 const toggle=(actor,value,time=afternoon,day=switchDay)=>setRedemptionHeadVisibility(d,actor,day,value,time);
 assert.equal((await switchScope()).headsAll,false);
 for(const denied of [op,head,buyer,{...head,id:'E-821b6e35-c08'}])await assert.rejects(toggle(denied,true),/Недостаточно прав/);
 const alex={...buyer,id:'E-821b6e35-c08'};
 await assert.rejects(toggle(alex,true,new Date('2026-11-19T10:59:59+03:00')),/с 11:00/);
 await toggle(alex,true,new Date('2026-11-19T11:00:00+03:00'));
 assert.equal((await switchScope()).headsAll,true);
 assert.equal((await switchScope(new Date('2026-11-20T12:00:00+03:00'))).headsAll,false);
 await assert.rejects(toggle(admin,true,afternoon,'2026-11-18'),/Обновите/);
 await toggle(admin,false);
 assert.equal((await switchScope()).headsAll,false);
 await d.prepare('INSERT INTO settings VALUES(?,?)').bind('redemption-config',JSON.stringify({statuses:['ACCEPTED_AT_DELIVERY_WAREHOUSE']})).run();
 await d.prepare('INSERT INTO clients VALUES(?,?)').bind('c',JSON.stringify({id:'c',name:'Тест',phone:'+70000000001'})).run();
 await d.prepare('INSERT INTO employees VALUES(?,?)').bind(op.id,JSON.stringify(op)).run();
 const order={id:'o',manager:op.id,delivery:'cdek_pickup',cdekStatus:{code:'ACCEPTED_AT_DELIVERY_WAREHOUSE'},items:[]};
 await d.prepare('INSERT INTO orders VALUES(?,?,?)').bind('o','c',JSON.stringify(order)).run();
 await d.prepare('UPDATE redemption_entries SET entered_at=?').bind(now.toISOString()).run();
 let row=async()=>(await redemptionRows(d))[0];
 assert.equal((await row()).order_id,'o');
 await d.prepare("UPDATE redemption_entries SET data=json_set(data,'$.manualStorage','2026-10-30') WHERE order_id='o'").run();
 assert.equal((await row()).storageUntil,'','Legacy manual dates are not used for real orders');

 await d.prepare('UPDATE orders SET data=?').bind(JSON.stringify({...order,cdekStatus:{code:'CREATED'}})).run();await syncRedemption(d,now);
 assert.equal((await row()).entered_at,now.toISOString());
 assert(canSeeRedemption(op,await row(),false));assert(canSeeRedemption(head,await row(),false));assert(!canSeeRedemption({...head,department:'2'},await row(),false));assert(canSeeRedemption({...head,department:'2'},await row(),true));assert(!canSeeRedemption({...op,id:'other'},await row(),true));
 async function edit(actor,p,t=now){await editRedemption(d,actor,{id:'o',version:(await row()).version,comment:'Комментарий к действию',...p},t);}
 await assert.rejects(edit(admin,{operation:'storage',date:'2026-10-18'}),/автоматически/);
 const missingStorageData=(await d.prepare("SELECT data FROM redemption_entries WHERE order_id='o'").first()).data;
 for(const actor of [admin,buyer,op,head])for(const action of ['date','work']){
  await edit(actor,{action,result:'date',date:'2026-11-15',replaceConfirmed:true});assert.equal((await row()).resultDate,'2026-11-15');
  for(const date of ['2026-10-14','2026-11-16','2027-10-17','2026-02-30'])await assert.rejects(edit(actor,{action,result:'date',date,replaceConfirmed:true}),/Дата/);
 }
 await d.prepare("UPDATE redemption_entries SET data=? WHERE order_id='o'").bind(missingStorageData).run();
 await assert.rejects(edit(buyer,{operation:'return_operator',reason:'Отработать отказ'}),/срок хранения/);
 assert.equal(redemptionDateLimit('2026-11-16'),'2026-12-16');
 assert.equal(redemptionDateLimit('2026-01-31'),'2026-02-28');
 assert.equal(redemptionDateLimit('2028-01-31'),'2028-02-29');
 assert.equal(redemptionDateLimit('2026-12-31'),'2027-01-31');
 assert.equal(redemptionDateLimit('2026-10-15','2026-10-18','date'),'2026-10-18');
 assert.equal(redemptionDateLimit('2026-10-15','2026-10-18','po'),'2026-11-15');
 await d.prepare("UPDATE orders SET data=json_set(data,'$.cdekStorageUntil',?) WHERE id='o'").bind('2026-10-18').run();
 await assert.rejects(edit(buyer,{action:'po',result:'date',date:'2026-11-16'}),/Дата/);
 assert(allowedResults('refusal',await row(),'operator','2026-10-15').includes('date'));
 assert.equal(refusalRetryDate('2026-10-15'),'2026-10-19');assert.equal(refusalRetryDate('2026-10-16'),'2026-10-20');assert.equal(refusalRetryDate('2026-10-19'),'2026-10-21');
 assert.deepEqual(allowedResults('po',await row(),'operator','2026-10-15'),['date']);
 await d.prepare("UPDATE orders SET data=json_set(data,'$.cdekStorageUntil',?) WHERE id='o'").bind('2026-10-22').run();
 const beforeCommentCheck=await row();
 await assert.rejects(edit(admin,{action:'courier',result:'courier',comment:'  '}),/комментарий/);
 assert.equal((await row()).version,beforeCommentCheck.version);
 await edit(admin,{action:'nd',result:'none',comment:'  Проверочный комментарий  '});
 assert.equal((await row()).comments.at(-1).text,'Проверочный комментарий');
 assert.equal((await row()).comments.at(-1).authorId,admin.id);
 assert.equal(redemptionNdCount(await row(),'2026-10-15'),1);
 for(let count=2;count<=5;count++){await edit(count%2?admin:op,{action:'nd',result:'none'});assert.equal(redemptionNdCount(await row(),'2026-10-15'),count);}
 const stale=await row();await edit(admin,{action:'nd',result:'none'});
 await assert.rejects(editRedemption(d,admin,{id:'o',version:stale.version,action:'nd',result:'none',comment:'Повтор запроса'},now),/изменён/);
 assert.equal(redemptionNdCount(await row(),'2026-10-15'),6);
 assert.equal(redemptionNdCount(await row(),'2026-10-16'),0);
 const nd=n=>({result:'none',days:{'2026-10-15':{action:'nd',ndCount:n}}});
 const sorted=[{id:'held',operatorReturn:{}},{id:'nd5',...nd(5)},{id:'done',result:'delivered'},{id:'nd1',...nd(1)},{id:'fresh'},{id:'nd2',...nd(2)}].sort((a,b)=>compareRedemptionRows(a,b,'work','2026-10-15'));
 assert.deepEqual(sorted.map(r=>r.id),['fresh','nd1','nd2','nd5','done','held']);
 assert.equal(redemptionNdCount({lastDay:'2026-10-15',action:'nd'},'2026-10-15'),1);
 await edit(op,{action:'refusal',result:'date'});assert.equal((await row()).resultDate,'2026-10-15');assert.equal((await row()).refusalRetryUsed,true);assert(awaitingOperator(await row()));assert(!operatorReturnScheduled(await row(),now));assert.equal((await row()).operatorReturn.deadline,'2026-10-17T12:00:00.000Z');
 const immediate=await row();
 await edit(op,{action:'date',result:'date',date:'2026-10-16'});assert(!awaitingOperator(await row()));
 await d.prepare('UPDATE redemption_entries SET data=?').bind(JSON.stringify({...immediate,version:undefined,operatorReturn:{...immediate.operatorReturn,startsAt:'2026-10-19T06:00:00.000Z',deadline:'2026-10-19T08:00:00.000Z'},resultDate:'2026-10-19'})).run();
 await syncRedemption(d,now);assert(!operatorReturnScheduled(await row(),now));assert.equal((await row()).resultDate,'2026-10-15');assert.equal((await row()).operatorReturn.previousStartsAt,'2026-10-19T06:00:00.000Z');assert.equal((await row()).operatorReturn.deadline,'2026-10-17T12:00:00.000Z');
 const migrated=await row();await syncRedemption(d,new Date('2026-10-15T12:30:00Z'));assert.equal((await row()).operatorReturn.deadline,migrated.operatorReturn.deadline);assert.equal((await row()).version,migrated.version);
 await assert.rejects(edit(op,{action:'refusal',result:'date'}),/недоступен/);
 await syncRedemption(d,new Date('2026-10-17T11:59:59Z'));assert(awaitingOperator(await row()));
 await syncRedemption(d,new Date('2026-10-17T12:00:00Z'));assert(awaitingReturn(await row()));assert.equal((await row()).operatorReturn.outcome,'Оператор не проработал заказ');
 await d.prepare("UPDATE redemption_entries SET data=json_remove(json_set(data,'$.result',''),'$.operatorReturn')").run();
 await d.prepare("UPDATE orders SET data=json_set(data,'$.cdekStorageUntil',?) WHERE id='o'").bind('2026-10-18').run();
 await assert.rejects(edit(op,{action:'date',result:'date',date:'2026-10-19'}),/Дата/);
 assert.deepEqual(allowedResults('po',{storageUntil:'2026-10-22'},'operator','2026-10-15'),[]);
 await assert.rejects(edit(admin,{action:'refusal',result:'returned'}),/недоступен/);
 await assert.rejects(edit(buyer,{action:'nd',result:'returned'}),/недоступен/);
 await archiveRedemption(d,new Date('2026-10-15T16:50:00Z'));
 assert.equal(await d.prepare('SELECT data FROM redemption_archives').first(),null);
 await edit(op,{action:'nd',result:'none'},new Date('2026-10-15T16:59:59.999Z'));
 await archiveRedemption(d,new Date('2026-10-15T17:00:00Z'));
 const snapshot=(await d.prepare('SELECT data FROM redemption_archives').first()).data;assert.equal(JSON.parse(snapshot)[0].result,'none');
 const lockedVersion=(await row()).version;
 for(const actor of [admin,head,op,buyer])for(const at of ['2026-10-15T17:00:00Z','2026-10-15T21:00:00Z','2026-10-16T04:59:59.999Z']){
  await assert.rejects(edit(actor,{operation:'comment',text:'night'},new Date(at)),/только для просмотра/);
 }
 assert.equal((await row()).version,lockedVersion);
 assert.equal(redemptionEditHours(new Date('2026-10-16T05:00:00Z')).closed,false);
 await syncRedemption(d,new Date('2026-10-16T09:00:00Z'));assert.equal((await row()).result,'');assert(inWorkday(await row(),'2026-10-16'));
 assert.equal((await d.prepare('SELECT data FROM redemption_archives').first()).data,snapshot);
 await assert.rejects(edit(op,{action:'nd',result:'to_return'}),/недоступен/);
 await edit(op,{action:'refusal',result:'to_return'});
 assert(awaitingReturn(await row()));assert(!inWorkday(await row(),'2026-10-15'));assert(!inWorkday(await row(),'2026-10-16'));assert(canSeeRedemption(admin,await row(),true));assert(canSeeRedemption(buyer,await row(),true));assert(!canSeeRedemption(op,await row(),true));assert(!canSeeRedemption(head,await row(),true));
 await syncRedemption(d,new Date('2026-10-16T09:00:00Z'));assert(awaitingReturn(await row()));
 await assert.rejects(edit(op,{action:'refusal',result:'delivered'}),/недоступен/);await assert.rejects(edit(admin,{action:'refusal',result:'returned'}),/недоступен/);
 await assert.rejects(edit(buyer,{action:'refusal',result:'delivered'}),/недоступен/);
 for(const actor of [buyer,admin])for(const change of [{action:'courier',result:'courier'},{action:'nd',result:'none'},{action:'date',result:'date',date:'2026-10-18'},{action:'client_delivered',result:'client_delivered'}])await assert.rejects(edit(actor,change),/недоступен/);
 assert(awaitingReturn(await row()));
 await assert.rejects(edit(buyer,{action:'refusal',result:'returned'}),/накладной/);await edit(buyer,{action:'refusal',result:'returned',returnWaybill:'TEST-RETURN-123'});assert.equal((await row()).returnWaybill,'TEST-RETURN-123');await syncRedemption(d,now);assert.equal((await row()).result,'returned');
 await d.prepare('UPDATE orders SET data=?').bind(JSON.stringify(order)).run();assert(!inWorkday(await row(),'2026-10-16'));assert(!inWorkday(await row(),'2026-10-15'));assert(!awaitingReturn(await row()));
 for(const result of ['to_return','returned']){
  await d.prepare("UPDATE redemption_entries SET data=json_set(data,'$.result',?)").bind(result).run();
  await d.prepare("UPDATE orders SET data=json_set(data,'$.status','returned','$.warehouseReturnedAt',?,'$.cdekStatus.code','DELIVERED')").bind(now.toISOString()).run();
  await syncRedemption(d,now);assert.equal((await row()).result,result);
  await d.prepare("UPDATE orders SET data=json_remove(data,'$.warehouseReturnedAt')").run();
  await syncRedemption(d,now);
  const delivered=await row();
  assert.equal(delivered.result,'delivered');assert.equal(delivered.author,'API');
  assert.equal(delivered.returnWaybill,'TEST-RETURN-123');
  assert(inWorkday(delivered,dayOf(now)));assert(!inWorkday(delivered,'2026-10-16'));
  const last=await d.prepare("SELECT data FROM redemption_history WHERE order_id='o' ORDER BY id DESC LIMIT 1").first();
  assert.equal(JSON.parse(last.data).changeKind,'delivery');
  await syncRedemption(d,now);assert.equal((await row()).version,delivered.version);
 }
 await d.prepare('UPDATE orders SET data=?').bind(JSON.stringify(order)).run();
 assert.deepEqual(allowedResults('work',{storageUntil:'2026-10-18'},'operator','2026-10-15'),['date']);
 assert.deepEqual(allowedResults('date',{storageUntil:'2026-10-15'},'redemption','2026-10-15'),[]);
 assert.deepEqual(allowedResults('refusal',{storageUntil:'2026-10-15'},'operator','2026-10-15'),['to_return']);
 assert.deepEqual(allowedResults('po',{storageUntil:'2026-10-15'},'operator','2026-10-15'),['date']);
 await d.prepare("UPDATE redemption_entries SET data='{}'").run();
 await d.prepare("UPDATE orders SET data=json_set(data,'$.cdekStorageUntil',?) WHERE id='o'").bind('2026-10-20').run();
 await edit(op,{action:'date',result:'date',date:'2026-10-18'});
 assert.equal((await row()).dateConfirmation,'pending');
 for(const actor of [op,head]){
  assert.equal(canSeeRedemption(actor,await row(),true),true);
  await assert.rejects(edit(actor,{operation:'confirm_date'}),/недоступен|Подтверждение доступно/);
 }
 assert(canSeeRedemption(buyer,await row(),false));
 await edit(buyer,{action:'courier',result:'courier',replaceConfirmed:true});
 assert.equal((await row()).action,'courier');assert.equal((await row()).result,'courier');assert.equal((await row()).dateConfirmation,null);
 const priorDate=JSON.parse((await d.prepare("SELECT data FROM redemption_history WHERE json_extract(data,'$.authorId')=? AND json_extract(data,'$.result')='date' ORDER BY id DESC LIMIT 1").bind(op.id).first()).data);
 assert.equal(priorDate.resultDate,'2026-10-18');
 await edit(op,{action:'date',result:'date',date:'2026-10-18'});
 assert(!inWorkday(await row(),'2026-10-18'));
 assert(canSeeRedemption(admin,await row(),false));
 await edit(admin,{operation:'confirm_date'});
 assert.equal((await row()).dateConfirmedBy,admin.name);
 assert.equal((await row()).author,op.name);
 assert(!inWorkday(await row(),'2026-10-15'));
 assert(!inWorkday(await row(),'2026-10-17'));
 assert(inWorkday(await row(),'2026-10-18'));assert(inWorkday(await row(),'2026-10-19'));
 await assert.rejects(edit(buyer,{operation:'confirm_date'}),/Подтверждение/);
 await assert.rejects(edit(buyer,{action:'work',result:'date',date:'2026-10-19'}),/Подтвердите/);
 await d.prepare("UPDATE redemption_entries SET data=json_set(data,'$.dateConfirmedAt','2026-10-14T10:00:00Z')").run();
 await edit(buyer,{action:'work',result:'date',date:'2026-10-19',replaceConfirmed:true});
 assert.equal((await row()).dateConfirmation,'pending');assert.equal((await row()).dateConfirmedAt,null);
 await d.prepare("UPDATE orders SET data=json_set(data,'$.cdekStorageUntil',?) WHERE id='o'").bind('2026-10-15').run();
 await edit(buyer,{action:'po',result:'date',date:'2026-10-25',replaceConfirmed:true});
 assert.equal((await row()).dateConfirmation,'pending');
 await edit(buyer,{operation:'confirm_date'});
 const confirmHistory=JSON.parse((await d.prepare("SELECT data FROM redemption_history WHERE json_extract(data,'$.changeKind')='confirm_date' ORDER BY id DESC LIMIT 1").first()).data);
 assert.equal(confirmHistory.dateConfirmedById,buyer.id);
 await d.prepare("UPDATE redemption_entries SET data='{}'").run();
 await d.prepare('UPDATE redemption_entries SET data=?').bind(JSON.stringify({action:'date',result:'date',resultDate:'2026-10-17',author:'Legacy'})).run();
 await syncRedemption(d,now);assert.equal((await row()).dateConfirmation,'pending');assert.equal((await row()).resultDate,'2026-10-17');assert.equal((await row()).author,'Legacy');
 const migratedVersion=(await row()).version;await syncRedemption(d,now);assert.equal((await row()).version,migratedVersion);
 await edit(admin,{operation:'confirm_date'});await syncRedemption(d,now);assert.equal((await row()).dateConfirmation,'confirmed');
 await d.prepare('UPDATE redemption_entries SET data=?').bind(JSON.stringify({action:'date',result:'date',resultDate:'2026-10-14',dateConfirmation:'pending',author:'Legacy'})).run();
 await assert.rejects(edit(admin,{operation:'confirm_date'}),/Подтверждение/);await syncRedemption(d,now);assert.equal((await row()).dateConfirmation,'expired');assert.equal((await row()).resultDate,'2026-10-14');assert(inWorkday(await row(),'2026-10-15'));assert(canSeeRedemption(op,await row(),false));
 await syncRedemption(d,now);assert.equal((await row()).dateConfirmation,'expired');
 await d.prepare('UPDATE orders SET data=?').bind(JSON.stringify({...order,cdekStatus:{code:'DELIVERED'}})).run();await syncRedemption(d,now);assert.equal((await row()).author,'API');assert.equal((await row()).result,'delivered');
 assert.equal(dayOf(new Date('2026-10-15T21:01:00Z')),'2026-10-16');assert(!closedTime(now));assert(!closedTime(new Date('2026-10-15T16:50:00Z')));
 assert(!inWorkday({entered_at:'2026-10-15T21:01:00Z'},'2026-10-15'));
 const archiveCases=[
  ['confirmed',{action:'date',result:'date',resultDate:'2026-10-20',dateConfirmation:'confirmed',lastDay:'2026-10-16'}],
  ['retry',{action:'refusal',result:'date',resultDate:'2026-10-20',refusalRetryUsed:true,lastDay:'2026-10-16'}],
  ['confirmed-today',{action:'date',result:'date',resultDate:'2026-10-20',dateConfirmation:'confirmed',lastDay:'2026-10-15',updatedAt:'2026-10-16T10:00:00Z'}],
  ['returned',{result:'returned',lastDay:'2026-10-16'}],
  ['delivered',{result:'delivered',lastDay:'2026-10-16'}],
  ['to-return',{result:'to_return',lastDay:'2026-10-15'}],
  ['future-untouched',{action:'date',result:'date',resultDate:'2026-10-20',dateConfirmation:'confirmed',lastDay:'2026-10-15'}]
 ];
 for(const [id,value] of archiveCases){
  await d.prepare('INSERT INTO orders VALUES(?,?,?)').bind(id,'c',JSON.stringify({...order,id})).run();
  await d.prepare('INSERT OR REPLACE INTO redemption_entries(order_id,entered_at,data) VALUES(?,?,?)').bind(id,'2026-10-15T09:00:00Z',JSON.stringify(value)).run();
 }
 await archiveRedemption(d,new Date('2026-10-16T17:00:00Z'));
 const endOfDay=(await d.prepare("SELECT data FROM redemption_archives WHERE day='2026-10-16'").first()).data;
 const archived=JSON.parse(endOfDay);
 for(const [id,value] of archiveCases){const saved=archived.find(r=>r.order_id===id);if(id==='future-untouched')assert(!saved);else{assert(saved,id+' missing from archive');assert.equal(saved.result,value.result);assert.equal(saved.resultDate,value.resultDate);}}
 await d.prepare("UPDATE redemption_entries SET data='{}' WHERE order_id='confirmed'").run();
 await archiveRedemption(d,new Date('2026-10-16T17:00:00Z'));
 assert.equal((await d.prepare("SELECT data FROM redemption_archives WHERE day='2026-10-16'").first()).data,endOfDay);
 await d.prepare('INSERT INTO orders VALUES(?,?,?)').bind('client-delivered','c',JSON.stringify({...order,id:'client-delivered',cdekStorageUntil:'2026-10-14'})).run();
 await d.prepare('INSERT OR REPLACE INTO redemption_entries(order_id,entered_at,data) VALUES(?,?,?)').bind('client-delivered',now.toISOString(),JSON.stringify({manualStorage:'2026-10-14'})).run();
 const reported=async()=>(await redemptionRows(d)).find(r=>r.order_id==='client-delivered');
 await editRedemption(d,op,{id:'client-delivered',version:(await reported()).version,action:'client_delivered',result:'client_delivered',comment:'Клиент подтвердил получение'},now);
 await syncRedemption(d,new Date('2026-10-16T10:00:00Z'));
 assert.equal((await reported()).result,'client_delivered');assert(inWorkday(await reported(),'2026-10-16'));assert(inWorkday(await reported(),'2026-10-17'));
 assert(!allowedResults('client_delivered',await reported(),'operator','2026-10-16').includes('delivered'));
 await archiveRedemption(d,new Date('2026-10-17T17:00:00Z'));
 const nextArchive=JSON.parse((await d.prepare("SELECT data FROM redemption_archives WHERE day='2026-10-17'").first()).data);
 assert.equal(nextArchive.find(r=>r.order_id==='client-delivered').author,'');
 assert.equal((await reported()).author,op.name,'Prior author remains available in source and history');
 await d.prepare('UPDATE orders SET data=? WHERE id=?').bind(JSON.stringify({...order,id:'client-delivered',cdekStatus:{code:'DELIVERED'}}),'client-delivered').run();
 await syncRedemption(d,new Date('2026-10-16T10:00:00Z'));
 assert.equal((await reported()).result,'delivered');assert.equal((await reported()).author,'API');assert(inWorkday(await reported(),'2026-10-16'));assert(!inWorkday(await reported(),'2026-10-17'));
 await d.prepare('UPDATE redemption_entries SET data=? WHERE order_id=?').bind(JSON.stringify({result:'date',resultDate:'2026-10-20',dateConfirmation:'confirmed',dateConfirmedAt:now.toISOString()}),'client-delivered').run();
 const verify={id:'client-delivered',version:(await reported()).version,operation:'verify_date'};
 await assert.rejects(editRedemption(d,op,verify,now),/сотрудник выкупа/);
 await editRedemption(d,buyer,verify,now);assert.equal((await reported()).dateVerifiedById,buyer.id);
 await assert.rejects(editRedemption(d,buyer,{...verify,version:(await reported()).version},now),/сотрудник выкупа/);
 await d.prepare('UPDATE redemption_entries SET data=? WHERE order_id=?').bind(JSON.stringify({result:'returned',returnWaybill:'TEST-RETURN',returnConfirmedAt:now.toISOString()}),'client-delivered').run();
 const verifyReturn={id:'client-delivered',version:(await reported()).version,operation:'verify_return'};
 await assert.rejects(editRedemption(d,buyer,verifyReturn,now),/автоматически|завершена/);
 await editRedemption(d,buyer,{...verifyReturn,operation:'return_waybill',returnWaybill:'NEW-RETURN',comment:'Исправлен номер'},now);
 assert.equal((await reported()).returnCheck.state,'pending');assert.equal((await reported()).returnWaybill,'NEW-RETURN');
 await assert.rejects(editRedemption(d,op,{...verifyReturn,version:(await reported()).version,operation:'return_waybill',returnWaybill:'FORGED',comment:'Нет доступа'},now));
 console.log('Redemption: enrollment, permissions, dates, rollover, immutable archive and API delivery passed');
}finally{d.close();}
