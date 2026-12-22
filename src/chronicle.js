// The town remembers. Between visits it keeps a snapshot of how things stood and a chronicle of what happened,
// in ~/.config/homestead/world.json (or HOMESTEAD_STATE). Lose the file and the town is the same; only its memories go.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STAGES } from './world.js';
import { TRAITS } from './settlers.js';

export const stateFile = () => process.env.HOMESTEAD_STATE || path.join(os.homedir(), '.config', 'homestead', 'world.json');

export function loadState(file = stateFile()) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    return state && typeof state === 'object' && Array.isArray(state.chronicle) ? state : null;
  } catch {
    return null; // first visit, or a file too damaged to trust: start fresh
  }
}

export function saveState(state, file = stateFile()) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, file);
  } catch {} // the town still works without its memory
}

// How things stand, project by project.
export function snapshot(world, settlers) {
  const out = {};
  for (const b of world.buildings) {
    if (b.kind !== 'project') continue;
    const p = b.p;
    out[p.path] = {
      name: p.name, stage: p.stage, commits: p.commits, sessions: p.sessions, merges: p.merges, dormant: p.dormant,
      tags: p.tags.map((t) => t.name),
      settlers: settlers.filter((s) => s.b === b).map((s) => s.name),
    };
  }
  return out;
}

const a = (word) => (/^[aeiou]/i.test(word) ? 'an' : 'a');
const lower = (stage) => STAGES[stage].label.toLowerCase();

// The history you already have, for a town seeing its first day: every founding and every release.
export function history(world) {
  const events = [];
  for (const b of world.buildings) {
    if (b.kind !== 'project') continue;
    const p = b.p;
    if (p.first) events.push({ at: p.first, kind: 'founded', path: p.path, text: `${p.name} was founded${b.district ? ` in ${b.district}` : ''}.` });
    for (const t of p.tags) {
      if (t.v[0] === 0) continue;
      events.push({ at: t.at, kind: 'release', path: p.path, text: t.v[1] === 0 && t.v[2] === 0 ? `${p.name} reached ${t.name}. A statue went up in the square.` : `${p.name} raised a banner for ${t.name}.` });
    }
  }
  return events.sort((x, y) => x.at - y.at);
}

// What changed between two snapshots, as chronicle entries.
export function changes(before, after, settlers, now = Date.now()) {
  const events = [];
  const add = (p, kind, text) => events.push({ at: now, kind, path: p, text });
  for (const [p, s] of Object.entries(after)) {
    const was = before[p];
    if (!was) {
      add(p, 'founded', s.stage === 0 ? `A plot was staked for ${s.name}.` : `${s.name} turned up and put up ${a(lower(s.stage))} ${lower(s.stage)}.`);
      continue;
    }
    if (s.stage > was.stage) add(p, 'grew', `${s.name}'s ${lower(was.stage)} became ${a(lower(s.stage))} ${lower(s.stage)}.`);
    for (const tag of s.tags) {
      if (was.tags.includes(tag)) continue;
      const v = tag.match(/^v?(\d+)\.(\d+)\.(\d+)/);
      if (!v || v[1] === '0') add(p, 'release', `${s.name} tagged ${tag}.`);
      else if (v[2] === '0' && v[3] === '0') add(p, 'release', `${s.name} reached ${tag}. A statue went up in the square.`);
      else add(p, 'release', `${s.name} raised a banner for ${tag}.`);
    }
    if (s.merges > was.merges) add(p, 'merged', `${s.name}'s garden grew: ${s.merges - was.merges} more pull request${s.merges - was.merges > 1 ? 's' : ''} merged.`);
    for (const name of s.settlers) {
      if (was.settlers.includes(name)) continue;
      const who = settlers.find((x) => x.name === name);
      add(p, 'arrived', `${name}${who ? ` the ${TRAITS[who.trait].name}` : ''} moved into ${s.name}.`);
    }
    if (s.dormant && !was.dormant) add(p, 'quiet', `${s.name} went quiet. Its door is shut for now.`);
    if (!s.dormant && was.dormant) add(p, 'woke', `Lamps are lit in ${s.name} again.`);
  }
  return events;
}

export function ago(time, now = Date.now()) {
  if (time == null) return 'never';
  const m = (now - time) / 60000;
  if (m < 2) return 'just now';
  if (m < 60) return `${Math.round(m)} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.max(1, Math.floor(m / 1440));
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return `${Math.round(d / 30)} months ago`;
}

// The note waiting for you when you open the town.
export function morningReport(state, events, before, after, settlers, now = Date.now()) {
  if (!state) {
    const projects = Object.keys(after).length;
    return [
      'Welcome to Homestead.',
      '',
      `Your projects are a town now: ${projects} buildings and ${settlers.length} settlers.`,
      'Every commit, session and release builds it up,',
      'and from now on it remembers what changed while you were away.',
      '',
      'Its history so far is on the noticeboard in the square [l].',
    ];
  }
  const lines = [`Welcome back. You were last here ${ago(state.lastVisit, now)}.`, ''];
  let commits = 0, sessions = 0;
  const busy = [];
  for (const [p, s] of Object.entries(after)) {
    const was = before[p];
    if (!was) continue;
    const c = s.commits - was.commits, n = s.sessions - was.sessions;
    if (c > 0 || n > 0) busy.push(s.name);
    commits += Math.max(0, c); sessions += Math.max(0, n);
  }
  if (commits || sessions) {
    lines.push(`${[commits && `${commits} commit${commits > 1 ? 's' : ''}`, sessions && `${sessions} session${sessions > 1 ? 's' : ''}`].filter(Boolean).join(' and ')} since, in ${busy.slice(0, 3).join(', ')}${busy.length > 3 ? ` and ${busy.length - 3} more` : ''}.`);
  }
  for (const e of events.slice(0, 7)) lines.push(`· ${e.text}`);
  if (events.length > 7) lines.push(`· …and ${events.length - 7} more on the noticeboard.`);
  if (lines.length === 2) lines.push('All quiet while you were away.');
  return lines;
}
