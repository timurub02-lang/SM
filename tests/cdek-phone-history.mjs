import assert from 'node:assert/strict';
import {normalizePhone,searchHistory} from '../scripts/cdek-history/history.mjs';
const args={phone:'+7 (999) 000-00-01',from:'2026-01-01',to:'2026-12-08',token:'synthetic-test-token'};
const row={orderNumber:'TEST-1',orderDate:'2026-08-03',orderStatus:'Не вручено',totalToPayer:'4900.05'};
const ok=(items=[row],count=items.length)=>new Response(JSON.stringify({items,foundCount:count,maxAvailableCount:5000}));
assert.equal(normalizePhone('8 999 000 00 01'),'9990000001');
assert.throws(()=>normalizePhone('999'),/номер/);
const result=await searchHistory(args,async(url,options)=>{
 assert.equal(url,'https://gateway.cdek.ru/order/web/journal/getFilterData');assert.equal(options.redirect,'error');
 const body=JSON.parse(options.body);assert.equal(body.fields[0].value,'9990000001');assert.equal(body.fields[1].value,'01.01.2026');
 return ok();
});
assert.equal(result.rows[0].kopecks,490005);
assert.equal((await searchHistory(args,async()=>ok([]))).count,0);
await assert.rejects(searchHistory(args,async()=>new Response('',{status:401})),/не принял/);
await assert.rejects(searchHistory(args,async()=>new Response('',{status:403})),/отказал/);
await assert.rejects(searchHistory(args,async()=>ok([{...row,totalToPayer:null}])),/платёж/);
await assert.rejects(searchHistory(args,async()=>ok([row,row])),/Неоднозначные/);
await assert.rejects(searchHistory(args,async()=>ok([row],2)),/неполную/);
await assert.rejects(searchHistory({...args,from:'2026-02-30'},async()=>ok()),/дата/);
let calls=0;
assert.equal((await searchHistory(args,async()=>{calls++;return calls===1?ok(Array.from({length:100},(_,i)=>({...row,orderNumber:'T'+i})),101):ok([row],101);})).count,101);
assert.equal(calls,2);
console.log('PASS: request, phone/date, amounts, auth errors, duplicates, incomplete results, pagination');

await searchHistory({phone:args.phone,token:args.token},async(url,options)=>{assert.deepEqual(JSON.parse(options.body).fields,[{field:'clientPhoneTail',value:'9990000001',values:null}]);return ok();});
await assert.rejects(searchHistory(args,async()=>ok([],5001)),/Слишком/);
console.log('PASS: full history has no implicit delivery date cutoff');
