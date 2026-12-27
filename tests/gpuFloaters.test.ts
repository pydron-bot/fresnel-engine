import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { StormSea, DEFAULT_SEA_WAVES } from '../src/webgpu/water/stormSea';
import { evalFloaterSwellCPU, GpuFloaters } from '../src/webgpu/water/gpuFloaters';
import { buildNodeMaterial, previousIsPlaced } from './fixtures/nodeShaders';

describe('gpuFloaters', () => {
  it('agrees with StormSea.sample() swell height within 2.5 cm across calm and storm seas', () => {
    const sea = new StormSea({ windAngle: 30, waves: DEFAULT_SEA_WAVES, steepness: 0.72, level: 0 });
    for (const state of [0.0, 0.5, 1.0]) {
      sea.state = state;
      let maxCm = 0;
      for (let i = 0; i < 24; i++) {
        const x = -40 + i * 3.7;
        const z = -20 + (i % 7) * 8.1;
        const t = 3.2;
        const cpu = sea.sample(x, z, undefined, t);
        // Invert 2 Gerstner steps just like StormSea.sample to compare the exact evaluated swell displacement.
        let gx = x, gz = z;
        for (let k = 0; k < 2; k++) {
          const ev = evalFloaterSwellCPU(gx, gz, t, state, DEFAULT_SEA_WAVES, 30, 0.72, 1, 0);
          gx = x - (ev.x - gx);
          gz = z - (ev.z - gz);
        }
        const fl = evalFloaterSwellCPU(gx, gz, t, state, DEFAULT_SEA_WAVES, 30, 0.72, 1, 0);
        const diffCm = Math.abs(fl.y - cpu.height) * 100;
        if (diffCm > maxCm) maxCm = diffCm;
      }
      expect(maxCm).toBeLessThan(2.5);
    }
    sea.dispose();
  });

  it('produces unit-length wave normals tilted into slopes', () => {
    const n = evalFloaterSwellCPU(10, 15, 2.0, 0.85);
    expect(Math.hypot(n.nx, n.ny, n.nz)).toBeCloseTo(1, 5);
    expect(n.ny).toBeGreaterThan(0.25);
  });
});

/** Every floater of `f` with its place and what it knows of the coast. */
function* each(f: GpuFloaters): Generator<{ x: number; z: number; depth: number; damp: number }> {
  for (const m of f.meshes) {
    const at = m.geometry.getAttribute('aFloater'), coast = m.geometry.getAttribute('aCoast');
    for (let i = 0; i < m.count; i++) yield { x: at.getX(i), z: at.getY(i), depth: coast.getX(i), damp: coast.getY(i) };
  }
}

describe('floaters near a coast', () => {
  it('lie on the damped sea in shallow and sheltered water', () => {
    const sea = new StormSea({ windAngle: 30, depthAt: (x) => 6 - x / 10, shelterAt: (_x, z) => (z > 0 ? 0.3 : 1), coastSize: 400, coastResolution: 128 });
    sea.state = 1;
    const f = new GpuFloaters({ count: 90, minRadius: 5, maxRadius: 60, coastAt: (x, z) => sea.coastAt(x, z) });
    let worst = 0, open = 0;
    for (const { x, z, depth, damp } of each(f)) {
      expect(depth).toBeCloseTo(sea.coastAt(x, z).depth, 4);
      if (Math.abs(z) < 5) continue; // (the edge of the shelter is steeper than a grid point's drift)
      const here = evalFloaterSwellCPU(x, z, 8, 1, DEFAULT_SEA_WAVES, 30, 0.72, 1, 0, damp), free = evalFloaterSwellCPU(x, z, 8, 1);
      worst = Math.max(worst, Math.abs(here.y - sea.heightAt(here.x, here.z, 8)));
      open = Math.max(open, Math.abs(free.y - sea.heightAt(free.x, free.z, 8)));
    }
    expect(open).toBeGreaterThan(0.6);
    expect(worst).toBeLessThan(0.1);
    f.dispose();
    sea.dispose();
  });

  it('have their place in the last frame, for motion vectors, on both backends', () => {
    const f = new GpuFloaters({ count: 6 });
    for (const backend of ['wgsl', 'glsl'] as const) {
      const { vertex } = buildNodeMaterial(f.meshes[0], new THREE.Scene().add(f.group), new THREE.PerspectiveCamera(), backend, { velocity: true });
      expect(previousIsPlaced(vertex)).toBe(true);
    }
    f.dispose();
  });
});
