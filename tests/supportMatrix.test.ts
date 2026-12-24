import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FILE = 'docs/roadmap/support.md';
const doc = readFileSync(FILE, 'utf8');
const { scripts, exports } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string>; exports: Record<string, unknown> };
const ci = readFileSync('.github/workflows/pages.yml', 'utf8');

describe('support matrix', () => {
  it('names only checks and files that exist', () => {
    for (const [, name] of doc.matchAll(/`npm run ([\w:-]+)/g)) expect(scripts, name).toHaveProperty([name]);
    for (const [, path] of doc.matchAll(/`(scripts\/[\w./-]+)`/g)) expect(existsSync(path), path).toBe(true);
    for (const [, link] of doc.matchAll(/\]\((?!http|#)([^)#]+)/g)) expect(existsSync(join(dirname(FILE), link)), link).toBe(true);
  });

  it('says "Checked" only of what CI runs, and "By hand" only of what it doesn’t', () => {
    const inCi = (name: string): boolean => new RegExp(`npm run ${name}(?![\\w:-])`).test(ci);
    let rows = 0;
    for (const line of doc.split('\n')) {
      const cell = line.startsWith('|') && line.split('|').find((c) => /^ (Checked|By hand): /.test(c));
      if (!cell) continue;
      rows++;
      for (const [, name] of cell.matchAll(/`npm run ([\w:-]+)/g)) expect(inCi(name), `${cell.trim()}`).toBe(cell.startsWith(' Checked'));
      for (const [, path] of cell.matchAll(/`(scripts\/[\w./-]+)`/g)) expect(ci).toContain(path);
    }
    expect(rows).toBeGreaterThan(10);
  });

  it('publishes only after every CI job has passed', () => {
    const jobs = [...ci.slice(ci.indexOf('\njobs:')).matchAll(/^  ([\w-]+):$/gm)].map((m) => m[1]);
    const needs = ci.match(/^  deploy:[^]*?\n    needs: \[([^\]]+)\]/m)![1].split(', ');
    expect(jobs.length).toBeGreaterThan(5);
    expect([...needs, 'deploy'].sort()).toEqual(jobs.sort());
  });

  it('has every entry point of the package', () => {
    for (const entry of Object.keys(exports)) {
      if (entry !== '.' && entry !== './package.json') expect(doc).toContain(entry.slice(1));
    }
  });
});
