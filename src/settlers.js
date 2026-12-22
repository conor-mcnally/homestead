// The people of the town. Each project's Claude sessions bring settlers to it: one for every three sessions, up to four.
// What they're like comes from what Claude actually did there, and where they are comes from the clock.
import { hash, rand, route, settlerCount, walkable } from './world.js';
import { projectsDir, sessionNotes, toolUse } from './projects.js';

const NAMES = [
  'Wren', 'Bram', 'Juniper', 'Odo', 'Fennel', 'Tamsin', 'Quill', 'Marlo', 'Hazel', 'Ivo', 'Pip', 'Rowan', 'Sable', 'Tibb',
  'Linden', 'Moss', 'Ottilie', 'Corin', 'Bryn', 'Elska', 'Garnet', 'Hollis', 'Isolde', 'Jory', 'Kit', 'Larkin', 'Mirelle',
  'Nell', 'Oren', 'Perrin', 'Rue', 'Sorrel', 'Teo', 'Ulla', 'Vesper', 'Wynn', 'Yarrow', 'Zeb', 'Briar', 'Cass', 'Dov',
  'Eira', 'Fig', 'Greer', 'Hob', 'Ines', 'Jem', 'Kestrel', 'Lumi', 'Mabry', 'Nico', 'Ona', 'Piet', 'Ressa', 'Sten', 'Tilde',
  'Umber', 'Vale', 'Wick', 'Yuki', 'Ziva', 'Alder', 'Bex', 'Cobb',
];

// A trait for each kind of work, and the tools that count as that work.
export const TRAITS = {
  builder: { name: 'Builder', color: [222, 170, 104], mark: '⚒', tools: /^(Edit|Write|MultiEdit|NotebookEdit)$/,
    bio: (pct, where) => `Writes and rewrites: ${pct}% of the work in ${where} was edits.` },
  scholar: { name: 'Scholar', color: [140, 176, 220], mark: '≡', tools: /^(Read|Grep|Glob|LS)$/,
    bio: (pct, where) => `Reads everything twice: ${pct}% of the work in ${where} was reading and searching.` },
  tinkerer: { name: 'Tinkerer', color: [150, 206, 140], mark: '¤', tools: /^Bash$/,
    bio: (pct, where) => `Runs it and sees: ${pct}% of the work in ${where} was shell commands.` },
  scout: { name: 'Scout', color: [222, 140, 140], mark: '»', tools: /^(WebFetch|WebSearch)$|browser|chrome/i,
    bio: (pct, where) => `Goes out for answers: ${pct}% of the work in ${where} was looking things up.` },
  planner: { name: 'Planner', color: [196, 166, 226], mark: '✎', tools: /^(TodoWrite|Task|Agent|TaskCreate|TaskUpdate|EnterPlanMode|ExitPlanMode)$/,
    bio: (pct, where) => `Keeps the lists: ${pct}% of the work in ${where} was planning.` },
};

// Kinds of work in a project, most done first, from its sessions' logs.
export function workIn(p, cache) {
  const kinds = Object.fromEntries(Object.keys(TRAITS).map((k) => [k, 0]));
  for (const log of p.logs || []) {
    for (const [tool, n] of Object.entries(toolUse(log.file, cache))) {
      const kind = Object.keys(TRAITS).find((k) => TRAITS[k].tools.test(tool));
      if (kind) kinds[kind] += n;
    }
  }
  const total = Object.values(kinds).reduce((a, b) => a + b, 0);
  const ranked = Object.entries(kinds).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  return { total, ranked };
}

// Whose door a project's settlers knock on: the projects its sessions reached into, most first,
// then the rest of its district.
export function neighbours(b, world, cache = {}, root = projectsDir()) {
  const tally = new Map();
  for (const log of b.p.logs || []) {
    for (const [key, n] of Object.entries(sessionNotes(log.file, cache, root).mentions)) {
      const other = world.buildings.find((x) => x.kind === 'project' && x !== b && x.p.path.split(/[\\/]/).join('/') === key);
      if (other) tally.set(other, (tally.get(other) || 0) + n);
    }
  }
  const out = [...tally].map(([x, n]) => ({ b: x, n })).sort((x, y) => y.n - x.n || x.b.name.localeCompare(y.b.name));
  for (const x of world.buildings) if (x.kind === 'project' && x !== b && x.district === b.district && !tally.has(x)) out.push({ b: x, n: 0 });
  return out;
}

export function settle(world, cache = {}, root = projectsDir()) {
  const used = new Set();
  const out = [];
  for (const b of world.buildings) {
    if (b.kind !== 'project') continue;
    const p = b.p, n = settlerCount(p.sessions);
    const work = n ? workIn(p, cache) : { total: 0, ranked: [] };
    const friends = n ? neighbours(b, world, cache, root) : [];
    for (let i = 0; i < n; i++) {
      let k = hash('name', p.path, i) % NAMES.length;
      while (used.has(NAMES[k]) && used.size < NAMES.length) k = (k + 1) % NAMES.length;
      used.add(NAMES[k]);
      const [trait, count] = work.ranked.length ? work.ranked[i % work.ranked.length] : [Object.keys(TRAITS)[hash('trait', p.path, i) % 3], 0];
      out.push({
        id: `${p.path}#${i}`, name: NAMES[k], trait, b,
        bio: work.total ? TRAITS[trait].bio(Math.round((100 * count) / work.total), p.name) : 'Still finding their feet.',
        arrived: p.logs?.[i * 3]?.first ?? p.first, friends,
        x: b.door[0], y: b.door[1], path: [], act: null, nextMove: 0, pace: 3 + (hash('pace', p.path, i) % 3),
      });
    }
  }
  return out;
}

// You, walking to whatever you're working on.
export const you = (world) => ({ id: 'you', name: 'You', you: true, b: world.home, x: world.home.door[0], y: world.home.door[1], path: [], act: null, nextMove: 0, pace: 2 });

// A visit fills one of these stretches of the working day, about one in five of them.
export const VISIT = 40 * 60e3;

// Whose project a settler is over at right now, if anyone's. It comes from the clock, so it's the same
// whenever you look, and a quiet project gets no visitors. Settlers of what you're working on stay put.
export function visiting(s, { hour, current, now }) {
  if (s.you || !s.friends?.length || now == null || current === s.b.p.path || hour < 9 || hour >= 17) return null;
  const slot = Math.floor(now / VISIT);
  if (rand(s.id, 'visit', slot) >= 0.2) return null;
  const open = s.friends.filter((f) => !f.b.p.dormant && f.b.interior?.length);
  if (!open.length) return null;
  const weights = open.map((f) => (f.n ? 2 + Math.sqrt(f.n) : 1)); // where the work led, mostly
  let r = rand(s.id, 'who', slot) * weights.reduce((x, y) => x + y, 0);
  for (let i = 0; i < open.length; i++) if ((r -= weights[i]) < 0) return open[i].b;
  return open.at(-1).b;
}

// What someone's doing at this hour. Settlers of a quiet project are away until it wakes up again.
export function activity(s, ctx) {
  const { hour, current } = ctx;
  if (s.you) {
    if (current && current !== 'home') return 'work';
    return current === 'home' || (hour >= 7 && hour < 23) ? 'home' : 'sleep';
  }
  if (s.b.p.dormant) return 'away';
  if (current === s.b.p.path) return 'work';
  if (hour >= 7 && hour < 18) return visiting(s, ctx) ? 'visit' : 'work';
  if (hour >= 18 && hour < 22) return 'social';
  return 'sleep';
}

export const ACTIVITY_WORDS = {
  work: 'Working', visit: 'Visiting', social: 'At the square', sleep: 'Asleep', away: 'Away until the project wakes up', home: 'At home',
};

// Walking prefers roads.
const walkCost = (tile) => (!walkable(tile) ? Infinity : tile.t === 'road' || tile.t === 'bridge' || tile.t === 'square' ? 1 : 1.6);

// Moves everyone one tick along. Where you go to work follows the project you're in right now.
export function step(world, people, ctx, tick) {
  for (const s of people) {
    const act = activity(s, ctx);
    s.visiting = act === 'visit' ? visiting(s, ctx) : null;
    const workAt = s.you ? (world.buildings.find((b) => b.p?.path === ctx.current) || world.home) : s.visiting ?? s.b;
    const area = act === 'work' || act === 'visit' ? workAt.interior : act === 'social' ? world.square.walk : act === 'home' ? world.home.interior : null;
    if (act !== s.act || s.workAt !== workAt) {
      const first = s.act === null;
      s.act = act; s.workAt = workAt; s.path = []; s.nextGoal = 0;
      if (first && area?.length) [s.x, s.y] = area[hash(s.id, 'start') % area.length]; // already there when you arrive
    }
    s.hidden = !area;
    if (!area?.length) continue;
    if (s.path.length) {
      if (tick >= s.nextMove) { [s.x, s.y] = s.path.shift(); s.nextMove = tick + s.pace; }
      continue;
    }
    const inside = area.some(([x, y]) => x === s.x && y === s.y);
    if (!inside || tick >= s.nextGoal) {
      const goal = area[Math.floor(rand(s.id, tick) * area.length)];
      s.path = route(world, [s.x, s.y], goal, walkCost) || [];
      s.nextGoal = tick + 40 + Math.floor(rand(s.id, 'wait', tick) * 90);
      if (!s.path.length && !inside) [s.x, s.y] = goal; // nowhere to walk from: just be there
    }
  }
}
