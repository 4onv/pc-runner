import {PCGame} from '../app/engine.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {chainPlan} from '../app/solver/chain.mjs';
import {solve} from '../app/solver/solver.mjs';
import {readIndex} from '../app/solver/position-index.mjs';
const start=performance.now();
const asset = name => new URL('../app/solver/' + name, import.meta.url);
const buf=gunzipSync(fs.readFileSync(asset('positions.gz')));
const index=readIndex(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length));
const book=JSON.parse(fs.readFileSync(asset('openers.json')));
const shapes=JSON.parse(fs.readFileSync(asset('research/shapes.json')));
const game=new PCGame(100,shapes);
let locks=0,falls=0,holds=0,lines=0;
while(game.pcs<100){
  const s=game.state();
  assert.equal(s.queue.length,5);
  const plan=chainPlan(s,index,book)||solve(s);
  assert.ok(plan.steps.length,'No plan after '+locks);
  const step=plan.steps[0], actions=game.prepare(step);
  assert.deepEqual(game.state(),s);
  assert.equal(actions.at(-1),'drop');
  for(const action of actions){
    if(action==='hold')holds++;
    if(action==='down')falls++;
    if(action==='drop'){
      const [x,y,r]=game.landing(game.piece,game.pose);
      const cells=shapes[step.piece][r].map(([dx,dy])=>[x+dx,y+dy]);
      const norm=a=>a.map(([x,y])=>y*10+x).sort((a,b)=>a-b);
      assert.deepEqual(norm(cells),norm(step.cells));
    }
    const result=game.apply(action);
    if(result)lines+=result.cleared;
  }
  locks++;
  if(locks%100===0)console.log(JSON.stringify({pcs:game.pcs,locks,falls,holds,lines,seconds:Math.round((performance.now()-start)/1000)}));
}
console.log('Final',JSON.stringify({pcs:game.pcs,locks,falls,holds,lines,seconds:Math.round((performance.now()-start)/1000)}));

