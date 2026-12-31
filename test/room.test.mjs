import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ROOM,SIZE,CAP,TTL,KEEP,encode,unpack} from '../src/room.js';
const STEP=60000/84/4, now=Date.now(), t0=Math.ceil(now/STEP/4)*4;
const line=(key,over={})=>({t0,key,n:9,s:2,pts:Array.from({length:16},(_,i)=>[i/15,.5+.4*Math.sin(i)]),...over});
const me=(over={})=>({at:now,id:2**48-1,status:2,x:.25,y:1.1,strikes:7,sx:0,sy:1,lines:[1,2,3,4,65535].map(k=>line(k)),...over});
test('a row survives the trip with its cursor, strike and five lines',()=>{
  const b=encode(me());assert.equal(b.length,SIZE);
  const [p]=unpack(b,now);
  assert.equal(p.id,2**48-1);assert.equal(p.status,2);assert.equal(p.strikes,7);assert.equal(p.lines.length,5);
  assert(Math.abs(p.x-.25)<1e-4&&Math.abs(p.y-1.1)<1e-4&&Math.abs(p.sy-1)<1e-4);
  const l=p.lines[4];assert.deepEqual([l.t0,l.key,l.n,l.s],[t0,65535,9,2]);
  l.pts.forEach(([x,y],i)=>assert(Math.abs(x-i/15)<1e-4&&Math.abs(y-.5-.4*Math.sin(i))<1e-4));
});
test('old, future and malformed rows are ignored',()=>{
  const b=encode(me());
  assert.deepEqual(unpack(b,now+KEEP+1),[]);assert.deepEqual(unpack(b,now-4500),[]);assert.deepEqual(unpack(b.slice(1),now),[]);
  assert.deepEqual(unpack(new Uint8Array(SIZE*(CAP+1)),now),[]);assert(TTL<KEEP);
  const c=b.slice();c[12]=3;assert.deepEqual(unpack(c,now),[]);
});
test('a line that could break playback is dropped, the rest of the row stays',()=>{
  for(const bad of [{n:1},{n:17},{s:3},{s:0},{n:16,s:4},{t0:t0+1},{t0:t0+400},{t0:t0-4000},{key:0}])
    assert.equal(unpack(encode(me({lines:[line(9,bad),line(8)]})),now)[0].lines.length,1,JSON.stringify(bad));
});
test('the built page has a room, and no simulated players',()=>{
  const page=readFileSync('dist/index.html','utf8');
  assert.equal(ROOM.length,44);assert(page.includes(ROOM));
  assert.equal(/demo visitor|simulated/i.test(page),false);
});
