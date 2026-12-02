import {statuses,confirmationDeadline,type Order,type Event,type Status} from './crm.ts';
import type {OrderPolicy} from './order-policy.ts';
import {internalDeadline} from './internal-timers.ts';
const stages:Status[]=['draft','confirm','check','extra','packing','phone','rework'];
export function rollbackBlocked(o:Order){
 if(!stages.includes(o.status)||o.shippedAt||o.redeemedAt||o.returnedAt||o.cancelledAt||o.courier||o.courierHandedAt||o.cdekExported||o.cdekTransferredAt||o.cdekAcceptedAt||o.cdekTrackingNumber||o.cdekDeleting||o.cdekStatus||o.paymentReceivedAt||o.paymentReceipt||o.importedPayment||o.priorPremiumPaid||o.warehouseReturnedAt||o.postalTrackingNumber||o.legacyLv?.track||o.legacyLv?.cdekOrderNumber)return 'Возврат доступен только до выгрузки перевозчику или передачи курьеру';
 if(o.zvd||['pending','editing'].includes(o.editRequest?.status||'')||o.cancellationRequest?.status==='pending')return 'Сначала завершите текущий запрос или снимите ЗВД';
 return '';
}
export function rollbackTargets(o:Order,events:Event[]):Status[]{
 if(rollbackBlocked(o))return [];
 const seen=new Set<Status>();
 for(const e of events.filter(e=>e.orderId===o.id))for(const line of e.text.split('\n')){
  const match=line.match(/^(?:Статус: )?(.+?) → (.+?)(?: ·.*)?$/);if(!match)continue;
  for(const label of match.slice(1))for(const stage of stages)if(statuses[stage]===label.trim())seen.add(stage);
 }
 return stages.filter(stage=>stage!==o.status&&seen.has(stage));
}
export function rollbackOrder(o:Order,to:Status,events:Event[],reason:string,at:string,policy:OrderPolicy):Order{
 const blocked=rollbackBlocked(o);if(blocked)throw Error(blocked);
 if(!rollbackTargets(o,events).includes(to))throw Error('Заказ не проходил выбранный этап');
 if(!reason.trim())throw Error('Укажите причину возврата');
 const next={...o,status:to,updatedAt:at,reason:reason.trim(),contact:'none' as const,due:'',extra:to==='extra',timerCalendar:'weekdays-v1' as const};
 for(const key of ['adminReviewedAt','deliveryPackingAt','packingWaybillAt','noAnswerDeadline','confirmationStartedAt','confirmationHours','finalHandoffAt','finalConfirmHours','extraCallbackAt','reworkDeadline','reworkHours','returnKind','returnReason','clientWaiting','confirmationTimedOut','draftRestartedUntil'] as const)delete next[key];
 if(['draft','confirm','rework'].includes(to)){delete next.confirmedAt;delete next.confirmationAuthor;delete next.deliveryConfirmationAuthor;}
 if(to==='draft'){next.draftHours=null;next.draftRestartedUntil=policy.draftHours===null?undefined:internalDeadline(at,policy.draftHours);}
 if(to==='confirm'||to==='extra'){next.confirmationStartedAt=at;next.confirmationHours=to==='extra'?policy.extraConfirmationHours:policy.confirmationHours;next.noAnswerDeadline=confirmationDeadline(next);}
 if(to==='rework'){next.returnKind='clarification';next.returnReason=reason.trim();next.reworkHours=policy.reworkHours;next.reworkDeadline=policy.reworkHours===null?undefined:internalDeadline(at,policy.reworkHours);}
 if(o.packingWaybillAt)next.deliveryReset={at,calculation:!!o.deliveryReset?.calculation,waybill:true};
 return next;
}
