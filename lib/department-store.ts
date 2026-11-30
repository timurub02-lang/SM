import {departments,departmentIdSchema} from './department-directory.ts';
import type {ActivityDb} from './activity-store.ts';

export async function departmentDirectory(d:ActivityDb):Promise<Record<string,string>>{
 const rows=await d.prepare("SELECT data FROM settings WHERE id GLOB 'team-department:*' ORDER BY id").all();
 const result={...departments};
 for(const row of rows.results){const prefix:string=JSON.parse(row.data);result[prefix]=prefix;}
 return result;
}

export async function createDepartment(d:ActivityDb,input:string){
 const prefix=input.trim().toUpperCase().replace(/_+$/,'')+'_';
 if(!departmentIdSchema.safeParse(prefix).success)throw Error('Введите префикс до 30 символов из букв, цифр, дефиса или подчёркивания');
 if(Object.values(departments).includes(prefix))throw Error('Такой отдел уже существует');
 const result=await d.prepare('INSERT INTO settings(id,data) VALUES(?,?) ON CONFLICT(id) DO NOTHING').bind('team-department:'+prefix,JSON.stringify(prefix)).run();
 if(!result.meta.changes)throw Error('Такой отдел уже существует');
 return prefix;
}
