'use client';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {toast} from 'sonner';
import {forgetSkLogin,rememberSkLogin,type SkLogin} from '@/lib/sk-card-login';
import {ChevronUp,Minus,Phone,X} from 'lucide-react';
import type {WidgetTarget,SkCallUpdate} from '@/lib/sk-widget-calls';

export type SkConfig={origin:string;skUserId:string;loginScope?:string};
export type SkRequest={target:WidgetTarget;incomingId?:string};
export type SkFinished=(request:SkRequest,callId:string)=>void;
const channel='sm-sk-phone-v3';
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
type Choice={key:string;label:string};
type Phase='setup'|'preparing'|'dialing'|'connected'|'failed';
export function SkCallPanel({config,request,savedLogin,onFinished,close}:{config:SkConfig;request:SkRequest;savedLogin:SkLogin|null;onFinished:SkFinished;close:()=>void}){
  const frame=useRef<HTMLIFrameElement>(null),dialog=useRef<HTMLDialogElement>(null);
  const alive=useRef(false),attempt=useRef(''),final=useRef(false);
  const [choices,setChoices]=useState<Choice[]>([]),[key,setKey]=useState('');
  const [phase,setPhase]=useState<Phase>('setup'),[ready,setReady]=useState(false),[login,setLogin]=useState(false);
  const [status,setStatus]=useState('Подключение телефонии…'),[error,setError]=useState('');
  const [autoUntil,setAutoUntil]=useState(()=>Date.now()+30000),[minimized,setMinimized]=useState(false);
  const restore=useRef(savedLogin),pendingLogin=useRef<SkLogin|null>(null);
  const complete=useRef(onFinished);
  useLayoutEffect(()=>{complete.current=onFinished;},[onFinished]);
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
        window.clearTimeout(timeout);setReady(d.ready===true);
        if(d.ready&&pendingLogin.current){
          void rememberSkLogin(config.loginScope,pendingLogin.current);pendingLogin.current=null;
        }
        if(d.login&&restore.current){
          const credentials=restore.current;restore.current=null;
          post('login',credentials);setLogin(false);setStatus('Подключаем ваш телефон…');return;
        }
        setLogin(d.login===true);
        if(!attempt.current)setStatus(String(d.message||'').slice(0,200));
        return;
      }
      if(d.type==='notice'){if(d.loginRejected){pendingLogin.current=null;forgetSkLogin();setLogin(true);}setError(String(d.message||'Проверьте состояние телефона.'));return;}
      if(!attempt.current||d.attempt!==attempt.current)return;
      const event=d.event as SkCallUpdate;
      if(d.type!=='event'||final.current||!['connected','ended','answered-end','failed','unknown'].includes(event))return;
      final.current=event!=='connected';
      const completed=event==='ended'||event==='answered-end';
      const callId=attempt.current.replaceAll('-','');
      void record(callId,event).catch(()=>toast.error('Не удалось обновить историю звонка в CRM.'));
      if(completed){complete.current(request,callId);return;}
      setPhase(event==='connected'?'connected':'failed');
      setError('');setStatus(event==='connected'?'Идёт разговор':event==='failed'?'Набор отклонён':'Состояние звонка неизвестно');
    };
    const warn=(e:BeforeUnloadEvent)=>{if(attempt.current&&!final.current){e.preventDefault();e.returnValue='';}};
    window.addEventListener('message',receive);window.addEventListener('beforeunload',warn);
    return ()=>{
      alive.current=false;abort.abort();window.clearTimeout(timeout);window.removeEventListener('message',receive);window.removeEventListener('beforeunload',warn);
      if(attempt.current&&!final.current)void record(attempt.current.replaceAll('-',''),'unknown').catch(()=>{});
    };
  },[config.origin,config.loginScope,request,post]);
  const dial=useCallback(async()=>{
    if(attempt.current||!ready||!key||!frame.current?.contentWindow)return;
    const id=crypto.randomUUID();attempt.current=id;setPhase('preparing');setError('');setStatus('Готовим вызов…');
    try{
      const r=await fetch('/api/telephony',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...request.target,historyRequestId:request.incomingId,phoneKey:key,action:'skCardDial',skUserId:config.skUserId,attemptId:id}),signal:AbortSignal.timeout(15000)});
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
  function dismiss(){
    if(attempt.current&&!final.current){
      if(window.confirm('Завершить текущий вызов?'))post('hangup');
      return;
    }
    close();
  }
  return <>{createPortal(<><iframe ref={frame} className="sk-audio-engine" aria-hidden="true" tabIndex={-1}
    src={config.origin+'/sk-phone/index.html#crm-card'} title="Аудиосвязь" allow="microphone; autoplay" sandbox="allow-scripts allow-same-origin allow-forms" referrerPolicy="origin"
    onLoad={()=>{if(!attempt.current)post('init',{operatorId:config.skUserId});else if(!final.current){final.current=true;setPhase('failed');setStatus('Телефон потерял соединение. Проверьте историю звонка.');void record(attempt.current.replaceAll('-',''),'unknown').catch(()=>{});}}}/>
    <dialog ref={dialog} className="sk-call-panel" aria-label="Телефон" onCancel={e=>{e.preventDefault();setMinimized(true);}}
      onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
      <header className="sk-phone-heading"><Phone size={20} aria-hidden="true"/><h2>Телефон</h2>
        <button type="button" aria-label="Свернуть телефон" onClick={()=>setMinimized(true)}><Minus size={18}/></button>
        <button type="button" aria-label="Закрыть телефон" onClick={dismiss}><X size={18}/></button></header>
      <div className="sk-phone-body">
        <p role="status">{status}</p>{error&&<p role="alert">{error}</p>}
        {phase==='setup'&&login&&<form className="sk-phone-form" onSubmit={e=>{
          e.preventDefault();const form=e.currentTarget,fields=new FormData(form);
          pendingLogin.current={email:String(fields.get('email')).trim(),apiKey:String(fields.get('apiKey'))};
          post('login',pendingLogin.current);
          form.reset();setError('');setLogin(false);setStatus('Проверяем учётную запись…');setAutoUntil(Date.now()+30000);
        }}>
          <label className="field">Почта в Скорозвоне<input type="email" name="email" autoComplete="username" required maxLength={254}/></label>
          <label className="field">Личный API-ключ<input name="apiKey" type="password" autoComplete="off" required maxLength={512}/></label>
          <small>Ключ из раздела «Интеграции → API» нужен один раз за сеанс CRM на этом устройстве.</small>
          <button className="primary" type="submit">Подключить телефон</button>
        </form>}
        {phase==='setup'&&choices.length>1&&<label className="field">Телефон клиента<select value={key} onChange={e=>setKey(e.target.value)}>
          {choices.map(c=><option key={c.key} value={c.key}>{c.label.replace(/ · \+\d+$/,'')}</option>)}</select></label>}
        {phase==='setup'&&ready&&key&&(choices.length>1||Date.now()>=autoUntil)&&<button type="button" className="primary" onClick={()=>void dial()}>Позвонить</button>}
        {(phase==='dialing'||phase==='connected')&&<button type="button" className="primary phone-hangup" onClick={()=>post('hangup')}>Завершить звонок</button>}
      </div>
    </dialog></>,document.body)}
    {minimized&&<MinimizedPhone status={status} restore={()=>setMinimized(false)}/>}</>;
}
