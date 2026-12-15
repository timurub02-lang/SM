import {defaultShipmentComment} from '@/lib/cdek-shipment';
import {z} from 'zod';
import {readLimitedText} from '@/lib/request-body';
import {accountVersionSql,departmentAAccount} from '@/lib/cdek-accounts';
import {initInventory} from '@/lib/inventory';
import {authenticated} from '@/lib/api-auth';
import {db} from '@/lib/db';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {cycleSettingsForEdit,routingSchema} from '@/lib/cdek-routing';
import {routingSettings,orderRouting,routingKey} from '@/lib/cdek-routing-store';
import type {Order} from '@/lib/crm';
async function actor(req:Request){if(!await getChatGPTUser())throw Error('Требуется вход');const id=new URL(req.url).searchParams.get('actorId')||'';const row=await db().prepare('SELECT data FROM employees WHERE id=?').bind(id).first<{data:string}>();if(!row)throw Error('Нет доступа');return JSON.parse(row.data);}
async function handleGET(req:Request){try{
 const employee=await actor(req),orderId=new URL(req.url).searchParams.get('orderId');
 if(!['admin','logistic','chief_logistic'].includes(employee.role))return Response.json({error:'Нет доступа'},{status:403});
 if(orderId){const row=await db().prepare('SELECT data FROM orders WHERE id=?').bind(orderId).first<{data:string}>();if(!row)throw Error('Заказ не найден');const r=await orderRouting(JSON.parse(row.data) as Order);return Response.json({choice:r.choice,accounts:r.accounts});}
 if(!['admin','chief_logistic'].includes(employee.role))return Response.json({error:'Настройки доступны администратору и главному логисту'},{status:403});
 const {config,accounts}=await routingSettings();await initInventory();const products=await db().prepare('SELECT data FROM products').all<{data:string}>();return Response.json({canEditComment:employee.role==='admin',config:{...cycleSettingsForEdit(config),shipmentComment:config.shipmentComment??defaultShipmentComment},accounts,products:products.results.map(p=>JSON.parse(p.data).name).sort()});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Не удалось загрузить правила'},{status:400});}}
async function handlePOST(req:Request){try{
 const employee=await actor(req);if(!['admin','chief_logistic'].includes(employee.role))return Response.json({error:'Настройки доступны администратору и главному логисту'},{status:403});
 if(req.headers.get('sec-fetch-site')==='cross-site')return Response.json({error:'Запрос отклонён'},{status:403});
 const raw=await readLimitedText(req,400000);if(raw.length>100000)throw Error('Слишком много правил');const body=JSON.parse(raw);
 if(body?.action==='saveComment'){
  if(employee.role!=='admin')return Response.json({error:'Нет доступа'},{status:403});
  const {revision,shipmentComment}=z.object({revision:z.string(),shipmentComment:z.string().trim().max(255)}).parse(body);
  const current=await routingSettings();
  if(revision!==current.config.revision)throw Error('Настройки изменены. Откройте их заново');
  const config={...current.config,shipmentComment,revision:crypto.randomUUID()};
  const data=JSON.stringify(config);
  const result=current.raw?await db().prepare('UPDATE settings SET data=? WHERE id=? AND data=?').bind(data,routingKey,current.raw).run()
   :await db().prepare('INSERT OR IGNORE INTO settings(id,data) VALUES (?,?)').bind(routingKey,data).run();
  if(!result.meta.changes)throw Error('Настройки изменены. Откройте их заново');
  return Response.json({revision:config.revision,shipmentComment});
 }
 const p=routingSchema.parse(body);
 const current=await routingSettings();if(p.revision!==current.config.revision)throw Error('Настройки изменены. Откройте их заново');
 if(!p.cycleSlots||p.cycleEnabled===undefined)throw Error('Обновите страницу, чтобы сохранить актуальный график');
 if(current.config.departmentAWeek&&!p.departmentAWeek)throw Error('Обновите страницу для сохранения графика отдела А_');
 if(p.departmentAWeek?.some(slot=>!current.accounts.some(a=>a.slot===slot&&a.configured&&departmentAAccount(a))))throw Error('Для отдела А_ выберите аккаунт его типа на каждый день');
 if(p.cycleStart&&p.cycleSlots){
  if(p.cycleSlots.some(slot=>slot!==null&&!current.accounts.some(a=>a.slot===slot&&a.configured&&!departmentAAccount(a))))throw Error('В графике выбран неподключённый аккаунт');
 }else{
  if(p.rules.some(r=>r.enabled&&!current.accounts.some(a=>a.slot===r.slot&&a.configured&&!departmentAAccount(a))))throw Error('В правиле выбран неподключённый аккаунт');
  if(p.enabled&&!p.rules.some(r=>r.enabled))throw Error('Добавьте хотя бы одно включённое правило');
 }
 const config={...p,shipmentComment:current.config.shipmentComment,revision:crypto.randomUUID()};const data=JSON.stringify(config);
 const result=current.raw?await db().prepare('UPDATE settings SET data=? WHERE id=? AND data=? AND '+accountVersionSql+'=?').bind(data,routingKey,current.raw,current.accountVersion).run():await db().prepare('INSERT OR IGNORE INTO settings(id,data) SELECT ?,? WHERE '+accountVersionSql+'=?').bind(routingKey,data,current.accountVersion).run();
 if(!result.meta.changes)throw Error('Настройки изменены. Откройте их заново');
 return Response.json({config});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Не удалось сохранить правила'},{status:400});}}
export const GET=authenticated(handleGET);export const POST=authenticated(handlePOST);
