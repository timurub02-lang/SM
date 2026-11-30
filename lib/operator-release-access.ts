import type {Employee} from './crm.ts';
export const RELEASE_OPERATOR_ID='E-51a2a15a-0a6';
export const canViewReleaseHistory=(e:Pick<Employee,'id'|'role'>)=>e.role==='operator'&&e.id===RELEASE_OPERATOR_ID;
