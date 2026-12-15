import {canPlayIncomingCall} from '@/lib/incoming-call-history';
import {canReviewCalls} from '@/lib/call-review-access';
import {canPlayMissedRecording,canReadIncomingClient} from '@/lib/incoming';
import {open} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {byteRange} from '@/lib/byte-range';
import {join} from 'node:path';
import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {initPhone,phoneScope,type PhoneCall} from '@/lib/phone-store';
export const dynamic='force-dynamic';
export const GET=authenticated(async req=>{
 const id=new URL(req.url).searchParams.get('id')||'',e=(await getChatGPTUser())?.employee;
 if(!e||!/^[a-f0-9]{32}$/.test(id))return new Response(null,{status:404});
 const incomingId=new URL(req.url).searchParams.get('incomingId');
 const masked=new URL(req.url).searchParams.get('masked')==='1';
 const review=new URL(req.url).searchParams.get('review')==='1';
 if(review&&!canReviewCalls(e))return new Response(null,{status:403});
 if(masked&&!review&&!['admin','redemption'].includes(e.role))return new Response(null,{status:403});
 await initPhone(db());const c=await db().prepare(masked?'SELECT * FROM replacement_calls WHERE id=?':'SELECT * FROM phone_calls WHERE id=?').bind(id).first<PhoneCall>();
 const missedId=new URL(req.url).searchParams.get('missedIncomingId');
 const requestId=new URL(req.url).searchParams.get('requestId');
 if(requestId!==null){
  if(!requestId||masked||review||incomingId||missedId||!c?.recording||!await canPlayIncomingCall(db(),e,requestId,id))return new Response(null,{status:403});
 }else if(review){
  if(!c?.recording||(!c.order_id&&!c.client_id))return new Response(null,{status:403});
 }else if(missedId&&!masked){
  if(!c?.recording||!await canPlayMissedRecording(db(),e,missedId,id))return new Response(null,{status:403});
  // For calls placed in client mode, retain the normal client recording permissions.
  const linked=await db().prepare('SELECT 1 FROM phone_call_incoming WHERE call_id=? AND incoming_id=?').bind(id,missedId).first();
  if(!linked&&!await canReadIncomingClient(db(),e,missedId,c.client_id||'')&&!await phoneScope(db(),e,{clientId:c.client_id||undefined}))return new Response(null,{status:403});
 }else if(!c||!c.recording||!masked&&!(incomingId?await canReadIncomingClient(db(),e,incomingId,c.client_id||''):await phoneScope(db(),e,{clientId:c.client_id||undefined})||c.order_id&&await phoneScope(db(),e,{orderId:c.order_id})))return new Response(null,{status:403});
 try{
  const dir=process.env.CRM_PHONE_RECORDINGS_DIR||'/var/lib/sm-crm/recordings';
  let extension='wav';
  const file=await open(join(dir,id+'.wav'),'r').catch(error=>{if(error.code!=='ENOENT'||masked)throw error;extension='mp3';return open(join(dir,id+'.mp3'),'r');});
  let streaming=false;
  try{
  const {size}=await file.stat();
  const headers:Record<string,string>={'Content-Type':extension==='mp3'?'audio/mpeg':'audio/wav','Cache-Control':'private, no-store','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff','Content-Disposition':`inline; filename="call-${id}.${extension}"`};
  const range=req.headers.get('range'),selected=byteRange(range,size);
  if(!selected)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});
  const {start,end}=selected;
  if(range)headers['Content-Range']=`bytes ${start}-${end}/${size}`;
  headers['Content-Length']=String(end-start+1);
  if(!size)return new Response(null,{headers});
  const stream=file.createReadStream({start,end,autoClose:true});streaming=true;
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>,{status:range?206:200,headers});
  }finally{if(!streaming)await file.close();}
 }catch{return new Response('Запись пока недоступна. Обновите историю позже.',{status:404});}
});
