import {processCRMCallsIncoming} from '@/lib/crmcalls-incoming';
import {canDecideSkOrders} from '@/lib/order-review-access';
import {skOrderReview} from '@/lib/sk-order-review';
import {journalAuthor} from '@/lib/journal-author';
import {z} from 'zod';
import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {operatorPendingSkOrders,initSkOrders,skStaff,skClient,transferSender,skMayDecide,acceptSkOrder,type SkOrderInput} from '@/lib/sk-order-import';
async function context(readOnly=false){const actor=(await getChatGPTUser())?.employee;if(!actor||(!canDecideSkOrders(actor)&&!(readOnly&&['operator','department_head'].includes(actor.role))))throw Error('Недостаточно прав');const d=db();await initSkOrders(d);return {actor,d,staff:await skStaff(d)};}
export const GET=authenticated(async()=>{
 try{const {actor,d,staff}=await context(true);if(!canDecideSkOrders(actor))return Response.json({rows:await operatorPendingSkOrders(d,staff,actor.id)});const rows=await d.prepare("SELECT * FROM sk_order_transfers WHERE state='pending' ORDER BY created_at DESC LIMIT 500").all();const visible=[];
 for(const row of rows.results as any[]){const input:SkOrderInput=JSON.parse(row.data),sender=transferSender(staff,input),client=await skClient(d,input.phone),owner=staff.find(e=>e.id===client?.owner),canDecide=skMayDecide(actor,sender,owner);
 if(actor.id!==sender?.id&&!canDecide)continue;
 const orders=client?(await d.prepare('SELECT data FROM orders WHERE client_id=?').bind(client.id).all()).results.map((r:any)=>JSON.parse(r.data)):[];
 const review=skOrderReview(input.projectId,sender,client,owner,orders,!!input.projectMembership,input.dispatchVerified);
 visible.push({id:row.id,source:input.source,clientId:client?.id||'',name:client?.name||input.name,phone:client?.phone||input.phone,at:row.created_at,...review,reason:review.reasons.join('; '),canDecide,sender:sender?.login||input.userName||input.email});}

 const health=actor.role==='admin'?await d.prepare("SELECT data FROM settings WHERE id='sk-order-health'").first<{data:string}>():null;
 return Response.json({rows:visible,health:health?JSON.parse(health.data):null});
 }catch{return Response.json({error:'Не удалось загрузить заявки СК'},{status:403});}
});
export const POST=authenticated(async req=>{
 try{const {actor,d,staff}=await context(),p=z.object({id:z.string().regex(/^(?:\d+|(?:cc|cm):[a-zA-Z0-9_-]{1,100})$/),action:z.enum(['approve','reject'])}).parse(await req.json());
 const row=await d.prepare("SELECT * FROM sk_order_transfers WHERE id=? AND state='pending'").bind(p.id).first<any>();if(!row)throw Error('Заявка уже обработана');
 const input:SkOrderInput=JSON.parse(row.data),sender=transferSender(staff,input),client=await skClient(d,input.phone),owner=staff.find(e=>e.id===client?.owner);
 if(!skMayDecide(actor,sender,owner))return Response.json({error:'Решение доступно только администратору'},{status:403});
 if(p.action==='approve'){const result=input.source==='CRMCalls'?await processCRMCallsIncoming(d,p.id.slice(3),undefined,actor):await acceptSkOrder(d,input,actor);if(!result)throw Error('Приём CRMCalls выключен или заявка уже обработана');if(result.state!=='imported')throw Error(('reason' in result&&result.reason)||'Проверьте сопоставление сотрудника');if(input.source==='CMCalls'&&'orderId' in result)await d.prepare("UPDATE cmcalls_work SET result='order',order_id=? WHERE call_id=? AND employee_id=?").bind(result.orderId,p.id.slice(3),input.employeeId).run();return Response.json(result);}
 const event={id:'SK-REJECT-'+p.id,clientId:client?.id||'',orderId:'',at:new Date().toISOString(),...journalAuthor(actor.name,actor.id),text:'Отклонена заявка из '+(input.source||'Скорозвона')+' · звонок '+p.id};
 const results=await d.batch([d.prepare("UPDATE sk_order_transfers SET state='rejected',decided_by=? WHERE id=? AND state='pending'").bind(actor.id,p.id),d.prepare("INSERT OR IGNORE INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sk_order_transfers WHERE id=? AND state='rejected' AND decided_by=?)").bind(event.id,event.clientId,'',event.at,JSON.stringify(event),p.id,actor.id),...(input.source==='CRMCalls'?[d.prepare("UPDATE crmcalls_incoming SET state='rejected',reason='Передача отклонена',attempted_at=? WHERE call_id=? AND state='permission' AND EXISTS(SELECT 1 FROM sk_order_transfers WHERE id=? AND state='rejected' AND decided_by=?)").bind(event.at,p.id.slice(3),p.id,actor.id)]:[])]);if(!results[0].meta.changes)throw Error('Заявка уже обработана');if(input.source==='CMCalls')await d.prepare("UPDATE cmcalls_work SET result='rejected' WHERE call_id=? AND result='permission'").bind(p.id.slice(3)).run();return Response.json({state:'rejected'});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Ошибка обработки заявки'},{status:400});}
});
