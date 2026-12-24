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

export function reviewOrderHistory(currentId:string,orders:Order[],archive:ClientOrderHistoryEntry[],page:number){
 const previous=orders.filter(o=>o.id!==currentId);
 const crm=previous.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||a.id.localeCompare(b.id));
 const start=page*50;
 return {
  crmTotal:crm.length,archiveTotal:archive.length,
  paid:crm.filter(o=>o.status==='redeemed').length+archive.filter(o=>o.status==='paid').length,
  returned:crm.filter(o=>o.status==='returned').length+archive.filter(o=>o.status==='returned').length,
  crm:crm.slice(start,start+50).map(o=>{
   const {id,createdAt,status,amount,products}=clientOrderSummary(o);
   return {id,createdAt,status,amount,products};
  }),
  archive:archive.slice(start,start+50).map(o=>({
   id:'ЛВ №'+o.externalId,createdAt:o.createdAt,status:o.status,amount:o.amount,
   products:o.items.map(i=>i.name+(i.quantity===undefined?'':' × '+i.quantity+' шт.')).join(' · ')
  }))
 };
}
export type ReviewHistoryPage=ReturnType<typeof reviewOrderHistory>;
