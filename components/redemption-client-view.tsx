'use client';
import {useEffect,useState} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle,DialogTrigger} from './ui/dialog';

type Profile={name:string;city:string;address:string;owner:string|null;phone?:string;biography?:string};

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
  <DialogContent className="form-dialog"><DialogHeader><DialogTitle>{profile?.name||name}</DialogTitle><DialogDescription>Карточка клиента · Только просмотр</DialogDescription></DialogHeader>
   {error?<p role="alert">{error}</p>:!profile?<p role="status">Загрузка карточки…</p>:<dl className="redemption-order-meta">
    <div><dt>Владелец</dt><dd>{profile.owner||'Не назначен'}</dd></div>
    {profile.phone!==undefined&&<div><dt>Телефон</dt><dd>{profile.phone||'Не указан'}</dd></div>}
    <div><dt>Город</dt><dd>{profile.city||'Не указан'}</dd></div>
    <div><dt>Адрес клиента</dt><dd>{profile.address||'Не указан'}</dd></div>
    {profile.biography&&<div className="col-span-full"><dt>О клиенте</dt><dd>{profile.biography}</dd></div>}
   </dl>}
  </DialogContent>
 </Dialog>;
}
