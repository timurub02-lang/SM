import type {ActivityDb} from './activity-store.ts';
import {normalizePhone} from './crm.ts';

export type ManualBlock={
 id:string;phone:string;at:string;call_id:string;order_id:string;claimed_at:string;
 recording:number;bill_seconds:number|null;automatic:number;
};

export async function manualBlockList(d:ActivityDb):Promise<ManualBlock[]>{
 const {results}=await d.prepare(`SELECT b.id,b.phone,b.at,b.call_id,c.order_id,c.claimed_at,c.recording,c.bill_seconds,
  EXISTS(SELECT 1 FROM replacement_stop_hits h WHERE h.phone=b.phone AND blocked=1 AND released_at IS NULL) AS automatic
  FROM replacement_manual_blocks b LEFT JOIN replacement_calls c ON c.id=b.call_id
  WHERE b.released_at IS NULL ORDER BY b.at DESC,b.id DESC`).all();
 return results;
}

export async function changeManualBlock(d:ActivityDb,p:{action:string;id:string;phone:string},actor:string){
 const at=new Date().toISOString();
 if(p.action==='manualRelease'){
  await d.prepare(`UPDATE replacement_manual_blocks SET released_at=?,released_by=?
   WHERE id=? AND released_at IS NULL`).bind(at,actor,p.id).run();
  return;
 }
 if(p.action!=='manualBlock'||typeof p.id!=='string'||typeof p.phone!=='string')throw Error('Проверьте звонок');
 const call=await d.prepare(`SELECT caller_number,destination FROM replacement_calls
  WHERE id=? AND direction='to_client'`).bind(p.id).first();
 const phone=normalizePhone(call?.caller_number||'').slice(1);
 if(!phone||phone!==p.phone||phone===normalizePhone(call.destination).slice(1))throw Error('Номер звонящего недоступен');
 if(await d.prepare('SELECT 1 FROM replacement_numbers WHERE number=?').bind(phone).first())throw Error('Это подменный номер');
 await d.prepare(`INSERT OR IGNORE INTO replacement_manual_blocks(id,phone,call_id,actor_id,at)
  VALUES(?,?,?,?,?)`).bind(crypto.randomUUID(),phone,p.id,actor,at).run();
}

export async function manualCheck(d:ActivityDb,ids:string[]){
 if(!Array.isArray(ids)||ids.length>100||ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)))throw Error('Проверьте звонки');
 const {results}=await d.prepare(`SELECT c.id,c.caller_number FROM replacement_calls c
  WHERE c.id IN (SELECT value FROM json_each(?)) AND c.direction='to_client' AND c.ended_at IS NULL`).bind(JSON.stringify(ids)).all();
 const live=new Map<string,string>(results.map((r:{id:string;caller_number:string})=>[r.id,normalizePhone(r.caller_number).slice(1)]));
 const rows=await d.prepare('SELECT phone FROM replacement_manual_blocks WHERE released_at IS NULL AND phone IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...live.values()])).all();
 const denied=new Set(rows.results.map((r:{phone:string})=>r.phone));
 return {blocked:ids.filter(id=>denied.has(live.get(id))),finished:ids.filter(id=>!live.has(id))};
}
