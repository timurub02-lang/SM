"use client";
import {useEffect,useState} from "react";

const countLabels={total:"За сегодня",morning:"Утром",added:"Добавилось",withoutAuthor:"Без автора"} as const;
type DailyStats={day:string;dayCounts:Record<keyof typeof countLabels,number>;stats:{id:string;name:string;count:number}[]};
export function MobileBuyout({actorId}:{actorId:string}){
 const [data,setData]=useState<DailyStats|null>(null);
 const [error,setError]=useState("");
 const [retry,setRetry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  async function load(){
   try{
    const response=await fetch("/api/redemption?scope=stats&actorId="+encodeURIComponent(actorId),{cache:"no-store",signal:controller.signal});
    if(!response.ok)throw Error("Не удалось загрузить статистику");
    const result:DailyStats=await response.json();
    if(!controller.signal.aborted){setData(result);setError("");}
   }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Ошибка загрузки");}
  }
  void load();
  const timer=setInterval(()=>{if(!document.hidden)void load();},30000);
  return ()=>{controller.abort();clearInterval(timer);};
 },[actorId,retry]);
 return <section className="stack">
  {error&&<p role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Повторить</button></p>}
  {!data&&!error&&<p role="status">Загрузка статистики…</p>}
  {data&&<><dl className="mobile-buyout-counts" aria-label="Сводка заказов за сегодня">
   {(Object.keys(countLabels) as (keyof typeof countLabels)[]).map(key=><div key={key}><dt>{countLabels[key]}</dt><dd>{data.dayCounts[key]}</dd></div>)}
  </dl><h2>Обработано заказов · {data.day.split("-").reverse().join(".")}</h2>
   {data.stats.map(row=><div className="crm-mobile-row" key={row.id}><span>{row.name}</span><strong>{row.count}</strong></div>)}
   {!data.stats.length&&<p>Сегодня обработанных заказов пока нет.</p>}</>}
 </section>;
}
