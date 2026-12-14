import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { BACKDROP_KIT_FILES } from '../examples/curbside-city/backdrop';

/**
 * v6.6.2: every file shipped under `examples/public/assets/` has an entry in `ASSETS_CREDITS.md` (a backticked path
 * or glob, relative to that folder): a third-party pack with its licence, or the script that generates it.
 */
const ROOT = resolve(__dirname, '..');
const ASSETS = join(ROOT, 'examples/public/assets');

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? filesUnder(p) : [relative(ASSETS, p).split('\\').join('/')];
  });
}

/** A glob (`*` within a path segment) as a whole-path regex. */
const globRe = (g: string) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);

describe('asset credits', () => {
  const manifest = readFileSync(join(ROOT, 'ASSETS_CREDITS.md'), 'utf8');
  const entries = [...manifest.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((e) => /^[\w-]+\//.test(e));

  it('lists every file under examples/public/assets', () => {
    const missing = filesUnder(ASSETS).filter((f) => !entries.some((e) => globRe(e).test(f)));
    expect(missing).toEqual([]);
  });

  it('ships exactly the Nature Kit models the backdrop uses, each named, with the pack licence', () => {
    const kit = filesUnder(join(ASSETS, 'curbside/backdrop/kenney-nature')).map((f) => f.split('/').pop()!).sort();
    expect(kit).toEqual([...BACKDROP_KIT_FILES.map((f) => `${f}.glb`), 'License.txt'].sort());
    for (const f of BACKDROP_KIT_FILES) expect(entries).toContain(`curbside/backdrop/kenney-nature/${f}.glb`);
    expect(manifest).toMatch(/CC0/);
    expect(manifest).toMatch(/kenney\.nl/);
    expect(manifest).toMatch(/opengameart\.org\/content\/nature-kit/);
  });

  it('a file without an entry is caught', () => {
    expect(entries.some((e) => globRe(e).test('curbside/backdrop/kenney-nature/mushroom_red.glb'))).toBe(false);
    expect(entries.some((e) => globRe(e).test('new-demo/thing.glb'))).toBe(false);
  });
});
