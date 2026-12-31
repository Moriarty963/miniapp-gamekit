import test from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../src/index.js';

class Target {
  listeners=new Map();
  captures=new Set();
  addEventListener(name,fn){if(!this.listeners.has(name))this.listeners.set(name,new Set());this.listeners.get(name).add(fn);}
  removeEventListener(name,fn){this.listeners.get(name)?.delete(fn);}
  emit(name,props={}){for(const fn of [...this.listeners.get(name)??[]])fn({preventDefault(){},cancelable:true,...props});}
  count(){return [...this.listeners.values()].reduce((a,s)=>a+s.size,0);}
  setPointerCapture(id){this.captures.add(id);}
  hasPointerCapture(id){return this.captures.has(id);}
  releasePointerCapture(id){this.captures.delete(id);}
}
function fixture(){
  const win=new Target(), doc=new Target(), app=new Target();
  win.document=doc;win.innerWidth=390;win.innerHeight=844;
  doc.documentElement={};doc.hidden=false;
  app.viewportHeight=700;app.viewportStableHeight=800;app.platform='ios';
  app.onEvent=app.addEventListener;app.offEvent=app.removeEventListener;
  app.isVersionAtLeast=()=>true;
  win.Telegram={WebApp:app};return {win,doc,app};
}
test('SSR region import and fallback are safe',async()=>{
  assert.equal(kit.detectHost().fullscreen,'none');
  assert.equal(kit.readViewport().height,0);
  assert.deepEqual(await kit.requestFullscreen(),{requested:false,transport:'none',reason:'unsupported'});
});
test('Telegram fullscreen requires support and explicit call, browser fallback works',async()=>{
  const {win,doc,app}=fixture();let calls=0;
  app.requestFullscreen=()=>{calls++};
  assert.equal(kit.detectHost(win).fullscreen,'telegram');assert.equal(calls,0);
  assert.deepEqual(await kit.requestFullscreen(win),{requested:true,transport:'telegram'});assert.equal(calls,1);
  assert.equal(kit.readViewport(win).fullscreen,false);
  app.isVersionAtLeast=()=>false;
  doc.documentElement.requestFullscreen=()=>{calls++};
  assert.equal((await kit.requestFullscreen(win)).transport,'browser');assert.equal(calls,2);
  doc.documentElement.requestFullscreen=()=>{throw new Error()};
  assert.deepEqual(await kit.requestFullscreen(win),{requested:false,transport:'browser',reason:'rejected'});
});
test('viewport separates stable height and safe-area types, sanitizes insets',()=>{
  const {win,app}=fixture();app.safeAreaInset={top:47,right:-1,left:NaN,bottom:34};
  app.contentSafeAreaInset={top:20};
  assert.deepEqual(kit.readViewport(win),{width:390,height:700,stableHeight:800,safeArea:{top:47,right:0,bottom:34,left:0},contentSafeArea:{top:20,right:0,bottom:0,left:0},fullscreen:false});
});
test('viewport events and idempotent disposal',()=>{
  const {win,doc,app}=fixture();let states=[];
  const stop=kit.observeViewport(s=>states.push(s),win);
  app.viewportHeight=710;app.emit('viewportChanged',{isStateStable:false});
  assert.equal(states[1].height,710);assert.equal(states[1].stableHeight,800);
  app.viewportStableHeight=710;app.emit('viewportChanged',{isStateStable:true});
  assert.equal(states[2].stableHeight,710);
  app.isFullscreen=true;app.emit('fullscreenChanged');assert.equal(states[3].fullscreen,true);
  stop();stop();assert.equal(win.count()+doc.count()+app.count(),0);
});
test('lifecycle combines host and document visibility; resets blur and pauses',()=>{
  const {win,doc,app}=fixture();const actions=[];
  const life=kit.observeLifecycle({onPause:()=>actions.push('pause'),onResume:()=>actions.push('resume'),onResetInput:()=>actions.push('reset')},win);
  doc.hidden=true;doc.emit('visibilitychange');app.emit('deactivated');doc.hidden=false;doc.emit('visibilitychange');
  assert.equal(life.paused,true);app.emit('activated');assert.equal(life.paused,false);
  win.emit('blur');assert.deepEqual(actions,['reset','pause','resume','reset']);
  win.emit('pagehide');win.emit('pageshow');assert.deepEqual(actions.slice(-3),['reset','pause','resume']);
  life.destroy();life.destroy();assert.equal(win.count()+doc.count()+app.count(),0);
});
test('initial inactive app does not resume until host activated',()=>{
  const {win,doc,app}=fixture();app.isActive=false;let pauses=0,resumes=0;
  const life=kit.observeLifecycle({onPause:()=>pauses++,onResume:()=>resumes++},win);
  assert.equal(pauses,1);doc.emit('visibilitychange');assert.equal(resumes,0);
  app.emit('activated');assert.equal(resumes,1);life.destroy();
});
test('joystick vector saturates radially and rescales deadzone',()=>{
  assert.deepEqual(kit.joystickVector(4,0,50,0.1),{x:0,y:0,magnitude:0});
  const middle=kit.joystickVector(55,0,100,0.1); assert.ok(Math.abs(middle.x-0.5)<1e-12); assert.ok(Math.abs(middle.magnitude-0.5)<1e-12); assert.equal(middle.y,0);
  const v=kit.joystickVector(100,100,50);
  assert.equal(v.magnitude,1);assert.ok(Math.abs(Math.hypot(v.x,v.y)-1)<1e-12);
});
test('separate joystick pointers, cancellation and reset; no stuck input',()=>{
  const left=new Target(),right=new Target();
  const a=kit.createJoystick(left,{radius:50,deadzone:0}),b=kit.createJoystick(right,{radius:50,deadzone:0});
  left.emit('pointerdown',{pointerId:1,clientX:0,clientY:0});
  right.emit('pointerdown',{pointerId:2,clientX:50,clientY:50});
  left.emit('pointermove',{pointerId:2,clientX:100,clientY:0});assert.equal(a.value.x,0);
  left.emit('pointermove',{pointerId:1,clientX:25,clientY:0});right.emit('pointermove',{pointerId:2,clientX:50,clientY:0});
  assert.equal(a.value.x,.5);assert.equal(b.value.y,-1);
  left.emit('pointercancel',{pointerId:1});assert.equal(a.value.magnitude,0);assert.equal(b.value.magnitude,1);
  right.emit('lostpointercapture',{pointerId:2});assert.equal(b.value.magnitude,0);
  a.destroy();b.destroy();assert.equal(left.count()+right.count(),0);
});
test('rolling sampler computes FPS and p95, clips sample count, excludes hidden gaps',()=>{
  const p=kit.createFrameSampler({capacity:3,longFrameMs:50});
  p.tick(0);p.tick(10);p.tick(20);p.tick(40);p.tick(100);
  assert.deepEqual(p.snapshot(),{samples:3,fps:1000*3/90,p50Ms:20,p95Ms:60,longFrames:1});
  p.discardGap();p.tick(10000);p.tick(10010);
  assert.deepEqual(p.snapshot(),{samples:3,fps:1000*3/90,p50Ms:20,p95Ms:60,longFrames:1});
  p.reset();assert.equal(p.snapshot().samples,0);
});
test('sampler rejects invalid config/timestamp and ignores duplicate/backward stamps',()=>{
  assert.throws(()=>kit.createFrameSampler({capacity:0}),RangeError);
  const p=kit.createFrameSampler();assert.throws(()=>p.tick(NaN),TypeError);
  p.tick(100);assert.equal(p.tick(90),null);assert.equal(p.tick(100),null);assert.equal(p.tick(110),10);
});

test('release outside surface resets matching pointer when capture fails',()=>{
  const win=new Target(), pad=new Target(); pad.ownerDocument={defaultView:win};
  pad.setPointerCapture=()=>{throw new Error('not supported');};
  const joystick=kit.createJoystick(pad,{radius:50,deadzone:0});
  pad.emit('pointerdown',{pointerId:1,clientX:0,clientY:0});
  pad.emit('pointermove',{pointerId:1,clientX:50,clientY:0});
  assert.equal(joystick.value.x,1);
  win.emit('pointerup',{pointerId:2});assert.equal(joystick.value.x,1);
  win.emit('pointerup',{pointerId:1});assert.equal(joystick.value.magnitude,0);
  joystick.destroy(); assert.equal(win.count()+pad.count(),0);
});
