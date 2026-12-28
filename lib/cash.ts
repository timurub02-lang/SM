import {z} from 'zod';
export const cashSpendPurposes:readonly string[]=[
 'Зарплата',
 'Авансы',
 'Дополнительные выходы и работа в праздники',
 'Отпускные',
 'Аренда',
 'Уборка, оплата уборщицы',
 'Кофе',
 'Вода',
 'Мобильная связь',
 'Комиссии за переводы',
];
export const hasCash=(role:string)=>['admin','department_head','chief_logistic','purchasing'].includes(role);
// Evaluate inside the deletion transaction, after any concurrent cash operation.
export const clearCashGuard="COALESCE((SELECT balance FROM cash_balances WHERE employee=?),0)=0 AND NOT EXISTS(SELECT 1 FROM cash_operations WHERE (sender=? OR recipient=?) AND kind='transfer' AND accepted_at IS NULL)";
export const cashAuthorSchema='CREATE TABLE IF NOT EXISTS cash_authors(operation TEXT NOT NULL,accepted INTEGER NOT NULL,author TEXT NOT NULL,PRIMARY KEY(operation,accepted))';
export const cashSchema=[
 `CREATE TABLE IF NOT EXISTS cash_operations(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('add','spend','transfer','receipt')),sender TEXT,recipient TEXT,amount INTEGER NOT NULL CHECK(amount>0),purpose TEXT NOT NULL,date TEXT NOT NULL,created_at TEXT NOT NULL,accepted_at TEXT,actor TEXT NOT NULL,sender_name TEXT NOT NULL,recipient_name TEXT NOT NULL,order_id TEXT UNIQUE)`,
 `CREATE VIEW IF NOT EXISTS cash_balances AS SELECT employee,SUM(amount) AS balance FROM (SELECT sender AS employee,-amount AS amount FROM cash_operations WHERE sender IS NOT NULL UNION ALL SELECT recipient AS employee,amount FROM cash_operations WHERE recipient IS NOT NULL AND accepted_at IS NOT NULL) GROUP BY employee`,
 `CREATE TABLE IF NOT EXISTS courier_rewards(
   order_id TEXT PRIMARY KEY, courier_id TEXT NOT NULL, courier_name TEXT NOT NULL,
   fee INTEGER CHECK(fee>0), paid_at TEXT NOT NULL, order_amount INTEGER NOT NULL,
   method TEXT NOT NULL CHECK(method IN ('card','cash'))
 )`,
 `DROP TRIGGER IF EXISTS cash_no_overdraft`,
 cashAuthorSchema,
];
export const cashInput=z.object({id:z.string().uuid(),kind:z.enum(['add','spend','transfer']),amount:z.number().finite().positive().max(100000000).refine(v=>Math.abs(v*100-Math.round(v*100))<0.000001,'Сумма должна быть с точностью до копеек').transform(v=>Math.round(v*100)),purpose:z.string({error:'Укажите причину операции'}).trim().min(1,'Укажите причину операции').max(500),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Неверная дата'),recipient:z.string().max(100).optional()});
