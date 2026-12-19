"use client";

import {createContext, memo, useContext, useEffect, useRef, useState, type ReactNode} from "react";
import {Snowflake} from "lucide-react";
import {paintWinter} from "./winter-art";
import "./winter.css";

const day = 86400000;
const year = Date.parse("2027-01-01T00:00:00+03:00");
const end = year + 10 * day;
const Winter = createContext<{days:number; enabled:boolean; toggle:()=>void} | null>(null);

export function WinterSeason({actor,children}:{actor:string; children:ReactNode}) {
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
  return <Winter.Provider value={days===null?null:{days,enabled,toggle}}>{children}</Winter.Provider>;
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
