// How the town looks: every cell of the map, the light, the people, the weather, and the panels beside it.
import { STAGES, T, hash, rand } from './world.js';
import { ACTIVITY_WORDS, TRAITS } from './settlers.js';
import { ago } from './chronicle.js';

const DAY = 864e5;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ───────────────────────── colours, kept low and earthy so the light does the work

export const UI = {
  text: [214, 204, 186], dim: [128, 120, 138], faint: [84, 78, 96], accent: [240, 196, 120], rule: [62, 56, 74],
  bg: [19, 17, 25], panel: [27, 24, 35], panelRim: [90, 78, 110], void: [12, 11, 16], good: [150, 206, 140],
};
const GROUND = {
  spring: { bg: [30, 42, 31], fg: [84, 118, 74], road: [60, 50, 38] },
  summer: { bg: [33, 44, 28], fg: [100, 130, 70], road: [64, 52, 36] },
  autumn: { bg: [42, 38, 29], fg: [140, 110, 64], road: [62, 48, 34] },
  winter: { bg: [48, 52, 60], fg: [176, 186, 202], road: [66, 62, 64] },
};
const WOOD = [178, 140, 100], STONE = [170, 170, 180], FLOOR = [40, 32, 26], STONE_FLOOR = [42, 42, 48];
const WARM = [255, 206, 120];
const FLOWERS = [[220, 140, 170], [230, 204, 110], [176, 150, 220], [226, 226, 230]];
const AMBIENT = { day: [1, 1, 1], dawn: [0.78, 0.72, 0.8], dusk: [0.74, 0.62, 0.64], night: [0.46, 0.5, 0.68] };

// ───────────────────────── what's going on, for drawing

// Is anyone up in this building with a lamp on?
export function lampsOn(b, ctx) {
  if (b.kind === 'home') return ctx.current === 'home' || (!ctx.current && ctx.hour >= 16 && ctx.hour < 23);
  if (ctx.current === b.p.path) return true;
  return !b.p.dormant && b.p.last && ctx.now - b.p.last < 7 * DAY && ctx.hour >= 16 && ctx.hour < 23;
}
const fireGoing = (b, ctx) => b.kind === 'home' || ctx.current === b.p?.path || (b.p?.last && ctx.now - b.p.last < DAY);

function look(tile, x, y, ctx) {
  const g = GROUND[ctx.season], winter = ctx.season === 'winter';
  const b = tile.b >= 0 ? ctx.world.buildings[tile.b] : null;
  const asleep = b?.p?.dormant;
  switch (tile.t) {
    case T.grass: {
      const r = hash('grass', x, y) % 100;
      const ch = ctx.season === 'winter' ? (r < 5 ? '.' : ' ') : r < 3 ? '"' : r < 7 ? ',' : r < 12 ? '.' : ' ';
      return { ch, fg: g.fg, bg: g.bg };
    }
    case T.flower:
      if (winter) return { ch: '.', fg: g.fg, bg: g.bg };
      if (ctx.season === 'autumn') return { ch: ',', fg: [150, 104, 60], bg: g.bg };
      return { ch: '*', fg: FLOWERS[tile.hue], bg: g.bg };
    case T.road: return { ch: hash('road', x, y) % 3 ? ' ' : '·', fg: mix(g.road, [200, 180, 150], 0.25), bg: g.road };
    case T.square: return { ch: (x + y) % 2 ? '·' : ' ', fg: [96, 92, 88], bg: winter ? [70, 70, 74] : [52, 50, 48] };
    case T.water: {
      const wave = (x * 3 + y * 7 + Math.floor(ctx.t * 1.5)) % 9 === 0;
      return winter ? { ch: wave ? '~' : '─', fg: [168, 196, 220], bg: [62, 84, 108] } : { ch: wave ? '~' : '≈', fg: [84, 126, 172], bg: [22, 38, 60] };
    }
    case T.bridge: return { ch: '═', fg: [150, 112, 76], bg: [66, 50, 36] };
    case T.tree: {
      const pine = tile.kind === 'pine', h = hash('leaf', x, y);
      const leaf = pine
        ? (winter ? [120, 156, 140] : [58, 112, 82])
        : { spring: [100, 156, 86], summer: [74, 132, 64], autumn: [[200, 120, 60], [214, 168, 72], [178, 96, 56]][h % 3], winter: [130, 116, 104] }[ctx.season];
      const ch = pine ? '♠' : '♣';
      return { ch, fg: leaf, bg: mix(g.bg, [0, 0, 0], 0.22) };
    }
    case T.rock: return { ch: '•', fg: [130, 130, 138], bg: g.bg };
    case T.crop: {
      const c = { spring: [[120, 176, 96], ','], summer: [[134, 176, 80], 'ψ'], autumn: [[214, 180, 92], 'ψ'], winter: [[150, 150, 156], '·'] }[ctx.season];
      return { ch: c[1], fg: c[0], bg: [52, 42, 32] };
    }
    case T.floor: {
      if (tile.role === 'dirt') return { ch: ' ', fg: g.fg, bg: mix(g.bg, [60, 48, 36], 0.5) };
      if (tile.role === 'mat') return { ch: ' ', fg: g.fg, bg: [56, 46, 36] };
      const stone = b && b.kind !== 'home' && b.stage >= 4;
      const bg = asleep ? mix(stone ? STONE_FLOOR : FLOOR, [0, 0, 0], 0.4) : stone ? STONE_FLOOR : FLOOR;
      return { ch: hash('floor', x, y) % 4 ? ' ' : '·', fg: mix(bg, [255, 255, 255], 0.14), bg };
    }
    case T.door: {
      const bg = b?.stage <= 1 && b.kind !== 'home' ? [56, 46, 36] : FLOOR;
      return tile.open ? { ch: "'", fg: WOOD, bg } : { ch: '+', fg: [150, 112, 76], bg };
    }
    case T.wall: {
      if (tile.role === 'canvas') return { ch: tile.ch, fg: asleep ? [140, 132, 110] : [214, 200, 160], bg: g.bg };
      const base = tile.stone ? STONE : WOOD;
      const fg = asleep ? mix(base, [80, 110, 70], 0.4) : base; // ivy creeps over a quiet building
      const bg = tile.stone ? STONE_FLOOR : FLOOR;
      if (tile.role === 'window') {
        const lit = ctx.dark && lampsOn(b, ctx);
        return { ch: lit ? '▪' : '▫', fg: lit ? WARM : fg, bg, glow: lit };
      }
      if (tile.role === 'chimney') return { ch: '▀', fg: [116, 108, 104], bg };
      return { ch: tile.ch, fg, bg };
    }
    case T.thing: {
      const outside = ['flag', 'sign', 'stake', 'crate'].includes(tile.role);
      const bg = outside ? g.bg : b ? (b.kind !== 'home' && b.stage >= 4 ? STONE_FLOOR : FLOOR) : [52, 50, 48];
      const sq = winter ? [70, 70, 74] : [52, 50, 48];
      switch (tile.role) {
        case 'hearth': {
          const on = fireGoing(b, ctx);
          const flick = on && Math.sin(ctx.t * 6 + x) > 0.2;
          return { ch: '¤', fg: on ? (flick ? [255, 170, 80] : [240, 130, 60]) : [110, 90, 76], bg, glow: on };
        }
        case 'shelf': return { ch: '≡', fg: [150, 116, 84], bg };
        case 'bench': return { ch: 'π', fg: [176, 136, 94], bg };
        case 'table': return { ch: '╥', fg: [150, 116, 84], bg };
        case 'bed': return { ch: '▬', fg: [176, 120, 124], bg };
        case 'stake': return { ch: tile.ch, fg: [150, 112, 76], bg: g.bg };
        case 'crate': return { ch: '■', fg: [160, 122, 80], bg: mix(g.bg, [60, 48, 36], 0.5) };
        case 'lantern': return { ch: '¡', fg: ctx.dark ? WARM : [140, 130, 120], bg: sq, glow: ctx.dark };
        case 'well': return { ch: 'O', fg: [140, 170, 200], bg: sq };
        case 'board': return { ch: '▤', fg: [196, 164, 112], bg: sq };
        case 'statue': return { ch: 'Ω', fg: [206, 206, 216], bg: sq };
        case 'flag': return { ch: '⚑', fg: [232, 190, 90], bg: g.bg };
        case 'sign': return { ch: '⚒', fg: [190, 180, 170], bg: g.bg };
        default: return { ch: '?', fg: UI.dim, bg };
      }
    }
    default: return { ch: ' ', fg: g.fg, bg: g.bg };
  }
}

// ───────────────────────── the map

// The viewport onto the town, as cells: { ch, fg, bg }.
export function drawMap(game, w, h) {
  const { world, cam } = game, ctx = game.ctx;
  const cells = new Array(w * h);
  const put = (vx, vy, cell) => { if (vx >= 0 && vy >= 0 && vx < w && vy < h) cells[vy * w + vx] = { ...cells[vy * w + vx], ...cell }; };
  const toView = (x, y) => [x - cam.x, y - cam.y];

  for (let vy = 0; vy < h; vy++) for (let vx = 0; vx < w; vx++) {
    const tile = world.at(cam.x + vx, cam.y + vy);
    cells[vy * w + vx] = tile ? look(tile, cam.x + vx, cam.y + vy, ctx) : { ch: ' ', fg: UI.void, bg: UI.void, glow: true };
  }

  // smoke from chimneys with a fire going, and z's over sleeping houses
  for (const b of world.buildings) {
    if (b.stage < 2 && b.kind !== 'home') continue;
    const [cx, cy] = toView(b.x + b.w - 3, b.y - 1);
    if (fireGoing(b, ctx)) {
      for (let k = 0; k < 3; k++) {
        const a = (ctx.t * 0.35 + k / 3 + rand('smoke', b.i) ) % 1;
        const sx = Math.round(cx + Math.sin(ctx.t * 0.8 + k * 2) * 0.6 + a * 2), sy = Math.round(cy - a * 3);
        const cell = cells[sy * w + sx];
        if (cell && sx >= 0 && sx < w && !cell.label) put(sx, sy, { ch: a < 0.4 ? '°' : '∘', fg: mix([170, 166, 170], cell.bg, a * 0.8) });
      }
    }
    const sleepers = game.people.some((s) => s.act === 'sleep' && (s.b === b || (s.you && b.kind === 'home')));
    if (sleepers) {
      const a = (ctx.t * 0.25 + rand('z', b.i)) % 1;
      const [zx, zy] = toView(b.x + 1 + Math.round(a * 2), b.y - 1 - Math.round(a * 2));
      const cell = cells[zy * w + zx];
      if (cell && zx >= 0 && zx < w && zy >= 0) put(zx, zy, { ch: a < 0.5 ? 'z' : 'Z', fg: mix([190, 186, 220], cell.bg, a * 0.7) });
    }
  }

  // names over the buildings, and the districts' names over them
  if (game.labels) {
    for (const b of world.buildings) {
      const name = b.kind === 'home' ? 'home' : b.name;
      const [lx, ly] = toView(b.x + Math.floor((b.w - name.length) / 2), b.y - 1);
      const here = ctx.current && (b.p?.path === ctx.current || (b.kind === 'home' && ctx.current === 'home'));
      const fg = here ? UI.accent : b.p?.dormant ? [150, 144, 132] : [222, 214, 196];
      [...name].forEach((ch, k) => put(lx + k, ly, { ch, fg, label: true, glow: true }));
    }
    for (const d of world.districts) {
      if (!d.name || d.labelY == null) continue;
      const text = `~ ${d.name} ~`;
      const [lx, ly] = toView(d.labelX - (text.length >> 1), d.labelY);
      [...text].forEach((ch, k) => put(lx + k, ly, { ch, fg: [176, 164, 204], label: true, glow: true }));
    }
  }

  // people
  for (const s of game.people) {
    if (s.hidden) continue;
    const [vx, vy] = toView(s.x, s.y);
    if (s.you) { put(vx, vy, { ch: '@', fg: [255, 220, 130], glow: true, bold: true }); continue; }
    const idle = !s.path.length && s.act === 'work';
    const busy = idle && Math.floor(ctx.t * 1.3 + rand(s.id) * 7) % 5 === 0; // stopping to do their kind of work
    put(vx, vy, { ch: busy ? TRAITS[s.trait].mark : '☺', fg: TRAITS[s.trait].color });
  }

  // a spark where a commit just landed
  for (const sp of game.sparks) {
    const [vx, vy] = toView(Math.round(sp.x), Math.round(sp.y));
    put(vx, vy, { ch: sp.age < 6 ? '✦' : '·', fg: mix([255, 236, 160], [200, 140, 60], sp.age / 14), glow: true });
  }

  // weather, falling across the view
  if (ctx.weather !== 'clear') {
    const snow = ctx.weather === 'snow';
    for (const f of game.weather) {
      const vx = Math.round(f.x) % w, vy = Math.round(f.y);
      const cell = cells[vy * w + vx];
      if (!cell || cell.label || vy < 0 || vy >= h) continue;
      put(vx, vy, snow ? { ch: f.s > 0.5 ? '*' : '·', fg: [236, 240, 250] } : { ch: '/', fg: [120, 150, 196] });
    }
  }
  // fireflies on summer nights
  if (ctx.season === 'summer' && ctx.phase === 'night') {
    for (let k = 0; k < 14; k++) {
      const vx = Math.floor(rand('fly', k, Math.floor(ctx.t / 3)) * w), vy = Math.floor(rand('fly', k, 'y', Math.floor(ctx.t / 3)) * h);
      if (Math.sin(ctx.t * 3 + k) > 0.3) put(vx, vy, { ch: '·', fg: [250, 232, 120], glow: true });
    }
  }

  light(cells, game, w, h);

  // what the mouse is over, and what's selected
  const sel = game.selected, hov = game.hover;
  for (let vy = 0; vy < h; vy++) for (let vx = 0; vx < w; vx++) {
    const x = cam.x + vx, y = cam.y + vy, tile = world.at(x, y), cell = cells[vy * w + vx];
    if (!tile) continue;
    const of = (t) => t && ((t.kind === 'building' && (tile.b === t.b.i || (y === t.b.y - 1 && x >= t.b.x && x < t.b.x + t.b.w)))
      || (t.kind === 'person' && !t.s.hidden && t.s.x === x && t.s.y === y)
      || (t.kind === 'thing' && t.x === x && t.y === y));
    if (of(sel)) cell.bg = mix(cell.bg, UI.accent, 0.28);
    else if (of(hov)) cell.bg = mix(cell.bg, [255, 255, 255], 0.14);
  }
  return cells;
}

// Night falls on everything except what's lit: lamps in the square, windows, hearths, you.
function light(cells, game, w, h) {
  const { ctx, cam, world } = game;
  const amb = AMBIENT[ctx.phase];
  if (ctx.phase === 'day') return;
  const sources = [];
  const sq = world.square;
  for (const [x, y] of [[sq.x, sq.y], [sq.x + sq.w - 1, sq.y], [sq.x, sq.y + sq.h - 1], [sq.x + sq.w - 1, sq.y + sq.h - 1]]) sources.push([x, y, 4, 0.9]);
  for (const b of world.buildings) if (lampsOn(b, ctx)) sources.push([b.x + b.w / 2, b.y + b.h / 2, Math.max(b.w / 2, 2) + 3, 0.85]);
  for (const s of game.people) if (s.you && !s.hidden) sources.push([s.x, s.y, 3, 0.6]);
  const live = sources.filter(([x, y, r]) => x + r * 2 >= cam.x && x - r * 2 <= cam.x + w && y + r >= cam.y && y - r <= cam.y + h);
  for (let vy = 0; vy < h; vy++) for (let vx = 0; vx < w; vx++) {
    const cell = cells[vy * w + vx];
    if (cell.glow) continue;
    const x = cam.x + vx, y = cam.y + vy;
    let warm = 0;
    for (const [sx, sy, r, k] of live) {
      const d2 = ((x - sx) / 2) ** 2 + (y - sy) ** 2;
      warm += k / (1 + (d2 * 4) / (r * r));
    }
    warm = Math.min(1.1, warm);
    const f = [amb[0] + warm * 1.0, amb[1] + warm * 0.78, amb[2] + warm * 0.45];
    cell.fg = cell.fg.map((v, i) => Math.min(255, v * f[i]));
    cell.bg = cell.bg.map((v, i) => Math.min(255, v * f[i]));
  }
}

// ───────────────────────── the panels

export const wrap = (text, width) => {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      if (line && (line + ' ' + word).length > width) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
      while (line.length > width) { out.push(line.slice(0, width)); line = line.slice(width); }
    }
    out.push(line);
  }
  return out;
};

const bar = (frac, width) => '█'.repeat(Math.round(frac * width)) + '░'.repeat(width - Math.round(frac * width));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const date = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// Lines for the side panel: [text, colour] pairs. What you're pointing at, or the town at a glance.
export function panel(game, target) {
  const { ctx, world } = game;
  const L = [];
  const head = (s) => L.push([s, UI.accent]);
  const line = (s, c = UI.text) => L.push([s, c]);
  const gap = () => L.push(['', UI.text]);
  if (!target) {
    const projects = world.buildings.filter((b) => b.kind === 'project');
    const releases = projects.reduce((n, b) => n + b.p.releases.length, 0);
    const biggest = [...projects].sort((a, b) => b.p.score - a.p.score)[0];
    head('The town');
    line(`${plural(projects.length, 'building')} · ${plural(game.settlers.length, 'settler')}`);
    if (biggest) line(`Biggest: ${biggest.name}, a ${STAGES[biggest.stage].label.toLowerCase()}`, UI.dim);
    if (releases) line(`${plural(releases, 'release')} on the banners`, UI.dim);
    gap();
    line(ctx.current ? `You're ${ctx.current === 'home' ? 'working from home' : `in ${ctx.current}`}.` : ctx.hour >= 23 || ctx.hour < 7 ? 'You should be asleep.' : "You're at home.", UI.text);
    line(`${plural(ctx.today, 'session')} today.`, UI.dim);
    const awake = game.settlers.filter((s) => ['work', 'visit', 'social'].includes(s.act)).length;
    line(awake ? `${awake} of ${game.settlers.length} settlers are up.` : 'The settlers are asleep.', UI.dim);
    const out = game.settlers.filter((s) => s.act === 'visit').length;
    if (out) line(`${out} ${out === 1 ? 'is' : 'are'} out visiting.`, UI.dim);
    gap();
    line('Hover or click anything.', UI.faint);
    return L;
  }
  if (target.kind === 'building' && target.b.kind === 'home') {
    head('Home');
    line('The top of your projects folder.', UI.dim);
    line(ctx.current === 'home' ? 'You\'re working from here now.' : 'Where you start, and where you sleep.', UI.dim);
    gap();
    line('Sessions started here go to whichever project they worked on.', UI.faint);
    return L;
  }
  if (target.kind === 'building') {
    const b = target.b, p = b.p, s = STAGES[b.stage], next = STAGES[b.stage + 1];
    head(p.name);
    line(`${s.label}${b.district ? ` · ${b.district}` : ''}${p.tool ? ' · a tool' : ''}`, UI.dim);
    if (next) {
      line(`${bar((p.score - s.at) / (next.at - s.at), 18)} ${next.label}`, UI.good);
      line(`${p.toNext} more to grow`, UI.faint);
    } else line('Fully grown.', UI.good);
    gap();
    line(`${plural(p.commits, 'commit')} · ${plural(p.sessions, 'session')}`);
    if (p.merges) line(`${plural(p.merges, 'merged pull request')}`);
    line(`Last worked on ${ago(p.last, ctx.now)}`, UI.dim);
    if (p.first) line(`Founded ${date(p.first)}`, UI.dim);
    if (p.releases.length) line(`⚑ ${plural(p.releases.length, 'release')}, latest ${p.releases.at(-1).name}`, [232, 190, 90]);
    if (p.dormant) line('Quiet for now: door shut, not gone.', [150, 160, 130]);
    const folk = game.settlers.filter((x) => x.b === b);
    if (folk.length) {
      gap();
      for (const f of folk) line(`☺ ${f.name}, ${TRAITS[f.trait].name.toLowerCase()} · ${doing(f).toLowerCase()}`, TRAITS[f.trait].color);
    }
    const guests = game.settlers.filter((x) => x.act === 'visit' && x.visiting === b);
    if (guests.length) {
      gap();
      line('Visiting:', UI.dim);
      for (const g of guests) line(`☺ ${g.name}, from ${g.b.name}`, TRAITS[g.trait].color);
    }
    if (p.about) { gap(); for (const l of wrap(p.about, game.panelWidth)) line(l, UI.faint); }
    return L;
  }
  if (target.kind === 'person' && target.s.you) {
    const s = target.s;
    head('You');
    line(ctx.current ? `Working in ${ctx.current}` : ACTIVITY_WORDS[s.act], UI.dim);
    line(`${plural(ctx.today, 'session')} today`, UI.dim);
    const total = world.buildings.reduce((n, b) => n + (b.p?.commits || 0), 0);
    line(`${plural(total, 'commit')} across the town`, UI.dim);
    return L;
  }
  if (target.kind === 'person') {
    const s = target.s, tr = TRAITS[s.trait];
    head(`${s.name}`);
    line(`${tr.name} ${tr.mark} · ${s.b.name}`, tr.color);
    line(doing(s), UI.dim);
    if (s.arrived) line(`Arrived ${date(s.arrived)}`, UI.dim);
    gap();
    for (const l of wrap(s.bio, game.panelWidth)) line(l, UI.text);
    const close = s.friends?.find((f) => f.n);
    if (close) {
      gap();
      for (const l of wrap(`Often over at ${close.b.name}: work in ${s.b.name} reached into it ${plural(close.n, 'time')}.`, game.panelWidth)) line(l, UI.dim);
    }
    return L;
  }
  const THINGS = {
    board: ['The noticeboard', 'Everything that has happened in town.', 'Press l, or click it again, to read it.'],
    well: ['The well', 'The middle of town. Settlers gather here in the evening.'],
    lantern: ['A lantern', 'Lit from dusk till dawn.'],
    statue: ['A statue', 'For a project that reached 1.0.'],
    flag: ['A banner', 'This project has released.'],
    sign: ['A tool sign', 'This one is a tool: it installs a command.'],
    river: ['The river', 'Runs down the west side of town.'],
    woods: ['The woods', 'Thicker the further you go from home.'],
  };
  const [title, ...rest] = THINGS[target.role] ?? ['Something', ''];
  head(title);
  if (target.role === 'statue' && target.b) rest[0] = `For ${target.b.name}, which reached ${target.b.p.releases.find((t) => t.v[1] === 0 && t.v[2] === 0)?.name ?? '1.0'}.`;
  for (const r of rest) for (const l of wrap(r, game.panelWidth)) line(l, UI.dim);
  return L;
}

// What someone's up to, in a few words.
const doing = (s) => (s.act === 'visit' && s.visiting ? `Visiting ${s.visiting.name}` : ACTIVITY_WORDS[s.act] ?? '');

export function when(at, now) {
  const d = new Date(at), today = new Date(now).setHours(0, 0, 0, 0);
  if (at >= today) return d.toTimeString().slice(0, 5);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// ───────────────────────── the terminal

export const rgb = (c) => `${c[0] | 0};${c[1] | 0};${c[2] | 0}`;

// Draws only what changed since the last frame. It moves the cursor itself at the end of every row
// and after any symbol a terminal might draw wide, so a frame can never slide out of line.
export class Screen {
  constructor(out) { this.out = out; this.prev = []; }
  reset() { this.prev = []; }
  draw(cells, cols, rows) {
    let s = '\x1b[?2026h', lastFg = '', lastBg = '', lastBold = false, at = -1;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const k = r * cols + c, cell = cells[k] || { ch: ' ', fg: UI.text, bg: UI.bg };
      const fg = rgb(cell.fg), bg = rgb(cell.bg), key = `${cell.ch}${fg}|${bg}|${cell.bold ? 1 : 0}`;
      if (this.prev[k] === key) continue;
      this.prev[k] = key;
      if (at !== k) s += `\x1b[${r + 1};${c + 1}H`;
      if (!!cell.bold !== lastBold) { s += cell.bold ? '\x1b[1m' : '\x1b[22m'; lastBold = !!cell.bold; }
      if (fg !== lastFg) { s += `\x1b[38;2;${fg}m`; lastFg = fg; }
      if (bg !== lastBg) { s += `\x1b[48;2;${bg}m`; lastBg = bg; }
      s += cell.ch;
      at = c === cols - 1 || cell.ch > '~' ? -1 : k + 1;
    }
    this.out.write(`${s}\x1b[0m\x1b[?2026l`);
  }
}

// One frame as plain lines with colour, for `homestead still` and anywhere that can't animate.
export function toLines(cells, w, h, color) {
  const lines = [];
  for (let r = 0; r < h; r++) {
    let s = '', last = '';
    for (let c = 0; c < w; c++) {
      const cell = cells[r * w + c];
      if (color) {
        const key = `\x1b[38;2;${rgb(cell.fg)}m\x1b[48;2;${rgb(cell.bg)}m`;
        if (key !== last) { s += key; last = key; }
      }
      s += cell.ch;
    }
    lines.push(color ? `${s}\x1b[0m` : s.trimEnd());
  }
  return lines;
}
