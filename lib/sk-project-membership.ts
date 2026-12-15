import {normalizePhone} from './crm.ts';
import {initBaseDispatch} from './base-dispatch.ts';
import type {ActivityDb as Db} from './activity-store.ts';
export type SkProjectMembership={projectId:string;leadId:string;checkedAt:string;jobId?:string};
type Target={callId:string;leadId:string;phone:string;name:string};
export async function checkSkProjectMembership(d:Db,target:Target,now:number){
 await initBaseDispatch(d);
 // A confirmed SK dispatch survives changes to the sheet's destination.
 const phone=normalizePhone(target.phone).replace(/\D/g,'');
 if(!phone)return {status:'not-found' as const};
 let found=await d.prepare(`SELECT j.id,j.project FROM client_phone_index p
 JOIN base_dispatch_items i ON i.client_id=p.client_id AND i.state='sent'
 JOIN base_dispatch_jobs j ON j.id=i.job_id
 WHERE p.phone=?
 ORDER BY i.updated_at DESC LIMIT 1`).bind(phone).first();
 // External dispatches can precede the client's first CRM card. Their verified
 // phone receipt remains evidence even when no canonical client exists yet.
 if(!found&&await d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='baza_dispatch_receipts'").first()){
  found=await d.prepare(`SELECT 'BD-BAZA-' || source_job_id id,project FROM baza_dispatch_receipts r
   WHERE phone=? ORDER BY verified_at DESC LIMIT 1`).bind(phone).first();
 }
 return found?{status:'found' as const,membership:{projectId:String(found.project),leadId:target.leadId,jobId:String(found.id),checkedAt:new Date(now).toISOString()}}:{status:'not-found' as const};
}
