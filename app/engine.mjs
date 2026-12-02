const WIDTH = 10;
const HEIGHT = 20;
const EMPTY = '.'.repeat(WIDTH);
const spawn = () => [3, -1, 0];

// SRS clockwise offsets expressed in screen coordinates. Counterclockwise
// rotation reverses the corresponding clockwise transition.
const standardKicks = [
  [[0,0],[-1,0],[-1,-1],[0,2],[-1,2]],
  [[0,0],[1,0],[1,1],[0,-2],[1,-2]],
  [[0,0],[1,0],[1,-1],[0,2],[1,2]],
  [[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]]
];
const iKicks = [
  [[0,0],[-2,0],[1,0],[-2,1],[1,-2]],
  [[0,0],[-1,0],[2,0],[-1,-2],[2,1]],
  [[0,0],[2,0],[-1,0],[2,-1],[-1,2]],
  [[0,0],[1,0],[-2,0],[1,2],[-2,-1]]
];
const flipKick = [[0,-1],[1,0],[0,1],[-1,0]];
const offsets = {left:[-1,0], right:[1,0], down:[0,1]};
const turns = {cw:1, ccw:3, flip:2};

function cellsAt(shapes, piece, [x,y,r]) {
  return shapes[piece][r].map(([dx,dy]) => [x+dx,y+dy]);
}

export class PCGame {
  constructor(seed, shapes) {
    this.randomState = Number(seed) >>> 0;
    this.shapes = shapes;
    this.board = Array(HEIGHT).fill(EMPTY);
    this.sequence = '';
    this.base = 0;
    this.nextDraw = 0;
    this.placed = 0;
    this.pcs = 0;
    this.height = 4;
    this.hold = null;
    this.canHold = true;
    this.pose = spawn();
    this.piece = this.draw();
  }

  draw() {
    // Keep enough history for the solver while discarding old bags on long runs.
    if (this.nextDraw - this.base >= 224) {
      this.sequence = this.sequence.slice(196);
      this.base += 196;
    }
    while (this.base + this.sequence.length < this.nextDraw + 6) {
      const bag = [...'IJLOSTZ'];
      for (let i = bag.length-1; i > 0; i--) {
        this.randomState = (Math.imul(this.randomState,1664525)+1013904223) >>> 0;
        const j = Math.floor(this.randomState / 4294967296 * (i+1));
        [bag[i],bag[j]] = [bag[j],bag[i]];
      }
      this.sequence += bag.join('');
    }
    return this.sequence[this.nextDraw++ - this.base];
  }

  state() {
    const end = this.nextDraw + 5;
    const offset = end % 7;
    const start = Math.max(0,end-16);
    return {
      board:this.board.slice(), piece:this.piece, hold:this.hold,
      queue:this.sequence.slice(this.nextDraw-this.base,end-this.base),
      pose:this.pose.slice(), shapes:this.shapes, height:this.height,
      pcs:this.pcs, placed:this.placed, canHold:this.canHold, holdEnabled:true,
      bag:{offset,seen:this.sequence.slice(end-offset-this.base,end-this.base)},
      history:Array.from({length:end-start},(_,i) => [start+i,this.sequence[start+i-this.base]])
    };
  }

  activeCells() { return cellsAt(this.shapes,this.piece,this.pose); }

  fits(piece, [x,y,r]) {
    return y >= -4 && this.shapes[piece][r].every(([dx,dy]) => {
      const col = x+dx, row = y+dy;
      return col >= 0 && col < WIDTH && row < HEIGHT && (row < 0 || this.board[row][col] === '.');
    });
  }

  nextPose(piece, [x,y,r], action) {
    let candidates;
    if (action in offsets) {
      const [dx,dy] = offsets[action];
      candidates = [[x+dx,y+dy,r]];
    } else {
      const to = (r + turns[action]) % 4;
      const clockwise = piece === 'I' ? iKicks : standardKicks;
      let kicks = clockwise[r];
      if (action === 'ccw') kicks = clockwise[to].map(([a,b]) => [-a,-b]);
      if (action === 'flip') kicks = piece === 'I' ? [[0,0]] : [[0,0],flipKick[r]];
      if (piece === 'O') kicks = [[0,0]];
      candidates = kicks.map(([a,b]) => [x+a,y+b,to]);
    }
    return candidates.find(pose => this.fits(piece,pose));
  }

  landing(piece, pose) {
    const [x, y, r] = pose;
    let row = y;
    while (this.fits(piece,[x,row+1,r])) row++;
    return [x,row,r];
  }

  prepare(step) {
    const piece = step.hold ? this.hold ?? this.sequence[this.nextDraw-this.base] : this.piece;
    if (piece !== step.piece || (step.hold && !this.canHold)) throw Error('Plan is for a different piece');
    if (!Array.isArray(step.cells) || step.cells.length !== 4) throw Error('Incomplete landing');
    const target = new Set(step.cells.map(([x,y]) => y*WIDTH+x));
    const start = step.hold ? spawn() : this.pose;
    const nodes = [{pose:start,parent:-1}], visited = new Set([start.join(',')]);
    const actions = ['left','right','cw','ccw','flip','down'];
    for (let i=0; i<nodes.length; i++) {
      const {pose} = nodes[i];
      const landing = cellsAt(this.shapes,piece,this.landing(piece,pose));
      if (landing.every(([x,y]) => target.has(y*WIDTH+x))) {
        const path = ['drop'];
        for (let j=i; nodes[j].parent !== -1; j=nodes[j].parent) path.push(nodes[j].action);
        if (step.hold) path.push('hold');
        return path.reverse();
      }
      for (const action of actions) {
        const next = this.nextPose(piece,pose,action);
        if (!next) continue;
        const key = next.join(',');
        if (visited.has(key)) continue;
        visited.add(key);
        nodes.push({pose:next,parent:i,action});
      }
    }
    throw Error('Solver landing is unreachable');
  }

  apply(action) {
    if (action === 'hold') {
      if (!this.canHold) throw Error('Hold already used on this piece');
      const replacement = this.hold ?? this.draw();
      this.hold = this.piece;
      this.piece = replacement;
      this.pose = spawn();
      this.canHold = false;
      return;
    }
    if (action !== 'drop') {
      if (!(action in offsets || action in turns)) throw Error('Unknown movement');
      const next = this.nextPose(this.piece,this.pose,action);
      if (!next) throw Error('Movement is blocked');
      this.pose = next;
      return;
    }
    const cells = cellsAt(this.shapes,this.piece,this.landing(this.piece,this.pose));
    if (cells.some(([,y]) => y < HEIGHT-this.height)) throw Error('Placement exceeds the PC limit');
    const rows = this.board.map(row => [...row]);
    for (const [x,y] of cells) rows[y][x] = this.piece;
    const kept = rows.filter(row => row.includes('.')).map(row => row.join(''));
    const cleared = HEIGHT-kept.length;
    this.board = Array(cleared).fill(EMPTY).concat(kept);
    const perfectClear = cleared > 0 && kept.every(row => row === EMPTY);
    if (perfectClear) this.pcs++;
    this.height = perfectClear ? 4 : this.height-cleared;
    this.placed++;
    this.canHold = true;
    this.piece = this.draw();
    this.pose = spawn();
    return {cleared,perfectClear};
  }
}
