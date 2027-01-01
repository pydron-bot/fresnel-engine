import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  evalDryingThresholdCpu,
  evalPatchyWetnessCpu,
  patchyWetnessNode,
} from '../src/index';
import { fx } from '../src/webgpu/core/shaderfx';
import { wetGround } from '../src/webgpu/materials/wetGround';

describe('patchy road drying', () => {
  it('dries tire tracks first, then open road, shade, gutters, and puddles last', () => {
    const tire = evalDryingThresholdCpu({ tire: 1 });
    const openRoad = evalDryingThresholdCpu({});
    const shade = evalDryingThresholdCpu({ shade: 1 });
    const gutter = evalDryingThresholdCpu({ gutter: 1 });
    const puddle = evalDryingThresholdCpu({ puddle: 1 });
    expect(tire).toBeGreaterThan(openRoad);
    expect(openRoad).toBeGreaterThan(shade);
    expect(shade).toBeGreaterThan(gutter);
    expect(gutter).toBeGreaterThan(puddle);

    for (const w of [0.25, 0.45, 0.62, 0.8]) {
      const wt = evalPatchyWetnessCpu(w, { tire: 1 });
      const wr = evalPatchyWetnessCpu(w, {});
      const ws = evalPatchyWetnessCpu(w, { shade: 1 });
      const wg = evalPatchyWetnessCpu(w, { gutter: 1 });
      const wp = evalPatchyWetnessCpu(w, { puddle: 1 });
      expect(wt).toBeLessThanOrEqual(wr);
      expect(wr).toBeLessThanOrEqual(ws);
      expect(ws).toBeLessThanOrEqual(wg);
      expect(wg).toBeLessThanOrEqual(wp);
    }
    expect(evalPatchyWetnessCpu(0, { puddle: 1 })).toBe(0);
    expect(evalPatchyWetnessCpu(1, { tire: 1 })).toBe(1);
  });

  it('reverses identically when wetting vs drying and integrates with wetGround', () => {
    const places = [{ tire: 1 }, {}, { shade: 1 }, { gutter: 1 }, { puddle: 1 }];
    for (const p of places) {
      const drying = [1, 0.75, 0.5, 0.25, 0].map((w) => evalPatchyWetnessCpu(w, p));
      const wetting = [0, 0.25, 0.5, 0.75, 1].map((w) => evalPatchyWetnessCpu(w, p)).reverse();
      expect(drying).toEqual(wetting);
    }
    expect(patchyWetnessNode(0.5)).toBeTruthy();
    const mat = new THREE.MeshStandardNodeMaterial();
    const g = wetGround({ patchy: true, ripples: 1 });
    expect(g.localWet).toBeTruthy();
    fx(mat).add(g.feature);
    const rev = mat.version;
    g.update(5, 0.5, 0.8);
    expect(mat.version).toBe(rev);
    fx(mat).remove(g.feature.id);
    mat.dispose();
  });
});
