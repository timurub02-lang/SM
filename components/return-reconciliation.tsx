'use client';
import {useEffect,useState,useCallback} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import type {ReturnReconciliationBatch} from '@/lib/return-reconciliation-batch';
import type {Employee} from '@/lib/crm';
import {canViewReturnReconciliation} from '../lib/permissions';
import {PackageCheck} from 'lucide-react';
const orderNumbers=new Intl.Collator('ru',{numeric:true});
function compareOrderNumbers(a:string,b:string){
 const aNumber=a.match(/(?:^|-)(\d+)$/)?.[1],bNumber=b.match(/(?:^|-)(\d+)$/)?.[1];
 if(aNumber&&bNumber)return orderNumbers.compare(aNumber,bNumber)||orderNumbers.compare(a,b);
 if(aNumber||bNumber)return aNumber?-1:1;
 return orderNumbers.compare(a,b);
}

export function ReturnReconciliationButton({employee,receiveCount}:{employee:Employee;receiveCount:number}){
 if(!canViewReturnReconciliation(employee.role))return null;
 return <button type="button" className={"secondary returns-trigger"+(receiveCount>0?" returns-awaiting-receipt":"")} onClick={()=>window.dispatchEvent(new Event('crm-open-return-reconciliation'))}><PackageCheck size={16} aria-hidden="true"/> Сверка возвратов{receiveCount>0&&` · ${receiveCount}`}</button>;
}

export function ReturnReconciliation({employee,busy,mutate,openOrder,onReceiveCount}:{onReceiveCount:(count:number)=>void;employee:Employee;busy:boolean;mutate:(p:any)=>Promise<boolean>;openOrder:(id:string)=>void}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<string[]>([]),[note,setNote]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState(''),[batch,setBatch]=useState<ReturnReconciliationBatch>({revision:'',rows:[]});
 const [orderSort,setOrderSort]=useState<'ascending'|'descending'|'none'>('none');
 const [tab,setTab]=useState<'receive'|'review'>('receive');
 const allowed=canViewReturnReconciliation(employee.role);
 const readOnly=employee.role==='redemption';
 const load=useCallback(async()=>{if(!allowed)return;try{const r=await fetch('/api/warehouse?returnReconciliation=1&actorId='+encodeURIComponent(employee.id),{cache:'no-store'});if(!r.ok)throw Error('Не удалось загрузить список сверки');setBatch(await r.json());setError('');}catch{setError('Не удалось обновить список возвратов. Проверьте соединение и повторите.');}},[allowed,employee.id]);
 useEffect(()=>{if(!allowed)return;void load();const t=setInterval(()=>void load(),30000),show=()=>{setOpen(true);void load();};window.addEventListener('crm-open-return-reconciliation',show);return()=>{clearInterval(t);window.removeEventListener('crm-open-return-reconciliation',show);};},[allowed,load]);
 const pending=batch.rows.filter(r=>r.check?.state!=='confirmed').sort((a,b)=>{
  if(orderSort==='descending')return compareOrderNumbers(b.id,a.id);
  if(orderSort==='ascending')return compareOrderNumbers(a.id,b.id);
  return a.deliveredAt.localeCompare(b.deliveredAt)||orderNumbers.compare(a.id,b.id);
 });
 const reviewCount=pending.filter(row=>row.check?.state==='discrepancy').length;
 const receiveCount=pending.length-reviewCount;
 useEffect(()=>{onReceiveCount(receiveCount);},[receiveCount,onReceiveCount]);
 const visible=pending.filter(row=>(row.check?.state==='discrepancy')===(tab==='review'));
 function switchTab(next:'receive'|'review'){setTab(next);setSelected([]);setNote('');}
 const chosen=visible.filter(o=>selected.includes(o.id));
 async function reconcile(state:'confirmed'|'discrepancy'){
  if(readOnly||!chosen.length)return;setSaving(true);setError('');
  const comment=state==='discrepancy'&&!note.trim()?'Посылки нет в мешке':note;
  try{
   for(const r of chosen.filter(r=>r.orderVersion!==undefined)){if(!await mutate({action:'reconcileWarehouseReturn',id:r.id,version:r.orderVersion,state,note:comment})){await load();return;}}
   const ids=chosen.filter(r=>r.orderVersion===undefined).map(r=>r.id);
   if(ids.length){const response=await fetch('/api/warehouse',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reconcileReturns',actorId:employee.id,revision:batch.revision,ids,state,note:comment})});const data=await response.json() as ReturnReconciliationBatch&{error?:string};if(!response.ok)throw Error(data.error||'Список изменился. Обновите сверку');await load();}
   await load();setSelected([]);setNote('');window.dispatchEvent(new Event('crm-refresh'));
  }catch(e){await load();setError(e instanceof Error?e.message:'Не удалось сохранить сверку');}finally{setSaving(false);}
 }
 async function excel(){try{
  const ExcelJS=(await import('exceljs')).default;const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet('Сверка возвратов');
  sheet.columns=[{header:'Заказ ЛВ / CRM',key:'order',width:27},{header:'Возвратная накладная',key:'waybill',width:25},{header:'Вручён СДЭК (МСК)',key:'delivered',width:26},{header:'Карточка CRM',key:'source',width:25},{header:'Склад',key:'stock',width:26},{header:'Сверка',key:'state',width:22},{header:'Комментарий',key:'note',width:60}];
  visible.forEach(o=>sheet.addRow({order:o.id,waybill:o.number,delivered:new Date(o.deliveredAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'}),source:o.hasOrder?'Есть заказ CRM':'Без заказа CRM',stock:o.stockHandled?'Оприходован':'Приход не выполнялся',state:o.check?.state==='discrepancy'?'Расхождение':'Не сверен',note:o.check?.note||''}));
  const url=URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download='Сверка возвратов.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch{setError('Не удалось подготовить Excel. Попробуйте ещё раз');}}
 if(!allowed||!open&&(readOnly||!pending.length&&!error))return null;
 return <>
 {!readOnly&&employee.role!=='admin'&&pending.length>0?<section className="return-reconciliation-alert" aria-label="Сверка возвратов"><strong>Сверьте возвраты · {pending.length}</strong><span>СДЭК отметил вручение. Проверьте физически полученные посылки.</span><button className="primary" onClick={()=>{setOpen(true);void load();}}>Открыть список</button>{error&&<span role="alert">{error}</span>}</section>:!readOnly&&error&&<section className="notice amber" role="alert"><span>{error}</span><button className="secondary" onClick={()=>void load()}>Повторить</button></section>}
 <Dialog open={open} onOpenChange={setOpen}><DialogContent className="return-reconciliation-dialog">
 <DialogHeader>
  <DialogTitle>{!readOnly&&pending.length?`Сверьте возвраты · ${pending.length}`:"Сверка возвратов"}</DialogTitle>
  <DialogDescription>{readOnly?'Только просмотр. Приёмку возвратов подтверждают логисты или администратор.':'Подтвердите посылки, которые получили. После подтверждения товары поступят на склад. Ранее учтённые товары повторно не приходуются.'}</DialogDescription>
 </DialogHeader>
 <div className="return-reconciliation-tabs" role="group" aria-label="Списки возвратов">
  <button type="button" aria-pressed={tab==='receive'} onClick={()=>switchTab('receive')}>К приёмке · {receiveCount}</button>
  <button type="button" aria-pressed={tab==='review'} onClick={()=>switchTab('review')}>До выяснения · {reviewCount}</button>
 </div>
 {!readOnly&&<button className="secondary" onClick={()=>void excel()}>Скачать в Excel</button>}
 <div className="return-reconciliation-table"><table><thead><tr>{!readOnly&&<th><input type="checkbox" aria-label="Выбрать все возвраты" checked={!!visible.length&&chosen.length===visible.length} onChange={e=>setSelected(e.target.checked?visible.map(o=>o.id):[])}/></th>}
 <th aria-sort={orderSort}><button type="button" className="order-sort-heading" onClick={()=>setOrderSort(current=>current==='descending'?'ascending':'descending')}>Заказ <span aria-hidden="true">{orderSort==='descending'?'↓':orderSort==='ascending'?'↑':'↕'}</span></button></th><th>Возвратная накладная</th><th>Вручён СДЭК (МСК)</th><th>Учёт в CRM</th><th>Сверка</th></tr></thead><tbody>{visible.map(o=><tr key={o.id}>{!readOnly&&<td><input type="checkbox" aria-label={'Выбрать '+o.id} checked={selected.includes(o.id)} onChange={e=>setSelected(e.target.checked?[...selected,o.id]:selected.filter(id=>id!==o.id))}/></td>}
 <td>{o.hasOrder?<button className="text-button" onClick={()=>{setOpen(false);openOrder(o.id);}}>{o.id}</button>:o.id}</td><td>{o.number}</td><td>{new Date(o.deliveredAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})}</td><td>{o.hasOrder?'Есть заказ':'Без заказа CRM'}<br/>{o.stockHandled?'Товары оприходованы':o.orderVersion!==undefined?'Ожидает приёмки':'Приход не выполнялся'}</td><td>{o.check?.state==='discrepancy'?<>Расхождение: {o.check.note}</>:'Не сверен'}</td></tr>)}{!visible.length&&<tr><td colSpan={readOnly?5:6}>{tab==='review'?'Возвратов до выяснения нет':'Нет возвратов к приёмке'}</td></tr>}</tbody></table></div>
 {!readOnly&&<textarea aria-label="Комментарий к сверке" placeholder="Опишите расхождение или оставьте комментарий" value={note} onChange={e=>setNote(e.target.value)} maxLength={3000}/>}
 {error&&<p role="alert">{error} {readOnly&&<button className="secondary" onClick={()=>void load()}>Повторить</button>}</p>}
 {!readOnly&&<div className="action-buttons"><button className="primary" disabled={busy||saving||!chosen.length} onClick={()=>void reconcile('confirmed')}>Получено на склад ({chosen.length})</button>{tab==='receive'&&<button className="secondary" disabled={busy||saving||!chosen.length} onClick={()=>void reconcile('discrepancy')}>Посылки нет</button>}</div>}
 </DialogContent></Dialog></>;
}
