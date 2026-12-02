import {letters,saveContext} from './save.mjs';
// Rows run top to bottom. Bit 0 represents the leftmost column.
const FULL = 1023;
const bottom = 4;
const count = n => { let c = 0; while (n) { n &= n - 1; c++; } return c; };

function fits(rows, shape, x, y) {
  return shape.every(([dx,dy]) => {
    const col = x + dx, row = y + dy;
    return col >= 0 && col < 10 && row < bottom && !(row >= 0 && (rows[row] & (1 << col)));
  });
}
function lock(rows, shape, x, y, height) {
  const cells = shape.map(([dx,dy]) => [x + dx, y + dy]);
  if (cells.some(([,row]) => row < bottom - height)) return null;
  const next = rows.slice();
  for (const [col,row] of cells) next[row] |= 1 << col;
  const kept = next.filter(row => row !== FULL);
  const cleared = bottom - kept.length;
  return {rows: [...Array(cleared).fill(0), ...kept], height: height - cleared,
    cells: cells.map(([col,row]) => [col,row + 16])};
}

const cwKicks = {
  standard: [
    [[0,0],[-1,0],[-1,-1],[0,2],[-1,2]], [[0,0],[1,0],[1,1],[0,-2],[1,-2]],
    [[0,0],[1,0],[1,-1],[0,2],[1,2]], [[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]]],
  I: [
    [[0,0],[-2,0],[1,0],[-2,1],[1,-2]], [[0,0],[-1,0],[2,0],[-1,-2],[2,1]],
    [[0,0],[2,0],[-1,0],[2,-1],[-1,2]], [[0,0],[1,0],[-2,0],[1,2],[-2,-1]]]
};
export function placements(rows, height, shapes, pose, slides, piece) {
  const results = [], seenLocks = new Set();
  function add(x, y, rotation) {
    const move = lock(rows, shapes[rotation], x, y, height);
    if (!move) return;
    const key = move.cells.map(([c,r]) => r*10+c).sort((a,b)=>a-b).join(',');
    if (seenLocks.has(key)) return;
    seenLocks.add(key);
    results.push({...move,rotation});
  }
  // A piece wholly above the target band can reach every free-space orientation and column.
  if (!pose || pose[1] <= -4) {
    const orientations = new Set();
    for (let r = 0; r < 4; r++) {
      const shape = shapes[r];
      const left = Math.min(...shape.map(([x])=>x));
      const top = Math.min(...shape.map(([,y])=>y));
      const form = shape.map(([x,y])=>(y-top)*10+x-left).sort((a,b)=>a-b).join(',');
      if (orientations.has(form)) continue;
      orientations.add(form);
      for (let x = -left; fits(rows,shape,x,-4); x++) {
        let y = -4;
        while (fits(rows,shape,x,y+1)) y++;
        add(x,y,r);
      }
    }
    if (!slides) return results;
  }
  // The first successful offset is the game's rotation result.
  const start = pose && pose[1] > -4 ? pose : [3,-4,0];
  if (!fits(rows,shapes[start[2]],start[0],start[1])) return results;
  const todo = [start], seen = new Set([start.join(',')]);
  for (let i = 0; i < todo.length; i++) {
    const [x,y,r] = todo[i];
    if (!fits(rows,shapes[r],x,y+1)) add(x,y,r);
    const moves=[[x-1,y,r],[x+1,y,r],[x,y+1,r]];
    const kicks=piece==='I'?cwKicks.I:cwKicks.standard;
    for(const turn of [1,3,2]){
      const to=(r+turn)%4;
      let offsets=turn===1?kicks[r]:kicks[to].map(([a,b])=>[-a,-b]);
      if(turn===2)offsets=piece==='I'?[[0,0]]:[[0,0],[[0,-1],[1,0],[0,1],[-1,0]][r]];
      if(piece==='O')offsets=[[0,0]];
      for(const [a,b] of offsets)if(y+b>=-4 && fits(rows,shapes[to],x+a,y+b)){
        moves.push([x+a,y+b,to]);break;
      }
    }
    for (const p of moves) {
      const key = p.join(',');
      if (seen.has(key) || !fits(rows,shapes[p[2]],p[0],p[1])) continue;
      seen.add(key); todo.push(p);
    }
  }
  return results;
}

function structure(rows) {
  let holes = 0, rough = 0, previous = 0, wells = 0, left = 0, right = 0;
  const heights = [];
  for (let c=0;c<10;c++) {
    let h=0;
    for (let y=0;y<4;y++) {
      if (rows[y] & (1<<c)) { if (!h) h=4-y; }
      else if (h) holes++;
    }
    heights.push(h);
    if (c) rough += Math.abs(h-previous);
    left += c*h; right += (9-c)*h; previous=h;
  }
  for (let c=0;c<10;c++) wells += Math.max(0, Math.min(heights[c-1] ?? 4, heights[c+1] ?? 4)-heights[c]-2);
  // Prefer fillable surfaces and contiguous space for the remainder of the bag.
  return 30*holes + 2.5*rough + 5*wells + 0.2*Math.min(left,right);
}

export function solve(s, publish = () => {}) {
  const visible = s.piece+s.queue;
  let queue = visible;
  const rows = s.board.slice(-4).map(row => [...row].reduce((m,v,i)=>m | ((v!=='.')<<i),0));
  if (s.board.slice(0,-4).some(row=>row!=='..........') || !(s.height>=1 && s.height<=4))
    return {kind:'none',steps:[]};
  const root = {rows,height:s.height, index:0, hold:s.hold, steps:[], cost:0};
  const geometry = new Map();
  function children(n, ceiling, slides) {
    const i=n.index, first=n.steps.length===0;
    const choices=[];
    if (queue[i]) choices.push([queue[i],i+1,n.hold,false]);
    if (s.holdEnabled && (!first || s.canHold)) {
      const swap = n.hold || queue[i+1];
      if (swap && swap !== queue[i]) choices.push([swap,i+(n.hold?1:2),queue[i] || '?',true]);
      // Empty hold with two identical visible pieces also changes future availability.
      if (!n.hold && swap && swap===queue[i]) choices.push([swap,i+2,queue[i],true]);
    }
    const out=[];
    for(const [piece,index,hold,useHold] of choices) {
      if(!s.shapes[piece]) continue;
      const pose=first && !useHold && s.pose[1]>12 ? [s.pose[0],s.pose[1]-16,s.pose[2]] : null;
      const key=[n.rows.join('.'),ceiling,piece,pose?.join('.'),slides].join('/');
      let moves=geometry.get(key);
      if (!moves) {
        moves=placements(n.rows,ceiling,s.shapes[piece],pose,slides,piece);
        if(geometry.size>8000) geometry.clear();
        geometry.set(key,moves);
      }
      for(const m of moves){
        const step={piece,hold:useHold,cells:m.cells,rotation:m.rotation};
        const cleared=ceiling-m.height;
        out.push({rows:m.rows,height:n.height-cleared,index,hold,
          steps:[...n.steps,step],cost:n.cost+Number(useHold),score:structure(m.rows)});
      }
    }
    return out;
  }

  const occupied=rows.reduce((v,r)=>v+count(r),0);
  const known=queue.length+Number(!!s.hold);
  const targets=[];
  for(let depth=1;depth<=Math.min(known,10);depth++) {
    const lines=(occupied+depth*4)/10;
    if(Number.isInteger(lines) && lines<=s.height && rows.slice(0,4-lines).every(r=>r===0))
      targets.push({depth,lines});
  }
  function divisibleRegions(rows, ceiling) {
    // A completely filled column separates the remaining space until the PC.
    let area=0;
    for(let x=0;x<10;x++) {
      let empty=0;
      for(let y=4-ceiling;y<4;y++) if(!(rows[y] & (1<<x))) empty++;
      if(empty) area+=empty;
      else if(area%4) return false;
      else area=0;
    }
    return area%4===0;
  }
  function search(target,slides,budgetMs,starts=[root]) {
    const deadline=performance.now()+budgetMs, dead=new Set();
    let best=null, bestCost=Infinity;
    const costs=new Map();
    function visit(n,ceiling) {
      if(performance.now()>deadline) return null;
      const key=[n.rows.join('.'),n.index,n.hold,ceiling,n.steps.length].join('/');
      if(dead.has(key) || !divisibleRegions(n.rows,ceiling)) return null;
      const options=children(n,ceiling,slides).sort((a,b)=>a.score-b.score || a.cost-b.cost);
      for(const o of options) {
        if(o.rows.every(r=>r===0)){
          if(!s.bag)return o.steps;
          const depth=o.steps.length;
          if(!costs.has(depth))costs.set(depth,saveContext(s,queue,depth));
          const weights=costs.get(depth),saved=letters.indexOf(o.hold || queue[o.index] || '?');
          const cost=weights[saved]??weights.reduce((a,b)=>a+b,0)/7;
          if(cost<bestCost){bestCost=cost;best=o.steps;}
          if(cost===Math.min(...weights))return o.steps;
          continue;
        }
        if(o.steps.length>=target.depth) continue;
        const answer=visit(o,ceiling-(n.height-o.height));
        if(answer) return answer;
        if(performance.now()>deadline) return null;
      }
      dead.add(key);
      return null;
    }
    for (const n of starts) {
      const ceiling=target.lines-(s.height-n.height);
      if (ceiling<=0 || n.rows.slice(0,4-ceiling).some(Boolean)) continue;
      const path=visit(n,ceiling);
      if(path) return path;
      if(performance.now()>deadline) break;
    }
    return best;
  }
  for(const t of targets) {
    const path=search(t,false,100);
    if(path) return {kind:'solve',steps:path};
  }

  let frontier=[root];
  // Score setups after several visible placements so the first suggestion fits the known queue.
  for(let depth=0;depth<Math.min(Math.max(known-1,0),5);depth++) {
    const unique=new Map();
    for(const node of frontier) for(const n of children(node,node.height,false)){
      if(n.rows.every(r=>r===0)) return {kind:'solve',steps:n.steps};
      if (n.height===0 || n.hold==='?' || !divisibleRegions(n.rows,n.height)) continue;
      const k=[n.rows.join('.'),n.hold,n.index].join('/');
      const existing=unique.get(k);
      if(!existing || n.cost<existing.cost) unique.set(k,n);
    }
    frontier=[...unique.values()].sort((a,b)=>a.score-b.score || a.cost-b.cost).slice(0,60);
    if(!frontier.length) break;
  }
  for(const t of targets) {
    const path=search(t,true,380);
    if(path) return {kind:'solve',steps:path};
  }
  const none={kind:'none',steps:[]};
  if(!s.bag || s.bag.seen.length>s.bag.offset) return none;
  const depth=(s.height*10-occupied)/4;
  if(!Number.isInteger(depth) || depth<1 || depth>10) return none;
  // Compare the first placement across sampled legal bag orders. Only publish a
  // setup with a complete witness for its displayed continuation.
  let seed=12345;
  for(const c of visible+s.bag.seen) seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
  function shuffled(letters) {
    const pieces=[...letters];
    for(let i=pieces.length-1;i>0;i--) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const j=Math.floor(seed/4294967296*(i+1));
      [pieces[i],pieces[j]]=[pieces[j],pieces[i]];
    }
    return pieces.join('');
  }
  const alphabet='IOTLJSZ', votes=new Map(), tested=new Set();
  const firstKey=step=>[step.piece,step.hold,step.cells.map(([x,y])=>10*y+x).sort((a,b)=>a-b).join('.')].join('/');
  let leader=null;
  for(let i=0;i<10;i++) {
    let tail=shuffled([...alphabet].filter(p=>!s.bag.seen.includes(p)).join('')).slice(0,7-s.bag.offset);
    while(visible.length+tail.length<depth+1) tail+=shuffled(alphabet);
    tail=tail.slice(0,Math.max(0,depth+1-visible.length));
    if(!tail || tested.has(tail)) continue;
    tested.add(tail);queue=visible+tail;
    const target={depth,lines:s.height};
    const path=search(target,false,85,frontier) || search(target,false,100);
    if(!path || (path[0].hold && !s.hold && !s.queue)) continue;
    // Determine the shortest assumed preview needed to reproduce this witness.
    let cursor=0,heldIndex=s.hold ? -1 : null,needed=0;
    for(const step of path) {
      let played=cursor;
      if(step.hold) {
        const outgoing=cursor;
        played=heldIndex===null ? ++cursor : heldIndex;
        heldIndex=outgoing;
      }
      needed=Math.max(needed,played+1);
      cursor++;
    }
    const suffix=tail.slice(0,Math.max(0,needed-visible.length));
    if(!suffix) return {kind:'solve',steps:path};
    const key=firstKey(path[0]);
    const v=votes.get(key) || {supported:new Set(), result:{kind:'setup',steps:path,tail:suffix}};
    v.supported.add(tail); votes.set(key,v);
    if(!leader || v.supported.size>leader.supported.size) {leader=v;publish(v.result);}
  }
  if(!leader) return none;
  // Cross-check competing first placements on the same sample before choosing.
  const candidates=[...votes.entries()].sort((a,b)=>b[1].supported.size-a[1].supported.size).slice(0,4);
  for(const [key,vote] of candidates) {
    const starts=frontier.filter(n=>n.steps.length && firstKey(n.steps[0])===key);
    for(const tail of tested) {
      if(vote.supported.has(tail)) continue;
      queue=visible+tail;
      const anchors=starts.length ? starts : children(root,root.height,false).filter(n=>firstKey(n.steps[0])===key);
      if(search({depth,lines:s.height},false,24,anchors)) vote.supported.add(tail);
    }
    if(vote.supported.size>leader.supported.size) leader=vote;
  }
  return {...leader.result, supported:leader.supported.size, sampled:tested.size};
}
