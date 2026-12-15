'use client';
import {useRedemptionReadonly} from './use-redemption-readonly';
import {redemptionTransferText} from '@/lib/redemption-transfer-history';
import {useEffect,useState,useRef} from 'react';
import {flushSync} from 'react-dom';
import {RedemptionArchiveDays,useRedemptionArchiveDays} from './redemption-archive-days';
import {ReturnCountdown} from './return-countdown';
import {RedemptionClientView} from './redemption-client-view';
import {OrderSms} from './mainsms';
import {CallHistory} from './call-history';
import {CallButton} from './browser-phone';
import {SkClientLink} from './sk-client-link';
import {Switch} from './ui/switch';
import {SettingsRulesTabs} from './settings-rules-tabs';
import {toast} from 'sonner';
import {RedemptionTrack} from './redemption-track';
import type {Employee} from '@/lib/crm';
import {redemptionNightNotice,redemptionDateLimit,futureRedemptionDate,redemptionNdCount,compareRedemptionRows,redemptionRowAuthor,compareRedemptionPeople,returnConfirmedToday,operatorReturnScheduled,dateConfirmedToday,inEmployeeWorkTable,inRedemptionTab,actions,results,allowedResults,dayOf,awaitingOperator,returnReasons,awaitingReturn,awaitingDateConfirmation} from '@/lib/redemption';
import {isArchiveOrderNumber,normalizeOrderSearch} from '@/lib/order-search';
import {cdekTrackingUrl} from '@/lib/order-tracking';
import {cdekStatuses} from '@/lib/cdek-statuses';
import {Dialog,DialogContent,DialogHeader,DialogTitle} from './ui/dialog';
const dateLabel=(s:string)=>s?s.slice(0,10).split('-').reverse().join('.'):'—';
export function RedemptionTable({employee,settings,setSettings,operatorQueue=false,incomingRequest,onIncomingClose}:{incomingRequest?:{orderId:string;incomingId:string};onIncomingClose?:()=>void;operatorQueue?:boolean;employee:Employee;settings:boolean;setSettings:(open:boolean)=>void}){
 const [data,setData]=useState<any>(null),[search,setSearch]=useState(''),[archive,setArchive]=useState(''),[selected,setSelected]=useState<any>(null),[edit,setEdit]=useState<any>(null),[action,setAction]=useState(''),[result,setResult]=useState(''),[date,setDate]=useState(''),[comment,setComment]=useState(''),[config,setConfig]=useState<any>(null),[projects,setProjects]=useState<any[]>([]),[busy,setBusy]=useState(false),[detail,setDetail]=useState<any>(null);
 const [fullDayStats,setFullDayStats]=useState(false);
 const [archiveRefresh,setArchiveRefresh]=useState(0);
 const nightLocked=useRedemptionReadonly(data?.serverTime);
 const mainTableOnly=['operator','department_head'].includes(employee.role);
 const canSelectTracks=employee.role==='redemption';
 const [trackSelectionEnabled,setTrackSelectionEnabled]=useState(true);
 const tracksOnly=canSelectTracks&&trackSelectionEnabled;
 const trackContainer=useRef<HTMLDivElement>(null);
 const [peopleSort,setPeopleSort]=useState<{column:'operator'|'author';ascending:boolean}|null>(null);
 function sortPeople(column:'operator'|'author'){setPeopleSort(old=>({column,ascending:old?.column===column?!old.ascending:true}));}
 useEffect(()=>{
  if(!tracksOnly)return;
  function copySelectedTracks(event:ClipboardEvent){
   if(event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement||event.target instanceof HTMLSelectElement||event.target instanceof HTMLElement&&event.target.isContentEditable)return;
   const selection=window.getSelection();
   const tracks=[...(trackContainer.current?.querySelectorAll<HTMLElement>('.redemption-track-link')||[])].filter(link=>selection?.containsNode(link,true)).map(link=>link.textContent?.trim()).filter(Boolean);
   if(!tracks.length)return;
   event.preventDefault();event.clipboardData?.setData('text/plain',tracks.join('\n'));
  }
  document.addEventListener('copy',copySelectedTracks);
  return()=>document.removeEventListener('copy',copySelectedTracks);
 },[tracksOnly]);
 const incomingOpened=useRef('');
 function closeEdit(){if(busy)return;setEdit(null);if(incomingRequest)onIncomingClose?.();}
 const [tab,setTab]=useState(operatorQueue?'operator':'work');
 const [actionHistory,setActionHistory]=useState<any>(null);
 const [returning,setReturning]=useState<any>(null),[returnReason,setReturnReason]=useState(returnReasons[0]),[returnComment,setReturnComment]=useState('');
 const [responsibilityConfirmed,setResponsibilityConfirmed]=useState(false);
 const [returnConfirmation,setReturnConfirmation]=useState<any>(null),[returnWaybill,setReturnWaybill]=useState('');
 const [actionComment,setActionComment]=useState('');
 const canListen=employee.role==='redemption'||employee.role==='admin';
 const [cardTab,setCardTab]=useState('order'),[cardData,setCardData]=useState<any>(null);
 const [cardReadOnly,setCardReadOnly]=useState(false);
 const [verification,setVerification]=useState<any>(null);
 const dateInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(settings&&data)setConfig(data.config);},[settings]);
 const [link]=useState(()=>typeof window==='undefined'?'':new URLSearchParams(window.location.search).get('redemption')||'');
 const scopeRevision=useRef(0),lastHeadScope=useRef<boolean|null>(null);
 function closeOtherDepartments(){
  const keepOwn=(row:any)=>row&&employee.department&&row.department===employee.department?row:null;
  setEdit(keepOwn);setSelected(keepOwn);setActionHistory(keepOwn);
  setDetail((value:any)=>keepOwn(value?.rows?.[0])?value:null);
 }
 async function load(){const revision=scopeRevision.current;try{const q=new URLSearchParams({actorId:employee.id,...(incomingRequest?{id:incomingRequest.orderId,incomingId:incomingRequest.incomingId}:{}),...(tab!=='work'?{tab}:{}),...(archive?{archive}:{}),...(link&&tab==='work'?{id:link}:{})});const r=await fetch('/api/redemption?'+q),v=await r.json() as any;if(revision!==scopeRevision.current)return;if(!r.ok)throw Error(v.error);
 if(typeof v.headScopeMs==='number'){
  v.scopeExpiresAt=Date.now()+v.headScopeMs;
  if(lastHeadScope.current!==v.config.headsAll){
   scopeRevision.current++;
   lastHeadScope.current=v.config.headsAll;
   if(!v.config.headsAll)closeOtherDepartments();
  }
 }
 setData({...v,loadedTab:tab,loadedArchive:archive});setConfig((old:any)=>old||v.config);if(incomingRequest&&incomingOpened.current!==incomingRequest.orderId+":"+incomingRequest.incomingId){if(!v.rows?.length)throw Error(v.closed?redemptionNightNotice:'Заказ недоступен');incomingOpened.current=incomingRequest.orderId+":"+incomingRequest.incomingId;setCardData(v);begin(v.rows[0],false,v.day);}}catch(e){toast.error(String(e));if(incomingRequest)onIncomingClose?.();}}
 useEffect(()=>{void load();const timer=setInterval(load,30000);return()=>{clearInterval(timer);scopeRevision.current++;};},[employee.id,archive,link,tab,incomingRequest?.incomingId]);
 useEffect(()=>{
  if(data?.scopeExpiresAt==null)return;
  const expiresAt=data.scopeExpiresAt;
  function refreshScope(){
   if(Date.now()<expiresAt)return;
   scopeRevision.current++;
   if(data.config.headsAll)closeOtherDepartments();
   setData(null);void load();
  }
  const timer=setTimeout(refreshScope,Math.max(0,expiresAt-Date.now()));
  document.addEventListener('visibilitychange',refreshScope);
  return()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',refreshScope);};
 },[data?.scopeExpiresAt,employee.id,archive,link,tab,incomingRequest?.incomingId]);
 async function save(payload:any){if(nightLocked){toast.error(redemptionNightNotice);return false;}const current=edit?.order_id===payload.id?edit:data?.rows?.find((r:any)=>r.order_id===payload.id);if((!payload.operation||payload.operation==='action')&&payload.action&&payload.action!=='nd'&&current&&futureRedemptionDate(current,data.day)){if(!window.confirm('Заменить результат «'+(results[current.result as keyof typeof results]||current.result)+' · '+dateLabel(current.resultDate)+'» на «'+(results[payload.result as keyof typeof results]||payload.result)+(payload.date?' · '+dateLabel(payload.date):'')+'»? Предыдущий результат останется в истории.'))return false;payload={...payload,replaceConfirmed:true};}if(tab==='archive'){toast.error('Архив доступен только для просмотра');return false;}setBusy(true);try{const r=await fetch('/api/redemption',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,actorId:employee.id,...(incomingRequest?.incomingId&&!payload.operation?{incomingId:incomingRequest.incomingId,source:'order'}:{})})}),v=await r.json() as any;if(!r.ok)throw Error(v.error);if(incomingRequest&&!payload.operation)onIncomingClose?.();else await load();return true;}catch(e){toast.error(e instanceof Error?e.message:'Ошибка');return false;}finally{setBusy(false);}}
 async function history(id:string){const revision=scopeRevision.current;const r=await fetch('/api/redemption?actorId='+encodeURIComponent(employee.id)+'&id='+encodeURIComponent(id));const v=await r.json() as any;if(revision!==scopeRevision.current)return;if(r.ok&&v.rows.length)setDetail(v);else if(r.ok)toast.error("Заказ не найден или недоступен");else toast.error(v.error);}
 async function openOrder(r:any){const revision=scopeRevision.current;if(tab==='archive'){setCardData(null);begin(r,true);return;}try{const response=await fetch('/api/redemption?id='+encodeURIComponent(r.order_id));const v=await response.json() as any;if(revision!==scopeRevision.current)return;if(!response.ok||!v.rows?.length)throw Error(v.error||'Заказ недоступен');setCardData(v);begin(v.rows[0],tab==='archive'||operatorReturnScheduled(r)||awaitingOperator(r)&&!operatorQueue);}catch(e){toast.error(String(e));}}
 const historyTab=tab==='all'||tab==='archive';
 const query=normalizeOrderSearch(search);
 const numberSearch=tab==='all'&&isArchiveOrderNumber(query)?query:'';
 const dailyHistory=useRedemptionArchiveDays(numberSearch,archiveRefresh,employee.id);
 if(!data)return <p>Загрузка таблицы выкупа…</p>;
 const sameView=data.loadedTab===tab&&data.loadedArchive===archive;
 const availableRows=sameView?data.rows:[];
 const baseRows=availableRows.filter((r:any)=>(tab==='all'||archive||(tab==='operator'?awaitingOperator(r):tab==='work'?inEmployeeWorkTable(r,employee,data.day):inRedemptionTab(r,tab,data.day)))&&[r.order_id,r.track,r.login,r.operator,r.clientName].some(x=>normalizeOrderSearch(String(x??'')).includes(query))).sort((a:any,b:any)=>compareRedemptionRows(a,b,tab,data.day));
 const exactRows=numberSearch?baseRows.filter((r:any)=>{
  const id=normalizeOrderSearch(r.order_id);
  return id===query||(/^\d+$/.test(query)&&id.endsWith('-'+query));
 }):[];
 const archiveOrder=numberSearch&&sameView&&(exactRows.length||dailyHistory?.days?.length||!baseRows.length)?query:'';
 const matchedRows=archiveOrder?exactRows:baseRows;
 const actionDay=archive||data.day;
 const rows=peopleSort?matchedRows.sort((a:any,b:any)=>compareRedemptionPeople(a,b,peopleSort.column,peopleSort.ascending,tab,actionDay)):matchedRows;
 const editLocked=cardReadOnly||operatorReturnScheduled(edit||{})||tab==='archive'||nightLocked||['returned','delivered'].includes(edit?.result)||edit?.result==='to_return'&&!awaitingOperator(edit);
 const canOpenSms=!!edit&&!cardReadOnly&&tab!=='archive'&&!nightLocked&&(canListen||employee.role==='operator'&&edit.manager===employee.id||employee.role==='department_head'&&!!employee.department&&edit.department===employee.department);
 const eligible=edit?allowedResults(action,edit,employee.role,data.day):[];
 function begin(r:any,readOnly=false,day=data?.day||dayOf()){setCardTab('order');setCardReadOnly(readOnly);setActionComment('');setReturnWaybill('');setResponsibilityConfirmed(false);setEdit(r);const a=r.result==='to_return'?'refusal':allowedResults(r.action,r,employee.role,day).length?r.action:Object.keys(actions).find(a=>allowedResults(a,r,employee.role,day).length)||'';setAction(a);setResponsibilityConfirmed(false);setResult(a==='nd'?'none':['courier','client_delivered'].includes(a)?a:['date','work'].includes(a)?'date':'');setDate('');}
 const tabs=[{id:'work',label:`Основная таблица · ${data.workCount||0}`}];
 if(!mainTableOnly){
  if(['admin','redemption'].includes(employee.role))tabs.push({id:'confirm',label:`Подтвердить дату доставки · ${data.confirmationCount||0}`},{id:'returns',label:`Подтвердить возврат · ${data.returnCount||0}`});
  tabs.push({id:'all',label:'История'});
 }
 const statField=fullDayStats?'count':'morningCount';
 const statBadges=(role:string)=>data.stats.filter((s:any)=>s.role===role)
  .sort((a:any,b:any)=>b[statField]-a[statField]||a.name.localeCompare(b.name,'ru'))
  .map((s:any)=><span key={s.id} className={'redemption-stat'+(role==='redemption'?' redemption-stat-buyout':'')} title={(role==='redemption'?'Отдел выкупа':'РК')+' · '+s.name}>
   <span>{s.departmentLabel||s.name}</span><b>{s[statField]}</b>
  </span>);
 const trackHeading=canSelectTracks?<label className="redemption-track-mode" title="Включено — выделяются и копируются только треки"><span>Трек СДЭК</span><Switch aria-label="Выделять только треки" checked={tracksOnly} onCheckedChange={setTrackSelectionEnabled}/></label>:'Трек СДЭК';
 return <div className="stack redemption" ref={trackContainer}>{!incomingRequest&&<>
  <div className="redemption-header">
   <div className="redemption-controls">
    {!operatorQueue&&<div className="tabs-line incoming-tabs" role="group" aria-label="Разделы таблицы выкупа">{tabs.map(t=><button type="button" key={t.id} data-state={(historyTab?'all':tab)===t.id?'active':'inactive'} aria-pressed={(historyTab?'all':tab)===t.id} onClick={()=>{setTab(t.id);setArchive('');}}>{t.label}</button>)}</div>}
    {operatorQueue&&<small className="muted">На обработку — до 48 часов Пн–Пт, но не позже конца срока хранения. Укажите дату доставки или «На возврат». После срока заказ автоматически вернётся отделу выкупа.</small>}
    {historyTab&&<small className="muted">Введите короткий или полный номер заказа, чтобы увидеть его текущее состояние и историю по дням.</small>}
    {tab==='returns'&&<small className="muted">Введите возвратную накладную. Серые заказы ожидают проверки СДЭК и остаются здесь до подтверждения. После проверки заказ автоматически уйдёт в возврат логисту для приёма на склад.</small>}
    {tab==='confirm'&&<small className="muted">Подтверждённые заказы остаются здесь серыми до конца дня. Сотрудник выкупа нажимает «Проверен», чтобы скрыть проверенный заказ сразу. Затем заказы скрываются до назначенной даты выкупа и возвращаются в основную таблицу.</small>}
    <div className="redemption-toolbar">
     <input aria-label="Поиск заказа в таблице" placeholder="Номер заказа, трек, клиент или оператор" value={search} onChange={e=>{
      setSearch(e.target.value);
      if(e.target.value.trim()&&!mainTableOnly&&!operatorQueue){setTab('all');setArchive('');}
     }}/>
     <button className="secondary" onClick={()=>{void load();if(numberSearch)setArchiveRefresh(v=>v+1);}}>Обновить</button>
     {!historyTab&&<button className="secondary" disabled={!search.trim()} onClick={()=>void history(search.trim())}>История по номеру заказа</button>}
     {tab==='work'&&data.headSwitch&&<button type="button" role="switch" aria-checked={data.headSwitch.enabled}
      className="secondary redemption-head-switch" disabled={busy||nightLocked}
      title="Показать руководителям заказы всех отделов до конца дня по Москве"
      onClick={()=>void save({operation:'heads',day:data.day,value:!data.headSwitch.enabled})}>
      <span aria-hidden="true" className="redemption-head-switch-track"/>Все отделы для РК
     </button>}
     {historyTab&&!query&&<label>Показать <select value={archive} onChange={e=>{
      setArchive(e.target.value);setTab(e.target.value?'archive':'all');
     }}><option value="">Сейчас</option>{data.archives.map((a:any)=><option key={a.day} value={a.day}>Таблица за {dateLabel(a.day)}</option>)}</select></label>}
    </div>
    <small className="muted">Архив — 20:00 МСК · Подготовка заданий на завтра — 20:00 МСК. {data.config.automatic?'Отправка в СК включена.':'Отправка в СК выключена.'} {rows.length} заказов.</small>
    {nightLocked&&<p className="notice">{redemptionNightNotice}</p>}
   </div>
   {!operatorQueue&&data.stats?.length>0&&(!archiveOrder||employee.role==='admin')&&<div className="redemption-summary">
    <div className="tabs-line redemption-mini-stats" role="group" aria-label="Обработано заказов" title="За день каждый заказ засчитывается сотруднику один раз. НД засчитывается только первым действием дня.">
     <div className="redemption-stats-row">
      <span className="muted">Обработано · {dateLabel(actionDay)}</span>
      {statBadges('department_head')}
     </div>
     <button type="button" role="switch" aria-label="Показать обработанные заказы за весь день" aria-checked={fullDayStats}
      className="redemption-stats-period" title="Выключено — с 08:00 до 11:00 МСК. Включено — за весь день."
      onClick={()=>setFullDayStats(value=>!value)}>
      <span aria-hidden="true" className="redemption-head-switch-track"/>{fullDayStats?'Весь день':'08:00–11:00'}
     </button>
     {data.stats.some((s:any)=>s.role==='redemption')&&<div className="redemption-stats-row redemption-stats-buyout">{statBadges('redemption')}</div>}
    </div>
    {!archiveOrder&&tab!=='archive'&&<small className="muted redemption-day-counts">За сегодня: {data.dayCounts?.total||0} · Утром: {data.dayCounts?.morning||0} · Добавилось: {data.dayCounts?.added||0} · Без автора: {data.dayCounts?.withoutAuthor||0}</small>}
   </div>}
  </div>
  {archiveOrder&&<h3>Сейчас</h3>}
  <div className="redemption-scroll"><table className={'redemption-grid'+(tracksOnly?' redemption-tracks-only':'')}><thead><tr><th>Номер заказа</th><th>{trackHeading}</th><th>Статус</th><th aria-sort={peopleSort?.column==='operator'?(peopleSort.ascending?'ascending':'descending'):'none'}><button type="button" className="redemption-column-sort" onClick={()=>sortPeople('operator')}>Оператор <span aria-hidden="true">{peopleSort?.column==='operator'?(peopleSort.ascending?'↑':'↓'):'↕'}</span></button></th>{operatorQueue&&<><th>Причина возврата</th><th>Осталось</th></>}<th>Дата</th><th>Действие{['work','archive','operator'].includes(tab)?' · '+dateLabel(actionDay).slice(0,5):''}</th><th>Результат</th><th aria-sort={peopleSort?.column==='author'?(peopleSort.ascending?'ascending':'descending'):'none'}><button type="button" className="redemption-column-sort" onClick={()=>sortPeople('author')}>Автор <span aria-hidden="true">{peopleSort?.column==='author'?(peopleSort.ascending?'↑':'↓'):'↕'}</span></button></th><th>Комментарии</th><th>СХ</th>{['confirm','returns'].includes(tab)&&<th>Подтверждение</th>}</tr></thead><tbody>{rows.map((r:any)=>{const confirmed=tab==='confirm'&&dateConfirmedToday(r,data.day);const scheduled=operatorReturnScheduled(r);const returned=tab==='returns'&&r.result==='returned';const held=returned||confirmed||scheduled||awaitingOperator(r)&&!operatorQueue;const locked=held||tab==='archive'||nightLocked||['returned','delivered'].includes(r.result);return <tr key={r.order_id} className={held?'redemption-held':link===r.order_id?'redemption-highlight':''}>
   <td title={r.clientName+(r.testOnly?" · Тестовый":"")}><button className="link" disabled={held&&!confirmed&&!returned&&!operatorQueue} onClick={()=>void openOrder(r)}>{r.order_id}</button></td><td><RedemptionTrack track={r.track} tracksOnly={tracksOnly}/>{confirmed&&<small className="redemption-held-label">Дата подтверждена</small>}{held&&!confirmed&&!returned&&<small className="redemption-held-label">{scheduled?`У оператора · с ${dateLabel(r.operatorReturn.startsAt)} 09:00`:"У оператора · до "} {!scheduled&&new Date(r.operatorReturn.deadline).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'})}</small>}</td><td>{cdekStatuses.find(s=>s.code===r.status)?.label||r.status||'—'}</td><td>{['admin','redemption'].includes(employee.role)&&tab==='work'&&!['delivered','returned'].includes(r.result)&&!awaitingOperator(r)?<button disabled={nightLocked} className="link redemption-operator-return" title="Вернуть оператору" aria-label={`Вернуть заказ ${r.order_id} оператору ${r.login||'—'}`} onClick={()=>{setReturning(r);setReturnReason(returnReasons[0]);setReturnComment('');}}><span>{r.login||'—'}</span><span className="redemption-operator-plus" aria-hidden="true">+</span></button>:r.login||'—'}</td>{operatorQueue&&<><td>{r.operatorReturn.reason}{r.operatorReturn.comment&&<small> · {r.operatorReturn.comment}</small>}<small> · {r.operatorReturn.author}</small></td><td><ReturnCountdown deadline={r.operatorReturn.deadline} startsAt={r.operatorReturn.startsAt}/></td></>}<td>{dateLabel(dayOf(new Date(r.entered_at)))}</td>
   {['confirm','returns'].includes(tab)&&<td><button type="button" className={'redemption-action action-'+(r.action||'')} title={tab==='confirm'?'Изменить действие и результат':'Посмотреть историю действий'} disabled={held&&!confirmed&&!returned&&!operatorQueue} onClick={()=>tab==='confirm'?void openOrder(r):setActionHistory(r)}>{actions[r.action as keyof typeof actions]||'История'} <span aria-hidden="true">▾</span></button></td>}
   {tab==='archive'&&<td><span className={'redemption-action action-'+(r.action||'')}>{r.result==='delivered'?'сдек':r.action==='nd'?`${redemptionNdCount(r,actionDay)||1}НД`:actions[r.action as keyof typeof actions]||'—'}</span></td>}
   {['work','operator','all'].includes(tab)&&<td><button className={'redemption-action action-'+(r.days[actionDay]?.action||'')} title="Действие и история прошлых дней" disabled={held&&!confirmed&&!returned&&!operatorQueue} onClick={()=>r.result==='delivered'||scheduled&&operatorQueue?setActionHistory(r):void openOrder(r)}>{r.result==='delivered'?'сдек':tab==='all'?actions[r.action as keyof typeof actions]||'Выбрать':r.days[actionDay]?.action==='nd'?`${redemptionNdCount(r,actionDay)}НД`:actions[r.days[actionDay]?.action as keyof typeof actions]||'Выбрать'} <span aria-hidden="true">▾</span></button></td>}
   <td><span className={'redemption-result redemption-result-value result-'+r.result+' '+(r.result==='date'&&r.resultDate<=actionDay?'due':'')}>{r.result==='returned'&&r.returnCheck?.state!=='verified'?'Ожидает проверки СДЭК':r.result==='date'?dateLabel(r.resultDate):r.result==='none'?`${redemptionNdCount(r,actionDay)||1}НД`:results[r.result as keyof typeof results]||'—'}</span>{operatorQueue&&!!r.operatorReturn?.attempts?.length&&<small>Отметок НД: {r.operatorReturn.attempts.length} · {new Date(r.operatorReturn.attempts.at(-1).at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК</small>}{r.returnWaybill&&<small>Накладная: {r.returnWaybill}</small>}</td><td title={awaitingOperator(r)&&r.operatorReturn.author?'Передал оператору':undefined}>{redemptionRowAuthor(r,tab,actionDay)||'—'}</td>
   <td className="redemption-comments"><button className="redemption-comment-preview" title="Открыть комментарии" disabled={held&&!confirmed&&!returned&&!operatorQueue} onClick={()=>{setSelected(r);setComment('');}}>{(r.result==='to_return'?r.operatorReturn?.outcome:'')|| (r.comments.length?r.comments[r.comments.length-1].text:'—')}</button>{!locked&&<button className="link redemption-comment-add" aria-label={'Добавить комментарий '+r.order_id} onClick={()=>{setSelected(r);setComment('');}}>+</button>}</td>
   <td className={r.storageUntil&&r.storageUntil<=actionDay?'storage-due':''} title={'Источник срока хранения: '+r.storageSource}>{r.storageUntil?dateLabel(r.storageUntil):'Не указан'}</td>
   {tab==='confirm'&&<td><button className={(confirmed?"primary":"secondary")+" redemption-result"} disabled={busy||(confirmed?!['admin','redemption'].includes(employee.role)||nightLocked:locked)} onClick={()=>confirmed?setVerification({row:r,operation:'verify_date'}):void save({operation:'confirm_date',id:r.order_id,version:r.version})}>{confirmed?'Проверен':'Подтвердить дату'}</button></td>}
   {tab==='returns'&&<td>{(returned||r.returnCheck?.state==='error')&&<small>{r.returnCheck?.state==='error'?r.returnCheck.error:'Ожидает проверки СДЭК'}</small>}<button className="secondary redemption-result" disabled={busy||employee.role!=='redemption'||nightLocked} onClick={()=>{setReturnConfirmation(r);setReturnWaybill(r.returnWaybill||'');setActionComment('');}}>{returned?'Изменить накладную':'Подтвердить возврат'}</button></td>}
  </tr>;})}</tbody></table></div>{!rows.length&&<p className="muted">{sameView?'Заказов по выбранным условиям нет.':'Загрузка заказов…'}</p>}
  {archiveOrder&&<><h3>По дням</h3><RedemptionArchiveDays response={dailyHistory} trackHeading={trackHeading} tracksOnly={tracksOnly}/></>}
  {!archiveOrder&&data.jobs?.map((j:any)=><small key={j.day}>СК · {dateLabel(j.day)} · {({prepared:'Подготовлено, отправки не было',running:'Проверка',deleting:'Очистка проекта',sending:'Загрузка',waiting:'Проверка загрузки',done:'Отправлено',attention:'Требуется проверка'} as Record<string,string>)[j.state]||j.state}{j.error?' · '+j.error:''}</small>)}
  <Dialog open={!!verification} onOpenChange={open=>!open&&!busy&&setVerification(null)}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>Подтвердить проверку</DialogTitle><p>{verification?.row.order_id}</p></DialogHeader><p>{`Заказ покинет этот раздел и появится в основной таблице в назначенную дату выкупа — ${dateLabel(verification?.row.resultDate||'')}.`}</p><p className="muted">История заказа и архив сохранятся.</p><div className="action-buttons"><button className="secondary" disabled={busy} onClick={()=>setVerification(null)}>Отмена</button><button className="primary" disabled={busy||nightLocked} onClick={async()=>{if(await save({operation:verification.operation,id:verification.row.order_id,version:verification.row.version}))setVerification(null);}}>{busy?'Сохранение…':'Подтвердить'}</button></div></DialogContent></Dialog>
  <Dialog open={!!returnConfirmation} onOpenChange={open=>!open&&!busy&&setReturnConfirmation(null)}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>Подтвердить возврат</DialogTitle><p>{returnConfirmation?.order_id}</p></DialogHeader><label className="field">Номер возвратной накладной<input disabled={nightLocked} autoFocus value={returnWaybill} maxLength={100} onChange={e=>setReturnWaybill(e.target.value)} placeholder="Введите номер накладной"/></label><label className="field">Комментарий к действию{action==='nd'?' (необязательно)':' (обязательно)'}<textarea aria-label="Комментарий к действию" rows={3} maxLength={3000} value={actionComment} onChange={e=>setActionComment(e.target.value)} disabled={busy||nightLocked}/></label><p className="muted">После сохранения заказ останется серым до проверки СДЭК. Товар поступит на склад только после фактического приёма логистом.</p><button className="primary" disabled={busy||nightLocked||!returnWaybill.trim()||!actionComment.trim()} onClick={async()=>{if(await save({id:returnConfirmation.order_id,version:returnConfirmation.version,operation:'return_waybill',returnWaybill,comment:actionComment}))setReturnConfirmation(null);}}>Сохранить возврат</button></DialogContent></Dialog>
  <Dialog open={!!returning} onOpenChange={open=>!open&&!busy&&setReturning(null)}><DialogContent className="form-dialog redemption-edit-dialog"><DialogHeader><DialogTitle>Вернуть оператору</DialogTitle><p>{returning?.order_id} · {returning?.login||returning?.operator}</p></DialogHeader><fieldset className="redemption-choice-group"><legend>Причина возврата</legend><div className="redemption-return-reasons">{returnReasons.map(reason=><button type="button" className="redemption-choice" key={reason} aria-pressed={returnReason===reason} disabled={busy||nightLocked} onClick={()=>setReturnReason(reason)}><span className="redemption-choice-dot" aria-hidden="true"/><span>{reason}</span></button>)}</div></fieldset><label className="field">Комментарий{returnReason==='Другое'?' (обязательно)':''}<textarea maxLength={2000} disabled={nightLocked} value={returnComment} onChange={e=>setReturnComment(e.target.value)}/></label><p className="muted">Оператор и его руководитель получат заказ максимум на 48 часов, до конца срока хранения по СДЭК.</p><button className="primary" disabled={busy||nightLocked||returnReason==='Другое'&&!returnComment.trim()} onClick={async()=>{if(await save({operation:'return_operator',id:returning.order_id,version:returning.version,reason:returnReason,comment:returnComment}))setReturning(null);}}>Вернуть оператору</button></DialogContent></Dialog>
  <Dialog open={!!actionHistory} onOpenChange={open=>!open&&setActionHistory(null)}><DialogContent className="redemption-edit-dialog"><DialogHeader><DialogTitle>История действий · {actionHistory?.order_id}</DialogTitle><p className="muted">Только просмотр. Изменить прошлые действия нельзя.</p></DialogHeader><section className="redemption-day-history">{Object.entries(actionHistory?.days||{}).sort(([a],[b])=>b.localeCompare(a)).map(([d,v]:[string,any])=><article key={d}><time>{dateLabel(d)}</time><div><span className={'redemption-action action-'+v.action}>{actions[v.action as keyof typeof actions]||'—'}</span><span>{v.result==='date'?dateLabel(v.date):results[v.result as keyof typeof results]||'—'}</span><small>{v.author||'—'}</small></div></article>)}{!Object.keys(actionHistory?.days||{}).length&&<p className="muted">История действий пока пуста.</p>}</section></DialogContent></Dialog>
  </>}<Dialog open={!!edit} onOpenChange={v=>{if(!v)closeEdit();}}><DialogContent className="redemption-edit-dialog redemption-order-dialog"><DialogHeader><DialogTitle>Заказ {edit?.order_id}</DialogTitle><p className="redemption-edit-subtitle">{edit?.order_id} · {edit?.clientName}</p>{edit&&awaitingOperator(edit)&&<ReturnCountdown deadline={edit.operatorReturn.deadline} startsAt={edit.operatorReturn.startsAt}/>}</DialogHeader>
   <div className="redemption-card-toolbar"><div className="tabs-line incoming-tabs"><button type="button" data-state={cardTab==='order'?'active':'inactive'} onClick={()=>setCardTab('order')}>Заказ и действия</button><button type="button" data-state={cardTab==='history'?'active':'inactive'} onClick={()=>setCardTab('history')}>История</button>
    {canListen&&<button type="button" data-state={cardTab==='calls'?'active':'inactive'} aria-pressed={cardTab==='calls'} onClick={()=>setCardTab('calls')}>Записи разговоров</button>}
    {canOpenSms&&<button type="button" data-state={cardTab==='sms'?'active':'inactive'} aria-pressed={cardTab==='sms'} onClick={()=>setCardTab('sms')}>SMS</button>}
   </div>{edit&&(
    <div className="order-header-actions">
     <SkClientLink key={edit.order_id} orderId={edit.order_id} actorId={employee.id}/>
     <CallButton timeZone={edit.timeZone} client={{address:edit.deliveryAddress}} target={{mode:'order',orderId:edit.order_id}} disabled={busy}/>
    </div>
   )}</div>
   {cardTab==='sms'&&canOpenSms?<OrderSms key={edit.order_id} actorId={employee.id} orderId={edit.order_id} testOnly={edit.testOnly}/>:cardTab==='calls'&&canListen&&edit?<CallHistory key={edit.order_id} orderId={edit.order_id} readOnly/>:cardTab==='order'?<>
   <section className="redemption-order-summary" aria-label="Сведения о заказе">
    <div className="redemption-order-client"><span>Клиент</span>{edit&&<RedemptionClientView key={edit.order_id} name={edit.clientName} orderId={edit.order_id}/>}</div>
    <dl className="redemption-order-meta"><div><dt>Дата оформления</dt><dd>{edit?.orderCreatedAt?new Date(edit.orderCreatedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'})+' МСК':'—'}</dd></div><div><dt>Кто оформил</dt><dd>{edit?.orderCreatedBy||'Не указан'}</dd></div><div><dt>Трек СДЭК</dt><dd>{edit?.track?.trim()?<a draggable={false} className="link redemption-track-link" href={cdekTrackingUrl(edit.track)} target="_blank" rel="noopener noreferrer" title="Отследить на сайте СДЭК" aria-label={`Отследить посылку СДЭК ${edit.track}, новая вкладка`}>{edit.track} ↗</a>:'Не указан'}</dd></div><div style={{gridColumn:'1 / -1'}}><dt>{edit?.delivery==='cdek_pickup'?'Адрес ПВЗ':'Адрес доставки'}</dt><dd>{edit?.deliveryAddress||'Не указан'}{edit?.delivery==='cdek_pickup'&&edit?.deliveryPoint&&<small> · {edit.deliveryPoint}</small>}</dd></div>{employee.role==='redemption'&&<div><dt>Телефон клиента</dt><dd>{edit?.clientPhone||'Не указан'}</dd></div>}</dl>
    <div className="redemption-order-items"><h3>Товары</h3>{edit?.items?.length?edit.items.map((item:any,i:number)=><div className="redemption-order-item" key={i}><span>{item.name}<small>{item.quantity} шт. × {item.price.toLocaleString('ru-RU')} ₽</small></span><b>{(item.quantity*item.price).toLocaleString('ru-RU')} ₽</b></div>):<p className="muted">Товары не указаны</p>}</div>
    <div className="redemption-order-total"><span>Итого</span><strong>{(edit?.total||0).toLocaleString('ru-RU')} ₽</strong></div>
   </section>
   {operatorQueue&&edit&&awaitingOperator(edit)&&<section className="stack"><h3>Попытки оператора</h3>{edit.operatorReturn.attempts?.map((attempt:any,i:number)=><p key={i}>НД · {new Date(attempt.at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК · {attempt.author}{attempt.comment&&<> · {attempt.comment}</>}</p>)}<p className="muted">Отметка НД сохраняет попытку дозвона. Действие и результат выкупа, срок обработки не меняются.</p><button type="button" className="secondary" disabled={busy||editLocked} onClick={async()=>{if(await save({operation:'operator_nd',id:edit.order_id,version:edit.version,comment:''}))setEdit(null);}}>Отметить НД</button></section>}
   {editLocked?<p className="muted">{nightLocked?redemptionNightNotice:'Только просмотр.'} {actions[edit?.action as keyof typeof actions]||''} · {edit?.result==='returned'&&edit?.returnCheck?.state!=='verified'?'Ожидает проверки СДЭК':edit?.result==='date'?dateLabel(edit.resultDate):results[edit?.result as keyof typeof results]||'Без результата'}</p>:<>
   <fieldset className="redemption-choice-group"><legend>Действие</legend><div className="redemption-choices">{Object.entries(actions).filter(([a])=>!edit||allowedResults(a,edit,employee.role,data.day).length).map(([a,t])=><button type="button" key={a} className={'redemption-choice action-'+a} aria-pressed={action===a} disabled={busy||editLocked} onClick={()=>{flushSync(()=>{setAction(a);setResponsibilityConfirmed(false);setResult(a==='nd'?'none':['courier','client_delivered'].includes(a)?a:['date','work'].includes(a)?'date':'');setDate('');});if(['date','work'].includes(a)){dateInput.current?.focus();try{dateInput.current?.showPicker();}catch{}}}}><span className="redemption-choice-dot"/>{t}</button>)}</div></fieldset>
   {action==='work'&&employee.role==='department_head'&&!operatorQueue&&<fieldset className="redemption-choice-group"><legend>Результат</legend><div className="redemption-choices">{eligible.map(k=><button type="button" key={k} className="redemption-choice" aria-pressed={result===k} disabled={busy} onClick={()=>setResult(k)}><span className="redemption-choice-dot"/>{k==='date'?'Дата следующего звонка':results[k as keyof typeof results]}</button>)}</div></fieldset>}
   {result==='operator'&&<p className="muted">Заказ получит ответственный оператор. До 48 часов Пн–Пт, но не позже конца срока хранения СДЭК.</p>}
   {action==='po'&&operatorQueue&&<label className="notice"><input type="checkbox" checked={responsibilityConfirmed} onChange={e=>setResponsibilityConfirmed(e.target.checked)}/> Срок хранения истёк. Вы уверены, что клиент точно выкупит заказ? Подтверждаю возврат под свою ответственность.</label>}
   {action==='po'&&<p className="notice">Вы подтверждаете, что клиент выкупит заказ в указанную дату. Ваше имя сохранится как поручителя.</p>}
   {action==='client_delivered'?<p className="muted">Заказ остаётся в таблице до подтверждения вручения через API СДЭК.</p>:action==='courier'?<p className="muted">Результат: «У курьера».</p>:action==='nd'?<p className="muted">НД — не удалось дозвониться. На следующий день результат очистится, заказ останется в работе.</p>:['date','work'].includes(action)?<p className="muted">{operatorQueue?'Укажите согласованную с клиентом дату доставки.':action==='work'?'При действии «В работе» укажите дату следующего звонка.':'При действии «Дата» укажите предполагаемую дату выкупа.'}</p>:<fieldset className="redemption-choice-group"><legend>Результат</legend><div className="redemption-choices">{eligible.map(k=><button type="button" key={k} className="redemption-choice" aria-pressed={result===k} disabled={busy||editLocked} onClick={()=>setResult(k)}><span className="redemption-choice-dot"/>{k==='date'?(action==='refusal'?'Передать оператору':'Дата выкупа'):results[k as keyof typeof results]}</button>)}</div></fieldset>}
   {result==='returned'&&<label className="field">Номер возвратной накладной<input value={returnWaybill} maxLength={100} onChange={e=>setReturnWaybill(e.target.value)}/></label>}
   {result==='date'&&<div className="redemption-date-panel">{action==='refusal'?<><span>Проработка отказа</span><strong>Сразу после передачи · до 48 часов Пн–Пт, в пределах срока хранения</strong></>:<label className="field">{action==='work'?'Дата следующего звонка':'Дата выкупа'}<input ref={dateInput} disabled={editLocked} type="date" min={data.day} max={redemptionDateLimit(data.day,edit?.storageUntil,action)} value={date} onChange={e=>setDate(e.target.value)}/></label>}{edit?.storageUntil&&<small>Срок хранения: {dateLabel(edit.storageUntil)}{action==='po'?' · Под ответственность можно указать дату позже срока хранения':''}</small>}</div>}
   <label className="field">Комментарий к действию{action==='nd'?' (необязательно)':' (обязательно)'}<textarea aria-label="Комментарий к действию" rows={3} maxLength={3000} value={actionComment} onChange={e=>setActionComment(e.target.value)} disabled={busy}/></label>
   </>}
   </>:<>
   <section className="redemption-day-history"><h3>Прошлые дни</h3>{Object.entries(edit?.days||{}).filter(([d])=>d<actionDay).sort(([a],[b])=>b.localeCompare(a)).map(([d,v]:[string,any])=><article key={d}><time>{dateLabel(d)}</time><div><span className={'redemption-action action-'+v.action}>{actions[v.action as keyof typeof actions]||'—'}</span><span>{v.result==='date'?dateLabel(v.date):results[v.result as keyof typeof results]||'Без результата'}</span><small>{v.author||'—'}</small></div></article>)}{!Object.keys(edit?.days||{}).some(d=>d<actionDay)&&<p className="muted">За прошлые дни действий пока нет.</p>}</section>
   <section className="stack"><h3>Изменения</h3>{cardData?.history?.map((h:any,i:number)=><article className="notice" key={i}><b>{new Date(h.at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} · {h.changedBy||h.author||'—'}</b><p>{redemptionTransferText(h)||<>{actions[h.action as keyof typeof actions]||''} · {h.result==='date'?dateLabel(h.resultDate):results[h.result as keyof typeof results]||'Без результата'}</>}</p>{!redemptionTransferText(h)&&h.changeKind==='operator_nd'&&<p>Оператор отметил недозвон. Таймер и результат выкупа сохранены.</p>}{h.changeKind==='missed_attempt'&&<p>Недозвон · {h.lastAttempt?.author}. Назначенная дата сохранена.</p>}{h.changeKind==='verify_return'&&<p>Возвратная накладная проверена: {h.returnVerifiedBy}</p>}{h.changeKind==='verify_date'&&<p>Дата проверена: {h.dateVerifiedBy}</p>}{h.returnWaybill&&<p>Возвратная накладная: {h.returnWaybill}</p>}{!redemptionTransferText(h)&&h.operatorReturn&&<p>{h.operatorReturn.reason} · {h.operatorReturn.comment} · {h.operatorReturn.outcome||''}</p>}</article>)}<h3>Комментарии</h3>{edit?.comments?.map((c:any)=><article className="notice" key={c.id}><p>{c.text}</p><small>{c.author} · {new Date(c.at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})}</small></article>)}<h3>Архивы по дням</h3>{cardData?.matches?.map((r:any)=><article className="notice" key={r.day}><b>{dateLabel(r.day)} · {r.result==='date'?dateLabel(r.resultDate):results[r.result as keyof typeof results]||'Без результата'}</b><p>{r.author||'—'}</p>{r.comments?.filter((c:any)=>dayOf(new Date(c.at))===r.day).map((c:any)=><p key={c.id}>{c.text} · {c.author}</p>)}</article>)}</section>
   </>}
   <div className="redemption-edit-footer"><button type="button" className="secondary" disabled={busy} onClick={closeEdit}>Отмена</button>{cardTab==='order'&&!editLocked&&<button className="primary" disabled={busy||editLocked||action!=='nd'&&!actionComment.trim()||operatorQueue&&action==='po'&&!responsibilityConfirmed||!result||result==='returned'&&!returnWaybill.trim()||result==='date'&&action!=='refusal'&&!date} onClick={async()=>{if(await save({id:edit.order_id,version:edit.version,action,result,date,responsibilityConfirmed,returnWaybill,comment:actionComment}))setEdit(null);}}>{busy?'Сохранение…':'Сохранить'}</button>}</div>
  </DialogContent></Dialog>
  <Dialog open={!!selected} onOpenChange={v=>!v&&setSelected(null)}><DialogContent><DialogHeader><DialogTitle>Комментарии · {selected?.order_id}</DialogTitle></DialogHeader><div className="redemption-comment-history">{selected?.operatorReturn&&<article><p>{selected.operatorReturn.reason} · {selected.operatorReturn.comment}</p><small>{selected.operatorReturn.author} · {selected.operatorReturn.outcome||''}</small></article>}{selected?.comments.map((c:any)=><article key={c.id}><p>{c.text}</p><small>{c.author} · {new Date(c.at).toLocaleString("ru-RU",{timeZone:"Europe/Moscow"})}</small></article>)}</div>{!nightLocked&&tab!=='archive'&&selected?.result!=='returned'&&!operatorReturnScheduled(selected||{})&&!(tab==='confirm'&&dateConfirmedToday(selected||{},data.day))&&<><textarea rows={5} maxLength={3000} value={comment} onChange={e=>setComment(e.target.value)}/><button className="primary" disabled={busy||!comment.trim()||!!archive||nightLocked||["returned","delivered"].includes(selected?.result)} onClick={async()=>{if(await save({operation:'comment',id:selected.order_id,version:selected.version,text:comment}))setSelected(null);}}>Добавить комментарий</button></>}</DialogContent></Dialog>
  <Dialog open={settings} onOpenChange={setSettings}><DialogContent className="form-dialog cdek-routing-dialog"><DialogHeader><DialogTitle>Настройки и правила проекта «Выкуп»</DialogTitle></DialogHeader><SettingsRulesTabs section="redemption"><div className="stack"><h3>Статусы СДЭК для первого попадания в таблицу</h3><div className="redemption-statuses">{cdekStatuses.map(s=><label key={s.code}><input type="checkbox" disabled={nightLocked} checked={config.statuses.includes(s.code)} onChange={e=>setConfig({...config,statuses:e.target.checked?[...config.statuses,s.code]:config.statuses.filter((v:string)=>v!==s.code)})}/>{s.label}</label>)}</div><label className="field">Проект Скорозвона<select disabled={nightLocked} value={config.projectId} onChange={e=>setConfig({...config,projectId:e.target.value})}><option value="">Не выбран</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title} · {p.id}</option>)}{config.projectId&&!projects.some(p=>p.id===config.projectId)&&<option value={config.projectId}>{config.projectId}</option>}</select></label><button className="secondary" onClick={async()=>{try{const r=await fetch('/api/redemption?actorId='+employee.id+'&projects=1'),v=await r.json() as any;if(!r.ok)throw Error(v.error);setProjects(v.projects);}catch(e){toast.error(String(e));}}}>Загрузить список проектов СК</button><label><input type="checkbox" disabled={nightLocked} checked={config.automatic} onChange={e=>setConfig({...config,automatic:e.target.checked})}/> Ежедневно отправлять в СК в 20:00</label><small>Перед загрузкой очищается выбранный отдельный проект. Тестовые заказы не отправляются. Архив сохраняется в 20:00 МСК. Редактирование доступно с 08:00 до 20:00 МСК.</small><button className="primary" disabled={busy||nightLocked} onClick={async()=>{if(await save({operation:'settings',...config}))setSettings(false);}}>Сохранить настройки</button></div></SettingsRulesTabs></DialogContent></Dialog>
  <Dialog open={!!detail} onOpenChange={v=>!v&&setDetail(null)}><DialogContent className="redemption-history-dialog"><DialogHeader><DialogTitle>История заказа {detail?.rows?.[0]?.order_id}</DialogTitle></DialogHeader>
   <div className="redemption-history-body" tabIndex={0} role="region" aria-label="Записи истории заказа">
    <section><h3>Изменения</h3>
     {detail?.history?.map((h:any,i:number)=><article className="notice" key={i}><b>{new Date(h.at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} · {h.changedBy||h.author||h.storageAuthor||'—'}</b><p>{redemptionTransferText(h)||<>{actions[h.action as keyof typeof actions]||''} · {h.result==='date'?dateLabel(h.resultDate):results[h.result as keyof typeof results]||'Без результата'}</>}</p>{!redemptionTransferText(h)&&h.changeKind==='operator_nd'&&<p>Оператор отметил недозвон. Таймер и результат выкупа сохранены.</p>}{h.changeKind==='missed_attempt'&&<p>Недозвон · {h.lastAttempt?.author}. Назначенная дата сохранена.</p>}{h.changeKind==='verify_return'&&<p>Возвратная накладная проверена: {h.returnVerifiedBy}</p>}{h.changeKind==='verify_date'&&<p>Дата проверена: {h.dateVerifiedBy}</p>}{h.returnWaybill&&<p>Возвратная накладная: {h.returnWaybill}</p>}{!redemptionTransferText(h)&&h.changeKind==='return_operator'&&<p>Возврат оператору: {h.operatorReturn?.reason} · {h.operatorReturn?.comment}</p>}{!redemptionTransferText(h)&&h.changeKind==='operator_return_timeout'&&<p>Срок обработки заказа оператором истёк.</p>}{h.changeKind==='confirm_date'&&<p>Дата подтверждена: {dateLabel(h.resultDate)}</p>}{h.changeKind==='comment'&&h.comments?.slice(-1).map((c:any)=><p key={c.id}>{c.text} · {c.author}</p>)}</article>)}
    </section>
    <details><summary>Архивы по дням</summary>
     {detail?.matches?.map((r:any)=><article className="notice" key={r.day}><b>{dateLabel(r.day)} · {r.result==='date'?dateLabel(r.resultDate):results[r.result as keyof typeof results]||'Без результата'}</b><p>{r.author||'—'}</p>{r.returnWaybill&&<p>Возвратная накладная: {r.returnWaybill}</p>}{r.comments.filter((c:any)=>dayOf(new Date(c.at))===r.day).map((c:any)=><p key={c.id}>{c.text} · {c.author}</p>)}</article>)}
    </details>
    {['admin','redemption'].includes(employee.role)&&<section><h3>Звонки на подменный номер</h3>{detail?.courier&&<p className="notice">Обратные звонки закреплены за курьером +{detail.courier.phone}. Подтвердил: {detail.courier.actor_name}.</p>}{!detail?.calls?.length&&<p className="muted">Записей пока нет. Новые разговоры появятся после завершения звонка.</p>}{detail?.calls?.map((c:any)=><article className="notice" key={c.id}><b>{new Date(c.claimed_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})}</b><p>{c.direction==='to_client'?'Входящий к клиенту':'Обратный звонок клиента'} · {c.caller_number} → {c.destination} · через +{c.number}</p><p>{({completed:'Соединение состоялось',dialing:'Вызов',busy:'Занято',no_answer:'Нет ответа',cancelled:'Отменён',failed:'Ошибка'} as Record<string,string>)[c.status]||c.status}</p>{!!c.recording&&<audio controls preload="none" src={'/api/call-history/recording?masked=1&id='+c.id}/>} {tab!=='archive'&&!!c.recording&&!c.released_at&&c.direction==='to_client'&&<label><input type="checkbox" checked={detail.courier?.call_id===c.id} disabled={busy||nightLocked||detail.courier?.call_id===c.id} onChange={async()=>{if(await save({operation:'courier',callId:c.id}))await history(detail.rows[0].order_id);}}/> Подтверждаю, что это курьер. Перезванивать этому курьеру</label>}</article>)}</section>}
   </div>
  </DialogContent></Dialog>
 </div>;
}

export function RedemptionReturnCount(){
 const [count,setCount]=useState<number|null>(null);
 useEffect(()=>{
  let active=true,pending=false;
  async function refresh(){if(pending||document.hidden)return;pending=true;try{const r=await fetch('/api/redemption?count=operator');if(!r.ok)return;const v=await r.json() as {count:number};if(active)setCount(v.count);}catch{}finally{pending=false;}}
  void refresh();const timer=setInterval(refresh,15000);window.addEventListener('focus',refresh);
  return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',refresh);};
 },[]);
 return <span className="nav-count">{count??'—'}</span>;
}
