import type {SkEmployeeReport} from './skorozvon-report.ts';
export function reportError(error:unknown){const message=error instanceof Error?error.message:'';return /^(Скорозвон|Сначала|Проверьте|Проект|Список|Отчёт|Укажите|Некорректная|Выберите)/.test(message)?message:'Не удалось загрузить отчёт. Повторите позже';}
export function streamReport(run:(signal:AbortSignal,publish:(report:SkEmployeeReport)=>Promise<void>)=>Promise<SkEmployeeReport>){
 const abort=new AbortController(),encoder=new TextEncoder();let timer:ReturnType<typeof setInterval>|undefined;
 const body=new ReadableStream<Uint8Array>({start(controller){
  const send=(v:unknown)=>{if(!abort.signal.aborted)controller.enqueue(encoder.encode(JSON.stringify(v)+'\n'));};
  send({loading:true});timer=setInterval(()=>send({loading:true}),5000);
  void run(abort.signal,async result=>send({result})).then(result=>send({result})).catch(error=>{if(!abort.signal.aborted)send({error:reportError(error)});}).finally(()=>{clearInterval(timer);if(!abort.signal.aborted)controller.close();});
 },cancel(){abort.abort();clearInterval(timer);}});
 return new Response(body,{headers:{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'}});
}
export async function parseReportStream(response:Response,onResult?:(report:SkEmployeeReport)=>void):Promise<SkEmployeeReport>{
 if(!response.body)throw Error('Не удалось получить отчёт');
 const reader=response.body.getReader(),decoder=new TextDecoder();let pending='';let result:SkEmployeeReport|undefined;
 try{for(;;){const {value,done}=await reader.read();pending+=decoder.decode(value,{stream:!done});let i;while((i=pending.indexOf('\n'))>=0){const line=pending.slice(0,i);pending=pending.slice(i+1);if(!line.trim())continue;const message=JSON.parse(line);if(message.error)throw Error(message.error);if(message.result){result=message.result;onResult?.(message.result);}}if(done)break;}if(!result||pending.trim())throw Error('Загрузка прервалась. Повторите отчёт');return result;}finally{await reader.cancel();reader.releaseLock();}
}
