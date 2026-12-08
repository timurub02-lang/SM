"use client";
import {CourierCashDetails} from '@/components/courier-cash-details';
import {PartnerCash,type PartnerPremiumContext} from '@/components/partner-cash';
import {employeeRoleLabel} from '@/lib/employee-role-label';
import {isEmil} from '@/lib/partner-cash';
import {useEffect,useState} from 'react';
import {cashAfterPayroll,type CashPayroll} from '@/lib/premium-cash';
import {useDepartments} from './department-directory';
import {premiumPeriods,currentPremiumPeriod} from '@/lib/premium-periods';
import {money,stamp,roles,type Employee,type Order} from '@/lib/crm';
import type {Operation} from '@/components/cash';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from '@/components/ui/table';
type Account={cashDisabled?:boolean;id:string;name:string;login:string;role:keyof typeof roles;balance:number;pending:number;parcels?:number;accountable?:number};
export function EmployeeCash({balancesOnly=false,employees,payroll,premiumContext}:{balancesOnly?:boolean;employees:Employee[];payroll:CashPayroll|null;premiumContext:PartnerPremiumContext}){
 const departments=useDepartments();
 const [mobilePayroll,setMobilePayroll]=useState<CashPayroll|null>(null),[payrollError,setPayrollError]=useState(''),[payrollLoading,setPayrollLoading]=useState(true),[payrollRetry,setPayrollRetry]=useState(0);
 useEffect(()=>{
  if(!balancesOnly)return;
  const controller=new AbortController();let pending=false;
  async function refresh(){
   if(pending)return;pending=true;setPayrollLoading(true);setPayrollError('');
   try{
    type Data={activePeriod?:string;payroll?:CashPayroll['rows']|null;calculatedPayroll?:CashPayroll['rows'];lifecycle?:{status:string}|null;readModel?:{status:string;message?:string};error?:string};
    async function read(period:string){const response=await fetch(`/api/premium?actorId=${encodeURIComponent(premiumContext.employee.id)}&period=${encodeURIComponent(period)}`,{cache:'no-store',signal:controller.signal});const data=await response.json() as Data;if(!response.ok)throw Error(data.error||'Не удалось загрузить премию');return data;}
    const current=currentPremiumPeriod(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format(new Date()))?.id;if(!current)throw Error('Расчётный период не определён');
    let data=await read(current);const activePeriod=data.activePeriod;
    if(!activePeriod)throw Error('Расчётный период не определён');
    if(activePeriod!==current)data=await read(activePeriod);
    if(data.activePeriod!==activePeriod||data.readModel&&data.readModel.status!=='ready')throw Error(data.readModel?.message||'Расчёт обновляется');
    if(data.lifecycle?.status==='paid')throw Error('Предстоящая выплата ещё не рассчитана');
    const rows=data.payroll??data.calculatedPayroll;if(!rows)throw Error('Премия ещё не рассчитана');
    if(!controller.signal.aborted)setMobilePayroll({period:activePeriod,rows});
   }catch(e){if(!controller.signal.aborted){setMobilePayroll(null);setPayrollError(e instanceof Error?e.message:'Ошибка расчёта');}}
   finally{pending=false;if(!controller.signal.aborted)setPayrollLoading(false);}
  }
  void refresh();const timer=setInterval(()=>{if(!document.hidden&&navigator.onLine)void refresh();},30000);const onRefresh=()=>void refresh();window.addEventListener('cash-refresh',onRefresh);
  return()=>{controller.abort();clearInterval(timer);window.removeEventListener('cash-refresh',onRefresh);};
 },[balancesOnly,premiumContext.employee.id,payrollRetry]);
 const [partner,setPartner]=useState<{accountBalance:number|null;premium:number|null;accountRemaining:number|null;period:string}|null>(null);
 useEffect(()=>{let active=true;const refresh=()=>{void fetch('/api/partner-cash',{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();return await r.json() as {accountBalance:number|null;premium:number|null;accountRemaining:number|null;period:string};}).then(result=>{if(active)setPartner(result);}).catch(()=>{if(active)setPartner(null);});};refresh();window.addEventListener('cash-refresh',refresh);return()=>{active=false;window.removeEventListener('cash-refresh',refresh);};},[payroll]);
 const period=premiumPeriods.find(p=>p.id===payroll?.period);
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format(new Date());
 const [accounts,setAccounts]=useState<Account[]>([]);const [selected,setSelected]=useState<Account|null>(null);const [operations,setOperations]=useState<Operation[]>([]);
 const [page,setPage]=useState(0);
 const pageSize=20;const pageCount=Math.max(1,Math.ceil(operations.length/pageSize));
 const [courierOrders,setCourierOrders]=useState<Order[]>([]);
 const [error,setError]=useState('');const [historyError,setHistoryError]=useState('');const [loading,setLoading]=useState(true);const [historyLoading,setHistoryLoading]=useState(false);
 async function load(){setError('');setLoading(true);try{const r=await fetch('/api/cash?scope=all',{cache:'no-store'});const data=await r.json() as {accounts:Account[];error?:string};if(!r.ok)throw Error(data.error||'Не удалось загрузить кассы');setAccounts(data.accounts);}catch(e){setError(e instanceof Error?e.message:'Ошибка загрузки');}finally{setLoading(false);}}
 useEffect(()=>{void load();const refresh=()=>void load();const timer=setInterval(()=>{if(!document.hidden&&navigator.onLine)void load();},15000);window.addEventListener('cash-refresh',refresh);return()=>{clearInterval(timer);window.removeEventListener('cash-refresh',refresh);};},[payroll?.period]);
 useEffect(()=>{if(!selected||isEmil(selected))return;setPage(0);let active=true;setOperations([]);setCourierOrders([]);setHistoryError('');setHistoryLoading(true);fetch('/api/cash?employeeId='+encodeURIComponent(selected.id),{cache:'no-store'}).then(async r=>{const data=await r.json() as {operations:Operation[];courierOrders?:Order[];error?:string};if(!r.ok)throw Error(data.error||'Не удалось загрузить историю');if(active){setOperations(data.operations);setCourierOrders(data.courierOrders||[]);}}).catch(e=>{if(active)setHistoryError(e.message);}).finally(()=>{if(active)setHistoryLoading(false);});return()=>{active=false;};},[selected]);
 if(balancesOnly){
  const heads=accounts.filter(a=>a.role==='department_head'&&a.login!=='A_Alena'&&!isEmil(a)&&employees.some(e=>e.id===a.id&&e.department));
  const groups=[...new Set(heads.map(a=>employees.find(e=>e.id===a.id)!.department!))];
  const mobilePeriod=premiumPeriods.find(p=>p.id===mobilePayroll?.period);
  return <section aria-label="Кассы отделов и сотрудников" className="stack">
   <div className="toolbar"><h2>Отделы</h2><button className="secondary" disabled={loading||payrollLoading} onClick={()=>{void load();setPayrollRetry(n=>n+1);}}>Обновить</button></div>
   {mobilePeriod&&<p className="muted">Предстоящая выплата: {mobilePeriod.payout.split('-').reverse().join('.')} · {mobilePeriod.label}</p>}
   {error&&<p role="alert">{error}</p>}{payrollError&&<p role="alert">{payrollError}</p>}
   {loading&&!accounts.length&&<p role="status">Загрузка касс…</p>}
   {groups.map(department=>{
    const cash=heads.filter(a=>employees.find(e=>e.id===a.id)?.department===department);
    const balance=cash.filter(a=>!a.cashDisabled).reduce((sum,a)=>sum+a.balance,0);
    const available=cash.some(a=>!a.cashDisabled)&&!error;
    const forecast=available&&mobilePayroll&&!payrollLoading?cashAfterPayroll(balance,department,mobilePayroll.rows):null;
    return <section className="mobile-department-cash" key={department}><h2>{(departments[department]||department).replace(/_$/,'')}</h2><dl>
     <div><dt>В кассе</dt><dd>{error?'Нет данных':available?money(balance/100):'Отключена'}</dd></div>
     <div><dt>Предстоящая премия</dt><dd>{forecast?money(forecast.payout/100):payrollLoading?'Загрузка…':'Нет расчёта'}</dd></div>
     <div className="cash-shortage" data-shortage={!!forecast&&forecast.remaining<0}><dt>Не хватает</dt><dd>{forecast?money(Math.max(0,-forecast.remaining)/100):'—'}</dd></div>
    </dl></section>;
   })}
   {groups.length>0&&<p className="muted">Предварительная сумма к выплате из кассы отдела (Н), без СЗ. Нехватка рассчитана отдельно для каждого отдела.</p>}
   <h2>Другие кассы</h2>
   {accounts.filter(a=>a.role!=='admin'&&a.login!=='A_Alena'&&!heads.includes(a)).map(a=><div className="crm-mobile-row" key={a.id}><span>{a.name}</span><strong>{error?'Нет данных':a.cashDisabled?'Отключена':isEmil(a)?partner?.accountBalance!=null?money(partner.accountBalance/100):'Нет данных':money(a.balance/100)}</strong></div>)}
  </section>;
 }

 return <section className="stack employee-cash-panel"><div className="toolbar employee-cash-heading"><div><h2>Кассы сотрудников</h2><p className="muted">Нажмите на карточку, чтобы посмотреть поступления и списания.</p></div><button className="secondary" disabled={loading} onClick={()=>void load()}>Обновить кассы</button></div>{error&&<p role="alert" className="notice amber">{error}</p>}{loading&&!accounts.length&&<p>Загрузка касс…</p>}<div className="employee-cash-grid">{accounts.filter(a=>a.role!=='admin'&&a.login!=='A_Alena').map(account=>{const a=isEmil(account)&&partner?.accountBalance!==null&&partner?{...account,balance:partner.accountBalance}:account;const head=employees.find(e=>e.id===a.id);const forecastHead=isEmil(a)||!a.cashDisabled&&head?.role==='department_head'&&!!head.leaderPremium&&['1','2','3','4'].includes(head.department||'');const forecast=isEmil(a)?partner&&partner.accountRemaining!==null&&partner.accountBalance!==null?{remaining:partner.accountRemaining,payout:partner.accountBalance-partner.accountRemaining}:null:forecastHead&&payroll?cashAfterPayroll(a.balance,head!.department!,payroll.rows):null;return <button className="employee-cash-card" title={`${a.name} · ${employeeRoleLabel(a)} · ${a.login}`} disabled={!!a.cashDisabled} aria-label={a.cashDisabled?`${a.name}: Х. Касса отключена`:`${a.name}: ${money(a.balance/100)}. Открыть кассу`} key={a.id} onClick={()=>setSelected(a)}><strong className="employee-cash-amount">{a.cashDisabled?'Х':isEmil(a)&&(!partner||partner.accountBalance===null)?'Загрузка…':money(a.balance/100)}</strong><span className="employee-cash-name">{a.name}</span>{forecastHead&&<span className="cash-forecast">{forecast&&period?<><span className="cash-forecast-label">{isEmil(a)?'Предварительные расходы: ':`${today<=period.cutoff?'Предварительно · ':''}Н: `}{money(forecast.payout/100)}{isEmil(a)&&<small className="block">Премия, товар, налог, связь и банк</small>}</span><span className="cash-forecast-track" aria-hidden="true"><span style={{background:forecast.remaining<0?'#c63939':'#238250',left:forecast.remaining<0?undefined:'50%',right:forecast.remaining<0?'50%':undefined,width:Math.min(50,Math.abs(forecast.remaining)/Math.max(Math.abs(a.balance),forecast.payout,1)*50)+'%'}}/></span><strong style={{color:forecast.remaining<0?'#b52929':forecast.remaining>0?'#237747':undefined}}>{isEmil(a)?'После расходов:':'После выплаты:'} {forecast.remaining>0?'+':''}{money(forecast.remaining/100)}</strong><span className="cash-forecast-label">{period.from.split('-').reverse().join('.')} — {period.cutoff.split('-').reverse().join('.')}</span></>:<span className="cash-forecast-label">Прогноз выплаты пока недоступен</span>}</span>}</button>})}</div>
 <Dialog open={!!selected} onOpenChange={open=>{if(!open)setSelected(null);}}><DialogContent className={isEmil(selected||{login:""})?"client-detail-dialog partner-cash-dialog":"client-detail-dialog employee-cash-dialog"}><DialogHeader><DialogTitle>Касса · {selected?.name}</DialogTitle><DialogDescription className={selected&&isEmil(selected)?"sr-only":undefined}>{selected&&isEmil(selected)?'Касса партнёра':selected?.role==='courier'?'Учёт посылок и денег по каждому заказу. Ожидающие приёма посылки не входят в сумму под отчётом.':'Поступления и списания. Ожидающие переводы выделены серым и ещё не входят в баланс.'}</DialogDescription></DialogHeader><div className="sheet-body stack">{selected&&isEmil(selected)?<PartnerCash premiumContext={premiumContext}/>:<>{selected&&selected.role!=='courier'&&<section className="employee-cash-details"><p className="muted">{employeeRoleLabel(selected)} · {selected.login}</p><dl><div><dt>В кассе</dt><dd>{money(selected.balance/100)}</dd></div><div><dt>Ожидает поступления</dt><dd>{money(selected.pending/100)}</dd></div></dl></section>}{historyLoading?<p>Загрузка истории…</p>:historyError?<p role="alert" className="notice amber">{historyError}</p>:selected?.role==='courier'?<CourierCashDetails orders={courierOrders} id={selected.id} login={selected.login}/>:<><Table><colgroup><col style={{width:'15%'}}/><col style={{width:'34%'}}/><col style={{width:'20%'}}/><col style={{width:'13%'}}/><col style={{width:'18%'}}/></colgroup><TableHeader><TableRow><TableHead>Дата</TableHead><TableHead>Назначение</TableHead><TableHead>От кого / кому</TableHead><TableHead>Сумма</TableHead><TableHead>Состояние</TableHead></TableRow></TableHeader><TableBody>{operations.slice(page*pageSize,(page+1)*pageSize).map(o=>{const incoming=o.recipient===selected?.id;const pending=o.kind==='transfer'&&!o.accepted_at;return <TableRow key={o.id} style={pending?{background:'#eef0f3',color:'#697586'}:undefined}><TableCell>{o.date.split('-').reverse().join('.')}<small className="block muted">Записано: {stamp(o.created_at)}</small></TableCell><TableCell>{o.purpose}</TableCell><TableCell>{incoming?o.sender_name||'Пополнение':o.recipient_name||'Выдача из кассы'}</TableCell><TableCell>{incoming?'+':'−'}{money(o.amount/100)}</TableCell><TableCell>{pending?incoming?'Ожидает получения':'Передано · ожидает подтверждения':o.kind==='spend'?'Списано':incoming?'Зачислено':'Получатель подтвердил'}{o.accepted_at&&<small className="block muted">{stamp(o.accepted_at)}</small>}</TableCell></TableRow>;})}</TableBody></Table>{pageCount>1&&<nav className="employee-cash-pagination" aria-label="Страницы истории кассы"><button className="secondary" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Назад</button><span>Страница {page+1} из {pageCount} · операций: {operations.length}</span><button className="secondary" disabled={page+1>=pageCount} onClick={()=>setPage(p=>p+1)}>Далее</button></nav>}{!operations.length&&<p className="muted">У сотрудника пока нет операций по кассе.</p>}</>}</>}</div></DialogContent></Dialog>
 </section>;
}
