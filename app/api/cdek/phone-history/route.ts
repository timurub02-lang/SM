import {authenticated} from '@/lib/api-auth';
import {db} from '@/lib/db';
import type {Employee,Order,Client} from '@/lib/crm';
export const GET=authenticated(async req=>{
 const url=new URL(req.url),actorId=url.searchParams.get('actorId');
 const staff=await db().prepare('SELECT data FROM employees WHERE id=?').bind(actorId).first<{data:string}>();
 if(!staff|| (JSON.parse(staff.data) as Employee).role!=='admin')return Response.json({error:'Недостаточно прав'},{status:403});
 const endpoint=process.env.CDEK_HISTORY_URL,token=process.env.CDEK_HISTORY_TOKEN;
 if(!endpoint||!token)return Response.json({error:'Подключение СДЭК ещё не настроено.'},{status:503});
 const orderId=url.searchParams.get('orderId');let phone:string|undefined;
 if(orderId){
  const row=await db().prepare('SELECT data FROM orders WHERE id=?').bind(orderId).first<{data:string}>();
  if(!row)return Response.json({error:'Заказ не найден'},{status:404});
  const order=JSON.parse(row.data) as Order;
  const client=await db().prepare('SELECT data FROM clients WHERE id=?').bind(order.clientId).first<{data:string}>();
  phone=client?(JSON.parse(client.data) as Client).phone:undefined;
  if(!phone)return Response.json({error:'У клиента не указан телефон'},{status:400});
 }
 try{
  const response=await fetch(endpoint+(orderId?'/history':'/status'),{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(55000),headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({phone})});
  const data=await response.json();
  return Response.json(data,{status:response.status,headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Не удалось связаться с СДЭК. Повторите позже.'},{status:502});}
});
