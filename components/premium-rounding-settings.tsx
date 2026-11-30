'use client';
import {useDepartments} from './department-directory';
import {useEffect,useState} from 'react';

import type {PremiumRounding} from '@/lib/premium-calculation';
type Settings={revision:string;rounding:PremiumRounding;initialized:boolean};
export function PremiumRoundingSettings({actorId,onSaved}:{actorId:string;onSaved?:()=>void}){
 const departments=useDepartments();

 const [data,setData]=useState<Settings|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
 const url='/api/premium/rounding?actorId='+encodeURIComponent(actorId);
 useEffect(()=>{let active=true;fetch(url,{cache:'no-store'}).then(async r=>{const value=await r.json() as Settings&{error?:string};if(!r.ok)throw Error(value.error||'Не удалось загрузить настройки');if(active)setData(value);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[url]);
 async function save(){if(!data||busy)return;setBusy(true);setError('');setSaved(false);try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:data.revision,rounding:data.rounding})});const value=await r.json() as Settings&{error?:string};if(!r.ok)throw Error(value.error||'Не удалось сохранить');setData(value);setSaved(true);window.dispatchEvent(new Event('cash-refresh'));onSaved?.();}catch(e){setError(e instanceof Error?e.message:'Ошибка сохранения');}finally{setBusy(false);}}
 return <section className="stack"><h3>Округление премии по отделам</h3><p className="muted">Включено — положительная сумма к выплате округляется до ближайших 50 ₽. Выключено — сохраняются рубли и копейки. Правило действует для операторов и руководителя отдела.</p>{error&&<p role="alert">{error}</p>}{data?<><div className="grid gap-3">{Object.entries(departments).map(([id,name])=><label key={id} className="flex items-center justify-between gap-3"><span>{name.replace(/_$/,'')}</span><input type="checkbox" aria-label={'Округлять премию '+name.replace(/_$/,'')+' до 50 ₽'} checked={data.rounding[id]??true} disabled={busy||!data.initialized} onChange={e=>{setSaved(false);setData({...data,rounding:{...data.rounding,[id]:e.target.checked}});}}/></label>)}</div><p className="muted">Применяется к неподписанным расчётам и следующим периодам. Подписанные суммы сохраняются до снятия подписи; выплаченные ведомости не меняются. Отрицательный остаток не округляется.</p>{!data.initialized&&<p>Настройки можно сохранить после открытия первого расчётного периода.</p>}<button type="button" className="primary" disabled={busy||!data.initialized} onClick={()=>void save()}>{busy?'Сохранение…':'Сохранить округление'}</button>{saved&&<p role="status">Настройки сохранены</p>}</>:!error&&<p>Загрузка настроек…</p>}</section>;
}
