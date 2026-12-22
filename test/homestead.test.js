import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { encode, guessProject, resolveFolder, scan } from '../src/projects.js';
import { STAGES, T, buildWorld, describe, phaseOf, route, seasonOf, stageOf, walkable } from '../src/world.js';
import { groupProjects, loadPaths } from '../src/paths.js';
import { TRAITS, VISIT, activity, neighbours, settle, step, visiting, you } from '../src/settlers.js';
import { changes, history, loadState, morningReport, saveState, snapshot } from '../src/chronicle.js';
import { Screen, drawMap, toLines } from '../src/render.js';

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'homestead-')));
const mkdir = (...parts) => fs.mkdirSync(path.join(...parts), { recursive: true });

test('session folders resolve to project paths, dashes and all', () => {
  const root = tmp();
  mkdir(root, 'tooling', 'site-kit');
  mkdir(root, 'my.app');
  mkdir(root, 'sites', 'gallery');
  assert.equal(resolveFolder(`${encode(root)}-tooling-site-kit`, root), path.join('tooling', 'site-kit'));
  assert.equal(resolveFolder(`${encode(root)}-my-app`, root), 'my.app');
  assert.equal(resolveFolder(`${encode(root)}-sites-gallery`, root), path.join('sites', 'gallery'));
  // moved since the session: found by how its name ends
  assert.equal(resolveFolder(`${encode(root)}-site-kit`, root), path.join('tooling', 'site-kit'));
  assert.equal(resolveFolder(`${encode(root)}-gallery`, root), path.join('sites', 'gallery'));
  // the projects folder itself, somewhere else entirely, and folders that are gone
  assert.equal(resolveFolder(encode(root), root), null);
  assert.equal(resolveFolder('-Users-someone', root), null);
  assert.equal(resolveFolder(`${encode(root)}-nowhere`, root), null);
});

test('scan counts sessions and commits, and leaves out folders that only organise projects', () => {
  const root = tmp();
  const sessions = tmp();
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { stdio: 'ignore' });
  const session = (rel, file) => {
    const folder = path.join(sessions, `${encode(root)}-${encode(rel)}`);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, file), '{}');
  };
  mkdir(root, 'app');
  git(path.join(root, 'app'), 'init', '-q');
  git(path.join(root, 'app'), 'commit', '-q', '--allow-empty', '-m', 'one');
  git(path.join(root, 'app'), 'commit', '-q', '--allow-empty', '-m', 'two');
  session('app', 'a.jsonl');
  session('app', 'b.jsonl');
  // sites/ is a repo with sessions of its own, but it holds projects, so it is only an organising folder
  mkdir(root, 'sites', 'site');
  git(path.join(root, 'sites'), 'init', '-q');
  git(path.join(root, 'sites'), 'commit', '-q', '--allow-empty', '-m', 'one');
  session('sites', 'c.jsonl');
  session(path.join('sites', 'site'), 'd.jsonl');

  const found = Object.fromEntries(scan({ root, sessions }).map((p) => [p.path, p]));
  assert.deepEqual(Object.keys(found).sort(), ['app', path.join('sites', 'site')]);
  assert.equal(found.app.sessions, 2);
  assert.equal(found.app.commits, 2);
  const site = found[path.join('sites', 'site')];
  assert.equal(site.sessions, 1);
  assert.equal(site.commits, 0, 'a plain folder does not take its parent repo\'s commits');
});

test('a session started above your projects goes to the one it worked on most', () => {
  const root = tmp();
  const projects = [path.join('tooling', 'launcher'), path.join('tooling', 'site-kit'), path.join('sites', 'blog'), 'notes'];
  const says = (...lines) => lines.join('\n');
  // folders of projects are ignored, and a path ending a sentence still counts
  assert.equal(guessProject(says(
    `cd ${root}/tooling && ls ${root}/tooling ${root}/sites`,
    `${root}/tooling/launcher/launcher`, `${root}/tooling/launcher/README.md`, `edit ${root}/tooling/launcher.`,
    `${root}/sites/blog/index.html`, `${root}/sites/blog/style.css`,
  ), projects, root), path.join('tooling', 'launcher'));
  // the most mentioned wins, even without a majority
  assert.equal(guessProject(says(
    ...Array(4).fill(`${root}/tooling/site-kit/sites`), ...Array(3).fill(`${root}/sites/blog/a`), ...Array(2).fill(`${root}/notes/x`),
  ), projects, root), path.join('tooling', 'site-kit'));
  // a project that's gone takes the session with it, even one inside a folder of projects
  assert.equal(guessProject(says(...Array(5).fill(`${root}/old-thing/src/a.js`), `${root}/notes/x`), projects, root), null);
  assert.equal(guessProject(says(...Array(5).fill(`${root}/sites/gone/a`), `${root}/notes/x`), projects, root), null);
  // a project that's moved is still known by its name
  assert.equal(guessProject(`${root}/blog/index.html`, projects, root), path.join('sites', 'blog'));
  assert.equal(guessProject('nothing about code here', projects, root), null);
});

test('scan gives sessions from the projects folder and organising folders to the projects they worked on', () => {
  const root = tmp();
  const sessions = tmp();
  const session = (folder, file, text) => {
    fs.mkdirSync(path.join(sessions, folder), { recursive: true });
    fs.writeFileSync(path.join(sessions, folder, file), text);
  };
  mkdir(root, 'tooling', 'launcher', '.git');
  mkdir(root, 'tooling', 'sites', '.git');
  mkdir(root, 'app', '.git');
  session(`${encode(root)}-tooling`, 'a.jsonl', `${root}/tooling/launcher/launcher\n${root}/tooling/launcher/README.md`);
  session(`${encode(root)}-tooling`, 'b.jsonl', `${root}/tooling/sites/x`);
  session(encode(root), 'c.jsonl', `${root}/app/main.js`);
  session(encode(root), 'd.jsonl', `${root}/long-gone/main.js`);
  session('-somewhere-else', 'e.jsonl', `${root}/app/main.js`);

  const found = Object.fromEntries(scan({ root, sessions }).map((p) => [p.path, p.sessions]));
  assert.deepEqual(found, { app: 1, [path.join('tooling', 'launcher')]: 1, [path.join('tooling', 'sites')]: 1 });
});

test('stages grow with the score', () => {
  assert.equal(stageOf(0), 0);
  assert.equal(stageOf(2), 0);
  assert.equal(stageOf(3), 1);
  assert.equal(stageOf(179), 4);
  assert.equal(stageOf(180), 5);
  assert.equal(stageOf(10_000), STAGES.length - 1);
  for (let i = 1; i < STAGES.length; i++) assert.ok(STAGES[i].w >= STAGES[i - 1].w, 'buildings only get bigger');
});

const NOW = new Date(2026, 11, 22, 12).getTime();
const proj = (name, extra = {}) => describe({
  name, path: name, sessions: 3, commits: 10, merges: 0, first: NOW - 30 * 864e5, last: NOW, tags: [], logs: [], ...extra,
}, NOW);

test('a project knows when it has gone quiet, released, or is a tool', () => {
  assert.equal(proj('a', { last: NOW - 30 * 864e5 }).dormant, true);
  assert.equal(proj('a').dormant, false);
  const tags = [{ name: 'v0.9.0', at: NOW, v: [0, 9, 0] }, { name: 'v1.0.0', at: NOW, v: [1, 0, 0] }];
  assert.deepEqual(proj('a', { tags }).releases.map((t) => t.name), ['v1.0.0']);
  assert.equal(describe({ name: 'launcher', path: 'tooling/launcher', sessions: 0, commits: 0, merges: 0 }).tool, true);
});

test('seasons follow the calendar, and flip in the south', () => {
  assert.equal(seasonOf(new Date(2026, 11, 21), false), 'winter');
  assert.equal(seasonOf(new Date(2027, 1, 28), false), 'winter');
  assert.equal(seasonOf(new Date(2027, 2, 1), false), 'spring');
  assert.equal(seasonOf(new Date(2027, 6, 1), false), 'summer');
  assert.equal(seasonOf(new Date(2027, 9, 1), false), 'autumn');
  assert.equal(seasonOf(new Date(2026, 11, 21), true), 'summer');
});

test('the time of day follows the light of the season', () => {
  assert.equal(phaseOf(new Date(2026, 11, 22, 3), 'winter'), 'night');
  assert.equal(phaseOf(new Date(2026, 11, 22, 12), 'winter'), 'day');
  assert.equal(phaseOf(new Date(2026, 11, 22, 17), 'winter'), 'dusk');
  assert.equal(phaseOf(new Date(2027, 6, 1, 21), 'summer'), 'dusk');
});

const sample = () => [
  proj('big', { commits: 300, sessions: 12, merges: 5, tags: [{ name: 'v1.0.0', at: NOW, v: [1, 0, 0] }] }),
  proj('small', { commits: 1, sessions: 0 }),
  proj('quiet', { last: NOW - 60 * 864e5 }),
  proj('site', { path: 'sites/site' }),
  proj('blog', { path: 'sites/blog', sessions: 7 }),
  proj('cli', { path: 'tooling/cli', tool: true }),
];

test('the town is the same every time, and every door has a road to the square', () => {
  const groups = groupProjects(sample());
  const a = buildWorld(groups), b = buildWorld(groups);
  assert.deepEqual(a.tiles, b.tiles, 'same projects, same town');
  assert.equal(a.buildings.length, 7, 'home and six projects');
  const sq = a.square;
  for (const bd of a.buildings) {
    const out = [bd.door[0], bd.door[1] + 1];
    const path = route(a, out, [sq.x + 1, sq.y + 1], (t) => (walkable(t) ? 1 : Infinity));
    assert.ok(path, `${bd.name} can reach the square`);
  }
  for (const x of a.buildings) for (const y of a.buildings) {
    if (x === y) continue;
    const apart = x.x + x.w <= y.x || y.x + y.w <= x.x || x.y + x.h <= y.y || y.y + y.h <= x.y;
    assert.ok(apart, `${x.name} and ${y.name} don't overlap`);
  }
  // a release flies a banner and puts up a statue; merged pull requests plant a garden; tools hang a sign
  assert.ok(a.tiles.some((t) => t.role === 'flag'));
  assert.ok(a.tiles.some((t) => t.role === 'statue'));
  assert.ok(a.tiles.some((t) => t.t === T.crop));
  assert.ok(a.tiles.some((t) => t.role === 'sign'));
  // districts keep together
  assert.equal(a.buildings.find((x) => x.name === 'site').district, 'sites');
  assert.equal(a.buildings.find((x) => x.name === 'big').district, null);
});

test('settlers come from sessions, and their trait from what Claude did most', () => {
  const dir = tmp();
  const log = (name, tools) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, tools.map((t, i) => `{"type":"tool_use","id":"t${i}","name":"${t}","input":{}}`).join('\n'));
    return { file, first: NOW, last: NOW };
  };
  const logs = [log('a.jsonl', ['Bash', 'Bash', 'Bash', 'Read']), log('b.jsonl', ['Bash', 'Edit']), log('c.jsonl', ['Bash'])];
  const world = buildWorld(groupProjects([proj('app', { sessions: 7, logs }), proj('none', { sessions: 0 })]));
  const cache = {};
  const folk = settle(world, cache);
  assert.equal(folk.length, 3, 'one for every three sessions');
  assert.equal(folk[0].trait, 'tinkerer');
  assert.match(folk[0].bio, /71% of the work in app was shell commands/);
  assert.equal(new Set(folk.map((s) => s.name)).size, 3, 'everyone has their own name');
  assert.ok(Object.keys(cache).length === 3, 'tool counts are cached');
  assert.deepEqual(settle(world, cache).map((s) => s.name), folk.map((s) => s.name), 'and keep them');
});

test('settlers keep hours, and settlers of a quiet project are away', () => {
  const world = buildWorld(groupProjects([proj('app', { sessions: 3 }), proj('old', { sessions: 3, last: NOW - 60 * 864e5 })]));
  const [app, old] = settle(world);
  assert.equal(activity(app, { hour: 10 }), 'work');
  assert.equal(activity(app, { hour: 19 }), 'social');
  assert.equal(activity(app, { hour: 3 }), 'sleep');
  assert.equal(activity(app, { hour: 3, current: 'app' }), 'work', 'up late with you');
  assert.equal(activity(old, { hour: 10 }), 'away');
  const me = you(world);
  assert.equal(activity(me, { hour: 3, current: 'app' }), 'work');
  assert.equal(activity(me, { hour: 3 }), 'sleep');
  // and they walk: by day a settler ends up inside their building
  const people = [app, me];
  for (let tick = 0; tick < 400; tick++) step(world, people, { hour: 10, current: 'app' }, tick);
  const inside = (s, b) => b.interior.some(([x, y]) => x === s.x && y === s.y) || s.path.length;
  assert.ok(inside(app, app.b));
  assert.ok(inside(me, app.b), 'you go to whatever you are working on');
});

test('settlers visit the projects their work reached into, and never a quiet one', () => {
  const root = tmp();
  const file = path.join(root, 'app.jsonl');
  fs.writeFileSync(file, [
    ...Array(12).fill(`{"text":"read ${root}/notes/todo.md"}`),
    `{"text":"and ${root}/old/thing.js, ${root}/sites/blog/index.html."}`,
  ].join('\n'));
  const logs = [{ file, first: NOW, last: NOW }];
  const world = buildWorld(groupProjects([
    proj('app', { sessions: 3, logs }), proj('notes'), proj('old', { last: NOW - 60 * 864e5 }),
    proj('blog', { path: 'sites/blog' }), proj('lone', { path: 'far/lone' }),
  ]));
  const cache = {};
  const [s] = settle(world, cache, root);
  assert.deepEqual(neighbours(s.b, world, cache, root).map((f) => [f.b.name, f.n]), [['notes', 12], ['blog', 1], ['old', 1]],
    'where its sessions went, most first, then the rest of its district');
  const seen = new Map();
  for (let slot = 0; slot < 600; slot++) {
    const b = visiting(s, { hour: 11, now: slot * VISIT + 1 });
    if (b) seen.set(b.name, (seen.get(b.name) || 0) + 1);
  }
  assert.ok(seen.get('notes') > seen.get('blog'), 'mostly where the work led');
  assert.ok(!seen.has('old'), 'a quiet project gets no visitors');
  assert.ok(!seen.has('lone'), 'and nobody turns up unconnected');
  const slot = [...Array(600).keys()].find((k) => visiting(s, { hour: 11, now: k * VISIT + 1 }));
  const at = { hour: 11, now: slot * VISIT + 1 };
  assert.equal(activity(s, at), 'visit');
  assert.equal(visiting(s, { ...at, hour: 20 }), null, 'only in working hours');
  assert.equal(visiting(s, { ...at, current: 'app' }), null, 'not while you are working with them');
  for (let tick = 0; tick < 600; tick++) step(world, [s], at, tick);
  assert.ok(s.visiting.interior.some(([x, y]) => x === s.x && y === s.y) || s.path.length, 'and they walk over');
});

test('the chronicle notices growth, releases, newcomers, and quiet', () => {
  const world = buildWorld(groupProjects([proj('app', { sessions: 3 })]));
  const folk = settle(world);
  const after = snapshot(world, folk);
  const before = { app: { ...after.app, stage: after.app.stage - 1, tags: [], settlers: [], merges: 0, dormant: true } };
  after.app.tags = ['v1.0.0', 'v1.1.0'];
  after.app.merges = 2;
  const text = changes(before, after, folk, NOW).map((e) => e.text).join('\n');
  assert.match(text, /became a/);
  assert.match(text, /reached v1\.0\.0\. A statue went up/);
  assert.match(text, /raised a banner for v1\.1\.0/);
  assert.match(text, /garden grew: 2 more pull requests merged/);
  assert.match(text, new RegExp(`${folk[0].name} the ${TRAITS[folk[0].trait].name} moved into app`));
  assert.match(text, /Lamps are lit in app again/);
  assert.match(changes({}, after, folk, NOW)[0].text, /app/, 'a new project is news too');
  assert.deepEqual(changes(after, after, folk, NOW), [], 'nothing changed, nothing to say');
});

test('the morning report welcomes you, and says what happened while you were away', () => {
  const world = buildWorld(groupProjects([proj('app', { sessions: 3 })]));
  const folk = settle(world);
  const now = snapshot(world, folk);
  assert.match(morningReport(null, [], {}, now, folk, NOW).join('\n'), /Welcome to Homestead/);
  const quiet = morningReport({ lastVisit: NOW - 3 * 36e5 }, [], now, now, folk, NOW).join('\n');
  assert.match(quiet, /last here 3 hours ago/);
  assert.match(quiet, /All quiet/);
  const busy = morningReport({ lastVisit: NOW - 864e5 }, [{ text: 'Something grew.' }], { app: { ...now.app, commits: 4 } }, now, folk, NOW).join('\n');
  assert.match(busy, /6 commits since, in app/);
  assert.match(busy, /Something grew/);
  assert.ok(history(world).some((e) => /app was founded/.test(e.text)));
});

test('the town remembers between visits, and shrugs off a broken memory', () => {
  const file = path.join(tmp(), 'deep', 'world.json');
  assert.equal(loadState(file), null);
  saveState({ lastVisit: 1, chronicle: [{ at: 1, text: 'x' }] }, file);
  assert.equal(loadState(file).lastVisit, 1);
  fs.writeFileSync(file, '{ broken');
  assert.equal(loadState(file), null);
});

test('every frame is exactly the size of the view, one character to a cell', () => {
  const world = buildWorld(groupProjects(sample()));
  const people = [...settle(world), you(world)];
  for (const season of ['winter', 'summer']) {
    for (const phase of ['day', 'night']) {
      const game = {
        world, people, settlers: people.slice(0, -1), cam: { x: -3, y: 2 }, labels: true, sparks: [{ x: 50, y: 20, vx: 0, vy: 0, age: 1 }],
        weather: [{ x: 3, y: 3, s: 1 }], selected: null, hover: null,
        ctx: { world, season, phase, dark: phase !== 'day', hour: 12, now: NOW, t: 5, weather: 'snow', current: 'big' },
      };
      step(world, people, game.ctx, 0);
      const cells = drawMap(game, 90, 30);
      assert.equal(cells.length, 90 * 30);
      for (const c of cells) {
        assert.equal([...c.ch].length, 1);
        assert.equal(c.fg.length, 3);
        assert.equal(c.bg.length, 3);
      }
      const lines = toLines(cells, 90, 30, false);
      assert.equal(lines.length, 30);
      for (const l of lines) assert.ok([...l].length <= 90);
    }
  }
});

test('the screen moves the cursor itself at the end of every row', () => {
  let written = '';
  const screen = new Screen({ write: (s) => { written += s; } });
  const cell = { ch: 'x', fg: [1, 2, 3], bg: [4, 5, 6] };
  screen.draw(Array(6).fill(cell), 3, 2);
  assert.match(written, /\x1b\[1;1H/);
  assert.match(written, /\x1b\[2;1H/, 'a new row never trusts the terminal to wrap');
  written = '';
  screen.draw(Array(6).fill(cell), 3, 2);
  assert.doesNotMatch(written, /x/, 'nothing changed, nothing drawn');
});

const t = (name, rel, score) => ({ name, path: rel, score, stage: 2, sessions: 0, commits: 0 });

test('projects in an organising folder share its district, and top-level ones live around the square', () => {
  const groups = groupProjects([t('garden', 'garden', 9), t('gallery', 'sites/gallery', 5), t('sites', 'sites', 7), t('x', 'solo/x', 1)]);
  assert.deepEqual(groups.map((g) => [g.name, g.projects.map((d) => d.name)]), [
    [null, ['garden', 'sites']],
    ['sites', ['gallery']],
    ['solo', ['x']],
  ]);
});

test('your own districts win over folders, even with one project', () => {
  const groups = groupProjects([t('garden', 'garden', 9), t('gallery', 'sites/gallery', 5), t('sites', 'sites', 7)],
    { Life: ['garden'], Showcase: ['sites/gallery'] });
  assert.deepEqual(groups.map((g) => [g.name, g.projects.map((d) => d.name)]), [
    [null, ['sites']],
    ['Life', ['garden']],
    ['Showcase', ['gallery']],
  ]);
});

test('a paths file is checked before it is used', () => {
  const dir = tmp();
  const file = path.join(dir, 'paths.json');
  assert.deepEqual(loadPaths(path.join(dir, 'missing.json')), {});
  fs.writeFileSync(file, '{ "Life": ["garden"] }');
  assert.deepEqual(loadPaths(file), { Life: ['garden'] });
  fs.writeFileSync(file, '{ "Life": "garden" }');
  assert.throws(() => loadPaths(file), /should look like/);
  fs.writeFileSync(file, '{ nope');
  assert.throws(() => loadPaths(file), /isn't valid JSON/);
});
