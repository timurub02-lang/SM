import {incomingWorkRequestAllowed} from './incoming-work-gate';
import {incomingWorkMessage} from './incoming-work-policy';
import {createHmac} from 'node:crypto';
import {closedOrderCallBlocked,operatorCallBlocked,type Employee,type Order} from './crm';
import {db} from './db';
import {phoneScope,normalizeOutgoingNumber,incomingCallTarget} from './phone-store';
import {incomingForAction} from './incoming';
import {isTollFreeDestination} from './incoming-toll-free';
export async function clientPhones(actor:Employee,p:{mode:string;clientId?:string;orderId?:string;incomingId?:string}){
 if(!await incomingWorkRequestAllowed(db(),actor,new URL('http://crm/api/telephony'),'POST',p))throw Error(incomingWorkMessage);
 if(actor.impersonation)throw Error('В режиме входа под сотрудником звонки отключены');
 if(!['client','order','incoming'].includes(p.mode))throw Error('Выберите клиента, заказ или обращение');
 const incomingNumber=p.mode==='incoming'?await incomingCallTarget(db(),actor,p.incomingId!):null;
 if(p.mode!=='incoming'&&!await phoneScope(db(),actor,p))throw Error('Нет доступа к этому клиенту или заказу');
 const clientId=p.mode==='incoming'?(await db().prepare('SELECT client_id FROM incoming_calls WHERE id=?').bind(p.incomingId!).first<{client_id:string|null}>())?.client_id:p.mode==='client'?p.clientId:(await db().prepare('SELECT client_id FROM orders WHERE id=?').bind(p.orderId!).first<{client_id:string}>())?.client_id;
 if(!clientId){if(incomingNumber)return {clientId:'',phones:[{number:incomingNumber,key:createHmac('sha256',process.env.CRM_PHONE_RESULT_KEY||'').update(p.incomingId+':'+incomingNumber).digest('hex'),label:'С этого номера поступило входящее'}]};throw Error('Заказ не найден');}
 if(p.mode!=='incoming'&&actor.role==='operator'){
  const rows=(await db().prepare('SELECT data FROM orders WHERE client_id=?').bind(clientId).all()).results;
  if(rows.some(r=>operatorCallBlocked(actor,JSON.parse(String(r.data)) as Order)))throw Error('Заказ у логиста. Оператор может звонить только при недозвоне; при перезвоне дождитесь звонка логиста');
 }
 const row=await db().prepare('SELECT phone,data FROM clients WHERE id=?').bind(clientId).first<{phone:string;data:string}>();if(!row)throw Error('Клиент не найден');
 if(p.mode==='order'){
  const orderRow=await db().prepare('SELECT data FROM orders WHERE id=?').bind(p.orderId!).first<{data:string}>();
  if(!orderRow)throw Error('Заказ не найден');
  if(closedOrderCallBlocked(actor,JSON.parse(orderRow.data),JSON.parse(row.data)))throw Error('Клиент больше не закреплён за вами. Звонок из отменённого или выкупленного заказа недоступен');
 }
 const linked=JSON.parse(row.data).linkedPhones||[];
 const numbers=[...new Set([row.phone,...linked].map(normalizeOutgoingNumber).filter((number):number is string=>!!number))];
 const ordered=incomingNumber?[incomingNumber,...numbers.filter(n=>n!==incomingNumber)]:numbers;
 return {clientId,phones:ordered.map(number=>({number,key:createHmac('sha256',process.env.CRM_PHONE_RESULT_KEY||'').update(clientId+':'+number).digest('hex'),label:(normalizeOutgoingNumber(row.phone)===number?'Основной':'Дополнительный '+numbers.indexOf(number))+(number===incomingNumber?' · С этого номера поступило входящее':'')+(['operator','department_head'].includes(actor.role)?'':' · +'+number)}))};
}

// Both number selection and dispatch recheck the source, the card's access and the original caller.
export async function incoming800Phones(actor:Employee,target:Parameters<typeof clientPhones>[1],id:string){
 if(!id||id.length>100||target.mode==='incoming'&&target.incomingId!==id)throw Error('Проверьте входящее обращение');
 const row=await incomingForAction(db(),id,actor,[]);
 if(!row.toll_free&&!isTollFreeDestination(row.called_number))throw Error('Обращение не относится к линии 8-800');
 const result=await clientPhones(actor,target);
 if((row.client_id||'')!==result.clientId)throw Error('Обращение относится к другому клиенту');
 const caller=normalizeOutgoingNumber(row.phone);
 const phones=result.phones.filter(phone=>phone.number===caller).map(phone=>({...phone,label:'С этого номера поступило входящее'}));
 if(!phones.length)throw Error('Номер входящего обращения больше недоступен');
 return {...result,phones};
}
