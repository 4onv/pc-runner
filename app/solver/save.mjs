import weights from './weights.mjs';
import boundary from './boundary-values.mjs';
export const letters='IJLOSTZ';
const masks=Array.from({length:128},(_,m)=>[...letters].filter((_,p)=>m&(1<<p)).join(''));
export function saveContext(s,stream,depth) {
  // Compare boundaries at the same draw count. With empty hold, the next active
  // is the virtual save: it and the next six draws offer the same seven choices.
  const end=s.placed+depth+1, size=(7-end%7)%7, start=end-end%7;
  let used=0, remaining=0;
  const next=[7,7];
  function observe(position,piece) {
    const id=letters.indexOf(piece);
    if(id<0)return;
    if(position===end || position===end+1)next[position-end]=id;
    if(position<start || position>=start+7) return;
    if(position<end) used|=1<<id; else remaining|=1<<id;
  }
  for(const [pos,p] of s.history??[]) observe(pos,p);
  const drawn=s.placed+Number(!!s.hold)+1;
  if(!s.hold) observe(drawn-1,s.piece);
  for(let i=1;i<stream.length;i++) observe(drawn+i-1,stream[i]);
  const sums=Array(7).fill(0);let n=0;
  for(let m=0;m<127;m++) {
    if(masks[m].length!==size || (size && ((m&used) || (m&remaining)!==remaining))) continue;
    const row=weights[masks[m]];
    const mask=size?m:127;
    const values=boundary[mask*64+next[0]*8+next[1]]??boundary[mask*64+next[0]*8+7]??boundary[mask*64+63];
    for(let p=0;p<7;p++) sums[p]+=(40950-values[p])+row[p]/4294967296;
    n++;
  }
  return sums.map(v=>n?v/n:0);
}
