import {financeBatch,adjustmentDiff,diff,percent,person,rateDiff} from '@/lib/finance-journal';
import {hasMnvFinanceAccess,financeReader,canEditMnvHeadPay} from '@/lib/mnv-finance';
import {editMnvLeaderRates,leaderRatesSchema} from '@/lib/leader-premium-edit';
import {financeOrderRows} from '@/lib/finance-order-rows';
import {readWorkspaceState} from '@/lib/crm-workspace-read';
import {payrollApproval,payrollSigners} from '@/lib/premium-ledger';
import {readPreparedFinancialPeriod} from '@/lib/crm-financial-projection';
import {readPremiumState} from '@/lib/premium-store';
import {rowFromCalculation,departmentSigned,udlPeriodInput,ledgerRows,periodOrders,payrollVisible,ledgerKey,type PremiumLedger} from '@/lib/premium-ledger';
import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {type Employee} from '@/lib/crm';
import {premiumPeriods} from '@/lib/premium-periods';
import {premiumCalculation,premiumStaff,premiumAdjustmentSchema,defaultPremiumRounding,defaultPremiumAdjustment} from '@/lib/premium-calculation';
import {z} from 'zod';
export const dynamic='force-dynamic';
async function handle(req:Request){
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 try{
  const q=new URL(req.url).searchParams,d=db();
  const employees=(await d.prepare('SELECT data,version FROM employees').all<{data:string;version:number}>()).results.map(r=>({...JSON.parse(r.data),version:r.version}) as Employee);
  const requester=employees.find(e=>e.id===q.get('actorId'));
  const delegated=hasMnvFinanceAccess(requester);
  const actor=financeReader(requester,employees);
  if(!requester||!actor||!['admin','operator','department_head'].includes(actor.role))return Response.json({error:'Расчёт недоступен'},{status:403});
  if(q.get('scope')==='orders' && req.method==='GET' && hasMnvFinanceAccess(requester)){
   const state=await readWorkspaceState(d,actor,true,true);
   return Response.json({rows:financeOrderRows(state.orders,actor,state.employees,state.clients).filter(row=>row.department==='MNV_')},{headers:{'Cache-Control':'no-store'}});
  }
  const editableVersions:Record<string,number>={};
  if(delegated)for(const person of employees){
   if(person.version!==undefined&&((person.role==='operator'&&person.department==='MNV_')||canEditMnvHeadPay(requester,person)))editableVersions[person.id]=person.version;
  }
  const editorInfo=delegated?{editableVersions}:{};
  const period=q.get('period')||'';
  if(!premiumPeriods.some(p=>p.id===period))throw Error('Выберите расчётный период');
  if(req.method==='GET'&&process.env.CRM_SUMMARIES_WORKER==='1'){
   const {response,readModel}=await readPreparedFinancialPeriod(d,actor,period);
   if(!response)return Response.json({error:readModel.message||'Финансовая сводка ещё не подготовлена',readModel},{status:503,headers:{'Cache-Control':'no-store','Retry-After':'2'}});
   return Response.json({...response,...editorInfo,readModel},{headers:{'Cache-Control':'no-store'}});
  }
  const prefix='premium-draft:'+period+':';
  const stored=await d.prepare('SELECT data FROM settings WHERE id=?').bind(ledgerKey).first<{data:string}>();
  const ledger=stored?JSON.parse(stored.data) as PremiumLedger:null;
  const entry=ledger?.periods[period];
  if(req.method==='POST'){
   if(entry?.status==='paid')return Response.json({error:'Зафиксированную ведомость изменять нельзя'},{status:409});
   if(actor.role==='operator')return Response.json({error:'Недостаточно прав'},{status:403});
   const body=z.object({employeeId:z.string(),employeeVersion:z.number().int(),rate:z.number().finite().min(0).max(100).optional(),revision:z.string(),adjustment:premiumAdjustmentSchema,leaderRates:leaderRatesSchema.optional()}).parse(await req.json());
   const target=employees.find(e=>e.id===body.employeeId);
   if(!target||(delegated&&!(target.id in editableVersions))||!premiumStaff(actor,target)||target.role==='department_head'&&!target.leaderPremium)return Response.json({error:'Сотрудник недоступен'},{status:403});
   const payrollRow=entry?.rows?.find(r=>r.employeeId===target.id);
   const department=payrollRow?.department??target.department??'';
   const headEdit=canEditMnvHeadPay(requester,target);
   if(delegated&&(department!=='MNV_'||entry?.status==='frozen'&&payrollRow?.role!==target.role))return Response.json({error:'Можно редактировать только сотрудников МНВ из этой ведомости'},{status:403});
   if(body.leaderRates!==undefined&&!headEdit)return Response.json({error:'Проценты руководителя недоступны'},{status:403});
   if(headEdit&&(!entry||ledger?.activePeriod!==period))return Response.json({error:'Выберите текущий период МНВ'},{status:409});
   if(entry&&departmentSigned(entry,department))return Response.json({error:'Сначала снимите подпись этого отдела'},{status:409});
   if(target.version!==body.employeeVersion)return Response.json({error:'Карточка сотрудника изменилась. Обновите данные.'},{status:409});
   if(body.rate!==undefined&&target.role!=='operator')throw Error('Процент задаётся только оператору');
   const id=prefix+target.id,old=await d.prepare('SELECT data FROM settings WHERE id=?').bind(id).first<{data:string}>();
   const previous=old?JSON.parse(old.data):null;
   if((previous?.revision||'')!==body.revision)return Response.json({error:'Расчёт уже изменён. Обновите данные.'},{status:409});
   const current=previous??payrollRow?.input??defaultPremiumAdjustment(target);
   if(headEdit){
    const protectedFields=['vacation','debt','penalty','extra','sz','firstHalfBonus'] as const;
    if(protectedFields.some(key=>body.adjustment[key]!==current[key]))return Response.json({error:'Доступны только оклад, официальная часть и проценты руководителя МНВ'},{status:403});
   }else if(actor.role!=='admin'&&body.adjustment.official!==current.official)return Response.json({error:'Официальную часть изменяет администратор'},{status:403});
   const rates=headEdit&&ledger&&body.leaderRates?.length?editMnvLeaderRates(requester,target,employees,body.leaderRates,ledger):null;
   const terms=payrollRow?.terms??target.leaderPremium;
   const adjustment=terms?.model==='udl_guarantee'&&period.endsWith('-2')
    ?udlPeriodInput(ledger,period,target.id,terms,{...body.adjustment,firstHalfBonus:current.firstHalfBonus})
    :body.adjustment;
   const data=JSON.stringify({...(headEdit?current:{}),...adjustment,revision:crypto.randomUUID(),updatedAt:new Date().toISOString(),updatedBy:requester.id});
   let guard='EXISTS(SELECT 1 FROM employees WHERE id=? AND version=?) AND '+(stored?'EXISTS(SELECT 1 FROM settings WHERE id=\'premium-ledger\' AND data=?)':'NOT EXISTS(SELECT 1 FROM settings WHERE id=\'premium-ledger\')');
   const guardValues=stored?[target.id,body.employeeVersion,stored.data]:[target.id,body.employeeVersion];
   if(rates?.changed){
    guard+=" AND NOT EXISTS(SELECT 1 FROM json_each(?) op WHERE NOT EXISTS(SELECT 1 FROM employees e WHERE e.id=op.value AND json_extract(e.data,'$.role')='operator' AND json_extract(e.data,'$.department')='MNV_'))";
    guardValues.push(JSON.stringify(body.leaderRates?.map(r=>r.operatorId)));
   }
   const save=old?d.prepare('UPDATE settings SET data=? WHERE id=? AND data=? AND '+guard).bind(data,id,old.data,...guardValues):d.prepare('INSERT OR IGNORE INTO settings(id,data) SELECT ?,? WHERE '+guard).bind(id,data,...guardValues);
   const statements=[save];
   if(rates?.changed){
    // Both updates depend on the unique draft just saved in this transaction.
    const saved='EXISTS(SELECT 1 FROM settings WHERE id=? AND data=?)';
    statements.push(d.prepare("UPDATE employees SET data=json_set(data,'$.leaderPremium',json(?)),version=version+1 WHERE id=? AND "+saved).bind(JSON.stringify(rates.terms),target.id,id,data));
    statements.push(d.prepare("UPDATE settings SET data=? WHERE id='premium-ledger' AND "+saved).bind(JSON.stringify(rates.ledger),id,data));
   }
   if(target.role==='operator'&&(body.rate!==undefined&&body.rate!==target.bonus||body.adjustment.sz!==target.sz))statements.push(d.prepare("UPDATE employees SET data=json_set(data,'$.bonus',?,'$.sz',json(?)),version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM settings WHERE id=? AND data=?)").bind(body.rate??target.bonus,JSON.stringify(body.adjustment.sz),target.id,body.employeeVersion,id,data));
   const changes=adjustmentDiff(udlPeriodInput(ledger,period,target.id,terms,{...current,sz:target.sz??current.sz}),adjustment);
   if(body.rate!==undefined)changes.push(...diff('Ставка',percent(target.bonus),percent(body.rate)));
   if(rates?.changed)changes.push(...rateDiff(target.leaderPremium,rates.terms));
   const results=await financeBatch(d,statements,requester,changes.length?[{
    area:'premium',period,department,target:person(target),action:'Расчёт выплаты',changes
   }]:[]);
   if(delegated && results[1]?.meta.changes)editableVersions[target.id]=target.version+1;
   if(!results[0].meta.changes)return Response.json({error:'Расчёт уже изменён. Обновите данные.'},{status:409});
  }
  const allowed=new Set(employees.filter(e=>premiumStaff(actor,e)).map(e=>e.id));
  const rows=(await d.prepare('SELECT id,data FROM settings WHERE id LIKE ?').bind(prefix+'%').all<{id:string;data:string}>()).results;
  const adjustments=Object.fromEntries(rows.filter(r=>allowed.has(r.id.slice(prefix.length))).map(r=>[r.id.slice(prefix.length),JSON.parse(r.data)]));
  const fresh=await readPremiumState(period),p=fresh.ledger?.periods[period];
  const payroll=p?ledgerRows(fresh.ledger!,period,fresh.orders,fresh.employees,fresh.adjustments).filter(r=>payrollVisible(actor,r)):null;
  const requiredSigners=p?.status==='open'?payrollSigners([...new Set(ledgerRows(fresh.ledger!,period,fresh.orders,fresh.employees,fresh.adjustments).map(r=>r.department))],fresh.employees):p?.signers||[];
  const lifecycle=p?{status:p.status,revision:fresh.ledger!.revision,activePeriod:fresh.ledger!.activePeriod,source:p.source,...payrollApproval(p,requiredSigners.filter(e=>actor.role==='admin'||e.department===actor.department)),frozenAt:p.frozenAt,paidAt:p.paidAt}:null;
  const periodCounts=Object.fromEntries(Object.keys(fresh.ledger?.periods||{}).map(id=>[id,periodOrders(fresh.ledger!,id,fresh.orders,fresh.employees).filter(r=>!r.historyOnly&&payrollVisible(actor,r)).length]));
  const departmentCounts:Record<string,number>={};for(const r of fresh.ledger?periodOrders(fresh.ledger,period,fresh.orders,fresh.employees):[]){if(!r.historyOnly&&payrollVisible(actor,r))departmentCounts[r.department]=(departmentCounts[r.department]||0)+1;}
  return Response.json({...editorInfo,rounding:fresh.ledger?.rounding??defaultPremiumRounding,adjustments,payroll,...(hasMnvFinanceAccess(requester)&&!payroll?{calculatedPayroll:premiumCalculation(fresh.orders,actor,fresh.employees,period,fresh.adjustments,fresh.ledger?.rounding).rows.map(rowFromCalculation)}:{}),lifecycle,periodCounts,departmentCounts,activePeriod:fresh.ledger?.activePeriod,periods:Object.keys(fresh.ledger?.periods||{}),missingOrders:(p?.orders||[]).filter(r=>!r.id&&payrollVisible(actor,r))},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({error:e instanceof z.ZodError?'Проверьте суммы расчёта':e instanceof Error?e.message:'Ошибка расчёта'},{status:400});}
}
export const GET=authenticated(handle);
export const POST=authenticated(handle);
