import type {ActivityDb} from './activity-store.ts';
import type {Employee,LeaderPremium} from './crm.ts';
import type {PremiumAdjustment} from './premium-calculation.ts';
import {departments} from './department-directory.ts';
import {journalIdentity,journalAuthor} from './journal-author.ts';

export type FinanceArea='premium'|'cash';
type Change={label:string;before?:string;after:string};
export type FinanceEvent={
 area:FinanceArea;target:string;action:string;period?:string;department?:string;
 changes?:Change[];note?:string;
};
export type FinanceLine=FinanceEvent&{author:string;at:string;id:string};
type Person=Pick<Employee,'name'|'login'>;
export const person=(e:Person)=>[e.name,e.login!==e.name&&e.login].filter(Boolean).join(' · ');
export const team=(id:string)=> (departments[id]||id).replace(/_+$/,'');
const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:6});
export const money=(n:number|null)=>n==null?'Не задано':number.format(n)+' ₽';
export const percent=(n:number|null)=>n==null?'Не задано':number.format(n)+' %';
export function diff(label:string,before:string,after:string):Change[]{
 return before===after?[]:[{label,before,after}];
}
const labels:Record<keyof PremiumAdjustment,string>={
 salary:'Окладная часть',vacation:'Отпускные',official:'Официальная часть',debt:'Долг / аванс',
 penalty:'Штраф',extra:'Доп. премия',sz:'Способ выплаты',firstHalfBonus:'Премия за первый период'
};
export function adjustmentDiff(previous:PremiumAdjustment|null,current:PremiumAdjustment){
 return (Object.keys(labels) as (keyof PremiumAdjustment)[]).flatMap(key=>{
  const format=(row:PremiumAdjustment)=>key==='sz'?(row.sz?'СЗ':'Н'):money(row[key] as number|null);
  if(previous)return diff(labels[key],format(previous),format(current));
  return current[key]==null?[]:[{label:labels[key],after:format(current)}];
 });
}
export function rateDiff(before:LeaderPremium|undefined,after:LeaderPremium|undefined){
 const links=(terms?:LeaderPremium)=>new Map(terms?.links.map(l=>[l.operatorId||l.login,l]));
 const a=links(before),b=links(after);
 return [...new Set([...a.keys(),...b.keys()])].flatMap(id=>
  diff('Ставка РК · '+(b.get(id)||a.get(id))!.login,percent(a.get(id)?.rate??null),percent(b.get(id)?.rate??null)));
}

// Preserve the last known manual row before the first audited save. It is a snapshot,
// never a claim about which of its fields the last editor actually changed.
export async function initFinanceJournal(d:ActivityDb){
 if(await d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='finance_journal'").first())return;
 await d.batch([
  d.prepare('CREATE TABLE IF NOT EXISTS finance_journal(id INTEGER PRIMARY KEY, area TEXT NOT NULL, at TEXT NOT NULL, author TEXT NOT NULL, data TEXT NOT NULL)'),
  d.prepare('CREATE INDEX IF NOT EXISTS finance_journal_area_time ON finance_journal(area,at DESC,id DESC)'),
  d.prepare("INSERT OR IGNORE INTO finance_journal(id,area,at,author,data) VALUES(0,'start',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'','{}')"),
  d.prepare(`INSERT INTO finance_journal(area,at,author,data)
    SELECT 'premium',json_extract(s.data,'$.updatedAt'),coalesce(json_extract(a.data,'$.name'),json_extract(s.data,'$.updatedBy')),
     json_object('snapshot',1,'period',substr(s.id,15,9),'target',coalesce(json_extract(e.data,'$.name'),substr(s.id,25)),
      'login',json_extract(e.data,'$.login'),'department',json_extract(e.data,'$.department'),
      'input',json_object(${Object.keys(labels).map(k=>"'"+k+"',json_extract(s.data,'$."+k+"')").join(',')}))
    FROM settings s LEFT JOIN employees e ON e.id=substr(s.id,25)
    LEFT JOIN employees a ON a.id=json_extract(s.data,'$.updatedBy')
    WHERE changes()=1 AND s.id GLOB 'premium-draft:????-??-?:*'
    AND json_extract(s.data,'$.updatedAt') IS NOT NULL AND json_extract(s.data,'$.updatedBy') IS NOT NULL`)
 ]);
}

// The first statement of each batch is the guarded business write. A lost
// version race inserts no history. A journal failure rolls back the edit too.
export async function financeBatch(d:ActivityDb,writes:any[],actor:Pick<Employee,'id'|'name'|'login'>,events:FinanceEvent[]){
 if(!events.length)return d.batch(writes);
 await initFinanceJournal(d);
 const author=journalAuthor(person(actor)||actor.id,actor.id).actor;
 const insert=d.prepare(`INSERT INTO finance_journal(area,at,author,data)
  SELECT json_extract(value,'$.area'),?,?,value FROM json_each(?) WHERE changes()=1`)
  .bind(new Date().toISOString(),author,JSON.stringify(events));
 const [first,,...rest]=await d.batch([writes[0],insert,...writes.slice(1)]);
 return [first,...rest];
}

// The existing cash ledger is the source of movements. Capture only authorship
// alongside it, including the real administrator when acting for another user.
export function cashAuthor(d:ActivityDb,id:string,accepted=false){
 const e=journalIdentity.getStore();
 if(!e)return [];
 return [d.prepare('INSERT INTO cash_authors(operation,accepted,author) SELECT ?,?,? WHERE changes()=1')
  .bind(id,Number(accepted),journalAuthor(person(e),e.id).actor)];
}

type CashRow={id:string;kind:string;at:string;name:string|null;sender_name:string;recipient_name:string;
 amount:number;purpose:string;date:string;actor:string;accepted:number;adjustment:number};
function cashLine(r:CashRow):FinanceLine{
 const transfer=r.kind==='transfer',sender=r.sender_name,recipient=r.recipient_name;
 const action=r.accepted?'Перевод принят':transfer?'Перевод отправлен':r.adjustment?'Корректировка остатка':
  r.id.startsWith('premium:')?'Автосписание зарплаты':r.kind==='spend'?'Списание':r.kind==='receipt'?'Оплата заказа':'Пополнение';
 const target=transfer?sender+' → '+recipient:sender||recipient;
 const sign=r.kind==='spend'||(transfer&&!r.accepted)?'−':'+';
 return {id:(r.accepted?'accepted:':'operation:')+r.id,area:'cash',at:r.at,author:r.name||r.actor,
  target,action,note:r.purpose+' · '+r.date.split('-').reverse().join('.'),
  changes:[{label:transfer?(r.accepted?'Зачислено':'Отправлено'):'Сумма',after:sign+money(r.amount/100)}]};
}

export async function readFinanceJournal(d:ActivityDb,area:FinanceArea,start:string,end:string,search:string,page:number){
 await initFinanceJournal(d);
 const saved=await d.prepare('SELECT id,at,author,data FROM finance_journal WHERE area=? AND at>=? AND at<? ORDER BY at DESC,id DESC').bind(area,start,end).all();
 const lines:FinanceLine[]=saved.results.map((r:{id:number;at:string;author:string;data:string})=>{
  const data=JSON.parse(r.data);
  const event:FinanceEvent=data.snapshot?{area,target:person({name:data.target,login:data.login}),period:data.period,
   action:'Последнее сохранение до запуска журнала',department:data.department,
   changes:adjustmentDiff(null,data.input),note:'Снимок строки. Неизвестно, какие поля изменились.'}:data;
  return {...event,id:String(r.id),at:r.at,author:r.author,department:team(event.department||'')};
 });
 if(area==='cash'){
  // cash_operations already records both the creator and the recipient who
  // confirmed a transfer. Each date must be filtered independently.
  const source=(accepted:boolean)=>{
   const at=accepted?'o.accepted_at':'o.created_at',actor=accepted?'o.recipient':'o.actor';
   return `SELECT o.id,o.kind,${at} at,${actor} actor,o.amount,o.date,o.sender_name,o.recipient_name,o.purpose,
    ${accepted?1:0} accepted,coalesce(h.author,json_extract(e.data,'$.name')) name,
    EXISTS(SELECT 1 FROM settings s WHERE s.id='cash-balance-adjustment:'||o.id) adjustment
    FROM cash_operations o LEFT JOIN employees e ON e.id=${actor}
    LEFT JOIN cash_authors h ON h.operation=o.id AND h.accepted=${accepted?1:0}
    WHERE ${accepted?"o.kind='transfer' AND ":''}${at}>=? AND ${at}<?`;
  };
  const ops=await d.prepare(source(false)+' UNION ALL '+source(true)).bind(start,end,start,end).all();
  for(const row of ops.results)lines.push(cashLine(row));
  lines.sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id,undefined,{numeric:true}));
 }
 const words=search.toLowerCase().split(/\s+/).filter(Boolean);
 const result=words.length?lines.filter(row=>{
  const text=[row.author,row.target,row.action,row.department,row.note,row.period,...(row.changes||[]).map(c=>c.label)].join(' ').toLowerCase();
  return words.every(w=>text.includes(w));
 }):lines;
 const size=30;
 return {rows:result.slice(page*size,(page+1)*size),total:result.length,size};
}
