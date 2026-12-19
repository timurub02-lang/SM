import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {orderGroup,type Order} from './crm.ts';

const end = Date.parse('2027-01-11T00:00:00+03:00');
const moscowDay = (ms:number)=>new Date(ms+10800000).toISOString().slice(0,10);

// POST and SSE routes are bundled separately in the CRM web process.
// Only the latest successful marker per seller is needed for live delivery.
const runtime=globalThis as typeof globalThis & {winterSales2027?:Map<string,number>};

// No CRM database handle or transaction. The exclusive, empty flag survives
// web restarts and prevents duplicate greetings across overlapping releases.
async function markSale(actor:string,ms:number){
 const path=process.env.CRM_DATABASE_PATH;
 if(!path)return;
 const dir=path+'.winter-2027';
 const key=createHash('sha256').update(moscowDay(ms)+':'+actor).digest('hex');
 await mkdir(dir,{recursive:true,mode:0o700});
 try{
   await writeFile(join(dir,key),'',{flag:'wx',mode:0o600});
 }catch(error){
   if((error as NodeJS.ErrnoException).code==='EEXIST')return;
   throw error;
 }
 const sales=runtime.winterSales2027??=new Map<string,number>();
 sales.set(actor,Math.max(ms,sales.get(actor)??0));
}

// Only schedule after the order batch committed and its version guard passed.
export function scheduleWinterSale(
 afterResponse:(task:()=>Promise<void>)=>void,before:Order,after:Order,at:string,
){
 try{
   const ms=Date.parse(at);
   if(ms>=end || !after.manager || after.testOnly || before.testOnly ||
      orderGroup(before).id==='accepted' || orderGroup(after).id!=='accepted')return;
   const actor=after.manager;
   afterResponse(async()=>{
     try{await markSale(actor,ms);}
     catch{console.warn('winter-sale: marker write skipped');}
   });
 }catch{
   console.warn('winter-sale: scheduling skipped');
 }
}

export function recentWinterSale(actor:string,now=Date.now()){
 const at=runtime.winterSales2027?.get(actor);
 if(!at || now>=end || at>now || now-at>=60000 || moscowDay(at)!==moscowDay(now))return null;
 return {actor,day:moscowDay(at)};
}
