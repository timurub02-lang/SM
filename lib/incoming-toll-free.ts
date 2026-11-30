import type {ActivityDb} from './activity-store.ts';

export const isTollFreeDestination=(number?:string)=>/^\+7800\d{7}$/.test(number||'');

// These are the two route markers written to LeadVertex by the Asterisk intake worker.
export function lvTollFreeDestination(comment:unknown){
  if(comment==='Входящий звонок на 8-800-444-23-26')return '+78004442326';
  if(comment==='Входящий звонок на 78005056055 (МТТ)')return '+78005056055';
  return '';
}

export async function initTollFreeIncoming(d:ActivityDb){
  await d.prepare('CREATE TABLE IF NOT EXISTS incoming_toll_free(request_id TEXT PRIMARY KEY REFERENCES incoming_calls(id) ON DELETE CASCADE, called_number TEXT NOT NULL)').run();
}
