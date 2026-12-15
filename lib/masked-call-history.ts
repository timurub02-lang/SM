import type {ActivityDb} from './activity-store.ts';

export type MaskedCall={required_seconds:number|null;identified:number|null;phrase:string|null;blocked:number|null;released_at:string|null;id:string;order_id:string;number:string;caller_number:string;claimed_at:string;bill_seconds:number|null;recording:number};
export const callRanges={all:'Все звонки',short:'1–59 сек',medium:'60–119 сек',long:'120 сек и более',stop:'Стоп-слова',required:'Без нужных слов',found:'Слово найдено'} as const;
export type CallRange=keyof typeof callRanges;
export type MaskedCallPage={rows:MaskedCall[];more:boolean;counts:Record<CallRange,number>;hourCounts?:{total:number;long:number}};
const overMinute="c.bill_seconds>60";
const secondsWhere:Record<CallRange,string>={
 all:'1',short:'c.bill_seconds BETWEEN 1 AND 59',medium:'c.bill_seconds BETWEEN 60 AND 119',long:'c.bill_seconds>=120',stop:'c.phrase IS NOT NULL AND c.required_seconds IS NULL',required:'c.required_seconds IS NOT NULL AND c.phrase IS NULL',found:'c.required_seconds IS NOT NULL AND c.phrase IS NOT NULL'
};
const hourMs=3600000;
export type MaskedCallSummary={total:number;long:number;alert:boolean;currentHour:number;hours:{total:number;long:number}[]};
async function maskedCallSummary(d:ActivityDb,start:number,now:number):Promise<MaskedCallSummary>{
 // The last long call clears an earlier alert, including one raised on a previous day.
 const until=new Date(now).toISOString();
 const {results}=await d.prepare(`SELECT substr(claimed_at,1,13) AS hour,COUNT(*) AS total,
  COUNT(*) FILTER (WHERE bill_seconds>60) AS long FROM replacement_calls
  WHERE direction='to_client' AND claimed_at<=? AND claimed_at>=min(?,coalesce((
   SELECT claimed_at FROM replacement_calls WHERE direction='to_client' AND bill_seconds>60 AND claimed_at<=?
   ORDER BY claimed_at DESC LIMIT 1),''))
  GROUP BY hour ORDER BY hour`).bind(until,new Date(start).toISOString(),until).all();
 const currentHour=Math.floor((now-start)/hourMs);
 const hours=Array.from({length:24},()=>({total:0,long:0}));
 let total=0,long=0,alert=false,previousShortHour=-Infinity;
 for(const row of results){
  const hour=Math.round((Date.parse(row.hour+':00:00Z')-start)/hourMs);
  if(hour>=0){hours[hour]={total:row.total,long:row.long};total+=row.total;long+=row.long;}
  if(row.long){alert=false;previousShortHour=-Infinity;}
  else if(hour<currentHour){
   if(hour===previousShortHour+1)alert=true;
   previousShortHour=hour;
  }
 }
 return {total,long,alert,currentHour,hours};
}
export async function maskedCallHistory(d:ActivityDb,now:number,details?:{query:string;range:CallRange;offset:number;hour?:number;longOnly?:boolean;archive?:boolean}){
 const day=new Date(now+3*3600000).toISOString().slice(0,10);
 const start=Date.parse(day+'T00:00:00+03:00');
 const today="c.direction='to_client' AND c.claimed_at>=? AND c.claimed_at<?";
 if(!details)return maskedCallSummary(d,start,now);
 const {query,range,offset,hour,longOnly}=details;
 const from=start+(hour??0)*hourMs;
 const bounds=[new Date(from).toISOString(),new Date(from+(hour===undefined?24:1)*hourMs).toISOString()];
 const archive=details.archive&&!query&&hour===undefined&&(range==='stop'||range==='required'||range==='found');
 const scope=archive?"c.direction='to_client' AND h.call_id IS NOT NULL":query?"c.direction='to_client' AND instr(upper(c.order_id),upper(?))>0":today;
 const {results}=await d.prepare(`WITH scoped AS NOT MATERIALIZED (SELECT c.*,h.phone<>'' AS identified,h.phrase,h.seconds AS required_seconds,h.blocked,h.released_at FROM replacement_calls c LEFT JOIN replacement_rule_hits h ON h.call_id=c.id WHERE ${scope}),
  counts AS (SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE ${overMinute}) AS over_minute, COUNT(*) FILTER (WHERE ${secondsWhere.short}) AS short,
   COUNT(*) FILTER (WHERE ${secondsWhere.medium}) AS medium, COUNT(*) FILTER (WHERE ${secondsWhere.long}) AS long, COUNT(*) FILTER (WHERE ${secondsWhere.stop}) AS stop, COUNT(*) FILTER (WHERE ${secondsWhere.required}) AS required, COUNT(*) FILTER (WHERE ${secondsWhere.found}) AS found FROM scoped c),
  page AS (SELECT c.id,c.order_id,a.number,c.caller_number,c.claimed_at,c.bill_seconds,c.recording,c.identified,c.required_seconds,c.phrase,c.blocked,c.released_at
   FROM scoped c LEFT JOIN replacement_assignments a ON a.id=c.assignment_id
   WHERE ${longOnly?overMinute:secondsWhere[range]} ORDER BY c.claimed_at DESC,c.id DESC LIMIT 31 OFFSET ?)
  SELECT counts.*,page.* FROM counts LEFT JOIN page ON 1 ORDER BY page.claimed_at DESC,page.id DESC`)
  .bind(...(archive?[]:query?[query]:bounds),offset).all();
 // The aggregate also supplies the counts when the selected page has no calls.
 const {total,short,medium,long,stop,required,found}=results[0];
 const rows=results.filter((row:MaskedCall)=>row.id).slice(0,30).map(({id,order_id,number,caller_number,claimed_at,bill_seconds,recording,identified,required_seconds,phrase,blocked,released_at}:MaskedCall)=>
  ({id,order_id,number,caller_number,claimed_at,bill_seconds,recording,identified,required_seconds,phrase,blocked,released_at}));
 return {rows,more:results.length>30,counts:{all:total,short,medium,long,stop,required,found},...(hour===undefined?{}:{hourCounts:{total,long:results[0].over_minute}})} satisfies MaskedCallPage;
}
