import {cashAuthor,financeBatch,person as financePerson,diff as financeDiff,rateDiff,percent as financePercent} from '@/lib/finance-journal';
import {checkEmployeeIdentity} from '@/lib/employee-identity';
import {managesMnvTeam,teamManager} from '@/lib/mnv-team';
import {requiresPostalReason,readPostalReason} from '@/lib/postal-delivery-reason';
import {statuses} from '@/lib/crm';
import {transferOrderOperator} from '@/lib/order-operator-transfer';
import {rollbackOrder} from '@/lib/order-rollback';
import {prepareCRMCallsEmployeeSave} from '@/lib/crmcalls-employee-save';
import {prepareCMCallsAccess} from '@/lib/cmcalls-access';
import {managesWorkDepartment,coversHead} from '@/lib/head-vacation';
import {canReviewOrders,reviewRole} from '@/lib/order-review-access';
import {needsHandoffReview,confirmByHead,canHeadRequestEdit} from '@/lib/head-confirmation';
import {orderFormSchema,primaryOrderFormChange} from '@/lib/order-form-save';
import {withOrderChanges} from '@/lib/order-change-history';
import {canSelectOrderPickupPoint,selectedCachedPickupPoint,pickupPointContext} from '@/lib/order-pickup-point';
import {acknowledgeCashNotice} from '@/lib/cash-notifications';
import {canEditOrderRecipientName,nextExtraConfirmationAt} from '@/lib/crm';
import {reportPostalBuyout,resolvePostalBuyout,postalBuyoutPending} from '@/lib/postal-buyout-report';
import {journalAuthor} from '@/lib/journal-author';
import {changeClientSheet,requireBlacklistReason} from '@/lib/client-sheet-change';
import {canReceiveWarehouseReturn,legacyReturnItems} from '@/lib/warehouse-return';
import {readPaidHistory} from '@/lib/premium-paid-history';
import {internalDeadline} from '@/lib/internal-timers';
import {hasIncompleteName,needsNameExplanation,nameExplanationSchema} from '@/lib/incomplete-name';
import {validateManualOrderAmount} from '@/lib/basket-total';
import {cancelledOrderNotices,releasedClientNotices} from '@/lib/client-lifecycle-notice';
import {isRefusalRework,reworkHandoff} from "@/lib/crm";
import {preparedModelsEnabled,requestPreparedWorkspace,readPreparedModel,readModelSource} from '@/lib/crm-read-model';
import {proxyLegacySnapshot} from '@/lib/crm-legacy-proxy';
import {workspaceVersions} from '@/lib/crm-workspace-clock';
import {buildClientWorkCounts,type WorkspaceSummary} from '@/lib/crm-workspace-summary';
import {buildWorkspaceContext} from '@/lib/crm-workspace-context';
import {cachedWorkspaceResponse,orderListNextChange} from '@/lib/crm-workspace-cache';
import {clientListSummaries} from '@/lib/crm-client-summary';
import {splitWorkspaceEnabled,workspaceBootstrap,readWorkspaceState,readWorkspaceCard,hydrateWorkspaceOrders} from '@/lib/crm-workspace-read';
import {markZvd} from '@/lib/crm';
import {after as afterResponse} from 'next/server';
import {scheduleWinterSale} from '@/lib/winter-sale';
import {paidOrderNoticeStatements} from '@/lib/paid-order-notice';
import {nextOrderId} from '@/lib/order-number';
import {initCrmReadIndexes} from '@/lib/crm-read-indexes';
import {filteredClientList} from '@/lib/crm-client-list';
import {maintenanceHealthy} from '@/lib/crm-maintenance';
import {filteredOrderList,orderListViews,orderSortKeys,searchResultTabs} from '@/lib/crm-order-list';
import {cachedCrmState} from '@/lib/crm-state-cache';
import {crmSnapshotResponse} from '@/lib/crm-snapshot-response';
import {compactCrmState} from '@/lib/compact-crm-state';
import {snapshotOrdersQuery,snapshotOrder,type SnapshotOrderRow} from '@/lib/snapshot-orders';
import {clientRetentionPreview} from '@/lib/client-retention-preview';
import {readOrderState,readClientState,orderMutationActions,readRetentionSales} from '@/lib/order-state';
import {orderPatchActions,orderSavePatch} from '@/lib/order-save-patch';
import {editLeaderRates} from '@/lib/leader-premium-edit';
import {canTransferIncoming} from '@/lib/incoming-transfer';
import {orderRequestNotices,incomingBuyoutNotices} from '@/lib/order-request-notices';
import {requestShipment,resolveShipment,shippedOrder} from '@/lib/shipment-request';
import {incomingBuyoutUpdate} from '@/lib/incoming-buyout-update';
import {requestOrderEdit,resolveOrderEdit,completeOrderEdit,handoffEditRequest} from '@/lib/order-edit-request';
import {requestOrderCancellation,resolveOrderCancellation} from '@/lib/order-cancellation';
import {readLimitedText} from '@/lib/request-body';
import {canCreateRedemptionStaff} from '@/lib/crm';
import {addNewPayrollOperator,applyPremiumStages,nextPremiumPreview,ledgerKey,type PremiumLedger} from '@/lib/premium-ledger';
import {prepareOktellLink} from "@/lib/oktell-provisioning";
import {readRedemptionSummaries} from '@/lib/redemption-summary';
import {redemptionConfig} from '@/lib/redemption';
import {orderClientWorkStatements,incomingClientWorkStatements,readClientWork,saveClientWork} from '@/lib/client-work-store';
import {appendOrderComment} from "@/lib/order-comments";
import {confirmSavedTariff} from "@/lib/cdek-calculator";
import {operatorFollowup} from '@/lib/operator-followup';
import {personalClientReminders,clientReminderTasks,changeClientReminder} from '@/lib/client-reminders';
import {adminNotificationTasks} from '@/lib/admin-notification-tasks';
import {markIncomingMissed,readIncoming,incomingForAction,incomingCloseStatement,activeIncomingOrder,incomingRouting} from '@/lib/incoming';
import {employeeTasks} from '@/lib/reminder-tasks';
import {courierHandoffTitle,courierReminderStatements} from '@/lib/reminder-store';
import {baseTypes,baseSettingsSchema,initialBaseSettings} from '@/lib/base-policy';
import {reconcileOrderTimers,reconcileClients} from '@/lib/base-retention-store';
import {initBaseStorage,workingClientsQuery} from '@/lib/base-storage';
import {moscowDate,normalizedPhone} from '@/lib/base-distribution';
import {orderSettings} from '@/lib/order-policy-store';
import {orderDataEditingEnabled} from '@/lib/order-policy';
import {canEditMoscowOrderDetails,courierDoorRefusal,canHandleCourierDoor,applyCourierCommand,canEditCourierOrder,canEditRecalledCourierOrder,courierRecalledAtWarehouse,pauseCourierOperatorBudget,courierPhase,courierStage,courierDeadline,courierWarehouseReturn,cancelCourierWork,courierOutstanding} from '@/lib/courier';
import {initReminders,orderDecisionReminder,saveReminders,employeeReminders} from '@/lib/reminders';
import {canSetReward,feeMessage,rewardTasks,validReward} from '@/lib/courier-rewards';
import {initCash} from '@/lib/cash-db';
import {clearCashGuard} from '@/lib/cash';
import {normalizePhone,total,canReceivePayment,isLogistic,scheduledCalls} from '@/lib/crm';
import {removalPlan,settledPayrollGuard} from '@/lib/employee-removal';
import {ensureAuth,personalAuth} from '@/lib/auth';
import {hashPassword} from '@/lib/auth-crypto';
import {departmentWorkStage,isDepartmentOrder} from "@/lib/department-orders";
import {conditionalJson} from '@/lib/conditional-json';
import {RequestTiming} from '@/lib/request-timing';
import {visibleState,authorizeCrm,hideClientNumbers} from '@/lib/permissions';
import {authenticated} from '@/lib/api-auth';
import {initInventory} from '@/lib/inventory';
import {canManageDelivery} from "@/lib/cdek-calculator";
import {cleanImportedAddress} from "@/lib/dadata";
import {clientOrderAddress,addressPartsSchema,orderAddressWarnings} from "@/lib/address";
import {db} from "@/lib/db";
import {getChatGPTUser} from "@/app/chatgpt-auth";
import {departmentDirectory} from '@/lib/department-store';
import {departments as builtinDepartments} from '@/lib/department-directory';
import {canReturnFromPacking,canOperatorAmendMissed,canOperatorReachClient,markClientWaiting,deliveryChangedAfterHandoff,deliveryLabels,cdekReviewOnDeliveryChange,clientAssignment,draftDeadline,confirmationDeadline,reworkDeadlineFrom,validateReworkCall,hasActiveOrder,employeeForManager,canLogisticEditBasket,canLogisticEditOrder,canAdminEditReturnedCdekOrder,orderEditingLocked,clientAddressFromOrder,deliverySchema,applyRetention,sourceSheet,clientSheet,seed,orderDatesForTransition,clientSchema,itemsSchemaFor,employeeSchema,validateTransition,roles,type State,type Client,type Order,type Employee,type Event,type Status} from "@/lib/crm";
import {z} from "zod";
export const dynamic="force-dynamic";
const json=JSON.stringify;
async function identity(){const u=await getChatGPTUser();if(!u)throw new Error("Требуется вход в CRM");return u;}
async function readState(reconcile=true,extraClientId='',includeFree=false,orderId='',compact=false,clientId=''):Promise<State>{
 if(orderId||clientId){await initInventory();return orderId?readOrderState(db(),orderId,reconcile):readClientState(db(),clientId,reconcile);}
 await initInventory();const d=db();await initBaseStorage(d);await initCrmReadIndexes(d);
 // Only the read-only transport projection may omit history; mutation snapshots stay complete.
 const clientQuery=compact&&!reconcile?workingClientsQuery.replace('SELECT data,version',"SELECT json_remove(data,'$.legacyOrderHistory','$.importFields','$.baseImport') AS data,version"):workingClientsQuery;
 const eventsQuery=compact&&!reconcile?"SELECT e.data FROM events e JOIN orders o ON o.id=e.order_id WHERE json_extract(o.data,'$.status')='refused' AND (json_extract(e.data,'$.text') LIKE '%→ Отказ%' OR json_extract(e.data,'$.text') LIKE 'Заказ отменён:%' OR instr(json_extract(e.data,'$.text'),'Отказ у двери подтверждён')>0) ORDER BY e.at DESC,e.id DESC":"SELECT data FROM events ORDER BY at DESC";
 const tables=await Promise.all([(includeFree?d.prepare("SELECT data,version FROM clients ORDER BY id"):d.prepare(clientQuery).bind(extraClientId)).all(),d.prepare(snapshotOrdersQuery).all<SnapshotOrderRow>(),d.prepare("SELECT data,version FROM employees ORDER BY id").all(),d.prepare(eventsQuery).all(),d.prepare("SELECT data FROM settings WHERE id='main'").first<{data:string}>()]);
 const state:State={clients:tables[0].results.map((r:any)=>({...JSON.parse(r.data),version:r.version})),orders:tables[1].results.map(snapshotOrder),employees:tables[2].results.map((r:any)=>({...JSON.parse(r.data),version:r.version})),events:tables[3].results.map((r:any)=>JSON.parse(r.data)),settings:tables[4]?JSON.parse(tables[4].data):{retentionDays:30}};
 state.settings.orderPolicy=(await orderSettings()).policy;
 if(reconcile){
  if(await reconcileOrderTimers(d,state.orders,state.events))return readState(true,extraClientId,includeFree);
  if(await reconcileClients(d,state.clients,state.orders))return readState(false,extraClientId,includeFree);

 }
 const payroll=await d.prepare('SELECT data FROM settings WHERE id=?').bind(ledgerKey).first<{data:string}>();
 const ledger=payroll?JSON.parse(payroll.data) as PremiumLedger:null;
 const preview=nextPremiumPreview(ledger,state.orders,state.employees);
 state.premiumActivePeriod=ledger?.activePeriod;
 state.premiumNextPeriod=preview?.period;
 state.orders=applyPremiumStages(ledger,state.orders,state.employees,await readPaidHistory(d)).map(o=>({...o,premiumNextPeriod:preview?.orderIds.has(o.id)?preview.period:undefined}));
 return state;
}
async function initialize(){const d=db();if(await d.prepare("SELECT id FROM settings WHERE id='main'").first())return;
 const s=seed();await d.batch([
 ...s.clients.map(c=>d.prepare("INSERT OR IGNORE INTO clients(id,phone,data) VALUES(?,?,?)").bind(c.id,c.phone,json(c))),
 ...s.employees.map(e=>d.prepare("INSERT OR IGNORE INTO employees(id,data) VALUES(?,?)").bind(e.id,json(e))),
 ...s.orders.map(o=>d.prepare("INSERT OR IGNORE INTO orders(id,client_id,data) VALUES(?,?,?)").bind(o.id,o.clientId,json(o))),
 ...s.events.map(e=>d.prepare("INSERT OR IGNORE INTO events(id,client_id,order_id,at,data) VALUES(?,?,?,?,?)").bind(e.id,e.clientId,e.orderId,e.at,json(e))),
 d.prepare("INSERT OR IGNORE INTO settings(id,data) VALUES('main',?)").bind(json(s.settings))]);
}
async function responseState(user:Awaited<ReturnType<typeof identity>>,fanout=false,orderId='',compact=false,clientId='',list:''|'orders'|'mine'|'tasks'='',provided?:State,includeTasks=true,entityOnly=false){
 if(provided&&!list&&!includeTasks&&user.employee&&splitWorkspaceEnabled(user.employee))return buildWorkspaceContext(db(),user.employee,provided);
 const worker=process.env.CRM_MAINTENANCE_WORKER==='1'&&await maintenanceHealthy(db());
 const state=provided??(worker&&!fanout&&!orderId&&!clientId?await cachedCrmState(db(),()=>readState(false,'',false,'',compact),compact?'compact':'full'):await readState(true,'',false,orderId,false,clientId));
 if(!provided&&(!worker||fanout||orderId||clientId))await saveReminders(state,fanout?undefined:user.employee?.id,(orderId||clientId)?state.clients[0]?.id:undefined);if(!user.employee)return state;
 const visible=visibleState(state,user.employee);
 if(clientId&&isLogistic(user.employee.role)&&!visible.clients.some(c=>c.id===clientId)){const client=state.clients.find(c=>c.id===clientId);if(client)visible.clients.push(client);}
 if(list!=='orders'&&list!=='tasks'&&['admin','operator','department_head'].includes(user.employee.role)){const saved=await db().prepare("SELECT data FROM settings WHERE id='base-settings'").first<{data:string}>();const config=baseSettingsSchema.parse(saved?JSON.parse(saved.data).config:initialBaseSettings());visible.retentionPreview=clientRetentionPreview(visible.clients,state.orders,config,Date.now(),(provided||orderId||clientId)?await readRetentionSales(db(),state.clients,config):state.orders);}

 if(!entityOnly&&!list&&(['admin','department_head','chief_logistic'].includes(user.employee.role)||canCreateRedemptionStaff(user.employee)||managesMnvTeam(user.employee))){
  const accounts=await db().prepare('SELECT employee_id,enabled FROM auth_accounts').all<{employee_id:string;enabled:number}>();
  visible.employees=visible.employees.map(e=>{const account=accounts.results.find(a=>a.employee_id===e.id);return {...e,...(user.employee?.role!=='chief_logistic'||e.role==='logistic'||e.id===user.employee.id?{hasPassword:!!account,accessEnabled:!!account?.enabled}:{})};});
 }
 if(user.employee.role==='purchasing')return {...visible,tasks:[],reminders:[],incomingOperators:[],currentEmployeeId:user.employee.id,personalAuth:true};
 const incoming=!list||list==='tasks'||user.employee.role==='department_head'?await readIncoming(db(),user.employee,state.employees,state.orders,!!provided):[];
 if(user.employee.role==='department_head'){
  const sharedIds=new Set(incoming.filter(i=>!i.closedAt&&i.clientId&&i.sharedQueue).map(i=>i.clientId));
  visible.clients.push(...state.clients.filter(c=>sharedIds.has(c.id)&&!visible.clients.some(v=>v.id===c.id)).map(hideClientNumbers));
  visible.orders.push(...state.orders.filter(o=>sharedIds.has(o.clientId)&&!visible.orders.some(v=>v.id===o.id)).map(({paymentReceipt,...o})=>o));
  visible.events.push(...state.events.filter(e=>sharedIds.has(e.clientId)&&!visible.events.some(v=>v.id===e.id)));
 }

 // Paged lists retain their selectors' inputs; full-screen tasks and account metadata are not returned.
 if(entityOnly||list==='orders')return {...visible,...(entityOnly?{incoming:incoming.filter(i=>state.clients.some(c=>c.id===i.clientId))}:{}),redemptionResults:await readRedemptionSummaries(db(),visible.orders.map(o=>o.id)),redemptionStatuses:(await redemptionConfig(db())).statuses};
 const clientReminders=await personalClientReminders(db(),state,user.employee);
 if(list==='tasks'){await initReminders();return {...visible,incoming,tasks:[...clientReminderTasks(clientReminders,state),...(user.employee.role==='admin'?await adminNotificationTasks(db()):[]),...await rewardTasks(db(),user.employee),...employeeTasks(state,user.employee),...incoming.filter(i=>!i.closedAt&&!i.spam).map(i=>({kind:'incoming' as const,id:'task:incoming:'+i.id,incomingId:i.id,clientId:i.clientId,title:!i.clientId?'Неизвестный клиент перезвонил':'Клиент перезвонил — свяжитесь с ним',text:i.clientName+' · '+i.assigneeName,at:i.at}))],reminders:await employeeReminders(state,user.employee)};}
 if(list==='mine')return {...visible,clientReminders,clientWork:await readClientWork(db(),user.employee)};
 const incomingOperators=['admin','department_head'].includes(user.employee.role)?state.employees.filter(e=>e.role==='operator').map(({id,name,alias,department,login})=>({id,name,alias,department,login})):[];
 return {...visible,redemptionResults:await readRedemptionSummaries(db(),visible.orders.map(o=>o.id)),redemptionStatuses:(await redemptionConfig(db())).statuses,incoming,incomingOperators,clientReminders,clientWork:await readClientWork(db(),user.employee),...(includeTasks?{tasks:[...clientReminderTasks(clientReminders,state),...(user.employee.role==='admin'?await adminNotificationTasks(db()):[]),...await rewardTasks(db(),user.employee),...employeeTasks(state,user.employee),...incoming.filter(i=>!i.closedAt&&!i.spam).map(i=>({kind:'incoming' as const,id:'task:incoming:'+i.id,incomingId:i.id,clientId:i.clientId,title:!i.clientId?'Неизвестный клиент перезвонил':'Клиент перезвонил — свяжитесь с ним',text:i.clientName+' · '+i.assigneeName,at:i.at}))],reminders:await employeeReminders(state,user.employee)}:{}),currentEmployeeId:user.employee.id,personalAuth:true};
}
const listSchema=z.object({manualSort:z.enum(['0','1']).default('0'),clientSort:z.enum(['default','name','amount','release']).default('default'),sort:z.enum(orderSortKeys).default('stageDate'),direction:z.enum(['asc','desc']).default('desc'),list:z.enum(['orders','mine']),view:z.enum(['mine',...orderListViews]),filter:z.string().max(80).default('all'),query:z.string().max(150).default(''),next:z.enum(['0','1']).default('0'),timeZone:z.string().max(100).default('Europe/Moscow').refine(value=>{try{new Intl.DateTimeFormat('en',{timeZone:value});return true;}catch{return false;}}),clientWorkFilter:z.enum(['all','needed','planned','done']).default('all'),page:z.coerce.number().int().min(0).max(100000).default(0)});
async function handleGET(request:Request){
 const timing=new RequestTiming();
 try{
  const user=await identity(),params=new URL(request.url).searchParams;
  const proxied=await proxyLegacySnapshot(request,user.employee);if(proxied)return proxied;
  const list=params.has('list')?listSchema.safeParse(Object.fromEntries(params)):null;
  if(list&&!list.success)return Response.json({error:'Некорректная страница заказов'},{status:400});
  await initialize();
  const split=splitWorkspaceEnabled(user.employee),part=params.get('part'),adminCard=part==='card'&&user.employee?.role==='admin';
  if(part&&list)return Response.json({error:'Выберите страницу или часть рабочей области'},{status:400});
  if(part&&!['bootstrap','context','tasks','card','summary'].includes(part))return Response.json({error:'Неизвестная часть рабочей области'},{status:400});
  if(split&&part==='bootstrap')return timing.finish(Response.json(await workspaceBootstrap(db(),user.employee!)));
  if(part&&part!=='bootstrap'&&!split&&!adminCard)return Response.json({error:'Раздельная загрузка недоступна'},{status:403});
  if(split&&preparedModelsEnabled()){
   await requestPreparedWorkspace(db(),user.employee!.id);
   if(part==='summary'||part==='context'){
    const revision=(await workspaceVersions(db(),user.employee!)).workspace;
    if(part==='summary')return timing.finish(Response.json(await readPreparedModel<WorkspaceSummary>(db(),'summary',user.employee!.id,revision)));
    const readContext=()=>readPreparedModel<State>(db(),'context',user.employee!.id,revision);
    let prepared=await readContext();
    // The background worker may be publishing this employee's new access scope.
    for(const delay of [250,750,1500]){
     if(prepared.status!=='pending'||request.signal.aborted)break;
     await new Promise(resolve=>setTimeout(resolve,delay));
     prepared=await readContext();
    }
    const {data,...readModel}=prepared;
    if(!data)return timing.finish(Response.json({error:prepared.message||'Рабочие данные готовятся',readModel},{status:503}));
    const {data:financialData,...finance}=await readPreparedModel(db(),'finance-meta','global',(await readModelSource(db())).financeRevision);
    const financialReadModel=finance.status==='ready'&&readModel.status!=='ready'&&data.financialReadModel?.sourceRevision!==finance.sourceRevision?{...finance,status:'stale' as const,message:'Этапы выплат в рабочей области обновляются'}:finance;
    return timing.finish(await conditionalJson(request,{...data,readModel,financialReadModel}));
   }
  }else if(part==='summary')return timing.finish(Response.json({error:'Подготовленные сводки недоступны'},{status:403}));
  if((split||adminCard)&&part==='card'){
   const target=z.object({type:z.enum(['client','order']),id:z.string().min(1).max(100)}).safeParse(Object.fromEntries(params));
   if(!target.success)return Response.json({error:'Некорректная карточка'},{status:400});
   if(adminCard){
    const table=target.data.type==='client'?'clients':'orders';
    if(!await db().prepare(`SELECT id FROM ${table} WHERE id=?`).bind(target.data.id).first())return Response.json({error:'Карточка недоступна'},{status:404});
    const card=await readState(false,'',false,target.data.type==='order'?target.data.id:'',false,target.data.type==='client'?target.data.id:'');
    return timing.finish(Response.json(compactCrmState(await responseState(user,false,'',true,'','',card,false,true))));
   }
   const card=await readWorkspaceCard(db(),user.employee!,target.data.type,target.data.id);
   if(!card)return Response.json({error:'Карточка недоступна'},{status:404});
   return timing.finish(Response.json(compactCrmState(await responseState(user,false,'',true,'','',card,false))));
  }
  const read=async()=>{
  const responseStartedAt=Date.now();
  const scoped=split&&(!!list||part==='context'||part==='tasks')?await timing.measure('read',()=>readWorkspaceState(db(),user.employee!,part!=='tasks',list?.success&&list.data.list==='orders')):undefined;
  const state=await timing.measure('snapshot',()=>responseState(user,false,'',!!list||part==='bootstrap'||params.get('transport')==='compact-v1','',list?.success?list.data.list:part==='tasks'?'tasks':'',scoped,part!=='context'));
  if(split&&part==='tasks')return timing.finish(Response.json({tasks:state.tasks,reminders:state.reminders,incoming:state.incoming,callOrders:[...scheduledCalls(state.orders,user.employee!,state.employees),...state.orders.filter(o=>courierDoorRefusal(o)&&!scheduledCalls([o],user.employee!,state.employees).length)],maintenanceHealthy:await maintenanceHealthy(db())}));
  if(split&&part==='context')return timing.finish(Response.json(compactCrmState(state)));
  if(part==='bootstrap')return timing.finish(await conditionalJson(request,compactCrmState(state)));

  if(list?.success){
   if(!user.employee||['courier','purchasing'].includes(user.employee.role)||user.employee.role==='redemption'&&!(list.data.list==='orders'&&list.data.view==='post'))return Response.json({error:'Список недоступен'},{status:403});
   const q=list.data;
   if(q.list==='mine'){
    if(!['operator','department_head'].includes(user.employee.role))return Response.json({error:'Список недоступен'},{status:403});
    const all=filteredClientList(compactCrmState(state),user.employee,q),page=Math.min(q.page,Math.max(0,Math.ceil(all.length/50)-1));
    const clients=all.slice(page*50,(page+1)*50);
    return timing.finish(await conditionalJson(request,{rows:[],clients,total:all.length,page,...(scoped?{workCounts:buildClientWorkCounts(state,user.employee,q),financialReadModel:state.financialReadModel,summaries:clientListSummaries(state,clients),employees:state.employees.map(({id,name,login})=>({id,name,login}))}:{})}));
   }
   if(scoped&&preparedModelsEnabled()&&(['accrued','premium_paid'].includes(q.filter)||q.next==='1')&&(!state.financialReadModel||['pending','error'].includes(state.financialReadModel.status)))return Response.json({error:'Финансовые расчёты готовятся. Повторите загрузку.',readModel:state.financialReadModel},{status:503});
   const all=filteredOrderList(state,user.employee,{...q,manualSort:q.manualSort==='1',showNextPremium:q.next==='1'},responseStartedAt),page=Math.min(q.page,Math.max(0,Math.ceil(all.length/50)-1)),selected=all.slice(page*50,(page+1)*50),rows=scoped?await hydrateWorkspaceOrders(db(),state,selected,user.employee):selected,ids=new Set(rows.map(o=>o.clientId));
   const response=await conditionalJson(request,{rows,...(q.query.trim()?{searchTabs:searchResultTabs(all,q.view,responseStartedAt,state.settings.orderPolicy)}:{}),clients:compactCrmState(state).clients.filter(c=>ids.has(c.id)),total:all.length,page,...(scoped?{financialReadModel:state.financialReadModel,employees:state.employees.map(({id,name,login})=>({id,name,login}))}:{})});
   if(scoped)response.headers.set('X-CRM-Cache-Until',String(orderListNextChange(state,responseStartedAt)));
   return timing.finish(response);
  }
  return timing.finish(params.get('transport')==='compact-v1'?await crmSnapshotResponse(request,compactCrmState(state),user.userId):await conditionalJson(request,state));
  };
  if(split&&(list?.success||part==='context'||part==='tasks'))return timing.finish(await cachedWorkspaceResponse(db(),user.employee!,request,part==='tasks'?'tasks':'workspace',list?.success?list.data:{part},read));
  return await read();
 }catch(e){console.error(e);return timing.finish(Response.json({error:e instanceof Error&&e.message==='Требуется вход в CRM'?e.message:'Не удалось подключиться к базе CRM'},{status:503}));}
}
async function handlePOST(request:Request){
 const timing=new RequestTiming();
 try{
 const user=await identity();
 if(request.headers.get("sec-fetch-site")==="cross-site")return Response.json({error:"Запрос отклонён"},{status:403});
 const raw=await readLimitedText(request,6000000);if(raw.length>1500000)throw new Error("Файл слишком большой. Разделите импорт на части");
 const input=JSON.parse(raw),form=input.action==='saveOrder'?orderFormSchema.parse(input.changes):null;const p=form?{...input,...primaryOrderFormChange(form),id:input.id,version:input.version,actorId:input.actorId}:input;const d=db();const deferredWorkspace=p.responseMode==='entity-patch-v2'&&splitWorkspaceEnabled(user.employee);const entityPatch=p.responseMode==='entity-patch'||deferredWorkspace;const scopedOrder=user.employee&&entityPatch&&p.action!=='createOrder'&&orderMutationActions.has(p.action)?z.string().min(1).max(100).parse(p.id):'';const scopedClient=user.employee&&entityPatch&&['createOrder','updateClient'].includes(p.action)?z.string().min(1).max(100).parse(p.action==='updateClient'?p.id:p.clientId):'';const scopedMutation=!!(scopedOrder||scopedClient);const s=await timing.measure('read',()=>readState(true,typeof (p.clientId||p.id)==='string'?(p.clientId||p.id):'',['deleteEmployee','import','normalizeImportedAddresses'].includes(p.action),scopedOrder,false,scopedClient));const now=new Date().toISOString();const id=(prefix:string)=>prefix+crypto.randomUUID().slice(0,12);let message="Сохранено";
 // Production actor is fixed by the authenticated API wrapper.
 const employee=s.employees.find(x=>x.id===p.actorId);const actor=`${user.displayName}${employee?` · от имени ${employee.name}`:""}`;
 if(user.employee)authorizeCrm(user.employee,p,s);
 else if(employee?.role==="department_head")authorizeCrm(employee,p,s);
 const formShipmentProtected=!!form?.some(change=>['updateOrder','updateDelivery','saveManualDeliveryCost','selectOrderPickupPoint'].includes(change.action));
 if(form){
  if(!employee)throw Error('Требуется сотрудник');
  const o=s.orders.find(o=>o.id===p.id);if(!o)throw Error('Заказ не найден');
  if(o.cdekDeleting)throw Error('СДЭК обрабатывает удаление. Дождитесь подтверждения');
  const shipment=await d.prepare("SELECT data FROM settings WHERE id=?").bind('cdek-shipment-'+o.id).first<{data:string}>(),shipmentState=shipment?JSON.parse(shipment.data).state:null;
  for(const change of form){
   if(change.action==='saveCourierReward'&&!canSetReward(employee.role,{...o,delivery:form.find(c=>c.action==='updateDelivery'||c.action==='updateOrder')?.delivery??o.delivery}))throw Error('Вознаграждение доступно логисту для активного заказа Курьер Москва');
   if(change.action==='transition'&&(o.delivery!=='russian_post'||!['shipping','pickup'].includes(o.status)))throw Error('Совместное сохранение и смена статуса доступны отправленному заказу Почты России');
   authorizeCrm(employee,{...change,id:o.id},s);
   if(o.zvd&&!['comment','updateLogisticComment','updateRecipientName','updateMoscowDetails'].includes(change.action))throw Error('Заказ на ЗВД. Сначала администратор должен разрешить отправку');
   if(['updateOrder','updateDelivery','updateRecipientName','updateMoscowDetails'].includes(change.action)&&!orderDataEditingEnabled(employee.role,change.action==='updateOrder'&&change.operatorFollowup===true&&canOperatorAmendMissed(employee,o,s.employees)?'draft':canEditRecalledCourierOrder(o,employee,s.employees)?'rework':o.status,s.settings.orderPolicy))throw Error('Редактирование данных заказа отключено администратором');
   if(orderEditingLocked(employee,o)&&!['updateRecipientName','updateMoscowDetails','updateLogisticComment','saveCourierReward'].includes(change.action)&&!(change.action==='updateOrder'&&(isLogistic(employee.role)&&canLogisticEditOrder(o)||change.operatorFollowup===true&&canOperatorAmendMissed(employee,o,s.employees)||canEditRecalledCourierOrder(o,employee,s.employees))))throw Error('Этот заказ доступен вам только для просмотра');
   if(['updateOrder','updateDelivery','saveManualDeliveryCost','selectOrderPickupPoint'].includes(change.action)&&shipmentState&&shipmentState!=='invalid')throw Error('Заказ уже выгружен или отправляется в СДЭК');
   if(change.action==='updateRecipientName'&&(!canEditOrderRecipientName(employee,o)||['sending','pending','ready','unknown','deleting'].includes(shipmentState)))throw Error('Изменение ФИО недоступно');
   if(change.action==='saveManualDeliveryCost'&&(!canManageDelivery(employee.role,o.status)||!['moscow_courier','russian_post'].includes(o.delivery||'')||o.courier))throw Error('Стоимость доступна логисту до отправки заказа');
   if(change.action==='savePostalTracking'&&(!['admin','logistic','chief_logistic'].includes(employee.role)||o.delivery!=='russian_post'))throw Error('Трек-номер сохраняет логист в почтовом заказе');
   if(change.action==='updateLogisticComment'&&!['admin','logistic','chief_logistic'].includes(employee.role))throw Error('Комментарий доступен только логисту');
   if(change.action==='selectOrderPickupPoint'&&!canSelectOrderPickupPoint(o,employee,s.employees))throw Error('Выбор ПВЗ недоступен');
  }
 }
 const applyFormFields=async(o:Order,next:Order)=>{
  let text='';let name:string|undefined;let clientVersion:number|undefined;
  const fee=form?.find(change=>change.action==='saveCourierReward');
  if(fee){
   if(!employee||!canSetReward(employee.role,next)||!validReward(fee.amount))throw Error(feeMessage);
   next.courierReward=fee.amount;
   if(p.action!=='saveCourierReward')text+=' · Вознаграждение курьера '+fee.amount+' ₽';
  }
  if(form&&employee&&canSetReward(employee.role,next)&&!validReward(next.courierReward??0))throw Error(feeMessage);
  for(const change of form||[]){
   if(change.action==='updateRecipientName'){name=change.name;clientVersion=change.clientVersion;}
   if(change.action===p.action)continue;
   if(change.action==='updateRecipientName')text+=' · ФИО: '+s.clients.find(c=>c.id===o.clientId)!.name+' → '+change.name;
   if(change.action==='updateLogisticComment'){next.logisticComment=change.text;text+=' · Комментарий логиста: '+(change.text||'удалён');}
   if(change.action==='savePostalTracking'){next.postalTrackingNumber=change.trackingNumber;text+=' · Трек-номер: '+(change.trackingNumber||'удалён');}
   if(change.action==='comment')text+=' · Заметка в историю: '+change.text;
   if(change.action==='selectOrderPickupPoint'){
    const cache=await d.prepare("SELECT data FROM settings WHERE id=?").bind('cdek-pickup-options-'+o.id).first<{data:string}>();
    next.cdekPickupPoint={...selectedCachedPickupPoint(next,cache?JSON.parse(cache.data):null,change.code,change.selectionId,Date.now()),by:employee!.id,selectedAt:now};delete next.cdekTariff;text+=' · Выбран ПВЗ: '+next.cdekPickupPoint.address;
   }
  }
  return {text,name,clientVersion};
 };
 const applyFormCost=(next:Order)=>{const cost=form?.find(c=>c.action==='saveManualDeliveryCost');if(cost?.action==='saveManualDeliveryCost'){if(!canManageDelivery(employee!.role,next.status)||!['moscow_courier','russian_post'].includes(next.delivery||'')||next.courier)throw Error('Стоимость доставки недоступна для выбранного способа или этапа');next.manualDeliveryCost=cost.amount;if(next.deliveryReset){next.deliveryReset.calculation=false;if(!next.deliveryReset.waybill)delete next.deliveryReset;}return p.action==='saveManualDeliveryCost'?'':' · Стоимость доставки: '+cost.amount+' ₽';}return '';};
 const ev=(clientId:string,orderId:string,text:string):Event=>({id:id("EV-"),clientId,orderId,at:now,...journalAuthor(actor,employee?.id),text});
 const eventSQL=(e:Event)=>d.prepare("INSERT INTO events(id,client_id,order_id,at,data) VALUES(?,?,?,?,?)").bind(e.id,e.clientId,e.orderId,e.at,json(e));
 const ownerValid=(owner:string)=>{if(owner&&!s.employees.some(e=>e.id===owner&&e.role==="operator"&&!e.dismissedAt))throw new Error("Выберите оператора");};
 const assignedUntil=()=>"";
 await saveReminders(s,undefined,scopedMutation?s.clients[0]?.id:undefined);
 if(p.action==="saveClientWork"){
  if(!employee)throw Error("Требуется сотрудник");
  await saveClientWork(d,s,employee,p,now);message="Результат работы сохранён";
 }else if(["createClientReminder","closeClientReminder"].includes(p.action)){
  if(!employee)throw Error("Требуется сотрудник");
  await changeClientReminder(d,s,employee,p,now);message=p.action==="createClientReminder"?"Напоминание сохранено":"Напоминание закрыто";
 }else if(p.action==="readReminder"){
  if(!employee)throw Error("Требуется сотрудник");
  const reminderId=z.string().max(500).parse(p.id);
  if(p.acknowledge===true){
   if(reminderId.startsWith('cash:'))await acknowledgeCashNotice(d,employee,reminderId,now);
   else {
   if(employee.role!=='department_head'||!scheduledCalls(s.orders,employee,s.employees).some(o=>`call:${o.id}:${o.due}`===reminderId&&Date.parse(o.due)>Date.parse(now)))throw Error('Ознакомление доступно руководителю для будущего звонка своего отдела');
   await d.prepare("UPDATE reminders SET data=json_set(data,'$.acknowledgedAt',?),read_at=COALESCE(read_at,?) WHERE employee_id=? AND id=?").bind(now,now,employee.id,reminderId).run();
   }
  }else await d.prepare("UPDATE reminders SET read_at=COALESCE(read_at,?) WHERE employee_id=? AND id=?").bind(now,employee.id,reminderId).run();
 }else if(p.action==="createIncomingClient"){
  if(!employee||!['admin','department_head'].includes(employee.role))throw Error('Создать клиента могут администратор и руководители');
  const row=await incomingForAction(d,z.string().min(1).max(100).parse(p.incomingId),employee,s.employees);
  if(row.client_id)throw Error('Обращение уже связано с клиентом. Обновите данные');
  const target=s.employees.find(e=>e.id===p.operatorId&&e.role==='operator');if(!target)throw Error('Выберите оператора');
  const data=clientSchema.parse({name:p.name,phone:row.phone,owner:target.id,source:'Входящее обращение'});
  await initBaseStorage(d);await initCrmReadIndexes(d);
  if(await d.prepare('SELECT client_id FROM client_phone_index WHERE phone=?').bind(normalizedPhone(data.phone)).first())throw Error('Клиент с этим номером уже существует. Найдите его и соедините номер');
  const baseType=z.enum(baseTypes).parse(p.baseType);
  const savedBase=await d.prepare("SELECT data FROM settings WHERE id='base-settings'").first<{data:string}>();
  const firstSheet=(savedBase?baseSettingsSchema.parse(JSON.parse(savedBase.data).config):initialBaseSettings())[baseType].importSheet;
  const until=new Date(Date.parse(now)+86400000).toISOString();
  const c:Client={...data,id:id('C-'),baseType,sheet:'К',createdAt:now,version:1,assignedUntil:until,assignmentStartedAt:now,trialUntil:until,trialReturnSheet:firstSheet,returnSheet:firstSheet};
  const event=ev(c.id,'','Клиент создан из входящего обращения и передан оператору · '+target.name);
  const gate='EXISTS(SELECT 1 FROM clients WHERE id=?)';
  const result=await d.batch([
   d.prepare('INSERT INTO clients(id,phone,data) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM incoming_calls WHERE id=? AND client_id IS NULL AND closed_at IS NULL)').bind(c.id,c.phone,json(c),row.id),
   d.prepare('UPDATE incoming_calls SET client_id=?,assignee_id=?,department_id=?,shared_queue=0 WHERE id=? AND client_id IS NULL AND closed_at IS NULL AND '+gate).bind(c.id,target.id,target.department||'',row.id,c.id),
   d.prepare('INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE '+gate).bind(event.id,c.id,'',now,json(event),c.id)
  ]);
  if(!result[0].meta.changes)throw Error('Обращение уже изменилось. Обновите данные');
  message='Клиент создан, обращение передано оператору';
 }else if(p.action==="linkIncomingClient"){
  if(!employee||!['admin','department_head'].includes(employee.role))throw Error('Соединение номера недоступно');
  const row=await incomingForAction(d,z.string().min(1).max(100).parse(p.incomingId),employee,s.employees);
  if(row.client_id)throw Error('Обращение уже связано с клиентом. Обновите данные');
  const c=s.clients.find(c=>c.id===z.string().min(1).max(100).parse(p.clientId));if(!c)throw Error('Клиент не найден');
  await initBaseStorage(d);await initCrmReadIndexes(d);
  if(employee.role==='department_head'){
   const lookup=normalizePhone(z.string().min(1).max(100).parse(p.lookupPhone));
   if(!lookup||!await d.prepare('SELECT client_id FROM client_phone_index WHERE phone=? AND client_id=?').bind(normalizedPhone(lookup),c.id).first())throw Error('Введите полный телефон выбранного клиента и повторите поиск');
  }
  const phone=normalizePhone(row.phone);if(!phone)throw Error('В обращении отсутствует корректный номер');
  const existing=await d.prepare('SELECT client_id FROM client_phone_index WHERE phone=?').bind(normalizedPhone(phone)).first<{client_id:string}>();
  if(existing&&existing.client_id!==c.id)throw Error('Этот номер уже принадлежит другому клиенту');
  const linkedPhones=[...new Set([...(c.linkedPhones||[]),...(normalizedPhone(c.phone)===normalizedPhone(phone)?[]:[phone])])];
  const marker=crypto.randomUUID(),routing=employee.role==='department_head'?{assignee:employee,department:employee.department||'',shared:false}:await incomingRouting(d,c.id,c,row.at);
  const gate="EXISTS(SELECT 1 FROM clients WHERE id=? AND json_extract(data,'$._incomingLink')=?)";
  const event=ev(c.id,'','Дополнительный номер добавлен из входящего обращения · '+row.id);
  const result=await d.batch([
   d.prepare("UPDATE clients SET data=json_patch(data,json(?)),version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM incoming_calls WHERE id=? AND client_id IS NULL AND closed_at IS NULL)").bind(json({linkedPhones,_incomingLink:marker}),c.id,c.version,row.id),
   d.prepare("UPDATE incoming_calls SET client_id=?,assignee_id=?,department_id=?,shared_queue=? WHERE id=? AND client_id IS NULL AND closed_at IS NULL AND "+gate).bind(c.id,routing.assignee?.id||null,routing.department,routing.shared?1:0,row.id,c.id,marker),
   d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE "+gate).bind(event.id,c.id,'',now,json(event),c.id,marker)
  ]);
  if(!result[0].meta.changes)throw Error('Клиент или обращение изменились. Обновите данные и повторите');
  message='Номер соединён с клиентом '+c.name;
 }else if(p.action==="transferIncoming"){
  if(!employee||!['admin','department_head'].includes(employee.role))throw Error('Передача доступна руководителю и администратору');
  const row=await incomingForAction(d,z.string().min(1).max(100).parse(p.incomingId),employee,s.employees);
  const target=s.employees.find(e=>e.id===p.operatorId&&e.role==='operator');
  if(!target)throw Error('Выберите оператора');
  const storedClient=row.client_id?await d.prepare('SELECT data,version FROM clients WHERE id=?').bind(row.client_id).first<{data:string;version:number}>():null;
  const client:Client|undefined=storedClient?{...JSON.parse(storedClient.data),version:storedClient.version}:undefined;
  if(!canTransferIncoming(employee,{clientOwnerId:client?.owner||'',assigneeId:row.assignee_id||''})||employee.role==='department_head'&&client?.owner&&target.id!==client.owner)throw Error('Закреплённого клиента обрабатывает его оператор или РК. Передача другому оператору доступна администратору');
  const comment=z.string().trim().min(1,'Напишите комментарий оператору').max(1900).parse(p.comment);
  const previous=row.handoff?JSON.parse(row.handoff):null;
  if(row.assignee_id===target.id&&previous?.by===employee.id&&previous.comment===comment)message='Обращение уже передано этому оператору';
  else{
  const freeClient=!!client&&!client.owner&&!s.orders.some(o=>o.clientId===client.id&&activeIncomingOrder(o));
  const handoff=json({by:employee.id,name:employee.name,at:now,comment,...(freeClient?{freeClient:true}:{})});
  const event=ev(row.client_id||'','','Входящее обращение '+row.id+' передано оператору · '+target.name+' · '+comment);
  const result=await d.batch([
   d.prepare("UPDATE incoming_calls SET assignee_id=?,department_id=?,shared_queue=0,handoff=? WHERE id=? AND client_id IS ? AND assignee_id IS ? AND department_id=? AND COALESCE(shared_queue,0)=? AND handoff=? AND closed_at IS NULL AND spam=0"+(client?" AND EXISTS(SELECT 1 FROM clients WHERE id=? AND COALESCE(json_extract(data,'$.owner'),'')=?)":"")+(employee.role==='department_head'?" AND (client_id IS NULL OR EXISTS(SELECT 1 FROM clients WHERE id=incoming_calls.client_id AND COALESCE(json_extract(data,'$.owner'),'') IN ('',?)))":""))
    .bind(target.id,target.department||'',handoff,row.id,row.client_id,row.assignee_id,row.department_id,row.shared_queue||0,row.handoff||'',...(client?[client.id,client.owner||'']:[]),...(employee.role==='department_head'?[target.id]:[])),
   d.prepare('INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE changes()>0').bind(event.id,event.clientId,'',now,json(event))
  ]);
  if(!result[0].meta.changes)throw Error('Обращение изменилось. Обновите данные перед передачей');
  message='Входящее обращение и комментарий переданы оператору';
  }
 }else if(p.action==="assignIncoming"){
  if(!employee||!['admin','department_head'].includes(employee.role))throw Error('Назначение доступно руководителю и администратору');
  const row=await incomingForAction(d,z.string().min(1).max(100).parse(p.incomingId),employee,s.employees);
  const target=s.employees.find(e=>e.id===p.operatorId&&e.role==='operator');
  if(!target)throw Error('Выберите оператора');
  if(!row.client_id){
   const event=ev('','','Входящее обращение '+row.id+' передано оператору · '+target.name+' · Без создания клиента');
   const result=await d.batch([
    d.prepare("UPDATE incoming_calls SET assignee_id=?,department_id=?,shared_queue=0 WHERE id=? AND client_id IS NULL AND closed_at IS NULL AND spam=0 AND COALESCE(assignee_id,'')=?").bind(target.id,target.department||'',row.id,row.assignee_id||''),
    d.prepare('INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE changes()>0').bind(event.id,'','',now,json(event))
   ]);
   if(!result[0].meta.changes)throw Error('Обращение изменилось. Обновите данные');
   message='Обращение передано оператору. Клиент не создан';
  }else{
  const c=s.clients.find(c=>c.id===row.client_id);
  if(employee.role==='department_head'&&c?.owner)throw Error('Клиент уже закреплён. Обращение обрабатывает владелец или РК');
  if(!c||s.orders.some(o=>o.clientId===c.id&&activeIncomingOrder(o)))throw Error('У клиента появился действующий заказ. Обновите данные');
  if(c.owner===target.id&&row.assignee_id===target.id)throw Error('Этот оператор уже назначен');
  const until=new Date(Date.parse(now)+86400000).toISOString(),mutation=crypto.randomUUID();
  const returnSheet=c.trialReturnSheet||c.returnSheet||clientSheet(c)||'Т1';
  const patch={owner:target.id,assignedUntil:until,assignmentStartedAt:now,trialUntil:until,trialReturnSheet:returnSheet,sheet:'К',returnSheet,_incomingAssignment:mutation};
  const gate="EXISTS(SELECT 1 FROM clients WHERE id=? AND json_extract(data,'$._incomingAssignment')=?)";
  const event=ev(c.id,'','Входящее обращение и клиент переданы оператору · '+target.name+(c.owner?' · Прежний ответственный: '+(s.employees.find(e=>e.id===c.owner)?.name||c.owner):''));
  const result=await d.batch([
   d.prepare("UPDATE clients SET data=json_patch(data,json(?)),version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM incoming_calls WHERE id=? AND client_id=clients.id AND closed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM orders WHERE client_id=clients.id AND json_extract(data,'$.status') NOT IN ('redeemed','refused','returned'))").bind(json(patch),c.id,c.version,row.id),
   d.prepare("UPDATE incoming_calls SET shared_queue=0,assignee_id=?,department_id=? WHERE id=? AND closed_at IS NULL AND "+gate).bind(target.id,target.department||'',row.id,c.id,mutation),
   d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE "+gate).bind(event.id,c.id,'',now,json(event),c.id,mutation)
  ]);
  if(!result[0].meta.changes)throw Error('Обращение уже назначено или клиент изменился. Обновите данные');
  message='Обращение и клиент переданы оператору';
  }
 }else if(p.action==='missIncoming'){
  if(!employee)throw Error('Требуется сотрудник');
  await markIncomingMissed(d,z.string().min(1).max(100).parse(p.incomingId),employee,s.employees,now,z.string().regex(/^[a-f0-9]{32}$/).optional().parse(p.callId));
  message='Недозвон сохранён. Обращение вернётся через час';
 }else if(p.action==="closeIncoming"||p.action==="incomingResult"){
  if(!employee||employee.role==='courier')throw Error('Обращение недоступно');
  const incomingId=z.string().min(1).max(100).parse(p.incomingId);
  const reason=z.string().trim().min(1,'Укажите итог обращения').max(2000).parse(p.reason);
  const row=await incomingForAction(d,incomingId,employee,s.employees);
  const delegated=employee.role==='operator'&&row.assignee_id===employee.id&&!!row.handoff;
  const order=p.action==='incomingResult'?s.orders.find(o=>o.id===p.id):undefined;
  if(p.action==='incomingResult'&&(!order||order.clientId!==row.client_id))throw Error('Выберите заказ этого клиента');
  if(!order&&!delegated&&s.orders.some(o=>o.clientId===row.client_id&&activeIncomingOrder(o)))throw Error('Откройте действующий заказ и сохраните итог обращения в нём');
  const e=row.client_id?ev(row.client_id,order?.id||'','Входящее обращение · '+reason):undefined;
  if(e)e.id='INCOMING-'+incomingId;
  const client=s.clients.find(c=>c.id===row.client_id);
  const workStatements=client?.owner&&(!delegated||client.owner===employee.id)&&!s.orders.some(o=>o.clientId===client.id&&activeIncomingOrder(o))?await incomingClientWorkStatements(d,client.id,client.owner,employee,incomingId,now,reason):[];
  const results=await d.batch([incomingCloseStatement(d,incomingId,employee.id,now,reason,order?.id||null,undefined,delegated?row.handoff:undefined),...(e?[d.prepare("INSERT OR IGNORE INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM incoming_calls WHERE id=? AND closed_by=? AND closed_at=?)").bind(e.id,e.clientId,e.orderId,e.at,json(e),incomingId,employee.id,now)]:[]),...workStatements]);
  if(!results[0].meta.changes)throw Error('Обращение уже обработано или появился действующий заказ. Обновите данные');
  message='Обращение закрыто';
 }else if(p.action==="createClient"){
  if(!employee||!["admin","department_head"].includes(employee.role))throw Error("Добавлять клиентов могут только администратор и руководитель отдела");
  const data=clientSchema.parse(p.client);ownerValid(data.owner);const baseType=z.enum(baseTypes).prefault("M").parse(p.baseType);
  if(employee.role==="department_head"&&data.owner&&!s.employees.some(e=>e.id===data.owner&&e.role==="operator"&&managesWorkDepartment(employee,e.department,s.employees)))throw Error("Выберите оператора своего отдела");
  const duplicateRow=await d.prepare("SELECT c.data,c.version FROM clients c JOIN client_phone_index p ON p.client_id=c.id WHERE p.phone=?").bind(normalizedPhone(data.phone)).first<{data:string;version:number}>();const duplicate:Client|undefined=duplicateRow?{...JSON.parse(duplicateRow.data),version:duplicateRow.version}:undefined;
  if(duplicate?.owner)throw Error("Клиент уже существует и закреплён за "+(s.employees.find(e=>e.id===duplicate.owner)?.login||duplicate.owner));
  if(duplicate&&["ЧС","ПВ"].includes(clientSheet(duplicate)))throw Error("Клиент находится на листе "+clientSheet(duplicate)+" и не участвует в раздаче");
  if(duplicate&&!data.owner)throw Error("Выберите оператора для передачи клиента");
  const savedBase=await d.prepare("SELECT data FROM settings WHERE id='base-settings'").first<{data:string}>();
  const firstSheet=(savedBase?baseSettingsSchema.parse(JSON.parse(savedBase.data).config):initialBaseSettings())[baseType].importSheet;
  const trial=data.owner?{trialUntil:new Date(Date.parse(now)+86400000).toISOString(),trialReturnSheet:duplicate?clientSheet(duplicate)||firstSheet:firstSheet,assignedUntil:new Date(Date.parse(now)+86400000).toISOString(),assignmentStartedAt:now,sheet:"К",returnSheet:duplicate?clientSheet(duplicate):firstSheet}:{};
  if(duplicate){
   const next={...duplicate,...trial,owner:data.owner};
   const event=ev(duplicate.id,"","Клиент передан оператору на 24 часа без заказа");
   const [r]=await d.batch([d.prepare("UPDATE clients SET data=?,version=version+1 WHERE id=? AND version=? AND json_extract(data,'$.owner')=''").bind(json(next),duplicate.id,duplicate.version),d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE changes()>0").bind(event.id,event.clientId,event.orderId,event.at,json(event))]);
   if(!r.meta.changes)throw Error("Клиент уже изменён. Обновите данные");
   message="Клиент передан оператору";
  }else{
   const c:Client={...data,baseType,sheet:firstSheet,id:id("C-"),assignedUntil:"",createdAt:now,version:1,...trial};
   await d.batch([d.prepare("INSERT INTO clients(id,phone,data) VALUES(?,?,?)").bind(c.id,c.phone,json(c)),eventSQL(ev(c.id,"","Клиент добавлен в базу"))]);message="Клиент добавлен";
  }
 }else if(p.action==="addClientPhone"){
  if(employee?.role!=='admin')throw Error('Добавлять номера может только администратор');
  const c=s.clients.find(c=>c.id===p.id);if(!c)throw Error('Клиент не найден');
  const phone=normalizePhone(z.string().max(100).parse(p.phone));if(!phone)throw Error('Введите российский номер из 10 или 11 цифр');
  if([c.phone,...c.linkedPhones||[]].some(n=>normalizePhone(n)===phone))throw Error('Этот номер уже указан у клиента');
  const duplicate=await d.prepare('SELECT c.data FROM clients c JOIN client_phone_index i ON i.client_id=c.id WHERE i.phone=? AND c.id<>?').bind(phone.slice(1),c.id).first<{data:string}>();
  if(duplicate){const other=JSON.parse(duplicate.data);throw Error(`Номер уже указан у клиента «${other.name}» (${other.phone}). Найдите эту карточку через поиск и сравните через «Найти дубль».`);}
  const mutation=id('M-'),next={...c,linkedPhones:[...c.linkedPhones||[],phone],_mutation:mutation},e=ev(c.id,'','Добавлен дополнительный телефон: '+phone);
  const result=await d.batch([d.prepare("UPDATE clients SET data=?,version=version+1 WHERE id=? AND version=? AND NOT EXISTS(SELECT 1 FROM client_phone_index WHERE phone=?)").bind(json(next),c.id,p.version,phone.slice(1)),d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clients WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(e.id,e.clientId,e.orderId,e.at,json(e),c.id,mutation)]);
  if(!result[0].meta.changes)throw Error('Карточка или номер уже изменены. Обновите карточку и повторите');
  message='Дополнительный номер добавлен';
 }else if(p.action==="swapClientPhone"){
  if(employee?.role!=="admin")throw Error("Только администратор может менять основной номер");
  const c=s.clients.find(c=>c.id===p.id);if(!c||!c.linkedPhones?.includes(p.phone))throw Error("Дополнительный номер не найден");
  const mutation=id("M-"),next={...c,phone:p.phone,linkedPhones:c.linkedPhones.map(n=>n===p.phone?c.phone:n),_mutation:mutation};
  const e=ev(c.id,"","Основной и дополнительный телефоны поменяны местами");
  const result=await d.batch([d.prepare("UPDATE clients SET phone=?,data=?,version=version+1 WHERE id=? AND version=?").bind(next.phone,json(next),c.id,p.version),d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clients WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(e.id,e.clientId,e.orderId,e.at,json(e),c.id,mutation)]);
  if(!result[0].meta.changes)throw Error("Карточка уже изменена. Обновите страницу");
 }else if(p.action==="updateClient"){
  const c=s.clients.find(c=>c.id===p.id);if(!c)throw new Error("Клиент не найден");const addressOnly=isLogistic(employee?.role);const data=addressOnly?{...c,...clientSchema.pick({address:true,addressParts:true,city:true}).strict().parse(p.client)}:clientSchema.parse(user.employee&&["operator","department_head"].includes(employee!.role)?{...p.client,phone:c.phone}:p.client);if(employee?.role==="operator")data.owner=c.owner;if(data.owner!==c.owner)ownerValid(data.owner);if(employee?.role==="department_head"&&data.owner&&!s.employees.some(e=>e.id===data.owner&&e.role==="operator"&&managesWorkDepartment(employee,e.department,s.employees)))throw Error("Выберите оператора своего отдела");const mutation=id("M-");
  const firstSheet=s.clients.map(c=>sourceSheet(c.source)).find(x=>x&&x!=="К")||"Т1";
  const next={...c,...data,...(addressOnly?{}:clientAssignment(c,data.owner,now,firstSheet)),addressReview:data.address===c.address?c.addressReview:false,_mutation:mutation};
  if(p.client.sheet!==undefined){const saved=await d.prepare("SELECT data FROM settings WHERE id='base-settings'").first<{data:string}>();const config=baseSettingsSchema.parse(saved?JSON.parse(saved.data).config:initialBaseSettings());Object.assign(next,changeClientSheet(c,next,p.client.sheet,employee?.role||'',config[c.baseType||'M'].sheets.map(s=>s.name),now,p.client.blacklistReason));}
  const e=ev(c.id,"",(addressOnly?"Логист изменил адрес клиента":"Обновлена карточка клиента")+(clientSheet(c)!==clientSheet(next)?` · лист ${clientSheet(c)} → ${clientSheet(next)}${next.blacklistReason?": "+next.blacklistReason:""}`:"")+(c.owner!==next.owner?next.owner?" · передан оператору на 24 часа без нового заказа":" · клиент освобождён":""));
  const releaseNotices=await releasedClientNotices(d,c,next,e,s.orders,next.owner?'Клиент передан другому оператору сотрудником '+(employee?.name||'Администратор'):'Закрепление снято сотрудником '+(employee?.name||'Администратор'));
  const result=await d.batch([d.prepare("UPDATE clients SET phone=?,data=?,version=version+1 WHERE id=? AND version=?").bind(next.phone,json(next),c.id,p.version),d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clients WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(e.id,e.clientId,e.orderId,e.at,json(e),c.id,mutation),...releaseNotices]);
  if(!result[0].meta.changes)throw new Error("Карточка уже изменена. Обновите страницу и повторите");
 }else if(p.action==="requestOrder"||p.action==="decideOrderRequest"){
  const c=s.clients.find(c=>c.id===p.clientId);if(!c||!employee)throw Error("Клиент или сотрудник не найден");
  let request=c.orderRequest;
  if(p.action==="requestOrder"){
   const manager=s.employees.find(e=>e.id===c.owner&&e.role==="operator");
   if(!manager?.department)throw Error("Назначьте клиенту оператора с указанным отделом");
   if(employee.role==="operator"&&employee.id!==manager.id||employee.role==="department_head"&&!managesWorkDepartment(employee,manager.department,s.employees))throw Error("Клиент другого оператора или отдела");
   if(!["operator","department_head","admin","logistic","chief_logistic","redemption"].includes(employee.role))throw Error("Нет доступа");
   if(!hasActiveOrder(s.orders,c.id))throw Error("Запрос не нужен — активных заказов нет");
   if(request&&["pending","approved"].includes(request.status))throw Error("Запрос уже отправлен или одобрен");
   request={id:id("REQ-"),actorId:employee.id,manager:manager.id,department:manager.department,status:"pending",at:now};
   message="Запрос отправлен руководителю отдела";
  }else{
   if(!request||request.status!=="pending"||request.id!==p.requestId)throw Error("Запрос уже обработан");
   if(employee.role!=="admin"&&(employee.role!=="department_head"||!employee.department||!managesWorkDepartment(employee,request.department,s.employees)))throw Error("Запрос доступен руководителю этого отдела");
   request={...request,status:z.enum(["approved","rejected"]).parse(p.decision),decidedAt:now,decidedBy:employee.id};message=request.status==="approved"?"Повторный заказ разрешён":"Запрос отклонён";
  }
  const decision=orderDecisionReminder({...c,orderRequest:request},s.employees);
  if(decision)await initReminders();
  const event=ev(c.id,"",message);
  const r=await d.batch([d.prepare("UPDATE clients SET data=json_set(data,'$.orderRequest',json(?)),version=version+1 WHERE id=? AND version=?").bind(json(request),c.id,c.version),d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE changes()>0").bind(event.id,event.clientId,event.orderId,event.at,json(event)),...(decision?[d.prepare("INSERT OR IGNORE INTO reminders(employee_id,id,data,at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM clients WHERE id=? AND version=? AND json_extract(data,'$.orderRequest.id')=? AND json_extract(data,'$.orderRequest.status')=? AND json_extract(data,'$.orderRequest.decidedAt')=?)").bind(request.actorId,decision.id,json(decision),decision.at,c.id,c.version+1,request.id,request.status,request.decidedAt)]:[])]);
  if(!r[0].meta.changes)throw Error("Клиент изменился. Повторите действие");
 }else if(p.action==="createOrder"){
  const c=s.clients.find(c=>c.id===p.clientId);if(!c)throw new Error("Выберите клиента");
  const sourceIncoming=p.incomingId&&employee?await incomingForAction(d,z.string().min(1).max(100).parse(p.incomingId),employee,s.employees,c.id):undefined;
  if(sourceIncoming&&hasActiveOrder(s.orders,c.id))throw Error('У клиента уже есть действующий заказ');
  if(!sourceIncoming&&employee&&['operator','department_head'].includes(employee.role)&&Date.parse(c.assignedUntil||'')<=Date.parse(now)&&c.permanentOwner!==c.owner&&!hasActiveOrder(s.orders,c.id)&&!s.orders.some(o=>o.clientId===c.id&&o.zvd))throw Error('Срок закрепления клиента истёк');
  if(!sourceIncoming&&employee?.role==="operator"&&c.owner!==employee.id)throw Error("Можно оформить заказ только своему клиенту");
  if(!sourceIncoming&&employee?.role==="department_head"&&!s.employees.some(e=>e.id===c.owner&&e.role==="operator"&&managesWorkDepartment(employee,e.department,s.employees)))throw Error("Клиент другого отдела");
  const approved=c.orderRequest?.status==="approved"&&c.orderRequest.manager===c.owner&&(c.orderRequest.actorId===employee?.id||employee?.role==="admin");
  if(hasActiveOrder(s.orders,c.id)&&!approved)throw Error("У клиента уже есть активный заказ. Запросите разрешение руководителя отдела");
  const items=itemsSchemaFor(employee?.role==='admin').parse(p.items);validateManualOrderAmount(items);const comment=z.string().max(3000).parse(p.comment||"");
  if(!sourceIncoming&&employee?.role==="operator"&&c.owner&&c.owner!==employee.id)throw new Error("Клиент закреплён за другим оператором");const manager=sourceIncoming?(c.owner||sourceIncoming.assignee_id||''):employee?.role==="operator"?employee.id:c.owner;ownerValid(manager);if(!manager)throw new Error("Сначала закрепите клиента за оператором");if(sourceIncoming&&!c.owner&&!await d.prepare('SELECT employee_id FROM auth_accounts WHERE employee_id=? AND enabled=1').bind(manager).first())throw Error('Назначенный оператор отключён. Передайте обращение другому оператору');
  const initialAddress=clientOrderAddress(p.address===undefined||p.address===c.address?c:{address:z.string().max(500).parse(p.address)});
  const o:Order & {_mutation?:string}={id:await nextOrderId(d,id("create:")),clientId:c.id,delivery:deliverySchema.parse(p.delivery??""),addressParts:addressPartsSchema.optional().parse(p.addressParts??initialAddress.addressParts),address:z.string().trim().max(500).parse(p.address??initialAddress.address),status:"draft",draftHours:s.settings.orderPolicy!.draftHours,items,comment,reason:"",contact:"none",due:"",round:1,extra:false,createdAt:now,updatedAt:now,manager,logistic:"",version:1};
  if(o.delivery==='russian_post'&&requiresPostalReason(employee?.role))o.postalReason=readPostalReason(p.postalReason);
  if(sourceIncoming)o._mutation=o.id;
  if(comment.trim()&&employee)o.operatorComments=[{text:comment,at:now,by:employee.id,name:employee.name}];
  const addressWarnings=orderAddressWarnings(o.address||'',o.addressParts);
  if(addressWarnings.length&&p.addressConfirmed!==true)throw Error('В адресе возможна ошибка: '+addressWarnings.map(w=>w.message).join(' ')+' Проверьте адрес и подтвердите создание заказа вручную.');
  const created=ev(c.id,o.id,(sourceIncoming?"Создан заказ "+o.id+" из входящего · "+sourceIncoming.id+" · Оформление":"Создан заказ · Оформление")+(addressWarnings.length?" · адрес проверен вручную, создание подтверждено несмотря на предупреждение: "+addressWarnings.map(w=>w.message).join(" "):"")+(clientAddressFromOrder(o)?" · адрес клиента обновлён из заказа":""));
  const workStatements=await orderClientWorkStatements(d,c.id,manager,o.id,now);
  const result=await d.batch([d.prepare("INSERT INTO orders(id,client_id,data) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM clients WHERE id=? AND version=?)"+(sourceIncoming?" AND EXISTS(SELECT 1 FROM incoming_calls WHERE id=? AND closed_at IS NULL AND spam=0 AND client_id=? AND assignee_id IS ? AND department_id=? AND shared_queue=?) AND NOT EXISTS(SELECT 1 FROM orders WHERE client_id=? AND json_extract(data,'$.status') NOT IN ('redeemed','refused','returned'))":"")).bind(o.id,c.id,json(o),c.id,c.version,...(sourceIncoming?[sourceIncoming.id,c.id,sourceIncoming.assignee_id,sourceIncoming.department_id,sourceIncoming.shared_queue||0,c.id]:[])),d.prepare("UPDATE clients SET data=json_patch(json_set(json_remove(data,'$.orderRequest'),'$.owner',?,'$.assignedUntil',?,'$.assignmentStartedAt',?),json(?)),version=version+1 WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=?)").bind(manager,assignedUntil(),c.assignmentStartedAt||now,json(clientAddressFromOrder(o)||{}),c.id,o.id),d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=?)").bind(created.id,c.id,o.id,now,json(created),o.id),...(sourceIncoming?[incomingCloseStatement(d,sourceIncoming.id,employee!.id,now,'Оформлен новый заказ '+o.id,o.id,o.id)]:[]),...workStatements]);if(!result[0].meta.changes)throw Error("Клиент изменился. Обновите данные перед оформлением");message=sourceIncoming?"Создан заказ "+o.id+", входящее закрыто":"Заказ создан";
 }else if(p.action==='courierWorkflow'&&p.operation==='editAddress'){
  const order=s.orders.find(o=>o.id===p.id);
  if(employee?.role!=='courier'||!order||order.zvd||order.delivery!=='moscow_courier'||order.courier?.id!==employee.id)throw Error('Адрес может изменить назначенный курьер');
  const address=z.string().trim().min(1,'Укажите адрес доставки').max(500).parse(p.address);
  const parts=addressPartsSchema.parse(p.addressParts),version=z.number().int().positive().parse(p.version);
  const warnings=orderAddressWarnings(address,parts);
  if(warnings.length&&p.addressConfirmed!==true)throw Error('Проверьте адрес перед сохранением');
  const previous=order.address||s.clients.find(c=>c.id===order.clientId)?.address||'';
  const event=ev(order.clientId,order.id,'Курьер изменил адрес доставки: '+previous+' → '+address);
  const patch={address,addressParts:Object.values(parts).some(Boolean)?parts:null,updatedAt:now,_mutation:event.id};
  const result=await d.batch([
   d.prepare("UPDATE orders SET data=json_patch(data,json(?)),version=version+1 WHERE id=? AND version=? AND json_extract(data,'$.courier.id')=? AND json_extract(data,'$.delivery')='moscow_courier'").bind(json(patch),order.id,version,employee.id),
   d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(event.id,order.clientId,order.id,now,json(event),order.id,event.id)
  ]);
  if(!result[0].meta.changes)throw Error('Заказ изменился. Откройте редактирование адреса заново');
  message='Адрес доставки сохранён';
 }else if(['updateMoscowDetails','updateRecipientName'].includes(p.action)){
  const o=s.orders.find(o=>o.id===p.id),c=o&&s.clients.find(c=>c.id===o.clientId);
  const nameOnly=p.action==='updateRecipientName';
  if(nameOnly&&o&&await d.prepare("SELECT 1 FROM settings WHERE id=? AND json_extract(data,'$.state') IN ('sending','pending','ready','unknown','deleting')").bind('cdek-shipment-'+o.id).first())throw Error('Выгрузка в СДЭК уже начата. Изменение ФИО недоступно');
  if(!employee||!o||!c||!(nameOnly?canEditOrderRecipientName(employee,o):canEditMoscowOrderDetails(employee,o)))throw Error(nameOnly?'ФИО может изменить логист до отправки заказа':'Изменение данных получателя доступно логистам в активном заказе Курьера Москва');
  if(!orderDataEditingEnabled(employee.role,o.status,s.settings.orderPolicy))throw Error('Редактирование данных логистом выключено в настройках');
  const name=z.string().trim().min(1,'Укажите ФИО получателя').max(200).parse(p.name),address=nameOnly?(o.address??c.address):z.string().trim().min(1,'Укажите адрес').max(500).parse(p.address),addressParts=nameOnly?o.addressParts:addressPartsSchema.parse(p.addressParts);
  const logisticComment=nameOnly?o.logisticComment:z.string().trim().max(3000).parse(p.logisticComment),clientVersion=z.number().int().positive().parse(p.clientVersion);
  const warnings=nameOnly?[]:orderAddressWarnings(address,addressParts);
  if(warnings.length&&p.addressConfirmed!==true)throw Error('Проверьте адрес и подтвердите сохранение вручную: '+warnings.map(w=>w.message).join(' '));
  const mutation=id('M-'),next={...o,...(nameOnly?{}:{address,addressParts,logisticComment}),updatedAt:now,_mutation:mutation};
  const extra=await applyFormFields(o,next);const extraText=extra.text+applyFormCost(next);
  const clientPatch={...(nameOnly?{}:clientAddressFromOrder(next)),name,updatedAt:now};
  const e=ev(c.id,o.id,withOrderChanges((nameOnly?'Логист изменил ФИО клиента':'Логист уточнил данные получателя Курьера Москва')+(name!==c.name?' · ФИО: '+c.name+' → '+name:'')+(!nameOnly&&address!==o.address?' · адрес: '+(o.address||c.address)+' → '+address:'')+(!nameOnly&&logisticComment!==o.logisticComment?' · комментарий: '+(logisticComment||'удалён'):'')+(warnings.length?' · адрес проверен вручную':'')+extraText,o,next,s.employees));
  const result=await d.batch([
   d.prepare("UPDATE orders SET data=?,version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM clients WHERE id=? AND version=?) AND (?=0 OR NOT EXISTS(SELECT 1 FROM settings WHERE id=? AND json_extract(data,'$.state') IN ('sending','pending','ready','unknown','deleting')))"+(formShipmentProtected?" AND NOT EXISTS(SELECT 1 FROM settings WHERE id='cdek-shipment-' || orders.id AND json_extract(data,'$.state')<>'invalid')":"")).bind(json(next),o.id,p.version,c.id,clientVersion,nameOnly?1:0,'cdek-shipment-'+o.id),
   d.prepare("UPDATE clients SET data=json_patch(data,json(?)),version=version+1 WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(json(clientPatch),c.id,o.id,mutation),
   d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(e.id,c.id,o.id,e.at,json(e),o.id,mutation)
  ]);
  if(!result[0].meta.changes)throw Error('Заказ или клиент уже изменены. Обновите карточку и повторите');
 }else if(p.action==='changeOrderOperator'){
  if(employee?.role!=='admin')throw Error('Только администратор может сменить оператора');
  const o=s.orders.find(o=>o.id===p.id),c=s.clients.find(c=>c.id===o?.clientId);
  if(!o||!c)throw Error('Заказ или клиент не найден');
  const name=(id:string)=>s.employees.find(e=>e.id===id)?.name||id||'Не назначен';
  const e=ev(c.id,o.id,'Смена оператора заказа: '+name(o.manager)+' → '+name(p.operatorId)+' · клиент закреплён за '+name(p.operatorId));
  await transferOrderOperator(d,employee,s.employees,o,c,p.operatorId,z.number().int().min(0).parse(p.version),e);
 }else if(p.action==='rollbackOrder'){
  if(employee?.role!=='admin')throw Error('Доступно только администратору');
  const o=s.orders.find(x=>x.id===p.id);if(!o)throw Error('Заказ не найден');
  const to=z.enum(['draft','confirm','check','extra','packing','phone','rework']).parse(p.to),reason=z.string().trim().min(1).max(3000).parse(p.reason);
  const history=(await d.prepare('SELECT data FROM events WHERE order_id=?').bind(o.id).all<{data:string}>()).results.map(r=>JSON.parse(r.data));
  const next={...rollbackOrder(o,to,history,reason,now,s.settings.orderPolicy!),_mutation:id('M-')};
  const e=ev(o.clientId,o.id,withOrderChanges('Возврат администратором: '+statuses[o.status]+' → '+statuses[to]+' · '+reason+(o.packingWaybillAt?' · прежняя накладная на сборку недействительна':''),o,next,s.employees));
  const result=await d.batch([
   d.prepare("UPDATE orders SET data=?,version=version+1 WHERE id=? AND version=? AND NOT EXISTS(SELECT 1 FROM settings WHERE id='cdek-shipment-' || orders.id AND json_extract(data,'$.state')<>'invalid')").bind(json(next),o.id,z.number().int().min(0).parse(p.version)),
   d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(e.id,o.clientId,o.id,e.at,json(e),o.id,next._mutation)
  ]);
  if(!result[0].meta.changes)throw Error('Заказ изменён или началась выгрузка. Обновите карточку');
 }else if(["confirmByHead","selectOrderPickupPoint","reportPostalBuyout","keepPostalSent","incomingBuyoutInfo","requestShipmentReturn","requestShipmentChange","resolveShipmentRequest","requestOrderEdit","resolveOrderEdit","completeOrderEdit","requestOrderCancellation","resolveOrderCancellation","saveCourierReward","updateLogisticComment","clientWaiting","markZvd","markPV","markBlacklist","courierAccept","courierOutcome","courierWorkflow","receivePayment","savePostalTracking","saveManualDeliveryCost","reconcileWarehouseReturn","returnToWarehouse","markPackingWaybill","updateWaybillComment","selectCdekTariff","updateDelivery","updateOrder","transition","contact","comment"].includes(p.action)){
  const o=s.orders.find(x=>x.id===p.id);if(!o)throw new Error("Заказ не найден");const c=s.clients.find(c=>c.id===o.clientId)!;if(!employee||(orderEditingLocked(employee,o)&&!["incomingBuyoutInfo","requestShipmentReturn","requestShipmentChange","resolveShipmentRequest","requestOrderEdit","resolveOrderEdit","completeOrderEdit","requestOrderCancellation","resolveOrderCancellation"].includes(p.action)&&!(p.action==='reportPostalBuyout')&&!(['updateLogisticComment','saveCourierReward'].includes(p.action)&&['admin','logistic','chief_logistic'].includes(employee.role))&&!(p.action==='clientWaiting'&&canOperatorReachClient(employee,o,s.employees))&&!(p.action==='updateOrder'&&p.operatorFollowup===true&&canOperatorAmendMissed(employee,o,s.employees))&&!(p.action==='updateOrder'&&canEditRecalledCourierOrder(o,employee,s.employees))&&!(p.action==='courierWorkflow'&&['claimDoor','resolveDoor'].includes(p.operation)&&canHandleCourierDoor(o,employee,s.employees))&&!(employee.role==="courier"&&["courierAccept","courierOutcome","courierWorkflow","contact"].includes(p.action))&&!(isLogistic(employee.role)&&p.action==="updateOrder"&&canLogisticEditOrder(o))))throw new Error("Этот заказ доступен вам только для просмотра");if(o.cdekDeleting)throw Error("СДЭК обрабатывает удаление. Дождитесь подтверждения");let next:Order & {_mutation:string}={...o,refusalHandoffAt:o.refusalHandoffAt||o.finalHandoffAt,updatedAt:now,_mutation:id("M-")};let text="";let cancellationIncoming:Awaited<ReturnType<typeof incomingForAction>>|undefined;let cashReceipt:ReturnType<typeof d.prepare>[]=[];let stockReturn:ReturnType<typeof d.prepare>[]=[];let incomingBuyout:Awaited<ReturnType<typeof incomingBuyoutUpdate>>|undefined;
  if(o.zvd&&!['markZvd','markPV','markBlacklist','comment','updateLogisticComment'].includes(p.action)&&!(canReviewOrders(employee)&&p.action==='transition'&&p.to==='packing'))throw Error('Заказ на ЗВД. Сначала администратор должен разрешить отправку');
  if(["updateOrder","updateDelivery"].includes(p.action)&&!orderDataEditingEnabled(employee.role,p.operatorFollowup===true&&canOperatorAmendMissed(employee,o,s.employees)?'draft':canEditRecalledCourierOrder(o,employee,s.employees)?'rework':o.status,s.settings.orderPolicy))throw Error("Редактирование данных заказа отключено администратором");
  if(courierDoorRefusal(o)){
   if(!(p.action==='courierWorkflow'&&['claimDoor','resolveDoor'].includes(p.operation)||['comment','updateOrder','updateLogisticComment'].includes(p.action)))throw Error('Отказ у двери: курьер ждёт окончательного ответа. Недозвон, перезвон и другие переходы недоступны');
   if(p.action==='updateOrder'&&o.courier!.doorRefusal!.claimedBy!==employee.id)throw Error('Сначала возьмите срочное обращение в работу');
  }
  if(o.status==="rework"&&!next.returnReason)next.returnReason=o.reason;
  if((p.action==='resolveOrderEdit'&&p.decision==='edit'||p.action==='markBlacklist'||p.action==='resolveOrderCancellation'&&p.decision==='cancel'||["confirmByHead","selectOrderPickupPoint","updateOrder","updateDelivery","selectCdekTariff","saveManualDeliveryCost"].includes(p.action)||isLogistic(employee?.role)&&p.action==="updateWaybillComment")){
   const shipment=await d.prepare("SELECT data FROM settings WHERE id=?").bind(`cdek-shipment-${o.id}`).first<{data:string}>();
   if(shipment&&JSON.parse(shipment.data).state!=="invalid")throw Error("Заказ уже выгружен или отправляется в СДЭК. Изменение доставки и корзины заблокировано");
  }
  if(p.action==='incomingBuyoutInfo'){
   if(!['admin','operator','department_head'].includes(employee.role)||!o.delivery?.startsWith('cdek_')||!shippedOrder(o))throw Error('Информация передаётся из входящего по отправленному заказу СДЭК');
   const incomingId=z.string().min(1).max(100).parse(p.incomingId),reason=z.string().trim().min(1,'Укажите комментарий').max(1900).parse(p.reason),mode=z.enum(['date','comment']).parse(p.mode);
   cancellationIncoming=await incomingForAction(d,incomingId,employee,s.employees,c.id);
   incomingBuyout=await incomingBuyoutUpdate(d,o,employee,mode,reason,incomingId,now,z.string().max(10).parse(p.date||''));
   text='Информация из входящего передана в отдел выкупа'+(mode==='date'?' · Дата выкупа: '+p.date:' · Комментарий')+' · '+reason+(incomingBuyout.storageExtension?' · Требуется согласовать продление хранения СДЭК':'');
  }else if(p.action==='requestShipmentReturn'||p.action==='requestShipmentChange'){
   const incomingId=z.string().min(1).max(100).parse(p.incomingId),reason=z.string().trim().min(1,'Укажите необходимые действия').max(1900).parse(p.reason),kind=p.action==='requestShipmentReturn'?'return':'change';
   cancellationIncoming=await incomingForAction(d,incomingId,employee,s.employees,c.id);
   next={...next,...requestShipment(o,employee,kind,reason,incomingId,id('SHIP-'),now),_mutation:next._mutation,updatedAt:now};
   if(kind==='return'&&o.delivery?.startsWith('cdek_'))incomingBuyout=await incomingBuyoutUpdate(d,o,employee,'return',reason,incomingId,now);
   text=(kind==='return'?'СРОЧНО: клиент просит возврат отправленного заказа':'Клиент просит изменения у перевозчика')+' · '+reason;
  }else if(p.action==='resolveShipmentRequest'){
   const kind=z.enum(['return','change']).parse(p.kind),decision=z.enum(['done','failed']).parse(p.decision),reason=z.string().trim().min(1,'Укажите результат').max(1900).parse(p.reason);
   next={...next,...resolveShipment(o,employee,kind,z.string().min(1).parse(p.requestId),decision,reason,now),_mutation:next._mutation,updatedAt:now};
   text=(kind==='change'?(decision==='done'?'Изменения у перевозчика внесены':'Внести изменения у перевозчика не удалось'):(decision==='done'?'Возврат запрошен у перевозчика':'Запросить возврат у перевозчика не удалось'))+' · '+reason;
  }else if(p.action==='requestOrderEdit'){
   const purpose=z.enum(['edit','call']).default('edit').parse(p.purpose),incomingId=z.string().max(100).parse(p.incomingId||''),reason=z.string().trim().min(1,'Укажите сообщение логисту').max(1900).parse(p.reason);
   if(incomingId)cancellationIncoming=await incomingForAction(d,incomingId,employee,s.employees,c.id);else if(!canHeadRequestEdit(employee,o,s.employees))throw Error('Запрос недоступен на этом этапе');
   next={...next,...requestOrderEdit(o,employee,reason,incomingId,id('EDIT-'),now,purpose),_mutation:next._mutation,updatedAt:now};text=(purpose==='call'?'Просьба позвонить / подтвердить заказ · сообщение передано логисту · ':'Клиент просит редактирование заказа · запрос передан логисту · ')+reason;
  }else if(p.action==='resolveOrderEdit'){
   const decision=z.enum(['edit','reject','call']).parse(p.decision),reason=z.string().trim().max(1900).parse(p.reason||'');
   if(decision==='edit'){
    const shipment=await d.prepare('SELECT data FROM settings WHERE id=?').bind('cdek-shipment-'+o.id).first<{data:string}>();
    if(o.cdekExported||shipment&&JSON.parse(shipment.data).state!=='invalid')throw Error('Сначала снимите действующую накладную СДЭК; данные отправления зафиксированы');
   }
   next={...next,...resolveOrderEdit(o,employee,z.string().min(1).parse(p.requestId),decision,reason,now),_mutation:next._mutation,updatedAt:now};
   if(decision==='edit'){next.reworkHours=s.settings.orderPolicy!.reworkHours;next.reworkDeadline=reworkDeadlineFrom(now,next.reworkHours);next.timerCalendar='weekdays-v1';}
   text=decision==='call'?'Запрос редактирования заменён просьбой позвонить / подтвердить заказ · '+o.editRequest!.reason:decision==='edit'?'Логист передал заказ оператору на редактирование · '+o.editRequest!.reason:'Логист отклонил запрос редактирования · '+reason;
  }else if(p.action==='completeOrderEdit'){
   const noChanges=z.boolean().optional().default(false).parse(p.noChanges);
   next={...next,...completeOrderEdit(o,employee,z.string().min(1).parse(p.requestId),now,noChanges),_mutation:next._mutation,updatedAt:now};
   text=(noChanges?'Связался с клиентом, изменения не требуются · заказ возвращён логисту на прежний этап':'Оператор сохранил исправления и вернул заказ логисту на прежний этап')+' · '+o.editRequest!.reason;
  }else if(p.action==='requestOrderCancellation'){
   const incomingId=z.string().min(1).max(100).parse(p.incomingId),reason=z.string().trim().min(1,'Укажите причину отмены').max(1900).parse(p.reason);
   cancellationIncoming=await incomingForAction(d,incomingId,employee,s.employees,c.id);
   if(o.editRequest&&['pending','editing'].includes(o.editRequest.status))throw Error('Сначала завершите запрос редактирования');
   next={...next,...requestOrderCancellation(o,employee,reason,incomingId,id('CANCEL-'),now),_mutation:next._mutation,updatedAt:now};
   text='СРОЧНО: клиент просит отменить заказ · запрос передан логисту · '+reason;
  }else if(p.action==='resolveOrderCancellation'){
   const decision=z.enum(['cancel','reject']).parse(p.decision),reason=z.string().trim().max(1900).parse(p.reason||'');
   next={...next,...resolveOrderCancellation(o,employee,z.string().min(1).parse(p.requestId),decision,reason,now),_mutation:next._mutation,updatedAt:now};
   text=decision==='cancel'?'Заказ отменён по просьбе клиента · '+o.cancellationRequest!.reason:'Запрос на отмену отклонён логистом · '+reason;
  }else if(p.action==='savePostalTracking'){
   if(!['admin','logistic','chief_logistic'].includes(employee.role)||o.delivery!=='russian_post')throw Error('Трек-номер Почты России сохраняет логист в почтовом заказе');
   next.postalTrackingNumber=z.string().transform(value=>value.replace(/\s+/g,'').toUpperCase()).pipe(z.string().max(40).regex(/^[A-Z0-9]*$/,'Трек-номер должен содержать только латинские буквы и цифры')).parse(p.trackingNumber);
   text=next.postalTrackingNumber?'Сохранён трек-номер Почты России: '+next.postalTrackingNumber:'Удалён трек-номер Почты России';
  }else if(p.action==="clientWaiting"){
   next={...next,...markClientWaiting(employee,o,now,s.employees),updatedAt:now};text="Клиент ждёт звонка · оператор дозвонился и сообщил логисту";
  }else if(p.action==="markZvd"){
   const value=z.boolean().parse(p.value);next={...next,...markZvd(o,employee,value,now),updatedAt:now};
   text=value?'ЗВД: отправка приостановлена администратором. Срок не ограничен':'ЗВД снят администратором. Заказ ожидает проверки';
  }else if(p.action==="markBlacklist"){
   if(!canReviewOrders(employee)||o.status!=='check'||o.courier||o.cdekExported||o.shippedAt)throw Error('ЧС доступен администратору только для заказа на проверке до отправки');
   if(p.confirmed!==true)throw Error('Подтвердите отмену заказа и открепление клиента');
   next={...next,status:'refused',blacklistReason:requireBlacklistReason(p.blacklistReason),blacklistedAt:now,cancelledAt:now,contact:'none',due:'',reason:'Заказ не прошёл проверку: клиент в ЧС',zvd:undefined,clientWaiting:undefined};
   next.reason+=': '+next.blacklistReason;
   text=next.reason+' · клиент откреплён от оператора';
  }else if(p.action==="markPV"){
   if(!canReviewOrders(employee)||o.status!=='check')throw Error('Метка ПВ ставится администратором на этапе проверки');next.pv=z.boolean().parse(p.value);next.pvMarkedAt=next.pv?now:undefined;text=next.pv?'Заказ отмечен ПВ':'Метка ПВ снята';
  }else if(p.action==="courierAccept"||p.action==="courierWorkflow"){
   const command=z.object({action:z.enum(['courierAccept','courierWorkflow']),cardExpected:z.boolean().optional(),operation:z.enum(['planCardPayment','handoverMoney','confirm','toOperator','resume','recall','returnRecall','receiveRecall','requestRepack','doorRefusal','claimDoor','resolveDoor']).optional(),deliveryInstruction:z.object({day:z.iso.date(),details:z.string().trim().max(1000)}).optional(),reason:z.string().trim().max(1000).optional(),confirmed:z.boolean().optional(),result:z.enum(['deliver','return']).optional()}).parse(p);
   const result=applyCourierCommand(o,command,employee,s.settings.orderPolicy!,now,s.employees);next={...result.order,_mutation:next._mutation};text=result.text;
  }else if(p.action==="courierOutcome"){
   if(!o.courier?.acceptedAt)throw Error('Сначала примите посылку у логиста');
   if(employee.role!=='courier'||o.courier?.id!==employee.id||o.delivery!=='moscow_courier'||courierStage(o)!=='delivery')throw Error('Этот заказ недоступен для действия курьера');
   const to=z.enum(['redeemed','returned']).parse(p.to);
   const reason=to==='returned'?z.string().trim().min(1,'Укажите причину возврата').max(1000).parse(p.reason):'';
   if(p.confirmed!==true)throw Error('Подтвердите получение денег или возврат посылки');
   next.status=to;Object.assign(next,orderDatesForTransition(o,to,now));next.reason=reason;next.contact='none';next.due='';
   if(to==='returned'){
    if(p.paymentMethod!==undefined)throw Error('При возврате нельзя отметить оплату');
    text='Курьер отметил возврат · ожидает приёма посылки на склад · '+reason;
   }else{
    if(o.paymentReceivedAt||o.importedPayment||o.priorPremiumPaid?.paymentAccepted)throw Error('Оплата уже учтена');
    // Old courier clients can confirm cash only on orders without a card instruction.
    const method=p.paymentMethod===undefined&&!o.moscowCardExpected?'cash':p.paymentMethod;
    if(method!=='cash'&&method!=='card')throw Error('Выберите способ оплаты и подтвердите получение полной суммы');
    if(method==='card'){
     if(!o.moscowCardExpected)throw Error('Главный логист не отметил оплату картой');
     const amount=z.number().finite().positive().parse(o.courier.amount);
     // A direct payment is a premium receipt, never a cash transfer.
     next.courierPaidByCard=true;
     next.paymentReceivedAt=now;next.paymentReceivedBy=employee.id;
     next.paymentReceipt={amount,operatorLogin:s.employees.find(e=>e.id===o.manager)?.login||'',receivedByName:employee.name,delivery:'moscow_courier'};
     text='Курьер подтвердил оплату картой · '+amount+' ₽ · без передачи наличных';
    }else text='Курьер получил оплату клиента наличными · '+o.courier.amount+' ₽';
    // Same transaction as delivery. Previously dispatched parcels may still lack a fee.
    await initCash();
    cashReceipt.push(d.prepare(`INSERT INTO courier_rewards(order_id,courier_id,courier_name,fee,paid_at,order_amount,method)
     SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)
     ON CONFLICT(order_id) DO NOTHING`).bind(o.id,o.courier.id,o.courier.name,o.courierReward?Math.round(o.courierReward*100):null,next.redeemedAt!,Math.round(o.courier.amount*100),method,o.id,next._mutation));
   }
  }else if(p.action==="selectOrderPickupPoint"){
   if(!canSelectOrderPickupPoint(o,employee,s.employees))throw Error("Выбор ПВЗ недоступен");
   const code=z.string().trim().min(1).max(50).parse(p.code),selectionId=z.string().uuid().parse(p.selectionId);
   const cache=await d.prepare("SELECT data FROM settings WHERE id=?").bind("cdek-pickup-options-"+o.id).first<{data:string}>();
   next.cdekPickupPoint={...selectedCachedPickupPoint(o,cache?JSON.parse(cache.data):null,code,selectionId,Date.now()),by:employee.id,selectedAt:now};delete next.cdekTariff;text="Выбран ПВЗ получателя: "+next.cdekPickupPoint.address+" · "+code;
  }else if(p.action==="reportPostalBuyout"){
   Object.assign(next,reportPostalBuyout(o,employee,s.employees,now,id("PBR-")));text="Оператор/РК сообщил: клиент выкупил почтовый заказ · требуется проверка логистом";
  }else if(p.action==="keepPostalSent"){
   Object.assign(next,resolvePostalBuyout(o,employee,now,"sent"));text="Логист проверил сообщение о выкупе · заказ оставлен в отправленных";
  }else if(p.action==="receivePayment"){
   if(!canReceivePayment(o,employee.role))throw Error("Приём оплаты доступен логисту только для оплаченного заказа курьера Москвы или Почты России без ранее принятой оплаты");
   next.paymentReceipt={amount:z.number().finite().nonnegative().parse(o.courier?.amount??total(o)),operatorLogin:s.employees.find(e=>e.id===o.manager)?.login||"",receivedByName:employee.name,delivery:o.delivery!};next.paymentReceivedAt=now;next.paymentReceivedBy=employee.id;text="Оплата принята логистом · деньги получены · "+next.paymentReceipt.amount+" ₽";
   await initCash();
   const chiefs=s.employees.filter(e=>e.role==='chief_logistic');
   const chief=employee.role==='chief_logistic'?employee:chiefs.length===1?chiefs[0]:null;
   if(!chief)throw Error('Для приёма денег нужен один назначенный главный логист');
   if(next.paymentReceipt.amount>0)cashReceipt=[d.prepare("INSERT INTO cash_operations(id,kind,recipient,amount,purpose,date,created_at,accepted_at,actor,sender_name,recipient_name,order_id) SELECT ?,'receipt',?,?,?,?,?,?,?,'',?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind('receipt-'+o.id,chief.id,Math.round(next.paymentReceipt.amount*100),'Оплата заказа '+o.id+' · '+(o.delivery==='moscow_courier'?'Курьер Москва':'Почта России'),new Date(now).toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}),now,now,employee.id,chief.name,o.id,o.id,next._mutation),...cashAuthor(d,'receipt-'+o.id)];

  }else if(p.action==="saveManualDeliveryCost"){
   if(!canManageDelivery(employee.role,o.status)||!["moscow_courier","russian_post"].includes(o.delivery||""))throw Error("Стоимость доступна логисту для курьера Москвы и Почты России до отправки");
   next.manualDeliveryCost=z.number().finite().min(0).max(1000000).parse(p.amount);text="Сохранена стоимость доставки: "+next.manualDeliveryCost+" ₽";
  }else if(p.action==="reconcileWarehouseReturn"||p.action==="returnToWarehouse"){
   if(!['admin','logistic','chief_logistic'].includes(employee.role))throw Error('Возврат на склад подтверждают администратор и логист');
   const reconcile=p.action==='reconcileWarehouseReturn';
   const state=reconcile?z.enum(['confirmed','discrepancy']).parse(p.state):'confirmed';
   const note=reconcile?z.string().trim().max(3000).parse(p.note||''):'';
   if(reconcile&&!o.cdekReturnReceipt)throw Error('Нет возврата СДЭК для сверки');
   if(state==='discrepancy'&&!note)throw Error('Опишите расхождение');
   if(o.cdekReturnReceipt?.check?.state==='confirmed')throw Error('Возврат уже сверен');
   if(o.cdekReturnReceipt)next.cdekReturnReceipt={...o.cdekReturnReceipt,check:{state,at:now,by:employee.id,name:employee.name,note}};
   text=state==='confirmed'?'Получение возврата подтверждено':'Возврат до выяснения';
   if(state==='confirmed'&&(!reconcile||!o.warehouseReturnedAt)){
    if(o.warehouseReturnedAt)throw Error("Товар уже возвращён на склад");
    if(!courierWarehouseReturn(o))throw Error("Заказ должен ожидать физического возврата на склад");
    if(!canReceiveWarehouseReturn(o,employee.role))throw Error('Приём этого заказа на склад недоступен');
    if(!reconcile&&o.legacyLv&&p.confirmed!==true)throw Error('Подтвердите фактическое получение посылки');
    if(o.legacyLv){
     const rows=(await d.prepare('SELECT p.id,p.data,s.blocked FROM products p LEFT JOIN product_stock s ON s.id=p.id').all<{id:string;data:string;blocked:number}>()).results;
     const items=legacyReturnItems(o,rows.map(row=>({id:row.id,name:JSON.parse(row.data).name,deleted:!!JSON.parse(row.data).deletedAt,blocked:!!row.blocked})));
     stockReturn=items.map(item=>d.prepare("INSERT INTO stock_movements(id,product_id,quantity,reason,actor_id,at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind('legacy-return:'+o.id+':'+item.productId,item.productId,item.quantity,'Физический возврат заказа '+o.id,employee.id,now,o.id,next._mutation));
    }
    if(o.delivery==='moscow_courier'&&o.status==='refused'){next.status='returned';next.returnedAt=now;}
    next.warehouseReturnedAt=now;text=o.legacyLv?'Возврат на склад · посылка принята':'Возврат на склад · товар принят, резерв освобождён';
   }
   if(note)text+=' · '+note;
  }else if(p.action==="markPackingWaybill"){
   if(courierRecalledAtWarehouse(o)&&o.status==='rework')throw Error('Заказ в работе у оператора. Дождитесь возврата на сборку');
   if(!employee||!["admin","logistic","chief_logistic"].includes(employee.role))throw Error("Нет доступа к накладным");
   if(o.courierRepackRequest&&!o.courierRepackRequest.completedAt)throw Error('Сначала оператор или администратор должен сохранить исправленный заказ после приёма посылки');
   next.packingWaybillAt=o.packingWaybillAt||now;text="Подготовлена накладная на сборку";
  }else if(p.action==="saveCourierReward"){
   if(!form||!canSetReward(employee.role,o))throw Error('Вознаграждение сохраняется в карточке активного заказа');
   text='Вознаграждение курьера '+p.amount+' ₽';
  }else if(p.action==="updateLogisticComment"){
   if(!["admin","logistic","chief_logistic"].includes(employee.role))throw Error("Комментарий доступен только логисту");
   next.logisticComment=z.string().trim().max(3000).parse(p.text);text="Комментарий логиста: "+(next.logisticComment||"удалён");
  }else if(p.action==="updateWaybillComment"){
   if(!employee||!["operator","logistic","chief_logistic","admin","redemption"].includes(employee.role))throw new Error("Нет доступа к комментарию заказа");
   next.waybillComment=z.string().trim().max(3000).parse(p.text);text="Изменён комментарий заказа для внутреннего бланка";
  }else if(p.action==="selectCdekTariff"){
   if(!employee||!canManageDelivery(employee.role,o.status))throw new Error("Выбор тарифа доступен только логисту до отправки");
   if(p.confirmSaved===true){
    next.cdekTariff=confirmSavedTariff(o);
    text="Подтверждён ранее рассчитанный тариф СДЭК";
   }else{
   const row=await d.prepare("SELECT data FROM settings WHERE id=?").bind(`cdek-quote-${o.id}`).first<{data:string}>();const quote=row?JSON.parse(row.data):null;
   if(!quote||quote.id!==p.quoteId||Date.now()-Date.parse(quote.calculatedAt)>3600000||JSON.stringify(quote.items)!==JSON.stringify(o.items)||quote.address!==o.address||JSON.stringify(quote.addressParts)!==JSON.stringify(o.addressParts))throw new Error("Расчёт устарел. Рассчитайте доставку повторно");
   if(quote.params.delivery==='cdek_pickup'&&!quote.deliveryPoint?.code)throw Error('Выберите ПВЗ и рассчитайте доставку повторно');
   const tariff=quote.tariffs.find((t:any)=>t.code===p.code);if(!tariff)throw new Error("Тариф не найден в расчёте СДЭК");
   next.delivery=quote.params.delivery;next.cdekTariff={...tariff,deliveryPoint:quote.deliveryPoint,needsConfirmation:false,account:quote.account,slot:quote.params.slot,calculatedAt:quote.calculatedAt,params:quote.params};text=`Выбран тариф СДЭК: ${tariff.name} (${tariff.code}), ${tariff.amount} ₽ · ${quote.account}`;
   }
   if(next.cdekTariff?.deliveryPoint)next.cdekPickupPoint={...next.cdekTariff.deliveryPoint,context:pickupPointContext(next),by:employee.id,selectedAt:now};else delete next.cdekPickupPoint;
  }else if(p.action==="updateDelivery"){
   if(!employee||!canManageDelivery(employee.role,o.status))throw new Error("Способ доставки выбирает логист до отправки заказа");
   next.delivery=deliverySchema.parse(p.delivery);text="Изменён способ доставки";
  }else if(p.action==="updateOrder"){
   if(!isLogistic(employee.role)&&!["draft","rework"].includes(o.status)&&!canEditRecalledCourierOrder(o,employee,s.employees)&&!(p.operatorFollowup===true&&canOperatorAmendMissed(employee,o,s.employees))&&!(employee.role==="admin"&&canAdminEditReturnedCdekOrder(o)))throw new Error("Корзину можно менять на этапе оформления или возврата оператору");
   next.delivery=deliverySchema.parse(p.delivery??o.delivery??"");next.addressParts=addressPartsSchema.optional().parse(p.addressParts??(p.address===undefined||p.address===o.address?o.addressParts:undefined));next.address=z.string().trim().max(500).parse(p.address??o.address??c.address);next.items=isLogistic(employee.role)&&(!canLogisticEditBasket(o)||p.items===undefined)?o.items:itemsSchemaFor(employee?.role==='admin').parse(p.items);validateManualOrderAmount(next.items,o.items);next.comment=o.comment;if(!isLogistic(employee.role)){const added=z.string().trim().max(3000).parse(p.newOrderComment||"");if(added)Object.assign(next,appendOrderComment(o,added,employee,now));else if(p.comment!==undefined&&p.comment!==o.comment&&String(p.comment).trim())Object.assign(next,appendOrderComment(o,z.string().max(3000).parse(p.comment),employee,now));}text=isLogistic(employee.role)?"Логист уточнил данные заказа":"Сохранены данные заказа";
  }else if(p.action==='confirmByHead'){
   if(needsNameExplanation(o.status,'confirm',c.name))next.incompleteNameExplanation={text:nameExplanationSchema.parse(p.incompleteNameReason??''),clientName:c.name,by:employee.id,name:employee.name,at:now};
   next={...confirmByHead(o,c,employee,s.employees,now,p.clientConfirmed===true,p.correctionsConfirmed===true),incompleteNameExplanation:next.incompleteNameExplanation,_mutation:next._mutation};
   if(next.status==='extra'){next.confirmationStartedAt=now;next.confirmationHours=s.settings.orderPolicy!.extraConfirmationHours;next.noAnswerDeadline=confirmationDeadline(next);next.timerCalendar='weekdays-v1';}
   text='Подтверждено руководителем · '+employee.name+(o.status==='rework'?' · замечания логиста исправлены: '+(o.returnReason||o.reason||o.editRequest?.reason||''): '')+' · клиент согласен выкупить заказ';
  }else if(p.action==="transition"){
   if(employee.role==='department_head'&&['confirm','extra'].includes(o.status)&&['check','extra','packing'].includes(p.to))throw Error('Используйте кнопку «Подтвердить заказ» после недозвона логиста');
   if(o.editRequest?.status==='editing')throw Error('После сохранения правок нажмите «Передать логисту»');
   const to=z.enum(["draft","confirm","rework","check","extra","packing","phone","shipping","pickup","redeemed","refused","returned"]).parse(p.to);
   if(reviewRole(employee,o)==='department_head'&&to==='packing'&&p.clientConfirmedByHead!==true)throw Error('Подтвердите, что вы связались с клиентом и он подтвердил заказ');
   const returnKind=to==="rework"?z.enum(["clarification","refusal","delivery"],{error:"Выберите тип возврата: уточнение данных, отказ клиента или смена доставки. Обновите страницу, если выбора нет."}).parse(p.returnKind):undefined;
   const reason=z.string().max(3000).parse(p.reason||"");validateTransition(o,to,c,reason,reviewRole(employee,o),returnKind);
   if(needsNameExplanation(o.status,to,c.name))next.incompleteNameExplanation={text:nameExplanationSchema.parse(p.incompleteNameReason??""),clientName:c.name,by:employee.id,name:employee.name,at:now};
   if((to==='rework'||to==='refused')&&(returnKind==='delivery'||canReturnFromPacking(o,employee.role))){
    if(!canReturnFromPacking(o,employee.role))throw Error('Смена доставки доступна логисту до отправки заказа');
    const row=await d.prepare('SELECT data FROM settings WHERE id=?').bind(`cdek-shipment-${o.id}`).first<{data:string}>();
    if(row&&JSON.parse(row.data).state!=='invalid')throw Error('Сначала проверьте результат отправки СДЭК. Выгруженный заказ или отправление с неизвестным результатом нельзя вернуть для смены доставки');
    if(to==='rework'){
     next.packingReworkDelivery=o.delivery;next.extra=false;delete next.packingWaybillAt;delete next.confirmationStartedAt;delete next.confirmationHours;
    }
   }
   if(to==='shipping'&&o.delivery==='moscow_courier'){
    if(!['admin','logistic','chief_logistic'].includes(employee.role)||o.courier)throw Error('Передача курьеру недоступна');
    const couriers=s.employees.filter(e=>e.role==='courier');
    const courier=p.courierId?couriers.find(e=>e.id===p.courierId):couriers.length===1?couriers[0]:undefined;
    if(!courier)throw Error('Выберите курьера для передачи заказа');
    const account=await d.prepare('SELECT enabled FROM auth_accounts WHERE employee_id=?').bind(courier.id).first<{enabled:number}>();
    if(personalAuth()&&!account?.enabled)throw Error('У курьера должен быть включён вход в CRM');
    if(o.courierRepackRequest&&!o.courierRepackRequest.completedAt)throw Error('Ожидаются правки корзины после пересборки');
    if(!o.items.length)throw Error('В заказе нет товаров');
    if(!validReward(o.courierReward??0))throw Error(feeMessage);
    next.courier={id:courier.id,name:courier.name,assignedAt:now,amount:total(o),phase:"pending",operatorBudgetMs:o.courierRecall?.operatorBudgetMs};
   }
   if(to==="extra"&&o.status!=="rework"){delete next.finalHandoffAt;delete next.reworkDeadline;delete next.returnReason;}if(o.status==="rework"&&["confirm","extra"].includes(to)){if(isRefusalRework(o)&&p.finalHandoffConfirmed!==true)throw Error("Подтвердите завершение работы с отказом клиента");Object.assign(next,reworkHandoff(o,now,s.settings.orderPolicy!));}if(["confirm","extra"].includes(to)&&o.status!=="rework"){next.confirmationStartedAt=now;next.confirmationHours=to==="extra"?s.settings.orderPolicy!.extraConfirmationHours:s.settings.orderPolicy!.confirmationHours;}
   delete next.noAnswerDeadline;Object.assign(next,orderDatesForTransition(o,to,now));next.status=to;if(to==='packing')delete next.packingReworkDelivery;if(o.zvd&&to==="packing"){delete next.zvd;}next.noAnswerDeadline=confirmationDeadline(next);next.timerCalendar="weekdays-v1";if(to==="rework"){next.returnKind=returnKind;next.returnReason=reason;next.reworkHours=s.settings.orderPolicy!.reworkHours;next.reworkDeadline=reworkDeadlineFrom(now,next.reworkHours);}if(to!==o.status)delete next.warehouseReturnedAt;next.reason=reason;next.contact="none";next.due="";if(to==="extra")next.extra=true;
   delete next.extraCallbackAt;
   if(canReviewOrders(employee)&&o.status==='check'&&to==='extra'){
    next.extraCallbackAt=nextExtraConfirmationAt(now);next.contact='callback';next.due=next.extraCallbackAt;
    next.confirmationStartedAt=next.extraCallbackAt;next.noAnswerDeadline=confirmationDeadline(next);
   }
   if(to==='shipping'&&o.delivery==='moscow_courier'){next.status='packing';delete next.shippedAt;delete next.finalHandoffAt;delete next.reworkDeadline;}
   if(courierRecalledAtWarehouse(o)){
    if(to==='rework'){
     const budget=o.courierRecall!.operatorBudgetMs===undefined?(s.settings.orderPolicy!.reworkHours===null?null:s.settings.orderPolicy!.reworkHours!*3600000):o.courierRecall!.operatorBudgetMs;
     next.timerCalendar="weekdays-v1";next.courierRecall={...o.courierRecall!,operatorBudgetMs:budget,operatorStartedAt:now};
     next.reworkHours=budget===null?null:budget/3600000;
     next.reworkDeadline=budget===null?undefined:internalDeadline(now,budget/3600000);
     delete next.packingWaybillAt;delete next.finalHandoffAt;delete next.contactAuthor;next.extra=false;
    }else if(o.status==='rework'&&to==='packing'){
     if(o.courierRepackRequest&&!o.courierRepackRequest.completedAt)throw Error('Сначала сохраните исправленную корзину для пересборки');
     pauseCourierOperatorBudget(next,now);delete next.packingWaybillAt;delete next.returnReason;delete next.contactAuthor;next.round++;
    }
   }
   if(to==='refused')cancelCourierWork(next,now);
   if(next.confirmationRequest&&!next.confirmationRequest.handledAt)next.confirmationRequest={...next.confirmationRequest,handledAt:now};
   if(p.confirmationAt){
    if(o.status!=="draft"||to!=="confirm"||!["operator","department_head","admin"].includes(employee.role))throw Error("Время первого подтверждения задаётся при первой передаче оператором логисту");
    const at=z.string().datetime().parse(p.confirmationAt);
    if(moscowDate(new Date(at))!==moscowDate(new Date(now)))throw Error("Подтверждение ко времени можно назначить только на сегодня по Москве");
    if(Date.parse(at)<=Date.parse(now))throw Error("Выберите будущее время подтверждения");
    if(next.noAnswerDeadline&&Date.parse(at)>Date.parse(next.noAnswerDeadline))throw Error("Подтверждение нельзя назначить позже срока автоотмены: "+new Date(next.noAnswerDeadline).toLocaleString("ru-RU",{timeZone:"Europe/Moscow"})+" МСК");
    next.confirmationRequest={at,by:employee.id};
   }
   if(isLogistic(employee?.role))next.logistic=employee.id;
   const labels=await import("@/lib/crm");text=`${o.zvd?"ЗВД снят · ":""}${labels.statuses[o.status]} → ${labels.statuses[to]}${returnKind?" · "+(returnKind==="refusal"?"Отработать отказ клиента":returnKind==="delivery"?"Согласовать смену доставки с клиентом":"Уточнить данные / связаться с клиентом"):""}${reason?" · "+reason:""}`;
   if(courierRecalledAtWarehouse(o)&&['rework','packing'].includes(to))text+=' · После пересборки · посылка на складе';
   if(to==='shipping'&&o.delivery==='moscow_courier')text=courierHandoffTitle;
   if(next.incompleteNameExplanation?.at===now)text+=' · ФИО неполное («'+c.name+'»): '+next.incompleteNameExplanation.text;
   if(next.extraCallbackAt)text+=' · Повторное подтверждение: '+new Date(next.extraCallbackAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК · срок начинается с назначенного времени';
   if(p.confirmationAt)text+=" · Просил подтверждения ко времени: "+new Date(next.confirmationRequest!.at).toLocaleString("ru-RU",{timeZone:"Europe/Moscow"})+" МСК · по просьбе клиента";
  }else if(p.action==="contact"){
   delete next.extraCallbackAt;
   if(courierRecalledAtWarehouse(o)&&o.status==='rework'&&!['admin','operator','department_head'].includes(employee.role))throw Error('Заказ после пересборки находится в работе у оператора');
   if(o.courier){
    const phase=courierPhase(o);
    if(!(employee.role==='courier'&&o.courier.id===employee.id&&phase==='confirmation'||(['admin','operator'].includes(employee.role)||isDepartmentOrder(employee,o,s.employees)&&departmentWorkStage(o))&&o.status==='rework'))throw Error('Звонок доступен только сотруднику, у которого заказ сейчас в работе');
   }else if(!["draft","confirm","rework","extra","pickup"].includes(o.status))throw new Error("Звонок недоступен на этом этапе");
   if(next.confirmationRequest&&!next.confirmationRequest.handledAt)next.confirmationRequest={...next.confirmationRequest,handledAt:now};
   next.contact=z.enum(["missed","callback"]).parse(p.contact);next.reason=z.string().trim().min(1,"Укажите причину").max(1000).parse(p.reason);
   next.contactAuthor={id:employee.id,name:employee.name,role:employee.role,at:now};
   if(employee.role==='courier'&&next.contact==='missed'&&p.due&&moscowDate(new Date(z.string().datetime().parse(p.due)))!==moscowDate())throw Error('Повторный звонок после недозвона назначается только на сегодня по Москве');
   next.noAnswerDeadline=courierDeadline(o)||confirmationDeadline(o);
   if(p.due){const due=z.string().datetime().parse(p.due);validateReworkCall(o,due);const deadline=draftDeadline(o);if(deadline&&Date.parse(due)>Date.parse(deadline))throw Error("Звонок нельзя назначить позже срока оформления: "+new Date(deadline).toLocaleString("ru-RU",{timeZone:"Europe/Moscow"})+" МСК");if(next.noAnswerDeadline&&Date.parse(due)>Date.parse(next.noAnswerDeadline))throw Error("Звонок нельзя назначить позже срока подтверждения");if(Date.parse(due)<=Date.now())throw new Error("Выберите будущее время звонка");next.due=due;}else{if(employee.role==='courier')throw Error('Укажите время следующего звонка');if(next.contact==="callback")throw new Error("Для перезвона нужно время звонка");next.due="";}
   if(isLogistic(employee?.role))next.logistic=employee.id;
   text=`${next.contact==="missed"?"Недозвон":"Перезвон"}${employee.role==="department_head"?" руководителем · "+employee.name:""}: ${next.reason}${next.due?" · "+new Date(next.due).toLocaleString("ru-RU",{timeZone:"Europe/Moscow"})+" МСК":""}`;
   if(employee.role==='courier')message=`Заказ ${o.id} · ${next.contact==='missed'?'Недозвон':'Перезвон'} сохранён`;
  }else{text="Комментарий: "+z.string().trim().min(1).max(3000).parse(p.text);}
  const formFields=await applyFormFields(o,next);text+=formFields.text;
  if(["transition","contact"].includes(p.action))delete next.clientWaiting;
  const confirmed=p.action==='transition'&&(o.status==='confirm'&&['check','extra','packing'].includes(next.status)||o.status==='extra'&&next.status==='packing'||o.status==='rework'&&['confirm','extra','packing'].includes(next.status))||p.action==='courierWorkflow'&&(p.operation==='confirm'||p.operation==='resolveDoor'&&p.result==='deliver');
  if(confirmed){next.confirmationAuthor={id:employee.id,name:employee.name,role:employee.role,at:now};if(employee.role==='department_head')text='Подтверждено руководителем · '+employee.name+' · '+text.replace(/^Подтверждено руководителем · /,'');}
  if(next.status==='refused'&&o.status!=='refused'){next.cancellationAuthor={id:employee.id,name:employee.name,role:employee.role,at:now};if(employee.role==='department_head')text='Отменено руководителем · '+employee.name+' · '+text;}
  if(next.delivery!=='moscow_courier'){delete next.moscowCardExpected;delete next.courierReward;}
  if(deliveryChangedAfterHandoff(o,next.delivery)){
   next.deliveryChange={from:o.delivery!,to:next.delivery!,at:now,by:employee.id,name:employee.name};
   text+=` · Способ доставки изменён: ${deliveryLabels[o.delivery!]} → ${deliveryLabels[next.delivery!]}`;
  }
  if(o.status==='extra'&&o.delivery!=='moscow_courier'&&next.delivery==='moscow_courier'&&['admin','logistic','chief_logistic'].includes(employee.role)){
   next.status='packing';next.extra=false;next.contact='none';next.due='';next.reason='';
   delete next.confirmationStartedAt;delete next.confirmationHours;delete next.noAnswerDeadline;delete next.finalHandoffAt;delete next.reworkDeadline;delete next.returnReason;delete next.packingWaybillAt;
   if(next.confirmationRequest&&!next.confirmationRequest.handledAt)next.confirmationRequest={...next.confirmationRequest,handledAt:now};
   text+=' · Курьер Москва → Новый · заказ направлен на сборку, следующее подтверждение выполнит курьер';
  }
  if(cdekReviewOnDeliveryChange(o,next.delivery)){
   if(p.adminReviewConfirmed!==true)throw Error("Для доставки СДЭК нужна проверка администратора. Подтвердите смену доставки и передачу заказа на проверку.");
   next.status="check";next.extra=false;next.contact="none";next.due="";next.reason="";
   delete next.adminReviewedAt;delete next.confirmationStartedAt;delete next.confirmationHours;delete next.noAnswerDeadline;delete next.finalHandoffAt;delete next.reworkDeadline;delete next.returnReason;
   if(next.confirmationRequest&&!next.confirmationRequest.handledAt)next.confirmationRequest={...next.confirmationRequest,handledAt:now};
   if(isLogistic(employee.role))next.logistic=employee.id;
   text+=" · Доставка изменена на СДЭК. Заказ передан администратору на проверку";
  }
  if(p.action==='updateOrder'&&canEditRecalledCourierOrder(o,employee,s.employees)&&next.delivery!==o.delivery)throw Error('При пересборке заказа курьера способ доставки не меняется');
  if(p.action==='updateOrder'&&canEditRecalledCourierOrder(o,employee,s.employees)&&o.courierRepackRequest&&!o.courierRepackRequest.completedAt){
   next.courierRepackRequest={...o.courierRepackRequest,completedAt:now};text+=' · правки для пересборки сохранены';
  }
  if(p.action==="updateOrder"){
   const addressWarnings=orderAddressWarnings(next.address||'',next.addressParts);
   if(addressWarnings.length&&p.addressConfirmed!==true)throw Error('В адресе возможна ошибка: '+addressWarnings.map(w=>w.message).join(' ')+' Проверьте адрес и подтвердите сохранение заказа вручную.');
   if(addressWarnings.length)text+=' · адрес проверен вручную, сохранение подтверждено несмотря на предупреждение: '+addressWarnings.map(w=>w.message).join(' ');
  }
  if(o.courier&&p.action==='updateOrder'&&canEditCourierOrder(o,employee,s.employees)){
   if(next.delivery!==o.delivery)throw Error('После передачи курьеру нельзя менять способ доставки. Сначала отзовите посылку.');
   const contents=(items:Order['items'])=>JSON.stringify(items.map(({name,quantity})=>({name,quantity})));
   if(contents(next.items)!==contents(o.items))throw Error('Для изменения товара или количества сначала отзовите посылку на пересборку.');
   next.courier={...o.courier,amount:total(next)};
   text+=' · сумма под отчётом курьера обновлена: '+next.courier.amount+' ₽';
  }
  if(o.courier&&!(p.action==='updateOrder'&&canEditCourierOrder(o,employee,s.employees))&&['updateOrder','updateDelivery','saveManualDeliveryCost','selectCdekTariff','markPackingWaybill','updateWaybillComment'].includes(p.action))throw Error('Заказ уже передан курьеру. Данные отправления зафиксированы');
  if(p.action!=="selectCdekTariff"&&next.cdekTariff&&(next.delivery!==o.delivery||next.address!==o.address||JSON.stringify(next.addressParts)!==JSON.stringify(o.addressParts)||JSON.stringify(next.items)!==JSON.stringify(o.items)))delete next.cdekTariff;
  if(next.delivery!==o.delivery||next.address!==o.address||JSON.stringify(next.addressParts)!==JSON.stringify(o.addressParts)||JSON.stringify(next.items)!==JSON.stringify(o.items)){delete next.manualDeliveryCost;delete next.packingWaybillAt;}
  if(next.delivery!=='russian_post')delete next.postalReason;
  else if(['updateOrder','updateDelivery'].includes(p.action)&&requiresPostalReason(employee.role)&&(next.delivery!==o.delivery||p.postalReason!==undefined))next.postalReason=readPostalReason(p.postalReason);
  const deliveryChanged=next.delivery!==o.delivery||next.address!==o.address||JSON.stringify(next.addressParts)!==JSON.stringify(o.addressParts);
  if(deliveryChanged&&(o.cdekTariff||o.manualDeliveryCost!==undefined||o.packingWaybillAt)){
   next.deliveryReset={at:now,calculation:!next.cdekTariff&&next.manualDeliveryCost===undefined&&(!!o.cdekTariff||o.manualDeliveryCost!==undefined||!!o.deliveryReset?.calculation),waybill:!!o.packingWaybillAt||!!o.deliveryReset?.waybill};
   text+=" · прежний расчёт доставки или накладная на сборку сброшены: требуется обновление";
  }else if(o.deliveryReset){
   next.deliveryReset={...o.deliveryReset};
   if(["selectCdekTariff","saveManualDeliveryCost"].includes(p.action))next.deliveryReset.calculation=false;
   if(p.action==="markPackingWaybill")next.deliveryReset.waybill=false;
  }
  if(next.deliveryReset&&!next.deliveryReset.calculation&&!next.deliveryReset.waybill)delete next.deliveryReset;
  if(p.action==='updateOrder'&&p.pickupPoint!==undefined){
   if(!canSelectOrderPickupPoint(next,employee,s.employees))throw Error("Выбор ПВЗ недоступен");
   const choice=z.object({code:z.string().trim().min(1).max(50),selectionId:z.string().uuid()}).parse(p.pickupPoint);
   const cache=await d.prepare("SELECT data FROM settings WHERE id=?").bind("cdek-pickup-options-"+o.id).first<{data:string}>();
   next.cdekPickupPoint={...selectedCachedPickupPoint(next,cache?JSON.parse(cache.data):null,choice.code,choice.selectionId,Date.now()),by:employee.id,selectedAt:now};delete next.cdekTariff;
   text+=" · выбран ПВЗ получателя: "+next.cdekPickupPoint.address+" · "+choice.code;
  }
  if(p.action==='updateOrder'&&p.operatorFollowup===true){
   const message=z.string().trim().max(3000).parse(p.logisticMessage||'');
   next={...next,...operatorFollowup(employee,o,next,message,now,s.employees)};
   text+=' · Клиент ждёт звонка'+(next.clientWaiting!.changes?.length?' · Есть изменения: '+next.clientWaiting!.changes.join(' | '):'')+(message?' · Сообщение логисту: '+message:'');
  }
  const reviewRequired=needsHandoffReview(employee.role,o.status,next.status,p.action);
  if(reviewRequired){
   if(p.amountConfirmed!==true)throw Error('Проверьте корзину и подтвердите сумму заказа');
   if(p.reviewedRecipient!==c.name)throw Error('ФИО получателя изменилось. Проверьте заказ ещё раз');
   if(hasIncompleteName(c.name)&&p.incompleteNameConfirmed!==true)throw Error('Подтвердите передачу с неполным ФИО');
  }
  if(p.action==='confirmByHead'||o.status==='confirm'&&['check','extra'].includes(next.status)||next.status==='packing'&&['confirm','extra','rework'].includes(o.status)||p.action==='courierWorkflow'&&p.operation==='confirm'&&employee.role!=='courier')next.deliveryConfirmationAuthor={id:employee.id,name:employee.name,role:employee.role,at:now};
  if(next.status==='packing'&&['confirm','check','extra','rework'].includes(o.status))next.deliveryPackingAt=now;
  text+=applyFormCost(next);
  const proposedAddress=p.action==="updateOrder"||p.action==="transition"&&["confirm","extra"].includes(next.status)?clientAddressFromOrder(next):null;
  const changedAddress=proposedAddress&&(c.address!==proposedAddress.address||JSON.stringify(c.addressParts??null)!==JSON.stringify(proposedAddress.addressParts)||c.city!==proposedAddress.city||c.addressReview)?proposedAddress:null;
  const addressPatch=changedAddress||formFields.name!==undefined?{...(changedAddress||{}),...(formFields.name!==undefined?{name:formFields.name,updatedAt:now}:{})}:null;
  if(changedAddress)text+=" · адрес клиента обновлён из заказа";
  if(p.action==='transition')next.editRequest=handoffEditRequest(o,next.status,now);
  if(p.action==='updateOrder'&&(o.editRequest?.status==='editing'||o.status==='rework'&&o.editRequest?.status==='pending'))next.editRequest={...o.editRequest,savedAt:now};
  const closesIncoming=!!p.incomingId&&(['incomingBuyoutInfo','requestShipmentReturn','requestShipmentChange','requestOrderEdit','requestOrderCancellation','contact','transition','confirmByHead'].includes(p.action)||p.action==='courierWorkflow'&&['confirm','resolveDoor'].includes(p.operation));
  if(closesIncoming){if(!employee)throw Error('Требуется сотрудник');await incomingForAction(d,z.string().max(100).parse(p.incomingId),employee,s.employees,c.id);text+=' · входящее обращение обработано';}
  if(postalBuyoutPending(o)&&["redeemed","returned"].includes(next.status))Object.assign(next,resolvePostalBuyout(o,employee,now,next.status==="redeemed"?"paid":"returned"));
  const e=ev(c.id,o.id,text);
  const requestNotices=[...await orderRequestNotices(d,o,next,e),...(p.action==='incomingBuyoutInfo'?await incomingBuyoutNotices(d,o,e,!!incomingBuyout?.storageExtension):[])];
  const lifecycleNotices=[...await cancelledOrderNotices(d,o,next,e),...(p.action==='markBlacklist'?await releasedClientNotices(d,c,{...c,owner:''},e,s.orders,'Клиент внесён в ЧС: '+next.blacklistReason):[])];
  const paidNotices=await paidOrderNoticeStatements(d,o,next,next._mutation,now);
  const courierNotices=await courierReminderStatements(d,o,next,e,next._mutation,s.employees);
  const result=await d.batch([d.prepare("UPDATE orders SET data=?,version=version+1 WHERE id=? AND version=? AND NOT EXISTS(SELECT 1 FROM settings WHERE id='cdek-shipment-' || orders.id AND json_extract(data,'$.state')='deleting')"+(reviewRequired?" AND EXISTS(SELECT 1 FROM clients WHERE id=? AND json_extract(data,'$.name')=?)":"")+(formFields.name!==undefined?" AND EXISTS(SELECT 1 FROM clients WHERE id=? AND version=?) AND NOT EXISTS(SELECT 1 FROM settings WHERE id='cdek-shipment-' || orders.id AND json_extract(data,'$.state') IN ('sending','pending','ready','unknown','deleting'))":"")+(incomingBuyout?" AND COALESCE((SELECT version FROM redemption_entries WHERE order_id=orders.id),0)=?":"")+((formShipmentProtected||p.action==='resolveOrderEdit'&&p.decision==='edit'||p.action==='markBlacklist'||p.action==='resolveOrderCancellation'&&p.decision==='cancel'||["confirmByHead","updateOrder","updateDelivery","selectCdekTariff","saveManualDeliveryCost"].includes(p.action)||isLogistic(employee?.role)&&p.action==="updateWaybillComment")?" AND NOT EXISTS(SELECT 1 FROM settings WHERE id='cdek-shipment-' || orders.id AND json_extract(data,'$.state')<>'invalid')":"")+(p.action==='markBlacklist'?" AND EXISTS(SELECT 1 FROM clients WHERE id=? AND version=?)":"")+(cancellationIncoming?" AND EXISTS(SELECT 1 FROM incoming_calls WHERE id=? AND closed_at IS NULL AND client_id=? AND assignee_id IS ? AND department_id=? AND shared_queue=?)":"")).bind(json(next),o.id,p.version,...(reviewRequired?[c.id,c.name]:[]),...(formFields.name!==undefined?[c.id,formFields.clientVersion]:[]),...(incomingBuyout?[incomingBuyout.version]:[]),...(p.action==='markBlacklist'?[c.id,c.version]:[]),...(cancellationIncoming?[cancellationIncoming.id,c.id,cancellationIncoming.assignee_id,cancellationIncoming.department_id,cancellationIncoming.shared_queue||0]:[])),d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(e.id,c.id,o.id,e.at,json({...e,text:withOrderChanges(e.text,o,next,s.employees)}),o.id,next._mutation),...(addressPatch?[d.prepare("UPDATE clients SET data=json_patch(data,json(?)),version=version+1 WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(json(addressPatch),c.id,o.id,next._mutation)]:[]),...(p.action==='markBlacklist'?[d.prepare("UPDATE clients SET data=json_patch(data,json(?)),version=version+1 WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?)").bind(json({owner:'',assignedUntil:'',sheet:'ЧС',blacklistReason:next.blacklistReason,releasedAt:now,releasedFromOwner:c.owner||c.releasedFromOwner||null,trialUntil:null,trialReturnSheet:null,assignmentStartedAt:null,importRetentionUntil:null,retentionExtensionUntil:null}),c.id,o.id,next._mutation)]:[]),...(incomingBuyout?[d.prepare("INSERT INTO redemption_history(order_id,at,data) SELECT order_id,?,data FROM redemption_entries r WHERE order_id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?) AND NOT EXISTS(SELECT 1 FROM redemption_history h WHERE h.order_id=r.order_id AND h.data=r.data)").bind(now,o.id,o.id,next._mutation),d.prepare("INSERT INTO redemption_entries(order_id,entered_at,data) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND json_extract(data,'$._mutation')=?) ON CONFLICT(order_id) DO UPDATE SET data=excluded.data,version=redemption_entries.version+1").bind(o.id,now,json(incomingBuyout.data),o.id,next._mutation)]:[]),...requestNotices,...cashReceipt,...stockReturn,...courierNotices,...paidNotices,...lifecycleNotices,...(closesIncoming?[incomingCloseStatement(d,p.incomingId,employee!.id,now,text,o.id,next._mutation)]:[])]);
  if(!result[0].meta.changes)throw new Error("Заказ уже изменён. Обновите страницу и повторите");
  scheduleWinterSale(afterResponse,o,next,now);
 }else if(p.action==="deleteEmployee"){
  if(s.orders.some(o=>o.courier?.id===p.id&&courierOutstanding(o)))throw Error('Сначала примите у курьера все деньги и возвраты');
  const plan=removalPlan(s,employee&&teamManager(employee),p.id,p.version,p.mode,p.targetId);
  const archive=plan.employee.role==='operator';
  await initCash();
  const cash=await d.prepare("SELECT COALESCE((SELECT balance FROM cash_balances WHERE employee=?),0) AS balance,EXISTS(SELECT 1 FROM cash_operations WHERE (sender=? OR recipient=?) AND kind='transfer' AND accepted_at IS NULL) AS pending").bind(p.id,p.id,p.id).first<{balance:number;pending:number}>();
  if(!archive&&cash&&(cash.balance!==0||cash.pending))throw Error('Перед удалением сотрудника обнулите кассу и завершите ожидающие переводы');
  if(!archive&&!(await d.prepare('SELECT '+settledPayrollGuard+' AS settled').bind(p.id,p.id).first<{settled:number}>())?.settled)throw Error('Сотрудник участвует в невыплаченной ведомости. Сначала завершите расчёт; доступ к CRM можно отключить без удаления');

  if(personalAuth())await ensureAuth();
  const key="deleted-employee-"+plan.employee.id,mutation=crypto.randomUUID();
  // Guard the whole batch against changes since the snapshot, including newly assigned records.
  const snapshot=(rows:{id:string;version:number}[])=>json([...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(x=>[x.id,x.version]));
  const guard="EXISTS(SELECT 1 FROM settings WHERE id=? AND json_extract(data,'$.mutation')=?)";
  const args=[key,mutation];
  const summary=`${archive?'Уволен':'Удалён'} сотрудник ${plan.employee.name} (${plan.employee.login}). `+(plan.target?`Клиенты и заказы в работе переданы ${plan.target.name} (${plan.target.login})`:archive?'Клиенты без действующих заказов освобождены; остальные будут освобождены после оплаты, отмены или возврата':'Клиенты освобождены, заказы сохранены без оператора')+(archive?'. Заказы для премии оператора и руководителя сохранены':'');
  const statements=[d.prepare("INSERT INTO settings(id,data) SELECT ?,? WHERE (SELECT json_group_array(json_array(id,version)) FROM (SELECT id,version FROM employees ORDER BY id))=? AND (SELECT json_group_array(json_array(id,version)) FROM (SELECT id,version FROM clients ORDER BY id))=? AND (SELECT json_group_array(json_array(id,version)) FROM (SELECT id,version FROM orders ORDER BY id))=? AND "+(archive?"1=1":clearCashGuard+" AND "+settledPayrollGuard)).bind(key,json({employee:plan.employee,at:now,actorId:employee!.id,mode:p.mode,targetId:plan.target?.id,mutation}),snapshot(s.employees),snapshot(s.clients),snapshot(s.orders),...(archive?[]:[p.id,p.id,p.id,p.id,p.id]))];
  for(const c of plan.clients)statements.push(d.prepare(`UPDATE clients SET data=?,version=version+1 WHERE id=? AND ${guard}`).bind(json(c),c.id,...args));
  for(const o of plan.orders)statements.push(d.prepare(`UPDATE orders SET data=?,version=version+1 WHERE id=? AND ${guard}`).bind(json(o),o.id,...args));
  const history=[ev('','',summary),...plan.clients.map(c=>ev(c.id,'',summary)),...plan.orders.map(o=>ev(o.clientId,o.id,withOrderChanges(summary,s.orders.find(previous=>previous.id===o.id)!,o,s.employees)))];
  for(const e of history)statements.push(d.prepare(`INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE ${guard}`).bind(e.id,e.clientId,e.orderId,e.at,json(e),...args));
  if(personalAuth()){
   statements.push(d.prepare(`DELETE FROM auth_sessions WHERE employee_id=? AND ${guard}`).bind(p.id,...args));
   statements.push(d.prepare(`${archive?"UPDATE auth_accounts SET enabled=0":"DELETE FROM auth_accounts"} WHERE employee_id=? AND ${guard}`).bind(p.id,...args));
  }
  statements.push(archive?d.prepare(`UPDATE employees SET data=?,version=version+1 WHERE id=? AND ${guard}`).bind(json({...plan.employee,dismissedAt:now,dismissedBy:employee!.id,accessEnabled:false}),p.id,...args):d.prepare(`DELETE FROM employees WHERE id=? AND ${guard}`).bind(p.id,...args));
  const result=await d.batch(statements);
  if(!result[0].meta.changes)throw Error('Данные изменились. Обновите страницу и повторите удаление');
  message=summary;
 }else if(p.action==="headVacation"){
  const head=s.employees.find(x=>x.id===p.id);
  if(!employee||!head?.department||head.role!=='department_head')throw Error('Выберите руководителя отдела');
  let vacation=head.vacation;
  if(p.operation==='toggle'){
   if(!vacation||!coversHead(employee,head)||typeof p.enabled!=='boolean')throw Error('Замещение недоступно');
   vacation={...vacation,enabled:p.enabled};
  }else{
   if(employee.role!=='admin'&&employee.id!==head.id)throw Error('Можно оформить только свой отпуск');
   if(p.operation==='end')vacation=undefined;
   else if(p.operation==='schedule'){
    const substitute=s.employees.find(x=>x.id===p.substitute);
    if(!substitute?.department||substitute.role!=='department_head'||substitute.department===head.department)throw Error('Выберите руководителя другого отдела');
    const from=z.iso.date().parse(p.from),until=z.iso.date().parse(p.until);
    if(from>until)throw Error('Окончание отпуска раньше начала');
    vacation={substitute:substitute.id,department:head.department,substituteDepartment:substitute.department,from,until,enabled:false};
   }else throw Error('Неизвестное действие');
  }
  const result=await d.prepare("UPDATE employees SET data=json_set(data,'$.vacation',json(?)),version=version+1 WHERE id=? AND version=?").bind(json(vacation??null),head.id,p.version).run();
  if(!result.meta.changes)throw Error('Замещение уже изменилось. Обновите карточку');
 }else if(p.action==="saveEmployee"){
  const existing=s.employees.find(e=>e.id===p.id);
  const restoring=p.restore===true;
  if(restoring){
   if(employee?.role!=='admin'||user.employee&&user.employee.role!=='admin')throw Error('Восстановление доступно только администратору');
   if(!existing?.dismissedAt||existing.role!=='operator'||p.employee.role!=='operator')throw Error('Выберите уволенного оператора');
   if(personalAuth()&&(!p.employee.password||p.employee.accessEnabled!==true))throw Error('Для восстановления задайте новый пароль и разрешите вход');
  }else if(existing?.dismissedAt)throw Error('Оператор уволен. Сначала восстановите карточку');
  const manager=employee&&teamManager(employee);
  const data=employeeForManager(manager,{...p.employee,sz:p.employee.sz??existing?.sz??false},existing);
  if(data.department&&!Object.hasOwn(builtinDepartments,data.department)&&!Object.hasOwn(await departmentDirectory(d),data.department))throw Error('Выберите существующий отдел');
  if(existing?.role==='courier'&&data.role!=='courier'&&s.orders.some(o=>o.courier?.id===existing.id&&courierOutstanding(o)))throw Error('Сначала примите у курьера все деньги и возвраты');
  data.login=data.login.trim();
  checkEmployeeIdentity(s.employees,data,existing,employee?.role==='admin');
  // Compare the entire staff revision inside the write to serialize cross-department duplicate checks.
  const staffRevision=json([...s.employees].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(e=>[e.id,e.version]));
  const unchanged="(SELECT json_group_array(json_array(id,version)) FROM (SELECT id,version FROM employees ORDER BY id))=?";
  if(p.id&&(!existing||existing.version!==p.version))throw Error("Карточка сотрудника уже изменена");
  const eid=p.id||id("E-");
  const enabled=p.employee.accessEnabled!==false;
  if(user.employee&&eid===user.employee.id&&(data.role!==user.employee.role||!enabled))throw Error("Нельзя отключить собственный вход или изменить собственную роль");
  let passwordHash:string|undefined;
  if(personalAuth()){
   await ensureAuth();
   const account=await d.prepare('SELECT enabled FROM auth_accounts WHERE employee_id=?').bind(eid).first();
   if(p.employee.password)passwordHash=await hashPassword(p.employee.password);
   if(enabled&&!account&&!passwordHash)throw Error("Задайте пароль для включения входа сотрудника");
  }
  const cmcallsAccess=prepareCMCallsAccess(employee,data.role,existing,p.employee.cmcallsAccess);
  if(p.employee.crmcallsLink!==undefined&&(!existing||!(manager?.role==='admin'||manager?.role==='department_head')))throw Error('Связь CRMCalls недоступна');
  const crmcallsLink=await prepareCRMCallsEmployeeSave(d,p.employee.crmcallsLink,eid,data.role,enabled);
  const oktell=prepareOktellLink(employee,data,existing,p.employee.oktellRequested);
  const newOperator=!p.id&&data.role==='operator';
  const storedLedger=newOperator||p.employee.leaderRates!==undefined?await d.prepare("SELECT data FROM settings WHERE id='premium-ledger'").first<{data:string}>():null;
  const payroll:PremiumLedger|null=storedLedger?JSON.parse(storedLedger.data):null;
  const joined=newOperator?addNewPayrollOperator(payroll,{...data,id:eid,version:1}):null;
  const rateEdit=p.employee.leaderRates!==undefined?editLeaderRates(employee,existing,s.employees,p.employee.leaderRates,payroll):null;
  if(rateEdit&&data.role!=='department_head')throw Error('Проценты доступны только руководителю');
  const saved=json({...data,_mutation:crypto.randomUUID(),cmcallsAccess,...(existing?.vacation&&data.role==="department_head"&&existing.department===data.department?{vacation:existing.vacation}:{}),...(existing?.cashDisabled?{cashDisabled:true}:{}),...(existing?.canCreateRedemptionStaff&&data.role==='redemption'?{canCreateRedemptionStaff:true}:{}),...(data.role==='department_head'&&existing?.leaderPremium?{leaderPremium:rateEdit?.terms??existing.leaderPremium}:{}),...(oktell?{oktell}:{}),id:eid,...(!p.id?{version:1}:{})});
  // Serialize enrolment with the first freeze and with this department's signature.
  const checkLedger=newOperator||rateEdit?.changed;
  const ledgerGuard=checkLedger?(storedLedger?" AND EXISTS(SELECT 1 FROM settings WHERE id='premium-ledger' AND data=?)":" AND NOT EXISTS(SELECT 1 FROM settings WHERE id='premium-ledger')"):'';
  const ledgerArgs=checkLedger&&storedLedger?[storedLedger.data]:[];
  const crmcallsGuard=crmcallsLink?" AND EXISTS(SELECT 1 FROM settings WHERE id='crmcalls-incoming-config' AND data=?)":'';
  const statements=[p.id?d.prepare("UPDATE employees SET data=?,version=version+1 WHERE id=? AND version=? AND "+unchanged+ledgerGuard+crmcallsGuard).bind(saved,eid,p.version,staffRevision,...ledgerArgs,...(crmcallsLink?[crmcallsLink.before]:[])):d.prepare("INSERT INTO employees(id,data) SELECT ?,? WHERE "+unchanged+ledgerGuard).bind(eid,saved,staffRevision,...ledgerArgs)];
  const guard="EXISTS(SELECT 1 FROM employees WHERE id=? AND data=? AND version=?)";
  const args=[eid,saved,p.id?p.version+1:1];
  if(restoring){
   // Keep the previous dismissal receipt and free its key for a future dismissal.
   const receipt='deleted-employee-'+eid;
   const history='employee-restoration-'+eid+'-'+crypto.randomUUID();
   statements.push(d.prepare(`INSERT INTO settings(id,data) SELECT ?,json_object('at',?,'actorId',?,'employeeId',?,'dismissedAt',?,'dismissedBy',?,'dismissal',json((SELECT data FROM settings WHERE id=?))) WHERE ${guard}`).bind(history,now,employee!.id,eid,existing!.dismissedAt,existing!.dismissedBy??null,receipt,...args));
   statements.push(d.prepare(`DELETE FROM settings WHERE id=? AND ${guard}`).bind(receipt,...args));
  }
  if(crmcallsLink){
   statements.push(d.prepare(`UPDATE settings SET data=? WHERE id='crmcalls-incoming-config' AND data=? AND ${guard}`).bind(crmcallsLink.after,crmcallsLink.before,...args));
   if(crmcallsLink.userId)statements.push(d.prepare(`UPDATE crmcalls_incoming SET state='pending',reason='' WHERE state='review' AND reason='Сопоставьте оператора CRMCalls с действующим оператором CRM' AND json_extract(data,'$.user.id')=? AND ${guard}`).bind(crmcallsLink.userId,...args));
  }
  const nextLedger=joined??(rateEdit?.changed?rateEdit.ledger:null);
  if(nextLedger&&storedLedger)statements.push(d.prepare(`UPDATE settings SET data=? WHERE id='premium-ledger' AND data=? AND ${guard}`).bind(json(nextLedger),storedLedger.data,...args));
  if(personalAuth()){
   if(passwordHash)statements.push(d.prepare(`INSERT INTO auth_accounts(employee_id,password_hash,enabled) SELECT ?,?,? WHERE ${guard} ON CONFLICT(employee_id) DO UPDATE SET password_hash=excluded.password_hash,enabled=excluded.enabled`).bind(eid,passwordHash,enabled?1:0,...args));
   else statements.push(d.prepare(`UPDATE auth_accounts SET enabled=? WHERE employee_id=? AND ${guard}`).bind(enabled?1:0,eid,...args));
   if(passwordHash||!enabled||existing&&(existing.login!==data.login||existing.role!==data.role||existing.department!==data.department))statements.push(d.prepare(`DELETE FROM auth_sessions WHERE employee_id=? AND ${guard}`).bind(eid,...args));
  }
  const changes=existing&&['department_head','operator'].includes(data.role)?[
   ...financeDiff('Ставка',financePercent(existing.bonus),financePercent(data.bonus)),
   ...financeDiff('Способ выплаты',existing.sz?'СЗ':'Н',data.sz?'СЗ':'Н'),
   ...(rateEdit?.changed?rateDiff(existing.leaderPremium,rateEdit.terms):[])
  ]:[];
  const results=await financeBatch(d,statements,employee!,joined?[{
   area:'premium',action:'Новый оператор добавлен в расчёт',target:financePerson(data),department:data.department,period:joined.activePeriod,
   changes:[{label:'Участие в расчёте',before:'Не включён',after:'Включён'},{label:'Ставка',after:financePercent(data.bonus)}]
  }]:changes.length?[{
   area:'premium',action:'Условия в карточке сотрудника',target:financePerson(data),department:data.department,changes
  }]:[]);if(!results[0].meta.changes)throw Error(newOperator?"Состав сотрудников или ведомость изменились. Обновите данные и повторите добавление.":"Карточка сотрудника уже изменена");
  message=restoring?"Сотрудник восстановлен":"Сотрудник сохранён";
 }else if(p.action==="setCMCallsMenuVisibility"){
  if(employee?.role!=="admin")throw Error("Настройка доступна администратору");
  const visible=z.boolean().parse(p.visible);
  await d.prepare(`INSERT INTO settings(id,data) VALUES('main',json_object('retentionDays',30,'cmcallsMenuVisible',json(?)))
   ON CONFLICT(id) DO UPDATE SET data=json_set(settings.data,'$.cmcallsMenuVisible',json(?))`).bind(json(visible),json(visible)).run();
 }else if(p.action==="settings"){
  const retentionDays=z.number().int().min(1).max(365).parse(p.retentionDays);await d.prepare("UPDATE settings SET data=json_set(data,'$.retentionDays',?) WHERE id='main'").bind(retentionDays).run();message="Срок применяется к новым закреплениям и заказам";
 }else if(p.action==="releaseExpired"){
  message="Правило К проверено автоматически";
 }else if(p.action==="normalizeImportedAddresses"){
  if(employee?.role!=="admin")throw new Error("Обработку запускает администратор");
  const saved=await d.prepare("SELECT data FROM settings WHERE id='dadata'").first<{data:string}>();const keys=saved?JSON.parse(saved.data):{};
  const candidates=s.clients.filter(c=>/\.xlsx · /i.test(c.source)&&(!c.addressProcessed||c.addressProcessingError)&&!Object.values(c.addressParts||{}).some(Boolean));
  let processed=0,review=0,failed=0;
  for(const c of candidates){
   const result=await cleanImportedAddress(c.address||c.city,keys);if(result.addressProcessingError){failed++;keys.token="";}
   const next={...c,...result};const e=ev(c.id,"",result.addressReview?"Импортированный адрес требует проверки · исходный текст сохранён":"Адрес из Excel разобран ДаДатой");
   const changes=await d.batch([d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clients WHERE id=? AND version=?)").bind(e.id,c.id,"",now,json(e),c.id,c.version),d.prepare("UPDATE clients SET data=?,version=version+1 WHERE id=? AND version=?").bind(json(next),c.id,c.version)]);
   if(changes[1].meta.changes){processed++;if(result.addressReview)review++;}
  }
  message=`Обработано: ${processed}. Требуют проверки: ${review}. Ошибки сервиса: ${failed}`;
 }else if(p.action==="import"){
  const rows=z.array(clientSchema).min(1).max(1000,"За один импорт — до 1000 строк").parse(p.rows);const phones=new Set(s.clients.map(c=>c.phone));const saved=await d.prepare("SELECT data FROM settings WHERE id='dadata'").first<{data:string}>();const keys=saved?JSON.parse(saved.data):{};let review=0,errors=0;const statements=[];let added=0,duplicates=0;
  for(const row of rows){ownerValid(row.owner);if(phones.has(row.phone)){duplicates++;continue;}phones.add(row.phone);const address=await cleanImportedAddress(row.address||row.city,keys);if(address.addressReview)review++;if(address.addressProcessingError){errors++;keys.token="";}const c:Client={...row,...address,id:id("C-"),assignedUntil:row.owner?assignedUntil():"",createdAt:now,version:1};statements.push(d.prepare("INSERT OR IGNORE INTO clients(id,phone,data) VALUES(?,?,?)").bind(c.id,c.phone,json(c)));const e=ev(c.id,"","Импорт клиента · "+c.source);statements.push(d.prepare("INSERT INTO events(id,client_id,order_id,at,data) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clients WHERE id=?)").bind(e.id,c.id,"",now,json(e),c.id));added++;}
  // ponytail: bounded imports; background chunked jobs when files exceed 1000 clients.
  let actual=0;for(let i=0;i<statements.length;i+=50){const results=await d.batch(statements.slice(i,i+50));actual+=results.filter((_,j)=>j%2===0).reduce((n,r)=>n+r.meta.changes,0);}message=`Добавлено: ${actual}. Дубли: ${duplicates+added-actual}. Адресов требуют проверки: ${review}. Ошибки ДаДата: ${errors}`;
 }else throw new Error("Неизвестное действие");
 const response=await timing.measure('snapshot',()=>responseState(user,true,scopedOrder,false,scopedClient,'',undefined,true,deferredWorkspace&&scopedMutation));
 const state=p.transport==='compact-v1'?compactCrmState(response):response;
 if(scopedMutation)return timing.finish(Response.json({entityPatch:{clientId:s.clients[0].id,state,...(deferredWorkspace?{deferredWorkspace:true,orderTasks:employeeTasks(state,user.employee!).filter(t=>!!t.orderId)}:{})},message}));
 if(p.responseMode==='order-patch'&&user.employee?.role==='admin'&&orderPatchActions.has(p.action)&&s.orders.some(o=>o.id===p.id))return timing.finish(Response.json({statePatch:orderSavePatch(s,state,p.id),message}));
 return timing.finish(Response.json({state,message}));
 }catch(e){console.error(e);const error=e instanceof z.ZodError?e.issues.map(x=>x.message).join("; "):e instanceof Error?e.message:"Не удалось сохранить";return timing.finish(Response.json({error:error.includes("UNIQUE")?"Клиент с таким телефоном уже есть в базе":error},{status:400}));}
}

export const GET=authenticated(handleGET);
export const POST=authenticated(handlePOST);

