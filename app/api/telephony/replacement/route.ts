import {manualCheck} from '@/lib/masked-manual-blocks';
import {recordFoundWord,recordMissingWord,recordStopHit,stopRules} from '@/lib/masked-stop-words';
import {readLimitedText} from '@/lib/request-body';
import {db} from '@/lib/db';
import {trustedPbx} from '@/lib/phone-pbx-auth';
import {initReplacement,replacementRoute} from '@/lib/phone-replacement';
export const dynamic='force-dynamic';
export async function GET(req:Request){if(!trustedPbx(req))return Response.json({error:'Запрещено'},{status:401});await initReplacement(db());return Response.json({numbers:(await db().prepare('SELECT number FROM replacement_numbers ORDER BY number').all()).results.map((r:any)=>r.number)});}
export async function POST(req:Request){
 if(!trustedPbx(req))return Response.json({error:'Запрещено'},{status:401});
 try{const raw=await readLimitedText(req,1000000);if(raw.length>250000)throw Error();const p=JSON.parse(raw);
 if(p.action==='manualCheck')return Response.json(await manualCheck(db(),p.ids));
 await initReplacement(db());
 if(p.action==='missingWord'||p.action==='foundWord'){
  if(typeof p.callId!=='string'||!/^[a-f0-9]{32}$/.test(p.callId))throw Error();
  return Response.json(p.action==='foundWord'?await recordFoundWord(db(),p):await recordMissingWord(db(),p));
 }
 if(p.action==='stopHit'){
  if(!/^[a-f0-9]{32}$/.test(p.callId)||typeof p.phrase!=='string'||typeof p.revision!=='string')throw Error();
  return Response.json(await recordStopHit(db(),p));
 }
 if(p.action==='heartbeat'){
 const numbers=(await db().prepare('SELECT number FROM replacement_numbers ORDER BY number').all()).results.map((r:any)=>r.number);
 if(JSON.stringify(p.numbers)!==JSON.stringify(numbers))throw Error('Пул АТС устарел');
 await db().prepare("INSERT INTO settings(id,data) VALUES('phone-replacement-health',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").bind(JSON.stringify({at:new Date().toISOString(),numbers})).run();return Response.json({ok:true});
 }
 if(typeof p.number!=='string'||!/^\+?7\d{10}$/.test(p.number))throw Error('Некорректный номер');
 if(p.caller!==undefined&&(typeof p.caller!=='string'||p.caller.length>40))throw Error('Некорректный звонящий');
 const route=await replacementRoute(db(),p.number,p.caller||'');
 if('destination' in route&&route.mode==='connect'&&typeof p.callId==='string'&&/^[a-f0-9]{32}$/.test(p.callId)){
  const inserted=await db().prepare(`INSERT OR IGNORE INTO replacement_calls(id,assignment_id,order_id,caller_number,destination,direction,claimed_at) SELECT ?,id,order_id,?,?,?,? FROM replacement_assignments WHERE id=? AND released_at IS NULL`).bind(p.callId,p.caller||'',route.destination!,route.direction!,new Date().toISOString(),route.assignmentId!).run();
  if(inserted.meta.changes&&route.direction==='to_client'){
   const rules=await stopRules(db());
   const {mode,revision,words,required}=rules;
   if(mode==='stop'&&words.length)return Response.json({...route,stopRules:{revision,words}});
   // Separate field so an older PBX never treats required words as stop words.
   if(mode==='required'&&required.words.length)return Response.json({...route,requiredRules:{revision,words:required.words,seconds:required.seconds}});
  }
 }
 return Response.json(route);
 }catch{return Response.json({error:'Соединение временно недоступно'},{status:503});}
}
