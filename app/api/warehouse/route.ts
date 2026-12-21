import {isBasketTotal} from '@/lib/basket-total';
import {accountRowsWhere} from '@/lib/cdek-accounts';
import {returnReconciliationView,reconcileReturnBatch} from '@/lib/return-reconciliation-batch';
import {canEditProductCost,productCostSchema,productCostKey,readProductCosts} from '@/lib/warehouse-cost';
import {canViewReturnReconciliation,warehouseReadOnly} from '@/lib/permissions';
import {readLimitedText} from '@/lib/request-body';
import {authenticated} from '@/lib/api-auth';
import {initInventory} from '@/lib/inventory';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {db} from '@/lib/db';
import {warehouseAddressSchema,productSchema} from '@/lib/warehouse';
import {z} from 'zod';
import {cdekToken} from '@/lib/cdek';
async function offices(query:URLSearchParams){
 const row=await db().prepare(`SELECT data FROM settings WHERE ${accountRowsWhere} ORDER BY id LIMIT 1`).first<{data:string}>();
 if(!row)throw Error('Подключите аккаунт СДЭК в настройках');const keys=JSON.parse(row.data);const token=await cdekToken(keys.clientId,keys.clientSecret);
 const r=await fetch('https://api.cdek.ru/v2/deliverypoints?'+query,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('Не удалось загрузить ПВЗ СДЭК');const list=await r.json() as any[];if(!Array.isArray(list))throw Error('СДЭК не вернул список ПВЗ');
 return list.filter(x=>x.status==='ACTIVE'&&x.is_reception).map(x=>({code:x.code,address:x.location?.address_full||x.location?.address||x.code}));
}
async function init(){await initInventory();await db().prepare('CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY,name_key TEXT UNIQUE NOT NULL,data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1)').run();await db().prepare("INSERT OR IGNORE INTO settings(id,data) VALUES('warehouse-address',?)").bind(JSON.stringify({address:'127422',postalCode:'127422'})).run();}
async function permitted(actorId:string,readOnly=false){const r=await db().prepare('SELECT data FROM employees WHERE id=?').bind(actorId).first<{data:string}>();if(!r)return false;const {role}=JSON.parse(r.data);return ['admin','logistic','chief_logistic'].includes(role)||readOnly&&warehouseReadOnly(role);}
async function costAccess(actorId:string){const r=await db().prepare('SELECT data FROM employees WHERE id=?').bind(actorId).first<{data:string}>();return !!r&&canEditProductCost(JSON.parse(r.data).role);}
async function handleGET(req:Request){
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 if(new URL(req.url).searchParams.has('catalog')){await init();const rows=await db().prepare('SELECT p.id,p.data,s.available,s.blocked FROM products p JOIN product_stock s ON s.id=p.id WHERE NOT EXISTS(SELECT 1 FROM lv_stock l WHERE l.product_id=p.id AND l.active=0) ORDER BY p.name_key').all<{id:string;data:string;available:number;blocked:number}>();return Response.json({products:rows.results.map(r=>{const p=JSON.parse(r.data);return {id:r.id,name:p.name,tag:p.tag||'',available:r.available,blocked:!!r.blocked};})},{headers:{'Cache-Control':'no-store'}});}
 const query=new URL(req.url).searchParams,actorId=query.get('actorId')||'';
 if(query.has('returnReconciliation')){
  const actor=await db().prepare('SELECT data FROM employees WHERE id=?').bind(actorId).first<{data:string}>();
  const role=actor&&JSON.parse(actor.data).role;
  if(!role||!canViewReturnReconciliation(role))return Response.json({error:'Нет доступа к сверке возвратов'},{status:403});
  const batch=await returnReconciliationView(db());
  if(role==='redemption')batch.rows=batch.rows.filter(row=>row.check?.state!=='confirmed');
  return Response.json(batch,{headers:{'Cache-Control':'no-store'}});
 }
 if(!await permitted(actorId,true))return Response.json({error:'Склад доступен администратору и логисту'},{status:403});
 if(new URL(req.url).searchParams.has('movements')){await init();const r=await db().prepare(`SELECT m.id,m.quantity,m.reason,m.at,COALESCE(json_extract(e.data,'$.login'),m.actor_id) AS actor FROM stock_movements m LEFT JOIN employees e ON e.id=m.actor_id WHERE m.product_id=? ORDER BY m.at DESC LIMIT 30`).bind(new URL(req.url).searchParams.get('movements')).all();return Response.json({movements:r.results},{headers:{'Cache-Control':'no-store'}});}
 if(new URL(req.url).searchParams.has('points')){try{const postal=z.string().regex(/^\d{6}$/).parse(new URL(req.url).searchParams.get('postalCode'));return Response.json({points:await offices(new URLSearchParams({postal_code:postal,type:'PVZ',country_code:'RU',is_reception:'true'}))},{headers:{'Cache-Control':'no-store'}});}catch(e){return Response.json({error:e instanceof z.ZodError?'Укажите индекс из 6 цифр':e instanceof Error?e.message:'Не удалось загрузить ПВЗ'},{status:400});}}
 await init();const r=await db().prepare(`SELECT p.id,p.data,p.version,s.available,s.reserved,s.sold,s.supplied,s.blocked,l.lv_id,l.lv_name,l.synced_at,l.active AS lv_active,EXISTS(SELECT 1 FROM orders o,json_each(o.data,'$.items') i WHERE json_extract(i.value,'$.name')=json_extract(p.data,'$.name')) AS nameLocked FROM products p JOIN product_stock s ON s.id=p.id LEFT JOIN lv_stock l ON l.product_id=p.id WHERE l.product_id IS NULL OR l.active=1 ORDER BY p.name_key`).all<{id:string;data:string;version:number;available:number;reserved:number;sold:number;supplied:number;nameLocked:number;blocked:number;lv_id:string;lv_name:string;synced_at:string;lv_active:number}>();
 const addressRow=await db().prepare("SELECT data FROM settings WHERE id='warehouse-address'").first<{data:string}>();
 const costs=await costAccess(new URL(req.url).searchParams.get('actorId')||'')?(await readProductCosts(db())).costs:undefined;
 return Response.json({costs,warehouseAddress:JSON.parse(addressRow!.data),products:r.results.map(x=>({...JSON.parse(x.data),id:x.id,version:x.version,nameLocked:!!x.nameLocked,lv:x.lv_id?{id:x.lv_id,name:x.lv_name,syncedAt:x.synced_at,active:!!x.lv_active,blocked:!!x.blocked}:undefined,stock:{available:x.available,reserved:x.reserved,sold:x.sold,supplied:x.supplied}}))},{headers:{'Cache-Control':'no-store'}});
}
async function handlePOST(req:Request){
 if(!await getChatGPTUser())return Response.json({error:'Требуется вход'},{status:401});
 if(req.headers.get('sec-fetch-site')==='cross-site')return Response.json({error:'Запрос отклонён'},{status:403});
 try{
  const raw=await readLimitedText(req,16000);const p=JSON.parse(raw);if(raw.length>4000&&p.action!=='reconcileReturns')throw Error();
  if(p.action==='saveCost'){
   if(!await costAccess(z.string().parse(p.actorId)))return Response.json({error:'Недостаточно прав'},{status:403});
   const id=z.string().min(1).max(200).parse(p.productId),cost=productCostSchema.parse(p.cost);
   if(!await db().prepare('SELECT id FROM products WHERE id=?').bind(id).first())return Response.json({error:'Товар не найден'},{status:404});
   const data=JSON.stringify({...cost,revision:crypto.randomUUID()}),key=productCostKey(id);
   const result=cost.revision?await db().prepare("UPDATE settings SET data=json_set(data,'$.amount',?,'$.revision',?) WHERE id=? AND json_extract(data,'$.revision')=?").bind(cost.amount,JSON.parse(data).revision,key,cost.revision).run():await db().prepare('INSERT OR IGNORE INTO settings(id,data) VALUES(?,?)').bind(key,data).run();
   if(!result.meta.changes)return Response.json({error:'Себестоимость уже изменена. Обновите карточку.'},{status:409});
   return Response.json({ok:true,cost:JSON.parse(data)});
  }
  if(!await permitted(z.string().parse(p.actorId)))return Response.json({error:'Склад доступен администратору и логисту'},{status:403});
  if(p.action==='reconcileReturns'){const row=await db().prepare('SELECT data FROM employees WHERE id=?').bind(p.actorId).first<{data:string}>();if(!row)throw Error('Сотрудник не найден');return Response.json(await reconcileReturnBatch(db(),p,JSON.parse(row.data)));}
  await init();
  if(p.action==='deleteProduct'){
   const id=z.string().min(1).parse(p.id),version=z.number().int().positive().parse(p.version);
   const row=await db().prepare("SELECT data FROM products WHERE id=?").bind(id).first<{data:string}>();
   if(row&&isBasketTotal(JSON.parse(row.data)))throw Error('Служебный товар ИТОГО нужен для расчёта суммы заказа');
   const result=await db().prepare("UPDATE products SET data=json_set(data,'$.deletedAt',?,'$.deletedBy',?),version=version+1 WHERE id=? AND version=? AND json_extract(data,'$.deletedAt') IS NULL").bind(new Date().toISOString(),p.actorId,id,version).run();
   if(!result.meta.changes)return Response.json({error:'Карточка изменилась. Обновите склад.'},{status:409});
   return Response.json({ok:true});
  }
  if(p.action==='stock'){
   const movement=z.object({id:z.string().uuid(),productId:z.string().min(1),quantity:z.number().int().min(1).max(1000000),kind:z.enum(['add','remove']),reason:z.string().trim().min(1,'Укажите основание движения').max(500)}).parse(p.movement);
   const quantity=movement.kind==='add'?movement.quantity:-movement.quantity;
   const existing=await db().prepare('SELECT product_id,quantity,reason,actor_id FROM stock_movements WHERE id=?').bind(movement.id).first<{product_id:string;quantity:number;reason:string;actor_id:string}>();
   if(existing&&(existing.product_id!==movement.productId||existing.quantity!==quantity||existing.reason!==movement.reason||existing.actor_id!==p.actorId))throw Error('Операция остатков уже существует с другими данными');
   await db().prepare('INSERT OR IGNORE INTO stock_movements(id,product_id,quantity,reason,actor_id,at) VALUES(?,?,?,?,?,?)').bind(movement.id,movement.productId,quantity,movement.reason,p.actorId,new Date().toISOString()).run();
   return Response.json({ok:true});
  }if(p.action==='saveAddress'){const address=warehouseAddressSchema.parse(p.address);const code=z.string().trim().max(255).parse(p.shipmentPointCode||'');let shipmentPoint=null;if(code){const list=await offices(new URLSearchParams({code,type:'PVZ',is_reception:'true'}));shipmentPoint=list.find(x=>x.code===code);if(!shipmentPoint)throw Error('Выбранный ПВЗ отправления недоступен');}const saved={...address,shipmentPoint};await db().prepare("UPDATE settings SET data=? WHERE id='warehouse-address'").bind(JSON.stringify(saved)).run();return Response.json({ok:true,warehouseAddress:saved});}const product=productSchema.parse(p.product);const nameKey=product.name.toLocaleLowerCase('ru');
  if(p.id){const id=z.string().parse(p.id),version=z.number().int().positive().parse(p.version);const r=await db().prepare("UPDATE products SET name_key=?,data=?,version=version+1 WHERE id=? AND version=? AND json_extract(data,'$.deletedAt') IS NULL").bind(nameKey,JSON.stringify(product),id,version).run();if(!r.meta.changes)return Response.json({error:'Товар уже изменён. Обновите список и откройте его заново.'},{status:409});}
  else await db().prepare('INSERT INTO products(id,name_key,data) VALUES(?,?,?)').bind(crypto.randomUUID(),nameKey,JSON.stringify(product)).run();
  return Response.json({ok:true});
 }catch(e){return Response.json({error:e instanceof z.ZodError?e.issues.map(i=>i.message).join('; '):e instanceof Error&&/ПВЗ|СДЭК|остатк|склад|Товар|товар|Операция|Список|свер|расхожд|Позиция/.test(e.message)?e.message:'Не удалось сохранить данные склада. Возможно, товар с таким названием уже существует.'},{status:400});}
}

export const GET=authenticated(handleGET);
export const POST=authenticated(handlePOST);
