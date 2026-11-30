import {authenticated} from '@/lib/api-auth';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {canViewReleaseHistory} from '@/lib/operator-release-access';
import {initOperatorReleaseHistory,operatorReleaseHistory} from '@/lib/operator-release-history';
export const dynamic='force-dynamic';
export const GET=authenticated(async()=>{
 const employee=(await getChatGPTUser())?.employee;
 if(!employee||!canViewReleaseHistory(employee))return Response.json({error:'Нет доступа'},{status:403});
 await initOperatorReleaseHistory(db());
 return Response.json({clients:await operatorReleaseHistory(db(),employee.id)},{headers:{'Cache-Control':'no-store'}});
});
