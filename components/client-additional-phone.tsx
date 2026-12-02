'use client';
import {useState} from 'react';
import {normalizePhone,type Client} from '@/lib/crm';
export function ClientAdditionalPhone({client,busy,mutate}:{client:Client;busy:boolean;mutate:(data:any)=>Promise<boolean>}){
 const [phone,setPhone]=useState(''),[saving,setSaving]=useState(false);const disabled=busy||saving;
 return <section className="stack"><h3>Дополнительные номера</h3>{client.linkedPhones?.length?client.linkedPhones.map(n=><div className="action-buttons" key={n}><span>{n}</span><button type="button" className="secondary" disabled={disabled} onClick={()=>mutate({action:'swapClientPhone',id:client.id,version:client.version,phone:n})}>Сделать основным</button></div>):<p className="muted">Дополнительные номера не указаны</p>}<form className="action-buttons" onSubmit={async e=>{e.preventDefault();setSaving(true);try{if(await mutate({action:'addClientPhone',id:client.id,version:client.version,phone}))setPhone('');}finally{setSaving(false);}}}><label className="field"><span>Новый дополнительный номер</span><input type="tel" autoComplete="off" maxLength={100} placeholder="+7…" value={phone} disabled={disabled} onChange={e=>setPhone(e.target.value)}/></label><button type="submit" className="secondary" style={{alignSelf:'flex-end'}} disabled={disabled||!normalizePhone(phone)}>Добавить</button></form></section>;
}
