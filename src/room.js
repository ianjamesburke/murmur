import {ContractKey, FreenetWsApi, SubscribeRequest, GetRequest, UpdateRequest, UpdateData, UpdateDataType, DeltaUpdate} from '@freenetorg/freenet-stdlib';

export const ROOM = 'CLgwR9G8JyYbVMRjb8hQDhDiJV1a2yECBYST2yJ6UuBL';
export const TTL = 11000;
const SIZE = 15;
function write(bytes, at, n) {
  for (let i = 5; i >= 0; i--) { bytes[at+i] = n % 256; n = Math.floor(n/256); }
}
function read(bytes, at) {
  let n = 0;
  for (let i = 0; i < 6; i++) n = 256*n + bytes[at+i];
  return n;
}
export function encode({at,id,z,x,y}) {
  const bytes = new Uint8Array(SIZE);
  write(bytes,0,at);
  write(bytes,6,id);
  bytes[12] = z+2; // -2 gone, -1 listening, 0..5 playing
  bytes[13] = x;
  bytes[14] = y;
  return bytes;
}
export function unpack(bytes, now) {
  const list = [];
  if (!bytes || bytes.length % SIZE || bytes.length > SIZE*32) return list;
  for (let i=0; i<bytes.length; i+=SIZE) {
    const at = read(bytes,i);
    if (at < now-TTL || at > now+4000 || bytes[i+12] > 7) continue;
    list.push({id: read(bytes,i+6), at, z: bytes[i+12]-2, x:bytes[i+13], y:bytes[i+14]});
  }
  return list;
}

export function room(onChange, onStatus) {
  const id = read(crypto.getRandomValues(new Uint8Array(6)),0);
  const self = {id,at:0,z:-2,x:128,y:128};
  const peers = new Map();
  let lastSend = 0, dirty = false, online = false, post, channel;
  const people = () => [self, ...peers.values()].filter(p=>p.z>=-1).sort((a,b)=>a.id-b.id);
  const notify = () => onChange(people());
  function consume(bytes) {
    let changed = false;
    for (const p of unpack(bytes,Date.now())) {
      const old = peers.get(p.id);
      if (p.id===id || old?.at>=p.at) continue;
      peers.set(p.id,p);
      changed = true;
    }
    if (changed) notify();
  }
  function flush(force=false) {
    const now=Date.now();
    if (!online || (!force && (self.z===-2 || now-lastSend < (dirty ? 165 : 3000)))) return;
    self.at = Math.max(now, self.at+1);
    lastSend = now;
    dirty = false;
    post(encode(self));
  }
  function move(z, x=128, y=128) {
    if (z===self.z && x===self.x && y===self.y) return;
    Object.assign(self,{z,x,y});
    dirty = true;
    notify();
    // Release the sounding part promptly, even right after a movement.
    flush(z<0);
  }
  setInterval(()=>flush(),45);
  setInterval(()=>{
    let changed = false;
    for (const [key,p] of peers) if (Date.now()-p.at>TTL) {
      peers.delete(key);
      changed=true;
    }
    if (changed) notify();
  },500);

  // A downloaded HTML copy is intentionally local. Opaque-origin web containers
  // use only the node socket, never the same-browser rehearsal channel.
  if (!location.pathname.includes('/v1/contract/web/') && !location.href.startsWith('about:srcdoc')) {
    try {
      channel = new BroadcastChannel('murmur-rehearsal-1');
      channel.onmessage = event=>consume(event.data);
      post = bytes=>channel.postMessage(bytes);
      online = true;
    } catch {}
    onStatus('local');
  } else {
    let attempt = 0, generation = 0;
    function connect() {
      const gen = ++generation;
      const url = new URL((location.protocol==='https:'?'wss://':'ws://')+location.host+'/v1/contract/command');
      const key = ContractKey.fromInstanceId(ROOM);
      let api, busy = false, queued = null, writeKey;
      onStatus(attempt?'retry':'connecting');
      function retry(err) {
        if (gen!==generation) return;
        generation++;
        online = false;
        onStatus('retry');
        if (err) console.warn('Room reconnect', String(err).slice(0,160));
        clearInterval(refresh);
        try { api?.ws?.close(); } catch {}
        setTimeout(connect, Math.min(12000, 1000*2**Math.min(attempt++,4)));
      }
      async function sync() {
        if (busy || gen!==generation) return;
        busy = true;
        try {
          const message = await api.get(new GetRequest(key,false,false));
          if (gen!==generation) return;
          writeKey = message.key;
          consume(message.state);
          if (!online) {
            await api.subscribe(new SubscribeRequest(writeKey));
            online = true;
            attempt = 0;
            onStatus('live');
            if (self.z!==-2) flush(true);
          }
        } catch(err) { retry(err); } finally { busy = false; }
      }
      // A single in-flight write keeps a slow node from replaying stale gestures.
      let sending = false;
      post = async bytes=>{
        queued = bytes;
        if (sending) return;
        sending = true;
        try {
          while (queued && gen===generation) {
            const data=new UpdateData(UpdateDataType.DeltaUpdate,new DeltaUpdate([...queued]));
            queued=null;
            await api.update(new UpdateRequest(writeKey,data));
          }
        } catch (err) { retry(err); } finally { sending = false; }
      };
      const refresh=setInterval(()=>{ if (online && !document.hidden) sync(); },8000);
      try {
        api=new FreenetWsApi(url,{
          onOpen:sync, onClose:()=>retry(), onContractGet(){}, onContractPut(){},
          onContractUpdate(){}, onContractNotFound(){}, onDelegateResponse(){},
          onErr:e=>console.warn('Freenet',String(e.cause).slice(0,160)),
          onContractUpdateNotification(message) {
            if (gen!==generation || message.key.encode()!==ROOM) return;
            const data = message.update?.updateData;
            consume(data?.state);
            consume(data?.delta);
          }
        },'');
      } catch(err) { retry(err); }
    }
    connect();
  }
  window.addEventListener('pagehide',()=>move(-2));
  return {move,self,people};
}
