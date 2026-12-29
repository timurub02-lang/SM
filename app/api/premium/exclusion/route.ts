import {financeBatch,team} from '@/lib/finance-journal';
import {z} from 'zod';
import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {readPremiumState} from '@/lib/premium-store';
import {changePremiumExclusion} from '@/lib/premium-exclusion';
import {orderKey,periodOrders} from '@/lib/premium-ledger';
import {journalAuthor} from '@/lib/journal-author';
export const dynamic='force-dynamic';
export const POST=authenticated(async(req:Request)=>{
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 try{
  const b=z.object({id:z.string(),version:z.number().int(),exclude:z.boolean(),reason:z.string().trim().min(1).max(3000),period:z.string().min(1).optional()}).parse(await req.json());
  const d=db(),stored=await d.prepare("SELECT data FROM settings WHERE id='premium-ledger'").first<{data:string}>();
  if(!stored)throw Error('Ведомость ещё не создана');
  const s=await readPremiumState(JSON.parse(stored.data).activePeriod),actor=s.employees.find(e=>e.id===new URL(req.url).searchParams.get('actorId'));
  if(actor?.role!=='admin')return Response.json({error:'Действие доступно только администратору'},{status:403});
  const order=s.orders.find(o=>o.id===b.id);if(!order||order.version!==b.version)return Response.json({error:'Заказ изменился. Обновите карточку'},{status:409});
  // The orders table acts only on a current accrual. The order card also supports
  // excluding before accrual and restoring an exclusion without a period.
  if(b.period&&(!b.exclude||!s.ledger||s.ledger.activePeriod!==b.period||s.ledger.periods[b.period]?.status==='paid'||
   !periodOrders(s.ledger,b.period,s.orders,s.employees).some(r=>r.externalId===orderKey(order)))){
   return Response.json({error:'Заказ уже не входит в текущий расчёт. Обновите список заказов.'},{status:409});
  }
  const at=new Date().toISOString(),next=changePremiumExclusion(s.ledger!,order,actor,b.exclude,b.reason,at,s.paidHistory),serialized=JSON.stringify(next.ledger);
  const event={id:crypto.randomUUID(),clientId:order.clientId,orderId:order.id,at,...journalAuthor(actor.name,actor.id),text:(b.exclude?'Заказ исключён из премии ОП и связанных РК':'Заказ возвращён в расчёт премии ОП и связанных РК')+' · Причина: '+b.reason};
  const gate="EXISTS(SELECT 1 FROM settings WHERE id='premium-ledger' AND data=?)";
  const [result]=await financeBatch(d,[
   d.prepare("UPDATE settings SET data=? WHERE id='premium-ledger' AND data=? AND COALESCE((SELECT data FROM settings WHERE id='premium-paid-history'),'')=? AND (SELECT json_group_array(json_array(id,version)) FROM (SELECT id,version FROM orders ORDER BY id))=? AND (SELECT json_group_array(json_array(id,version)) FROM (SELECT id,version FROM employees ORDER BY id))=? AND (SELECT json_group_array(json_array(id,data)) FROM (SELECT id,data FROM settings WHERE id LIKE ? ORDER BY id))=?").bind(serialized,s.raw,s.historyRaw,s.orderVersions,s.staffVersions,'premium-draft:'+s.ledger!.activePeriod+':%',s.draftVersions),
   d.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=? AND '+gate).bind(JSON.stringify(next.order),order.id,serialized),
   d.prepare('INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE '+gate).bind(event.id,event.clientId,event.orderId,at,JSON.stringify(event),serialized)
  ],actor,[{area:'premium',target:order.id,period:s.ledger!.activePeriod,department:next.affected.map(team).join(', '),
   action:b.exclude?'Заказ исключён из премии ОП и РК':'Заказ возвращён в премию ОП и РК',note:b.reason}]);
  if(!result.meta.changes)return Response.json({error:'Данные изменились. Обновите карточку и повторите действие'},{status:409});
  return Response.json({ok:true,affected:next.affected});
 }catch(e){return Response.json({error:e instanceof z.ZodError?'Укажите причину':e instanceof Error?e.message:'Ошибка изменения премии'},{status:400});}
});
