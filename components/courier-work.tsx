'use client';
import {internalDeadline} from '@/lib/internal-timers';
import {useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {stamp,money,type Order,type Employee} from '@/lib/crm';
import {courierDoorRefusal,courierLabel,courierParcelLocation,courierPhase,courierDeadline,courierTimeLeft,courierWaitingSince,courierStage,canEditRecalledCourierOrder} from '@/lib/courier';
import {isDepartmentOrder} from '@/lib/department-orders';

export function CourierWork({order:o,employee,staff,busy,mutate}:{order:Order;employee:Employee;staff:Employee[];busy:boolean;mutate:(p:Record<string,unknown>)=>Promise<boolean>}){
 const [reason,setReason]=useState('');
 const c=o.courier,phase=courierPhase(o),deadline=courierDeadline(o),stage=courierStage(o),request=o.courierRepackRequest;
 const needsRepack=!!request&&!request.completedAt;
 const operator=(employee.role==='admin'||employee.role==='operator'&&o.manager===employee.id||isDepartmentOrder(employee,o,staff))&&phase==='operator'&&o.status==='rework';
 const act=(operation:string,extra:Record<string,unknown>={})=>void mutate({action:'courierWorkflow',operation,id:o.id,version:o.version,...extra});
 if(courierDoorRefusal(o))return null;
 if(!c&&!o.courierRecall)return <section className="notice stack courier-work-panel"><strong>{courierLabel(o)}</strong><p>Посылка: {courierParcelLocation(o)}</p></section>;
 if(!c)return o.courierRecall&&['packing','rework'].includes(o.status)?<section className="notice stack courier-work-panel"><strong>{o.status==='rework'?'Заказ в работе у оператора · возврат после пересборки':'Заказ возвращён на сборку'}</strong><p>{o.courierRecall.reason}. Приём подтверждён {stamp(o.courierRecall.completedAt!,'Europe/Moscow')} МСК. {o.courierRecall.returnedAt?'Посылка снята с отчёта курьера, товары остаются в резерве заказа.':'Курьер ещё не принимал посылку. Заказ снова на сборке у логиста.'}</p>{o.status==='rework'&&<p>Посылка на складе. Свяжитесь с клиентом, затем верните заказ логисту на сборку или зафиксируйте отказ. Общий запас доработки не начинается заново.</p>}{needsRepack?<p><b>Ожидаются правки корзины:</b> {request.reason}. {canEditRecalledCourierOrder(o,employee,staff)?'Откройте «Адрес и товары», внесите изменения и сохраните заказ.':'Оператор или администратор должен сохранить исправленный заказ. После этого можно подготовить новую накладную.'}</p>:<p>После возврата заказа на сборку логист подготовит новую накладную и передаст собранный заказ курьеру.</p>}</section>:<section className="notice stack courier-work-panel"><strong>{courierLabel(o)}</strong><p>Посылка: {courierParcelLocation(o)}</p></section>;
 return <section className="notice stack courier-work-panel"><strong>{courierLabel(o)}</strong><p>Посылка: {courierParcelLocation(o)}<br/>Курьер: {c.name} · {money(c.amount)}<br/>Передан: {stamp(c.assignedAt,'Europe/Moscow')} МСК</p>
 {!c.acceptedAt?<p>Ожидает приёма: {courierWaitingSince(o)}. {c.phase==='pending'?'Таймер подтверждения начнётся после фактического приёма посылки.':'Заказ уже подтверждён; после приёма курьер продолжит доставку.'}</p>:<p>Посылка принята: {stamp(c.acceptedAt,'Europe/Moscow')} МСК. {stage==='settled'?'Расчёт завершён.':'Посылка остаётся под отчётом курьера до сдачи денег или подтверждения физического приёма логистом.'}</p>}
 {deadline&&<p>До возврата оператору: <b>{courierTimeLeft(deadline)}</b> · {stamp(deadline,'Europe/Moscow')} МСК. Недозвон и перезвон срок не продлевают.</p>}
 {c.workReason&&phase==='operator'&&<p><b>Причина передачи:</b> {c.workReason}</p>}
 {c.operatorBudgetMs!==undefined&&<p>Общий запас доработки у оператора: <b>{c.operatorBudgetMs===null?'без ограничения':courierTimeLeft(o.reworkDeadline||internalDeadline(new Date().toISOString(),c.operatorBudgetMs/3600000))}</b>. {phase==='operator'?'Сейчас расходуется.':'Сейчас приостановлен.'} Повторная передача не восстанавливает запас.</p>}
 {c.postponement&&<p><b>{c.postponement.state==='pending'?'Запрошен перенос доставки':c.postponement.state==='approved'?'Доставка согласована':'Перенос отклонён'}:</b> {stamp(c.postponement.at,'Europe/Moscow')} МСК<br/>{c.postponement.reason}</p>}
 {needsRepack&&<p><b>Запрос на пересборку:</b> {request.reason}<br/>{request.name} · {stamp(request.at,'Europe/Moscow')} МСК. До отзыва логистом общий срок работы оператора продолжает идти.</p>}
 {c.recall&&<p><b>Отзыв на сборку:</b> {c.recall.reason}<br/>{c.recall.name} · {stamp(c.recall.requestedAt,'Europe/Moscow')} МСК</p>}
 {phase==='recall'&&<p>Ожидается физическая передача посылки курьером. Доставка и подтверждение остановлены.</p>}

 {operator&&<>{employee.role!=='department_head'&&<p>Можно изменить адрес, комментарий и цену в «Адрес и товары». Для изменения товара или количества запросите пересборку.</p>}{!needsRepack&&<>{employee.role!=='department_head'&&<details><summary>Изменить товар или количество — запросить пересборку</summary><label>Что нужно изменить<textarea rows={2} maxLength={1000} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)} placeholder="Укажите товар и нужное количество"/></label><button className="secondary" disabled={busy||!reason.trim()} onClick={()=>act('requestRepack',{reason})}>Отправить запрос логисту</button></details>}</>}</>}

 </section>;
}

export function CourierRecallAction({order:o,employee,busy,mutate}:{order:Order;employee:Employee;busy:boolean;mutate:(p:Record<string,unknown>)=>Promise<boolean>}){
 const [open,setOpen]=useState(false),[reason,setReason]=useState(''),[received,setReceived]=useState(false);
 const c=o.courier,phase=courierPhase(o),stage=courierStage(o),request=o.courierRepackRequest;
 if(o.delivery!=='moscow_courier'||!c||courierDoorRefusal(o)||!['admin','logistic','chief_logistic'].includes(employee.role)||['none','settled','money'].includes(stage)||['returned','refused'].includes(o.status)||phase==='recall')return null;
 const receiving=phase==='recall_returned';
 const title=receiving?'Принять посылку на сборку':c.acceptedAt?'Запросить возврат посылки на сборку':'Отозвать заказ до приёма курьером';
 return <><div className="order-quick-bar"><div className="order-quick-buttons"><button type="button" className="secondary return-operator-button" disabled={busy} onClick={()=>{setReason(request&&!request.completedAt?request.reason:'');setReceived(false);setOpen(true);}}>{title} ▾</button></div></div><Dialog open={open} onOpenChange={value=>{if(!busy)setOpen(value);}}><DialogContent className="form-dialog order-quick-dialog"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{o.id}</DialogDescription></DialogHeader>{receiving?<><p>Курьер отметил передачу посылки. Подтвердите фактический приём: после этого посылка будет снята с его отчёта, заказ вернётся в «Курьер Москва → Новый».</p><label><input type="checkbox" checked={received} disabled={busy} onChange={e=>setReceived(e.target.checked)}/> Посылка фактически получена</label><button type="button" className="primary" disabled={busy||!received} onClick={async()=>{if(await mutate({action:'courierWorkflow',operation:'receiveRecall',id:o.id,version:o.version,confirmed:true}))setOpen(false);}}>Принять посылку на сборку</button></>:<><p>{c.acceptedAt?'Курьеру придёт запрос. Посылка останется под его отчётом до подтверждения приёма логистом.':'Заказ вернётся в «Курьер Москва → Новый». Потребуется новая накладная на сборку.'}</p><label>Причина отзыва<textarea rows={2} maxLength={1000} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Что нужно исправить в заказе"/></label><button type="button" className="secondary" disabled={busy||!reason.trim()} onClick={async()=>{if(await mutate({action:'courierWorkflow',operation:'recall',id:o.id,version:o.version,reason:reason.trim()}))setOpen(false);}}>{c.acceptedAt?'Запросить возврат на сборку':'Отозвать на сборку'}</button></>}</DialogContent></Dialog></>;
}

export function CourierReturnAction({order:o,employee,staff,busy,mutate}:{order:Order;employee:Employee;staff:Employee[];busy:boolean;mutate:(p:Record<string,unknown>)=>Promise<boolean>}){
 const [open,setOpen]=useState(false),[day,setDay]=useState(''),[details,setDetails]=useState('');
 const operator=(employee.role==='admin'||employee.role==='operator'&&o.manager===employee.id||isDepartmentOrder(employee,o,staff))&&courierPhase(o)==='operator'&&o.status==='rework';
 if(!operator||!o.courier||courierDoorRefusal(o)||o.courierRepackRequest&&!o.courierRepackRequest.completedAt)return null;
 async function handoff(){
  if(!day||busy)return;
  if(await mutate({action:'courierWorkflow',operation:'confirm',id:o.id,version:o.version,deliveryInstruction:{day,details}}))setOpen(false);
 }
 return <div className="order-quick-bar"><div className="order-quick-buttons">
  <button type="button" className="primary" disabled={busy} onClick={()=>setOpen(true)}>Вернуть курьеру — клиент готов выкупить</button>
 </div><Dialog open={open} onOpenChange={setOpen}><DialogContent><DialogHeader>
  <DialogTitle>Когда доставить заказ?</DialogTitle><DialogDescription>Курьер увидит договорённость в карточке заказа {o.id}.</DialogDescription>
 </DialogHeader><div className="stack">
  <label>Дата доставки<input type="date" required value={day} onChange={e=>setDay(e.target.value)}/></label>
  <label>Время и указания курьеру<textarea rows={3} maxLength={1000} value={details} onChange={e=>setDetails(e.target.value)} placeholder="Например, с 14:00 до 16:00, позвонить за час"/></label>
  <button type="button" className="primary" disabled={busy||!day} onClick={()=>void handoff()}>Передать курьеру</button>
 </div></DialogContent></Dialog></div>;
}
