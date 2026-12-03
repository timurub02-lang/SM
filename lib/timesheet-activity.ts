import type {ActivityDb} from './activity-store.ts';
import {initPhone} from './phone-store.ts';
import {shiftDate} from './premium-periods.ts';

export async function timesheetActivity(d:ActivityDb,employees:string[],from:string,through:string){
 await initPhone(d);
 if(!await d.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='timesheet_record_owned_call'").first()){
  await d.batch([
  // Keep ownership at dial time even if the client is later released or reassigned.
  d.prepare('CREATE TABLE IF NOT EXISTS timesheet_owned_calls(call_id TEXT PRIMARY KEY REFERENCES phone_calls(id) ON DELETE CASCADE)'),
  d.prepare(`CREATE TRIGGER IF NOT EXISTS timesheet_record_owned_call AFTER INSERT ON phone_calls
   WHEN NEW.client_id IS NOT NULL AND NEW.detail NOT LIKE 'Т1 · %' AND EXISTS(
    SELECT 1 FROM clients WHERE id=NEW.client_id AND json_extract(data,'$.owner')=NEW.actor_id)
   BEGIN INSERT OR IGNORE INTO timesheet_owned_calls VALUES(NEW.id); END`),
  d.prepare('CREATE TABLE IF NOT EXISTS timesheet_call_backfill(version INTEGER PRIMARY KEY)'),
  d.prepare(`INSERT OR IGNORE INTO timesheet_owned_calls SELECT p.id FROM phone_calls p JOIN clients c ON c.id=p.client_id
   WHERE NOT EXISTS(SELECT 1 FROM timesheet_call_backfill WHERE version=1) AND p.detail NOT LIKE 'Т1 · %'
   AND json_extract(c.data,'$.owner')=p.actor_id AND p.started_at>=COALESCE(json_extract(c.data,'$.assignmentStartedAt'),'')`),
  d.prepare('INSERT OR IGNORE INTO timesheet_call_backfill VALUES(1)'),
  ]);
 }
 const start=new Date(from+'T00:00:00+03:00').toISOString();
 const end=new Date(shiftDate(through,1)+'T00:00:00+03:00').toISOString();
 const rows=await d.prepare(`WITH allowed(id) AS (SELECT value FROM json_each(?))
  SELECT json_extract(data,'$.actorId') employee,date(at,'+3 hours') day FROM events
  WHERE at>=? AND at<? AND order_id<>'' AND json_extract(data,'$.actorId') IN allowed
   AND json_extract(data,'$.delegatedById') IS NULL
   AND (json_extract(data,'$.text') LIKE 'Создан заказ · Оформление%'
     OR json_extract(data,'$.text') LIKE 'Создан заказ % из входящего%'
     OR json_extract(data,'$.text') LIKE 'Создан заказ из Скорозвона%')
  UNION
  SELECT p.actor_id employee,date(p.started_at,'+3 hours') day
  FROM timesheet_owned_calls t JOIN phone_calls p ON p.id=t.call_id
  WHERE p.started_at>=? AND p.started_at<? AND p.actor_id IN allowed
   AND (p.status IN ('dialing','connected','completed','busy','no_answer') OR p.answered_at IS NOT NULL
     OR (p.claimed_at IS NOT NULL AND p.status IN ('cancelled','unknown')))
  GROUP BY p.actor_id,day HAVING count(*)>=5`).bind(JSON.stringify(employees),start,end,start,end).all();
 const worked:Record<string,string[]>={};
 for(const row of rows.results)(worked[row.employee]??=[]).push(row.day);
 return worked;
}
