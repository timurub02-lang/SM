import type {SkReportFunnel} from './skorozvon-report-funnel.ts';

// Select only already-authorized rows; totals retain the server's weighted mean and rates.
export function selectFunnelDepartment(funnel:SkReportFunnel,department:string):SkReportFunnel{
 if(!department)return funnel;
 const group=funnel.departments.find(d=>d.id===department);
 const rows=funnel.rows.filter(r=>r.departmentId===department);
 return {...funnel,rows,departments:group?[group]:[],total:group||{accepted:0,sent:0,confirmed:0,talkSeconds:0,averageTalkSeconds:null,sentRate:null,confirmationRate:null,orderRate:null},unmappedEmployees:rows.filter(r=>r.departmentId==='unmapped').length};
}
