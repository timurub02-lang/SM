import {authenticated} from '@/lib/api-auth';
import {db} from '@/lib/db';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {readSkEmployeeReport,readSkReportProjects} from '@/lib/skorozvon-report-reader';
import {ReportSnapshotUnavailable} from '@/lib/skorozvon-report-cache';
import {streamReport} from '@/lib/skorozvon-report-stream';
import type {Employee} from '@/lib/crm';
export const dynamic='force-dynamic';
async function get(req:Request){
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 const q=new URL(req.url).searchParams,d=db(),row=await d.prepare('SELECT data FROM employees WHERE id=?').bind(q.get('actorId')||'').first<{data:string}>();
 const actor=row?JSON.parse(row.data) as Employee:null;
 if(!actor||!['admin','department_head'].includes(actor.role))return Response.json({error:'Недостаточно прав'},{status:403});
 if(q.get('stream')==='1')return streamReport((signal,publish)=>readSkEmployeeReport(d,actor,q.get('from')||'',q.get('to')||'',q.get('project')||'all',fetch,signal,publish,false,q.get('auto')==='1'));
 try{if(q.get('part')==='projects')return Response.json({projects:await readSkReportProjects(d,actor)},{headers:{'Cache-Control':'no-store'}});
 return Response.json(await readSkEmployeeReport(d,actor,q.get('from')||'',q.get('to')||'',q.get('project')||'all',fetch,req.signal,undefined,q.get('part')==='saved'),{headers:{'Cache-Control':'no-store'}});}
 catch(e){if(e instanceof ReportSnapshotUnavailable)return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});const message=e instanceof Error?e.message:'';return Response.json({error:/^(Скорозвон|Сначала|Проверьте|Проект|Список|Отчёт|Укажите|Некорректная|Выберите)/.test(message)?message:'Не удалось загрузить отчёт. Повторите позже'},{status:message==='Проект недоступен'?403:400,headers:{'Cache-Control':'no-store'}});}
}
export const GET=authenticated(get);
