import {suggestionLocalityId} from './address.ts';

const clean=(value:string)=>value.trim().toLowerCase().replace(/ё/g,'е').replace(/\./g,'').replace(/\s+/g,' ');
const typed=(value:string)=>clean(value).replace(/^город /,'г ').replace(/^село /,'с ').replace(/^деревня /,'д ').replace(/^поселок /,'п ').replace(/^пос /,'п ');

// Legacy orders have no saved locality ID. Only use structured locality fields,
// and never send a recipient, street, house, apartment or order number.
export async function lookupLocalityId(region:string,place:string,token:string,request:typeof fetch=fetch){
 if(!token||!region||![region,place].every(s=>/^[а-яё .()\-]+$/i.test(s)))return;
 const target=typed(place);
 const level=/^г /.test(target)?'city':/^(?:с|д|дер|п|пгт|рп|ст-ца|х|станица|хутор) /.test(target)?'settlement':null;
 if(!level)return;
 const bound={value:level};
 let suggestions;
 try{
  const response=await request('https://suggestions.dadata.ru/suggestions/api/4_1/rs/suggest/address',{
   method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:'Token '+token},
   body:JSON.stringify({query:[region,place].join(', '),count:20,locations:[{country_iso_code:'RU'}],from_bound:bound,to_bound:bound}),
   signal:AbortSignal.timeout(6000),cache:'no-store'
  });
  if(!response.ok)throw Error();
  suggestions=(await response.json() as {suggestions?:{data?:Record<string,string|null>}[]}).suggestions;
  if(!Array.isArray(suggestions))throw Error();
 }catch{
  throw Error('СДЭК: справочник ФИАС временно недоступен. Повторите расчёт позже.');
 }
 const ids=new Set<string>();
 for(const item of suggestions){
  const row=item?.data;
  if(!row||clean(row.region_with_type||'')!==clean(region)||typed(row[level+'_with_type']||'')!==target)continue;
  const id=suggestionLocalityId(row);
  if(id)ids.add(id);
 }
 if(ids.size>1||suggestions.length>=20)throw Error('СДЭК: найдено несколько населённых пунктов. Выберите полный адрес из подсказок в разделе «Адрес и товары».');
 return ids.values().next().value;
}
