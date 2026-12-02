import {cmPendingWork,cmFinishWork} from './cmcalls-work.ts';
import {randomBytes,createHash} from 'node:crypto';
import type {ActivityDb as Db} from './activity-store.ts';
import {cmEndpoint,initCMDispatch,cmReadiness} from './cmcalls-dispatch.ts';
export async function initCMBrowser(d:Db){
 await initCMDispatch(d);
}
export async function cmBrowserSession(d:Db,id:string,action:string,token:string,now=Date.now()){
 await initCMBrowser(d);
 if(action==='connect'){
  const t=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
  const r=await d.prepare('INSERT INTO cmcalls_browser_sessions VALUES(?,?,?,?) ON CONFLICT(employee_id) DO UPDATE SET token=excluded.token,password=excluded.password,expires_at=excluded.expires_at WHERE cmcalls_browser_sessions.expires_at<?').bind(id,t,password,now+45000,now).run();
  if(!r.meta.changes)throw Error('CMCalls уже подключён в другой вкладке. Отключите её или подождите 45 секунд.');
  await d.prepare("INSERT INTO cmcalls_agents VALUES(?,'break',?) ON CONFLICT(employee_id) DO UPDATE SET state='break',seen_at=excluded.seen_at").bind(id,now).run();
  await d.prepare('UPDATE cmcalls_agent_timing SET since=? WHERE employee_id=?').bind(now,id).run();
  return {token:t,password,endpoint:cmEndpoint(id),ws:'/cmcalls-phone/ws'};
 }
 const r=await d.prepare('UPDATE cmcalls_browser_sessions SET expires_at=? WHERE employee_id=? AND token=? AND expires_at>?').bind(action==='disconnect'?0:now+45000,id,token,now).run();
 if(!r.meta.changes)throw Error('Подключение CMCalls истекло. Подключите гарнитуру снова.');
 const active=await d.prepare('SELECT id,client_id,state FROM cmcalls_attempts WHERE employee_id=? AND closed_at IS NULL').bind(id).first();
 const work=await cmPendingWork(d,id);
 if(action==='ready'){
  const h=await d.prepare("SELECT data FROM settings WHERE id='cmcalls-adapter'").first();const v=h?JSON.parse(h.data):null;
  if(!v||now-v.at>15000||!v.endpoints?.includes(cmEndpoint(id)))throw Error('Гарнитура ещё не зарегистрирована в новой АТС');
  if(active)throw Error('Сначала завершите текущий звонок');
  await cmFinishWork(d,id,true,now);
 }
 if(action==='break'&&work?.manual&&work.result&&work.result!=='creating'&&!active)await cmFinishWork(d,id,true,now);
 if(action==='heartbeat'&&work?.result&&work.result!=='creating'&&!work.manual&&!active){
  const row=await d.prepare("SELECT data FROM settings WHERE id='cmcalls-adapter'").first();const h=row?JSON.parse(row.data):null;
  if(h?.instanceId===process.env.CMCALLS_INSTANCE_ID&&now-h.at>=0&&now-h.at<15000&&h.endpoints?.includes(cmEndpoint(id))){await cmFinishWork(d,id,false,now);await d.prepare("UPDATE cmcalls_agents SET state='ready' WHERE employee_id=?").bind(id).run();}
 }
 if(['ready','break','disconnect'].includes(action))await d.prepare('UPDATE cmcalls_agents SET state=?,seen_at=? WHERE employee_id=?').bind(action==='ready'?'ready':'break',now,id).run();
 else await d.prepare('UPDATE cmcalls_agents SET seen_at=? WHERE employee_id=?').bind(now,id).run();
 const a=await d.prepare('SELECT state FROM cmcalls_agents WHERE employee_id=?').bind(id).first();
 let client=null;
 if(active&&['answered','bridged','unknown'].includes(active.state)){
  const c=await d.prepare('SELECT data FROM clients WHERE id=?').bind(active.client_id).first();const v=c?JSON.parse(c.data):null;
  if(v)client={id:active.client_id,name:v.name,phone:v.phone,address:v.address};
 }
 const hr=await d.prepare("SELECT data FROM settings WHERE id='cmcalls-adapter'").first();const h=hr?JSON.parse(hr.data):null;
 const lease=await d.prepare('SELECT password FROM cmcalls_browser_sessions WHERE employee_id=? AND token=?').bind(id,token).first();
 const provisioned=!!lease&&!!h&&now-h.at>=0&&now-h.at<15000&&h.instanceId===process.env.CMCALLS_INSTANCE_ID&&h.provisioned?.[cmEndpoint(id)]===createHash('sha256').update(lease.password).digest('hex');
 const pending=await cmPendingWork(d,id);
 return {provisioned,state:active?'busy':pending?'processing':a?.state||'break',call:active,client,readiness:await cmReadiness(d,now)};
}
