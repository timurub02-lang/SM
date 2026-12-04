'use client';
import {useEffect,useRef,useState} from 'react';
import {Volume2,VolumeX} from 'lucide-react';
import {Popover,PopoverTrigger,PopoverContent} from '@/components/ui/popover';
import {toast} from 'sonner';
import type {Reminder} from '@/lib/reminders';
import {NotificationPopups} from '@/lib/notification-popups';
import {isIncomingNotification,audibleNotifications} from '@/lib/notification-sections';

function ring(audio:AudioContext,incoming:boolean,percent:number){
 if(!percent)return;
 const scale=percent/100;
 for(const delay of incoming?[0,0.23]:[0]){
  const tone=audio.createOscillator(),volume=audio.createGain();
  const start=audio.currentTime+delay;
  tone.frequency.value=incoming?780:570;
  volume.gain.setValueAtTime(0.002*scale,start);
  volume.gain.exponentialRampToValueAtTime((incoming?0.28:0.18)*scale,start+0.015);
  volume.gain.exponentialRampToValueAtTime(0.002*scale,start+0.16);
  tone.connect(volume).connect(audio.destination);
  tone.start(start);tone.stop(start+0.17);
 }
}

export function NotificationSound({actor,ready,tasks,incoming,refresh}:{actor:string;ready:boolean;tasks:Reminder[];incoming:Reminder[];refresh:()=>Promise<boolean>}){
 const audio=useRef<AudioContext|null>(null),tracker=useRef(new NotificationPopups());
 const preference='crm-notification-sound-enabled:'+actor;
 const volumeKey='crm-notification-volume:'+actor;
 const [percent,setPercent]=useState(0),[running,setRunning]=useState(false);
 const enabled=percent>0;
 const refreshRef=useRef(refresh);refreshRef.current=refresh;
 const leader=useRef(false);
 useEffect(()=>{
  const restore=()=>{try{
   const saved=localStorage.getItem(volumeKey);
   const valid=saved!==null&&/^\d{1,3}$/.test(saved)&&Number(saved)<=200;
   setPercent(valid?Number(saved):localStorage.getItem(preference)==='1'?100:0);
  }catch{}};
  const sync=(event:StorageEvent)=>{if(!event.key||event.key===preference||event.key===volumeKey)restore();};
  restore();window.addEventListener('storage',sync);
  return ()=>window.removeEventListener('storage',sync);
 },[preference,volumeKey]);
 function context(){
  if(!audio.current)audio.current=new AudioContext();
  return audio.current;
 }
 useEffect(()=>()=>{void audio.current?.close();audio.current=null;},[]);
 useEffect(()=>{
  if(!enabled){setRunning(false);return;}
  let ctx:AudioContext;
  try{ctx=context();}catch{return;}
  const update=()=>setRunning(ctx.state==='running');
  // A restored preference cannot override the browser's autoplay policy.
  const resume=()=>{if(ctx.state!=='running')void ctx.resume().catch(()=>{});};
  update();ctx.addEventListener('statechange',update);resume();
  document.addEventListener('click',resume,true);document.addEventListener('keydown',resume,true);
  return ()=>{ctx.removeEventListener('statechange',update);document.removeEventListener('click',resume,true);document.removeEventListener('keydown',resume,true);};
 },[enabled]);
 useEffect(()=>{
  if(!enabled||!running||!navigator.locks)return;
  const controller=new AbortController();
  let release:(()=>void)|undefined;
  // Only the tab holding the lock polls in the background and plays alerts.
  void navigator.locks.request('crm-notification-sound:'+actor,{signal:controller.signal},async()=>{
   leader.current=true;
   const timer=setInterval(()=>{if(document.hidden&&navigator.onLine)void refreshRef.current();},30000);
   await new Promise<void>(resolve=>{release=resolve;});
   clearInterval(timer);leader.current=false;
  }).catch(()=>{if(!controller.signal.aborted){setPercent(0);toast.error('Не удалось включить звук');}});
  return ()=>{controller.abort();release?.();};
 },[enabled,running,actor]);
 useEffect(()=>{
  if(!ready)return;
  const fresh=tracker.current.update(actor,audibleNotifications(tasks,incoming));
  if(!fresh.length||!enabled||!leader.current||audio.current?.state!=='running')return;
  // A newly elected tab can briefly have an older snapshot than the previous leader.
  const key='crm-sounded:'+actor;
  let played=new Set<string>();
  try{played=new Set<string>(JSON.parse(localStorage.getItem(key)||'[]'));}catch{}
  const unheard=fresh.filter(r=>!played.has(r.id));
  if(!unheard.length)return;
  ring(audio.current,unheard.some(r=>isIncomingNotification(r)||!!r.incomingId),percent);
  for(const r of unheard)played.add(r.id);
  try{localStorage.setItem(key,JSON.stringify([...played].slice(-512)));}catch{}
 },[ready,actor,tasks,incoming,enabled,percent]);
 function changeVolume(value:number){
  if(value>0&&!navigator.locks){toast.error('Звук уведомлений недоступен в этом браузере');return;}
  setPercent(value);
  try{localStorage.setItem(volumeKey,String(value));}catch{}
  if(value>0){try{void context().resume().catch(()=>toast.error('Браузер не разрешил включить звук'));}catch{toast.error('Звук недоступен');}}
 }
 async function preview(){
  try{const ctx=context();await ctx.resume();ring(ctx,false,percent);}
  catch{toast.error('Не удалось воспроизвести звук');}
 }
 const label='Громкость уведомлений';
 return <Popover>
  <PopoverTrigger asChild><button type="button" className="secondary" aria-label={label} title={label+' · '+percent+'%'}>{enabled?<Volume2 size={18}/>:<VolumeX size={18}/>}</button></PopoverTrigger>
  <PopoverContent align="end" collisionPadding={12} aria-label={label}>
   <label className="grid gap-3"><span className="flex justify-between gap-2">{label}<strong>{percent}%</strong></span>
    <input type="range" min={0} max={200} step={5} value={percent} aria-label={label} aria-valuetext={percent+'%'} onChange={event=>changeVolume(Number(event.target.value))}/>
   </label>
   <div className="flex justify-between text-xs text-muted-foreground" aria-hidden="true"><span>0%</span><span>100%</span><span>200%</span></div>
   <button type="button" className="secondary mt-3" disabled={!enabled} onClick={()=>void preview()}>Проверить звук</button>
  </PopoverContent>
 </Popover>;
}
