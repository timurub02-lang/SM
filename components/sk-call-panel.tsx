'use client';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ChevronUp,Minus,Phone,X} from 'lucide-react';
import type {WidgetTarget,SkCallUpdate} from '@/lib/sk-widget-calls';

export type SkConfig={origin:string;skUserId:string};
export type SkRequest={target:WidgetTarget};
const channel='sm-sk-phone-v2';
// Only the restore button follows the frontmost card's focus scope. Moving the iframe would reload the phone.
function MinimizedPhone({status,restore}:{status:string;restore:()=>void}){
  const [host,setHost]=useState<HTMLElement|null>(null);
  const button=useRef<HTMLButtonElement>(null);
  const focusOnMinimize=useRef(true);
  useLayoutEffect(()=>{
    const place=()=>{
      const dialogs=document.querySelectorAll<HTMLElement>('[data-slot="dialog-content"][data-state="open"],[data-slot="alert-dialog-content"][data-state="open"]');
      setHost(Array.from(dialogs).at(-1)||document.body);
    };
    place();
    const observer=new MutationObserver(place);
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-state']});
    return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    // The top layer keeps the button at the viewport edge even inside a transformed, scrollable card.
    if(!button.current)return;
    button.current.showPopover?.();
    if(focusOnMinimize.current){
      button.current.focus({preventScroll:true});
      focusOnMinimize.current=false;
    }
  },[host]);
  return host&&createPortal(<button ref={button} popover="manual" type="button" className="sk-phone-tab"
    aria-expanded={false} aria-label={`Развернуть телефон. ${status}`} onClick={restore}>
    <Phone size={18} aria-hidden="true"/><span><strong>Телефон</strong><small role="status">{status}</small></span><ChevronUp size={17} aria-hidden="true"/>
  </button>,host);
}
async function record(id:string,event:SkCallUpdate){
  const r=await fetch('/api/telephony',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'skCardStatus',id,event}),keepalive:true});
  if(!r.ok)throw Error('Не удалось обновить историю звонка.');
  window.dispatchEvent(new Event('crm-call-updated'));
}
type Scenario={id:string;name:string;results:{id:string;name:string}[]};
type Choice={key:string;label:string};
type Phase='setup'|'preparing'|'dialing'|'connected'|'result'|'saved'|'failed';
export function SkCallPanel({config,request,close}:{config:SkConfig;request:SkRequest;close:()=>void}){
  const frame=useRef<HTMLIFrameElement>(null),dialog=useRef<HTMLDialogElement>(null);
  const alive=useRef(false),attempt=useRef(''),final=useRef(false),unsaved=useRef(false);
  const [choices,setChoices]=useState<Choice[]>([]),[key,setKey]=useState('');
  const [phase,setPhase]=useState<Phase>('setup'),[ready,setReady]=useState(false),[login,setLogin]=useState(false);
  const [status,setStatus]=useState('Подключение телефонии…'),[error,setError]=useState('');
  const [autoUntil,setAutoUntil]=useState(()=>Date.now()+30000),[minimized,setMinimized]=useState(false);
  const [scenarios,setScenarios]=useState<Scenario[]>([]),[scenario,setScenario]=useState(''),[result,setResult]=useState('');
  const [saving,setSaving]=useState(false),[checked,setChecked]=useState(false);
  const [saveUnconfirmed,setSaveUnconfirmed]=useState(false);
  const selected=scenarios.find(s=>s.id===scenario);
  const post=useCallback((type:string,fields:Record<string,unknown>={})=>{
    frame.current?.contentWindow?.postMessage({channel,type,attempt:attempt.current,...fields},config.origin);
  },[config.origin]);
  useLayoutEffect(()=>{
    const panel=dialog.current;if(!panel||minimized)return;
    panel.showModal();
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setMinimized(true);}};
    window.addEventListener('keydown',onKey,true);
    return ()=>{window.removeEventListener('keydown',onKey,true);panel.close();};
  },[minimized]);
  useEffect(()=>{
    alive.current=true;
    const abort=new AbortController();
    const timeout=window.setTimeout(()=>setStatus('Телефония не ответила. Закройте телефон и откройте снова.'),30000);
    void (async()=>{
      try{
        const r=await fetch('/api/telephony?'+new URLSearchParams({...request.target}),{cache:'no-store',signal:abort.signal});
        const data=await r.json() as {phones?:Choice[];error?:string};
        if(!r.ok||!data.phones?.length)throw Error(data.error||'У клиента нет доступного номера.');
        if(!abort.signal.aborted){setChoices(data.phones);setKey(data.phones[0].key);}
      }catch(e){if(!abort.signal.aborted){setError(e instanceof Error?e.message:'Не удалось получить номера.');setPhase('failed');}}
    })();
    const receive=(e:MessageEvent)=>{
      const d=e.data;
      if(e.origin!==config.origin||e.source!==frame.current?.contentWindow||d?.channel!==channel)return;
      if(d.type==='state'){
        window.clearTimeout(timeout);setReady(d.ready===true);setLogin(d.login===true);
        if(!attempt.current)setStatus(String(d.message||'').slice(0,200));
        return;
      }
      if(d.type==='notice'){setError(String(d.message||'Проверьте состояние телефона.'));return;}
      if(!attempt.current||d.attempt!==attempt.current)return;
      if(d.type==='options'){
        const items:Scenario[]=Array.isArray(d.scenarios)?d.scenarios:[];
        setScenarios(items);setChecked(true);
        setScenario(prev=>[prev,d.defaultScenario].find(id=>items.some(s=>s.id===id))||items[0]?.id||'');
        return;
      }
      if(d.type==='saved'){unsaved.current=false;setSaving(false);setError('');setPhase('saved');setStatus('Результат сохранён в Скорозвоне');return;}
      if(d.type==='save-error'){setSaving(false);setError(String(d.message));return;}
      const event=d.event as SkCallUpdate;
      if(d.type!=='event'||final.current||!['connected','ended','answered-end','failed','unknown'].includes(event))return;
      final.current=event!=='connected';unsaved.current=event==='ended'||event==='answered-end';
      setPhase(event==='connected'?'connected':unsaved.current?'result':'failed');
      setError('');setStatus(event==='connected'?'Идёт разговор':event==='answered-end'?'Разговор завершён':event==='ended'?'Вызов завершён':event==='failed'?'Набор отклонён':'Состояние звонка неизвестно');
      void record(attempt.current.replaceAll('-',''),event).catch(()=>{if(alive.current)setError('Не удалось обновить историю звонка в CRM.');});
    };
    const warn=(e:BeforeUnloadEvent)=>{if(attempt.current&&(!final.current||unsaved.current)){e.preventDefault();e.returnValue='';}};
    window.addEventListener('message',receive);window.addEventListener('beforeunload',warn);
    return ()=>{
      alive.current=false;abort.abort();window.clearTimeout(timeout);window.removeEventListener('message',receive);window.removeEventListener('beforeunload',warn);
      if(attempt.current&&!final.current)void record(attempt.current.replaceAll('-',''),'unknown').catch(()=>{});
    };
  },[config.origin,request]);
  const dial=useCallback(async()=>{
    if(attempt.current||!ready||!key||!frame.current?.contentWindow)return;
    const id=crypto.randomUUID();attempt.current=id;setPhase('preparing');setError('');setStatus('Готовим вызов…');
    try{
      const r=await fetch('/api/telephony',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...request.target,phoneKey:key,action:'skCardDial',skUserId:config.skUserId,attemptId:id}),signal:AbortSignal.timeout(15000)});
      const data=await r.json() as {id:string;number:string;error?:string};
      if(!r.ok||data.id!==id.replaceAll('-','')||!/^\+7\d{10}$/.test(data.number))throw Error(data.error||'Не удалось подготовить звонок.');
      if(!alive.current||!frame.current?.contentWindow){await record(data.id,'unknown');return;}
      setPhase('dialing');setStatus('Набор…');post('dial',{number:data.number});
    }catch(e){
      final.current=true;
      void record(id.replaceAll('-',''),'unknown').catch(()=>{});
      if(alive.current){setPhase('failed');setStatus('Звонок не начат');setError(e instanceof Error?e.message:'Проверьте историю перед повтором.');}
    }
  },[ready,key,config.skUserId,post,request]);
  useEffect(()=>{
    if(phase==='setup'&&choices.length===1&&ready&&Date.now()<autoUntil)void dial();
  },[phase,choices.length,ready,autoUntil,dial]);
  useEffect(()=>{
    if(phase!=='result'||scenarios.length)return;
    const timers=[250,1000,3000,7000].map(delay=>window.setTimeout(()=>post('options'),delay));
    return ()=>timers.forEach(window.clearTimeout);
  },[phase,scenarios.length,post]);
  useEffect(()=>{
    if(!saving)return;
    const timeout=window.setTimeout(()=>{
      setSaveUnconfirmed(true);
      setError('Скорозвон пока не подтвердил сохранение. Проверьте этот звонок в отчёте перед повторной обработкой.');
    },20000);
    return ()=>window.clearTimeout(timeout);
  },[saving]);
  function dismiss(){
    if(saving&&!saveUnconfirmed)return;
    if(unsaved.current&&!window.confirm('Закрыть телефон без сохранения результата?'))return;
    if(attempt.current&&!final.current&&!window.confirm('Закрыть телефон и прервать текущий вызов?'))return;
    close();
  }
  return <>{createPortal(<><iframe ref={frame} className="sk-audio-engine" aria-hidden="true" tabIndex={-1}
    src={config.origin+'/sk-phone/index.html#crm-phone'} title="Аудиосвязь" allow="microphone; autoplay" sandbox="allow-scripts allow-same-origin allow-forms" referrerPolicy="origin"
    onLoad={()=>{if(!attempt.current)post('init',{operatorId:config.skUserId});else if(!final.current){final.current=true;setPhase('failed');setStatus('Телефон потерял соединение. Проверьте историю звонка.');void record(attempt.current.replaceAll('-',''),'unknown').catch(()=>{});}}}/>
    <dialog ref={dialog} className="sk-call-panel" aria-label="Телефон" onCancel={e=>{e.preventDefault();setMinimized(true);}}
      onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
      <header className="sk-phone-heading"><Phone size={20} aria-hidden="true"/><h2>Телефон</h2>
        <button type="button" aria-label="Свернуть телефон" onClick={()=>setMinimized(true)}><Minus size={18}/></button>
        <button type="button" aria-label="Закрыть телефон" disabled={saving&&!saveUnconfirmed} onClick={dismiss}><X size={18}/></button></header>
      <div className="sk-phone-body">
        <p role="status">{status}</p>{error&&<p role="alert">{error}</p>}
        {phase==='setup'&&login&&<form className="sk-phone-form" onSubmit={e=>{
          e.preventDefault();const form=e.currentTarget,fields=new FormData(form);
          post('login',{email:String(fields.get('email')).trim(),apiKey:fields.get('apiKey')});
          form.reset();setError('');setLogin(false);setStatus('Проверяем учётную запись…');setAutoUntil(Date.now()+30000);
        }}>
          <label className="field">Почта в Скорозвоне<input type="email" name="email" autoComplete="username" required maxLength={254}/></label>
          <label className="field">Личный API-ключ<input name="apiKey" type="password" autoComplete="off" required maxLength={512}/></label>
          <small>Ключ находится в Скорозвоне в разделе «Интеграции → API».</small>
          <button className="primary" type="submit">Подключить телефон</button>
        </form>}
        {phase==='setup'&&choices.length>1&&<label className="field">Телефон клиента<select value={key} onChange={e=>setKey(e.target.value)}>
          {choices.map(c=><option key={c.key} value={c.key}>{c.label.replace(/ · \+\d+$/,'')}</option>)}</select></label>}
        {phase==='setup'&&ready&&key&&(choices.length>1||Date.now()>=autoUntil)&&<button type="button" className="primary" onClick={()=>void dial()}>Позвонить</button>}
        {(phase==='dialing'||phase==='connected')&&<button type="button" className="primary phone-hangup" onClick={()=>post('hangup')}>Завершить звонок</button>}
        {phase==='result'&&<div className="sk-phone-form">
          {scenarios.length>1&&<label className="field">Сценарий<select disabled={saving} value={scenario} onChange={e=>{setScenario(e.target.value);setResult('');}}>
            {scenarios.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
          {selected?<><label className="field">Результат разговора<select disabled={saving} value={result} onChange={e=>setResult(e.target.value)}>
            <option value="">Выберите результат</option>{selected.results.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
            <button type="button" className="primary" disabled={saving||!selected.results.some(r=>r.id===result)} onClick={()=>{
              setError('');setSaveUnconfirmed(false);setSaving(true);post('save',{scenario,result});
            }}>{saving?'Сохранение…':'Сохранить результат'}</button></>:<><p>{checked?'Для этого звонка Скорозвон пока не предоставил результаты сценария.':'Загружаем результаты сценария…'}</p>
            <button type="button" className="secondary" onClick={()=>post('options')}>Обновить результаты</button></>}
        </div>}
      </div>
    </dialog></>,document.body)}
    {minimized&&<MinimizedPhone status={status} restore={()=>setMinimized(false)}/>}</>;
}
