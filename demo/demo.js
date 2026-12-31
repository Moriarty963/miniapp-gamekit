import {detectHost,readViewport,observeViewport,setViewportCSS,requestFullscreen,observeLifecycle,createJoystick,createFrameSampler} from '../src/index.js';
const $=id=>document.getElementById(id);
const sampler=createFrameSampler(), player={x:300,y:200};
const ctx=$('canvas').getContext('2d');
const stick=createJoystick($('pad'),{radius:50,onChange:v=>{$('knob').style.transform='translate('+v.x*25+'px,'+v.y*25+'px)';}});
const stopViewport=observeViewport(s=>{setViewportCSS($('root'),s);$('viewport').textContent=Math.round(s.width)+' × '+Math.round(s.stableHeight)+' px';});
let prev=null,lastStats=0,raf=null;
const life=observeLifecycle({onResetInput:()=>stick.reset(),onPause:()=>{prev=null;sampler.discardGap();$('state').textContent='Paused';if(raf!==null){cancelAnimationFrame(raf);raf=null;}},onResume:()=>{$('state').textContent='Active';if(raf===null)raf=requestAnimationFrame(loop);}});
$('fullscreen').disabled=detectHost().fullscreen==='none';
$('fullscreen').addEventListener('click',async()=>{const r=await requestFullscreen();$('status').textContent=r.requested?'Request sent; host decides whether to enter fullscreen.':'Fullscreen unavailable ('+r.reason+').';});
function loop(t){
  raf=null;if(life.paused)return;
  sampler.tick(t);const dt=prev===null?0:Math.min((t-prev)/1000,.05);prev=t;
  const v=stick.value;player.x=Math.max(16,Math.min(584,player.x+v.x*210*dt));player.y=Math.max(16,Math.min(384,player.y+v.y*210*dt));
  ctx.fillStyle='#172b3b';ctx.fillRect(0,0,600,400);
  ctx.strokeStyle='#213f53';for(let i=40;i<600;i+=40){ctx.beginPath();ctx.moveTo(i,0);ctx.lineTo(i,400);ctx.stroke();}for(let i=40;i<400;i+=40){ctx.beginPath();ctx.moveTo(0,i);ctx.lineTo(600,i);ctx.stroke();}
  ctx.fillStyle='#90e8ca';ctx.beginPath();ctx.arc(player.x,player.y,13,0,2*Math.PI);ctx.fill();
  if(t-lastStats>500){const s=sampler.snapshot();$('fps').textContent=Math.round(s.fps)+' FPS / p95 '+s.p95Ms.toFixed(1)+' ms';lastStats=t;}
  raf=requestAnimationFrame(loop);
}
if(!life.paused)raf=requestAnimationFrame(loop);
