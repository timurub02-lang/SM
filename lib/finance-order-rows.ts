import type {Order,Employee,Client} from './crm.ts';
import {premiumOrders} from './premium-orders.ts';
import {isCdekOrder} from './cdek-remittance.ts';
import {periodForReceipt} from './premium-periods.ts';

export function financeOrderRows(orders:Order[],employee:Employee,employees:Employee[],clients:Client[]){
 const staff=new Map(employees.map(e=>[e.id,e]));
 const names=new Map(clients.map(c=>[c.id,c.name]));
 return premiumOrders(orders,employee,employees).map(({order,date,amount,registry,periodId})=>{
  const manager=staff.get(order.manager);
  const paid=order.importedPayment?.amount??(isCdekOrder(order)?order.cdekRemittances![0].collectedCents/100:amount);
  return {id:order.id,manager:order.manager,department:manager?.department,managerName:manager?.name,login:manager?.login,client:names.get(order.clientId),
   delivery:order.delivery,date,amount,paid,registry,source:order.importedPayment?.source,legacy:!!order.legacyLv,stage:order.premiumStage,
   periodId:order.premiumStage?.periodId||periodId||periodForReceipt(date)?.id||'unassigned'};
 });
}
