import type {ActivityDb} from './activity-store.ts';
import type {Order} from './crm.ts';
import {orderKey} from './premium-ledger.ts';
import {orderFinancialGroup} from './order-premium-stage.ts';

export async function premiumReleaseGroups(d:ActivityDb,stages:Record<string,Order['premiumStage']>){
 const groups:Record<string,string[]>={};
 if(!await d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='replacement_assignments'").first())return groups;
 const rows=await d.prepare(`SELECT a.id,o.data FROM replacement_assignments a JOIN orders o ON o.id=a.order_id
  WHERE a.released_at IS NULL AND json_extract(o.data,'$.status')='redeemed'`).all();
 for(const row of rows.results){
  const order=JSON.parse(row.data) as Order;
  const group=orderFinancialGroup({...order,premiumStage:stages[orderKey(order)]});
  if(group.id==='accrued'||group.id==='premium_paid')(groups[group.label]??=[]).push(row.id);
 }
 return groups;
}
export function premiumReleaseStatements(d:ActivityDb,groups:Record<string,string[]>){
 return Object.entries(groups).map(([reason,ids])=>d.prepare(`UPDATE replacement_assignments
  SET released_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), connected=0, release_reason=?
  WHERE released_at IS NULL AND id IN (SELECT value FROM json_each(?))
  AND EXISTS (SELECT 1 FROM orders o WHERE o.id=replacement_assignments.order_id
   AND json_extract(o.data,'$.status')='redeemed' AND NOT coalesce(json_extract(o.data,'$.zvd'),0))`).bind('CRM: '+reason,JSON.stringify(ids)));
}
