import assert from 'node:assert/strict';
import {checkEmployeeIdentity,archivedMatches,dismissalDate} from '../lib/employee-identity.ts';
const current={id:'a',login:'Оператор_1',name:'Иванов Иван',alias:'Петров Пётр',skLogin:'СК_Фамилия Имя',department:'1'};
const other={id:'b',login:'second',name:'Другой сотрудник',alias:'',skLogin:'',department:'2'};
const retired={...current,id:'old',dismissedAt:'2026-04-04T22:00:00Z',accessEnabled:false};
for(const key of ['name','login','alias','skLogin']){
 const candidate={...other,[key]:' '+current[key].toUpperCase().replace(' ','  ')+' '};
 for(const previous of [undefined,other,{...other,dismissedAt:retired.dismissedAt}]){
  assert.throws(()=>checkEmployeeIdentity([current],candidate,previous,true),/Иванов Иван/);
  assert.throws(()=>checkEmployeeIdentity([current],candidate,previous,false),e=>!e.message.includes('Иванов'));
 }
 assert.deepEqual(archivedMatches([current,retired],candidate),[retired]);
 if(key==='login'||key==='name')assert.throws(()=>checkEmployeeIdentity([retired],candidate,undefined,true),/05.04.2026/);
 else checkEmployeeIdentity([retired],candidate,undefined,true);
}
assert.equal(dismissalDate(retired),'05.04.2026');
checkEmployeeIdentity([retired],current,retired,true);
checkEmployeeIdentity([other],{...other,login:'third',name:'Третий сотрудник'},undefined,true);
checkEmployeeIdentity([current,{...current,id:'legacy'}],current,current,true);
assert.throws(()=>checkEmployeeIdentity([{...current,accessEnabled:false}],current,undefined,true));
console.log('Employee identity and archive checks passed');
