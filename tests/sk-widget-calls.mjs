import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {skLoginScope,skWidgetConfig} from '../lib/sk-widget-calls.ts';
import {rememberSkLogin,savedSkLogin,forgetSkLogin} from '../lib/sk-card-login.ts';

const crm='https://crm.smanalytics.ru',origin='https://phone.smcrm.ru';
const operator={id:'operator-10',role:'operator'};
const env={origin,cardCalls:true,cardUsers:{'operator-10':'21'}};
assert.deepEqual(skWidgetConfig(operator,crm,env),{origin,skUserId:'21'});
assert.deepEqual(skWidgetConfig(operator,crm,{origin,cardCalls:true},{'operator-10':21}),{origin,skUserId:'21'});
for(const users of [{},{'operator-10':'invalid'},{'operator-10':21,another:21}]){
  assert.deepEqual(skWidgetConfig(operator,crm,{origin,cardCalls:true},users),{origin,skUserId:''});
}
for(const role of ['courier','purchasing'])assert.equal(skWidgetConfig({...operator,role},crm,env),null);
assert.equal(skWidgetConfig({...operator,impersonation:{}},crm,env),null);
for(const config of [{},{origin,pilots:{'operator-10':'21'},incoming800:true},{...env,cardCalls:false},{...env,origin:crm},{...env,origin:'https://smcrm.ru'},{...env,origin:origin+'/path'}]){
  assert.equal(skWidgetConfig(operator,crm,config),null);
}

const source=readFileSync(new URL('../public/sk-phone/phone.mjs',import.meta.url),'utf8');
function fixture(href=origin+'/sk-phone/index.html'){
  const channel=href.endsWith('#crm-card')?'sm-sk-phone-v3':href.endsWith('#crm-phone')?'sm-sk-phone-v2':'sm-sk-phone-v1';
  const messages=[],scripts=[],dialed=[],results=[];
  const parent={postMessage:(data,target)=>{assert.equal(target,crm);messages.push(data);}};
  const listeners=new Map(),modelEvents=new Map(),ours={id:1234,isEnded:()=>false,get:()=>9};
  let widget,receive;
  class Phone{
    constructor(){widget=this;this.user={id:21};this.settings={hide_phone_numbers:true,status:'ready'};this.phoneModel={get:key=>this.settings[key],on:(key,cb)=>modelEvents.set(key,cb),currentCall:null};}
    on(key,cb){listeners.set(key,cb);}
    getCurrentUser(){return this.user;}
    show(){}
    login({email,api_key}){assert.equal(email,'operator@example.test');assert.ok(api_key);}
    hangupActiveCall(){this.hungUp=true;return true;}
    isResultFormOpened(){return true;}
    setResult(s,r){results.push([s,r]);const ok=this.acceptSave;return {done(cb){if(ok)cb();return this;},fail(cb){if(!ok)cb();}};}
    makeCall(n){
      dialed.push(n);this.phoneModel.currentCall=ours;
      this.callPanel={model:ours,callResult:{scenarios:{models:[{id:9,get:()=>'Сценарий',scenarioResults:{models:[{id:4,get:()=>'Перезвонить'}]}}]}}};
      return {done(cb){cb(ours);return this;},fail(){}};}
  }
  const window={addEventListener:(type,cb)=>{if(type==='message')receive=cb;},Tube:{Widgets:{Phone}}};
  vm.runInNewContext(source,{window,parent,URL,location:new URL(href),document:{createElement:()=>({}),head:{append:s=>scripts.push(s)}}});
  const send=(type,fields={},overrides={})=>receive({source:parent,origin:crm,data:{channel,type,...fields},...overrides});
  const init=()=>{send('init',{operatorId:'21'});assert.equal(scripts.length,1);window.Tube.ready();listeners.get('ready')();return widget;};
  return {messages,scripts,dialed,send,init,modelEvents,ours,listeners,results};
}
const payload={attempt:'a',number:'+70000000000'};
for(const href of [crm+'/sk-phone/index.html',origin+'/sk-phone/index.html?bad=1']){
  const f=fixture(href);f.send('init',{operatorId:'21'});assert.equal(f.scripts.length,0);
}
const f=fixture();f.send('init',{operatorId:'21'},{source:{}});f.send('init',{operatorId:'21'},{origin:'https://external.example'});assert.equal(f.scripts.length,0);
f.init();assert.equal(f.messages.at(-1).ready,true);assert.equal(f.dialed.length,0);
f.send('dial',payload,{source:{}});assert.equal(f.dialed.length,0);
f.send('dial',payload);f.send('dial',payload);assert.deepEqual(f.dialed,[payload.number]);
f.modelEvents.get('call:connected')({});f.modelEvents.get('call:ended')({});assert.equal(f.messages.filter(m=>m.type==='event').length,0);
f.modelEvents.get('call:connected')(f.ours);f.modelEvents.get('call:ended')(f.ours);
assert.deepEqual(f.messages.filter(m=>m.type==='event').map(m=>m.event),['connected','answered-end']);
for(const alter of [p=>{p.user.id=22;},p=>{p.settings.hide_phone_numbers=false;},p=>{p.settings.status='disconnected';},p=>{p.phoneModel.currentCall={isEnded:()=>false};}]){
  const f=fixture();alter(f.init());f.send('dial',payload);assert.equal(f.dialed.length,0);assert.equal(f.messages.at(-1).event,'failed');
}
const native=fixture(origin+'/sk-phone/index.html#crm-phone'),engine=native.init();
native.send('dial',payload);native.send('dial',payload);
assert.deepEqual(native.dialed,[payload.number]);
native.send('hangup',{attempt:'other'});assert.equal(engine.hungUp,undefined);
native.send('hangup',{attempt:'a'},{source:{}});assert.equal(engine.hungUp,undefined);
engine.callPanel.model={};native.send('hangup',{attempt:'a'});assert.equal(engine.hungUp,undefined);
engine.callPanel.model=native.ours;native.send('hangup',{attempt:'a'});assert.equal(engine.hungUp,true);
native.send('save',{attempt:'a',scenario:'9',result:'4'});assert.deepEqual(native.results,[]);
native.modelEvents.get('call:connected')(native.ours);native.modelEvents.get('call:ended')(native.ours);
assert.equal(native.messages.at(-2).type,'options');assert.equal(native.messages.at(-2).scenarios[0].results[0].name,'Перезвонить');
native.send('save',{attempt:'a',scenario:'9',result:'88'});assert.equal(native.messages.at(-1).type,'save-error');assert.deepEqual(native.results,[]);
native.send('save',{attempt:'a',scenario:'9',result:'4'});assert.equal(native.messages.at(-1).type,'save-error');
engine.acceptSave=true;
native.send('save',{attempt:'a',scenario:'9',result:'4'});assert.equal(native.messages.at(-1).type,'saved');
native.send('save',{attempt:'a',scenario:'9',result:'4'});assert.deepEqual(native.results,[[9,4],[9,4]]);
const other=fixture(origin+'/sk-phone/index.html#crm-phone'),foreign=other.init();
foreign.user.id=98;other.send('dial',payload);assert.equal(other.dialed.length,0);
console.log('Card calling, account isolation, native hangup and confirmed provider results passed.');

const card=fixture(origin+'/sk-phone/index.html#crm-card'),cardPhone=card.init();
cardPhone.setResult=undefined;
cardPhone.isResultFormOpened=undefined;
card.send('dial',payload);
assert.deepEqual(card.dialed,[payload.number]);
card.modelEvents.get('call:ended')(card.ours);
card.modelEvents.get('call:ended')(card.ours);
card.send('options',{attempt:'a'});card.send('save',{attempt:'a',scenario:'9',result:'4'});
assert.deepEqual(card.messages.filter(m=>m.type==='event').map(m=>m.event),['ended']);
assert.equal(card.messages.some(m=>m.type==='options'),false);
assert.deepEqual(card.results,[]);

const values=new Map();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k),removeItem:k=>values.delete(k)}});
const config={origin,skUserId:'21'},secret='s'.repeat(32);
const scope=(session='a',actor='one',settings=config)=>skLoginScope(session.repeat(64),actor,settings,secret);
const credentials={email:'one@example.test',apiKey:'sample-key-123'};
await rememberSkLogin(scope(),credentials);
assert.deepEqual(await savedSkLogin(scope()),credentials);
assert.ok(![...values.values()].some(blob=>blob.includes(credentials.apiKey)||blob.includes(credentials.email)));
for(const other of [scope('b'),scope('a','two'),scope('a','one',{...config,skUserId:'32'}),undefined]){
 assert.equal(await savedSkLogin(other),null);
}
forgetSkLogin();assert.equal(await savedSkLogin(scope()),null);
console.log('CRM results and encrypted login isolation passed.');
