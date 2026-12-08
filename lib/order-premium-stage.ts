import {courierWarehouseReturn} from './courier.ts';
import {legacyPremiumPaid} from './legacy-premium-paid.ts';
import {releasedOrderReadOnly,statuses,orderGroup,orderGroups,type Order,type Client,type Employee} from './crm.ts';

export type OrderPremiumStage={status:'accrued'|'paid';periodId:string;paidAt?:string};
const transferred={id:'transferred',label:'Передан'};
const accrued={id:'accrued',label:'Начислено'};
const paid={id:'premium_paid',label:'Выплачено'};
export const orderDisplayGroups=orderGroups.flatMap(group=>group.id==='new'?[group,transferred]:group.id==='paid'?[group,accrued,paid]:[group]);
// Financial stages only affect the order list, never fulfilment or retention.
export function orderFinancialGroup(order:Order){
 if(order.zvd)return transferred;
 if(order.status==='confirm')return transferred;
 if(order.status==='redeemed'&&order.premiumStage?.periodId){
  if(order.premiumStage.status==='accrued')return accrued;
  if(order.premiumStage.status==='paid')return paid;
 }
 // Imported LV labels are provisional: they do not enter the paid payroll ledger.
 if(order.status==='redeemed'&&(order.legacyLv?.paymentPendingReview||legacyPremiumPaid(order)))return paid;
 return orderGroup(order);
}

// This explicit exclusion moves a row in the workspace only. It creates no payroll stage.
export function orderDisplayGroup(order:Order){
 const group=orderFinancialGroup(order);
 return group.id==='paid'&&order.status==='redeemed'&&order.premiumExclusion?.showAsAccrued
  ?{id:accrued.id,label:'Начислено · Без премии'}:group;
}

export function orderCurrentStatusLabel(order:Order){
 return order.status==='redeemed'?orderDisplayGroup(order).label:statuses[order.status];
}

// Existing paid orders are archived immediately; subsequent payments get 48 hours.
const paidArchiveStartedAt=Date.parse('2026-11-15T21:30:16Z');
export function paidOrderArchived(order:Order,now=Date.now()){
 if(order.status!=='redeemed')return false;
 if(order.premiumStage?.status==='accrued')return false;
 if(order.premiumStage?.status!=='paid'&&!legacyPremiumPaid(order))return false;
 const at=Date.parse(order.premiumStage?.paidAt||order.priorPremiumPaid?.at||'');
 return !Number.isFinite(at)||at<=paidArchiveStartedAt||now>=at+48*3600000;
}

export function returnedOrderHidden(order:Order,role:Employee['role'],now=Date.now()){
 if(order.status!=='returned'&&!(courierWarehouseReturn(order)&&['logistic','chief_logistic'].includes(role)))return false;
 if(!['logistic','chief_logistic'].includes(role))return true;
 if(order.cdekReturnReceipt&&order.cdekReturnReceipt.check?.state!=='confirmed')return false;
 const at=Date.parse(order.cdekReturnReceipt?.check?.at||order.warehouseReturnedAt||'');
 return Number.isFinite(at)&&now>=at+48*3600000;
}

export function operationalOrderHidden(order:Order,role:Employee['role'],now=Date.now()){
 if(paidOrderArchived(order,now)||returnedOrderHidden(order,role,now))return true;
 // A courier parcel still needs physical warehouse receipt before logistics can archive it.
 if(courierWarehouseReturn(order)&&['logistic','chief_logistic'].includes(role))return false;
 const at=Date.parse(order.cancelledAt||order.updatedAt||'');
 return order.status==='refused'&&Number.isFinite(at)&&now>=at+24*3600000;
}

// Only the operational list is pruned; payroll history retains its original membership.
export function showOrderInList(order:Order,client:Client|undefined,role:Employee["role"],now=Date.now()){
 if(operationalOrderHidden(order,role,now))return false;
 if(order.status==='rework'&&['operator','department_head'].includes(role))return false;
 const group=orderDisplayGroup(order).id;
 if(releasedOrderReadOnly(role,order,client))return !(order.premiumStage?.status==='paid'||legacyPremiumPaid(order));
 const hideUnassigned=(group==="premium_paid"&&!!order.legacyLv?.paymentPendingReview&&order.premiumStage?.status!=="paid")&&["admin","operator","department_head"].includes(role);
 return !hideUnassigned||!!client?.owner&&client.owner===order.manager;
}
