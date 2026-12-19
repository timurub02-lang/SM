import assert from 'node:assert/strict';
import {openDatabase} from '../server/sqlite.ts';
import {winterSaleStatements,recentWinterSale} from '../lib/winter-sale.ts';
const d=openDatabase(':memory:');
await d.prepare('CREATE TABLE settings(id TEXT PRIMARY KEY,data TEXT)').run();
await d.prepare('CREATE TABLE orders(id TEXT PRIMARY KEY,data TEXT)').run();
const start=Date.parse('2026-12-31T20:55:00Z');
const order={id:'a',manager:'op',status:'confirm'};
async function accept(before,after,at=start,token='ok'){
 const statements=winterSaleStatements(d,before,after,token,new Date(at).toISOString());
 const result=await d.batch([d.prepare('INSERT OR REPLACE INTO orders(id,data) VALUES(?,?)')
  .bind(after.id,JSON.stringify({...after,_mutation:'ok'})),...statements]);
 return result[1]?.meta.changes??0;
}
const check={...order,status:'check'};
assert.equal(await accept(order,check,start,'stale'),0);
assert.equal(await accept(order,{...check,testOnly:true}),0);
assert.equal(await accept(check,{...check,status:'packing'}),0);
assert.equal(await accept(order,order),0);
assert.equal(await recentWinterSale(d,'op',start),null);
assert.equal(await accept(order,check),1);
assert.deepEqual(await recentWinterSale(d,'op',start),{actor:'op',day:'2026-12-31'});
assert.equal(await recentWinterSale(d,'other',start),null);
assert.equal(await accept(order,{...check,manager:'other'}),1);
assert.equal(await accept({...order,id:'b'},{...check,id:'b'},start+90000),0);
assert.equal(await recentWinterSale(d,'op',start+90000),null);
assert.equal(await accept(order,check,start+300000),1);
assert.deepEqual(await recentWinterSale(d,'op',start+300000),{actor:'op',day:'2027-01-01'});
assert.equal(await accept(order,check,Date.parse('2027-01-10T21:00Z')),0);
console.log('Winter sale tests passed');
