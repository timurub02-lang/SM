'use client';
import {Copy} from 'lucide-react';
import {toast} from 'sonner';
import {cdekTrackingUrl} from '@/lib/order-tracking';

export function RedemptionTrack({track,tracksOnly}:{track?:string;tracksOnly:boolean}){
 const number=track?.trim();
 if(!number)return <>—</>;
 async function copy(){
  try{await navigator.clipboard.writeText(number!);toast.success('Трек скопирован');}
  catch{toast.error('Не удалось скопировать трек');}
 }
 return <span className="redemption-track">
  {tracksOnly?<span tabIndex={0} className="link redemption-track-link" title="Выделите треки мышью и скопируйте">{number}</span>:
   <a draggable={false} className="link redemption-track-link" href={cdekTrackingUrl(number)} target="_blank" rel="noopener noreferrer" title="Отследить на сайте СДЭК">{number}</a>}
  <button type="button" className="icon-button redemption-track-copy" title="Скопировать трек" aria-label={'Скопировать трек '+number} onClick={copy}><Copy size={14} aria-hidden="true"/></button>
 </span>;
}
