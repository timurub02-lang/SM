import type {ActivityDb as Db} from './activity-store.ts';
import {RELEASE_OPERATOR_ID} from './operator-release-access.ts';
// Immutable display history, not an operational client relation. Distribution is unchanged.
export async function initOperatorReleaseHistory(d:Db){
 const schema=await d.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('clients','orders','events','settings')").first();
 if(Number(schema?.n)!==4)return;
 await d.prepare('CREATE TABLE IF NOT EXISTS operator_release_history(id TEXT PRIMARY KEY,employee_id TEXT NOT NULL,released_client_id TEXT NOT NULL,name TEXT NOT NULL,at TEXT NOT NULL,reason TEXT NOT NULL)').run();
 await d.prepare('CREATE INDEX IF NOT EXISTS operator_release_history_time ON operator_release_history(employee_id,at)').run();
 await d.prepare(`CREATE TRIGGER IF NOT EXISTS operator_release_history_update AFTER UPDATE OF data ON clients
 WHEN json_extract(OLD.data,'$.owner')='${RELEASE_OPERATOR_ID}' AND COALESCE(json_extract(NEW.data,'$.owner'),'')<> '${RELEASE_OPERATOR_ID}'
 BEGIN INSERT OR IGNORE INTO operator_release_history VALUES('release:'||OLD.id||':'||OLD.version,'${RELEASE_OPERATOR_ID}',OLD.id,COALESCE(json_extract(OLD.data,'$.name'),''),strftime('%Y-%m-%dT%H:%M:%fZ','now'),
 CASE WHEN COALESCE(json_extract(NEW.data,'$.owner'),'')<>'' THEN 'Клиент передан другому оператору'
 WHEN json_extract(NEW.data,'$.sheet')='ЧС' THEN 'Клиент переведён в ЧС'
 WHEN EXISTS(SELECT 1 FROM orders WHERE client_id=OLD.id AND json_extract(data,'$.manager')='${RELEASE_OPERATOR_ID}' AND json_extract(data,'$.status')='returned' AND julianday(json_extract(data,'$.returnedAt'))>=julianday('now','-1 minute')) THEN 'Возврат заказа; других оснований для закрепления не осталось'
 WHEN EXISTS(SELECT 1 FROM orders WHERE client_id=OLD.id AND json_extract(data,'$.manager')='${RELEASE_OPERATOR_ID}' AND json_extract(data,'$.status')='refused' AND julianday(json_extract(data,'$.cancelledAt'))>=julianday('now','-1 minute')) THEN 'Заказ отменён; других оснований для закрепления не осталось'
 WHEN json_extract(NEW.data,'$.releasedAt')<>COALESCE(json_extract(OLD.data,'$.releasedAt'),'') THEN COALESCE((SELECT json_extract(data,'$.releaseReason') FROM events WHERE client_id=OLD.id AND json_extract(data,'$.releasedFromOwner')='${RELEASE_OPERATOR_ID}' AND julianday(at)>=julianday('now','-1 minute') ORDER BY at DESC LIMIT 1),'Закончились основания закрепления: действующий срок или заказ')
 ELSE 'Закрепление снято при изменении карточки клиента' END); END`).run();
 const done=await d.prepare("SELECT id FROM settings WHERE id='operator-release-history-v1'").first();
 if(!done){
 const reminders=await d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='reminders'").first();
 await d.batch([
  d.prepare(`INSERT OR IGNORE INTO operator_release_history SELECT 'previous:'||id||':'||json_extract(data,'$.releasedAt'),?,id,json_extract(data,'$.name'),json_extract(data,'$.releasedAt'),COALESCE((SELECT 'Возврат заказа '||o.id||'; других оснований для закрепления не осталось' FROM orders o WHERE o.client_id=clients.id AND json_extract(o.data,'$.status')='returned' AND ABS(julianday(json_extract(o.data,'$.returnedAt'))-julianday(json_extract(clients.data,'$.releasedAt')))<1.0/1440 LIMIT 1),'Закончились основания закрепления: действующий срок или заказ') FROM clients WHERE json_extract(data,'$.releasedFromOwner')=? AND julianday(json_extract(data,'$.releasedAt'))>julianday('now','-10 days')`).bind(RELEASE_OPERATOR_ID,RELEASE_OPERATOR_ID),
  ...(reminders?[d.prepare(`INSERT OR IGNORE INTO operator_release_history SELECT 'notice:'||r.id,r.employee_id,json_extract(r.data,'$.clientId'),COALESCE((SELECT json_extract(c.data,'$.name') FROM clients c WHERE c.id=json_extract(r.data,'$.clientId')),'Клиент'),r.at,json_extract(r.data,'$.text') FROM reminders r WHERE r.employee_id=? AND json_extract(r.data,'$.kind')='client-released' AND julianday(r.at)>julianday('now','-10 days') AND NOT EXISTS(SELECT 1 FROM operator_release_history h WHERE h.employee_id=r.employee_id AND h.released_client_id=json_extract(r.data,'$.clientId') AND ABS(julianday(h.at)-julianday(r.at))<1.0/1440)`).bind(RELEASE_OPERATOR_ID)]:[]),
  d.prepare("INSERT OR IGNORE INTO settings(id,data) VALUES('operator-release-history-v1','{}')")
 ]);
 }
}
export async function operatorReleaseHistory(d:Db,employeeId:string,now=Date.now()){
 return (await d.prepare('SELECT id,name,at,reason FROM operator_release_history WHERE employee_id=? AND at>? AND at<=? ORDER BY at DESC,id').bind(employeeId,new Date(now-10*86400000).toISOString(),new Date(now).toISOString()).all()).results;
}
