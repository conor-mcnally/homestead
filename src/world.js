// The town: what each project has built, where everything stands, and the roads between.
// It all comes from your projects, so the same projects always make the same town.

const DAY = 864e5;

// Stable pseudo-random number from any values, so the town stays put between runs.
export function hash(...parts) {
  let h = 2166136261;
  for (const ch of parts.join('|')) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
export const rand = (...parts) => hash(...parts) / 4294967296;

// ───────────────────────── how projects grow

// Each stage is a bigger building. w and h are its footprint in cells, walls included.
export const STAGES = [
  { label: 'Staked plot', at: 0, w: 3, h: 3 },
  { label: 'Tent', at: 3, w: 5, h: 3 },
  { label: 'Hut', at: 15, w: 5, h: 4 },
  { label: 'Cottage', at: 40, w: 7, h: 5 },
  { label: 'Workshop', at: 90, w: 9, h: 5 },
  { label: 'Hall', at: 180, w: 11, h: 6 },
  { label: 'Keep', at: 360, w: 13, h: 7 },
];

// Growth counts what happened in a project, whoever did it: sessions, commits, merged pull requests and age.
export function growth(p, now = Date.now()) {
  const weeks = p.first ? Math.max(0, Math.floor((now - p.first) / (7 * DAY))) : 0;
  return p.commits + 4 * p.sessions + 3 * p.merges + Math.min(26, weeks);
}
export const stageOf = (score) => STAGES.reduce((found, s, i) => (score >= s.at ? i : found), 0);
export const DORMANT_DAYS = 21;
export const settlerCount = (sessions) => (sessions ? Math.min(4, Math.ceil(sessions / 3)) : 0);

export function describe(p, now = Date.now()) {
  const score = growth(p, now);
  const stage = stageOf(score);
  const next = STAGES[stage + 1];
  const tags = p.tags || [];
  return {
    ...p,
    tags,
    score,
    stage,
    toNext: next ? next.at - score : null,
    dormant: p.last != null && now - p.last > DORMANT_DAYS * DAY,
    releases: tags.filter((t) => t.v[0] >= 1),
    tool: p.tool ?? /^tooling[\\/]/.test(p.path),
  };
}
export const byGrowth = (a, b) => b.score - a.score || a.name.localeCompare(b.name);

// ───────────────────────── seasons and the time of day

export const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
export function seasonOf(date = new Date(), south = process.env.HOMESTEAD_HEMISPHERE === 'south') {
  const i = Math.floor(((date.getMonth() + 1) % 12) / 3);
  return SEASONS[south ? (i + 2) % 4 : i];
}
export const PHASES = ['night', 'dawn', 'day', 'dusk'];
// Daylight follows the season: short winter days, long summer evenings.
const LIGHT_HOURS = { winter: [7, 9, 16, 18], spring: [6, 8, 18, 20], summer: [5, 7, 20, 22], autumn: [6, 8, 17, 19] };
export function phaseOf(date = new Date(), season = seasonOf(date)) {
  const h = date.getHours() + date.getMinutes() / 60;
  const [dawn, day, dusk, night] = LIGHT_HOURS[season];
  return h >= night || h < dawn ? 'night' : h < day ? 'dawn' : h < dusk ? 'day' : 'dusk';
}

// ───────────────────────── the map

// Ground and what stands on it. Every cell is one of these.
export const T = {
  grass: 'grass', road: 'road', square: 'square', water: 'water', bridge: 'bridge',
  floor: 'floor', wall: 'wall', door: 'door', thing: 'thing', tree: 'tree', rock: 'rock', flower: 'flower', crop: 'crop',
};
const WALKABLE = new Set([T.grass, T.road, T.square, T.bridge, T.floor, T.door, T.flower]);
export const walkable = (tile) => WALKABLE.has(tile.t);

const BOX = {
  light: { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '─', v: '│' },
  heavy: { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃' },
  double: { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' },
};

class Grid {
  constructor(w, h) {
    this.W = w; this.H = h;
    this.tiles = Array.from({ length: w * h }, () => ({ t: T.grass, b: -1 }));
  }
  in(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H; }
  at(x, y) { return this.in(x, y) ? this.tiles[y * this.W + x] : null; }
  set(x, y, tile) { if (this.in(x, y)) this.tiles[y * this.W + x] = { b: -1, ...tile }; }
}

// Smooth noise, for woods and the river's bends.
function noise(seed, x, y, scale) {
  const fx = x / scale, fy = y / scale, x0 = Math.floor(fx), y0 = Math.floor(fy);
  const s = (t) => t * t * (3 - 2 * t), tx = s(fx - x0), ty = s(fy - y0);
  const r = (a, b) => rand(seed, a, b);
  const top = r(x0, y0) + (r(x0 + 1, y0) - r(x0, y0)) * tx;
  const bottom = r(x0, y0 + 1) + (r(x0 + 1, y0 + 1) - r(x0, y0 + 1)) * tx;
  return top + (bottom - top) * ty;
}

// Cheapest way between two cells, four ways only. cost(tile, x, y) gives Infinity where you can't go.
export function route(grid, from, to, cost) {
  const { W, H } = grid, start = from[1] * W + from[0], goal = to[1] * W + to[0];
  if (start === goal) return [];
  const dist = new Float64Array(W * H).fill(Infinity), prev = new Int32Array(W * H).fill(-1);
  const heap = [];
  const push = (d, i) => {
    heap.push([d, i]);
    for (let k = heap.length - 1; k > 0;) {
      const up = (k - 1) >> 1;
      if (heap[up][0] <= heap[k][0]) break;
      [heap[up], heap[k]] = [heap[k], heap[up]]; k = up;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
      }
    }
    return top;
  };
  dist[start] = 0; push(0, start);
  while (heap.length) {
    const [d, i] = pop();
    if (i === goal) break;
    if (d > dist[i]) continue;
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx, c = j === goal ? 1 : cost(grid.tiles[j], nx, ny);
      if (c === Infinity || d + c >= dist[j]) continue;
      dist[j] = d + c; prev[j] = i; push(d + c, j);
    }
  }
  if (dist[goal] === Infinity) return null;
  const path = [];
  for (let i = goal; i !== start; i = prev[i]) path.push([i % W, (i / W) | 0]);
  return path.reverse();
}

// Offsets around a point, nearest first. Cells are about twice as tall as wide, so rows count double.
const SPIRAL = (() => {
  const out = [];
  for (let dy = -30; dy <= 30; dy++) for (let dx = -70; dx <= 70; dx++) out.push([dx, dy, dx * dx + 4 * dy * dy]);
  return out.sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]);
})();

const overlaps = (a, b, gap = 1) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

// Builds the whole town from groups of described projects ({ name, projects }), growing the map until it fits.
export function buildWorld(groups, { seed = 'homestead' } = {}) {
  for (let grow = 0; grow < 8; grow++) {
    const world = tryWorld(groups, 104 + grow * 16, 44 + grow * 6, seed);
    if (world) return world;
  }
  throw new Error('Too many projects to fit a town around them.');
}

function tryWorld(groups, W, H, seed) {
  const grid = new Grid(W, H);
  const cx = W >> 1, cy = H >> 1;
  const lots = []; // claimed ground, so nothing is built on top of anything else

  // a river down the west side
  const riverX = [];
  for (let y = 0; y < H; y++) {
    const x = Math.round(W * 0.12 + (noise(`${seed}river`, 0, y, 9) - 0.5) * 12);
    riverX.push(x);
    grid.set(x, y, { t: T.water }); grid.set(x + 1, y, { t: T.water });
  }
  const wet = (r) => { for (let y = r.y; y < r.y + r.h; y++) if (riverX[y] + 1 >= r.x && riverX[y] <= r.x + r.w) return true; return false; };

  // home, and the square in front of it
  const home = { i: 0, kind: 'home', name: 'Home', stage: 3, x: cx - 5, y: cy - 8, w: 11, h: 6 };
  const square = { x: cx - 7, y: home.y + home.h + 1, w: 15, h: 4 };
  lots.push({ x: home.x - 2, y: home.y - 1, w: home.w + 4, h: home.h + 1 }, { ...square, x: square.x - 1, w: square.w + 2 });
  const buildings = [home];

  // where each group settles: open ground around the square, other groups out in their own districts
  const districts = groups.map((g, k) => {
    if (!g.name) return { name: null, x: cx, y: cy, group: g };
    const named = groups.filter((x) => x.name), n = named.indexOf(g);
    const angle = (20 + (360 * n) / named.length) * (Math.PI / 180);
    return { name: g.name, x: Math.round(cx + Math.cos(angle) * W * 0.3), y: Math.round(cy + Math.sin(angle) * H * 0.3), group: g };
  });
  for (const d of districts) {
    const members = [...d.group.projects].sort((a, b) => (a.first || 0) - (b.first || 0) || a.name.localeCompare(b.name));
    for (const p of members) {
      const room = STAGES[Math.min(STAGES.length - 1, p.stage + 1)]; // room to grow into
      const crops = p.merges ? 4 : 0;
      const lw = room.w + 4 + crops, lh = room.h + 2; // a label row above, the front step below
      let placed = null;
      for (const [dx, dy] of SPIRAL) {
        const lot = { x: d.x + dx - (lw >> 1), y: d.y + dy - (lh >> 1), w: lw, h: lh };
        if (lot.x < 2 || lot.y < 1 || lot.x + lot.w > W - 2 || lot.y + lot.h > H - 1) continue;
        if (lots.some((o) => overlaps(o, lot)) || wet({ ...lot, x: lot.x - 1, w: lot.w + 2 })) continue;
        placed = lot; break;
      }
      if (!placed) return null;
      lots.push(placed);
      const s = STAGES[p.stage];
      buildings.push({
        i: buildings.length, kind: 'project', p, name: p.name, stage: p.stage, district: d.name,
        x: placed.x + 2 + ((room.w - s.w) >> 1), y: placed.y + 1 + (room.h - s.h), w: s.w, h: s.h, lot: placed,
      });
    }
    const mine = buildings.filter((b) => b.kind === 'project' && b.district === d.name && d.name);
    if (mine.length) {
      d.labelY = Math.min(...mine.map((b) => b.lot.y)) - 1;
      d.labelX = Math.round(mine.reduce((n, b) => n + b.lot.x + b.lot.w / 2, 0) / mine.length);
    }
  }

  // buildings, the square, and gardens
  for (const b of buildings) build(grid, b);
  for (let y = square.y; y < square.y + square.h; y++) for (let x = square.x; x < square.x + square.w; x++) grid.set(x, y, { t: T.square });
  const things = [
    [square.x, square.y, 'lantern'], [square.x + square.w - 1, square.y, 'lantern'],
    [square.x, square.y + square.h - 1, 'lantern'], [square.x + square.w - 1, square.y + square.h - 1, 'lantern'],
    [cx, square.y + 2, 'well'], [square.x + 2, square.y + 1, 'board'],
  ];
  for (const [x, y, role] of things) grid.set(x, y, { t: T.thing, role });
  // a statue in the square for every project that has reached 1.0
  const statues = buildings.filter((b) => b.p?.releases.length).slice(0, 5);
  statues.forEach((b, k) => grid.set(square.x + square.w - 3 - k * 2, square.y + 1, { t: T.thing, role: 'statue', b: b.i }));
  for (const b of buildings) {
    if (!b.p?.merges) continue;
    const n = Math.min(9, b.p.merges), gx = b.x + b.w + 1, gy = b.y + b.h - 1;
    for (let k = 0; k < n; k++) grid.set(gx + (k % 3), gy - Math.floor(k / 3), { t: T.crop, b: b.i });
  }

  // a banner by the door of everything that has released, and a sign outside every tool
  for (const b of buildings) {
    if (b.kind !== 'project') continue;
    if (b.p.releases.length) grid.set(b.x - 1, b.y + b.h - 1, { t: T.thing, role: 'flag', b: b.i });
    if (b.p.tool) grid.set(b.x + b.w, b.y + b.h - 1, { t: T.thing, role: 'sign', b: b.i });
  }

  // roads from your front door to every other
  const blocked = (x, y) => buildings.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
  const roadCost = (tile, x, y) => {
    if (blocked(x, y)) return Infinity;
    return { road: 1, bridge: 1, square: 1, grass: 3, water: 30 }[tile.t] ?? Infinity;
  };
  const front = (b) => [b.door[0], b.door[1] + 1];
  const others = buildings.slice(1).sort((a, b) => Math.hypot(a.x - cx, (a.y - cy) * 2) - Math.hypot(b.x - cx, (b.y - cy) * 2));
  for (const b of others) {
    grid.set(...front(b), { t: T.road });
    const path = route(grid, [cx, square.y + square.h - 1], front(b), roadCost);
    if (!path) return null;
    for (const [x, y] of path) {
      const tile = grid.at(x, y);
      if (tile.t === T.water) grid.set(x, y, { t: T.bridge });
      else if (tile.t === T.grass) grid.set(x, y, { t: T.road });
    }
  }
  grid.set(...front(home), { t: T.square });

  // woods, rocks and wildflowers on the ground left over, thicker towards the edges
  const near = (x, y, r) => lots.some((l) => x >= l.x - r && x < l.x + l.w + r && y >= l.y - r && y < l.y + l.h + r);
  const nearRoad = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => [T.road, T.bridge].includes(grid.at(x + dx, y + dy)?.t));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const tile = grid.at(x, y);
    if (tile.t !== T.grass || near(x, y, 1) || nearRoad(x, y)) continue;
    const edge = Math.max(Math.abs(x - cx) / (W / 2), Math.abs(y - cy) / (H / 2));
    const woods = noise(`${seed}woods`, x, y, 7) * 0.8 + edge * edge * 0.55;
    if (woods > 0.72) grid.set(x, y, { t: T.tree, kind: rand(seed, 'tree', x, y) < 0.35 ? 'pine' : 'leafy' });
    else if (rand(seed, 'rock', x, y) < 0.012) grid.set(x, y, { t: T.rock });
    else if (rand(seed, 'flower', x, y) < 0.03) grid.set(x, y, { t: T.flower, hue: hash(seed, 'hue', x, y) % 4 });
  }

  const walkIn = (r) => {
    const out = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (walkable(grid.at(x, y)) && !(x === cx && y === square.y + 2)) out.push([x, y]);
    return out;
  };
  return { ...grid, at: grid.at.bind(grid), in: grid.in.bind(grid), W, H, buildings, home, square: { ...square, walk: walkIn(square) }, districts, seed, riverX };
}

// Lays a building's walls, floor, furniture and door into the grid.
function build(grid, b) {
  const { x, y, w, h } = b, mid = x + (w >> 1);
  const dormant = b.p?.dormant;
  const set = (tx, ty, tile) => grid.set(tx, ty, { ...tile, b: b.i });
  b.interior = [];
  if (b.kind === 'project' && b.stage === 0) { // a staked plot: four stakes and a crate of supplies
    for (const [tx, ty, ch] of [[x, y, '┌'], [x + 2, y, '┐'], [x, y + 2, '└'], [x + 2, y + 2, '┘']]) set(tx, ty, { t: T.thing, role: 'stake', ch });
    set(x + 1, y + 1, { t: T.thing, role: 'crate' });
    for (const [tx, ty] of [[x + 1, y], [x, y + 1], [x + 2, y + 1], [x + 1, y + 2]]) { set(tx, ty, { t: T.floor, role: 'dirt' }); b.interior.push([tx, ty]); }
    b.door = [x + 1, y + 2];
    return;
  }
  if (b.kind === 'project' && b.stage === 1) { // a tent
    set(x + 1, y, { t: T.wall, role: 'canvas', ch: '╱' }); set(x + 2, y, { t: T.wall, role: 'canvas', ch: '▲' }); set(x + 3, y, { t: T.wall, role: 'canvas', ch: '╲' });
    set(x, y + 1, { t: T.wall, role: 'canvas', ch: '╱' }); set(x + 4, y + 1, { t: T.wall, role: 'canvas', ch: '╲' });
    for (let k = 1; k <= 3; k++) { set(x + k, y + 1, { t: T.floor, role: 'mat' }); b.interior.push([x + k, y + 1]); }
    for (let k = 0; k < 5; k++) if (k !== 2) set(x + k, y + 2, { t: T.wall, role: 'canvas', ch: '─' });
    set(x + 2, y + 2, { t: T.door, open: !dormant });
    b.door = [x + 2, y + 2];
    return;
  }
  const box = b.kind === 'home' || b.stage <= 3 ? BOX.light : b.stage === 4 ? BOX.heavy : BOX.double;
  for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) {
    const top = ty === y, bottom = ty === y + h - 1, left = tx === x, right = tx === x + w - 1;
    if (top || bottom || left || right) {
      const ch = top && left ? box.tl : top && right ? box.tr : bottom && left ? box.bl : bottom && right ? box.br : top || bottom ? box.h : box.v;
      set(tx, ty, { t: T.wall, ch, stone: b.stage >= 4 && b.kind !== 'home' });
    } else set(tx, ty, { t: T.floor });
  }
  if (h >= 5) { set(x, y + (h >> 1), { t: T.wall, role: 'window' }); set(x + w - 1, y + (h >> 1), { t: T.wall, role: 'window' }); }
  set(x + w - 3, y, { t: T.wall, role: 'chimney' });
  set(mid, y + h - 1, { t: T.door, open: !dormant });
  b.door = [mid, y + h - 1];
  // along the back wall: the hearth, then shelves, then a workbench
  const iw = w - 2;
  set(x + 1, y + 1, { t: T.thing, role: 'hearth' });
  if (b.kind === 'home') { set(x + w - 3, y + 1, { t: T.thing, role: 'bed' }); set(x + w - 2, y + 1, { t: T.thing, role: 'bed' }); }
  else set(x + w - 2, y + 1, { t: T.thing, role: 'bench' });
  for (let k = 2; k < iw - 1; k += 2) if (x + k !== mid) set(x + 1 + k, y + 1, { t: T.thing, role: 'shelf' });
  if (h >= 5 && iw >= 7) { set(mid - 2, y + 2, { t: T.thing, role: 'table' }); set(mid + 2, y + 2, { t: T.thing, role: 'table' }); }
  else if (h >= 5) set(mid - 1, y + 2, { t: T.thing, role: 'table' });
  for (let ty = y + 1; ty < y + h - 1; ty++) for (let tx = x + 1; tx < x + w - 1; tx++) if (grid.at(tx, ty).t === T.floor) b.interior.push([tx, ty]);
}
