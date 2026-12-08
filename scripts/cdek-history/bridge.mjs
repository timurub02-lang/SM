import http from 'node:http';
import {browserHttp,browserUpgrade} from './browser-proxy.mjs';
import {timingSafeEqual} from 'node:crypto';
import {searchHistory} from './history.mjs';
const secret=process.env.CDEK_HISTORY_TOKEN;
if(!secret||secret.length<32)throw Error('Missing service credential');
async function browserToken(){
 const targets=await (await fetch('http://127.0.0.1:9222/json/list',{signal:AbortSignal.timeout(3000)})).json();
 const target=targets.find(t=>t.type==='page'&&new URL(t.url).origin==='https://ek5.cdek.ru');
 if(!target)throw Error('Войдите в СДЭК в серверном браузере.');
 return new Promise((resolve,reject)=>{
  const ws=new WebSocket(target.webSocketDebuggerUrl);
  const timer=setTimeout(()=>{ws.close();reject(Error('Браузер СДЭК не отвечает.'));},5000);
  const finish=(error,value)=>{clearTimeout(timer);ws.close();error?reject(error):resolve(value);};
  ws.onopen=()=>ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'sessionStorage.getItem("pwt") || localStorage.getItem("pwt")',returnByValue:true}}));
  ws.onerror=()=>finish(Error('Браузер СДЭК недоступен.'));
  ws.onmessage=e=>{const data=JSON.parse(e.data);if(data.id!==1)return;const value=data.result?.result?.value;if(typeof value!=='string'||value.length<100)finish(Error('Войдите в СДЭК в серверном браузере.'));else finish(null,value);};
 });
}
function authorized(req){const got=(req.headers.authorization||'').replace(/^Bearer /,'');return Buffer.byteLength(got)===Buffer.byteLength(secret)&&timingSafeEqual(Buffer.from(got),Buffer.from(secret));}
let busy=false;
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json; charset=utf-8');
 const send=(status,data)=>{res.writeHead(status);res.end(JSON.stringify(data));};
 if(!authorized(req))return send(403,{error:'Forbidden'});
 if(req.url?.startsWith('/browser/'))return browserHttp(req,res);
 if(req.method!=='POST'||!['/history','/status'].includes(req.url))return send(404,{error:'Not found'});
 if(busy)return send(429,{error:'СДЭК занят другим поиском. Повторите через несколько секунд.'});
 busy=true;
 try{
  let body='';for await(const chunk of req){body+=chunk;if(body.length>2048)throw Error('Слишком большой запрос.');}
  const input=JSON.parse(body||'{}');const token=await browserToken();
  if(req.url==='/status'){
   const response=await fetch('https://gateway.cdek.ru/order/web/journal/getFilterData',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json','X-Auth-Token':token,'X-User-Lang':'rus','X-User-Locale':'ru_RU'},body:JSON.stringify({sort:[{field:'orderDate',value:'desc'}],offset:0,limit:1,fields:[],columns:['orderNumber']})});
   if(response.status===401||response.status===403)return send(200,{connected:false});
   if(!response.ok)throw Error('СДЭК временно недоступен.');
   const data=await response.json();if(!Array.isArray(data.items))throw Error('Формат ответа СДЭК изменился.');
   return send(200,{connected:true});
  }
  send(200,await searchHistory({phone:input.phone,token}));
 }catch(error){
  const message=error instanceof Error?error.message:'';
  const safe=/^(Введите российский|Войдите|Браузер СДЭК|СДЭК |ЭК5 |Формат ответа|Слишком|Список|Неоднозначные|Некорректная|Не удалось получить|Достигнут)/.test(message)?message:'Не удалось получить историю СДЭК. Повторите позже.';
  send(502,{error:safe});
 }finally{busy=false;}
});
server.on('upgrade',(req,socket,head)=>browserUpgrade(req,socket,head,authorized(req)));
server.requestTimeout=55000;server.headersTimeout=10000;
server.listen(8787,process.env.CDEK_HISTORY_BIND||'127.0.0.1');
