'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {answerKinds,answerReasons,type PhoneAnalysis} from '@/lib/phone-analysis';
const labels:Record<string,string>={preparing:'Подготовка звонка',dialing:'Идёт вызов',connected:'Соединение установлено',completed:'Соединение состоялось',busy:'Занято',no_answer:'Нет ответа',cancelled:'Отменён до соединения',failed:'Не удалось позвонить',unknown:'Результат уточняется'};
type Call=PhoneAnalysis&{comments:{id:string;actor_name:string;text:string;at:string}[];id:string;order_id:string|null;actor_name:string;caller_number:string;sk_widget?:number;started_at:string;status:string;detail:string;duration:number;bill_seconds:number;recording:boolean};
const time=(date:string)=>new Date(date).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const length=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
export function CallHistory({clientId,orderId,incomingId,requestId,missedOnly=false,readOnly=false}:{clientId?:string;orderId?:string;incomingId?:string;requestId?:string;missedOnly?:boolean;readOnly?:boolean}){
 const [received,setReceived]=useState<string[]>([]);
 const olderLoaded=useRef(false);
 const generation=useRef(0),pending=useRef(new Map<number,AbortController>());
 const [calls,setCalls]=useState<Call[]>([]),[next,setNext]=useState<number|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const load=useCallback(async(before?:number)=>{
  const key=before||0;if(pending.current.has(key))return;const epoch=generation.current,controller=new AbortController();pending.current.set(key,controller);
  try{const query=new URLSearchParams(requestId?{requestId}:orderId?{orderId}:{clientId:clientId!});if(requestId&&missedOnly)query.set('missedOnly','1');if(incomingId)query.set('incomingId',incomingId);if(before)query.set('before',String(before));const r=await fetch('/api/call-history?'+query,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])}),data=await r.json() as {calls:Call[];received?:string[];next:number|null;error?:string};if(epoch!==generation.current)return;if(!r.ok){
    if(requestId&&r.status===403){setCalls([]);setReceived([]);setNext(null);}
    throw Error(data.error||'Не удалось загрузить историю');
   }
   if(data.received)setReceived(data.received);
   // A corrected result can leave the filtered list. Replace it on a fresh load.
   if(missedOnly&&!before)olderLoaded.current=false;
   setCalls(old=>missedOnly&&!before?data.calls:before?[...old,...data.calls.filter((c:Call)=>!old.some(x=>x.id===c.id))]:[...data.calls,...old.filter(c=>!data.calls.some(x=>x.id===c.id))]);if(before){olderLoaded.current=true;setNext(data.next);}else if(!olderLoaded.current)setNext(data.next);setError('');
  }catch(e){if(epoch===generation.current&&!controller.signal.aborted)setError(e instanceof Error?e.message:'Не удалось загрузить историю');}finally{if(epoch===generation.current){pending.current.delete(key);setLoading(false);}}
 },[clientId,orderId,incomingId,requestId,missedOnly]);
 useEffect(()=>{olderLoaded.current=false;setCalls([]);setReceived([]);setNext(null);setLoading(true);void load();const update=()=>void load();window.addEventListener('crm-call-updated',update);const timer=setInterval(()=>{if(!document.hidden&&!(missedOnly&&olderLoaded.current))void load();},15000);return()=>{generation.current++;for(const controller of pending.current.values())controller.abort();pending.current.clear();clearInterval(timer);window.removeEventListener('crm-call-updated',update);};},[load,missedOnly]);
 return <section className="call-history stack" aria-label="История звонков">{requestId&&received.length>0&&<details>
   <summary>Когда звонил клиент</summary>
   <ul>{received.map((at,index)=><li key={index}><time dateTime={at}>{time(at)} МСК</time></li>)}</ul>
  </details>}
  <div className="section-title"><h3>{missedOnly?'Попытки дозвониться':requestId?'Обратные звонки':'История звонков'}</h3><button type="button" className="text-button" onClick={()=>void load()}>Обновить</button></div><p className="muted">{missedOnly?'Учитываются попытки без ответа, занятая линия и ошибки телефонии.':requestId?'Только по этому обращению.':orderId?'Звонки из этой карточки заказа.':'Звонки по всем заказам клиента и из его карточки.'} Время московское. Запись появляется после завершения звонка.</p>{error&&<p role="alert">{error}</p>}{loading?<p>Загружаем историю…</p>:!calls.length&&!error?<p className="muted">{missedOnly?'По этому обращению не было неудачных попыток дозвониться.':requestId?'В CRM нет обратных звонков, связанных с этим обращением.':'Звонков из CRM пока нет. После каждой попытки здесь появятся дата, время и результат звонка, а после разговора — его запись.'}</p>:calls.map(c=><article key={c.id} className="call-history-item"><div className="call-history-heading"><div><small>Дата и время звонка</small><time dateTime={c.started_at}>{time(c.started_at)} МСК</time></div><div><small>Результат соединения</small><strong>{labels[c.status]||c.status}</strong></div></div><p>{c.actor_name}{c.caller_number&&` · с номера +${c.caller_number}`}{!requestId&&!orderId&&` · ${c.order_id||'Из карточки клиента'}`}</p>{c.detail&&<small>{c.detail}</small>}{!requestId&&!c.sk_widget&&c.status==='completed'&&<AnswerAnalysis readOnly={readOnly} call={c} onSaved={()=>void load()}/>} {!c.sk_widget&&c.status==='completed'&&<p>Соединение: {length(c.bill_seconds)} · Вся попытка: {length(c.duration)}</p>}{c.recording?<audio controls preload="none" aria-label={'Запись разговора от '+time(c.started_at)} src={'/api/call-history/recording?id='+encodeURIComponent(c.id)+(requestId?'&requestId='+encodeURIComponent(requestId):incomingId?'&incomingId='+encodeURIComponent(incomingId):'')}/>:<small className="muted">{c.sk_widget?'Запись разговора доступна в Скорозвоне.':['completed','unknown','connected'].includes(c.status)?'Запись пока не получена':'Без записи разговора'}</small>}{!requestId&&<CallComments readOnly={readOnly} call={c} onSaved={comment=>setCalls(old=>old.map(x=>x.id===c.id?{...x,comments:[...(x.comments||[]).filter(n=>n.id!==comment.id),comment]}:x))}/>}</article>)}{next&&<button type="button" className="secondary" onClick={()=>void load(next)}>Показать более ранние звонки</button>}</section>;
}

const manualKinds={human:'Ответил человек',machine:'Автоответчик / голосовая почта',screening:'Телефонный защитник',unknown:'Не удалось определить'} as const;
function AnswerAnalysis({call,onSaved,readOnly=false}:{readOnly?:boolean;call:Call;onSaved:()=>void}){
 const [editing,setEditing]=useState(false),[kind,setKind]=useState(call.manual_kind||call.auto_kind||'unknown'),[saving,setSaving]=useState(false),[error,setError]=useState('');
 async function save(){setSaving(true);setError('');try{const r=await fetch('/api/call-history',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:call.id,kind})});if(!r.ok){const d=await r.json() as {error?:string};throw Error(d.error||'Не удалось сохранить уточнение');}setEditing(false);onSaved();window.dispatchEvent(new Event('crm-call-updated'));}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить уточнение');}finally{setSaving(false);}}
 return <div className="call-answer-analysis">
 {call.auto_kind?<><div className="call-history-heading"><strong>{answerKinds[call.auto_kind]}</strong><span className="badge amber">Тестовый режим</span></div><small>{call.auto_reason&&answerReasons[call.auto_reason]} Автоматический вывод по началу ответа, возможны ошибки.</small></>:<small className="muted">Автоматическое распознавание для этого звонка не выполнялось.</small>}
 {call.manual_kind&&<p><strong>Уточнено сотрудником: {manualKinds[call.manual_kind]}</strong><br/><small>{call.manual_name} · {call.manual_at&&time(call.manual_at)} МСК</small></p>}
 {error&&<p role="alert">{error}</p>}
 {!readOnly&&(editing?<div className="action-buttons"><label className="field"><span>Кто ответил на звонок</span><select value={kind} disabled={saving} onChange={e=>setKind(e.target.value as keyof typeof manualKinds)}>{Object.entries(manualKinds).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><button type="button" className="secondary" disabled={saving} onClick={()=>void save()}>Сохранить уточнение</button><button type="button" className="text-button" disabled={saving} onClick={()=>setEditing(false)}>Отмена</button></div>:<button type="button" className="text-button" onClick={()=>{setKind(call.manual_kind||call.auto_kind||'unknown');setEditing(true);}}>Уточнить результат</button>)}
 </div>;
}

function CallComments({call,onSaved,readOnly=false}:{readOnly?:boolean;call:Call;onSaved:(comment:Call["comments"][number])=>void}){
 const [text,setText]=useState(''),[editing,setEditing]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const requestId=useRef('');
 async function save(){
  setSaving(true);setError('');requestId.current ||= crypto.randomUUID();
  try{const r=await fetch('/api/call-history',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:call.id,commentId:requestId.current,text})});const data=await r.json() as {error?:string;comment:Call["comments"][number]};if(!r.ok)throw Error(data.error||'Не удалось сохранить комментарий');
   setText('');setEditing(false);requestId.current='';onSaved(data.comment);window.dispatchEvent(new Event('crm-call-updated'));
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить комментарий');}finally{setSaving(false);}
 }
 return <div className="call-comments stack"><strong>Комментарии к звонку</strong>{call.comments?.map(n=><div key={n.id}><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{n.text}</p><small className="muted">{n.actor_name} · {time(n.at)} МСК</small></div>)}
 {error&&<p role="alert">{error}</p>}
 {!readOnly&&(editing?<><label className="field"><span>Итог разговора</span><textarea rows={3} maxLength={3000} value={text} disabled={saving} onChange={e=>{setText(e.target.value);requestId.current='';}} placeholder="О чём договорились с клиентом"/></label><div className="action-buttons"><button type="button" className="secondary" disabled={saving||!text.trim()} onClick={()=>void save()}>{saving?'Сохраняем…':'Сохранить комментарий'}</button><button type="button" className="text-button" disabled={saving} onClick={()=>{setEditing(false);setError('');}}>Отмена</button></div></>:<button type="button" className="text-button" onClick={()=>setEditing(true)}>Добавить комментарий к звонку</button>)}
 </div>;
}
