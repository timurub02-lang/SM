import {snowQuality} from '../lib/snow-quality';

export function monitorSnow(layer:HTMLElement){
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const assess=snowQuality();
  let timer=0,frame=0;

  function sample(){
    const inCall=()=>document.querySelector('audio[data-crm-call]')!==null;
    const paused=()=>inCall() && (layer.dataset.weak==='true' || layer.dataset.quality!=='normal');
    if(paused()){
      timer=window.setTimeout(sample,4000);
      return;
    }
    let start=-1,last=0,frames=0,slow=0;
    function tick(now:number){
      if(start<0)start=now;
      else{
        frames++;
        if(now-last>40)slow++;
      }
      last=now;
      if(now-start<1000){
        frame=requestAnimationFrame(tick);
        return;
      }
      if(!paused()){
        const next=assess(frames,now-start,slow,inCall());
        if(layer.dataset.quality!==next)layer.dataset.quality=next;
      }
      timer=window.setTimeout(sample,4000);
    }
    frame=requestAnimationFrame(tick);
  }

  function stop(){
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  }
  function refresh(){
    stop();
    layer.classList.toggle('paused',document.hidden);
    if(!document.hidden && !reduced.matches && CSS.supports('height','1cqh'))
      timer=window.setTimeout(sample,1000);
  }
  refresh();
  document.addEventListener('visibilitychange',refresh);
  reduced.addEventListener('change',refresh);
  return ()=>{
    stop();
    document.removeEventListener('visibilitychange',refresh);
    reduced.removeEventListener('change',refresh);
  };
}
