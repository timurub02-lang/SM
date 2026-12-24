"use client";
import {groupCourierHistory,validReward,type CourierReward} from '@/lib/courier-rewards';
import {Fragment,useEffect,useId,useRef,useState} from 'react';
import {cashSpendPurposes} from '@/lib/cash';
import {money,stamp} from '@/lib/crm';
import {ChevronRight} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle,DialogTrigger} from '@/components/ui/dialog';
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from '@/components/ui/table';
export type Operation={order_id?:string|null;id:string;kind:string;sender:string|null;recipient:string|null;amount:number;purpose:string;date:string;created_at:string;accepted_at:string|null;sender_name:string;recipient_name:string};
type CashData={rewards?:CourierReward[];cashDisabled?:boolean;balance:number;operations:Operation[];recipients:{id:string;name:string;login:string}[]};
export function Cash({actorId,historyMode='full'}:{actorId:string;historyMode?:'latest'|'compact'|'full'}){
 const compactHistory=historyMode==='compact';
 const latestOnly=historyMode==='latest';
 const [payout,setPayout]=useState<CourierReward|null>(null);
 const [legacyFee,setLegacyFee]=useState('');
 const payoutFee=payout?.fee??Math.round(Number(legacyFee)*100);
 const [historyOpen,setHistoryOpen]=useState(false);const historyId=useId();
 const [data,setData]=useState<CashData|null>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const [kind,setKind]=useState('');const [amount,setAmount]=useState('');const [purpose,setPurpose]=useState('');const [customPurpose,setCustomPurpose]=useState('');const [recipient,setRecipient]=useState('');
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});const [date,setDate]=useState(today);
 const [success,setSuccess]=useState('');
 const pending=data?.operations.filter(o=>o.kind==='transfer'&&!o.accepted_at&&o.recipient===actorId)||[];
 const outgoing=data?.operations.filter(o=>o.kind==='transfer'&&!o.accepted_at&&o.sender===actorId)||[];
 const labels:Record<string,string>={add:'Пополнить кассу',spend:'Списать деньги',transfer:'Перевести сотруднику'};
 function choose(value:string){setKind(value);setAmount('');setPurpose('');setCustomPurpose('');setRecipient('');setDate(today);setError('');setSuccess('');}
 const operationPurpose=(kind==='transfer'?'Перевод другому сотруднику':kind==='spend'&&purpose==='custom'?customPurpose:purpose).trim();
 const retry=useRef<{key:string;id:string}|null>(null);
 async function request(body?:unknown){const r=await fetch('/api/cash?actorId='+encodeURIComponent(actorId),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});const value=await r.json() as CashData&{error?:string};if(!r.ok)throw Error(value.error||'Не удалось загрузить кассу');return value;}
 useEffect(()=>{
  if(busy||payout)return;
  let active=true;
  const refresh=()=>{request().then(value=>{if(active)setData(value);}).catch(e=>{if(active)setError(e.message);});};
  refresh();
  window.addEventListener('courier-fee-refresh',refresh);
  return ()=>{active=false;window.removeEventListener('courier-fee-refresh',refresh);};
 },[actorId,busy,payout]);
 async function submit(id?:string){if(busy)return;if(!id&&!operationPurpose){setError(kind==='add'?'Укажите причину поступления денег':'Выберите назначение платежа или напишите причину расхода');return;}setBusy(true);setError('');setSuccess('');try{
  if(id){setData(await request({action:'accept',id}));setSuccess('Получение подтверждено. Деньги добавлены в вашу кассу.');}
  else {const operation={kind,amount:Number(amount),date,purpose:operationPurpose,...(kind==='transfer'?{recipient}:{})};const key=JSON.stringify(operation);if(retry.current?.key!==key)retry.current={key,id:crypto.randomUUID()};setData(await request({action:'create',operation:{...operation,id:retry.current.id}}));retry.current=null;setAmount('');setPurpose('');setCustomPurpose('');setSuccess(kind==='transfer'?'Перевод создан. Деньги списаны из вашей кассы и ожидают подтверждения получателя.':kind==='spend'?'Деньги списаны. Операция сохранена в истории.':'Касса пополнена. Операция сохранена в истории.');setKind('');}
 window.dispatchEvent(new Event('cash-refresh'));}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить');}finally{setBusy(false);}}
 async function payCourier(){
  if(!payout||busy||!validReward(payoutFee/100))return;
  setBusy(true);setError('');setSuccess('');
  try{
   setData(await request({action:'payCourier',orderId:payout.order_id,courierId:payout.courier_id,paidAt:payout.paid_at,fee:payoutFee,confirmed:true}));
   setSuccess('Выплачено курьеру '+money(payoutFee/100)+' · '+payout.order_id);
   window.dispatchEvent(new Event('cash-refresh'));window.dispatchEvent(new Event('crm-refresh'));
  }catch(e){setError(e instanceof Error?e.message:'Проверьте кассу перед повторной попыткой');}
  finally{setBusy(false);setPayout(null);}
 }
 if(data?.cashDisabled)return <section className="card"><h2>Моя касса</h2><strong>Х</strong><p className="muted">Касса отключена</p></section>;
 const operations=data?.operations??[];
 const visibleOperations=latestOnly?operations.slice(0,1):compactHistory&&!historyOpen?operations.slice(0,3):operations;
 const balance=data?money(data.balance/100):'Загрузка…';
 const balanceLabel=<><span>Остаток в кассе</span><strong>{balance}</strong></>;
 return <section className="stack table-panel cash-panel personal-cash-panel"><div className="cash-overview"><div><h2>Моя касса</h2><p className="muted">Ваши деньги и переводы сотрудникам</p></div>
 <div className="cash-summary">
  {latestOnly?<Dialog>
   <DialogTrigger className="cash-balance cash-history-trigger" disabled={!data}>
    {balanceLabel}<small>Все операции <ChevronRight size={14} aria-hidden="true"/></small>
   </DialogTrigger>
   <DialogContent className="client-detail-dialog employee-cash-dialog personal-cash-history-dialog">
    <DialogHeader>
     <DialogTitle>Моя касса · История операций</DialogTitle>
     <DialogDescription>Остаток в кассе {balance} · Всего операций {operations.length}</DialogDescription>
    </DialogHeader>
    <div className="sheet-body" tabIndex={0} role="region" aria-label="Все операции кассы">
     <CashHistory operations={operations} actorId={actorId}/>
    </div>
   </DialogContent>
  </Dialog>:<div className="cash-balance">{balanceLabel}<small>После списания или перевода остаток может стать отрицательным.</small></div>}
  <div><span>Вам передают</span><strong>{money(pending.reduce((n,o)=>n+o.amount,0)/100)}</strong><small>Добавится в кассу после получения денег.</small></div><div><span>Вы передали</span><strong>{money(outgoing.reduce((n,o)=>n+o.amount,0)/100)}</strong><small>Уже списано. Получатели ещё не подтвердили.</small></div></div>
 <button className="secondary" disabled={busy} onClick={()=>{setError('');request().then(setData).catch(e=>setError(e.message));}}>Обновить</button></div>
 {error&&<p role="alert" className="notice amber">{error}</p>}{success&&<p role="status" className="notice">{success}</p>}
 {pending.length>0&&<section className="cash-pending stack"><h3>Подтвердите деньги, которые вам привезли</h3><p>Нажимайте «Деньги получены» только после фактического получения.</p>{pending.map(o=><div className="cash-pending-row" key={o.id}><div><b>{money(o.amount/100)}</b><p>От: {o.sender_name}</p><small>{o.date.split('-').reverse().join('.')} · Ожидает получения</small></div><button className="primary" disabled={busy} onClick={()=>void submit(o.id)}>Деньги получены · {money(o.amount/100)}</button></div>)}</section>}
 <div className="cash-actions cash-actions-compact" aria-label="Операции с кассой">{[['add','+','Пополнить','Внести деньги или начальный остаток'],['spend','−','Списать','Выбрать расход или указать свой'],['transfer','→','Перевести','Передать деньги другому сотруднику']].map(([value,icon,title,description])=><button type="button" key={value} className="cash-action" title={description} aria-pressed={kind===value} aria-expanded={kind===value} aria-controls="cash-operation-form" disabled={busy||!data} onClick={()=>choose(value)}><span className="cash-action-icon" aria-hidden="true">{icon}</span><b>{title}</b></button>)}</div>
 {kind&&<form id="cash-operation-form" className="stack cash-form" onSubmit={e=>{e.preventDefault();void submit();}}>
  <h3>{labels[kind]}</h3>
  <p className="muted">{kind==='add'?'Укажите сумму и причину поступления денег.':kind==='spend'?'Укажите сумму и выберите назначение платежа. Для «Другого» напишите причину в поле под списком.':'Выберите, кому передаёте деньги. Сумма спишется у вас сразу, а у получателя появится после его подтверждения.'}</p>
  {kind==='transfer'&&<label className="field">Кому передаёте деньги<select required value={recipient} disabled={busy} onChange={e=>setRecipient(e.target.value)}><option value="">Выберите сотрудника</option>{data?.recipients.map(e=><option value={e.id} key={e.id}>{e.name} · {e.login}</option>)}</select></label>}
  <div className="form-grid">
   <label className="field">Сумма, ₽<input type="number" step="0.01" min="0.01" max={100000000} required autoFocus value={amount} placeholder="0,00" disabled={busy} onChange={e=>setAmount(e.target.value)}/></label>
   <label className="field">{kind==='spend'?'Дата списания':kind==='transfer'?'Дата передачи':'Дата пополнения'}<input type="date" max={today} required value={date} disabled={busy} onChange={e=>setDate(e.target.value)}/></label>
  </div>
  {kind==='spend'&&<div className="cash-purpose-group">
   <label className="field">Назначение платежа *<select required value={purpose} disabled={busy} onChange={e=>setPurpose(e.target.value)}><option value="" disabled>Выберите назначение платежа</option>{cashSpendPurposes.map(p=><option key={p}>{p}</option>)}<option value="custom">Другое — указать вручную</option></select></label>
   {purpose==='custom'&&<div className="cash-custom-purpose">
    <label className="field">На что потрачены деньги? *<textarea autoFocus required rows={3} maxLength={500} value={customPurpose} disabled={busy} onChange={e=>setCustomPurpose(e.target.value)} aria-describedby="cash-custom-purpose-hint" placeholder="Например, ремонт принтера"/></label>
    <small id="cash-custom-purpose-hint">Обязательное поле. Эта причина будет указана в истории расходов.</small>
   </div>}
  </div>}
  {kind==='add'&&<div className="cash-purpose-group"><label className="field">Причина поступления денег *<textarea required rows={2} maxLength={500} value={purpose} disabled={busy} onChange={e=>setPurpose(e.target.value)} aria-describedby="cash-add-purpose-hint" placeholder="Например, внесение начального остатка"/></label><small id="cash-add-purpose-hint">Обязательное поле. Укажите, откуда и за что поступили деньги.</small></div>}
  {kind!=='add'&&<small>Остаток: {money((data?.balance||0)/100)}</small>}
  <div className="action-buttons"><button className="primary" disabled={busy||!data||!operationPurpose}>{busy?'Сохранение…':kind==='add'?'Внести деньги в кассу':kind==='spend'?'Списать деньги':'Создать перевод'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>setKind('')}>Отмена</button></div>
 </form>}
 <div className="cash-history-heading">
  <h3>{latestOnly?'Последняя операция':'История операций'}</h3>
  {compactHistory&&operations.length>3&&<button type="button" className="secondary" aria-expanded={historyOpen} aria-controls={historyId} onClick={()=>setHistoryOpen(!historyOpen)}>{historyOpen?'Свернуть':'Показать все операции'}</button>}
 </div>
 <div id={historyId} role="region" aria-label="История операций кассы" tabIndex={compactHistory&&historyOpen?0:undefined} className={compactHistory&&historyOpen?"cash-history-scroll":undefined}>
  {data&&<CashHistory operations={visibleOperations} actorId={actorId} rewards={data.rewards} busy={busy} onPay={r=>{setLegacyFee('');setPayout(r);}}/>}
  <Dialog open={!!payout} onOpenChange={open=>{if(!open&&!busy)setPayout(null);}}>
   {payout&&<DialogContent>
    <DialogHeader><DialogTitle>Деньги переданы курьеру?</DialogTitle>
     <DialogDescription>Заказ {payout.order_id} · {payout.courier_name}</DialogDescription>
    </DialogHeader>
    {payout.fee===null&&<label>Вознаграждение курьера, ₽<input type="number" min="0.01" step="0.01" placeholder="Введите сумму" value={legacyFee} onChange={e=>setLegacyFee(e.target.value)}/></label>}
    <p>Подтвердите списание из кассы только после выдачи денег.</p>
    <div className="action-buttons">
     <button className="secondary" disabled={busy} onClick={()=>setPayout(null)}>Отмена</button>
     <button className="primary" disabled={busy||!validReward(payout.fee===null?Number(legacyFee):payoutFee/100)} onClick={()=>void payCourier()}>Деньги переданы · Списать {payoutFee>0?money(payoutFee/100):''}</button>
    </div>
   </DialogContent>}
  </Dialog>
 </div>
 </section>;
}

function CashHistory({operations,actorId,rewards=[],busy,onPay}:{operations:Operation[];actorId:string;rewards?:CourierReward[];busy?:boolean;onPay?:(r:CourierReward)=>void}){
 if(!operations.length&&!rewards.length)return <p className="muted">Операций пока нет. Начальный баланс — 0 ₽.</p>;
 return <Table>
  <TableHeader><TableRow>
   <TableHead>Дата операции</TableHead><TableHead>Назначение</TableHead><TableHead>Отправитель / получатель</TableHead><TableHead>Сумма</TableHead><TableHead>Получение</TableHead>
  </TableRow></TableHeader>
  <TableBody>{groupCourierHistory(operations,rewards).map(({operation:o,reward:r,receipt,expense,pending:due})=>{
   if(r){
    const card=r.method==='card',fee=expense?.amount??r.fee;
    return <Fragment key={'reward:'+r.order_id}>
     <TableRow className={due?'reward-pending':undefined}>
      <TableCell>{stamp(receipt?.created_at??r.paid_at,'Europe/Moscow')} МСК</TableCell>
      <TableCell>Оплата заказа {r.order_id} · Курьер Москва</TableCell>
      <TableCell>{card?'Оплата на фирму · картой':receipt?'Пополнение':'Наличные у курьера'}</TableCell>
      <TableCell>{receipt?'+':''}{money((receipt?.amount??r.order_amount)/100)}</TableCell>
      <TableCell>{card?'Без зачисления в кассу':receipt?'Зачислено':'Ожидает приёма денег'}</TableCell>
     </TableRow>
     <TableRow className={due?'reward-pending reward-fee':'reward-paid'}>
      <TableCell>{due?'К выплате':expense?stamp(expense.created_at,'Europe/Moscow')+' МСК':'Выплачено'}</TableCell>
      <TableCell>Вознаграждение курьера · {r.order_id}</TableCell>
      <TableCell>{r.courier_name}</TableCell>
      <TableCell><strong>{expense?'−':''}{fee===null?'Укажите сумму':money(fee/100)}</strong></TableCell>
      <TableCell>{due?<button type="button" className="primary" disabled={busy} onClick={()=>onPay?.(r)}>Рассчитаться с курьером</button>:expense?'Списано '+stamp(expense.created_at,'Europe/Moscow'):'Расчёт проведён'}</TableCell>
     </TableRow>
    </Fragment>;
   }
   if(!o)return null;
   const incoming=o.recipient===actorId;
   const pending=o.kind==='transfer'&&!o.accepted_at;
   return <TableRow key={o.id} style={pending?{background:'#f1f3f5',color:'#64748b'}:undefined}>
    <TableCell>{o.date.split('-').reverse().join('.')}<small className="block muted">Записано: {stamp(o.created_at)}</small></TableCell>
    <TableCell>{o.purpose}</TableCell>
    <TableCell>{incoming?o.sender_name||'Пополнение':o.recipient_name||'Выдача из кассы'}</TableCell>
    <TableCell>{incoming?'+':'−'}{money(o.amount/100)}</TableCell>
    <TableCell>{pending?<span>В пути · ожидает получения</span>:o.accepted_at?`${o.kind==='spend'?'Списано':!incoming?'Получатель подтвердил':'Зачислено'} ${stamp(o.accepted_at)}`:'—'}</TableCell>
   </TableRow>;
  })}</TableBody>
 </Table>;
}
