import type {Employee} from './crm.ts';

type Identity=Pick<Employee,'login'|'name'|'alias'|'skLogin'>;
export function identityKey(value?:string){
 return (value??'').normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase();
}
export function archivedMatches(staff:Employee[],candidate:Identity){
 const fields=['name','alias','login','skLogin'] as const;
 return staff.filter(row=>row.dismissedAt&&fields.some(k=>{
  const value=identityKey(candidate[k]);
  return value&&value===identityKey(row[k]);
 }));
}
export function dismissalDate(e:Employee){
 return new Date(e.dismissedAt!).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'});
}
export function checkEmployeeIdentity(staff:Employee[],candidate:Identity,existing:Employee|undefined,admin:boolean){
 const fields={login:'Логин CRM',name:'ФИО',alias:'Псевдоним',skLogin:'ФИО в Скорозвоне'};
 for(const field of Object.keys(fields) as (keyof Identity)[]){
  const key=identityKey(candidate[field]);
  if(!key)continue;
  // Do not block unrelated edits to old records. Restoration checks every field.
  if(existing&&!existing.dismissedAt&&key===identityKey(existing[field]))continue;
  const matches=staff.filter(e=>e.id!==existing?.id&&identityKey(e[field])===key);
  const conflict=matches.find(e=>!e.dismissedAt)??(field==='login'||field==='name'&&!existing?matches[0]:undefined);
  if(!conflict)continue;
  const who=admin?' — '+conflict.name+' ('+conflict.login+')':'';
  if(conflict.dismissedAt){
   const hint=admin?'Откройте «Команда → Уволенные сотрудники» и восстановите карточку.':'Для восстановления обратитесь к администратору.';
   throw Error(fields[field]+' уже в архиве'+who+'. Дата увольнения '+dismissalDate(conflict)+'. '+hint);
  }
  throw Error(fields[field]+' уже используется'+who+'.');
 }
}
