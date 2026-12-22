// Finds your projects and how much has happened in each. Everything here only reads.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const projectsDir = () => process.env.HOMESTEAD_PROJECTS || path.join(os.homedir(), 'code');
export const sessionsDir = () => process.env.HOMESTEAD_SESSIONS || path.join(os.homedir(), '.claude', 'projects');

// Claude Code names a project's session folder after its path, with every other character as a dash.
export const encode = (p) => p.replace(/[^a-zA-Z0-9]/g, '-');

const SKIP = new Set(['node_modules', '.git']);

function subdirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !SKIP.has(e.name))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

// Folders in the projects folder, up to two levels down, as relative paths.
function nearbyDirs(root) {
  const out = [];
  for (const a of subdirs(root)) {
    if (a.startsWith('.')) continue;
    out.push(a);
    for (const b of subdirs(path.join(root, a))) if (!b.startsWith('.')) out.push(path.join(a, b));
  }
  return out;
}

// Turns a session folder name back into a project path relative to root, or null.
// Dashes are ambiguous (site-kit vs site/kit), so it walks the real folders to decide.
export function resolveFolder(name, root = projectsDir()) {
  const prefix = `${encode(root)}-`;
  if (!name.startsWith(prefix)) return null;
  const rest = name.slice(prefix.length);
  const search = (dir, left) => {
    for (const sub of subdirs(dir)) {
      const enc = encode(sub);
      if (left === enc) return path.join(dir, sub);
      if (left.startsWith(`${enc}-`)) {
        const hit = search(path.join(dir, sub), left.slice(enc.length + 1));
        if (hit) return hit;
      }
    }
    return null;
  };
  const hit = search(root, rest);
  if (hit) return path.relative(root, hit);
  // The project has moved since: look for exactly one folder nearby that ends the same way.
  const moved = nearbyDirs(root).filter((rel) => encode(rel) === rest || encode(rel).endsWith(`-${rest}`));
  return moved.length === 1 ? moved[0] : null;
}

// Git repos in the projects folder, up to two levels down.
function findRepos(root) {
  return nearbyDirs(root).filter((rel) => fs.existsSync(path.join(root, rel, '.git')));
}

function gitHistory(dir) {
  const run = (args) => execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, maxBuffer: 64 * 1024 * 1024,
  });
  try {
    // Only the repo's own history: a plain folder inside another repo has none.
    if (path.resolve(run(['rev-parse', '--show-toplevel']).trim()) !== fs.realpathSync(dir)) return null;
    const lines = run(['log', '--format=%ct %p']).trim().split('\n').filter(Boolean);
    if (!lines.length) return null;
    const times = lines.map((l) => Number(l.split(' ')[0]) * 1000);
    // releases: tags that look like versions, oldest first
    const tags = run(['for-each-ref', '--sort=creatordate', '--format=%(refname:short)%09%(creatordate:unix)', 'refs/tags'])
      .trim().split('\n').filter(Boolean).map((l) => {
        const [name, at] = l.split('\t');
        const m = name.match(/^v?(\d+)\.(\d+)\.(\d+)/);
        return m && { name, at: Number(at) * 1000, v: m.slice(1).map(Number) };
      }).filter(Boolean);
    return {
      commits: lines.length,
      merges: lines.filter((l) => l.split(' ').length > 2).length,
      first: Math.min(...times),
      last: Math.max(...times),
      tags,
    };
  } catch {
    return null; // not a repo, or no commits yet
  }
}

// Each session in a session folder, with when it began and when it last changed.
function sessionFiles(folder) {
  try {
    return fs.readdirSync(folder).filter((f) => f.endsWith('.jsonl')).map((f) => {
      const file = path.join(folder, f);
      const s = fs.statSync(file);
      return { file, first: s.birthtimeMs || s.mtimeMs, last: s.mtimeMs };
    });
  } catch {
    return [];
  }
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Paths below the projects folder, however a log spells them: in full, or from ~.
function pathsUnder(root) {
  const spellings = [escape(root)];
  const home = os.homedir();
  if (root.startsWith(home + path.sep)) spellings.push(escape(`~${root.slice(home.length)}`));
  return new RegExp(`(?:${spellings.join('|')})((?:/[A-Za-z0-9._-]+)+)`, 'g');
}

// A session started above your projects (in ~/code, an organising folder like tooling/, or your home folder)
// belongs to the project it worked on: the one whose files it mentions most. If that's a project that's gone,
// it belongs to none. Folders that only hold projects don't count, and a project that has moved is known by its name.
export function guessProject(text, projects, root = projectsDir()) {
  const re = pathsUnder(root);
  const mentions = new Map();
  for (const m of text.matchAll(re)) mentions.set(m[1], (mentions.get(m[1]) || 0) + 1);

  const holdsProjects = (rel) => projects.some((p) => p.startsWith(rel + path.sep));
  const tally = new Map(); // project (or, for one that's gone, its folder) → mentions
  for (const [mention, n] of mentions) {
    const rel = mention.slice(1).replace(/\.+$/, '').split('/').join(path.sep); // no full stop from a sentence
    if (holdsProjects(rel)) continue; // a folder of projects, not work in one
    let owner = projects.find((p) => rel === p || rel.startsWith(p + path.sep));
    if (!owner) {
      const parts = rel.split(path.sep);
      const named = projects.filter((p) => path.basename(p) === parts[0]);
      if (named.length === 1 && !fs.existsSync(path.join(root, parts[0]))) owner = named[0]; // moved since
      else { // somewhere that isn't a project now: its own folder, below any folder of projects
        let i = 1;
        while (i < parts.length && holdsProjects(parts.slice(0, i).join(path.sep))) i++;
        owner = `?${parts.slice(0, i).join(path.sep)}`;
      }
    }
    tally.set(owner, (tally.get(owner) || 0) + n);
  }
  const [best] = [...tally].sort((a, b) => b[1] - a[1])[0] || [];
  return best && !best.startsWith('?') ? best : null;
}

// Every project with something to show, keyed by its path relative to the projects folder.
export function scan({ root = projectsDir(), sessions = sessionsDir() } = {}) {
  const found = new Map();
  const entry = (rel) => {
    if (!found.has(rel)) found.set(rel, { path: rel, name: path.basename(rel), sessions: 0, commits: 0, merges: 0, first: null, last: null, tags: [] });
    return found.get(rel);
  };
  const widen = (p, first, last) => {
    p.first = p.first == null ? first : Math.min(p.first, first);
    p.last = p.last == null ? last : Math.max(p.last, last);
  };

  const above = []; // sessions started above any one project, to place by what they worked on
  for (const folder of subdirs(sessions)) {
    const files = sessionFiles(path.join(sessions, folder));
    const rel = resolveFolder(folder, root);
    if (!rel) {
      // the projects folder itself, or a folder it's inside (like your home folder); anywhere else is ignored
      const enc = encode(root);
      if (folder === enc || enc.startsWith(`${folder}-`)) above.push(...files);
      continue;
    }
    if (!files.length) continue;
    const p = entry(rel);
    p.files = files;
  }
  for (const rel of findRepos(root)) entry(rel);

  // A folder that holds other projects (like sites/ or tooling/) is there to organise them,
  // not a project itself, so it gets no tree. Its name still becomes the path its projects share,
  // and its sessions go to the projects they worked on.
  for (const rel of [...found.keys()]) {
    if (![...found.keys()].some((other) => other.startsWith(`${rel}${path.sep}`))) continue;
    above.push(...(found.get(rel).files || []));
    found.delete(rel);
  }
  for (const s of above) {
    let text;
    try { text = fs.readFileSync(s.file, 'utf8'); } catch { continue; }
    const rel = guessProject(text, [...found.keys()], root);
    if (!rel) continue; // about nothing here any more, or too many things at once
    const p = found.get(rel);
    p.files = [...(p.files || []), s];
  }
  for (const p of found.values()) {
    for (const s of p.files || []) widen(p, s.first, s.last);
    p.sessions = (p.files || []).length;
    p.logs = (p.files || []).sort((a, b) => a.first - b.first); // each session's log, oldest first
    delete p.files;
  }

  for (const p of found.values()) {
    const git = gitHistory(path.join(root, p.path));
    if (!git) continue;
    p.commits = git.commits;
    p.merges = git.merges;
    p.tags = git.tags;
    widen(p, git.first, git.last);
  }
  for (const p of found.values()) Object.assign(p, aboutProject(root, p.path));
  return [...found.values()];
}

// What a project says about itself: the first plain line of its README, and whether it installs a command.
function aboutProject(root, rel) {
  const dir = path.join(root, rel);
  let pkg = {};
  try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch {}
  let about = pkg.description || '';
  try {
    const line = fs.readFileSync(path.join(dir, 'README.md'), 'utf8').split('\n').map((l) => l.trim())
      .find((l) => l && !/^(#|```|<|!\[|\[!|\*\*\[|=|-{3})/.test(l));
    if (line) about = line.replace(/\*\*|`|\[([^\]]*)\]\([^)]*\)/g, '$1');
  } catch {}
  return { about, tool: /^tooling[\\/]/.test(rel) || Boolean(pkg.bin) };
}

// What Claude did in a session, read from its log: which tools it reached for, and which folders below the
// projects folder it touched (one and two folders deep, so tooling/launcher counts as tooling and as tooling/launcher).
// Logs that haven't changed since come from the cache.
export function sessionNotes(file, cache = {}, root = projectsDir()) {
  let st;
  try { st = fs.statSync(file); } catch { return { counts: {}, mentions: {} }; }
  const hit = cache[file];
  if (hit && hit.mtime === st.mtimeMs && hit.root === root) return hit;
  const counts = {}, mentions = {};
  try {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/"type":"tool_use","id":"[^"]*","name":"([^"]+)"/g)) counts[m[1]] = (counts[m[1]] || 0) + 1;
    for (const m of text.matchAll(pathsUnder(root))) {
      const parts = m[1].slice(1).replace(/\.+$/, '').split('/'); // no full stop from a sentence
      for (const key of new Set([parts[0], parts.slice(0, 2).join('/')])) if (key) mentions[key] = (mentions[key] || 0) + 1;
    }
  } catch {}
  return (cache[file] = { mtime: st.mtimeMs, root, counts, mentions });
}
export const toolUse = (file, cache) => sessionNotes(file, cache).counts;

// Which session is going on right now, if any, and how many have happened today.
export function liveSessions({ root = projectsDir(), sessions = sessionsDir(), now = Date.now() } = {}) {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  let today = 0, newest = null;
  for (const folder of subdirs(sessions)) {
    for (const { file, last } of sessionFiles(path.join(sessions, folder))) {
      if (last >= midnight) today++;
      if (!newest || last > newest.last) newest = { last, folder, file };
    }
  }
  if (!newest || now - newest.last > 15 * 60e3) return { today, current: null };
  return { today, current: resolveFolder(newest.folder, root) ?? 'home', file: newest.file };
}
