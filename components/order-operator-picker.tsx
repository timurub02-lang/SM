'use client';
import {useState} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from './ui/dialog';
import {OperatorSelect} from './operator-select';
import type {Order,Employee} from '@/lib/crm';

export function OrderOperatorPicker({order,staff,label,disabled,onSave}:{order:Order;staff:Employee[];label:string;disabled:boolean;onSave:(data:any)=>Promise<boolean>}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState('');
 const operators=staff.filter(e=>e.role==='operator'&&!e.dismissedAt&&e.id!==order.manager).map(e=>({
  id:e.id,name:e.name,department:e.department,login:[e.alias?.trim()||e.name,e.login].filter(Boolean).join(' · ')
 }));
 return <><button className="link" type="button" disabled={disabled} aria-label={'Сменить оператора: '+label} onClick={()=>{setSelected('');setOpen(true);}}>{label}</button>
  <Dialog open={open} onOpenChange={setOpen}><DialogContent className="form-dialog"><DialogHeader>
   <DialogTitle>Сменить оператора заказа</DialogTitle>
   <DialogDescription>{order.id} · Сейчас заказ у оператора {label}. Клиент и заказ в статистике перейдут выбранному оператору. Премия оператора и руководителя будет пересчитана. Для зафиксированной ведомости CRM проведёт удержание и доплату в открытом периоде.</DialogDescription>
  </DialogHeader><OperatorSelect label="Новый оператор" operators={operators} value={selected} onChange={setSelected} groupByDepartment disabled={disabled}/>
  <button type="button" className="primary" disabled={disabled||!selected} onClick={async()=>{if(await onSave({action:'changeOrderOperator',id:order.id,version:order.version,operatorId:selected}))setOpen(false);}}>Сохранить</button>
  </DialogContent></Dialog></>;
}
