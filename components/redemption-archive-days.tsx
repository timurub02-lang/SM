'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {RedemptionTrack} from './redemption-track';
import {cdekStatuses} from '@/lib/cdek-statuses';
import type {ArchiveOrderDay} from '@/lib/redemption-archive';


const dateLabel=(iso:string)=>iso?iso.split('-').reverse().join('.'):'—';

export function useRedemptionArchiveDays(number:string,refresh:number,employeeId:string){
 const [response,setResponse]=useState<{number:string;employeeId:string;days?:ArchiveOrderDay[];error?:string}|null>(null);
 useEffect(()=>{
  if(!number)return;
  const request=new AbortController();
  const timer=setTimeout(async()=>{
   try{
    const response=await fetch('/api/redemption?archiveOrder='+encodeURIComponent(number),{signal:request.signal});
    const data=await response.json() as {days:ArchiveOrderDay[];error?:string};
    if(!response.ok)throw Error(data.error||'Не удалось загрузить архив');
    if(!request.signal.aborted)setResponse({number,employeeId,days:data.days});
   }catch(err){if(!request.signal.aborted)setResponse({number,employeeId,error:err instanceof Error?err.message:'Не удалось загрузить архив'});}
  },250);
  return ()=>{clearTimeout(timer);request.abort();};
 },[number,refresh,employeeId]);
 return response?.number===number&&response.employeeId===employeeId?response:null;
}

export function RedemptionArchiveDays({response,trackHeading,tracksOnly}:{
 response:ReturnType<typeof useRedemptionArchiveDays>;trackHeading:ReactNode;tracksOnly:boolean;
}){
 const {days,error}=response||{};
 if(error)return <p role="alert">{error}</p>;
 if(!days?.length)return <p role="status">{days?'В доступном архиве этот номер не найден.':'Поиск по всем датам архива…'}</p>;
 return <div className="redemption-scroll"><table className={'redemption-grid'+(tracksOnly?' redemption-tracks-only':'')} aria-label="Заказ по дням архива"><thead><tr>
  <th>Номер заказа</th><th>Дата архива</th><th>{trackHeading}</th><th>Статус</th><th>Оператор</th><th>Дата</th>
  <th>Действие</th><th>Результат</th><th>Автор</th><th>Комментарии за день</th><th>СХ</th>
 </tr></thead><tbody>{days.map(r=><tr key={r.day+'/'+r.orderId}>
  <td>{r.orderId}</td><td>{dateLabel(r.day)}</td><td><RedemptionTrack track={r.track} tracksOnly={tracksOnly}/></td>
  <td>{cdekStatuses.find(s=>s.code===r.status)?.label||r.status||'—'}</td><td>{r.operator||'—'}</td><td>{dateLabel(r.entryDay)}</td>
  <td><span className={'redemption-action action-'+r.actionCode}>{r.action}</span></td>
  <td><span className={'redemption-result redemption-result-value result-'+r.resultCode+(r.resultCode==='date'&&r.resultDate&&r.resultDate<=r.day?' due':'')}>{r.result}</span></td>
  <td>{r.author}</td>
  <td className="redemption-comments">{r.comments.length?<details className="redemption-day-comments">
   <summary className="redemption-comment-preview">{r.comments[r.comments.length-1].text}</summary>
   {r.comments.map((c,i)=><p key={i}>{new Date(c.at).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'})} {c.author} · {c.text}</p>)}
  </details>:'—'}</td>
  <td className={r.storageUntil&&r.storageUntil<=r.day?'storage-due':''}>{r.storageUntil?dateLabel(r.storageUntil):'Не указан'}</td>
 </tr>)}</tbody></table></div>;
}
