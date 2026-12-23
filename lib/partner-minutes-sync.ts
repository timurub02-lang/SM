import type {ActivityDb} from './activity-store.ts';
import {skorozvonToken,type SkCredentials} from './skorozvon.ts';
import {skProviderRequest} from './sk-provider-request.ts';
import type {Employee} from './crm';
import type {PremiumPeriod} from './premium-periods';
import type {PartnerMinutes} from './partner-minutes';
type MinuteAccounts=Record<string,{userId:number;skLogin:string}>;
export function partnerMinuteUsers(staff:Employee[],mapping:Record<string,number>,extra:MinuteAccounts,from:string){
 const ids={...mapping};
 for(const e of staff){
  const link=extra[e.id];
  if(!link||!link.skLogin||link.skLogin!==e.skLogin||!Number.isSafeInteger(link.userId)||link.userId<=0)continue;
  if((ids[e.id]!==undefined&&ids[e.id]!==link.userId)||Object.entries(ids).some(([id,user])=>user===link.userId&&id!==e.id))
   throw Error('Проверьте повторяющиеся привязки Скорозвона');
  ids[e.id]=link.userId;
 }
 const mapped=staff.filter(e=>Number.isInteger(ids[e.id]));
 // Keep mapped former staff so their calls remain billable. A retired duplicate with
 // exactly the same person and SK account already has its minutes in the active row.
 const missing=staff.filter(e=>{
  if(Number.isInteger(ids[e.id]))return false;
  if(!e.dismissedAt)return true;
  if(Date.parse(e.dismissedAt)<Date.parse(from+'T00:00:00+03:00'))return false;
  return !mapped.some(other=>other.name&&other.name===e.name&&other.skLogin&&other.skLogin===(e.skLogin||e.login));
 });
 return {ids,mapped,missing};
}

export async function readPartnerMinutes(calendar:PremiumPeriod,d:ActivityDb,fetcher:typeof fetch=fetch,wait:(ms:number)=>Promise<void>=ms=>new Promise(resolve=>setTimeout(resolve,ms))):Promise<PartnerMinutes>{
 const read=async(id:string)=>{const row=await d.prepare('SELECT data FROM settings WHERE id=?').bind(id).first() as {data:string}|null;return row?JSON.parse(row.data):null;};
 const credentials=await read('skorozvon') as SkCredentials|null,mapping=await read('activity-sk-map') as Record<string,number>|null;
 if(!credentials||!mapping)throw Error('Скорозвон не подключён или сотрудники не сопоставлены');
 const employees=((await d.prepare('SELECT data FROM employees').all()).results as {data:string}[]).map(r=>JSON.parse(r.data) as Employee).filter(e=>e.role==='operator'&&e.department==='5');
 const account=await read('partner-cash-account') as {minuteAccounts?:MinuteAccounts}|null;
 const {ids,mapped,missing}=partnerMinuteUsers(employees,mapping,account?.minuteAccounts??{},calendar.from);
 const rows=mapped.map(e=>({employeeId:e.id,login:e.login,billed:0,seconds:0}));
 const reverse=new Map(rows.map(r=>[ids[r.employeeId],r]));
 if(reverse.size!==rows.length)throw Error('Повторяющиеся связи операторов со Скорозвоном');
 const start=Math.floor(Date.parse(calendar.from+'T00:00:00+03:00')/1000),end=Math.min(Math.floor(Date.now()/1000),Math.floor(Date.parse(calendar.cutoff+'T23:59:59+03:00')/1000));
 if(end<start)throw Error('Расчётный период ещё не начался');
 const request:typeof fetch=(url,init)=>skProviderRequest(d,fetcher,String(url),init||{},Date.now,wait);
 const token=await skorozvonToken(credentials,request),seen=new Set<string>();let requests=0;
 for(let day=start;day<=end;day+=86400){
 const dayEnd=Math.min(day+86399,end),daily=new Set<string>();let pages=1,total:number|undefined;
 for(let page=1;page<=pages;page++){
  if(requests++)await wait(3000);
  // Query mapped department A users only, including saved IDs of archived SK users.
  const response=await request('https://api.skorozvon.ru/api/reports/calls_total.json',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({filter:{users_ids:[...reverse.keys()],types:'all'},selected_fields:['id','started_at','user','duration','durations'],start_time:day,end_time:dayEnd,page,length:1000}),signal:AbortSignal.timeout(30000),redirect:'error'});
  if(!response.ok)throw Error('Не удалось получить минуты Скорозвона. Повторите позже.');
  const result=await response.json() as {data:{id?:string;user?:{id?:number};duration?:number;durations?:{billed?:number}}[];total_pages:number;total:number};
  if(!Array.isArray(result.data)||!Number.isInteger(result.total_pages)||result.total_pages>100||!Number.isInteger(result.total))throw Error('Скорозвон вернул неполный отчёт минут');
  if(total!==undefined&&total!==result.total)throw Error('Отчёт Скорозвона изменился во время загрузки. Повторите обновление.');
  total=result.total;pages=result.total_pages;
  for(const call of result.data){
   const id=String(call.id??'');if(!id||seen.has(id))throw Error('Повтор звонка в отчёте Скорозвона');seen.add(id);daily.add(id);
   const row=reverse.get(Number(call.user?.id));if(!row)continue;
   const billed=Number(call.durations?.billed),seconds=Number(call.duration);
   if(call.durations?.billed==null||call.duration==null||!Number.isFinite(billed)||!Number.isFinite(seconds)||billed<0||seconds<0)throw Error('Скорозвон не указал тарифицируемые минуты звонка');
   row.billed+=billed;row.seconds+=seconds;
  }
 }
 if(daily.size!==total)throw Error('Получены не все звонки Скорозвона');
 }
 return {updatedAt:new Date().toISOString(),through:new Date(end*1000).toISOString(),rows,missing:missing.map(e=>e.login)};
}
