// Each zone has one voice shared between all visitors.
// Weight falls only at the edge, so one player fading out doesn't pull the mix away.
export function arrange(players){
  const mix=[];
  for(const {z,x:X,y:Y} of players){
    if(z<0)continue;
    const x=X/255,y=1-Y/255;
    const d=Math.min(x,y,1-x,1-y),w=Math.min(1,.18+7*d);
    const g=mix[z]??={key:z,z,x:0,y:0,amount:0,n:0};
    g.x+=x*w;g.y+=y*w;g.n++;g.amount+=w;
  }
  return mix.filter(Boolean).map(g=>{
    const x=g.x/g.amount,y=g.y/g.amount;
    return {...g,x,y,slot:Math.min(2,Math.floor(3*x)),level:Math.min(1,g.amount)};
  });
}
export const names=['Keys','Bells','Pad','Bass','Drums','Harp'];
export const axes=[['Register','Brightness'],['Density','Shimmer'],['Register','Air'],['Motion','Drive'],['Speed','Brightness'],['Speed','Decay']];
export function groove(t,x,y){
  // Each half of each axis selects a groove. Within that groove,
  // intermediate x controls subdivisions and y controls filter color.
  const fast=x>=.5,bright=y>=.5;
  const kick=fast?(bright?[0,6,10,14]:[0,4,8,12]):(bright?[0,7,10]:[0,10]);
  const rim=fast?[4,12]:[8];
  const hats=bright?[2,6,10,14]:[6,14];
  const voices=[];
  if(kick.includes(t))voices.push(0);
  if(rim.includes(t))voices.push(1);
  if(hats.includes(t)||x>.75&&t%2===0||x>.88&&[3,11].includes(t)||x>.32&&x<.5&&t===12)voices.push(2);
  return voices;
}
