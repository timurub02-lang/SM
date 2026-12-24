import {managesMnvTeam,mnvTeamSnapshot} from './mnv-team.ts';
import {canRequestMnvSignature,hasMnvFinanceAccess} from './mnv-finance.ts';
import {canViewCMCalls} from './cmcalls-access.ts';
import {canViewReleaseHistory} from './operator-release-access.ts';
import {canReviewCalls} from './call-review-access.ts';
import {managesWorkDepartment} from './head-vacation.ts';
import {canReviewOrders,canDecideSkOrders} from './order-review-access.ts';
import {headConfirmationTarget,canHeadRequestEdit} from './head-confirmation.ts';
import {visibleOrderHistoryText} from './order-change-history.ts';
import {canSelectOrderPickupPoint} from './order-pickup-point.ts';
import {releasedOrderReadOnly,canEditOrderRecipientName} from './crm.ts';
import {impersonationBlocksPhone} from './impersonation.ts';
import {canEditMoscowOrderDetails,canHandleCourierDoor,canEditRecalledCourierOrder,courierRecalledAtWarehouse} from './courier.ts';
import {isLogistic,canCreateRedemptionStaff} from './crm.ts';
import {allowedOrderTransitions,canOperatorAmendMissed,canOperatorReachClient,canLogisticEditBasket,canLogisticEditOrder,orderEditingLocked,type Employee,type State,type Client,type Order} from './crm.ts';
import {headDraftStage,departmentWorkStage,isDepartmentOrder} from './department-orders.ts';
export const canUseMobileWorkspace=(employee:Pick<Employee,'role'>)=>employee.role==='admin';
export function canOpenClientCard(e:Pick<Employee,'id'|'role'>,c?:Pick<Client,'owner'>){return !!c&&(e.role!=='operator'||c.owner===e.id);}
export function ownsClient(e:Employee,c:Client,staff:Employee[]){return e.role==='admin'||e.role==='operator'&&c.owner===e.id||e.role==='department_head'&&!!e.department&&staff.some(x=>x.id===c.owner&&x.role==='operator'&&managesWorkDepartment(e,x.department,staff));}
export function seesOrder(e:Employee,o:Order,staff:Employee[]){
 if(e.role==='admin'||o.status==='check'&&canReviewOrders(e))return true;
 if(o.zvd&&!['operator','department_head'].includes(e.role))return false;
 if(e.role==='courier')return o.delivery==='moscow_courier'&&o.courier?.id===e.id;
 if(e.role==='operator')return o.manager===e.id;
 if(e.role==='department_head')return !!e.department&&staff.some(x=>x.id===o.manager&&x.role==='operator'&&managesWorkDepartment(e,x.department,staff));
 if(isLogistic(e.role))return true;
 return e.role==='redemption'&&['shipping','pickup','redeemed','returned'].includes(o.status);
}
export function hideClientNumbers(c:Client):Client{
 // Imported columns can repeat the main and linked phone numbers.
 return {...c,phone:'',linkedPhones:undefined,importFields:undefined};
}
export function visibleState(s:State,e:Employee):State{
 if(e.role==='admin')return s;
 if(e.role==='purchasing')return {clients:[],orders:[],employees:[e],...(managesMnvTeam(e)?mnvTeamSnapshot(s,e):{}),events:[],incoming:[],settings:{retentionDays:0}};
 if(e.role==='courier'){
  const orders=s.orders.filter(o=>seesOrder(e,o,s.employees)).map(o=>({...o,paymentReceipt:undefined,courierReward:undefined,manager:'',logistic:'',paymentReceivedBy:undefined}));
  return {orders,clients:s.clients.filter(c=>orders.some(o=>o.clientId===c.id)).map(c=>({id:c.id,name:c.name,phone:c.phone,city:c.city,address:c.address,source:'',owner:'',assignedUntil:'',createdAt:c.createdAt,version:c.version})),employees:[e],events:[],incoming:[],settings:{retentionDays:0,orderPolicy:s.settings?.orderPolicy}};
 }
 const ownedClientIds=new Set(s.clients.filter(c=>ownsClient(e,c,s.employees)).map(c=>c.id));
 const orders=s.orders.filter(o=>(!o.zvd||['operator','department_head'].includes(e.role))&&(seesOrder(e,o,s.employees)||ownedClientIds.has(o.clientId)));const orderIds=new Set(orders.map(o=>o.id));
 const orderClientIds=new Set(orders.map(o=>o.clientId));
 const clients=s.clients.filter(c=>ownedClientIds.has(c.id)||orderClientIds.has(c.id));const ids=new Set(clients.map(c=>c.id));
 const staffIds=new Set([e.id,...orders.flatMap(o=>[o.manager,o.logistic]),...clients.map(c=>c.owner)]);
 const employees=s.employees.filter(x=>staffIds.has(x.id)||canCreateRedemptionStaff(e)&&x.role==='redemption'||isLogistic(e.role)&&x.role==='courier'||e.role==='chief_logistic'&&x.role==='logistic'||e.role==='department_head'&&x.role==='operator'&&managesWorkDepartment(e,x.department,s.employees)).map(x=>({...x,vacation:x.id===e.id?x.vacation:undefined,leaderPremium:x.id===e.id?x.leaderPremium:undefined,salary:x.id===e.id||e.role==='chief_logistic'&&x.role==='logistic'||e.role==='department_head'&&x.role==='operator'&&x.department===e.department?x.salary:0,bonus:x.id===e.id||e.role==='chief_logistic'&&x.role==='logistic'||e.role==='department_head'&&x.role==='operator'&&x.department===e.department?x.bonus:0}));
 // Only the name, department and relevant assignment are needed by the vacation picker.
 if(e.role==='department_head')for(const head of s.employees.filter(x=>x.role==='department_head'&&x.department&&x.id!==e.id)){
  const entry={id:head.id,name:head.name,role:head.role,department:head.department,version:head.version,login:'',alias:'',skLogin:'',salary:0,bonus:0,vacation:head.vacation?.substitute===e.id?head.vacation:undefined};
  const i=employees.findIndex(x=>x.id===head.id);
  if(i<0)employees.push({...entry,leaderPremium:undefined});else employees[i]={...entry,leaderPremium:undefined};
 }
 const hidePhone=e.role==='operator'||e.role==='department_head';
 const reviewClients=new Set(canReviewOrders(e)?orders.filter(o=>o.status==='check').map(o=>o.clientId):[]);
 return {...s,clients:clients.map(c=>hidePhone?{...hideClientNumbers(c),phone:reviewClients.has(c.id)?c.phone:''}:c),orders:orders.map(o=>{if(isLogistic(e.role))return o;const {paymentReceipt,courierReward,...rest}=o;return {...rest,paymentReceivedAmount:paymentReceipt?.amount};}),employees,events:s.events.filter(x=>ids.has(x.clientId)&&(!x.orderId||orderIds.has(x.orderId))).map(x=>({...x,text:visibleOrderHistoryText(x.text,e.role)})),incoming:(s.incoming||[]).filter(x=>ids.has(x.clientId||''))};
}
export function authorizeCrm(e:Employee,p:any,s:State){
 const allow=(ok:boolean)=>{if(!ok)throw Error('Недостаточно прав для этого действия');};
 if(p.action==='addClientPhone')return allow(e.role==='admin');
 if(p.action==='changeOrderOperator'||p.action==='rollbackOrder')return allow(e.role==='admin');
 if(p.action==='headVacation')return allow(e.role==='admin'||e.role==='department_head');
 if(e.role==='admin')return;
 if(canReviewOrders(e)&&s.orders.some(o=>o.id===p.id&&o.status==='check')&&['transition','markZvd','markPV','markBlacklist','comment'].includes(p.action))return;
 if(['markZvd','markBlacklist'].includes(p.action))return allow(false);
 if(e.role==='purchasing')return allow(managesMnvTeam(e)&&['saveEmployee','deleteEmployee'].includes(p.action));
 if(e.role==='courier')return allow(p.action==='readReminder'||['courierOutcome','courierAccept','courierWorkflow','contact'].includes(p.action)&&s.orders.some(o=>o.id===p.id&&seesOrder(e,o,s.employees)));
 if(['missIncoming','readReminder','closeIncoming','transferIncoming','assignIncoming','linkIncomingClient','createIncomingClient'].includes(p.action))return;
 const client=s.clients.find(c=>c.id===(p.clientId||p.id));
 const order=s.orders.find(o=>o.id===p.id);
 if(order&&releasedOrderReadOnly(e.role,order,s.clients.find(c=>c.id===order.clientId)))return allow(false);
 if(['settings','setCMCallsMenuVisibility','import','normalizeImportedAddresses','releaseExpired'].includes(p.action))return allow(false);
 if(p.action==='deleteEmployee')return allow(e.role==='department_head'&&!!e.department);
 if(p.action==='saveEmployee')return allow(canCreateRedemptionStaff(e)&&!p.id||e.role==='chief_logistic'||e.role==='department_head'&&!!e.department);
 if(p.action==='createClient')return allow(e.role==='department_head');
 if(['createClientReminder','closeClientReminder'].includes(p.action))return allow(!!client&&canOpenClientCard(e,client)&&visibleState(s,e).clients.some(c=>c.id===client.id));
 if(p.action==='saveClientWork')return allow(e.role==='operator'&&!!client&&client.owner===e.id);
 if(p.action==='updateClient')return allow(!!client&&(ownsClient(e,client,s.employees)||isLogistic(e.role)));
 if(p.action==='createOrder'&&typeof p.incomingId==='string')return allow(['operator','department_head'].includes(e.role));
 if(['createOrder','requestOrder','decideOrderRequest'].includes(p.action))return allow(!!client&&ownsClient(e,client,s.employees)&&(p.action!=='decideOrderRequest'||e.role==='department_head'));
 if(['incomingBuyoutInfo','requestShipmentReturn','requestShipmentChange','requestOrderCancellation','requestOrderEdit','incomingResult'].includes(p.action)&&typeof p.incomingId==='string'&&['operator','department_head'].includes(e.role))return;
 if(!order||!seesOrder(e,order,s.employees))return allow(false);
 if(e.role==='redemption'&&order.delivery==='russian_post'&&!['incomingResult','resolveShipmentRequest'].includes(p.action)){
  return allow(p.action==='transition'&&allowedOrderTransitions(order,e.role).includes(p.to));
 }
 if(p.action==='requestOrderEdit')return allow(canHeadRequestEdit(e,order,s.employees));
 if(p.action==='confirmByHead')return allow(isDepartmentOrder(e,order,s.employees)&&!!headConfirmationTarget(order));
 if(p.action==='requestOrderCancellation')return allow(['operator','department_head'].includes(e.role)&&typeof p.incomingId==='string');
 if(p.action==='resolveShipmentRequest')return allow(isLogistic(e.role)||e.role==='redemption');
 if(p.action==='resolveOrderEdit')return allow(isLogistic(e.role));
 if(p.action==='completeOrderEdit')return allow(['operator','department_head'].includes(e.role));
 if(p.action==='resolveOrderCancellation')return allow(isLogistic(e.role));
 if(p.action==='selectOrderPickupPoint')return allow(canSelectOrderPickupPoint(order,e,s.employees));
 if(p.action==='reportPostalBuyout')return allow(order.delivery==='russian_post'&&['shipping','pickup'].includes(order.status)&&(e.role==='operator'&&order.manager===e.id||e.role==='department_head'&&isDepartmentOrder(e,order,s.employees)));
 if(p.action==='reconcileWarehouseReturn')return allow(isLogistic(e.role));
 if(p.action==='keepPostalSent')return allow(isLogistic(e.role)&&order.delivery==='russian_post');
 if(p.action==='savePostalTracking')return allow(isLogistic(e.role)&&order.delivery==='russian_post');
 if(p.action==='updateRecipientName')return allow(canEditOrderRecipientName(e,order));
 if(p.action==='updateMoscowDetails')return allow(canEditMoscowOrderDetails(e,order));
 if(p.action==='saveCourierReward'||p.action==='updateLogisticComment')return allow(isLogistic(e.role));
 if(p.action==='updateOrder'&&p.operatorFollowup===true)return allow(canOperatorAmendMissed(e,order,s.employees));
 if(p.action==='clientWaiting')return allow(canOperatorReachClient(e,order,s.employees));
 if(p.action==='incomingResult')return;
 if(e.role==='department_head'){
  if(p.action==='updateOrder')return allow(isDepartmentOrder(e,order,s.employees)&&(headDraftStage(order)||order.status==='rework'&&departmentWorkStage(order)||canEditRecalledCourierOrder(order,e,s.employees)));
  allow(isDepartmentOrder(e,order,s.employees)&&(departmentWorkStage(order)||headDraftStage(order)));
  return allow(['transition','contact','comment'].includes(p.action)||p.action==='courierWorkflow'&&['confirm','requestRepack','claimDoor','resolveDoor'].includes(p.operation));
 }
 if(isLogistic(e.role)&&['updateOrder','updateDelivery','updateWaybillComment'].includes(p.action)){
  allow(canLogisticEditOrder(order));
  if(p.action==='updateOrder'){
   allow(canLogisticEditBasket(order)||p.items===undefined||JSON.stringify(p.items)===JSON.stringify(order.items));
   return;
  }
 }
 if(p.action==='courierWorkflow'&&['claimDoor','resolveDoor'].includes(p.operation))return allow(canHandleCourierDoor(order,e,s.employees));
 allow(!orderEditingLocked(e,order)||p.action==='updateOrder'&&canEditRecalledCourierOrder(order,e));
 if(p.action==='transition'){
  if(e.role==='operator')allow(['confirm','extra','refused'].includes(p.to)||p.to==='packing'&&order.status==='rework'&&courierRecalledAtWarehouse(order));
  if(isLogistic(e.role))allow(!['redeemed','returned'].includes(p.to)||order.delivery==='russian_post'&&['shipping','pickup'].includes(order.status));
  if(e.role==='redemption')allow(['pickup','redeemed','returned'].includes(p.to));
 }
}
export function canViewReturnReconciliation(role:Employee['role']){
 return role==='admin'||isLogistic(role)||role==='redemption';
}
export function warehouseReadOnly(role:Employee['role']){
 return ['operator','department_head','purchasing'].includes(role);
}
export function mayCallEndpoint(e:Employee,url:URL,method:string,p:any){
 const path=url.pathname;
 if(path==='/api/skorozvon-report')return method==='GET'&&['admin','department_head'].includes(e.role);
 if(path==='/api/cdek/phone-history')return e.role==='admin'&&method==='GET';
 if(path==='/api/cmcalls-agent'||path==='/api/cmcalls-work')return ['GET','POST'].includes(method)&&e.role==='operator'&&e.cmcallsAccess===true;
 if(path==='/api/cmcalls-activity')return canViewCMCalls(e)&&method==='GET';
 if(path==='/api/cmcalls')return method==='GET'?canViewCMCalls(e):e.role==='admin'&&method==='POST';
 if(managesMnvTeam(e)){
  if(path==='/api/operator-statistics')return method==='GET';
  if(path==='/api/crm'&&method==='POST'&&['saveEmployee','deleteEmployee'].includes(p?.action))return true;
  if(['/api/timesheet','/api/crmcalls-employee'].includes(path)&&['GET','POST'].includes(method))return true;
 }
 if(path==='/api/crmcalls-employee')return ['GET','POST'].includes(method)&&['admin','department_head'].includes(e.role);
 if(path==='/api/call-reviews')return canReviewCalls(e)&&['GET','POST'].includes(method);
 if(path==='/api/call-history/recording'&&url.searchParams.get('review')==='1')return canReviewCalls(e)&&method==='GET';
 if(path==='/api/incoming-work-gate')return method==='GET'&&!['courier','purchasing'].includes(e.role);
 if(impersonationBlocksPhone(e,path))return false;
 if(path==='/api/cdek/shipment'&&method==='POST'&&p?.action==='syncAmount')return isLogistic(e.role)||e.role==='department_head';
 if(path==='/api/operator-release-history')return method==='GET'&&canViewReleaseHistory(e);
 if(path==='/api/base-search')return method==='GET'&&['admin','department_head','logistic','chief_logistic'].includes(e.role);
 if(path==='/api/sk-client-link')return method==='GET'&&!['courier','purchasing'].includes(e.role);
 if(path==='/api/crm/history')return method==='GET'&&!['courier','purchasing'].includes(e.role);
 if(hasMnvFinanceAccess(e)&&path==='/api/premium'&&method==='POST')return true;
 if(path==='/api/premium/lifecycle'&&method==='POST'&&canRequestMnvSignature(e,p?.action,p?.department))return true;
 if(hasMnvFinanceAccess(e)&&method==='GET'&&['/api/premium','/api/premium/archive','/api/premium/statistics'].includes(path))return true;
 if(path==='/api/warehouse'&&method==='GET'&&url.searchParams.has('returnReconciliation'))return canViewReturnReconciliation(e.role);
 if(e.role==='purchasing')return path==='/api/crm'&&method==='GET'||path==='/api/cash'&&['GET','POST'].includes(method)||path==='/api/warehouse'&&(method==='GET'&&!url.searchParams.has('points')||method==='POST'&&p?.action==='saveCost');
 if(path==='/api/redemption')return ['GET','POST'].includes(method)&&['admin','operator','department_head','redemption'].includes(e.role);if(e.role==='admin')return true;
 if(path==='/api/partner-cash')return ['GET','POST'].includes(method)&&e.login==='A_Emil';
 if(path==='/api/redemption/statistics')return method==='GET'&&['department_head','redemption'].includes(e.role);
 if(path==='/api/operator-statistics')return method==='GET'&&(e.role==='department_head'||e.role==='redemption'&&url.searchParams.get('section')==='shipped');
 if(path==='/api/timesheet')return ['GET','POST'].includes(method)&&e.role==='department_head';
 if(path==='/api/premium/rounding')return method==='GET'&&['department_head','operator'].includes(e.role);
 if(path==='/api/premium/archive')return method==='GET'&&['department_head','operator'].includes(e.role);
 if(path==='/api/exports')return ['GET','POST'].includes(method)&&e.role==='department_head';
 if(path==='/api/premium/export')return method==='GET'&&e.role==='department_head';
 if(path==='/api/premium/statistics')return method==='GET'&&e.role==='department_head';
 if(path==='/api/premium/lifecycle')return method==='POST'&&e.role==='department_head';
 if(path==='/api/premium')return method==='GET'&&['operator','department_head'].includes(e.role)||method==='POST'&&e.role==='department_head';
 if(path==='/api/sk-orders')return canDecideSkOrders(e)&&['GET','POST'].includes(method)||method==='GET'&&['operator','department_head'].includes(e.role);
 if(path==='/api/incoming-order-client')return method==='GET'&&['operator','department_head'].includes(e.role);
 if(path==='/api/incoming-clients')return method==='GET'&&e.role==='department_head';
 if(path==='/api/operator-state')return ['GET','POST'].includes(method)&&e.role==='operator';
 if(path==='/api/telephony')return ['GET','POST','PATCH'].includes(method)&&['operator','department_head','logistic','chief_logistic','redemption','courier'].includes(e.role);
 if(path==='/api/call-history')return ['GET','PATCH','POST'].includes(method)&&e.role!=='courier';
 if(path==='/api/call-history/recording')return method==='GET'&&e.role!=='courier';
 if(path==='/api/order-access')return (isLogistic(e.role)||['operator','department_head'].includes(e.role))&&method==='POST';
 if(path==='/api/cash')return ['department_head','chief_logistic'].includes(e.role);
 if(path==='/api/activity')return method==='GET'&&e.role==='department_head'&&!!e.department;
 if(e.role==='courier'&&path==='/api/dadata')return method==='POST'&&p?.action==='suggest';
 if(e.role==='courier')return path==='/api/crm'&&(method==='GET'||method==='POST'&&['courierOutcome','courierAccept','courierWorkflow','contact','readReminder'].includes(p?.action));
 if(path==='/api/crm')return true; // Object-level rules are applied inside the CRM handler.
 if(path==='/api/cdek/operator-estimate'&&method==='POST')return ['department_head','operator'].includes(e.role)&&!!p?.clientId&&!p?.orderId;
 if(path==='/api/cdek/pickup-points'&&method==='POST')return ['operator','department_head'].includes(e.role)&&url.searchParams.has('orderId');
 if(path==='/api/cdek/pickup-points'||path==='/api/cdek/operator-estimate')return method==='GET'&&['operator','department_head'].includes(e.role)&&url.searchParams.has('orderId');
 if(path==='/api/cdek/routing')return e.role==='chief_logistic'&&['GET','POST'].includes(method)||method==='GET'&&isLogistic(e.role)&&url.searchParams.has('orderId');
 if(path==='/api/cdek'||path==='/api/cdek/status-mapping')return method==='GET'&&isLogistic(e.role);
 if(path==='/api/callback-phones'||path==='/api/postal-form')return method==='GET'&&isLogistic(e.role);
 if(path==='/api/dadata')return method==='GET'||p?.action==='suggest';
 if(path==='/api/mainsms')return method==='GET'||!['save','check'].includes(p?.action);
 if(path==='/api/warehouse')return isLogistic(e.role)||method==='GET'&&(url.searchParams.has('catalog')||warehouseReadOnly(e.role)&&!url.searchParams.has('points'));
 if(path==='/api/warehouse/waybill'||path.startsWith('/api/cdek/'))return isLogistic(e.role);
 return false;
}
