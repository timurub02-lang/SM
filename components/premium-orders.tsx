"use client";
import {useDepartments} from './department-directory';
import type {CashPayroll} from '@/lib/premium-cash';
import {Search} from 'lucide-react';
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs';
import {PremiumStatistics} from '@/components/premium-statistics';
import {PremiumArchive} from '@/components/premium-archive';
import {PremiumPayroll} from '@/components/premium-payroll';
import {PremiumExclusionDialog} from '@/components/order-premium-exclusion';
import {useEffect,useState,type ReactNode} from 'react';
import {financeOrderRows} from '@/lib/finance-order-rows';
import {hasMnvFinanceAccess} from '@/lib/mnv-finance';
import {isEmil} from '@/lib/partner-cash';
import {premiumPeriods,currentPremiumPeriod} from '@/lib/premium-periods';
import {money,deliveryLabels,type Order,type Employee,type Client} from '@/lib/crm';
import {Table,TableHeader,TableBody,TableRow,TableHead,TableCell} from '@/components/ui/table';

const dateLabel=(date:string)=>date.split('-').reverse().join('.');
export function PremiumOrders({orders,employee,employees,clients,onOpen,onReload,onCashPayroll,fixedDepartment,extraViews}:{extraViews?:{id:string;label:string;content:ReactNode}[];fixedDepartment?:string;onCashPayroll?:(value:CashPayroll|null)=>void;orders:Order[];employee:Employee;employees:Employee[];clients:Client[];onOpen:(id:string)=>void;onReload:()=>Promise<unknown>}){
 const departments=useDepartments();

 const [actionsTarget,setActionsTarget]=useState<HTMLDivElement|null>(null);
 const [view,setView]=useState<string>('calculation');
 const [current]=useState(()=>currentPremiumPeriod(new Date(Date.now()+3*3600000).toISOString().slice(0,10)));
 const [periodId,setPeriodId]=useState(current?.id||'unassigned'),[query,setQuery]=useState(''),[operator,setOperator]=useState(''),[group,setGroup]=useState(fixedDepartment||'all');
 const [activePeriod,setActivePeriod]=useState('');
 const [deliverySort,setDeliverySort]=useState<1|-1|0>(0);
 const [ledgerPeriods,setLedgerPeriods]=useState<string[]>([]),[ledgerCounts,setLedgerCounts]=useState<Record<string,number>>({});
 const [preparedWarning,setPreparedWarning]=useState('');
 const [periodError,setPeriodError]=useState(''),[periodRetry,setPeriodRetry]=useState(0);
 useEffect(()=>{
  let active=true,pending=false,prepared=false,lastRead=0;const controller=new AbortController();
  async function refresh(){if(pending||document.hidden||!navigator.onLine||Date.now()-lastRead<(prepared?5000:60000))return;pending=true;lastRead=Date.now();
   try{const response=await fetch('/api/premium?actorId='+encodeURIComponent(employee.id)+'&period='+encodeURIComponent(current?.id||''),{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
    const r=await response.json() as {payroll?:CashPayroll['rows']|null;calculatedPayroll?:CashPayroll['rows'];lifecycle?:{status:string}|null;periods?:string[];activePeriod?:string;periodCounts?:Record<string,number>;departmentCounts?:Record<string,number>;readModel?:{status:string;message?:string};error?:string};
    prepared=!!r.readModel;
    if(!response.ok)throw Error(r.error||'Не удалось загрузить премию');
    if(!r.activePeriod)throw Error('Текущий расчётный период не указан');
    if(onCashPayroll){
     let cashData=r;
     if(r.activePeriod!==current?.id){const cashResponse=await fetch('/api/premium?actorId='+encodeURIComponent(employee.id)+'&period='+encodeURIComponent(r.activePeriod),{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});cashData=await cashResponse.json();if(!cashResponse.ok)throw Error(cashData.error||'Не удалось загрузить прогноз касс');}
     if(active)onCashPayroll(cashData.activePeriod===r.activePeriod&&cashData.lifecycle?.status!=='paid'&&(!cashData.readModel||cashData.readModel.status==='ready')&&(cashData.payroll||cashData.calculatedPayroll)?{period:r.activePeriod,rows:cashData.payroll??cashData.calculatedPayroll!}:null);
    }
    if(active){setLedgerPeriods(r.periods||[]);setLedgerCounts(fixedDepartment?{[r.activePeriod]:r.departmentCounts?.[fixedDepartment]||0}:r.periodCounts||{});setPeriodId(r.activePeriod);setActivePeriod(r.activePeriod);setPeriodError('');setPreparedWarning(r.readModel&&r.readModel.status!=='ready'?r.readModel.message||'Показана последняя сводка выплат. Обновление выполняется.':'');}
   }catch(e){if(active)onCashPayroll?.(null);if(active)setPeriodError(e instanceof Error&&e.name!=='TimeoutError'?e.message:'Сервер не ответил вовремя. Повторите загрузку.');}finally{pending=false;}
  }
  void refresh();const timer=setInterval(()=>void refresh(),5000);
  return()=>{active=false;controller.abort();clearInterval(timer);};
 },[employee.id,current?.id,periodRetry,onCashPayroll,fixedDepartment]);

 const delegated=hasMnvFinanceAccess(employee);
 const [departmentRows,setDepartmentRows]=useState<ReturnType<typeof financeOrderRows>>([]);
 const [ordersError,setOrdersError]=useState('');
 const [exclusion,setExclusion]=useState<{order:Order;period:string}|null>(null);
 const [excludedVersions,setExcludedVersions]=useState<Record<string,number>>({});
 const [notice,setNotice]=useState('');
 useEffect(()=>{
  if(!delegated||view!=='orders')return;
  const controller=new AbortController();
  setOrdersError('');
  fetch('/api/premium?scope=orders&actorId='+encodeURIComponent(employee.id),{cache:'no-store',signal:controller.signal})
   .then(async response=>{const data=await response.json() as {rows:ReturnType<typeof financeOrderRows>;error?:string};if(!response.ok)throw Error(data.error||'Не удалось загрузить заказы отдела');if(!controller.signal.aborted)setDepartmentRows(data.rows);})
   .catch(error=>{if(!controller.signal.aborted)setOrdersError(error.message);});
  return ()=>controller.abort();
 },[delegated,employee.id,view,activePeriod]);
 // A prepared workspace can still contain the pre-save version until the next refresh.
 const available=employee.role==='admin'?orders.filter(o=>!(excludedVersions[o.id]>=o.version)):orders;
 const all=(delegated?departmentRows:financeOrderRows(available,employee,employees,clients))
  .filter(r=>(!fixedDepartment||r.department===fixedDepartment)&&(!ledgerPeriods.includes(r.periodId)||r.stage?.periodId===r.periodId));
 const showReceivedMoney=isEmil(employee)||(!delegated&&employee.role!=='operator'&&employee.role!=='department_head');
 const visiblePeriod=activePeriod;
 const period=premiumPeriods.find(p=>p.id===visiblePeriod);
 const next=current?premiumPeriods[premiumPeriods.findIndex(p=>p.id===current.id)+1]:undefined;
 const counts=new Map<string,number>();for(const r of all)counts.set(r.periodId,(counts.get(r.periodId)||0)+1);
 for(const [id,count] of Object.entries(ledgerCounts))counts.set(id,count);
 const choices=premiumPeriods.filter(p=>ledgerPeriods.includes(p.id)||counts.has(p.id)||p.id===current?.id||p.id===next?.id);
 const selected=all.filter(r=>r.periodId===visiblePeriod);
 const rows=selected.filter(r=>(employee.role!=='admin'||group==='all'||r.department===group)&&(!operator||r.manager===operator)&&[r.id,r.client,r.managerName,r.login,r.registry].join(' ').toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')));
 if(deliverySort)rows.sort((a,b)=>(deliveryLabels[a.delivery||'']||'').localeCompare(deliveryLabels[b.delivery||'']||'','ru')*deliverySort);
 return <section className="stack table-panel cash-panel premium-panel" aria-label="Премия">
  <div className={extraViews?"premium-heading premium-heading-details":"premium-heading"}><h2>Премия</h2>
  <Tabs value={view} onValueChange={value=>setView(value as typeof view)} className="order-status-tabs"><TabsList className="tabs-line" aria-label="Разделы премии">{([['calculation','Расчёт выплат'],['orders','Заказы'],['employees','Сотрудники'],['archive','Архив'],['statistics','Статистика']] as const).filter(([id])=>employee.role!=='operator'||!['employees','statistics'].includes(id)).map(([id,label])=><TabsTrigger key={id} value={id}>{label}</TabsTrigger>)}{extraViews?.map((tab,index)=><TabsTrigger className={index===0?"premium-details-first":undefined} key={tab.id} value={tab.id}>{tab.label}</TabsTrigger>)}</TabsList></Tabs><div className="premium-actions-slot" ref={setActionsTarget}>{view==='orders'&&<div className="premium-actions premium-order-actions"><label className="premium-search"><div><Search size={17} aria-hidden="true"/><input type="search" aria-label="Поиск заказов премии" placeholder={employee.role==='operator'?'Номер заказа или клиент':'Заказ, клиент, оператор, реестр'} value={query} onChange={e=>setQuery(e.target.value)}/></div></label><button className="secondary" onClick={()=>{setQuery('');setOperator('');}}>Сбросить поиск</button>{employee.role==='admin'&&!fixedDepartment&&<select aria-label="Отдел заказов премии" value={group} onChange={e=>{setGroup(e.target.value);setOperator('');}}><option value="all">Все отделы</option>{Object.entries(departments).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>}{employee.role!=='operator'&&<select aria-label="Оператор премии" value={operator} onChange={e=>setOperator(e.target.value)}><option value="">Все операторы</option>{[...new Map(selected.map(r=>[r.manager,r.managerName])).entries()].map(([id,name])=><option key={id} value={id}>{name||id}</option>)}</select>}</div>}</div></div>
  {preparedWarning&&<p role="status" className="notice">{preparedWarning}</p>}
  {extraViews?.find(tab=>tab.id===view)?.content??(view==='statistics'?<PremiumStatistics employee={employee} fixedDepartment={fixedDepartment}/>:view==='archive'?<PremiumArchive fixedDepartment={fixedDepartment} actionsTarget={actionsTarget} employee={employee} employees={employees} orders={orders} onOpen={onOpen} onReload={onReload}/>:<>
  {view==='calculation'&&<>
  <p className="premium-current-period">Текущий расчётный период: <strong>{period?.label||"Загрузка…"}</strong>{period&&` · ${counts.get(period.id)||0} заказов`}</p>
  {periodError&&<p role="alert">{periodError} <button onClick={()=>setPeriodRetry(n=>n+1)}>Повторить загрузку</button></p>}{period?<div className="premium-dates"><span>Поступления: {dateLabel(period.from)} — {dateLabel(period.cutoff)}</span><strong>Выплата: {dateLabel(period.payout)}</strong>{period.payout!==period.nominal&&<span>перенесена с {dateLabel(period.nominal)}</span>}</div>:activePeriod?<p role="alert">Для этих дат нужно добавить производственный календарь.</p>:null}
  <details className="premium-help"><summary>Правила расчёта и выплаты</summary><p>СДЭК — по дате перечисления в реестре; почта и курьер — по дате приёма денег. До плановой даты выплаты оставлены четыре полных рабочих дня с учётом праздников и переносов.</p><p>Полученные деньги — не сумма премии. Руководители подписывают расчёт своих отделов. После всех подписей администратор закрывает период и подтверждает выплату.</p></details>
  </>}
  {view==='orders'&&<>
  {ordersError&&<p role="alert">{ordersError}</p>}
  {notice&&<p className="notice" role="status">{notice}</p>}
  {exclusion&&employee.role==='admin'&&<PremiumExclusionDialog order={exclusion.order} label="Не начислять" period={exclusion.period}
   onClose={()=>setExclusion(null)} onSaved={()=>{
    const {id,version}=exclusion.order;
    setExcludedVersions(previous=>({...previous,[id]:version}));
    setExclusion(null);
    setNotice('Заказ '+id+' исключён из премии ОП и РК. Причина сохранена в истории заказа.');
    setPeriodRetry(n=>n+1);
    void onReload();
   }}/>}
  <MissingPayrollOrders fixedDepartment={fixedDepartment} employees={employees} employeeId={employee.id} period={visiblePeriod}/>
  <p>Заказов: <strong>{rows.length}</strong> · Сумма заказов: <strong>{money(rows.reduce((sum,r)=>sum+Math.round((r.paid)*100),0)/100)}</strong></p>
  <Table><TableHeader><TableRow><TableHead>Заказ / клиент</TableHead>{employee.role!=='operator'&&<TableHead>Оператор</TableHead>}<TableHead aria-sort={deliverySort===1?"ascending":deliverySort===-1?"descending":"none"}><button className="order-sort-heading" onClick={()=>setDeliverySort(value=>value===1?-1:1)}>Доставка {deliverySort===1?"↑":deliverySort===-1?"↓":"↕"}</button></TableHead><TableHead>Оплачено клиентом</TableHead>{showReceivedMoney&&<TableHead>Деньги получены</TableHead>}<TableHead>Основание</TableHead><TableHead>Премия</TableHead></TableRow></TableHeader><TableBody>{rows.map(r=><TableRow key={r.id}><TableCell>{delegated?r.id:<button className="text-button" onClick={()=>onOpen(r.id)}>{r.id}</button>}<div>{r.client||'Клиент'}</div></TableCell>{employee.role!=='operator'&&<TableCell>{r.managerName||r.manager}<div className="muted">{r.login}</div></TableCell>}<TableCell>{deliveryLabels[r.delivery||'']}</TableCell><TableCell>{money(r.paid)}</TableCell>{showReceivedMoney&&<TableCell>{money(r.amount)}<div>{r.date?dateLabel(r.date):'По ведомости'}</div></TableCell>}<TableCell>{r.source!==undefined?(r.registry?'Реестр №'+r.registry+' · ':'')+r.source:r.registry?'Реестр №'+r.registry:'Приём денег в CRM'}</TableCell><TableCell>
   {employee.role==='admin'&&r.stage?.status==='accrued'&&r.stage.periodId===activePeriod?
    <select className="premium-order-stage" aria-label={'Премия за заказ '+r.id} value="accrued" onChange={event=>{
     if(event.target.value!=='exclude')return;
     const order=available.find(o=>o.id===r.id);
     if(!order)return;
     setNotice('');
     setExclusion({order,period:activePeriod});
    }}>
     <option value="accrued">Начислено</option>
     <option value="exclude">Не начислять</option>
    </select>
   :r.stage?.status==='paid'?'Выплачено':r.stage?.status==='accrued'?'Начислено':r.legacy?'Нужна сверка прошлых выплат':'Ожидает расчёта'}</TableCell></TableRow>)}</TableBody></Table>
  {!rows.length&&<div className="empty"><h3>Нет подтверждённых заказов</h3><p>{selected.length?'Измените поиск или оператора.':'В текущем периоде пока нет подтверждённых поступлений. Прошлые выплаты находятся в архиве.'}</p></div>}
  </>}
  {(view==='calculation'||view==='employees')&&period&&<PremiumPayroll fixedDepartment={fixedDepartment} actionsTarget={actionsTarget} key={employee.id+period.id} orders={orders} employee={employee} employees={employees} period={period.id} view={view} group={group} onGroupChange={setGroup} onReload={onReload} onPeriodChange={id=>{setPeriodId(id);setActivePeriod(id);}}/>}
 </>)}
 </section>;
}

function MissingPayrollOrders({employeeId,period,fixedDepartment,employees}:{employeeId:string;period:string;fixedDepartment?:string;employees:Employee[]}){
 const [rows,setRows]=useState<{externalId:string;login:string;amount:number}[]>([]);
 useEffect(()=>{let active=true;fetch('/api/premium?actorId='+encodeURIComponent(employeeId)+'&period='+encodeURIComponent(period)).then(r=>r.ok?r.json():null).then(value=>{const r=value as {missingOrders?:typeof rows}|null;if(active)setRows((r?.missingOrders||[]).filter(o=>!fixedDepartment||employees.some(e=>e.login===o.login&&e.department===fixedDepartment)));}).catch(()=>{if(active)setRows([]);});return()=>{active=false;};},[employeeId,period,fixedDepartment,employees]);
 if(!rows.length)return null;
 return <details className="notice"><summary>Заказы ведомости, не найденные в CRM: {rows.length}</summary><Table><TableHeader><TableRow><TableHead>Номер ЛВ</TableHead><TableHead>Оператор</TableHead><TableHead>Сумма</TableHead></TableRow></TableHeader><TableBody>{rows.map(r=><TableRow key={r.externalId}><TableCell>{r.externalId}</TableCell><TableCell>{r.login}</TableCell><TableCell>{money(r.amount)}</TableCell></TableRow>)}</TableBody></Table></details>;
}
