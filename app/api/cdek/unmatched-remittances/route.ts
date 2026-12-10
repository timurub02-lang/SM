import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {initCdekUnmatched} from '@/lib/cdek-unmatched';
import type {CdekRemittance} from '@/lib/cdek-remittance';
export const dynamic='force-dynamic';
export const GET=authenticated(async(req:Request)=>{
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 const q=new URL(req.url).searchParams,d=db();
 const actor=await d.prepare("SELECT json_extract(data,'$.role') role FROM employees WHERE id=?").bind(q.get('actorId')||'').first<{role:string}>();
 if(actor?.role!=='admin')return Response.json({error:'Доступно только администратору'},{status:403});
 const page=Number(q.get('page')||0);
 if(!Number.isSafeInteger(page)||page<0||page>100000)return Response.json({error:'Неверная страница'},{status:400});
 await initCdekUnmatched(d);
 // The archive stores payout membership by order number. A waybill link alone is not proof of payout.
 const found=await d.prepare(`WITH paid_orders AS MATERIALIZED (
   SELECT CAST(o.value->>'$.externalId' AS TEXT) AS external_id,
          CASE WHEN json_type(o.value,'$.amount') IN ('integer','real') AND o.value->>'$.amount'>0
                    AND NOT COALESCE(o.value->>'$.amountUnknown',0)
               THEN CAST(ROUND(100*(o.value->>'$.amount')) AS INTEGER) END AS amount_cents
   FROM settings s,json_each(s.data,'$.periods') p,json_each(p.value,'$.orders') o
   WHERE s.id='premium-ledger' AND p.value->>'$.status'='paid'
 ), paid_ids AS (
   SELECT CAST(h.value->>'$.externalId' AS TEXT) AS external_id FROM settings s,json_each(s.data,'$.orders') h WHERE s.id='premium-paid-history'
   UNION
   SELECT external_id FROM paid_orders
 ), reviewed AS (
   SELECT r.value->>'$.receipt' receipt,r.value->>'$.externalId' external_id
   FROM settings s,json_each(s.data) r WHERE s.id='cdek-unmatched-reviewed-paid'
 ), reviewed_links AS (
   SELECT receipt->>'$.slot' slot,receipt->>'$.tracking' tracking,receipt->>'$.collectedCents' collected,
          MIN(external_id) external_id
   FROM reviewed WHERE external_id IS NOT NULL
   GROUP BY slot,tracking,collected HAVING COUNT(DISTINCT external_id)=1
 )
 SELECT u.receipt FROM cdek_unmatched_remittances u
 LEFT JOIN cdek_archive_waybills a ON a.tracking=u.tracking AND (
   a.amount_cents=u.receipt->>'$.collectedCents' OR EXISTS (
     SELECT 1 FROM paid_orders p WHERE p.external_id=a.external_id AND p.amount_cents=u.receipt->>'$.collectedCents'
   )
 )
 LEFT JOIN reviewed_links v ON v.tracking=u.tracking AND v.slot=u.slot AND v.collected=u.receipt->>'$.collectedCents'
 WHERE u.payment_date >= ? AND u.receipt NOT IN (SELECT receipt FROM reviewed WHERE receipt IS NOT NULL)
   AND (a.external_id<>v.external_id OR NOT EXISTS (
     SELECT 1 FROM paid_ids WHERE external_id=COALESCE(a.external_id,v.external_id)
   ))
 ORDER BY u.payment_date DESC,u.receipt`).bind('2026-10-01').all<{receipt:string}>();
 const visible=found.results,total=visible.length;
 const rows=visible.slice(page*50,(page+1)*50);
 return Response.json({total,rows:rows.map(r=>JSON.parse(r.receipt) as CdekRemittance)},{headers:{'Cache-Control':'no-store'}});
});
