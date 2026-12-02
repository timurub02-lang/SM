import type {ActivityDb as Db} from './activity-store.ts';
import {z} from 'zod';
import {acceptSkOrder} from './sk-order-import.ts';
import {initClientReminders} from './client-reminders.ts';
import {cmResults} from './cmcalls-results.ts';
export async function initCMWork(d:Db){
 await d.prepare("CREATE TABLE IF NOT EXISTS cmcalls_work(call_id TEXT PRIMARY KEY,employee_id TEXT NOT NULL,client_id TEXT NOT NULL,result TEXT NOT NULL DEFAULT '',order_id TEXT NOT NULL DEFAULT '',manual INTEGER NOT NULL DEFAULT 0,finished_at INTEGER,due TEXT NOT NULL DEFAULT '',order_lock TEXT NOT NULL DEFAULT '',order_locked_at INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL)").run();
 await d.prepare('CREATE INDEX IF NOT EXISTS cmcalls_work_pending ON cmcalls_work(employee_id,finished_at)').run();
}
export async function cmPendingWork(d:Db,id:string){await initCMWork(d);return d.prepare('SELECT * FROM cmcalls_work WHERE employee_id=? AND finished_at IS NULL ORDER BY created_at LIMIT 1').bind(id).first();}
export async function cmOwnWork(d:Db,id:string,callId:string){await initCMWork(d);const w=await d.prepare('SELECT * FROM cmcalls_work WHERE employee_id=? AND call_id=?').bind(id,callId).first();if(!w)throw Error('Карточка звонка недоступна');return w;}
export async function cmSaveResult(d:Db,id:string,callId:string,input:unknown,now=Date.now()){
 const p=z.object({result:z.enum(['callback','robot','no_answer','refusal','other','aggressive']),due:z.string().default('')}).parse(input);
 const w=await cmOwnWork(d,id,callId);if(w.result){if(w.result===p.result)return w;throw Error('Результат уже сохранён');}
 if(w.finished_at)throw Error('Обработка уже завершена');
 if(p.result==='callback'&&(!Number.isFinite(Date.parse(p.due))||Date.parse(p.due)<=now))throw Error('Выберите будущее время перезвона');
 await initClientReminders(d);
 const person=await d.prepare('SELECT data FROM employees WHERE id=?').bind(id).first();
 const at=new Date(now).toISOString(),event={id:'CM-RESULT-'+callId,clientId:w.client_id,orderId:'',at,actorId:id,actor:person?JSON.parse(person.data).name:'Оператор CMCalls',text:'CMCalls · '+cmResults[p.result]+(p.result==='callback'?' · '+p.due:'')};
 await d.batch([
 d.prepare("UPDATE cmcalls_work SET result=?,due=? WHERE call_id=? AND employee_id=? AND result='' AND finished_at IS NULL").bind(p.result,p.result==='callback'?p.due:'',callId,id),
 d.prepare("INSERT OR IGNORE INTO events(id,client_id,order_id,at,data) SELECT ?,?,'',?,? WHERE EXISTS(SELECT 1 FROM cmcalls_work WHERE call_id=? AND result=?)").bind(event.id,w.client_id,at,JSON.stringify(event),callId,p.result),
 ...(p.result==='callback'?[d.prepare("INSERT OR IGNORE INTO client_reminders(id,employee_id,client_id,due,text,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM cmcalls_work WHERE call_id=? AND result='callback')").bind(callId,id,w.client_id,p.due,'Перезвон CMCalls',at,callId)]:[])
 ]);
 const saved=await cmOwnWork(d,id,callId);if(saved.result!==p.result)throw Error('Результат уже изменился');return saved;
}
export async function cmNewOrder(d:Db,id:string,callId:string){
 const w=await cmOwnWork(d,id,callId);if(w.result&&w.result!=='order'&&w.result!=='permission'&&w.result!=='creating')throw Error('Результат уже сохранён');
 if(w.order_id)return {state:'imported',orderId:w.order_id};
 if(w.finished_at)throw Error('Обработка завершена');
 const row=await d.prepare('SELECT data FROM clients WHERE id=?').bind(w.client_id).first();if(!row)throw Error('Клиент не найден');const c=JSON.parse(row.data);
 const lockId=crypto.randomUUID();
 const lock=await d.prepare("UPDATE cmcalls_work SET manual=1,result='creating',order_lock=?,order_locked_at=? WHERE call_id=? AND employee_id=? AND result IN ('','creating','permission') AND finished_at IS NULL AND (order_lock='' OR order_locked_at<?)").bind(lockId,Date.now(),callId,id,Date.now()-30000).run();if(!lock.meta.changes)throw Error('Заказ уже создаётся. Если связь оборвалась, повторите через 30 секунд');
 let result;try{result=await acceptSkOrder(d,{source:'CMCalls',employeeId:id,clientId:w.client_id,callId:'cm:'+callId,leadId:'',projectId:'CMCalls',dispatchVerified:true,email:'',name:c.name,phone:c.phone,address:c.address||'',city:c.city||'',comment:''});}catch(e){await d.prepare("UPDATE cmcalls_work SET result='',order_lock='' WHERE call_id=? AND result='creating' AND order_lock=?").bind(callId,lockId).run();throw e;}
 if(['imported','pending','rejected'].includes(result.state))await d.prepare("UPDATE cmcalls_work SET result=?,order_id=?,order_lock='' WHERE call_id=? AND employee_id=? AND order_lock=? AND result IN ('creating','order','permission')").bind(result.state==='imported'?'order':result.state==='rejected'?'rejected':'permission',result.orderId||'',callId,id,lockId).run();
 return result;
}
// Finishing a telephone attempt never discards its operator result. Ready is granted only with a live registered lease.
export async function cmFinishWork(d:Db,id:string,manual:boolean,now=Date.now()){
 const w=await cmPendingWork(d,id);if(!w)return;
 if(!w.result||w.result==='creating')throw Error('Сначала сохраните результат звонка');
 if(!manual&&w.manual)return;
 if(await d.prepare('SELECT id FROM cmcalls_attempts WHERE employee_id=? AND closed_at IS NULL').bind(id).first())throw Error('Сначала завершите разговор');
 await d.prepare('UPDATE cmcalls_work SET finished_at=? WHERE call_id=? AND result<>\'\' AND finished_at IS NULL').bind(now,w.call_id).run();
}

export async function cmCallbacks(d:Db,id:string){
 await initCMWork(d);await initClientReminders(d);
 return (await d.prepare("SELECT w.*,r.due,c.data client FROM cmcalls_work w JOIN client_reminders r ON r.id=w.call_id JOIN clients c ON c.id=w.client_id WHERE w.employee_id=? AND r.employee_id=? AND r.completed_at IS NULL AND w.result='callback' ORDER BY r.due").bind(id,id).all()).results.map((r:any)=>({...r,name:JSON.parse(r.client).name,client:undefined}));
}
export async function cmCloseCallback(d:Db,id:string,callId:string){
 await cmOwnWork(d,id,callId);await initClientReminders(d);
 await d.prepare("UPDATE client_reminders SET completed_at=?,resolution='done' WHERE id=? AND employee_id=? AND completed_at IS NULL").bind(new Date().toISOString(),callId,id).run();
}
