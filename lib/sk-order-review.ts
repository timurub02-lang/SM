import {clientSheetLabel,clientSheet,hasActiveOrder,orderGroup,type Client,type Employee,type Order} from './crm.ts';
export function activeOrderReason(orders:Order[],clientId:string){
 const active=orders.filter(o=>hasActiveOrder([o],clientId));
 return active.length?'Есть действующие заказы: '+active.map(o=>o.id+' — '+orderGroup(o).label).join(', '):undefined;
}
export function skOrderReview(projectId:string|null|undefined,sender:Employee|undefined,client:Client|undefined,owner:Employee|undefined,orders:Order[],projectMember=false,dispatchVerified?:boolean){
 const ownerLabel=client?.owner?[owner?.name,owner?.login].filter(Boolean).join(' · ')||client.owner:'';
 const activeOrders=client?orders.filter(o=>hasActiveOrder([o],client.id)):[];
 const activeOrderIds=activeOrders.map(o=>o.id);
 const reasons=[
  client?.owner&&client.owner!==sender?.id?'Клиент принадлежит другому оператору: '+ownerLabel:null,
  client?activeOrderReason(activeOrders,client.id):null,
  !sender?'Не найден единственный активный оператор с этим ФИО Скорозвона':null,
  (dispatchVerified===false||dispatchVerified===undefined&&projectId===null&&!projectMember)?'Создан не из Проекта':null,
  client&&['ЧС','ПВ'].includes(clientSheet(client))?'Клиент находится на листе '+clientSheetLabel(client):null,
 ].filter((reason):reason is string=>!!reason);
 return {ownerLabel,ownerIsSender:!!client?.owner&&client.owner===sender?.id,activeOrderIds,reasons};
}
