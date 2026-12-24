import type {Order,Employee} from './crm.ts';
import {money} from './crm.ts';
import type {Reminder} from './reminders.ts';
import type {ActivityDb} from './activity-store.ts';

export const feeMessage='Введите сумму вознаграждения курьера';
export function canSetReward(role:Employee['role'],order:Pick<Order,'status'|'delivery'>){
 return ['admin','logistic','chief_logistic'].includes(role)&&order.delivery==='moscow_courier'&&
  ['confirm','extra','packing','shipping','rework'].includes(order.status);
}
export const validReward=(n:number)=>Number.isFinite(n)&&n>0&&n<=1000000&&Math.abs(n*100-Math.round(n*100))<1e-6&&Math.round(n*100)>0;

// Money is in kopecks. A fee is not a cash transaction until the chief confirms the handoff.
export type CourierReward={order_id:string;courier_id:string;courier_name:string;fee:number|null;paid_at:string;order_amount:number;method:'cash'|'card';expense_id:string|null};
export const expenseId=(id:string)=>'courier-fee:'+id;
export async function rewardsForCash(d:ActivityDb,chiefId:string,pendingOnly=false){
 const rows=await d.prepare(`SELECT r.*,x.id AS expense_id FROM courier_rewards r
 LEFT JOIN cash_operations x ON x.id='courier-fee:'||r.order_id
 WHERE (x.id IS NULL AND EXISTS (SELECT 1 FROM orders o WHERE o.id=r.order_id
 AND json_extract(o.data,'$.status')='redeemed' AND json_extract(o.data,'$.delivery')='moscow_courier'
 AND json_extract(o.data,'$.courier.id')=r.courier_id AND json_extract(o.data,'$.redeemedAt')=r.paid_at))
 OR (x.sender=? AND ?=0) ORDER BY r.paid_at DESC,r.order_id`).bind(chiefId,pendingOnly?1:0).all();
 return rows.results as CourierReward[];
}
export async function rewardTasks(d:ActivityDb,e:Employee):Promise<Reminder[]>{
 if(e.role!=='chief_logistic'||e.cashDisabled||!await d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='courier_rewards'").first())return [];
 return (await rewardsForCash(d,e.id,true)).map(r=>({
  kind:'task',id:'task:courier-fee:'+r.order_id,orderId:r.order_id,clientId:'',at:r.paid_at,
  title:'Рассчитайтесь с курьером за заказ '+r.order_id,
  text:r.courier_name+' · '+(r.fee===null?'Укажите вознаграждение':money(r.fee/100))
 }));
}

// Keep the original receipt and expense in the ledger. Only their display order changes.
export function groupCourierHistory<T extends {id:string;order_id?:string|null;kind:string;created_at:string}>(operations:T[],rewards:CourierReward[]){
 const payments=new Map(operations.filter(o=>o.kind==='receipt'&&o.order_id).map(o=>[o.order_id,o]));
 const byId=new Map(operations.map(o=>[o.id,o]));
 const grouped=new Set<string>();
 type Row={reward?:CourierReward;receipt?:T;expense?:T;operation?:T;at:string;pending:boolean};
 const rows:Row[]=[];
 for(const reward of rewards){
  const receipt=payments.get(reward.order_id);
  const expense=reward.expense_id?byId.get(reward.expense_id):undefined;
  if(receipt)grouped.add(receipt.id);
  if(expense)grouped.add(expense.id);
  rows.push({reward,receipt,expense,at:receipt?.created_at??reward.paid_at,pending:!reward.expense_id});
 }
 for(const operation of operations)if(!grouped.has(operation.id))rows.push({operation,at:operation.created_at,pending:false});
 return rows.sort((a,b)=>Number(b.pending)-Number(a.pending)||b.at.localeCompare(a.at));
}
