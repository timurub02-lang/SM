import assert from 'node:assert/strict';
import {addNewPayrollOperator,applyPremiumStages,freezePeriod,signPeriod,payPeriod} from '../lib/premium-ledger.ts';
import {orderDisplayGroup} from '../lib/order-premium-stage.ts';
import {mayCallEndpoint} from '../lib/permissions.ts';
import {orderGroup,closedOrderCallBlocked} from '../lib/crm.ts';
const op={id:'op',role:'operator',department:'a',bonus:10};
const head={id:'head',name:'Head A',role:'department_head',department:'a',leaderPremium:{model:'salary_bonus',fixedPerPeriod:0,links:[]}};
const head2={...head,id:'head2',name:'Head B',department:'b'};
const staff=[op,head,head2];
const endpoint=new URL('https://example.test/api/premium/lifecycle');
assert.equal(mayCallEndpoint(op,endpoint,'POST',{}),false);
assert.equal(mayCallEndpoint(head,endpoint,'POST',{}),true);
assert.equal(mayCallEndpoint({id:'admin',role:'admin'},endpoint,'POST',{}),true);
const receipt=(id,date)=>({id,manager:'op',status:'redeemed',delivery:'cdek_pickup',comments:[{text:'History retained'}],cdekRemittances:[{registry:id,paymentDate:date,amountCents:90000,collectedCents:100000}]});
const initial=receipt('initial','2026-10-25'),next=receipt('next','2026-10-28'),late=receipt('late','2026-10-25');
let ledger={revision:'1',activePeriod:'2026-10-2',initialPeriod:'2026-10-2',historyReconciled:true,periods:{'2026-10-2':{status:'open',signatures:{}}}};
const post={...initial,id:'post',delivery:'russian_post',cdekRemittances:undefined,paymentReceivedAt:'2026-10-25T10:00:00Z',paymentReceivedAmount:1000};
const courier={...post,id:'courier',delivery:'moscow_courier'};
const groups=(l,orders)=>Object.fromEntries(applyPremiumStages(l,orders,staff).map(o=>[o.id,orderDisplayGroup(o).id]));
assert.deepEqual(groups(ledger,[post,courier,{...post,id:'unreceived',paymentReceivedAt:undefined}]),{post:'accrued',courier:'accrued',unreceived:'paid'});
assert.deepEqual(groups(ledger,[initial,next]),{initial:'accrued',next:'paid'});
ledger=freezePeriod(ledger,'2026-10-2',[initial,next],staff,{},'admin','2026-10-29T10:00:00Z');
assert.deepEqual(groups(ledger,[initial,next,late]),{initial:'accrued',next:'paid',late:'paid'});
assert.throws(()=>payPeriod(ledger,'2026-10-2','admin','now'),/руководители/);
assert.throws(()=>signPeriod(ledger,'2026-10-2',op,'now'),/недоступно/);
ledger=signPeriod(ledger,'2026-10-2',head,'now');
assert.throws(()=>payPeriod(ledger,'2026-10-2','admin','now'),/руководители/);
ledger=signPeriod(ledger,'2026-10-2',head2,'now');
const snapshot=JSON.stringify(ledger.periods['2026-10-2'].orders);
ledger=payPeriod(ledger,'2026-10-2','admin','now');
assert.equal(ledger.activePeriod,'2026-11-1');
assert.deepEqual(groups(ledger,[initial,next,late]),{initial:'premium_paid',next:'accrued',late:'accrued'});
assert.equal(JSON.stringify(ledger.periods['2026-10-2'].orders),snapshot);
assert.throws(()=>payPeriod(ledger,'2026-10-2','admin','now'));
for(const o of applyPremiumStages(ledger,[initial,next,late],staff)){
 assert.equal(o.status,'redeemed');
 assert.equal(orderGroup(o).id,'paid');
 assert.equal(o.comments[0].text,'History retained');
 assert.equal(closedOrderCallBlocked(op,o,{owner:''}),true);
}
assert.equal(initial.premiumStage,undefined);
console.log('Order stages: all heads required, frozen membership, late receipt rollover, history and call restrictions passed');

const excelReceipt={periodId:'2026-10-2',source:'Synthetic worksheet',sha256:'fixture',amount:1000,recordedAt:'2026-10-29T12:00:00Z'};
const excelOrder={...initial,id:'excel',legacyLv:{orderId:'123'},cdekRemittances:[],importedPayment:excelReceipt};
const imported={revision:'import',activePeriod:'2026-10-2',initialPeriod:'2026-10-2',periods:{'2026-10-2':{status:'open',signatures:{},source:{name:'fixture',sha256:'fixture',importedAt:'now'},rows:[],orders:[{id:'excel',externalId:'123',employeeId:op.id,login:op.login,department:'1',amount:1000}]}}};
assert.equal(groups(imported,[excelOrder]).excel,'accrued');
assert.equal(excelOrder.cdekRemittances.length,0,'Import must not manufacture a CDEK registry');
const {packingStage,canReceivePayment}=await import('../lib/crm.ts');
const importedPost={...post,paymentReceivedAt:undefined,importedPayment:excelReceipt};
assert.equal(packingStage(importedPost),'payment_received');
assert.equal(canReceivePayment(importedPost,'chief_logistic'),false,'Imported receipt must not be received into cash twice');
console.log('Excel receipt evidence: accrued projection and logistic acceptance without duplicate receipt passed');

// Employee SZ routes open payroll only; frozen/paid snapshots keep their column.
const {ledgerRows}=await import('../lib/premium-ledger.ts');
const szStaff=staff.map(e=>e.id==='op'?{...e,sz:true}:e);
const openSz={...ledger,activePeriod:'2026-10-2',periods:{'2026-10-2':{status:'open',signatures:{}}}};
assert.equal(ledgerRows(openSz,'2026-10-2',[initial],szStaff,{}).find(r=>r.employeeId==='op').input.sz,true);
const frozenSz=signPeriod(freezePeriod(openSz,'2026-10-2',[initial],szStaff,{},'admin','now'),'2026-10-2',head,'now');
const recruit={...op,id:'new-op',login:'new-op',name:'New hire',department:'b',sz:true,salary:20000};
assert.equal(addNewPayrollOperator(openSz,recruit),null,'No snapshot to update for a live roster');
assert.equal(ledgerRows(openSz,openSz.activePeriod,[initial],[...staff,recruit],{}).filter(r=>r.employeeId===recruit.id).length,1);
for(const patch of [{department:'a'},{department:'unknown'},{dismissedAt:'past'},{role:'logistic'}]){
 assert.equal(addNewPayrollOperator(frozenSz,{...recruit,...patch}),null);
}
const joined=addNewPayrollOperator(frozenSz,recruit);
assert.equal(addNewPayrollOperator(joined,recruit),null,'Duplicate hire is ignored');
assert.equal(joined.periods[joined.activePeriod].rows.length,frozenSz.periods[frozenSz.activePeriod].rows.length+1);
const paidHire=payPeriod(signPeriod(joined,joined.activePeriod,head2,'now'),joined.activePeriod,'admin','later');
assert.equal(addNewPayrollOperator(paidHire,{...recruit,id:'next'}),null);
assert.equal(paidHire.periods[joined.activePeriod].rows.filter(r=>r.employeeId===recruit.id).length,1);
assert.equal(ledgerRows(frozenSz,'2026-10-2',[initial],staff.map(e=>({...e,sz:false})),{}).find(r=>r.employeeId==='op').input.sz,true);
const importedSz={...openSz,periods:{'2026-10-2':{...frozenSz.periods['2026-10-2'],status:'open',signatures:{}}}};
assert.equal(ledgerRows(importedSz,'2026-10-2',[initial],staff.map(e=>({...e,sz:false})),{}).find(r=>r.employeeId==='op').input.sz,false);

const {nextPremiumPreview}=await import('../lib/premium-ledger.ts');
const previewOpen={revision:'1',activePeriod:'2026-10-2',initialPeriod:'2026-10-2',historyReconciled:true,periods:{'2026-10-2':{status:'open',signatures:{}}}};
const afterNext=receipt('later','2026-11-10');
assert.deepEqual([...nextPremiumPreview(previewOpen,[initial,next,afterNext],staff).orderIds],['next']);
const previewFrozen=freezePeriod(previewOpen,'2026-10-2',[initial,next],staff,{},'admin','now');
const unchanged=JSON.stringify(previewFrozen);
assert.deepEqual([...nextPremiumPreview(previewFrozen,[initial,next,late,afterNext],staff).orderIds].sort(),['late','next']);
assert.equal(JSON.stringify(previewFrozen),unchanged);
assert.equal(nextPremiumPreview(null,[next],staff),null);
// A later equal receipt must not earn another premium or move the first receipt to another period.
const repeated={...initial,cdekRemittances:[...initial.cdekRemittances,{...initial.cdekRemittances[0],registry:'duplicate',paymentDate:'2026-11-10'}]};
assert.equal(groups(ledger,[repeated]).initial,'premium_paid');
const duplicateLedger={revision:'dup',activePeriod:'2026-10-2',initialPeriod:'2026-10-2',historyReconciled:true,periods:{'2026-10-2':{status:'open',signatures:{}}}};
const frozenDuplicate=freezePeriod(duplicateLedger,'2026-10-2',[repeated],staff,{},'admin','now');
assert.equal(frozenDuplicate.periods['2026-10-2'].orders.length,1);
assert.equal(frozenDuplicate.periods['2026-10-2'].orders[0].amount,1000);
assert.equal(applyPremiumStages(ledger,[initial],staff)[0].premiumStage.paidAt,ledger.periods['2026-10-2'].paidAt,'payout timestamp reaches order list');

const {premiumCashSpends}=await import('../lib/premium-cash.ts');
const paidCash={status:'paid',paidAt:'2026-11-13T12:00:00Z',paidBy:'admin',signers:[{id:'head',name:'Head',department:'a'},{id:'head2',name:'Other',department:'b'}],rows:[{department:'a',login:'one',input:{sz:false},payout:100},{department:'b',login:'two',input:{sz:false},payout:200}]};
assert.deepEqual(premiumCashSpends('2026-11-1',paidCash,[{id:'head',cashDisabled:true}]).map(x=>[x.sender,x.amount]),[['head2',20000]]);
assert.equal(paidCash.rows[0].payout,100,'Disabling cash does not change payroll');

const {cashAfterPayroll}=await import('../lib/premium-cash.ts');
const forecastRows=[{department:'a',input:{sz:false},payout:10000},{department:'a',role:'department_head',input:{sz:false},payout:3000},{department:'a',input:{sz:true},payout:9000},{department:'b',input:{sz:false},payout:500}];
assert.deepEqual(cashAfterPayroll(1000000,'a',forecastRows),{payout:1300000,remaining:-300000});
assert.equal(cashAfterPayroll(1500000,'a',forecastRows).remaining,200000);
assert.equal(cashAfterPayroll(-100,'a',forecastRows).remaining,-1300100);
assert.equal(cashAfterPayroll(1300000,'a',forecastRows).remaining,0);
assert.equal(cashAfterPayroll(0,'a',[...forecastRows,{department:'a',input:{sz:false},payout:null}]),null);
assert.equal(cashAfterPayroll(0,'missing',forecastRows),null);

// The imported paid-order registry is checked directly, not an obsolete global flag.
const historicalLedger={revision:'history',activePeriod:'2026-10-2',initialPeriod:'2026-10-2',historyReconciled:false,periods:{'2026-10-2':{status:'open',signatures:{}}}};
const importedOrder={...initial,legacyLv:{orderId:'legacy-new'}};
const history={source:'verified-history.xlsx',sha256:'a'.repeat(64),orders:[{externalId:'legacy-paid',period:'2026-09-1'}]};
const freezeHistory=(orders,source=history)=>freezePeriod(historicalLedger,'2026-10-2',orders,staff,{},head.id,'now',source);
assert.throws(()=>freezeHistory([importedOrder],null));
assert.throws(()=>freezeHistory([importedOrder],{...history,orders:[]}));
assert.throws(()=>freezeHistory([{...importedOrder,legacyLv:{orderId:'legacy-paid'}}]),/истории/);
const historyFrozen=freezeHistory([importedOrder]);
assert.equal(signPeriod(historyFrozen,'2026-10-2',head,'now').periods['2026-10-2'].signatures.head.by,'head');
assert.deepEqual(historicalLedger.periods['2026-10-2'].signatures,{});
console.log('Signing validates imported paid history and preserves duplicate protection');
