import type {CdekFinanceAccount} from './cdek-finance.ts';

export function selectedCdekFinance(accounts:CdekFinanceAccount[],slots:number[]){
 const selected=accounts.filter(a=>slots.includes(a.slot));
 return {
  name:'Выбранные',
  count:selected.reduce((sum,a)=>sum+a.count,0),
  collected:selected.reduce((sum,a)=>sum+a.collected,0),
  transferred:selected.reduce((sum,a)=>sum+a.transferred,0),
  registries:selected.flatMap(a=>a.registries).sort((a,b)=>b.date.localeCompare(a.date)||b.registry.localeCompare(a.registry,'ru',{numeric:true})||a.slot-b.slot),
 };
}
