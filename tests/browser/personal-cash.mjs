// Run after a local Next build. Uses only synthetic operations in an isolated Chrome profile.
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
const dir=mkdtempSync(join(tmpdir(),'crm-personal-cash-'));
try{
 // Headless virtual time advances timers but may skip exit animation frames.
 const styles=css.map(file=>'<link rel="stylesheet" href="'+pathToFileURL(resolve('.next',file))+'">').join('');
 writeFileSync(join(dir,'index.html'),'<!doctype html><meta charset="utf-8">'+styles+'<style>*{animation:none!important;transition:none!important}</style><div id="root"></div><script src="test.js"></script>');
 await build({bundle:true,jsx:'automatic',outfile:join(dir,'test.js'),define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'isolate-personal-cash',setup(b){
   b.onResolve({filter:/^@\/components\/(premium-orders|employee-cash|cdek-payment-conflicts|partner-cash)$/},args=>({path:args.path,namespace:'stub'}));
   b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export const PremiumOrders=()=>null,EmployeeCash=()=>null,CdekPaymentConflicts=()=>null,PartnerCash=()=>null;'}));
  }}],
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
   import {createRoot} from 'react-dom/client';
   import {Finances} from './components/finances';
   const root=createRoot(document.querySelector('#root'));
   const show=role=>root.render(<Finances employee={{role,id:role,login:'demo'}} orders={[]} employees={[]} clients={[]}/>);
   let count=40;
   window.fetch=async url=>{
    const actor=new URL(url,location.href).searchParams.get('actorId');
    const operations=Array.from({length:count},(_,i)=>({
     id:String(i),kind:i===2?'transfer':'add',purpose:'Entry '+i,recipient:actor,amount:1500,
     date:i===0?'2025-01-01':'2025-01-02',created_at:new Date(1735900000000-i*60000).toISOString(),
     accepted_at:i===2?null:'2025-01-03T09:00:00Z',sender_name:i===2?'Sender':''
    }));
    return {ok:true,json:async()=>({operations,balance:count*1500,recipients:[]})};
   };
   const get=s=>document.querySelector(s), rows=s=>[...document.querySelectorAll(s+' tbody tr')];
   const wait=ms=>new Promise(r=>setTimeout(r,ms));
   const check=(v,m)=>{if(!v)throw Error(m)};
   const panel='.personal-cash-panel', dialog='[role=dialog]';
   (async()=>{
    show('admin');await wait(250);
    const trigger=get(panel+' button.cash-balance');
    check(rows(panel).length===1&&rows(panel)[0].cells[1].textContent==='Entry 0','latest entry only');
    check(get('.cash-pending-row button')&&!get('.cash-pending-row button').disabled,'pending transfer available');
    trigger.focus();trigger.querySelector('strong').click();await wait(350);
    check(rows(dialog).length===count&&rows(dialog).every((r,i)=>r.cells[1].textContent==='Entry '+i),'complete history in order');
    const body=get(dialog+' .sheet-body');
    check(body.scrollHeight>body.clientHeight&&getComputedStyle(body).overflowY==='auto','scrollable dialog');
    get(dialog+' [data-slot=dialog-close]').click();await wait(400);
    check(!get(dialog)&&rows(panel).length===1&&document.activeElement===trigger,'close and return to balance');
    show('department_head');await wait(200);
    check(rows(panel).length===3&&!get('button.cash-balance'),'head preview');
    get('.cash-history-heading button').click();await wait(100);
    check(rows(panel).length===count,'head expansion');
    show('purchasing');await wait(200);
    check(rows(panel).length===count,'standard history');
    count=0;show('admin');await wait(200);
    get('button.cash-balance').click();await wait(250);
    check(get(dialog).textContent.includes('Операций пока нет'),'empty history');
    document.body.dataset.result='ok';
   })().catch(e=>{document.body.dataset.result=e.message});
  `}});
 const result=spawnSync(chrome,['--headless=new','--disable-extensions','--disable-background-networking','--no-first-run',
  '--user-data-dir='+join(dir,'profile'),'--window-size=1440,900','--virtual-time-budget=5000','--dump-dom',pathToFileURL(join(dir,'index.html')).href],
  {encoding:'utf8',timeout:30000,maxBuffer:2**21});
 if(result.error)throw result.error;
 assert.equal(result.status,0,result.stderr.slice(-500));
 assert.equal(result.stdout.match(/data-result="([^"]+)"/)?.[1],'ok',result.stdout.slice(-260));
 console.log('Personal cash preview, modal, pending transfer, role-specific modes and empty state passed');
}finally{rmSync(dir,{recursive:true,force:true,maxRetries:3});}
