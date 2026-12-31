const {sin,cos,PI,abs,pow,hypot,exp,max,min}=Math;
const tau=PI*2;
const bump=(n,c,s)=>exp(-((n-c)**2)/(s*s));
const clamp=n=>max(0,min(n,1));

// The canvas and the input share this exact rectangle. The surrounding
// space is continuous, including at the intersections and outside edges.
export function boxes(W,H){
  const cols=W<620 && H>W*.74 ? 2 : 3;
  const w=W/cols,h=H/(6/cols);
  const dx=min(w*.16,max(16,min(44,w*.092)));
  const dy=min(h*.16,max(14,min(46,h*.11)));
  return Array.from({length:6},(_,i)=>{
    const left=(i%cols)*w,top=Math.floor(i/cols)*h;
    const l=Math.round(left+dx),t=Math.round(top+dy);
    return {l,t,w:Math.round(left+w-dx)-l,h:Math.round(top+h-dy)-t};
  });
}
export function project(r,x,y){return [r.l+r.w*x,r.t+r.h*y];}
export function hit(regions,x,y){
  for(const [z,r] of regions.entries()){
    if(x<r.l||y<r.t||x>=r.l+r.w||y>=r.t+r.h)continue;
    return [z,(x-r.l)/r.w,(y-r.t)/r.h];
  }
  return [-1,.5,.5];
}

const bars=[.95,.37,.58,.24,.84,.29,.62,.18,.48,.63,.33,.86,.48,.22,.31,.54];
function score(z,x,y,col,gx,gy){
  const lobe=bump(x,.48,.36);
  switch(z){
    case 0:{
      const tooth=[1,.7,.48,.14][col%4];
      const a=.105+.34*tooth*(.7+.3*sin(16*x));
      return (abs(y-.5)<a?1:.035)*(.26+.72*tooth)*(.4+.6*lobe);
    }
    case 1:{
      const radius=hypot((x-.5)*1.42,y-.5);
      return pow(.5+.5*cos(36*radius),2)*bump(radius,.18,.38);
    }
    case 2:{
      const py=.54+.19*sin(6.3*x+.52)+.063*cos(x*21);
      return .96*bump(y,py,.09+.19*gx)+.5*bump(y,py-.26,.054);
    }
    case 3:{
      const py=.5+.31*sin(x*tau*1.43-.7);
      return (.88*bump(y,py,.11)+.66*bump(y,1-py,.085))*lobe;
    }
    case 4:{
      const height=(.42+gy*.48)*bars[Math.floor(x*16)];
      const v=abs(y-.5)<height*.6?.71+.29*cos((x*16-.5)*tau):.05;
      return col%4===1?v*(.23+.77*clamp((gx-.4)*4)):v;
    }
    default:{
      const peak=(x*4+y*.7)%1;
      return (peak<.25?.84:peak<.44?.38:.04)*bump(y,.5,.42);
    }
  }
}

// Draw the resting score once per size. CSS fades the second layer in and
// out without having to redraw thousands of dots on every animation frame.
export function paint(canvas,{w,h},z,voice){
  const gx=voice?.x??.5,gy=voice?.y??.5;
  const ratio=min(2,devicePixelRatio||1);
  const key=[w,h,ratio,gx,gy].join('/');
  if(canvas.dataset.score===key)return;
  canvas.dataset.score=key;
  canvas.width=Math.round(w*ratio);
  canvas.height=Math.round(h*ratio);
  const c=canvas.getContext('2d');
  c.scale(canvas.width/w,canvas.height/h);
  const style=getComputedStyle(document.documentElement);
  const token=k=>style.getPropertyValue('--it-'+k).trim();
  const idle=token('muted'),bright=token('matrix-bright'),mid=token('matrix-mid'),white=token('text');
  c.fillStyle=voice?mid:idle;
  const pitch=min(9,max(6.6,w/31));
  const nx=max(12,Math.round(w/pitch)),ny=max(6,Math.round(h/pitch));
  const size=min(w/nx,h/ny)*.74;
  const radius=min(w,h)*.44;
  for(let col=0;col<nx;col++){
    const x=(col+.5)/nx;
    for(let row=0;row<ny;row++){
      const y=(row+.5)/ny;
      const v=clamp(score(z,x,y,col,gx,gy));
      const glow=voice?exp(-4*(((x-gx)*w)**2+((y-1+gy)*h)**2)/radius**2):0;
      const brush=size*(.3+.69*v+(voice ? .09 : 0)+.15*glow);
      c.globalAlpha=clamp(.18+.72*v+(voice ? .10 : 0)+.38*glow);
      c.fillRect(x*w-brush*.5,y*h-brush*.5,brush,brush);
    }
  }
  c.globalAlpha=1;
  if(voice){
    // Tint only the dots. A continuous falloff avoids a hard edge following
    // the pointer, and preserves the dark channels between the fields.
    const cx=gx*w,cy=(1-gy)*h;
    const light=c.createRadialGradient(cx,cy,0,cx,cy,radius);
    light.addColorStop(0,white);
    light.addColorStop(.48,bright);
    light.addColorStop(1,mid);
    c.globalCompositeOperation='source-atop';
    c.fillStyle=light;
    c.fillRect(0,0,w,h);
  }
  c.globalCompositeOperation='destination-over';
  c.fillStyle=token('bg');
  c.fillRect(0,0,w,h);
}
