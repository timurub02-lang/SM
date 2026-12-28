import {cashAuthor} from '@/lib/finance-journal';
import {isEmil} from '@/lib/partner-cash';
import {courierBalance} from '@/lib/courier';
import {authenticated} from '@/lib/api-auth';
import {personalAuth} from '@/lib/auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {expenseId,rewardsForCash,validReward,feeMessage} from '@/lib/courier-rewards';
import {cashInput,hasCash} from '@/lib/cash';
import {initCash} from '@/lib/cash-db';
import {type Employee,type Order} from '@/lib/crm';
import {z} from 'zod';
export const dynamic='force-dynamic';
async function employee(id:string){const row=await db().prepare(personalAuth()?'SELECT e.data,e.version,COALESCE(a.enabled,0) enabled FROM employees e LEFT JOIN auth_accounts a ON a.employee_id=e.id WHERE e.id=?':'SELECT data,version FROM employees WHERE id=?').bind(id).first<{data:string;version:number;enabled?:number}>();return row?{...JSON.parse(row.data),version:row.version,...(personalAuth()?{accessEnabled:row.enabled===1}:{})} as Employee:null;}
async function handle(req:Request){
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 try{
  const p:any=req.method==='GET'?null:await req.json();
  const actor=await employee(p?.actorId||new URL(req.url).searchParams.get('actorId')||'');
  if(!actor||!hasCash(actor.role)||actor.accessEnabled===false)return Response.json({error:'Касса недоступна'},{status:403});
  if(isEmil(actor)&&req.method!=='GET')return Response.json({error:'Касса партнёра пополняется только по реестрам СДЭК'},{status:403});
  if(actor.cashDisabled){if(req.method!=='GET')return Response.json({error:'Касса отключена'},{status:403});return Response.json({cashDisabled:true,balance:0,operations:[],recipients:[]},{headers:{'Cache-Control':'no-store'}});}
  await initCash();const d=db();
  const query=new URL(req.url).searchParams;
  if(query.has('employeeId')||query.get('scope')==='all'){
   if(actor.role!=='admin'||req.method!=='GET')return Response.json({error:'Просмотр касс сотрудников доступен только администратору'},{status:403});
   if(query.get('scope')==='all'){
    const rows=await d.prepare("SELECT e.id,json_extract(e.data,'$.name') AS name,json_extract(e.data,'$.login') AS login,json_extract(e.data,'$.role') AS role,COALESCE(json_extract(e.data,'$.cashDisabled'),0) AS cashDisabled,COALESCE(b.balance,0) AS balance,COALESCE((SELECT SUM(amount) FROM cash_operations WHERE recipient=e.id AND kind='transfer' AND accepted_at IS NULL),0) AS pending FROM employees e LEFT JOIN cash_balances b ON b.employee=e.id WHERE json_extract(e.data,'$.role') IN ('admin','department_head','chief_logistic','courier','purchasing') ORDER BY name,e.id").all<{id:string;role:string;[key:string]:unknown}>();
    const orders=(await d.prepare("SELECT data FROM orders WHERE json_extract(data,'$.courier.id') IS NOT NULL").all<{data:string}>()).results.map(r=>JSON.parse(r.data) as Order);
    const accounts=rows.results.map(a=>{if(a.cashDisabled)return {...a,balance:0,pending:0};if(a.role!=='courier')return a;const b=courierBalance(orders,a.id);return {...a,balance:Math.round(b.cash*100),pending:Math.round(b.pending*100),parcels:Math.round(b.parcels*100),accountable:Math.round(b.total*100)};});
    return Response.json({accounts},{headers:{'Cache-Control':'no-store'}});
   }
   const target=await employee(query.get('employeeId')||'');
   if(!target)return Response.json({error:'Сотрудник не найден'},{status:404});
   if(target.cashDisabled)return Response.json({cashDisabled:true,operations:[]},{headers:{'Cache-Control':'no-store'}});
   if(target.role==='courier'){
    const rows=await d.prepare("SELECT data FROM orders WHERE json_extract(data,'$.courier.id')=? ORDER BY json_extract(data,'$.updatedAt') DESC").bind(target.id).all<{data:string}>();
    return Response.json({operations:[],courierOrders:rows.results.map(r=>{const o=JSON.parse(r.data) as Order;return {id:o.id,delivery:o.delivery,status:o.status,courier:o.courier,redeemedAt:o.redeemedAt,returnedAt:o.returnedAt,warehouseReturnedAt:o.warehouseReturnedAt,paymentReceivedAt:o.paymentReceivedAt,reason:o.reason};})},{headers:{'Cache-Control':'no-store'}});
   }

   const rows=await d.prepare('SELECT * FROM cash_operations WHERE sender=? OR recipient=? ORDER BY created_at DESC,id DESC').bind(target.id,target.id).all();
   return Response.json({operations:rows.results},{headers:{'Cache-Control':'no-store'}});
  }

  if(p){
   if(p.action==='accept'){
    const id=z.string().uuid().parse(p.id);
    const row=await d.prepare("SELECT recipient,accepted_at FROM cash_operations WHERE id=? AND kind='transfer'").bind(id).first<{recipient:string;accepted_at:string|null}>();
    if(!row||row.recipient!==actor.id)throw Error('Перевод недоступен');
    await d.batch([d.prepare('UPDATE cash_operations SET accepted_at=? WHERE id=? AND recipient=? AND accepted_at IS NULL').bind(new Date().toISOString(),id,actor.id),...cashAuthor(d,id,true)]);
   }else if(p.action==='payCourier'){
    if(actor.role!=='chief_logistic')return Response.json({error:'Рассчитаться с курьером может главный логист'},{status:403});
    const {orderId,courierId,paidAt,fee}=z.object({orderId:z.string().min(1),courierId:z.string().min(1),paidAt:z.string(),confirmed:z.literal(true),fee:z.number().int().positive().refine(n=>validReward(n/100),feeMessage)}).parse(p);
    const now=new Date().toISOString(),date=new Date(now).toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
    // One expense ID per order. order_id is unique and reserved for the incoming receipt.
    const [result]=await d.batch([d.prepare(`INSERT INTO cash_operations(id,kind,sender,amount,purpose,date,created_at,accepted_at,actor,sender_name,recipient_name)
     SELECT ?,'spend',?,COALESCE(r.fee,?),'Вознаграждение курьера · '||r.order_id,?,?,?,?,?,r.courier_name
     FROM courier_rewards r JOIN orders o ON o.id=r.order_id
     WHERE r.order_id=? AND r.courier_id=? AND r.paid_at=? AND (r.fee IS NULL OR r.fee=?)
     AND json_extract(o.data,'$.delivery')='moscow_courier' AND json_extract(o.data,'$.status')='redeemed'
     AND json_extract(o.data,'$.redeemedAt')=r.paid_at AND json_extract(o.data,'$.courier.id')=r.courier_id
     AND EXISTS(SELECT 1 FROM employees WHERE id=? AND version=?)
     ON CONFLICT(id) DO NOTHING`).bind(expenseId(orderId),actor.id,fee,date,now,now,actor.id,actor.name,orderId,courierId,paidAt,fee,actor.id,actor.version),...cashAuthor(d,expenseId(orderId))]);
    if(!result.meta.changes)throw Error('Выплата уже проведена или данные изменились. Обновите кассу.');
   }else if(p.action==='create'){
    const input=cashInput.parse(p.operation);const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
    if(input.date>today)throw Error('Дата операции не может быть в будущем');
    if(input.kind==='transfer'&&input.purpose!=='Перевод другому сотруднику')throw Error('Выберите назначение платежа');
    const recipient=input.kind==='transfer'?await employee(input.recipient||''):input.kind==='add'?actor:null;
    if(input.kind==='transfer'&&(!recipient||!hasCash(recipient.role)||recipient.id===actor.id||recipient.accessEnabled===false||recipient.cashDisabled||isEmil(recipient)))throw Error('Выберите другого сотрудника с кассой');
    const sender=input.kind==='add'?null:actor;const now=new Date().toISOString();
    const old=await d.prepare('SELECT * FROM cash_operations WHERE id=?').bind(input.id).first<any>();
    if(old){if(old.actor!==actor.id||old.kind!==input.kind||old.amount!==input.amount||old.purpose!==input.purpose||old.date!==input.date||old.recipient!==(recipient?.id||null))throw Error('Операция уже сохранена с другими данными');}
    else {
     const [inserted]=await d.batch([d.prepare("INSERT INTO cash_operations(id,kind,sender,recipient,amount,purpose,date,created_at,accepted_at,actor,sender_name,recipient_name) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM employees WHERE id=? AND version=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM employees WHERE id=? AND version=?))").bind(input.id,input.kind,sender?.id||null,recipient?.id||null,input.amount,input.purpose,input.date,now,input.kind==='transfer'?null:now,actor.id,sender?.name||'',recipient?.name||'',actor.id,actor.version,recipient?.id||null,recipient?.id||null,recipient?.version??null),...cashAuthor(d,input.id)]);
     if(!inserted.meta.changes)throw Error('Сотрудник изменён или удалён. Обновите кассу перед сохранением');
    }
   }else throw Error('Неизвестная операция');
  }
  const balance=await d.prepare('SELECT balance FROM cash_balances WHERE employee=?').bind(actor.id).first<{balance:number}>();
  // Only personal history omits explicitly classified non-cash adjustments.
  // The balance and the full employee ledger above retain every entry.
  const rows=await d.prepare(`SELECT o.* FROM cash_operations o
   WHERE (o.sender=? OR o.recipient=?)
   AND NOT EXISTS (
    SELECT 1 FROM settings s
    WHERE ?='admin' AND o.kind='add' AND o.sender IS NULL AND o.order_id IS NULL
     AND o.actor=o.recipient AND o.accepted_at IS NOT NULL
     AND s.id='cash-balance-adjustment:'||o.id AND json_extract(s.data,'$.employeeId')=o.recipient
   )
   ORDER BY o.created_at DESC,o.id DESC`).bind(actor.id,actor.id,actor.role).all();
  const staff=await d.prepare("SELECT id,data FROM employees WHERE json_extract(data,'$.role') IN ('admin','department_head','chief_logistic','purchasing')"+(personalAuth()?" AND EXISTS(SELECT 1 FROM auth_accounts a WHERE a.employee_id=employees.id AND a.enabled=1)":"")+" ORDER BY id").all<{id:string;data:string}>();
  const rewards=actor.role==='chief_logistic'?await rewardsForCash(d,actor.id):undefined;
  return Response.json({balance:balance?.balance||0,operations:rows.results,rewards,recipients:staff.results.map(r=>JSON.parse(r.data) as Employee).filter(e=>e.id!==actor.id&&e.accessEnabled!==false&&!e.cashDisabled&&!isEmil(e)).map(e=>({id:e.id,name:e.name,login:e.login}))},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({error:e instanceof z.ZodError?e.issues.map(i=>i.message).join('; '):e instanceof Error?e.message:'Не удалось сохранить операцию'},{status:400});}
}
export const GET=authenticated(handle);
export const POST=authenticated(handle);
