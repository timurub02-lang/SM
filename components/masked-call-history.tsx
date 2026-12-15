"use client";
import {useEffect,useRef,useState} from 'react';
import {MaskedStopWords} from './masked-stop-words';
import {Search} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from './ui/dialog';
import {callRanges,type CallRange,type MaskedCallPage,type MaskedCallSummary} from '../lib/masked-call-history';
import {stamp} from '../lib/crm';

async function readCalls<T>(params:URLSearchParams,signal:AbortSignal):Promise<T>{
 const response=await fetch('/api/redemption?'+params,{cache:'no-store',signal});
 if(!response.ok)throw Error('Не удалось загрузить звонки');
 return response.json();
}
export function MaskedCallHistory({admin=false}:{admin?:boolean}){
 const [settings,setSettings]=useState(false);
 const activeRecording=useRef<HTMLAudioElement|null>(null);
 function playRecording(next:HTMLAudioElement){
  if(next.paused)return;
  if(activeRecording.current!==next)activeRecording.current?.pause();
  activeRecording.current=next;
 }
 const [open,setOpen]=useState(false),[counts,setCounts]=useState<MaskedCallSummary|null>(null);
 const [input,setInput]=useState(''),[query,setQuery]=useState(''),[range,setRange]=useState<CallRange>('all'),[offset,setOffset]=useState(0);
 const [page,setPage]=useState<MaskedCallPage|null>(null),[error,setError]=useState(false);
 const [selection,setSelection]=useState<{hour:number;longOnly:boolean}|null>(null);
 const selectedSummary=selection?counts?.hours?.[selection.hour]:undefined;
 function selectHour(hour:number,longOnly:boolean){
  setInput('');setQuery('');setRange('all');setOffset(0);setSelection({hour,longOnly});
 }
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  const update=()=>readCalls<MaskedCallSummary>(new URLSearchParams({masked:'counts'}),controller.signal)
   .then(result=>{if(!controller.signal.aborted)setCounts(result);}).catch(()=>{if(!controller.signal.aborted)setCounts(null);});
  void update();const timer=setInterval(update,60000);
  return ()=>{controller.abort();clearInterval(timer);};
 },[open]);
 useEffect(()=>{
  const timer=setTimeout(()=>{setQuery(input.trim());setOffset(0);},250);
  return ()=>clearTimeout(timer);
 },[input]);
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  setPage(null);setError(false);
  const params=new URLSearchParams({masked:'list',query,range,offset:String(offset)});
  if(selection){
   params.set('hour',String(selection.hour));
   if(selection.longOnly)params.set('longOnly','1');
  }
  async function load(){
   try{
    const result=await readCalls<MaskedCallPage>(params,controller.signal);
    if(!controller.signal.aborted){setPage(result);setError(false);}
   }catch{if(!controller.signal.aborted)setError(true);}
  }
  void load();
  const timer=setInterval(load,30000);
  return ()=>{controller.abort();clearInterval(timer);};
 },[open,query,range,offset,refresh,selection,selectedSummary?.total,selectedSummary?.long]);
 const hourCounts=page?.hourCounts??selectedSummary;
 const selectedLabel=selection?.longOnly?'Дольше минуты':callRanges[range];
 const warning='Проверьте подмену: два часа подряд были вызовы без разговоров дольше минуты.';
 return <><button className={counts?.alert?'secondary masked-call-alert':'secondary'} title={counts?.alert?warning:'За сегодня по Москве. Все звонки к клиентам / разговоры дольше 60 секунд'} onClick={()=>setOpen(true)}>
  {counts?.alert&&<span aria-label={warning}>⚠</span>} Подмена {counts?`${counts.total} / ${counts.long}`:'— / —'}
 </button><Dialog open={open} onOpenChange={setOpen}><DialogContent className="client-detail-dialog masked-call-history-dialog"><DialogHeader>
  <div className="mask-heading"><DialogTitle>Подмена</DialogTitle>
   {admin&&<button className="secondary" aria-expanded={settings} onClick={()=>setSettings(v=>!v)}>Стоп-слова и ЧС</button>}
  </div><DialogDescription>Сегодня по Москве. По часам показаны все вызовы к клиентам / разговоры дольше минуты после ответа.</DialogDescription>
 </DialogHeader><div className="sheet-body stack">
  {admin&&settings&&<MaskedStopWords refresh={()=>setRefresh(v=>v+1)}/>}
  <div className="masked-call-toolbar"><div className="masked-call-filters">
  <label className="masked-order-search"><span>Номер заказа</span><span className="search"><Search size={17} aria-hidden="true"/><input type="search" value={input} maxLength={120} placeholder="Поиск по заказу за всё время" onChange={e=>{setSelection(null);setInput(e.target.value);}}/></span></label>
  <div className="row" style={{display:'flex',flexWrap:'wrap',gap:6}}>{(Object.keys(callRanges) as CallRange[]).map(key=><button key={key} className={!selection?.longOnly&&key===range?'primary':'secondary'} aria-pressed={!selection?.longOnly&&key===range} onClick={()=>{if(selection?.longOnly)setSelection({...selection,longOnly:false});setRange(key);setOffset(0);}}>{callRanges[key]} · {page?.counts?.[key]??'—'}</button>)}</div>
  </div>
  {counts?.hours?<div className="masked-hour-strip" role="group" aria-label="Звонки по часам за сегодня, МСК">
   {counts.hours.map((hour,i)=><div key={i} aria-current={i===counts.currentHour?'time':undefined}>
    <span>{String(i).padStart(2,'0')}:00</span><b>{i>counts.currentHour?'—':<>
     <button type="button" aria-label={i+':00 МСК, все звонки: '+hour.total} aria-pressed={selection?.hour===i&&!selection.longOnly} onClick={()=>selectHour(i,false)}>{hour.total}</button>
     {' / '}
     <button type="button" aria-label={i+':00 МСК, дольше минуты: '+hour.long} aria-pressed={selection?.hour===i&&selection.longOnly} onClick={()=>selectHour(i,true)}>{hour.long}</button>
    </>}</b>
   </div>)}
  </div>:<small role="status">{counts?'Загрузка почасовой сводки…':'Почасовая сводка пока недоступна'}</small>}
  </div>
  <div className="masked-call-scope"><strong aria-live="polite">{selection
   ? `${String(selection.hour).padStart(2,'0')}:00 МСК · ${hourCounts?.total??'—'} / ${hourCounts?.long??'—'} · ${selectedLabel} — ${(selection.longOnly?hourCounts?.long:page?.counts?.[range])??'—'}`
   : query?'За всё время · '+query:'Сегодня, МСК'}</strong>{selection&&<button className="secondary" onClick={()=>{setSelection(null);setRange('all');setOffset(0);}}>За весь день</button>}</div>
  {error?<p role="alert">Не удалось загрузить звонки. <button className="secondary" onClick={()=>setRefresh(v=>v+1)}>Повторить</button></p>:!page?<p role="status">Загрузка…</p>:page.rows.length===0?<p>Звонков по выбранным условиям нет.</p>:<div className="masked-calls-list">{page.rows.map(call=><article key={call.id} className="masked-call-row">
   <strong>{call.order_id}{call.phrase&&<small className="mask-match">«{call.phrase}» · {call.released_at?'Блокировка снята':!call.blocked?'Совпадение':call.identified?'В ЧС':'Номер скрыт'}</small>}</strong>
   <time dateTime={call.claimed_at}>{stamp(call.claimed_at,'Europe/Moscow')} МСК</time>
   <span>{call.bill_seconds==null?'Длительность пока неизвестна':call.bill_seconds+' сек после ответа'}</span>
   <span>С номера {call.caller_number||'не определён'} на {call.number?'+'+call.number:'подменный номер'}</span>
   {call.recording?<audio controls preload="none" onPlay={e=>playRecording(e.currentTarget)} aria-label={'Запись по заказу '+call.order_id} src={'/api/call-history/recording?masked=1&id='+encodeURIComponent(call.id)}/>:<small>Записи нет</small>}
  </article>)}</div>}
  {(offset>0||page?.more)&&<div className="row"><button disabled={offset===0} className="secondary" onClick={()=>setOffset(n=>Math.max(0,n-30))}>Назад</button> <button className="secondary" disabled={!page?.more} onClick={()=>setOffset(n=>n+30)}>Далее</button></div>}
 </div></DialogContent></Dialog></>;
}
