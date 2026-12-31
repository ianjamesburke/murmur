import {ContractKey, FreenetWsApi, SubscribeRequest, GetRequest, UpdateRequest, UpdateData, UpdateDataType, DeltaUpdate} from '@freenetorg/freenet-stdlib';

export const ROOM = '92TzmFRq52mojuo1UNaBMVXykgdxZYc69cAEqCC7r2LB';
export const ALIASES = ['Noor','Ellis','Lou','Robin','Tess','Bea','West','Jules'];
export const TTL = 11000;      // a cursor is gone after this long without news
export const KEEP = 60000;     // lines outlive their owner's visit, until they fade
export const LINES = 5, POINTS = 16, LINE = 9+POINTS*4, SIZE = 22+LINES*LINE, CAP = 32;

// One row per tab, big endian: 6 time, 6 random tab ID, 1 status (0 left, 1 here,
// 2 drawing), 2+2 cursor, 1 strike counter, 2+2 last strike, then up to five lines.
// A line: 5 landing step, 2 key, 1 notes, 1 speed, sixteen points of 2+2.
const put=(b,at,n,size)=>{for(let i=size-1;i>=0;i--){b[at+i]=n%256;n=Math.floor(n/256)}};
const get=(b,at,size)=>{let n=0;for(let i=0;i<size;i++)n=n*256+b[at+i];return n};
// Positions are fractions of the playing area, with room to overshoot its edges.
const toWire=f=>Math.round(Math.max(0,Math.min(1,(f+.5)/2))*65535), fromWire=n=>n/65535*2-.5;

export function encode({at,id,status,x,y,strikes,sx,sy,lines}){
  const b=new Uint8Array(SIZE);
  put(b,0,at,6);put(b,6,id,6);b[12]=status;
  put(b,13,toWire(x),2);put(b,15,toWire(y),2);
  b[17]=strikes%256;put(b,18,toWire(sx),2);put(b,20,toWire(sy),2);
  lines.slice(0,LINES).forEach((l,i)=>{
    const o=22+i*LINE;
    put(b,o,l.t0,5);put(b,o+5,l.key,2);b[o+7]=l.n;b[o+8]=l.s;
    l.pts.forEach(([px,py],k)=>{put(b,o+9+k*4,toWire(px),2);put(b,o+11+k*4,toWire(py),2)});
  });
  return b;
}
// Anyone can write to the room, so nothing in it is trusted.
export function unpack(b,now){
  const list=[];
  if(!b||b.length%SIZE||b.length>SIZE*CAP)return list;
  for(let i=0;i<b.length;i+=SIZE){
    const at=get(b,i,6),status=b[i+12];
    if(at<now-KEEP||at>now+4000||status>2)continue;
    const lines=[];
    for(let k=0;k<LINES;k++){
      const o=i+22+k*LINE,key=get(b,o+5,2),n=b[o+7],s=b[o+8],t0=get(b,o,5);
      if(!key||![1,2,4].includes(s)||n<2||n>16||n*s>32||t0%4)continue;
      const ms=t0*60000/84/4;if(ms>now+6000||ms<now-KEEP)continue;
      const pts=[];for(let j=0;j<POINTS;j++)pts.push([fromWire(get(b,o+9+j*4,2)),fromWire(get(b,o+11+j*4,2))]);
      lines.push({t0,key,n,s,pts});
    }
    list.push({at,id:get(b,i+6,6),status,x:fromWire(get(b,i+13,2)),y:fromWire(get(b,i+15,2)),
      strikes:b[i+17],sx:fromWire(get(b,i+18,2)),sy:fromWire(get(b,i+20,2)),lines});
  }
  return list;
}

export function room({peer,gone,status:onStatus}){
  const id=get(crypto.getRandomValues(new Uint8Array(6)),0,6);
  const self={id,at:0,status:0,x:.5,y:.5,strikes:0,sx:.5,sy:.5,lines:[]};
  const seen=new Map();
  let lastSend=0,dirty=false,online=false,post=()=>{},ready=false;
  function consume(bytes){
    const now=Date.now();
    for(const p of unpack(bytes,now)){
      const old=seen.get(p.id);
      if(p.id===id||old?.at>=p.at)continue;
      p.fresh=now-p.at<TTL;
      seen.set(p.id,p);
      peer(p,!ready||!old);
    }
  }
  function flush(force=false){
    const now=Date.now();
    if(!online||(!force&&(self.status===0||now-lastSend<(dirty?165:3000))))return;
    self.at=Math.max(now,self.at+1);lastSend=now;dirty=false;
    post(encode(self));
  }
  const api={
    id,
    move(x,y,down){const s=down?2:1,edge=s!==self.status;if(!edge&&x===self.x&&y===self.y)return;Object.assign(self,{x,y,status:s});dirty=true;if(edge)flush(true)},
    strike(x,y){Object.assign(self,{x,y,sx:x,sy:y,strikes:(self.strikes+1)%256,status:self.status||1});dirty=true;flush(true)},
    lines(l){self.lines=l;if(self.status){dirty=true;flush(true)}},
    leave(){if(self.status){self.status=0;flush(true)}}
  };
  setInterval(()=>flush(),45);
  setInterval(()=>{
    const now=Date.now();
    for(const [key,p] of seen){
      if(p.fresh&&now-p.at>TTL){p.fresh=false;gone(key)}
      if(now-p.at>KEEP+5000)seen.delete(key);
    }
  },500);
  addEventListener('pagehide',()=>api.leave());

  // A downloaded copy only talks to other tabs of the same browser.
  if(!location.pathname.includes('/v1/contract/web/')&&!location.href.startsWith('about:srcdoc')){
    setTimeout(()=>{
      try{
        const channel=new BroadcastChannel('murmur-room-2');
        channel.onmessage=e=>consume(e.data);
        post=b=>channel.postMessage(b);
      }catch{}
      online=ready=true;onStatus('live');if(self.status)flush(true);
    });
    return api;
  }
  let attempt=0,generation=0;
  function connect(){
    const gen=++generation,url=new URL((location.protocol==='https:'?'wss://':'ws://')+location.host+'/v1/contract/command');
    const key=ContractKey.fromInstanceId(ROOM);
    let ws,busy=false,queued=null,writeKey,sending=false;
    onStatus(attempt?'retry':'connecting');
    function retry(err){
      if(gen!==generation)return;
      generation++;online=false;onStatus('retry');
      if(err)console.warn('Room reconnect',String(err).slice(0,160));
      clearInterval(refresh);
      try{ws?.ws?.close()}catch{}
      setTimeout(connect,Math.min(12000,1000*2**Math.min(attempt++,4)));
    }
    async function sync(){
      if(busy||gen!==generation)return;
      busy=true;
      try{
        const m=await ws.get(new GetRequest(key,false,false));
        if(gen!==generation)return;
        writeKey=m.key;consume(m.state);
        if(!online){
          await ws.subscribe(new SubscribeRequest(writeKey));
          online=ready=true;attempt=0;onStatus('live');
          if(self.status)flush(true);
        }
      }catch(err){retry(err)}finally{busy=false}
    }
    // One write in flight at a time, always the newest, so a slow node never replays old gestures.
    post=async b=>{
      queued=b;if(sending)return;sending=true;
      try{
        while(queued&&gen===generation){
          const data=new UpdateData(UpdateDataType.DeltaUpdate,new DeltaUpdate([...queued]));
          queued=null;await ws.update(new UpdateRequest(writeKey,data));
        }
      }catch(err){retry(err)}finally{sending=false}
    };
    const refresh=setInterval(()=>{if(online&&!document.hidden)sync()},8000);
    try{
      ws=new FreenetWsApi(url,{
        onOpen:sync,onClose:()=>retry(),onContractGet(){},onContractPut(){},onContractUpdate(){},onContractNotFound(){},onDelegateResponse(){},
        onErr:e=>console.warn('Freenet',String(e.cause).slice(0,160)),
        onContractUpdateNotification(m){
          if(gen!==generation||m.key.encode()!==ROOM)return;
          const d=m.update?.updateData;consume(d?.state);consume(d?.delta);
        }
      },'');
    }catch(err){retry(err)}
  }
  setTimeout(connect);
  return api;
}
