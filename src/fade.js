// Seconds. The canvas uses the same smoothstep as these Web Audio ramps.
export const ATTACK=.24, RELEASE=.36;
export const smooth=t=>t*t*(3-2*t);

// Use short linear segments, so a release can interrupt an attack at any
// sample, including on WebKit versions without cancelAndHoldAtTime.
export function fade(param,to,now){
  const from=param.value;
  if(param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
  else {
    param.cancelScheduledValues(now);
    param.linearRampToValueAtTime(from,now);
  }
  param.setValueAtTime(from,now);
  const duration=to>from?ATTACK:RELEASE;
  for(let i=1;i<=24;i++){
    const u=i/24;
    param.linearRampToValueAtTime(from+(to-from)*smooth(u),now+duration*u);
  }
}
