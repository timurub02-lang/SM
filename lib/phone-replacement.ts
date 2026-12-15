import {stopBlocked} from './masked-stop-words.ts';
import {z} from 'zod';
import type {ActivityDb as Db} from './activity-store.ts';
import {initPhone,normalizeOutgoingNumber} from './phone-store.ts';
import {statuses,normalizePhone,type Order} from './crm.ts';
import {cdekStatuses} from './cdek-statuses.ts';
const rule=z.object({crm:z.array(z.string()).prefault([]),cdek:z.array(z.string()).prefault([])});
export const replacementSchema=z.object({enabled:z.boolean(),threshold:z.number().int().min(0).max(1000000),enable:rule,release:rule}).superRefine((v,c)=>{
 for(const name of ['enable','release'] as const){for(const value of v[name].crm)if(!(value in statuses))c.addIssue({code:'custom',message:'Неизвестный статус CRM'});for(const value of v[name].cdek)if(!cdekStatuses.some(s=>s.code===value))c.addIssue({code:'custom',message:'Неизвестный статус СДЭК'});}
});
export const replacementDefaults={enabled:false,threshold:500,enable:{crm:[],cdek:[]},release:{crm:[],cdek:[]}};
export type ReplacementConfig=z.infer<typeof replacementSchema>;
export async function initReplacement(d:Db){
 await initPhone(d);
 await d.batch([
  d.prepare('CREATE TABLE IF NOT EXISTS replacement_numbers(number TEXT PRIMARY KEY,uses INTEGER NOT NULL DEFAULT 0,added_at TEXT NOT NULL,last_assigned_at TEXT)'),
  d.prepare('CREATE TABLE IF NOT EXISTS replacement_assignments(id TEXT PRIMARY KEY,number TEXT NOT NULL REFERENCES replacement_numbers(number),order_id TEXT NOT NULL,client_id TEXT NOT NULL,client_name TEXT NOT NULL,assigned_at TEXT NOT NULL,released_at TEXT,release_reason TEXT,connected INTEGER NOT NULL DEFAULT 0)'),
  d.prepare('CREATE TABLE IF NOT EXISTS replacement_callbacks(assignment_id TEXT PRIMARY KEY REFERENCES replacement_assignments(id) ON DELETE CASCADE,phone TEXT NOT NULL,at TEXT NOT NULL)'),
  d.prepare(`CREATE TRIGGER IF NOT EXISTS replacement_callback_release AFTER UPDATE OF released_at ON replacement_assignments WHEN NEW.released_at IS NOT NULL BEGIN DELETE FROM replacement_callbacks WHERE assignment_id=NEW.id; END`),
  d.prepare('CREATE TABLE IF NOT EXISTS replacement_calls(id TEXT PRIMARY KEY,assignment_id TEXT NOT NULL,order_id TEXT NOT NULL,caller_number TEXT NOT NULL,destination TEXT NOT NULL,direction TEXT NOT NULL,claimed_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT "dialing",detail TEXT,answered_at TEXT,ended_at TEXT,duration INTEGER,bill_seconds INTEGER,recording INTEGER NOT NULL DEFAULT 0,provider_at TEXT)'),
  d.prepare(`CREATE TABLE IF NOT EXISTS replacement_stop_hits(call_id TEXT PRIMARY KEY,phone TEXT NOT NULL,phrase TEXT NOT NULL,at TEXT NOT NULL,blocked INTEGER NOT NULL,released_at TEXT,released_by TEXT)`),
  d.prepare(`CREATE TABLE IF NOT EXISTS replacement_required_hits(call_id TEXT PRIMARY KEY,phone TEXT NOT NULL,phrase TEXT,seconds INTEGER NOT NULL,at TEXT NOT NULL,blocked INTEGER NOT NULL,released_at TEXT,released_by TEXT)`),
  d.prepare('CREATE INDEX IF NOT EXISTS replacement_required_active ON replacement_required_hits(phone) WHERE blocked=1 AND released_at IS NULL'),
  d.prepare(`CREATE VIEW IF NOT EXISTS replacement_rule_hits AS
   SELECT call_id,phone,phrase,NULL AS seconds,at,blocked,released_at FROM replacement_stop_hits
   UNION ALL SELECT call_id,phone,phrase,seconds,at,blocked,released_at FROM replacement_required_hits`),
  d.prepare(`CREATE TABLE IF NOT EXISTS replacement_manual_blocks(id TEXT PRIMARY KEY,phone TEXT NOT NULL,call_id TEXT NOT NULL,actor_id TEXT NOT NULL,at TEXT NOT NULL,released_at TEXT,released_by TEXT)`),
  d.prepare('CREATE UNIQUE INDEX IF NOT EXISTS replacement_manual_active ON replacement_manual_blocks(phone) WHERE released_at IS NULL'),
  d.prepare('CREATE INDEX IF NOT EXISTS replacement_stop_active ON replacement_stop_hits(phone) WHERE blocked=1 AND released_at IS NULL'),
  d.prepare("INSERT OR IGNORE INTO settings(id,data) VALUES('masked-stop-words',?)").bind(JSON.stringify({words:[],block:false,revision:crypto.randomUUID()})),
  d.prepare("CREATE INDEX IF NOT EXISTS replacement_calls_long_time ON replacement_calls(claimed_at) WHERE direction='to_client' AND bill_seconds>60"),
  d.prepare('CREATE INDEX IF NOT EXISTS replacement_calls_direction_time ON replacement_calls(direction,claimed_at)'),
  d.prepare('CREATE INDEX IF NOT EXISTS replacement_calls_order ON replacement_calls(order_id,claimed_at)'),
  d.prepare('CREATE TABLE IF NOT EXISTS replacement_couriers(assignment_id TEXT PRIMARY KEY REFERENCES replacement_assignments(id) ON DELETE CASCADE,call_id TEXT NOT NULL REFERENCES replacement_calls(id),phone TEXT NOT NULL,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,at TEXT NOT NULL)'),
  d.prepare(`CREATE TRIGGER IF NOT EXISTS replacement_courier_release AFTER UPDATE OF released_at ON replacement_assignments WHEN NEW.released_at IS NOT NULL BEGIN DELETE FROM replacement_couriers WHERE assignment_id=NEW.id; END`),
  d.prepare('CREATE UNIQUE INDEX IF NOT EXISTS replacement_active_number ON replacement_assignments(number) WHERE released_at IS NULL'),
  d.prepare('CREATE UNIQUE INDEX IF NOT EXISTS replacement_active_order ON replacement_assignments(order_id) WHERE released_at IS NULL'),
  d.prepare('CREATE INDEX IF NOT EXISTS replacement_history ON replacement_assignments(number,assigned_at)'),
  d.prepare("INSERT OR IGNORE INTO settings(id,data) VALUES('phone-replacement',?)").bind(JSON.stringify({...replacementDefaults,revision:crypto.randomUUID()}))
 ]);
 await d.batch([
 d.prepare(`CREATE TRIGGER IF NOT EXISTS replacement_exclusive BEFORE INSERT ON replacement_numbers WHEN EXISTS(SELECT 1 FROM phone_numbers WHERE number=NEW.number) BEGIN SELECT RAISE(ABORT,'Номер уже в Билайн АТС'); END`),
 d.prepare(`CREATE TRIGGER IF NOT EXISTS outgoing_exclusive BEFORE INSERT ON phone_numbers WHEN EXISTS(SELECT 1 FROM replacement_numbers WHERE number=NEW.number) BEGIN SELECT RAISE(ABORT,'Номер уже в Замене телефона'); END`)
 ]);
 // Status rules run in the same transaction as every CRM/CDEK order update, including background jobs.
 const changed="json_extract(NEW.data,'$.status') IS NOT json_extract(OLD.data,'$.status') OR json_extract(NEW.data,'$.cdekStatus.code') IS NOT json_extract(OLD.data,'$.cdekStatus.code')";
 const matches=(name:string)=>`EXISTS(SELECT 1 FROM settings,json_each(settings.data,'$.${name}.crm') WHERE settings.id='phone-replacement' AND json_each.value=json_extract(NEW.data,'$.status')) OR EXISTS(SELECT 1 FROM settings,json_each(settings.data,'$.${name}.cdek') WHERE settings.id='phone-replacement' AND json_each.value=json_extract(NEW.data,'$.cdekStatus.code'))`;
 const status="json_extract(NEW.data,'$.status')";
 const returnRule="EXISTS(SELECT 1 FROM settings,json_each(settings.data,'$.release.crm') WHERE settings.id='phone-replacement' AND value='returned')";
 const carrierRelease="EXISTS(SELECT 1 FROM settings,json_each(settings.data,'$.release.cdek') WHERE settings.id='phone-replacement' AND value=json_extract(NEW.data,'$.cdekStatus.code'))";
 const immediateRelease=`((${matches('release')}) AND (${status}!='returned' OR ${carrierRelease}))`;
 await d.batch([
  d.prepare('CREATE TABLE IF NOT EXISTS replacement_return_deadlines(assignment_id TEXT PRIMARY KEY REFERENCES replacement_assignments(id) ON DELETE CASCADE,due_at INTEGER NOT NULL)'),
  d.prepare('CREATE INDEX IF NOT EXISTS replacement_return_due ON replacement_return_deadlines(due_at)'),
  d.prepare('DROP TRIGGER IF EXISTS replacement_status'),
  d.prepare('DROP TRIGGER IF EXISTS replacement_status_v2'),
  d.prepare(`CREATE TRIGGER IF NOT EXISTS replacement_return_cleanup AFTER UPDATE OF released_at ON replacement_assignments WHEN NEW.released_at IS NOT NULL BEGIN
   DELETE FROM replacement_return_deadlines WHERE assignment_id=NEW.id;
  END`),
  d.prepare(`CREATE TRIGGER IF NOT EXISTS replacement_status_v3 AFTER UPDATE OF data ON orders WHEN ${changed} BEGIN
   DELETE FROM replacement_return_deadlines WHERE ${status}!='returned' AND assignment_id IN (SELECT id FROM replacement_assignments WHERE order_id=NEW.id AND released_at IS NULL);
   INSERT OR IGNORE INTO replacement_return_deadlines(assignment_id,due_at)
    SELECT id,unixepoch('now','+2 days') FROM replacement_assignments WHERE order_id=NEW.id AND released_at IS NULL
    AND ${status}='returned' AND json_extract(OLD.data,'$.status') IS NOT 'returned' AND ${returnRule};
   UPDATE replacement_assignments SET connected=CASE WHEN (${matches('release')}) THEN 0 WHEN (${matches('enable')}) THEN 1 ELSE 0 END,
    released_at=CASE WHEN ${immediateRelease} THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END,
    release_reason=CASE WHEN ${immediateRelease} THEN 'CRM: '||${status}||'; СДЭК: '||COALESCE(json_extract(NEW.data,'$.cdekStatus.code'),'—') ELSE release_reason END WHERE order_id=NEW.id AND released_at IS NULL;
  END`),
  // The PBX polls this endpoint periodically, including when nobody has CRM open.
  d.prepare(`UPDATE replacement_assignments SET released_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),connected=0,release_reason='CRM: Возврат · прошло 48 часов'
   WHERE id IN (SELECT assignment_id FROM replacement_return_deadlines WHERE due_at<=unixepoch()) AND released_at IS NULL AND ${returnRule}`)
 ]);
}
export async function replacementConfig(d:Db){await initReplacement(d);const row=await d.prepare("SELECT data FROM settings WHERE id='phone-replacement'").first();return {...replacementDefaults,...JSON.parse(row.data)} as ReplacementConfig&{revision:string};}
export function replacementDecision(config:ReplacementConfig,order:Pick<Order,'status'|'cdekStatus'>){
 const match=(r:ReplacementConfig['enable'])=>r.crm.includes(order.status)||!!order.cdekStatus&&r.cdek.includes(order.cdekStatus.code);
 return match(config.release)?'release':match(config.enable)?'enable':'disable';
}
export async function replacementHealth(d:Db){const row=await d.prepare("SELECT data FROM settings WHERE id='phone-replacement-health'").first();return row?JSON.parse(row.data):null;}
export async function replacementPhone(d:Db,order:Order,realPhone:string){
 const config=await replacementConfig(d),existing=await d.prepare('SELECT * FROM replacement_assignments WHERE order_id=? AND released_at IS NULL').bind(order.id).first();
 if(!config.enabled&&!existing)return {phone:realPhone};
 const health=await replacementHealth(d);if(!health?.at||Date.now()-Date.parse(health.at)>180000)throw Error('Сервис замены телефона недоступен. Выгрузка остановлена');
 if(existing&&!health.numbers?.includes(existing.number))throw Error('Номер ещё не синхронизирован с АТС');
 if(existing)return {phone:'+'+existing.number,assignmentId:existing.id};
 if(replacementDecision(config,order)==='release')throw Error('Текущий статус заказа настроен на освобождение номера. Проверьте правила подмены');
 const id=crypto.randomUUID(),at=new Date().toISOString();
 await d.batch([
  d.prepare(`INSERT OR IGNORE INTO replacement_assignments(id,number,order_id,client_id,client_name,assigned_at,connected)
   SELECT ?,n.number,o.id,o.client_id,json_extract(c.data,'$.name'),?,? FROM replacement_numbers n,orders o JOIN clients c ON c.id=o.client_id
   WHERE o.id=? AND o.version=? AND n.number IN (SELECT value FROM json_each(?)) AND NOT EXISTS(SELECT 1 FROM replacement_assignments a WHERE a.number=n.number AND a.released_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM replacement_assignments a WHERE a.order_id=o.id AND a.released_at IS NULL)
   ORDER BY n.uses,COALESCE(n.last_assigned_at,''),n.added_at,n.number LIMIT 1`).bind(id,at,replacementDecision(config,order)==='enable'?1:0,order.id,order.version,JSON.stringify(health.numbers||[])),
  d.prepare('UPDATE replacement_numbers SET uses=uses+1,last_assigned_at=? WHERE number=(SELECT number FROM replacement_assignments WHERE id=?)').bind(at,id)
 ]);
 const assigned=await d.prepare('SELECT * FROM replacement_assignments WHERE order_id=? AND released_at IS NULL').bind(order.id).first();
 if(assigned)return {phone:'+'+assigned.number,assignmentId:assigned.id};
 const current=await d.prepare('SELECT version FROM orders WHERE id=?').bind(order.id).first();if(!current||current.version!==order.version)throw Error('Заказ изменился. Обновите карточку');
 const free=await d.prepare('SELECT COUNT(*) n FROM replacement_numbers n WHERE NOT EXISTS(SELECT 1 FROM replacement_assignments a WHERE a.number=n.number AND a.released_at IS NULL)').first();if(free.n)throw Error('Пул номеров ещё не синхронизирован с АТС');
 return {phone:realPhone,fallback:true};
}
export async function replacementRoute(d:Db,number:string,caller=''){
 const config=await replacementConfig(d),normalized=normalizeOutgoingNumber(number);if(!normalized)return {mode:'regular'};
 const pool=await d.prepare('SELECT number FROM replacement_numbers WHERE number=?').bind(normalized).first();if(!pool)return {mode:'regular'};
 const calling=normalizePhone(caller).replace('+','');
 if(await stopBlocked(d,calling))return {mode:'blocked'};
 const row=await d.prepare('SELECT a.*,c.phone,c.data client_data,o.data order_data FROM replacement_assignments a LEFT JOIN clients c ON c.id=a.client_id LEFT JOIN orders o ON o.id=a.order_id WHERE a.number=? AND a.released_at IS NULL').bind(normalized).first();
 if(!row)return {mode:'free'};
 const waiting={mode:'wait',seconds:60};
 // Check saved rules on every call: removing a checkbox takes effect without another status transition.
 if(!row.order_data||replacementDecision(config,JSON.parse(row.order_data))!=='enable')return waiting;
 const client=row.client_data?JSON.parse(row.client_data):{};
 const clientPhones=[row.phone,...(Array.isArray(client.linkedPhones)?client.linkedPhones:[])].map(n=>normalizePhone(String(n||'')).replace('+','')).filter(Boolean);
 const returning=!!calling&&clientPhones.includes(calling);
 const previous=returning?await d.prepare('SELECT phone FROM replacement_couriers WHERE assignment_id=? UNION ALL SELECT phone FROM replacement_callbacks WHERE assignment_id=? LIMIT 1').bind(row.id,row.id).first():null;
 if(returning&&(!previous||clientPhones.includes(previous.phone)))return waiting;
 if(returning&&await stopBlocked(d,previous.phone))return {mode:'blocked'};
 const destination=returning?previous.phone:normalizeOutgoingNumber(row.phone||'');if(!destination)throw Error('Нет корректного номера получателя');
 if(await d.prepare('SELECT number FROM replacement_numbers WHERE number=?').bind(destination).first())throw Error('Нельзя соединять подменные номера между собой');
 if(calling&&await d.prepare('SELECT number FROM replacement_numbers WHERE number=?').bind(calling).first())throw Error('Нельзя соединять подменные номера между собой');
 if(!returning&&calling){
  const saved=await d.prepare(`INSERT INTO replacement_callbacks(assignment_id,phone,at) SELECT id,?,? FROM replacement_assignments WHERE id=? AND released_at IS NULL
   ON CONFLICT(assignment_id) DO UPDATE SET phone=excluded.phone,at=excluded.at`).bind(calling,new Date().toISOString(),row.id).run();
  if(!saved.meta.changes)return waiting;
 }
 return {mode:'connect',destination,callerId:normalized,assignmentId:row.id,direction:returning?'to_caller':'to_client'};
}
export async function replacementTasks(d:Db){
 const config=await replacementConfig(d);if(!config.enabled)return [];
 const count=await d.prepare('SELECT COUNT(*) n FROM replacement_numbers n WHERE NOT EXISTS(SELECT 1 FROM replacement_assignments a WHERE a.number=n.number AND a.released_at IS NULL)').first();
 const health=await replacementHealth(d),tasks=[];const base={kind:'task' as const,clientId:'',at:health?.at||new Date().toISOString()};
 if(count.n<config.threshold)tasks.push({...base,id:'replacement:low',title:'Мало свободных подменных номеров',text:`Свободно ${count.n}, порог ${config.threshold}. Добавьте номера в «Замена телефона».`});
 if(!health?.at||Date.now()-Date.parse(health.at)>180000)tasks.push({...base,id:'replacement:offline',title:'Сбой сервиса замены телефона',text:'Выгрузка с подменой остановлена. Проверьте новую АТС.'});
 const failure=await d.prepare("SELECT data FROM settings WHERE id='phone-replacement-error'").first();if(failure)tasks.push({...base,id:'replacement:error',title:'Ошибка замены телефона',...JSON.parse(failure.data)});
 return tasks;
}

export async function confirmReplacementCourier(d:Db,actor:{id:string;name:string;role:string},callId:string){
 if(!['admin','redemption'].includes(actor.role))throw Error('Недостаточно прав');
 await initReplacement(d);
 const call=await d.prepare("SELECT c.*,a.released_at FROM replacement_calls c JOIN replacement_assignments a ON a.id=c.assignment_id WHERE c.id=?").bind(callId).first();
 if(!call||!normalizeOutgoingNumber(call.caller_number)||call.released_at||call.direction!=='to_client'||!call.recording||!call.answered_at)throw Error('Нужна запись входящего разговора по действующему закреплению');
 if(await stopBlocked(d,normalizePhone(call.caller_number).slice(1)))throw Error('Номер в ЧС подмены');
 const saved=await d.prepare(`INSERT INTO replacement_couriers(assignment_id,call_id,phone,actor_id,actor_name,at) SELECT id,?,?,?,?,? FROM replacement_assignments WHERE id=? AND released_at IS NULL ON CONFLICT(assignment_id) DO UPDATE SET call_id=excluded.call_id,phone=excluded.phone,actor_id=excluded.actor_id,actor_name=excluded.actor_name,at=excluded.at`).bind(call.id,normalizePhone(call.caller_number).replace('+',''),actor.id,actor.name,new Date().toISOString(),call.assignment_id).run();
 if(!saved.meta.changes)throw Error('Номер уже освобождён');
}
