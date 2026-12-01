import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {createDepartment} from '@/lib/department-store';

export const POST=authenticated(async req=>{
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 const actorId=new URL(req.url).searchParams.get('actorId')||'';
 const d=db();
 const actor=await d.prepare("SELECT json_extract(data,'$.role') AS role FROM employees WHERE id=?").bind(actorId).first<{role:string}>();
 if(actor?.role!=='admin')return Response.json({error:'Отдел может создать администратор'},{status:403});
 const {prefix}=await req.json() as {prefix?:unknown};
 if(typeof prefix!=='string')return Response.json({error:'Введите префикс отдела'},{status:400});
 try{return Response.json({prefix:await createDepartment(d,prefix)},{status:201});}
 catch(e){return Response.json({error:e instanceof Error?e.message:'Не удалось создать отдел'},{status:400});}
});
