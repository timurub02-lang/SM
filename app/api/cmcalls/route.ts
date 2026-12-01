import {z} from 'zod';
import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {cmDashboard,createCMProject,saveCMSchedule,previewCMProject,loadCMProject,controlCMProject} from '@/lib/cmcalls-projects';
async function allowed(req:Request){
 if(!await getChatGPTUser())return false;
 const row=await db().prepare('SELECT data FROM employees WHERE id=?').bind(new URL(req.url).searchParams.get('actorId')||'').first<{data:string}>();
 return !!row&&JSON.parse(row.data).role==='admin';
}
const input=z.discriminatedUnion('action',[
 z.object({action:z.literal('control'),id:z.uuid(),operation:z.enum(['start','pause','clear','delete']),revision:z.uuid(),requestId:z.uuid(),confirmed:z.boolean().optional()}),
 z.object({action:z.literal('create'),project:z.unknown()}),
 z.object({action:z.literal('preview'),id:z.uuid(),schedule:z.unknown()}),
 z.object({action:z.literal('save'),id:z.uuid(),schedule:z.unknown(),revision:z.uuid()}),
 z.object({action:z.literal('load'),id:z.uuid(),revision:z.uuid(),requestId:z.uuid(),confirmed:z.literal(true)})
]);
async function handle(req:Request){
 if(!await allowed(req))return Response.json({error:'CMCalls доступен только администратору'},{status:403});
 try{
  if(req.method==='GET')return Response.json(await cmDashboard(db()));
  if(req.headers.get('sec-fetch-site')==='cross-site')return Response.json({error:'Запрос отклонён'},{status:403});
  const p=input.parse(await req.json());
  if(p.action==='control'){if(['clear','delete'].includes(p.operation)&&p.confirmed!==true)throw Error('Подтвердите действие');return Response.json(await controlCMProject(db(),p.id,p.operation,p.revision,p.requestId,new URL(req.url).searchParams.get('actorId')||''));}
  if(p.action==='preview'){const {rows,...preview}=await previewCMProject(db(),p.id,p.schedule);return Response.json(preview);}
  if(p.action==='save')return Response.json(await saveCMSchedule(db(),p.id,p.schedule,p.revision));
  if(p.action==='load'){if(p.confirmed!==true)throw Error('Подтвердите загрузку');return Response.json(await loadCMProject(db(),p.id,p.revision,p.requestId));}
  if(p.action==='create')return Response.json({project:await createCMProject(db(),p.project)});
  return Response.json({error:'Неизвестное действие'},{status:400});
 }catch(e){return Response.json({error:e instanceof z.ZodError?'Проверьте поля проекта':e instanceof Error?e.message:'Не удалось сохранить проект'},{status:400});}
}
export const GET=authenticated(handle);
export const POST=authenticated(handle);
