import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as root from 'fresnel-engine';
import * as webgpu from 'fresnel-engine/webgpu';
import * as urban from 'fresnel-engine/urban';
import * as vehicles from 'fresnel-engine/vehicles';
import * as characters from 'fresnel-engine/characters';
import * as combat from 'fresnel-engine/combat';
import * as stylized from 'fresnel-engine/stylized';

const KITS = { urban, vehicles, characters, combat, stylized } as const;

/** 6.x name → 7.0 subpath, per 6.x entry point (scripts/codemod-7.0/symbol-map.json). */
const MAP = JSON.parse(readFileSync(resolve(process.cwd(), 'scripts/codemod-7.0/symbol-map.json'), 'utf8')) as {
  entries: Record<string, Record<string, string>>;
};

describe('7.0 split: kit subpath exports (Steps 5–6)', () => {
  it('declares all 5 kit subpaths in package.json exports', () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));
    for (const kit of Object.keys(KITS)) {
      expect(pkg.exports[`./${kit}`]).toEqual({
        types: `./dist/kits/${kit}/index.d.ts`,
        import: `./dist/kits/${kit}/index.js`,
      });
    }
  });

  it('keeps kit names out of the core entry points (7.0: no transitional re-exports)', () => {
    for (const [source, names] of Object.entries(MAP.entries)) {
      const entry = (source === 'fresnel-engine' ? root : webgpu) as Record<string, unknown>;
      const leaked = Object.entries(names)
        .filter(([name, target]) => target !== source && name in entry)
        .map(([name, target]) => `${name} (${target})`);
      expect(leaked, `${source} still exports kit names`).toEqual([]);
    }
  });

  it('serves the same objects from a kit and its source module', async () => {
    expect(urban.RoadGraph).toBe((await import('../src/ai/roadGraph')).RoadGraph);
    expect(urban.NeonReflectRenderer).toBe((await import('../src/webgpu/grade/neonReflect')).NeonReflectRenderer);
    expect(vehicles.VehicleActor).toBe((await import('../src/physics/vehicle')).VehicleActor);
    expect(characters.CharacterActor).toBe((await import('../src/physics/character')).CharacterActor);
    expect(combat.PlayerHealth).toBe((await import('../src/combat/playerHealth')).PlayerHealth);
    expect(stylized.BroadcastPost).toBe((await import('../src/webgpu/stylized/broadcastPost')).BroadcastPost);
  });

  it('keeps the core names that used to come through kit modules', () => {
    expect(typeof root.wrapVehicleAngle).toBe('function');
    expect(typeof root.gpu.createGpuRenderer).toBe('function');
    expect('BroadcastPost' in root.gpu).toBe(false);
  });
});
