import assert from 'node:assert/strict';
import {cdekFinanceAccounts} from '../lib/cdek-finance.ts';
const row=(collected,transferred)=>({tracking:'synthetic',basis:'ORDER',collected,transferred});
const registry=(slot,date,number,rows)=>({slot,date,registry:number,receivedAt:'2026-12-04T12:00:00Z',rows});
const result=cdekFinanceAccounts([{slot:1,name:'One'},{slot:2,name:'Two'},{slot:3,name:'Empty'}],[registry(1,'2026-12-02','100',[row(10000,9000),row(0,-250)]),registry(2,'2026-12-02','100',[row(20000,18000)]),registry(1,'2026-12-03','101',[row(30000,28000)]),registry(4,'2026-12-01','old',[row(0,-150)])]);
assert.equal(result.length,4);assert.equal(result[0].collected,40000);assert.equal(result[0].transferred,36750);assert.equal(result[0].count,3);assert.equal(result[0].registries[0].registry,'101');
assert.equal(result[1].collected,20000);assert.notEqual(result[0].registries[1].key,result[1].registries[0].key);assert.equal(result[2].count,0);assert.equal(result[3].transferred,-150);
console.log('CDEK finance: account isolation, dates, fees, empty and historical accounts passed');
