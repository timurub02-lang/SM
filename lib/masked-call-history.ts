import type {ActivityDb} from './activity-store.ts';

export type MaskedCall={id:string;order_id:string;number:string;caller_number:string;claimed_at:string;bill_seconds:number|null;recording:number};
export const callRanges={all:'Все звонки',short:'1–59 сек',medium:'60–119 сек',long:'120 сек и более'} as const;
export type CallRange=keyof typeof callRanges;
const secondsWhere:Record<CallRange,string>={
 all:'1',short:'c.bill_seconds BETWEEN 1 AND 59',medium:'c.bill_seconds BETWEEN 60 AND 119',long:'c.bill_seconds>=120'
};
export async function maskedCallHistory(d:ActivityDb,now:number,details?:{query:string;range:CallRange;offset:number}){
 const day=new Date(now+3*3600000).toISOString().slice(0,10);
 const start=Date.parse(day+'T00:00:00+03:00');
 const dayBounds=[new Date(start).toISOString(),new Date(start+86400000).toISOString()];
 const today="c.direction='to_client' AND c.claimed_at>=? AND c.claimed_at<?";
 if(!details)return d.prepare('SELECT COUNT(*) AS total, COUNT(CASE WHEN c.bill_seconds>60 THEN 1 END) AS long FROM replacement_calls c WHERE '+today).bind(...dayBounds).first();
 const {query,range,offset}=details;
 const where=(query?"c.direction='to_client' AND instr(upper(c.order_id),upper(?))>0":today)+' AND '+secondsWhere[range];
 const rows=(await d.prepare(`SELECT c.id,c.order_id,a.number,c.caller_number,c.claimed_at,c.bill_seconds,c.recording
  FROM replacement_calls c LEFT JOIN replacement_assignments a ON a.id=c.assignment_id
  WHERE ${where} ORDER BY c.claimed_at DESC,c.id DESC LIMIT 31 OFFSET ?`).bind(...(query?[query]:dayBounds),offset).all()).results;
 return {rows:rows.slice(0,30),more:rows.length>30};
}
