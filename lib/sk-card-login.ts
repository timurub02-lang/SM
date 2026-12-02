// Only ciphertext is stored on the device. The wrapping key belongs to the current CRM login.
const storageKey='crm-sk-card-login-v1';
export type SkLogin={email:string;apiKey:string};
const encode=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes));
const decode=(encoded:string)=>Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
function importKey(scope:string){
 return crypto.subtle.importKey('raw',decode(scope),'AES-GCM',false,['encrypt','decrypt']);
}
export function forgetSkLogin(){
 try{localStorage.removeItem(storageKey);}catch{/* Browser storage can be disabled. */}
}
export async function savedSkLogin(scope?:string):Promise<SkLogin|null>{
 try{
  const raw=localStorage.getItem(storageKey);
  if(!scope||!raw)return null;
  const {iv,data}=JSON.parse(raw);
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv)},await importKey(scope),decode(data));
  const item=JSON.parse(new TextDecoder().decode(plain));
  return typeof item.email==='string'&&typeof item.apiKey==='string'?{email:item.email,apiKey:item.apiKey}:null;
 }catch{return null;}
}
export async function rememberSkLogin(scope:string|undefined,login:SkLogin){
 if(!scope)return;
 try{
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},await importKey(scope),new TextEncoder().encode(JSON.stringify(login)));
  localStorage.setItem(storageKey,JSON.stringify({iv:encode(iv),data:encode(new Uint8Array(data))}));
 }catch{/* Calling is still available in browsers that block storage. */}
}
