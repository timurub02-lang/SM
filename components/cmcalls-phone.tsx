'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {SimpleUser} from 'sip.js/lib/platform/web';
import {Headphones,Mic,MicOff,Phone,PhoneOff} from 'lucide-react';
import './cmcalls.css';
import {useOktellPhone} from './oktell-phone';
import {useImpersonationSession} from './impersonation-session';

// Mounted outside section navigation: changing a CRM tab never drops a call.
export function CMCallsPhone({actorId}:{actorId:string}){
 const sharedPhone=useOktellPhone(),impersonation=useImpersonationSession();
 const [dock,setDock]=useState<HTMLElement|null>(null);
 useEffect(()=>{const place=()=>{const dialogs=[...document.querySelectorAll<HTMLElement>('[data-slot="dialog-content"]')].filter(e=>e.getAttribute('data-state')!=='closed'&&e.getClientRects().length);setDock(dialogs.at(-1)||document.body);};place();const observer=new MutationObserver(place);observer.observe(document.body,{childList:true,subtree:true});return()=>observer.disconnect();},[]);
 const ring=useRef<AudioContext|null>(null);
 const audio=useRef<HTMLAudioElement>(null),phone=useRef<SimpleUser|null>(null),token=useRef(''),generation=useRef(0),working=useRef(false),alive=useRef(true);
 const [connected,setConnected]=useState(false),[busy,setBusy]=useState(false),[state,setState]=useState('break'),[call,setCall]=useState<'idle'|'ringing'|'talking'|'processing'>('idle'),[muted,setMuted]=useState(false),[error,setError]=useState(''),[note,setNote]=useState(''),[client,setClient]=useState<any>(null);
 useEffect(()=>{if(!busy||connected)return;const t=setTimeout(()=>{if(!connected){setError('Подключение не подтверждено новой АТС. Повторите попытку.');void disconnect();}},25000);return()=>clearTimeout(t);},[busy,connected]);
 useEffect(()=>{if(call!=='ringing')return;const beep=()=>{const c=ring.current;if(!c||c.state!=='running')return;const o=c.createOscillator(),g=c.createGain();o.frequency.value=440;g.gain.value=.08;o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+.25);};beep();const t=setInterval(beep,1500);return()=>clearInterval(t);},[call]);
 const callRef=useRef(call);callRef.current=call;
 async function request(action:string){
  const r=await fetch('/api/cmcalls-agent?actorId='+encodeURIComponent(actorId),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token:token.current}),signal:AbortSignal.timeout(10000),cache:'no-store'});const v:any=await r.json();if(!r.ok)throw Error(v.error||'CMCalls недоступен');return v;
 }
 async function disconnect(){
  generation.current++;working.current=false;sharedPhone?.release('cmcalls');const p=phone.current;phone.current=null;
  if(token.current)await request('disconnect').catch(()=>{});token.current='';
  await p?.disconnect().catch(()=>{});await ring.current?.close().catch(()=>{});ring.current=null;
  if(alive.current){setConnected(false);setBusy(false);setState('break');setMuted(false);if(callRef.current!=='idle')setCall('processing');}
 }
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;void disconnect();};},[actorId]);
 useEffect(()=>{if(!connected)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[connected]);
 useEffect(()=>{
  if(!connected)return;let polling=false;
  const poll=async()=>{if(polling)return;polling=true;try{const v=await request('heartbeat');if(!alive.current)return;setState(v.state);setNote(v.readiness?.reason||'');if(v.client)setClient(v.client);if(v.state==='ready'&&callRef.current==='processing'){setCall('idle');setClient(null);}}catch(e){if(alive.current)setError(e instanceof Error?e.message:'Связь потеряна');await disconnect();}finally{polling=false;}};
  void poll();const timer=setInterval(()=>void poll(),2000);const refresh=()=>void poll();window.addEventListener('cmcalls-work-updated',refresh);return()=>{clearInterval(timer);window.removeEventListener('cmcalls-work-updated',refresh);};
 },[connected]);
 async function connect(){
  if(working.current||impersonation)return;if(sharedPhone&&!sharedPhone.acquire('cmcalls')){setError('Сначала завершите другой звонок в CRM');return;}working.current=true;setBusy(true);setError('');const run=++generation.current;
  try{
   ring.current=new AudioContext();await ring.current.resume();
   if(!navigator.mediaDevices?.getUserMedia)throw Error('Для гарнитуры нужен защищённый HTTPS и доступ к микрофону.');
   const stream=await navigator.mediaDevices.getUserMedia({audio:true});stream.getTracks().forEach(t=>t.stop());
   if(run!==generation.current)return;
   const c=await request('connect');token.current=c.token;
   let provisioned=false;for(let i=0;i<15&&run===generation.current;i++){const status=await request('heartbeat');if(status.provisioned){provisioned=true;break;}await new Promise(r=>setTimeout(r,700));}
   if(!provisioned)throw Error('Новая АТС ещё не подготовила гарнитуру. Повторите подключение.');
   const {SimpleUser}=await import('sip.js/lib/platform/web');
   if(run!==generation.current){await disconnect();return;}
   const p=new SimpleUser('wss://'+location.host+c.ws,{
    aor:'sip:'+c.endpoint+'@crm.smanalytics.ru',
    userAgentOptions:{authorizationUsername:c.endpoint,authorizationPassword:c.password,logLevel:'error',logBuiltinEnabled:false},
    media:{constraints:{audio:true,video:false},remote:{audio:audio.current!}},
    delegate:{
     onRegistered:()=>{if(run===generation.current){setConnected(true);setBusy(false);setError('');}},
     onServerDisconnect:()=>{if(run===generation.current){setError('Соединение с CMCalls потеряно. Подключите гарнитуру снова.');void disconnect();}},
     onCallReceived:()=>{void(async()=>{try{const v=await request('heartbeat');if(!v.call){await p.hangup();return;}if(v.client)setClient(v.client);setCall('ringing');setState('busy');}catch{await p.hangup().catch(()=>{});}})();},
     onCallAnswered:()=>{setCall('talking');setState('busy');setMuted(false);void audio.current?.play().catch(()=>setError('Нажмите «Включить звук», чтобы слышать собеседника.'));},
     onCallHangup:()=>{setCall('processing');setState('break');setMuted(false);void request('heartbeat').catch(()=>{});}
    }
   });phone.current=p;await p.connect();await p.register();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось подключить гарнитуру');await disconnect();}
 }
 async function change(next:'ready'|'break'){
  setBusy(true);setError('');try{const v=await request(next);setState(v.state);if(next==='ready'||v.state==='break'){setCall('idle');setClient(null);}window.dispatchEvent(new Event('cmcalls-work-updated'));}catch(e){setError(e instanceof Error?e.message:'Не удалось изменить состояние');}finally{setBusy(false);}
 }
 async function answer(){try{await phone.current?.answer();}catch{setError('Не удалось принять звонок. Проверьте доступ к микрофону.');}}
 async function hangup(){try{await phone.current?.hangup();}catch{setError('Не удалось завершить звонок. Проверьте соединение.');}}
 async function echo(){setBusy(true);setError('');try{const v=await request('break');setState(v.state);if(v.state==='busy')throw Error('call active');await phone.current?.call('sip:echo@crm.smanalytics.ru');setCall('talking');}catch{setError('Проверка звука недоступна');}finally{setBusy(false);}}
 const live=call==='ringing'||call==='talking';
 if(impersonation)return null;
 const panel=<aside className="cm-browser-phone" aria-label="Гарнитура CMCalls">
  <header role="status" aria-live="polite"><Headphones size={18}/><strong>CMCalls</strong><span>{!connected?'Не подключён':live?'Звонок':call==='processing'||state==='processing'?'Постобработка':state==='ready'?'Готов':'Перерыв'}</span></header>
  {client&&<div><b>{client.name}</b><p>{client.phone}</p><p>{typeof client.address==='string'?client.address:''}</p></div>}
  {error&&<p role="alert">{error}</p>}
  {!connected?<button type="button" className="primary" disabled={busy} onClick={()=>void connect()}>{busy?'Подключение…':'Подключить гарнитуру'}</button>:<>
   <div className="action-buttons">
    {!live&&<><button type="button" className="primary" disabled={busy||state==='busy'} onClick={()=>void change('ready')}>{call==='processing'?'Готов':'Готов'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>void change('break')}>Перерыв</button></>}
    {call==='ringing'&&<button type="button" className="primary" onClick={()=>void answer()}><Phone size={16}/>Принять</button>}
    {live&&<button type="button" className="secondary" onClick={()=>void hangup()}><PhoneOff size={16}/>Завершить</button>}
    {call==='talking'&&<button type="button" className="secondary" onClick={()=>{if(muted)phone.current?.unmute();else phone.current?.mute();setMuted(!muted);}}>{muted?<MicOff size={16}/>:<Mic size={16}/>}</button>}
   </div>
   {live&&<button type="button" className="secondary" onClick={()=>void audio.current?.play().then(()=>setError('')).catch(()=>setError('Браузер блокирует звук'))}>Включить звук</button>}
   {!live&&<div className="action-buttons"><button type="button" className="secondary" disabled={busy||state==='busy'} onClick={()=>void echo()}>Проверить звук</button><button type="button" className="secondary" onClick={()=>void disconnect()}>Отключить</button></div>}
   {!live&&note&&<small>{note}</small>}
  </>}
 </aside>;
 return <><audio ref={audio} autoPlay data-crm-call={(live||state==="busy")||undefined}/>{dock?createPortal(panel,dock):panel}</>;
}
