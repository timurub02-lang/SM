import type {Employee} from './crm.ts';
import type {SkReportCall} from './skorozvon-report.ts';
export type ReportEmployeeMapping=Record<string,number>|Map<string,Employee>;
const key=(value:unknown)=>String(value||'').trim().toLowerCase().replace(/\s+/g,' ');
const id=(value:unknown)=>/^[1-9]\d*$/.test(String(value))?String(value):'';
/** Resolve against the complete snapshot before project/department filtering. Never infer a department from a name prefix. */
export function reportEmployeeMapping(calls:SkReportCall[],staff:Employee[],mapping:ReportEmployeeMapping):Map<string,Employee>{
 if(mapping instanceof Map)return mapping;
 const legacy=new Map<string,Employee>(),byName=new Map<string,Employee[]>(),namesById=new Map<string,Set<string>>(),idsByName=new Map<string,Set<string>>();
 for(const [employeeId,userId] of Object.entries(mapping)){
  const employee=staff.find(e=>e.id===employeeId);if(!employee)continue;
  const uid=id(userId);if(!uid||legacy.has(uid))throw Error('Проверьте сопоставление сотрудников Скорозвона');legacy.set(uid,employee);
 }
 for(const employee of staff){const name=key(employee.skLogin);if(name)byName.set(name,[...(byName.get(name)||[]),employee]);}
 for(const call of calls){const uid=id(call.user_id??call.user?.id),name=key(call.user?.name);if(!uid||!name)continue;
  if(!namesById.has(uid))namesById.set(uid,new Set());namesById.get(uid)!.add(name);
  if(!idsByName.has(name))idsByName.set(name,new Set());idsByName.get(name)!.add(uid);
 }
 const resolved=new Map(legacy);
 for(const [uid,names] of namesById){
  resolved.delete(uid);
  // Reused names/accounts are ambiguous, including duplicates in dismissed cards.
  if(names.size!==1)continue;
  const name=[...names][0],candidates=byName.get(name)||[],previous=legacy.get(uid);
  if(candidates.length===1&&idsByName.get(name)?.size===1){
   if(!previous||previous.id===candidates[0].id)resolved.set(uid,candidates[0]);
  }else if(candidates.length===0&&previous&&!key(previous.skLogin))resolved.set(uid,previous);
 }
 return resolved;
}
