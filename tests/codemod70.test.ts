/**
 * 7.0 import codemod (`scripts/codemod-7.0/`): its layer table matches `tests/dependencyRules.test.ts`, its committed
 * symbol map matches what `src/` exports today, and the text rewrite keeps imports valid. See docs/MIGRATION_7_0.md.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { resolve } from 'node:path';
import { KIT_FILES, KIT_ORDER } from '../scripts/codemod-7.0/layers.mjs';
import {
  MAP_PATH,
  buildSymbolMap,
  mergeSymbolMaps,
  readCommittedSymbolMap,
  serializeSymbolMap,
  type SymbolMap,
} from '../scripts/codemod-7.0/build-map.mjs';
import { transformSource } from '../scripts/codemod-7.0/transform.mjs';

const ROOT = process.cwd();

/** The `const KIT_<NAME> = new Set([...])` lists in the dependency-rules test. */
function dependencyRuleSets(): Record<string, string[]> {
  const code = readFileSync(resolve(ROOT, 'tests/dependencyRules.test.ts'), 'utf8');
  const out: Record<string, string[]> = {};
  for (const m of code.matchAll(/const KIT_([A-Z]+) = new Set\(\[([\s\S]*?)\]\)/g)) {
    out[m[1].toLowerCase()] = [...m[2].replace(/\/\/[^\n]*/g, '').matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
  }
  return out;
}

describe('7.0 codemod: layer table and symbol map', () => {
  it('lists the same kit files as tests/dependencyRules.test.ts', () => {
    const ours = Object.fromEntries(KIT_ORDER.map((k) => [k, [...KIT_FILES[k]].sort()]));
    expect(ours).toEqual(dependencyRuleSets());
  });

  it('names only files that exist in src/', () => {
    const missing = Object.values(KIT_FILES)
      .flat()
      .filter((f) => !existsSync(resolve(ROOT, 'src', f)));
    expect(missing).toEqual([]);
  });

  it('has a committed symbol-map.json that covers what src/ exports (run node scripts/codemod-7.0/build-map.mjs)', () => {
    const committed = readCommittedSymbolMap();
    expect(committed).not.toBeNull();
    const updated = serializeSymbolMap(mergeSymbolMaps(committed, buildSymbolMap(ROOT)));
    expect(readFileSync(MAP_PATH, 'utf8')).toBe(updated);
  }, 60_000);

  it('has every name it moves exported by that kit barrel (types included)', () => {
    const map = JSON.parse(readFileSync(MAP_PATH, 'utf8')) as SymbolMap;
    const files = KIT_ORDER.map((k) => resolve(ROOT, 'src/kits', k, 'index.ts'));
    const program = ts.createProgram(files, {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      skipLibCheck: true,
      noEmit: true,
      types: [],
    });
    const checker = program.getTypeChecker();
    const exported = new Map<string, Set<string>>();
    for (const [i, kit] of KIT_ORDER.entries()) {
      const sym = checker.getSymbolAtLocation(program.getSourceFile(files[i])!)!;
      exported.set(`fresnel-engine/${kit}`, new Set(checker.getExportsOfModule(sym).map((s) => s.getName())));
    }
    const missing: string[] = [];
    for (const [source, names] of Object.entries(map.entries)) {
      for (const [name, target] of Object.entries(names)) {
        if (target !== source && !exported.get(target)?.has(name)) missing.push(`${name} → ${target}`);
      }
    }
    expect(missing).toEqual([]);
  }, 60_000);

  it('keeps names the entry points stop exporting (the map is a record of 6.x)', () => {
    const committed: SymbolMap = { entries: { 'fresnel-engine': { Gone: 'fresnel-engine/urban', Kept: 'fresnel-engine' } } };
    const fresh: SymbolMap = { entries: { 'fresnel-engine': { Kept: 'fresnel-engine/vehicles', New: 'fresnel-engine' } } };
    expect(mergeSymbolMaps(committed, fresh)).toEqual({
      entries: { 'fresnel-engine': { Gone: 'fresnel-engine/urban', Kept: 'fresnel-engine/vehicles', New: 'fresnel-engine' } },
    });
  });

  it('moves known names to their kit and keeps core names', () => {
    const map = JSON.parse(readFileSync(MAP_PATH, 'utf8')) as SymbolMap;
    const root = map.entries['fresnel-engine'];
    expect(root.EngineLoop).toBe('fresnel-engine');
    expect(root.DecalSystem).toBe('fresnel-engine');
    expect(root.gpu).toBe('fresnel-engine');
    expect(root.RoadGraph).toBe('fresnel-engine/urban');
    expect(root.VehicleActor).toBe('fresnel-engine/vehicles');
    expect(root.CharacterActor).toBe('fresnel-engine/characters');
    expect(root.ShieldDomes).toBe('fresnel-engine/combat');
    expect(root.FormantVoice).toBe('fresnel-engine/stylized');
    expect(map.entries['fresnel-engine/webgpu'].NeonReflectRenderer).toBe('fresnel-engine/urban');
  });
});

const MAP: SymbolMap = {
  entries: {
    'fresnel-engine': {
      EngineLoop: 'fresnel-engine',
      DecalSystem: 'fresnel-engine',
      gpu: 'fresnel-engine',
      RoadGraph: 'fresnel-engine/urban',
      TrafficSystem: 'fresnel-engine/urban',
      VehicleActor: 'fresnel-engine/vehicles',
      VehicleSpec: 'fresnel-engine/vehicles',
      CharacterActor: 'fresnel-engine/characters',
    },
    'fresnel-engine/webgpu': {
      createWebGpuRenderer: 'fresnel-engine/webgpu',
      BroadcastPost: 'fresnel-engine/stylized',
    },
  },
};

describe('7.0 codemod: transformSource', () => {
  it('splits a single-line import, keeping quotes, semicolons and order', () => {
    const r = transformSource(`import { EngineLoop, VehicleActor, RoadGraph } from "fresnel-engine";\nfoo();\n`, MAP);
    expect(r.code).toBe(
      `import { EngineLoop } from "fresnel-engine";\n` +
        `import { RoadGraph } from "fresnel-engine/urban";\n` +
        `import { VehicleActor } from "fresnel-engine/vehicles";\nfoo();\n`,
    );
    expect(r.changes).toEqual([
      { line: 1, source: 'fresnel-engine', moved: { VehicleActor: 'fresnel-engine/vehicles', RoadGraph: 'fresnel-engine/urban' } },
    ]);
    expect(r.warnings).toEqual([]);
  });

  it('keeps multi-line layout, type modifiers and renames', () => {
    const src = [
      'import {',
      '  EngineLoop,',
      '  type VehicleSpec,',
      '  CharacterActor as Actor,',
      "} from 'fresnel-engine'",
      '',
    ].join('\n');
    expect(transformSource(src, MAP).code).toBe(
      [
        'import {',
        '  EngineLoop,',
        "} from 'fresnel-engine'",
        'import {',
        '  type VehicleSpec,',
        "} from 'fresnel-engine/vehicles'",
        'import {',
        '  CharacterActor as Actor,',
        "} from 'fresnel-engine/characters'",
        '',
      ].join('\n'),
    );
  });

  it('drops the original statement when every name moved, and handles import type and export from', () => {
    expect(transformSource(`import type { VehicleSpec } from 'fresnel-engine';`, MAP).code).toBe(
      `import type { VehicleSpec } from 'fresnel-engine/vehicles';`,
    );
    expect(transformSource(`export { RoadGraph, EngineLoop } from 'fresnel-engine';`, MAP).code).toBe(
      `export { EngineLoop } from 'fresnel-engine';\nexport { RoadGraph } from 'fresnel-engine/urban';`,
    );
    expect(transformSource(`  import { BroadcastPost } from 'fresnel-engine/webgpu';`, MAP).code).toBe(
      `  import { BroadcastPost } from 'fresnel-engine/stylized';`,
    );
  });

  it('leaves files without moved names, other packages and comments untouched', () => {
    const src = [
      `import { EngineLoop } from 'fresnel-engine';`,
      `import { RoadGraph } from 'some-other-lib';`,
      ` * import { RoadGraph } from 'fresnel-engine';`,
      `// import { RoadGraph } from 'fresnel-engine';`,
    ].join('\n');
    const r = transformSource(src, MAP);
    expect(r.changed).toBe(false);
    expect(r.code).toBe(src);
  });

  it('is idempotent and keeps CRLF line endings', () => {
    const once = transformSource(`import {\r\n  EngineLoop,\r\n  RoadGraph,\r\n} from 'fresnel-engine';\r\n`, MAP).code;
    expect(once).toBe(`import {\r\n  EngineLoop,\r\n} from 'fresnel-engine';\r\nimport {\r\n  RoadGraph,\r\n} from 'fresnel-engine/urban';\r\n`);
    expect(transformSource(once, MAP).changed).toBe(false);
  });

  it('warns instead of guessing: unknown names, namespace and dynamic imports, dropped comments', () => {
    const r = transformSource(
      [
        `import { RoadGraph, NotARealName } from 'fresnel-engine';`,
        `import * as FE from 'fresnel-engine';`,
        `new FE.TrafficSystem(); new FE.EngineLoop();`,
        `const mod = await import('fresnel-engine');`,
        `import { EngineLoop, /* why */ TrafficSystem } from 'fresnel-engine';`,
      ].join('\n'),
      MAP,
      { file: 'a.ts' },
    );
    expect(r.code.split('\n')[0]).toBe(`import { NotARealName } from 'fresnel-engine';`);
    expect(r.warnings).toEqual([
      `a.ts:1: 'NotARealName' is not exported by 'fresnel-engine' in 6.x; left in place`,
      `a.ts:5: comments inside the split 'fresnel-engine' list were dropped`,
      `a.ts:2: namespace import 'FE' from 'fresnel-engine' uses names that moved: TrafficSystem → fresnel-engine/urban`,
      `a.ts:4: dynamic import('fresnel-engine'): check which names it uses`,
    ]);
  });

  it("warns when the root 'gpu' namespace reaches a WebGPU name that moved", () => {
    const r = transformSource(
      `import { EngineLoop, gpu as G } from 'fresnel-engine';\nnew G.BroadcastPost(); G.createWebGpuRenderer();`,
      MAP,
      { file: 'b.ts' },
    );
    expect(r.changed).toBe(false);
    expect(r.warnings).toEqual([
      `b.ts:1: namespace import 'gpu' from 'fresnel-engine' uses names that moved: BroadcastPost → fresnel-engine/stylized`,
    ]);
  });

  it('rewrites in-repo barrel imports through resolveSource / formatTarget', () => {
    const r = transformSource(`import { EngineLoop, RoadGraph } from '../src/index';`, MAP, {
      resolveSource: (spec) => (spec === '../src/index' ? 'fresnel-engine' : null),
      formatTarget: (target) => `../src/kits/${target.split('/')[1]}/index`,
    });
    expect(r.code).toBe(`import { EngineLoop } from '../src/index';\nimport { RoadGraph } from '../src/kits/urban/index';`);
  });
});
