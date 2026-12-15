"use client";
import {useEffect,useState} from 'react';
import type {StopPanel} from '../lib/masked-stop-words';
import {stamp} from '../lib/crm';

async function requestPanel(payload?:object):Promise<StopPanel>{
 const response=await fetch('/api/phone-replacement?stopWords=1',{
  cache:'no-store',...(payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{})
 });
 const result=await response.json() as StopPanel&{error?:string};
 if(!response.ok)throw Error(result.error||'Не удалось загрузить настройки');
 return result;
}

export function MaskedStopWords({refresh}:{refresh:()=>void}){
 const [panel,setPanel]=useState<StopPanel|null>(null);
 const [text,setText]=useState(''),[block,setBlock]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 function display(next:StopPanel){
  setPanel(next);setText(next.words.join('\n'));setBlock(next.block);
 }
 useEffect(()=>{
  let active=true;
  requestPanel().then(next=>{if(active)display(next);}).catch(()=>{if(active)setError('Не удалось загрузить настройки. Откройте их ещё раз.');});
  return ()=>{active=false;};
 },[]);
 async function save(){
  setBusy(true);setError('');setMessage('');
  try{
   const next=await requestPanel({action:'stopWords',revision:panel?.revision,words:text.split('\n').map(s=>s.trim()).filter(Boolean),block});
   display(next);setMessage('Сохранено. Правила применятся к новым звонкам.');
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить');}
  finally{setBusy(false);}
 }
 async function unblock(phone:string,at:string){
  if(!panel||!window.confirm('Разрешить звонки через подмену для +'+phone+'?'))return;
  setBusy(true);setError('');setMessage('');
  try{
   const result=await requestPanel({action:'unblockStop',phone,at});
   setPanel({...panel,blocked:result.blocked});refresh();
  }catch{setError('Не удалось снять блокировку. Повторите попытку.');}
  finally{setBusy(false);}
 }
 return <section className="mask-rules" aria-label="Настройки стоп-слов">
  {error&&<p role="alert">{error}</p>}
  {message&&<p role="status">{message}</p>}
  {!panel?!error&&<span>Загрузка…</span>:<>
   <div>
    <label>Стоп-слова и фразы звонящего
     <textarea rows={4} disabled={busy} placeholder="По одному слову или фразе в строке" value={text} onChange={e=>{setText(e.target.value);setMessage('');}}/>
    </label>
    <label className="mask-auto"><input type="checkbox" checked={block} disabled={busy} onChange={e=>{setBlock(e.target.checked);setMessage('');}}/> Завершать звонок и добавлять номер в ЧС</label>
    <small>{block?'ЧС действует на все подменные номера в обе стороны. Скрытый номер заблокировать нельзя.':'Совпадения появятся в фильтре «Стоп-слова». Разговор продолжится.'}</small>
    <button className="primary" disabled={busy} onClick={save}>Сохранить</button>
   </div>
   <div><strong>Чёрный список · {panel.blocked.length}</strong>
    <div className="mask-blocked">{panel.blocked.map(entry=><div key={entry.phone}>
     <span>+{entry.phone} · «{entry.phrase}»<small>{stamp(entry.at,'Europe/Moscow')} МСК</small></span>
     <button className="secondary" disabled={busy} onClick={()=>unblock(entry.phone,entry.at)}>Снять блокировку</button>
    </div>)}</div>
   </div>
  </>}
 </section>;
}
