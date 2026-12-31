import {room,ALIASES} from './room.js';
// Chords, tempo and wall-clock timing match version 1.
// One clock, one chord progression and one mix bus carry the field, the string and every line.
const changes=[
  ['Dmaj9',38,[54,57,61,64,69]],['F♯m7',42,[52,57,61,66,69]],['Gmaj9',43,[54,57,59,62,69]],['Em9',40,[55,59,62,66,71]],
  ['Bm9',35,[50,54,57,61,66]],['A6/9',33,[52,54,59,61,69]],['Gmaj9',43,[50,54,59,62,69]],['Aadd9',33,[52,57,59,61,64]]
];
const BPM=84, STEP=60000/BPM/4, LOOK=110;
const SHAPES=[[.9,0,.22,0],[.5,.55,0,.1],[-.7,.3,.2,0],[.35,-.62,.1,0],[-.9,0,-.2,.08],[.5,.5,.18,0],[-.6,-.42,.1,0],[.8,-.2,0,.14]];
const WHITE='#F6F4FA', PURPLE='#8A4DBD', BRIGHT='#B58BE0', TEAL='#2DD4BF', NIGHT='#130F1C', HAIR='#2A2438', QUIET='#aaabb4';
const NAMES=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const LIFE=48000, FADE_FROM=.5, MAX_MINE=5, MAX_THEIRS=5, N=160, HOLD_MS=520;
const $=id=>document.getElementById(id);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), lerp=(a,b,t)=>a+(b-a)*t;
const freq=m=>440*2**((m-69)/12);
const mq=matchMedia('(prefers-reduced-motion: reduce)');
let rm=mq.matches; mq.addEventListener('change',e=>{rm=e.matches;if(ND){OX.fill(0);OY.fill(0);VX.fill(0);VY.fill(0)}});
const coarse=matchMedia('(pointer: coarse)').matches;

const stage=$('stage'), cv=$('cv'), g=cv.getContext('2d'), fieldCv=$('field');
let W=0,H=0,DPR=1,unit=1,top=72,bot=600,mid=300,A0=40,sigma=5,rspeed=560;

// ---------- pitch ----------
const chordIndex=tick=>Math.floor(tick/32)%changes.length;
const toneCache=new Map();
function tones(ci,lo,hi){
  const key=ci+'/'+lo+'/'+hi; let t=toneCache.get(key);
  if(!t){
    const [,bass,notes]=changes[ci], pcs=new Set([bass%12,...notes.map(n=>n%12)]);
    t=[]; for(let m=lo;m<=hi;m++)if(pcs.has(m%12))t.push(m);
    toneCache.set(key,t);
  }
  return t;
}
const pick=(ci,f,lo,hi)=>{const t=tones(ci,lo,hi);return t[Math.round(clamp(f,0,1)*(t.length-1))]};
const LO=54, HI=86;           // drawn lines: height is pitch
const SLO=45, SHI=81;         // the string: left is low, right is high
const FLO=43, FHI=88;         // the field: right and up are higher, up is brighter
const yFrac=y=>1-(y-top)/(bot-top);

// ---------- sound: one engine for everything ----------
let A=null, soundOn=false, userMuted=false;
function makeAudio(ctx){
  const gain=(v,to)=>{const n=ctx.createGain();n.gain.value=v;if(to)n.connect(to);return n};
  const out=gain(0,ctx.destination);
  // A soft ceiling, so nothing leaves louder than 0.92 however many people play.
  const shaper=ctx.createWaveShaper(),curve=new Float32Array(2049);
  for(let i=0;i<2049;i++){const x=i/1024-1;curve[i]=Math.tanh(1.4*x)/Math.tanh(1.4)*.92}
  shaper.curve=curve;shaper.oversample='2x';shaper.connect(out);
  const comp=ctx.createDynamicsCompressor();
  comp.threshold.value=-20;comp.ratio.value=6;comp.attack.value=.004;comp.release.value=.22;comp.knee.value=12;
  comp.connect(shaper);
  // The whole mix is rounded off above 6 kHz. Nothing here needs to tick.
  const shelf=ctx.createBiquadFilter();shelf.type='highshelf';shelf.frequency.value=5500;shelf.gain.value=-5;shelf.connect(comp);
  const master=gain(.62,shelf);
  let seed=917;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)*2-1;
  const sr=ctx.sampleRate,ir=ctx.createBuffer(2,Math.floor(sr*3),sr);
  for(let ch=0;ch<2;ch++){
    const d=ir.getChannelData(ch);let lp=0;
    for(let i=0;i<d.length;i++){lp=.7*lp+.3*random();d[i]=i>sr*.02?lp*(1-i/d.length)**3:0}
  }
  const verb=ctx.createConvolver();verb.buffer=ir;verb.connect(gain(.5,master));
  const delay=ctx.createDelay(1);delay.delayTime.value=3*STEP/1000;
  const low=ctx.createBiquadFilter();low.frequency.value=2000;
  delay.connect(low);low.connect(gain(.28,delay));low.connect(gain(.32,master));
  const noise=ctx.createBuffer(1,sr/2,sr);
  {const d=noise.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=random()}
  const bus=(wet,echo)=>{const b=gain(1,master);b.connect(gain(wet,verb));if(echo)b.connect(gain(echo,delay));return b};
  const B={field:bus(.4,.3),string:bus(.42,.3),line:bus(.4,.18),chime:bus(.7,.36),pad:bus(.6,0),bass:bus(.1,0),low:bus(.06,0)};
  function tone(b,t,midi,amp,dur,attack,pan,partials){
    const pn=ctx.createStereoPanner();pn.pan.value=clamp(pan,-1,1);pn.connect(b);
    const f=freq(midi);let end=t;
    for(let i=0;i<partials.length;i++){
      const [mul,str,decay=1]=partials[i];
      if(!str||f*mul>5200)continue;           // no partial is allowed into the tick range
      const o=ctx.createOscillator(),e=ctx.createGain();
      o.frequency.value=f*mul;
      e.gain.setValueAtTime(0,t);
      e.gain.linearRampToValueAtTime(amp*str,t+attack);
      e.gain.exponentialRampToValueAtTime(.00003,t+attack+dur*decay);
      o.connect(e);e.connect(pn);
      o.start(t);o.stop(t+attack+dur*decay+.02);
      end=Math.max(end,t+attack+dur*decay+.02);
    }
    if(ctx.state!=='closed'&&typeof setTimeout==='function'&&!(ctx instanceof OfflineAudioContext))setTimeout(()=>pn.disconnect(),(end-ctx.currentTime+.3)*1000);
  }
  function thump(t,f0,f1,amp,dur,attack){
    const o=ctx.createOscillator(),e=ctx.createGain();
    o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(f1,t+dur*.3);
    e.gain.setValueAtTime(0,t);e.gain.linearRampToValueAtTime(amp,t+attack);e.gain.exponentialRampToValueAtTime(.00003,t+attack+dur);
    o.connect(e);e.connect(B.low);o.start(t);o.stop(t+attack+dur+.02);
  }
  return {
    ctx,out,master,
    now:()=>ctx.currentTime+.006,
    // A strike on the field. Higher on the screen is brighter and rings longer.
    strike(t,midi,v,pan,bright,theirs){
      tone(B.field,t,midi,.16*v,1.5+bright*.9,.008,pan,[[1,1],[2,.16+.2*bright,.5],[3.01,.04+.08*bright,.25],[theirs?4:2.006,.1*bright,.7]]);
    },
    pluck(t,midi,v,pan){tone(B.string,t,midi,.19*v,1.9,.008,pan,[[1,1],[2,.3,.5],[3,.12,.3]])},
    lineNote(t,midi,v,pan,s,theirs){
      // Fast strokes are short and plucked. Slow strokes are soft and long.
      if(theirs)tone(B.line,t,midi,.11*v,s===4?2.6:s===2?1.5:.8,s===4?.05:.012,pan,[[1,1],[2.005,.28,.7],[4,.05,.3]]);
      else if(s===1)tone(B.line,t,midi,.125*v,.75,.01,pan,[[1,1],[2,.34,.5],[3,.1,.35]]);
      else if(s===2)tone(B.line,t,midi,.125*v,1.5,.014,pan,[[1,1],[2,.24,.6],[3,.06,.4]]);
      else tone(B.line,t,midi,.12*v,2.9,.07,pan,[[1,1],[1.003,.5],[2,.12,.7]]);
    },
    // What you hear while you are still drawing: quieter and rounder than the real thing.
    preview(t,midi,pan){tone(B.line,t,midi,.05,.55,.02,pan,[[1,1],[2,.12,.5]])},
    chime(t,midi,upper,v,pan){
      const bell=[[1,1],[2.76,.3,.6],[5.4,.09,.3]];
      tone(B.chime,t,midi,.075*v,2.8,.01,pan,bell);
      tone(B.chime,t+.05,upper,.045*v,2.4,.012,-pan,bell);
    },
    pad(t,notes){for(let i=0;i<4;i++)tone(B.pad,t,notes[i],.032,5.4,.55,(i-1.5)*.3,[[1,1],[1.004,.5],[2,.07]])},
    bass(t,midi,v){tone(B.bass,t,midi,.17*v,v>.8?2.3:1,.016,0,[[1,1],[2,.3,.8],[3,.08,.5]])},
    // The soft pulse that keeps time: a low sine, once a beat.
    pulse(t,v){thump(t,84,48,.085*v,.26,.012)},
    // A line landing: a low thud and a soft puff of air, nothing bright.
    land(t,pan){
      thump(t,120,46,.24,.42,.01);
      const src=ctx.createBufferSource(),f=ctx.createBiquadFilter(),e=ctx.createGain(),pn=ctx.createStereoPanner();
      src.buffer=noise;f.type='lowpass';f.frequency.value=1100;f.Q.value=.5;pn.pan.value=clamp(pan,-1,1);
      e.gain.setValueAtTime(0,t);e.gain.linearRampToValueAtTime(.09,t+.02);e.gain.exponentialRampToValueAtTime(.00003,t+.3);
      src.connect(f);f.connect(e);e.connect(pn);pn.connect(B.field);src.start(t);src.stop(t+.34);
    },
    // A line being let go: two soft falling notes.
    letGo(t,hi,lo,pan){
      tone(B.line,t,hi,.075,1.3,.03,pan,[[1,1],[2,.1,.5]]);
      tone(B.line,t+.17,lo,.085,2.2,.04,pan,[[1,1],[1.003,.4],[2,.1,.5]]);
    },
    theirs(t,midi,pan){tone(B.line,t,midi,.05,.9,.03,pan,[[1,1],[2.005,.2,.6]]);tone(B.line,t+.14,midi,.035,.9,.03,pan,[[1,1]])}
  };
}
const audible=()=>A&&soundOn;
const running=()=>A&&soundOn&&A.ctx.state==='running';
function setSound(on){
  if(on){
    if(!A)A=makeAudio(new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'}));
    A.ctx.resume();
    const t=A.ctx.currentTime;A.out.gain.cancelScheduledValues(t);A.out.gain.setTargetAtTime(1,t,.03);
  }else if(A){
    const t=A.ctx.currentTime;A.out.gain.cancelScheduledValues(t);A.out.gain.setTargetAtTime(0,t,.05);
    setTimeout(()=>{if(!soundOn)A.ctx.suspend()},350);
  }
  soundOn=on;
  $('sound').setAttribute('aria-checked',on);$('soundState').textContent=on?'on':'off';
}
const wakeSound=()=>{if(!userMuted&&!soundOn)setSound(true)};
$('sound').addEventListener('click',()=>{userMuted=soundOn;setSound(!soundOn)});
// iOS only unlocks audio on a finished gesture.
addEventListener('pointerup',()=>{if(soundOn&&A&&A.ctx.state!=='running')A.ctx.resume()});

// ---------- the field: a ground of dots (drawn as one batch of points on the GPU) ----------
const VS='attribute vec2 p;attribute float s;attribute vec4 k;uniform vec2 res;uniform float dpr;varying vec4 vk;varying float vs;'+
  'void main(){vec2 q=p/res*2.-1.;gl_Position=vec4(q.x,-q.y,0.,1.);vs=s*dpr;gl_PointSize=vs+1.5;vk=k;}';
const FS='precision mediump float;uniform float soft;varying vec4 vk;varying float vs;'+
  'void main(){vec2 d=abs(gl_PointCoord-.5)*(vs+1.5);float a=clamp(vs*.5-max(d.x,d.y)+.5,0.,1.);'+
  'if(soft>.5){float r=max(0.,1.-length(gl_PointCoord-.5)*2.);a=r*r;}gl_FragColor=vk*a;}';
let gl=null,glp=null,vbuf=null,hbuf=null,flat=null;
function initGL(){
  try{
    gl=fieldCv.getContext('webgl',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'high-performance'});
    if(!gl)throw 0;
    const sh=(type,src)=>{const o=gl.createShader(type);gl.shaderSource(o,src);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw 0;return o};
    const pr=gl.createProgram();
    gl.attachShader(pr,sh(gl.VERTEX_SHADER,VS));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,FS));gl.linkProgram(pr);
    if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw 0;
    gl.useProgram(pr);
    glp={p:gl.getAttribLocation(pr,'p'),s:gl.getAttribLocation(pr,'s'),k:gl.getAttribLocation(pr,'k'),
      res:gl.getUniformLocation(pr,'res'),dpr:gl.getUniformLocation(pr,'dpr'),soft:gl.getUniformLocation(pr,'soft')};
    for(const a of [glp.p,glp.s,glp.k])gl.enableVertexAttribArray(a);
    vbuf=gl.createBuffer();hbuf=gl.createBuffer();
    gl.enable(gl.BLEND);gl.disable(gl.DEPTH_TEST);
  }catch{gl=null}
}
initGL();
if(!gl)flat=fieldCv.getContext('2d',{alpha:false});
fieldCv.addEventListener('webglcontextlost',e=>e.preventDefault());
fieldCv.addEventListener('webglcontextrestored',()=>initGL());
function drawDots(V,n,Hb,nh){
  if(gl){
    gl.viewport(0,0,fieldCv.width,fieldCv.height);
    gl.clearColor(19/255,15/255,28/255,1);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(glp.res,W,H);gl.uniform1f(glp.dpr,DPR);
    const bind=(buf,data,len)=>{
      gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,data.subarray(0,len*7),gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(glp.p,2,gl.FLOAT,false,28,0);gl.vertexAttribPointer(glp.s,1,gl.FLOAT,false,28,8);gl.vertexAttribPointer(glp.k,4,gl.FLOAT,false,28,12);
    };
    if(nh){bind(hbuf,Hb,nh);gl.uniform1f(glp.soft,1);gl.blendFunc(gl.ONE,gl.ONE);gl.drawArrays(gl.POINTS,0,nh)}
    bind(vbuf,V,n);gl.uniform1f(glp.soft,0);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.drawArrays(gl.POINTS,0,n);
    return;
  }
  const f=flat;
  f.setTransform(DPR,0,0,DPR,0,0);f.globalAlpha=1;f.fillStyle=NIGHT;f.fillRect(0,0,W,H);
  let style='';
  for(let i=0;i<n;i++){
    const o=i*7,a=V[o+6];if(a<.02)continue;
    const st='rgb('+((V[o+3]/a*15+.5|0)*17)+','+((V[o+4]/a*15+.5|0)*17)+','+((V[o+5]/a*15+.5|0)*17)+')';
    if(st!==style)f.fillStyle=style=st;
    f.globalAlpha=a;
    const sz=V[o+2];f.fillRect(V[o]-sz*.5,V[o+1]-sz*.5,sz,sz);
  }
}
const HMAX=4000;
let pitch=12,gx=0,gy=0,ND=0,gox=0,goy=0,dot=8;
let X0,Y0,OX,OY,VX,VY,TX,TY,TD,TC,GM,GT,GK,IN,VB,HB,colY,colE;
function grid(){
  pitch=Math.max(W<=700?10.5:11.5,Math.sqrt(W*H/9500));
  gx=Math.floor(W/pitch);gy=Math.floor(H/pitch);ND=gx*gy;
  gox=(W-gx*pitch)/2+pitch/2;goy=(H-gy*pitch)/2+pitch/2;dot=pitch*.72;
  const F=()=>new Float32Array(ND);
  X0=F();Y0=F();OX=F();OY=F();VX=F();VY=F();TX=F();TY=F();TD=F();GM=F();GT=F();GK=F();
  TC=new Uint8Array(ND);IN=new Uint8Array(ND);VB=new Float32Array(ND*7);HB=new Float32Array(HMAX*7);
  colY=new Float32Array(gx);colE=new Float32Array(gx);
  for(let r=0;r<gy;r++)for(let q=0;q<gx;q++){
    const i=r*gx+q;X0[i]=gox+q*pitch;Y0[i]=goy+r*pitch;IN[i]=q>0&&q<gx-1&&r>0&&r<gy-1?1:0;
  }
}
// Light the dots near a point. who: 0 you, 1 someone else, 2 a crossing.
function glowAt(x,y,rad,amt,who){
  const G=who===2?GK:who?GT:GM,n=Math.ceil(rad*2/pitch),r2=rad*rad;
  const q0=Math.round((x-gox)/pitch),r0=Math.round((y-goy)/pitch);
  for(let r=Math.max(0,r0-n);r<=Math.min(gy-1,r0+n);r++)for(let q=Math.max(0,q0-n);q<=Math.min(gx-1,q0+n);q++){
    const i=r*gx+q,ax=X0[i]-x,ay=Y0[i]-y,v=amt*Math.exp(-(ax*ax+ay*ay)/r2);
    if(v>G[i])G[i]=v;
  }
}
// Push the dots near a point outwards, as a kick they recover from.
function kickAt(x,y,rad,power){
  if(rm)return;
  const n=Math.ceil(rad*2/pitch),r2=rad*rad,q0=Math.round((x-gox)/pitch),r0=Math.round((y-goy)/pitch);
  for(let r=Math.max(0,r0-n);r<=Math.min(gy-1,r0+n);r++)for(let q=Math.max(0,q0-n);q<=Math.min(gx-1,q0+n);q++){
    const i=r*gx+q,ax=X0[i]-x,ay=Y0[i]-y,d2=ax*ax+ay*ay,d=Math.sqrt(d2)||1,f=power*Math.exp(-d2/r2)/d;
    VX[i]+=ax*f;VY[i]+=ay*f;
  }
}
const who01=o=>o==='me'?0:1;
let ripples=[];   // {x,y,t0,strength,life,who}
const MAXR=20,rx=new Float32Array(MAXR),ry=new Float32Array(MAXR),rR=new Float32Array(MAXR),rw=new Float32Array(MAXR),
  rA=new Float32Array(MAXR),rin=new Float32Array(MAXR),rout=new Float32Array(MAXR),ro=new Uint8Array(MAXR);
const CF=[[169,162,191],[164,109,232],[45,212,191],[232,218,250]].map(v=>v.map(n=>n/255));
let drags=[];     // moving hands this frame: {x,y,vx,vy,r2,gain,glow,who}
function field(dt,now){
  // 1. Every landed line presses a furrow into the dots beside it, and its playhead presses deeper.
  TX.fill(0);TY.fill(0);TD.fill(0);
  const r2=(pitch*1.25)**2;
  for(const l of lines){
    if(now<l.landAt)continue;
    const a=lineAlpha(l,now);if(a<=0)continue;
    const theirs=who01(l.owner),stepj=Math.max(1,Math.round(pitch*.7/l.sp)),[j0,j1]=span(l,now);
    for(let j=j0;j<=j1;j+=stepj){
      const x=l.px[j],y=l.py[j],nxl=l.nx[j],nyl=l.ny[j];
      const q0=Math.round((x-gox)/pitch),r0=Math.round((y-goy)/pitch);
      for(let r=r0-2;r<=r0+2;r++){
        if(r<0||r>=gy)continue;
        for(let q=q0-2;q<=q0+2;q++){
          if(q<0||q>=gx)continue;
          const i=r*gx+q,ax=X0[i]-x,ay=Y0[i]-y,w=Math.exp(-(ax*ax+ay*ay)/r2)*a;
          if(w>TD[i]){TD[i]=w;const s=ax*nxl+ay*nyl<0?-1:1,d=pitch*.4*w;TX[i]=nxl*s*d;TY[i]=nyl*s*d;TC[i]=theirs}
        }
      }
    }
    const h=head(l,now);
    if(h.da>0&&!l.kill){
      const p=pointAt(l,h.pos),rad=pitch*2.3,n=3,rr=rad*rad;
      glowAt(p.x,p.y,rad,.85*a*h.da,theirs);
      const q0=Math.round((p.x-gox)/pitch),r0=Math.round((p.y-goy)/pitch);
      for(let r=Math.max(0,r0-n);r<=Math.min(gy-1,r0+n);r++)for(let q=Math.max(0,q0-n);q<=Math.min(gx-1,q0+n);q++){
        const i=r*gx+q,ax=X0[i]-p.x,ay=Y0[i]-p.y,d2=ax*ax+ay*ay,d=Math.sqrt(d2)||1,f=pitch*.75*a*h.da*Math.exp(-d2/rr)/d;
        TX[i]+=ax*f;TY[i]+=ay*f;
      }
    }
  }
  // 2. Ripples from strikes.
  let nr=0;
  ripples=ripples.filter(r=>(now-r.t0)/1000<r.life);
  for(const r of ripples){
    const age=(now-r.t0)/1000;if(age<0||nr>=MAXR)continue;
    const fade=1-age/r.life;
    if(rm){
      const w=pitch*(3+5*r.strength);
      rx[nr]=r.x;ry[nr]=r.y;rR[nr]=0;rw[nr]=w;rA[nr]=r.strength*fade*fade*.9;rin[nr]=-1;rout[nr]=(2.4*w)**2;
    }else{
      const R=rspeed*age,w=pitch*(1.3+age*1.3);
      rx[nr]=r.x;ry[nr]=r.y;rR[nr]=R;rw[nr]=w;
      rA[nr]=Math.min(1.3,r.strength*1.4)*fade**1.6/(1+R/(520*unit));
      const a=R-4.6*w;rin[nr]=a>0?a*a:-1;rout[nr]=(R+2.2*w)**2;
    }
    ro[nr]=r.who;nr++;
  }
  // 3. The string, seen by the dots under it.
  for(let q=0;q<gx;q++){
    const x=gox+q*pitch,f=clamp(x/W,0,1)*N,i=Math.min(N-1,Math.floor(f)),t=f-i;
    colY[q]=lerp(rest[i]+u[i],rest[i+1]+u[i+1],t);
    colE[q]=Math.min(1,Math.abs(lerp(u[i],u[i+1],t))/(15*unit));
  }
  const beatF=now/STEP/4,bf=beatF-Math.floor(beatF),pulse=rm?0:Math.exp(-bf*4.4)*(Math.floor(beatF)%4===0?1:.6);
  const sweep=((now/STEP/32)%1)*(W+H*.5+500)-250;
  const phys=!rm,K=170,KC=150,C=8.5,dec=Math.exp(-dt*3.1),decK=Math.exp(-dt*1.7);
  const nd=drags.length,sr2=(pitch*1.5)**2,disp=pitch*1.1,grow=pitch*.42;
  const [[RR,RG,RB],[MR,MG,MB],[TR,TG,TB],[KR,KG,KB]]=CF;
  let nh=0,lit=0;
  for(let i=0;i<ND;i++){
    const x0=X0[i],y0=Y0[i];
    let eM=GM[i]*=dec,eT=GT[i]*=dec,eK=GK[i]*=decK,eW=0,dx=0,dy=0;
    if(phys){
      let ox=OX[i],oy=OY[i],vx=VX[i],vy=VY[i],lx=0,ly=0;
      if(IN[i]){lx=(OX[i-1]+OX[i+1]+OX[i-gx]+OX[i+gx])*.25-ox;ly=(OY[i-1]+OY[i+1]+OY[i-gx]+OY[i+gx])*.25-oy}
      for(let k=0;k<nd;k++){
        const D=drags[k],ax=x0-D.x,ay=y0-D.y,d2=ax*ax+ay*ay;
        if(d2>D.r2*5)continue;
        const f=Math.exp(-d2/D.r2);
        vx+=D.vx*f*dt*D.gain;vy+=D.vy*f*dt*D.gain;
        if(D.who===0)eW=Math.max(eW,f*D.glow);else eT=Math.max(eT,f*D.glow);
      }
      vx+=(K*(TX[i]-ox)+KC*lx-C*vx)*dt;vy+=(K*(TY[i]-oy)+KC*ly-C*vy)*dt;
      ox+=vx*dt;oy+=vy*dt;
      OX[i]=ox;OY[i]=oy;VX[i]=vx;VY[i]=vy;dx=ox;dy=oy;
    }else for(let k=0;k<nd;k++){
      const D=drags[k],ax=x0-D.x,ay=y0-D.y,d2=ax*ax+ay*ay;
      if(d2<D.r2*5){const f=Math.exp(-d2/D.r2);if(D.who===0)eW=Math.max(eW,f*D.glow);else eT=Math.max(eT,f*D.glow)}
    }
    for(let k=0;k<nr;k++){
      const ax=x0-rx[k],ay=y0-ry[k],d2=ax*ax+ay*ay;
      if(d2<rin[k]||d2>rout[k])continue;
      const d=Math.sqrt(d2),s=(d-rR[k])/rw[k],s2=s+2.5,a=rA[k]*(Math.exp(-s*s)+.4*Math.exp(-s2*s2));
      if(d>.01&&!rm){const p=a*disp/d;dx+=ax*p;dy+=ay*p}
      if(ro[k]===0)eM+=a;else if(ro[k]===1)eT+=a;else eK+=a;
    }
    const td=TD[i];if(td>0){if(TC[i])eT+=td*.3;else eM+=td*.3}
    const q=i%gx,sd=y0-colY[q];let eS=0;
    if(sd>-pitch*4&&sd<pitch*4){
      const hgt=Math.exp(-sd*sd/sr2);eS=hgt*(.2+.8*colE[q]);
      if(!rm)dy+=(sd<0?-1:1)*hgt*pitch*.28;
    }
    let al=.17+pulse*.04;
    const uu=x0+y0*.5-sweep;if(uu>-240&&uu<240&&!rm)al+=.07*Math.exp(-uu*uu/9000);
    eM=Math.min(1,eM+eS*.75);eT=Math.min(1,eT);
    const hk=Math.min(1,eK+Math.min(eM,eT)*1.6),E=eM+eT+hk;
    al=Math.min(1,al*(1-.7*Math.min(1,E))+eW*.42);
    const sz=dot*.27+grow*Math.min(1.5,E)+grow*.55*eW;
    let r=RR*al,gg=RG*al,b=RB*al,a=al;
    if(eM>.03){const k=1-eM;r=r*k+MR*eM;gg=gg*k+MG*eM;b=b*k+MB*eM;a=a*k+eM}
    if(eT>.03){const k=1-eT;r=r*k+TR*eT;gg=gg*k+TG*eT;b=b*k+TB*eT;a=a*k+eT}
    if(hk>.03){const k=1-hk;r=r*k+KR*hk;gg=gg*k+KG*hk;b=b*k+KB*hk;a=a*k+hk}
    const o=i*7;
    VB[o]=x0+dx;VB[o+1]=y0+dy;VB[o+2]=sz;VB[o+3]=r;VB[o+4]=gg;VB[o+5]=b;VB[o+6]=a;
    const glow=Math.max(eM,eT,hk);lit+=glow;
    if(glow>.42&&nh<HMAX){
      const h=nh*7,k=(glow-.3)*.3;nh++;
      HB[h]=x0+dx;HB[h+1]=y0+dy;HB[h+2]=sz*4;HB[h+3]=r*k;HB[h+4]=gg*k;HB[h+5]=b*k;HB[h+6]=0;
    }
  }
  fieldLit=lit;
  drawDots(VB,ND,HB,nh);
}
let fieldLit=0;

// ---------- the string ----------
const u=new Float32Array(N+1), vel=new Float32Array(N+1), rest=new Float32Array(N+1), tmp=new Float32Array(N+1);
const ghosts=[0,1,2,3].map(()=>new Float32Array(N+1));let ghostAt=0;
const wNow=[0,0,0,0];
let energy=0, born=performance.now();
const restTarget=(ci,f)=>{let y=0;const s=SHAPES[ci];for(let k=0;k<4;k++)y+=s[k]*Math.sin((k+1)*Math.PI*f);return mid+A0*y};
function stringY(x){
  const f=clamp(x/W,0,1)*N,i=Math.min(N-1,Math.floor(f)),q=f-i;
  return lerp(rest[i]+u[i],rest[i+1]+u[i+1],q);
}
function bump(f,amp,width=1){
  const c=f*N,s=sigma*width,k=rm?.22:1;
  for(let i=1;i<N;i++){const d=(i-c)/s;if(d>-4&&d<4)u[i]+=amp*k*Math.exp(-d*d)}
}
function physics(dt,now){
  const ci=chordIndex(now/STEP),tgt=SHAPES[ci],ease=1-Math.exp(-dt/(rm?2.2:.8));
  const bar=(now/STEP/16)%1, breathe=rm?1:1+.07*Math.sin(bar*2*Math.PI);
  for(let k=0;k<4;k++)wNow[k]+=(tgt[k]-wNow[k])*ease;
  for(let i=0;i<=N;i++){
    const f=i/N;let y=0;
    for(let k=0;k<4;k++)y+=(wNow[k]*breathe+(rm?0:.05*Math.sin(now*.00045*(k+1)+k*2.1)))*Math.sin((k+1)*Math.PI*f);
    rest[i]=mid+A0*y;
  }
  const h=1/240,c2=(N/1.25)**2,damp=Math.exp(-(rm?7:1.05)*h);
  let steps=Math.min(14,Math.round(dt/h));
  while(steps-->0){
    for(let i=1;i<N;i++)vel[i]+=c2*(u[i-1]-2*u[i]+u[i+1])*h;
    for(let i=1;i<N;i++)tmp[i]=vel[i]+.06*(vel[i-1]-2*vel[i]+vel[i+1]);
    for(let i=1;i<N;i++){vel[i]=tmp[i]*damp;u[i]+=vel[i]*h}
  }
  let e=0;for(let i=1;i<N;i++)e+=Math.abs(u[i]);
  energy=clamp(e/N/(9*unit),0,1);
}

// ---------- lines ----------
let lines=[], crossings=[], fx=[], vq=[], aq=[], toasts=[], lineId=0, hoverLine=null, picked=null, removed=0, refused=0, landed=0;
const lineAlpha=(l,now)=>{
  const q=(now-l.born)/LIFE;
  let a=q<FADE_FROM?1:1-(q-FADE_FROM)/(1-FADE_FROM);
  if(l.kill)a=Math.min(a,l.killFrom*(1-((now-l.kill)/l.killDur)**2));
  return clamp(a,0,1);
};
const isLive=(l,now)=>!l.kill&&now>=l.landAt&&lineAlpha(l,now)>0;
// Where the tune is on the line right now.
function head(l,now){
  if(now<l.landAt)return {pos:0,da:0};
  const p=((now/STEP-l.t0)%l.loop)/l.s,last=l.n-1;
  if(p<=last)return {pos:(rm?Math.floor(p):p)/last*l.L,da:1};
  if(rm)return {pos:0,da:0};
  const q=(p-last)/(l.loop/l.s-last);
  return q<.5?{pos:l.L,da:1-q*2}:{pos:0,da:(q-.5)*2};
}
// A line that has been let go draws back from both ends towards its middle.
function span(l,now){
  if(!l.letGo)return [0,l.m-1];
  const q=clamp((now-l.kill)/l.killDur,0,1),e=q*q*(3-2*q)*.5,a=l.L*e,b=l.L*(1-e);
  let j0=0,j1=l.m-1;while(j0<j1&&l.cum[j0]<a)j0++;while(j1>j0&&l.cum[j1]>b)j1--;
  return [j0,j1];
}
function layout(l){
  const m=l.m;let L=0;l.cum[0]=0;
  for(let j=0;j<m;j++){l.px[j]=l.nu[j]*W;l.py[j]=l.nv[j]*H}
  for(let j=1;j<m;j++){L+=Math.hypot(l.px[j]-l.px[j-1],l.py[j]-l.py[j-1]);l.cum[j]=L}
  l.L=L||1;l.sp=l.L/(m-1);
  for(let j=0;j<m;j++){
    const a=Math.max(0,j-1),b=Math.min(m-1,j+1),dx=l.px[b]-l.px[a],dy=l.py[b]-l.py[a],d=Math.hypot(dx,dy)||1;
    l.nx[j]=-dy/d;l.ny[j]=dx/d;
  }
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(let j=0;j<m;j++){x0=Math.min(x0,l.px[j]);x1=Math.max(x1,l.px[j]);y0=Math.min(y0,l.py[j]);y1=Math.max(y1,l.py[j])}
  l.box=[x0,y0,x1,y1];
}
function pointAt(l,pos){
  pos=clamp(pos,0,l.L);let lo=0,hi=l.m-1;
  while(hi-lo>1){const md=(lo+hi)>>1;if(l.cum[md]<=pos)lo=md;else hi=md}
  const sp=l.cum[hi]-l.cum[lo]||1,q=(pos-l.cum[lo])/sp;
  return {x:lerp(l.px[lo],l.px[hi],q),y:lerp(l.py[lo],l.py[hi],q),nx:l.nx[lo],ny:l.ny[lo],j:lo};
}
const stepOf=(l,pos)=>Math.round(pos/l.L*(l.n-1));
function nearest(l,x,y){
  let best=1e12,bj=0;
  for(let j=0;j<l.m;j++){const dx=l.px[j]-x,dy=l.py[j]-y,d=dx*dx+dy*dy;if(d<best){best=d;bj=j}}
  return {d:Math.sqrt(best),j:bj};
}
// The line under a pointer: the nearest one, with yours winning a near tie.
function hit(x,y,reach){
  let mine=null,theirs=null;
  for(const l of lines){
    if(l.kill)continue;
    const b=l.box;if(x<b[0]-reach||x>b[2]+reach||y<b[1]-reach||y>b[3]+reach)continue;
    const n=nearest(l,x,y);if(n.d>reach)continue;
    if(l.owner==='me'){if(!mine||n.d<mine.d)mine={l,...n}}else if(!theirs||n.d<theirs.d)theirs={l,...n};
  }
  return mine&&theirs?(mine.d<=theirs.d+8?mine:theirs):mine||theirs;
}
function makeLine(owner,raw){
  if(raw.length<2)return null;
  const sp=5*Math.max(.8,unit);let P=[[raw[0].x,raw[0].y]],carry=0;
  for(let i=1;i<raw.length;i++){
    let ax=raw[i-1].x,ay=raw[i-1].y;const bx=raw[i].x,by=raw[i].y;let d=Math.hypot(bx-ax,by-ay);
    while(carry+d>=sp){const q=(sp-carry)/d;ax=lerp(ax,bx,q);ay=lerp(ay,by,q);P.push([ax,ay]);d=Math.hypot(bx-ax,by-ay);carry=0}
    carry+=d;
  }
  P.push([raw.at(-1).x,raw.at(-1).y]);
  for(let pass=0;pass<3;pass++){
    const Q=P.map(p=>p.slice());
    for(let i=1;i<P.length-1;i++){Q[i][0]=(P[i-1][0]+2*P[i][0]+P[i+1][0])/4;Q[i][1]=(P[i-1][1]+2*P[i][1]+P[i+1][1])/4}
    P=Q;
  }
  const m=P.length;let L=0;for(let i=1;i<m;i++)L+=Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]);
  if(m<4||L<44*unit)return null;
  const dur=Math.max(80,raw.at(-1).t-raw[0].t), speed=L/dur/unit;
  const s=speed>1?1:speed>.36?2:4;
  const n=clamp(Math.round(L/(56*unit))+1,2,Math.min(16,32/s));
  const loop=n*s<=8?8:n*s<=16?16:32;
  // It is released now and lands on the next beat.
  const now=Date.now();let t0=Math.ceil((now+130)/STEP);while(t0%4)t0++;
  const l={id:++lineId,key:1+Math.floor(Math.random()*65535),owner,m,n,s,loop,made:now,t0,landAt:t0*STEP,born:t0*STEP,kill:0,killFrom:1,killDur:1400,letGo:false,hot:0,tw:[],sx:[],
    width:s===1?1.7:s===2?2.3:3.1,sp:5,
    nu:new Float32Array(m),nv:new Float32Array(m),px:new Float32Array(m),py:new Float32Array(m),
    cum:new Float32Array(m),nx:new Float32Array(m),ny:new Float32Array(m),X:new Float32Array(m),Y:new Float32Array(m),fr:[],L:1,box:null};
  for(let j=0;j<m;j++){l.nu[j]=P[j][0]/W;l.nv[j]=P[j][1]/H}
  layout(l);
  for(let i=0;i<n;i++)l.fr.push(clamp(yFrac(pointAt(l,l.L*i/(n-1)).y),0,1));
  return l;
}
// Heights travel as pitch, so a phone and a desktop hear the same tune.
const yFrom=f=>bot-f*(bot-top);
function packLine(l){
  const pts=[];
  for(let k=0;k<16;k++){const p=pointAt(l,l.L*k/15);pts.push([p.x/W,yFrac(p.y)])}
  return {key:l.key,t0:l.t0,n:l.n,s:l.s,pts};
}
function lineFrom(owner,d){
  const m=91,P=d.pts.map(([x,y])=>[x*W,yFrom(y)]),at=i=>P[clamp(i,0,P.length-1)];
  const loop=d.n*d.s<=8?8:d.n*d.s<=16?16:32,made=Date.now();
  const l={id:++lineId,key:d.key,owner,m,n:d.n,s:d.s,loop,made:Math.min(made,d.t0*STEP-1),t0:d.t0,landAt:d.t0*STEP,born:d.t0*STEP,kill:0,killFrom:1,killDur:1400,letGo:false,hot:0,tw:[],sx:[],
    width:d.s===1?1.7:d.s===2?2.3:3.1,sp:5,
    nu:new Float32Array(m),nv:new Float32Array(m),px:new Float32Array(m),py:new Float32Array(m),
    cum:new Float32Array(m),nx:new Float32Array(m),ny:new Float32Array(m),X:new Float32Array(m),Y:new Float32Array(m),fr:[],L:1,box:null};
  for(let j=0;j<m;j++){
    // Catmull-Rom through the sixteen points
    const f=j/(m-1)*(P.length-1),i=Math.min(P.length-2,Math.floor(f)),t=f-i,[a,b,c,e]=[at(i-1),at(i),at(i+1),at(i+2)];
    const cr=k=>.5*(2*b[k]+(c[k]-a[k])*t+(2*a[k]-5*b[k]+4*c[k]-e[k])*t*t+(3*b[k]-a[k]-3*c[k]+e[k])*t*t*t);
    l.nu[j]=cr(0)/W;l.nv[j]=cr(1)/H;
  }
  layout(l);
  for(let i=0;i<l.n;i++)l.fr.push(clamp(yFrac(pointAt(l,l.L*i/(l.n-1)).y),0,1));
  return l;
}
function stringCrossings(l,ci){
  l.sx=[];let prev=0;
  for(let j=0;j<l.m;j++){
    const d=l.py[j]-restTarget(ci,l.px[j]/W),sg=d<0?-1:1;
    if(j&&sg!==prev&&l.sx.length<3){const i=stepOf(l,l.cum[j]);if(!l.sx.some(c=>c.i===i))l.sx.push({i,x:l.px[j]})}
    prev=sg;
  }
}
function intersect(a,b){
  const A1=a.box,B1=b.box;if(A1[0]>B1[2]||B1[0]>A1[2]||A1[1]>B1[3]||B1[1]>A1[3])return [];
  const found=[],K=2;
  for(let i=0;i+K<a.m;i+=K){
    const x1=a.px[i],y1=a.py[i],x2=a.px[i+K],y2=a.py[i+K];
    for(let j=0;j+K<b.m;j+=K){
      const x3=b.px[j],y3=b.py[j],x4=b.px[j+K],y4=b.py[j+K];
      const den=(x1-x2)*(y3-y4)-(y1-y2)*(x3-x4);if(Math.abs(den)<1e-6)continue;
      const t=((x1-x3)*(y3-y4)-(y1-y3)*(x3-x4))/den, w=((x1-x3)*(y1-y2)-(y1-y3)*(x1-x2))/den;
      if(t<0||t>=1||w<0||w>=1)continue;
      const x=x1+t*(x2-x1),y=y1+t*(y2-y1);
      if(found.length>=4||found.some(c=>Math.hypot(c.x*W-x,c.y*H-y)<26*unit))continue;
      found.push({a,b,x:x/W,y:y/H,ja:i+Math.round(t*K),jb:j+Math.round(w*K),hit:0,tick:-1,born:Math.max(a.landAt,b.landAt)});
    }
  }
  return found;
}
function addLine(l){
  if(!l)return null;
  const same=lines.filter(o=>o.owner===l.owner&&!o.kill), cap=l.owner==='me'?MAX_MINE:MAX_THEIRS;
  if(l.owner==='me'&&same.length>=cap)killLine(same[0]);
  stringCrossings(l,chordIndex(l.t0));
  for(const o of lines)if(o.owner!==l.owner&&!o.kill)crossings.push(...intersect(l,o));
  lines.push(l);
  if(l.owner==='me')share();
  presence();
  return l;
}
function killLine(l,dur=1400){if(l.kill)return;const now=Date.now();l.killFrom=lineAlpha(l,now);l.killDur=dur;l.kill=now;if(hoverLine===l)hoverLine=null;if(picked===l)picked=null}
function twang(l,i,amp){
  if(rm)return;
  if(i<0){for(let k=0;k<l.n;k++)l.tw.push({pos:l.L*k/(l.n-1),t:Date.now()+k*14,amp:amp*.5});return}
  l.tw.push({pos:typeof i==='number'?l.L*i/(l.n-1):i.pos,t:Date.now(),amp});
}
const liveCrossings=()=>{const now=Date.now();return crossings.filter(c=>isLive(c.a,now)&&isLive(c.b,now))};
const say=t=>{$('sr').textContent=t};
// Removing: only its owner may let a line go. It draws back to its middle and sighs.
function letGo(l){
  if(l.kill)return;
  const now=Date.now(),ci=chordIndex(now/STEP),mp=pointAt(l,l.L/2);
  if(audible()&&now>=l.landAt){
    const ns=l.fr.map(f=>pick(ci,f,LO,HI));
    A.letGo(A.now(),Math.max(...ns),Math.min(...ns)-(Math.min(...ns)>60?12:0),panOf(mp.x));
  }
  l.letGo=true;killLine(l,1150);twang(l,-1,1.6);
  removed++;say('Line removed.');presence();share();
}
// A visitor's line stays. It answers quietly and says whose it is.
function refuse(l,x,y){
  const now=Date.now(),n=nearest(l,x,y),i=stepOf(l,l.cum[n.j]);
  twang(l,{pos:l.cum[n.j]},1.1);glowAt(l.px[n.j],l.py[n.j],pitch*2.4,.8,1);
  if(audible())A.theirs(A.now(),pick(chordIndex(now/STEP),l.fr[i],LO,HI),panOf(x));
  toasts=toasts.filter(t=>t.text!=="That one's theirs");
  toasts.push({x:l.px[n.j],y:l.py[n.j],t:now,dur:1900,text:"That one's theirs",col:TEAL});
  refused++;say("That line belongs to someone else. Only they can remove it.");
}
const removeOrRefuse=(l,x,y)=>l.owner==='me'?letGo(l):refuse(l,x,y);

// ---------- gestures made by anyone ----------
const colour=who=>who==='me'?BRIGHT:TEAL;
const panOf=x=>(x/W-.5)*1.1;
const tickAfter=ms=>Math.max(lastTick+1,Math.ceil(ms/STEP));
// One strike: a note now, a ripple through the dots, and an answer in key from the string and each line the ripple reaches.
function strike(who,x,y,strength){
  const now=Date.now(),ci=chordIndex(now/STEP),bright=clamp(yFrac(y),0,1),w=who01(who);
  const m=pick(ci,.6*x/W+.4*bright,FLO,FHI);
  if(audible())A.strike(A.now(),m,.6+.5*strength,panOf(x),bright,w);
  if(who==='me'){joined=true;net.strike(x/W,yFrac(y))}
  ripples.push({x,y,t0:now,strength,life:1+strength*1.1,who:w});if(ripples.length>MAXR)ripples.shift();
  glowAt(x,y,pitch*(2.4+2*strength),1,w);
  fx.push({k:'ring',x,y,t:now,dur:520,r0:3,r1:(16+16*strength)*unit,col:colour(who),w:1.8});
  const reach=d=>strength*Math.exp(-d/(430*unit));
  // the string
  const sy=stringY(x),ds=Math.abs(y-sy),as=reach(ds),dir=y<sy?-1:1;
  if(ds<44*unit)bump(x/W,dir*(24+26*strength)*unit);
  if(as>.16){
    const tk=tickAfter(now+ds/rspeed*1000);
    aq.push({tick:tk,fn:(t,at)=>{
      if(t!==null)A.pluck(t,pick(chordIndex(tk),x/W,SLO,SHI),.25+.5*as,panOf(x));
      see(at,()=>{if(ds>=44*unit)bump(x/W,dir*(8+26*as)*unit);fx.push({k:'ring',x,y:stringY(x),t:Date.now(),dur:480,r0:3,r1:(10+16*as)*unit,col:BRIGHT,w:1.3})});
    }});
  }
  // the lines
  const cands=[];
  for(const l of lines){if(!isLive(l,now))continue;const n=nearest(l,x,y),a=reach(n.d)*lineAlpha(l,now);if(a>.16)cands.push({l,a,...n})}
  cands.sort((p,q)=>p.d-q.d);
  for(const c of cands.slice(0,4)){
    const {l,j,a,d}=c,tk=tickAfter(now+d/rspeed*1000),i=stepOf(l,l.cum[j]);
    aq.push({tick:tk,fn:(t,at)=>{
      if(l.kill)return;
      if(t!==null)A.lineNote(t,pick(chordIndex(tk),l.fr[i],LO,HI),.3+.55*a,panOf(l.px[j]),l.s,l.owner!=='me');
      see(at,()=>{twang(l,{pos:l.cum[j]},.7+1.3*a);glowAt(l.px[j],l.py[j],pitch*2.6,.5+.5*a,who01(l.owner));
        fx.push({k:'ring',x:l.px[j],y:l.py[j],t:Date.now(),dur:420,r0:3,r1:(10+12*a)*unit,col:colour(l.owner),w:1.2})});
    }});
  }
}
let lastStrum=0;
function strum(x0,y0,x1,y1,dt,who){
  // Passing a pointer across the string sets it off, harder when faster.
  const a=y0-stringY(x0),b=y1-stringY(x1);
  if(a*b>=0||(a===0&&b===0))return false;
  const now=Date.now();if(now-lastStrum<70)return false;lastStrum=now;
  const sp=clamp(Math.abs(y1-y0)/Math.max(8,dt)/unit,.15,2.4),x=lerp(x0,x1,Math.abs(a)/(Math.abs(a)+Math.abs(b)));
  bump(x/W,(b>0?1:-1)*(7+13*sp)*unit);
  if(audible())A.pluck(A.now(),pick(chordIndex(now/STEP),x/W,SLO,SHI),.2+.22*sp,panOf(x));
  return true;
}
let lastHarp=0;
function harp(st,x,y,who){
  // While a line is being drawn you hear a soft preview of each new height.
  const ci=chordIndex(Date.now()/STEP),m=pick(ci,yFrac(y),LO,HI);
  if(m===st.note)return;
  st.note=m;const now=Date.now();
  if(now-lastHarp<60)return;lastHarp=now;
  if(audible())A.preview(A.now(),m,panOf(x));
  glowAt(x,y,pitch*1.7,.7,who01(who));
}

// ---------- the clock ----------
let lastTick=-1;
const see=(at,fn)=>vq.push({at,fn});
function schedule(){
  const now=Date.now();
  lastTick=Math.max(lastTick,Math.floor((now-60)/STEP)-1);
  while((lastTick+1)*STEP<now+LOOK){
    const tick=++lastTick,at=tick*STEP;
    if(at>=now-40)playTick(tick,at,now);
  }
  if(aq.length)aq=aq.filter(e=>e.tick>lastTick);
}
function playTick(tick,at,now){
  const s=tick%16,ci=chordIndex(tick),[,bass,notes]=changes[ci];
  const t=running()?A.ctx.currentTime+Math.max(.006,(at-now)/1000):null;
  if(s%4===0){see(at,()=>beat(s/4,ci));if(t!==null)A.pulse(t,s===0?1:s===8?.75:.5)}
  if(tick%32===0)see(at,()=>{for(const l of lines)stringCrossings(l,ci)});
  if(s===0||s===10){
    if(t!==null)A.bass(t,bass,s?.55:1);
    // Each bass note sends a pulse down the string from the left.
    see(at,()=>{if(!rm)bump(.03,(s?-8:13)*unit,.8)});
  }
  if(s===0&&t!==null)A.pad(t,notes);
  for(const e of aq)if(e.tick===tick)e.fn(t,at);
  const live=lines.filter(l=>tick>=l.t0&&!l.kill&&lineAlpha(l,at)>0);
  const level=1/Math.sqrt(Math.max(1,live.length*.55));
  for(const l of live){
    const theirs=l.owner!=='me';
    if(tick===l.t0){
      // Landing.
      const mp=pointAt(l,l.L/2);
      if(t!==null)A.land(t,panOf(mp.x));
      see(at,()=>{
        landed++;twang(l,-1,1.8);
        const sj=Math.max(1,Math.round(pitch/l.sp));
        for(let j=0;j<l.m;j+=sj){glowAt(l.px[j],l.py[j],pitch*1.9,1,who01(l.owner));kickAt(l.px[j],l.py[j],pitch*2.2,150*unit)}
        fx.push({k:'ring',x:l.px[0],y:l.py[0],t:Date.now(),dur:600,r0:3,r1:26*unit,col:colour(l.owner),w:1.6});
        if(l.owner==='me'&&hintStage<2)setHint(2);
      });
    }
    const p=(tick-l.t0)%l.loop;if(p%l.s)continue;
    const i=p/l.s;if(i>=l.n)continue;
    const a=lineAlpha(l,at),pt=pointAt(l,l.L*i/(l.n-1));
    const m=pick(ci,l.fr[i],LO,HI);
    if(!(i>0&&pick(ci,l.fr[i-1],LO,HI)===m)){
      if(t!==null)A.lineNote(t,m,a*level*(tick===l.t0?1.25:1),panOf(pt.x),l.s,theirs);
      see(at,()=>{twang(l,i,.8);fx.push({k:'ring',x:pt.x,y:pt.y,t:Date.now(),dur:380,r0:3,r1:12*unit,col:colour(l.owner),w:1.1,a})});
    }
    for(const c of crossings){
      if(c.tick===tick||!live.includes(c.a)||!live.includes(c.b))continue;
      const isA=c.a===l;if(!isA&&c.b!==l)continue;
      if(stepOf(l,l.cum[isA?c.ja:c.jb])!==i)continue;
      c.tick=tick;
      const other=isA?c.b:c.a,v=Math.min(a,lineAlpha(other,at));
      const list=tones(ci,62,88),k=Math.round(clamp(yFrac(c.y*H),0,1)*(list.length-3));
      if(t!==null)A.chime(t,list[k],list[k+2],v,panOf(c.x*W));
      see(at,()=>{
        c.hit=Date.now();
        glowAt(c.x*W,c.y*H,pitch*3.2,v,2);kickAt(c.x*W,c.y*H,pitch*3,90*unit);
        fx.push({k:'ring',x:c.x*W,y:c.y*H,t:c.hit,dur:900,r0:6,r1:44*unit,col:BRIGHT,w:2,a:v});
        twang(c.a,{pos:c.a.cum[c.ja]},1.5);twang(c.b,{pos:c.b.cum[c.jb]},1.5);
      });
    }
    for(const c of l.sx)if(c.i===i){
      const x=c.x;
      if(t!==null)A.pluck(t,pick(ci,x/W,SLO,SHI),.38*a*level,panOf(x));
      see(at,()=>{bump(x/W,(i%2?-1:1)*17*a*unit)});
    }
  }
}
const meter=[...$('meter').children];
function beat(b,ci){
  meter.forEach((el,i)=>el.classList.toggle('now',i===b));
  $('chord').textContent=changes[ci][0];
  if(!rm)for(let i=1;i<N;i++)vel[i]+=(b?11:20)*unit*Math.sin(Math.PI*i/N)*(b%2?-1:1);
}

// ---------- you ----------
const pens=new Map();   // pointerId -> gesture in progress
let hover=null, hintStage=0, kb={on:false,x:0,y:0}, lastHoldAct=0;
const local=e=>{const r=stage.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
const reachFor=type=>(type==='mouse'?24:34)*Math.max(.85,unit);
function begin(id,x,y,type){
  wakeSound();
  const t=performance.now();
  tell(x,y,0);
  const st={x0:x,y0:y,x,y,t,t0:t,raw:[{x,y,t}],drawing:false,note:0,len:0,vx:0,vy:0,type,struck:false,hold:null,done:false};
  // A finger resting on a line may be a long press, so the strike waits to find out.
  if(type!=='mouse'&&type!=='kb'){const h=hit(x,y,reachFor(type));if(h)st.hold=h.l}
  if(!st.hold&&type!=='kb'){strike('me',x,y,.8);st.struck=true}
  pens.set(id,st);
  if(hintStage===0&&st.struck)setHint(1);
}
function move(id,x,y){
  const st=pens.get(id);if(!st||st.done)return;
  const t=performance.now(),d=Math.hypot(x-st.x,y-st.y);if(d<.5)return;
  if(!st.drawing&&Math.hypot(x-st.x0,y-st.y0)>9){
    st.drawing=true;st.hold=null;
    if(!st.struck&&st.type!=='kb'){strike('me',st.x0,st.y0,.8);st.struck=true}
    st.note=pick(chordIndex(Date.now()/STEP),yFrac(st.y0),LO,HI);
  }
  const dtm=Math.max(4,t-st.t);
  st.vx=st.vx*.55+(x-st.x)/dtm*1000*.45;st.vy=st.vy*.55+(y-st.y)/dtm*1000*.45;
  if(st.drawing){
    strum(st.x,st.y,x,y,t-st.t,'me');
    st.len+=d;st.raw.push({x,y,t});
    harp(st,x,y,'me');
  }
  st.x=x;st.y=y;st.t=t;
  tell(x,y,st.drawing?1:0);
}
function end(id,cancel){
  const st=pens.get(id);if(!st)return;pens.delete(id);
  tell(st.x,st.y,0);
  if(st.type!=='mouse')hoverLine=null;
  if(cancel||st.done)return;
  if(!st.struck&&st.type!=='kb'){strike('me',st.x0,st.y0,.8);if(hintStage===0)setHint(1)}
  if(st.drawing)addLine(makeLine('me',st.raw));
}
stage.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0)return;
  e.preventDefault();stage.focus({preventScroll:true});kb.on=false;stage.classList.remove('kb');picked=null;
  try{stage.setPointerCapture(e.pointerId)}catch{}
  begin(e.pointerId,...local(e),e.pointerType||'mouse');
});
stage.addEventListener('pointermove',e=>{
  const [x,y]=local(e);
  if(pens.has(e.pointerId)){
    const evs=e.getCoalescedEvents?.()??[];
    if(evs.length>1)for(const c of evs)move(e.pointerId,...local(c));else move(e.pointerId,x,y);
  }else if(e.pointerType==='mouse'){
    const t=performance.now(),dtm=Math.max(4,t-(hover?hover.t:0));
    let vx=0,vy=0;
    if(hover&&dtm<200){strum(hover.x,hover.y,x,y,dtm,'me');vx=hover.vx*.5+(x-hover.x)/dtm*500;vy=hover.vy*.5+(y-hover.y)/dtm*500}
    hover={x,y,t,vx,vy};tell(x,y,0);
    const h=hit(x,y,reachFor('mouse'));
    hoverLine=h&&h.l.owner==='me'?h.l:null;
  }
});
stage.addEventListener('pointerup',e=>end(e.pointerId));
stage.addEventListener('pointercancel',e=>end(e.pointerId,true));
stage.addEventListener('pointerleave',()=>{hover=null;hoverLine=null});
// Right-click removes the line under the pointer. The browser menu never opens over the stage.
stage.addEventListener('contextmenu',e=>{
  e.preventDefault();
  const now=performance.now();if(now-lastHoldAct<900)return;
  for(const st of pens.values())if(!st.drawing)st.done=true;
  const [x,y]=local(e),h=hit(x,y,reachFor(e.pointerType||'mouse'));
  if(h){lastHoldAct=now;removeOrRefuse(h.l,x,y)}
});
stage.addEventListener('touchmove',e=>{if(e.cancelable)e.preventDefault()},{passive:false});
// Keyboard: arrows move a cursor, Space strikes, Shift held while moving draws, L picks a line, Delete removes it.
const KEYS='asdfghjk';
function wake(){if(!kb.on){kb.on=true;kb.x=kb.x||W/2;kb.y=kb.y||mid-70*unit}stage.classList.add('kb')}
addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  const onButton=e.target instanceof HTMLButtonElement, key=e.key.length===1?e.key.toLowerCase():e.key;
  if(onButton&&(key===' '||key==='Enter'))return;
  const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[key];
  if(dir){
    e.preventDefault();wake();picked=null;
    const px=kb.x,py=kb.y,stp=(e.shiftKey?16:26)*unit;
    kb.x=clamp(kb.x+dir[0]*stp,8,W-8);kb.y=clamp(kb.y+dir[1]*stp,top,bot);
    if(e.shiftKey){
      if(!pens.has('kb')){begin('kb',px,py,'kb')}
      move('kb',kb.x,kb.y);
    }else{strum(px,py,kb.x,kb.y,60,'me');tell(kb.x,kb.y,0)}
    setHint(hintStage);
  }else if(key===' '||key==='Enter'){
    e.preventDefault();if(e.repeat)return;
    wake();wakeSound();strike('me',kb.x,kb.y,.8);setHint(hintStage===0?1:hintStage);
  }else if(KEYS.includes(key)&&!e.repeat){
    const x=W*(.1+.8*KEYS.indexOf(key)/7);
    wakeSound();strike('me',x,stringY(x)-50*unit,.8);if(hintStage===0)setHint(1);
  }else if(key==='l'&&!e.repeat){
    // Pick the next of your lines.
    const mine=lines.filter(l=>l.owner==='me'&&!l.kill);
    if(!mine.length){say('You have no lines to pick.');return}
    wake();
    picked=mine[(mine.indexOf(picked)+1)%mine.length];
    const p=pointAt(picked,picked.L/2);kb.x=p.x;kb.y=p.y;
    say('Line '+(mine.indexOf(picked)+1)+' of '+mine.length+' picked. Delete removes it.');setHint(hintStage);
  }else if(key==='Delete'||key==='Backspace'){
    e.preventDefault();
    if(picked&&!picked.kill){letGo(picked);return}
    if(kb.on){const h=hit(kb.x,kb.y,reachFor('kb'));if(h)removeOrRefuse(h.l,kb.x,kb.y);else say('No line here. Press L to pick one of yours.')}
  }else if(key==='Escape'){picked=null}
});
addEventListener('keyup',e=>{if(e.key==='Shift')end('kb')});
addEventListener('blur',()=>end('kb'));

// ---------- words ----------
const hint=$('hint');let hintTimer=0;
function setHint(n){
  hintStage=n;clearTimeout(hintTimer);
  const tap=coarse?'Tap':'Click';
  const text=kb.on
    ? ['<span>Arrows</span> move. <span>Space</span> strikes. Hold <span>Shift</span> and move to draw.','Hold <span>Shift</span> and move to draw a tune.','<span>L</span> picks a line. <span>Delete</span> removes it.'][n]
    : [`<span>${tap}</span> to strike. <span>Drag</span> to draw a tune.`,'Now <span>drag</span> to draw a tune.',
       coarse?'It lands on the beat and loops. <span>Press and hold</span> a line to remove it.':'It lands on the beat and loops. <span>Right-click</span> a line to remove it.'][n];
  if(text===undefined){hint.classList.remove('on');return}
  hint.innerHTML=text;hint.classList.add('on');
  if(n===2)hintTimer=setTimeout(()=>setHint(3),11000);
}
let lastPresence='';
function presence(){
  const v=visitors.filter(x=>!x.gone).length,c=liveCrossings().length;
  let html,state='alone';
  if(link==='connecting')html='Joining the room.';
  else if(link==='retry')html="Can't reach the room. Trying again. You can keep playing on your own.";
  else if(!v)html="You're the only one here. When someone joins, you'll see their cursor and play together.";
  else{
    state='together';
    const who=v===1?visitors.find(x=>!x.gone).name+' is here':v+' other people are here';
    const what=c?`${c} crossing${c>1?'s':''} chiming. It takes two people to make one.`:'Draw across a teal line. Where you cross, it chimes.';
    html=`<b>${who}.</b> ${what}`;
  }
  if(html===lastPresence)return;lastPresence=html;
  $('presenceText').innerHTML=html;$('presence').dataset.state=state;
}

// ---------- everyone else, through the room ----------
let visitors=[],link='connecting',joined=false;
function tell(x,y,down){if(joined)net.move(x/W,yFrac(y),down)}
function share(){
  const now=Date.now();
  net.lines(lines.filter(l=>l.owner==='me'&&!l.kill&&lineAlpha(l,now)>0).slice(-MAX_MINE).map(packLine));
}
function onPeer(p,first){
  const now=Date.now(),x=p.x*W,y=yFrom(p.y),here=p.status>0&&p.fresh;
  let v=visitors.find(q=>q.id===p.id&&!q.gone);
  if(here&&!v){
    v={id:p.id,name:ALIASES[p.id%8]+' '+String(Math.floor(p.id/8)%100).padStart(2,'0'),x,y,tx:x,ty:y,vx:0,vy:0,alpha:0,gone:0,down:false,note:0,raw:null,strikes:p.strikes};
    visitors.push(v);say(v.name+' joined.');
  }
  if(v&&!here){v.gone=now;v.down=false;v.raw=null;say(v.name+' left.')}
  if(v&&here){
    v.tx=x;v.ty=y;
    if(p.strikes!==v.strikes){v.strikes=p.strikes;if(!first)strike(v.id,p.sx*W,yFrom(p.sy),.8)}
    const down=p.status===2;
    if(down&&!v.down)v.raw=[{x:v.x,y:v.y,t:now}];
    if(!down)v.raw=null;
    v.down=down;
  }
  const live=lines.filter(l=>l.owner===p.id&&!l.kill);
  for(const l of live)if(!p.lines.some(d=>d.key===l.key&&d.t0===l.t0)){
    if(now-l.born<LIFE-500){l.letGo=true;twang(l,-1,1.6)}
    killLine(l,1150);
  }
  for(const d of p.lines){
    if(lines.length>=48||d.t0*STEP+LIFE<=now||live.some(l=>l.key===d.key&&l.t0===d.t0))continue;
    const l=addLine(lineFrom(p.id,d));
    // It may arrive just after its beat. Show it landing anyway.
    if(l&&now>l.landAt&&now-l.landAt<2500)twang(l,-1,1.8);
  }
  presence();
}
const net=room({
  peer:onPeer,
  gone(id){const v=visitors.find(q=>q.id===id&&!q.gone);if(v){v.gone=Date.now();v.down=false;v.raw=null;say(v.name+' left.')}presence()},
  status(s){link=s;presence()}
});
function stepVisitor(v,now,dt){
  v.alpha=clamp(v.alpha+(v.gone?-.06:.08),0,1);
  if(v.gone)return;
  // Positions arrive a few times a second. Glide between them.
  const px=v.x,py=v.y,e=rm?1:1-Math.exp(-dt*11);
  v.x+=(v.tx-v.x)*e;v.y+=(v.ty-v.y)*e;
  const d=Math.hypot(v.x-px,v.y-py);
  if(d>.05)strum(px,py,v.x,v.y,16,v.id);
  if(v.down&&v.raw&&d>.5){v.raw.push({x:v.x,y:v.y,t:now});if(v.raw.length>900)v.raw.shift();harp(v,v.x,v.y,v.id)}
  const k=1/Math.max(.008,dt);v.vx=v.vx*.6+(v.x-px)*k*.4;v.vy=v.vy*.6+(v.y-py)*k*.4;
}

// ---------- drawing the picture ----------
function resize(){
  const r=stage.getBoundingClientRect();
  W=Math.max(200,r.width);H=Math.max(200,r.height);DPR=Math.min(2,devicePixelRatio||1);
  cv.width=fieldCv.width=Math.round(W*DPR);cv.height=fieldCv.height=Math.round(H*DPR);
  unit=clamp(Math.min(W,H)/800,.6,1.2);rspeed=560*unit;
  const phone=W<=700;
  top=phone?70:84;bot=H-(phone?146:126);mid=Math.round((top+bot)/2);
  A0=Math.min(62,(bot-top)*.085);sigma=Math.max(4,30/(W/N));
  hint.style.top=(bot+8)+'px';
  grid();
  for(const l of lines)layout(l);
  for(const v of visitors){v.tx=clamp(v.tx,0,W);v.ty=clamp(v.ty,0,H)}
  for(const l of lines)stringCrossings(l,chordIndex(Date.now()/STEP));
}
function curve(X,Y,a,b){
  g.beginPath();g.moveTo(X[a],Y[a]);
  for(let i=a+1;i<b;i++)g.quadraticCurveTo(X[i],Y[i],(X[i]+X[i+1])/2,(Y[i]+Y[i+1])/2);
  g.lineTo(X[b],Y[b]);
}
const SX=new Float32Array(N+1),SY=new Float32Array(N+1);
function drawString(now,ts){
  const shown=rm?1:clamp((ts-born)/1500,0,1),cut=Math.max(2,Math.round((1-(1-shown)**3)*N));
  for(let i=0;i<=N;i++)SX[i]=i/N*W;
  g.lineCap='round';g.lineJoin='round';
  if(!rm){
    for(let k=3;k>=0;k--){
      const G=ghosts[(ghostAt+k)%4];
      g.globalAlpha=.05+.04*(3-k);g.strokeStyle=BRIGHT;g.lineWidth=1.8;curve(SX,G,0,cut);g.stroke();
    }
  }
  for(let i=0;i<=N;i++)SY[i]=rest[i]+u[i];
  curve(SX,SY,0,cut);
  g.globalAlpha=.12+.3*energy;g.strokeStyle=PURPLE;g.lineWidth=6.5;g.stroke();
  g.globalAlpha=1;g.strokeStyle=WHITE;g.lineWidth=2.6;g.stroke();
  if(shown<1){g.fillStyle=BRIGHT;g.beginPath();g.arc(SX[cut],SY[cut],4.5,0,7);g.fill()}
  ghostAt=(ghostAt+3)%4;ghosts[ghostAt].set(SY);
}
function drawLine(l,now){
  const a=lineAlpha(l,now);if(a<=0)return;
  const m=l.m,theirs=l.owner!=='me',pending=now<l.landAt;
  if(l.tw.length&&l.tw[0].t<now-1700)l.tw=l.tw.filter(w=>w.t>now-1700);
  // Until it lands, a released line hangs just above its place and falls.
  const fall=pending&&!rm?1-clamp((now-l.made)/Math.max(1,l.landAt-l.made),0,1)**3:0,lift=fall*13*unit;
  for(let j=0;j<m;j++){
    let off=0;
    for(const w of l.tw){
      const age=now-w.t;if(age<0)continue;
      const d=(l.cum[j]-w.pos)/(46*unit);if(d>3||d<-3)continue;
      off+=w.amp*7*unit*Math.exp(-age/330)*Math.sin(age*.042)*Math.exp(-d*d);
    }
    l.X[j]=l.px[j]+l.nx[j]*off;l.Y[j]=l.py[j]+l.ny[j]*off-lift;
  }
  const [j0,j1]=span(l,now);if(j1-j0<1)return;
  l.hot+=(((l===hoverLine||l===picked)&&!l.kill?1:0)-l.hot)*.25;
  const fresh=pending?0:Math.exp(-(now-l.born)/420);
  g.lineCap='round';g.lineJoin='round';
  if(pending){
    // its shadow shows where it will land
    g.globalAlpha=.28;g.strokeStyle=theirs?TEAL:WHITE;g.lineWidth=1;g.setLineDash([2,6]);
    g.beginPath();g.moveTo(l.px[0],l.py[0]);for(let j=1;j<m;j++)g.lineTo(l.px[j],l.py[j]);g.stroke();g.setLineDash([]);
  }
  curve(l.X,l.Y,j0,j1);
  if(fresh>.02){g.globalAlpha=.34*fresh;g.strokeStyle=theirs?TEAL:BRIGHT;g.lineWidth=l.width+11;g.stroke()}
  if(l.hot>.02){g.globalAlpha=.42*l.hot*a;g.strokeStyle=PURPLE;g.lineWidth=l.width+12;g.stroke()}
  g.globalAlpha=a*(pending?.6:theirs?.9:.95);g.strokeStyle=theirs?TEAL:WHITE;g.lineWidth=(l.width+l.hot)*(.5+.5*a);g.stroke();
  if(l.letGo){
    // the two ends, drawing back
    g.fillStyle=theirs?TEAL:BRIGHT;g.globalAlpha=a;
    for(const j of [j0,j1]){g.beginPath();g.arc(l.X[j],l.Y[j],3.4,0,7);g.fill();glowAt(l.px[j],l.py[j],pitch*1.5,.75*a,who01(l.owner))}
    return;
  }
  if(pending||l.kill)return;
  const h=head(l,now);if(h.da<=0)return;
  const pos=h.pos,da=h.da,tail=58*unit,from=Math.max(0,pos-tail);
  if(pos-from>2&&!rm){
    const A_=pointAt(l,from),B_=pointAt(l,pos);
    const gr=g.createLinearGradient(A_.x,A_.y,B_.x,B_.y),c=theirs?'45,212,191':'181,139,224';
    gr.addColorStop(0,`rgba(${c},0)`);gr.addColorStop(1,`rgba(${c},1)`);
    g.beginPath();g.moveTo(l.X[A_.j],l.Y[A_.j]);
    for(let j=A_.j+1;j<=B_.j;j++)g.lineTo(l.X[j],l.Y[j]);
    g.globalAlpha=a*da*.9;g.strokeStyle=gr;g.lineWidth=l.width+1.4;g.stroke();
  }
  const d=pointAt(l,pos),x=l.X[d.j]+(d.x-l.px[d.j]),y=l.Y[d.j]+(d.y-l.py[d.j]);
  g.globalAlpha=Math.min(1,a*1.4)*da;g.fillStyle=theirs?TEAL:BRIGHT;g.beginPath();g.arc(x,y,4.6,0,7);g.fill();
}
function tag(x,y,text,col){
  g.font='400 11px "JetBrains Mono", monospace';g.textBaseline='middle';
  const tw=g.measureText(text).width+16,lx=clamp(x+14,6,W-tw-6),ly=clamp(y-30,top-20,H-30);
  g.fillStyle=NIGHT;g.beginPath();if(g.roundRect)g.roundRect(lx,ly,tw,22,11);else g.rect(lx,ly,tw,22);g.fill();
  g.strokeStyle=col;g.lineWidth=1;g.stroke();
  g.fillStyle=col===HAIR?QUIET:col;g.fillText(text,lx+8,ly+11.5);
}
function drawPen(st,who){
  const r=st.raw,theirs=who!=='me';if(r.length<2)return;
  g.beginPath();g.moveTo(r[0].x,r[0].y);
  for(let i=1;i<r.length-1;i++)g.quadraticCurveTo(r[i].x,r[i].y,(r[i].x+r[i+1].x)/2,(r[i].y+r[i+1].y)/2);
  g.lineTo(r.at(-1).x,r.at(-1).y);
  g.lineCap='round';g.lineJoin='round';g.globalAlpha=.8;g.strokeStyle=theirs?TEAL:WHITE;g.lineWidth=2.1;g.stroke();
  if(!theirs){
    const e=r.at(-1);g.strokeStyle=BRIGHT;g.lineWidth=1.5;g.globalAlpha=.9;g.beginPath();g.arc(e.x,e.y,9,0,7);g.stroke();
    if(st.note&&st.type!=='touch'){g.globalAlpha=.9;g.fillStyle=BRIGHT;g.font='400 11px "JetBrains Mono", monospace';g.textBaseline='middle';
      g.fillText(NAMES[st.note%12]+(Math.floor(st.note/12)-1),e.x+16,e.y-14)}
  }
}
function drawFx(now){
  fx=fx.filter(f=>now-f.t<f.dur);
  for(const f of fx){
    const q=(now-f.t)/f.dur;if(q<0)continue;
    const e=1-(1-q)**3;
    g.globalAlpha=(1-q)*(f.a??1)*.9;g.strokeStyle=f.col;g.lineWidth=f.w;
    g.beginPath();g.arc(f.x,f.y,Math.max(.1,rm?f.r1*.6:lerp(f.r0,f.r1,e)),0,7);g.stroke();
  }
  toasts=toasts.filter(t=>now-t.t<t.dur);
  for(const t of toasts){const q=(now-t.t)/t.dur;g.globalAlpha=q<.75?1:(1-q)*4;tag(t.x,t.y-(rm?0:8*Math.min(1,q*4)),t.text,t.col)}
}
function drawCrossings(now){
  for(const c of crossings){
    if(!isLive(c.a,now)||!isLive(c.b,now))continue;
    const a=Math.min(lineAlpha(c.a,now),lineAlpha(c.b,now));
    const x=c.x*W,y=c.y*H,glow=Math.exp(-(now-c.hit)/600),grow=clamp((now-c.born)/300,0,1);
    g.globalAlpha=a*(.2+.5*glow);g.fillStyle=PURPLE;g.beginPath();g.arc(x,y,(9+5*glow)*grow,0,7);g.fill();
    g.globalAlpha=a;g.strokeStyle=BRIGHT;g.lineWidth=1.6;g.beginPath();g.arc(x,y,6.5*grow,0,7);g.stroke();
    g.fillStyle=NIGHT;g.beginPath();g.arc(x,y,5.5*grow,0,7);g.fill();
    g.fillStyle=BRIGHT;g.beginPath();g.arc(x,y,(2+1.6*glow)*grow,0,7);g.fill();
  }
}
function drawVisitor(v){
  if(v.alpha<=0)return;
  if(v.down&&v.raw)drawPen(v,v.id);
  g.save();g.translate(v.x,v.y);g.globalAlpha=v.alpha;
  if(v.down){g.strokeStyle=TEAL;g.lineWidth=1.5;g.beginPath();g.arc(0,0,9,0,7);g.stroke()}
  g.beginPath();g.moveTo(0,0);g.lineTo(0,17);g.lineTo(4.6,12.8);g.lineTo(8,20);g.lineTo(11,18.6);g.lineTo(7.7,11.6);g.lineTo(13.6,11.6);g.closePath();
  g.fillStyle=TEAL;g.strokeStyle=NIGHT;g.lineWidth=1.4;g.lineJoin='round';g.fill();g.stroke();
  const label=v.name;
  g.font='600 11px "JetBrains Mono", monospace';g.textBaseline='middle';
  const tw=g.measureText(label).width+14,left=v.x+18+tw>W-6,up=v.y+48>H;
  const lx=left?-tw-4:13,ly=up?-24:20;
  g.fillStyle=TEAL;g.beginPath();
  if(g.roundRect)g.roundRect(lx,ly,tw,20,[2,6,6,6]);else g.rect(lx,ly,tw,20);
  g.fill();g.fillStyle=NIGHT;g.fillText(label,lx+7,ly+10.5);
  g.restore();
}
let lastTs=0,frames=0,slow=0,cost=0;
function frame(ts){
  const now=Date.now(),raw=(ts-lastTs)/1000||.016,dt=Math.min(.05,raw),c0=performance.now();lastTs=ts;
  frames++;if(raw>.034)slow++;
  schedule();
  if(vq.length){const due=vq.filter(e=>e.at<=now);if(due.length){vq=vq.filter(e=>e.at>now);for(const e of due)e.fn()}}
  physics(dt,now);
  for(const v of visitors)stepVisitor(v,now,dt);
  if(visitors.some(v=>v.gone&&v.alpha<=0))visitors=visitors.filter(v=>!(v.gone&&v.alpha<=0));
  const before=lines.length;
  lines=lines.filter(l=>lineAlpha(l,now)>0);
  if(lines.length!==before)crossings=crossings.filter(c=>lines.includes(c.a)&&lines.includes(c.b));
  presence();
  // hands that move the dots: your pen drags them along, a resting finger warms them
  drags.length=0;
  const tn=performance.now();
  for(const st of pens.values()){
    if(tn-st.t>60){const k=Math.exp(-dt*9);st.vx*=k;st.vy*=k}
    drags.push({x:st.x,y:st.y,vx:st.drawing?st.vx:0,vy:st.drawing?st.vy:0,r2:(pitch*3.2)**2,gain:3.4,glow:.5,who:0});
    // a long press on a line removes it
    if(st.hold&&!st.drawing&&!st.done&&tn-st.t0>=HOLD_MS&&tn-lastHoldAct>900){
      st.done=true;lastHoldAct=tn;navigator.vibrate?.(12);
      if(!st.hold.kill)removeOrRefuse(st.hold,st.x,st.y);
    }
  }
  if(hover&&!pens.size){
    if(tn-hover.t>90){hover.vx*=.8;hover.vy*=.8}
    drags.push({x:hover.x,y:hover.y,vx:hover.vx,vy:hover.vy,r2:(pitch*3)**2,gain:2.2,glow:.32,who:0});
  }
  if(kb.on)drags.push({x:kb.x,y:kb.y,vx:0,vy:0,r2:(pitch*3)**2,gain:0,glow:.3,who:0});
  for(const v of visitors)if(!v.gone)drags.push({x:v.x,y:v.y,vx:v.down?v.vx:0,vy:v.down?v.vy:0,r2:(pitch*3)**2,gain:3,glow:v.down?.45:.2,who:1});

  g.setTransform(DPR,0,0,DPR,0,0);g.globalAlpha=1;g.clearRect(0,0,W,H);
  for(const l of lines)if(l.owner!=='me')drawLine(l,now);
  for(const l of lines)if(l.owner==='me')drawLine(l,now);
  field(dt,now);
  drawString(now,ts);
  drawCrossings(now);
  drawFx(now);
  for(const st of pens.values()){
    if(st.drawing)drawPen(st,'me');
    else if(st.hold&&!st.done){
      // the ring that fills while you hold a line
      const q=clamp((tn-st.t0)/HOLD_MS,0,1);
      g.globalAlpha=.9;g.strokeStyle=st.hold.owner==='me'?BRIGHT:TEAL;g.lineWidth=2.5;g.lineCap='round';
      g.beginPath();g.arc(st.x,st.y,26,-Math.PI/2,-Math.PI/2+q*2*Math.PI);g.stroke();
      if(st.hold.owner==='me')hoverLine=st.hold;
    }
  }
  if(!pens.size&&coarse&&hoverLine)hoverLine=null;
  for(const v of visitors)drawVisitor(v);
  if(hoverLine&&!pens.size&&hover&&!hoverLine.kill){g.globalAlpha=1;tag(hover.x,hover.y,'right-click to remove',HAIR)}
  if(picked&&!picked.kill&&kb.on){const p=pointAt(picked,picked.L/2);g.globalAlpha=1;tag(p.x,p.y,'Delete removes',HAIR)}
  if(kb.on){
    g.globalAlpha=1;g.strokeStyle=WHITE;g.lineWidth=1.5;g.beginPath();g.arc(kb.x,kb.y,10,0,7);g.stroke();
    g.fillStyle=BRIGHT;g.beginPath();g.arc(kb.x,kb.y,2.5,0,7);g.fill();
  }
  g.globalAlpha=1;
  cost+=performance.now()-c0;
  requestAnimationFrame(frame);
}
addEventListener('resize',resize);
// Keep the music going when the tab is hidden and frames stop.
setInterval(schedule,25);
resize();
{const ci=chordIndex(Date.now()/STEP);for(let k=0;k<4;k++)wNow[k]=SHAPES[ci][k];$('chord').textContent=changes[ci][0]}
setHint(0);presence();
requestAnimationFrame(frame);
// Read-only handle for testing.
window.__murmur={get audio(){return A},get lines(){return lines},get crossings(){return liveCrossings()},get visitors(){return visitors},get link(){return link},get level(){return A?.level?.()},
  get energy(){return energy},get soundOn(){return soundOn},stringY:x=>stringY(x),
  get state(){const now=Date.now();return {dots:ND,gl:!!gl,lit:fieldLit,ripples:ripples.length,removed,refused,landed,hover:hoverLine?hoverLine.id:0,picked:picked?picked.id:0,
    toast:toasts.map(t=>t.text).join('|'),frames,slow,cost:frames?cost/frames:0,
    moved:(()=>{let m=0;for(let i=0;i<ND;i++){const d=Math.abs(OX[i])+Math.abs(OY[i]);if(d>m)m=d}return m})(),
    lines:lines.map(l=>({id:l.id,o:l.owner,n:l.n,s:l.s,loop:l.loop,pending:now<l.landAt,going:!!l.kill,beat:l.t0%4,mx:l.px[l.m>>1],my:l.py[l.m>>1]}))}}};
