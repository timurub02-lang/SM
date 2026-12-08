"use client";
import {useEffect,useState} from 'react';
import {Tabs,TabsList,TabsTrigger} from './ui/tabs';
import {BarChart3,ChevronLeft,ChevronRight} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from './ui/dialog';
import {operatorStats,shiftStatsPeriod,type operatorStatsSummary} from '@/lib/operator-stats';
import {shipmentStats} from '@/lib/shipment-stats';
import {money,type State,type Employee} from '@/lib/crm';
type Sales=ReturnType<typeof operatorStatsSummary>;
type Shipments=Omit<ReturnType<typeof shipmentStats>[number],'orders'>[];
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
export function MobileStatistics({state,actor,detailOpen}:{state:State;actor:Employee;detailOpen:boolean}){
 const [section,setSection]=useState(actor.role==='redemption'?'shipped':'created');
 const [open,setOpen]=useState(false),[from,setFrom]=useState(today),[to,setTo]=useState(today);
 const [result,setResult]=useState<{key:string;sales:Sales;shipments:Shipments}|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const visible=open&&!detailOpen,remote=actor.role!=='operator',shippedOnly=actor.role==='redemption';
 const valid=!!from&&!!to&&from<=to,key=[actor.id,from,to].join(':');
 useEffect(()=>{
  if(!visible||!valid||!remote)return;
  const controller=new AbortController();setResult(null);setError('');
  async function read<T>(section:string){
   const response=await fetch(`/api/operator-statistics?actorId=${encodeURIComponent(actor.id)}&section=${section}&from=${from}&to=${to}`,{cache:'no-store',signal:controller.signal});
   const data=await response.json() as {rows:T;error?:string};if(!response.ok)throw Error(data.error||'Не удалось загрузить статистику');return data.rows;
  }
  Promise.all([shippedOnly?Promise.resolve([]):read<Sales>('created'),read<Shipments>('shipped')]).then(([sales,shipments])=>{if(!controller.signal.aborted)setResult({key,sales,shipments});}).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
  return()=>controller.abort();
 },[visible,valid,remote,shippedOnly,actor.id,from,to,key,retry]);
 if(!['admin','department_head','operator','redemption'].includes(actor.role))return null;
 const sales=remote?result?.sales||[]:visible&&valid?operatorStats(state,actor,from,to):[];
 const shipments=remote?result?.shipments||[]:visible&&valid?shipmentStats(state,actor,from,to):[];
 function shift(direction:-1|1){const period=shiftStatsPeriod(from,to,direction);if(period){setFrom(period.from);setTo(period.to);}}
 function card(label:string,count:number,amount:number){return <section className="mobile-total-card"><h3>{label}</h3><strong>{count.toLocaleString('ru-RU')} <small>заказов</small></strong><p>{money(amount)}</p></section>;}
 return <><button className="secondary mobile-stats-trigger" aria-haspopup="dialog" onClick={()=>{setFrom(today());setTo(today());setOpen(true);}}><BarChart3 size={18}/>Статистика</button>
  <Dialog open={visible} onOpenChange={setOpen}>{visible&&<DialogContent className="form-dialog operator-stats-dialog mobile-stats-dialog">
   <DialogHeader><DialogTitle>Общая статистика</DialogTitle><DialogDescription>{actor.role==='operator'?'Ваши итоги':'Итоги всех отделов'} за выбранные дни · Москва</DialogDescription></DialogHeader>
   <div className="stack">
    <Tabs value={section} onValueChange={setSection}><TabsList aria-label="Вид статистики">{!shippedOnly&&<><TabsTrigger value="created">Созданные</TabsTrigger><TabsTrigger value="buyouts">Выкупы</TabsTrigger></>}<TabsTrigger value="shipped">Отправленные</TabsTrigger></TabsList></Tabs>
    <div className="stats-period"><label>С даты<input type="date" aria-label="Начало периода" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>По дату<input type="date" aria-label="Конец периода" value={to} onChange={e=>setTo(e.target.value)}/></label>
     <div className="mobile-period-shortcuts"><button className="secondary" aria-label="На день назад" disabled={!valid} onClick={()=>shift(-1)}><ChevronLeft size={18}/></button><button className="secondary" onClick={()=>{setFrom(today());setTo(today());}}>Сегодня</button><button className="secondary" onClick={()=>{setFrom(today().slice(0,7)+'-01');setTo(today());}}>За месяц</button><button className="secondary" aria-label="На день вперёд" disabled={!valid} onClick={()=>shift(1)}><ChevronRight size={18}/></button></div>
    </div>
    {!valid?<p role="alert">Выберите даты: начало не должно быть позже конца.</p>:error?<p role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Повторить</button></p>:remote&&result?.key!==key?<p role="status">Загрузка итогов…</p>:<div className="mobile-totals">
     {!shippedOnly&&section==='created'&&<section className="mobile-total-group"><h2>Созданные заказы</h2><div className="mobile-total-pair">{card('Создано',sales.reduce((n,r)=>n+r.created,0),sales.reduce((n,r)=>n+Math.round(r.amount*100),0)/100)}{card('Из них подтверждено',sales.reduce((n,r)=>n+r.confirmed,0),sales.reduce((n,r)=>n+Math.round(r.confirmedAmount*100),0)/100)}</div><p className="muted">По дате создания. Подтверждённые — из этих заказов.</p></section>}
     {!shippedOnly&&section==='buyouts'&&card('Выкупы',sales.reduce((n,r)=>n+r.buyoutCount,0),sales.reduce((n,r)=>n+Math.round(r.buyoutAmount*100),0)/100)}
     {section==='shipped'&&card('Отправленные',shipments.reduce((n,r)=>n+r.sent,0),shipments.reduce((n,r)=>n+Math.round(r.sentAmount*100),0)/100)}
     {section!=='created'&&<p className="muted">{section==='buyouts'?'По дате выкупа.':'По дате отправки.'}</p>}
    </div>}
   </div>
  </DialogContent>}</Dialog></>;
}
