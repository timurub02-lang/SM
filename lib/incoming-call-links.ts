import type {ActivityDb} from './activity-store.ts';

// One callback may be linked from both the inbox and an opened card.
// Keep the request ID in the union so repeat requests from one number stay separate.
function links(scope:string){
 return `SELECT incoming_id,call_id FROM phone_call_incoming WHERE incoming_id ${scope}
 UNION SELECT incoming_id,call_id FROM incoming_card_calls WHERE incoming_id ${scope}`;
}
export const requestCalls=`SELECT call_id FROM (${links('=?')})`;
// The ND badge counts all linked outgoing attempts, regardless of the PBX result.
// Postponing an incoming request never creates an extra call.

export const missedCountsSql=`SELECT link.incoming_id,COUNT(*) AS attempts
 FROM (${links('IN (SELECT value FROM json_each(?))')}) link
 JOIN phone_calls c ON c.id=link.call_id
 GROUP BY link.incoming_id`;

export async function readMissedCallCounts(d:ActivityDb,ids:string[]){
 const scope=JSON.stringify(ids);
 const {results}=await d.prepare(missedCountsSql).bind(scope,scope).all();
 return new Map<string,number>(results.map((r:{incoming_id:string;attempts:number})=>[r.incoming_id,r.attempts]));
}
