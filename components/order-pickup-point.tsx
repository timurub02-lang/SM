'use client';
import {useState} from 'react';
import {OperatorDeliveryEstimate} from './operator-delivery-estimate';
import {CdekPointSelect} from '@/components/cdek-point-select';
import {canSelectOrderPickupPoint,orderPickupPoint,pickupPointContext,type PickupPoint} from '@/lib/order-pickup-point';
import type {Order,Employee} from '@/lib/crm';
export function OrderPickupPoint({order,employee,staff,disabled,dirty,draft,onChange}:{order:Order;employee:Employee;staff:Employee[];disabled:boolean;dirty:boolean;draft:{code:string;selectionId:string}|null;onChange:(draft:{code:string;selectionId:string}|null)=>void}){
 const [points,setPoints]=useState<PickupPoint[]>([]),[selectionId,setSelectionId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[warning,setWarning]=useState(''),[choosing,setChoosing]=useState(false),[searchKey,setSearchKey]=useState(0);
 if(!canSelectOrderPickupPoint(order,employee,staff))return null;
 const selected=dirty?undefined:orderPickupPoint(order);
 async function load(){
  onChange(null);setPoints([]);setSelectionId('');setChoosing(true);setSearchKey(k=>k+1);
  setBusy(true);setError('');setWarning('');
  try{
   const query=new URLSearchParams({orderId:order.id,actorId:employee.id});
   const request=dirty?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({address:order.address,addressParts:order.addressParts,items:order.items})}:undefined;
   const response=await fetch('/api/cdek/pickup-points?'+query,request);
   const data=await response.json() as {points:PickupPoint[];selectionId:string;error?:string;warning?:string};
   if(!response.ok)throw Error(data.error||'Не удалось загрузить ПВЗ');
   setWarning(data.warning||'');setPoints(data.points);setSelectionId(data.selectionId);
  }catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить ПВЗ');}finally{setBusy(false);}
 }
 function choose(code:string){
  const point=points.find(p=>p.code===code);
  if(!point)return;
  if(point.sameLocality===false&&!window.confirm('ПВЗ находится в другом населённом пункте: '+point.city+'\n'+point.address+'\nВы согласовали с клиентом получение в этом пункте?'))return;
  onChange({code,selectionId});setChoosing(false);
 }
 return <section id="order-pickup-point" aria-label="ПВЗ получателя">
  <fieldset className="pickup-controls" disabled={disabled||busy}>
   <button type="button" className="secondary" onClick={()=>void load()}>{busy?'Загрузка…':'Загрузить ПВЗ'}</button>
   <CdekPointSelect key={searchKey} disabled={disabled||busy||!points.length} points={points} value={choosing?'':draft?.code||selected?.code||''} savedLabel={selected?selected.code+' · '+selected.address:undefined} onChange={choose}/>
  </fieldset>
  {!choosing&&(draft?.code||selected?.code)&&<OperatorDeliveryEstimate delivery="cdek_pickup" actorId={employee.id} orderId={order.id} point={draft?.code||selected?.code} selection={draft?.selectionId} context={pickupPointContext(order)}/>}
  {draft&&<small role="status">ПВЗ выбран. Нажмите «Сохранить заказ».</small>}
  {warning&&<p role="status" className="orange">{warning}</p>}
  {error&&<p role="alert" className="orange">{error}</p>}
  {selectionId&&!points.length&&<p>Для этого адреса не найдены доступные ПВЗ с наложенным платежом.</p>}
 </section>;
}
