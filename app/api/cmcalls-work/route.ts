import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {cmPendingWork,cmOwnWork,cmSaveResult,cmNewOrder,cmCallbacks,cmCloseCallback} from '@/lib/cmcalls-work';
import {workspaceBootstrap} from '@/lib/crm-workspace-read';
import {z} from 'zod';
const headers={'Cache-Control':'no-store'};
async function actor(){const e=(await getChatGPTUser())?.employee;if(!e||e.role!=='operator'||!e.cmcallsAccess||e.dismissedAt)throw Error('Доступ CMCalls выключен');return e;}
export const GET=authenticated(async(req:Request)=>{
 try{const e=await actor(),d=db(),params=new URL(req.url).searchParams;
 if(!params.has('callId'))return Response.json({work:await cmPendingWork(d,e.id),callbacks:await cmCallbacks(d,e.id)},{headers});
 const w=await cmOwnWork(d,e.id,params.get('callId')||'');if(w.finished_at&&!(await cmCallbacks(d,e.id)).some((r:any)=>r.call_id===w.call_id))throw Error('Обработка завершена');
 const row=await d.prepare('SELECT data,version FROM clients WHERE id=?').bind(w.client_id).first();if(!row)throw Error('Клиент не найден');
 const c={...JSON.parse(String(row.data)),version:row.version};
 const owner=c.owner?await d.prepare('SELECT data FROM employees WHERE id=?').bind(c.owner).first():null;
 const staff=[e,...(owner?[JSON.parse(String(owner.data))]:[])].map(v=>({id:v.id,name:v.name,login:v.login,role:v.role,department:v.department,salary:0,bonus:0}));
 // This temporary grant exposes only the assigned client, never another employee's order editor.
 const orders=(await d.prepare('SELECT data FROM orders WHERE client_id=?').bind(c.id).all()).results.map(r=>JSON.parse(String(r.data))).map(o=>({id:o.id,clientId:c.id,manager:o.manager,status:o.status,createdAt:o.createdAt,updatedAt:o.updatedAt,items:o.items,version:o.version,comment:'',reason:'',contact:'none',due:'',round:o.round,extra:o.extra}));
 return Response.json({...await workspaceBootstrap(d,e),clients:[{...c,legacyOrderHistory:undefined}],orders,employees:staff,events:[]},{headers});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Карточка недоступна'},{status:403,headers});}
});
export const POST=authenticated(async(req:Request)=>{
 try{const e=await actor(),p=z.object({action:z.enum(['result','order','callbackDone']),callId:z.uuid(),result:z.string().optional(),due:z.string().optional(),actorId:z.string().optional()}).strict().parse(await req.json());
 const data=p.action==='callbackDone'?await cmCloseCallback(db(),e.id,p.callId):p.action==='order'?await cmNewOrder(db(),e.id,p.callId):await cmSaveResult(db(),e.id,p.callId,p);
 return Response.json(data||{ok:true},{headers});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Не удалось сохранить результат'},{status:409,headers});}
});
