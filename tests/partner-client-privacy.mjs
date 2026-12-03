import assert from 'node:assert/strict';
import {isEmil,partnerRequestHeaders,privatePartnerResponse} from '../lib/partner-privacy.ts';
import {skWidgetConfig} from '../lib/sk-widget-calls.ts';

const actor={role:'department_head',id:'head',login:'A_Emil'};
assert.ok(isEmil(actor));
const config={origin:'https://phone.example.org',cardCalls:true,cardUsers:{head:12}};
assert.equal(skWidgetConfig(actor,'https://crm.example.org',config),null);
assert.ok(skWidgetConfig({...actor,login:'other'},'https://crm.example.org',config));

const sample={
 clients:[{phone:'+79991234567',linkedPhones:['89997654321'],baseImport:{fields:{телефон:'9991234567'}},biography:'Родственник 8 (999) 765-43-21'}],
 orders:[{id:'SK-161949',tracking:'80012345678',comment:'Звонить +7 999 123 45 67 или 9991234567'}],
 rows:[{clientName:'Клиент +7 (999) 123-45-67',order_id:'LV-123',deliveryAddress:'Подъезд 3. Тел. 89991234567'}],
 history:[{text:'Заказ принят',at:'2026-12-03T12:45:00.000Z'}]
};
const result=await privatePartnerResponse(Response.json(sample,{headers:{etag:'W/"abc"'}}));
const filtered=await result.json();
assert.equal(filtered.clients[0].phone,'');
assert.deepEqual(filtered.clients[0].linkedPhones,[]);
assert.ok(!('baseImport' in filtered.clients[0]));
assert.equal(filtered.clients[0].biography,sample.clients[0].biography);
assert.equal(filtered.orders[0].comment,sample.orders[0].comment);
assert.equal(filtered.rows[0].deliveryAddress,sample.rows[0].deliveryAddress);
assert.equal(filtered.rows[0].clientName,'Клиент [телефон скрыт]');
assert.equal(filtered.orders[0].id,sample.orders[0].id);
assert.equal(filtered.orders[0].tracking,sample.orders[0].tracking);
assert.deepEqual(filtered.history,sample.history);
for(const [tag,expected] of [['W/"abc"',null],[result.headers.get('etag'),'W/"abc"']])
 assert.equal(partnerRequestHeaders(new Headers({'if-none-match':tag})).get('if-none-match'),expected);
