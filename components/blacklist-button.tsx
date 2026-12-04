'use client';
import {useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from './ui/dialog';
export function BlacklistButton({busy,save}:{busy:boolean;save:(reason:string)=>Promise<boolean>}){
 const [open,setOpen]=useState(false),[reason,setReason]=useState('');
 return <><button type="button" className="admin-order-mark" disabled={busy} onClick={()=>{setReason('');setOpen(true);}}>ЧС</button><Dialog open={open} onOpenChange={v=>{if(!busy)setOpen(v);}}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>Перевести клиента в ЧС</DialogTitle><DialogDescription>Заказ будет отменён, клиент откреплён от оператора. Причина сохранится в истории и будет видна рядом с отметкой ЧС.</DialogDescription></DialogHeader><form className="stack" onSubmit={async e=>{e.preventDefault();if(await save(reason.trim()))setOpen(false);}}><label className="field"><span>Причина ЧС</span><textarea required maxLength={1000} rows={3} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label><div className="action-buttons"><button type="button" className="secondary" disabled={busy} onClick={()=>setOpen(false)}>Отмена</button><button className="primary" disabled={busy||!reason.trim()}>Перевести в ЧС</button></div></form></DialogContent></Dialog></>;
}
