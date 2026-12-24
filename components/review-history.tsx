"use client";
import {useEffect,useRef,useState} from 'react';
import {ChevronDown,History} from 'lucide-react';
import {money,statuses} from '@/lib/crm';
import type {ReviewHistoryPage} from '@/lib/client-order-history';
import css from './review-history.module.css';

const formatDate=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',year:'numeric'});
type Row=ReviewHistoryPage['crm'][number]|ReviewHistoryPage['archive'][number];

function HistoryGroup({label,rows,total}:{label:string;rows:Row[];total:number}){
 if(!total)return null;
 return <details className={css.group} open>
  <summary>{label}<span className={css.count}>{total}</span><ChevronDown size={16} aria-hidden/></summary>
  {rows.map(row=>{
   const paid=row.status==='paid'||row.status==='redeemed';
   return <article key={row.id} className={css.entry}>
    <div className={css.between}><strong>{row.id}</strong><strong>{money(row.amount)}</strong></div>
    <div className={css.products}>{row.products||'Товары не указаны'}</div>
    <div className={css.between}>
     <time>{Number.isFinite(Date.parse(row.createdAt))?formatDate.format(new Date(row.createdAt)):'Дата не указана'}</time>
     <span className={paid?css.paid:row.status==='returned'?css.returned:css.other}>{row.status==='paid'||row.status==='redeemed'?'Оплачен':statuses[row.status]}</span>
    </div>
   </article>;
  })}
 </details>;
}

export function ReviewHistory({clientId,orderId}:{clientId:string;orderId:string}){
 const [data,setData]=useState<ReviewHistoryPage>();
 const [page,setPage]=useState(0);
 const [retry,setRetry]=useState(0);
 const [failed,setFailed]=useState(false);
 const [loading,setLoading]=useState(true);
 const moreRef=useRef<HTMLButtonElement>(null);
 const more=data&&(data.crm.length<data.crmTotal||data.archive.length<data.archiveTotal);
 useEffect(()=>{
  const controller=new AbortController();
  const params=new URLSearchParams({clientId,reviewOrderId:orderId,legacy:'1',page:String(page)});
  async function load(){
   try{
    const response=await fetch('/api/crm/history?'+params,{signal:controller.signal,cache:'no-store'});
    if(!response.ok)throw Error();
    const next:ReviewHistoryPage=await response.json();
    if(!Array.isArray(next.crm)||!Array.isArray(next.archive))throw Error();
    if(!controller.signal.aborted)setData(prev=>!page||!prev?next:{...next,crm:prev.crm.concat(next.crm),archive:prev.archive.concat(next.archive)});
   }catch{if(!controller.signal.aborted)setFailed(true);}
   finally{if(!controller.signal.aborted)setLoading(false);}
  }
  void load();
  return ()=>controller.abort();
 },[clientId,orderId,page,retry]);
 function loadMore(){setLoading(true);setPage(p=>p+1);}
 useEffect(()=>{
  const target=moreRef.current;
  if(!target||!more||loading||failed||typeof IntersectionObserver==='undefined')return;
  const observer=new IntersectionObserver(([entry])=>{
   if(entry.isIntersecting){observer.disconnect();loadMore();}
  });
  observer.observe(target);
  return ()=>observer.disconnect();
 },[more,loading,failed]);
 const total=data&&data.crmTotal+data.archiveTotal;
 return <section aria-label="История заказов клиента" className={css.panel}>
  <div className={css.header}>
   <div className={css.title}><History size={19} aria-hidden/>История заказов{total!==undefined&&<span className={css.count}>{total}</span>}</div>
   {!!total&&data&&<div className={css.stats}><span>Оплачено <b>{data.paid}</b></span><span>Возврат <b>{data.returned}</b></span></div>}
  </div>
  {total===0?<div className={css.message}>Других заказов в CRM и архиве ЛВ нет.</div>:
   <div className={css.list} tabIndex={0} role="region" aria-label="Предыдущие заказы">
    {data&&<>
     <HistoryGroup label="Заказы CRM" rows={data.crm} total={data.crmTotal}/>
     <HistoryGroup label="Архив ЛВ" rows={data.archive} total={data.archiveTotal}/>
    </>}
    {loading?<div className={css.message} role="status">Загрузка истории…</div>:failed?
     <div className={css.message} role="alert">Не удалось загрузить историю. <button type="button" className="text-button" onClick={()=>{setLoading(true);setFailed(false);setRetry(v=>v+1);}}>Повторить</button></div>
     :more&&<button ref={moreRef} type="button" className="text-button" onClick={loadMore}>Показать ещё</button>}
   </div>}
 </section>;
}
