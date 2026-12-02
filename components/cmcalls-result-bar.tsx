'use client';
import {useState} from 'react';
import {cmResults} from '@/lib/cmcalls-results';
export type CMWork={call_id:string;client_id:string;result:string;manual:number;order_id:string;finished_at:number|null};
export function CMCallsResultBar({work,onSaved,onOrder}:{work:CMWork;onSaved:()=>void;onOrder:(id:string)=>void}){
 const [selected,select]=useState(''),[due,setDue]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function save(order=false){setBusy(true);setError('');try{
 const body=order?{action:'order',callId:work.call_id}:{action:'result',callId:work.call_id,result:selected,due:due?new Date(due).toISOString():''};
 const r=await fetch('/api/cmcalls-work',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),v:any=await r.json();if(!r.ok)throw Error(v.error);
 onSaved();window.dispatchEvent(new Event('cmcalls-work-updated'));if(v.orderId)onOrder(v.orderId);
 }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить');}finally{setBusy(false);}}
 return <section className="cm-result-bar" aria-label="Результат звонка CMCalls">
 <strong>{work.manual?'Постобработка CMCalls':'Результат звонка CMCalls'}</strong>
 {work.finished_at?<p>Перезвон CMCalls <button type="button" className="secondary" disabled={busy} onClick={()=>{setBusy(true);void fetch('/api/cmcalls-work',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'callbackDone',callId:work.call_id})}).then(async r=>{if(!r.ok)throw Error('Не удалось завершить напоминание');onSaved();}).catch(e=>setError(e.message)).finally(()=>setBusy(false));}}>Выполнено</button></p>:work.result&&work.result!=='creating'?<p>{work.result==='order'?'Создан новый заказ. После оформления нажмите «Готов» или «Перерыв».':work.result==='rejected'?'Создание заказа отклонено. Нажмите «Готов» или «Перерыв».':work.result==='permission'?'Запрос разрешения отправлен. Заказ ещё не создан. Нажмите «Готов» или «Перерыв», чтобы закончить постобработку.':'Результат сохранён. После окончания разговора вы снова будете готовы.'}{work.order_id&&<button type="button" className="secondary" onClick={()=>onOrder(work.order_id)}>Открыть заказ</button>}</p>:<>
 <div className="action-buttons">{Object.entries(cmResults).map(([id,label])=><button type="button" aria-pressed={selected===id} className={selected===id?'primary':'secondary'} disabled={busy||work.result==='creating'} key={id} onClick={()=>select(id)}>{label}</button>)}<button type="button" className="primary" disabled={busy} onClick={()=>void save(true)}>Новый заказ</button></div>
 {selected==='callback'&&<label>Когда перезвонить<input type="datetime-local" value={due} onChange={e=>setDue(e.target.value)}/></label>}
 {selected&&<button type="button" className="primary" disabled={busy||selected==='callback'&&!due} onClick={()=>void save()}>Сохранить результат</button>}
 <small>Карточку можно закрыть после сохранения результата.</small></>}
 {error&&<p role="alert">{error}</p>}
 </section>;
}
