import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {validDate} from '@/lib/redemption';
import {readCostReport,costInputs,refreshCosts} from '@/lib/cdek-costs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const handle=(refresh:boolean)=>authenticated(async req=>{
 const actor=(await getChatGPTUser())?.employee;
 if(actor?.role!=='admin')return Response.json({error:'Недостаточно прав'},{status:403});
 const q=new URL(req.url).searchParams,from=q.get('from')||'',to=q.get('to')||'';
 if(!validDate(from)||!validDate(to)||from>to)return Response.json({error:'Проверьте период'},{status:400});
 if(!refresh)return Response.json(await readCostReport(db(),from,to),{headers:{'Cache-Control':'no-store'}});
 const offset=Number(q.get('offset')||0);if(!Number.isSafeInteger(offset)||offset<0)return Response.json({error:'Неверная позиция загрузки'},{status:400});
 const inputs=await costInputs(db(),from,to),batch=inputs.slice(offset,offset+3),result=await refreshCosts(db(),batch);
 return Response.json({...result,next:offset+batch.length,total:inputs.length},{headers:{'Cache-Control':'no-store'}});
});
export const GET=handle(false);
export const POST=handle(true);
