'use client';
import {useEffect,useMemo,useState} from 'react';
import {intercomScope} from '@/lib/courier-intercom';
import type {Order} from '@/lib/crm';
import {toast} from 'sonner';
import {readJsonResponse} from '@/lib/read-json-response';

type Field='intercom'|'note';
type Entry={orderId:string;field:Field;value:string;scope?:string};
const endpoint='/api/courier-notes';
export function useCourierNotes(courierId:string,enabled:boolean,orders:Order[]){
 const context=useMemo(()=>JSON.stringify([courierId,enabled,orders.map(o=>[o.id,intercomScope(o)]).sort()]),[courierId,enabled,orders]);
 const [loaded,setLoaded]=useState('');
 const [entries,setEntries]=useState<Record<string,Partial<Record<Field,Entry>>>>({}),[status,setStatus]=useState<'loading'|'ready'|'error'>('loading'),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!enabled)return;
  const controller=new AbortController();
  setStatus('loading');
  fetch(endpoint,{signal:controller.signal,cache:'no-store'}).then(readJsonResponse<Entry[]>).then(rows=>{
   if(controller.signal.aborted)return;
   const values:typeof entries={};
   for(const row of rows)(values[row.orderId]??={})[row.field]=row;
   setLoaded(context);setEntries(values);setStatus('ready');
  }).catch(()=>{if(!controller.signal.aborted)setStatus('error');});
  return ()=>controller.abort();
 },[context,enabled,attempt]);
 async function save(orderId:string,field:Field,value:string,previous:string,scope?:string){
  await readJsonResponse(await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderId,field,value,previous,scope})}));
  if(field==='intercom')setAttempt(n=>n+1);
  setEntries(current=>({...current,[orderId]:{...current[orderId],[field]:{orderId,field,value,scope}}}));
 }
 return {entries:loaded===context?entries:{},status:loaded!==context&&status==='ready'?'loading':status,save,retry:()=>setAttempt(n=>n+1)};
}

export function CourierPrivateField({orderId,field,notes,scope}:{orderId:string;field:Field;scope?:string;notes:ReturnType<typeof useCourierNotes>}){
 const entry=notes.entries[orderId]?.[field];
 const saved=entry&&entry.scope===scope?entry.value:'';
 const [draft,setDraft]=useState<string|null>(null),[saving,setSaving]=useState(false);
 const intercom=field==='intercom',label=intercom?'Домофон':'Моя заметка';
 const props={value:draft??saved,disabled:saving||notes.status!=='ready',onChange:(event:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>setDraft(event.target.value)};
 async function submit(event:React.FormEvent){
  event.preventDefault();
  if(draft===null||saving)return;
  setSaving(true);
  try{await notes.save(orderId,field,draft.trim(),saved,scope);setDraft(null);toast.success('Сохранено');}
  catch(error){notes.retry();toast.error(error instanceof Error?error.message:'Не удалось сохранить');}
  finally{setSaving(false);}
 }
 return <form className={'courier-private-field '+(intercom?'courier-intercom':'courier-self-note')} onSubmit={submit}>
  <label><b>{label}</b>{!intercom&&<small>Видна только вам</small>}
   {intercom?<input {...props} type="text" autoComplete="off" maxLength={80} placeholder="Код домофона"/>:<textarea {...props} rows={2} maxLength={1000} placeholder="Что важно помнить при доставке"/>}
  </label>
  {notes.status==='error'?<button className="secondary" type="button" onClick={notes.retry}>Повторить загрузку</button>:draft!==null&&draft!==saved&&<button className="secondary" type="submit" disabled={saving}>{saving?'Сохранение…':'Сохранить'}</button>}
 </form>;
}
