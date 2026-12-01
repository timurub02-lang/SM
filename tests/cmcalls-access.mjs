import assert from 'node:assert/strict';
import {prepareCMCallsAccess} from '../lib/cmcalls-access.ts';
const admin={id:'a',role:'admin'},operator={id:'o',role:'operator',baseAccess:'J'};
assert.equal(prepareCMCallsAccess(admin,'operator',undefined,undefined),false);
assert.equal(prepareCMCallsAccess(admin,'operator',operator,undefined),false);
assert.equal(prepareCMCallsAccess(admin,'operator',operator,true),true);
const enabled={...operator,cmcallsAccess:true};
for(const role of ['operator','department_head','logistic','chief_logistic','courier','redemption','purchasing']){
 const actor={id:'actor',role};
 assert.equal(prepareCMCallsAccess(actor,'operator',enabled,undefined),true);
 assert.throws(()=>prepareCMCallsAccess(actor,'operator',enabled,false),/администратор/);
 assert.throws(()=>prepareCMCallsAccess(actor,'operator',operator,true),/администратор/);
}
assert.equal(prepareCMCallsAccess(admin,'operator',enabled,false),false);
assert.equal(prepareCMCallsAccess(admin,'logistic',enabled,undefined),false);
assert.throws(()=>prepareCMCallsAccess(admin,'operator',undefined,true),/Сначала сохраните/);
assert.throws(()=>prepareCMCallsAccess(admin,'logistic',operator,true),/Оператор/);
for(const invalid of ['true',1,null,{}])assert.throws(()=>prepareCMCallsAccess(admin,'operator',operator,invalid),/Неверное/);
assert.deepEqual(operator,{id:'o',role:'operator',baseAccess:'J'});
assert.equal(enabled.cmcallsAccess,true);
console.log('CMCalls desired access: default off, admin-only changes, preservation, role and type validation passed');
