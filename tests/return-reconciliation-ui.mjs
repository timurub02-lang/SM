import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const built=await build({entryPoints:['components/return-reconciliation.tsx'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic',logLevel:'silent',plugins:[{name:'return-alert-state',setup(api){
 api.onResolve({filter:/^@\/components\/ui\/dialog$/},()=>({path:'dialog',namespace:'mock-dialog'}));
 api.onLoad({filter:/.*/,namespace:'mock-dialog'},()=>({contents:'export const Dialog=({open,children})=>open?children:null;export const DialogContent=({children})=>children;export const DialogTitle=DialogContent,DialogDescription=DialogContent,DialogHeader=DialogContent;'}));
 api.onResolve({filter:/^react$/},args=>args.importer.endsWith('/components/return-reconciliation.tsx')?{path:'hooks',namespace:'fixture'}:undefined);api.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const useState=()=>[globalThis.__returnAlert.values[globalThis.__returnAlert.index++],()=>{}];export const useEffect=()=>{};export const useCallback=f=>f;'}));}}]});
const module={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
function render(rows,error='',role='logistic',orderSort='none',open=false,tab='receive'){
 globalThis.__returnAlert={index:0,values:[open,[],'',false,error,{revision:'',rows},orderSort,tab]};
 return renderToStaticMarkup(createElement(module.exports.ReturnReconciliation,{employee:{id:'viewer',role},busy:false,mutate:async()=>true,openOrder:()=>{},onReceiveCount:()=>{}}));
}
try{
 const header=(role,receiveCount)=>renderToStaticMarkup(createElement(module.exports.ReturnReconciliationButton,{employee:{role},receiveCount}));
 for(const role of ['logistic','chief_logistic','admin','redemption']){
  assert.match(header(role,0),/Сверка возвратов/);
  assert.doesNotMatch(header(role,0),/returns-awaiting-receipt/);
  assert.match(header(role,2),/returns-awaiting-receipt/);
  assert.match(header(role,2),/Сверка возвратов · 2/);
 }
 for(const role of ['operator','department_head','purchasing','courier'])assert.equal(header(role,2),'');
 assert.equal(render([]),'');
 const offline=render([],'Не удалось обновить список возвратов');
 assert.match(offline,/notice amber/);assert.match(offline,/Повторить/);
 assert.doesNotMatch(offline,/return-reconciliation-alert|СДЭК отметил вручение|Сверьте возвраты/);
 const pending=[{id:'LV-test',number:'123',deliveredAt:'2026-11-15T15:00:00Z',stockHandled:true}];
 assert.equal(render(pending,'','admin'),'');
 assert.match(render(pending,'','chief_logistic'),/return-reconciliation-alert/);
 assert.match(render(pending),/return-reconciliation-alert/);assert.match(render(pending),/СДЭК отметил вручение/);
 assert.match(render(pending,'Не удалось обновить список возвратов'),/return-reconciliation-alert/);
 assert.equal(render([{...pending[0],check:{state:'confirmed'}}]),'');
 assert.equal(render(pending,'','operator'),'');
 const rows=['LV-9','CC-100','SK-20'].map(id=>({...pending[0],id}));
 for(const [direction,expected] of [['ascending',['LV-9','SK-20','CC-100']],['descending',['CC-100','SK-20','LV-9']]]){
  const table=render(rows,'','admin',direction,true);
  assert.match(table,new RegExp('aria-sort="'+direction+'"'));
  assert.deepEqual([...table.matchAll(/aria-label="Выбрать ((?:LV|CC|SK)-\d+)"/g)].map(match=>match[1]),expected);
 }
 const split=[rows[0],{...rows[1],check:{state:'discrepancy',note:'Нет в мешке'}}];
 assert.equal(render(split,'','redemption'),'');
 const readOnly=render(split,'','redemption','none',true);
 assert.match(readOnly,/Только просмотр/);
 assert.match(readOnly,/К приёмке · 1/);assert.match(readOnly,/LV-9/);
 assert.doesNotMatch(readOnly,/CC-100|return-reconciliation-alert|checkbox|textarea|Получено на склад|Посылки нет|Скачать в Excel/);
 const reviewOnly=render(split,'','redemption','none',true,'review');
 assert.match(reviewOnly,/До выяснения · 1/);assert.match(reviewOnly,/Нет в мешке/);
 assert.doesNotMatch(reviewOnly,/LV-9|checkbox|textarea|Получено на склад/);
 assert.match(render([],'','redemption','none',true),/Нет возвратов к приёмке/);
 assert.match(render([],'Ошибка','redemption','none',true),/Повторить/);
 const review=render(split,'','logistic','none',true,'review');
 assert.match(review,/До выяснения · 1/);assert.match(review,/Нет в мешке/);assert.doesNotMatch(review,/LV-9/);
 assert.doesNotMatch(render(split,'','logistic','none',true,'receive'),/CC-100/);
 console.log('Return alert UI: empty list hidden, offline empty list is neutral with retry, known pending returns remain visible, confirmed and unauthorized hidden');
}finally{delete globalThis.__returnAlert;}
