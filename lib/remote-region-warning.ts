export const REMOTE_REGION_MINIMUM=14000;
const regions:[string,string[]][]=[
 ['Камчатский край',['камчатский']],
 ['Республика Саха (Якутия)',['саха якутия','саха','якутия']],
 ['Сахалинская область',['сахалинская']],
 ['Магаданская область',['магаданская']],
 ['Еврейская автономная область',['еврейская']],
 ['Хабаровский край',['хабаровский']],
 ['Амурская область',['амурская']],
 ['Приморский край',['приморский']],
 ['Республика Коми',['коми']],
 ['Республика Тыва',['тыва','тыва тува','тува']],
];
function normalize(value:string){return value.toLocaleLowerCase('ru').replace(/[().\/]/g,' ').split(/\s+/).filter(word=>word&&!['республика','респ','край','область','обл','автономная','авт','ао'].includes(word)).join(' ');}
export function remoteRegionWarning(region:string,address:string,amount:number):string|null{
 if(!Number.isFinite(amount)||amount>=REMOTE_REGION_MINIMUM)return null;
 const candidates=region.trim()?[region]:address.split(',').map(part=>part.replace(/^\s*\d{6}\s*/,''));
 for(const candidate of candidates){const name=normalize(candidate);const match=regions.find(([,aliases])=>aliases.includes(name));if(match)return match[0];}
 return null;
}
