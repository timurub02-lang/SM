import type {Employee} from './crm.ts';
import type {SkProject} from './skorozvon.ts';
export type SkReportCall={id:unknown;user_id?:unknown;user?:{id?:unknown;name?:string};started_at?:string;connected_at?:string|null;ended_at?:string|null;call_type?:string;talkSeconds?:number;conversationSeconds?:number;call_project_id?:unknown;call_project_title?:string;scenario_id?:unknown;result_id?:unknown};
export type SkEmployeeReport={funnel?:import('./skorozvon-report-funnel.ts').SkReportFunnel;projects:SkProject[];columns:{id:string;name:string}[];rows:{id:string;name:string;accepted:number;results:Record<string,number>}[];total:number;updatedAt:string;through?:string};
// Verified project identity: protect it even before the first catalog refresh.
export const buyoutProjectIds=new Set(['50000192327']);
export const isBuyoutTitle=(title:string)=>/выкуп|buyout|redemption/i.test(title.normalize('NFKC'));
export const skId=(v:unknown)=>/^[1-9]\d*$/.test(String(v))?String(v):'';
export function reportRange(from:string,to:string){
 const parse=(v:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('Укажите даты отчёта');const n=Date.parse(v+'T00:00:00Z');if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==v)throw Error('Некорректная дата');return n-10800000;};
 const start=parse(from),end=parse(to)+86400000;
 if(end<=start||end-start>31*86400000)throw Error('Выберите период от 1 до 31 дня');
 return {start,end};
}
const time=(v:string|undefined|null)=>v?Date.parse(/Z$|[+-]\d\d:\d\d$/.test(v)?v:v.replace(' ','T')+'Z'):NaN;
export function reportCalls(calls:SkReportCall[],actor:Employee,staff:Employee[],mapping:Record<string,number>,projects:SkProject[],restricted:Set<string>,project:string,start:number,end:number){
 if(!['admin','department_head'].includes(actor.role))throw Error('Недостаточно прав');
 const admin=actor.role==='admin',known=new Map(projects.map(p=>[p.id,p])),reverse=new Map<string,Employee>();
 for(const [id,sk] of Object.entries(mapping)){const e=staff.find(e=>e.id===id);if(!e)continue;const key=skId(sk);if(!key||reverse.has(key))throw Error('Проверьте сопоставление сотрудников Скорозвона');reverse.set(key,e);}
 const blocked=(id:string,title='')=>buyoutProjectIds.has(id)||restricted.has(id)||isBuyoutTitle(title)||isBuyoutTitle(known.get(id)?.title||'');
 if(project!=='all'&&(!known.has(project)||!admin&&blocked(project)))throw Error('Проект недоступен');
 const seen=new Set<string>();
 return calls.filter(c=>{
  const id=skId(c.id);if(!id)throw Error('Скорозвон вернул звонок без ID');if(seen.has(id))return false;seen.add(id);
  const pid=skId(c.call_project_id),uid=skId(c.user_id??c.user?.id),employee=reverse.get(uid);
  if(!admin&&(!pid||!known.has(pid)||blocked(pid,c.call_project_title)||!employee||employee.role!=='operator'||!actor.department||employee.department!==actor.department))return false;
  if(project!=='all'&&pid!==project)return false;
  const started=time(c.started_at),connected=time(c.connected_at),ended=time(c.ended_at);
  if(!Number.isFinite(started))throw Error('Скорозвон вернул неверное время звонка');
  const answered=c.talkSeconds!==undefined?Number.isFinite(c.talkSeconds)&&c.talkSeconds>0:Number.isFinite(connected)&&Number.isFinite(ended)&&connected>=started&&ended>=connected;
  return !!uid&&started>=start&&started<end&&answered&&!['missed','Пропущенный'].includes(c.call_type||'');
 });
}
export function aggregateReport(calls:SkReportCall[],names:Map<string,string>,staff:Employee[],mapping:Record<string,number>){
 const columns=new Map<string,string>(),rows=new Map<string,SkEmployeeReport['rows'][number]>();
 const employees=new Map(Object.entries(mapping).map(([id,sk])=>[String(sk),staff.find(e=>e.id===id)]));
 for(const call of calls){const uid=skId(call.user_id??call.user?.id),result=skId(call.result_id),key=result?`${skId(call.scenario_id)}:${result}`:'none';
 columns.set(key,result?names.get(key)||`Результат ${result}`:'Без результата');
 const row=rows.get(uid)||{id:uid,name:employees.get(uid)?.name||call.user?.name||`Сотрудник СК ${uid}`,accepted:0,results:{}};
 row.accepted++;row.results[key]=(row.results[key]||0)+1;rows.set(uid,row);
 }
 return {columns:[...columns].map(([id,name])=>({id,name})).sort((a,b)=>a.id==='none'?1:b.id==='none'?-1:a.name.localeCompare(b.name,'ru')),rows:[...rows.values()].sort((a,b)=>b.accepted-a.accepted||a.name.localeCompare(b.name,'ru')),total:calls.length};
}
