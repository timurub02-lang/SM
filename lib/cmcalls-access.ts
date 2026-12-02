import type {Employee} from './crm.ts';

// Desired access only: provisioning and project assignment are not triggered here.
export function prepareCMCallsAccess(actor:Employee|undefined,role:string,existing:Employee|undefined,requested:unknown):boolean {
 if(requested!==undefined&&typeof requested!=='boolean')throw Error('Неверное значение доступа CMCalls');
 const old=!!existing?.cmcallsAccess;
 if(actor?.role!=='admin'&&requested!==undefined&&requested!==old)throw Error('Доступ CMCalls настраивает администратор');
 if(requested===true&&(!existing||role!=='operator'))throw Error('Сначала сохраните сотрудника с ролью «Оператор»');
 return role==='operator'?(requested===undefined?old:requested as boolean):false;
}

export function canViewCMCalls(e:Pick<Employee,'id'|'role'|'dismissedAt'>){return !e.dismissedAt&&(e.role==='admin'||e.role==='department_head'&&e.id==='E-74ee9a8f-99d');}
