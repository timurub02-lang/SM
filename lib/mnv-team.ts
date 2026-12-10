import type {Employee,State} from './crm.ts';

export function managesMnvTeam(e?:Employee|null){
 return e?.role==='purchasing' && e.id==='E-45fa4ec3-eac' && !e.dismissedAt;
}

// Used only inside team management. Keep the signed-in employee as author.
export function teamManager(e:Employee):Employee {
 return managesMnvTeam(e)?{...e,role:'department_head',department:'MNV_'}:e;
}

export function mnvTeamSnapshot(state:State,viewer:Employee){
 const staff=state.employees.filter(person=>person.department==='MNV_' && person.role==='operator');
 const counts=new Map(staff.map(e=>[e.id,{clients:0,orders:0,closed:0,redeemed:0,related:0}]));
 const owners=new Map<string,string>();
 for(const client of state.clients){
  const count=counts.get(client.owner);
  if(!count)continue;
  count.clients++;
  owners.set(client.id,client.owner);
 }
 for(const order of state.orders){
  const owner=owners.get(order.clientId);
  const manager=counts.get(order.manager);
  if(owner)counts.get(owner)!.related++;
  if(!manager)continue;
  if(owner!==order.manager){manager.related++;continue;}
  manager.orders++;
  if(order.status==='returned'||order.status==='redeemed')manager.closed++;
  if(order.status==='redeemed')manager.redeemed++;
 }
 return {employees:[viewer,...staff],teamCounts:Object.fromEntries(counts)};
}
