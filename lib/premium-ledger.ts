import {premiumRemittance,hasRemittanceConflict} from './cdek-remittance.ts';
import type {Employee,Order} from './crm.ts';
import {premiumCalculation,defaultPremiumAdjustment,defaultPremiumRounding,roundsPremium,roundPremium,type PremiumRounding,type PremiumAdjustment,type PremiumSaved} from './premium-calculation.ts';
import {premiumOrders} from './premium-orders.ts';
import {premiumPeriods} from './premium-periods.ts';
import {hasMnvFinanceAccess,isMnvFinanceHead} from './mnv-finance.ts';

export type PayrollRow={dismissedAt?:string;roundTo50?:boolean;id:string;employeeId?:string;login:string;name:string;department:string;role:'operator'|'department_head';rate:number;volume:number;commission:number;salary:number;input:PremiumAdjustment;result:number|null;payout:number|null;terms?:Employee['leaderPremium']};
export type PayrollOrder={id?:string;externalId:string;employeeId?:string;login:string;department:string;amount:number;amountUnknown?:boolean;historyOnly?:boolean};
export type PayrollPeriod={status:'open'|'frozen'|'paid';source?:{name:string;sha256:string;importedAt:string};rows?:PayrollRow[];orders?:PayrollOrder[];excludedOrders?:PayrollOrder[];financialOrders?:PayrollOrder[];frozenAt?:string;frozenBy?:string;paidAt?:string;paidBy?:string;signers?:{id:string;name:string;department:string}[];signatures:Record<string,{at:string;by:string;note?:string;delegateName?:string}>;knownReceipts?:string[];returns?:{at:string;by:string;rows:PayrollRow[];signatures:PayrollPeriod['signatures']}[]};
export type PremiumLedger={rounding?:PremiumRounding;revision:string;activePeriod:string;initialPeriod:string;periods:Record<string,PayrollPeriod>;historyReconciled?:boolean};
export const ledgerKey='premium-ledger';
export const orderKey=(o:Order)=>o.legacyLv?.orderId||o.id.replace(/^LV-/, '');
const admin={id:'premium-system',role:'admin'} as Employee;
export function payrollVisible(actor:Employee,row:Pick<PayrollRow,'employeeId'|'department'>){return actor.role==='admin'||actor.role==='department_head'&&!!actor.department&&row.department===actor.department||actor.role==='operator'&&row.employeeId===actor.id;}
export function rowFromCalculation(r:ReturnType<typeof premiumCalculation>['rows'][number]):PayrollRow{return {dismissedAt:r.employee.dismissedAt,roundTo50:r.roundTo50,id:r.employee.id,employeeId:r.employee.id,login:r.employee.login,name:r.employee.name,department:r.employee.department||'',role:r.employee.role as PayrollRow['role'],rate:r.employee.bonus,volume:r.volume,commission:r.commission,salary:r.salary,input:r.input,result:r.result,payout:r.payout,terms:r.employee.leaderPremium};}
export function recalculateRow(row:PayrollRow,input:PremiumAdjustment,rate:number,period:string,roundTo50=row.roundTo50??true):PayrollRow{
 const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
 const commission=row.role==='operator'?round(row.volume*rate/100):row.commission;
 const terms=row.terms,second=period.endsWith('-2'),missing=terms?.model==='udl_guarantee'&&second&&input.firstHalfBonus===null;
 const salary=terms?.model==='udl_guarantee'?(second?Math.max(terms.monthlyGuarantee,commission+(input.firstHalfBonus||0))-terms.firstPeriod:terms.firstPeriod):input.salary;
 const raw=round((terms?.model==='udl_guarantee'?salary:salary+commission)+input.vacation-input.official-input.debt-input.penalty+input.extra);
 const result=missing?null:roundPremium(raw,roundTo50);
 return {...row,roundTo50,rate,commission,salary,input,result,payout:result===null?null:Math.max(0,result)};
}
export function periodOrders(ledger:PremiumLedger,periodId:string,orders:Order[],employees:Employee[],includeExcluded=false):PayrollOrder[]{
 const rows=financialPeriodOrders(ledger,periodId,orders,employees,includeExcluded);
 if(includeExcluded||ledger.periods[periodId]?.status==='paid')return rows;
 const excluded=new Set(orders.filter(o=>o.premiumExclusion).map(orderKey));
 return rows.filter(o=>!excluded.has(o.externalId));
}
function financialPeriodOrders(ledger:PremiumLedger,periodId:string,orders:Order[],employees:Employee[],includeExcluded:boolean):PayrollOrder[]{
 const p=ledger.periods[periodId];if(!p)return [];
 if(includeExcluded&&p.financialOrders)return p.financialOrders;
 if(p.orders)return [...p.orders,...(includeExcluded||p.status!=='paid'?p.excludedOrders||[]:[])];
 const period=premiumPeriods.find(x=>x.id===periodId);if(!period)return [];
 const used=new Set(Object.entries(ledger.periods).filter(([id])=>id!==periodId).flatMap(([,v])=>[...(v.orders||[]),...(includeExcluded?v.excludedOrders||[]:[])].map(o=>o.externalId)));
 const prior=Object.entries(ledger.periods).filter(([id,v])=>id<periodId&&v.status==='paid').sort(([a],[b])=>b.localeCompare(a))[0]?.[1];
 const known=new Set(prior?.knownReceipts||[]);
 return premiumOrders(orders,admin,employees,true).filter(r=>!used.has(orderKey(r.order))&&r.date<=period.cutoff&&(r.date>=period.from||!!prior&&!known.has(orderKey(r.order))||!!r.order.premiumRestoredAt&&r.order.premiumRestoredAt.slice(0,10)>=period.from&&r.order.premiumRestoredAt.slice(0,10)<=period.cutoff)).map(r=>{
  const e=employees.find(e=>e.id===r.order.manager);
  return {id:r.order.id,externalId:orderKey(r.order),employeeId:r.order.manager,login:e?.login||'',department:e?.department||'',amount:premiumRemittance(r.order)?premiumRemittance(r.order)!.collectedCents/100:r.amount};
 });
}
export function payrollSigners(departments:string[],employees:Employee[]){
 return departments.flatMap(department=>employees.filter(e=>{
  if(e.department!==department||e.role!=='department_head')return false;
  if(department==='MNV_')return isMnvFinanceHead(e);
  return department==='5'?e.login==='A_Emil':!!e.leaderPremium;
 }).map(e=>({id:e.id,name:e.name,department})));
}
export function partnerSigner(ledger:PremiumLedger|null,employees:Employee[]){
 if(!ledger)return null;
 const emil=employees.find(e=>e.login==='A_Emil'&&e.role==='department_head'&&e.department==='5');if(!emil)return ledger;
 const next=structuredClone(ledger);
 for(const p of Object.values(next.periods))if(p.status!=='paid'&&p.signers?.some(s=>s.department==='5'&&s.id!==emil.id)){
  for(const signer of p.signers.filter(s=>s.department==='5'))delete p.signatures[signer.id];
  p.signers=p.signers.filter(s=>s.department!=='5').concat({id:emil.id,name:emil.name,department:'5'});
 }
 return next;
}
export function departmentSigned(p:PayrollPeriod,department:string){return !!p.signers?.some(s=>s.department===department&&p.signatures[s.id]);}
// Called only for a newly allocated staff ID. Open periods without a snapshot
// already read the live roster. Never rebuild a frozen period from live orders.
export function addNewPayrollOperator(ledger:PremiumLedger|null,employee:Employee):PremiumLedger|null{
 if(!ledger||employee.role!=='operator'||employee.dismissedAt||!employee.department)return null;
 const period=ledger.activePeriod,p=ledger.periods[period];
 if(!p?.rows||p.status==='paid'||departmentSigned(p,employee.department))return null;
 if(p.status==='frozen'&&!p.signers?.some(s=>s.department===employee.department))return null;
 if(p.rows.some(r=>r.employeeId===employee.id||r.id===employee.id||(!r.employeeId&&r.login===employee.login)))return null;
 const [initial]=premiumCalculation([],admin,[employee],period,{},ledger.rounding).rows;
 const updated={...p,rows:[...p.rows,rowFromCalculation(initial)]};
 return {...ledger,revision:crypto.randomUUID(),periods:{...ledger.periods,[period]:updated}};
}
// The guarantee uses the first period's earned commission, before the fixed
// advance, official pay and deductions. Never infer it from the net payout.
export function udlPeriodInput(ledger:PremiumLedger|null,period:string,employeeId:string|undefined,terms:PayrollRow['terms'],input:PremiumAdjustment):PremiumAdjustment{
 if(terms?.model!=='udl_guarantee'||!period.endsWith('-2'))return input;
 const first=ledger?.periods[period.slice(0,-1)+'1'];
 // Only a migrated opening period can predate the first available statement.
 if(!first&&ledger?.initialPeriod===period)return input;
 const matches=first?.status==='paid'&&employeeId
  ?first.rows?.filter(r=>r.role==='department_head'&&r.employeeId===employeeId):undefined;
 const earned=matches?.length===1?matches[0].commission:undefined;
 const firstHalfBonus=typeof earned==='number'&&Number.isFinite(earned)&&earned>=0?earned:null;
 return input.firstHalfBonus===firstHalfBonus?input:{...input,firstHalfBonus};
}
export function ledgerRows(ledger:PremiumLedger,period:string,orders:Order[],employees:Employee[],adjustments:Record<string,PremiumSaved>):PayrollRow[]{
 const p=ledger.periods[period];if(!p)return [];
 if(p.rows)return p.status!=='paid'?p.rows.map(r=>{
  if(departmentSigned(p,r.department))return r;
  const e=employees.find(e=>e.id===r.employeeId),saved=adjustments[r.employeeId||''];
  const roundTo50=roundsPremium(r.department,ledger.rounding);
  const input=udlPeriodInput(ledger,period,r.employeeId,r.terms,saved??r.input);
  const row=saved||input!==r.input||(r.roundTo50??true)!==roundTo50?recalculateRow(r,input,saved?e?.bonus??r.rate:r.rate,period,roundTo50):r;
  return {...row,input:{...row.input,sz:e?.sz??row.input.sz}};
 }):p.rows;
 const eligible=periodOrders(ledger,period,orders,employees),ids=new Set(eligible.map(o=>o.id));
 // Feed selected membership to the existing percentage calculation, including late receipts.
 const cutoff=premiumPeriods.find(p=>p.id===period)!.cutoff;
 const selected=orders.filter(o=>ids.has(o.id)).map(o=>({...o,cdekRemittances:o.cdekRemittances?.map(r=>({...r,paymentDate:cutoff,receivedAt:undefined})),paymentReceivedAt:o.paymentReceivedAt?cutoff+'T12:00:00Z':undefined}));
 const inputs:Record<string,PremiumAdjustment>={...adjustments};
 for(const e of employees){
  if(e.leaderPremium?.model!=='udl_guarantee')continue;
  inputs[e.id]=udlPeriodInput(ledger,period,e.id,e.leaderPremium,adjustments[e.id]??defaultPremiumAdjustment(e));
 }
 return premiumCalculation(selected,admin,employees,period,inputs,ledger.rounding??defaultPremiumRounding).rows.map(rowFromCalculation);
}
export function nextPremiumPreview(ledger:PremiumLedger|null,orders:Order[],employees:Employee[]){
 if(!ledger)return null;
 const active=ledger.periods[ledger.activePeriod],index=premiumPeriods.findIndex(p=>p.id===ledger.activePeriod);
 const next=index>=0?premiumPeriods[index+1]:undefined;if(!active||!next)return null;
 // Simulate rollover for membership only. No status, signature or payment is persisted.
 const preview:PremiumLedger={...ledger,periods:{...ledger.periods,[ledger.activePeriod]:{...active,status:'paid',orders:periodOrders(ledger,ledger.activePeriod,orders,employees),knownReceipts:active.knownReceipts??premiumOrders(orders,admin,employees).map(r=>orderKey(r.order))},[next.id]:ledger.periods[next.id]??{status:'open',signatures:{}}}};
 return {period:next.id,orderIds:new Set(periodOrders(preview,next.id,orders,employees).map(o=>o.id))};
}
export function premiumStagesByKey(ledger:PremiumLedger|null,orders:Order[],employees:Employee[],history:import('./premium-paid-history.ts').PaidHistory|null=null){
 const stages=new Map<string,{status:'accrued'|'paid';periodId:string;paidAt?:string}>();
 // Historical confirmations supply stages only; they never add payroll amounts or members.
 const historical=new Map((history?.orders||[]).map(o=>[o.externalId,o.period]));
 for(const o of orders){const periodId=historical.get(orderKey(o));if(periodId&&!o.importedPayment)stages.set(orderKey(o),{status:'paid',periodId});}
 if(ledger)for(const [id,p] of Object.entries(ledger.periods))if(p.status==='paid'||id===ledger.activePeriod)for(const o of periodOrders(ledger,id,orders,employees))stages.set(o.externalId,{status:p.status==='paid'?'paid':'accrued',periodId:id,...(p.paidAt?{paidAt:p.paidAt}:{})});
 return stages;
}
export function applyPremiumStages(ledger:PremiumLedger|null,orders:Order[],employees:Employee[],history:import('./premium-paid-history.ts').PaidHistory|null=null){
 const stages=premiumStagesByKey(ledger,orders,employees,history);
 return orders.map(o=>({...o,premiumStage:stages.get(orderKey(o))}));
}
export function freezePeriod(ledger:PremiumLedger,period:string,orders:Order[],employees:Employee[],adjustments:Record<string,PremiumSaved>,actor:string,at:string,history:import('./premium-paid-history.ts').PaidHistory|null=null){
 const p=ledger.periods[period];if(period!==ledger.activePeriod||p?.status!=='open')throw Error('Можно зафиксировать только открытый текущий период');
 const membership=periodOrders(ledger,period,orders,employees),rows=ledgerRows(ledger,period,orders,employees,adjustments);
 const verifiedHistory=!!history?.source&&!!history.sha256&&!!history.orders.length;
 if(!p.source&&!ledger.historyReconciled&&!verifiedHistory&&membership.some(r=>orders.some(o=>o.id===r.id&&o.legacyLv)))throw Error('Сначала сверьте ранее выплаченные заказы ЛВ');
 if(membership.some(r=>orders.some(o=>o.id===r.id&&hasRemittanceConflict(o))))throw Error('Есть заказы с несколькими перечислениями СДЭК. Требуется сверка.');
 if(rows.some(r=>r.result===null))throw Error('Не все суммы рассчитаны');
 if(new Set(membership.map(o=>o.externalId)).size!==membership.length)throw Error('Повтор заказа в ведомости');
 const paid=new Set(Object.values(ledger.periods).filter(v=>v.status==='paid').flatMap(v=>(v.orders||[]).map(o=>o.externalId)));
 const historicalPaid=new Set(history?.orders.map(o=>o.externalId)||[]);
 if(membership.some(o=>historicalPaid.has(o.externalId)&&!orders.find(r=>r.id===o.id)?.importedPayment))throw Error('Заказ уже оплачен в истории премий');
 if(membership.some(o=>paid.has(o.externalId)))throw Error('Заказ уже оплачен в другой ведомости');
 const departments=[...new Set(rows.map(r=>r.department))];
 const signers=payrollSigners(departments,employees);
 if(departments.some(d=>signers.filter(s=>s.department===d).length!==1))throw Error('Не определён единственный подписант отдела');
 if(!signers.length)throw Error('В ведомости нет получателей');
 const frozen:PayrollPeriod={...p,status:'frozen',rows,orders:membership,financialOrders:periodOrders(ledger,period,orders,employees,true),excludedOrders:periodOrders(ledger,period,orders,employees,true).filter(o=>!membership.some(m=>m.externalId===o.externalId)),signers,signatures:{},frozenAt:at,frozenBy:actor,knownReceipts:p.knownReceipts??premiumOrders(orders,admin,employees).map(r=>orderKey(r.order))};
 return {...ledger,revision:crypto.randomUUID(),periods:{...ledger.periods,[period]:frozen}};
}
export function payrollApproval(p:PayrollPeriod,required:NonNullable<PayrollPeriod['signers']>){
 const signers=required.map(s=>{
  const delegateName=p.signatures[s.id]?.delegateName;
  return delegateName?{...s,delegateName}:s;
 });
 const administrativeIds=Object.entries(p.signatures).filter(([id,s])=>s.by!==id&&!s.delegateName).map(([id])=>id);
 return {signers,signedIds:Object.keys(p.signatures),administrativeIds,allSigned:!!p.signers?.length&&p.signers.every(e=>!!p.signatures[e.id])};
}
export function signPeriod(ledger:PremiumLedger,period:string,actor:Employee,at:string,head:Employee=actor){
 const p=ledger.periods[period],delegated=actor.id!==head.id;
 const allowed=delegated?hasMnvFinanceAccess(actor)&&isMnvFinanceHead(head):actor.role==='department_head'&&!actor.dismissedAt;
 if(!allowed||period!==ledger.activePeriod||p?.status!=='frozen'||!p.signers?.some(s=>s.id===head.id&&s.department===head.department))throw Error('Подписание недоступно');
 if(p.signatures[head.id])return ledger;
 if(p.rows?.some(r=>r.department===head.department&&r.result===null))throw Error('Не все суммы отдела рассчитаны');
 // The head remains the department's sole approval key and cash owner. Record the actual author separately.
 const signature={at,by:actor.id,...(delegated?{delegateName:actor.name||actor.login}:{})};
 return {...ledger,revision:crypto.randomUUID(),periods:{...ledger.periods,[period]:{...p,signatures:{...p.signatures,[head.id]:signature}}}};
}
export function payPeriod(ledger:PremiumLedger,period:string,actor:string,at:string){
 const p=ledger.periods[period];if(period!==ledger.activePeriod||p?.status!=='frozen')throw Error('Сначала зафиксируйте текущий период');
 if(!p.signers?.length||p.signers.some(e=>!p.signatures[e.id]))throw Error('Не все руководители подписали расчёт');
 const next=premiumPeriods[premiumPeriods.findIndex(p=>p.id===period)+1];if(!next||ledger.periods[next.id])throw Error('Следующий период недоступен');
 return {...ledger,revision:crypto.randomUUID(),activePeriod:next.id,periods:{...ledger.periods,[period]:{...p,status:'paid' as const,paidAt:at,paidBy:actor},[next.id]:{status:'open' as const,signatures:{}}}};
}

export function reopenPeriod(ledger:PremiumLedger,period:string,actor:string,at:string,department?:string){
 const p=ledger.periods[period];if(period!==ledger.activePeriod||p?.status!=='frozen')throw Error('Вернуть можно только зафиксированный, ещё не выплаченный период');
 if(department&&!p.signers?.some(s=>s.department===department&&p.signatures[s.id]))throw Error('Отдел ещё не подписан');
 const signatures=department?Object.fromEntries(Object.entries(p.signatures).filter(([id])=>!p.signers?.some(s=>s.id===id&&s.department===department))):{};
 return {...ledger,revision:crypto.randomUUID(),periods:{...ledger.periods,[period]:{...p,status:'frozen' as const,signatures,returns:[...(p.returns||[]),{at,by:actor,rows:p.rows||[],signatures:p.signatures}]}}};
}
