#!/usr/bin/env node
// Homestead: your projects as a town you can walk around in the terminal.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { liveSessions, projectsDir, scan } from '../src/projects.js';
import { PHASES, SEASONS, STAGES, buildWorld, describe, phaseOf, seasonOf } from '../src/world.js';
import { configFile, groupProjects, loadPaths } from '../src/paths.js';
import { TRAITS, settle, step, you } from '../src/settlers.js';
import { ago, changes, history, loadState, morningReport, saveState, snapshot } from '../src/chronicle.js';
import { Screen, UI, drawMap, panel, toLines, when, wrap } from '../src/render.js';
import { bold, dim, padEnd, paint } from '../src/paint.js';

const HELP = `
  homestead           walk around your town (arrows or drag to look around, click anything, q to leave)
  homestead still     one still picture of it, for anywhere that can't animate
  homestead list      every building, how big it is and what it needs to grow
  homestead log       the town's chronicle: everything that has happened

  --season <winter|spring|summer|autumn>   see another season
  --night, --day                           see it at another time of day

  Group projects into districts of your own in ${configFile()}
`;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// The hour that stands for each time of day, when you ask to see one.
const HOUR_OF = { night: 2, dawn: 7.5, day: 12, dusk: 19 };

function parse(args) {
  const opts = { command: 'walk', season: null, phase: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--night') opts.phase = 'night';
    else if (a === '--day') opts.phase = 'day';
    else if (a === '--season') {
      opts.season = args[++i];
      if (!SEASONS.includes(opts.season)) throw new Error(`Seasons are ${SEASONS.join(', ')}.`);
    } else if (a.startsWith('-') && !['-h', '--help'].includes(a)) throw new Error(`No option called "${a}". See: homestead help`);
    else opts.command = a;
  }
  return opts;
}

// ───────────────────────── the town, from your projects

function town(state) {
  const projects = scan().map((p) => describe(p));
  if (!projects.length) return null;
  const world = buildWorld(groupProjects(projects, loadPaths()));
  const cache = state?.toolCache ?? {};
  const settlers = settle(world, cache);
  return { world, settlers, cache };
}

function context(game, now = new Date()) {
  const season = game.season ?? seasonOf(now);
  const phase = game.phase ?? phaseOf(now, season);
  const hour = game.phase ? HOUR_OF[game.phase] : now.getHours() + now.getMinutes() / 60;
  return {
    ...game.ctx, world: game.world, season, phase, hour, dark: phase !== 'day', now: now.getTime(), date: now,
    weather: game.weatherKind ?? (season === 'winter' ? 'snow' : season === 'autumn' ? 'rain' : 'clear'),
  };
}

// ───────────────────────── the screen

const SIDEBAR = 38;

function compose(game, cols, rows) {
  const side = cols >= 100 ? SIDEBAR : 0;
  const mw = cols - side, mh = rows - 1;
  game.mapW = mw; game.mapH = mh; game.panelWidth = side - 4;
  clampCam(game);
  const cells = new Array(cols * rows);
  const map = game.mode === 'chronicle' ? chronicleView(game, mw, mh) : drawMap(game, mw, mh);
  for (let r = 0; r < mh; r++) for (let c = 0; c < mw; c++) cells[r * cols + c] = map[r * mw + c];
  const text = (r, c, s, fg, bg, max = cols - c) => {
    [...String(s)].slice(0, max).forEach((ch, k) => { if (r >= 0 && r < rows && c + k < cols) cells[r * cols + c + k] = { ch, fg, bg }; });
  };
  const fill = (r, c0, c1, bg) => { for (let c = c0; c < c1; c++) cells[r * cols + c] = { ch: ' ', fg: UI.text, bg }; };

  // the side panel
  if (side) {
    const x = mw, w = side;
    for (let r = 0; r < mh; r++) { fill(r, x, cols, UI.bg); text(r, x, '│', UI.rule, UI.bg); }
    const { ctx } = game;
    let r = 1;
    text(r++, x + 2, 'HOMESTEAD', UI.accent, UI.bg);
    const d = ctx.date;
    text(r++, x + 2, `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · ${game.phase ? ctx.phase : d.toTimeString().slice(0, 5)}`, UI.text, UI.bg);
    text(r++, x + 2, `${ctx.phase} · ${ctx.season} · ${ctx.weather}`, UI.dim, UI.bg);
    r++;
    text(r++, x + 2, '─'.repeat(w - 4), UI.rule, UI.bg);
    r++;
    // what you point at shows while you point at it; scenery doesn't push aside what you clicked
    const target = game.hover && (game.hover.kind !== 'thing' || !game.selected) ? game.hover : game.selected;
    for (const [s, c] of panel(game, target)) {
      for (const l of wrap(s, w - 4)) { if (r >= mh - 8) break; text(r++, x + 2, l, c, UI.bg, w - 4); }
    }
    // the latest from the chronicle, at the bottom
    const room = mh - r - 3;
    if (room >= 4) {
      const lines = [];
      for (const e of [...game.chronicle].reverse()) {
        const wrapped = wrap(e.text, w - 12);
        wrapped.forEach((l, k) => lines.push([k ? '' : when(e.at, ctx.now), l, e.kind]));
        if (lines.length >= room - 2) break;
      }
      let y = mh - 1 - Math.min(lines.length, room - 2) - 2;
      text(y++, x + 2, '─'.repeat(w - 4), UI.rule, UI.bg);
      text(y++, x + 2, 'Lately', UI.dim, UI.bg);
      for (const [t, l, kind] of lines.slice(0, room - 2)) {
        text(y, x + 2, t, UI.faint, UI.bg);
        text(y++, x + 10, l, kind === 'commit' ? UI.good : UI.dim, UI.bg, w - 12);
      }
    }
  }

  // the status line
  fill(rows - 1, 0, cols, UI.panel);
  const keys = game.mode === 'chronicle'
    ? ' ↑↓ read back · esc or l to go back · q leave'
    : ' arrows/drag look around · click to inspect · tab next · h home · l noticeboard · t time · w weather · n names · q leave';
  text(rows - 1, 0, keys, UI.dim, UI.panel);
  if (game.toast && Date.now() < game.toast.until) {
    const s = ` ${game.toast.text} `;
    text(rows - 1, Math.max(0, cols - s.length - 1), s, UI.accent, UI.panel);
  }

  // the note waiting when you arrive
  if (game.modal) box(cells, cols, mw, mh, game.modal);
  return cells;
}

function box(cells, cols, mw, mh, lines) {
  const w = Math.min(mw - 4, Math.max(...lines.map((l) => l.length)) + 6);
  const body = lines.flatMap((l) => wrap(l, w - 6));
  const h = body.length + 4, x0 = Math.max(0, (mw - w) >> 1), y0 = Math.max(0, (mh - h) >> 1);
  const put = (r, c, s, fg) => [...s].forEach((ch, k) => { if (r < mh && c + k < mw) cells[r * cols + c + k] = { ch, fg, bg: UI.panel }; });
  put(y0, x0, `╭${'─'.repeat(w - 2)}╮`, UI.panelRim);
  for (let r = 1; r < h - 1; r++) put(y0 + r, x0, `│${' '.repeat(w - 2)}│`, UI.panelRim);
  put(y0 + h - 1, x0, `╰${'─'.repeat(w - 2)}╯`, UI.panelRim);
  body.forEach((l, k) => put(y0 + 2 + k, x0 + 3, l, k === 0 ? UI.accent : UI.text));
  put(y0 + h - 1, x0 + w - 16, ' any key ', UI.dim);
}

function chronicleView(game, w, h) {
  const cells = Array.from({ length: w * h }, () => ({ ch: ' ', fg: UI.text, bg: UI.bg }));
  const put = (r, c, s, fg) => [...s].forEach((ch, k) => { if (r >= 0 && r < h && c + k < w) cells[r * w + c + k] = { ch, fg, bg: UI.bg }; });
  put(1, 3, 'The noticeboard', UI.accent);
  put(2, 3, `${plural(game.chronicle.length, 'entry')}, newest first`.replace('entrys', 'entries'), UI.dim);
  const lines = [];
  let lastDay = '';
  for (const e of [...game.chronicle].reverse()) {
    const day = new Date(e.at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    if (day !== lastDay) { lines.push(['', '', UI.text]); lines.push([day, '', UI.dim]); lastDay = day; }
    wrap(e.text, Math.max(20, w - 16)).forEach((l, k) => lines.push(['', `${k ? '  ' : '· '}${l}`, e.kind === 'commit' ? UI.good : UI.text]));
  }
  game.scroll = Math.max(0, Math.min(game.scroll, lines.length - (h - 4)));
  lines.slice(game.scroll, game.scroll + h - 4).forEach(([d, l, c], k) => { put(4 + k, 3, d, UI.dim); put(4 + k, 6, l, c); });
  return cells;
}

// ───────────────────────── looking around

function clampCam(game) {
  const { world, cam, mapW, mapH } = game;
  cam.x = world.W <= mapW ? -Math.floor((mapW - world.W) / 2) : Math.max(0, Math.min(cam.x, world.W - mapW));
  cam.y = world.H <= mapH ? -Math.floor((mapH - world.H) / 2) : Math.max(0, Math.min(cam.y, world.H - mapH));
}
function centreOn(game, x, y) { game.cam.x = Math.round(x - game.mapW / 2); game.cam.y = Math.round(y - game.mapH / 2); clampCam(game); }

function hit(game, col, row) {
  if (game.mode !== 'map' || col >= game.mapW || row >= game.mapH) return null;
  const { world } = game, x = game.cam.x + col, y = game.cam.y + row;
  const s = game.people.find((p) => !p.hidden && p.x === x && p.y === y);
  if (s) return { kind: 'person', s };
  const tile = world.at(x, y);
  if (!tile) return null;
  if (tile.t === 'thing' && ['board', 'well', 'lantern', 'statue'].includes(tile.role)) {
    return { kind: 'thing', role: tile.role, x, y, b: tile.b >= 0 ? world.buildings[tile.b] : null };
  }
  if (tile.b >= 0) return { kind: 'building', b: world.buildings[tile.b] };
  const named = world.buildings.find((b) => y === b.y - 1 && x >= b.x && x < b.x + b.w);
  if (named) return { kind: 'building', b: named };
  if (tile.t === 'water' || tile.t === 'bridge') return { kind: 'thing', role: 'river', x, y };
  if (tile.t === 'tree') return { kind: 'thing', role: 'woods', x, y };
  return null;
}

const same = (a, b) => a && b && a.kind === b.kind && a.b === b.b && a.s === b.s && a.x === b.x && a.y === b.y;

// ───────────────────────── walking around, live

async function walk(scene) {
  const state = loadState();
  const built = town(state);
  if (!built) return console.log('\n  No projects found yet. Homestead looks in ~/code (or HOMESTEAD_PROJECTS).\n');
  const now = Date.now();
  const me = you(built.world);
  const game = {
    ...built, people: [...built.settlers, me], me, cam: { x: 0, y: 0 }, selected: null, hover: null, labels: true,
    season: scene.season, phase: scene.phase, weatherKind: null, sparks: [], weather: [], mode: 'map', scroll: 0,
    ctx: { ...liveSessions(), t: 0 }, chronicle: [], modal: null, toast: null, mapW: 80, mapH: 24, panelWidth: 30,
  };

  // what changed while you were away
  const after = snapshot(game.world, game.settlers);
  const events = state ? changes(state.snapshot ?? {}, after, game.settlers, now) : [];
  game.chronicle = state ? [...state.chronicle, ...events] : [...history(game.world), { at: now, kind: 'mapped', text: 'Homestead was mapped for the first time. Welcome home.' }];
  game.modal = morningReport(state, events, state?.snapshot ?? {}, after, game.settlers, now);
  const firstVisit = state?.firstVisit ?? now;
  const save = () => saveState({ version: 1, firstVisit, lastVisit: Date.now(), snapshot: snapshot(game.world, game.settlers), chronicle: game.chronicle.slice(-500), toolCache: game.cache });
  save();

  const out = process.stdout, screen = new Screen(out);
  const restore = () => out.write('\x1b[?1003l\x1b[?1006l\x1b[?25h\x1b[?1049l\x1b[0m');
  out.write('\x1b[?1049h\x1b[?25l\x1b[2J\x1b[?1003h\x1b[?1006h');
  game.ctx = context(game);
  compose(game, out.columns, out.rows); // sizes the map, so the camera can find home
  centreOn(game, game.world.home.x + 5, game.world.home.y + 6);

  let stop;
  const stopped = new Promise((resolve) => { stop = resolve; });
  const quit = () => { save(); stop(); };
  let drag = null;
  const onInput = (buf) => {
    let str = buf.toString();
    str = str.replace(/\x1b\[<(\d+);(\d+);(\d+)([Mm])/g, (_, b, cx, cy, m) => {
      b = Number(b); const col = Number(cx) - 1, row = Number(cy) - 1;
      if (b & 64) { // the wheel
        if (game.mode === 'chronicle') game.scroll += b & 1 ? 3 : -3;
        else { game.cam.y += b & 1 ? 2 : -2; clampCam(game); }
        return '';
      }
      if (b & 32) { // moving
        if (drag && (b & 3) === 0) {
          const dx = col - drag.col, dy = row - drag.row;
          if (dx || dy) { game.cam.x = drag.cx - dx; game.cam.y = drag.cy - dy; clampCam(game); drag.moved = true; }
        } else game.hover = hit(game, col, row);
        return '';
      }
      if ((b & 3) !== 0) return '';
      if (m === 'M') { if (game.modal) { game.modal = null; return ''; } drag = { col, row, cx: game.cam.x, cy: game.cam.y, moved: false }; return ''; }
      if (drag && !drag.moved) {
        const target = hit(game, col, row);
        if (target?.kind === 'thing' && target.role === 'board' && same(target, game.selected)) { game.mode = 'chronicle'; game.scroll = 0; }
        game.selected = target;
      }
      drag = null;
      return '';
    });
    for (const key of str.match(/\x1b\[[0-9;]*[A-Za-z~]|\x1b|[\s\S]/g) ?? []) {
      if (key === 'q' || key === '\x03') return quit();
      if (game.modal) { game.modal = null; continue; }
      const pan = { '\x1b[A': [0, -2], '\x1b[B': [0, 2], '\x1b[C': [4, 0], '\x1b[D': [-4, 0] }[key];
      if (game.mode === 'chronicle') {
        if (pan) game.scroll += pan[1];
        else if (key === '\x1b' || key === 'l') game.mode = 'map';
        continue;
      }
      if (pan) { game.cam.x += pan[0]; game.cam.y += pan[1]; clampCam(game); continue; }
      if (key === '\t' || key === '\x1b[Z') { // the next building, biggest first
        const order = [...game.world.buildings].sort((a, b) => (b.p?.score ?? 1e9) - (a.p?.score ?? 1e9));
        const i = order.findIndex((b) => game.selected?.kind === 'building' && game.selected.b === b);
        const b = order[(i + (key === '\t' ? 1 : -1) + order.length) % order.length];
        game.selected = { kind: 'building', b }; game.hover = null;
        centreOn(game, b.x + b.w / 2, b.y + b.h / 2);
      } else if (key === '\r') {
        const t = game.selected;
        if (t?.kind === 'thing' && t.role === 'board') { game.mode = 'chronicle'; game.scroll = 0; }
        else if (t?.kind === 'building') centreOn(game, t.b.x + t.b.w / 2, t.b.y + t.b.h / 2);
        else if (t?.kind === 'person') centreOn(game, t.s.x, t.s.y);
      } else if (key === '\x1b') game.selected = null;
      else if (key === 'h') { game.selected = { kind: 'building', b: game.world.home }; centreOn(game, game.world.home.x + 5, game.world.home.y + 6); }
      else if (key === 'l') { game.mode = 'chronicle'; game.scroll = 0; }
      else if (key === 'n') game.labels = !game.labels;
      else if (key === 't') { const all = [null, ...PHASES]; game.phase = all[(all.indexOf(game.phase) + 1) % all.length]; }
      else if (key === 'w') { const all = [null, 'clear', 'rain', 'snow']; game.weatherKind = all[(all.indexOf(game.weatherKind) + 1) % all.length]; }
    }
  };
  process.stdin.setRawMode(true).resume().on('data', onInput);
  out.on('resize', () => { screen.reset(); out.write('\x1b[2J'); });
  process.once('exit', restore);
  process.on('SIGTERM', quit);

  // a commit or a new session while you watch: look again, and celebrate what changed
  const refresh = () => {
    const live = liveSessions();
    Object.assign(game.ctx, live);
    const b = game.world.buildings.find((x) => x.p?.path === live.current);
    let commits = null;
    if (b) { try { commits = Number(execFileSync('git', ['-C', path.join(projectsDir(), b.p.path), 'rev-list', '--count', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()); } catch {} }
    const due = Date.now() - (game.lastScan ?? 0) > 5 * 60e3;
    if (!due && !(b && commits != null && commits !== b.p.commits) && !(b && liveSessionGrew(game, b))) return;
    game.lastScan = Date.now();
    const before = snapshot(game.world, game.settlers);
    const next = town({ toolCache: game.cache });
    if (!next) return;
    const after = snapshot(next.world, next.settlers);
    const news = changes(before, after, next.settlers);
    for (const [p, s] of Object.entries(after)) {
      const was = before[p];
      if (was && s.commits > was.commits) news.unshift({ at: Date.now(), kind: 'commit', path: p, text: `${plural(s.commits - was.commits, 'commit')} landed in ${s.name}.` });
    }
    const keep = new Map(game.people.map((s) => [s.id, s]));
    game.world = next.world; game.settlers = next.settlers;
    for (const s of game.settlers) { const old = keep.get(s.id); if (old) Object.assign(s, { x: old.x, y: old.y, act: old.act, workAt: null }); }
    game.me.b = game.world.home; game.me.workAt = null;
    game.people = [...game.settlers, game.me];
    for (const s of game.people) if (!game.world.at(s.x, s.y)) { s.act = null; }
    if (game.selected?.kind === 'building') game.selected = { kind: 'building', b: game.world.buildings.find((x) => x.name === game.selected.b.name) ?? null };
    game.hover = null;
    if (news.length) {
      game.chronicle.push(...news);
      game.toast = { text: `✦ ${news[0].text}`, until: Date.now() + 8000 };
      for (const e of news) {
        const nb = game.world.buildings.find((x) => x.p?.path === e.path);
        if (nb) for (let k = 0; k < 10; k++) game.sparks.push({ x: nb.x + nb.w / 2, y: nb.y, vx: (Math.random() - 0.5) * 0.9, vy: -0.25 - Math.random() * 0.3, age: 0 });
      }
      save();
    }
  };
  const ticker = setInterval(refresh, 20000);

  const start = Date.now();
  try {
    for (let tick = 0; ; tick++) {
      const done = await Promise.race([stopped.then(() => true), new Promise((r) => setTimeout(() => r(false), 100))]);
      if (done) break;
      const cols = out.columns || 100, rows = out.rows || 30;
      game.ctx = context(game);
      game.ctx.t = (Date.now() - start) / 1000;
      step(game.world, game.people, game.ctx, tick);
      for (const sp of game.sparks) { sp.age++; sp.x += sp.vx; sp.y += sp.vy; }
      game.sparks = game.sparks.filter((sp) => sp.age < 14);
      // the weather, falling over the view
      const want = game.ctx.weather === 'clear' ? 0 : Math.round((game.mapW * game.mapH) / 45);
      while (game.weather.length < want) game.weather.push({ x: Math.random() * game.mapW, y: Math.random() * game.mapH, s: Math.random() });
      game.weather.length = want;
      for (const f of game.weather) {
        if (game.ctx.weather === 'snow') { f.y += 0.15 + f.s * 0.2; f.x += Math.sin(game.ctx.t + f.s * 9) * 0.15; } else { f.y += 0.9 + f.s * 0.4; f.x -= 0.3; }
        if (f.y >= game.mapH) { f.y = 0; f.x = Math.random() * game.mapW; }
        if (f.x < 0) f.x += game.mapW;
      }
      if (cols < 60 || rows < 20) {
        out.write(`\x1b[2J\x1b[H\x1b[0mHomestead needs a window at least 60×20 (this one is ${cols}×${rows}).`);
        screen.reset();
        continue;
      }
      screen.draw(compose(game, cols, rows), cols, rows);
    }
  } finally {
    clearInterval(ticker);
    process.stdin.off('data', onInput).setRawMode(false).pause();
    process.off('exit', restore);
    restore();
  }
}

// A new session file in the project you're in means someone new may have moved in.
function liveSessionGrew(game, b) {
  const n = game.ctx.today;
  const grew = game.lastToday != null && n > game.lastToday;
  game.lastToday = n;
  return grew;
}

// ───────────────────────── the other commands

function still(scene) {
  const state = loadState();
  const built = town(state);
  if (!built) return console.log('\n  No projects found yet. Homestead looks in ~/code (or HOMESTEAD_PROJECTS).\n');
  const me = you(built.world);
  const game = {
    ...built, people: [...built.settlers, me], cam: { x: 0, y: 0 }, labels: true, sparks: [], weather: [],
    season: scene.season, phase: scene.phase, ctx: { ...liveSessions(), t: 0 }, selected: null, hover: null,
  };
  game.ctx = context(game);
  step(game.world, game.people, game.ctx, 0);
  const cols = Math.min(process.stdout.columns || 120, game.world.W), rows = Math.min((process.stdout.rows || 44) - 4, game.world.H);
  game.mapW = cols; game.mapH = rows;
  centreOn(game, game.world.home.x + 5, game.world.home.y + 6);
  const color = !process.env.NO_COLOR && (process.stdout.isTTY || Boolean(process.env.FORCE_COLOR));
  const { ctx } = game;
  console.log(`\n  ${bold('Homestead')}  ${dim(`${ctx.season} ${ctx.phase} · ${plural(built.world.buildings.length - 1, 'building')} · ${plural(built.settlers.length, 'settler')}`)}\n`);
  console.log(toLines(drawMap(game, cols, rows), cols, rows, color).join('\n'));
  console.log('');
}

function list() {
  const projects = scan().map((p) => describe(p));
  if (!projects.length) return console.log('\n  No projects found yet. Homestead looks in ~/code (or HOMESTEAD_PROJECTS).\n');
  const world = buildWorld(groupProjects(projects, loadPaths()));
  const settlers = settle(world, loadState()?.toolCache ?? {});
  const out = ['', `  ${bold('Homestead')}`];
  for (const g of groupProjects(projects, loadPaths())) {
    out.push('', `  ${bold(g.name ?? 'Around the square')}`);
    for (const p of g.projects) {
      const folk = settlers.filter((s) => s.b.p === p || s.b.p?.path === p.path);
      const next = p.toNext == null ? 'fully grown' : `${p.toNext} to ${STAGES[p.stage + 1].label.toLowerCase()}`;
      const what = p.dormant ? `${STAGES[p.stage].label}, quiet` : STAGES[p.stage].label;
      out.push(`    ${paint(bold(padEnd(p.name, 14)), UI.accent)} ${padEnd(what, 18)}`
        + dim(`${padEnd(next, 20)}${padEnd(plural(folk.length, 'settler'), 12)}${padEnd(plural(p.commits, 'commit'), 13)}${padEnd(plural(p.sessions, 'session'), 13)}last ${ago(p.last)}`));
    }
  }
  out.push('', dim('  Growth: 1 per commit, 4 per Claude session, 3 per merged pull request, 1 per week of age.'), dim('  A settler moves in for every 3 sessions, up to 4. What they do is what Claude did there most.'), '');
  console.log(out.join('\n'));
}

function log() {
  const state = loadState();
  let entries = state?.chronicle;
  if (!entries) {
    const built = town(null);
    if (!built) return console.log('\n  No projects found yet.\n');
    entries = history(built.world);
  }
  const out = ['', `  ${bold('The chronicle')}`];
  let lastDay = '';
  for (const e of entries) {
    const day = new Date(e.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    if (day !== lastDay) { out.push('', `  ${dim(day)}`); lastDay = day; }
    out.push(`    ${e.text}`);
  }
  out.push('');
  console.log(out.join('\n'));
}

async function main(args) {
  const { command, ...scene } = parse(args);
  if (['help', '-h', '--help'].includes(command)) return console.log(HELP);
  if (!['walk', 'still', 'list', 'log'].includes(command)) throw new Error(`No command called "${command}". See: homestead help`);
  if (command === 'list') return list();
  if (command === 'log') return log();
  if (command === 'walk' && process.stdout.isTTY && process.stdin.isTTY) return walk(scene);
  return still(scene);
}

main(process.argv.slice(2)).catch((err) => {
  process.stdout.write('\x1b[?1003l\x1b[?1006l\x1b[?25h\x1b[?1049l\x1b[0m');
  console.error(`\n  ${process.env.HOMESTEAD_DEBUG ? err.stack : err.message}\n`);
  process.exitCode = 1;
});
