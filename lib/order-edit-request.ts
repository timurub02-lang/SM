import type {Order,Employee,Status} from './crm.ts';
export type OrderEditRequest={id:string;status:'pending'|'editing'|'completed'|'rejected';reason:string;incomingId:string;by:string;name:string;at:string;from:Status;decidedAt?:string;decidedName?:string;savedAt?:string;completedAt?:string;noChanges?:boolean;decisionReason?:string};
export function beforeShipment(o:Pick<Order,'status'|'shippedAt'|'courier'|'cdekTransferredAt'>){return ['draft','confirm','extra','check','packing','phone','rework'].includes(o.status)&&!o.shippedAt&&!o.courier&&!o.cdekTransferredAt;}
export function requestOrderEdit(o:Order,e:Employee,reason:string,incomingId:string,id:string,at:string,purpose:'edit'|'call'='edit'):Order{
 if(!['admin','operator','department_head'].includes(e.role))throw Error('Запрос отправляет оператор или руководитель');
 if(!beforeShipment(o)||o.status==='rework')throw Error('Запрос редактирования доступен до отправки, пока заказ не возвращён оператору');
 if(o.cancellationRequest?.status==='pending'||['pending','editing'].includes(o.editRequest?.status||''))throw Error('По заказу уже есть незавершённый запрос');
 if(purpose==='call')return {...o,clientWaiting:{...o.clientWaiting,at,by:e.id,name:e.name,message:reason}};
 return {...o,editRequest:{id,status:'pending',reason,incomingId,by:e.id,name:e.name,at,from:o.status}};
}
export function resolveOrderEdit(o:Order,e:Employee,requestId:string,decision:'edit'|'reject'|'call',reason:string,at:string):Order{
 if(!['admin','logistic','chief_logistic'].includes(e.role))throw Error('Решение принимает логист');
 const r=o.editRequest;if(!r||r.id!==requestId||r.status!=='pending')throw Error('Запрос уже обработан. Обновите данные');
 if(decision==='reject'&&!reason.trim())throw Error('Укажите причину отклонения');
 if(decision!=='reject'&&(!beforeShipment(o)||o.status!==r.from))throw Error('Этап заказа изменился. Обновите запрос');
 if(decision==='call')return {...o,editRequest:undefined,clientWaiting:{...o.clientWaiting,at:r.at,by:r.by,name:r.name,message:r.reason}};
 return {...o,...(decision==='edit'?{status:'rework' as const,returnKind:'clarification' as const,returnReason:r.reason,reason:r.reason,contact:'none' as const,due:''}:{}),editRequest:{...r,status:decision==='edit'?'editing':'rejected',decidedAt:at,decidedName:e.name,decisionReason:reason}};
}
export function completeOrderEdit(o:Order,e:Employee,requestId:string,at:string,noChanges=false):Order{
 const r=o.editRequest;
 if(!r||r.id!==requestId||r.status!=='editing'||o.status!=='rework'||!beforeShipment(o))throw Error('Заказ не находится на редактировании');
 if(!['admin','department_head'].includes(e.role)&&!(e.role==='operator'&&o.manager===e.id))throw Error('Передать заказ может его оператор');
 if(!r.savedAt&&!noChanges)throw Error('Сохраните исправления или подтвердите, что связались с клиентом и изменения не требуются');
 const next:Order={...o,status:r.from,editRequest:{...r,status:'completed',completedAt:at,noChanges},contact:'none',due:'',reason:''};
 delete next.reworkDeadline;delete next.reworkHours;delete next.returnKind;delete next.returnReason;
 return next;
}

// A normal return/rework handoff must finish the same request as the explicit edit flow.
export function handoffEditRequest(o:Order,to:Status,at:string):OrderEditRequest|undefined{
 const r=o.editRequest;
 if(r?.status!=='pending')return r;
 if(o.status==='rework'&&r.savedAt&&['confirm','extra','check','packing'].includes(to))return {...r,status:'completed',completedAt:at};
 if(to!==o.status&&to!=='rework'&&beforeShipment({...o,status:to}))return {...r,from:to};
 return r;
}
