import {cancellationNeedsLogistic} from './order-cancellation.ts';
import {returnReconciliationView} from './return-reconciliation-batch.ts';
import {recentPaidOrderNotices} from './paid-order-notice.ts';
import {maintainReminders} from './reminder-maintenance';
import {courierDoorNoticeId,courierDeadline,courierStage} from './courier.ts';
import {draftDeadline,scheduledCalls,type State,type Employee} from './crm';
import {db} from './db';
import {initReminderStore,isCourierHandoffTitle} from './reminder-store.ts';
import {seesOrder,ownsClient} from './permissions';
export type Reminder={acknowledgedAt?:string;incomingId?:string;kind?:"incoming-owner"|"cash-change"|"buyout-info"|"shipment-result"|"order-edit"|"order-cancelled"|"client-released"|"order-blacklist"|"order-paid"|"order-cancellation"|"incoming"|"task"|"call"|"draft"|"order-decision"|"cdek-deletion"|"courier"|"courier-door"|"courier-receipt"|"courier-warning"|"courier-delivery";decision?:"approved"|"rejected";resolved?:boolean;id:string;clientId:string;orderId?:string;requestId?:string;title:string;text:string;at:string;due?:string;readAt?:string};
export async function initReminders(){await initReminderStore(db());}
export {orderDecisionReminder} from './reminder-maintenance';
export async function saveReminders(s:State,employeeId?:string,clientId?:string){return maintainReminders(db(),s,employeeId,clientId);}
export async function employeeReminders(s:State,e:Employee){
 const rows=await db().prepare('SELECT data,read_at FROM reminders WHERE employee_id=? ORDER BY at DESC,id DESC').bind(e.id).all<{data:string;read_at:string|null}>();
 const own=resolveEmployeeReminders(s,e,rows.results);
 if(['admin','logistic','chief_logistic'].includes(e.role)){const batch=await returnReconciliationView(db());const pending=batch.rows.filter(r=>r.check?.state!=='confirmed');if(pending.length)own.push({kind:'task',id:'task:return-reconciliation-batch',clientId:'',title:'Сверьте возвраты · '+pending.length,text:'Полный список возвратов, включая историю без заказов CRM',at:pending[0].deliveredAt});}
 if(e.role!=='admin')return own;
 const merged=new Map(own.map(r=>[r.id,r]));
 for(const r of await recentPaidOrderNotices(db()))if(!merged.has(r.id))merged.set(r.id,r);
 return [...merged.values()].sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
}
export function resolveEmployeeReminders(s:State,e:Employee,rows:{data:string;read_at:string|null}[]){
 const activeCalls=new Set(scheduledCalls(s.orders,e,s.employees).map(o=>`call:${o.id}:${o.due}`));
 const orders=new Map(s.orders.map(o=>[o.id,o])),clients=new Map(s.clients.map(c=>[c.id,c]));
 return rows.map(r=>({...JSON.parse(r.data),readAt:r.read_at||undefined}) as Reminder).filter(r=>{
  if(r.kind==='courier'&&isCourierHandoffTitle(r.title))return false;
  if(e.role==='admin'&&r.kind==='order-paid')return true;
  if(r.kind==='cash-change')return e.role==='admin'&&!r.acknowledgedAt;
  if(e.role==='admin'&&!r.requestId&&r.kind!=='cdek-deletion')return false;
  // A personal receipt remains available after recall removes the courier's access to the order.
  if(r.kind==='buyout-info')return ['redemption','admin'].includes(e.role);
  if(r.kind==='shipment-result')return ['operator','department_head','admin'].includes(e.role);
  if(r.kind==='incoming-owner')return e.role==='operator';
  if(r.kind==='order-cancelled'||r.kind==='client-released')return ['operator','department_head'].includes(e.role);
  if(r.kind==='courier-receipt')return e.role==='courier';
  if(r.kind==='cdek-deletion'&&!['admin','chief_logistic'].includes(e.role))return false;
  if(r.orderId){const o=orders.get(r.orderId);return !!o&&seesOrder(e,o,s.employees);}
  const c=clients.get(r.clientId);return !!c&&ownsClient(e,c,s.employees);
 }).map(r=>{
  if(r.kind==='order-cancellation'){const o=orders.get(r.orderId!);return {...r,resolved:!o||!cancellationNeedsLogistic(o)||r.id!==`cancel:${o.cancellationRequest?.id}:pending`};}
  if(r.id.startsWith('call:'))return {...r,resolved:!activeCalls.has(r.id)};
  if(r.kind==='courier-door'){const o=orders.get(r.orderId!);return {...r,resolved:!o||r.id!==courierDoorNoticeId(o)};}
  if(r.kind==='courier-warning')return {...r,resolved:courierDeadline(orders.get(r.orderId!)!)!==r.due};
  if(r.kind==='courier-delivery'){const o=orders.get(r.orderId!)!;return {...r,resolved:courierStage(o)!=='delivery'||o.courier?.postponement?.state!=='approved'||o.courier.postponement.at!==r.due};}
  if(r.kind!=='draft')return r;
  const order=orders.get(r.orderId!)!;const resolved=draftDeadline(order)!==r.due;
  return {...r,resolved,...(resolved?{text:order.status==='refused'?'Заказ отменён':order.status==='draft'?'Напоминание больше не актуально':'Заказ передан логисту'}:{})};
 });
}
