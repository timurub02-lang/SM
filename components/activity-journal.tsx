"use client";
import {useEffect,useState} from 'react';
import {journalAction} from '../lib/journal-action';
import {ChevronDown,History} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from './ui/dialog';
import {stamp,type State,type Employee,type Event} from '../lib/crm';
type CallEntry={id:string;at:string;type:'order'|'client';target:string;text:string};
type Visit={id:string;at:string;type:'order'|'client';target:string};
export function ActivityJournal({state,actor,detail,onOpen}:{state:State;actor:Employee;detail:{type:'order'|'client';id:string}|null;onOpen:(target:{type:'order'|'client';id:string})=>void}){
 const [open,setOpen]=useState(false),[visits,setVisits]=useState<Visit[]>([]),[selectedId,setSelectedId]=useState(actor.id);
 const selected=actor.role==='admin'?(state.employees.find(e=>e.id===selectedId)||actor):actor;
 const ownJournal=selected.id===actor.id;
 const [calls,setCalls]=useState<CallEntry[]>([]),[callsError,setCallsError]=useState(''),[callsLoading,setCallsLoading]=useState(false);
 useEffect(()=>{setCalls([]);setCallsError('');if(!open||actor.role!=='admin')return;const controller=new AbortController();setCallsLoading(true);fetch('/api/call-history?employeeId='+encodeURIComponent(selected.id),{signal:controller.signal}).then(async r=>{const data=await r.json() as {calls?:CallEntry[];error?:string};if(!r.ok)throw Error(data.error||'Не удалось загрузить звонки');setCalls(data.calls||[]);}).catch(e=>{if(!controller.signal.aborted)setCallsError(e.message);}).finally(()=>{if(!controller.signal.aborted)setCallsLoading(false);});return()=>controller.abort();},[open,actor.role,selected.id]);

 const [remoteActions,setRemoteActions]=useState<Event[]>([]),[actionsError,setActionsError]=useState(''),[actionsLoading,setActionsLoading]=useState(false);
 useEffect(()=>{if(!open||!state.historyRemote)return;const abort=new AbortController();setActionsLoading(true);setActionsError('');setRemoteActions([]);fetch('/api/crm/history?'+new URLSearchParams({employeeId:selected.id,page:'0'}),{signal:abort.signal}).then(async r=>{const d=await r.json() as {rows:Event[];error?:string};if(!r.ok)throw Error(d.error||'Не удалось загрузить журнал');setRemoteActions(d.rows||[]);}).catch(e=>{if(!abort.signal.aborted)setActionsError(e.message);}).finally(()=>{if(!abort.signal.aborted)setActionsLoading(false);});return()=>abort.abort();},[open,state.historyRemote,selected.id,state.events]);
 const key='crm-journal:'+actor.id;
 useEffect(()=>{try{const data=JSON.parse(localStorage.getItem(key)||'[]');setVisits(Array.isArray(data)?data.filter(v=>v&&typeof v.id==='string'&&typeof v.target==='string'&&['order','client'].includes(v.type)&&Number.isFinite(Date.parse(v.at))).slice(0,50):[]);}catch{setVisits([]);}},[key]);
 useEffect(()=>{if(!detail)return;setVisits(previous=>{const next=[{id:crypto.randomUUID(),at:new Date().toISOString(),type:detail.type,target:detail.id},...previous.filter(v=>v.type!==detail.type||v.target!==detail.id)].slice(0,50);try{localStorage.setItem(key,JSON.stringify(next));}catch{}return next;});},[key,detail?.type,detail?.id]);
 const allowed=(type:string,id:string)=>{const order=type==='order'?state.orders.find(o=>o.id===id):undefined;const client=state.clients.find(c=>c.id===(order?.clientId||id));if(type==='order'&&!order||!client)return false;const owner=order?.manager||client.owner;return actor.role==='operator'?owner===actor.id:actor.role==='department_head'?!!actor.department&&state.employees.some(e=>e.id===owner&&e.role==='operator'&&e.department===actor.department):true;};
 const actions=(state.historyRemote?remoteActions:state.events).filter(e=>e.actorId===selected.id||!e.actorId&&(e.actor===selected.login||e.actor.endsWith(' · от имени '+selected.name))).map(e=>({id:e.id,at:e.at,type:e.orderId?'order' as const:'client' as const,target:e.orderId||e.clientId,text:journalAction(e.text,actor.role)}));
 const rows=[...(ownJournal?visits:[]).map(v=>({...v,text:v.type==='order'?'Просмотр карточки заказа':'Просмотр карточки клиента'})),...actions,...calls].filter(r=>allowed(r.type,r.target)).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,50);
 const employeeLabel=(e:Employee)=>(e.alias||e.name)+(e.login?` · ${e.login}`:'');
 return <>
  <button className="secondary" onClick={()=>setOpen(true)}><History size={18}/>Журнал</button>
  <Dialog open={open} onOpenChange={setOpen}>
   <DialogContent className="form-dialog activity-journal">
    <DialogHeader>
     <DialogTitle>{actor.role==='admin'?'Журнал сотрудников':'Мой журнал'}</DialogTitle>
     <DialogDescription>
      Последние 50 записей. Нажмите на запись, чтобы открыть карточку.{' '}
      {ownJournal?'Ваши просмотры сохраняются только в этом браузере.':'Видны только сохранённые изменения и звонки из CRM.'}
     </DialogDescription>
    </DialogHeader>
    {actor.role==='admin'&&<label className="field journal-employee">
     Сотрудник
     <span className="journal-select">
      <select className="pick" aria-label="Сотрудник в журнале" title={employeeLabel(selected)}
       value={selected.id} onChange={e=>setSelectedId(e.target.value)}>
       {state.employees.map(e=><option key={e.id} value={e.id}>{employeeLabel(e)}</option>)}
      </select>
      <ChevronDown size={16} aria-hidden="true"/>
     </span>
    </label>}
    <div className="journal-timeline" key={selected.id}>
     {actionsLoading&&<p role="status">Загрузка журнала…</p>}
     {actionsError&&<p role="alert">{actionsError}</p>}
     {callsLoading&&<p className="muted">Загружаем звонки…</p>}
     {callsError&&<p role="alert">{callsError}</p>}
     {rows.map(r=>{
      const order=r.type==='order'?state.orders.find(o=>o.id===r.target):undefined;
      const client=state.clients.find(c=>c.id===(order?.clientId||r.target));
      const [headline,...lines]=r.text.split(/\r?\n/);
      if(lines[0]===`Статус: ${headline}`)lines.shift();
      return <button className="journal-entry" key={r.id} onClick={()=>{setOpen(false);onOpen({type:r.type,id:r.target});}}>
       <span className="journal-heading">
        <span className="journal-action">{headline}</span>
        <small>{stamp(r.at)}</small>
       </span>
       <span className="journal-client">{client?.name}{order?` · ${order.id}`:''}</span>
       {!!lines.length&&<span className="journal-details">{lines.join('\n')}</span>}
      </button>;
     })}
     {!rows.length&&!callsLoading&&!callsError&&!actionsLoading&&!actionsError&&<p className="muted">
      {ownJournal?'Пока нет действий. Открытые карточки и сохранённые изменения появятся здесь.':'У этого сотрудника пока нет сохранённых действий или звонков.'}
     </p>}
    </div>
   </DialogContent>
  </Dialog>
 </>;
}
