import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { MemoryProjectBackend, partOf, ProjectStore, setPart, type ModelSetup } from '../src/experimental/index';
import { writeProjectManifest } from '../src/experimental/projectManifest';

const dir = mkdtempSync(join(tmpdir(), 'fresnel-model-')), root = resolve(import.meta.dirname, '..');
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const run = (...args: string[]): Promise<{ code: number; out: string }> =>
  new Promise((done) => {
    execFile(process.execPath, [createRequire(import.meta.url).resolve('vite-node/vite-node.mjs'), join(root, 'scripts/import-model.ts'), '--', ...args], { cwd: root }, (e, out, err) => done({ code: e ? Number(e.code) : 0, out: out + err }));
  });

describe('npm run model', () => {
  it('imports, builds, imports again and refuses what is wrong, on a real folder', async () => {
    const project = await new ProjectStore(new MemoryProjectBackend()).create('Harbour'), glb = join(root, 'examples/public/studio-samples/trail-windmill.glb'), setup = join(dir, 'Assets/Models/trail-windmill.model.json');
    writeFileSync(join(dir, 'project.fresnel'), writeProjectManifest(project.contents().manifest));
    expect(await run('import', dir, glb)).toMatchObject({ code: 0, out: expect.stringContaining('Imported trail-windmill.') });
    let s = JSON.parse(readFileSync(setup, 'utf8')) as ModelSetup;
    const part = Object.values(s.parts).find((p) => p.own)!;
    s = setPart(s, partOf(s, part.path), { data: { spins: true } });
    writeFileSync(setup, JSON.stringify(s));
    const first = await run('build', dir), built = readFileSync(join(dir, '.fresnel/models/trail-windmill.glb'));
    expect(first.code).toBe(0);
    expect(built.includes('"spins":true')).toBe(true);
    expect((await run('build', dir)).out).toContain('Made nothing');
    expect((await run('import', dir, glb)).out).toContain('has not changed');
    expect((await run('list', dir)).out).toContain('1 set by hand');
    const files = readdirSync(join(dir, 'Assets/Models')).sort(), broken = join(dir, 'trail-windmill.glb');
    writeFileSync(broken, readFileSync(glb).subarray(0, 500));
    expect(await run('import', dir, broken)).toMatchObject({ code: 1 });
    expect(readdirSync(join(dir, 'Assets/Models')).sort()).toEqual(files);
    expect(await run('import', join(dir, 'nowhere'), glb)).toMatchObject({ code: 1, out: expect.stringContaining('There is no folder') });
    expect(await run('paint', dir)).toMatchObject({ code: 2 });
  }, 120_000);
});
