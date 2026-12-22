"use client";
import {useEffect,useRef,useState} from 'react';
import type {RuleKind,StopPanel} from '../lib/masked-stop-words';
import {MaskedStopWords,requestPanel,ruleLabels} from './masked-stop-words';
import {Search,LockOpen,Check} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from './ui/dialog';
import {callRanges,type CallRange,type MaskedCallPage,type MaskedCallSummary} from '../lib/masked-call-history';
import {normalizePhone,stamp} from '../lib/crm';
import type {ManualBlock} from '../lib/masked-manual-blocks';

async function readCalls<T>(params:URLSearchParams,signal:AbortSignal):Promise<T>{
 const response=await fetch('/api/redemption?'+params,{cache:'no-store',signal});
 if(!response.ok)throw Error('Не удалось загрузить звонки');
 return response.json();
}
export function MaskedCallHistory({admin=false}:{admin?:boolean}){
 const [settings,setSettings]=useState<RuleKind|null>(null);
 const [panel,setPanel]=useState<StopPanel|null>(null);
 const [archive,setArchive]=useState(false);
 const [panelError,setPanelError]=useState(false),[manualReady,setManualReady]=useState(false);
 const [manual,setManual]=useState(false),[search,setSearch]=useState('');
 const [blocks,setBlocks]=useState<ManualBlock[]>([]),[blockError,setBlockError]=useState(''),[saving,setSaving]=useState(false);
 const blocked=new Map(blocks.map(b=>[b.phone,b]));
 const automatic=new Map(panel?.blocked.map(b=>[b.phone,b]));
 async function releaseRule(phone:string,at:string){
  const extra=blocked.has(phone)?' Ручная блокировка останется.':'';
  if(!window.confirm('Снять автоматическую блокировку с +'+phone+'?'+extra))return;
  setSaving(true);setBlockError('');setNotice('');
  try{
   const next=await requestPanel({action:'unblockStop',phone,at});
   setPanel(next);setRefresh(v=>v+1);
   setNotice('Автоматическая блокировка +'+phone+' снята.'+extra);
  }catch{setBlockError('Не удалось снять блокировку. Повторите попытку.');}
  finally{setSaving(false);}
 }
 function blockAction(id:string,caller:string,autoPending:boolean){
  const phone=normalizePhone(caller||'').slice(1);
  if(!admin||!phone||!panel||panelError||!manualReady)return null;
  const auto=automatic.get(phone),entry=blocked.get(phone);
  if(auto||entry){
   const label='Убрать +'+phone+' из ЧС'+(auto&&entry?' автоматических блокировок':'');
   return <button type="button" className="secondary mask-release" disabled={saving} title={label} aria-label={label}
    onClick={()=>auto?releaseRule(phone,auto.at):entry&&changeBlock(entry.id,phone,true)}><LockOpen size={16} aria-hidden="true"/></button>;
  }
  if(autoPending)return null;
  return <button type="button" title={'Добавить в ручной ЧС +'+phone} className="secondary mask-add" disabled={saving} onClick={()=>changeBlock(id,phone)}>+ ЧС</button>;
 }
 const needle=search.trim().toLowerCase();
 const digits=needle.replace(/[^0-9]/g,'').replace(/^8(?=\d{10}$)/,'7');
 const entries=blocks.filter(b=>!needle||b.order_id?.toLowerCase().includes(needle)||digits&&b.phone.includes(digits));
 const [manualOffset,setManualOffset]=useState(0),[notice,setNotice]=useState('');
 async function changeBlock(id:string,phone:string,release=false){
  const prompt=release?'Снять ручную блокировку с +'+phone+'?':'Точно добавить номер +'+phone+' в ЧС? Звонки через все подменные номера будут заблокированы в обе стороны.';
  if(!window.confirm(prompt))return;
  setSaving(true);setBlockError('');setNotice('');
  try{
   const response=await fetch('/api/phone-replacement?manual=1',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:release?'manualRelease':'manualBlock',id,phone})});
   if(!response.ok)throw Error();
   const result=await response.json() as ManualBlock[];
   setBlocks(result);
   setNotice(release?'Ручная блокировка +'+phone+' снята.': 'Номер +'+phone+' добавлен в ручной ЧС.');
   if(release&&entries.length<=manualOffset+1)setManualOffset(Math.max(0,manualOffset-30));
  }catch{setBlockError('Не удалось изменить ЧС. Проверьте номер и повторите попытку.');}
  finally{setSaving(false);}
 }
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
  setManual(false);setArchive(false);
  setInput('');setQuery('');setRange('all');setOffset(0);setSelection({hour,longOnly});
 }
 const [refresh,setRefresh]=useState(0);
 const panelEpoch=useRef(0);
 function savedPanel(next:StopPanel){
  panelEpoch.current++;setPanel(next);setPanelError(false);setRefresh(v=>v+1);
 }
 useEffect(()=>{
  if(!open||!admin||saving)return;
  const controller=new AbortController();
  function load(){
   const epoch=++panelEpoch.current;
   requestPanel(undefined,controller.signal).then(result=>{
    if(!controller.signal.aborted&&epoch===panelEpoch.current){setPanel(result);setPanelError(false);}
   }).catch(()=>{if(!controller.signal.aborted&&epoch===panelEpoch.current)setPanelError(true);});
  }
  load();const timer=setInterval(load,30000);
  return ()=>{controller.abort();clearInterval(timer);};
 },[open,admin,saving,refresh]);
 useEffect(()=>{
  if(!open||!admin||saving)return;
  const controller=new AbortController();
  async function loadBlocks(){
   try{
    const response=await fetch('/api/phone-replacement?manual=1',{cache:'no-store',signal:controller.signal});
    if(!response.ok)throw Error();
    const result=await response.json() as ManualBlock[];
    if(!controller.signal.aborted){setBlocks(result);setManualReady(true);setBlockError(prev=>prev==='Не удалось обновить ручной ЧС.'?'':prev);}
   }catch{if(!controller.signal.aborted){setManualReady(false);setBlockError('Не удалось обновить ручной ЧС.');}}
  }
  void loadBlocks();
  const timer=setInterval(loadBlocks,30000);
  return ()=>{controller.abort();clearInterval(timer);};
 },[open,admin,saving,refresh,manual]);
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
  if(!open||manual)return;
  const controller=new AbortController();
  setPage(null);setError(false);
  const params=new URLSearchParams({masked:'list',query,range,offset:String(offset)});
  if(archive)params.set('archive','1');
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
 },[open,manual,archive,query,range,offset,refresh,selection,selectedSummary?.total,selectedSummary?.long]);
 const hourCounts=page?.hourCounts??selectedSummary;
 const selectedLabel=selection?.longOnly?'Дольше минуты':callRanges[range];
 const warning='Проверьте подмену: два часа подряд были вызовы без разговоров дольше минуты.';
 return <><button className={'secondary masked-call-trigger'+(counts?.alert?' masked-call-alert':'')} title={counts?.alert?warning:'За сегодня по Москве. Все звонки к клиентам / разговоры дольше 60 секунд'} onClick={()=>setOpen(true)}>
  {counts?.alert&&<span aria-label={warning}>⚠</span>} Подмена {counts?`${counts.total} / ${counts.long}`:'— / —'}
 </button><Dialog open={open} onOpenChange={value=>{setOpen(value);setSettings(null);setPanel(null);setManualReady(false);setPanelError(false);setNotice('');setBlockError('');}}><DialogContent className="client-detail-dialog masked-call-history-dialog"><DialogHeader>
  <div className="mask-heading"><DialogTitle>Подмена</DialogTitle>
   {admin&&(Object.keys(ruleLabels) as RuleKind[]).map(kind=>{
    const active=panel?.mode===kind&&!panelError;
    return <button key={kind} type="button" className={'secondary mask-mode'+(active?' is-active':'')}
     aria-expanded={settings===kind} aria-pressed={active} onClick={()=>setSettings(v=>v===kind?null:kind)}>
     {active&&<Check size={15} aria-hidden="true"/>}{ruleLabels[kind]}</button>;
   })}
  </div><DialogDescription>Сегодня по Москве. По часам показаны все вызовы к клиентам / разговоры дольше минуты после ответа.</DialogDescription>
 </DialogHeader><div className="sheet-body stack">
  {admin&&panelError&&<p role="alert">Не удалось обновить режим и ЧС. <button className="secondary" onClick={()=>setRefresh(v=>v+1)}>Повторить</button></p>}
  {admin&&settings&&panel&&<MaskedStopWords key={settings} kind={settings} panel={panel} onSaved={savedPanel}/>}
  {admin&&settings&&!panel&&!panelError&&<span>Загрузка…</span>}
  <div className="masked-call-toolbar"><div className="masked-call-filters">
  <label className="masked-order-search"><span>{manual?'Номер телефона или заказа':'Номер заказа'}</span><span className="search"><Search size={17} aria-hidden="true"/><input type="search" value={manual?search:input} maxLength={120} placeholder={manual?'Поиск в ручном ЧС':'Поиск по заказу за всё время'} onChange={e=>{
    if(manual){setSearch(e.target.value);setManualOffset(0);}
    else{setSelection(null);setArchive(false);setInput(e.target.value);}
   }}/></span></label>
  <div className="row mask-tabs">{(['all','short','medium','long','stop','required','manual','found'] as const).map(key=>{
   if(key==='manual')return admin&&<button key={key} className={manual?'primary':'secondary'} aria-pressed={manual} onClick={()=>{setManual(true);setManualOffset(0);setSearch('');setSelection(null);setInput('');setQuery('');setRange('all');setOffset(0);setArchive(false);}}>Ручной ЧС · {blocks.length}</button>;
   const selected=!manual&&!selection?.longOnly&&key===range;
   return <button key={key} className={selected?'primary':'secondary'} aria-pressed={selected} onClick={()=>{
    setManual(false);if(selection?.longOnly)setSelection({...selection,longOnly:false});
    if(['all','short','medium','long'].includes(key))setArchive(false);
    setRange(key);setOffset(0);
   }}>{callRanges[key]} · {archive&&['all','short','medium','long'].includes(key)?'—':page?.counts?.[key]??'—'}</button>;
  })}
  </div>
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
  {notice&&<small role="status">{notice}</small>}
  {blockError&&<p role="alert">{blockError}</p>}
  {manual?<><strong>Ручной ЧС · За всё время · {entries.length}</strong>
   {!entries.length?<p>{needle?'Номер или заказ не найден.':'Ручных блокировок нет.'}</p>:<div className="masked-calls-list">
    {entries.slice(manualOffset,manualOffset+30).map(entry=><article key={entry.id} className="masked-call-row manual-block-row">
     <strong>+{entry.phone}</strong>
     <span>{entry.order_id||'Заказ недоступен'}<small>Звонок {entry.claimed_at?stamp(entry.claimed_at,'Europe/Moscow')+' МСК':'—'}</small></span>
     <span>В ЧС с {stamp(entry.at,'Europe/Moscow')} МСК{!!entry.automatic&&<small>Также действует автоматическая блокировка</small>}</span>
     <button className="secondary" disabled={saving} onClick={()=>changeBlock(entry.id,entry.phone,true)}>Снять ЧС</button>
     {entry.recording?<audio controls preload="none" onPlay={e=>playRecording(e.currentTarget)} aria-label={'Запись по заказу '+entry.order_id} src={'/api/call-history/recording?masked=1&id='+encodeURIComponent(entry.call_id)}/>:<small>Записи нет</small>}
    </article>)}
   </div>}
   {(manualOffset>0||entries.length>30)&&<div className="row"><button className="secondary" disabled={!manualOffset} onClick={()=>setManualOffset(v=>Math.max(0,v-30))}>Назад</button> <button className="secondary" disabled={manualOffset+30>=entries.length} onClick={()=>setManualOffset(v=>v+30)}>Далее</button></div>}
  </>:<>
  <div className="masked-call-scope"><strong aria-live="polite">{selection
   ? `${String(selection.hour).padStart(2,'0')}:00 МСК · ${hourCounts?.total??'—'} / ${hourCounts?.long??'—'} · ${selectedLabel} — ${(selection.longOnly?hourCounts?.long:page?.counts?.[range])??'—'}`
   : query?'За всё время · '+query:archive?'Срабатывания за всё время':'Сегодня, МСК'}</strong>
   {!query&&!selection&&['stop','required','found'].includes(range)&&<button className="secondary" onClick={()=>{setArchive(v=>!v);setOffset(0);}}>{archive?'За сегодня':'За всё время'}</button>}{selection&&<button className="secondary" onClick={()=>{setSelection(null);setRange('all');setOffset(0);}}>За весь день</button>}</div>
  {error?<p role="alert">Не удалось загрузить звонки. <button className="secondary" onClick={()=>setRefresh(v=>v+1)}>Повторить</button></p>:!page?<p role="status">Загрузка…</p>:page.rows.length===0?<p>Звонков по выбранным условиям нет.</p>:<div className="masked-calls-list">{page.rows.map(call=><article key={call.id} className="masked-call-row">
   <strong>{call.order_id}{call.required_seconds&&call.phrase?<small className="mask-found">Найдено «{call.phrase}»</small>:
    (call.phrase||call.required_seconds)&&<small className="mask-match">{call.phrase?'«'+call.phrase+'»':'Не найдено за '+call.required_seconds+' сек'} · {call.released_at?'Блокировка снята':!call.blocked?'Наблюдение':call.identified?'В ЧС':'Номер скрыт'}</small>}</strong>
   <time dateTime={call.claimed_at}>{stamp(call.claimed_at,'Europe/Moscow')} МСК</time>
   <span>{call.bill_seconds==null?'Длительность пока неизвестна':call.bill_seconds+' сек после ответа'}</span>
   <div className="mask-caller"><span>С номера {call.caller_number||'не определён'} на {call.number?'+'+call.number:'подменный номер'}</span>
    {blockAction(call.id,call.caller_number,!!call.blocked&&!call.released_at)}
   </div>
   {call.recording?<audio controls preload="none" onPlay={e=>playRecording(e.currentTarget)} aria-label={'Запись по заказу '+call.order_id} src={'/api/call-history/recording?masked=1&id='+encodeURIComponent(call.id)}/>:<small>Записи нет</small>}
  </article>)}</div>}
  {(offset>0||page?.more)&&<div className="row"><button disabled={offset===0} className="secondary" onClick={()=>setOffset(n=>Math.max(0,n-30))}>Назад</button> <button className="secondary" disabled={!page?.more} onClick={()=>setOffset(n=>n+30)}>Далее</button></div>}
  </>}
 </div></DialogContent></Dialog></>;
}
