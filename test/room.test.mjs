import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ROOM,encode,unpack,TTL} from '../src/room.js';
import {arrange,groove} from "../src/mix.js";
import {boxes,hit,project} from "../src/paint.js";
import {chord,STEP} from '../src/music.js';
test('network rows round trip and old/future/malformed messages are ignored',()=>{
 const now=Date.now();
 for(let z=-2;z<6;z++) {
   const event={at:now,id:2**48-1,z,x:0,y:255};
   const row=encode(event);
   assert.deepEqual(unpack(row,now),[event]);
   assert.deepEqual(unpack(row,now+TTL+1),[]);
   assert.deepEqual(unpack(row,now-4500),[]);
   assert.deepEqual(unpack(row.slice(1),now),[]);
   row[12]=8;
   assert.deepEqual(unpack(row,now),[]);
 }
 assert.equal(ROOM.length,44);
});
test('each instrument blends all its players, regardless of register',()=>{
 const a={z:4,x:56,y:161},b={z:4,x:173,y:59},c={z:5,x:95,y:8};
 const combined=arrange([a,b]);
 assert.equal(combined.length,1);
 assert.deepEqual(arrange([b,a]),combined);
 assert.equal(Math.round(combined[0].x*100),45);
 assert.equal(Math.round(combined[0].y*100),57);
 assert.equal(arrange([a,b,c]).length,2);
 assert(arrange([a,{z:4,x:254,y:4}])[0].x<.42);
 assert.deepEqual(arrange([{z:-1},{z:-2}]),[]);
 const beats=[.22,.74].flatMap(x=>[.25,.67].map(y=>JSON.stringify(Array.from({length:16},(_,s)=>groove(s,x,y)))));
 assert.equal(new Set(beats).size,4);
});
test('visible fields and hit areas coincide, with connected silent alleys',()=>{
 for(const [w,h] of [[296,400],[358,680],[800,233],[1160,640],[520,180],[320,510]]){
  const grid=boxes(w,h);
  assert.equal(grid.length,6);
  const cols=grid.filter(r=>r.t===grid[0].t).length;
  grid.forEach((r,z)=>{
   assert.equal(hit(grid,r.l+1,r.t+1)[0],z);
   const [zone,x,y]=hit(grid,...project(r,.37,.68));
   assert.equal(zone,z);assert(Math.abs(x-.37)<1e-6);assert(Math.abs(y-.68)<1e-6);
   assert.equal(hit(grid,r.l-1,r.t+r.h/2)[0],-1);
   assert.equal(hit(grid,r.l+r.w+1,r.t+r.h/2)[0],-1);
  });
  for(let col=1;col<cols;col++){
    const left=grid[col-1],right=grid[col];
    assert(right.l-left.l-left.w>=28);
    for(let y=0;y<h;y++)assert.equal(hit(grid,col*w/cols,y)[0],-1);
  }
  for(let row=1;row<6/cols;row++){
    const a=grid[(row-1)*cols],b=grid[row*cols];
    assert(b.t-a.t-a.h>=26);
    for(let x=0;x<w;x++)assert.equal(hit(grid,x,row*h*cols/6)[0],-1);
  }
 }
});
test('same chord and beat for every visitor across loop boundaries',()=>{
 assert.equal(Math.round(STEP*4*84),60000);
 for(let t=0;t<256;t++) {
   assert.deepEqual(chord(t),chord(t+256));
   assert.equal(chord(t)[2].length,5);
 }
});

test('published build has no recorder or audio download',async()=>{
 const {readFileSync}=await import('node:fs');
 const page=readFileSync('dist/index.html','utf8');
 assert.equal(/createScriptProcessor|MediaRecorder|audio\/wav|id="(?:save|record|time)"|Save audio|onaudioprocess/.test(page),false);
});
