// Prove a first placement by branching only when the player gets another preview.
// Within a revealed branch the player may choose a different continuation.
export function proveMoves(g,roots,visible,tails,depth,startHold,choices,encode,deadline) {
  const needed=depth+Number(startHold===7);
  const tree={text:visible,kids:new Map(),count:tails.length};
  for(const tail of tails){
    let n=tree;
    for(const p of tail){
      if(!n.kids.has(p))n.kids.set(p,{text:n.text+p,kids:new Map(),count:0});
      n=n.kids.get(p);n.count++;
    }
  }
  let ticks=0;
  function checkTime(){if((++ticks&4095)===0 && performance.now()>deadline)throw timeout;}
  const timeout={};
  function terminal(node){return node===g.pc4 || node===g.pc2;}
  function decide(t,node,h,d){
    if(terminal(node))return true;
    if(d>=depth)return false;
    checkTime();
    const key=node*10+h;
    t.memo??=new Map();
    const cached=t.memo.get(key);if(cached!==undefined)return cached;
    t.q??=encode(t.text);
    let success=false;
    choices(t.q,d,h,(p,held)=>{
      if(success)return;
      for(let e=g.starts[node];e<g.starts[node+1];e++){
        const link=g.edges[e];if((link&7)!==p)continue;
        if(after(t,link>>>3,held,d+1)){success=true;break;}
      }
    });
    t.memo.set(key,success);return success;
  }
  function after(t,node,h,d) {
    if(terminal(node))return true;
    const revealed=Math.min(needed,visible.length+d+Number(startHold===7 && h!==7));
    if(t.text.length>=revealed)return decide(t,node,h,d);
    // If even a player who knew this whole continuation loses, reject the move early.
    if(!t.leaf){let leaf=t;while(leaf.kids.size)leaf=leaf.kids.values().next().value;t.leaf=leaf;}
    if(!decide(t.leaf,node,h,d))return false;
    for(const child of t.kids.values())if(!after(child,node,h,d))return false;
    return true;
  }
  let bestRoot=null,bestLoss=Infinity;
  // Count losing reveal orders when a perfect policy does not exist. Bound-aware
  // minimization discards an action as soon as it loses more branches than its rival.
  function loss(t,node,h,d,bound){
    if(terminal(node))return 0;
    if(!t.kids.size)return decide(t,node,h,d)?0:1;
    const key=node*10+h;
    if(t.memo?.get(key)===true)return 0;
    t.losses??=new Map();
    const cached=t.losses.get(key);
    if(cached!==undefined && (cached>=0 || -cached>bound))return cached>=0?cached:-cached;
    checkTime();t.q??=encode(t.text);
    let best=Math.min(t.count,bound+1);
    choices(t.q,d,h,(p,held)=>{
      for(let e=g.starts[node];best && e<g.starts[node+1];e++){
        const link=g.edges[e];if((link&7)!==p)continue;
        best=Math.min(best,afterLoss(t,link>>>3,held,d+1,best-1));
      }
    });
    t.losses.set(key,best<=bound?best:-best);return best;
  }
  function afterLoss(t,node,h,d,bound){
    if(terminal(node))return 0;
    const revealed=Math.min(needed,visible.length+d+Number(startHold===7 && h!==7));
    if(t.text.length>=revealed)return loss(t,node,h,d,bound);
    let sum=0;
    for(const child of t.kids.values()){
      sum+=afterLoss(child,node,h,d,bound-sum);
      if(sum>bound)break;
    }
    return sum;
  }
  try {
    for(const root of roots){
      if(after(tree,root.node,root.held,1))return {move:root,misses:0};
    }
    for(const bound of [1,4,16,64,tails.length]){
      for(const a of roots){
        const cap=Math.min(bound,bestLoss-1);
        const misses=afterLoss(tree,a.node,a.held,1,cap);
        if(misses<=cap){bestRoot=a;bestLoss=misses;}
      }
      if(bestRoot)break;
    }
  }catch(error){if(error!==timeout)throw error;}
  return bestRoot?{move:bestRoot,misses:bestLoss}:null;
}
