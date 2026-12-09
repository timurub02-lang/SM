import {skorozvonToken,readSkorozvonProjects,type SkCredentials} from './skorozvon.ts';
import {skProviderRequest} from './sk-provider-request.ts';
import type {ActivityDb} from './activity-store.ts';
import type {Employee} from './crm.ts';
import {aggregateReport,buyoutProjectIds,isBuyoutTitle,reportCalls,reportRange,skId,type SkReportCall,type SkEmployeeReport} from './skorozvon-report.ts';
export async function readSkEmployeeReport(d:ActivityDb,actor:Employee,from:string,to:string,project:string,request:typeof fetch=fetch):Promise<SkEmployeeReport>{
 const {start,end}=reportRange(from,to);
 const setting=async(id:string)=>{const r=await d.prepare('SELECT data FROM settings WHERE id=?').bind(id).first();return r?JSON.parse(r.data):null;};
 const config=await setting('skorozvon') as SkCredentials|null;if(!config)throw Error('Сначала настройте подключение Скорозвона');
 const mapping=await setting('activity-sk-map')||{};
 const staff=(await d.prepare('SELECT data FROM employees').all()).results.map((r:{data:string})=>JSON.parse(r.data)) as Employee[];
 const limited:typeof fetch=(url,init)=>skProviderRequest(d,request,String(url),init||{},Date.now,ms=>new Promise(resolve=>setTimeout(resolve,ms)));
 const projects=await readSkorozvonProjects(config,limited);
 await d.prepare('CREATE TABLE IF NOT EXISTS sk_report_restricted_projects(id TEXT PRIMARY KEY)').run();
 // Restrictions survive renames and project archival. Never automatically remove an ID.
 const remembered=(await d.prepare('SELECT id FROM sk_report_restricted_projects').all()).results.map((r:{id:string})=>r.id);
 const restricted=new Set<string>([...remembered,...buyoutProjectIds]);
 for(const p of projects)if(isBuyoutTitle(p.title)){restricted.add(p.id);await d.prepare('INSERT OR IGNORE INTO sk_report_restricted_projects(id) VALUES(?)').bind(p.id).run();}
 reportCalls([],actor,staff,mapping,projects,restricted,project,start,end);
 const token=await skorozvonToken(config,limited);
 const list=async(path:string)=>{const rows:any[]=[],seen=new Set<string>();for(let page=1;page<=200;page++){
  const res=await limited('https://api.skorozvon.ru'+path+(path.includes('?')?'&':'?')+`length=100&page=${page}`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(30000),redirect:'error'});
  if(!res.ok)throw Error('Скорозвон не вернул данные. Повторите отчёт позже');
  const raw:any=await res.json(),part=Array.isArray(raw)?raw:raw?.data;
  if(!Array.isArray(part))throw Error('Скорозвон вернул неожиданный формат отчёта');
  for(const item of part){const id=skId(item?.id);if(!id||seen.has(id))throw Error('Список Скорозвона изменился во время загрузки. Повторите отчёт');seen.add(id);rows.push(item);}
  const pages=Array.isArray(raw)?undefined:raw.pagination?.total_pages;
  if(pages!==undefined&&(!Number.isInteger(pages)||pages<0||pages>200))throw Error('Отчёт слишком большой. Сократите период');
  if(pages!==undefined?page>=pages:part.length<100)return rows;
 }throw Error('Отчёт слишком большой. Сократите период');};
 const calls=await list(`/api/v2/calls?start_time=${start/1000}&end_time=${(end-1)/1000}&sort_by_start=true&sort_direction=ASC`) as SkReportCall[];
 for(const c of calls)if(skId(c.call_project_id)&&isBuyoutTitle(c.call_project_title||'')){const id=skId(c.call_project_id);restricted.add(id);await d.prepare('INSERT OR IGNORE INTO sk_report_restricted_projects(id) VALUES(?)').bind(id).run();}
 const visible=reportCalls(calls,actor,staff,mapping,projects,restricted,project,start,end),names=new Map<string,string>();
 for(const scenario of new Set(visible.filter(c=>skId(c.result_id)).map(c=>skId(c.scenario_id)).filter(Boolean))){
  for(const r of await list(`/api/v2/scenarios/${scenario}/results`))if(typeof r.name==='string')names.set(`${scenario}:${skId(r.id)}`,r.name);
 }
 return {...aggregateReport(visible,names,staff,mapping),projects:projects.filter(p=>actor.role==='admin'||!restricted.has(p.id)&&!isBuyoutTitle(p.title)),updatedAt:new Date().toISOString()};
}
