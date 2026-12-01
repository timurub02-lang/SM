import {z} from 'zod';
import {authenticated} from '@/lib/api-auth';
import {db} from '@/lib/db';
import {cmBrowserSession} from '@/lib/cmcalls-browser';
export const POST=authenticated(async(req:Request)=>{
 const d=db(),id=new URL(req.url).searchParams.get('actorId')||'';
 const row=await d.prepare('SELECT e.data FROM employees e JOIN auth_accounts a ON a.employee_id=e.id AND a.enabled=1 WHERE e.id=?').bind(id).first<{data:string}>();
 const e=row?JSON.parse(row.data):null;
 if(!e||e.role!=='operator'||e.cmcallsAccess!==true||e.dismissedAt||!['M','J'].includes(e.baseAccess))return Response.json({error:'Доступ CMCalls выключен'},{status:403});
 const p=z.object({action:z.enum(['connect','heartbeat','ready','break','disconnect']),token:z.string().max(64).default(''),actorId:z.string().optional()}).strict().safeParse(await req.json());
 if(!p.success)return Response.json({error:'Неверный запрос'},{status:400});
 try{return Response.json(await cmBrowserSession(d,id,p.data.action,p.data.token),{headers:{'Cache-Control':'no-store'}});}
 catch(e){return Response.json({error:e instanceof Error?e.message:'CMCalls недоступен'},{status:409,headers:{'Cache-Control':'no-store'}});}
});
