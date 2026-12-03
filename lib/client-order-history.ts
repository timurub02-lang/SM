import {total,type Order} from './crm.ts';
import {isBasketTotal} from './basket-total.ts';
export type ClientOrderHistoryEntry={externalId:string;source:'LV';status:'paid'|'returned';createdAt:string;completedAt?:string;amount:number;items:{name:string;quantity?:number}[];importedAt:string};
export function clientHistoryEntries(history:ClientOrderHistoryEntry[],orders:Order[]){
 const existing=new Set(orders.flatMap(o=>[o.id,o.legacyLv?.orderId].filter(Boolean)));
 return history.filter(h=>!existing.has(h.externalId)&&!existing.has('LV-'+h.externalId)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}

export function clientOrderSummary(o:Order,alias?:string){
 return {id:o.id,createdAt:o.createdAt,status:o.status,redeemedAt:o.redeemedAt,extra:o.extra,
  legacyStatus:o.legacyLv?o.legacyLv.status||'':undefined,ownerLabel:o.manager?alias?.trim()||'Псевдоним не указан':'Не указан',
  products:o.items.filter(item=>!isBasketTotal(item)&&item.name.trim()).map(item=>item.name+' × '+item.quantity+' шт.').join(' · '),amount:total(o)};
}
export type ClientOrderSummary=ReturnType<typeof clientOrderSummary>;
