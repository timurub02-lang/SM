import {syncCdekRemittances} from '@/lib/cdek-remittance-sync';
import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {accountRowsWhere} from '@/lib/cdek-accounts';
import {registryDay,type BankRegistry} from '@/lib/cdek-bank-registry';
import {cdekFinanceAccounts} from '@/lib/cdek-finance';
export const dynamic='force-dynamic';
export const GET=authenticated(async(req:Request)=>{
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 const d=db(),q=new URL(req.url).searchParams;
 const actor=await d.prepare("SELECT json_extract(data,'$.role') role FROM employees WHERE id=?").bind(q.get('actorId')||'').first<{role:string}>();
 if(actor?.role!=='admin')return Response.json({error:'Доступно только администратору'},{status:403});
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow'}).format(new Date());
 const from=q.get('from')??today.slice(0,7)+'-01',to=q.get('to')??today;
 if(!registryDay.safeParse(from).success||!registryDay.safeParse(to).success||from>to)return Response.json({error:'Укажите корректный период'},{status:400});
 const accounts=await d.prepare(`SELECT CAST(substr(id,6) AS INTEGER) slot,COALESCE(json_extract(data,'$.name'),'Аккаунт '||substr(id,6)) name FROM settings WHERE ${accountRowsWhere}`).all<{slot:number;name:string}>();
 const records=await d.prepare("SELECT data FROM settings WHERE id LIKE 'cdek-bank-registry:%' AND json_extract(data,'$.date') BETWEEN ? AND ?").bind(from,to).all<{data:string}>();
 const registries=records.results.map(r=>JSON.parse(r.data) as BankRegistry);
 return Response.json({from,to,accounts:cdekFinanceAccounts(accounts.results,registries)},{headers:{'Cache-Control':'no-store'}});
});

export const POST=authenticated(async(req:Request)=>{
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 const d=db(),q=new URL(req.url).searchParams;
 const actor=await d.prepare("SELECT json_extract(data,'$.role') role FROM employees WHERE id=?").bind(q.get('actorId')||'').first<{role:string}>();
 if(actor?.role!=='admin')return Response.json({error:'Доступно только администратору'},{status:403});
 const {date}=await req.json() as {date:string};
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow'}).format(new Date());
 if(!registryDay.safeParse(date).success||date>today)return Response.json({error:'Укажите корректную дату не позднее сегодняшней'},{status:400});
 const result=await syncCdekRemittances(d,fetch,Date.now(),[date]);
 return Response.json({...result,...(result.failed?{error:result.errors.map(e=>e.name+' (аккаунт '+e.slot+'): '+e.message).join('; ')}:{})},{status:result.failed?502:200,headers:{'Cache-Control':'no-store'}});
});
