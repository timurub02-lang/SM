'use client';
import {useImpersonationSession} from './impersonation-session';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Phone,PhoneOff,Headphones,Mic,MicOff} from 'lucide-react';
import type {SimpleUser} from 'sip.js/lib/platform/web';
import {OktellPilotCall} from './oktell-pilot-call';
import {setCallMicrophoneMuted} from '@/lib/call-microphone';
type Config={username:string;authorizationUsername:string;password:string;domain:string;token:string;registered:boolean;error?:string};
type Route='mts'|'beeline'|'sk'|'cmcalls';
type CallTarget={mode:'client';clientId:string;phoneKey?:string}|{mode:'order';orderId:string;phoneKey?:string}|{mode:'incoming';incomingId:string};
type PhoneState={routeBusy:boolean;acquire:(route:Route)=>boolean;release:(route:Route)=>void;ready:boolean;busy:boolean;working:boolean;message:string;connect:()=>Promise<void>;disconnect:()=>Promise<void>;call:(target:CallTarget,onCompleted?:()=>void)=>Promise<void>;tone:()=>void};
async function bounded<T>(work:Promise<T>,message:string,ms=15000):Promise<T>{
 let timer:ReturnType<typeof setTimeout>;
 try{return await Promise.race([work,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms);})]);}finally{clearTimeout(timer!);}
}
const Context=createContext<PhoneState|null>(null);
export const useOktellPhone=()=>useContext(Context);
export function OktellPhone({children}:{children:ReactNode}){const mode=useImpersonationSession();return mode?<Context.Provider value={null}>{children}</Context.Provider>:<ConnectedOktellPhone>{children}</ConnectedOktellPhone>;}
function ConnectedOktellPhone({children}:{children:ReactNode}){
 const route=useRef<Route|null>(null),[routeBusy,setRouteBusy]=useState(false);
 function acquire(value:Route){if(route.current)return false;route.current=value;setRouteBusy(true);return true;}
 function release(value:Route){if(route.current===value){route.current=null;setRouteBusy(false);}}
 const [incoming,setIncoming]=useState(false),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[working,setWorking]=useState(false),[message,setMessage]=useState('Гарнитура не подключена'),[muted,setMuted]=useState(false),[host,setHost]=useState<HTMLElement|null>(null);
 const tab=useRef(''),phone=useRef<SimpleUser|null>(null),audio=useRef<HTMLAudioElement>(null),domain=useRef(''),locked=useRef(false),active=useRef(false),generation=useRef(0);
 const inbound=useRef(false);
 const completion=useRef<(()=>void)|undefined>(undefined),answered=useRef(false);
 async function api(action:string,target?:CallTarget){
  if(!tab.current)tab.current=crypto.randomUUID();
  const r=await fetch('/api/oktell-phone',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,tab:tab.current,...target}),signal:AbortSignal.timeout(25000),keepalive:action==='disconnect'}),c=await r.json() as Config;
  if(!r.ok)throw Error(c.error||'Нет связи с Oktell');return c;
 }
 async function sync(){try{const c=await api('heartbeat');if(!c.registered&&phone.current){setReady(false);setMessage('Регистрация телефона потеряна. Отключите и подключите гарнитуру заново.');}window.dispatchEvent(new Event('crm-call-updated'));}catch{setReady(false);setMessage('Связь с Oktell потеряна. Подключите гарнитуру заново.');}}
 async function disconnect(){
  generation.current++;setReady(false);setWorking(true);locked.current=true;
  const p=phone.current;phone.current=null;
  try{if(active.current)await p?.hangup();await sync();await bounded(p?.unregister()||Promise.resolve(),'Отключение телефона заняло слишком много времени',5000);}catch{}finally{try{await p?.disconnect();}catch{}}
  active.current=false;release('mts');setBusy(false);setMuted(false);
  try{await api('disconnect');setMessage('Гарнитура отключена');}catch(e){setMessage(e instanceof Error?e.message:'Не удалось завершить сеанс');}finally{locked.current=false;setWorking(false);}
 }
 async function connect(){
  if(locked.current||active.current||ready)return;if(phone.current)await disconnect();locked.current=true;setWorking(true);const run=++generation.current;
  try{
   if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Error('Откройте CRM по HTTPS в Chrome или Edge');
   setMessage('Разрешите доступ к микрофону');await bounded(navigator.mediaDevices.getUserMedia({audio:true,video:false}).then(stream=>{stream.getTracks().forEach(t=>t.stop());}),'Микрофон не ответил. Разрешите доступ в Chrome и нажмите «Подключить гарнитуру» ещё раз.');if(run!==generation.current)return;
   const c=await api('connect');if(run!==generation.current){await api('disconnect');return;}domain.current=c.domain;
   const {SimpleUser}=await import('sip.js/lib/platform/web');
   let registered:()=>void=()=>{},rejected:(error:Error)=>void=()=>{};
   const registration=new Promise<void>((resolve,reject)=>{registered=resolve;rejected=reject;});void registration.catch(()=>{});
   const p=new SimpleUser(`wss://${location.host}/oktell-phone/ws?token=${encodeURIComponent(c.token)}`,{
    aor:`sip:${c.username}@${c.domain}`,reconnectionAttempts:0,
    userAgentOptions:{authorizationUsername:c.authorizationUsername,authorizationPassword:c.password,logLevel:'error',logConfiguration:false,sessionDescriptionHandlerFactoryOptions:{peerConnectionConfiguration:{iceServers:[]}}},
    media:{constraints:{audio:true,video:false},remote:{audio:audio.current!}},
    delegate:{onCallReceived(){if(run!==generation.current||active.current||!acquire('mts')){void p.decline();return;}active.current=true;inbound.current=true;answered.current=false;setBusy(true);setIncoming(true);setMessage('Т1 · клиент на линии. Примите звонок.');void sync();},onRegistered(){registered();if(run===generation.current){setReady(true);setMessage('Гарнитура подключена к Oktell. Звонок ещё не начат.');}},onUnregistered(){setReady(false);},onCallAnswered(){setIncoming(false);answered.current=inbound.current;setMessage(inbound.current?'Вы приняли вызов Т1':'Гарнитура подключена к АТС. Ответ абонента не подтверждён.');void audio.current?.play().catch(()=>setMessage('Нажмите «Включить звук»'));void sync();},onCallHangup(){setIncoming(false);active.current=false;release('mts');setBusy(false);setMuted(false);setMessage('Звонок завершён');const done=completion.current;completion.current=undefined;void sync().then(()=>{if(answered.current)done?.();});},onServerDisconnect(){if(run===generation.current){setReady(false);active.current=false;release('mts');setBusy(false);phone.current=null;rejected(Error('Соединение с Oktell прервано. Нажмите «Подключить гарнитуру» для восстановления.'));setMessage('Соединение с Oktell прервано. Нажмите «Подключить гарнитуру» для восстановления.');}}}
   });
   phone.current=p;setMessage('Подключаем телефон к Oktell…');await bounded(p.connect(),'Oktell не ответил. Попробуйте подключить гарнитуру ещё раз.');if(run!==generation.current){await p.disconnect();return;}await bounded(p.register({requestDelegate:{onReject(r){rejected(Error(`Oktell отклонил регистрацию (${r.message.statusCode}). Попробуйте подключить гарнитуру ещё раз.`));}}}),'Oktell не ответил при регистрации. Попробуйте подключить гарнитуру ещё раз.');await bounded(registration,'Oktell не подтвердил регистрацию. Попробуйте подключить гарнитуру ещё раз.');
  }catch(e){generation.current++;const p=phone.current;phone.current=null;try{await p?.disconnect();await api('disconnect');}catch{}setReady(false);setMessage(e instanceof Error&&e.name==='NotAllowedError'?'Разрешите доступ к микрофону для CRM в настройках браузера.':e instanceof Error&&e.name==='NotFoundError'?'Подключите гарнитуру: микрофон не найден.':e instanceof Error?e.message:'Не удалось подключить гарнитуру');}
  finally{locked.current=false;setWorking(false);}
 }
 async function call(target:CallTarget,onCompleted?:()=>void){
  if(locked.current||active.current||!phone.current||!ready||!acquire('mts'))return;locked.current=true;active.current=true;setBusy(true);setMuted(false);setMessage('Подготовка вызова…');completion.current=onCompleted;answered.current=false;inbound.current=false;
  try{
   const c=await api('call',target) as Config&{callId:string;destination:string};
   await phone.current.call(`sip:${c.destination}@${domain.current}`,{earlyMedia:true,extraHeaders:[`X-CRM-Call-ID: ${c.callId}`]},{requestDelegate:{onProgress(){setMessage('Идёт вызов…');},onReject(r){active.current=false;release('mts');setBusy(false);setMessage(`Звонок не состоялся (ответ ${r.message.statusCode})`);void sync();}}});
   window.dispatchEvent(new Event('crm-call-updated'));
  }catch(e){active.current=false;release('mts');setBusy(false);setMessage(e instanceof Error?e.message:'Не удалось начать вызов');void sync();}finally{locked.current=false;}
 }
 function tone(){const ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain();gain.gain.value=.08;osc.frequency.value=440;osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.4);osc.onended=()=>void ctx.close();}
 useEffect(()=>{const timer=setInterval(()=>{if(phone.current)void sync();},15000);return()=>{generation.current++;clearInterval(timer);void phone.current?.disconnect().catch(()=>{});if(tab.current)void api('disconnect').catch(()=>{});};},[]);
 useEffect(()=>{if(!busy){setHost(null);return;}const place=()=>{const dialogs=Array.from(document.querySelectorAll<HTMLElement>('[data-slot="dialog-content"]')).filter(e=>e.getAttribute('data-state')!=='closed'&&e.getClientRects().length);const d=dialogs.at(-1);setHost(d?.querySelector<HTMLElement>('[data-slot="dialog-header"]')||d||document.body);};place();const observer=new MutationObserver(place);observer.observe(document.body,{childList:true,subtree:true});const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>{observer.disconnect();window.removeEventListener('beforeunload',warn);};},[busy]);
 return <Context.Provider value={{routeBusy,acquire,release,ready,busy,working,message,connect,disconnect,call,tone}}>{children}<OktellPilotCall connected={ready}/><audio ref={audio} autoPlay/>{busy&&host&&createPortal(<section className="browser-call-dock" aria-label="Звонок через Oktell"><div className="browser-call-summary"><strong><Phone size={16}/>Звонок через МТС</strong><span role="status">{message}</span></div><div className="browser-call-controls">{incoming&&<button className="primary" onClick={()=>void phone.current?.answer().catch(()=>setMessage('Не удалось принять звонок'))}>Принять Т1</button>}<button className="secondary" onClick={()=>void audio.current?.play()}>Включить звук</button><button className="secondary" aria-pressed={muted} onClick={()=>{if(phone.current)setMuted(setCallMicrophoneMuted(phone.current,!muted));}}>{muted?<MicOff size={18}/>:<Mic size={18}/>}Микрофон</button><button className="primary phone-hangup" onClick={()=>void (incoming?phone.current?.decline():phone.current?.hangup())?.catch(()=>setMessage('Не удалось завершить звонок. Отключите гарнитуру.'))}><PhoneOff size={18}/>Завершить звонок</button></div></section>,host)}</Context.Provider>;
}
export function OktellPhonePanel(){const p=useOktellPhone();if(!p)return null;return <div className="stack" style={{padding:'16px 0'}}><strong style={{display:'flex',alignItems:'center',gap:8}}><Headphones size={18}/> Гарнитура · Oktell</strong><p role="status">{p.message}</p><div className="action-buttons"><button className="primary" disabled={p.working||p.ready||p.routeBusy} aria-busy={p.working&&!p.ready} style={{cursor:p.ready?"default":p.working?"wait":p.routeBusy?"not-allowed":"pointer"}} onClick={()=>void p.connect()}>{p.ready?"✓ Гарнитура подключена":p.working?"Подождите…":"Подключить гарнитуру"}</button><button className="secondary" disabled={p.working||p.routeBusy} onClick={()=>void p.disconnect()}>Отключить</button><button className="secondary" onClick={p.tone}>Проверить наушники</button></div><p className="muted">В Chrome выберите «Разрешить при нахождении на сайте» для микрофона. На этом же адресе CRM разрешение обычно сохраняется. «Проверить наушники» проигрывает короткий сигнал без звонка.</p><p className="muted">Откройте доступную вам карточку клиента. Нажмите «Позвонить», чтобы начать вызов через Билайн. Гарнитура подключится автоматически. Запись Т1 появляется после завершения звонка в истории клиента. При вызове Т1 нажмите «Принять Т1», а после разговора сохраните результат.</p></div>;}
