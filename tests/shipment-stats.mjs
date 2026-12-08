import assert from 'node:assert/strict';
import {shipmentStats,shipmentDay,shipmentBuyoutRate} from '../lib/shipment-stats.ts';
const employees=[{id:'a',login:'one',role:'operator',department:'1'},{id:'b',login:'two',role:'operator',department:'2'}];
const order=(id,extra={})=>({id,manager:'a',createdAt:'2026-10-01',shippedAt:'2026-11-15T21:00:00Z',delivery:'russian_post',status:'shipping',items:[],...extra});
const orders=[order('1'),order('2',{status:'redeemed',redeemedAt:'2026-12-01'}),order('3',{status:'returned'}),order('4',{delivery:'moscow_courier'}),order('5',{delivery:'cdek_pickup',cdekTransferredAt:'2026-11-15T21:00:00Z',cdekAcceptedAt:'2026-11-17T10:00:00Z',shippedAt:'2026-11-14'}),order('other',{manager:'b'}),order('old',{shippedAt:'2026-11-15T20:59:59Z'}),order('future',{shippedAt:'2026-11-16T21:00:00Z'}),order('missing',{shippedAt:undefined,status:'redeemed'}),order('bad',{shippedAt:'bad'}),order('test',{testOnly:true}),order('legacy',{legacyLv:{orderId:'LV'},status:'redeemed'})];
orders.push({...orders[0]});
const state={employees,orders};
const rows=shipmentStats(state,{role:'admin'},'2026-11-16','2026-11-16');
assert.deepEqual(rows.map(r=>[r.sentCdek,r.sentPost,r.sentMoscow,r.sent,r.redeemed]),[[1,4,1,6,2],[0,1,0,1,0]]);
assert.equal(shipmentStats(state,{role:'department_head',department:'1'},'2026-11-16','2026-11-16').length,1);
assert.equal(shipmentStats(state,employees[1],'2026-11-16','2026-11-16')[0].sent,1);
assert.equal(shipmentStats(state,{role:'admin'},'2026-11-16','2026-11-16','2')[0].sent,1);
const daily=shipmentStats(state,{role:'admin'},'2026-11-16','2026-11-16','',true);
assert.equal(daily.length,1);assert.equal(daily[0].label,'2026-11-16');assert.equal(daily[0].sent,7);assert.equal(daily[0].redeemed,2);assert.equal(daily[0].returned,1);
orders[0].status='redeemed';orders[orders.length-1].status='redeemed';
const later=shipmentStats(state,{role:'admin'},'2026-11-16','2026-11-16','',true)[0];
assert.equal(later.sent,7);assert.equal(later.redeemed,3);assert.equal(later.returned,1);
assert.equal(shipmentDay(order('c',{delivery:'cdek_courier',cdekTransferredAt:'2026-11-16',shippedAt:undefined})), '2026-11-16');
assert.equal(shipmentStats(state,{role:'department_head'},'','').length,0);
assert.equal(shipmentStats(state,{role:'admin'},'2027-01-01','2027-01-01').length,0);
console.log('Shipment cohort: Moscow dates, CDEK export, deduplication, later buyouts, returns, imports and role/department scopes passed');
const november={employees,orders:Array.from({length:50},(_,i)=>order('NOV-'+i,{status:i<40?'redeemed':'returned',redeemedAt:'2026-12-10',returnedAt:'2026-12-11'}))};
const month=shipmentStats(november,{role:'admin'},'2026-11-01','2026-11-30')[0];
assert.deepEqual([month.sent,month.redeemed,month.returned],[50,40,10]);
const days=shipmentStats(november,{role:'admin'},'2026-11-01','2026-11-30','',true);
assert.deepEqual([days[0].sent,days[0].redeemed,days[0].returned],[50,40,10]);

const exported=order('exported-13',{delivery:'cdek_pickup',cdekTransferredAt:'2026-11-13T10:00:00Z',shippedAt:'2026-11-13T10:00:00Z',cdekAcceptedAt:'2026-11-16T10:00:00Z'});
assert.equal(shipmentDay(exported),'2026-11-13');
assert.equal(shipmentStats({employees,orders:[exported]},{role:'admin'},'2026-11-16','2026-11-16').length,0);
assert.equal(shipmentStats({employees,orders:[exported]},{role:'admin'},'2026-11-13','2026-11-13')[0].sentCdek,1);
assert.equal(shipmentDay({...exported,cdekTransferredAt:undefined}),'2026-11-13');
assert.equal(shipmentDay({...exported,cdekTransferredAt:undefined,shippedAt:undefined}),'');
exported.cdekAcceptedAt='2026-11-20T09:00:00Z';exported.status='redeemed';
const originalDay=shipmentStats({employees,orders:[exported]},{role:'admin'},'2026-11-13','2026-11-13')[0];
assert.equal(originalDay.sent,1);assert.equal(originalDay.redeemed,1);

assert.equal(shipmentBuyoutRate({sent:10,redeemed:3}),30);
assert.equal(shipmentBuyoutRate({sent:0,redeemed:0}),0);
assert.equal(shipmentBuyoutRate({sent:10,redeemed:0}),0);
assert.equal(shipmentBuyoutRate({sent:7,redeemed:7}),100);
const percentages=[{sent:10,redeemed:3},{sent:90,redeemed:9}];
assert.equal(shipmentBuyoutRate(percentages.reduce((total,row)=>({sent:total.sent+row.sent,redeemed:total.redeemed+row.redeemed}),{sent:0,redeemed:0})),12);
assert.equal(shipmentBuyoutRate({sent:3,redeemed:1}).toLocaleString('ru-RU',{maximumFractionDigits:1}),'33,3');
console.log('Shipment buyout percentage: 3/10=30%, zero, full buyout, weighted total and Russian rounding passed');

const amounts={employees,orders:[order('money-a',{items:[{quantity:3,price:10.01}]}),order('money-paid',{status:'redeemed',items:[{quantity:2,price:0.1}]}),order('money-return',{status:'returned',items:[{quantity:1,price:20.02}]}),order('money-other',{manager:'b',items:[{quantity:1,price:100}]}),order('money-outside',{shippedAt:'2026-11-10',items:[{quantity:1,price:999}]}),order('money-test',{testOnly:true,items:[{quantity:1,price:999}]})]};
amounts.orders.push({...amounts.orders[0]});
const amountRows=shipmentStats(amounts,{role:'admin'},'2026-11-16','2026-11-16');
assert.deepEqual(amountRows.map(row=>row.sentAmount),[50.25,100]);
assert.equal(shipmentStats(amounts,{role:'admin'},'2026-11-16','2026-11-16','',true)[0].sentAmount,150.25);
assert.equal(shipmentStats(amounts,{role:'department_head',department:'1'},'2026-11-16','2026-11-16')[0].sentAmount,50.25);
console.log('Shipment amount: exact kopecks, paid/returned included, date/role scopes and deduplication passed');

// Physical Moscow custody is a shipment even before the courier confirms delivery.
const physical=order('physical',{delivery:'moscow_courier',status:'packing',shippedAt:undefined,courier:{acceptedAt:'2026-11-12T07:57:46Z'}});
const physicalRows=()=>shipmentStats({employees,orders:[physical]},{role:'admin'},'2026-11-12','2026-11-12')[0];
physical.items=[{quantity:1,price:11.11}];assert.equal(physicalRows().sentAmount,11.11,'The amount follows physical Moscow handoff too');
assert.equal(physicalRows().sentMoscow,1);assert.equal(physicalRows().sent,1);
physical.status='refused';assert.equal(physicalRows().sent,1);assert.equal(physicalRows().returned,0);
physical.status='returned';physical.warehouseReturnedAt='2026-11-16T07:24:10Z';assert.equal(physicalRows().sent,1);assert.equal(physicalRows().returned,1);
physical.status='redeemed';assert.equal(physicalRows().sent,1);assert.equal(physicalRows().redeemed,1);
physical.shippedAt='2026-11-13T10:00:00Z';assert.equal(shipmentDay(physical),'2026-11-12','Later client confirmation cannot move the shipment cohort');
physical.courier.acceptedAt='2026-11-14T10:00:00Z';assert.equal(shipmentDay(physical),'2026-11-13','A subsequent courier receipt cannot move an already recorded shipment');
assert.equal(shipmentDay({...physical,shippedAt:undefined,courier:{assignedAt:'2026-11-12T10:00:00Z'}}),'','Assignment without physical receipt is not a shipment');

assert.equal(shipmentDay({...physical,shippedAt:undefined,courier:undefined,courierHandedAt:'2026-11-12T07:57:46Z'}),'2026-11-12','Physical handoff survives recall and replacement of courier assignment');


const buyoutAmounts={employees,orders:[
 order('paid-a',{status:'redeemed',items:[{quantity:1,price:0.1}]}),
 order('paid-b',{status:'redeemed',items:[{quantity:1,price:0.2}]}),
 order('unpaid',{status:'shipping',items:[{quantity:1,price:100}]}),
 order('returned-amount',{status:'returned',items:[{quantity:1,price:200}]}),
 order('paid-other',{manager:'b',status:'redeemed',items:[{quantity:1,price:12.34}]})
]};
buyoutAmounts.orders.push({...buyoutAmounts.orders[0]});
const buyoutAmountRows=shipmentStats(buyoutAmounts,{role:'admin'},'2026-11-16','2026-11-16');
assert.deepEqual(buyoutAmountRows.map(r=>r.redeemedAmount),[0.3,12.34]);
assert.equal(shipmentStats(buyoutAmounts,{role:'admin'},'2026-11-16','2026-11-16','',true)[0].redeemedAmount,12.64);
assert.equal(shipmentStats(buyoutAmounts,{role:'department_head',department:'1'},'2026-11-16','2026-11-16')[0].redeemedAmount,0.3);
console.log('Redeemed shipment amount: paid-only cohort, exact cents, duplicates, day totals and role scope passed');
