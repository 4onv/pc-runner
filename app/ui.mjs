import { PCGame } from './engine.mjs';

const $ = id => document.getElementById(id);
const canvas = $('board');
const colors = {I:'#73ddec',J:'#859ffc',L:'#ffae77',O:'#f6d676',S:'#75d6a8',T:'#d398f4',Z:'#fa8ca2'};
const interval = 1000 / 1.75;
const goal = 100;
let shapes, game, worker, phase = 'loading', message = 'Loading game…';
let pending = null, nextId = 0, actions = [], landing = null, timer;
let due = 0, remaining = interval, locks = [], capturing = false;
let binding = {code:'F8', ctrl:false, alt:false, shift:false, meta:false};
try {
  const saved = JSON.parse(localStorage.getItem('pc-runner.shortcut'));
  if (saved && typeof saved.code === 'string' && saved.code) binding = saved;
} catch { /* The shortcut still works without browser storage. */ }

function label(key) {
  const name = key.code.replace(/^(Key|Digit)(?=.)/, '').replace(/^Arrow/, '');
  return [key.ctrl && 'Ctrl', key.alt && 'Alt', key.shift && 'Shift', key.meta && 'Meta', name].filter(Boolean).join('+');
}

function setStatus(text) {
  if (message !== text) {message = text; $('status').textContent = text;}
}

function controls() {
  $('lamp').dataset.mode = phase;
  $('toggle').disabled = !['ready','running','paused'].includes(phase);
  $('toggle').textContent = phase === 'running' ? 'Pause autoplay' : phase === 'paused' ? 'Resume autoplay' : 'Start autoplay';
  $('reset').disabled = !shapes;
  $('bind').textContent = capturing ? 'Listening…' : label(binding);
  $('bind-note').hidden = !capturing;
}

function mini(piece) {
  const element = document.createElement('span');
  element.setAttribute('role','img');
  element.setAttribute('aria-label',piece || 'Empty');
  if (!piece) {element.className = 'empty';element.textContent = '—';return element;}
  element.className = 'mini';
  element.style.setProperty('--piece',colors[piece]);
  const points = shapes[piece][0];
  const xs = points.map(([x])=>x), ys = points.map(([,y])=>y);
  element.style.gridTemplateColumns = 'repeat('+(Math.max(...xs)-Math.min(...xs)+1)+',var(--u))';
  for (const [x,y] of points) {
    const cell = document.createElement('i');
    cell.style.gridColumn = x-Math.min(...xs)+1;
    cell.style.gridRow = y-Math.min(...ys)+1;
    element.append(cell);
  }
  return element;
}

function updatePieces(s) {
  if ($('hold').dataset.value !== (s.hold || '')) {
    $('hold').replaceChildren(mini(s.hold)); $('hold').dataset.value = s.hold || '';
  }
  if ($('queue').dataset.value !== s.queue) {
    $('queue').replaceChildren(...Array.from(s.queue,p=>{
      const item = document.createElement('li');item.className = 'preview';item.append(mini(p));return item;
    }));
    $('queue').dataset.value = s.queue;
  }
}

function draw() {
  if (!game) return;
  const s = game.state();
  const ratio = window.devicePixelRatio || 1;
  const w = Math.max(10, Math.round(canvas.clientWidth * ratio));
  if (canvas.width !== w || canvas.height !== w*2) {canvas.width=w;canvas.height=w*2;}
  const ctx = canvas.getContext('2d');
  const size = w/10;
  ctx.fillStyle='#191622';ctx.fillRect(0,0,w,w*2);
  ctx.fillStyle='#261f31';ctx.fillRect(0,(20-s.height)*size,w,s.height*size);
  ctx.beginPath();ctx.strokeStyle='#3b3247';ctx.lineWidth=Math.max(1,ratio*.55);
  for (let x=1;x<10;x++) {ctx.moveTo(x*size,0);ctx.lineTo(x*size,w*2);}
  for (let y=1;y<20;y++) {ctx.moveTo(0,y*size);ctx.lineTo(w,y*size);}
  ctx.stroke();
  function tile(x,y,color) {
    const pad=Math.max(1,size*.04), left=x*size+pad, top=y*size+pad, span=size-pad*2;
    ctx.fillStyle=color;ctx.fillRect(left,top,span,span);
    ctx.fillStyle='#ffffff40';ctx.fillRect(left,top,span,Math.max(1,size*.09));
    ctx.fillStyle='#261a3033';ctx.fillRect(left,top+span-size*.08,span,size*.08);
  }
  for (let y=0;y<20;y++) for (let x=0;x<10;x++) {
    const p=s.board[y][x];if(p!=='.')tile(x,y,colors[p]);
  }
  if (landing && phase !== 'complete') {
    ctx.strokeStyle=colors[landing.piece];ctx.lineWidth=Math.max(1,ratio);
    ctx.globalAlpha=.65;
    for (const [x,y] of landing.cells) ctx.strokeRect((x+.1)*size,(y+.1)*size,.8*size,.8*size);
    ctx.globalAlpha=1;
  }
  if (phase !== 'complete') for (const [x,y] of game.activeCells()) if (y>=0) tile(x,y,colors[s.piece]);
  canvas.setAttribute('aria-label','Board with '+s.placed+' pieces placed and '+s.pcs+' perfect clears');
  updatePieces(s);
  $('pcs').textContent=s.pcs;$('progress').value=s.pcs;$('placed').textContent=s.placed;
}

function finish(kind,text) {
  phase=kind;pending=null;actions=[];landing=null;
  clearTimeout(timer);setStatus(text);controls();draw();
}

function request() {
  if (phase !== 'running' || pending !== null) return;
  if (!worker) {
    worker=new Worker('./solve-worker.mjs',{type:'module'});
    worker.onmessage=({data})=>{
      if (data.id!==pending) return;
      pending=null;
      if (data.error) {finish('ended','Solver stopped. Start a new deal.');return;}
      const step=data.plan?.steps?.[0];
      if (!step) {finish('ended','No PC route. Start a new deal.');return;}
      try {
        actions=game.prepare(step);
        if (!actions?.length || actions.at(-1)!=='drop') throw Error('Invalid route');
        landing=step;
      } catch {finish('ended','Landing unreachable. Start a new deal.');return;}
      draw();
      if (phase==='running') schedule();
    };
    worker.onerror=()=>{
      worker.terminate();worker=null;
      finish('ended','Solver unavailable. Start a new deal.');
    };
  }
  if (!game.placed) setStatus('Finding a route…');
  pending=++nextId;worker.postMessage({id:pending,state:game.state()});
}

function schedule() {
  if (phase!=='running')return;
  if (!actions.length) {request();return;}
  setStatus('Autoplay on');
  const left=due-performance.now();
  const delay=actions.length===1 ? Math.max(0,left) : Math.max(5,Math.min(75,left/actions.length));
  clearTimeout(timer);
  timer=setTimeout(()=>{
    if (phase!=='running')return;
    const action=actions.shift();
    try {game.apply(action);}
    catch {finish('ended','Move unavailable. Start a new deal.');return;}
    if (action==='drop') {
      landing=null;
      const now=performance.now();locks.push(now);
      if (locks.length>16)locks.shift();
      if (locks.length>1)$('rate').textContent=((locks.length-1)*1000/(now-locks[0])).toFixed(2);
      due=now+interval;
      if (game.state().pcs>=goal) {finish('complete','100 perfect clears!');return;}
    }
    draw();schedule();
  },delay);
}

function toggle() {
  if (phase==='running') {
    phase='paused';remaining=Math.max(0,due-performance.now());
    clearTimeout(timer);locks=[];$('rate').textContent='—';
    setStatus('Paused');controls();return;
  }
  if (phase!=='ready' && phase!=='paused')return;
  phase='running';due=performance.now()+remaining;
  setStatus(pending===null?'Autoplay on':'Finding a route…');
  controls();schedule();
}

function newDeal(seed) {
  pending=null;actions=[];landing=null;locks=[];remaining=interval;
  clearTimeout(timer);
  game=new PCGame(seed,shapes);
  phase='ready';setStatus('Ready to play');
  $('seed').textContent=seed;$('rate').textContent='—';
  draw();controls();
}

$('toggle').addEventListener('click',toggle);
$('reset').addEventListener('click',()=>newDeal(crypto.getRandomValues(new Uint32Array(1))[0]));
$('bind').addEventListener('click',()=>{capturing=!capturing;controls();});
window.addEventListener('keydown',event=>{
  if (event.isComposing)return;
  if (capturing) {
    event.preventDefault();
    if (event.repeat || /^(Shift|Control|Alt|Meta)(Left|Right)$/.test(event.code))return;
    if (event.code !== 'Escape' && event.code) {
      binding={code:event.code,ctrl:event.ctrlKey,alt:event.altKey,shift:event.shiftKey,meta:event.metaKey};
      try {localStorage.setItem('pc-runner.shortcut',JSON.stringify(binding));}catch {}
    }
    capturing=false;controls();return;
  }
  if (event.code!==binding.code || event.ctrlKey!==binding.ctrl || event.altKey!==binding.alt ||
      event.shiftKey!==binding.shift || event.metaKey!==binding.meta || event.target?.isContentEditable) return;
  event.preventDefault();if (!event.repeat) toggle();
});
document.addEventListener('visibilitychange',()=>{if(document.hidden && phase==='running')toggle();});
new ResizeObserver(draw).observe(canvas);
controls();
try {
  const data=await fetch('./solver/research/shapes.json');
  if (!data.ok)throw Error('Missing piece shapes');
  shapes=await data.json();newDeal(100);
} catch {finish('ended','Game data unavailable. Reopen PC Runner.');}
