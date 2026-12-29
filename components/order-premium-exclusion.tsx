'use client';
import {useState} from 'react';
import type {Order} from '@/lib/crm';
import {legacyPremiumPaid} from '@/lib/legacy-premium-paid';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';

export function OrderPremiumExclusion({order,disabled}:{order:Order;disabled:boolean}){
 const [open,setOpen]=useState(false);
 if(order.premiumStage?.status==='paid'||legacyPremiumPaid(order)||order.status!=='redeemed'&&!order.premiumExclusion)return null;
 const label=order.premiumExclusion?'Вернуть в премию':order.premiumStage?.status==='accrued'?'Убрать из премии':'Не учитывать в премии';
 return <>
  <button type="button" className="secondary" disabled={disabled} onClick={()=>setOpen(true)}>{label}</button>
  {open&&<PremiumExclusionDialog order={order} label={label} disabled={disabled} onClose={()=>setOpen(false)} onSaved={()=>window.location.reload()}/>}
 </>;
}

type ExclusionProps={
 order:Pick<Order,'id'|'version'|'premiumExclusion'>;
 label:string;
 period?:string;
 disabled?:boolean;
 onClose:()=>void;
 onSaved:()=>void;
};
export function PremiumExclusionDialog({order,label,period,disabled,onClose,onSaved}:ExclusionProps){
 const [reason,setReason]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const blocked=disabled||saving||!reason.trim();
 return <Dialog open onOpenChange={v=>{if(!v&&!saving)onClose();}}>
  <DialogContent className="form-dialog" showCloseButton={!saving}>
   <DialogHeader>
    <DialogTitle>{label} · {order.id}</DialogTitle>
    <DialogDescription>
     {order.premiumExclusion?'Заказ вернётся в расчёт премии оператора и всех связанных РК.':'Заказ исключат из расчёта премии оператора и всех связанных РК.'}
     {' '}Если затронутый отдел уже подписал расчёт, его потребуется подписать заново.
    </DialogDescription>
   </DialogHeader>
   <form className="stack" onSubmit={async e=>{
    e.preventDefault();
    if(blocked)return;
    setSaving(true);setError('');
    try{
     const r=await fetch('/api/premium/exclusion',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id:order.id,version:order.version,exclude:!order.premiumExclusion,reason:reason.trim(),period})});
     const data=await r.json() as {error?:string};
     if(!r.ok)throw Error(data.error||'Не удалось изменить премию');
    }catch(e){setError(e instanceof Error?e.message:'Ошибка сохранения');setSaving(false);return;}
    onSaved();
   }}>
    {order.premiumExclusion&&<p className="notice amber">Причина исключения — {order.premiumExclusion.reason}</p>}
    <label className="field"><span>Причина · будет записана в историю заказа</span>
     <textarea required maxLength={3000} disabled={saving} value={reason} onChange={e=>setReason(e.target.value)}/>
    </label>
    {error&&<p role="alert">{error}</p>}
    <div className="heading-actions">
     <button type="button" className="secondary" disabled={saving} onClick={onClose}>Отмена</button>
     <button type="submit" className="primary" disabled={blocked}>{saving?'Сохранение…':label}</button>
    </div>
   </form>
  </DialogContent>
 </Dialog>;
}
