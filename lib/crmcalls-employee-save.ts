import {z} from 'zod';
import type {ActivityDb as Db} from './activity-store.ts';
import {readCRMCalls} from './crmcalls-store.ts';
import {crmcallsApi} from './crmcalls.ts';
import {incomingConfigSchema,initCRMCallsIncoming} from './crmcalls-incoming.ts';

// Prepared before the employee batch; its exact config snapshot guards both writes.
export async function prepareCRMCallsEmployeeSave(d:Db, input:unknown, employeeId:string, role:string, enabled:boolean){
 if(input===undefined)return null;
 const p=z.object({name:z.string().trim().max(300),revision:z.string().max(100)}).strict().parse(input);
 if(role!=='operator')throw Error('Связь CRMCalls доступна только оператору');
 const row=await d.prepare("SELECT data FROM settings WHERE id='crmcalls-incoming-config'").first();
 const old=row?JSON.parse(row.data):null;
 if(!old||old.revision!==p.revision)throw Error('Настройки CRMCalls изменились. Откройте карточку заново.');
 const connection=await readCRMCalls(d);
 if(!connection?.apiKey)throw Error('Сначала настройте подключение CRMCalls');
 const users=z.array(z.object({id:z.string(),name:z.string(),status:z.string()})).parse((await crmcallsApi(connection.apiKey)('/users')).data);
 const links=old.operators.filter((link:{employeeId:string})=>link.employeeId===employeeId);
 if(links.length>1)throw Error('У сотрудника несколько связей CRMCalls. Требуется проверка администратора.');
 const selected=links[0]?.userId||'';
 const matches=users.filter(u=>u.status==='active'&&u.name.trim()===p.name&&!old.operators.some((link:{userId:string;employeeId:string})=>link.userId===u.id&&link.employeeId!==employeeId));
 const userId=p.name?(matches.find(u=>u.id===selected)?.id||(matches.length===1?matches[0].id:'')):'';
 if(p.name&&!userId)throw Error('Выберите точное ФИО свободного активного сотрудника CRMCalls из подсказок.');
 if(userId===selected)return null;
 if(userId&&!enabled)throw Error('Для связи CRMCalls разрешите сотруднику вход в CRM');
 const parsed=incomingConfigSchema.parse({...old,operators:[...old.operators.filter((link:{employeeId:string})=>link.employeeId!==employeeId),...(userId?[{userId,employeeId}]:[])]});
 if(parsed.enabled&&!parsed.operators.length)throw Error('Сначала сопоставьте операторов');
 await initCRMCallsIncoming(d);
 return {before:row!.data,after:JSON.stringify({...old,...parsed,revision:crypto.randomUUID()}),userId};
}
