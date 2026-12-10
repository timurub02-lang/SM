import type {Employee} from './crm.ts';
import type {ActivityDb} from './activity-store.ts';

const viewerId='E-45fa4ec3-eac';
const headId='E-e6ff2801-067';
export function hasMnvFinanceAccess(employee?:Employee|null){
 return employee?.id===viewerId && employee.role==='purchasing';
}

export function financeReader(employee:Employee|undefined,staff:Employee[]){
 if(!hasMnvFinanceAccess(employee))return employee;
 return staff.find(person=>person.id===headId && person.role==='department_head' && person.department==='MNV_' && !person.dismissedAt);
}

export async function readFinanceReader(d:ActivityDb,id:string){
 const rows=await d.prepare('SELECT data FROM employees WHERE id IN (?,?)').bind(id,headId).all();
 const staff:Employee[]=rows.results.map((row:{data:string})=>JSON.parse(row.data));
 return financeReader(staff.find(person=>person.id===id),staff);
}
