import {reportEmployeeMapping,type ReportEmployeeMapping} from './skorozvon-report-mapping.ts';
import type {ActivityDb} from './activity-store.ts';
import type {Employee} from './crm.ts';
import {departments} from './department-directory.ts';
import {buyoutProjectIds,isBuyoutTitle,skId,type SkReportCall} from './skorozvon-report.ts';
import type {SkProject} from './skorozvon.ts';
export type FunnelMetrics={accepted:number;sent:number;confirmed:number;talkSeconds:number;averageTalkSeconds:number|null;sentRate:number|null;confirmationRate:number|null;orderRate:number|null};
export type FunnelRow=FunnelMetrics&{id:string;name:string;departmentId:string;departmentName:string};
export type SkReportFunnel={rows:FunnelRow[];departments:(FunnelMetrics&{id:string;name:string})[];total:FunnelMetrics;unmappedEmployees:number;crmAvailable:boolean};
export function funnelMetrics(v:{accepted:number;sent:number;confirmed:number;talkSeconds:number}):FunnelMetrics{return {...v,averageTalkSeconds:v.accepted?v.talkSeconds/v.accepted:null,sentRate:v.accepted?v.sent/v.accepted*100:null,confirmationRate:v.sent?v.confirmed/v.sent*100:null,orderRate:v.accepted?v.confirmed/v.accepted*100:null};}
const empty=()=>({accepted:0,sent:0,confirmed:0,talkSeconds:0});
export async function readSkReportFunnel(d:ActivityDb,calls:SkReportCall[],actor:Employee,staff:Employee[],mapping:ReportEmployeeMapping,projects:SkProject[],restricted:Set<string>,project:string,start:number,end:number):Promise<SkReportFunnel>{
 if(!['admin','department_head'].includes(actor.role))throw Error('Недостаточно прав');
 const admin=actor.role==='admin',employees=new Map(staff.map(e=>[e.id,e])),reverse=reportEmployeeMapping(calls,staff,mapping),known=new Map(projects.map(p=>[p.id,p]));
 const allowedEmployee=(e:Employee|undefined)=>admin||!!e&&e.role==='operator'&&!!actor.department&&e.department===actor.department;
 const allowedProject=(id:string)=> (project==='all'||(project==='none'?'':project)===id)&&(admin||!!id&&known.has(id)&&!buyoutProjectIds.has(id)&&!restricted.has(id)&&!isBuyoutTitle(known.get(id)?.title||''));
 const rows=new Map<string,FunnelRow>();
 const rowFor=(e:Employee|undefined,key:string,name:string)=>{const id=e?'crm:'+e.id:key,departmentId=e?.department|| (e?'none':'unmapped');let row=rows.get(id);if(!row){row={...funnelMetrics(empty()),id,name:e?.name||name,departmentId,departmentName:departmentId==='unmapped'?'Не сопоставлены с CRM':departmentId==='none'?'Без отдела':departments[departmentId]||departmentId};rows.set(id,row);}return row;};
 // Calls have already passed the report access filter; apply the same scope again for this projection.
 for(const c of calls){const uid=skId(c.user_id??c.user?.id),e=reverse.get(uid);if(!allowedEmployee(e)||!allowedProject(skId(c.call_project_id))||!admin&&isBuyoutTitle(c.call_project_title||''))continue;
  const row=rowFor(e,'sk:'+uid,c.user?.name||'Сотрудник СК '+uid);row.accepted++;row.talkSeconds+=c.conversationSeconds??c.talkSeconds??0;
 }
 const crmAvailable=!!await d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sk_order_transfers'").first();
 if(crmAvailable){
  // Read only linked orders with a selected event date; no contacts, phones or order bodies enter the report.
  const transfers=(await d.prepare(`SELECT t.id call_id,json_extract(t.data,'$.projectId') project_id,t.order_id,
   json_extract(o.data,'$.createdAt') sent_at,json_extract(o.data,'$.confirmedAt') confirmed_at,
   json_extract(e.data,'$.actorId') sender_id
   FROM sk_order_transfers t JOIN orders o ON o.id=t.order_id LEFT JOIN events e ON e.id='SK-ORDER-'||t.id
   WHERE t.state='imported' AND json_extract(t.data,'$.source') IS NULL
   AND ((json_extract(o.data,'$.createdAt')>=? AND json_extract(o.data,'$.createdAt')<?)
   OR (json_extract(o.data,'$.confirmedAt')>=? AND json_extract(o.data,'$.confirmedAt')<?))`).bind(new Date(start).toISOString(),new Date(end).toISOString(),new Date(start).toISOString(),new Date(end).toISOString()).all()).results;
  const seen=new Set<string>();
  for(const t of transfers){if(!skId(t.call_id)||seen.has(t.order_id))continue;const e=employees.get(t.sender_id),pid=skId(t.project_id);if(!allowedEmployee(e)||!allowedProject(pid))continue;seen.add(t.order_id);
   const row=rowFor(e,'unknown-author','Автор передачи не сопоставлен');const sent=Date.parse(t.sent_at),confirmed=Date.parse(t.confirmed_at||'');
   if(sent>=start&&sent<end)row.sent++;if(confirmed>=start&&confirmed<end)row.confirmed++;
  }
 }
 const result=[...rows.values()].map(r=>({...r,...funnelMetrics(r)})).sort((a,b)=>a.departmentName.localeCompare(b.departmentName,'ru')||b.accepted-a.accepted||a.name.localeCompare(b.name,'ru'));
 const grouped=new Map<string,{id:string;name:string;accepted:number;sent:number;confirmed:number;talkSeconds:number}>(),total=empty();
 for(const r of result){const group=grouped.get(r.departmentId)||{...empty(),id:r.departmentId,name:r.departmentName};for(const key of ['accepted','sent','confirmed','talkSeconds'] as const){group[key]+=r[key];total[key]+=r[key];}grouped.set(r.departmentId,group);}
 return {rows:result,departments:[...grouped.values()].map(g=>({...g,...funnelMetrics(g)})),total:funnelMetrics(total),unmappedEmployees:result.filter(r=>r.departmentId==='unmapped').length,crmAvailable};
}
