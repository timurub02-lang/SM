'use client';
import {useEffect,useState} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogTrigger} from './ui/dialog';
import {Table,TableHeader,TableBody,TableRow,TableHead,TableCell} from './ui/table';
import type {FinanceArea,FinanceLine} from '@/lib/finance-journal';
import {premiumPeriods} from '@/lib/premium-periods';

const moscow={timeZone:'Europe/Moscow'};
const date=new Intl.DateTimeFormat('ru-RU',moscow);
const time=new Intl.DateTimeFormat('ru-RU',{...moscow,timeStyle:'medium'});
type Report={rows:FinanceLine[];size:number;total:number};

export function FinanceJournal(){
 const [open,setOpen]=useState(false);
 return <Dialog open={open} onOpenChange={setOpen}>
  <DialogTrigger asChild><button type="button" className="secondary cdek-finance-trigger finance-journal-trigger">Журнал</button></DialogTrigger>
  <DialogContent className="finance-journal">
   <DialogHeader>
    <DialogTitle>Журнал финансов</DialogTitle>
    <DialogDescription>Изменения по времени записи в CRM. Даты и время указаны по Москве.</DialogDescription>
   </DialogHeader>
   {open&&<JournalReport/>}
  </DialogContent>
 </Dialog>;
}

function JournalReport(){
 const today=new Intl.DateTimeFormat('sv-SE',moscow).format(new Date());
 const [area,setArea]=useState<FinanceArea>('premium');
 const [filters,setFilters]=useState({from:today.slice(0,7)+'-01',to:today,search:''});
 const [query,setQuery]=useState(filters);
 const [page,setPage]=useState(0);
 const [data,setData]=useState<Report|null>(null);
 const [error,setError]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  setData(null);
  setError('');
  (async()=>{
   try{
    const params=new URLSearchParams({...query,area,page:String(page)});
    const response=await fetch('/api/finance-journal?'+params,{signal:controller.signal,cache:'no-store'});
    const result=await response.json() as Report&{error?:string};
    if(!response.ok)throw Error(result.error||'Не удалось загрузить журнал');
    if(!controller.signal.aborted)setData(result);
   }catch(e){
    if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Не удалось загрузить журнал');
   }
  })();
  return ()=>controller.abort();
 },[area,query,page]);
 const premium=area==='premium';
 return <>
  <div className="finance-journal-tabs" role="group" aria-label="Раздел журнала">
   {(['premium','cash'] as const).map(key=><button type="button" key={key} aria-pressed={area===key}
    onClick={()=>{if(area!==key){setArea(key);setPage(0);setData(null);setFilters({...query,search:''});setQuery({...query,search:''});}}}>
    {key==='premium'?'Премия':'Кассы'}
   </button>)}
  </div>
  <form className="cdek-finance-filters" onSubmit={e=>{e.preventDefault();setPage(0);setQuery({...filters});}}>
   <label>С<input type="date" required value={filters.from} max={filters.to} onChange={e=>setFilters({...filters,from:e.target.value})}/></label>
   <label>По<input type="date" required value={filters.to} min={filters.from} onChange={e=>setFilters({...filters,to:e.target.value})}/></label>
   <label className="finance-journal-search">Поиск<input type="search" maxLength={120} placeholder={premium?'Автор, сотрудник, отдел или поле':'Автор, касса или назначение'}
    value={filters.search} onChange={e=>setFilters({...filters,search:e.target.value})}/></label>
   <button type="submit" className="secondary">Показать</button>
  </form>
  {error?<p role="alert" className="notice amber">{error}</p>:!data?<p role="status">Загрузка журнала…</p>:
   !data.total?<p className="muted" role="status">За этот период по выбранным условиям записей нет.</p>:<>
   <Table className="finance-journal-table">
    <TableHeader><TableRow>
     <TableHead>Когда · МСК</TableHead><TableHead>Кто изменил</TableHead>
     <TableHead>{premium?'Сотрудник / отдел':'Касса'}</TableHead><TableHead>Действие</TableHead>
     <TableHead>{premium?'Изменения · было → стало':'Сумма / изменения'}</TableHead>
    </TableRow></TableHeader>
    <TableBody>{data.rows.map(row=>{
     const at=new Date(row.at);
     const period=premiumPeriods.find(p=>p.id===row.period)?.label||row.period;
     const details=row.changes?.map((change,i)=><div className="finance-journal-change" key={i}>
      <small className="muted">{change.label}</small>
      <span>{change.before!==undefined&&<><span className="muted">{change.before}</span> → </>}<strong>{change.after}</strong></span>
     </div>);
     return <TableRow key={row.id}>
      <TableCell>{date.format(at)}<small className="muted block">{time.format(at)}</small></TableCell>
      <TableCell>{row.author}</TableCell>
      <TableCell><strong>{row.target}</strong><small className="muted block">{[row.department,period].filter(Boolean).join(' · ')}</small></TableCell>
      <TableCell>{row.action}{row.note&&<small className="muted block">{row.note}</small>}</TableCell>
      <TableCell>{details?.length&&row.changes?.[0].before===undefined&&details.length>1?
       <details><summary>Посмотреть значения</summary>{details}</details>:details?.length?details:'—'}</TableCell>
     </TableRow>;
    })}</TableBody>
   </Table>
   <div className="finance-journal-pages">
    <span role="status">Записи {page*data.size+1}–{page*data.size+data.rows.length} из {data.total}</span>
    <button className="secondary" disabled={!page} onClick={()=>setPage(page-1)}>Назад</button>
    <button className="secondary" disabled={(page+1)*data.size>=data.total} onClick={()=>setPage(page+1)}>Далее</button>
   </div>
  </>}
 </>;
}
