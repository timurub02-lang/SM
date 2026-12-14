import type {costReport} from './cdek-costs.ts';
type Report=ReturnType<typeof costReport>;
export function selectCostReport(report:Report,department='',operator=''):Report{
 const matches=(r:{department:string;manager?:string;id:string})=>(!department||(r.department||'__none')===department)&&(!operator||(r.manager||r.id)===operator);
 const rows=report.rows.filter(matches),details=report.details.filter(matches);
 const keys=['sent','sentAmount','redeemed','redeemedAmount','returned','inTransit','invoiced','withheld','collected','transferred','commission','commissionKnown','covered','registryCovered','unclassified'] as const;
 const totals={...report.totals,costs:{...report.totals.costs}};
 for(const key of keys)totals[key]=rows.reduce((n,r)=>n+r[key],0);
 for(const key of Object.keys(totals.costs) as (keyof typeof totals.costs)[])totals.costs[key]=rows.reduce((n,r)=>n+r.costs[key],0);
 return {...report,rows,details,totals};
}

export function sortCostRows<T extends {id:string;costs:Record<string,number>}>(rows:T[],key:string,descending=true):T[]{
 const value=(row:T):string|number|null=>{
  const r=row as unknown as Record<string,unknown>;
  if(['collected','transferred','withheld'].includes(key)&&('hasRegistry' in r?!r.hasRegistry:r.registryCovered===0))return null;
  if(key==='commission'&&('hasCommission' in r?!r.hasCommission:r.commissionKnown===0))return null;
  if(key in row.costs&&('hasEvidence' in r?!r.hasEvidence:r.covered===0&&r.invoiced===0))return null;
  const v=key in row.costs?row.costs[key]:r[key];return typeof v==='string'||typeof v==='number'?v:typeof v==='boolean'?Number(v):null;
 };
 return [...rows].sort((a,b)=>{const x=value(a),y=value(b);if(x===null||y===null)return x===y?a.id.localeCompare(b.id):x===null?1:-1;const n=typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'ru',{numeric:true});return n?(descending?-n:n):a.id.localeCompare(b.id);});
}
