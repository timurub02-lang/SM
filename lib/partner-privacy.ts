import type {Employee} from './crm.ts';

export const isEmil=(employee:Pick<Employee,'login'>)=>employee.login==='A_Emil';

// Imports can use a phone number as the display name when a name is missing.
const displayName=/^(?:name|clientName|client_name|recipient)$/;
const phoneInName=/(?<!\d)(?:[+]?7[ ().–-]*|8[ ().–-]*)?\(?[3489]\d{2}\)?[ .–-]*\d{3}[ .–-]*\d{2}[ .–-]*\d{2}(?!\d)/g;
const phoneField=/^(?:phone|clientPhone|recipientPhone|caller_number|callerNumber|phoneNumber|client_phone|destination)$/i;

export function privatePartnerValue(key:string,value:unknown):unknown {
 if(key==='baseImport'||key==='importFields')return undefined;
 if(key==='linkedPhones')return [];
 if(phoneField.test(key)&&(typeof value==='string'||typeof value==='number'&&value>=1000000000))return '';
 if(typeof value==='string'&&displayName.test(key))return value.replace(phoneInName,'[телефон скрыт]');
 return value;
}

// Tag only responses already filtered by this policy. Old cached snapshots require a full refresh.
const tagPrefix='partner-private-v1-';
export function partnerRequestHeaders(original:Headers){
 const headers=new Headers(original),tag=headers.get('if-none-match');
 headers.delete('if-none-match');
 if(tag?.match(/^(W\/)?"partner-private-v1-/))headers.set('if-none-match',tag.replace(tagPrefix,''));
 return headers;
}
export async function privatePartnerResponse(response:Response){
 const tag=response.headers.get('etag');
 if(tag)response.headers.set('etag',tag.replace('"','"'+tagPrefix));
 if(!response.headers.get('content-type')?.includes('application/json')||!response.body)return response;
 const body=JSON.stringify(await response.json(),privatePartnerValue);
 const headers=new Headers(response.headers);
 headers.delete('content-length');headers.delete('content-encoding');
 return new Response(body,{status:response.status,headers});
}
