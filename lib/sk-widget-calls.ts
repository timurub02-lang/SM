import {cardCallHistoryLink} from './phone-store.ts';
import type {ActivityDb} from './activity-store.ts';
import type {Employee} from './crm.ts';
import {readFile} from 'node:fs/promises';
import {createHmac} from 'node:crypto';

export type WidgetTarget={mode:'client';clientId:string}|{mode:'order';orderId:string};
type CardEmployee=Pick<Employee,'id'|'role'|'impersonation'>;
type WidgetSettings={origin?:string;cardCalls?:boolean;cardUsers?:Record<string,unknown>};

export function skLoginScope(session:string,actor:string,config:{origin:string;skUserId:string},secret=process.env.CRM_PHONE_RESULT_KEY){
  if(!secret||secret.length<32||!config.skUserId||!/^[a-f0-9]{64}$/.test(session))return undefined;
  return createHmac('sha256',secret).update(JSON.stringify(['sk-card-login-v1',session,actor,config.origin,config.skUserId])).digest('base64');
}

export function skWidgetConfig(employee:CardEmployee,crmOrigin:string,config:WidgetSettings,activityUsers:Record<string,unknown>={}){
  if(config.cardCalls!==true||employee.impersonation||!['operator','department_head','admin','redemption','logistic','chief_logistic'].includes(employee.role))return null;
  try{
    const origin=new URL(config.origin||'');
    if(origin.protocol!=='https:'||origin.origin!==config.origin||[crmOrigin,'https://smcrm.ru','https://crm.smanalytics.ru'].includes(origin.origin))return null;
    const users={...config.cardUsers,...activityUsers};
    const id=Object.hasOwn(users,employee.id)?String(users[employee.id]):'';
    const unique=/^[1-9]\d{0,18}$/.test(id)&&Object.values(users).filter(value=>String(value)===id).length===1;
    return {origin:origin.origin,skUserId:unique?id:''};
  }catch{return null;}
}

export async function readSkWidgetConfig(employee:CardEmployee,crmOrigin:string,d:ActivityDb){
  try{
    const config=JSON.parse(await readFile(process.env.CRM_SK_WIDGET_CONFIG_PATH||'/etc/sm-crm-sk-widget.json','utf8'));
    if(config.cardCalls!==true)return null;
    const row=await d.prepare("SELECT data FROM settings WHERE id='activity-sk-map'").first() as {data:string}|null;
    return skWidgetConfig(employee,crmOrigin,config,row?JSON.parse(row.data):{});
  }catch{return null;}
}

const prefix='Скорозвон · ';
export async function reserveSkCall(d:ActivityDb,id:string,employee:Employee,target:WidgetTarget,clientId:string,historyRequestId?:string){
  // This trigger also prevents an existing PBX route from starting over an active widget call.
  await d.prepare(`CREATE TRIGGER IF NOT EXISTS sk_widget_one_active BEFORE INSERT ON phone_calls
    WHEN EXISTS(SELECT 1 FROM phone_calls c WHERE c.actor_id=NEW.actor_id AND c.ended_at IS NULL
      AND (NEW.detail LIKE 'Скорозвон · %' OR EXISTS(SELECT 1 FROM sk_widget_calls w WHERE w.call_id=c.id))
      AND c.status IN ('preparing','dialing','connected') AND julianday(c.started_at)>julianday('now','-32 minutes'))
    BEGIN SELECT RAISE(ABORT,'Завершите текущий звонок перед новым вызовом'); END`).run();
  const writes=[d.prepare(`INSERT INTO phone_calls(id,client_id,order_id,actor_id,actor_name,caller_number,started_at,status,detail)
    VALUES(?,?,?,?,?,'',?,'preparing',?)`).bind(id,clientId||null,target.mode==='order'?target.orderId:null,employee.id,employee.name,new Date().toISOString(),prefix+'подготовка'),
    d.prepare('INSERT INTO sk_widget_calls(call_id) VALUES(?)').bind(id)];
  if(historyRequestId)writes.push(...await cardCallHistoryLink(d,employee,id,clientId,historyRequestId));
  await d.batch(writes);
}

export type SkCallUpdate='connected'|'ended'|'answered-end'|'failed'|'unknown';
export async function updateSkCall(d:ActivityDb,id:string,employeeId:string,event:SkCallUpdate){
  const now=new Date().toISOString(),connected=event==='connected',answered=connected||event==='answered-end';
  const status=connected?'connected':answered?'completed':event==='failed'?'failed':'unknown';
  const description=connected?'соединение установлено':answered?'разговор завершён':event==='failed'?'набор отклонён':'итог соединения не подтверждён';
  return d.prepare(`UPDATE phone_calls SET status=?,detail=?,answered_at=CASE WHEN ? THEN COALESCE(answered_at,?) ELSE answered_at END,
    ended_at=CASE WHEN ? THEN NULL ELSE ? END WHERE id=? AND actor_id=? AND id IN (SELECT call_id FROM sk_widget_calls) AND ended_at IS NULL`)
    .bind(status,prefix+description,answered?1:0,now,connected?1:0,now,id,employeeId).run();
}
