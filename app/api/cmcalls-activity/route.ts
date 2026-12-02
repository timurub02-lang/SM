import {canViewCMCalls} from '@/lib/cmcalls-access';
import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {cmActivity} from '@/lib/cmcalls-activity';
export const GET=authenticated(async()=>{
 const employee=(await getChatGPTUser())?.employee;
 if(!employee||!canViewCMCalls(employee))return Response.json({error:'Нет доступа к CMCalls'},{status:403});
 return Response.json(await cmActivity(db()),{headers:{'Cache-Control':'no-store'}});
});
