import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {cmActivity} from '@/lib/cmcalls-activity';
export const GET=authenticated(async()=>{
 if((await getChatGPTUser())?.employee?.role!=='admin')return Response.json({error:'Доступно только администратору'},{status:403});
 return Response.json(await cmActivity(db()),{headers:{'Cache-Control':'no-store'}});
});
