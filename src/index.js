const defaultWindow = () => typeof window === 'undefined' ? undefined : window;
const finite = (n, fallback = 0) => Number.isFinite(n) ? n : fallback;
const positive = (n, fallback) => Number.isFinite(n) && n > 0 ? n : fallback;
const safe = (value) => Object.fromEntries(['top','right','bottom','left'].map(k => [k,Math.max(0, finite(value?.[k]))]));
const noop = () => {};
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));

/** Read host capabilities; the existence of the method doesn't guarantee success. */
export function detectHost(win = defaultWindow()) {
  const app = win?.Telegram?.WebApp;
  const supports = typeof app?.requestFullscreen === 'function'
    && (typeof app.isVersionAtLeast !== 'function' || app.isVersionAtLeast('8.0'));
  return Object.freeze({
    telegram: Boolean(app?.initData), platform: app?.platform ?? 'web',
    fullscreen: supports ? 'telegram' : typeof win?.document?.documentElement?.requestFullscreen === 'function' ? 'browser' : 'none'
  });
}

/** Invoke synchronously inside a user click; never calls fullscreen on initialization. */
export async function requestFullscreen(win = defaultWindow()) {
  const {fullscreen} = detectHost(win);
  try {
    if (fullscreen === 'telegram') {
      win.Telegram.WebApp.requestFullscreen();
      return {requested:true, transport:'telegram'};
    }
    if (fullscreen === 'browser') {
      await win.document.documentElement.requestFullscreen();
      return {requested:true, transport:'browser'};
    }
    return {requested:false, transport:'none', reason:'unsupported'};
  } catch {
    return {requested:false, transport:fullscreen, reason:'rejected'};
  }
}

/** Measure stable and visible viewport; Telegram insets are not added to browser env() values. */
export function readViewport(win = defaultWindow()) {
  const app = win?.Telegram?.WebApp;
  const visual = win?.visualViewport;
  const width = positive(visual?.width, positive(win?.innerWidth, 0));
  const height = positive(app?.viewportHeight, positive(visual?.height, positive(win?.innerHeight,0)));
  const stableHeight = positive(app?.viewportStableHeight, height);
  return {width, height, stableHeight,
    safeArea: safe(app?.safeAreaInset),
    contentSafeArea: safe(app?.contentSafeAreaInset),
    fullscreen: Boolean(app?.isFullscreen || win?.document?.fullscreenElement)};
}

/** Subscribe to viewport and safe-zone events; stop returns an idempotent cleanup. */
export function observeViewport(cb, win = defaultWindow()) {
  const app = win?.Telegram?.WebApp;
  const listener = () => cb(readViewport(win));
  const cleanups = [];
  function subscribe(target, event, add, remove) {
    if (typeof target?.[add] === 'function' && typeof target?.[remove] === 'function') {
      target[add](event, listener); cleanups.push(() => target[remove](event, listener));
    }
  }
  for(const name of ['resize','orientationchange','fullscreenchange']) subscribe(name==='fullscreenchange'?win?.document:win,name,'addEventListener','removeEventListener');
  subscribe(win?.visualViewport,'resize','addEventListener','removeEventListener');
  for(const name of ['viewportChanged','safeAreaChanged','contentSafeAreaChanged','fullscreenChanged','fullscreenFailed']) subscribe(app,name,'onEvent','offEvent');
  const stop = () => {for(const fn of cleanups.splice(0)) fn();};
  try {listener();} catch(err){stop(); throw err;}
  return stop;
}

/** Applies composable CSS custom properties; use max(env(), var()) in your layout. */
export function setViewportCSS(element, state) {
  const css = element.style;
  for(const k of ['width','height','stableHeight']) css.setProperty('--mgk-'+k.replace('H','-h'), state[k]+'px');
  for(const k of ['top','right','bottom','left']){
    css.setProperty('--mgk-safe-'+k, state.safeArea[k]+'px');
    css.setProperty('--mgk-content-'+k, state.contentSafeArea[k]+'px');
  }
}

/** Coordinates document visibility, Telegram activation and focus loss. */
export function observeLifecycle({onPause=noop, onResume=noop, onResetInput=noop} = {}, win=defaultWindow()) {
  const app=win?.Telegram?.WebApp, doc=win?.document;
  let pageHidden=false, hostInactive=app?.isActive===false;
  let paused = false;
  const sync=() => {
    const next=Boolean(pageHidden || hostInactive || doc?.hidden);
    if(next===paused) return;
    paused=next;
    if(next){onResetInput();onPause();} else onResume();
  };
  const handlers=[
    [doc,'visibilitychange',sync],[win,'pagehide',()=>{pageHidden=true;sync();}],
    [win,'pageshow',()=>{pageHidden=false;sync();}],[win,'blur',()=>onResetInput()]
  ];
  for (const [el,evt,fn] of handlers) el?.addEventListener?.(evt,fn);
  const inactive=()=>{hostInactive=true;sync();}, active=()=>{hostInactive=false;sync();};
  const canHost=typeof app?.onEvent==='function' && typeof app?.offEvent==='function';
  if(canHost){app.onEvent('deactivated',inactive);app.onEvent('activated',active);}
  let disposed=false;
  const destroy=()=>{if(disposed)return; disposed=true;for(const [el,evt,fn] of handlers)el?.removeEventListener?.(evt,fn);if(canHost){app.offEvent('deactivated',inactive);app.offEvent('activated',active);}onResetInput();};
  try{sync();}catch(e){destroy();throw e;}
  return {get paused(){return paused;},destroy};
}

/** Circular normalized movement vector, radial deadzone rescaled to full range. */
export function joystickVector(dx,dy,radius=64,deadzone=0.1){
  const r=positive(radius,64), d=clamp(finite(deadzone,0.1),0,0.99);
  dx=finite(dx);dy=finite(dy);
  const len=Math.hypot(dx,dy);
  const magnitude=clamp((len/r-d)/(1-d),0,1);
  if(!len || !magnitude)return {x:0,y:0,magnitude:0};
  return {x:dx/len*magnitude,y:dy/len*magnitude,magnitude};
}

/** A drag-origin joystick scoped to one DOM surface; separate instances support two pointers. */
export function createJoystick(element, {radius=64,deadzone=0.1,onChange=noop}={}){
  let pointer=null, x=0,y=0, value=joystickVector(0,0,radius,deadzone), destroyed=false;
  const publish=v=>{value=v;onChange({...v});};
  const reset=()=>{
    if(pointer===null)return;
    const id=pointer;pointer=null;
    try{if(element.hasPointerCapture?.(id))element.releasePointerCapture(id);}catch{}
    publish(joystickVector(0,0,radius,deadzone));
  };
  const down=e=>{
    if(pointer!==null || (e.pointerType==='mouse' && e.button!==0))return;
    if(e.cancelable)e.preventDefault();
    pointer=e.pointerId;x=e.clientX;y=e.clientY;
    try{element.setPointerCapture?.(pointer);}catch{}
    publish(joystickVector(0,0,radius,deadzone));
  };
  const move=e=>{if(pointer!==e.pointerId)return;if(e.cancelable)e.preventDefault();publish(joystickVector(e.clientX-x,e.clientY-y,radius,deadzone));};
  const up=e=>{if(pointer===e.pointerId)reset();};
  const events=[['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',up],['lostpointercapture',up]];
  for(const [name,fn] of events)element.addEventListener(name,fn);
  // Capture failure must not leave the joystick stuck when release occurs outside the surface.
  const win=element.ownerDocument?.defaultView;
  const external=win && win!==element && typeof win.addEventListener==='function' && typeof win.removeEventListener==='function';
  if(external){win.addEventListener('pointerup',up,true);win.addEventListener('pointercancel',up,true);}
  return {get value(){return {...value};}, reset,destroy(){if(destroyed)return;destroyed=true;for(const [name,fn] of events)element.removeEventListener(name,fn);if(external){win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',up,true);}reset();}};
}

/** Bounded rolling frame samples; gaps can be counted or excluded explicitly. */
export function createFrameSampler({capacity=120,longFrameMs=50}={}){
  if(!Number.isInteger(capacity)||capacity<1||capacity>10000)throw new RangeError('capacity must be 1..10000');
  if(!Number.isFinite(longFrameMs)||longFrameMs<=0)throw new RangeError('longFrameMs must be positive');
  const frames=new Float64Array(capacity);
  let length=0,next=0,last=null;
  return {
    tick(time){
      if(!Number.isFinite(time))throw new TypeError('Expected finite timestamp in milliseconds');
      if(last===null){last=time;return null;}
      const delta=time-last;
      if(delta<=0)return null;
      last=time;frames[next]=delta;next=(next+1)%capacity;length=Math.min(length+1,capacity);
      return delta;
    },
    discardGap(){last=null;},
    reset(){last=null;length=0;next=0;},
    snapshot(){
      const sorted=Array.from(frames.subarray(0,length)).sort((a,b)=>a-b);
      if(!length)return {samples:0,fps:0,p50Ms:0,p95Ms:0,longFrames:0};
      const sum=sorted.reduce((a,b)=>a+b,0);
      const percentile=p=>sorted[Math.max(0,Math.ceil(length*p)-1)];
      return {samples:length,fps:1000*length/sum,p50Ms:percentile(0.5),p95Ms:percentile(0.95),longFrames:sorted.filter(x=>x>longFrameMs).length};
    }
  };
}
