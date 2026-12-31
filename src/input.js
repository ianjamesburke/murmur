import {hit} from './paint.js';

export const HOLD_MS=180, HOVER_MS=230;

// One visitor owns one pointer. Capture is on the entire stage so a slide
// can pass between instruments, move off the matrix, and release anywhere.
export function bindSurface(stage,zones,regions,actions){
  let contact=null, pending=0, target=-1, playing=false;
  const press=stage.querySelector('#press');
  const touchLike=e=>e.pointerType==='touch'||e.pointerType==='pen';
  function clear() {
    clearTimeout(pending);
    pending=0;
    press.hidden=true;
    zones[target]?.classList.remove('keying');
    target=-1;
    playing=false;
    actions.point(-1,.5,.5,false);
  }
  function release(){
    const id=contact;
    contact=null;
    if(id!==null && stage.hasPointerCapture(id))stage.releasePointerCapture(id);
    clear();
  }
  function aim(z,x,y,kind){
    const touch=kind==='contact';
    const changed=z!==target;
    if(changed)clear();
    if(z<0)return;
    target=z;
    actions.point(z,x,y,playing);
    if(playing || (!touch&&!actions.enabled()))return;
    if(touch){
      const pad=regions()[z];
      press.style.left=pad.l+x*pad.w+'px';
      press.style.top=pad.t+y*pad.h+'px';
    }
    if(!changed && pending)return;
    press.hidden=!touch;
    pending=setTimeout(()=>{
      pending=0;
      press.hidden=true;
      if(target!==z || (touch && contact===null))return;
      playing=true;
      actions.play(touch);
    },touch?HOLD_MS:HOVER_MS);
  }
  function track(e){
    const b=stage.getBoundingClientRect();
    const finger=touchLike(e);
    aim(...hit(regions(),e.clientX-b.left,e.clientY-b.top),finger?'contact':'hover');
  }
  stage.addEventListener('pointerdown',e=>{
    if(!e.isPrimary || contact!==null || e.button!==0)return;
    e.preventDefault();
    if(touchLike(e)){
      clear();
      contact=e.pointerId;
      stage.setPointerCapture(contact);
      actions.prepare();
    }else if(!actions.enabled()){
      actions.start();
    }
    track(e);
  });
  stage.addEventListener('pointermove',e=>{
    if(touchLike(e)?contact!==e.pointerId:contact!==null)return;
    track(e);
  });
  stage.addEventListener('pointerleave',e=>{
    if(contact===null && !touchLike(e))clear();
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture']){
    stage.addEventListener(name,e=>{
      if(contact!==e.pointerId)return;
      release();
    });
  }
  // Some mobile engines send touchcancel before their final pointer event.
  for(const name of ['touchend','touchcancel']){
    stage.addEventListener(name,e=>{
      if(contact!==null&&!e.touches.length)release();
    },{passive:true});
  }
  stage.addEventListener('contextmenu',e=>e.preventDefault());
  stage.addEventListener('selectstart',e=>e.preventDefault());
  stage.addEventListener('touchmove',e=>{if(e.cancelable)e.preventDefault();},{passive:false});
  window.addEventListener('blur',release);
  window.addEventListener('pagehide',release);
  zones.forEach((el,z)=>{
    el.onblur=()=>{if(el.classList.contains('keying'))clear();};
    el.onkeydown=e=>{
      if(contact!==null)return;
      const step={ArrowLeft:[-.1,0],ArrowRight:[.1,0],ArrowUp:[0,-.1],ArrowDown:[0,.1]}[e.key];
      if(!step&&!['Enter',' ','Escape'].includes(e.key))return;
      e.preventDefault();
      if(e.key==='Escape')return clear();
      const [x,y]=target===z?actions.position():[.5,.5];
      if(target!==z)clear();
      clearTimeout(pending);
      target=z;
      el.classList.add('keying');
      const clamp=n=>Math.min(.96,Math.max(.04,n));
      playing=true;
      actions.point(z,clamp(x+(step?.[0]||0)),clamp(y+(step?.[1]||0)),true);
      actions.start();
    };
  });
  return {release};
}
