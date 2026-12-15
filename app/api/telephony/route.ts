import {clientPhones} from '@/lib/client-call-targets';
import {authenticated} from '@/lib/api-auth';
import {cookieToken} from '@/lib/auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {z} from 'zod';
import {createPhoneCall,initPhone,normalizeOutgoingNumber} from '@/lib/phone-store';

import {phoneAccount,phoneRoles} from '@/lib/phone-accounts';
import {reserveSkCall,readSkWidgetConfig,skLoginScope,updateSkCall} from '@/lib/sk-widget-calls';
export const dynamic='force-dynamic';
const input=z.discriminatedUnion('mode',[
 z.object({mode:z.literal('test')}),z.object({mode:z.literal('echo')}),
 z.object({mode:z.literal('incoming'),incomingId:z.string().min(1).max(100),phoneKey:z.string().max(64).optional()}),
 z.object({mode:z.literal('client'),clientId:z.string().min(1),historyRequestId:z.string().min(1).max(100).optional(),phoneKey:z.string().max(64).optional()}),
 z.object({mode:z.literal('order'),orderId:z.string().min(1),historyRequestId:z.string().min(1).max(100).optional(),phoneKey:z.string().max(64).optional()})
]);
function config(){return {phone:process.env.CRM_PHONE_TEST_NUMBER||'',callerId:process.env.CRM_PHONE_CALLER_ID||''};}
async function allowed(){const user=await getChatGPTUser();return process.env.CRM_PHONE_STAFF_ENABLED==='1'&&!!user?.employee&&!user.employee.impersonation&&phoneRoles.includes(user.employee.role);}
export const GET=authenticated(async(req:Request)=>{
 if(!await allowed())return Response.json({error:'Телефония недоступна для этой роли'},{status:403});
 const url=new URL(req.url);
 if(url.searchParams.has('incoming800Id'))return Response.json({error:'Звонки через СК из списка входящих отключены'},{status:410});
 if(url.searchParams.has('mode')){try{const p=input.parse(Object.fromEntries(url.searchParams)),result=await clientPhones((await getChatGPTUser())!.employee!,p);return Response.json({phones:result.phones.map(({key,label})=>({key,label}))},{headers:{'Cache-Control':'no-store'}});}catch(e){return Response.json({error:e instanceof Error?e.message:'Не удалось получить номера'},{status:400});}}
 const c=config(),actor=(await getChatGPTUser())!.employee!;
 const skCardWidget=await readSkWidgetConfig(actor,process.env.CRM_ORIGIN||url.origin,db());
 return Response.json({configured:!!process.env.CRM_PHONE_RESULT_KEY,phone:c.phone,callerId:c.callerId,testMode:false,lines:25,cps:5,...(skCardWidget?{skCardWidget:{...skCardWidget,loginScope:skLoginScope(cookieToken(req.headers),actor.id,skCardWidget)}}:{})},{headers:{'Cache-Control':'no-store'}});
});
export const POST=authenticated(async(req:Request)=>{
 if(!await allowed())return Response.json({error:'Телефония недоступна для этой роли'},{status:403});
 try{
  const body=z.record(z.string(),z.unknown()).parse(await req.json()),p=input.parse(body),c=config();
  const actor=(await getChatGPTUser())!.employee!;
  if(body.action==='skCardDial'){
   const cardConfig=await readSkWidgetConfig(actor,process.env.CRM_ORIGIN||new URL(req.url).origin,db());
   if(!cardConfig?.skUserId||!process.env.CRM_PHONE_RESULT_KEY||body.skUserId!==cardConfig.skUserId)return Response.json({error:'Скорозвон недоступен для этой учётной записи'},{status:403});
   const attempt=z.string().uuid().safeParse(body.attemptId);
   if((p.mode!=='client'&&p.mode!=='order')||'incoming800Id' in body||!p.phoneKey||!attempt.success)return Response.json({error:'Проверьте карточку и выбранный телефон'},{status:400});
   const {phones,clientId}=await clientPhones(actor,p),selected=phones.find(n=>n.key===p.phoneKey);
   if(!selected) return Response.json({error:'Выбранный телефон больше недоступен'},{status:409});
   const id=attempt.data.replaceAll('-','');
   await initPhone(db());
   try{await reserveSkCall(db(),id,actor,p,clientId,p.historyRequestId);}catch{return Response.json({error:'Не удалось начать новую попытку. Проверьте историю и активные звонки.'},{status:409});}
   return Response.json({id,number:'+'+selected.number},{headers:{'Cache-Control':'no-store'}});
  }
  if('action' in body)return Response.json({error:'Неизвестный способ звонка'},{status:400});
  const account=phoneAccount(actor.id);
  if(['test','echo'].includes(p.mode)&&actor.role!=='admin')throw Error('Тестовые звонки доступны администратору');
  let destination=p.mode==='echo'?'echo':normalizeOutgoingNumber(c.phone),clientId='';
  if(p.mode==='client'||p.mode==='order'||p.mode==='incoming'){
   const result=await clientPhones(actor,p);clientId=result.clientId;
   const selected=p.phoneKey?result.phones.find(n=>n.key===p.phoneKey):result.phones[0];
   if(!selected)throw Error('Выбранный номер недоступен. Обновите список номеров');
   destination=selected.number;
  }
  if(!destination)throw Error('У клиента не указан корректный российский номер телефона');
  await initPhone(db(),c.callerId);
  const call=await createPhoneCall(db(),{id:crypto.randomUUID().replaceAll('-',''),clientId:clientId||null,orderId:p.mode==='order'?p.orderId:null,actor,historyRequestId:p.mode==='order'||p.mode==='client'?p.historyRequestId:undefined,incomingId:p.mode==='incoming'?p.incomingId:undefined,echo:p.mode==='echo',destination,sipUser:account.username});
  return Response.json({callId:call.id,...account,destination:p.mode==='echo'?'echo':'call',label:p.mode==='echo'?'Проверка микрофона — эхо':'Звонок клиенту'},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({error:e instanceof z.ZodError?'Проверьте параметры звонка':e instanceof Error?e.message:'Не удалось подготовить звонок'},{status:400});}
});

export const PATCH=authenticated(async req=>{
 if(!await allowed())return Response.json({error:'Недостаточно прав'},{status:403});
 try{
  const body=z.record(z.string(),z.unknown()).parse(await req.json());
  if(body.action==='skCardStatus'){
   const p=z.object({id:z.string().regex(/^[a-f0-9]{32}$/),event:z.enum(['connected','ended','answered-end','failed','unknown'])}).parse(body);
   await initPhone(db());
   await updateSkCall(db(),p.id,(await getChatGPTUser())!.employee!.id,p.event);
   return Response.json({ok:true});
  }
  const p=z.object({action:z.never().optional(),id:z.string().regex(/^[a-f0-9]{32}$/),status:z.enum(['dialing','connected','cancelled','failed','unknown','busy','no_answer']),detail:z.string().max(500).prefault('')}).parse(body);
  await initPhone(db());const e=(await getChatGPTUser())!.employee!,final=['cancelled','failed','unknown','busy','no_answer'].includes(p.status);
  await db().prepare("UPDATE phone_calls SET status=?,detail=?,ended_at=? WHERE id=? AND actor_id=? AND detail NOT LIKE 'Oktell / МТС%' AND NOT EXISTS(SELECT 1 FROM sk_widget_calls w WHERE w.call_id=phone_calls.id) AND provider_at IS NULL AND (ended_at IS NULL OR (?=1 AND status='unknown')) AND (status<>'connected' OR ?=1)").bind(p.status,p.detail,final?new Date().toISOString():null,p.id,e.id,final?1:0,final?1:0).run();
  return Response.json({ok:true});
 }catch{return Response.json({error:'Неверный результат звонка'},{status:400});}
});
