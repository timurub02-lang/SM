import type {ActivityDb as Db} from './activity-store.ts';
import {initCMDispatch,cmEndpoint,cmReadiness} from './cmcalls-dispatch.ts';
import {cmProjects} from './cmcalls-projects.ts';
import type {CMActivityState} from './cmcalls-activity-labels.ts';
export type CMActivityOperator={id:string;name:string;login:string;base:string;state:CMActivityState;since:number|null;detail:string;online:boolean;registered:boolean;projectId:string;project:string;eligibleProjects:string[]};
export async function cmActivity(d:Db,now=Date.now()){
 await initCMDispatch(d);
 const projects=await cmProjects(d),readiness=await cmReadiness(d,now);
 const hr=await d.prepare("SELECT data FROM settings WHERE id='cmcalls-adapter'").first();const h=hr?JSON.parse(String(hr.data)):null;
 // Select only public employee fields and lease expiry; never return phone credentials or client details.
 const staff=(await d.prepare(`SELECT e.id,json_extract(e.data,'$.name') name,json_extract(e.data,'$.login') login,json_extract(e.data,'$.baseAccess') base,json_extract(e.data,'$.cmcallsAccess') enabled,a.state,a.seen_at,t.since,b.expires_at,auth.enabled account
 FROM employees e LEFT JOIN cmcalls_agents a ON a.employee_id=e.id LEFT JOIN cmcalls_agent_timing t ON t.employee_id=e.id LEFT JOIN cmcalls_browser_sessions b ON b.employee_id=e.id LEFT JOIN auth_accounts auth ON auth.employee_id=e.id
 WHERE json_extract(e.data,'$.role')='operator' AND COALESCE(json_extract(e.data,'$.dismissedAt'),'')=''`).all()).results;
 const attempts=(await d.prepare('SELECT id,employee_id,project_id,state,created_at,closed_at FROM cmcalls_attempts WHERE closed_at IS NULL OR id IN (SELECT call_id FROM cmcalls_work WHERE finished_at IS NULL)').all()).results;
 const work=(await d.prepare('SELECT call_id,employee_id,result,order_id,manual,created_at,order_locked_at FROM cmcalls_work WHERE finished_at IS NULL ORDER BY created_at').all()).results;
 const operators:CMActivityOperator[]=staff.map((e:any)=>{
  const active=attempts.find((a:any)=>a.employee_id===e.id&&a.closed_at==null),w=work.find((w:any)=>w.employee_id===e.id),a=active||attempts.find((a:any)=>a.id===w?.call_id);
  const online=e.expires_at>now&&e.seen_at>now-30000,registered=online&&readiness.connected&&h?.endpoints?.includes(cmEndpoint(e.id));
  let state:CMActivityState,since:number|null=null,detail='';
  if(active){state=!readiness.connected||active.state==='unknown'?'unknown':active.state==='bridged'?'talking':'dialing';since=state==='talking'?Number(work.find((v:any)=>v.call_id===active.id)?.created_at||active.created_at):Number(active.created_at);detail=state==='talking'?'Разговор с клиентом':state==='unknown'?'Состояние звонка не подтверждено':'Ожидает соединения с клиентом';}
  else if(w){state='processing';since=Math.max(Number(a?.closed_at||w.created_at),Number(w.manual?w.order_locked_at:0));detail=w.result==='order'?'Оформляет заказ '+w.order_id:w.result==='permission'?'Запрос разрешения на заказ':w.result==='creating'?'Создаёт заказ':!w.result?'Выбирает результат звонка':w.manual?'Ожидает «Готов» или «Перерыв»':'Результат сохранён';}
  else if(!e.enabled||e.account!==1){state='disabled';detail=!e.enabled?'Доступ не включён в карточке сотрудника':'Вход в CRM выключен';}
  else if(!online){state='offline';since=e.seen_at?(e.expires_at<=e.seen_at?Number(e.seen_at):Math.min(Number(e.seen_at)+30000,Number(e.expires_at))):null;detail='Гарнитура не подключена';}
  else if(e.state==='break'){state='break';since=e.since?Number(e.since):null;}
  else if(!registered){state='connecting';detail='Гарнитура не зарегистрирована в новой АТС';}
  else if(e.state==='ready'){state='waiting';since=e.since?Number(e.since):null;}
  else{state='processing';since=e.since?Number(e.since):null;detail='Ожидает «Готов» или «Перерыв»';}
  const eligible=projects.filter(p=>e.enabled&&e.account===1&&p.base===e.base&&p.desiredState==='running');
  if(state==='waiting')detail=!readiness.ready?readiness.reason:!eligible.length?'Нет запущенных проектов этой базы':'Готов к следующему звонку';
  const p=projects.find(p=>p.id===a?.project_id);
  return {id:String(e.id),name:String(e.name||e.login||e.id),login:String(e.login||''),base:String(e.base||''),state,since:since&&since<=now?since:null,detail,online:!!online,registered:!!registered,projectId:String(a?.project_id||''),project:p?.name||(a?'Удалённый проект':''),eligibleProjects:eligible.map(p=>p.id)};
 });
 return {at:now,readiness,projects:projects.map(p=>({id:p.id,name:p.name,base:p.base})),operators};
}
export type CMActivity=Awaited<ReturnType<typeof cmActivity>>;
