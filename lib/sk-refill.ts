import {normalizedPhone} from './base-distribution.ts';
import {skorozvonToken} from './skorozvon.ts';

export async function refillExclusions(project:string,credentials:Parameters<typeof skorozvonToken>[0],request:typeof fetch){
 const token=await skorozvonToken(credentials,request);
 const deadline=AbortSignal.timeout(90000);
 async function get(path:string){
  const res=await request('https://api.skorozvon.ru/api/v2/'+path,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:deadline});
  if(!res.ok)throw Error('СК не вернул остаток проекта: '+res.status);
  return await res.json() as {id?:number;data:{id:number;phones:string|string[]}[];pagination:{page:number;total:number}};
 }
 const stats=await get('call_projects/'+project+'/statistic');
 if(String(stats?.id)!==project)throw Error('Проект СК не подтверждён');
 const phones=new Set<string>();
 async function scan(state:'uploaded'|'called'){
  const seen=new Set<string>();
  for(let page=1;page<=1000;page++){
   const {data,pagination}=await get('leads?call_project_id='+project+'&case_state='+state+'&order[column]=leads.id&order[direction]=asc&length=100&page='+page);
   if(!Array.isArray(data)||!Number.isSafeInteger(pagination?.total)||pagination.total<0||pagination.page!==page)throw Error('Не удалось проверить остаток СК');
   if(state==='uploaded'&&pagination.total>500)return false;
   if(!data.length&&seen.size!==pagination.total)throw Error('Неполный список СК');
   for(const row of data){
    if(!row.id||seen.has(String(row.id)))throw Error('СК повторил контакт');
    seen.add(String(row.id));
    const numbers=Array.isArray(row.phones)?row.phones:String(row.phones||'').split(',');
    if(!numbers.length)throw Error('Нет номера СК');
    for(const n of numbers){
     const phone=normalizedPhone(n);
     if(!phone)throw Error('Не удалось проверить телефон СК');
     phones.add(phone);
    }
   }
   if(seen.size===pagination.total)return true;
  }
  throw Error('Не удалось получить весь список СК');
 }
 if(!await scan('uploaded'))return null;
 await scan('called');
 return await scan('uploaded')?phones:null;
}
