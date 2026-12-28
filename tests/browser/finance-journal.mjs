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
const dir=mkdtempSync(join(tmpdir(),'crm-finance-journal-'));
try{
 // Headless virtual time advances timers but may skip exit animation frames.
 const styles=css.map(file=>'<link rel="stylesheet" href="'+pathToFileURL(resolve('.next',file))+'">').join('');
 writeFileSync(join(dir,'index.html'),'<!doctype html><meta charset="utf-8">'+styles+'<style>*{animation:none!important;transition:none!important}</style><div id="root"></div><script src="test.js"></script>');
 await build({bundle:true,jsx:'automatic',outfile:join(dir,'test.js'),define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
   import {createRoot} from 'react-dom/client';
   import {FinanceJournal} from './components/finance-journal';
   const get=s=>document.querySelector(s);
   const wait=ms=>new Promise(r=>setTimeout(r,ms));
   const check=(v,m)=>{if(!v)throw Error(m)};
   const dialog='[role=dialog]';
   window.fetch=async url=>{
    const params=new URL(url,location.href).searchParams;
    const premium=params.get('area')==='premium',page=Number(params.get('page'));
    const record={id:'1',author:'Тестовый автор',target:'Сотрудник',at:'2026-11-18T21:05:06.000Z',
     changes:premium?[{label:'Оклад',before:'100 ₽',after:'200 ₽'}]:[{label:'Сумма',after:'+125,52 ₽'}],
     action:premium?'Изменение '+page:'Пополнение'};
    return {ok:true,json:async()=>({rows:[record],size:1,total:premium?2:1})};
   };
   createRoot(get('#root')).render(<FinanceJournal/>);
   (async()=>{
    await wait(300);const trigger=get('.finance-journal-trigger');trigger.click();await wait(300);
    const text=()=>get(dialog).textContent;
    check(text().includes('100 ₽ → 200 ₽')&&text().includes('00:05:06'),'before, after, Moscow time');
    check(get(dialog).getBoundingClientRect().width<=innerWidth,'modal fits');
    get('.finance-journal-pages button:last-child').click();await wait(250);
    check(text().includes('Изменение 1'),'next page');
    get('.finance-journal-tabs button:last-child').click();await wait(250);
    check(text().includes('+125,52 ₽')&&!text().includes('Оклад'),'separate cash');
    get(dialog+' [data-slot=dialog-close]').click();await wait(300);
    check(!get(dialog)&&document.activeElement===trigger,'close');
    document.body.dataset.result='ok';
   })().catch(e=>{document.body.dataset.result=e.message});
  `}});
 const result=spawnSync(chrome,['--headless=new','--disable-extensions','--disable-background-networking','--no-first-run',
  '--user-data-dir='+join(dir,'profile'),'--window-size=1440,900','--virtual-time-budget=5000','--dump-dom',pathToFileURL(join(dir,'index.html')).href],
  {encoding:'utf8',timeout:30000,maxBuffer:2**21});
 if(result.error)throw result.error;
 assert.equal(result.status,0,result.stderr.slice(-500));
 assert.equal(result.stdout.match(/data-result="([^"]+)"/)?.[1],'ok',result.stdout.slice(-260));
 console.log('Finance journal dialog, pagination, tabs, timing, amounts and close passed');
}finally{rmSync(dir,{recursive:true,force:true,maxRetries:3});}
