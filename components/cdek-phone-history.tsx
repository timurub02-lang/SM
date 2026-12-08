"use client";
import {useEffect,useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {money} from '@/lib/crm';
type History={rows:{number:string;date:string;status:string;kopecks:number}[];count:number;checkedAt:string};
export function CdekPhoneHistory({actorId,orderId,phone}:{actorId:string;orderId?:string;phone?:string}){
 const [open,setOpen]=useState(false),[connected,setConnected]=useState(false),[data,setData]=useState<History|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{
  if(orderId&&!open)return;
  const controller=new AbortController();let alive=true;
  async function load(){
   setLoading(true);setError('');setData(null);
   try{
    const query=new URLSearchParams({actorId});if(orderId)query.set('orderId',orderId);
    const response=await fetch('/api/cdek/phone-history?'+query,{cache:'no-store',signal:controller.signal});const result=await response.json() as History&{error?:string;connected?:boolean};
    if(!response.ok)throw Error(result.error||'Не удалось получить историю СДЭК.');
    if(alive){if(orderId){setData(result);setConnected(true);}else setConnected(result.connected===true);}
   }catch(e){if(alive){setError(e instanceof Error?e.message:'СДЭК недоступен');setConnected(false);}}
   finally{if(alive)setLoading(false);}
  }
  void load();const timer=!orderId?setInterval(()=>void load(),60000):undefined;
  return()=>{alive=false;controller.abort();if(timer)clearInterval(timer);};
 },[actorId,orderId,open,retry]);
 return <><button type="button" className={orderId?'cdek-phone-link':'secondary cdek-session-trigger'+(connected?' connected':'')} aria-haspopup="dialog" onClick={()=>setOpen(true)} title={orderId?'История заказов СДЭК':connected?'СДЭК подключён':'Проверить подключение СДЭК'}>{orderId?phone:'СДЭК'}</button>
 <Dialog open={open} onOpenChange={setOpen}><DialogContent className="form-dialog cdek-history-dialog"><DialogHeader><DialogTitle>{orderId?'История СДЭК':'Подключение СДЭК'}</DialogTitle><DialogDescription>{orderId?phone:'Серверный браузер СДЭК'}</DialogDescription></DialogHeader>
 {loading?<p role="status">Проверяем СДЭК…</p>:error?<p role="alert">{error}</p>:data?<><p className="muted">Все доступные заказы · {data.count}</p>{data.rows.length?<table className="cdek-history-table"><thead><tr><th>Дата заказа</th><th>Статус</th><th>Наложенный платёж</th></tr></thead><tbody>{data.rows.map(row=><tr key={row.number}><td>{row.date.split('-').reverse().join('.')}</td><td>{row.status}</td><td>{money(row.kopecks/100)}</td></tr>)}</tbody></table>:<p>Заказы по этому телефону не найдены.</p>}<small className="muted">Проверено {new Date(data.checkedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК</small></>:<p>{connected?'СДЭК подключён. Нажмите телефон клиента в заказе, чтобы посмотреть историю.':'Нужен повторный вход в серверный браузер СДЭК.'}</p>}
 <button className="secondary" disabled={loading} onClick={()=>setRetry(x=>x+1)}>Обновить</button>
 </DialogContent></Dialog></>;
}
