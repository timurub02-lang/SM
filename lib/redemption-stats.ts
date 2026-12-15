import type {ActivityDb as Db} from './activity-store.ts';
import type {Employee} from './crm.ts';
import {departments} from './department-directory.ts';
import {dayPlus,validDate} from './redemption.ts';

export async function redemptionStats(d:Db,actor:Employee,day:string,archive=false){
 if(!['admin','redemption','department_head'].includes(actor.role)||!validDate(day))return [];
 const saved=archive?await d.prepare('SELECT at FROM redemption_archives WHERE day=?').bind(day).first():null;
 if(archive&&!saved)return [];
 const start=new Date(day+'T00:00:00+03:00').toISOString(),end=new Date(dayPlus(day,1)+'T00:00:00+03:00').toISOString();
 const morningStart=new Date(day+'T08:00:00+03:00').getTime(),morningEnd=new Date(day+'T11:00:00+03:00').getTime();
 const staff=(await d.prepare('SELECT id,data FROM employees').all()).results.map((r:any)=>({id:r.id,...JSON.parse(r.data)}));
 const byId=new Map<string,any>(staff.map((e:any)=>[e.id,e]));
 const newCount=(id:string,name:string,role:string)=>({id,name,role,orders:new Set<string>(),morning:new Set<string>()});
 const counts=new Map<string,ReturnType<typeof newCount>>();
 // Эмиль исключён только из этого блока статистики по поручению администратора.
 const visible=(id:string)=>id!=='E-e9adef48-6ff'&&(actor.role!=='department_head'||id===actor.id);
 const countedRole=(role:string)=>role==='department_head'||(actor.role==='admin'&&role==='redemption');
 for(const e of staff)if(countedRole(e.role)&&visible(e.id))counts.set(e.id,newCount(e.id,e.name,e.role));
 const events=(await d.prepare("SELECT order_id,at,data FROM redemption_history WHERE at>=? AND at<? AND at<=? AND json_extract(data,'$.changeKind')='action' ORDER BY id").bind(start,end,saved?.at||end).all()).results;
 const acted=new Set<string>();
 for(const event of events){
  const v=JSON.parse(event.data),first=!acted.has(event.order_id);acted.add(event.order_id);
  const employee=byId.get(v.authorId),role=v.authorRole||employee?.role;
  if(!countedRole(role)||!visible(v.authorId)||v.action==='nd'&&!first)continue;
  const count=counts.get(v.authorId)||newCount(v.authorId,v.author||employee?.name||(role==='redemption'?'Сотрудник выкупа':'Руководитель'),role);
  // Keep the first-ND rule tied to the whole day, even when viewing just the morning.
  count.orders.add(event.order_id);
  const at=Date.parse(event.at as string);
  if(at>=morningStart&&at<morningEnd)count.morning.add(event.order_id);
  counts.set(v.authorId,count);
 }
 const entries=[...counts.values()];
 return entries.map(v=>{
  const duplicate=v.role==='redemption'&&entries.some(other=>other.id!==v.id&&other.role===v.role&&other.name===v.name);
  const login=byId.get(v.id)?.login;
  const name=duplicate&&login&&login!==v.name?v.name+' ('+login+')':v.name;
  const department=v.role==='department_head'&&byId.get(v.id)?.department;
  return {id:v.id,name,role:v.role,count:v.orders.size,morningCount:v.morning.size,
   ...(department?{departmentLabel:(departments[department]||department).replace(/_+$/,'')}:{})};
 }).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'ru'));
}
