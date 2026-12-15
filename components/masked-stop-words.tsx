"use client";
import {useState} from 'react';
import type {RuleKind,StopPanel} from '../lib/masked-stop-words';

export async function requestPanel(payload?:object,signal?:AbortSignal):Promise<StopPanel>{
 const response=await fetch('/api/phone-replacement?stopWords=1',{
  cache:'no-store',signal,...(payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{})
 });
 const result=await response.json() as StopPanel&{error?:string};
 if(!response.ok)throw Error(result.error||'Не удалось загрузить настройки');
 return result;
}

export const ruleLabels={stop:'Стоп-слова',required:'Нужные слова'};
export function MaskedStopWords({kind,panel,onSaved}:{kind:RuleKind;panel:StopPanel;onSaved:(panel:StopPanel)=>void}){
 const required=kind==='required';
 const list=required?panel.required:panel;
 const [revision,setRevision]=useState(panel.revision);
 const [enabled,setEnabled]=useState(panel.mode===kind);
 const [seconds,setSeconds]=useState(String(panel.required.seconds));
 const [text,setText]=useState(list.words.join('\n')),[block,setBlock]=useState(list.block);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const conflict=revision!==panel.revision;
 async function save(){
  setBusy(true);setError('');setMessage('');
  try{
   const next=await requestPanel({action:'stopWords',kind,enabled,revision,words:text.split('\n').map(s=>s.trim()).filter(Boolean),block,
    ...(required?{seconds:Number(seconds)}:{})});
   setRevision(next.revision);setText((required?next.required:next).words.join('\n'));
   setMessage('Сохранено. Настройки применятся к новым звонкам.');onSaved(next);
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить');}
  finally{setBusy(false);}
 }
 return <section className="mask-rules" aria-label={'Настройки режима «'+ruleLabels[kind]+'»'} onChange={()=>{setMessage('');setError('');}}>
  <label>{ruleLabels[kind]} и фразы звонящего
   <textarea rows={4} disabled={busy} placeholder="По одному слову или фразе в строке" value={text} onChange={e=>setText(e.target.value)}/>
  </label>
  <div>
   <label className="mask-auto"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setEnabled(e.target.checked)}/> Включён</label>
   {enabled&&panel.mode!=='off'&&panel.mode!==kind&&<small>После сохранения режим «{ruleLabels[panel.mode]}» отключится.</small>}
   {required&&<label className="mask-auto">Время после ответа, сек.
    <input type="number" min="1" max="1800" value={seconds} disabled={busy} onChange={e=>setSeconds(e.target.value)}/>
   </label>}
   <label className="mask-auto"><input type="checkbox" checked={block} disabled={busy} onChange={e=>setBlock(e.target.checked)}/> Завершать звонок и добавлять номер в ЧС</label>
   <small>{required?'Правило сработает, если за отведённое время не распознано ни одно слово или фраза из списка.':'Правило сработает при совпадении со словом или фразой из списка.'}
    {' '}{block?'ЧС действует на все подменные номера в обе стороны. Скрытый номер заблокировать нельзя.':'Только наблюдение, без сброса и блокировки.'}</small>
   {conflict&&<p role="alert">Настройки изменились. Откройте их заново.</p>}
   {error&&<p role="alert">{error}</p>}
   {message&&!conflict&&<p role="status">{message}</p>}
   <button className="primary" disabled={busy||conflict} onClick={save}>Сохранить</button>
  </div>
 </section>;
}
