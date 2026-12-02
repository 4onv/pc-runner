export function readIndex(buffer) {
  const view=new DataView(buffer),bytes=new Uint8Array(buffer);
  if(view.getUint32(0)!==0x50434932)throw Error('Unknown position index');
  const n=view.getUint32(4,true),m=view.getUint32(8,true),counts=16+view.getUint32(12,true);
  const hashes=new Float64Array(n),starts=new Uint32Array(n+1),edges=new Uint32Array(m);
  let cursor=16;
  function readUint(){
    let value=0,scale=1,b;
    do{b=bytes[cursor++];value+=(b&127)*scale;scale*=128;}while(b>=128);
    return value;
  }
  for(let i=0,h=0;i<n;i++){h+=readUint();hashes[i]=h;}
  if(cursor!==counts)throw Error('Invalid field hashes');
  cursor=counts+7*n;
  const last=new Int32Array(7*256);
  for(let i=0,e=0;i<n;i++){
    for(let p=0;p<7;p++){
      const length=bytes[counts+i*7+p];
      for(let j=0;j<length;j++){
        const v=readUint(),slot=p*256+j;
        last[slot]+=(v&1)?-(v+1)/2:v/2;
        edges[e++]=last[slot]*8+p;
      }
    }
    starts[i+1]=e;
  }
  if(cursor!==bytes.length || starts[n]!==m)throw Error('Incomplete position index');
  function find(value) {
    let a=0,b=n;
    while(a<b){const mid=(a+b)>>>1;if(hashes[mid]<value)a=mid+1;else b=mid;}
    return hashes[a]===value?a:-1;
  }
  return {hashes,starts,edges,find,n,pc2:find(1048575),pc4:find(2**40-1)};
}
export async function loadIndex(){
  const file=await fetch(new URL('./positions.gz',import.meta.url));
  if(!file.ok)throw Error('Missing position index');
  const inflated=file.body.pipeThrough(new DecompressionStream('gzip'));
  return readIndex(await new Response(inflated).arrayBuffer());
}
export function fieldHash(rows,height){
  let h=0;
  for(const row of rows.slice(-height)) {
    let mask=0;for(let i=0;i<10;i++)mask=mask*2+Number(row[i]!=='.');
    h=h*1024+mask;
  }
  const scale=1024**(4-height);
  return h*scale+scale-1;
}
