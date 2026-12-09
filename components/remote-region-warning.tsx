'use client';
import {useState} from 'react';
import {TriangleAlert} from 'lucide-react';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {money} from '@/lib/crm';
import {REMOTE_REGION_MINIMUM,remoteRegionWarning} from '@/lib/remote-region-warning';

export function useRemoteRegionWarning(scope:string,region:string,address:string,amount:number,busy:boolean){
 const [pending,setPending]=useState<{key:string;save:()=>void}|null>(null);
 const key=JSON.stringify([scope,region,address,amount]);
 const name=remoteRegionWarning(region,address,amount);
 function review(save:()=>void){if(busy)return;if(name)setPending({key,save});else save();}
 const dialog=<Dialog open={!!pending&&pending.key===key&&!!name} onOpenChange={open=>{if(!open)setPending(null);}}>
  <DialogContent className="remote-region-dialog">
   <div className="remote-region-heading"><span className="remote-region-icon"><TriangleAlert aria-hidden="true"/></span><div><DialogTitle>Доставка в дальний регион</DialogTitle><span className="remote-region-name">{name}</span></div></div>
   <DialogDescription className="remote-region-description">Доставка в этот регион стоит дороже. Минимальная сумма заказа — 14 000 ₽.</DialogDescription>
   <p className="remote-region-explanation">Сумма текущего заказа ниже минимальной. Увеличьте её или подтвердите, что стоимость согласована.</p>
   <div className="remote-region-amounts"><div><span>Сумма заказа</span><strong>{money(amount)}</strong></div><div><span>Минимальная сумма</span><strong>{money(REMOTE_REGION_MINIMUM)}</strong></div></div>
   <div className="remote-region-actions"><button type="button" className="secondary" onClick={()=>setPending(null)}>Отмена</button><button type="button" className="primary" disabled={busy||pending?.key!==key} onClick={()=>{if(busy||!pending||pending.key!==key)return;const save=pending.save;setPending(null);save();}}>Стоимость согласована</button></div>
  </DialogContent>
 </Dialog>;
 return {review,dialog};
}
