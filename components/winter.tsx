"use client";

import {createContext, memo, useContext, useEffect, useRef, useState, type ReactNode} from "react";
import {WinterSale} from "./winter-sale";
import {Snowflake} from "lucide-react";
import {paintWinter} from "./winter-art";
import "./winter.css";

const day = 86400000;
const year = Date.parse("2027-01-01T00:00:00+03:00");
const end = year + 10 * day;
const Winter = createContext<{days:number; enabled:boolean; toggle:()=>void} | null>(null);

export function WinterSeason({actor,name,children}:{actor:string; name:string; children:ReactNode}) {
  const key = "crm:winter:2027:" + actor;
  const [days,setDays] = useState<number|null>(null);
  const [enabled,setEnabled] = useState(true);

  useEffect(()=>{
    if (Date.now() >= end) return;
    let timer:number;
    function tick(){
      clearTimeout(timer);
      const now = Date.now();
      const left = Math.ceil((year-now)/day);
      setDays(now >= end ? null : left);
      if(now < end) timer = window.setTimeout(tick, year-(left-1)*day-now);
    }
    function sync(){
      try { setEnabled(localStorage.getItem(key)!=="off"); } catch { /* session only */ }
    }
    tick();
    sync();
    window.addEventListener("storage",sync);
    window.addEventListener("pageshow",tick);
    document.addEventListener("visibilitychange",tick);
    return ()=>{
      clearTimeout(timer);
      window.removeEventListener("storage",sync);
      window.removeEventListener("pageshow",tick);
      document.removeEventListener("visibilitychange",tick);
    };
  },[key]);

  function toggle(){
    setEnabled(!enabled);
    try { localStorage.setItem(key, enabled?"off":"on"); } catch { /* session only */ }
  }
  return <Winter.Provider value={days===null?null:{days,enabled,toggle}}>
    {children}
    {days!==null && enabled && <Snowfall/>}
    {days!==null && name.trim() && <WinterSale key={"sale:"+actor} actor={actor} enabled={enabled} name={name.trim()}/>}
    {days!==null && enabled && name.trim() && <WinterGreeting key={actor} actor={actor} name={name.trim()}/>}
  </Winter.Provider>;
}

export function WinterToggle(){
  const winter = useContext(Winter);
  if(!winter) return null;
  const title = (winter.enabled?"Отключить":"Включить")+" новогоднее оформление";
  return <button type="button" className="icon-button winter-toggle" aria-pressed={winter.enabled}
    aria-label={title} title={title} onClick={winter.toggle}><Snowflake size={18}/></button>;
}

export function WinterHat(){
  const winter = useContext(Winter);
  return winter?.enabled ? HAT : null;
}

// Build once per mount. CSS moves the particles without React updates or a JS frame loop.
const Snowfall = memo(function Snowfall(){
  const layer=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const node=layer.current!;
    function pause(){node.classList.toggle("paused",document.hidden);}
    pause();
    document.addEventListener("visibilitychange",pause);
    return ()=>document.removeEventListener("visibilitychange",pause);
  },[]);

  const memory=(navigator as Navigator & {deviceMemory?:number}).deviceMemory;
  const light=navigator.hardwareConcurrency<=4 || (memory!==undefined && memory<=4);
  let seed=992;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  return <div ref={layer} className="winter-snow" aria-hidden="true">
    {Array.from({length:light?48:96},(_,i)=>{
      const star=i%3===0;
      const size=star?10+random()*9:2+random()*3;
      const seconds=star?11+random()*7:14+random()*10;
      const style={
        left:((i*37%96)+random())/96*100+"%",
        width:size,height:size,opacity:star ? .44+random()*.24 : .55+random()*.32,
        animationDuration:seconds+"s",
        animationDelay:-seconds*((i*53%96)+random())/96+"s",
        "--sway":(12+random()*30)+"px",
      };
      return star ? <svg key={i} style={style} viewBox="-10 -10 20 20" fill="none"
        stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" focusable="false">
        <path d="M0 -9V9 M-2.7 -6.4L0 -4l2.7 -2.4 M-2.7 6.4L0 4l2.7 2.4"/>
        {[60,120].map(angle=><path key={angle} transform={`rotate(${angle})`}
          d="M0 -9V9 M-2.7 -6.4L0 -4l2.7 -2.4 M-2.7 6.4L0 4l2.7 2.4"/>)}
      </svg> : <i key={i} style={style}/>;
    })}
  </div>;
});

const Landscape = memo(function Landscape({village,days}:{village:boolean;days:number}){
  const canvas = useRef<HTMLCanvasElement>(null);
  const effects = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const layer = effects.current!;
    const n = Math.abs(days)%100;
    const suffix = n>=11 && n<=14 ? "дней" : n%10===1 ? "день" : [2,3,4].includes(n%10) ? "дня" : "дней";
    paintWinter(canvas.current!,layer,village,days>0 ? days+" "+suffix : "");
    function pause(){ layer.classList.toggle("paused",document.hidden); }
    pause();
    document.addEventListener("visibilitychange",pause);
    return ()=>{
      document.removeEventListener("visibilitychange",pause);
      layer.replaceChildren();
    };
  },[village,days]);
  return <div aria-hidden="true" className={village?"winter-village":"winter-pine"}>
    <canvas ref={canvas}/><div ref={effects}/>
  </div>;
});

export function WinterArt({village=false}){
  const winter = useContext(Winter);
  return winter?.enabled ? <Landscape village={village} days={village?winter.days:0}/> : null;
}

const HAT = <svg aria-hidden="true" className="winter-hat" viewBox="0 0 60 40"><path fill="#cf203c" d="M9 29Q20 -15 53 28L46 30Q37 17 36 27"/><path fill="#fa4660" d="M11 27Q20 4 35 12Q24 10 21 27"/><g stroke="#d4dfef" fill="white"><rect x="5" y="23" width="36" height="10" rx="5"/><circle cx="51" cy="31" r="7"/></g></svg>;

const wishes = [
  "Пусть сегодня будет много хороших новостей!",
  "Тёплых разговоров и отличного настроения!",
  "Пусть день пройдёт легко и порадует результатами!",
  "Удачного дня и приятных сюрпризов!",
  "Пусть сегодня всё задуманное получится!"
];

function WinterGreeting({actor,name}:{actor:string; name:string}){
  const [message,setMessage] = useState<{hello:string; wish:string}|null>(null);
  useEffect(()=>{
    const key = "crm:winter-greeting:2027:" + actor;
    let timer:number;
    function welcome(){
      if(document.hidden) return;
      document.removeEventListener("visibilitychange",welcome);
      const now = Date.now();
      if(now >= end) return;
      const moscow = new Date(now + 3*3600000);
      const date = moscow.toISOString().slice(0,10);
      try {
        if(localStorage.getItem(key)===date) return;
        localStorage.setItem(key,date);
      } catch {
        // Skip the greeting if daily deduplication is unavailable.
        return;
      }
      const hour = moscow.getUTCHours();
      const hello = hour<5 ? "Здравствуйте" : hour<12 ? "Доброе утро" : hour<18 ? "Добрый день" : "Добрый вечер";
      const index = Math.floor(moscow.getTime()/day) % wishes.length;
      const wish = now>=year ? "С Новым 2027 годом! "+wishes[index] : "С наступающим! "+wishes[index];
      setMessage({hello,wish});
      timer = window.setTimeout(()=>setMessage(null), 5500);
    }
    // Defer the storage write until React has committed a visible mount.
    const pending = window.setTimeout(()=>{
      if(document.hidden) document.addEventListener("visibilitychange",welcome);
      else welcome();
    });
    return ()=>{
      clearTimeout(pending);
      document.removeEventListener("visibilitychange",welcome);
      clearTimeout(timer);
    };
  },[actor]);
  if(!message) return null;
  // The employee form stores ФИО in surname, given name, patronymic order.
  const [first, second] = name.split(/\s+/);
  const givenName = second ?? first;
  return <div className="winter-greeting" role="status">
    <strong><span aria-hidden="true">🎅 </span>{message.hello}, {givenName}!</strong>
    {message.wish}
  </div>;
}
