export type SnowQuality = 'normal' | 'light' | 'off';

// One-second samples. Back off quickly but require sustained headroom to
// recover, one level at a time. Never increase load during a call.
export function snowQuality(){
  let quality:SnowQuality='normal';
  let stable=0;
  return (frames:number,elapsed:number,slow:number,inCall:boolean):SnowQuality=>{
    const fps=1000*frames/elapsed;
    if(fps<22 || slow>frames*.35){
      quality='off';
      stable=0;
    }else if(fps<45 || slow>frames*.1){
      if(quality==='normal')quality='light';
      stable=0;
    }else if(!inCall && fps>=53 && slow<=1){
      if(++stable>=4){
        quality=quality==='off'?'light':'normal';
        stable=0;
      }
    }else stable=0;
    return quality;
  };
}
