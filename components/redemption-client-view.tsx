'use client';
import {useEffect,useState} from 'react';
import {ClientProfileBody} from './client-profile-body';
import {CallHistory} from './call-history';
import {CrmHistory} from './crm-history';
import {History as HistoryIcon} from 'lucide-react';
import {addressLabels,type AddressParts} from '@/lib/address';
import {stamp,clientSheetLabel} from '@/lib/crm';
import type {ClientReminder} from '@/lib/client-reminders';
import {ClientOrderHistory} from './client-order-history';
import {ClientOrderRow} from './client-order-summary';
import type {ClientOrderHistoryEntry,ClientOrderSummary} from '@/lib/client-order-history';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle,DialogTrigger} from './ui/dialog';

type Profile={blacklistReason?:string;source:string;assignedUntil:string;assigned:boolean;permanent:boolean;manager?:string;sheet:string;addressParts?:AddressParts;linkedPhones?:string[];reminders:ClientReminder[];id:string;version:number;orders:ClientOrderSummary[];legacyOrderHistory:ClientOrderHistoryEntry[];name:string;city:string;address:string;owner:string|null;phone?:string;biography?:string};

export function RedemptionClientView({orderId,name}:{orderId:string;name:string}){
 const [open,setOpen]=useState(false);
 const [profile,setProfile]=useState<Profile|null>(null);
 const [tab,setTab]=useState('about');
 const [error,setError]=useState('');
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  async function load(){
   try{
    const res=await fetch('/api/redemption?'+new URLSearchParams({clientForOrder:orderId}),{signal:controller.signal,cache:'no-store'});
    const body=await res.json() as Profile & {error?:string};
    if(!res.ok)throw Error(body.error||'Не удалось открыть карточку клиента');
    if(!controller.signal.aborted)setProfile(body);
   }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Ошибка загрузки');}
  }
  void load();
  return ()=>controller.abort();
 },[open,orderId]);
 return <Dialog open={open} onOpenChange={value=>{setProfile(null);setError('');setTab('about');setOpen(value);}}>
  <DialogTrigger asChild><button type="button" className="link redemption-client-name">{name}</button></DialogTrigger>
  <DialogContent className="client-detail-dialog client-profile-dialog"><DialogHeader>
   <DialogTitle>{profile?.name||name} {profile&&<Dialog><DialogTrigger asChild><button type="button" className="secondary inline-flex align-middle" aria-label="История взаимодействий клиента"><HistoryIcon size={20}/></button></DialogTrigger>
    <DialogContent className="client-detail-dialog"><DialogHeader><DialogTitle>История взаимодействий</DialogTitle><DialogDescription>{profile.name}</DialogDescription></DialogHeader><div className="sheet-body"><CrmHistory clientId={profile.id} revision={String(profile.version)}/></div></DialogContent>
   </Dialog>}</DialogTitle>
   <DialogDescription>{profile&&<span className="block font-medium text-foreground">Владелец: {profile.owner||'не назначен'}</span>}Карточка клиента · Только просмотр</DialogDescription>
   </DialogHeader>
   <div className="sheet-body">{error?<p role="alert">{error}</p>:!profile?<p role="status">Загрузка карточки…</p>:<div className="stack">
    <ClientProfileBody client={profile} tab={tab} onTabChange={setTab}>
     {tab==='about'&&<section className="stack">
      {profile.linkedPhones&&<div><h3>Дополнительные номера</h3><p>{profile.linkedPhones.join(' · ')||'Дополнительные номера не указаны'}</p></div>}
      <dl className="redemption-order-meta">
       <div><dt>ФИО клиента</dt><dd>{profile.name}</dd></div>
       {profile.phone!==undefined&&<div><dt>Телефон</dt><dd>{profile.phone||'Не указан'}</dd></div>}
       <div><dt>Ответственный менеджер</dt><dd>{profile.manager||profile.owner||'Не назначен'}</dd></div>
       <div><dt>Лист базы</dt><dd>{clientSheetLabel(profile)||'—'}</dd></div>
       <div className="col-span-full"><dt>Адрес клиента</dt><dd>{profile.address||'Не указан'}</dd></div>
       {Object.entries(addressLabels).map(([key,label])=>{const value=profile.addressParts?.[key as keyof AddressParts]||(key==='city'?profile.city:'');return value&&<div key={key}><dt>{label}</dt><dd>{value}</dd></div>;})}
       {profile.biography&&<div className="col-span-full"><dt>Биография</dt><dd>{profile.biography}</dd></div>}
      </dl>
     </section>}
     {tab==='orders'&&<section className="stack"><h3>Заказы клиента</h3>
      {profile.orders.map(order=><ClientOrderRow key={order.id} order={order}/>)}
      <ClientOrderHistory client={profile} orders={[]}/>
      {!profile.orders.length&&!profile.legacyOrderHistory.length&&<p className="muted">История заказов пуста.</p>}
     </section>}
     {tab==='calls'&&<CallHistory clientId={profile.id} readOnly/>}
     {tab==='reminders'&&<section className="stack"><h3>Мои напоминания</h3>{profile.reminders.length?profile.reminders.map(r=><article className="notice" key={r.id}><strong>{stamp(r.due)}</strong><p>{r.text}</p></article>):<p className="muted">Нет напоминаний.</p>}</section>}
    </ClientProfileBody>
   </div>}</div>
  </DialogContent>
 </Dialog>;
}
