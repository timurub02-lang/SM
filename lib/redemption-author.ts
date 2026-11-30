import type {ActivityDb} from './activity-store.ts';

type Author = {author?:string; authorId?:string; authorRole?:string};
type Staff = {id:string; name:string; role:string; alias:string; login:string};

export async function redemptionAuthorLabel(db:ActivityDb){
 const {results:staff}=await db.prepare(`SELECT id, json_extract(data,'$.name') name,
  json_extract(data,'$.role') role, json_extract(data,'$.alias') alias,
  json_extract(data,'$.login') login FROM employees`).all();
 const byId=new Map<string,Staff>();
 const byName=new Map<string,Staff|null>();
 for(const person of staff as Staff[]){
  byId.set(person.id,person);
  byName.set(person.name,byName.has(person.name)?null:person);
 }
 return (row:Author)=>{
  if(!row.author)return '';
  if(row.authorId==='API'||row.authorId==='system')return row.author;
  const person=row.authorId?byId.get(row.authorId):byName.get(row.author);
  if((person?.role||row.authorRole)==='operator')return person?.alias?.trim()||person?.login||'Оператор';
  return row.author;
 };
}
