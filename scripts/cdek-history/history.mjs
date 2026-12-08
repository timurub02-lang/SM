const endpoint='https://gateway.cdek.ru/order/web/journal/getFilterData';
export function normalizePhone(value){
 const phone=String(value).replace(/[\s()+-]/g,'');
 if(/^\d{10}$/.test(phone))return phone;
 if(/^[78]\d{10}$/.test(phone))return phone.slice(1);
 throw new Error('Введите российский номер из 10 цифр или 11 цифр с 7/8.');
}
function date(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw new Error('Некорректная дата.');
 return value.split('-').reverse().join('.');
}
export async function searchHistory({phone,from,to,token},request=fetch){
 const normalized=normalizePhone(phone); const period=from&&to?[{field:'deliveryDateFrom',value:date(from),values:null},{field:'deliveryDateTo',value:date(to),values:null}]:[];
 if(from>to)throw new Error('Начало периода позже окончания.');
 if(typeof token!=='string'||!token.trim()||/[\r\n]/.test(token))throw new Error('Нужен действующий ключ сессии ЭК5.');
 const rows=[],seen=new Set();let count=null;
 const signal=AbortSignal.timeout(45000);
 for(let offset=0;offset<5000;offset+=100){
  let response;
  try{response=await request(endpoint,{method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json','X-Auth-Token':token.trim(),'X-User-Lang':'rus','X-User-Locale':'ru_RU'},body:JSON.stringify({sort:[{field:'orderDate',value:'desc'}],offset,limit:100,fields:[{field:'clientPhoneTail',value:normalized,values:null},...period],columns:['orderNumber','orderDate','orderStatus','removedOrder','orderAdditionalStatus','totalToPayer','packageNumber','numberDepOnlineStore','deliveryDate','senderCity','receiverCity']})});}
  catch{throw new Error('Не удалось получить ответ ЭК5. Повторите поиск позже.');}
  if(response.status===401)throw new Error('СДЭК не принял ключ сессии. Проверьте полноту ключа или выполните новый вход.');
  if(response.status===403)throw new Error('СДЭК отказал в доступе к журналу.');
  if(!response.ok)throw new Error(`СДЭК временно недоступен (${response.status}).`);
  let data;try{data=await response.json();}catch{throw new Error('ЭК5 вернул неожиданный ответ.');}
  if(!Array.isArray(data.items)||!Number.isSafeInteger(data.foundCount)||data.foundCount<0||data.items.length>100)throw new Error('Формат ответа ЭК5 изменился.');
  if(count!==null&&count!==data.foundCount)throw new Error('Список изменился во время поиска. Повторите запрос.');
  count=data.foundCount;
  if(count>5000||!Number.isSafeInteger(data.maxAvailableCount)||count>data.maxAvailableCount)throw new Error('Слишком много результатов. Сузьте период.');
  for(const item of data.items){
   if(typeof item.orderNumber!=='string'||!item.orderNumber||seen.has(item.orderNumber)||typeof item.orderStatus!=='string'||!item.orderStatus.trim()||typeof item.orderDate!=='string')throw new Error('Неоднозначные данные ЭК5. Повторите поиск.');
   date(item.orderDate);
   const amount=String(item.totalToPayer??'');
   if(!/^\d+(?:\.\d{1,2})?$/.test(amount))throw new Error('СДЭК не вернул корректный наложенный платёж.');
   const [whole,fraction='']=amount.split('.'),kopecks=Number(whole)*100+Number(fraction.padEnd(2,'0'));
   if(!Number.isSafeInteger(kopecks))throw new Error('Некорректная сумма СДЭК.');
   seen.add(item.orderNumber);rows.push({number:item.orderNumber,date:item.orderDate,status:item.orderStatus,kopecks});
  }
  if(rows.length===count)return {rows,count,from,to,checkedAt:new Date().toISOString()};
  if(data.items.length!==100||rows.length>count)throw new Error('СДЭК вернул неполную историю. Сузьте период.');
 }
 throw new Error('Достигнут предел результатов СДЭК.');
}
