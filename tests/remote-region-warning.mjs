import assert from 'node:assert/strict';
import {remoteRegionWarning} from '../lib/remote-region-warning.ts';
const names=['Камчатский край','Республика Саха (Якутия)','Сахалинская область','Магаданская область','Еврейская автономная область','Хабаровский край','Амурская область','Приморский край','Республика Коми','Республика Тыва'];
for(const region of names){assert.equal(remoteRegionWarning(region,'',13999.99),region);assert.equal(remoteRegionWarning(region,'',14000),null);assert.equal(remoteRegionWarning(region,'',15000),null);assert.equal(remoteRegionWarning('',`123456, ${region}, г Город, ул Улица`,12000),region);}
for(const region of ['респ Саха (Якутия)','Саха / Якутия','Сахалинская обл','обл Амурская','Респ. Тыва','Тыва Респ','Еврейская АО','Еврейская автономная обл'])assert.ok(remoteRegionWarning(region,'',12000),region);
assert.equal(remoteRegionWarning('Московская область','Хабаровский край',12000),null);
assert.equal(remoteRegionWarning('','Московская область, ул Камчатская, д 1',12000),null);
assert.equal(remoteRegionWarning('','',12000),null);assert.equal(remoteRegionWarning('Республика Коми','',NaN),null);
console.log('Remote region warning: all ten regions, aliases, address fallback, amount boundary and unrelated regions passed');
