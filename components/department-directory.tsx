'use client';
import {createContext,useContext,useState,type ReactNode} from 'react';
import {departments} from '@/lib/department-directory';

const Directory=createContext({departments,add:(_prefix:string)=>{}});
export function DepartmentProvider({initial,children}:{initial:Record<string,string>;children:ReactNode}){
 const [list,setList]=useState(initial);
 return <Directory.Provider value={{departments:list,add:prefix=>setList(previous=>({...previous,[prefix]:prefix}))}}>{children}</Directory.Provider>;
}
export const useDepartments=()=>useContext(Directory).departments;

export function CreateDepartment({actorId,onSelect}:{actorId:string;onSelect:(prefix:string)=>void}){
 const {add}=useContext(Directory);
 const [open,setOpen]=useState(false),[prefix,setPrefix]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function save(){
  if(busy||!prefix.trim())return;
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/departments?actorId='+encodeURIComponent(actorId),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefix})});
   const data=await response.json() as {prefix:string;error?:string};
   if(!response.ok)throw Error(data.error||'Не удалось создать отдел');
   add(data.prefix);onSelect(data.prefix);setOpen(false);setPrefix('');
  }catch(e){setError(e instanceof Error?e.message:'Не удалось создать отдел');}finally{setBusy(false);}
 }
 if(!open)return <button type="button" className="text-button" onClick={()=>setOpen(true)}>+ Создать отдел</button>;
 return <div className="stack"><label className="field"><span>Префикс нового отдела</span><input autoFocus maxLength={31} value={prefix} placeholder="Например, NOV_" onChange={e=>setPrefix(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void save();}}}/></label>{error&&<p role="alert">{error}</p>}<div className="toolbar"><button type="button" className="secondary" disabled={busy||!prefix.trim()} onClick={()=>void save()}>Создать отдел</button><button type="button" className="text-button" disabled={busy} onClick={()=>{setOpen(false);setError('');}}>Отмена</button></div></div>;
}
