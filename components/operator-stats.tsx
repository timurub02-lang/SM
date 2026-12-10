"use client";
import {managesMnvTeam} from '../lib/mnv-team';
import {useDepartments} from './department-directory';
import {useEffect,useState} from 'react';
import {Tabs,TabsList,TabsTrigger} from './ui/tabs';
import {ConfirmationStats} from './confirmation-stats';
import {ShipmentStats} from './shipment-stats';
import {BaseStats} from './base-stats';
import {Switch} from './ui/switch';
import {BarChart3,ChevronLeft,ChevronRight} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from './ui/dialog';
import {shiftStatsPeriod,buyoutStatsByDay,operatorStats,sortOperatorStats,type StatsSortKey, type operatorStatsSummary} from '../lib/operator-stats';
import {money,statuses,type Order,type State,type Employee} from '../lib/crm';
export function OperatorStats({state,actor,onOpenOrder,detailOpen,mobile=false}:{mobile?:boolean;state:State;actor:Employee;onOpenOrder:(id:string)=>void;detailOpen:boolean}){
 const departments=useDepartments();

 const mnvOnly=managesMnvTeam(actor);
 const shippedOnly=actor.role==='redemption';
 const [section,setSection]=useState(shippedOnly?'shipped':'created');
 const [byDay,setByDay]=useState(false);
 const daily=(section==='buyouts'||section==='shipped')&&byDay;
 const [department,setDepartment]=useState(''),[showAll,setShowAll]=useState(false);
 const [summary,setSummary]=useState<ReturnType<typeof operatorStatsSummary>>([]),[summaryError,setSummaryError]=useState(''),[summaryLoading,setSummaryLoading]=useState(false);
 const [sort,setSort]=useState<{key:StatsSortKey;ascending:boolean}>({key:'created',ascending:false});
 const [open,setOpen]=useState(false),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const previousPeriod=shiftStatsPeriod(from,to,-1),nextPeriod=shiftStatsPeriod(from,to,1);
 function changePeriod(period:ReturnType<typeof shiftStatsPeriod>){if(period){setFrom(period.from);setTo(period.to);}}
 const visible=open&&!detailOpen;
 const summaryMode=mnvOnly||shippedOnly||actor.role==='department_head'&&showAll;
 useEffect(()=>{
  if(!visible||!summaryMode||(section==='shipped'||section==='confirmation'))return;
  const controller=new AbortController();setSummaryLoading(true);setSummaryError('');setSummary([]);
  fetch(`/api/operator-statistics?section=${section}&actorId=${encodeURIComponent(actor.id)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&groupBy=${daily?'day':'operator'}&department=${encodeURIComponent(department)}`,{signal:controller.signal}).then(async response=>{const data=await response.json() as {rows:ReturnType<typeof operatorStatsSummary>;error?:string};if(!response.ok)throw Error(data.error||'Не удалось загрузить статистику');return data.rows;}).then(rows=>{if(!controller.signal.aborted)setSummary(rows);}).catch(error=>{if(!controller.signal.aborted)setSummaryError(error.message);}).finally(()=>{if(!controller.signal.aborted)setSummaryLoading(false);});
  return ()=>controller.abort();
 },[visible,summaryMode,from,to,actor.id,daily,department,section]);
 if(!mnvOnly&&!['admin','department_head','operator','redemption'].includes(actor.role))return null;
 const sourceRows=!visible?[]:summaryMode?summary.map(row=>({...row,orderLists:{redeemed:[],created:[],inWork:[],cancelled:[],confirmed:[],awaitingShipment:[],sent:[]}})):operatorStats(state,actor,from,to);
 const filtered=sourceRows.filter(r=>!department||summaryMode&&daily||r.department===department);
 const grouped=daily&&!summaryMode?buyoutStatsByDay(filtered):filtered;
 const invalid=!!from&&!!to&&from>to,rows=invalid||!visible?[]:sortOperatorStats(grouped.filter(r=>section==='buyouts'?r.buyoutCount>0:r.created>0),sort.key,sort.ascending);
 const columns: [StatsSortKey,string][]=section==='buyouts'?[["login",daily?"Дата":"Оператор"],["buyoutCdek","СДЭК"],["buyoutPost","Почта России"],["buyoutMoscow","Курьер Москва"],["buyoutCount","Всего выкуплено"],["buyoutAmount","Сумма выкупов"]]:[["login","Оператор"],["created","Создано"],["inWork","В работе"],["average","Средний чек"],["amount","Сумма"],["cancelled","Отменено"],["confirmed","Подтверждено"],["confirmedAmount","Сумма подтверждённых"],["awaitingShipment","Ожидают отправки"],["sent","Отправлено"]];
 const colgroup=<colgroup><col style={{width:daily?"12%":"20%"}}/>{columns.slice(1).map(([key])=><col key={key} style={["average","amount","confirmedAmount","buyoutAmount"].includes(key)?{width:"14%"}:undefined}/>)}</colgroup>;
 const headers=<thead><tr>{columns.map(([key,label])=><th key={key} aria-sort={sort.key===key?(sort.ascending?"ascending":"descending"):"none"}><button className="stats-sort" onClick={()=>setSort({key,ascending:sort.key===key?!sort.ascending:key==="login"})}>{label} <span aria-hidden="true">{sort.key===key?(sort.ascending?"↑":"↓"):"↕"}</span></button></th>)}</tr></thead>;
 function openOrder(id:string){onOpenOrder(id);}
 function metric(value:string|number,orders:Order[],label:string){
  if(summaryMode)return <span className="stats-value">{value}</span>;
  if(!orders.length)return <span className="stats-zero">{value}</span>;
  if(orders.length===1)return <button className="stats-metric" aria-label={`${label}: открыть заказ ${orders[0].id}`} onClick={()=>openOrder(orders[0].id)}>{value}</button>;
  return <select className="stats-metric stats-order-select" aria-label={`${label}: выбрать заказ`} value="" onChange={e=>{if(e.target.value)openOrder(e.target.value);}}><option value="" disabled>{value}</option>{orders.map(o=><option key={o.id} value={o.id}>{o.id} · {state.clients.find(c=>c.id===o.clientId)?.name||'Клиент'} · {statuses[o.status]} · {money(o.items.reduce((n,i)=>n+i.price*i.quantity,0))}</option>)}</select>;
 }
 const buyoutCells: [ 'buyoutCdek'|'buyoutPost'|'buyoutMoscow'|'buyoutCount'|'buyoutAmount',string,string[]?][]=[['buyoutCdek','СДЭК',['cdek_pickup','cdek_courier']],['buyoutPost','Почта России',['russian_post']],['buyoutMoscow','Курьер Москва',['moscow_courier']],['buyoutCount','Всего выкуплено'],['buyoutAmount','Сумма выкупов']];
 const allOrders=(key:'created'|'inWork'|'cancelled'|'confirmed'|'awaitingShipment'|'sent')=>rows.flatMap(r=>r.orderLists[key]);
 const count=rows.reduce((n,r)=>n+r.created,0),amount=rows.reduce((n,r)=>n+Math.round(r.amount*100),0)/100;
 return <>
  <button className={mobile?"secondary mobile-stats-trigger":"secondary"} aria-haspopup="dialog" onClick={()=>{const today=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Moscow"});setFrom(today);setTo(today);setOpen(true);}} title="Статистика операторов"><BarChart3 size={18}/>Статистика</button>
  <Dialog open={visible} onOpenChange={setOpen}>{visible&&<DialogContent className={`form-dialog operator-stats-dialog${mobile?" mobile-stats-dialog":""}`}>
   <DialogHeader><DialogTitle>Статистика операторов</DialogTitle><DialogDescription>{section==='confirmation'?'Подтверждённые и переданные на упаковку заказы: автор согласия клиента и текущее состояние. Даты — по Москве.':section==='shipped'?'Заказы по дате отправки и их текущий выкуп. Даты — по Москве.':section==='base'?'Закреплённые клиенты операторов и отделов.':section==='buyouts'?'По дате выкупа, включая перенесённые заказы ЛВ. Даты — по Москве.':'Заказы из Скорозвона и CRM, созданные за выбранный период. Даты — по Москве.'}</DialogDescription></DialogHeader>
   <div className="stack">
    <Tabs value={section} onValueChange={value=>{setSection(value);setSort({key:value==='buyouts'?'buyoutCount':'created',ascending:false});}}><TabsList aria-label="Вид статистики">{!shippedOnly&&<><TabsTrigger value="created">Созданные заказы</TabsTrigger><TabsTrigger value="buyouts">Выкупы</TabsTrigger><TabsTrigger value="confirmation">Подтверждение</TabsTrigger></>}<TabsTrigger value="shipped">Отправленные</TabsTrigger>{actor.role==='admin'&&<TabsTrigger value="base">База</TabsTrigger>}</TabsList></Tabs>
    {section==='base'?actor.role==='admin'&&<BaseStats actorId={actor.id}/>:<>
    <div className="stats-period">
     <label>С даты<input aria-label="Начало периода" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
     <label>По дату<input aria-label="Конец периода" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
     <div className="stats-date-arrows" role="group" aria-label="Сдвинуть период на день"><button type="button" className="secondary" title="На день назад" aria-label="На день назад" disabled={!previousPeriod} onClick={()=>changePeriod(previousPeriod)}><ChevronLeft size={16} aria-hidden="true"/></button><button type="button" className="secondary" title="На день вперёд" aria-label="На день вперёд" disabled={!nextPeriod} onClick={()=>changePeriod(nextPeriod)}><ChevronRight size={16} aria-hidden="true"/></button></div>
     <button className="secondary" onClick={()=>{const today=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Moscow"});setFrom(today.slice(0,7)+"-01");setTo(today);}}>За месяц</button>
     {(section==='buyouts'||section==='shipped')&&<button className="secondary" aria-pressed={byDay} onClick={()=>{setByDay(!byDay);setSort({key:!byDay?'login':'buyoutCount',ascending:false});}}>По дням</button>}
     {!mnvOnly&&(actor.role==='admin'||summaryMode)&&<div className="stats-departments" role="group" aria-label="Отделы"><button className="secondary" aria-pressed={!department} onClick={()=>setDepartment('')}>Все отделы</button>{Object.entries(departments).map(([id,name])=><button className="secondary" key={id} aria-pressed={department===id} onClick={()=>setDepartment(id)}>{name}</button>)}</div>}
     {actor.role==='department_head'&&<label className="stats-all-switch"><Switch aria-label="Показать все отделы" checked={showAll} onCheckedChange={checked=>{setShowAll(checked);setDepartment('');}}/>Показать все отделы</label>}
    </div>
    {mnvOnly&&<p className="muted">Отдел MNV</p>}
    {summaryMode&&!mnvOnly&&<p className="muted">Общая сводка: только показатели, без доступа к заказам.</p>}
    {section==='confirmation'?(invalid?<p role="alert">Начало периода не может быть позже конца.</p>:<ConfirmationStats state={state} actor={actor} from={from} to={to} department={department} summaryMode={summaryMode} metric={metric}/>):section==='shipped'?(invalid?<p role="alert">Начало периода не может быть позже конца.</p>:<ShipmentStats state={state} actor={actor} from={from} to={to} department={department} byDay={byDay} summaryMode={summaryMode} metric={metric}/>):<>
    {summaryMode&&summaryLoading?<p role="status">Загрузка статистики отделов…</p>:summaryMode&&summaryError?<p role="alert">{summaryError}</p>:invalid?<p role="alert">Начало периода не может быть позже конца.</p>:<div className="stats-results"><div className="stats-table-wrap"><table className="stats-table">{colgroup}{headers}
     {section==='buyouts'?<><tbody>{rows.map(r=><tr key={r.id}><td>{daily?r.login.split('-').reverse().join('.'):r.login}</td>{buyoutCells.map(([key,label,deliveries])=><td key={key}>{metric(key==='buyoutAmount'?money(r[key]):r[key],r.orderLists.redeemed.filter(o=>!deliveries||deliveries.includes(o.delivery||'')),label)}</td>)}</tr>)}</tbody><tfoot><tr><th>Итого</th>{buyoutCells.map(([key,label,deliveries])=><td key={key}>{metric(key==='buyoutAmount'?money(rows.reduce((n,r)=>n+Math.round(r[key]*100),0)/100):rows.reduce((n,r)=>n+r[key],0),rows.flatMap(r=>r.orderLists.redeemed).filter(o=>!deliveries||deliveries.includes(o.delivery||'')),label+' — итого')}</td>)}</tr></tfoot></>:<><tbody>{rows.map(r=><tr key={r.id}>
      <td title={r.login}>{r.login}</td><td>{metric(r.created,r.orderLists.created,"Создано заказов")}</td>
      <td>{metric(r.inWork,r.orderLists.inWork,"В работе")}</td>
      <td>{metric(money(r.average),r.orderLists.created,"Средний чек")}</td><td>{metric(money(r.amount),r.orderLists.created,"Сумма заказов")}</td>
      <td>{metric(r.cancelled,r.orderLists.cancelled,"Отменено")}</td><td>{metric(r.confirmed,r.orderLists.confirmed,"Подтверждено логистом")}</td><td>{metric(money(r.confirmedAmount),r.orderLists.confirmed,"Сумма подтверждённых")}</td><td>{metric(r.awaitingShipment,r.orderLists.awaitingShipment,"Ожидают отправки")}</td><td>{metric(r.sent,r.orderLists.sent,"Отправлено")}</td>
     </tr>)}</tbody>
     <tfoot><tr><th>Итого</th><td>{metric(count,allOrders("created"),"Создано — итого")}</td>
      <td>{metric(rows.reduce((n,r)=>n+r.inWork,0),allOrders("inWork"),"В работе — итого")}</td>
      <td>{metric(money(count?amount/count:0),allOrders("created"),"Средний чек — итого")}</td><td>{metric(money(amount),allOrders("created"),"Сумма — итого")}</td>
      <td>{metric(rows.reduce((n,r)=>n+r.cancelled,0),allOrders("cancelled"),"Отменено — итого")}</td>
      <td>{metric(rows.reduce((n,r)=>n+r.confirmed,0),allOrders("confirmed"),"Подтверждено — итого")}</td>
      <td>{metric(money(rows.reduce((n,r)=>n+Math.round(r.confirmedAmount*100),0)/100),allOrders("confirmed"),"Сумма подтверждённых — итого")}</td>
      <td>{metric(rows.reduce((n,r)=>n+r.awaitingShipment,0),allOrders("awaitingShipment"),"Ожидают отправки — итого")}</td>
      <td>{metric(rows.reduce((n,r)=>n+r.sent,0),allOrders("sent"),"Отправлено — итого")}</td>
     </tr></tfoot></>}
    </table></div>{!rows.length&&<p>{section==='buyouts'?'За выбранный период нет выкупленных заказов.':'За выбранный период нет созданных заказов.'}</p>}</div>}
    {section==='buyouts'?<p className="muted">Учитываются выкупы за выбранные даты независимо от даты создания заказа. Без известной даты выкупа заказ в статистику не входит. Нажмите на показатель, чтобы посмотреть доступные вам заказы.</p>:<p className="muted">В работе — ещё не подтверждены и не отменены. Сортировка — нажатием на заголовок. Подтверждено — логистом. Ожидают отправки — подтверждены, ещё не отправлены и не отменены. Средний чек и сумма включают все созданные заказы, в том числе отменённые. Отменённые до отправки заказы исключены из подтверждённых и их суммы. Отправленный заказ остаётся в подтверждённых. Доставка — СДЭК, Почта России и курьер. {!summaryMode&&'Нажмите на показатель, чтобы открыть входящие в него заказы.'}</p>}
    </>}
    </>}
   </div>
  </DialogContent>}</Dialog>
 </>;
}
