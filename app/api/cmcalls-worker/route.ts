import {timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {db} from '@/lib/db';
import {readLimitedText} from '@/lib/request-body';
import {initCMCalls} from '@/lib/cmcalls-projects';
import {cmManifest,cmClaim,cmAuthorize,cmEvent} from '@/lib/cmcalls-dispatch';
export async function POST(req:Request){
 const secret=process.env.CMCALLS_WORKER_TOKEN||'',got=(req.headers.get('authorization')||'').replace(/^Bearer /,'');
 if(secret.length<32||Buffer.byteLength(got)!==Buffer.byteLength(secret)||!timingSafeEqual(Buffer.from(got),Buffer.from(secret)))return Response.json({error:'Forbidden'},{status:403});
 try{
  const p=z.object({instanceId:z.uuid(),action:z.enum(['heartbeat','claim','authorize','event']),data:z.unknown().optional()}).strict().parse(JSON.parse(await readLimitedText(req,65536)));
  if(p.instanceId!==process.env.CMCALLS_INSTANCE_ID)return Response.json({error:'Forbidden'},{status:403});
  const d=db();await initCMCalls(d);
  if(p.action==='heartbeat')return Response.json(await cmManifest(d,p.data));
  if(p.action==='claim')return Response.json({command:await cmClaim(d,p.instanceId)});
  if(p.action==='authorize')return Response.json({authorized:await cmAuthorize(d,z.uuid().parse(p.data),p.instanceId)});
  await cmEvent(d,p.data,p.instanceId);return Response.json({ok:true});
 }catch{return Response.json({error:'CMCalls request rejected'},{status:400});}
}
