import {clientAssignment,clientSheet,type Client,type Employee,type Event,type Order} from './crm.ts';
import type {ActivityDb} from './activity-store.ts';
import {orderKey,ledgerKey,type PremiumLedger} from './premium-ledger.ts';
import {premiumPeriods} from './premium-periods.ts';
import {legacyPremiumPaid} from './legacy-premium-paid.ts';
import {defaultPremiumAdjustment} from './premium-calculation.ts';

type Credits=Record<string,number>; // kopecks by employee
type PreviousTransfer={credits:Credits};
const cents=(volume:number,rate:number)=>Math.round(volume*rate);
export async function transferOrderOperator(d:ActivityDb,actor:Employee,staff:Employee[],o:Order,c:Client,targetId:string,version:number,event:Event){
 if(actor.role!=='admin')throw Error('Только администратор может сменить оператора');
 const target=staff.find(e=>e.id===targetId&&e.role==='operator'&&!e.dismissedAt);
 if(!target||target.id===o.manager)throw Error('Выберите другого действующего оператора');
 const key=orderKey(o),memoKey='operator-transfer:'+o.id;
 const read=(key:string)=>d.prepare('SELECT data FROM settings WHERE id=?').bind(key).first();
 const [saved,memo,historical]=await Promise.all([read(ledgerKey),read(memoKey),d.prepare("SELECT 1 AS found FROM settings,json_each(data,'$.orders') h WHERE settings.id='premium-paid-history' AND json_extract(h.value,'$.externalId')=? LIMIT 1").bind(key).first()]);
 const ledger:PremiumLedger|null=saved?JSON.parse(saved.data):null;
 const period=Object.values(ledger?.periods||{}).find(p=>p.orders?.some(r=>r.externalId===key));
 const member=period?.orders?.find(r=>r.externalId===key);
 const mutation=crypto.randomUUID(),guard="EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)";
 const extra=[];
 if(member&&period&&ledger){
  if(member.amountUnknown||!Number.isFinite(member.amount)||!member.employeeId)throw Error('В ведомости нет суммы или получателя премии для корректировки');
  const prior:Credits=memo?(JSON.parse(memo.data) as PreviousTransfer).credits:{};
  if(!memo){
   const op=period.rows?.find(r=>r.employeeId===member.employeeId&&r.role==='operator');
   if(!op)throw Error('В ведомости нет ставки прежнего оператора');
   prior[member.employeeId]=cents(member.amount,op.rate);
   for(const row of period.rows||[]){
    const link=row.terms?.links.find(l=>l.operatorId===member.employeeId);
    if(link&&link.rate){if(!row.employeeId)throw Error('В ведомости не сопоставлен руководитель');prior[row.employeeId]=cents(member.amount,link.rate);}
   }
  }
  const credits:Credits={[target.id]:cents(member.amount,target.bonus)};
  for(const head of staff.filter(e=>e.role==='department_head'&&!e.dismissedAt)){
   const link=head.leaderPremium?.links.find(l=>l.operatorId===target.id);
   if(link)credits[head.id]=cents(member.amount,link.rate);
  }
  const active=ledger.periods[ledger.activePeriod];
  const dest=active?.status==='open'&&!active.rows?ledger.activePeriod:premiumPeriods.find(p=>p.id>ledger.activePeriod&&!ledger.periods[p.id])?.id;
  if(!dest)throw Error('Не найден следующий открытый расчётный период');
  const entries:{employeeId:string;kopecks:number}[]=[];
  for(const id of new Set([...Object.keys(prior),...Object.keys(credits)])){
   const delta=(credits[id]||0)-(prior[id]||0);if(!delta)continue;
   const e=staff.find(e=>e.id===id);
   if(!e)throw Error('Получатель корректировки отсутствует в CRM');
   const field=delta<0?'debt':'extra',amount=Math.abs(delta)/100,revision=crypto.randomUUID();
   const initial={...defaultPremiumAdjustment(e),[field]:amount,revision};
   extra.push(d.prepare(`INSERT INTO settings(id,data) SELECT ?,? WHERE ${guard} ON CONFLICT(id) DO UPDATE SET data=json_set(settings.data,'$.${field}',round(coalesce(json_extract(settings.data,'$.${field}'),0)+?,2),'$.revision',?)`).bind('premium-draft:'+dest+':'+id,JSON.stringify(initial),o.id,mutation,amount,revision));
   entries.push({employeeId:id,kopecks:delta});
  }
  extra.push(d.prepare(`INSERT INTO settings(id,data) SELECT ?,? WHERE ${guard}`).bind('operator-transfer-adjustment:'+event.id,JSON.stringify({orderId:o.id,period:dest,at:event.at,actor:actor.id,entries}),o.id,mutation));
  extra.push(d.prepare(`INSERT INTO settings(id,data) SELECT ?,? WHERE ${guard} ON CONFLICT(id) DO UPDATE SET data=excluded.data`).bind(memoKey,JSON.stringify({credits}),o.id,mutation));
 }else if(legacyPremiumPaid(o)||historical&&!o.importedPayment||memo){
  throw Error('Для этого заказа нет подробной ведомости. Чтобы перенести выплаченную премию, нужны сумма и получатели исходного начисления.');
 }
 const ownerPatch=clientAssignment(c,target.id,event.at);
 if(c.owner!==target.id){
  // Count this order for retention and keep the standard manual assignment window on old closed orders.
  ownerPatch.assignmentStartedAt=o.createdAt;
  ownerPatch.retentionExtensionUntil=ownerPatch.trialUntil;
  if(['ПВ','ЧС'].includes(clientSheet(c)))ownerPatch.sheet=clientSheet(c);
  ownerPatch.orderRequest=undefined;
 }
 const patch=JSON.stringify(ownerPatch,(_,value)=>value===undefined?null:value);
 const result=await d.batch([
  d.prepare(`UPDATE orders SET data=json_set(data,'$.manager',?,'$.premiumManager',?,'$._mutation',?,'$.updatedAt',?),version=version+1
   WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM clients WHERE id=? AND version=?)
   AND coalesce((SELECT data FROM settings WHERE id=?),'')=?
   AND (SELECT json_group_array(json_array(id,version)) FROM (SELECT id,version FROM employees ORDER BY id))=?
   AND EXISTS(SELECT 1 FROM settings,json_each(data,'$.orders') h WHERE settings.id='premium-paid-history' AND json_extract(h.value,'$.externalId')=?)=?`).bind(target.id,target.id,mutation,event.at,o.id,version,c.id,c.version,ledgerKey,saved?.data||'',JSON.stringify([...staff].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(e=>[e.id,e.version])),key,historical?1:0),
  d.prepare(`UPDATE clients SET data=json_patch(data,json(?)),version=version+1 WHERE id=? AND ${guard}`).bind(patch,c.id,o.id,mutation),
  ...extra,
  d.prepare(`INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE ${guard}`).bind(event.id,c.id,o.id,event.at,JSON.stringify(event),o.id,mutation)
 ]);
 if(!result[0].meta.changes)throw Error('Заказ, клиент или условия расчёта изменились. Обновите карточку.');
}
