import {z} from 'zod';
import type {ActivityDb} from './activity-store.ts';
import {normalizePhone} from './crm.ts';

export type StopRules={revision:string;words:string[];block:boolean};
export type StopPanel=StopRules&{blocked:{phone:string;phrase:string;at:string}[]};

const phrase=z.string().max(100).transform(s=>s.trim().toLowerCase().replaceAll('ё','е').replace(/\s+/g,' '))
 .pipe(z.string().min(3).regex(/^[а-я]+(?: [а-я]+)*$/));
const rules=z.object({revision:z.string(),block:z.boolean(),words:z.array(phrase).max(100)});

export async function stopRules(d:ActivityDb):Promise<StopRules>{
 const row=await d.prepare("SELECT data FROM settings WHERE id='masked-stop-words'").first();
 return JSON.parse(row.data);
}

export async function stopPanel(d:ActivityDb):Promise<StopPanel>{
 const blocked=await d.prepare(`SELECT phone,phrase,MAX(at) AS at FROM replacement_stop_hits
  WHERE blocked=1 AND released_at IS NULL AND phone<>'' GROUP BY phone ORDER BY at DESC`).all();
 return {...await stopRules(d),blocked:blocked.results};
}

export async function saveStopRules(d:ActivityDb,input:unknown){
 const parsed=rules.safeParse(input);
 if(!parsed.success)throw Error('До 100 слов или фраз на русском языке, от 3 до 100 знаков в строке. Используйте буквы и пробелы.');
 const {words,revision,block}=parsed.data;
 if(block&&!words.length)throw Error('Добавьте стоп-слово или отключите блокировку');
 const next={words:[...new Set(words)],block,revision:crypto.randomUUID()};
 const saved=await d.prepare("UPDATE settings SET data=? WHERE id='masked-stop-words' AND json_extract(data,'$.revision')=?")
  .bind(JSON.stringify(next),revision).run();
 if(!saved.meta.changes)throw Error('Настройки изменились. Откройте стоп-слова заново.');
}

export async function unblockStopNumber(d:ActivityDb,phone:string,at:string,actor:string){
 if(!/^7\d{10}$/.test(phone)||!Number.isFinite(Date.parse(at)))throw Error('Проверьте номер');
 await d.prepare(`UPDATE replacement_stop_hits SET released_at=?,released_by=?
  WHERE phone=? AND blocked=1 AND released_at IS NULL AND at<=?`).bind(new Date().toISOString(),actor,phone,at).run();
}

export async function stopBlocked(d:ActivityDb,phone:string){
 return !!phone&&!!await d.prepare(`SELECT 1 FROM replacement_stop_hits WHERE phone=? AND blocked=1 AND released_at IS NULL
  UNION ALL SELECT 1 FROM replacement_manual_blocks WHERE phone=? AND released_at IS NULL LIMIT 1`).bind(phone,phone).first();
}

export async function recordStopHit(d:ActivityDb,p:{callId:string;phrase:string;revision:string}){
 const config=await stopRules(d);
 if(config.revision!==p.revision||!config.words.includes(p.phrase))return {hangup:false};
 const call=await d.prepare("SELECT caller_number FROM replacement_calls WHERE id=? AND direction='to_client'").bind(p.callId).first();
 if(!call)return {hangup:false};
 const phone=normalizePhone(call.caller_number).slice(1);
 const now=Date.now();
 // One row is both the history entry and the block. Retry cannot restore a revoked block.
 await d.prepare(`INSERT OR IGNORE INTO replacement_stop_hits(call_id,phone,phrase,at,blocked)
  SELECT id,?,?,?,? FROM replacement_calls WHERE id=? AND direction='to_client' AND claimed_at>=?
  AND EXISTS(SELECT 1 FROM settings WHERE id='masked-stop-words' AND json_extract(data,'$.revision')=?)`)
  .bind(phone,p.phrase,new Date(now).toISOString(),Number(config.block),p.callId,new Date(now-32*60000).toISOString(),config.revision).run();
 const hit=await d.prepare('SELECT blocked,released_at FROM replacement_stop_hits WHERE call_id=?').bind(p.callId).first();
 return {hangup:!!hit?.blocked&&!hit.released_at};
}
