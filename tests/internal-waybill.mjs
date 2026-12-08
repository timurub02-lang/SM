import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {internalWaybill} from '../lib/internal-waybill.ts';
import {waybillPdf} from '../lib/waybill-pdf.ts';
const data=internalWaybill({id:'1172222',address:'Россия, Санкт-Петербург, Сестрорецк, ул. Токарева, д. 6, кв. 20',logisticComment:'Курьер СДЭК',items:[{name:'Курс',quantity:1,price:11250},{name:'Фури',quantity:3,price:0}]},{name:'Кутюгин Юрий Николаевич',phone:'79213030782',address:'Старый адрес'},{login:'operator-login',department:'2',alias:' Арина '});
assert.equal(data.operator,'POD_ Арина');
assert(!data.address.includes('Старый'));
assert.equal(data.callbackPhone,'—');
assert.equal(data.items.reduce((s,i)=>s+i.quantity*i.price,0),11250);
const moscowWaybill=internalWaybill({id:'MOSCOW-TEST',delivery:'moscow_courier',items:[]},{name:'Тест',phone:''});
assert.equal(moscowWaybill.sender,'ООО «Симфония молодости»');
for(const delivery of ['cdek_courier','cdek_pickup','russian_post']){
 assert.equal(internalWaybill({id:'TEST',delivery,items:[]},{name:'Тест',phone:''}).sender,undefined);
}
const fonts={regular:readFileSync('public/fonts/LiberationSans-Regular.ttf').toString('base64'),bold:readFileSync('public/fonts/LiberationSans-Bold.ttf').toString('base64')};
const doc=waybillPdf(data,fonts);
assert.equal(doc.getNumberOfPages(),1);
assert(doc.output().startsWith('%PDF-'));
mkdirSync('work/waybill',{recursive:true});
writeFileSync('work/waybill/sample.pdf',Buffer.from(doc.output('arraybuffer')));
const long=waybillPdf({...data,comment:'Длинный комментарий заказа. '.repeat(180),items:Array.from({length:70},(_,i)=>({name:`Товар ${i+1} с длинным названием`,quantity:2,price:100}))},fonts);
assert(long.getNumberOfPages()>1);
writeFileSync('work/waybill/multipage.pdf',Buffer.from(long.output('arraybuffer')));
console.log('PDF signature, data, totals and pagination checks passed');
const batch=waybillPdf([data,{...data,id:'SECOND-ORDER'}],fonts);
assert.equal(batch.getNumberOfPages(),2);
const odd=waybillPdf([data,{...data,id:"SECOND-ORDER"},{...data,id:"THIRD-ORDER"}],fonts);
assert.equal(odd.getNumberOfPages(),3);
writeFileSync("work/waybill/odd.pdf",Buffer.from(odd.output("arraybuffer")));
const longPair=waybillPdf([{...data,comment:'Длинный комментарий. '.repeat(180)}, {...data,id:'SECOND-LONG',items:Array.from({length:70},(_,i)=>({name:`Товар ${i+1}`,quantity:1,price:1}))}, {...data,id:'LAST-ORDER'}],fonts);
assert(longPair.getNumberOfPages()>3);
assert.equal(longPair.getNumberOfPages(),waybillPdf({...data,comment:'Длинный комментарий. '.repeat(180)},fonts).getNumberOfPages()+waybillPdf({...data,id:'SECOND-LONG',items:Array.from({length:70},(_,i)=>({name:`Товар ${i+1}`,quantity:1,price:1}))},fonts).getNumberOfPages()+1);
writeFileSync('work/waybill/long-pair.pdf',Buffer.from(longPair.output('arraybuffer')));
assert.throws(()=>waybillPdf([],fonts),/Нет накладных/);
writeFileSync('work/waybill/batch.pdf',Buffer.from(batch.output('arraybuffer')));
console.log('Batch PDF checks passed');
const callbacks={phones:['88001112233','88004445566'],departments:{'1':'1','2':'2','3':'1'}};
for(const [department,expected] of [['1','88001112233'],['2','88004445566'],['3','88001112233'],[undefined,'—']]){
 assert.equal(internalWaybill({id:'test',items:[]},{name:'Клиент',phone:''},{login:'operator',department},callbacks).callbackPhone,expected);
}
assert.equal(internalWaybill({id:'test',items:[]},{name:'Клиент',phone:''},{department:'2'},{...callbacks,departments:{'2':''}}).callbackPhone,'—');
console.log('Department callback selection and unassigned fallback passed');

assert.equal(internalWaybill({id:'test',items:[]},{name:'Клиент',phone:''},undefined,{...callbacks,printBoth:true}).callbackPhone,'88001112233 · 88004445566');

assert.equal(data.comment,internalWaybill({items:[],logisticComment:data.comment,waybillComment:"old"},{}).comment);
assert.equal(internalWaybill({items:[],waybillComment:"old",comment:"operator"},{}).comment,"—");

const {selectedPackingOrders}=await import("../lib/internal-waybill.ts");
const calculated={id:"a",status:"packing",delivery:"cdek_courier",cdekTariff:{}};
const waiting={...calculated,id:"b",cdekTariff:{needsConfirmation:true}};
const printed={...calculated,id:"c",packingWaybillAt:"2026-10-22"};
assert.deepEqual(selectedPackingOrders([calculated,waiting,printed],[]),[]);
assert.deepEqual(selectedPackingOrders([calculated,waiting,printed],["a","a","b","c","missing"]).map(o=>o.id),["a","b"]);
assert.deepEqual(selectedPackingOrders([calculated,{...calculated,id:"d"}],["d"]).map(o=>o.id),["d"]);

const moscow={...calculated,id:"m",delivery:"moscow_courier",cdekTariff:undefined};
assert.deepEqual(selectedPackingOrders([moscow,{...moscow,id:"printed",packingWaybillAt:"2026-10-30"}],[]),[]);
assert.deepEqual(selectedPackingOrders([moscow,{...moscow,id:"printed",packingWaybillAt:"2026-10-30"}],["m","m","printed"]).map(o=>o.id),["m"]);

const {courierCheatsheet}=await import('../lib/internal-waybill.ts');
const {courierCheatsheetPdf}=await import('../lib/waybill-pdf.ts');
const cheat=courierCheatsheet({id:'LV-160240',address:'Московская область, г. Балашиха, микрорайон Купавна, ул. Адмирала Нахимова, д. 4, кв. 4',logisticComment:'12/11 Купавна',manager:'author-id',items:[{name:'ИТОГО',quantity:1,price:11250},{name:'Омега 3',quantity:3,price:0}]},{name:'Тестовый Клиент',phone:'+79990000000'},{name:'Тестовый Автор',department:'2',alias:' Арина '});
assert.equal(cheat.author,'POD_ Арина');assert.equal(cheat.courier,'—');assert.equal(cheat.amount,11250);
const imported={items:[],manager:'author-id',legacyLv:{originalOperatorLogin:'old-login'}};
for(const manager of [undefined,{name:'Тестовый Автор',alias:'  '}]){
 assert.equal(courierCheatsheet(imported,{},manager).author,'—');
}
for(const [manager,expected] of [[{department:'ЮГ_',alias:'Елена'},'ЮГ_ Елена'],[{alias:'Арина'},'Арина'],[{department:'2',alias:' ',login:'internal'},'POD_ —']]){
 assert.equal(courierCheatsheet(imported,{},manager).author,expected);
 assert.equal(internalWaybill(imported,{},manager).operator,expected);
}
const cheatDoc=courierCheatsheetPdf(cheat,fonts);assert.equal(cheatDoc.getNumberOfPages(),1);
writeFileSync('work/waybill/cheatsheet.pdf',Buffer.from(cheatDoc.output('arraybuffer')));
assert(courierCheatsheetPdf({...cheat,comment:'Очень длинный комментарий. '.repeat(800)},fonts).getNumberOfPages()>1);
console.log('Courier cheatsheet fields, author, amount and overflow passed');
