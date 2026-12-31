// A common wall clock drives both the arrangement and the display.
// Each row has a bass root and a compact, voice-led voicing in ascending order.
const changes = [
  ['Dmaj9', 38, [54,57,61,64,69]],
  ['F♯m7', 42, [52,57,61,66,69]],
  ['Gmaj9', 43, [54,57,59,62,69]],
  ['Em9',   40, [55,59,62,66,71]],
  ['Bm9',   35, [50,54,57,61,66]],
  ['A6/9',  33, [52,54,59,61,69]],
  ['Gmaj9', 43, [50,54,59,62,69]],
  ['Aadd9', 33, [52,57,59,61,64]]
];
export const BPM=84, STEP=60000/BPM/4;
export const chord = tick=>changes[Math.floor(tick/32)%changes.length];
export const freq = midi=>440 * 2**((midi-69)/12);
const clip = x=>Math.max(-1,Math.min(1,x));

import {groove} from './mix.js';
import {fade,RELEASE} from './fade.js';

export function makeInstrument() {
  const ctx = new AudioContext({latencyHint:'interactive'});
  const gain = (v,out)=>{
    const n=ctx.createGain(); n.gain.value=v;
    if(out) n.connect(out);
    return n;
  };
  const volume=gain(.94,ctx.destination), comp=ctx.createDynamicsCompressor();
  comp.threshold.value=-17; comp.ratio.value=5; comp.attack.value=.005;
  comp.release.value=.23; comp.knee.value=10;
  comp.connect(volume);
  const master=gain(.92,comp), returns=gain(0,master);
  // Seeded noise keeps the room and all the short percussion hits reproducible.
  let seed=917;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)*2-1;
  const ir=ctx.createBuffer(2,Math.floor(ctx.sampleRate*2.7),ctx.sampleRate);
  for(let ch=0;ch<2;ch++) {
    const data=ir.getChannelData(ch);
    let lp=0;
    for(let i=0;i<data.length;i++) {
      lp=.6*lp+.4*random();
      data[i]=i>ctx.sampleRate*.024 ? lp*(1-i/data.length)**3 : 0;
    }
  }
  const verb=ctx.createConvolver(); verb.buffer=ir; verb.connect(gain(.43,returns));
  const delay=ctx.createDelay(1);
  delay.delayTime.value=3*STEP/1000;
  const low=ctx.createBiquadFilter(); low.frequency.value=2500;
  delay.connect(low); low.connect(gain(.26,delay)); low.connect(gain(.35,returns));
  const noise=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);
  const data=noise.getChannelData(0);
  for(let i=0;i<data.length;i++) data[i]=random();
  const sends=[.33,.63,.7,.04,.12,.46];
  const effects=sends.map((wet,i)=>{
    const bus=gain(1,master);
    bus.connect(gain(wet,verb));
    if(i===1||i===5) bus.connect(gain(.49,delay));
    return bus;
  });
  // Each entrance has a fresh envelope. Old notes finish quietly on their
  // own bus, even when the player comes straight back into the same field.
  let parts=[];
  const buses=new Map();
  function setParts(next){
    const now=ctx.currentTime;
    // The shared effect returns reach silence only after the last field empties.
    if(!parts.length && next.length)fade(returns.gain,1,now);
    if(parts.length && !next.length)fade(returns.gain,0,now);
    parts=next;
    for(const [z,bus] of buses){
      if(next.some(p=>p.z===z))continue;
      fade(bus.gain,0,now);
      // Cancel hits booked by the look-ahead scheduler that haven't begun.
      for(const [source,at] of bus.sources)if(at>now)source.stop(now);
      setTimeout(()=>bus.disconnect(),(RELEASE+.08)*1000);
      buses.delete(z);
      previous.delete(z);
    }
    for(const {z} of next){
      if(buses.has(z))continue;
      const bus=gain(0,effects[z]);
      bus.sources=new Map();
      buses.set(z,bus);
      fade(bus.gain,1,now);
    }
  }
  function launch(z,source,at,end){
    const {sources}=buses.get(z);
    sources.set(source,at);
    source.onended=()=>sources.delete(source);
    source.start(at);
    source.stop(end);
  }
  function env(dest,t,a,d,v,pan=0) {
    const stereo=ctx.createStereoPanner(); stereo.pan.value=clip(pan);
    stereo.connect(dest);
    const e=gain(0,stereo);
    e.gain.setValueAtTime(0,t);
    e.gain.linearRampToValueAtTime(v,t+a);
    e.gain.exponentialRampToValueAtTime(.00002,t+a+d);
    return e;
  }
  function tone(z,t,midi,amp,dur,attack,pan,partials=[1]) {
    const note=freq(midi);
    for(let i=0;i<partials.length;i++) {
      const val=partials[i];
      if (!val) continue;
      const [mul,str,decay=1]=typeof val==='number'?[i+1,val]:val;
      const osc=ctx.createOscillator();
      osc.frequency.value=note*mul;
      osc.connect(env(buses.get(z),t,attack,dur*decay,amp*str,pan));
      launch(z,osc,t,t+attack+dur*decay+.015);
    }
  }
  function drum(which,t,v,pan,y,entry) {
    if(which===0) {
      const kick=ctx.createOscillator();
      kick.frequency.setValueAtTime(87+75*y,t);
      kick.frequency.exponentialRampToValueAtTime(52,t+.055);
      kick.frequency.exponentialRampToValueAtTime(44,t+.35);
      kick.connect(env(buses.get(4),t,entry ? .038 : .013,.54,v*.45));
      launch(4,kick,t,t+.59);
      return;
    }
    const src=ctx.createBufferSource(), filter=ctx.createBiquadFilter();
    src.buffer=noise;
    filter.type=which===1?'bandpass':'highpass';
    filter.frequency.value=which===1?950+2200*y:3600+6200*y;
    filter.Q.value=which===1?.88:.45;
    src.connect(filter);
    filter.connect(env(buses.get(4),t,entry ? .026 : .009,which===1?.28:.112,v*(which===1?.32:.16),pan));
    launch(4,src,t,t+.32);
    if(which===1) tone(4,t,58,v*.105,.14,entry ? .032 : .006,pan,[1,.32]);
  }
  let running=false, lastTick=-1, previous=new Set();
  function play(tick,t) {
    const [,bass,notes]=chord(tick);
    const s=tick%16, bar=Math.floor(tick/16);
    const level=1/Math.sqrt(Math.max(1,parts.length*.68));
    for(const {z,slot,x,y,key,level:strength} of parts) {
      const entry=!previous.has(key);
      const pan=(x-.5)*.86, v=strength*level*(.64+y*.48);
      const hit=steps=>entry||steps.includes(s);
      const note=(m,a,d,attack,p,partials,offset=0)=>{
        tone(z,t+offset,m,a*v,d,Math.max(attack,(entry ? .105 : .038)+.032*(1-y)),p,partials);
      };
      if(z===0 && hit([[0,6,12],[0,5,10,14],[2,6,9,14]][slot])) {
        const seq=[0,2,1,3,2,0,3,1], k=seq[(Math.floor(s/2)+bar)%8];
        const n=notes[(slot+k)%5]+(slot===2?12:0);
        note(n,.145,1.9,.009,pan,[1,[2,.2+y*.13,.45],[3.01,.065,.2]]);
        note(notes[(slot+k+2)%5],.075,1.35,.012,pan-.13,[1,.12],.024);
      }
      if(z===1 && hit([[0,10],[3,8,14],[2,6,11,15]][slot])) {
        const idx=(bar+slot+Math.floor(s/4))%5;
        note(notes[idx]+12,.093,2.1+y,.006,pan,[1,[2.006,.21,.68],[3.98,.09*y,.27]]);
      }
      if(z===2 && (entry||tick%16===0)) {
        for(let i=0;i<3;i++) {
          const n=notes[slot+i];
          note(n,.069,5.1,.32+y*.18,pan*.5+(i-1)*.19,[1,[1.003,.36],[2,.13*y]]);
        }
      }
      if(z===3 && hit([[0,8],[0,7,11],[0,3,6,10,14]][slot])) {
        const m=bass+((s===7||s===14)?7:s===10||s===11?12:0);
        note(m,.25,slot===0?1.9:1.04,.013,pan*.18,[1,[2,.26+y*.24,.95],[3,.09,.55]]);
      }
      if(z===4) {
        const pattern=groove(s,x,y);
        if(entry && !pattern.length)pattern.push(0);
        for(const d of pattern) {
          drum(d,t,v*(s%4?.6:1)*(d===2?.55:.88),pan*.4,y,entry);
        }
      }
      if(z===5 && (entry||s%[4,3,2][slot]===0)) {
        const k=[0,1,2,4,3,2,1,3][(Math.floor(s/2)+bar+slot)%8];
        note(notes[k]+(slot===2?12:0),.115,.86+y*.65,.004,pan,[1,[2,.38,.53],[3,.14,.38],[4,.08,.23]]);
      }
    }
    previous=new Set(parts.map(p=>p.key));
  }
  function schedule(){
    if(!running || ctx.state!=='running') return;
    const now = Date.now();
    // Bounded catch-up after suspension: never replay missed notes.
    lastTick=Math.max(lastTick,Math.floor((now-45)/STEP)-1);
    while((lastTick+1)*STEP<now+45) {
      const tick=++lastTick, at=tick*STEP+(tick%2?14:0);
      if(at>=now-36) play(tick,ctx.currentTime+Math.max(.006,(at-now)/1000));
    }
  }
  let interval;
  return {
    setParts,
    unlock(){ return ctx.resume(); },
    async start() {
      await ctx.resume();
      if(ctx.state!=="running")throw new Error("Audio is suspended");
      running=true; previous.clear();
      clearInterval(interval);interval=setInterval(schedule,18);
      schedule();
    },
    stop(){
      clearInterval(interval);
      running=false;
      setParts([]);

    }
  };
}
