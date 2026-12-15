import {z} from 'zod';
import type {ActivityDb} from './activity-store.ts';
import {normalizePhone} from './crm.ts';

export type RuleKind='stop'|'required';
type List={words:string[];block:boolean};
export type StopRules=List&{revision:string;mode:RuleKind|'off';required:List&{seconds:number}};
export type StopPanel=StopRules&{blocked:{phone:string;phrase:string|null;at:string}[]};

const phrase=z.string().max(100).transform(s=>s.trim().toLowerCase().replaceAll('ё','е').replace(/\s+/g,' '))
 .pipe(z.string().min(3).regex(/^[а-я]+(?: [а-я]+)*$/));
const rules=z.object({revision:z.string(),block:z.boolean(),words:z.array(phrase).max(100),
 kind:z.enum(['stop','required']).optional(),enabled:z.boolean().optional(),seconds:z.number().int().min(1).max(1800).optional()});

export async function stopRules(d:ActivityDb):Promise<StopRules>{
 const row=await d.prepare("SELECT data FROM settings WHERE id='masked-stop-words'").first();
 const saved=JSON.parse(row.data);
 // Older settings had one implicit mode. Preserve active rules and review-only behaviour.
 return {...saved,mode:saved.mode??(saved.words.length?'stop':'off'),
  required:saved.required??{words:[],block:false,seconds:30}};
}

export async function stopPanel(d:ActivityDb):Promise<StopPanel>{
 const blocked=await d.prepare(`SELECT phone,phrase,MAX(at) AS at FROM replacement_rule_hits
  WHERE blocked=1 AND released_at IS NULL AND phone<>'' GROUP BY phone ORDER BY at DESC`).all();
 return {...await stopRules(d),blocked:blocked.results};
}

export async function saveStopRules(d:ActivityDb,input:unknown){
 const parsed=rules.safeParse(input);
 if(!parsed.success)throw Error('До 100 слов или фраз на русском языке по 3–100 знаков. Время от 1 до 1800 секунд.');
 const {words,revision,block,kind,enabled,seconds}=parsed.data;
 const current=await stopRules(d);
 if(current.revision!==revision)throw Error('Настройки изменились. Откройте их заново.');
 if(kind===undefined&&current.mode==='required')throw Error('Обновите страницу перед сохранением.');
 if(kind!==undefined&&enabled===undefined)throw Error('Укажите состояние режима.');
 const on=enabled??(words.length>0||block);
 if(on&&!words.length)throw Error('Добавьте хотя бы одно слово перед включением.');
 const edited=kind??'stop';
 const mode=on?edited:current.mode===edited?'off':current.mode;
 const list={words:[...new Set(words)],block};
 const next:StopRules={...current,mode,revision:crypto.randomUUID()};
 if(edited==='required')next.required={...list,seconds:seconds??current.required.seconds};
 else Object.assign(next,list);
 const saved=await d.prepare("UPDATE settings SET data=? WHERE id='masked-stop-words' AND json_extract(data,'$.revision')=?")
  .bind(JSON.stringify(next),revision).run();
 if(!saved.meta.changes)throw Error('Настройки изменились. Откройте их заново.');
}

export async function unblockStopNumber(d:ActivityDb,phone:string,at:string,actor:string){
 if(!/^7\d{10}$/.test(phone)||!Number.isFinite(Date.parse(at)))throw Error('Проверьте номер');
 const now=new Date().toISOString();
 await d.batch(['replacement_stop_hits','replacement_required_hits'].map(table=>d.prepare(`UPDATE ${table} SET released_at=?,released_by=?
  WHERE phone=? AND blocked=1 AND released_at IS NULL AND at<=?`).bind(now,actor,phone,at)));
}

export async function stopBlocked(d:ActivityDb,phone:string){
 return !!phone&&!!await d.prepare(`SELECT 1 FROM replacement_rule_hits WHERE phone=? AND blocked=1 AND released_at IS NULL
  UNION ALL SELECT 1 FROM replacement_manual_blocks WHERE phone=? AND released_at IS NULL LIMIT 1`).bind(phone,phone).first();
}

type Hit={callId:string;revision:string};
export async function recordStopHit(d:ActivityDb,p:Hit&{phrase:string}){
 const config=await stopRules(d);
 if(config.mode!=='stop'||config.revision!==p.revision||!config.words.includes(p.phrase))return {hangup:false};
 return recordHit(d,p,config.block,p.phrase);
}

export async function recordFoundWord(d:ActivityDb,p:Hit&{phrase:string;elapsedMs:number}){
 const config=await stopRules(d);
 if(config.mode!=='required'||p.revision!==config.revision||!config.required.words.includes(p.phrase)||
   !Number.isInteger(p.elapsedMs)||p.elapsedMs<=0||p.elapsedMs>config.required.seconds*1000)return {hangup:false};
 const now=Date.now();
 await d.prepare(`INSERT OR IGNORE INTO replacement_required_hits(call_id,phone,phrase,seconds,at,blocked)
  SELECT id,'',?,?,?,0 FROM replacement_calls WHERE id=? AND direction='to_client' AND claimed_at>=?
  AND EXISTS(SELECT 1 FROM settings WHERE id='masked-stop-words' AND json_extract(data,'$.revision')=?)`)
  .bind(p.phrase,config.required.seconds,new Date(now).toISOString(),p.callId,new Date(now-32*60000).toISOString(),config.revision).run();
 return {hangup:false};
}

export async function recordMissingWord(d:ActivityDb,p:Hit&{answered:number;seconds:number}){
 const config=await stopRules(d);
 const now=Date.now();
 if(config.mode!=='required'||config.revision!==p.revision||!config.required.words.length||
    config.required.seconds!==p.seconds||!Number.isSafeInteger(p.answered)||
    (p.answered+p.seconds)*1000>now||p.answered*1000<now-1801000)return {hangup:false};
 return recordHit(d,p,config.required.block,p.seconds,p.answered);
}

async function recordHit(d:ActivityDb,p:Hit,block:boolean,value:string|number,answered?:number){
 const required=typeof value==='number';
 const table=required?'replacement_required_hits':'replacement_stop_hits';
 const call=await d.prepare("SELECT caller_number,claimed_at,ended_at FROM replacement_calls WHERE id=? AND direction='to_client'").bind(p.callId).first();
 if(!call||required&&(call.ended_at||Date.parse(call.claimed_at)>(answered!+1)*1000))return {hangup:false};
 const phone=normalizePhone(call.caller_number).slice(1);
 const now=Date.now();
 // One row is both the history entry and the block. Retry cannot restore a revoked block.
 await d.prepare(`INSERT OR IGNORE INTO ${table}(call_id,phone,${required?'seconds':'phrase'},at,blocked)
  SELECT id,?,?,?,? FROM replacement_calls WHERE id=? AND direction='to_client' AND claimed_at>=?
  ${required?'AND ended_at IS NULL':''}
  AND EXISTS(SELECT 1 FROM settings WHERE id='masked-stop-words' AND json_extract(data,'$.revision')=?)`)
  .bind(phone,value,new Date(now).toISOString(),Number(block),p.callId,new Date(now-32*60000).toISOString(),p.revision).run();
 const hit=await d.prepare(`SELECT blocked,released_at FROM ${table} WHERE call_id=?`).bind(p.callId).first();
 return {hangup:!!hit?.blocked&&!hit.released_at};
}
