import type {ActivityDb} from './activity-store.ts';
import type {Employee} from './crm.ts';
import {managesWorkDepartment} from './head-vacation.ts';
import {dayOf,actions,results} from './redemption.ts';
type Snapshot={order_id:string;at?:string;data:string;current?:boolean};
type Action={orderId:string;clientId?:string;at:string;actorId:string;kind:string};
export function handoffReport(staff:Employee[],snapshots:Snapshot[],orders:{id:string;clientId:string;manager:string;testOnly?:boolean;legacyLv?:{trial?:boolean}}[],activity:Action[],from:string,to:string,now=new Date().toISOString()){
 const employees=new Map(staff.map(e=>[e.id,e])),byOrder=new Map(orders.map(o=>[o.id,o]));
 const names=new Map<string,Set<string>>();for(const e of staff)for(const name of [e.name,e.login,e.alias])if(name){const ids=names.get(name)||new Set<string>();ids.add(e.id);names.set(name,ids);}
 const who=(a:any)=>a.authorId||a.actorId||(names.get(a.author||a.actor)?.size===1?[...names.get(a.author||a.actor)!][0]:'');
 const sessions=new Map<string,{id:string;orderId:string;at:string;manager:string;clientId:string;test:boolean;end:string;timeout:boolean;deadline:string;actions:Action[];outcome:string;managerSaved:boolean;current:boolean}>();
 for(const raw of snapshots){const v=JSON.parse(raw.data),r=v.operatorReturn;if(!r?.at||!Number.isFinite(Date.parse(r.at)))continue;const o=byOrder.get(raw.order_id),key=raw.order_id+'@'+r.at;
  let s=sessions.get(key);if(!s){s={id:key,orderId:raw.order_id,at:r.at,manager:v.manager||o?.manager||'',clientId:v.clientId||o?.clientId||'',test:!!(v.testOnly||o?.testOnly||o?.legacyLv?.trial),end:'',timeout:false,deadline:'',actions:[],outcome:'',managerSaved:false,current:false};sessions.set(key,s);}
  s.current ||=!!raw.current;
  s.test ||=!!v.testOnly;if(v.manager&&!s.managerSaved){s.manager=v.manager;s.managerSaved=true;}if(v.clientId)s.clientId=v.clientId;
  if(r.resolvedAt&&(!s.end||r.resolvedAt<s.end)){s.end=r.resolvedAt;s.outcome=r.outcome||[(actions as Record<string,string>)[v.action],(results as Record<string,string>)[v.result]].filter(Boolean).join(' · ');}
  if(r.outcome==='Оператор не проработал заказ'){s.timeout=true;s.deadline=r.deadline||r.resolvedAt;}
  if(v.changeKind==='action'&&raw.at)s.actions.push({orderId:s.orderId,at:raw.at,actorId:who(v),kind:'Результат в Выкупе'});
  for(const a of [...(r.attempts||[]),...(v.comments||[])])if(a.at)s.actions.push({orderId:s.orderId,at:a.at,actorId:who(a),kind:r.attempts?.includes(a)?'НД':'Комментарий'});
 }
 const acts=new Map<string,Action[]>(),clientCalls=new Map<string,Action[]>();for(const a of activity){const map=a.orderId?acts:clientCalls,key=a.orderId||a.clientId||'';const list=map.get(key)||[];list.push(a);map.set(key,list);}
 const details=[...sessions.values()].filter(s=>!s.test&&s.manager&&dayOf(new Date(s.at))>=from&&dayOf(new Date(s.at))<=to&&s.at<=now).map(s=>{
  // A later transfer closes this interval even if an old snapshot has no resolution.
  const next=[...sessions.values()].filter(n=>n.orderId===s.orderId&&n.at>s.at).map(n=>n.at).sort()[0];
  const end=[s.end,next,now,...(s.timeout?[s.deadline]:[])].filter(Boolean).sort()[0];
  const valid=(a:Action)=>a.at>s.at&&a.at<=end;
  const work=[...s.actions,...(acts.get(s.orderId)||[])].filter(a=>valid(a)&&(a.actorId===s.manager||employees.get(a.actorId)?.role==='department_head'));
  const op=work.some(a=>a.actorId===s.manager),head=work.some(a=>a.actorId!==s.manager&&employees.get(a.actorId)?.role==='department_head');
  const clientCall=(clientCalls.get(s.clientId)||[]).some(a=>valid(a)&&(a.actorId===s.manager||employees.get(a.actorId)?.role==='department_head'));
  return {id:s.id,orderId:s.orderId,manager:s.manager,at:s.at,end:s.end,timeout:s.timeout,worked:op||head,op,head,clientCall,outcome:s.timeout?'По таймеру':s.end?s.outcome||'Завершено':next?'Повторная передача':s.current?'В работе':'Нет данных о завершении',actions:[...new Set(work.map(a=>a.kind))]};
 });
 const rows=new Map<string,{id:string;name:string;login:string;transferred:number;worked:number;byHead:number;timedOut:number;unworked:number;clientCalls:number;open:number;untouched:number}>();
 for(const s of details){let r=rows.get(s.manager);const e=employees.get(s.manager);if(!r){r={id:s.manager,name:e?.alias||e?.name||e?.login||'Неизвестный сотрудник',login:e?.login||'',transferred:0,worked:0,byHead:0,timedOut:0,unworked:0,clientCalls:0,open:0,untouched:0};rows.set(s.manager,r);}r.transferred++;if(s.worked)r.worked++;if(s.head&&!s.op)r.byHead++;if(s.timeout)r.timedOut++;if(s.timeout&&!s.worked)r.unworked++;if(s.timeout&&!s.worked&&s.clientCall)r.clientCalls++;if(s.outcome==='В работе'){if(s.worked)r.open++;else r.untouched++;}}
 return {rows:[...rows.values()].sort((a,b)=>b.unworked-a.unworked||b.transferred-a.transferred||a.name.localeCompare(b.name,'ru')),details};
}
export async function readHandoffReport(d:ActivityDb,from:string,to:string,viewer?:Employee){
 const all=async(sql:string)=>(await d.prepare(sql).all()).results;
 const staff:Employee[]=(await all('SELECT data FROM employees')).map((r:any)=>JSON.parse(r.data));
 const orders=(await all("SELECT id,client_id clientId,json_extract(data,'$.manager') manager,json_extract(data,'$.testOnly') testOnly,json_extract(data,'$.legacyLv.trial') trial FROM orders")).map((r:any)=>({...r,legacyLv:{trial:r.trial}}));
 const snapshots=await all("SELECT order_id,at,data FROM redemption_history WHERE json_extract(data,'$.operatorReturn.at') IS NOT NULL ORDER BY id");
 snapshots.push(...(await all("SELECT order_id,data FROM redemption_entries WHERE json_extract(data,'$.operatorReturn.at') IS NOT NULL")).map((r:any)=>({...r,current:true})));
 snapshots.push(...await all("SELECT json_extract(j.value,'$.order_id') order_id,a.at,j.value data FROM redemption_archives a,json_each(a.data) j WHERE json_extract(j.value,'$.operatorReturn.at') IS NOT NULL ORDER BY a.at"));
 const since=new Date(from+'T00:00:00+03:00').toISOString();
 const query=async(sql:string)=>(await d.prepare(sql).bind(since).all()).results;
 const events=await query("SELECT order_id orderId,at,json_extract(data,'$.actorId') actorId,json_extract(data,'$.text') text FROM events WHERE at>=? AND order_id IS NOT NULL");
 const activity:Action[]=events.filter((e:any)=>!e.text?.startsWith('Входящее обращение ·')).map((e:any)=>({...e,kind:'Действие по заказу'}));
 activity.push(...(await query('SELECT order_id orderId,client_id clientId,started_at at,actor_id actorId FROM phone_calls WHERE started_at>=?')).map((r:any)=>({...r,kind:'Звонок'})));
 activity.push(...(await query('SELECT order_id orderId,closed_at at,closed_by actorId FROM incoming_calls WHERE closed_at>=? AND order_id IS NOT NULL')).map((r:any)=>({...r,kind:'Входящий'})));
 activity.push(...(await query('SELECT order_id orderId,finished_at at,employee_id actorId FROM cmcalls_work WHERE finished_at>=?')).map((r:any)=>({...r,kind:'Обработка звонка'})));
 const report=handoffReport(staff,snapshots,orders,activity,from,to);
 if(viewer?.role==='department_head'){
  const allowed=new Set(staff.filter(e=>e.role==='operator'&&managesWorkDepartment(viewer,e.department,staff)).map(e=>e.id));
  return {rows:report.rows.filter(r=>allowed.has(r.id)),details:report.details.filter(s=>allowed.has(s.manager))};
 }
 return report;
}
