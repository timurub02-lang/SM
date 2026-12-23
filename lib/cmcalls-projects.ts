import {cmReadiness,initCMDispatch} from './cmcalls-dispatch.ts';
import {z} from 'zod';
import type {ActivityDb as Db} from './activity-store.ts';
import {distributionCandidates,dailyDistributionCount} from './base-dispatch.ts';
import {moscowDate,workDate} from './base-distribution.ts';
import {crmcallsPlan} from './crmcalls.ts';
import {readBaseDestination} from './base-destination.ts';
export const cmProjectInput=z.object({name:z.string().trim().min(1).max(100),base:z.enum(['M','J'])});
export type CMProject={id:string;name:string;base:'M'|'J';revision:string;createdAt:string;sheet:string;cycleDays:number;sendTime:string;enabled:boolean;desiredState?:'paused'|'running';deletedAt?:string};
export async function initCMCalls(d:Db){
 await d.prepare('CREATE TABLE IF NOT EXISTS cmcalls_projects(id TEXT PRIMARY KEY,data TEXT NOT NULL)').run();
 await d.prepare("CREATE UNIQUE INDEX IF NOT EXISTS cmcalls_enabled_sheet ON cmcalls_projects(json_extract(data,'$.base'),json_extract(data,'$.sheet')) WHERE json_extract(data,'$.enabled')=1").run();
 await d.prepare('CREATE TABLE IF NOT EXISTS cmcalls_actions(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,action TEXT NOT NULL,actor_id TEXT NOT NULL,at TEXT NOT NULL,token TEXT NOT NULL,data TEXT NOT NULL)').run();
 await d.prepare('CREATE TABLE IF NOT EXISTS cmcalls_loads(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,created_at TEXT NOT NULL,token TEXT NOT NULL)').run();
 await d.prepare('CREATE TABLE IF NOT EXISTS cmcalls_members(project_id TEXT NOT NULL,client_id TEXT NOT NULL,loaded_at TEXT NOT NULL,load_id TEXT NOT NULL,PRIMARY KEY(project_id,client_id))').run();
}
export async function cmProjects(d:Db):Promise<CMProject[]>{await initCMCalls(d);return (await d.prepare("SELECT data FROM cmcalls_projects WHERE COALESCE(json_extract(data,'$.deletedAt'),'')='' ORDER BY id").all()).results.map((r:any)=>JSON.parse(r.data));}
export async function createCMProject(d:Db,input:unknown){
 const p=cmProjectInput.parse(input);await initCMCalls(d);
 const project:CMProject={...p,id:crypto.randomUUID(),revision:crypto.randomUUID(),createdAt:new Date().toISOString(),sheet:'',cycleDays:10,sendTime:'21:00',enabled:false,desiredState:'paused'};
 await d.prepare('INSERT INTO cmcalls_projects(id,data) VALUES(?,?)').bind(project.id,JSON.stringify(project)).run();return project;
}
export async function cmDashboard(d:Db){
 const projects=await cmProjects(d),{config}=await readBaseDestination(d);
 const counts=(await d.prepare('SELECT project_id,COUNT(*) AS count FROM cmcalls_members GROUP BY project_id').all()).results;
 const health=await d.prepare("SELECT data FROM settings WHERE id='cmcalls-health'").first();
 return {readiness:await cmReadiness(d),health:health?JSON.parse(health.data):null,projects:projects.map(p=>({...p,loaded:Number(counts.find((r:any)=>r.project_id===p.id)?.count||0)})),sheets:{M:config.M.sheets.map(s=>s.name).filter(s=>!['К','ЧС','ПВ'].includes(s)),J:config.J.sheets.map(s=>s.name).filter(s=>!['К','ЧС','ПВ'].includes(s))}};
}

export const cmScheduleInput=z.object({sheet:z.string().trim().min(1).max(31).refine(s=>!['К','ЧС','ПВ'].includes(s)),cycleDays:z.number().int().min(1).max(366),sendTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),enabled:z.boolean()});
async function project(d:Db,id:string){const p=(await cmProjects(d)).find(p=>p.id===id);if(!p)throw Error('Проект не найден');return p;}
async function validateSchedule(d:Db,p:CMProject,s:z.infer<typeof cmScheduleInput>){
 const {config}=await readBaseDestination(d);const source=config[p.base].sheets.find(v=>v.name===s.sheet);if(!source)throw Error('Лист не найден');
 if(s.enabled){
  if((source.automatic||source.refill)&&source.projectId&&config.dispatchTarget==='skorozvon')throw Error('Для этого листа включено расписание СК. Сначала выключите его.');
  if(await d.prepare("SELECT id FROM settings WHERE id LIKE 'crmcalls-project-%' AND json_extract(data,'$.enabled')=1 AND json_extract(data,'$.base')=? AND json_extract(data,'$.sheet')=?").bind(p.base,s.sheet).first())throw Error('Для этого листа включено расписание CRMCalls. Сначала выключите его.');
  if((await cmProjects(d)).some(v=>v.id!==p.id&&v.enabled&&v.base===p.base&&v.sheet===s.sheet))throw Error('Этот лист уже загружается в другой проект CMCalls');
 }
}
export async function saveCMSchedule(d:Db,id:string,input:unknown,revision:string){
 const p=await project(d,id),s=cmScheduleInput.parse(input);await validateSchedule(d,p,s);
 const next={...p,...s,revision:crypto.randomUUID()};
 const result=await d.prepare("UPDATE cmcalls_projects SET data=? WHERE id=? AND json_extract(data,'$.revision')=?").bind(JSON.stringify(next),id,revision).run();
 if(!result.meta.changes)throw Error('Настройки изменились. Обновите проект.');return next;
}
export async function previewCMProject(d:Db,id:string,input:unknown,now=new Date()){
 const p=await project(d,id),s=cmScheduleInput.parse(input);await validateSchedule(d,p,{...s,enabled:false});
 const all=await distributionCandidates(d,p.base,s.sheet,moscowDate(now));
 const members=new Set((await d.prepare('SELECT client_id FROM cmcalls_members WHERE project_id=?').bind(id).all()).results.map((r:any)=>r.client_id));
 const rows=all.filter((r:any)=>!members.has(r.id)),dailyCount=dailyDistributionCount(all.length,s.cycleDays);
 const today=moscowDate(now),time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',hour12:false}).format(now);
 let remaining=rows.length;
 const plan=crmcallsPlan(all.length,s.cycleDays,time>=s.sendTime?workDate(today,1):today).map(day=>{const count=Math.min(day.count,remaining);remaining-=count;return {...day,count};});
 return {rows,total:all.length,available:rows.length,dailyCount,plan};
}
export async function loadCMProject(d:Db,id:string,revision:string,requestId:string,now=new Date(),automatic=false){
 const p=await project(d,id);if(p.revision!==revision)throw Error('Настройки изменились. Обновите проект.');
 const snapshotSql="SELECT id,data FROM (SELECT id,data FROM settings WHERE id='base-settings' OR id LIKE 'crmcalls-project-%' UNION ALL SELECT id,data FROM cmcalls_projects) ORDER BY id";
 const settingsSnapshot=JSON.stringify((await d.prepare(snapshotSql).all()).results);
 const s=cmScheduleInput.parse(p);await validateSchedule(d,p,{...s,enabled:true});
 const {rows,dailyCount}=await previewCMProject(d,id,s,now),today=moscowDate(now),at=now.toISOString(),token=crypto.randomUUID(),loadId=automatic?`${id}:${today}`:`${id}:${z.uuid().parse(requestId)}`;
 if(await d.prepare('SELECT id FROM cmcalls_loads WHERE id=?').bind(loadId).first())return {loaded:0,repeated:true};
 const tables=new Set((await d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map((r:any)=>r.name));
 const guards=(tables.has('base_dispatch_items')?" AND NOT EXISTS(SELECT 1 FROM base_dispatch_items i WHERE i.client_id=c.id AND i.state IN ('pending','sending','unknown'))":'')+(tables.has('crmcalls_items')?" AND NOT EXISTS(SELECT 1 FROM crmcalls_items i WHERE i.client_id=c.id AND i.state IN ('sending','submitted','unknown'))":'');
 const result=await d.batch([
  d.prepare("INSERT OR IGNORE INTO cmcalls_loads(id,project_id,created_at,token) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM cmcalls_projects WHERE id=? AND json_extract(data,'$.revision')=?) AND ?=(SELECT json_group_array(json_object('id',id,'data',data)) FROM (SELECT id,data FROM (SELECT id,data FROM settings WHERE id='base-settings' OR id LIKE 'crmcalls-project-%' UNION ALL SELECT id,data FROM cmcalls_projects) ORDER BY id))").bind(loadId,id,at,token,id,revision,settingsSnapshot),
  ...rows.slice(0,dailyCount).flatMap((r:any)=>[
   d.prepare(`INSERT OR IGNORE INTO cmcalls_members(project_id,client_id,loaded_at,load_id) SELECT ?,c.id,?,? FROM clients c WHERE c.id=? AND c.version=? AND COALESCE(json_extract(c.data,'$.owner'),'')='' AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.client_id=c.id AND json_extract(o.data,'$.status') NOT IN ('refused','redeemed','returned')) ${guards} AND EXISTS(SELECT 1 FROM cmcalls_loads WHERE id=? AND token=?) AND EXISTS(SELECT 1 FROM cmcalls_projects WHERE id=? AND json_extract(data,'$.revision')=?)`).bind(id,at,loadId,r.id,r.version,loadId,token,id,revision),
   d.prepare("UPDATE clients SET data=json_set(data,'$.distributedAt',?),version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM cmcalls_members WHERE project_id=? AND client_id=? AND load_id=?)").bind(automatic?workDate(today,1):today,r.id,r.version,id,r.id,loadId)
  ])
 ]);
 if(!result[0].meta.changes){if(await d.prepare('SELECT id FROM cmcalls_loads WHERE id=?').bind(loadId).first())return {loaded:0,repeated:true};throw Error('Настройки изменились. Обновите проект.');}
 return {loaded:result.slice(1).filter((_:any,i:number)=>i%2===0).reduce((n:number,r:any)=>n+r.meta.changes,0),repeated:false};
}
export async function runCMCalls(d:Db,now=new Date()){
 const today=moscowDate(now),weekday=new Date(today+'T12:00:00Z').getUTCDay();if(weekday===0||weekday===6)return;
 const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',hour12:false}).format(now);
 const errors:string[]=[];
 for(const p of await cmProjects(d))if(p.enabled&&p.sendTime<=time){try{await loadCMProject(d,p.id,p.revision,'',now,true);}catch(e){errors.push(p.name+': '+(e instanceof Error?e.message:'Ошибка загрузки'));}}
 if(errors.length)throw Error(errors.join('; '));
}


export const cmCallsNotConnected='Новая АТС ещё не подключена к CRM. Запуск обзвона пока недоступен.';
export async function controlCMProject(d:Db,id:string,action:'start'|'pause'|'clear'|'delete',revision:string,requestId:string,actorId:string,now=new Date()){
 await initCMCalls(d);z.uuid().parse(requestId);
 const prior=await d.prepare('SELECT project_id,action FROM cmcalls_actions WHERE id=?').bind(requestId).first();
 if(prior){if(prior.project_id!==id||prior.action!==action)throw Error('Неверный повтор команды');return {repeated:true};}
 const p=await project(d,id);if(p.revision!==revision)throw Error('Настройки изменились. Обновите проект.');
 await initCMDispatch(d);
 if(action==='start'){const readiness=await cmReadiness(d);if(!readiness.ready)throw Error(readiness.connected?readiness.reason:cmCallsNotConnected);}
 if(['clear','delete'].includes(action)&&await d.prepare('SELECT id FROM cmcalls_attempts WHERE project_id=? AND closed_at IS NULL').bind(id).first())throw Error('Сначала поставьте проект на паузу и дождитесь завершения или проверки звонков');
 const at=now.toISOString(),token=crypto.randomUUID();
 const next={...p,desiredState:action==='start'?'running':'paused',revision:crypto.randomUUID(),...(action==='clear'?{enabled:false}:{}),...(action==='delete'?{deletedAt:at,enabled:false}:{})};
 const statements=[
  d.prepare("INSERT OR IGNORE INTO cmcalls_actions(id,project_id,action,actor_id,at,token,data) SELECT ?,?,?,?,?,?,json_object('project',json(data),'members',json((SELECT COALESCE(json_group_array(json_object('clientId',client_id,'loadedAt',loaded_at,'loadId',load_id)),'[]') FROM cmcalls_members WHERE project_id=? AND ?<>'pause'))) FROM cmcalls_projects WHERE id=? AND json_extract(data,'$.revision')=? AND COALESCE(json_extract(data,'$.deletedAt'),'')='' AND (? NOT IN ('clear','delete') OR NOT EXISTS(SELECT 1 FROM cmcalls_attempts WHERE project_id=? AND closed_at IS NULL))").bind(requestId,id,action,actorId,at,token,id,action,id,revision,action,id),
  d.prepare('UPDATE cmcalls_projects SET data=? WHERE id=? AND EXISTS(SELECT 1 FROM cmcalls_actions WHERE id=? AND token=?)').bind(JSON.stringify(next),id,requestId,token),
 ];
 if(action==='clear'||action==='delete')statements.push(d.prepare('DELETE FROM cmcalls_members WHERE project_id=? AND EXISTS(SELECT 1 FROM cmcalls_actions WHERE id=? AND token=?)').bind(id,requestId,token));
 const result=await d.batch(statements);if(!result[0].meta.changes){const repeated=await d.prepare('SELECT project_id,action FROM cmcalls_actions WHERE id=?').bind(requestId).first();if(repeated?.project_id===id&&repeated.action===action)return {repeated:true};throw Error('Настройки изменились. Обновите проект.');}
 return {repeated:false,removed:['pause','start'].includes(action)?0:result[2].meta.changes};
}
