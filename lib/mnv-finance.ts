import type {Employee} from './crm.ts';
import type {ActivityDb} from './activity-store.ts';

import {managesMnvTeam} from './mnv-team.ts';
const headId='E-e6ff2801-067';
export function hasMnvFinanceAccess(employee?:Employee|null){
 return managesMnvTeam(employee);
}

export function isMnvFinanceHead(person:Employee){
 return person.id===headId && person.role==='department_head' && person.department==='MNV_' && !person.dismissedAt;
}

export function canEditMnvHeadPay(requester:Employee|undefined,person:Employee){
 return hasMnvFinanceAccess(requester)&&isMnvFinanceHead(person)&&person.leaderPremium?.model==='salary_bonus';
}

export function financeReader(employee:Employee|undefined,staff:Employee[]){
 if(!hasMnvFinanceAccess(employee))return employee;
 return staff.find(isMnvFinanceHead);
}

export async function readFinanceReader(d:ActivityDb,id:string){
 const rows=await d.prepare('SELECT data FROM employees WHERE id IN (?,?)').bind(id,headId).all();
 const staff:Employee[]=rows.results.map((row:{data:string})=>JSON.parse(row.data));
 return financeReader(staff.find(person=>person.id===id),staff);
}
