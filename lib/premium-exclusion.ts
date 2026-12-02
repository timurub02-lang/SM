import type {Employee,Order} from './crm.ts';
import {legacyPremiumPaid} from './legacy-premium-paid.ts';
import {orderKey,recalculateRow,type PremiumLedger} from './premium-ledger.ts';
import type {PaidHistory} from './premium-paid-history.ts';
export function changePremiumExclusion(ledger:PremiumLedger,order:Order,actor:Employee,exclude:boolean,reason:string,at:string,history:PaidHistory|null){
 if(actor.role!=='admin')throw Error('Действие доступно только администратору');
 if(!reason.trim()||reason.trim().length>3000)throw Error('Укажите причину (до 3000 символов)');
 const key=orderKey(order);
 if(legacyPremiumPaid(order)||Object.values(ledger.periods).some(p=>p.status==='paid'&&(p.orders||[]).some(o=>o.externalId===key))||!order.importedPayment&&history?.orders.some(o=>o.externalId===key))throw Error('Премия уже выплачена. Используйте отдельное удержание');
 if(exclude&&order.status!=='redeemed')throw Error('Исключить можно только оплаченный или начисленный заказ');
 if(exclude===!!order.premiumExclusion)throw Error('Состояние премии уже изменилось. Обновите заказ');
 const next=structuredClone(ledger),changed={...order,updatedAt:at};
 if(exclude)changed.premiumExclusion={at,by:actor.id,reason:reason.trim()};else{delete changed.premiumExclusion;changed.premiumRestoredAt=at;}
 const affected=new Set<string>();
 for(const [id,p] of Object.entries(next.periods)){
  if(p.status==='paid'||!p.orders)continue;
  const from=exclude?p.orders:p.excludedOrders||[],member=from.find(o=>o.externalId===key);if(!member)continue;
  p.financialOrders??=[...p.orders,...(p.excludedOrders||[])];
  if(exclude){p.orders=p.orders.filter(o=>o.externalId!==key);p.excludedOrders=[...(p.excludedOrders||[]),member];}
  else{p.excludedOrders=(p.excludedOrders||[]).filter(o=>o.externalId!==key);p.orders.push(member);}
  const amounts=new Map<string,number>();for(const o of p.orders)if(o.employeeId)amounts.set(o.employeeId,(amounts.get(o.employeeId)||0)+Math.round(o.amount*100));
  const departments=new Set<string>([member.department]);
  const prior=structuredClone(p.rows||[]),signatures=structuredClone(p.signatures);
  p.rows=(p.rows||[]).map(row=>{
   if(row.employeeId!==member.employeeId&&!row.terms?.links.some(l=>l.operatorId===member.employeeId))return row;
   const volume=(amounts.get(row.employeeId||'')||0)/100;
   const commission=row.role==='operator'?Math.round(volume*row.rate)/100:Math.round((row.terms?.links.reduce((s,l)=>s+(l.operatorId?Math.round((amounts.get(l.operatorId)||0)*l.rate/100):0),0)||0))/100;
   if(volume===row.volume&&commission===row.commission)return row;
   departments.add(row.department);
   return recalculateRow({...row,volume,commission},row.input,row.rate,id,row.roundTo50??true);
  });
  p.returns=[...(p.returns||[]),{at,by:actor.id,rows:prior,signatures}];
  for(const signer of p.signers||[])if(departments.has(signer.department)){delete p.signatures[signer.id];affected.add(signer.department);}
 }
 next.revision=crypto.randomUUID();
 return {ledger:next,order:changed,affected:[...affected]};
}
