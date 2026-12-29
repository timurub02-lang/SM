import {db} from './db';
import {courierCityCode} from './cdek-locality';
import {lookupLocalityId} from './cdek-fias';

type Locality=Parameters<typeof courierCityCode>[0];
export function resolveCourierCode(address:Locality,load:(path:string)=>Promise<unknown>){
 return courierCityCode(address,load,async(region,place)=>{
  const config=await db().prepare("SELECT data FROM settings WHERE id='dadata'").first<{data:string}>();
  return config?lookupLocalityId(region,place,JSON.parse(config.data).token):undefined;
 });
}

export function quoteCityCode(address:Locality,token:string){
 return resolveCourierCode(address,async path=>{
  const response=await fetch('https://api.cdek.ru/v2'+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000),cache:'no-store'});
  if(!response.ok)throw Error();
  return response.json();
 });
}
