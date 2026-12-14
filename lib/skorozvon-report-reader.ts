import {reportCoverageEnd} from './skorozvon-report-coverage.ts';
import {reportEmployeeMapping} from './skorozvon-report-mapping.ts';
import {savedReportCalls,cachedReportCalls,type ReportSnapshot} from './skorozvon-report-cache.ts';
import {readSkReportFunnel} from './skorozvon-report-funnel.ts';
import {createHash} from 'node:crypto';
import {skorozvonToken,readSkorozvonProjects,type SkCredentials} from './skorozvon.ts';
import {skProviderRequest} from './sk-provider-request.ts';
import type {ActivityDb} from './activity-store.ts';
import type {Employee} from './crm.ts';
import {aggregateReport,buyoutProjectIds,isBuyoutTitle,reportCalls,reportRange,skId,type SkReportCall,type SkEmployeeReport} from './skorozvon-report.ts';
export async function readSkEmployeeReport(d:ActivityDb,actor:Employee,from:string,to:string,project:string,request:typeof fetch=fetch,signal?:AbortSignal,onCached?:((report:SkEmployeeReport)=>Promise<void>),savedOnly=false,auto=false):Promise<SkEmployeeReport>{
 const {start,end}=reportRange(from,to);
 const through=Math.min(end-1,Date.now()-60000);
 const setting=async(id:string)=>{const r=await d.prepare('SELECT data FROM settings WHERE id=?').bind(id).first();return r?JSON.parse(r.data):null;};
 const config=await setting('skorozvon') as SkCredentials|null;if(!config)throw Error('Сначала настройте подключение Скорозвона');
 const mapping=await setting('activity-sk-map')||{};
 const staff=(await d.prepare('SELECT data FROM employees').all()).results.map((r:{data:string})=>JSON.parse(r.data)) as Employee[];
 const limited:typeof fetch=(url,init)=>{signal?.throwIfAborted();return skProviderRequest(d,request,String(url),{...init,signal:signal?AbortSignal.any([signal,init?.signal||AbortSignal.timeout(30000)]):init?.signal},Date.now,ms=>new Promise(resolve=>setTimeout(resolve,ms)));};
 const {projects,restricted}=await reportProjectCatalog(d,config,limited,auto);
 reportCalls([],actor,staff,mapping,projects,restricted,project,start,end);
 const projectSnapshot=async({calls,through}:ReportSnapshot):Promise<SkEmployeeReport>=>{
 const resolved=reportEmployeeMapping(calls,staff,mapping),coverageEnd=reportCoverageEnd(start,end,through);
 const visible=reportCalls(calls,actor,staff,resolved,projects,restricted,project,start,coverageEnd),names=new Map<string,string>();
 for(const c of visible){const name=(c as typeof calls[number]).resultName;if(name)names.set(`${skId(c.scenario_id)}:${skId(c.result_id)}`,name);}
 const funnel=await readSkReportFunnel(d,visible,actor,staff,resolved,projects,restricted,project,start,coverageEnd);
 return {funnel,...aggregateReport(visible,names,staff,resolved),projects:actor.role==='admin'?[...projects,{id:'none',title:'Без проекта'}]:projects.filter(p=>!restricted.has(p.id)&&!isBuyoutTitle(p.title)),updatedAt:new Date().toISOString(),through:new Date(through).toISOString()};
 };
 const cacheKey=createHash('sha256').update(JSON.stringify(['report-calls-v1',config,from,to])).digest('hex');
 if(savedOnly)return projectSnapshot(await savedReportCalls(d,cacheKey));
 const snapshot=await cachedReportCalls(d,cacheKey,async renew=>{
 const token=await skorozvonToken(config,limited),calls:(SkReportCall&{resultName:string})[]=[],seen=new Map<string,string>();
 let pages=through<start?0:1;
 // The report endpoint supports 1000 rows. The calls resource silently caps pages at 100.
 for(let page=1;page<=pages;page++){
  await renew();
  const res=await limited('https://api.skorozvon.ru/api/reports/calls_total.json',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({filter:{types:'all'},selected_fields:['id','started_at','user','duration','durations','call_type','call_type_code','call_project','scenario','scenario_result'],start_time:start/1000,end_time:Math.floor(through/1000),page,length:1000}),signal:AbortSignal.timeout(30000),redirect:'error'});
  if(!res.ok)throw Error('Скорозвон не вернул данные. Повторите отчёт позже');
  const raw:any=await res.json();
  if(!Array.isArray(raw?.data)||!Number.isInteger(raw.total_pages)||raw.total_pages<0)throw Error('Скорозвон вернул неожиданный формат отчёта');
  if(raw.total_pages>1000)throw Error('Отчёт слишком большой. Сократите период');
  if(page===1)pages=raw.total_pages;else if(raw.total_pages!==pages)throw Error('Список Скорозвона изменился во время загрузки. Повторите отчёт');
  if(page<pages&&!raw.data.length)throw Error('Скорозвон вернул неполный отчёт');
  for(const item of raw.data){
   const id=skId(item?.id);if(!id)throw Error('Скорозвон вернул звонок без идентификатора');
   const fingerprint=createHash('sha256').update(JSON.stringify([item.started_at,item.user?.id,item.user?.name,item.duration,item.durations?.without_holding,item.call_type_code||item.call_type,item.call_project?.id,item.call_project?.title,item.scenario?.id,item.scenario_result?.id,item.scenario_result?.name])).digest('hex');
   const previous=seen.get(id);if(previous===fingerprint)continue;
   if(previous)throw Error('Список Скорозвона изменился во время загрузки. Повторите отчёт');
   seen.set(id,fingerprint);
   const pid=skId(item.call_project?.id),title=typeof item.call_project?.title==='string'?item.call_project.title:'';
   if(pid&&isBuyoutTitle(title)){restricted.add(pid);await d.prepare('INSERT OR IGNORE INTO sk_report_restricted_projects(id) VALUES(?)').bind(pid).run();}
   const duration=Number(item.duration);if(!Number.isFinite(duration)||duration<0)throw Error('Скорозвон вернул неверную длительность разговора');
   // Keep only report fields required for the aggregation, never contacts or recording URLs.
   if(duration>0)calls.push({id,user_id:item.user?.id,user:item.user,started_at:item.started_at,talkSeconds:duration,conversationSeconds:item.durations?.without_holding!=null&&Number.isFinite(Number(item.durations.without_holding))&&Number(item.durations.without_holding)>=0?Number(item.durations.without_holding):duration,call_type:item.call_type_code||item.call_type,call_project_id:pid,call_project_title:title,scenario_id:item.scenario?.id,result_id:item.scenario_result?.id,resultName:typeof item.scenario_result?.name==='string'?item.scenario_result.name:''});
  }
 }
 return {calls,through};
 },onCached?async value=>onCached(await projectSnapshot(value)):undefined,signal,Date.now,undefined,auto);
 return projectSnapshot(snapshot);
}

// Share only raw project names. Resolve permissions and remembered restrictions on every read.
let catalog: {key:string;expires:number;value:ReturnType<typeof readSkorozvonProjects>}|undefined;
async function reportProjectCatalog(d:ActivityDb,config:SkCredentials,limited:typeof fetch,auto=false){
 const key=createHash('sha256').update(JSON.stringify(config)).digest('hex');
 if(!auto||!catalog||catalog.key!==key||catalog.expires<=Date.now()){
  const entry={key,expires:Date.now()+600000,value:readSkorozvonProjects(config,limited)};
  catalog=entry;
  void entry.value.catch(()=>{if(catalog===entry)catalog=undefined;});
 }
 const projects=await catalog.value;
 await d.prepare('CREATE TABLE IF NOT EXISTS sk_report_restricted_projects(id TEXT PRIMARY KEY)').run();
 const remembered=(await d.prepare('SELECT id FROM sk_report_restricted_projects').all()).results.map((r:{id:string})=>r.id);
 const restricted=new Set<string>([...remembered,...buyoutProjectIds]);
 for(const p of projects)if(isBuyoutTitle(p.title)){restricted.add(p.id);await d.prepare('INSERT OR IGNORE INTO sk_report_restricted_projects(id) VALUES(?)').bind(p.id).run();}
 return {projects,restricted};
}
export async function readSkReportProjects(d:ActivityDb,actor:Employee,request:typeof fetch=fetch){
 if(!['admin','department_head'].includes(actor.role))throw Error('Недостаточно прав');
 const row=await d.prepare("SELECT data FROM settings WHERE id='skorozvon'").first();
 if(!row)throw Error('Сначала настройте подключение Скорозвона');
 const limited:typeof fetch=(url,init)=>skProviderRequest(d,request,String(url),init||{},Date.now,ms=>new Promise(resolve=>setTimeout(resolve,ms)));
 const {projects,restricted}=await reportProjectCatalog(d,JSON.parse(row.data),limited);
 return actor.role==='admin'?[...projects,{id:'none',title:'Без проекта'}]:projects.filter(p=>!restricted.has(p.id)&&!isBuyoutTitle(p.title));
}
