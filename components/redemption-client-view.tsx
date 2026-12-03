'use client';
import {useEffect,useState} from 'react';
import {Tabs,TabsList,TabsTrigger,TabsContent} from './ui/tabs';
import {ClientOrderHistory} from './client-order-history';
import {ClientOrderRow} from './client-order-summary';
import type {ClientOrderHistoryEntry,ClientOrderSummary} from '@/lib/client-order-history';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle,DialogTrigger} from './ui/dialog';

type Profile={id:string;version:number;orders:ClientOrderSummary[];legacyOrderHistory:ClientOrderHistoryEntry[];name:string;city:string;address:string;owner:string|null;phone?:string;biography?:string};

export function RedemptionClientView({orderId,name}:{orderId:string;name:string}){
 const [open,setOpen]=useState(false);
 const [profile,setProfile]=useState<Profile|null>(null);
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
 return <Dialog open={open} onOpenChange={value=>{setProfile(null);setError('');setOpen(value);}}>
  <DialogTrigger asChild><button type="button" className="link redemption-client-name">{name}</button></DialogTrigger>
  <DialogContent className="client-detail-dialog client-profile-dialog"><DialogHeader><DialogTitle>{profile?.name||name}</DialogTitle><DialogDescription>Карточка клиента · Только просмотр</DialogDescription></DialogHeader>
   <div className="sheet-body">{error?<p role="alert">{error}</p>:!profile?<p role="status">Загрузка карточки…</p>:<Tabs defaultValue="orders">
    <TabsList className="tabs-line" aria-label="Разделы карточки клиента"><TabsTrigger value="about">О клиенте</TabsTrigger><TabsTrigger value="orders">Заказы</TabsTrigger></TabsList>
    <TabsContent value="orders" className="stack"><h3>Заказы клиента</h3>
     {profile.orders.map(order=><ClientOrderRow key={order.id} order={order}/>)}
     <ClientOrderHistory client={profile} orders={[]}/>
     {!profile.orders.length&&!profile.legacyOrderHistory.length&&<p className="muted">История заказов пуста.</p>}
    </TabsContent>
    <TabsContent value="about"><dl className="redemption-order-meta">
    <div><dt>Владелец</dt><dd>{profile.owner||'Не назначен'}</dd></div>
    {profile.phone!==undefined&&<div><dt>Телефон</dt><dd>{profile.phone||'Не указан'}</dd></div>}
    <div><dt>Город</dt><dd>{profile.city||'Не указан'}</dd></div>
    <div><dt>Адрес клиента</dt><dd>{profile.address||'Не указан'}</dd></div>
    {profile.biography&&<div className="col-span-full"><dt>О клиенте</dt><dd>{profile.biography}</dd></div>}
   </dl></TabsContent></Tabs>}</div>
  </DialogContent>
 </Dialog>;
}
