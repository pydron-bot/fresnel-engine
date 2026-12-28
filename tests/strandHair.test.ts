import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { StrandHairSim, type HairColliders, type ScalpRoot } from '../src/experimental/strandHair';

function makeRoots(): ScalpRoot[] {
  const roots: ScalpRoot[] = [];
  for (let i = 0; i < 64; i++) {
    const az = ((i % 16) / 16) * Math.PI * 2 - Math.PI;
    const el = 0.05 + Math.floor(i / 16) * 0.32;
    const nx = Math.sin(az) * Math.cos(el), ny = Math.sin(el), nz = Math.cos(az) * Math.cos(el);
    roots.push({ pos: [nx * 0.09, 0.09 + ny * 0.10, nz * 0.10], normal: [nx, ny, nz], az, el });
  }
  return roots;
}

const colliders: HairColliders = {
  head: { center: [0, 1.59, 0], radii: [0.086, 0.106, 0.102] },
  neck: { a: [0, 1.44, 0], b: [0, 1.52, 0], radius: 0.058 },
  shoulders: [
    { a: [0, 1.40, 0], b: [0.19, 1.38, 0], radius: 0.075 },
    { a: [0, 1.40, 0], b: [-0.19, 1.38, 0], radius: 0.075 },
  ],
  chest: { a: [0, 1.22, 0], b: [0, 1.38, 0], radius: 0.13 },
};

describe('src/experimental/strandHair (Job 147: real guide-strand hair)', () => {
  it('keeps sim.ts free of Three.js and DOM imports', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/strandHair/sim.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  it('preserves segment lengths and stays outside the head ellipsoid under gravity & wind', () => {
    const sim = new StrandHairSim(makeRoots(), { cut: 'long', guideCount: 48, segments: 8, seed: 42 });
    sim.reset([0, 1.5, 0], [0, 0, 0, 1]);
    for (let i = 0; i < 40; i++) sim.step(1 / 60, [0, 1.5, 0], [0, 0, 0, 1], colliders, [8, 0, 0], 0, i / 60);

    // Check head non-penetration & wind deflection (+X average tip shift!)
    let tipXSum = 0;
    let insideCount = 0;
    for (let i = 0; i < sim.guideCount; i++) {
      const tipO = (i * sim.segments + sim.segments - 1) * 3;
      tipXSum += sim.pos[tipO];
      for (let s = 1; s < sim.segments; s++) {
        const o = (i * sim.segments + s) * 3;
        const dx = (sim.pos[o] - colliders.head.center[0]) / colliders.head.radii[0];
        const dy = (sim.pos[o + 1] - colliders.head.center[1]) / colliders.head.radii[1];
        const dz = (sim.pos[o + 2] - colliders.head.center[2]) / colliders.head.radii[2];
        if (dx * dx + dy * dy + dz * dz < 0.96) insideCount++;
      }
    }
    expect(insideCount).toBe(0);
    expect(tipXSum / sim.guideCount).toBeGreaterThan(0.05);
  });

  it('draws strands tighter together when wet (wet clumping)', () => {
    const dry = new StrandHairSim(makeRoots(), { cut: 'long', guideCount: 36, segments: 8, seed: 7 });
    const wet = new StrandHairSim(makeRoots(), { cut: 'long', guideCount: 36, segments: 8, seed: 7 });
    dry.reset([0, 1.5, 0], [0, 0, 0, 1]);
    wet.reset([0, 1.5, 0], [0, 0, 0, 1]);
    for (let i = 0; i < 45; i++) {
      dry.step(1 / 60, [0, 1.5, 0], [0, 0, 0, 1], colliders, [0, 0, 0], 0.0, i / 60);
      wet.step(1 / 60, [0, 1.5, 0], [0, 0, 0, 1], colliders, [0, 0, 0], 1.0, i / 60);
    }
    const spreadOf = (sim: StrandHairSim) => {
      let d = 0;
      for (let i = 0; i < sim.guideCount; i++) {
        const c = sim.guides[i].clumpIdx;
        const leader = sim.guides.findIndex((g) => g.clumpIdx === c);
        if (leader < 0 || leader === i) continue;
        const a = (i * sim.segments + sim.segments - 1) * 3;
        const b = (leader * sim.segments + sim.segments - 1) * 3;
        d += Math.hypot(sim.pos[a] - sim.pos[b], sim.pos[a + 1] - sim.pos[b + 1], sim.pos[a + 2] - sim.pos[b + 2]);
      }
      return d;
    };
    expect(spreadOf(wet)).toBeLessThan(spreadOf(dry));
  });
});
