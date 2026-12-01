import {z} from 'zod';
import {authenticated} from '@/lib/api-auth';
import {db} from '@/lib/db';
import {initCMDispatch,cmEndpoint} from '@/lib/cmcalls-dispatch';
async function handle(req:Request){
 const d=db(),id=new URL(req.url).searchParams.get('actorId')||'';
 const row=await d.prepare("SELECT e.data FROM employees e JOIN auth_accounts a ON a.employee_id=e.id AND a.enabled=1 WHERE e.id=?").bind(id).first<{data:string}>();
 const e=row?JSON.parse(row.data):null;
 if(!e||e.role!=='operator'||e.cmcallsAccess!==true||e.dismissedAt||!['M','J'].includes(e.baseAccess))return Response.json({error:'Доступ CMCalls выключен'},{status:403});
 await initCMDispatch(d);
 if(req.method==='POST'){
  const p=z.object({state:z.enum(['ready','break']),actorId:z.string().optional()}).strict().safeParse(await req.json());
  if(!p.success)return Response.json({error:'Неверное состояние'},{status:400});
  await d.prepare("INSERT INTO cmcalls_agents(employee_id,state,seen_at) VALUES(?,?,?) ON CONFLICT(employee_id) DO UPDATE SET state=excluded.state,seen_at=excluded.seen_at").bind(id,p.data.state,Date.now()).run();
 }
 const active=await d.prepare('SELECT id,project_id,client_id,state FROM cmcalls_attempts WHERE employee_id=? AND closed_at IS NULL').bind(id).first();
 const state=await d.prepare('SELECT state,seen_at FROM cmcalls_agents WHERE employee_id=?').bind(id).first();
 return Response.json({state:active?'busy':state?.state||'break',base:e.baseAccess,endpoint:cmEndpoint(id),call:active});
}
export const GET=authenticated(handle);
export const POST=authenticated(handle);
