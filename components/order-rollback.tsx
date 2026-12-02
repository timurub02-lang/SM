'use client';
import {useState} from 'react';
import {statuses,type Order,type Event,type Status} from '@/lib/crm';
import {rollbackTargets} from '@/lib/order-rollback';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
export function OrderRollback({order,events,disabled,onSave}:{order:Order;events:Event[];disabled:boolean;onSave:(data:any)=>Promise<boolean>}){
 const [open,setOpen]=useState(false),[target,setTarget]=useState<Status>('draft'),[reason,setReason]=useState('');
 const targets=rollbackTargets(order,events);if(!targets.length)return null;
 const label=(s:Status)=>s==='draft'?'Заказы → Новый (Оформление)':statuses[s];
 return <><div className="order-quick-bar"><button type="button" className="secondary" disabled={disabled} onClick={()=>{setTarget(targets[0]);setReason('');setOpen(true);}}>Вернуть на этап</button></div><Dialog open={open} onOpenChange={value=>{if(!disabled)setOpen(value);}}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>Вернуть заказ на этап</DialogTitle><DialogDescription>{order.id} · сейчас: {statuses[order.status]}</DialogDescription></DialogHeader><form className="stack" onSubmit={async e=>{e.preventDefault();if(await onSave({action:'rollbackOrder',id:order.id,version:order.version,to:target,reason}))setOpen(false);}}><label className="field"><span>Куда вернуть</span><select required className="pick" disabled={disabled} value={target} onChange={e=>setTarget(e.target.value as Status)}>{targets.map(s=><option key={s} value={s}>{label(s)}</option>)}</select></label><p className="muted">Отметки последующих этапов и готовности к сборке будут сброшены. Срок обработки выбранного этапа начнётся заново. Состав, сумма и сотрудники сохранятся.{order.packingWaybillAt?' Старую накладную на сборку необходимо заменить.':''}</p><label className="field"><span>Причина возврата</span><textarea required maxLength={3000} disabled={disabled} value={reason} onChange={e=>setReason(e.target.value)} /></label><button className="primary" disabled={disabled||!reason.trim()||!targets.includes(target as Status)}>Вернуть заказ</button></form></DialogContent></Dialog></>;
}
