'use client';
import {useEffect,useRef,useState} from 'react';
import {parseReportStream} from '@/lib/skorozvon-report-stream';
import type {SkEmployeeReport} from '@/lib/skorozvon-report';
const today=()=>new Date(Date.now()+10800000).toISOString().slice(0,10);
export function SkorozvonReport({actorId,isAdmin,initialProject='all'}:{actorId:string;isAdmin:boolean;initialProject?:string}){
 const [from,setFrom]=useState(today),[to,setTo]=useState(today),[project,setProject]=useState(initialProject);
 const [data,setData]=useState<SkEmployeeReport|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 useEffect(()=>{controller.current?.abort();setData(null);setError('');setBusy(false);},[actorId]);
 const clear=()=>{controller.current?.abort();setBusy(false);setData(null);setError('');};
 async function load(){controller.current?.abort();const abort=new AbortController();controller.current=abort;setBusy(true);setError('');setData(null);
  try{const response=await fetch('/api/skorozvon-report?'+new URLSearchParams({actorId,from,to,project,stream:'1'}),{signal:abort.signal,cache:'no-store'});if(!response.ok){const failure=await response.json() as {error?:string};throw Error(failure.error||'Не удалось загрузить отчёт');}const result=await parseReportStream(response);if(!abort.signal.aborted)setData(result);}
  catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'Не удалось загрузить отчёт');}
  finally{if(!abort.signal.aborted)setBusy(false);}
 }
 const [projects,setProjects]=useState<SkEmployeeReport['projects']>([]);
 useEffect(()=>{if(data)setProjects(data.projects);},[data]);
 const [projectsBusy,setProjectsBusy]=useState(true),[projectsError,setProjectsError]=useState(''),[projectsAttempt,setProjectsAttempt]=useState(0);
 useEffect(()=>{setProject(initialProject);},[actorId,initialProject]);
 useEffect(()=>{
  const abort=new AbortController();setProjects([]);setProjectsBusy(true);setProjectsError('');
  void (async()=>{try{
   const response=await fetch('/api/skorozvon-report?'+new URLSearchParams({actorId,part:'projects'}),{signal:abort.signal,cache:'no-store'});
   const result=await response.json() as {projects?:SkEmployeeReport['projects'];error?:string};if(!response.ok)throw Error(result.error||'Не удалось загрузить проекты');
   if(!Array.isArray(result.projects))throw Error('Не удалось загрузить проекты');
   if(!abort.signal.aborted)setProjects(result.projects);
  }catch(e){if(!abort.signal.aborted)setProjectsError(e instanceof Error?e.message:'Не удалось загрузить проекты');}
  finally{if(!abort.signal.aborted)setProjectsBusy(false);}})();
  return ()=>abort.abort();
 },[actorId,projectsAttempt]);
 return <section className="stack sk-employee-report" aria-label="Скорозвон — по сотрудникам">
  <div><h2>Скорозвон · По сотрудникам</h2><p className="muted">Принятые звонки и поставленные результаты. Даты — по Москве.{!isAdmin?' Показаны сотрудники вашего отдела и доступные проекты.':''}</p></div>
  <form className="sk-report-filters" onSubmit={e=>{e.preventDefault();void load();}}>
   <label className="field"><span>С даты</span><input type="date" value={from} max={to} required onChange={e=>{clear();setFrom(e.target.value);}}/></label>
   <label className="field"><span>По дату</span><input type="date" value={to} min={from} required onChange={e=>{clear();setTo(e.target.value);}}/></label>
   <label className="field"><span>Проект</span><select disabled={projectsBusy} aria-busy={projectsBusy} value={project} onChange={e=>{clear();setProject(e.target.value);}}><option value="all">{projectsBusy?'Загрузка проектов…':isAdmin?'Все проекты':'Все доступные проекты'}</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
   <button type="submit" disabled={busy}>{busy?'Загрузка…':'Показать отчёт'}</button>
  </form>
  {projectsError&&<p role="alert" className="notice amber">{projectsError} <button type="button" onClick={()=>setProjectsAttempt(n=>n+1)}>Повторить загрузку проектов</button></p>}
  {busy&&<p role="status">Получаем звонки и результаты из Скорозвона. Большой отчёт может загружаться несколько минут…</p>}
  {error&&<p role="alert" className="notice amber">{error}</p>}
  {!data&&!busy&&!error&&<p className="muted">Выберите период до 31 дня и нажмите «Показать отчёт».</p>}
  {data&&<><p role="status">Принято звонков: <strong>{data.total.toLocaleString('ru-RU')}</strong> · Данные по {new Date(data.through||data.updatedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})}</p>
   {data.rows.length?<div className="sk-report-table"><table><caption className="muted">Результаты по сотрудникам за {from} — {to}</caption><thead><tr><th scope="col">Сотрудник</th><th scope="col">Принял звонков</th>{data.columns.map(c=><th scope="col" key={c.id}>{c.name}</th>)}</tr></thead><tbody>{data.rows.map(r=><tr key={r.id}><th scope="row">{r.name}</th><td><strong>{r.accepted}</strong></td>{data.columns.map(c=><td key={c.id}>{r.results[c.id]||0}</td>)}</tr>)}</tbody><tfoot><tr><th scope="row">Итого</th><td>{data.total}</td>{data.columns.map(c=><td key={c.id}>{data.rows.reduce((sum,r)=>sum+(r.results[c.id]||0),0)}</td>)}</tr></tfoot></table></div>:<p className="empty">За выбранный период принятых звонков в доступных проектах нет.</p>}
   <p className="muted">Учтены звонки с сотрудником и длительностью разговора больше нуля по отчёту Скорозвона, включая звонки по проектам. Один звонок — один текущий результат. Нулевые и пропущенные звонки не включены.</p></>}
 </section>;
}
