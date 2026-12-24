import {z} from 'zod';
import {sessionEmployee,trustedOrigin} from '@/lib/auth';
import {intercomAddress,intercomScope} from '@/lib/courier-intercom';
import type {Order} from '@/lib/crm';
import {db} from '@/lib/db';
import {BodyTooLarge,readLimitedText} from '@/lib/request-body';

export const dynamic='force-dynamic';
const field=z.enum(['intercom','note']);
const input=z.object({orderId:z.string().min(1).max(200),field,scope:z.string().optional(),value:z.string().max(1000),previous:z.string().max(1000)});
const assigned="json_extract(o.data,'$.delivery')='moscow_courier' AND json_extract(o.data,'$.courier.id')=? AND NOT COALESCE(json_extract(o.data,'$.zvd'),0)";
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});

type Database=ReturnType<typeof db>;
const conflict=()=>reply({error:'Заказ или запись изменились. Обновите страницу перед сохранением.'},409);

// Bind previously saved private codes to the order address once. A later address
// edit must never move a code to the new destination. Keep the old table for rollback.
async function prepareIntercoms(d:Database,courier:string){
 await d.prepare(`CREATE TABLE IF NOT EXISTS courier_intercoms(
  courier_id TEXT NOT NULL,client_id TEXT NOT NULL,address_key TEXT NOT NULL,
  created_at TEXT NOT NULL,order_id TEXT NOT NULL,value TEXT NOT NULL,
  PRIMARY KEY(courier_id,client_id,address_key,created_at,order_id))`).run();
 await d.prepare('CREATE INDEX IF NOT EXISTS idx_courier_intercom_order ON courier_intercoms(courier_id,order_id)').run();
 const legacy=await d.prepare(`SELECT o.data,o.version,n.value FROM courier_private_fields n
  JOIN orders o ON o.id=n.order_id WHERE n.courier_id=? AND n.field='intercom' AND ${assigned}
  AND NOT EXISTS (SELECT 1 FROM courier_intercoms i WHERE i.courier_id=n.courier_id AND i.order_id=o.id)`)
  .bind(courier,courier).all<{data:string;version:number;value:string}>();
 if(legacy.results.length)await d.batch(legacy.results.map(row=>{
  const order=JSON.parse(row.data) as Order;
  return d.prepare(`INSERT OR IGNORE INTO courier_intercoms
   SELECT ?,o.client_id,?,json_extract(o.data,'$.createdAt'),o.id,? FROM orders o
   WHERE o.id=? AND o.version=? AND ${assigned}`)
   .bind(courier,intercomAddress(order),row.value,order.id,row.version,courier);
 }));
}

// Empty values are intentional. Clearing an inherited code stops inheritance.
async function intercoms(d:Database,courier:string){
 const rows=await d.prepare(`SELECT o.id,json_object('id',o.id,'clientId',o.client_id,'address',json_extract(o.data,'$.address'),
  'addressParts',json_extract(o.data,'$.addressParts')) AS data,i.address_key,i.value FROM courier_intercoms i
  JOIN orders o ON o.client_id=i.client_id WHERE i.courier_id=? AND ${assigned}
  AND (i.created_at<json_extract(o.data,'$.createdAt') OR i.order_id=o.id)
  ORDER BY i.created_at DESC,i.order_id DESC`).bind(courier,courier)
  .all<{id:string;data:string;address_key:string;value:string}>();
 const seen=new Set<string>(),entries=[];
 for(const row of rows.results){
  if(seen.has(row.id))continue;
  const order=JSON.parse(row.data) as Order;
  if(intercomAddress(order)!==row.address_key)continue;
  seen.add(row.id);
  if(row.value)entries.push({orderId:row.id,field:'intercom',value:row.value,scope:intercomScope(order)});
 }
 return entries;
}

async function saveIntercom(d:Database,courier:string,entry:z.infer<typeof input>){
 const {orderId,value,previous,scope}=entry;
 if(value.length>80)return reply({error:'Код домофона должен быть не длиннее 80 символов'},400);
 const row=await d.prepare(`SELECT o.data,o.version FROM orders o WHERE o.id=? AND ${assigned}`)
  .bind(orderId,courier).first<{data:string;version:number}>();
 if(!row)return conflict();
 const order=JSON.parse(row.data) as Order;
 if(scope!==undefined&&scope!==intercomScope(order))return conflict();
 const address=intercomAddress(order);
 // Compare against the effective value (including the previous delivery) inside the write.
 const result=await d.prepare(`INSERT INTO courier_intercoms
  SELECT ?,o.client_id,?,?,o.id,? FROM orders o WHERE o.id=? AND o.version=? AND ${assigned}
  AND COALESCE((SELECT i.value FROM courier_intercoms i
   WHERE i.courier_id=? AND i.client_id=o.client_id AND i.address_key=?
   AND (i.created_at<? OR i.order_id=o.id) ORDER BY i.created_at DESC,i.order_id DESC LIMIT 1),'')=?
  ON CONFLICT(courier_id,client_id,address_key,created_at,order_id) DO UPDATE SET value=excluded.value`)
  .bind(courier,address,order.createdAt,value.trim(),orderId,row.version,courier,courier,address,order.createdAt,previous).run();
 return result.meta.changes?reply({saved:true}):conflict();
}

async function notes(req:Request){
 const employee=await sessionEmployee(req.headers);
 if(!employee)return reply({error:'Требуется вход'},401);
 if(employee.role!=='courier'||employee.impersonation)return reply({error:'Доступно только в личном кабинете курьера'},403);
 if(req.method==='POST'&&!trustedOrigin(req.headers))return reply({error:'Запрос отклонён'},403);
 const d=db();
 await d.prepare('CREATE TABLE IF NOT EXISTS courier_private_fields(courier_id TEXT NOT NULL,order_id TEXT NOT NULL,field TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(courier_id,order_id,field))').run();
 await prepareIntercoms(d,employee.id);
 if(req.method==='GET'){
  const rows=await d.prepare(`SELECT n.order_id AS orderId,n.field,n.value FROM courier_private_fields n JOIN orders o ON o.id=n.order_id WHERE n.courier_id=? AND ${assigned} AND n.field='note' AND n.value<>''`).bind(employee.id,employee.id).all();
  return reply([...rows.results,...await intercoms(d,employee.id)]);
 }
 try{
  const entry=input.parse(JSON.parse(await readLimitedText(req,12000)));
  if(entry.field==='intercom')return saveIntercom(d,employee.id,entry);
  const {orderId,field:key,value,previous}=entry;
  const result=await d.prepare(`INSERT INTO courier_private_fields(courier_id,order_id,field,value)
   SELECT ?,o.id,?,? FROM orders o WHERE o.id=? AND ${assigned}
   AND COALESCE((SELECT value FROM courier_private_fields WHERE courier_id=? AND order_id=o.id AND field=?),'')=?
   ON CONFLICT(courier_id,order_id,field) DO UPDATE SET value=excluded.value`)
   .bind(employee.id,key,value,orderId,employee.id,employee.id,key,previous).run();
  if(!result.meta.changes)return conflict();
  return reply({saved:true});
 }catch(error){
  if(error instanceof BodyTooLarge||error instanceof SyntaxError||error instanceof z.ZodError)return reply({error:'Проверьте введённые данные'},error instanceof BodyTooLarge?413:400);
  throw error;
 }
}
export const GET=notes;
export const POST=notes;
