import {authenticated} from '@/lib/api-auth';
import {journalIdentity} from '@/lib/journal-author';
import {db} from '@/lib/db';
import {cashSchema,cashAuthorSchema} from '@/lib/cash';
import {readFinanceJournal} from '@/lib/finance-journal';
import {z} from 'zod';

export const dynamic='force-dynamic';
export const GET=authenticated(async req=>{
 const actor=journalIdentity.getStore();
 if(actor?.role!=='admin')return Response.json({error:'Журнал доступен только администратору'},{status:403});
 const q=new URL(req.url).searchParams;
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format(new Date());
 const parsed=z.object({
  area:z.enum(['premium','cash']),from:z.iso.date(),to:z.iso.date(),
  search:z.string().trim().max(120),page:z.coerce.number().int().min(0).max(100000)
 }).safeParse({area:q.get('area'),from:q.get('from')??today.slice(0,7)+'-01',to:q.get('to')??today,
  search:q.get('search')||'',page:q.get('page')||0});
 if(!parsed.success)return Response.json({error:'Проверьте параметры журнала'},{status:400});
 const {area,from,to,search,page}=parsed.data;
 const start=Date.parse(from+'T00:00:00+03:00'),end=Date.parse(to+'T00:00:00+03:00')+86400000;
 if(start>=end||end-start>93*86400000)return Response.json({error:'Выберите период от 1 до 93 дней'},{status:400});
 const d=db();
 if(area==='cash')await d.batch([d.prepare(cashSchema[0]),d.prepare(cashAuthorSchema)]);
 const data=await readFinanceJournal(d,area,new Date(start).toISOString(),new Date(end).toISOString(),search,page);
 return Response.json({...data,from,to},{headers:{'Cache-Control':'no-store'}});
});
