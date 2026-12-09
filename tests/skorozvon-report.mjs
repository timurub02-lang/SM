import assert from 'node:assert/strict';
import {aggregateReport,reportCalls,reportRange} from '../lib/skorozvon-report.ts';
const admin={id:'a',role:'admin'},head={id:'h',role:'department_head',department:'D'},staff=[{id:'one',role:'operator',department:'D',name:'One'},{id:'two',role:'operator',department:'E',name:'Two'},{id:'buy',role:'redemption',department:'D',name:'Buy'}],map={one:1,two:2,buy:3};
const projects=[{id:'10',title:'Продажи'},{id:'20',title:'Выкуп'},{id:'30',title:'Переименованный'}],restricted=new Set(['30']),range=reportRange('2026-12-09','2026-12-09');
assert.equal(range.start,Date.parse('2026-12-08T21:00:00Z'));assert.equal(range.end-range.start,86400000);
assert.throws(()=>reportRange('2026-02-30','2026-03-01'));assert.throws(()=>reportRange('2026-01-01','2026-03-01'));assert.throws(()=>reportRange('2026-12-10','2026-12-09'));
const call={id:1,user_id:1,started_at:'2026-12-09 07:00:00',connected_at:'2026-12-09 07:00:10',ended_at:'2026-12-09 07:01:00',call_project_id:10,scenario_id:5,result_id:6};
const calls=[call,{...call,id:2,call_project_id:20},{...call,id:3,call_project_id:30},{...call,id:4,user_id:2},{...call,id:5,user_id:3},{...call,id:6,call_project_id:null},{...call,id:7,connected_at:null},{...call,id:8,ended_at:null},{...call,id:9,call_type:'missed'},{...call,id:10,started_at:'2026-12-08 20:59:59'},{...call,id:11,result_id:null},{...call,id:12,call_project_id:999},{...call,id:13,call_project_title:'ВЫКУП новый'}];
const filter=(actor,project='all')=>reportCalls(calls,actor,staff,map,projects,restricted,project,range.start,range.end);
assert.deepEqual(filter(head).map(c=>c.id),[1,11]);
assert.throws(()=>filter(head,'20'),/недоступен/);assert.throws(()=>filter(head,'30'),/недоступен/);assert.throws(()=>filter(head,'999'),/недоступен/);
assert.throws(()=>filter({role:'operator'}),/прав/);assert.equal(filter({...head,department:''}).length,0);
assert.equal(filter(admin).length,9);assert.equal(filter(admin,'20').length,1);
const report=aggregateReport(filter(head),new Map([['5:6','Заказ']]),staff,map);assert.equal(report.total,2);assert.equal(report.rows[0].accepted,2);assert.deepEqual(report.rows[0].results,{'5:6':1,none:1});assert.equal(report.columns.length,2);
assert.equal(reportCalls([call,call],admin,staff,map,projects,restricted,'all',range.start,range.end).length,1);
assert.throws(()=>reportCalls([],head,staff,{one:1,two:1},projects,restricted,'all',range.start,range.end),/сопоставление/);
console.log('Employee report: Moscow boundaries, answered calls, results, department scope, buyout/renamed/unknown project exclusion passed');

assert.throws(()=>reportCalls([],head,staff,map,[{id:'50000192327',title:'Новое название'}],new Set(),'50000192327',range.start,range.end),/недоступен/);
