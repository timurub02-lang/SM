import {managesWorkDepartment} from './head-vacation.ts';
import {canReviewOrders} from './order-review-access.ts';
import {orderPickupPoint} from './order-pickup-point.ts';
import {internalDeadline,internalElapsed} from './internal-timers.ts';
import {nameBase} from './name-base.ts';
import type {CdekRemittance} from './cdek-remittance.ts';
import {courierDoorRefusal,courierPhase,courierParcelLocation,courierWarehouseReturn,courierRecalledAtWarehouse} from './courier.ts';
import type {CourierAssignment,CourierRecall} from './courier.ts';
import {isBasketTotal} from './basket-total.ts';
import {defaultOrderPolicy,type OrderPolicy} from './order-policy.ts';
import type {Reminder} from './reminders';
import {missingCourierHouse,addressPartsSchema,type AddressParts} from "./address.ts";
import { z } from "zod";
import {headDraftStage,departmentWorkStage,isDepartmentOrder,isOrderOperator,type OrderActionAuthor} from './department-orders.ts';
export const statuses = {draft:"Оформление",confirm:"Подтверждение",rework:"Возврат оператору",check:"Проверка",extra:"Доп. подтверждение",packing:"Упаковка",phone:"Подготовка телефона",shipping:"В доставке",pickup:"Ожидает выкупа",redeemed:"Выкуплен",refused:"Отказ",returned:"Возврат"} as const;
export type Status=keyof typeof statuses;
export const orderGroups = [
 {id:"new",label:"Новый",stages:["draft","confirm","rework"]},
 {id:"accepted",label:"Принят",stages:["check","extra","packing","phone"]},
 {id:"cancelled",label:"Отменён",stages:["refused"]},
 {id:"sent",label:"Отправлен",stages:["shipping","pickup"]},
 {id:"paid",label:"Оплачен",stages:["redeemed"]},
 {id:"returned",label:"Возврат",stages:["returned"]},
];
export function orderGroup(value:Status|Pick<Order,'status'|'delivery'|'courier'|'shippedAt'|'courierRecall'>){
 const status=typeof value==='string'?value:value.status==='rework'&&value.delivery==='moscow_courier'&&(value.courier?.phase==='operator'||courierRecalledAtWarehouse(value))?(value.shippedAt?'shipping':'packing'):value.status;
 return orderGroups.find(g=>g.stages.includes(status))!;
}

export const transitions:Record<Status,Status[]>={draft:["confirm","refused"],confirm:["check","rework"],rework:["confirm","refused"],check:["packing","extra"],extra:["packing","rework"],packing:["phone"],phone:[],shipping:[],pickup:[],redeemed:[],refused:[],returned:[]};
import {departments,departmentIdSchema} from "./department-directory.ts";
export {departments};
export const roles={operator:"Оператор",logistic:"Логист",chief_logistic:"Главный логист",courier:"Курьер",admin:"Администратор",department_head:"Руководитель отдела",redemption:"Отдел выкупа",purchasing:"Отдел закупок"};
export const isLogistic=(role?:string)=>role==="logistic"||role==="chief_logistic";
export type Client={blacklistReason?:string;dismissedOwner?:string;permanentOwner?:string;manualSheet?:{sheet:string;at:string};releasedFromOwner?:string;retentionExtensionUntil?:string;releaseBaseReview?:boolean;legacyOrderHistory?:import("./client-order-history").ClientOrderHistoryEntry[];biography?:string;linkedPhones?:string[];importFields?:Record<string,string>;baseType?:"M"|"J";distributedAt?:string;releasedAt?:string;importRetentionUntil?:string;orderRequest?:{id:string;actorId:string;manager:string;department:string;status:"pending"|"approved"|"rejected";at:string;decidedAt?:string;decidedBy?:string};trialUntil?:string;trialReturnSheet?:string;id:string;name:string;phone:string;city:string;address:string;addressParts?:AddressParts;addressOriginal?:string;addressReview?:boolean;addressProcessed?:boolean;addressProcessingError?:boolean;source:string;sheet?:string;returnSheet?:string;assignmentStartedAt?:string;owner:string;assignedUntil:string;createdAt:string;version:number};
export type Item={name:string;quantity:number;price:number};
export const deliverySchema=z.enum(["", "cdek_pickup", "cdek_courier", "moscow_courier", "russian_post"]);
export type DeliveryMethod=z.infer<typeof deliverySchema>;
export const deliveryLabels:Record<DeliveryMethod,string>={"":"Не выбран",cdek_pickup:"СДЭК · ПВЗ",cdek_courier:"СДЭК · Курьер",moscow_courier:"Москва · Курьер",russian_post:"Почта России"};
export type Order={blacklistReason?:string;postalReason?:import("./postal-delivery-reason").PostalReason;premiumRestoredAt?:string;premiumExclusion?:{at:string;by:string;reason:string;showAsAccrued?:true};draftRestartedUntil?:string;confirmationTimedOut?:boolean;premiumManager?:string;cdekReturnReceipt?:import("./return-reconciliation").CdekReturnReceipt;courierHandedAt?:string;cdekReturn?:{number:string;uuid:string;originalUuid:string;verifiedAt:string};cdekPickupPoint?:{code:string;address:string;workTime:string;postalCode?:string;context:string;by:string;selectedAt:string};postalBuyoutReport?:import("./postal-buyout-report").PostalBuyoutReport;shipmentReturn?:import("./shipment-request").ShipmentRequest;shipmentChange?:import("./shipment-request").ShipmentRequest;editRequest?:import("./order-edit-request").OrderEditRequest;refusalHandoffAt?:string;timerCalendar?:"weekdays-v1";incompleteNameExplanation?:{text:string;clientName:string;by:string;name:string;at:string};packingReworkDelivery?:DeliveryMethod;blacklistedAt?:string;cdekExportError?:string;zvd?:{at:string;by:string};skLeadId?:string;skWithoutProject?:boolean;priorPremiumPaid?:{at:string;source:string;paymentAccepted?:boolean};cdekAcceptedAt?:string;postalTrackingNumber?:string;cdekHistoryRecovery?:{at:string;registry:string;paymentDate:string};cancellationRequest?:import("./order-cancellation").OrderCancellation;premiumNextPeriod?:string;importedPayment?:{periodId:string;source:string;sha256:string;amount:number;recordedAt:string};premiumStage?:import("./order-premium-stage").OrderPremiumStage;paymentReceivedAmount?:number;cdekRemittances?:CdekRemittance[];cdekTrackingNumber?:string;legacyLv?:{paymentPendingReview?:boolean;originalOperatorLogin?:string;orderId:string;importedAt:string;batch:string;trial:boolean;status:string;track:string;cdekOrderNumber?:string;retentionDays:number};operatorComments?:{text:string;at?:string;by?:string;name?:string}[];logisticComment?:string;clientWaiting?:{at:string;by:string;name:string;message?:string;changes?:string[]};cdekStorageUntil?:string;deliveryPackingAt?:string;deliveryConfirmationAuthor?:OrderActionAuthor;confirmationAuthor?:OrderActionAuthor;cancellationAuthor?:OrderActionAuthor;deliveryChange?:{from:DeliveryMethod;to:DeliveryMethod;at:string;by:string;name:string};cdekReturnedAt?:string;cdekDeleting?:boolean;contactAuthor?:{id:string;name:string;at:string;role?:Employee['role']};confirmationRequest?:{at:string;by:string;handledAt?:string};extraCallbackAt?:string;confirmationStartedAt?:string;confirmationHours?:number|null;draftHours?:number|null;pvMarkedAt?:string;pv?:boolean;reworkHours?:number|null;finalConfirmHours?:number|null;courier?:CourierAssignment;courierRecall?:CourierRecall;courierRepackRequest?:{at:string;by:string;name:string;reason:string;completedAt?:string};paymentReceipt?:{amount:number;operatorLogin:string;receivedByName:string;delivery:DeliveryMethod};paymentReceivedAt?:string;paymentReceivedBy?:string;deliveryReset?:{at:string;calculation:boolean;waybill:boolean};adminReviewedAt?:string;testOnly?:boolean;cdekTransferredAt?:string;finalHandoffAt?:string;noAnswerDeadline?:string;reworkDeadline?:string;returnKind?:"clarification"|"refusal"|"delivery";returnReason?:string;manualDeliveryCost?:number;warehouseReturnedAt?:string;cdekExported?:boolean;cdekWaybillReceived?:boolean;packingWaybillAt?:string;cdekStatus?:{code:string;at:string;revision:string};waybillComment?:string;cdekTariff?:{deliveryPoint?:{code:string;address:string;workTime:string};needsConfirmation?:boolean;code:number;name:string;amount:number;min:number;max:number;account:string;slot:number;calculatedAt:string;params:{delivery:"cdek_pickup"|"cdek_courier";originPostalCode:string;originMode:"warehouse"|"door";weight:number;length:number;width:number;height:number}};id:string;clientId:string;address?:string;addressParts?:AddressParts;delivery?:DeliveryMethod;status:Status;items:Item[];comment:string;reason:string;contact:"none"|"missed"|"callback";due:string;round:number;extra:boolean;createdAt:string;confirmedAt?:string;shippedAt?:string;redeemedAt?:string;returnedAt?:string;cancelledAt?:string;updatedAt:string;manager:string;logistic:string;version:number};
export type LeaderPremium={model:"salary_bonus"|"udl_guarantee";fixedPerPeriod:number;monthlyGuarantee:number;firstPeriod:number;links:{operatorId?:string;login:string;rate:number}[]};
export type Employee={cmcallsAccess?:boolean;dismissedAt?:string;dismissedBy?:string;vacation?:import("./head-vacation.ts").HeadVacation;impersonation?:import("./impersonation").Impersonation;cashDisabled?:boolean;canCreateRedemptionStaff?:boolean;sz?:boolean;leaderPremium?:LeaderPremium;oktell?:import("./oktell-provisioning").OktellLink;baseAccess?:"M"|"J"|"both";hasPassword?:boolean;accessEnabled?:boolean;id:string;name:string;alias:string;login:string;skLogin:string;role:keyof typeof roles;department?:keyof typeof departments;salary:number;bonus:number;version:number};
export type Event={delegatedById?:string;actorId?:string;id:string;clientId:string;orderId:string;at:string;actor:string;text:string};
export type IncomingMiss={at:string;name:string;recording?:string};
export type IncomingRequest={tollFree?:boolean;missedHistory?:IncomingMiss[];missedAt?:string;missedUntil?:string;missedBy?:string;missedName?:string;buyoutOrderIds?:string[];shippedOrderIds?:string[];orderVersions?:Record<string,number>;preShipmentOrderIds?:string[];clientOwnerId?:string;handoff?:{by:string;name:string;at:string;comment:string;freeClient?:boolean;ownerSync?:{at:string;from:string;to:string}};spam?:boolean;spamReason?:string;callCount?:number;lastAt?:string;blocked?:boolean;sharedQueue?:boolean;id:string;clientId:string;at:string;text:string;source:string;clientName?:string;assigneeId?:string;assigneeName?:string;assigneeAlias?:string;department?:string;phone?:string;calledNumber?:string;hasActiveOrder?:boolean;orderIds?:string[];closedAt?:string;closedBy?:string;reason?:string;orderId?:string};
export type State={teamCounts?:Record<string,{clients:number;orders:number;closed:number;redeemed:number;related:number}>;readModel?:Omit<import("./crm-read-model.ts").PreparedModel<unknown>,"data">;financialReadModel?:Omit<import("./crm-read-model.ts").PreparedModel<unknown>,"data">;preparedSummaries?:boolean;historyRemote?:boolean;retentionPreview?:Record<string,import("./client-retention-preview").RetentionPreview>;premiumActivePeriod?:string;premiumNextPeriod?:string;redemptionResults?:Record<string,import("./redemption-summary").RedemptionSummary>;redemptionStatuses?:string[];clientWork?:import("./client-work.ts").ClientWork[];clientReminders?:import("./client-reminders.ts").ClientReminder[];incomingOperators?:Pick<Employee,"id"|"alias"|"name"|"department"|"login">[];tasks?:Reminder[];reminders?:Reminder[];incoming?:IncomingRequest[];clients:Client[];orders:Order[];employees:Employee[];events:Event[];settings:{retentionDays:number;cmcallsMenuVisible?:boolean;orderPolicy?:OrderPolicy};};
const rubles=new Intl.NumberFormat("ru-RU",{style:"currency",currency:"RUB",minimumFractionDigits:0,maximumFractionDigits:2});
export const money=(n:number)=>rubles.format(n);
export const total=(o:Pick<Order,"items">)=>o.items.reduce((n,i)=>n+i.quantity*Math.round(i.price*100),0)/100;
export const initials=(s:string)=>s.split(" ").slice(0,2).map(x=>x[0]).join("");
const dateFormats=new Map<string|undefined,Intl.DateTimeFormat>();
export const stamp=(s:string,timeZone?:string)=>{
 if(!s)return "—";
 const date=new Date(s);if(Number.isNaN(date.getTime()))return "Invalid Date";
 let format=dateFormats.get(timeZone);
 if(!format){format=new Intl.DateTimeFormat("ru-RU",{timeZone,day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});dateFormats.set(timeZone,format);}
 return format.format(date);
};
export const normalizePhone=(v:string)=>{let p=v.replace(/\D/g,"");if(p.length===10)p="7"+p;if(p.length===11&&p.startsWith("8"))p="7"+p.slice(1);return p.length===11&&p.startsWith("7")?"+"+p:"";};
export const daysLeft=(c:Client)=>c.assignedUntil?Math.ceil((Date.parse(c.assignedUntil)-Date.now())/86400000):0;
export const clientSchema=z.object({biography:z.string().trim().max(5000).optional(),name:z.string().trim().min(2,"Укажите имя клиента").max(150),phone:z.string().transform(normalizePhone).refine(Boolean,"Укажите российский телефон из 11 цифр"),city:z.string().trim().max(250).prefault(""),address:z.string().trim().max(500).prefault(""),addressParts:addressPartsSchema.optional(),source:z.string().trim().max(200).prefault("Вручную"),owner:z.string().max(100).prefault("")});
export const itemsSchemaFor=(allowZero=false)=>z.array(z.object({name:z.string().trim().min(1,"Укажите товар").max(200),quantity:z.number().int().min(1).max(9999),price:z.number().min(0).max(10000000)})).max(100).superRefine((items,ctx)=>{
 const totals=items.filter(isBasketTotal),goods=items.filter(item=>!isBasketTotal(item));
 if(totals.length&&(totals.length!==1||totals[0].quantity!==1||(!allowZero&&totals[0].price<=0)||!goods.length))ctx.addIssue({code:"custom",message:"Добавьте товары и укажите положительную сумму в «Итого»"});
 if(!allowZero&&!totals.length)items.forEach((item,index)=>{if(item.price<0.01)ctx.addIssue({code:"custom",path:[index,"price"],message:"Укажите положительную цену или общую сумму в «Итого»"});});
});
export const itemsSchema=itemsSchemaFor();
export const needsDepartment=(role:string)=>!["admin","logistic","chief_logistic","courier","redemption","purchasing"].includes(role);
export const employeeSchema=z.object({sz:z.boolean().optional(),baseAccess:z.enum(["M","J","both"]).prefault("both"),name:z.string().trim().min(2).max(150),alias:z.string().trim().max(100),login:z.string().trim().min(1).max(100),skLogin:z.string().trim().max(100),role:z.enum(["operator","logistic","chief_logistic","courier","admin","redemption","department_head","purchasing"]),department:departmentIdSchema.optional(),salary:z.number().min(0).max(10000000),bonus:z.number().min(0).max(100)}).superRefine((employee,ctx)=>{if(needsDepartment(employee.role)&&!employee.department)ctx.addIssue({code:z.ZodIssueCode.custom,path:["department"],message:"Выберите отдел"});}).transform(employee=>({...employee,department:needsDepartment(employee.role)?employee.department:undefined}));
export function orderMissingField(o:Pick<Order,"delivery"|"address"|"addressParts"|"items"|"cdekPickupPoint"|"cdekTariff">,c:Pick<Client,"address"|"name">,role?:string){
 if(!o.delivery||!deliverySchema.safeParse(o.delivery).success)return {field:"delivery",label:"Выберите способ доставки"} as const;
 if(!c.name?.trim()||c.name.trim().length<2||/^неизвестный клиент$/i.test(c.name.trim()))return {field:"name",label:"Заполните ФИО в карточке клиента"} as const;
 if(!o.items.some(item=>!isBasketTotal(item)&&item.name.trim()))return {field:"basket",label:"Добавьте товар"} as const;
 if(!Number.isFinite(total(o))||(role==='admin'?total(o)<0:total(o)<=0))return {field:"basket",label:"Укажите положительную сумму заказа в «Итого»"} as const;
 if(!itemsSchemaFor(role==='admin').safeParse(o.items).success)return {field:"basket",label:"Заполните данные товара"} as const;
 if(!(o.address??c.address??"").trim())return {field:"address",label:"Заполните адрес"} as const;
 if(missingCourierHouse(o,c.address))return {field:"address",label:"Укажите номер дома для доставки курьером"} as const;
 const postalCode=o.addressParts?.postalCode??(o.address??c.address??"").match(/^\s*(\d{6})(?=[\s,]|$)/)?.[1]??"";
 if(!/^\d{6}$/.test(postalCode.trim()))return {field:"address",label:"Укажите почтовый индекс: 6 цифр"} as const;
 if(o.delivery==='cdek_pickup'&&!orderPickupPoint(o))return {field:'pickupPoint',label:'Выберите ПВЗ получателя'} as const;
 return null;
}
export const deliveryChannel=(delivery:DeliveryMethod|undefined)=>delivery?.startsWith("cdek_")?"cdek":delivery||"";
export const deliveryChangedAfterHandoff=(o:Pick<Order,"delivery"|"status">,delivery:DeliveryMethod|undefined)=>o.status!=="draft"&&!!o.delivery&&!!delivery&&deliveryChannel(o.delivery)!==deliveryChannel(delivery);
// Switching to CDEK after the manual-delivery confirmation route requires admin review.
export const cdekReviewOnDeliveryChange=(o:Pick<Order,"delivery"|"status"|"extra">,delivery:DeliveryMethod|undefined)=>
 ["cdek_pickup","cdek_courier"].includes(delivery||"")&&!["cdek_pickup","cdek_courier"].includes(o.delivery||"")&&(["extra","packing","phone"].includes(o.status)||o.status==="rework"&&o.extra);
export const operatorReturnLabel=(o:Pick<Order,"round">)=>o.round>1?`После ${o.round-1}-го возврата оператору`:"";
export function markZvd(o:Order,actor:Employee,value:boolean,now:string):Order{
 if(!canReviewOrders(actor)||o.status!=='check'||o.courier||o.cdekExported||o.shippedAt)throw Error('ЗВД доступен только администратору на проверке до отправки');
 return {...o,zvd:value?{at:now,by:actor.id}:undefined};
}
export const canReturnFromPacking=(o:Order,role?:string)=>['admin','logistic','chief_logistic'].includes(role||'')&&['packing','phone'].includes(o.status)&&!!o.delivery&&!o.cdekExported&&!o.cdekDeleting&&!o.shippedAt&&!o.courier&&!o.courierRecall&&!o.legacyLv?.track;
export const refusalAlreadyHandled=(o:Pick<Order,"refusalHandoffAt"|"finalHandoffAt">)=>!!(o.refusalHandoffAt||o.finalHandoffAt);
export function allowedOrderTransitions(o:Order,role?:string):Status[]{
 if(o.editRequest?.status==='editing')return [];
 if(o.zvd)return role==='admin'&&o.status==='check'?['packing']:[];
 if(role==='department_head'&&!departmentWorkStage(o)&&!headDraftStage(o))return [];
 if(courierDoorRefusal(o))return [];
 if(role==='redemption'&&o.delivery==='russian_post')return ['shipping','pickup'].includes(o.status)?['redeemed','returned']:[];
 if(o.delivery==="moscow_courier"&&o.courier)return o.status==="rework"&&['admin','operator','department_head'].includes(role||'')?["refused"]:[];
 if(courierRecalledAtWarehouse(o)){
  if(o.status==='rework')return ['admin','operator','department_head'].includes(role||'')?['packing','refused']:[];
  if(o.status==='packing'&&['admin','logistic','chief_logistic'].includes(role||''))return [...(o.packingWaybillAt?['shipping' as const]:[]),'rework'];
 }
 if(canReturnFromPacking(o,role))return [...(o.delivery?.startsWith('cdek_')?transitions[o.status]:o.packingWaybillAt?['shipping' as const]:[]),'rework',...(refusalAlreadyHandled(o)?['refused' as const]:[])];
 let allowed:Status[]=o.status==="rework"&&o.extra?["extra","refused"]:o.status==="extra"?["packing","rework","refused"]:transitions[o.status];
 if(o.status==="confirm"&&o.delivery==="moscow_courier")allowed=allowed.map(to=>to==="check"?"packing":to);
 if(o.packingReworkDelivery&&o.status==="confirm"&&(o.delivery===o.packingReworkDelivery||["russian_post","moscow_courier"].includes(o.delivery||"")))allowed=["packing","rework"];
 if(["moscow_courier","russian_post"].includes(o.delivery||"")&&["packing","phone"].includes(o.status))allowed=o.packingWaybillAt&&["admin","logistic","chief_logistic"].includes(role||"")?["shipping"]:[];
 if(o.delivery==="russian_post"&&["shipping","pickup"].includes(o.status)&&["admin","logistic","chief_logistic"].includes(role||""))allowed=["redeemed","returned"];
 if(refusalAlreadyHandled(o)){
  if(["confirm","extra","check"].includes(o.status)&&!allowed.includes("refused"))allowed=[...allowed,"refused"];
 }
 if(role==='department_head'&&!allowed.includes('refused'))allowed=[...allowed,'refused'];
 return isLogistic(role)?allowed.filter(to=>to!=="refused"||refusalAlreadyHandled(o)&&["confirm","extra"].includes(o.status)):allowed;
}
// Older unclassified returns keep their existing workflow; new returns require an explicit kind.
export function isRefusalRework(o:Pick<Order,"returnKind">){return o.returnKind!=="clarification"&&o.returnKind!=="delivery";}
export function reworkHandoff(o:Order,at:string,policy:OrderPolicy):Partial<Order>{
 if(o.confirmationTimedOut)return {confirmationTimedOut:undefined,finalHandoffAt:at,finalConfirmHours:policy.finalHours};
 if(refusalAlreadyHandled(o)&&!isRefusalRework(o))return {refusalHandoffAt:o.refusalHandoffAt||o.finalHandoffAt,finalHandoffAt:at,finalConfirmHours:policy.finalHours};
 if(isRefusalRework(o))return {round:o.round+1,refusalHandoffAt:o.refusalHandoffAt||o.finalHandoffAt||at,finalHandoffAt:at,finalConfirmHours:policy.finalHours};
 return {confirmationStartedAt:at,confirmationHours:o.extra?policy.extraConfirmationHours:policy.confirmationHours};
}
export function draftDeadline(o:Pick<Order,"status"|"createdAt"|"draftHours"|"draftRestartedUntil">){
 if(o.status!=="draft")return undefined;
 if(o.draftRestartedUntil)return o.draftRestartedUntil;
 if(o.draftHours===null)return undefined;
 return internalDeadline(o.createdAt,o.draftHours??24);
}
export function finalNoAnswerDeadline(o:Order,contact:string,now:string){
 if(o.finalConfirmHours===null||!o.finalHandoffAt||!["confirm","extra"].includes(o.status))return undefined;
 return internalDeadline(o.finalHandoffAt,o.finalConfirmHours??24);
}
export function confirmationDeadline(o:Order){
 if(!["confirm","extra"].includes(o.status))return undefined;
 if(o.finalHandoffAt)return finalNoAnswerDeadline(o,o.contact,o.finalHandoffAt);
 if(!o.confirmationStartedAt||o.confirmationHours===null)return undefined;
 return internalDeadline(o.confirmationStartedAt,o.confirmationHours??48);
}
export function validateTransition(o:Order,to:Status,c:Client,reason:string,role?:string,returnKind?:Order["returnKind"]){
 if(to==="rework"&&returnKind==="refusal"&&refusalAlreadyHandled(o))throw Error("Отказ клиента уже отрабатывался. Повторный отказ завершает заказ; выберите отмену, а не возврат оператору");
 const deadline=draftDeadline(o);if(deadline&&Date.now()>=Date.parse(deadline))throw Error("Срок оформления истёк. Заказ подлежит отмене");
 if(o.status==="rework"&&o.reworkDeadline&&Date.now()>=Date.parse(o.reworkDeadline))throw Error("Срок доработки истёк. Заказ подлежит отмене");
 if(o.returnKind==="delivery"&&o.status==="rework"&&["confirm","extra"].includes(to)&&!["russian_post","moscow_courier"].includes(o.delivery||""))throw Error("Согласуйте с клиентом смену доставки, выберите Почту России или курьера Москвы и сохраните заказ");
 if(["draft","rework"].includes(o.status)&&(["confirm","extra"].includes(to)||to==='packing'&&courierRecalledAtWarehouse(o))){const missing=orderMissingField(o,c,role);if(missing)throw Error(missing.label);}
 if(["confirm","extra","check","packing","shipping"].includes(to)&&missingCourierHouse(o,c.address))throw Error("Укажите номер дома для доставки курьером");
 const allowed=allowedOrderTransitions(o,role);
 if(!allowed.includes(to))throw new Error("Этот переход недоступен для текущего этапа");
 if(["confirm","extra","check","packing"].includes(to)&&(!(o.address??c.address).trim()||!o.items.length))throw new Error("Заполните адрес клиента и корзину заказа");
 if(["rework","refused","returned"].includes(to)&&!reason.trim())throw new Error("Укажите причину возврата или отказа");
}
export function seed():State{
 const employees:Employee[]=[{id:"anna",name:"Оператор 1",alias:"Оператор 1",login:"a.kovaleva",skLogin:"anna_k",role:"operator",salary:40000,bonus:5,version:1},{id:"maria",name:"Оператор 2",alias:"Оператор 2",login:"m.sokolova",skLogin:"maria_s",role:"operator",salary:40000,bonus:5,version:1},{id:"denis",name:"Логист",alias:"Логист",login:"d.pavlov",skLogin:"denis_p",role:"logistic",salary:45000,bonus:3,version:1},{id:"admin",name:"Администратор",alias:"Админ",login:"admin",skLogin:"",role:"admin",salary:0,bonus:0,version:1}];
 return {clients:[],orders:[],employees,events:[],settings:{retentionDays:30}};
}

export function orderShipmentAt(o:Pick<Order,'delivery'|'shippedAt'|'cdekTransferredAt'|'courier'|'courierHandedAt'>){
 const accepted=o.delivery==='moscow_courier'?o.courierHandedAt||o.courier?.acceptedAt:undefined;
 if(accepted&&(!o.shippedAt||Date.parse(accepted)<Date.parse(o.shippedAt)))return accepted;
 return o.delivery?.startsWith('cdek_')?o.cdekTransferredAt||o.shippedAt:o.shippedAt;
}

// Lifecycle timestamps are first-occurrence dates; subsequent actions remain in history.
export function orderDatesForTransition(order:Order,to:Status,at:string):Partial<Order>{
 const dates:Partial<Order>={};
 if(order.status==="check"&&["packing","extra"].includes(to)&&!order.adminReviewedAt)dates.adminReviewedAt=at;
 if((order.status==="confirm"&&["check","extra","packing"].includes(to)||order.status==="extra"&&to==="packing")&&!order.confirmedAt)dates.confirmedAt=at;
 if(to==="shipping"&&!order.shippedAt)dates.shippedAt=at;
 if(to==="redeemed"&&!order.redeemedAt)dates.redeemedAt=at;
 if(to==="returned"&&!order.returnedAt)dates.returnedAt=at;
 if(to==="refused"&&!order.cancelledAt)dates.cancelledAt=at;
 return dates;
}

export const sourceSheet=(source:string)=>source.match(/\.xlsx · (.+)$/i)?.[1]||"";
export const clientSheet=(c:Pick<Client,"sheet"|"source">)=>{const sheet=c.sheet??sourceSheet(c.source);return sheet==="ТК"||sheet==="ТКП"?"П":sheet;};
export function clientAssignment(c:Client,owner:string,now:string,firstSheet="Т1"):Partial<Client>{
 if(c.owner===owner)return {};
 if(!owner)return {dismissedOwner:undefined,permanentOwner:undefined,retentionExtensionUntil:undefined,importRetentionUntil:undefined,owner:"",assignedUntil:"",trialUntil:undefined,trialReturnSheet:undefined,assignmentStartedAt:undefined};
 const until=new Date(Date.parse(now)+86400000).toISOString();
 return {dismissedOwner:undefined,permanentOwner:undefined,retentionExtensionUntil:undefined,importRetentionUntil:undefined,owner,sheet:"К",trialUntil:until,assignedUntil:until,assignmentStartedAt:now,trialReturnSheet:clientSheet(c)||firstSheet,returnSheet:c.returnSheet||((clientSheet(c)!=="К"&&clientSheet(c))||firstSheet)};
}
function retentionResult(c:Client,orders:Order[],now=Date.now(),retentionDays=35,explicitPolicy=false):Client{
 if(!c.owner)return c;
 if(c.dismissedOwner===c.owner){
  if(orders.some(o=>o.clientId===c.id&&["new","accepted","sent"].includes(orderGroup(o.status).id)))return {...c,assignedUntil:"",trialUntil:undefined,trialReturnSheet:undefined};
  return {...c,owner:"",dismissedOwner:undefined,permanentOwner:undefined,assignedUntil:"",trialUntil:undefined,trialReturnSheet:undefined,assignmentStartedAt:undefined,importRetentionUntil:undefined,retentionExtensionUntil:undefined,orderRequest:undefined,releasedAt:new Date(now).toISOString(),sheet:["ЧС","ПВ"].includes(clientSheet(c))?clientSheet(c):c.returnSheet||clientSheet(c),returnSheet:undefined};
 }
 if(c.permanentOwner===c.owner)return {...c,assignedUntil:"",trialUntil:undefined,trialReturnSheet:undefined};
 if(orders.some(o=>o.clientId===c.id&&o.zvd))return {...c,assignedUntil:"",trialUntil:undefined,trialReturnSheet:undefined};
 const original=c.returnSheet??(clientSheet(c)==="К"?"П":clientSheet(c));
 const own=orders.filter(o=>o.clientId===c.id&&o.manager===c.owner&&(!c.assignmentStartedAt||o.createdAt>=c.assignmentStartedAt));
 const active=orders.some(o=>o.clientId===c.id&&["new","accepted","sent"].includes(orderGroup(o.status).id));
 // Recover the original one-day assignment deadline; reconciliation must not restart it.
 const trialUntil=c.trialUntil||(!own.length&&!c.importRetentionUntil&&Number.isFinite(Date.parse(c.assignmentStartedAt||""))?new Date(Math.max(Date.parse(c.assignmentStartedAt!)+86400000,Date.parse(c.retentionExtensionUntil||"")||0)).toISOString():undefined);
 if(trialUntil&&!own.length&&!active){return Date.parse(trialUntil)>now?{...c,trialUntil,assignedUntil:trialUntil}:{...c,owner:"",distributedAt:new Date(now).toISOString(),releasedAt:new Date(now).toISOString(),sheet:c.trialReturnSheet||"Т1",assignedUntil:"",trialUntil:undefined,trialReturnSheet:undefined,assignmentStartedAt:undefined,returnSheet:undefined};}
 const base={...c,trialUntil:undefined,trialReturnSheet:undefined,sheet:"К",returnSheet:original,assignedUntil:"",assignmentStartedAt:c.assignmentStartedAt||own.map(o=>o.createdAt).filter(Boolean).sort()[0]};
 if(active||(!own.length&&!c.importRetentionUntil))return base;
 const paid=own.filter(o=>o.status==="redeemed");
 // Missing historical redemption dates must not silently release a client.
 if(paid.some(o=>!o.redeemedAt||!Number.isFinite(Date.parse(o.redeemedAt))))return base;
 // A saved operator policy supersedes the imported deadline only with known redemption dates.
 const until=Math.max(paid.length?Math.max(...paid.map(o=>Date.parse(o.redeemedAt!)))+retentionDays*86400000:0,explicitPolicy&&paid.length?0:Date.parse(c.importRetentionUntil||"")||0,Date.parse(c.retentionExtensionUntil||"")||0);
 if(until>now)return {...base,assignedUntil:new Date(until).toISOString()};
 return {...base,retentionExtensionUntil:undefined,owner:"",releasedAt:new Date(now).toISOString(),sheet:paid.length?"П":original,returnSheet:undefined,assignmentStartedAt:undefined};
}

function retentionWithPV(c:Client,orders:Order[],now:number,days:number,explicitPolicy:boolean):Client{
 const next=retentionResult(c,orders,now,days,explicitPolicy),related=orders.filter(o=>o.clientId===c.id);
 if(!c.manualSheet&&!related.some(o=>o.pv||o.blacklistedAt))return next;
 const events=related.flatMap(o=>o.blacklistedAt?[{at:o.blacklistedAt,sheet:'ЧС',startedAt:'',blacklistReason:o.blacklistReason}]:o.status==='redeemed'&&o.redeemedAt?[{at:o.redeemedAt,sheet:next.owner?'К':'П',startedAt:'',blacklistReason:undefined}]:o.pv?[{at:o.status==='returned'?o.returnedAt||o.updatedAt:o.status==='refused'?o.cancelledAt||o.updatedAt:o.pvMarkedAt||o.createdAt,sheet:['returned','refused'].includes(o.status)?'ЧС':'ПВ',startedAt:o.createdAt,blacklistReason:['returned','refused'].includes(o.status)?`Заказ ${o.id} с меткой ПВ: ${o.status==='returned'?'возврат':'отказ'}${o.reason?' — '+o.reason:''}`:undefined}]:[]).filter(e=>!c.manualSheet||Date.parse(e.at)>Date.parse(c.manualSheet.at)).sort((a,b)=>b.at.localeCompare(a.at));
 const latest=events[0];if(!latest)return c.manualSheet?.sheet==='ПВ'&&next.owner?{...next,sheet:'ПВ'}:next;
 // A purchase while the PV order was in progress wins over that order's later return.
 // Older purchases, completed before a new PV order existed, do not exempt that new order.
 const paidDuringPV=latest.startedAt&&related.some(o=>o.status==='redeemed'&&o.redeemedAt&&Date.parse(o.redeemedAt)>=Date.parse(latest.startedAt));
 return {...next,sheet:paidDuringPV?(next.owner?'К':'П'):latest.sheet,blacklistReason:!paidDuringPV&&latest.sheet==='ЧС'?latest.blacklistReason:undefined};
}

export function applyRetention(c:Client,orders:Order[],now=Date.now(),days=35,explicitPolicy=false):Client{
 const next=retentionWithPV(c,orders,now,days,explicitPolicy);
 if(c.owner&&!next.owner)next.releasedFromOwner=c.owner;
 // Route only a new release; never redistribute already free clients or lift blacklist/PV restrictions.
 if(!c.owner||next.owner||['ЧС','ПВ'].includes(clientSheet(next)))return next;
 const detectedBase=nameBase(c.name||''),base=detectedBase||c.baseType;
 if(!base)return {...next,releaseBaseReview:true};
 const hasPurchase=orders.some(o=>o.clientId===c.id&&o.status==='redeemed')||c.legacyOrderHistory?.some(o=>o.status==='paid');
 return {...next,baseType:base,sheet:hasPurchase?'П':base==='J'?'ж1':'Т1',releaseBaseReview:!detectedBase};
}

export function clientAddressFromOrder(o:Pick<Order,'address'|'addressParts'>){
 if(!o.address?.trim())return null;
 return {address:o.address.trim(),addressParts:o.addressParts||null,city:o.addressParts?.city||'',addressReview:false,addressProcessingError:false};
}

export const orderEditingLocked=(employee:Pick<Employee,"role"|"id">,order:Pick<Order,"status"|"manager"|"courier"|"cdekExported"|"cdekDeleting">)=>order.status==="check"&&canReviewOrders(employee)?false:employee.role==="department_head"?!(departmentWorkStage(order)||headDraftStage(order)):order.status==="check"&&employee.role!=="admin"?true:employee.role==="operator"?(order.manager!==employee.id||!["draft","rework"].includes(order.status)):!["logistic","chief_logistic","admin","redemption"].includes(employee.role);
export const scheduledCalls=(orders:Order[],employee:Pick<Employee,"id"|"role"|"department">,staff:Employee[]=[])=>orders.filter(o=>["callback","missed"].includes(o.contact)&&!!o.due&&Number.isFinite(Date.parse(o.due))&&(employee.role==="department_head"?!(!o.courier&&["confirm","extra"].includes(o.status))&&isDepartmentOrder(employee,o,staff)&&(departmentWorkStage(o)||headDraftStage(o)):employee.role==="operator"?o.manager===employee.id&&["draft","rework"].includes(o.status):isLogistic(employee.role)?(!o.courier&&["confirm","extra","pickup"].includes(o.status)):employee.role==="courier"?o.courier?.id===employee.id&&courierPhase(o)==="confirmation":false)).sort((a,b)=>Date.parse(a.due)-Date.parse(b.due));
export const callAuthor=(o:Order,employees:Employee[])=>o.contactAuthor?.name?(o.contactAuthor.role==="department_head"?"Руководитель · ":"")+o.contactAuthor.name:employees.find(e=>e.id===(["draft","rework"].includes(o.status)?o.manager:o.logistic))?.name||"";
export const logisticCallsDue=(orders:Order[],actorId:string,now:number)=>scheduledCalls(orders,{id:actorId,role:"logistic"}).filter(o=>Date.parse(o.due)<=now);

export function assignedClients(clients:Client[],employees:Employee[],viewer:Employee){
 const owners=new Set(viewer.role==="department_head"?employees.filter(e=>e.role==="operator"&&managesWorkDepartment(viewer,e.department,employees)).map(e=>e.id):[viewer.id]);
 return clients.filter(c=>owners.has(c.owner));
}

export function departmentOrders(orders:Order[],employees:Employee[],viewer:Employee){
 const operators=new Set(employees.filter(e=>e.role==="operator"&&managesWorkDepartment(viewer,e.department,employees)).map(e=>e.id));
 return orders.filter(o=>operators.has(o.manager));
}

export const canCreateRedemptionStaff=(e:Employee|undefined)=>e?.role==="redemption"&&e.canCreateRedemptionStaff===true;

export function employeeForManager(actor:Employee|undefined,data:unknown,existing?:Employee){
 if(actor?.role==="redemption"){
  if(!canCreateRedemptionStaff(actor)||existing)throw Error("Доступно только добавление сотрудников выкупа");
  return employeeSchema.parse({...((data&&typeof data==="object")?data:{}),role:"redemption",department:undefined});
 }
 if(actor?.role==="chief_logistic"){
  if(existing&&existing.role!=="logistic")throw Error("Можно изменять только логистов");
  return employeeSchema.parse({...((data&&typeof data==="object")?data:{}),role:"logistic",department:undefined});
 }
 if(actor?.role!=="department_head")return employeeSchema.parse(data);
 if(!actor.department)throw Error("Сначала назначьте отдел руководителю");
 if(existing&&(existing.role!=="operator"||existing.department!==actor.department))throw Error("Можно изменять только операторов своего отдела");
 return employeeSchema.parse({...((data&&typeof data==="object")?data:{}),role:"operator",department:actor.department});
}

export const packingStage=(order:Order)=>!["moscow_courier","russian_post"].includes(order.delivery||"")&&order.status==="redeemed"?"completed":order.delivery==='moscow_courier'&&order.status==='rework'?'operator':order.courier?.phase==='recall_returned'?"new":["moscow_courier","russian_post"].includes(order.delivery||"")&&order.status==="redeemed"?((order.paymentReceivedAt||order.importedPayment||order.priorPremiumPaid?.paymentAccepted)?"payment_received":"paid"):courierWarehouseReturn(order)?(order.warehouseReturnedAt?"warehouse_returned":"returned"):(order.legacyLv?.trial===false&&["cdek_pickup","cdek_courier"].includes(order.delivery||"")&&["shipping","pickup"].includes(order.status))||order.cdekExported&&order.cdekWaybillReceived?"dispatched":(order.cdekExported||order.delivery==="moscow_courier"&&!!order.courier||["moscow_courier","russian_post"].includes(order.delivery||"")&&["shipping","pickup","redeemed"].includes(order.status))?"exported":order.packingWaybillAt?"waybill":(!["moscow_courier","russian_post"].includes(order.delivery||"")&&order.cdekTariff)?"calculated":"new";

export const waitingForLogistic=(o:Order)=>["confirm","extra"].includes(o.status)&&!o.courier;
export const canOperatorReachClient=(e:Pick<Employee,"id"|"role"|"department">,o:Order,staff:Employee[]=[])=>isOrderOperator(e,o,staff)&&waitingForLogistic(o)&&o.contact==="missed"&&!o.cdekDeleting&&!o.clientWaiting;
export const canOperatorAmendMissed=(e:Pick<Employee,"id"|"role"|"department">,o:Order,staff:Employee[]=[])=>e.role==="operator"&&canOperatorReachClient(e,o,staff)&&!o.cdekExported;
export const operatorCallBlocked=(e:Pick<Employee,"id"|"role">,o:Order)=>e.role==="operator"&&waitingForLogistic(o)&&!canOperatorReachClient(e,o);
export function markClientWaiting(e:Employee,o:Order,now:string,staff:Employee[]=[]):Order{
 if(!canOperatorReachClient(e,o,staff))throw Error("Сообщить логисту можно только по своему заказу с недозвоном");
 return {...o,contact:"none",due:"",reason:"",clientWaiting:{at:now,by:e.id,name:e.name},confirmationRequest:o.confirmationRequest?{...o.confirmationRequest,handledAt:now}:undefined};
}
export const pendingConfirmationRequest=(o:Order)=>o.status==="confirm"&&!!o.confirmationRequest&&!o.confirmationRequest.handledAt;
export function nextExtraConfirmationAt(now:string){
 const day=new Date(Date.parse(now)+3*3600000);
 day.setUTCDate(day.getUTCDate()+1);day.setUTCHours(6,0,0,0);
 return day.toISOString();
}
export const confirmationStage=(order:Order,now=Date.now(),policy:OrderPolicy=defaultOrderPolicy)=>{
 if(order.clientWaiting&&waitingForLogistic(order))return order.status==="extra"?"repeat":"new";
 // A client-requested first call is separate from the logistic's own call results.
 if(pendingConfirmationRequest(order))return Date.parse(order.confirmationRequest!.at)-now>5*60000?"callback":"new";
 if(order.contact==='missed'&&Number.isFinite(Date.parse(order.due))){
  const ready=Date.parse(order.due)<=now;
  return order.status==='extra'?(ready?'repeat':'repeat_missed'):(ready?'new':'missed');
 }
 const autoCallback=order.status==='extra'&&order.contact==='callback'&&!!order.extraCallbackAt&&order.due===order.extraCallbackAt;
 if(autoCallback&&Date.parse(order.due)>now)return 'repeat_callback';
 const deadline=confirmationDeadline(order);
 const stage=deadline&&internalElapsed(now,Date.parse(deadline))<=policy.finalWarningHours*3600000?"expiring":order.contact==="none"||autoCallback?"new":order.contact;
 return order.status==="extra"?(stage==="new"?"repeat":"repeat_"+stage):stage;
};

export const hasActiveOrder=(orders:Order[],clientId:string)=>orders.some(o=>o.clientId===clientId&&["new","accepted","sent"].includes(orderGroup(o.status).id));


export const extraCheckLabel=(order:Pick<Order,"extra"|"status">)=>!order.extra?"":(["packing","phone","shipping","pickup","redeemed","returned"].includes(order.status)?"После доп. проверки":"Нужна доп. проверка");

export const hideClientPhone=(role?:string)=>role==="operator"||role==="department_head";

export const deliveryQueue=(order:Order,view:string)=>view==="moscow"?order.delivery==="moscow_courier":view==="post"?order.delivery==="russian_post":view==="shipping"?order.status!=="redeemed"&&!["moscow_courier","russian_post"].includes(order.delivery||""):true;

export function callTimeClass(due:string,now:number){
 const elapsed=now-Date.parse(due);
 return !Number.isFinite(elapsed)||elapsed<0?"":elapsed<300000?"call-due":"overdue-call";
}

export const reworkDeadlineFrom=(at:string,hours:number|null=96)=>hours===null?undefined:internalDeadline(at,hours);
export function validateReworkCall(order:Pick<Order,"status"|"reworkDeadline">,due:string){
 if(order.status==="rework"&&order.reworkDeadline&&Date.parse(due)>Date.parse(order.reworkDeadline))throw Error("Звонок нельзя назначить позже срока доработки заказа");
}
export function reworkTimeLeft(deadline:string,now:number){
 const minutes=Math.max(0,Math.ceil(internalElapsed(now,Date.parse(deadline))/60000));
 if(!Number.isFinite(minutes))return "";
 return minutes===0?"Срок истёк — отмена заказа":`${Math.floor(minutes/1440)} д ${Math.floor(minutes%1440/60)} ч ${minutes%60} мин`;
}

export function reworkStage(order:Pick<Order,"reworkDeadline"|"contact"> & {extra?:boolean;delivery?:Order['delivery'];courier?:Order['courier']},now:number,policy:OrderPolicy=defaultOrderPolicy){
 if(order.delivery==='moscow_courier'&&order.courier?.phase==='operator'&&order.courier.doorRefusal&&!order.courier.doorRefusal.resolvedAt)return 'new';
 const stage=order.reworkDeadline&&internalElapsed(now,Date.parse(order.reworkDeadline))<=policy.reworkWarningHours*3600000?"expiring":order.contact==="missed"?"missed":order.contact==="callback"?"callback":"new";
 return order.extra?"extra_"+stage:stage;
}

export function orderLocation(order:Order){
 if(order.zvd)return "ЗВД · у администратора";
 if(order.delivery==="moscow_courier")return courierParcelLocation(order);
 if(["cdek_pickup","cdek_courier"].includes(order.delivery||"")&&order.status==="redeemed")return "Доставлен клиенту";
 if(["draft","rework"].includes(order.status))return "У оператора";
 if(order.status==="check")return "У Администратора";
 if(["shipping","pickup"].includes(order.status)&&order.delivery==="russian_post")return "У Почты России";
 if(["cdek_pickup","cdek_courier"].includes(order.delivery||"")&&(order.cdekTransferredAt||order.cdekStatus?.code==="CREATED"))return "У СДЭК";
 if(["confirm","extra","packing","phone","shipping","pickup"].includes(order.status))return "У логиста";
 return "—";
}

export const canAdminEditReturnedCdekOrder=(o:Pick<Order,"status"|"cdekReturnedAt"|"cdekExported">)=>!!o.cdekReturnedAt&&!o.cdekExported&&["packing","phone"].includes(o.status);
export const canLogisticEditBasket=(o:Order)=>['packing','phone'].includes(o.status)&&!!o.delivery?.startsWith('cdek_')&&!o.cdekExported&&!o.cdekDeleting&&!o.shippedAt&&!o.courier;
export const canEditOrderRecipientName=(e:Pick<Employee,'role'>,o:Pick<Order,'status'|'shippedAt'|'cdekExported'|'cdekDeleting'|'courier'>)=>['admin','logistic','chief_logistic'].includes(e.role)&&['draft','rework','confirm','extra','packing','phone'].includes(o.status)&&!o.shippedAt&&!o.cdekExported&&!o.cdekDeleting&&!o.courier;
export const canLogisticEditOrder=(o:Pick<Order,"status"|"cdekExported"|"courier">)=>!o.courier&&!o.cdekExported&&!["redeemed","returned"].includes(o.status);

export const teamEmployees=(staff:Employee[],viewer:Employee)=>staff.filter(e=>viewer.role==="admin"||canCreateRedemptionStaff(viewer)&&e.role==="redemption"||viewer.role==="chief_logistic"&&e.role==="logistic"||viewer.role==="department_head"&&e.role==="operator"&&managesWorkDepartment(viewer,e.department,staff));

export const canReceivePayment=(order:Order,role:string)=>["admin","logistic","chief_logistic"].includes(role)&&["moscow_courier","russian_post"].includes(order.delivery||"")&&order.status==="redeemed"&&!order.paymentReceivedAt&&!order.importedPayment&&!order.priorPremiumPaid?.paymentAccepted;

export const releasedOrderReadOnly=(role:Employee['role'],o:Pick<Order,'status'|'manager'>,c:Pick<Client,'owner'>|undefined)=>['operator','department_head'].includes(role)&&o.status==='redeemed'&&(!c?.owner||c.owner!==o.manager);
export const closedOrderCallBlocked=(e:Pick<Employee,"id"|"role">,o:Pick<Order,"status"|"manager">,c:Pick<Client,"owner">)=>releasedOrderReadOnly(e.role,o,c)||e.role==="operator"&&["refused","redeemed"].includes(o.status)&&c.owner!==e.id;

export function clientSheetLabel(c:Pick<Client,'sheet'|'source'|'blacklistReason'>){
 const sheet=clientSheet(c);return sheet==='ЧС'?`ЧС · ${c.blacklistReason?.trim()||'Причина не указана'}`:sheet;
}
