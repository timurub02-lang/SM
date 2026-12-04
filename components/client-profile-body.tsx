'use client';
import type {ReactNode} from 'react';
import {initials,stamp,clientSheetLabel,clientSheet} from '@/lib/crm';
import {Tabs,TabsList,TabsTrigger} from './ui/tabs';

type Identity={sheet?:string;blacklistReason?:string;id:string;name:string;source:string;assignedUntil:string;assigned:boolean;permanent:boolean;phone?:string};
export function ClientProfileBody({client,tab,onTabChange,children}:{client:Identity;tab:string;onTabChange:(tab:string)=>void;children:ReactNode}){
 return <>
  <div className="detail-hero"><span className="avatar">{initials(client.name)}</span><div>{client.phone&&<b>{client.phone}</b>}<p>{client.source} · {client.id}</p>{clientSheet(client)==='ЧС'&&<p>{clientSheetLabel(client)}</p>}</div>
   <span className="badge mint">{client.assigned?(client.permanent?'Без срока открепления':`Закрепление: ${stamp(client.assignedUntil)}`):'Общая база'}</span>
  </div>
  <Tabs value={tab} onValueChange={onTabChange}><TabsList className="tabs-line" aria-label="Разделы карточки клиента">
   <TabsTrigger value="about">О клиенте</TabsTrigger><TabsTrigger value="orders">Заказы</TabsTrigger>
   <TabsTrigger value="calls">История звонков</TabsTrigger><TabsTrigger value="reminders">Напоминания</TabsTrigger>
  </TabsList></Tabs>
  {children}
 </>;
}
