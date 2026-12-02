import {fieldHash} from './position-index.mjs';
import {letters, saveContext} from './save.mjs';
import {placements} from './solver.mjs';
import {proveMoves} from './policy.mjs';

const EMPTY=7, UNKNOWN=8;
const rev=Array.from({length:1024},(_,n)=>parseInt(n.toString(2).padStart(10,'0').split('').reverse().join(''),2));
const enumerate=(pool,k)=>{
  if(!k)return [''];
  const out=[];
  for(const p of pool)for(const suffix of enumerate(pool.replace(p,''),k-1))out.push(p+suffix);
  return out;
};
function continuations(s,length){
  if(length<=0)return [''];
  if(!s.bag)return [];
  const pool=[...letters].filter(c=>!s.bag.seen.includes(c)).join('');
  const first=Math.min(length,7-s.bag.offset);
  if(pool.length<first)return [];
  // Large incomplete previews use deterministic sampling without materializing millions of orders.
  const cap=1200, out=new Set();
  let seed=24691+s.placed;
  for(const c of s.piece+s.queue)seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const perm=(n,k)=>k===0?1:n*perm(n-1,k-1);
  const count=perm(pool.length,first)*perm(7,Math.min(7,length-first));
  if(count<=cap && length-first<=7){
    const rest=enumerate(letters,length-first);
    for(const a of enumerate(pool,first))for(const b of rest)out.add(a+b);
  } else {
    for(let i=0;i<cap;i++){
      let tail='',bag=pool;
      while(tail.length<length){
        if(tail.length===first || !bag.length)bag=letters;
        const j=Math.floor(random()*bag.length);tail+=bag[j];bag=bag.slice(0,j)+bag.slice(j+1);
      }
      out.add(tail);
    }
  }
  const values=[...out];
  for(let i=values.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[values[j],values[i]]=[values[i],values[j]];}
  values.exhaustive=count<=cap && length-first<=7;
  return values;
}

function expandRoute(s,graph,route){
  let rows=s.board.slice(-4).map(row=>[...row].reduce((m,p,x)=>m|((p!=='.')<<x),0)),height=s.height;
  const steps=[];
  for(const [pieceId,hold,node] of route){
    const p=letters[pieceId],pose=!steps.length && !hold && s.pose[1]>12?[s.pose[0],s.pose[1]-16,s.pose[2]]:null;
    const match=m=>{
      let h=0;for(const r of m.rows.slice(-m.height || 4))h=h*1024+rev[r];
      if(m.height===0)h=0;
      return h*1024**(4-m.height)+1024**(4-m.height)-1===graph.hashes[node];
    };
    let move=placements(rows,height,s.shapes[p],pose,false,p).find(match);
    if(!move)move=placements(rows,height,s.shapes[p],pose,true,p).find(match);
    if(!move)return null;
    steps.push({piece:p,hold,cells:move.cells,rotation:move.rotation});
    rows=move.rows;height=move.height;
  }
  return steps;
}
export function chainPlan(s,g,opening={}) {
  if(s.board.slice(0,-4).some(r=>r!=='..........') || s.height<1 || s.height>4)return null;
  const root=g.find(fieldHash(s.board,s.height));
  if(root<0)return null;
  const occ=s.board.slice(-4).join('').replaceAll('.','').length;
  const depth=(s.height*10-occ)/4;
  if(!Number.isInteger(depth)||depth<=0||depth>10)return null;
  const visible=s.piece+s.queue, startHold=s.hold?letters.indexOf(s.hold):EMPTY;
  const firstBag=visible.length===6 && new Set(visible).size===6?visible+[...letters].find(p=>!visible.includes(p)):visible.slice(0,7);
  const hint=!s.placed && !s.hold?opening[firstBag]:null;
  const roots=[];
  function choices(q,d,h,cb){
    const i=d+Number(startHold===EMPTY && h!==EMPTY);
    const active=q[i]??UNKNOWN;
    if(active<7)cb(active,h,false);
    if(!s.holdEnabled || (!d && !s.canHold))return;
    const swap=h===EMPTY?(q[i+1]??UNKNOWN):h;
    if(swap<7 && (swap!==active || h===EMPTY))cb(swap,active,true);
  }
  const encode=q=>Array.from(q,c=>letters.indexOf(c));
  choices(encode(visible),0,startHold,(p,held,hold)=>{
    for(let e=g.starts[root];e<g.starts[root+1];e++){
      const link=g.edges[e];if((link&7)!==p)continue;
      const node=link>>>3;
      roots.push({node,p,hold,held,hit:0,cost:0,prior:Number(hint?.[0]===g.hashes[node] && hint?.[1]===p)});
    }
  });
  if(!roots.length)return null;
  roots.sort((a,b)=>b.prior-a.prior);
  // A low falling piece can have fewer reachable locks than a fresh spawn.
  if(s.pose[1]>12)for(let i=roots.length-1;i>=0;i--){
    const a=roots[i];if(!expandRoute(s,g,[[a.p,a.hold,a.node]]))roots.splice(i,1);
  }
  // Each query memoizes a fixed deal and a requested end save; field depth determines queue index.
  function query(stream,targetDepth,want,preferences){
    const q=encode(stream), terminal=targetDepth===depth?g.pc4:g.pc2;
    const failed=new Set(),route=[];
    function visit(node,h,d) {
      const i=d+Number(startHold===EMPTY && h!==EMPTY);
      if(node===g.pc4 || node===g.pc2){
        const saved=h===EMPTY?(q[i]??UNKNOWN):h;
        return node===terminal && (want===-1 || want===saved)?{saved,d}:null;
      }
      if(d>=targetDepth)return null;
      if(want>=0 && h!==want && !q.slice(i,targetDepth+Number(startHold===EMPTY)).includes(want))return null;
      const key=node*10+h;
      if(failed.has(key))return null;
      let result=null;
      choices(q,d,h,(p,held,hold)=>{
        if(result)return;
        for(let e=g.starts[node];e<g.starts[node+1];e++){
          const link=g.edges[e];if((link&7)!==p)continue;
          const dest=link>>>3;
          result=visit(dest,held,d+1);
          if(result){route.push([p,hold,dest]);break;}
        }
      });
      if(!result)failed.add(key);
      return result;
    }
    return a=>{
      route.length=0;
      const end=visit(a.node,a.held,1);
      if(!end)return null;
      const penalty=preferences[end.saved]??(preferences.reduce((a,b)=>a+b,0)/7);
      return {route:[[a.p,a.hold,a.node],...route.reverse()],saved:end.saved,penalty};
    };
  }
  function result(hit,stream) {
    const steps=expandRoute(s,g,hit.route);if(!steps)return null;
    let cursor=0,held=startHold===EMPTY?null:-1,needed=0;
    for(const step of steps){let used=cursor;if(step.hold){const old=cursor;used=held===null?++cursor:held;held=old;}needed=Math.max(needed,used+1);cursor++;}
    const tail=stream.slice(visible.length,needed);
    // A hold swap on the last piece may introduce an unseen save without affecting the clear.
    const saved=held===null?cursor:held;
    const savedPiece=saved===-1?s.hold:(stream[saved]??null);
    return {kind:tail?'setup':'solve',steps,tail,save:savedPiece,
      saveAssumed:saved>=visible.length,virtualSave:held===null};
  }
  const targets=[depth-5,depth].filter(d=>d>0);
  let confirmed=null, confirmedCost=Infinity;
  for(const d of targets){
    if(d>visible.length+Number(!!s.hold))continue;
    const pref=saveContext(s,visible,d);
    const rank=[...new Set([...(s.hold??''),...visible])].map(p=>letters.indexOf(p)).sort((a,b)=>pref[a]-pref[b]);
    for(const save of [...rank,-1]){
      if(save>=0 && pref[save]>=confirmedCost)continue;
      const check=query(visible,d,save,pref);
      for(const a of roots){
        const found=check(a);if(!found || found.penalty>=confirmedCost)continue;
        const plan=result(found,visible);if(plan){confirmed=plan;confirmedCost=found.penalty;break;}
      }
      if(confirmedCost===0)return confirmed;
    }
  }
  if(confirmed)return confirmed;
  const tails=continuations(s,depth+Number(startHold===EMPTY)-visible.length);
  if(!tails.length)return null;
  let candidates=roots;
  const limit=Math.min(tails.length,64);
  for(let i=0;i<limit;i++){
    const stream=visible+tails[i],pref=saveContext(s,stream,depth),check=query(stream,depth,-1,pref);
    const saves=[...new Set([...(s.hold??''),...stream])].map(p=>letters.indexOf(p)).sort((a,b)=>pref[a]-pref[b]);
    const searches=new Map();
    for(const a of candidates){
      let found=check(a);if(!found)continue;
      for(const p of (i<6?saves:[])){
        if(pref[p]>=found.penalty)break;
        if(!searches.has(p))searches.set(p,query(stream,depth,p,pref));
        const better=searches.get(p)(a);
        if(better){found=better;break;}
      }
      a.hit++;a.cost+=found.penalty;
      if(!a.hitRoute || found.penalty<a.hitRoute.penalty){a.hitRoute=found;a.stream=stream;}
    }
    // Spend the remaining sample budget on first moves with the best observed coverage.
    if([3,11,27].includes(i)){
      candidates.sort((a,b)=>b.hit-a.hit || b.prior-a.prior || a.cost-b.cost);
      candidates=candidates.slice(0,i===3?12:i===11?6:3);
    }
  }
  candidates.sort((a,b)=>b.hit-a.hit || a.cost-b.cost || b.prior-a.prior);
  let policyMove=null,policyLoss;
  if(tails.exhaustive && s.bag && s.queue.length>=5 && s.bag.offset===s.bag.seen.length){
    const ordered=[...new Set([...candidates,...roots])];
    const policy=proveMoves(g,ordered,visible,tails,depth,startHold,choices,encode,performance.now()+1700);
    policyMove=policy?.move;policyLoss=policy?.misses;
    if(policyMove){
      if(!policyMove.hitRoute){
        const stream=visible+tails[0];
        for(const d of targets){
          const hit=query(stream,d,-1,saveContext(s,stream,d))(policyMove);
          if(hit){policyMove.hitRoute=hit;policyMove.stream=stream;break;}
        }
      }
      candidates=[policyMove,...candidates.filter(a=>a!==policyMove)];
    }
  }
  for(const a of candidates){
    if(!a.hitRoute)continue;
    const finishDepth=a.hitRoute.route.length;
    const pref=saveContext(s,a.stream,finishDepth);
    const options=[...new Set([...(s.hold??''),...a.stream])].map(p=>letters.indexOf(p)).sort((x,y)=>pref[x]-pref[y]);
    for(const p of options){
      if(pref[p]>=a.hitRoute.penalty)break;
      const better=query(a.stream,finishDepth,p,pref)(a);if(better){a.hitRoute=better;break;}
    }
    const plan=result(a.hitRoute,a.stream);
    if(plan)return {...plan,supported:a.hit,sampled:limit,allReveals:a===policyMove && policyLoss===0?tails.length:0};
  }
  return null;
}
