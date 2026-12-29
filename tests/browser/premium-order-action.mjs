// Run after a local Next build. Uses only synthetic changes in an isolated Chrome profile.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const chrome=process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const manifest=readFileSync('.next/server/app/page_client-reference-manifest.js','utf8');
const css=[...new Set(manifest.match(/static\/css\/[\w-]+\.css/g))];
assert.ok(css.length);
const dir=mkdtempSync(join(tmpdir(),'crm-premium-order-action-'));
try{
 // Headless virtual time advances timers but may skip exit animation frames.
 const styles=css.map(file=>'<link rel="stylesheet" href="'+pathToFileURL(resolve('.next',file))+'">').join('');
 writeFileSync(join(dir,'index.html'),'<!doctype html><meta charset="utf-8">'+styles+'<style>*{animation:none!important;transition:none!important}</style><div id="root"></div><script src="test.js"></script>');
 await build({bundle:true,jsx:'automatic',outfile:join(dir,'test.js'),define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
   import {createRoot} from 'react-dom/client';
   import {PremiumOrders} from './components/premium-orders';
   const get=s=>document.querySelector(s),wait=()=>new Promise(r=>setTimeout(r,140));
   const check=(v,m)=>{if(!v)throw Error(m)};
   const period='2026-10-2',writes=[];
   let reloads=0;
   window.fetch=async (url,options={})=>{
    if(url==='/api/premium/exclusion'){
     writes.push(JSON.parse(options.body));
     return {ok:writes.length>1,json:async()=>({error:'Расчёт обновлён'})};
    }
    return {ok:true,json:async()=>({activePeriod:period,periods:[period],adjustments:{},payroll:[],periodCounts:{[period]:2}})};
   };
   const root=createRoot(get('#root'));
   const op={id:'op',department:'1',role:'operator',name:'Оператор',login:'test'};
   const orders=['accrued','paid'].map((status,i)=>({id:'Demo-'+i,manager:op.id,clientId:'client',status:'redeemed',version:7,
    delivery:'cdek_pickup',cdekRemittances:[{collectedCents:100000,amountCents:90000,registry:'test',paymentDate:'2026-10-25'}],
    premiumStage:{periodId:period,status}}));
   const show=async employee=>{
    root.render(<PremiumOrders key={employee.id} employee={employee} orders={orders} clients={[]} employees={[op]}
     onOpen={()=>{}} onReload={async()=>{reloads++;}}/>);
    await wait();
    const tab=[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent==='Заказы');
    tab.focus();tab.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true}));tab.click();await wait();
    check(document.body.textContent.includes('Demo-0'),'accrued row');
   };
   const selector='select.premium-order-stage',dialog='[role=dialog]';
   const choose=async()=>{const select=get(selector);select.value='exclude';select.dispatchEvent(new Event('change',{bubbles:true}));await wait();};
   (async()=>{
    await show(op);check(!get(selector),'operator read only');
    await show({id:'head',role:'department_head',department:'1',login:'test-head'});check(!get(selector),'head read only');
    await show({id:'admin',role:'admin',login:'admin'});
    check(document.querySelectorAll(selector).length===1,'admin accrued only');
    check(get(selector).selectedOptions[0].textContent==='Начислено','initial status');
    await choose();
    check(get(dialog).textContent.includes('Demo-0')&&get(dialog).textContent.includes('РК'),'confirmation');
    check(get('form button[type=submit]').disabled,'reason required');
    get('form button[type=button]').click();await wait();
    check(!get(dialog)&&!writes.length&&get(selector).value==='accrued','cancel');
    await choose();
    const field=get('textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'  Причина  ');
    field.dispatchEvent(new Event('input',{bubbles:true}));await wait();
    get('form button[type=submit]').click();await wait();
    check(get('[role=alert]')&&get('textarea').value.trim()==='Причина'&&!reloads,'failed save keeps comment');
    get('form button[type=submit]').click();await wait();
    const [post]=writes;
    check(writes.length===2&&post.id==='Demo-0'&&post.exclude&&post.reason==='Причина'&&post.version===7&&post.period===period,'request');
    check(reloads===1&&!get(dialog)&&!get(selector)&&!get('tbody').textContent.includes('Demo-0'),'remove without navigation');
    check(document.body.textContent.includes('Заказов: 1')&&document.body.textContent.includes('исключён из премии ОП и РК'),'totals');
    document.body.dataset.result='ok';
   })().catch(e=>{document.body.dataset.result=e.message});
  `}});
 const result=spawnSync(chrome,['--headless=new','--disable-extensions','--disable-background-networking','--no-first-run',
  '--user-data-dir='+join(dir,'profile'),'--window-size=1440,900','--virtual-time-budget=5000','--dump-dom',pathToFileURL(join(dir,'index.html')).href],
  {encoding:'utf8',timeout:30000,maxBuffer:2**21});
 if(result.error)throw result.error;
 assert.equal(result.status,0,result.stderr.slice(-500));
 assert.equal(result.stdout.match(/data-result="([^"]+)"/)?.[1],'ok',result.stdout.slice(-260));
 console.log('Payroll order action: role, status, cancel, confirmation, stale data and totals passed');
}finally{rmSync(dir,{recursive:true,force:true,maxRetries:3});}
