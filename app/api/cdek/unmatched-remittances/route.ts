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
 const reviewed=await d.prepare("SELECT data FROM settings WHERE id='cdek-unmatched-reviewed-paid'").first<{data:string}>();
 const hidden=new Set<string>(reviewed?JSON.parse(reviewed.data).map((r:{receipt:string})=>r.receipt):[]);
 // The archive stores payout membership by order number. A waybill link alone is not proof of payout.
 const found=await d.prepare(`WITH paid_ids AS (
   SELECT CAST(h.value->>'$.externalId' AS TEXT) AS external_id FROM settings s,json_each(s.data,'$.orders') h WHERE s.id='premium-paid-history'
   UNION
   SELECT CAST(o.value->>'$.externalId' AS TEXT) FROM settings s,json_each(s.data,'$.periods') p,json_each(p.value,'$.orders') o
    WHERE s.id='premium-ledger' AND p.value->>'$.status'='paid'
 )
 SELECT u.receipt FROM cdek_unmatched_remittances u
 LEFT JOIN cdek_archive_waybills a ON a.tracking=u.tracking AND a.amount_cents=u.receipt->>'$.collectedCents'
 WHERE u.payment_date >= ? AND (a.external_id IS NULL OR NOT EXISTS (SELECT 1 FROM paid_ids WHERE paid_ids.external_id=a.external_id))
 ORDER BY u.payment_date DESC,u.receipt`).bind('2026-10-01').all<{receipt:string}>();
 const visible=found.results.filter(r=>!hidden.has(r.receipt)),total=visible.length;
 const rows=visible.slice(page*50,(page+1)*50);
 return Response.json({total,rows:rows.map(r=>JSON.parse(r.receipt) as CdekRemittance)},{headers:{'Cache-Control':'no-store'}});
});
