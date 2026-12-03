import {isEmil,partnerRequestHeaders,privatePartnerResponse} from './partner-privacy';
import {incomingWorkRequestAllowed} from './incoming-work-gate';
import {incomingWorkMessage} from './incoming-work-policy';
import {journalIdentity} from './journal-author';
import {impersonationBlocksPhone} from './impersonation';
import {sharedIncomingClientAccess} from './incoming';
import {readLimitedText,BodyTooLarge} from './request-body';
import {personalAuth,sessionEmployee,trustedOrigin} from './auth';
import {db} from './db';
import {isLogistic} from './crm';
import {acquireOrderAccess,releaseOrderAccess} from './order-access';
import {mayCallEndpoint,seesOrder} from './permissions';
import {usesOrderLease} from './department-orders';
export function authenticated(handler:(req:Request)=>Promise<Response>){
 return async(req:Request):Promise<Response>=>{
  if(!personalAuth())return handler(req);
  let operationLease:{employeeId:string;token:string}|undefined;
  try{
   const employee=await sessionEmployee(req.headers);
   if(!employee)return Response.json({error:'Требуется вход'},{status:401});
   const write=!['GET','HEAD'].includes(req.method);
   if(write&&!trustedOrigin(req.headers))return Response.json({error:'Запрос отклонён'},{status:403});
   const url=new URL(req.url);let body:any;
   if(impersonationBlocksPhone(employee,url.pathname))return Response.json({error:'В режиме входа под сотрудником телефония отключена'},{status:403});
   if(write){const raw=await readLimitedText(req,6000000);if(raw.length>1500000)throw new BodyTooLarge('Слишком большой запрос');body=JSON.parse(raw);}
   if(!mayCallEndpoint(employee,url,req.method,body))return Response.json({error:'Недостаточно прав'},{status:403});
   if((body?.actorId&&body.actorId!==employee.id)||(url.searchParams.has('actorId')&&url.searchParams.get('actorId')!==employee.id))return Response.json({error:'Нельзя действовать от имени другого сотрудника'},{status:403});
   if(!await incomingWorkRequestAllowed(db(),employee,url,req.method,body))return Response.json({error:incomingWorkMessage,incomingWorkBlocked:true},{status:423});
   const crmOrderWrite=url.pathname==='/api/crm'&&(['confirmByHead','saveOrder','selectOrderPickupPoint','reportPostalBuyout','keepPostalSent','updateMoscowDetails','updateRecipientName','requestOrderCancellation','resolveOrderCancellation','clientWaiting','markPV','courierAccept','courierOutcome','courierWorkflow','receivePayment','savePostalTracking','saveManualDeliveryCost','returnToWarehouse','markPackingWaybill','updateWaybillComment','selectCdekTariff','updateDelivery','updateOrder','transition','contact','comment','incomingResult'].includes(body?.action)||body?.action==='requestOrderEdit'&&!body?.incomingId);
   const orderId=body?.orderId||url.searchParams.get('orderId')||(crmOrderWrite?body.id:undefined);
   let order;
   if(orderId&&url.pathname!=='/api/crm/history'&&(!crmOrderWrite||['operator','department_head'].includes(employee.role))){
    const row=await db().prepare('SELECT data FROM orders WHERE id=?').bind(orderId).first<{data:string}>();
    const staff=await db().prepare('SELECT data FROM employees').all<{data:string}>();
    if(!row||!seesOrder(employee,JSON.parse(row.data),staff.results.map(x=>JSON.parse(x.data)))&&!((url.pathname==='/api/call-history'&&!write||url.pathname==='/api/telephony'&&req.method==='POST')&&await sharedIncomingClientAccess(db(),employee,JSON.parse(row.data).clientId)))return Response.json({error:'Заказ недоступен'},{status:403});
    order=JSON.parse(row.data);
   }
   if(write&&body?.action!=='requestOrderCancellation'&&orderId&&(isLogistic(employee.role)||url.pathname==='/api/cdek/shipment'&&body?.action==='syncAmount'||order&&usesOrderLease(employee,order))&&url.pathname!=='/api/order-access'){
    const token=crypto.randomUUID();
    const access=await acquireOrderAccess(orderId,employee,token,300000);
    if(!access.editable)return Response.json({error:'Заказ сейчас обрабатывает '+(access.holder||'другой логист')+'. Доступен только просмотр.'},{status:409});
    operationLease={employeeId:employee.id,token};
   }
   url.searchParams.set('actorId',employee.id);
   if(body)body.actorId=employee.id;
   const auditId=write&&employee.impersonation?crypto.randomUUID():null;
   if(auditId)await db().prepare('INSERT INTO auth_impersonation_audit(id,impersonation_id,admin_id,target_id,at,kind,method,path,action,entity_id) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(auditId,employee.impersonation!.id,employee.impersonation!.adminId,employee.id,Date.now(),'request',req.method,url.pathname,typeof body?.action==='string'?body.action.slice(0,100):null,typeof (body?.id||body?.orderId||body?.clientId)==='string'?String(body.id||body.orderId||body.clientId).slice(0,100):null).run();
   const partner=isEmil(employee);
   const headers=partner?partnerRequestHeaders(req.headers):req.headers;
   const response=await journalIdentity.run(employee,()=>handler(new Request(url,{method:req.method,headers,signal:req.signal,...(write?{body:JSON.stringify(body)}:{})})));
   if(auditId)await db().prepare('UPDATE auth_impersonation_audit SET status=? WHERE id=?').bind(response.status,auditId).run().catch(console.error);
   response.headers.set('Cache-Control','no-store');
   return partner?await privatePartnerResponse(response):response;
  }catch(error){return Response.json({error:error instanceof BodyTooLarge?error.message:'Не удалось выполнить запрос'},{status:error instanceof BodyTooLarge?413:400});}
  finally{if(operationLease)await releaseOrderAccess(operationLease.employeeId,operationLease.token).catch(console.error);}
 };
}
