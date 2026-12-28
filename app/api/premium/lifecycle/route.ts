import {money,team} from '@/lib/finance-journal';
import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {readPremiumState,savePremiumLedger} from '@/lib/premium-store';
import {canRequestMnvSignature,financeReader} from '@/lib/mnv-finance';
import {type PremiumLedger,ledgerRows,freezePeriod,signPeriod,payPeriod,reopenPeriod} from '@/lib/premium-ledger';
import {z} from 'zod';
export const dynamic='force-dynamic';
export const POST=authenticated(async(req:Request)=>{
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 try{
  const body=z.object({period:z.string(),revision:z.string(),action:z.enum(['freeze','sign','pay','reopen']),department:z.string().min(1).optional()}).parse(await req.json());
  const s=await readPremiumState(body.period),actor=s.employees.find(e=>e.id===new URL(req.url).searchParams.get('actorId'));
  if(!actor)return Response.json({error:'Недостаточно прав'},{status:403});
  const allowed=body.action==='sign'?actor.role==='department_head'||canRequestMnvSignature(actor,body.action,body.department)
   :actor.role==='admin'||(body.action==='reopen'&&actor.role==='department_head'&&body.department&&body.department===actor.department);
  const head=body.action==='sign'?financeReader(actor,s.employees):actor;
  if(!allowed||!head)return Response.json({error:'Недостаточно прав'},{status:403});
  if(body.action==='reopen'&&actor.role!=='admin'&&actor.department==='5'&&actor.login!=='A_Emil')return Response.json({error:'Подпись отдела А снимает Эмиль'},{status:403});
  if(!s.ledger)throw Error('Сначала загрузите и сверьте исходную ведомость');
  if(s.ledger.revision!==body.revision)return Response.json({error:'Ведомость изменилась. Обновите расчёт.'},{status:409});
  if(body.action==='freeze')throw Error('Отдельная фиксация не нужна. Сначала руководители подписывают расчёт, затем администратор закрывает период.');
  const at=new Date().toISOString();
  let prepared=s.ledger;
  if(body.action==='sign'){
   const p=s.ledger.periods[body.period];
   if(p?.status==='open')prepared=freezePeriod(s.ledger,body.period,s.orders,s.employees,s.adjustments,actor.id,at,s.paidHistory);
   else if(p?.status==='frozen'&&!p.signatures[head.id]){
    const rows=ledgerRows(s.ledger,body.period,s.orders,s.employees,s.adjustments);
    prepared={...s.ledger,periods:{...s.ledger.periods,[body.period]:{...p,rows}}};
   }
  }
  const next:PremiumLedger=body.action==='reopen'?reopenPeriod(s.ledger,body.period,actor.id,at,body.department):body.action==='sign'?signPeriod(prepared,body.period,actor,at,head):payPeriod(s.ledger,body.period,actor.id,at);
  if(next!==s.ledger){
   const department=body.action==='sign'?head.department:body.action==='reopen'?body.department:undefined;
   const rows=(next.periods[body.period].rows||[]).filter(r=>!department||r.department===department);
   await savePremiumLedger(s,next,body.period,actor,{
    area:'premium',period:body.period,department,target:department?'Отдел '+team(department):'Все отделы',
    action:body.action==='sign'?'Ведомость подписана':body.action==='reopen'?'Возврат на исправление':'Период закрыт',
    changes:body.action==='reopen'?[]:[{label:'К выплате',after:money(rows.reduce((n,r)=>n+Math.round((r.payout??0)*100),0)/100)}]
   });
  }
  return Response.json({ok:true});
 }catch(e){return Response.json({error:e instanceof z.ZodError?'Некорректное действие':e instanceof Error?e.message:'Ошибка ведомости'},{status:400});}
});
