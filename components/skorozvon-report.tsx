'use client';
import {useEffect,useRef,useState} from 'react';
import './skorozvon-report.css';
import {useDepartments} from './department-directory';
import {reportCoverageBehind} from '@/lib/skorozvon-report-coverage';
import {FunnelTable} from './skorozvon-funnel-table';
import {parseReportStream} from '@/lib/skorozvon-report-stream';
import type {SkEmployeeReport} from '@/lib/skorozvon-report';
const today=()=>new Date(Date.now()+10800000).toISOString().slice(0,10);
export function SkorozvonReport({actorId,isAdmin,initialProject='all'}:{actorId:string;isAdmin:boolean;initialProject?:string}){
 const [from,setFrom]=useState(today),[to,setTo]=useState(today),[project,setProject]=useState(initialProject);
 const directory=useDepartments();
 const [department,setDepartment]=useState('');
 const [data,setData]=useState<SkEmployeeReport|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 useEffect(()=>{controller.current?.abort();setWatch(false);setData(null);setError('');setBusy(false);setDepartment('');},[actorId]);
 const clear=()=>{setWatch(false);controller.current?.abort();setBusy(false);setData(null);setError('');};
 const [watch,setWatch]=useState(false);
 const lastStart=useRef(0);
 useEffect(()=>{
  if(!watch||busy)return;
  const refresh=()=>{
   if(document.hidden||to<today()||from>today()||Date.now()-lastStart.current<600000)return;
   void load(true);
  };
  const timer=setInterval(refresh,15000);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
 },[watch,busy,actorId,from,to,project]);
 async function load(auto=false){
  lastStart.current=Date.now();
  setWatch(from<=today()&&to>=today());
  controller.current?.abort();const abort=new AbortController();controller.current=abort;setBusy(true);setError('');if(!auto)setData(null);
  try{
   const query=new URLSearchParams({actorId,from,to,project});
   // A completed JSON response makes saved data visible even when intermediaries buffer streams.
   if(!auto){
   const saved=await fetch('/api/skorozvon-report?'+new URLSearchParams({...Object.fromEntries(query),part:'saved'}),{signal:abort.signal,cache:'no-store'});
   if(saved.ok&&saved.status!==204){const value=await saved.json() as SkEmployeeReport;if(!abort.signal.aborted)setData(value);}
   }
   const response=await fetch('/api/skorozvon-report?'+new URLSearchParams({actorId,from,to,project,auto:auto?'1':'0',stream:'1'}),{signal:abort.signal,cache:'no-store'});if(!response.ok){const failure=await response.json() as {error?:string};throw Error(failure.error||'Не удалось загрузить отчёт');}const result=await parseReportStream(response,value=>{if(!abort.signal.aborted)setData(value);});if(!abort.signal.aborted)setData(result);}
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
 const departmentOptions=isAdmin?{...directory,...Object.fromEntries((data?.funnel?.departments||[]).map(d=>[d.id,d.name]))}:Object.fromEntries((data?.funnel?.departments||[]).map(d=>[d.id,d.name]));
 return <section className="stack sk-employee-report" aria-label="Скорозвон — по сотрудникам">
  <div><h2>Статистика Скорозвона</h2><p className="muted">Звонки и заказы по сотрудникам и отделам.{!isAdmin?' Показаны сотрудники вашего отдела и доступные проекты.':''}</p></div>
  <form className="stats-period sk-report-filters" onSubmit={e=>{e.preventDefault();void load();}}>
   <label className="field"><span>С даты</span><input type="date" value={from} max={to} required onChange={e=>{clear();setFrom(e.target.value);}}/></label>
   <label className="field"><span>По дату</span><input type="date" value={to} min={from} required onChange={e=>{clear();setTo(e.target.value);}}/></label>
   <label className="field"><span>Проект</span><select className="pick" disabled={projectsBusy} aria-busy={projectsBusy} value={project} onChange={e=>{clear();setProject(e.target.value);}}><option value="all">{projectsBusy?'Загрузка проектов…':isAdmin?'Все проекты':'Все доступные проекты'}</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
   <button className="secondary" type="submit" disabled={busy}>{busy?(data?'Обновление…':'Загрузка…'):'Показать отчёт'}</button>
  </form>
  {watch&&to>=today()&&<small>Открытый отчёт обновляется каждые 10 минут. При возвращении во вкладку проверяем, пора ли обновить данные.</small>}
  {Object.keys(departmentOptions).length>0&&<div className="stats-departments" role="group" aria-label="Отделы Скорозвона"><button className="secondary" type="button" aria-pressed={!department} onClick={()=>setDepartment('')}>{isAdmin?'Все отделы':'Мой отдел'}</button>{Object.entries(departmentOptions).map(([id,name])=><button className="secondary" type="button" key={id} aria-pressed={department===id} onClick={()=>setDepartment(id)}>{name}</button>)}</div>}
  {projectsError&&<p role="alert" className="notice amber">{projectsError} <button type="button" onClick={()=>setProjectsAttempt(n=>n+1)}>Повторить загрузку проектов</button></p>}
  {busy&&<p className="sk-report-loading" role="status">{data?'Обновляем звонки. Пока показан предыдущий срез: звонки и заказы до одного времени.':'Подготавливаем отчёт за этот период. При первой загрузке нужно получить данные из Скорозвона; повторное открытие будет быстрее.'}</p>}
  {error&&<p role="alert" className="notice amber">{error}</p>}
  {!data&&!busy&&!error&&<p className="muted">Выберите период до 31 дня и нажмите «Показать отчёт».</p>}
  {data&&<>
   {reportCoverageBehind(to,data.through||data.updatedAt)&&<p role="alert" className="notice amber sk-report-warning">Данные за выбранный период ещё не обновлены полностью. Все показатели ниже ограничены временем среза; это не итог за весь выбранный период.{!busy?' Нажмите «Показать отчёт», чтобы обновить.':''}</p>}
   <p className="sk-report-meta" role="status">Звонки и заказы учтены по {new Date(data.through||data.updatedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} · Проверено в CRM {new Date(data.updatedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})}</p>
   {data.funnel&&<FunnelTable department={department} departmentNames={directory} funnel={data.funnel} from={from} to={to} projectName={project==='all'?(isAdmin?'Все проекты':'Все доступные проекты'):data.projects.find(p=>p.id===project)?.title||'Выбранный проект'}/>}
   <details className="sk-report-notes"><summary>Как считаются показатели</summary>
    <p>Состоявшиеся разговоры — входящие и исходящие звонки с сотрудником и положительной длительностью за выбранные даты. Недозвоны и пропущенные не учитываются; повторные разговоры с одним клиентом считаются отдельно. Среднее время — сумма длительности разговоров, без удержания при наличии этих данных, делённая на число состоявшихся разговоров.</p>
    <p>Передано в CRM — реально созданные из Скорозвона заказы по дате создания. Подтверждено — связанные заказы по дате подтверждения в CRM. Заказ относится к автору первоначальной передачи и его текущему отделу. Передачи в ожидании, отклонённые и дубли не учитываются.</p>
    <p>Конверсия в передачу — передал в CRM ÷ состоявшиеся разговоры × 100%. Конверсия в подтверждение — подтвердилось в CRM ÷ передал в CRM × 100%.</p>
    <p>Даты — по Москве. Звонки, передачи и подтверждения ограничены одним временем среза, указанным над таблицей. Каждый этап считается по своей дате: подтверждения могут относиться к передачам прошлых дней. Проценты — соотношения событий за период, поэтому могут превышать 100%. При нулевом знаменателе показано «—».</p>
   </details>
  </>}
 </section>;
}
