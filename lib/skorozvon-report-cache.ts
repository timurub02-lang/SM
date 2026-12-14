import type {ActivityDb} from './activity-store.ts';
import type {SkReportCall} from './skorozvon-report.ts';
export type ReportSnapshot={calls:(SkReportCall&{resultName:string})[];through:number};
export class ReportSnapshotUnavailable extends Error {}
export async function savedReportCalls(d:ActivityDb,key:string):Promise<ReportSnapshot>{
 const exists=await d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sk_report_snapshots'").first();
 const row=exists?await d.prepare('SELECT data FROM sk_report_snapshots WHERE cache_key=?').bind(key).first():null;
 if(!row?.data)throw new ReportSnapshotUnavailable();
 return JSON.parse(row.data);
}
const freshness=5*60000,leaseMs=90000,maxBytes=16*1024*1024;
export async function cachedReportCalls(d:ActivityDb,key:string,load:(renew:()=>Promise<void>)=>Promise<ReportSnapshot>,onCached:((value:ReportSnapshot)=>Promise<void>)|undefined,signal?:AbortSignal,clock=Date.now,pause=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms)),auto=false):Promise<ReportSnapshot>{
 signal?.throwIfAborted();
 await d.prepare("CREATE TABLE IF NOT EXISTS sk_report_snapshots(cache_key TEXT PRIMARY KEY,data TEXT,updated_at INTEGER NOT NULL DEFAULT 0,lease_token TEXT NOT NULL DEFAULT '',lease_until INTEGER NOT NULL DEFAULT 0)").run();
 const read=()=>d.prepare('SELECT data,updated_at,lease_token,lease_until FROM sk_report_snapshots WHERE cache_key=?').bind(key).first();
 let row=await read();
 if(row?.data){
  const saved=JSON.parse(row.data);
  // through is one minute behind the start of the provider request.
  if(auto?clock()-saved.through<660000:clock()-row.updated_at<freshness)return saved;
 }
 if(row?.data&&onCached)await onCached(JSON.parse(row.data));
 signal?.throwIfAborted();
 await d.prepare('INSERT OR IGNORE INTO sk_report_snapshots(cache_key) VALUES(?)').bind(key).run();
 const token=crypto.randomUUID();
 const claim=await d.prepare('UPDATE sk_report_snapshots SET lease_token=?,lease_until=? WHERE cache_key=? AND lease_until<=?').bind(token,clock()+leaseMs,key,clock()).run();
 if(!claim.meta.changes){
  const previous=row?.updated_at||0;
  for(;;){signal?.throwIfAborted();row=await read();if(row?.data&&row.updated_at>previous)return JSON.parse(row.data);if(!row||row.lease_until<=clock())throw Error('Скорозвон: обновление отчёта прервано. Повторите запрос');await pause(1000);}
 }
 const renew=async()=>{signal?.throwIfAborted();const renewed=await d.prepare('UPDATE sk_report_snapshots SET lease_until=? WHERE cache_key=? AND lease_token=?').bind(clock()+leaseMs,key,token).run();if(!renewed.meta.changes)throw Error('Скорозвон: отчёт уже обновляется другим запросом');};
 try{
  const latest=await read();
  if(latest?.data&&latest.updated_at>(row?.updated_at||0)&&clock()-latest.updated_at<freshness)return JSON.parse(latest.data);
  const value=await load(renew);signal?.throwIfAborted();const data=JSON.stringify(value);
  if(new TextEncoder().encode(data).length<=maxBytes){
   const saved=await d.prepare('UPDATE sk_report_snapshots SET data=?,updated_at=? WHERE cache_key=? AND lease_token=?').bind(data,clock(),key,token).run();
   if(!saved.meta.changes)throw Error('Скорозвон: обновление отчёта прервано. Повторите запрос');
  }
  return value;
 }finally{
  await d.prepare("UPDATE sk_report_snapshots SET lease_token='',lease_until=0 WHERE cache_key=? AND lease_token=?").bind(key,token).run();
  // Keep eight inactive snapshots at most (each at most 16 MiB), and no entries older than a week.
  await d.prepare('DELETE FROM sk_report_snapshots WHERE lease_until<=? AND (updated_at<? OR cache_key NOT IN (SELECT cache_key FROM sk_report_snapshots ORDER BY updated_at DESC LIMIT 8))').bind(clock(),clock()-7*86400000).run();
 }
}
