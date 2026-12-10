/** All event counters use the same exclusive upper bound as the loaded calls. */
export function reportCoverageEnd(start:number,end:number,through:number){
 if(!Number.isFinite(through))throw Error('Скорозвон: неверное время среза отчёта');
 return Math.max(start,Math.min(end,Math.floor(through/1000)*1000+1000));
}
export function reportCoverageBehind(to:string,through:string,now=Date.now()){
 const end=Date.parse(to+'T00:00:00+03:00')+86400000;
 const expected=Math.min(end-1,now-60000),actual=Date.parse(through);
 return !Number.isFinite(actual)||expected-actual>5*60000;
}
