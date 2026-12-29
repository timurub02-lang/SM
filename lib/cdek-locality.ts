import {microdistrictMarker as marker,type AddressParts} from './address.ts';

type Locality = Partial<Pick<AddressParts,'postalCode'|'city'|'region'|'localityFiasId'>>;
const normalize=(value:string)=>value.toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim();
const name=(value:string)=>normalize(value).replace(/^(?:город|г|село|с|деревня|дер|д|поселок городского типа|пгт|рабочий поселок|рп|поселок|пос|п|станица|ст-ца|хутор|х|населенный пункт|нп)(?:\.\s*|\s+)/,'').trim();

// Strip only explicit microdistrict labels for lookup. Keep the last actual
// locality (including a settlement within a city) and leave the door address intact.
function localityPart(city:string,region:string){
 for(const part of city.split(',').reverse()){
  const value=part.trim();
  if(!value)continue;
  const district=marker.exec(value);
  if(!district)return value;
  // Both "мкр Радужный" and "Радужный мкр" can be separate address parts.
  if(district.index===0||district.index+district[0].length===value.length)continue;
  const prefix=value.slice(0,district.index).trim();
  if(!/^тер(?:ритория)?\.?$/i.test(prefix))return prefix;
 }
 return /^г(?:ород)?\.?\s/i.test(region)?region:'';
}

export function checkedCityCode(code:unknown):number{
 if(typeof code!=='number'||!Number.isSafeInteger(code)||code<=0)throw Error('СДЭК не подтвердил код населённого пункта. Уточните адрес получателя.');
 return code;
}

// A postal code can cover several localities. Never pick the first or the nearest.
export async function courierCityCode(address:Locality|undefined,load:(path:string)=>Promise<unknown>,findId?:(region:string,place:string)=>Promise<string|undefined>){
 const postalCode=address?.postalCode?.trim()||'';
 const region=address?.region?.trim()||'';
 const city=address?.city?.trim()||'';
 const place=localityPart(city,region);
 const target=name(place);
 if(!/^\d{6}$/.test(postalCode)||!target)throw Error('СДЭК требует шестизначный индекс и населённый пункт получателя.');
 const fiasId=(address?.localityFiasId||await findId?.(region,place))?.toLowerCase();
 const selector:Record<string,string>=fiasId?{fias_guid:fiasId}:{postal_code:postalCode};
 let cities:unknown;
 try{
  cities=await load('/location/cities?'+new URLSearchParams({country_codes:'RU',...selector,size:'1000'}));
  if(!Array.isArray(cities)||cities.length>=1000)throw Error();
 }catch{
  throw Error('СДЭК не смог подтвердить населённый пункт. Повторите попытку позже.');
 }
 const matches=cities.filter(row=>typeof row?.city==='string'&&name(row.city)===target&&
  (!fiasId||typeof row.fias_guid==='string'&&row.fias_guid.toLowerCase()===fiasId));
 if(matches.length!==1){
  const reason=matches.length?'найдено несколько совпадений':'совпадений нет';
  throw Error(`СДЭК не подтвердил «${city||region}» ${fiasId?'по ФИАС':'по индексу '+postalCode} — ${reason}. Выберите адрес из подсказок в разделе «Адрес и товары».`);
 }
 return checkedCityCode(matches[0].code);
}
