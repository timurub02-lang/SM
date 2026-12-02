import assert from 'node:assert/strict';
import {rollbackOrder,rollbackTargets} from '../lib/order-rollback.ts';
import {draftDeadline} from '../lib/crm.ts';
import {defaultOrderPolicy} from '../lib/order-policy.ts';
import {authorizeCrm} from '../lib/permissions.ts';
const at='2026-12-02T10:00:00Z',o={id:'o',status:'packing',createdAt:'2026-11-01T10:00:00Z',draftHours:24,items:[{name:'a',quantity:1,price:100}],manager:'one',clientId:'c',adminReviewedAt:at,deliveryPackingAt:at,packingWaybillAt:at};
const events=['Оформление → Подтверждение','Подтверждение → Проверка','Проверка → Упаковка'].map(text=>({orderId:'o',text:'Статус: '+text}));
assert.deepEqual(rollbackTargets(o,events),['draft','confirm','check']);
for(const target of ['draft','confirm','check']){const n=rollbackOrder(o,target,events,'Исправление',at,defaultOrderPolicy);assert.equal(n.status,target);assert.equal(n.adminReviewedAt,undefined);assert.equal(n.packingWaybillAt,undefined);assert.equal(n.deliveryReset.waybill,true);assert.deepEqual(n.items,o.items);assert.equal(n.manager,'one');assert.equal(n.createdAt,o.createdAt);}
assert.ok(Date.parse(draftDeadline(rollbackOrder(o,'draft',events,'Исправление',at,defaultOrderPolicy)))>Date.parse(at));
assert.ok(rollbackOrder(o,'confirm',events,'Причина',at,defaultOrderPolicy).noAnswerDeadline);
assert.deepEqual(rollbackTargets({...o,status:'confirm'},events.slice(0,1)),['draft']);
for(const patch of [{status:'shipping'},{status:'redeemed'},{status:'returned'},{cdekExported:true},{cdekTrackingNumber:'x'},{courier:{}},{postalTrackingNumber:'x'},{shippedAt:at},{cdekDeleting:true},{zvd:{}},{editRequest:{status:'editing'}}])assert.deepEqual(rollbackTargets({...o,...patch},events),[]);
assert.throws(()=>rollbackOrder(o,'extra',events,'Причина',at,defaultOrderPolicy));assert.throws(()=>rollbackOrder(o,'check',events,' ',at,defaultOrderPolicy));
for(const role of ['operator','department_head','logistic','chief_logistic'])assert.throws(()=>authorizeCrm({role},{action:'rollbackOrder'},{orders:[]}));
assert.doesNotThrow(()=>authorizeCrm({role:'admin'},{action:'rollbackOrder'},{orders:[]}));
console.log('Rollback stages, shipment boundaries, role access, retained data and fresh deadlines passed');
