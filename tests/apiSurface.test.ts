import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { brokenPromises, compareVersions, entryPoints, readApi, readChanges, readSurface, serializeApi, type Api, type ApiChange } from '../scripts/api/surface.mjs';
import { EXPERIMENTAL_FILES } from '../scripts/api/standing.mjs';
import { readCommittedSymbolMap } from '../scripts/codemod-7.0/build-map.mjs';
import { deprecate } from '../src/index';

const root = resolve(__dirname, '..');
const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { name: string; version: string; exports: Record<string, unknown> };
const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8');
const { api, deprecated } = readSurface(root);

describe('what the package exports', () => {
  it('keeps every supported name, or says in advance that it goes', () => {
    expect(brokenPromises({ committed: readApi(), fresh: api, deprecated, changes: readChanges(), changelog, version: manifest.version })).toEqual([]);
  });

  it('is listed in scripts/api/api.json (run npm run api)', () => {
    expect(serializeApi(api) === serializeApi(readApi())).toBe(true);
  });

  it('is classified at every entry point', () => {
    expect(Object.keys(api.entries)).toEqual(Object.keys(entryPoints(manifest)));
    for (const [entry, { supported, experimental }] of Object.entries(api.entries)) {
      const [some, none] = entry.endsWith('/experimental') ? [experimental, supported] : [supported, {}];
      // Offline play is two small entry points of its own.
      expect(Object.keys(some).length, entry).toBeGreaterThan(/\/(offline|vite)$/.test(entry) ? 0 : 20);
      if (entry.endsWith('/experimental')) expect(none).toEqual({});
    }
    for (const file of Object.keys(EXPERIMENTAL_FILES)) expect(existsSync(resolve(root, 'src', file)), file).toBe(true);
    expect(api.entries['fresnel-engine/webgpu'].experimental).toHaveProperty('buildHyperForest', 'function');
  });

  it('counts a class that only its type is exported of as a type', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fresnel-api-'));
    try {
      const write = (name: string, text: string) => writeFileSync(join(dir, name), text);
      write('lamp.ts', 'export class Lamp {}\nexport class Torch {}\nexport class Glow {}\nexport class Beam {}');
      write('types.ts', "import type { Beam } from './lamp';\nexport { Beam };\nexport type * from './lamp';");
      write('index.ts', "export { Lamp, type Torch } from './lamp';\nexport { Glow, Beam } from './types';");
      write('package.json', JSON.stringify({ name: 'demo', exports: { '.': { import: './index.js' } } }));
      expect(readSurface(dir).api.entries.demo.supported).toEqual({ Beam: 'type', Glow: 'type', Lamp: 'class', Torch: 'type' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('still has everything the 7.0 codemod moves people to', () => {
    const gone: string[] = [];
    const recorded = new Set(readChanges().map((c) => `${c.entry}#${c.name}`));
    for (const names of Object.values(readCommittedSymbolMap()!.entries))
      for (const [name, home] of Object.entries(names)) {
        const { supported, experimental } = api.entries[home];
        if (!(name in supported) && !(name in experimental) && !recorded.has(`${home}#${name}`)) gone.push(`${home}#${name}`);
      }
    expect(gone).toEqual([]);
  });
});

describe('a broken promise', () => {
  const entry = 'fresnel-engine';
  const surface = (supported: Record<string, string>, experimental: Record<string, string> = {}): Api => ({ entries: { [entry]: { supported, experimental } } });
  const before = surface({ Lamp: 'class', glow: 'function', GLOW: 'value' });
  const record: ApiChange = { entry, name: 'Lamp', deprecated: '9.1.0', removal: '10.0.0', use: '`Lantern`' };
  const log = '# Changelog\n\n## 10.0.0\n\n- `glow` moved.\n\n## 9.1.0\n\n- `Lamp` is deprecated: use `Lantern`.\n';
  const check = (fresh: Api, version: string, changes: ApiChange[] = [], over: { changelog?: string; deprecated?: string[] } = {}) =>
    brokenPromises({ committed: before, fresh, changes, version, changelog: log, deprecated: [], ...over });

  it('is found when a name goes, changes kind or stops being supported', () => {
    expect(check(before, '9.1.0')).toEqual([]);
    expect(check(surface({ Lamp: 'class', glow: 'function', GLOW: 'value+type', more: 'value' }), '9.1.0')).toEqual([]);
    expect(check(surface({ glow: 'function', GLOW: 'value' }), '9.1.0')).toEqual(['fresnel-engine#Lamp is gone without a deprecation in changes.json']);
    expect(check(surface({ Lamp: 'type', glow: 'function', GLOW: 'value' }), '9.1.0')[0]).toContain('is now a type, was a class');
    expect(check(surface({ Lamp: 'class', GLOW: 'value' }, { glow: 'function' }), '9.1.0')[0]).toContain('became experimental');
    expect(check({ entries: {} }, '9.1.0')).toHaveLength(3);
  });

  it('is allowed once deprecated, said in the changelog and late enough', () => {
    const without = surface({ glow: 'function', GLOW: 'value' });
    expect(check(without, '10.0.0', [record])).toEqual([]);
    expect(check(without, '9.2.0', [record], { deprecated: ['fresnel-engine#Lamp'] })).toEqual(['fresnel-engine#Lamp is gone before 10.0.0']);
    expect(check(without, '9.9.0', [{ ...record, removal: '9.9.0' }])[0]).toContain('too soon');
    expect(check(without, '10.0.0', [record], { changelog: log.replace('deprecated', 'old') })[0]).toContain("doesn't say `Lamp` is deprecated");
    expect(check(without, '10.0.0', [record], { changelog: '# Changelog\n' })[0]).toContain('has no 9.1.0 section');
    expect(check(without, '10.0.0', [record, record])[0]).toContain('two records');
  });

  it('wants the record and the @deprecated tag together', () => {
    expect(check(before, '9.1.0', [record])).toEqual(['fresnel-engine#Lamp is deprecated but its declaration has no @deprecated']);
    expect(check(before, '9.1.0', [record], { deprecated: ['fresnel-engine#Lamp'] })).toEqual([]);
    expect(check(before, '9.1.0', [], { deprecated: ['fresnel-engine#Lamp'] })[0]).toContain('without a record');
  });

  it('may follow one candidate later before 9.0.0', () => {
    const rc = { ...record, deprecated: '9.0.0-rc.60', removal: '9.0.0-rc.61' };
    const rcLog = '## 9.0.0-rc.60\n\n- `Lamp` is deprecated.\n';
    expect(check(surface({ glow: 'function', GLOW: 'value' }), '9.0.0-rc.61', [rc], { changelog: rcLog })).toEqual([]);
    expect(check(before, '9.0.0-rc.60', [{ ...rc, removal: '9.0.0-rc.60' }], { changelog: rcLog })[0]).toContain('too soon');
  });

  it('orders versions with candidates before their release', () => {
    const order = ['8.9.9', '9.0.0-rc.9', '9.0.0-rc.51', '9.0.0', '9.0.1', '9.10.0', '10.0.0-rc.1'];
    for (let i = 1; i < order.length; i++) expect(compareVersions(order[i - 1], order[i])).toBe(-1);
    expect(compareVersions('9.0.0', '9.0.0')).toBe(0);
    expect(() => compareVersions('next', '9.0.0')).toThrow('Not a version');
  });
});

describe('deprecate()', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const notice = { since: '9.1.0', removal: '10.0.0', use: '`Lantern`' };

  it('warns once per name in development', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 3; i++) deprecate('`Lamp`', notice);
    deprecate('`Torch`', notice);
    expect(warn.mock.calls.map(([m]) => m)).toEqual([
      '[Fresnel] `Lamp` is deprecated since 9.1.0 and may be removed in 10.0.0. Use `Lantern`.',
      '[Fresnel] `Torch` is deprecated since 9.1.0 and may be removed in 10.0.0. Use `Lantern`.',
    ]);
  });

  it('says nothing in production, and still warns in development after', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv('NODE_ENV', 'production');
    deprecate('`Candle`', notice);
    expect(warn).not.toHaveBeenCalled();
    vi.stubEnv('NODE_ENV', 'development');
    deprecate('`Candle`', notice);
    expect(warn).toHaveBeenCalledOnce();
  });
});
