'use client';
import {Phone} from 'lucide-react';
import {Switch} from './ui/switch';
import './employee-cmcalls.css';

export function EmployeeCMCalls({enabled,onChange,baseAccess,busy}:{enabled:boolean;onChange:(value:boolean)=>void;baseAccess:string;busy:boolean}) {
 return <section className="employee-cmcalls" aria-labelledby="employee-cmcalls-title">
  <div className="employee-cmcalls-heading"><span className="employee-cmcalls-icon"><Phone size={21} aria-hidden="true"/></span><div><h3 id="employee-cmcalls-title">CMCalls</h3><p>Собственная телефония</p></div></div>
  <label className="employee-access-toggle"><span>Разрешить доступ к CMCalls</span><Switch checked={enabled} disabled={busy} onCheckedChange={onChange} aria-label="Разрешить доступ к CMCalls"/></label>
  <div className="employee-cmcalls-status" role="status"><span className={enabled?'pending':''}/>{enabled?'Доступ разрешён':'Доступ выключен'}</div>
  <p className="muted">{baseAccess==='M'?'Проекты мужской базы · М':baseAccess==='J'?'Проекты женской базы · Ж':'Выберите базу клиентов выше.'}</p>
  <small className="muted">Используется учётная запись сотрудника в CRM. Сохраните сотрудника, чтобы применить выбор. Оператор подключает гарнитуру в своей CRM. Для звонков клиентам нужен настроенный транк CMCalls.</small>
 </section>;
}
