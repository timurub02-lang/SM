import assert from 'node:assert/strict';
import {defaultPremiumAdjustment} from '../lib/premium-calculation.ts';
import {freezePeriod,ledgerRows,signPeriod} from '../lib/premium-ledger.ts';

const op={id:'op',name:'Operator',login:'op',role:'operator',department:'4',bonus:5};
const terms={model:'udl_guarantee',firstPeriod:50000,monthlyGuarantee:100000,fixedPerPeriod:0,links:[{operatorId:op.id,login:op.login,rate:7}]};
const head={...op,id:'lead',role:'department_head',name:'Leader',login:'lead',leaderPremium:terms,bonus:0};
const staff=[head,op],first='2026-11-1',second='2026-11-2';
const order=(id,date,amount)=>({id,manager:op.id,status:'redeemed',delivery:'russian_post',paymentReceipt:{amount},paymentReceivedAt:date+'T12:00:00Z'});
const orders=[order('a','2026-11-03',800025),order('b','2026-11-12',900000)];
const base={activePeriod:first,initialPeriod:first,periods:{[first]:{status:'open',signatures:{}}}};
const input={...defaultPremiumAdjustment(head),official:9000,revision:'r1'};
const paidFirst=freezePeriod(base,first,orders,staff,{lead:input},head.id,'now');
const firstRow=paidFirst.periods[first].rows.find(r=>r.employeeId===head.id);
assert.equal(firstRow.commission,56001.75);
assert.equal(firstRow.payout,41000);
const paid={...paidFirst.periods[first],status:'paid'};
const ledger={...base,activePeriod:second,periods:{[first]:paid,[second]:{status:'open',signatures:{}}}};
const stale={lead:{...input,firstHalfBonus:7}};
const get=(state,edits={})=>ledgerRows(state,second,orders,staff,edits).find(r=>r.employeeId===head.id);
const preview=get(ledger);
assert.equal(preview.commission,63000);
assert.equal(preview.input.firstHalfBonus,56001.75);
assert.equal(preview.payout,69001.75);
assert.equal(get(ledger,stale).payout,60001.75);
assert.equal(stale.lead.firstHalfBonus,7);
const frozen=freezePeriod(ledger,second,orders,staff,stale,head.id,'now');
assert.equal(get(frozen).payout,60001.75);
assert.equal(get(frozen,{lead:{...input,extra:15,penalty:5,debt:10,vacation:75}}).payout,60076.75);
const signed=signPeriod(frozen,second,head,'now');
const staleFrozen=structuredClone(frozen);
const old=staleFrozen.periods[second].rows.find(r=>r.employeeId===head.id);
old.input.firstHalfBonus=7;
old.payout=41000;
assert.equal(get(staleFrozen).payout,60001.75);
assert.equal(old.payout,41000);
function replacePrior(state,prior){
 const periods={...state.periods,[first]:prior};
 if(!prior)delete periods[first];
 return {...state,periods};
}
const zero={...paid,rows:[{...firstRow,commission:0}]};
assert.equal(get(replacePrior(ledger,zero),stale).payout,41000);
assert.equal(get(replacePrior(signed,zero),stale).payout,60001.75);
const closed=structuredClone(signed);
closed.periods[second].status='paid';
closed.periods[second].signatures={};
assert.equal(get(replacePrior(closed,zero),stale).payout,60001.75);
for(const invalid of [undefined,{...paid,status:'frozen'},{...paid,rows:[{...firstRow,employeeId:'other'}]},
 {...paid,rows:[firstRow,firstRow]},{...paid,rows:[{...firstRow,commission:null}]}]){
 const state=replacePrior(ledger,invalid);
 assert.equal(get(state,stale).payout,null);
 assert.equal(get(replacePrior(frozen,invalid),stale).payout,null);
 assert.throws(()=>freezePeriod(state,second,orders,staff,stale,head.id,'now'),/суммы рассчитаны/);
}
console.log('UDL monthly commission, guarantee, stale drafts, missing archive, signing and paid snapshots passed');
