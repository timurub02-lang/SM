import {useEffect,useRef,useState} from "react";
import {Trophy} from "lucide-react";
import {confetti} from "./winter-confetti";

const wishes=[
 "Отличное начало! Так держать!",
 "Пусть сегодня будет ещё много поводов для радости!",
 "Первая есть! Желаем новых рекордов!",
 "Прекрасный старт! Пусть дальше будет ещё легче!",
 "Пусть этот успех задаст настроение на весь день!",
 "Браво! Желаем щедрых клиентов и добрых слов!",
 "Удача на вашей стороне! Продолжайте в том же духе!",
 "Хороший задел на сегодня. Вперёд за следующей!",
 "Пусть каждый разговор приносит радость!",
 "Так держать! Пусть смена пролетит легко!",
 "Счёт открыт! Желаем отличных результатов!",
 "Здорово! Пусть сегодня всё складывается удачно!",
 "Первый успех сегодня уже в копилке!",
 "Пусть дальше будет ещё больше приятных сюрпризов!",
 "Есть повод улыбнуться! Отличная работа!",
 "Желаем ещё много таких удачных разговоров!",
 "Хорошее начало большого дня!",
 "Пусть следующая продажа не заставит себя ждать!",
 "Вот это старт! Желаем лёгкой смены!",
 "Пусть этот день запомнится новыми победами!",
 "Ура! Пора загадывать следующий рекорд!",
 "Отличный результат! Успехов до конца смены!",
 "Пусть хороших новостей сегодня будет ещё больше!",
 "Блестящее начало! Желаем вдохновения!",
];

export function WinterSale({actor,name,enabled}:{actor:string;name:string;enabled:boolean}){
 const [day,setDay]=useState("");
 const canvas=useRef<HTMLCanvasElement>(null);
 const seen=useRef("");
 useEffect(()=>{
   let active=true;
   const key="crm:winter-sale:2027:"+actor;
   function receive(event:Event){
     const data=(event as CustomEvent).detail;
     if(data?.actor!==actor || document.hidden || !/^\d{4}-\d\d-\d\d$/.test(data.day))return;
     function claim(){
       if(!active || seen.current===data.day)return;
       try{
         if(localStorage.getItem(key)===data.day)return;
         localStorage.setItem(key,data.day);
       }catch{ /* Keep the per-tab guard if storage is disabled. */ }
       seen.current=data.day;
       if(enabled)setDay(data.day);
     }
     if(navigator.locks)void navigator.locks.request(key,claim).catch(claim);
     else claim();
   }
   window.addEventListener("crm-winter-sale",receive);
   return ()=>{active=false;window.removeEventListener("crm-winter-sale",receive);};
 },[actor,enabled]);

 useEffect(()=>{
   if(!enabled){setDay("");return;}
   if(!day || !canvas.current)return;
   const stop=confetti(canvas.current);
   const timer=setTimeout(()=>setDay(""),3000);
   return ()=>{clearTimeout(timer);stop?.();};
 },[day,enabled]);

 if(!day || !enabled)return null;
 const [first,second]=name.split(/\s+/);
 const index=Math.floor(Date.parse(day)/86400000)%wishes.length;
 return <>
   <canvas ref={canvas} aria-hidden="true" className="winter-confetti"/>
   <div role="status" className="winter-greeting winter-sale">
     <Trophy aria-hidden="true" size={38}/>
     <div><strong>{second??first}, с первой продажей за день!</strong>{wishes[index]}</div>
   </div>
 </>;
}
