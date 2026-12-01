"use client";
import {useEffect,useState,useId} from 'react';

export type CRMCallsEmployeeChange={name:string;revision:string};
export function EmployeeCRMCalls({employeeId,actorId,onChange,busy=false}:{employeeId?:string;actorId:string;onChange:(value:CRMCallsEmployeeChange|undefined)=>void;busy?:boolean}){
 const [revision,setRevision]=useState<string|null>(null),[users,setUsers]=useState<{id:string;name:string}[]>([]),[name,setName]=useState(''),[original,setOriginal]=useState(''),[message,setMessage]=useState('');
 const listId=useId(),endpoint='/api/crmcalls-employee?actorId='+encodeURIComponent(actorId);
 useEffect(()=>{if(!employeeId)return;let cancelled=false;void fetch(endpoint+'&employeeId='+encodeURIComponent(employeeId)).then(async r=>{
  const v:any=await r.json();if(!r.ok)throw Error(v.error||'Не удалось загрузить CRMCalls');
  if(cancelled)return;setRevision(v.revision);setUsers(v.users);setName(v.name);setOriginal(v.name);
 }).catch(e=>{if(!cancelled)setMessage(e.message);});return ()=>{cancelled=true;};},[endpoint,employeeId]);
 return <div className="stack" style={{gridColumn:"1 / -1"}}><label className="field"><span>ФИО в CRMCalls</span><input aria-label="ФИО в CRMCalls" list={listId} value={name} placeholder="Точно как в CRMCalls, включая приставку" disabled={!revision||busy} onChange={e=>{const value=e.target.value;setName(value);onChange(value===original?undefined:{name:value,revision:revision!});}}/><datalist id={listId}>{users.map(u=><option key={u.id} value={u.name}/>)}</datalist></label>
  {!employeeId?<p className="muted">Сначала сохраните сотрудника.</p>:null}
  {message&&<p role="status">{message}</p>}
 </div>;
}
