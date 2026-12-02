import {initCMWork} from './cmcalls-work.ts';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import type {ActivityDb as Db} from './activity-store.ts';
import {distributionCandidates} from './base-dispatch.ts';
import {moscowDate} from './base-distribution.ts';

export const cmEndpoint=(id:string)=>'cm-'+createHash('sha256').update(id).digest('hex').slice(0,24);
export async function initCMDispatch(d:Db){
 await initCMWork(d);
 await d.prepare("CREATE TABLE IF NOT EXISTS cmcalls_agents(employee_id TEXT PRIMARY KEY,state TEXT NOT NULL DEFAULT 'break',seen_at INTEGER NOT NULL)").run();
 // Separate timing table keeps older releases compatible with positional agent inserts.
 await d.prepare('CREATE TABLE IF NOT EXISTS cmcalls_agent_timing(employee_id TEXT PRIMARY KEY,since INTEGER NOT NULL)').run();
 await d.prepare("CREATE TRIGGER IF NOT EXISTS cmcalls_agent_started AFTER INSERT ON cmcalls_agents BEGIN INSERT OR REPLACE INTO cmcalls_agent_timing VALUES(NEW.employee_id,CAST(unixepoch('subsec')*1000 AS INTEGER)); END").run();
 await d.prepare("CREATE TRIGGER IF NOT EXISTS cmcalls_agent_changed AFTER UPDATE OF state ON cmcalls_agents WHEN OLD.state<>NEW.state BEGIN INSERT OR REPLACE INTO cmcalls_agent_timing VALUES(NEW.employee_id,CAST(unixepoch('subsec')*1000 AS INTEGER)); END").run();
 await d.prepare("CREATE TABLE IF NOT EXISTS cmcalls_attempts(id TEXT PRIMARY KEY,instance_id TEXT NOT NULL,project_id TEXT NOT NULL,revision TEXT NOT NULL,client_id TEXT NOT NULL,employee_id TEXT NOT NULL,data TEXT NOT NULL,state TEXT NOT NULL,created_at INTEGER NOT NULL,closed_at INTEGER,last_event TEXT)").run();
 await d.prepare('CREATE UNIQUE INDEX IF NOT EXISTS cmcalls_client_lock ON cmcalls_attempts(client_id) WHERE closed_at IS NULL').run();
 await d.prepare('CREATE UNIQUE INDEX IF NOT EXISTS cmcalls_agent_lock ON cmcalls_attempts(employee_id) WHERE closed_at IS NULL').run();
 await d.prepare('CREATE TABLE IF NOT EXISTS cmcalls_browser_sessions(employee_id TEXT PRIMARY KEY,token TEXT NOT NULL,password TEXT NOT NULL,expires_at INTEGER NOT NULL)').run();
 await d.prepare('CREATE TABLE IF NOT EXISTS cmcalls_call_events(id TEXT PRIMARY KEY,call_id TEXT NOT NULL,data TEXT NOT NULL)').run();
}
export const cmHeartbeat=z.object({instanceId:z.uuid(),reachable:z.boolean(),trunkReady:z.boolean(),endpoints:z.array(z.string().regex(/^cm-[a-f0-9]{24}$/)).max(500),version:z.string().max(100),provisioned:z.record(z.string().regex(/^cm-[a-f0-9]{24}$/),z.string().regex(/^[a-f0-9]{64}$/)).default({})});
export async function cmReadiness(d:Db,now=Date.now()){
 const row=await d.prepare("SELECT data FROM settings WHERE id='cmcalls-adapter'").first();const h=row?JSON.parse(row.data):null;
 const connected=!!h&&h.instanceId===process.env.CMCALLS_INSTANCE_ID&&now-h.at>=0&&now-h.at<15000&&h.reachable===true;
 return {ready:connected&&h.trunkReady===true&&process.env.CMCALLS_DIAL_ENABLED==='1',connected,reason:!connected?'Нет связи с новой АТС CMCalls':!h.trunkReady?'Транк CMCalls ещё не подключён':process.env.CMCALLS_DIAL_ENABLED!=='1'?'Обзвон CMCalls пока не включён':'Готово к обзвону'};
}
export async function cmManifest(d:Db,input:unknown,now=Date.now()){
 const h=cmHeartbeat.parse(input);if(h.instanceId!==process.env.CMCALLS_INSTANCE_ID)throw Error('Неверная АТС');
 await initCMDispatch(d);
 await d.prepare("INSERT INTO settings(id,data) VALUES('cmcalls-adapter',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").bind(JSON.stringify({...h,at:now})).run();
 const projects=(await d.prepare("SELECT data FROM cmcalls_projects WHERE COALESCE(json_extract(data,'$.deletedAt'),'')='' ORDER BY id").all()).results.map((r:any)=>JSON.parse(r.data));
 const agents=(await d.prepare(`SELECT e.id,e.data,b.password FROM employees e JOIN cmcalls_browser_sessions b ON b.employee_id=e.id AND b.expires_at>${now} JOIN auth_accounts a ON a.employee_id=e.id AND a.enabled=1 WHERE json_extract(e.data,'$.role')='operator' AND json_extract(e.data,'$.cmcallsAccess')=1 AND COALESCE(json_extract(e.data,'$.dismissedAt'),'')=''`).all()).results.map((r:any)=>({id:r.id,endpoint:cmEndpoint(r.id),base:JSON.parse(r.data).baseAccess,phonePassword:r.password})).filter((a:any)=>['M','J'].includes(a.base));
 return {projects:projects.map((p:any)=>({id:p.id,name:p.name,base:p.base,revision:p.revision,state:p.desiredState||'paused'})),agents,readiness:await cmReadiness(d,now)};
}
export async function cmClaim(d:Db,instanceId:string,now=Date.now()){
 await initCMDispatch(d);if(!(await cmReadiness(d,now)).ready)return null;
 const h=JSON.parse((await d.prepare("SELECT data FROM settings WHERE id='cmcalls-adapter'").first()).data);
 if(h.instanceId!==instanceId)return null;
 const projects=(await d.prepare("SELECT id,data FROM cmcalls_projects WHERE json_extract(data,'$.desiredState')='running' AND COALESCE(json_extract(data,'$.deletedAt'),'')='' ORDER BY id").all()).results;
 for(const row of projects){
  const p=JSON.parse(row.data);
  const agents=(await d.prepare("SELECT e.id,e.data,a.seen_at FROM employees e JOIN auth_accounts auth ON auth.employee_id=e.id AND auth.enabled=1 JOIN cmcalls_agents a ON a.employee_id=e.id WHERE a.state='ready' AND a.seen_at>? AND json_extract(e.data,'$.role')='operator' AND json_extract(e.data,'$.baseAccess')=? AND json_extract(e.data,'$.cmcallsAccess')=1 AND COALESCE(json_extract(e.data,'$.dismissedAt'),'')='' AND NOT EXISTS(SELECT 1 FROM cmcalls_attempts c WHERE c.employee_id=e.id AND c.closed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM cmcalls_work w WHERE w.employee_id=e.id AND w.finished_at IS NULL) ORDER BY a.seen_at").bind(now-30000,p.base).all()).results.filter((a:any)=>h.endpoints.includes(cmEndpoint(a.id)));
  if(!agents.length)continue;
  const eligible=await distributionCandidates(d,p.base,p.sheet,moscowDate(new Date(now)));
  const members=new Set((await d.prepare('SELECT client_id FROM cmcalls_members WHERE project_id=? AND NOT EXISTS(SELECT 1 FROM cmcalls_attempts a WHERE a.client_id=cmcalls_members.client_id AND (a.project_id=cmcalls_members.project_id OR a.closed_at IS NULL)) AND NOT EXISTS(SELECT 1 FROM cmcalls_work w WHERE w.client_id=cmcalls_members.client_id AND w.finished_at IS NULL)').bind(p.id).all()).results.map((r:any)=>r.client_id));
  for(const client of eligible.filter((c:any)=>members.has(c.id))){
   const cr=await d.prepare('SELECT data,version,phone FROM clients WHERE id=?').bind(client.id).first();
   if(!cr||cr.version!==client.version)continue;
   const phone=String(cr.phone||'').replace(/\D/g,'');if(!/^7\d{10}$/.test(phone))continue;
   const op=agents[0],id=crypto.randomUUID(),command={id,projectId:p.id,base:p.base,clientId:client.id,operatorId:op.id,endpoint:cmEndpoint(op.id),phone,clientVersion:cr.version,expiresAt:now+10000};
   const result=await d.prepare(`INSERT OR IGNORE INTO cmcalls_attempts(id,instance_id,project_id,revision,client_id,employee_id,data,state,created_at) SELECT ?,?,?,?,?,?,?,'claimed',? WHERE EXISTS(SELECT 1 FROM cmcalls_projects WHERE id=? AND data=?) AND EXISTS(SELECT 1 FROM clients WHERE id=? AND data=? AND version=? AND NOT EXISTS(SELECT 1 FROM cmcalls_work w WHERE w.client_id=clients.id AND w.finished_at IS NULL)) AND EXISTS(SELECT 1 FROM employees e JOIN auth_accounts a ON a.employee_id=e.id AND a.enabled=1 WHERE e.id=? AND e.data=?) AND EXISTS(SELECT 1 FROM cmcalls_agents WHERE employee_id=? AND state='ready' AND seen_at>? AND NOT EXISTS(SELECT 1 FROM cmcalls_work w WHERE w.employee_id=cmcalls_agents.employee_id AND w.finished_at IS NULL)) AND EXISTS(SELECT 1 FROM cmcalls_members WHERE project_id=? AND client_id=?) AND NOT EXISTS(SELECT 1 FROM orders WHERE client_id=? AND json_extract(data,'$.status') NOT IN ('refused','redeemed','returned'))`).bind(id,instanceId,p.id,p.revision,client.id,op.id,JSON.stringify(command),now,p.id,row.data,client.id,cr.data,cr.version,op.id,op.data,op.id,now-30000,p.id,client.id,client.id).run();
   if(result.meta.changes)return command;
  }
 }
 return null;
}
export async function cmAuthorize(d:Db,id:string,instanceId:string,now=Date.now()){
 if(!(await cmReadiness(d,now)).ready)return false;
 const row=await d.prepare("SELECT a.data,a.project_id,a.revision,a.employee_id FROM cmcalls_attempts a WHERE a.id=? AND a.instance_id=? AND a.state='claimed' AND a.closed_at IS NULL").bind(id,instanceId).first();
 if(!row)return false;const command=JSON.parse(row.data);if(command.expiresAt<now)return false;
 // A final CAS fences a pause or removal that happened after the claim.
 const result=await d.prepare("UPDATE cmcalls_attempts SET state='authorized' WHERE id=? AND state='claimed' AND EXISTS(SELECT 1 FROM cmcalls_projects WHERE id=? AND json_extract(data,'$.revision')=? AND json_extract(data,'$.desiredState')='running') AND EXISTS(SELECT 1 FROM employees e JOIN auth_accounts a ON a.employee_id=e.id AND a.enabled=1 WHERE e.id=? AND json_extract(e.data,'$.cmcallsAccess')=1 AND json_extract(e.data,'$.baseAccess')=? AND json_extract(e.data,'$.role')='operator' AND COALESCE(json_extract(e.data,'$.dismissedAt'),'')='') AND EXISTS(SELECT 1 FROM cmcalls_agents WHERE employee_id=? AND state='ready' AND seen_at>? AND NOT EXISTS(SELECT 1 FROM cmcalls_work w WHERE w.employee_id=cmcalls_agents.employee_id AND w.finished_at IS NULL)) AND EXISTS(SELECT 1 FROM clients WHERE id=? AND version=? AND COALESCE(json_extract(data,'$.archived'),0)=0 AND COALESCE(json_extract(data,'$.archivedAt'),'')='' AND COALESCE(json_extract(data,'$.owner'),'')='' AND json_extract(data,'$.baseType')=? AND json_extract(data,'$.sheet') NOT IN ('К','ПВ','ЧС') AND NOT EXISTS(SELECT 1 FROM cmcalls_work w WHERE w.client_id=clients.id AND w.finished_at IS NULL)) AND NOT EXISTS(SELECT 1 FROM orders WHERE client_id=? AND json_extract(data,'$.status') NOT IN ('refused','redeemed','returned'))").bind(id,row.project_id,row.revision,row.employee_id,command.base,row.employee_id,now-30000,command.clientId,command.clientVersion,command.base,command.clientId).run();
 return !!result.meta.changes;
}
export const cmCallEvent=z.object({id:z.uuid(),callId:z.uuid(),type:z.enum(['dialing','answered','bridged','ended','failed','unknown']),reason:z.string().max(100).default('')});
export async function cmEvent(d:Db,input:unknown,instanceId:string,now=Date.now()){
 const e=cmCallEvent.parse(input);await initCMDispatch(d);
 const a=await d.prepare('SELECT state,employee_id FROM cmcalls_attempts WHERE id=? AND instance_id=?').bind(e.callId,instanceId).first();if(!a)throw Error('Звонок не найден');
 if(await d.prepare('SELECT id FROM cmcalls_call_events WHERE id=?').bind(e.id).first())return;
 const done=['ended','failed'].includes(e.type),guard="EXISTS(SELECT 1 FROM cmcalls_call_events WHERE id=? AND data=?)";
 const data=JSON.stringify(e);
 await d.batch([
  d.prepare('INSERT OR IGNORE INTO cmcalls_call_events(id,call_id,data) VALUES(?,?,?)').bind(e.id,e.callId,data),
  d.prepare(`UPDATE cmcalls_attempts SET state=?,closed_at=?,last_event=? WHERE id=? AND closed_at IS NULL AND ${guard}`).bind(e.type,done?now:null,e.id,e.callId,e.id,data),
  ...(e.type==='bridged'?[d.prepare("INSERT OR IGNORE INTO cmcalls_work(call_id,employee_id,client_id,created_at) SELECT id,employee_id,client_id,? FROM cmcalls_attempts WHERE id=? AND EXISTS(SELECT 1 FROM cmcalls_call_events WHERE id=? AND call_id=cmcalls_attempts.id)").bind(now,e.callId,e.id)]:[]),
  ...(done?[d.prepare(`UPDATE cmcalls_agents SET state='processing' WHERE employee_id=? AND EXISTS(SELECT 1 FROM cmcalls_attempts WHERE id=? AND last_event=?) AND ${guard}`).bind(a.employee_id,e.callId,e.id,e.id,data)]:[])
 ]);
}
