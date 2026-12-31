import {ATTACK,RELEASE} from './fade.js';
import {room} from './room.js';
import {icon} from './art.js';
import {arrange,names,axes} from './mix.js';
import {STEP,chord,makeInstrument} from './music.js';
import {boxes,paint,project} from './paint.js';
import {bindSurface} from './input.js';

const $=q=>document.querySelector(q);
const stage=$('#stage'),power=$('#power'),legend=$('#legend'),dialog=$('#dialog');
stage.style.setProperty('--attack',ATTACK+'s');
stage.style.setProperty('--release',RELEASE+'s');
let touchUI=matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints>0;
let W,H,regions=[],peers=[],mix=[],status='connecting',scheduled=false;
let engine,running=false,starting=false,played=false,epoch=0,tip='';
let target={z:-1,x:.5,y:.5,ready:false};
const people=new Map();
const aliases=['Noor','Ellis','Lou','Robin','Tess','Bea','West','Jules'];
const pointer='<svg viewBox="0 0 22 24"><path stroke-linejoin="round" d="M2 2 L20 14 L12 15 L7 22Z"/></svg><span></span>';
const zones=names.map((name,z)=>{
  const el=document.createElement('button');
  el.className='zone';
  el.dataset.zone=z;
  el.setAttribute('aria-label',name+', horizontal '+axes[z][0]+', vertical '+axes[z][1]);
  el.innerHTML='<canvas aria-hidden="true"></canvas><canvas aria-hidden="true" class="lit"></canvas>';
  $('#zones').append(el);
  return el;
});
function invalidate(){
  if(!scheduled){
    scheduled=true;
    requestAnimationFrame(render);
  }
}
function state(){
  power.setAttribute('aria-pressed',String(running));
  power.setAttribute('aria-label',running?'Stop sound':'Start sound');
  power.innerHTML=icon(running?'audio':'play')+'<span>'+(running?'Sound on':'Start sound')+'</span>';
  invalidate();
}
function layout(){
  if(W && (W>H)!==(stage.clientWidth>stage.clientHeight))controls.release();
  W=stage.clientWidth;H=stage.clientHeight;
  regions=boxes(W,H);
  regions.forEach(({l,t,w,h},i)=>Object.assign(zones[i].style,{left:l+'px',top:t+'px',width:w+'px',height:h+'px'}));
  invalidate();
}
function render(){
  scheduled=false;
  if(!W||!H)return;
  const n=peers.length+Number(!running);
  $('.presence').dataset.state=status;
  $('#presence').textContent=({live:n+' here',retry:'Retrying',connecting:'Joining',local:'Local'})[status];
  const existing=new Set();
  let lines='';
  zones.forEach((el,i)=>{
    const voice=mix.find(g=>g.z===i);
    paint(el.firstElementChild,regions[i],i);
    if(voice)paint(el.lastElementChild,regions[i],i,voice);
    el.classList.toggle('on',!!voice);
    el.classList.toggle('held',session.self.z===i);
    el.setAttribute('aria-pressed',String(session.self.z===i));
  });
  for(const g of mix){
    if(g.n<2)continue;
    const pad=regions[g.z];
    const [X,Y]=project(pad,g.x,1-g.y);
    for(const p of peers.filter(p=>p.z===g.z)){
      const [x,y]=project(pad,p.x/255,p.y/255);
      lines+='<line x1="'+x+'" y1="'+y+'" x2="'+X+'" y2="'+Y+'" stroke="var(--it-text)" stroke-dasharray="3,3" stroke-width="1.5"/>';
    }
    lines+='<circle cx="'+X+'" cy="'+Y+'" r="9" stroke="var(--it-text)" fill="var(--it-bg)" stroke-width="2"/><circle cx="'+X+'" cy="'+Y+'" r="4" fill="var(--it-accent-2)"/>';
  }
  $('#lines').innerHTML=lines;
  for(const p of peers){
    if(p.z<0)continue;
    let node=people.get(p.id);
    const mine=p.id===session.self.id;
    if(!node){
      node=document.createElement('div');
      node.className='pointer '+(mine?'mine':'remote');
      node.innerHTML=pointer;
      node.querySelector('span').textContent=mine?'You':aliases[p.id%8]+' '+String(Math.floor(p.id/8)%100).padStart(2,'0');
      people.set(p.id,node);$('#players').append(node);
    }
    existing.add(p.id);
    const [x,y]=project(regions[p.z],p.x/255,p.y/255);
    node.dataset.zone=p.z;
    node.classList.toggle('finger',touchUI&&mine);
    node.style.transform='translate('+x+'px,'+y+'px)';
    node.classList.toggle('up',p.y<110 && y>35||y>H-41);
    node.classList.toggle('left',x>W-85||p.x<112&&x>80);
  }
  for(const [id,n] of people)if(!existing.has(id)){n.remove();people.delete(id);}
  if(session.self.z>=0)played=true;
  const instruction=touchUI?
    (running?'Hold to play. Slide to shape. Lift to rest.':'Tap Start sound, then hold a field.'):
    (running?'Hover to play. Rest in the gaps.':'Start sound, then hover over a field.');
  legend.textContent=tip||instruction;
  legend.classList.toggle('quiet',!tip && running && played);
}
const session=room(next=>{
  peers=next;
  mix=arrange(peers);
  if(running)engine.setParts(mix);
  invalidate();
},next=>{status=next;invalidate();});
function send(){
  const {z,x,y,ready}=target;
  if(!running)return;
  if(z<0||!ready)session.move(-1);
  else session.move(z,Math.round(x*255),Math.round(y*255));
}
function audio(){
  return engine??=makeInstrument();
}
async function start(held=false){
  if(running){send();return;}
  const ticket=++epoch;
  starting=true;
  tip='';
  // Browsers that need a completed tap may leave resume() pending until
  // touchend. Never let that start a delayed note after the user lets go.
  const helpTimer=setTimeout(()=>{
    if(starting && ticket===epoch){
      tip='Tap Start sound once to enable audio.';
      invalidate();
    }
  },650);
  try{
    await audio().start();
    if(ticket!==epoch||document.hidden||(held&&!target.ready)){
      if(!running)engine.stop();
      return;
    }
    running=true;
    tip='';
    state();
    send();
  }catch{
    if(ticket===epoch)tip='Tap Start sound to enable audio.';
  }finally{
    clearTimeout(helpTimer);
    if(ticket===epoch)starting=false;
    invalidate();
  }
}
function stop(){
  ++epoch;starting=false;running=false;played=false;tip='';
  controls.release();
  session.move(-2);
  engine?.stop();
  state();
}
const controls=bindSurface(stage,zones,()=>regions,{
  position:()=>[target.x,target.y],
  enabled:()=>running||starting,
  prepare(){
    touchUI=true;
    // Call resume in the user gesture. Do not join or emit a note until
    // the same finger has stayed on its tile for the dwell interval.
    if(!running)try{audio().unlock().catch(()=>{});}catch{}
  },
  point(z,x,y,ready){
    target={z,x,y,ready};
    send();
    invalidate();
  },
  play(held){
    target.ready=true;
    if(!running&&!starting)start(held);
    else send();
  },
  start:()=>start()
});
stage.addEventListener('pointermove',e=>{if(e.pointerType==='mouse')touchUI=false;});
power.onclick=()=>running?stop():start();
window.addEventListener('pagehide',stop);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
screen.orientation?.addEventListener?.('change',()=>controls.release());
window.addEventListener('orientationchange',()=>controls.release());
new ResizeObserver(layout).observe(stage);
// The guide follows the same reading order in both orientations.
for(const [i,name] of names.entries()){
  const row=document.createElement('li');
  row.innerHTML='<b>'+name+'</b><span>→ '+axes[i][0]+'</span><span>↑ '+axes[i][1]+'</span>';
  $('#map').append(row);
}
function openGuide(share){
  controls.release();
  $('#share').hidden=!share;
  $('#info').hidden=share;
  $('#dialogTitle').textContent=share?'Invite a player':'How to play';
  dialog.showModal();
}
$('#help').onclick=()=>openGuide(false);
$('#close').onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
$('#invite').onclick=()=>{
  $('#url').value='https://freenet.org/open?via=browser#xdvNNGKiAVq8ezFekiB6BVoBaTiUDbHUvQmYav4V6LP/';
  $('#copied').textContent='Tap the link to copy';
  openGuide(true);
};
$('#url').onclick=async e=>{
  const el=e.currentTarget;
  el.focus();el.select();el.setSelectionRange(0,el.value.length);
  let copied=false;
  try{copied=document.execCommand('copy');}catch{}
  if(!copied)try{await navigator.clipboard.writeText(el.value);copied=true;}catch{}
  $('#copied').textContent=copied?'Copied':'Link selected. Use Copy to share it.';
};
// The Freenet wrapper can move between touchend and a synthesized click.
// Keep short taps on their original toolbar control, never on a tile.
for(const button of document.querySelectorAll('header button,footer button,#close')){
  let down;
  button.addEventListener('touchstart',e=>{down=e.touches.length===1?e.touches[0]:null;},{passive:true});
  button.addEventListener('touchcancel',()=>{down=null;});
  button.addEventListener('touchend',e=>{
    const up=e.changedTouches[0],from=down;
    down=null;
    if(!from||!up||up.identifier!==from.identifier||!e.cancelable)return;
    if(Math.hypot(up.screenX-from.screenX,up.screenY-from.screenY)>14)return;
    e.preventDefault();
    button.click();
  },{passive:false});
}
let beat=-1;
function clock(){
  const b=Math.floor(Date.now()/(STEP*4));
  if(beat===b)return;
  $('#chord').textContent=chord(b*4)[0];
  beat=b;
  document.querySelectorAll('.meter i').forEach((el,i)=>el.classList.toggle('now',b%4===i));
}
layout();state();clock();setInterval(clock,50);
