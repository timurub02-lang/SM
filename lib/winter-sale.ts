import type {ActivityDb} from './activity-store.ts';
import {orderGroup,type Order} from './crm.ts';

const end = Date.parse('2027-01-11T00:00:00+03:00');
const moscowDay = (ms:number)=>new Date(ms+10800000).toISOString().slice(0,10);
const saleKey = (actor:string,ms:number)=>'winter-sale:'+moscowDay(ms)+':'+actor;

// Called only after the order batch committed and its version guard succeeded.
// Neither scheduling nor the optional write can reject the order request.
export function scheduleWinterSale(
 afterResponse:(task:()=>Promise<void>)=>void,d:ActivityDb,before:Order,after:Order,at:string,
){
 try{
   const ms=Date.parse(at);
   if(ms>=end || !after.manager || after.testOnly || before.testOnly ||
      orderGroup(before).id==='accepted' || orderGroup(after).id!=='accepted')return;
   const key=saleKey(after.manager,ms);
   afterResponse(async()=>{
     try{
       await d.prepare('INSERT OR IGNORE INTO settings(id,data) VALUES(?,?)')
         .bind(key,JSON.stringify({at:ms})).run();
     }catch{
       console.warn('winter-sale: marker write skipped');
     }
   });
 }catch{
   console.warn('winter-sale: scheduling skipped');
 }
}

// Piggyback on authenticated change notifications. Never replay old orders.
export async function recentWinterSale(d:ActivityDb,actor:string,now=Date.now()){
 if(now>=end)return null;
 const row=await d.prepare("SELECT json_extract(data,'$.at') AS at FROM settings WHERE id=?")
   .bind(saleKey(actor,now)).first();
 return row && row.at<=now && now-row.at<60000 ? {actor,day:moscowDay(now)} : null;
}
