import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {validDate} from '@/lib/redemption';
import {readHandoffReport} from '@/lib/redemption-handoff-stats';
export const dynamic='force-dynamic';
export const GET=authenticated(async req=>{
 const actor=(await getChatGPTUser())?.employee;
 if(!actor||!['admin','department_head','redemption'].includes(actor.role))return Response.json({error:'Недостаточно прав'},{status:403});
 const q=new URL(req.url).searchParams,from=q.get('from')||'',to=q.get('to')||'';
 if(!validDate(from)||!validDate(to)||from>to)return Response.json({error:'Проверьте период'},{status:400});
 return Response.json(await readHandoffReport(db(),from,to,actor),{headers:{'Cache-Control':'no-store'}});
});
