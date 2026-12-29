import {z} from 'zod';
export const addressPartsSchema=z.object({postalCode:z.string().max(20),region:z.string().max(150),city:z.string().max(250),street:z.string().max(200),house:z.string().max(100),flat:z.string().max(100),localityFiasId:z.uuid().optional()});
export type AddressParts=z.infer<typeof addressPartsSchema>;
export const emptyAddressParts:AddressParts={postalCode:'',region:'',city:'',street:'',house:'',flat:''};
export type AddressFieldKey=Exclude<keyof AddressParts,'localityFiasId'>;
export const addressLabels:Record<AddressFieldKey,string>={postalCode:'Индекс',region:'Регион',city:'Город',street:'Улица',house:'Дом',flat:'Квартира'};
export function changeAddressField(parts:AddressParts,key:AddressFieldKey,value:string){
 const next={...parts,[key]:value};
 if(key==='region'||key==='city'||key==='postalCode')delete next.localityFiasId;
 return next;
}

export const microdistrictMarker=/(?:^|[\s(])(?:микрорайон|мкр(?:-?н)?|мк-рн|м-н)(?:\.|(?=[\s)\d]|$))/i;
export function suggestionLocalityId(data:Record<string,string|null>){
 // A microdistrict belongs to its city. A village has its own identity.
 const settlement=data.settlement_with_type||data.settlement;
 const id=settlement&&!microdistrictMarker.test(settlement)
  ?data.settlement_fias_id
  :data.city_fias_id||(!data.city_with_type&&data.region_type==='г'?data.region_fias_id:null);
 return z.uuid().safeParse(id).data;
}

export type AddressSuggestion={value:string;parts:AddressParts};
export function suggestionParts(data:Record<string,string|null>):AddressParts{
 const typed=(type:string,value:string)=>data[value]?[data[type],data[value]].filter(Boolean).join(' '):'';
 const localityFiasId=suggestionLocalityId(data);
 return {postalCode:data.postal_code||'',region:data.region_with_type||'',city:[data.city_with_type,data.settlement_with_type].filter(Boolean).join(', '),street:data.street_with_type||'',house:[typed('house_type','house'),typed('block_type','block'),typed('building_type','building')].filter(Boolean).join(', '),flat:typed('flat_type','flat'),...(localityFiasId?{localityFiasId}:{})};
}
export function formatAddress(p:AddressParts){return [p.postalCode,p.region,p.city,p.street,p.house,p.flat].filter(Boolean).join(', ');}

export type AddressWarning={field:keyof AddressParts|'address';message:string};
// These are reasons to review an address, not proof that it does not exist.
export function orderAddressWarnings(address:string,parts?:AddressParts):AddressWarning[]{
 if(!address.trim())return [{field:'address',message:'Адрес не заполнен. Уточните у клиента, куда доставить заказ.'}];
 if(!parts||!(Object.keys(addressLabels) as AddressFieldKey[]).some(key=>parts[key]?.trim()))return [{field:'address',message:'Адрес не разобран по полям. Выберите подсказку ДаДаты или заполните индекс, населённый пункт и дом вручную.'}];
 const warnings:AddressWarning[]=[];
 if(!/^\d{6}$/.test(parts.postalCode.trim()))warnings.push({field:'postalCode',message:parts.postalCode.trim()?'Проверьте индекс: для России нужны 6 цифр.':'Индекс не определён. Уточните населённый пункт и дом, выберите адрес из подсказок или введите известный вам индекс.'});
 if(!parts.city.trim()&&!/^\s*(г\.?\s|город\s)/i.test(parts.region))warnings.push({field:'city',message:'Не указан населённый пункт. Уточните город, посёлок или деревню.'});
 if(!parts.house.trim())warnings.push({field:'house',message:'Номер дома не определён. Уточните дом у клиента; корпус и строение указываются в этом же поле.'});
 else if(warnings.some(w=>w.field==='postalCode')&&!parts.flat.trim()&&/(?:^|[\s,])(?:к\.?|корп\.?|корпус)\s*\d/i.test(parts.house))warnings.push({field:'house',message:'«к» в поле «Дом» означает корпус. Если это номер квартиры, уберите его из дома и заполните поле «Квартира».'});
 return warnings;
}

export function missingCourierHouse(order:{delivery?:string;address?:string;addressParts?:AddressParts},fallbackAddress=''){
 if(!['cdek_courier','moscow_courier'].includes(order.delivery||''))return false;
 return order.addressParts?!/\d/.test(order.addressParts.house):!/(?:^|[\s,])(?:дом|д\.?)\s*\d/i.test(order.address??fallbackAddress);
}

// Older imports sometimes stored the complete delivery address in the city column.
export function clientOrderAddress(client?:{address?:string;city?:string;addressParts?:AddressParts|null}){
 const saved=client?.addressParts;
 const city=client?.city?.trim()||'';
 const cityContainsAddress=/[,;\n]/.test(city);
 const address=client?.address?.trim()||(cityContainsAddress?city:'')||(saved&&formatAddress(saved))||city;
 const parts={...emptyAddressParts,...saved};
 const localities:string[]=[];
 for(const segment of address.split(/[,;\n]+|\s+(?=(?:д(?:ом)?|корп(?:ус)?|кв(?:артира)?|стр(?:оение)?)\.?\s*\d|(?:ул(?:ица)?|пер(?:еулок)?)\.?\s+)/i)){
  let value=segment.trim();
  const postcode=/^(\d{6})(?:\s+|$)/.exec(value);
  if(postcode){parts.postalCode||=postcode[1];value=value.slice(postcode[0].length).trim();}
  if(!value)continue;
  if(/^(?:ул(?:ица)?|пер(?:еулок)?|пр-кт|просп(?:ект)?|проезд|наб(?:ережная)?|ш(?:оссе)?|бул(?:ьвар)?|мкр)\.?\s+/i.test(value))parts.street||=value;
  else if(/^(?:д(?:ом)?\.?\s*\d)/i.test(value))parts.house||=value;
  else if(/^(?:корп(?:ус)?|к|стр(?:оение)?)\.?\s*\d/i.test(value)&&!saved?.house&&parts.house)parts.house+=', '+value;
  else if(/^(?:кв(?:артира)?|оф(?:ис)?)\.?\s*\d/i.test(value))parts.flat||=value;
  else if(/(?:^|\s)(?:обл(?:асть)?|край|республика|респ|автономный округ)\.?(?:\s|$)/i.test(value))parts.region||=value;
  else if(/^(?:г(?:ород)?|пгт|пос(?:[её]лок)?|с(?:ело)?|дер(?:евня)?|ст-ца)\.?\s+/i.test(value))localities.push(value);
 }
 if(!parts.city){
  // Repeated imports can name the same place twice, first as a city, then as a settlement.
  const names=localities.map(value=>value.replace(/^\S+\s+/,'').toLowerCase());
  if(localities.length&&new Set(names).size===1)parts.city=localities[localities.length-1];
  else if(localities.length)parts.city=localities.join(', ');
  else if(city&&!cityContainsAddress&&(!Object.values(parts).some(Boolean)||city!==address)&&city.length<=250)parts.city=city;
 }
 return {address,addressParts:Object.values(parts).some(Boolean)?parts:undefined};
}
