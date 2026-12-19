export function confetti(fx:HTMLCanvasElement){
 const brush=fx.getContext('2d');
 if(!brush || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const w=innerWidth,h=innerHeight,d=Math.min(devicePixelRatio,2)
 fx.width=w*d;fx.height=h*d;brush.setTransform(d,0,0,d,0,0)
 const colors=['#ffc145','#e69d17','#ffd566','#eab043','#078675','#dc3a4b','#ffcf59','#218ccd']
 const rand=Math.random
 const pieces=Array.from({length:158},(_,i)=>({
 sign:i%2?1:-1, speed:.075+rand()*.45, up:.58+rand()*.86, shift:rand()*8,
 spin:4+rand()*12,gravity:1.25+rand()*.44,delay:rand()*.15,
 size:5+rand()*7,color:colors[i%colors.length],kind:i%11
 }))
 const drawBurst=(t:number)=>{
 brush.clearRect(0,0,w,h)
 for(const p of pieces){
 const a=t-p.delay;if(a<0)continue
 const x=w*(.5+p.sign*(.49-p.speed*(1-Math.exp(-1.85*a))))+12*Math.sin(a*6+p.shift)
 const y=h*(.66-p.up*a+.5*p.gravity*a*a)+8*Math.cos(p.shift+a*4)
 if(y>h+20||y< -20)continue
 brush.save();brush.translate(x,y);brush.rotate(p.shift+a*p.spin*.42)
 brush.scale(1,.22+.78*Math.abs(Math.sin(a*p.spin+p.shift)))
 brush.fillStyle=p.color;brush.globalAlpha=Math.min(1,Math.max(0,(2.9-t)*2))
 const k=p.size
 if(p.kind<2){
 brush.beginPath();for(let j=0;j<8;j++){const r=j%2?k*.25:k;brush.lineTo(r*Math.cos(j*Math.PI/4),r*Math.sin(j*Math.PI/4))}brush.closePath();brush.fill()
 }else{
 brush.fillRect(-k*.28,-k*.68,k*.56,k*1.36);brush.fillStyle='#fff7';brush.fillRect(-k*.28,-k*.68,k*.14,k*1.36)
 }
 brush.restore()
 }
 }

 const start=performance.now()
 let frame=0
 function loop(now:number){
   const t=(now-start)/1000
   if(t>=3)return
   drawBurst(t)
   frame=requestAnimationFrame(loop)
 }
 frame=requestAnimationFrame(loop)
 return ()=>cancelAnimationFrame(frame)
}
