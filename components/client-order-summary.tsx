import {ChevronRight} from 'lucide-react';
import {money,statuses} from '@/lib/crm';
import type {ClientOrderSummary} from '@/lib/client-order-history';

export function ClientOrderRow({order,onOpen,disabled}:{order:ClientOrderSummary;onOpen?:()=>void;disabled?:boolean}){
 const contents=<><div><b>{order.id}</b>
  <small>Создан: {Number.isFinite(Date.parse(order.createdAt))?new Date(order.createdAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК':'дата не указана'}</small>
  {order.legacyStatus!==undefined&&<small>Из ЛВ · {order.legacyStatus||'Статус не указан'}</small>}
  <small>{statuses[order.status]}{order.status==='redeemed'&&order.redeemedAt&&Number.isFinite(Date.parse(order.redeemedAt))&&' · '+new Date(order.redeemedAt).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'})}{order.extra?' · После доп. проверки':''}</small>
  <small>Владелец заказа: {order.ownerLabel}</small></div>
  <span className="client-order-products">{order.products||'Товары не указаны'}</span><strong>{money(order.amount)}</strong></>;
 return onOpen?<button className="order-mini client-order-mini" disabled={disabled} onClick={onOpen}>{contents}<ChevronRight size={16}/></button>
  :<article className="order-mini client-order-mini">{contents}</article>;
}
