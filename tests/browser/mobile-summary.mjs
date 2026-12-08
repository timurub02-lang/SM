// Manual UI check: build Next first; set CHROME_BIN and optionally MOBILE_WIDTH. Synthetic data only.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
const cwd=process.cwd(),dir=mkdtempSync('/tmp/crm-mobile-599-'),db=new DatabaseSync(dir+'/test.db');
const {authSchema}=await import(cwd+'/lib/auth-schema.ts'),{hashPassword}=await import(cwd+'/lib/auth-crypto.ts');
db.exec(readFileSync('drizzle/0000_cynical_monster_badoon.sql','utf8'));for(const sql of authSchema)db.exec(sql);
for(const [id,role] of [['admin','admin'],['op','operator']])db.prepare('insert into employees(id,data) values(?,?)').run(id,JSON.stringify({id,role,name:id,login:id,department:"1",version:1,salary:0,bonus:0,baseAccess:'both'}));
for(const [id,department] of [['head1','1'],['head2','2'],['A_Emil','5'],['A_Alena','5']])db.prepare('insert into employees(id,data) values(?,?)').run(id,JSON.stringify({id,role:'department_head',department,name:'Руководитель '+id,login:id,leaderPremium:true,version:1}));
const pw='SyntheticMobileOnly123';
db.prepare('insert into auth_accounts values(?,?,1)').run('admin',await hashPassword(pw));
db.prepare('insert into settings values(?,?)').run('main',JSON.stringify({retentionDays:30}));
db.prepare('insert into clients(id,phone,data) values(?,?,?)').run('c','+79990009901',JSON.stringify({id:'c',name:'Тест Мобильный Клиент',phone:'+79990009901',sheet:'П',baseType:'M',owner:'',createdAt:new Date().toISOString(),version:1,city:'',address:'Тестовая улица',source:'test'}));
const ts=new Date().toISOString();
for(const [id,zvd] of [['SK-123456',false],['SK-999999',true]]){
 const row={id,clientId:'c',manager:'op',status:process.env.STAGE||'check',delivery:'cdek_courier',address:'Тестовая улица',items:[{name:'Тестовый товар',price:100,quantity:1}],createdAt:ts,updatedAt:ts,contact:'none',round:1,...(zvd?{zvd:{at:ts,by:'admin'}}:{})};
 db.prepare('insert into orders(id,client_id,data) values(?,?,?)').run(id,'c',JSON.stringify(row));
}
db.prepare("update orders set data=json_set(data,'$.confirmedAt',?) where id='SK-123456'").run(ts);
db.prepare('insert into orders(id,client_id,data) values(?,?,?)').run('past-created','c',JSON.stringify({id:'past-created',clientId:'c',manager:'op',createdAt:'2025-01-01T12:00:00Z',status:'redeemed',redeemedAt:ts,shippedAt:ts,delivery:'russian_post',items:[{price:300,quantity:1,name:'Тест'}]}));
const {currentPremiumPeriod}=await import(cwd+'/lib/premium-periods.ts');
const period=currentPremiumPeriod(new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'})).id;
const base='http://127.0.0.1:39185',server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p','39185','-H','127.0.0.1'],{env:{...process.env,CRM_RUNTIME:'miran',CRM_ORIGIN:base,CRM_DATABASE_PATH:dir+'/test.db'},stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let chrome;
try{
 for(let i=0;i<60;i++){try{await fetch(base+'/login');break}catch{await sleep(250)}}
 const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({login:'admin',password:pw})});assert.equal(login.status,200);
 chrome=spawn(process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-background-networking','--disable-sync','--no-first-run','--remote-debugging-port=39186','--user-data-dir='+dir+'/chrome','about:blank'],{stdio:'ignore'});
 let target;for(let i=0;i<80;i++){try{target=(await(await fetch('http://127.0.0.1:39186/json')).json()).find(x=>x.type==='page');if(target)break}catch{}await sleep(150)}
 const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
 let id=0;const queue=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(queue.has(m.id)){queue.get(m.id)(m);queue.delete(m.id)}};
 function call(method,params={}){return new Promise(r=>{queue.set(++id,r);ws.send(JSON.stringify({id,method,params}))})}
 const cookie=login.headers.get('set-cookie').split(';')[0].split('=');
 await call('Network.setCookie',{url:base,path:"/",secure:true,httpOnly:true,name:cookie[0],value:cookie[1]});await call('Emulation.setDeviceMetricsOverride',{width:Number(process.env.MOBILE_WIDTH||390),height:844,deviceScaleFactor:1,mobile:true});await call('Page.enable');await call('Page.addScriptToEvaluateOnNewDocument',{source:`const originalFetch=window.fetch;window.fetch=async function(url,options){
 if(String(url).startsWith('/api/cash?scope=all'))return Response.json({accounts:[{id:'head1',role:'department_head',name:'РК Один',login:'head1',balance:100000,pending:900000},{id:'head2',role:'department_head',name:'РК Два',login:'head2',balance:200000,pending:0},{id:'A_Emil',role:'department_head',name:'Эмиль',login:'A_Emil',balance:0,pending:0},{id:'A_Alena',role:'department_head',name:'Алёна',login:'A_Alena',balance:999000,pending:0}]});
 if(String(url)==='/api/partner-cash')return Response.json({accountBalance:77700,premium:0,accountRemaining:77700,period:${JSON.stringify(period)}});
 if(String(url).startsWith('/api/premium?'))return Response.json({activePeriod:${JSON.stringify(period)},lifecycle:{status:'open'},payroll:[{department:'1',payout:1500,input:{sz:false}},{department:'1',payout:9000,input:{sz:true}},{department:'2',payout:1000,input:{sz:false}}]});
 return originalFetch.apply(this,arguments);
 };`});await call('Page.navigate',{url:base});
 async function ev(exp){return (await call('Runtime.evaluate',{expression:exp,returnByValue:true})).result?.result?.value}
 async function until(exp){for(let i=0;i<80;i++){if(await ev("!!("+exp+")"))return;await sleep(200)}throw Error(exp+' / '+(await ev('document.body.innerText'))?.slice(0,600))}
 const nav='document.querySelector("nav[aria-label=\"Разделы мобильной CRM\"]")';
 const menu=(s)=>`Array.from(document.querySelectorAll('.crm-mobile nav[aria-label="Разделы мобильной CRM"] button')).find(e=>e.textContent.startsWith(${JSON.stringify(s)}))`;
 await until('document.querySelector(".mobile-stats-trigger")');await ev('document.querySelector(".mobile-stats-trigger").click()');
 await until('document.querySelector(".mobile-total-card")');
 assert.deepEqual(await ev('Array.from(document.querySelectorAll(".mobile-stats-dialog [role=tab]")).map(e=>e.textContent)'),['Созданные','Выкупы','Отправленные']);
 assert.equal(await ev('document.querySelector(".mobile-total-card > strong").textContent'),'2 заказов');
 assert.equal(await ev('document.querySelectorAll(".mobile-total-card > strong")[1].textContent'),'1 заказов');
 assert.ok((await ev('document.querySelector(".mobile-total-card > p").textContent')).includes('200'));
 const fit=()=>ev('Array.from(document.querySelectorAll(".mobile-stats-dialog,.mobile-total-card,.mobile-department-cash")).every(e=>e.scrollWidth<=e.clientWidth+1)&&document.documentElement.scrollWidth<=innerWidth');
 assert.ok(await fit(),'mobile statistics overflow');
 for(const tab of ['Выкупы','Отправленные']){await ev(`Array.from(document.querySelectorAll('[role=tab]')).find(e=>e.textContent===${JSON.stringify(tab)}).focus()`);await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter'});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter'});await until('document.querySelectorAll(".mobile-total-card").length===1');assert.equal(await ev('document.querySelector(".mobile-total-card > strong").textContent'),'1 заказов');assert.ok((await ev('document.querySelector(".mobile-total-card > p").textContent')).includes('300'));assert.ok(await fit());}
 await ev(`Array.from(document.querySelectorAll('[role=tab]')).find(e=>e.textContent==='Созданные').focus()`);await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter'});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter'});
 await ev(`const input=document.querySelector('[aria-label="Начало периода"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'2099-01-01');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));`);
 await until('document.querySelector(".mobile-stats-dialog [role=alert]")');
 assert.equal(await ev('document.querySelectorAll(".mobile-total-card").length'),0);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await until('!document.querySelector(".mobile-stats-dialog")');await ev(menu('Финансы')+'.click()');
 await until('document.querySelectorAll(".mobile-department-cash").length===2&&!document.querySelector(".mobile-department-cash").textContent.includes("Загрузка")');
 assert.deepEqual(await ev('Array.from(document.querySelectorAll(".mobile-department-cash h2")).map(e=>e.textContent)'),['SKP','POD']);
 assert.ok(await ev("Array.from(document.querySelectorAll('.crm-mobile-row')).some(e=>e.textContent.includes('Эмиль')&&e.textContent.includes('777'))"),'Partner cash keeps its separate balance');
 assert.ok(await ev("!document.querySelector('.crm-mobile').innerText.includes('Алёна')"),'Hidden cash remains hidden');
 const values=await ev('Array.from(document.querySelectorAll(".mobile-department-cash")).map(e=>Array.from(e.querySelectorAll("dd")).map(v=>v.textContent.replace(/[^0-9]/g,"")))');
 assert.deepEqual(values,[['1000','1500','500'],['2000','1000','0']]);assert.ok(await fit(),'finance overflow');
 const shot=await call('Page.captureScreenshot',{format:'png'});writeFileSync('/tmp/mobile-summary-finance.png',Buffer.from(shot.result.data,'base64'));
 console.log('Verified three tabs, created/confirmed totals, date validation, department cash/premium/shortage, SZ excluded, pending transfers excluded, width='+process.env.MOBILE_WIDTH);
 console.log('PASS');ws.close();
}finally{chrome?.kill();server.kill();db.close()}
