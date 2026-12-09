import assert from 'node:assert/strict';
import {streamReport,parseReportStream} from '../lib/skorozvon-report-stream.ts';
const result={projects:[],columns:[],rows:[],total:0,updatedAt:'test'};
const response=streamReport(async()=>result);assert.equal(response.headers.get('x-accel-buffering'),'no');assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(await parseReportStream(response),result);
await assert.rejects(parseReportStream(streamReport(async()=>{throw Error('Проект недоступен');})),/Проект недоступен/);
await assert.rejects(parseReportStream(new Response('{"loading":true}\n')),/прервалась/);
const encoded=new TextEncoder().encode(JSON.stringify({result:{...result,columns:[{id:'1',name:'Заказ'}]}})+'\n');let pos=0;
assert.equal((await parseReportStream(new Response(new ReadableStream({pull(c){if(pos===encoded.length)c.close();else c.enqueue(encoded.slice(pos,pos+=1));}})))).columns[0].name,'Заказ');
let signal;const cancelled=streamReport(s=>{signal=s;return new Promise(()=>{});});await cancelled.body.cancel();assert.equal(signal.aborted,true);
console.log('Report stream: heartbeat protocol, UTF-8 chunks, complete-only results, safe errors and cancellation passed');

let finishRefresh,firstVisible;const firstSeen=new Promise(r=>firstVisible=r),refreshGate=new Promise(r=>finishRefresh=r),seen=[];
const progressive=parseReportStream(streamReport(async(_signal,publish)=>{await publish(result);await refreshGate;return {...result,total:2};}),value=>{seen.push(value.total);firstVisible();});
await firstSeen;assert.deepEqual(seen,[0]);finishRefresh();assert.equal((await progressive).total,2);assert.deepEqual(seen,[0,2]);
