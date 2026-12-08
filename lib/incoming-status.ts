import type {IncomingRequest} from './crm.ts';
export function incomingIsMissed(item:Pick<IncomingRequest,'missedUntil'|'closedAt'|'spam'>,now=Date.now()){
 return !item.closedAt&&!item.spam&&Date.parse(item.missedUntil||'')>now;
}
export function incomingCounts(items:IncomingRequest[],now=Date.now()){
 const open=items.filter(i=>!i.closedAt&&!i.spam),missed=open.filter(i=>incomingIsMissed(i,now)).length;
 return {ready:open.length-missed,missed};
}

export function isNewIncoming(item:IncomingRequest){
 if(item.closedAt||item.spam||item.blocked)return false;
 const latestCall=Date.parse(item.lastAt||item.at);
 return (!item.missedAt||Date.parse(item.missedAt)<latestCall)
  &&(!item.handoff||Date.parse(item.handoff.at)<latestCall);
}
