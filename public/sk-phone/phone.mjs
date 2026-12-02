// The audio engine stays on the isolated phone origin. Older open CRM tabs use v1.
const crmResults=location.hash==='#crm-card';
const native=crmResults||location.hash==='#crm-phone';
const channel=crmResults?'sm-sk-phone-v3':native?'sm-sk-phone-v2':'sm-sk-phone-v1';
const crmSites=['https://crm.smanalytics.ru','https://smcrm.ru'];
const loopback=host=>host==='localhost'||host==='127.0.0.1';
let crmOrigin='',operatorId='',phone,ready=false,used=false,ownCall,attempt='',answered=false,ended=false;
let authenticating=false,saving=false,saved=false;
const send=(type,fields={})=>parent.postMessage({channel,type,...fields},crmOrigin);
const sameUser=()=>String(phone?.getCurrentUser()?.id)===operatorId;
function supportsControls(){return !native||typeof phone?.hangupActiveCall==='function'&&(crmResults||['setResult','isResultFormOpened'].every(name=>typeof phone?.[name]==='function'));}
function canDial(){
  if(!ready||!supportsControls()||!sameUser()||phone.phoneModel.get('hide_phone_numbers')!==true)return false;
  if(!['registered','ready'].includes(phone.phoneModel.get('status')))return false;
  const current=phone.phoneModel.currentCall;
  return !current||current.isEnded();
}
function reportState(){
  const login=!!phone&&!ready&&!phone.authorized;
  let message=login?'Подключите свою учётную запись Скорозвона.':'Подключение телефонии…';
  if(ready){
    if(!supportsControls())message='Текущая версия Скорозвона не поддерживает управление звонком из CRM.';
    else if(!sameUser())message='В телефоне выполнен вход под другим сотрудником. Откройте CRM в своём профиле браузера.';
    else if(phone.phoneModel.get('hide_phone_numbers')!==true)message='В Скорозвоне для сотрудника выключено скрытие номеров.';
    else if(!['registered','ready'].includes(phone.phoneModel.get('status')))message='Ожидаем подключения телефонии. Проверьте доступ к микрофону.';
    else message=canDial()?'Телефон готов.':'У оператора уже есть звонок.';
  }
  send('state',{ready:canDial()&&!used,login:login&&!authenticating,message});
}
function finish(event){
  if(ended||!attempt)return;
  ended=true;send('event',{attempt,event});
  if(native&&!crmResults&&ownCall&&['ended','answered-end'].includes(event))publishOptions();
}
function handleCall(name,call){
  if(call!==ownCall||!attempt||ended)return;
  if(name==='call:connected'&&!answered){answered=true;send('event',{attempt,event:'connected'});}
  if(name==='call:ended')finish(answered?'answered-end':'ended');
}
function begin(){
  window.Tube=window.Tube||{};
  window.Tube.ready=()=>{
    try{
      phone=new window.Tube.Widgets.Phone({el:'#widget',canClose:false,waitActiveCall:true,waitCallResult:native&&!crmResults,disallowNormalStateOnActiveCall:true});
      phone.on('ready',()=>{authenticating=false;ready=true;reportState();});
      phone.on('authorized',()=>{authenticating=false;reportState();});
      phone.on('unauthorized',()=>{
        const rejected=authenticating;authenticating=false;ready=false;
        reportState();if(rejected)send('notice',{loginRejected:true,message:'Скорозвон отклонил вход. Проверьте почту и личный API-ключ.'});
        if(attempt)finish('unknown');
      });
      phone.phoneModel.on('change:hide_phone_numbers',reportState);
      phone.phoneModel.on('change:status',reportState);
      for(const name of ['call:started','call:ringing','call:connected','call:ended']){
        phone.phoneModel.on(name,call=>{handleCall(name,call);reportState();});
      }
      phone.show();reportState();
    }catch{send('state',{ready:false,message:'Не удалось запустить телефонию.'});}
  };
  const script=document.createElement('script');script.src='https://widget.skorozvon.ru/phone.js';
  script.onerror=()=>send('state',{ready:false,message:'Не удалось загрузить телефонию.'});
  document.head.append(script);
}
function dial(msg){
  if(used||typeof msg.attempt!=='string'||!msg.attempt||!/^\+7\d{10}$/.test(msg.number))return;
  used=true;attempt=msg.attempt;
  if(!canDial()){finish('failed');return;}
  try{
    phone.makeCall(msg.number).done(call=>{
      ownCall=call;
      if(call.isConnected?.())handleCall('call:connected',call);
      if(call.isEnded?.())handleCall('call:ended',call);
    }).fail(()=>finish('failed'));
  }catch{finish('unknown');}
}
function ownResultScenarios(){
  if(!sameUser()||!ended||!ownCall?.id||phone.callPanel?.model!==ownCall||!phone.isResultFormOpened())return [];
  return phone.callPanel.callResult?.scenarios?.models||[];
}
function publishOptions(){
  const scenarios=ownResultScenarios().map(s=>({
    id:String(s.id),name:s.get('name'),results:s.scenarioResults.models.map(r=>({id:String(r.id),name:r.get('name')}))
  })).filter(s=>s.results.length);
  send('options',{attempt,scenarios,defaultScenario:String(ownCall?.get('scenario_id')??'')});
}
function saveResult(msg){
  if(saved){send('saved',{attempt});return;}
  if(saving)return;
  const scenario=ownResultScenarios().find(s=>String(s.id)===msg.scenario);
  const result=scenario?.scenarioResults.models.find(r=>String(r.id)===msg.result);
  const failed=()=>{saving=false;send('save-error',{attempt,message:'Не удалось подтвердить результат в Скорозвоне. Проверьте соединение и повторите сохранение.'});};
  if(!result){failed();return;}
  saving=true;
  try{
    phone.setResult(scenario.id,result.id).done(()=>{
      saving=false;saved=true;send('saved',{attempt});
    }).fail(failed);
  }catch{failed();}
}
window.addEventListener('message',e=>{
  const msg=e.data;
  if(parent===window||e.source!==parent||!msg||msg.channel!==channel)return;
  if(!crmOrigin){
    if(msg.type!=='init'||!/^[1-9]\d{0,18}$/.test(msg.operatorId)||location.search||(location.hash&&!native)||e.origin==='null'||e.origin===location.origin||crmSites.includes(location.origin))return;
    if(!crmSites.includes(e.origin)&&!(loopback(location.hostname)&&loopback(new URL(e.origin).hostname)))return;
    crmOrigin=e.origin;operatorId=msg.operatorId;begin();return;
  }
  if(e.origin!==crmOrigin)return;
  if(msg.type==='dial'){dial(msg);return;}
  if(!native||!phone)return;
  if(msg.type==='login'&&!used&&!authenticating&&!phone.authorized&&typeof msg.email==='string'&&typeof msg.apiKey==='string'&&msg.email.length<=254&&msg.apiKey.length<=512&&msg.apiKey){
    authenticating=true;
    try{phone.login({email:msg.email,api_key:msg.apiKey});}catch{authenticating=false;reportState();}
    return;
  }
  if(!attempt||msg.attempt!==attempt)return;
  if(msg.type==='hangup'&&!ended){
    if(!sameUser()||!ownCall||phone.callPanel?.model!==ownCall||phone.phoneModel.currentCall!==ownCall||!phone.hangupActiveCall()){
      send('notice',{message:'Пока не удалось завершить этот вызов. Повторите ещё раз.'});
    }
  }
  if(!crmResults&&msg.type==='options'&&ended&&!saved)publishOptions();
  if(!crmResults&&msg.type==='save'&&ended)saveResult(msg);
});
