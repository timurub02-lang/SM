'use client';
import {useId,useState} from 'react';
import {Mail} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {postalReasonLabels,postalReasonSchema,type PostalReason} from '@/lib/postal-delivery-reason';
import './postal-delivery-dialog.css';

export function PostalDeliveryDialog({onCancel,onConfirm,restoreFocus,disabled}:{onCancel:()=>void;onConfirm:(reason:PostalReason)=>void;restoreFocus:()=>void;disabled:boolean}){
  const group=useId();
  const [reason,setReason]=useState<PostalReason>();
  return <Dialog open onOpenChange={open=>{if(!open)onCancel()}}>
    <DialogContent className="postal-choice-dialog" showCloseButton={false} onCloseAutoFocus={event=>{event.preventDefault();restoreFocus()}}>
      <header><span className="postal-icon"><Mail size={22} aria-hidden="true"/></span><DialogTitle>Почему выбрана Почта России?</DialogTitle></header>
      <DialogDescription>Предложите клиенту ПВЗ или курьера СДЭК. Чтобы оформить доставку почтой, выберите причину.</DialogDescription>
      <div role="radiogroup" aria-label="Причина выбора Почты России">
        {postalReasonSchema.options.map(code=><label key={code}>
          <input type="radio" name={group} checked={reason===code} onChange={()=>setReason(code)}/>
          <span><strong>{postalReasonLabels[code]}</strong><small>{code==='unavailable'?'Клиенту недоступны и ПВЗ, и курьер СДЭК.':'Оба варианта СДЭК предложены. Клиент отказался и просит отправить почтой.'}</small></span>
        </label>)}
      </div>
      <footer>
        <button type="button" onClick={onCancel}>Изменить способ доставки</button>
        <button type="button" className="postal-confirm" disabled={disabled||!reason} onClick={()=>{if(reason)onConfirm(reason)}}>Выбрать Почту России</button>
      </footer>
    </DialogContent>
  </Dialog>;
}
