import {bankRegistryKey,type BankRegistry} from './cdek-bank-registry.ts';
export function cdekFinanceAccounts(accounts:{slot:number;name:string}[],registries:BankRegistry[]){
 const names=new Map(accounts.map(a=>[a.slot,a.name]));
 for(const r of registries)if(!names.has(r.slot))names.set(r.slot,`Аккаунт ${r.slot}`);
 return [...names].sort(([a],[b])=>a-b).map(([slot,name])=>{
  const groups=registries.filter(r=>r.slot===slot).sort((a,b)=>b.date.localeCompare(a.date)||b.registry.localeCompare(a.registry,'ru',{numeric:true})).map(r=>({...r,key:bankRegistryKey(r),...registryTotals(r.rows)}));
  return {slot,name,registries:groups,...registryTotals(groups.flatMap(r=>r.rows))};
 });
}
function registryTotals(rows:BankRegistry['rows']){return {count:rows.length,collected:rows.reduce((s,r)=>s+r.collected,0),transferred:rows.reduce((s,r)=>s+r.transferred,0)};}
export type CdekFinanceAccount=ReturnType<typeof cdekFinanceAccounts>[number];
