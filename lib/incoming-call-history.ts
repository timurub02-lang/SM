import type {ActivityDb} from './activity-store.ts';
import type {Employee} from './crm.ts';
import {visibleIncoming} from './incoming.ts';
import {displayPhoneCall,type PhoneCall} from './phone-store.ts';

// A phone number or a client can have many unrelated requests. Only use explicit links.
const requestCalls=`SELECT call_id FROM phone_call_incoming WHERE incoming_id=?
 UNION SELECT call_id FROM incoming_card_calls WHERE incoming_id=?`;

export async function canPlayIncomingCall(d:ActivityDb,e:Employee,requestId:string,callId:string){
 if(!await visibleIncoming(d,e,requestId))return false;
 return !!await d.prepare(`SELECT 1 FROM (${requestCalls}) WHERE call_id=?`).bind(requestId,requestId,callId).first();
}

export async function incomingCallHistory(d:ActivityDb,e:Employee,id:string,before:number){
 const item=await visibleIncoming(d,e,id);
 if(!item)return null;
 const rows=(await d.prepare(`SELECT c.*,EXISTS(SELECT 1 FROM sk_widget_calls w WHERE w.call_id=c.id) AS sk_widget
  FROM phone_calls c WHERE c.id IN (${requestCalls}) AND c.seq<? ORDER BY c.seq DESC LIMIT 51`)
  .bind(id,id,before).all()).results as (PhoneCall&{seq:number;sk_widget:number})[];
 const calls=rows.slice(0,50).map(row=>{
  const {id,actor_name,started_at,status,duration,bill_seconds,recording}=displayPhoneCall(row);
  return {id,actor_name,started_at,status,duration,bill_seconds,recording:!!recording,sk_widget:row.sk_widget};
 });
 const received=[item.at];
 if((item.call_count||1)>1){
  const attempts=await d.prepare('SELECT at FROM incoming_attempts WHERE request_id=? AND id<>? AND applied=1').bind(id,id).all();
  for(const row of attempts.results)received.push(row.at);
  if(await d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='incoming_800_events'").first()){
   const tollFree=await d.prepare("SELECT json_extract(payload,'$.at') AS at FROM incoming_800_events WHERE request_id=? AND id<>? AND disposition='accepted'").bind(id,id).all();
   for(const row of tollFree.results)received.push(row.at);
  }
  // Older imports may only have the first and last timestamp.
  if(received.length<(item.call_count||1)&&item.last_at&&!received.includes(item.last_at))received.push(item.last_at);
  received.sort((a,b)=>Date.parse(b)-Date.parse(a));
 }
 return {calls,received,next:rows.length>50?rows[49].seq:null};
}
