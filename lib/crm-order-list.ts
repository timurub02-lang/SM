import {canReviewOrders} from './order-review-access.ts';
import {postalBuyoutPending} from './postal-buyout-report.ts';
import {orderStageDate} from './order-stage-date.ts';
import {orderNextAction} from './order-next-action.ts';
import {inDeliveryWorkspace,packingDisplayStage} from './packing-display-stage.ts';
import {departmentOrders,reworkStage,confirmationStage,orderLocation,statuses,total,type Order,type State,type Employee} from './crm.ts';
import {operationalOrderHidden,showOrderInList,orderDisplayGroup} from './order-premium-stage.ts';
import {courierDoorRefusal,courierWarehouseReturn} from './courier.ts';
import {normalizeOrderSearch} from './order-search.ts';
import {compareRedemptionPriority,eligibleForRedemption} from './redemption-priority.ts';
export const orderListViews=['orders','rework','confirm','check','shipping','moscow','post'] as const;
export const orderSortKeys=['stageDate','createdAt','id','client','status','location','action','total','manager','logisticComment'] as const;
export type OrderSortKey=typeof orderSortKeys[number];
export type OrderListQuery={view:string;filter:string;query:string;showNextPremium:boolean;sort?:OrderSortKey;manualSort?:boolean;direction?:'asc'|'desc'};
export const sortableOrderViews=['orders','confirm','shipping','post','moscow'];
export function orderListTab(o:Order,view:string,now:number,policy:State['settings']['orderPolicy']){
 switch(view){
  case 'orders':return orderDisplayGroup(o).id;
  case 'confirm':return confirmationStage(o,now,policy);
  case 'rework':return reworkStage(o,now,policy);
  case 'check':return o.zvd?'zvd':'new';
  default:return packingDisplayStage(o,now);
 }
}
export function searchResultTabs(orders:Order[],view:string,now:number,policy:State['settings']['orderPolicy']){
 return [...new Set(orders.map(o=>orderListTab(o,view,now,policy)))];
}
export function deliveryStageTabs(view:string){
 return [{id:"new",label:"Новый"},...(view==="shipping"?[{id:"calculated",label:"Доставка рассчитана"}]:[]),{id:"waybill",label:"Накладная на сборку"},{id:"exported",label:view==="moscow"?"У Курьера":view==="post"?"Почта России":"Получить накладную СДЭК"},...(view==="shipping"?[{id:"dispatched",label:"Выгружен в СДЭК"},{id:"in_cdek",label:"В СДЭК"}]:[]),...(view==="moscow"?[{id:"operator",label:"В работе у оператора"}]:[]),...(["moscow","post"].includes(view)?[{id:"paid",label:"Оплачен"},{id:"payment_received",label:"Оплата принята"}]:[]),{id:"returned",label:"Возврат"},{id:"warehouse_returned",label:"Возврат на склад"}];
}
export function cdekListAction(o:Order){
 return o.cdekExported?'Накладная СДЭК':!o.cdekTariff?'Рассчитать доставку':!o.packingWaybillAt?'Накладная на сборку':'Подготовить выгрузку';
}
export function filteredOrderList(state:State,employee:Employee,{view,filter,query,showNextPremium,sort='stageDate',direction='desc',manualSort=false}:OrderListQuery,reminderNow=Date.now()){
 const actor=employee.id,clientsById=new Map(state.clients.map(c=>[c.id,c]));
 const employeesById=new Map(state.employees.map(e=>[e.id,e]));
 const cdekTabs=view==='shipping'?deliveryStageTabs(view):[];
 const canManageShipping=['logistic','chief_logistic','admin'].includes(employee.role);
 const value=(o:Order):string|number=>{switch(sort){
  case 'stageDate':return Date.parse(orderStageDate(o).at||'')||0;
  case 'createdAt':return Date.parse(o.createdAt)||0;
  case 'id':return o.id;
  case 'client':return clientsById.get(o.clientId)?.name||'';
  case 'status':return view==='orders'?orderDisplayGroup(o).label+' '+statuses[o.status]:cdekTabs.find(tab=>tab.id===packingDisplayStage(o,reminderNow))?.label||statuses[o.status];
  case 'logisticComment':return o.logisticComment||'';
  case 'location':return orderLocation(o);
  case 'action':
   if(view==='shipping'&&canManageShipping&&['packing','phone','shipping','pickup'].includes(o.status))return cdekListAction(o);
   if(shippingView&&courierWarehouseReturn(o))return o.warehouseReturnedAt?'Принят на склад':canManageShipping?'Возврат на склад':'Ожидает приёма на склад';
   return orderNextAction(o);
  case 'total':return total(o);
  case 'manager':return employeesById.get(o.manager)?.login||employeesById.get(o.manager)?.name||'';
 }};
 const compare=(a:Order,b:Order)=>{const av=value(a),bv=value(b);if(sort==='stageDate'&&(!av||!bv))return Number(!av)-Number(!bv)||(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0);return (typeof av==='number'&&typeof bv==='number'?av-bv:String(av).localeCompare(String(bv),'ru',{numeric:true,sensitivity:'base'}))*(direction==='asc'?1:-1)||(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0)||a.id.localeCompare(b.id);};
 const shippingView=['shipping','moscow','post'].includes(view);
 const scopedOrders=(view==='check'&&canReviewOrders(employee)?state.orders:employee.role==='operator'?state.orders.filter(o=>o.manager===actor):employee.role==='department_head'?departmentOrders(state.orders,state.employees,employee):state.orders).filter(o=>!o.zvd||['admin','operator','department_head'].includes(employee.role));
 const visibleOrders=view==='orders'?scopedOrders.filter(o=>showOrderInList(o,clientsById.get(o.clientId),employee.role,reminderNow)):['moscow','post','shipping'].includes(view)?scopedOrders.filter(o=>!operationalOrderHidden(o,employee.role==='admin'?'logistic':employee.role,reminderNow)):scopedOrders;
 const prioritizeRedemption=view==='orders'&&filter==='sent',redemptionStatuses=state.redemptionStatuses||[];
 const redemptionPriority=(a:Order,b:Order)=>manualSort?Number(eligibleForRedemption(b,redemptionStatuses))-Number(eligibleForRedemption(a,redemptionStatuses)):compareRedemptionPriority(a,b,redemptionStatuses,workedBuyoutToday,awaitingBuyoutOperator);
 const awaitingBuyoutOperator=new Set(Object.entries(state.redemptionResults||{}).filter(([,r])=>r.awaitingOperator).map(([id])=>id));
 const workedBuyoutToday=new Set(Object.entries(state.redemptionResults||{}).filter(([,r])=>r.workedToday).map(([id])=>id));
 return visibleOrders.filter(o=>{const c=clientsById.get(o.clientId);return c&&normalizeOrderSearch(`${c.name} ${c.phone} ${c.city} ${o.id}`).includes(normalizeOrderSearch(query))&&(view==="rework"?o.status==="rework":view==="confirm"?["confirm","extra"].includes(o.status):view==="check"?o.status==="check":!shippingView||inDeliveryWorkspace(o,view))&&(!!query.trim()||view==="check"&&(filter==="review-all"||(filter==="zvd"?!!o.zvd:!o.zvd))||filter==="all"&&view!=="check"||(view==='orders'&&filter==='accrued'&&showNextPremium?!!state.premiumNextPeriod&&o.premiumNextPeriod===state.premiumNextPeriod:filter===orderListTab(o,view,reminderNow,state.settings.orderPolicy)));}).sort((a,b)=>{
  const postalPriority=view==='post'?Number(postalBuyoutPending(b))-Number(postalBuyoutPending(a)):0;
  const commonPriority=postalPriority||Number(!!a.zvd)-Number(!!b.zvd);
  if(commonPriority)return commonPriority;
  if(view==='orders'){
   const newDraftPriority=employee.role==='admin'&&filter==='new'&&!query.trim()?Number(b.status==='draft')-Number(a.status==='draft'):0;
   return newDraftPriority||(prioritizeRedemption?redemptionPriority(a,b):0)||compare(a,b);
  }
  const doorPriority=Number(!!courierDoorRefusal(b))-Number(!!courierDoorRefusal(a));
  if(doorPriority)return doorPriority;
  if(manualSort&&sortableOrderViews.includes(view))return compare(a,b);
  if(view==='rework')return (Date.parse(a.reworkDeadline||'')||Infinity)-(Date.parse(b.reworkDeadline||'')||Infinity);
  if(view==='confirm'&&['expiring','repeat_expiring'].includes(filter))return (Date.parse(a.noAnswerDeadline||'')||Infinity)-(Date.parse(b.noAnswerDeadline||'')||Infinity);
  return 0;
 });
}
