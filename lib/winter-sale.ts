import type {ActivityDb} from './activity-store.ts';
import {orderGroup,type Order} from './crm.ts';

const end = Date.parse('2027-01-11T00:00:00+03:00');
const moscowDay = (ms:number)=>new Date(ms+10800000).toISOString().slice(0,10);
const saleKey = (actor:string,ms:number)=>'winter-sale:'+moscowDay(ms)+':'+actor;

// Same transaction and compare-and-swap guard as the order. The first
// committed acceptance wins, including when a supervisor confirms it.
export function winterSaleStatements(d:ActivityDb,before:Order,after:Order,mutation:string,at:string){
 const ms = Date.parse(at);
 if(ms>=end || !after.manager || after.testOnly || before.testOnly ||
    orderGroup(before).id==='accepted' || orderGroup(after).id!=='accepted')return [];
 return [d.prepare(`INSERT OR IGNORE INTO settings(id,data)
   SELECT ?,? FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?`)
   .bind(saleKey(after.manager,ms),JSON.stringify({at:ms}),after.id,mutation)];
}

// Piggyback on authenticated change notifications. Never replay old orders.
export async function recentWinterSale(d:ActivityDb,actor:string,now=Date.now()){
 if(now>=end)return null;
 const row=await d.prepare("SELECT json_extract(data,'$.at') AS at FROM settings WHERE id=?")
   .bind(saleKey(actor,now)).first();
 return row && row.at<=now && now-row.at<60000 ? {actor,day:moscowDay(now)} : null;
}
