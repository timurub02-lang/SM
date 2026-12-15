import {personalClientReminders} from '@/lib/client-reminders';
import {clientHistoryEntries,clientOrderSummary} from '@/lib/client-order-history';
import {canOpenClientCard,visibleState} from '@/lib/permissions';
import {clientSheet,hideClientPhone,type Client,type Order,type Employee} from '@/lib/crm';
import {maskedCallHistory,callRanges,type CallRange} from '@/lib/masked-call-history';
import {journalAuthor} from '@/lib/journal-author';
import {cdekToken} from '@/lib/cdek';
import {shipmentResult} from '@/lib/cdek-shipment';
import {redemptionAuthorLabel} from '@/lib/redemption-author';
import {archiveOrderDays} from '@/lib/redemption-archive';
import {redemptionDayCounts} from '@/lib/redemption-day-counts';
import {redemptionStats} from '@/lib/redemption-stats';
import {initReplacement,confirmReplacementCourier} from '@/lib/phone-replacement';
import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {canManageHeadVisibility,setRedemptionHeadVisibility,storedRedemptionHeadScope,operatorReturnCount,prepareIncomingRedemption,inEmployeeWorkTable,inRedemptionTab,syncRedemption,redemptionRows,redemptionConfig,editRedemption,canSeeRedemption,awaitingOperator,awaitingReturn,awaitingDateConfirmation,inWorkday,dayOf,redemptionEditHours,requireRedemptionEditHours} from '@/lib/redemption';
import {cdekStatuses} from '@/lib/cdek-statuses';
import {skorozvonToken} from '@/lib/skorozvon';
export const dynamic='force-dynamic';
async function actor(){const e=(await getChatGPTUser())?.employee;if(!e)throw Error('Требуется вход');return e;}
export const GET=authenticated(async req=>{try{
 const e=await actor(),d=db(),q=new URL(req.url).searchParams;
 if(q.has('clientForOrder')){
  const row=await d.prepare(`SELECT r.data entry,c.data client,json_extract(o.data,'$.manager') manager,
   json_extract(manager.data,'$.department') department,json_extract(owner.data,'$.name') ownerName
   FROM redemption_entries r JOIN orders o ON o.id=r.order_id JOIN clients c ON c.id=o.client_id
   LEFT JOIN employees manager ON manager.id=json_extract(o.data,'$.manager')
   LEFT JOIN employees owner ON owner.id=json_extract(c.data,'$.owner')
   WHERE r.order_id=?`).bind(q.get('clientForOrder')).first<{entry:string;client:string;manager:string;department:string;ownerName:string|null}>();
  if(!row||!canSeeRedemption(e,{...JSON.parse(row.entry),manager:row.manager,department:row.department},(await storedRedemptionHeadScope(d)).headsAll))
   return Response.json({error:'Карточка клиента недоступна'},{status:404});
  const c=JSON.parse(row.client) as Client;
  const staff=(await d.prepare('SELECT data FROM employees').all<{data:string}>()).results.map(r=>JSON.parse(r.data) as Employee);
  const orders=(await d.prepare("SELECT data FROM orders WHERE client_id=? ORDER BY json_extract(data,'$.createdAt') DESC,id").bind(c.id).all<{data:string}>()).results.map(r=>JSON.parse(r.data) as Order);
  const state={clients:[c],orders,employees:staff,events:[],settings:{retentionDays:0}};
  const visible=visibleState(state,e);
  const visibleIds=new Set(visible.orders.map(o=>o.id));
  visibleIds.add(q.get('clientForOrder')!);
  const aliases=new Map(staff.map(s=>[s.id,s.alias]));
  const summaries=orders.filter(o=>visibleIds.has(o.id)).map(o=>clientOrderSummary(o,aliases.get(o.manager)));
  const legacy=visible.clients.length&&canOpenClientCard(e,c)?clientHistoryEntries(c.legacyOrderHistory||[],orders):[];
  const reminders=await personalClientReminders(d,state,e);
  return Response.json({source:c.source,assignedUntil:c.assignedUntil,assigned:!!c.owner,permanent:!!c.owner&&c.permanentOwner===c.owner,
   manager:staff.find(person=>person.id===c.owner)?.login,sheet:clientSheet(c),blacklistReason:c.blacklistReason,addressParts:c.addressParts,
   ...(e.role==='admin'?{linkedPhones:c.linkedPhones||[]} :{}),reminders,
   id:c.id,version:c.version,orders:summaries,legacyOrderHistory:legacy,name:c.name,city:c.city,address:c.address,owner:row.ownerName,biography:c.biography,
   ...(!hideClientPhone(e.role)?{phone:c.phone}:{})},{headers:{'Cache-Control':'no-store'}});
 }
 if(q.has('masked')){
  if(!['admin','redemption'].includes(e.role))return Response.json({error:'Недостаточно прав'},{status:403});
  const range=q.get('range')||'all',offset=Number(q.get('offset')||0),query=(q.get('query')||'').trim();
  const rawHour=q.get('hour'),hour=rawHour===null?undefined:Number(rawHour),longOnly=q.get('longOnly')==='1';
  if((rawHour!==null&&(!/^(?:[0-9]|1[0-9]|2[0-3])$/.test(rawHour)||query))||(longOnly&&(hour===undefined||range!=='all')))return Response.json({error:'Проверьте час и фильтр звонков'},{status:400});
  if(!Object.hasOwn(callRanges,range)||!Number.isSafeInteger(offset)||offset<0||query.length>120)return Response.json({error:'Проверьте параметры поиска'},{status:400});
  if(!await d.prepare("SELECT 1 FROM sqlite_master WHERE type='view' AND name='replacement_rule_hits'").first())await initReplacement(d);
  return Response.json(await maskedCallHistory(d,Date.now(),q.get('masked')==='list'?{query,range:range as CallRange,offset,hour,longOnly,archive:q.get('archive')==='1'}:undefined));
 }
 if(q.get('count')==='operator')return Response.json({count:await operatorReturnCount(d,e)});
 if(q.has('archiveOrder'))return Response.json({days:await archiveOrderDays(d,e,(q.get('archiveOrder')||'').trim())});
 await syncRedemption(d);const cfg=await redemptionConfig(d);
 if(q.get('scope')==='stats'){
  if(!['admin','department_head','redemption'].includes(e.role))return Response.json({error:'Недостаточно прав'},{status:403});
  const day=dayOf();
  const dayCounts=await redemptionDayCounts(d,await redemptionRows(d),e,(await storedRedemptionHeadScope(d)).headsAll,day);
  return Response.json({day,dayCounts,stats:await redemptionStats(d,e,day)},{headers:{'Cache-Control':'no-store'}});
 }
 if(q.has('projects')){if(e.role!=='admin')return Response.json({error:'Недостаточно прав'},{status:403});const credentials=await d.prepare("SELECT data FROM settings WHERE id='skorozvon'").first<{data:string}>();if(!credentials)throw Error('Сначала подключите Скорозвон в интеграциях');const token=await skorozvonToken(JSON.parse(credentials.data));const projects=[];for(let page=1;page<=100;page++){const r=await fetch('https://api.skorozvon.ru/api/v2/call_projects?length=100&page='+page,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Не удалось получить проекты СК');const data=await r.json() as any,part=Array.isArray(data)?data:data.data;if(!Array.isArray(part))throw Error('Неожиданный ответ СК');projects.push(...part.map((p:any)=>({id:String(p.id),title:p.title})));if(part.length<100)break;}return Response.json({projects});}
 if(q.get('incomingId'))await prepareIncomingRedemption(d,e,q.get('id')||'',q.get('incomingId')!);
 const all=await redemptionRows(d,!!q.get('id')),archives=(await d.prepare('SELECT day,at FROM redemption_archives ORDER BY day DESC').all()).results;
 const confirmation=q.get('tab')==='confirm',returns=q.get('tab')==='returns',allOrders=q.get('tab')==='all';if((confirmation||returns)&&!['admin','redemption'].includes(e.role))return Response.json({error:'Access denied'},{status:403});
 let rows=all;if(allOrders)rows=all;else if(q.get('tab')==='operator')rows=all.filter(awaitingOperator);else if(returns)rows=all.filter((r:any)=>inRedemptionTab(r,'returns',dayOf()));else if(confirmation)rows=all.filter((r:any)=>inRedemptionTab(r,'confirm',dayOf()));else if(q.get('archive')||q.get('tab')==='archive'){const a=await d.prepare('SELECT data FROM redemption_archives WHERE day=?').bind(q.get('archive')||'').first<{data:string}>();const zones=new Map(all.map((r:any)=>[r.order_id,r.timeZone]));rows=JSON.parse(a?.data||'[]').map((r:any)=>({...r,timeZone:zones.get(r.order_id)||r.timeZone}));}
 else if(!q.get('id'))rows=all.filter((r:any)=>inEmployeeWorkTable(r,e,dayOf()));
 const {headsAll,until,available,enabled}=await storedRedemptionHeadScope(d);
 const authorLabel=await redemptionAuthorLabel(d);
 rows=rows.filter((r:any)=>canSeeRedemption(e,r,headsAll)&&(!q.get('id')||r.order_id===q.get('id'))).map(({phone,...r}:any)=>({...r,author:authorLabel(r),
  ...(awaitingOperator(r)&&r.operatorReturn.author?{operatorReturn:{...r.operatorReturn,author:authorLabel(r.operatorReturn)}}:{})}));
 if(q.get('id')&&rows.length){
  const order=await d.prepare('SELECT data FROM orders WHERE id=?').bind(q.get('id')).first<{data:string}>();
  const created=await d.prepare("SELECT data FROM events WHERE order_id=? AND (id GLOB 'CC-ORDER-*' OR json_extract(data,'$.text') LIKE 'Создан заказ%') ORDER BY at,id LIMIT 1").bind(q.get('id')).first<{data:string}>();
  const creation=created?JSON.parse(created.data):undefined;
  let creatorAlias:string|undefined;
  if(creation){
   const legacyName=String(creation.actor||'').split(' · от имени ').at(-1);
   const matches=await d.prepare("SELECT json_extract(data,'$.alias') alias FROM employees WHERE id=? OR (? IS NULL AND json_extract(data,'$.name')=?) LIMIT 2")
    .bind(creation.actorId||null,creation.actorId||null,legacyName).all<{alias:string|null}>();
   if(matches.results.length===1)creatorAlias=matches.results[0].alias?.trim();
  }
  const o=JSON.parse(order?.data||'{}');
  const savedShipment=await d.prepare('SELECT data FROM settings WHERE id=?').bind('cdek-shipment-'+q.get('id')).first<{data:string}>();
  let shipment=JSON.parse(savedShipment?.data||'{}');
  let deliveryAddress=o.delivery==='cdek_pickup'?(shipment.deliveryAddress||o.cdekTariff?.deliveryPoint?.address||''):(shipment.deliveryAddress||o.address||'');
  if(!deliveryAddress&&shipment.uuid&&(Number.isSafeInteger(shipment.slot)&&shipment.slot>0))try{
   const account=await d.prepare('SELECT data FROM settings WHERE id=?').bind('cdek-'+shipment.slot).first<{data:string}>();
   if(account){const keys=JSON.parse(account.data),token=await cdekToken(keys.clientId,keys.clientSecret);
    const response=await fetch('https://api.cdek.ru/v2/orders/'+encodeURIComponent(shipment.uuid),{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
    if(response.ok){const data=await response.json() as any;if(data.entity?.uuid===shipment.uuid&&data.entity?.number===(o.legacyLv?.cdekOrderNumber||o.id)){shipment={...shipment,...shipmentResult(data)};deliveryAddress=shipment.deliveryAddress||'';}}
   }
  }catch{/* The card remains available when CDEK cannot provide the address. */}
  rows[0]={...rows[0],items:o.items||[],deliveryAddress,deliveryPoint:shipment.deliveryPoint||shipment.form?.deliveryPoint||o.cdekTariff?.deliveryPoint?.code||'',delivery:o.delivery,...(e.role==='redemption'?{clientPhone:all.find((r:any)=>r.order_id===q.get('id'))?.phone||''}:{}),orderCreatedAt:o.createdAt,orderCreatedBy:creation?(creatorAlias||'Псевдоним не указан'):o.testOnly?'Тестовые данные':'Не указан'};
 }
 const history=q.get('id')&&rows.length?(await d.prepare('SELECT at,data FROM redemption_history WHERE order_id=? ORDER BY id DESC').bind(q.get('id')).all()).results.map((r:any)=>({at:r.at,...JSON.parse(r.data)})):[];
 const matches=q.get('id')&&rows.length?(await d.prepare('SELECT day,at,data FROM redemption_archives ORDER BY day DESC').all()).results.flatMap((a:any)=>JSON.parse(a.data).filter((r:any)=>r.order_id===q.get('id')&&canSeeRedemption(e,r,headsAll)).map(({phone,...r}:any)=>({day:a.day,...r}))):[];
 const jobs=['admin','redemption'].includes(e.role)?(await d.prepare('SELECT day,state,error,updated_at FROM redemption_dispatch ORDER BY day DESC LIMIT 10').all()).results:[];
 let calls:any[]=[],courier=null;
 if(q.get('id')&&rows.length&&['admin','redemption'].includes(e.role)){
  await initReplacement(d);calls=(await d.prepare('SELECT c.*,a.number,a.released_at FROM replacement_calls c JOIN replacement_assignments a ON a.id=c.assignment_id WHERE c.order_id=? ORDER BY c.claimed_at DESC').bind(q.get('id')).all()).results;
  courier=await d.prepare('SELECT c.* FROM replacement_couriers c JOIN replacement_assignments a ON a.id=c.assignment_id WHERE a.order_id=? AND a.released_at IS NULL').bind(q.get('id')).first();
 }
 const stats=await redemptionStats(d,e,q.get('archive')||dayOf(),!!q.get('archive')||q.get('tab')==='archive');
 const workRows=all.filter((r:any)=>canSeeRedemption(e,r,headsAll)&&inEmployeeWorkTable(r,e,dayOf()));
 const dayCounts=await redemptionDayCounts(d,all,e,headsAll);
 const serverNow=new Date();
 return Response.json({stats,dayCounts,workCount:workRows.length,returnCount:['admin','redemption'].includes(e.role)?all.filter((r:any)=>inRedemptionTab(r,'returns',dayOf())).length:0,confirmationCount:['admin','redemption'].includes(e.role)?all.filter((r:any)=>inRedemptionTab(r,'confirm',dayOf())).length:0,rows,archives,history,matches,config:{...cfg,headsAll},headSwitch:available&&canManageHeadVisibility(e)?{enabled}:undefined,headScopeMs:e.role==='department_head'?Math.max(0,until-Date.now()):undefined,day:dayOf(),closed:redemptionEditHours(serverNow).closed,serverTime:serverNow.getTime(),jobs,calls,courier});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Ошибка загрузки'},{status:400});}});
export const POST=authenticated(async req=>{try{const e=await actor(),d=db(),p=await req.json() as any;
 if(p.operation==='heads'){
  if(!canManageHeadVisibility(e))return Response.json({error:'Недостаточно прав'},{status:403});
  await setRedemptionHeadVisibility(d,e,p.day,p.value);
  return Response.json({ok:true});
 }
 requireRedemptionEditHours();await syncRedemption(d);
 if(p.operation==='settings'){
  if(e.role!=='admin')throw Error('Настройки доступны администратору');
  const previous=await redemptionConfig(d);const statuses=Array.isArray(p.statuses)?p.statuses:[];
  if(statuses.some((s:any)=>!cdekStatuses.some(v=>v.code===s)))throw Error('Неизвестный статус');
  if(p.projectId&&!/^\d+$/.test(p.projectId))throw Error('Выберите проект СК');
  if(p.automatic&&!p.projectId)throw Error('Выберите проект СК');
  const cfg={...previous,statuses:[...new Set(statuses)],projectId:p.projectId||'',automatic:!!p.automatic};
  await d.prepare("INSERT INTO settings(id,data) VALUES('redemption-config',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").bind(JSON.stringify(cfg)).run();await syncRedemption(d);
 }else if(p.operation==='courier'){await confirmReplacementCourier(d,e,p.callId);}else {await editRedemption(d,{...e,name:journalAuthor(e.name,e.id).actor},p);}
 return Response.json({ok:true});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Ошибка сохранения'},{status:400});}});
