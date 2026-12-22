// Paths group related projects into districts. By default, a project inside an organising folder walks that folder's path
// (sites/gallery and sites/recipes live in the "sites" district), and a project at the top stands in the open, around the square. Your own paths go in
// ~/.config/homestead/paths.json, like { "Life": ["garden", "notebook"] }, and win over folders.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { byGrowth } from './world.js';

export const configFile = () => process.env.HOMESTEAD_CONFIG || path.join(os.homedir(), '.config', 'homestead', 'paths.json');

export function loadPaths(file = configFile()) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return {}; // no paths of your own yet
  }
  let paths;
  try {
    paths = JSON.parse(text);
  } catch {
    throw new Error(`Your paths file isn't valid JSON: ${file}`);
  }
  if (!paths || typeof paths !== 'object' || Array.isArray(paths)
    || !Object.values(paths).every((v) => Array.isArray(v) && v.every((s) => typeof s === 'string'))) {
    throw new Error(`Your paths file should look like { "Path name": ["project", "project"] }: ${file}`);
  }
  return paths;
}

// [{ name, projects }]: projects in the open first (name null), then each district, biggest first.
export function groupProjects(projects, custom = {}) {
  const groups = new Map();
  for (const d of projects) {
    const named = Object.keys(custom).find((name) => custom[name].includes(d.name) || custom[name].includes(d.path));
    const parts = d.path.split(/[\\/]/);
    const name = named ?? (parts.length > 1 ? parts[0] : null);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(d);
  }
  const open = groups.get(null) ?? [];
  groups.delete(null);
  const paths = [...groups].map(([name, members]) => ({ name, projects: members.sort(byGrowth) }));
  open.sort(byGrowth);
  paths.sort((a, b) => byGrowth(a.projects[0], b.projects[0]));
  return [...(open.length ? [{ name: null, projects: open }] : []), ...paths];
}
