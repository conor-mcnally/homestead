#!/usr/bin/env node
// A sketch, kept for later: the room inside your house. you at your desk at night, the town through the window,
// your releases on the shelf and your tools on the pegboard. Real data, live in the terminal.
//   node room.js            the room
//   node room.js --png f    one frame as a picture (for checking the art)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scan, projectsDir, sessionsDir, resolveFolder } from '../src/projects.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAVE = path.join(process.env.HOME, '.config', 'homestead', 'room.json');
const W = 128, H = 64, ROWS = H / 2, UI = 2, FPS = 12;

// ───────────────────────── colours
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const C = Object.fromEntries(Object.entries({
  wall: '#3d3452', wallStripe: '#453b5c', wainscot: '#5a3f3a', wainscotLine: '#4a332f', rail: '#6e4a40', skirting: '#2b2030',
  floor: '#6b4a3a', floorAlt: '#634434', floorSeam: '#4f3529',
  frame: '#7a5238', frameHi: '#946645', sill: '#8a5f42', sillHi: '#a87650',
  curtain: '#9c4a5c', curtainDark: '#7d3a4a', curtainHi: '#b85f72', rod: '#3a2a2a',
  desk: '#8b5e3c', deskHi: '#a8744b', deskFront: '#6e4930', deskLeg: '#5a3b28',
  bezel: '#26262e', screen: '#1c2030', kb: '#a4a4b0', kbDark: '#7c7c88',
  hair: '#2a1d1a', hairHi: '#4a332c', band: '#e07a8a', cup: '#b9516a', skin: '#e3b39a',
  hoodie: '#5f8576', hoodieDark: '#4a685c', hood: '#6d9484', chair: '#4a3226', chairHi: '#6b4a36',
  shade: '#e2a94e', shadeDark: '#c48a35', bulb: '#fff2c8', pole: '#3a3030',
  gold: '#e8b84a', goldHi: '#fff0b0', goldDark: '#b8862e', plinth: '#4a332c',
  shelf: '#7a5238', shelfHi: '#946645', bracket: '#3a2a2a',
  peg: '#b48c5f', pegHole: '#8a6a45', pegRim: '#7a5a3a', metal: '#c8ccd4', metalDark: '#8e93a0', wood: '#8a5a3a',
  glass: '#a8c8d8', glassDark: '#7a98a8', cork: '#b08a5f', firefly: '#ffd86b',
  rugA: '#7a3e4a', rugB: '#b0705a', rugC: '#d9b98a',
  cat: '#d98b4a', catDark: '#a8612e', catLight: '#f0b27a', heart: '#ff7a9a', zzz: '#cfc6e8',
  pot: '#b8603e', potHi: '#cf7a52', leaf: '#4f8a4a', leafDark: '#3a6b3a', leafHi: '#6aa860',
  clockFace: '#efe3c8', clockRim: '#5a3f36', hand: '#2a2020', calPage: '#f2ead8', calRed: '#c84848', ring: '#3a3030',
  wire: '#2a2430', steam: '#e8e4f0', coffee: '#3b2418', white: '#ffffff', snow: '#eef3ff', rain: '#9fb4d8',
  uiBg: '#15121d', uiFg: '#cbbfae', uiDim: '#7d7287', warm: '#f2b766', panelBg: '#1d1828', panelRim: '#5a4a6e',
  codeName: '#9fd4a8',
}).map(([k, v]) => [k, hex(v)]));
const MUGS = ['#d9a05b', '#7fa7c9', '#c97f8f', '#e8e2d0'].map(hex);
const BOOKS = ['#b5525b', '#5b7fb5', '#6aa36f', '#d9a05b', '#8a6bb5', '#4fa3a3', '#c9785a', '#c8b88a'].map(hex);
const SYNTAX = ['#c792ea', '#82aaff', '#c3e88d', '#f78c6c', '#89ddff', '#d0d0e0'].map(hex);
const BULBS = ['#ffd27a', '#ff9aa8', '#8fe3d0', '#ffb070'].map(hex);
const SKY = {
  night: ['#0a0f24', '#26294d'], dawn: ['#3a3b6e', '#f0b088'], day: ['#5f9fd8', '#cfe6f5'], dusk: ['#2c2150', '#e57d6a'],
};
const AMBIENT = { night: [0.2, 0.21, 0.32], dawn: [0.45, 0.42, 0.52], day: [0.85, 0.83, 0.8], dusk: [0.48, 0.4, 0.46] };

// ───────────────────────── time, seasons
const seasonOf = (d) => ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][d.getMonth()];
function phaseOf(d) {
  const h = d.getHours() + d.getMinutes() / 60;
  const [dawn, day, dusk, night] = { winter: [7, 9, 16, 18], spring: [6, 8, 18, 20], summer: [5, 7, 20, 22], autumn: [6, 8, 17, 19] }[seasonOf(d)];
  return h >= night || h < dawn ? 'night' : h < day ? 'dawn' : h < dusk ? 'day' : 'dusk';
}
function ago(ms) {
  if (!ms) return 'never';
  const m = (Date.now() - ms) / 60000;
  if (m < 2) return 'just now';
  if (m < 60) return `${Math.round(m)} min ago`;
  const h = m / 60; if (h < 36) return `${Math.round(h)} h ago`;
  const d = h / 24; if (d < 14) return `${Math.round(d)} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return `${Math.round(d / 30)} months ago`;
}
const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const hhmm = (d) => d.toTimeString().slice(0, 5);
function rng(seed) { // mulberry32
  let a = typeof seed === 'string' ? [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761), 7) : seed;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ───────────────────────── your data
const safeDir = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
function readme(dir) {
  let text; try { text = fs.readFileSync(path.join(dir, 'README.md'), 'utf8'); } catch { return ''; }
  const line = text.split('\n').map((l) => l.trim()).find((l) => l && !/^(#|```|<|!\[|\[!|\*\*\[)/.test(l)) || '';
  return line.replace(/\*\*|`|\[([^\]]*)\]\([^)]*\)/g, '$1');
}
function git(dir, args) {
  try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }); } catch { return ''; }
}
function liveSessions() {
  const sess = sessionsDir(), midnight = new Date().setHours(0, 0, 0, 0);
  let today = 0, newest = null;
  for (const folder of safeDir(sess)) {
    for (const f of safeDir(path.join(sess, folder))) {
      if (!f.endsWith('.jsonl')) continue;
      let st; try { st = fs.statSync(path.join(sess, folder, f)); } catch { continue; }
      if (st.mtimeMs >= midnight) today++;
      if (!newest || st.mtimeMs > newest.at) newest = { at: st.mtimeMs, folder };
    }
  }
  const current = newest && Date.now() - newest.at < 15 * 60e3 ? (resolveFolder(newest.folder, projectsDir()) || 'home') : null;
  return { today, current };
}
function gather() {
  const root = projectsDir();
  const projects = scan().filter((p) => p.commits || p.sessions);
  for (const p of projects) {
    const dir = path.join(root, p.path);
    p.tags = git(dir, ['for-each-ref', '--sort=creatordate', '--format=%(refname:short)\t%(creatordate:unix)', 'refs/tags'])
      .trim().split('\n').filter(Boolean).map((l) => {
        const [name, t] = l.split('\t');
        const m = name.match(/^v?(\d+)\.(\d+)\.(\d+)/);
        return m && { name, at: Number(t) * 1000, v: m.slice(1).map(Number) };
      }).filter(Boolean);
    let pkg = {}; try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch {}
    p.version = p.tags.length ? p.tags.at(-1).name.replace(/^v/, '') : pkg.version || null;
    p.tool = p.path.startsWith(`tooling${path.sep}`) || !!pkg.bin;
    p.about = readme(dir) || pkg.description || '';
  }
  return { projects, ...liveSessions() };
}

// ───────────────────────── the saved room
function load() { try { return JSON.parse(fs.readFileSync(SAVE, 'utf8')); } catch { return null; } }
function snapshot(D) {
  return Object.fromEntries(D.projects.map((p) => [p.path, { commits: p.commits, sessions: p.sessions, tags: p.tags.map((t) => t.name) }]));
}
function morningReport(save, D) {
  if (!save) return ['Welcome home.', '', 'First night in the room. From now on it', 'remembers what changed while you were away.'];
  const lines = [`Welcome back. Last here ${ago(save.at)}.`, ''];
  for (const p of D.projects) {
    const was = save.snapshot?.[p.path];
    if (!was) { lines.push(`· a new home on the hill: ${p.name}`); continue; }
    const bits = [];
    if (p.commits > was.commits) bits.push(`+${p.commits - was.commits} commit${p.commits - was.commits > 1 ? 's' : ''}`);
    if (p.sessions > was.sessions) bits.push(`+${p.sessions - was.sessions} session${p.sessions - was.sessions > 1 ? 's' : ''}`);
    if (bits.length) lines.push(`· ${p.name}: ${bits.join(', ')}`);
    for (const t of p.tags) if (!was.tags.includes(t.name)) lines.push(`· ${p.name} ${t.name} went up on the shelf ✦`);
  }
  if (lines.length === 2) lines.push("All quiet since. The kettle's still warm.");
  return lines.slice(0, 9);
}

// ───────────────────────── the pixel canvas
const base = new Float32Array(W * H * 3);
const glow = new Uint8Array(W * H); // lit from within, so the room's light doesn't touch it
const ids = new Int16Array(W * H);
const glass = new Uint8Array(W * H);
const out = new Uint8Array(W * H * 3);

function px(x, y, c, id = -1, lit = 0) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = y * W + x;
  base[i * 3] = c[0]; base[i * 3 + 1] = c[1]; base[i * 3 + 2] = c[2];
  glow[i] = lit; ids[i] = id;
}
function tint(x, y, c, a) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = y * W + x;
  for (let k = 0; k < 3; k++) base[i * 3 + k] += (c[k] - base[i * 3 + k]) * a;
}
const rect = (x, y, w, h, c, id, lit) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c, id, lit); };
function line(x0, y0, x1, y1, c, id, lit) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 1;
  for (let i = 0; i <= n; i++) px(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c, id, lit);
}
function disc(cx, cy, r, c, id, lit) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) px(x, y, c, id, lit);
  }
}
function sprite(x, y, rows, pal, id, litChars = '') {
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    if (pal[ch]) px(x + i, y + j, pal[ch], id, litChars.includes(ch) ? 1 : 0);
  }));
}

// ───────────────────────── things you can click
const objects = [];
const thing = (name, info, act) => (objects.push({ name, info, act }), objects.length - 1);

const S = {}; // ids and layout, built once from your data
let D, state, toast = null, statusNote = null;
const particles = { snow: [], rain: [], drops: [], hearts: [], sparks: [] };
const code = { lines: [], len: 12 };

function build() {
  const total = D.projects.reduce((n, p) => n + p.commits, 0);
  const byPath = (rel) => D.projects.find((p) => p.path === rel);
  const projectLines = (p) => [
    `${p.commits} commits · ${p.sessions} Claude sessions${p.merges ? ` · ${p.merges} merged PRs` : ''}`,
    `last worked on ${ago(p.last)}${p.first ? ` · since ${day(p.first)}` : ''}`,
  ];

  S.you = thing('You', () => [
    'You',
    `${D.today} Claude session${D.today === 1 ? '' : 's'} today${D.current ? ` · in ${D.current} right now` : ''}`,
    `${total} commits across ${D.projects.length} projects, all time`,
    D.current ? 'Headphones on. Typing.' : 'Headphones on, between things.',
  ]);
  S.laptop = thing('The laptop', () => {
    const p = D.current && byPath(D.current);
    if (!D.current) return ['The laptop', 'Nothing open right now. The screen waits.'];
    return [`Open: ${D.current}`, ...(p ? projectLines(p) : ['Working from home: the top of ~/code']), p?.about ? clip(p.about, 56) : ''].filter(Boolean);
  });
  S.lamp = thing('Desk lamp', () => ['Desk lamp', state.lamp ? 'On. Warm light over the desk.' : 'Off. Just the screen and the window.', '[click] to switch it'], () => { state.lamp = !state.lamp; });
  S.mugs = thing('Mugs', () => ['Mugs', `${D.today} session${D.today === 1 ? '' : 's'} today: a mug for each, up to three.`, 'They get washed up overnight.']);
  S.clock = thing('Clock', () => [`${hhmm(new Date())}`, 'Real time. The room follows it:', 'dawn, day, dusk and night, and the seasons.']);
  S.calendar = thing('Calendar', () => [
    new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), `${seasonOf(new Date())}`,
  ]);
  S.window = thing('The window', () => {
    const lit = S.houses.filter((h) => h.lit).length;
    return ['The town', `${S.houses.length} homes on the hill, one per project.`, `${lit} with a light on: worked on this week.`, 'Stepping outside comes in the next prototype.'];
  });
  S.curtains = thing('Curtains', () => ['Curtains', state.curtains ? 'Open.' : 'Drawn for the night.', '[click] or [c] to draw them'], () => { state.curtains = !state.curtains; });
  S.cat = thing('The husky', () => ['The husky', 'Curled up on the rug, nose under tail.', `Petted ${state.pets} time${state.pets === 1 ? '' : 's'}.`], () => {
    state.pets++; for (let i = 0; i < 3; i++) particles.hearts.push({ x: 86 + i * 3, y: 50, age: -i * 4 });
  });
  const leaves = Math.min(9, 2 + Math.floor(total / 50));
  S.plant = thing('Monstera', () => ['Monstera', `It grows a leaf for every 50 commits you make.`, `${leaves} leaves so far (${total} commits).`]);
  S.leaves = leaves;
  S.lights = thing('Fairy lights', () => ['Fairy lights', state.lights ? 'On.' : 'Off.', '[click] to switch them'], () => { state.lights = !state.lights; });

  // the hill through the window: a home per project, oldest on the left
  const homes = [...D.projects].sort((a, b) => (a.first || 0) - (b.first || 0)).slice(0, 10);
  const span = 42 / homes.length;
  S.houses = homes.map((p, i) => {
    const lit = p.last && Date.now() - p.last < 7 * 864e5;
    return {
      p, lit, x: Math.round(15 + i * span + (span - (homes.length > 7 ? 3 : 4)) / 2), w: homes.length > 7 ? 3 : 4,
      h: 2 + Math.min(2, Math.floor(Math.log10(p.commits + 1))),
      wall: ['#d8b48a', '#c98f74', '#a9bc98', '#d6c49a', '#b8a3c8'].map(hex)[i % 5],
      roof: ['#9a4a3e', '#5f5478', '#7a5236', '#4f6a7a'].map(hex)[(i * 3) % 4],
      id: thing(p.name, () => [p.name, ...projectLines(p), lit ? 'Light on: you were here this week.' : 'Dark and dormant. Resting, not gone.']),
    };
  });

  // the release shelf: a trophy for each x.0, a book for each minor, a slim volume for each patch
  const released = D.projects.filter((p) => p.tags.some((t) => t.v[0] >= 1));
  S.shelf = []; S.shelfOverflow = 0;
  let x = 84;
  for (const p of released) {
    let colour = 0;
    for (const t of p.tags) {
      const [ma, mi, pa] = t.v;
      if (ma === 0) continue;
      const kind = mi === 0 && pa === 0 ? 'trophy' : pa === 0 ? 'book' : 'slim';
      if (kind === 'book') colour = mi;
      const w = { trophy: 9, book: 2, slim: 1 }[kind];
      if (x + w > 125) { S.shelfOverflow++; continue; }
      const r = rng(t.name);
      S.shelf.push({
        x, w, kind, t, p,
        h: kind === 'trophy' ? 10 : kind === 'book' ? 7 + Math.floor(r() * 3) : 5 + Math.floor(r() * 2),
        c: kind === "slim" ? mix(BOOKS[(colour * 3 + pa) % BOOKS.length], C.white, 0.3) : BOOKS[colour % BOOKS.length],
        id: thing(`${p.name} ${t.name}`, () => [
          `${p.name} ${t.name}`, `released ${day(t.at)} · ${ago(t.at)}`,
          { trophy: 'A whole number. It gets a trophy.', book: 'A minor release: a new book on the shelf.', slim: 'A patch: a slim volume.' }[kind],
        ]),
      });
      x += w + (kind === 'trophy' ? 2 : 0);
    }
    x += 3;
  }
  S.shelfLabel = released.map((p) => `${p.name} v${p.version}`).join(' · ') + (S.shelfOverflow ? ` (+${S.shelfOverflow})` : '');

  // the workbench: jars of fireflies for everything still before 1.0
  S.jars = D.projects.filter((p) => !released.includes(p) && /^0\./.test(p.version || '')).slice(0, 4).map((p, i) => {
    const minor = Number(p.version.split('.')[1]) || 0;
    return {
      p, x: 86 + i * 10, flies: Math.min(15, 2 + minor * 2),
      id: thing(`${p.name} v${p.version}`, () => [`${p.name} v${p.version}`, 'On the workbench. Fireflies gather as it heads for 1.0,', 'and on that day it moves up to the shelf.', ...projectLines(p)]),
    };
  });

  // the pegboard: tools you've built
  const kinds = ['wrench', 'hammer', 'driver', 'pliers'];
  const tools = D.projects.filter((p) => p.tool).slice(0, 4);
  const cw = Math.floor(40 / Math.max(1, tools.length));
  S.tools = tools.map((p, i) => ({
    p, cx: 85 + cw * i + Math.floor(cw / 2), cw, kind: kinds[i % kinds.length], handle: BOOKS[(i * 3 + 1) % BOOKS.length],
    id: thing(p.name, () => [p.name, p.about ? clip(p.about, 58) : 'A tool you built.', ...projectLines(p), 'Built by you. It hangs on the pegboard.']),
  }));

  S.order = [S.you, S.laptop, S.lamp, S.mugs, S.window, ...S.houses.map((h) => h.id), S.curtains, S.clock, S.calendar,
    ...S.shelf.map((s) => s.id), ...S.jars.map((j) => j.id), ...S.tools.map((t) => t.id), S.lights, S.plant, S.cat];

  const r = rng(3);
  for (let i = 0; i < 70; i++) particles.snow.push({ x: 14 + r() * 43, y: 6 + r() * 24, s: 0.15 + r() * 0.25, f: r() * 6 });
  for (let i = 0; i < 45; i++) particles.rain.push({ x: 14 + r() * 43, y: 6 + r() * 24, s: 1.4 + r() * 0.8 });
  for (let i = 0; i < 6; i++) particles.drops.push({ x: 15 + r() * 41, y: 6 + r() * 22, s: 0.02 + r() * 0.05 });
  code.lines = [newLine(r, true), newLine(r, true)];
}
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
function newLine(r, full) {
  const indent = Math.floor(r() * 3) * 2, len = 6 + Math.floor(r() * 10), px = [];
  for (let i = 0; i < indent; i++) px.push(null);
  let c = SYNTAX[Math.floor(r() * SYNTAX.length)];
  for (let i = 0; i < len; i++) { if (r() < 0.2) { px.push(null); c = SYNTAX[Math.floor(r() * SYNTAX.length)]; } else px.push(c); }
  return { px, shown: full ? px.length : 0 };
}

// ───────────────────────── drawing the room
function draw(t, now) {
  ids.fill(-1); glow.fill(0); glass.fill(0);
  const phase = state.phase || phaseOf(now), weather = state.weather, active = !!D.current;
  const [skyTop, skyBot] = SKY[phase].map(hex);

  // wall, wainscot, floor
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c;
    if (y < 36) c = x % 8 === 0 || (x % 8 === 4 && y % 8 === 4) ? C.wallStripe : C.wall;
    else if (y === 36) c = C.rail;
    else if (y < 47) c = x % 10 === 0 ? C.wainscotLine : C.wainscot;
    else if (y === 47) c = C.skirting;
    else {
      const row = Math.floor((y - 48) / 3);
      c = (y - 48) % 3 === 2 || (x + row * 17) % 26 === 0 ? C.floorSeam : row % 2 ? C.floorAlt : C.floor;
    }
    px(x, y, c);
  }

  // the window: sky, the town on the hill, the weather
  for (let y = 6; y <= 29; y++) for (let x = 14; x <= 56; x++) {
    px(x, y, mix(skyTop, skyBot, (y - 6) / 23), S.window, 1);
    glass[y * W + x] = 1;
  }
  if (phase === 'night' || phase === 'dawn') {
    const r = rng(11);
    for (let i = 0; i < 28; i++) {
      const sx = 14 + Math.floor(r() * 43), sy = 6 + Math.floor(r() * 14), tw = 0.5 + 0.5 * Math.sin(t * 1.7 + i * 2.1);
      tint(sx, sy, C.white, (phase === 'dawn' ? 0.3 : 0.75) * tw);
    }
  }
  if (phase === 'night') { disc(49, 10, 4.5, mix(skyBot, hex('#f4ecd0'), 0.15), S.window, 1); disc(49, 10, 2.6, hex('#f4ecd0'), S.window, 1); }
  if (phase === 'dusk') disc(22, 21, 3, hex('#ffb070'), S.window, 1);
  if (phase === 'day') {
    for (const [cx, cy, w] of [[20, 10, 7], [44, 13, 9]]) {
      const dx = ((cx + t * 0.4) % 52) + 10;
      for (let i = 0; i < w; i++) for (let j = 0; j < 2; j++) if (glass[(cy + j) * W + Math.round(dx + i)]) tint(dx + i, cy + j - (i > 1 && i < w - 2 ? 1 : 0) * j, C.white, 0.85);
    }
  }
  const snowy = weather === 'snow';
  const hillC = snowy ? mix(skyBot, C.snow, phase === 'night' ? 0.35 : 0.7) : mix(skyBot, hex('#1c2a20'), phase === 'night' ? 0.75 : 0.45);
  const hillY = (x) => 25 + Math.round(1.6 * Math.sin(x * 0.17) + Math.sin(x * 0.07 + 1));
  for (let x = 14; x <= 56; x++) for (let y = hillY(x); y <= 29; y++) px(x, y, hillC, S.window, 1);
  for (const h of S.houses) {
    const dayF = { day: 1, dawn: 0.65, dusk: 0.55, night: 0.32 }[phase];
    const gy = hillY(h.x + (h.w >> 1)), dark = mix(skyTop, hex('#000000'), 0.3);
    const body = mix(dark, h.wall, dayF), roofC = snowy ? mix(dark, C.snow, Math.max(0.55, dayF)) : mix(dark, h.roof, dayF);
    rect(h.x, gy - h.h, h.w, h.h + 1, body, h.id, 1);
    rect(h.x - 1, gy - h.h - 1, h.w + 2, 1, roofC, h.id, 1);
    rect(h.x, gy - h.h - 2, h.w, 1, roofC, h.id, 1);
    px(h.x + h.w - 1, gy - h.h - 3, mix(dark, h.roof, dayF * 0.7), h.id, 1); // chimney
    const win = h.lit ? hex('#ffcf6e') : mix(body, hex('#000000'), 0.45);
    px(h.x + 1, gy - 1, win, h.id, 1);
    if (h.w > 3) px(h.x + 2, gy - 1, mix(body, hex('#000000'), 0.5), h.id, 1); // the door
    if (D.current === h.p.path || (h.p.last && Date.now() - h.p.last < 864e5)) { // a fire's going
      for (let k = 0; k < 4; k++) {
        const a = ((t * 0.8 + k * 0.25) % 1);
        tint(h.x + h.w - 1 + Math.sin(t * 2 + k) * 0.8 + a * 2, gy - h.h - 4 - a * 6, mix(skyBot, C.white, 0.6), 0.55 * (1 - a));
      }
    }
  }
  if (weather === 'snow') {
    for (const f of particles.snow) {
      f.y += f.s; f.x += Math.sin(t * 1.3 + f.f) * 0.12;
      if (f.y > 29) { f.y = 6; f.x = 14 + Math.random() * 43; }
      if (glass[Math.round(f.y) * W + Math.round(f.x)]) tint(f.x, f.y, C.snow, 0.9);
    }
  } else if (weather === 'rain') {
    for (const d of particles.rain) {
      d.y += d.s; d.x -= 0.25;
      if (d.y > 29) { d.y = 6; d.x = 16 + Math.random() * 43; }
      for (let k = 0; k < 2; k++) if (glass[Math.round(d.y - k) * W + Math.round(d.x + k * 0.3)]) tint(d.x + k * 0.3, d.y - k, C.rain, 0.6 - k * 0.25);
    }
    for (const d of particles.drops) { d.y += d.s; if (d.y > 29) { d.y = 6; d.x = 15 + Math.random() * 41; } tint(d.x, d.y, C.white, 0.35); }
  }
  // frame, mullions, sill
  for (let y = 4; y <= 31; y++) for (let x = 12; x <= 58; x++) {
    const edge = x < 14 || x > 56 || y < 6 || y > 29 || x === 35 || y === 17;
    if (edge) px(x, y, (x === 13 || y === 5) && !(x === 35 || y === 17) ? C.frameHi : C.frame);
  }
  rect(10, 32, 51, 1, C.sillHi); rect(10, 33, 51, 1, C.sill);
  if (snowy) for (let x = 14; x <= 56; x++) if (x !== 35 && (x * 7) % 5) px(x, 29, C.snow, S.window, 1);

  // curtains
  rect(5, 3, 62, 1, C.rod); px(4, 3, C.frameHi); px(67, 3, C.frameHi);
  const fold = (x) => [C.curtain, C.curtainHi, C.curtain, C.curtainDark][x % 4];
  if (state.curtains) {
    for (let y = 4; y <= 35; y++) {
      const tie = y > 18 && y < 24 ? 1 : 0;
      for (let x = 7; x <= 13 - tie; x++) px(x, y, fold(x), S.curtains);
      for (let x = 57 + tie; x <= 63; x++) px(x, y, fold(x), S.curtains);
    }
  } else {
    for (let y = 4; y <= 35; y++) for (let x = 7; x <= 63; x++) px(x, y, fold(x), S.curtains);
    rect(35, 4, 1, 32, C.curtainDark, S.curtains);
  }

  // clock and calendar
  const cx = 75, cy = 10;
  for (let y = cy - 5; y <= cy + 5; y++) for (let x = cx - 5; x <= cx + 5; x++) {
    const d = Math.hypot(x - cx, y - cy);
    if (d <= 5.3) px(x, y, d > 4.2 ? C.clockRim : C.clockFace, S.clock);
  }
  for (const [x, y] of [[cx, cy - 3], [cx + 3, cy], [cx, cy + 3], [cx - 3, cy]]) px(x, y, C.clockRim, S.clock);
  const hrs = (now.getHours() % 12 + now.getMinutes() / 60) / 12 * Math.PI * 2, mins = now.getMinutes() / 60 * Math.PI * 2;
  line(cx, cy, cx + Math.sin(mins) * 3.6, cy - Math.cos(mins) * 3.6, C.hand, S.clock);
  line(cx, cy, cx + Math.sin(hrs) * 2.2, cy - Math.cos(hrs) * 2.2, C.calRed, S.clock);
  rect(70, 18, 11, 10, C.calPage, S.calendar); rect(70, 18, 11, 2, C.calRed, S.calendar);
  px(72, 17, C.ring, S.calendar); px(78, 17, C.ring, S.calendar);

  // the release shelf
  for (const it of S.shelf) {
    const top = 15 - it.h;
    if (it.kind === 'trophy') {
      sprite(it.x, 5, [
        'Y.GGGGG.Y',
        'YGgGGGGGY',
        'Y.GgGGG.Y',
        '..GGGGd..',
        '...GGd...',
        '....G....',
        '....d....',
        '..GGGGG..',
        '..BBBBB..',
        '..BBBBB..',
      ], { Y: C.goldDark, G: C.gold, g: C.goldHi, d: C.goldDark, B: C.plinth }, it.id);
      const sp = Math.floor(t * 1.5) % 7; // a glint now and then
      if (sp < 3) px(it.x + 3 + sp, 6, C.white, it.id, 1);
    } else {
      rect(it.x, top, it.w, it.h, it.c, it.id);
      px(it.x, top, mix(it.c, C.white, 0.35), it.id);
      if (it.w > 1) { px(it.x, top + 2, mix(it.c, hex('#000000'), 0.3), it.id); px(it.x + 1, top + 2, mix(it.c, hex('#000000'), 0.3), it.id); px(it.x + 1, top + it.h - 2, C.goldHi, it.id); }
    }
  }
  rect(82, 15, 44, 1, C.shelfHi); rect(82, 16, 44, 1, C.shelf);
  px(85, 17, C.bracket); px(122, 17, C.bracket);

  // the workbench
  for (const j of S.jars) {
    sprite(j.x, 20, [
      '.ccc.',
      'g...g',
      'g...g',
      'g...g',
      'g...g',
      'g...g',
      '.ggg.',
    ], { c: C.cork, g: C.glassDark }, j.id);
    const r = rng(j.p.name), spots = [];
    for (let y = 21; y <= 25; y++) for (let x = 1; x <= 3; x++) spots.push([j.x + x, y]);
    spots.sort(() => r() - 0.5);
    spots.forEach(([x, y], k) => {
      if (k < j.flies) px(x, y, mix(C.glass, C.firefly, 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.3 + k * 1.9))), j.id, 1);
      else px(x, y, mix(C.wall, C.glass, 0.25), j.id);
    });
  }
  rect(82, 27, 44, 1, C.shelfHi); rect(82, 28, 44, 1, C.shelf);
  px(85, 29, C.bracket); px(122, 29, C.bracket);

  // the pegboard
  for (let y = 33; y <= 45; y++) for (let x = 84; x <= 125; x++) {
    const rim = y === 33 || y === 45 || x === 84 || x === 125;
    px(x, y, rim ? C.pegRim : (x - 84) % 3 === 1 && (y - 33) % 3 === 1 ? C.pegHole : C.peg);
  }
  const TOOL = {
    wrench: ['.X.X.', '.XXX.', '..X..', '..X..', '..X..', '..X..', '.XXX.', '.X.X.'],
    hammer: ['XXXXX', 'XXXXd', '..R..', '..R..', '..R..', '..R..', '..R..', '..R..'],
    driver: ['..X..', '..X..', '..X..', '..d..', '.RRR.', '.RRR.', '.RRR.', '..R..'],
    pliers: ['.X.X.', '.X.X.', '..X..', '.d.d.', '.R.R.', 'R...R', 'R...R', 'R...R'],
  };
  for (const tool of S.tools) {
    px(tool.cx, 35, C.bracket, tool.id);
    sprite(tool.cx - 2, 36, TOOL[tool.kind], { X: C.metal, d: C.metalDark, R: tool.handle }, tool.id);
  }

  // rug, cat, plant
  for (let y = 51; y <= 62; y++) for (let x = 28; x <= 98; x++) {
    const d = Math.hypot((x - 63) / 34, (y - 57) / 5.8);
    if (d <= 1) px(x, y, d < 0.42 ? C.rugC : d < 0.7 ? C.rugA : d < 0.86 ? C.rugB : C.rugA);
  }
  const breathe = Math.sin(t * 1.6) > 0.3 ? 1 : 0, petting = particles.hearts.some((h) => h.age < 18);
  sprite(80, 49, [
    "..k....k........",
    ".kkk..kkk.......",
    ".kwwkkwwk." + (breathe ? "kOOk.." : "......"),
    ".kwcwwcwkOOOOOO.",
    ".wwwwwwwwOOOOkOO",
    "..wwnwwwOOOOOOOO",
    "...wwwwOOOOOOOww",
    "....wwwwwwwwwww.",
  ].map((r) => petting ? r.replace(/c/g, "e") : r), { O: [138, 144, 158], k: [79, 85, 99], w: [230, 232, 238], c: [60, 60, 70], e: [127, 196, 240], n: [42, 32, 32] }, S.cat);
  if (!petting) {
    const a = (t / 2.4) % 1; // a sleepy z drifting up
    sprite(84 + a * 3, 47 - a * 7, ['zz', '.z', 'zz'], { z: mix(C.wall, C.zzz, 1 - a) });
  }
  for (const h of particles.hearts) {
    h.age++;
    if (h.age < 0 || h.age > 22) continue;
    const a = h.age / 22;
    sprite(h.x + Math.sin(h.age * 0.5), h.y - h.age * 0.5, ['h.h', 'hhh', '.h.'], { h: mix(C.heart, C.wall, a) }, -1, 'h');
  }
  particles.hearts = particles.hearts.filter((h) => h.age <= 22);
  // the monstera: a leaf for every 50 commits
  const sway = Math.sin(t * 0.7) * 0.6;
  const LEAVES = [[4, 30], [1, 33], [7, 33], [3, 26], [8, 28], [0, 28], [5, 23], [9, 24], [2, 22]];
  for (let i = 0; i < S.leaves; i++) {
    const [lx, ly] = LEAVES[i], sw = sway * (1 - (ly - 20) / 20);
    line(4, 41, lx + sw + 1, ly + 2, C.leafDark, S.plant);
    disc(lx + sw + 1, ly + 1, 2.2, i % 2 ? C.leaf : C.leafHi, S.plant);
    px(lx + sw + 1, ly + 1, C.leafDark, S.plant);
  }
  rect(1, 41, 8, 1, C.potHi, S.plant); rect(1, 42, 8, 4, C.pot, S.plant); rect(2, 46, 6, 2, C.pot, S.plant);

  // the desk
  rect(6, 39, 75, 1, C.deskHi); rect(6, 40, 75, 1, C.desk); rect(6, 41, 75, 2, C.deskFront);
  rect(8, 43, 2, 8, C.deskLeg); rect(77, 43, 2, 8, C.deskLeg);

  // the lamp
  const shadeLit = state.lamp ? 1 : 0;
  for (let j = 0; j < 5; j++) rect(19 - 2 - j, 24 + j, 5 + j * 2, 1, j === 4 ? C.shadeDark : C.shade, S.lamp, shadeLit);
  rect(18, 29, 3, 1, state.lamp ? C.bulb : C.metalDark, S.lamp, shadeLit);
  rect(19, 30, 1, 8, C.pole, S.lamp); rect(16, 38, 7, 1, C.pole, S.lamp);

  // the laptop
  rect(30, 28, 20, 10, C.bezel, S.laptop);
  rect(31, 29, 18, 8, C.screen, S.laptop, 1);
  if (active && state.frame % 2 === 0) { // typing
    const cur = code.lines.at(-1);
    if (cur.shown < cur.px.length) cur.shown++;
    else if (Math.random() < 0.3) { code.lines.push(newLine(Math.random, false)); if (code.lines.length > 2) code.lines.shift(); }
  }
  code.lines.forEach((l, k) => {
    for (let i = 0; i < Math.min(l.shown, 17); i++) if (l.px[i]) px(32 + i, 33 + k * 2, l.px[i], S.laptop, 1);
  });
  const last = code.lines.at(-1);
  if (Math.floor(t * 2) % 2) px(32 + Math.min(last.shown, 16), 33 + (code.lines.length - 1) * 2, C.uiFg, S.laptop, 1);
  rect(28, 38, 24, 1, C.kb, S.laptop);
  for (let x = 29; x < 51; x += 2) px(x, 38, C.kbDark, S.laptop);

  // mugs: today's sessions
  const mugs = Math.min(3, Math.max(1, D.today));
  for (let m = 0; m < mugs; m++) {
    const mx = 71 + m * 5 - (m === 2 ? 13 : 0), my = 35;
    rect(mx, my, 4, 4, MUGS[m], S.mugs); px(mx + 4, my + 1, MUGS[m], S.mugs); px(mx + 4, my + 2, MUGS[m], S.mugs);
    rect(mx, my, 4, 1, mix(MUGS[m], C.coffee, 0.7), S.mugs);
    if (m === mugs - 1) for (let k = 0; k < 5; k++) {
      const a = ((t * 0.6 + k / 5) % 1);
      tint(mx + 1.5 + Math.sin(t * 2 + a * 6) * 0.9, my - 1 - a * 7, C.steam, 0.45 * (1 - a));
    }
  }

  // you, from behind, headphones on
  const beat = active && Math.floor(t * 1.5) % 2 === 0 ? 1 : 0;
  const HEAD = [
    '.....hHHHh......',
    '...HHHHHHHHh....',
    '..HPPPPPPPPPH...',
    '.pHHHHHHHHHHHp..',
    '.pHHHHHHHhHHHp..',
    '.pHHHHHHHHHHHp..',
    '..HHHHHHHHHHH...',
    '...HHHHHHHHH....',
  ];
  const BODY = [
    '.....SSSSS......',
    '..dKKKKKKKKKd...',
    '.dDKKKKKKKKKDd..',
    'dDDDKKKKKKKDDDd.',
    'dDDDDDDDDDDDDDd.',
    'dDDDDDDDDDDDDDd.',
    'dDDDDDDDDDDDDDd.',
    'dDDDDDDdDDDDDDd.',
    'dDDDDDDDDDDDDDd.',
    'dDDDDDDDDDDDDDd.',
    'dDDDDDDDDDDDDDd.',
    '.dDDDDDDDDDDDd..',
    '.dDDDDDDDDDDDd..',
    '.dDDDDDDDDDDDd..',
    '.dDDDDDDDDDDDd..',
    '.dDDDDDDDDDDDd..',
  ];
  const ppl = { H: C.hair, h: C.hairHi, P: C.band, p: C.cup, S: C.skin, D: C.hoodie, d: C.hoodieDark, K: C.hood };
  sprite(53, 26, BODY, ppl, S.you);
  const hand = active ? (state.frame >> 1) % 2 : 0;
  for (let k = 0; k < 2; k++) line(55 + k, 29, 47 + k + hand, 36, C.hoodie, S.you);
  line(54, 30, 46 + hand, 36, C.hoodieDark, S.you);
  rect(45 + hand, 37, 2, 1, C.skin, S.you);
  sprite(53, 17 + beat, HEAD, ppl, S.you);
  // the chair
  rect(54, 36, 14, 6, C.chair, S.you);
  for (let x = 56; x < 67; x += 3) rect(x, 37, 1, 4, C.chairHi, S.you);
  rect(51, 42, 19, 2, C.chairHi, S.you);
  rect(52, 44, 1, 7, C.chair, S.you); rect(68, 44, 1, 7, C.chair, S.you); rect(60, 44, 1, 6, C.chair, S.you);

  // fairy lights along the top of the wall
  const bulbs = [];
  for (let x = 66; x < W; x++) {
    const y = 1 + 3 * Math.sin(Math.PI * (x - 66) / 61);
    px(x, y, C.wire, S.lights);
    if ((x - 66) % 6 === 3) bulbs.push([x, Math.round(y) + 1, BULBS[bulbs.length % BULBS.length], bulbs.length]);
  }
  for (const [x, y, c, i] of bulbs) {
    const b = state.lights ? 0.55 + 0.45 * Math.sin(t * 1.4 + i * 1.3) : 0;
    px(x, y, state.lights ? mix(mix(c, C.wall, 0.5), c, b) : mix(c, C.wall, 0.75), S.lights, state.lights ? 1 : 0);
  }

  // sparks: a commit just landed
  for (const s of particles.sparks) { s.age++; tint(s.x + s.vx * s.age, s.y + s.vy * s.age + 0.04 * s.age * s.age, C.goldHi, Math.max(0, 1 - s.age / 14)); }
  particles.sparks = particles.sparks.filter((s) => s.age < 14);

  light(phase, t, bulbs, skyBot);
}

// ───────────────────────── light
function light(phase, t, bulbs, skyBot) {
  const night = phase === 'night';
  const lights = [];
  if (state.lamp) lights.push({ x: 19, y: 31, r: 24, c: [1, 0.72, 0.42], k: { night: 1.5, dusk: 1.2, dawn: 1, day: 0.4 }[phase], down: true });
  if (D.current || true) lights.push({ x: 40, y: 33, r: 10, c: [0.4, 0.5, 0.85], k: night ? 0.9 : 0.3 });
  const kw = ({ day: 0.6, dusk: 0.4, dawn: 0.45, night: 0.3 }[phase]) * (state.curtains ? 1 : 0.15);
  const wc = night ? [0.5, 0.6, 0.9] : skyBot.map((v) => v / 255);
  lights.push({ x: 35, y: 18, r: 26, c: wc, k: kw });
  if (state.lights) for (const [x, y, c, i] of bulbs) lights.push({ x, y, r: 3.5, c: c.map((v) => v / 255), k: 0.3 * (0.55 + 0.45 * Math.sin(t * 1.4 + i * 1.3)) });
  const amb = AMBIENT[phase];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let r = amb[0], g = amb[1], b = amb[2];
    if (!glow[i]) {
      for (const l of lights) {
        const d2 = (x - l.x) ** 2 + (y - l.y) ** 2;
        let f = l.k / (1 + d2 / (l.r * l.r));
        if (l.down && y < l.y - 3) f *= 0.3;
        r += l.c[0] * f; g += l.c[1] * f; b += l.c[2] * f;
      }
    } else { r = g = b = 1; }
    let o0 = base[i * 3] * r, o1 = base[i * 3 + 1] * g, o2 = base[i * 3 + 2] * b;
    const hot = ids[i] >= 0 && (ids[i] === state.hover || ids[i] === state.selected);
    if (hot) { o0 = o0 * 1.25 + 22; o1 = o1 * 1.25 + 18; o2 = o2 * 1.25 + 12; }
    out[i * 3] = Math.min(255, o0); out[i * 3 + 1] = Math.min(255, o1); out[i * 3 + 2] = Math.min(255, o2);
  }
}

// ───────────────────────── text on top: labels, the panel, the status bar
function texts(now) {
  const T = [];
  const put = (row, col, s, fg, bg) => T.push({ row, col, s, fg, bg });
  const centre = (row, x0, x1, s, fg) => put(row, Math.max(x0, Math.round((x0 + x1 - s.length) / 2)), clip(s, x1 - x0), fg);
  // labels on the furniture
  if (D.current) put(15, 32, clip(`› ${D.current}`, 16), C.codeName, mix(C.screen, C.screen, 0));
  else put(15, 32, '›', C.codeName, C.screen);
  centre(9, 82, 126, S.shelfLabel || 'the shelf waits for a 1.0', C.uiFg);
  S.jars.forEach((j) => centre(15, j.x - 3, j.x + 8, j.p.name, C.uiDim));
  if (!S.jars.length) centre(15, 82, 126, 'the workbench', C.uiDim);
  S.tools.forEach((tool) => centre(23, tool.cx - Math.floor(tool.cw / 2), tool.cx + Math.ceil(tool.cw / 2), tool.p.name, C.uiFg));
  put(11, 74, String(now.getDate()).padStart(2, ' '), hex('#3a2a2a'), C.calPage);
  put(12, 74, now.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase().slice(0, 3), C.calRed, C.calPage);

  // the morning report, or a note
  if (toast && Date.now() < toast.until) box(T, toast.lines, 'center', 1, C.warm);
  // the panel for what you're looking at
  if (state.selected >= 0) {
    const o = objects[state.selected];
    const lines = o.info().filter((l) => l !== undefined);
    box(T, lines, 2, ROWS - lines.length - 2, C.warm);
  }
  // status bar
  const phase = state.phase || phaseOf(now);
  const icon = { night: '☾', dawn: '◒', day: "○", dusk: '◓' }[phase];
  const hover = state.hover >= 0 ? `   ▸ ${objects[state.hover].name}` : statusNote ? `   ${statusNote}` : '';
  put(ROWS, 0, ` ${icon} ${hhmm(now)} · ${phase}${state.phase ? ' (set)' : ''} · ${seasonOf(now)} · ${state.weather}`.padEnd(40) + hover, C.uiFg, C.uiBg);
  put(ROWS + 1, 0, ' click anything · [tab] look around · [t] time · [w] weather · [l] lamp · [c] curtains · [q] leave', C.uiDim, C.uiBg);
  return T;
}
function box(T, lines, col, row, titleC) {
  const w = Math.min(W - 4, Math.max(...lines.map((l) => l.length)) + 4);
  if (col === 'center') col = Math.floor((W - w) / 2);
  const rim = C.panelRim, bg = C.panelBg;
  T.push({ row, col, s: `╭${'─'.repeat(w - 2)}╮`, fg: rim, bg });
  lines.forEach((l, i) => {
    T.push({ row: row + 1 + i, col, s: '│ ', fg: rim, bg });
    T.push({ row: row + 1 + i, col: col + 2, s: clip(l, w - 4).padEnd(w - 4), fg: i === 0 ? titleC : C.uiFg, bg });
    T.push({ row: row + 1 + i, col: col + w - 2, s: ' │', fg: rim, bg });
  });
  T.push({ row: row + lines.length + 1, col, s: `╰${'─'.repeat(w - 2)}╯`, fg: rim, bg });
}

// ───────────────────────── the terminal
const term = process.stdout;
let prev = [];
const rgb = (c) => `${c[0] | 0};${c[1] | 0};${c[2] | 0}`;
function render(now) {
  const T = texts(now);
  const grid = new Map();
  for (const { row, col, s, fg, bg } of T) {
    [...s].forEach((ch, k) => { if (col + k < W && col + k >= 0) grid.set(row * W + col + k, { ch, fg, bg }); });
  }
  const cols = term.columns, rows = term.rows;
  if (cols < W || rows < ROWS + UI) {
    const msg = `The room needs a window at least ${W}×${ROWS + UI}. This one is ${cols}×${rows}.`;
    term.write(`\x1b[2J\x1b[${Math.floor(rows / 2)};${Math.max(1, Math.floor((cols - msg.length) / 2))}H\x1b[0m${msg}`);
    prev = [];
    return;
  }
  const ox = (cols - W) >> 1, oy = (rows - ROWS - UI) >> 1;
  let s = '\x1b[?2026h', lastFg = '', lastBg = '', at = -1;
  for (let r = 0; r < ROWS + UI; r++) for (let c = 0; c < W; c++) {
    const k = r * W + c, txt = grid.get(k);
    let ch, fg, bg;
    if (r >= ROWS) { ch = txt?.ch ?? ' '; fg = rgb(txt?.fg ?? C.uiFg); bg = rgb(txt?.bg ?? C.uiBg); }
    else {
      const top = (2 * r * W + c) * 3, bot = ((2 * r + 1) * W + c) * 3;
      if (txt) {
        ch = txt.ch; fg = rgb(txt.fg);
        bg = rgb(txt.bg ?? [0, 1, 2].map((i) => (out[top + i] + out[bot + i]) * 0.38));
      } else { ch = '▀'; fg = rgb([out[top], out[top + 1], out[top + 2]]); bg = rgb([out[bot], out[bot + 1], out[bot + 2]]); }
    }
    const key = `${ch}${fg}|${bg}`;
    if (prev[k] === key) continue;
    prev[k] = key;
    if (at !== k) s += `\x1b[${oy + r + 1};${ox + c + 1}H`;
    if (fg !== lastFg) { s += `\x1b[38;2;${fg}m`; lastFg = fg; }
    if (bg !== lastBg) { s += `\x1b[48;2;${bg}m`; lastBg = bg; }
    s += ch;
    // never trust the cursor at the end of a row, or after a symbol a terminal might draw wide
    at = c === W - 1 || (ch > "~" && ch !== "▀") ? -1 : k + 1;
  }
  term.write(`${s}\x1b[0m\x1b[?2026l`);
  render.ox = ox; render.oy = oy;
}

function hit(col, row) {
  const c = col - render.ox, r = row - render.oy;
  if (c < 0 || c >= W || r < 0 || r >= ROWS) return -1;
  const top = ids[2 * r * W + c], bot = ids[(2 * r + 1) * W + c];
  return top >= 0 ? top : bot;
}
function click(id) {
  if (id < 0) { state.selected = -1; return; }
  objects[id].act?.();
  state.selected = id;
}
function onInput(buf) {
  let str = buf.toString();
  str = str.replace(/\x1b\[<(\d+);(\d+);(\d+)([Mm])/g, (_, b, x, y, m) => {
    b = Number(b);
    const id = hit(Number(x) - 1, Number(y) - 1);
    if (b & 64) return '';
    if (b & 32) { state.hover = id; return ''; }
    if (m === 'M' && (b & 3) === 0) { if (toast) toast.until = 0; click(id); }
    return '';
  });
  for (const key of str.match(/\x1b\[[A-D]|\x1b|./gs) || []) {
    if (key === 'q' || key === '\x03') quit();
    if (toast) toast.until = 0;
    if (key === '\x1b') state.selected = -1;
    if (key === '\t' || key === '\x1b[C' || key === '\x1b[B' || key === '\x1b[A' || key === '\x1b[D') {
      const dir = key === '\x1b[A' || key === '\x1b[D' ? -1 : 1;
      const i = S.order.indexOf(state.selected);
      state.selected = S.order[(i + dir + S.order.length) % S.order.length];
    }
    if (key === '\r' && state.selected >= 0) objects[state.selected].act?.();
    if (key === 't') { const all = [null, 'night', 'dawn', 'day', 'dusk']; state.phase = all[(all.indexOf(state.phase) + 1) % all.length]; }
    if (key === 'w') { const all = ['snow', 'rain', 'clear']; state.weather = all[(all.indexOf(state.weather) + 1) % all.length]; }
    if (key === 'l') state.lamp = !state.lamp;
    if (key === 'c') state.curtains = !state.curtains;
  }
}

function persist() {
  try {
    fs.mkdirSync(path.dirname(SAVE), { recursive: true });
    fs.writeFileSync(SAVE, JSON.stringify({ at: Date.now(), snapshot: snapshot(D), pets: state.pets, lamp: state.lamp, curtains: state.curtains, lights: state.lights }, null, 1));
  } catch {}
}
function quit() {
  persist();
  term.write('\x1b[?1003l\x1b[?1006l\x1b[?25h\x1b[?1049l\x1b[0m');
  process.exit(0);
}

// a commit lands while you're here: sparks over the laptop, and a note
function watch() {
  const live = liveSessions();
  D.today = live.today; D.current = live.current;
  const p = D.current && D.projects.find((q) => q.path === D.current);
  if (!p) return;
  const n = Number(git(path.join(projectsDir(), p.path), ['rev-list', '--count', 'HEAD']).trim()) || p.commits;
  if (n > p.commits) {
    const d = n - p.commits; p.commits = n; p.last = Date.now();
    for (let i = 0; i < 14; i++) particles.sparks.push({ x: 40, y: 28, vx: (Math.random() - 0.5) * 1.2, vy: -0.4 - Math.random() * 0.6, age: 0 });
    toast = { lines: [`✦ ${p.name} +${d} commit${d > 1 ? 's' : ''}`, `${p.commits} now.`], until: Date.now() + 5000 };
  }
}

// ───────────────────────── go
const args = process.argv.slice(2);
process.stderr.write('Lighting the lamp…\n');
D = gather();
const save = load();
const winterish = ['winter'].includes(seasonOf(new Date()));
state = {
  phase: null, weather: winterish ? 'snow' : seasonOf(new Date()) === 'autumn' ? 'rain' : 'clear',
  lamp: save?.lamp ?? true, curtains: save?.curtains ?? true, lights: save?.lights ?? true, pets: save?.pets ?? 0,
  hover: -1, selected: -1, frame: 0,
};
build();

if (args[0] === '--png') {
  if (args[2]) state.phase = args[2];
  if (args[3]) state.weather = args[3];
  for (let f = 0; f < 30; f++) { state.frame = f; draw(f / FPS, new Date()); }
  writePng(args[1] || path.join(HERE, 'room.png'));
  process.exit(0);
}

toast = { lines: morningReport(save, D), until: Date.now() + 12000 };
persist();
term.write('\x1b[?1049h\x1b[?25l\x1b[2J\x1b[?1003h\x1b[?1006h');
process.stdin.setRawMode?.(true);
process.stdin.resume();
process.stdin.on('data', onInput);
process.on('SIGINT', quit);
process.on('uncaughtException', (e) => { term.write('\x1b[?1003l\x1b[?1006l\x1b[?25h\x1b[?1049l\x1b[0m'); console.error(e); process.exit(1); });
term.on('resize', () => { prev = []; term.write('\x1b[2J'); });
const start = Date.now();
setInterval(() => {
  state.frame++;
  const now = new Date();
  draw((Date.now() - start) / 1000, now);
  render(now);
}, 1000 / FPS);
setInterval(watch, 20000);

// ───────────────────────── a picture of one frame, for checking the art
function writePng(file, scale = 6) {
  const w = W * scale, h = H * scale, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const s = (Math.floor(y / scale) * W + Math.floor(x / scale)) * 3, d = y * (w * 3 + 1) + 1 + x * 3;
      raw[d] = out[s]; raw[d + 1] = out[s + 1]; raw[d + 2] = out[s + 2];
    }
  }
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const v of b) c = table[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
