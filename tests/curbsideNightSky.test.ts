import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { AURORA_STRIP, auroraBearing, auroraStrip, auroraWeights, createAurora, prepareAurora } from '../examples/curbside-city/island/aurora';
import { STARS, starCell, starDirection } from '../examples/curbside-city/island/stars';
import { createIslandSky } from '../examples/curbside-city/island/sky';
import { puddleHashCpu } from '../src/world/puddles';
import { worldLight } from '../src/kits/urban';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const { width, green, violet } = AURORA_STRIP;
const strip = auroraStrip();
const byte = (row: number, col: number) => Math.max(...strip.subarray((row * width + col) * 4, (row * width + col) * 4 + 4));

describe('the aurora', () => {
  it('ends before the south and before the point its rays lean to, so neither shows in the sky', () => {
    for (let row = 0; row < green + violet; row++) {
      for (const col of [0, 1, width - 2, width - 1]) expect(byte(row, col)).toBe(0);
    }
    for (let col = 0; col < width; col++) {
      expect(byte(green - 1, col)).toBe(0);
      expect(byte(green + violet - 1, col)).toBe(0);
    }
  });

  it('hangs over most of the north in folds: some lines of sight pass through a curtain more than twice', () => {
    let lit = 0, layers = 0;
    for (let col = 0; col < width; col++) {
      let edges = 0, best = 0;
      for (let row = 2; row < green; row++) {
        best = Math.max(best, byte(row, col));
        if (byte(row, col) - byte(row - 2, col) > 14 && byte(row - 1, col) - byte(row - 3 < 0 ? 0 : row - 3, col) <= 14) edges++;
      }
      if (best > 40) lit++;
      if (edges > 2) layers++;
    }
    expect(lit / width).toBeGreaterThan(0.5);
    expect(layers).toBeGreaterThan(width * 0.02);
  });

  it('never repeats across the sky', () => {
    const across = Array.from({ length: width }, (_, col) => {
      let sum = 0;
      for (let row = 0; row < green; row++) sum += byte(row, col);
      return sum;
    });
    // The fine structure only: what is left when the broad shape is taken off.
    const fine = across.map((v, i) => {
      const near = across.slice(Math.max(0, i - 24), i + 25);
      return v - near.reduce((a, b) => a + b, 0) / near.length;
    });
    const like = (shift: number) => {
      let ab = 0, aa = 0, bb = 0;
      for (let i = 0; i + shift < width; i++) { ab += fine[i] * fine[i + shift]; aa += fine[i] ** 2; bb += fine[i + shift] ** 2; }
      return ab / Math.sqrt(aa * bb);
    };
    for (let shift = 60; shift < width / 2; shift += 3) expect(like(shift)).toBeLessThan(0.5);
  });

  it('can be drawn a part at a time, comes out the same, and is drawn once', async () => {
    let pauses = 0;
    const pause = async () => void pauses++;
    await prepareAurora(pause);
    // A few milliseconds each: the whole of it takes a phone a tenth of a second.
    const parts = pauses;
    expect(parts).toBeGreaterThanOrEqual(12);
    await prepareAurora(pause);
    expect(pauses).toBe(parts);
    const aurora = createAurora();
    expect(Buffer.compare(Buffer.from(aurora.strip.image.data as Uint8Array), Buffer.from(strip))).toBe(0);
    aurora.dispose();
  });

  it('keeps a ray straight: climbing along the field changes the height and not the bearing', () => {
    const lean = (15 * Math.PI) / 180;
    for (const [x, z] of [[0, -3], [2, -3], [-5, -1], [4, 1]]) {
      const at = (h: number) => {
        const p = [x, 1 + h * Math.cos(lean), z + h * Math.sin(lean)], l = Math.hypot(...p);
        return auroraBearing(p[0] / l, p[1] / l, p[2] / l);
      };
      expect(at(2)[0]).toBeCloseTo(at(0)[0], 5);
      expect(at(2)[1]).toBeGreaterThan(at(0)[1]);
    }
    // North is the middle, and the bearing runs through it without a step.
    expect(auroraBearing(0, 0, -1)[0]).toBe(0);
    expect(auroraBearing(1e-3, 0, -1)[0]).toBeCloseTo(-auroraBearing(-1e-3, 0, -1)[0], 9);
  });

  it('is calm, changes smoothly and flares now and then', () => {
    const much: number[] = [];
    let last = auroraWeights(0);
    for (let t = 0.25; t < 3600; t += 0.25) {
      const now = auroraWeights(t);
      now.forEach((w, k) => {
        expect(w).toBeGreaterThan(0);
        expect(Math.abs(w - last[k])).toBeLessThan(0.1);
      });
      last = now;
      much.push(now.reduce((a, b) => a + b, 0) / 4);
    }
    const sorted = [...much].sort((a, b) => a - b), usual = sorted[sorted.length >> 1];
    const flaring = much.filter((m) => m > usual * 1.4).length / much.length;
    expect(flaring).toBeGreaterThan(0.01);
    expect(flaring).toBeLessThan(0.25);
  });
});

describe('the stars', () => {
  it('are as thick low down as overhead', () => {
    const bands = [0, 0, 0, 0];
    const n = STARS.cells;
    for (let i = -n - 1; i <= n; i++) {
      for (let j = -n - 1; j <= n; j++) {
        if (puddleHashCpu(i, j) >= STARS.share) continue;
        const y = starDirection(i + 0.5, j + 0.5)[1];
        if (y >= 0 && y < 1) bands[Math.floor(y * 4)]++;
      }
    }
    // Equal steps of height on a sphere are equal areas.
    const mean = bands.reduce((a, b) => a + b, 0) / 4;
    expect(mean).toBeGreaterThan(400);
    for (const b of bands) expect(Math.abs(b / mean - 1)).toBeLessThan(0.15);
  });

  it('stand where their cell says, right down to the horizon', () => {
    for (let a = 0; a < 6.2; a += 0.37) {
      for (const y of [0, 0.02, 0.3, 0.7, 0.999]) {
        const r = Math.sqrt(1 - y * y), d = [r * Math.cos(a), y, r * Math.sin(a)];
        const back = starDirection(...starCell(d[0], d[1], d[2]));
        back.forEach((v, i) => expect(v).toBeCloseTo(d[i], 6));
      }
    }
  });
});

describe('the sky dome at night', () => {
  it.each(['wgsl', 'glsl'] as const)('looks the aurora up only where a place asks for one, and by day neither it nor the stars (%s)', (backend) => {
    const looks = (region: 'northridge' | 'testlake') => {
      const sky = createIslandSky(null, undefined, region), scene = new THREE.Scene();
      scene.add(sky.mesh);
      const { fragment } = compileNodeMaterial(sky.mesh, scene, new THREE.PerspectiveCamera(), backend);
      sky.dispose();
      const main = fragment.slice(fragment.indexOf(backend === 'wgsl' ? 'fn main' : 'void main'));
      return (main.match(/textureSample|texture(Lod)?\(/g) ?? []).length;
    };
    expect(looks('northridge') - looks('testlake')).toBe(3);
  });

  it('colours the ground under the aurora, not by day and little under a thick overcast', () => {
    const sky = createIslandSky(null, undefined, 'northridge'), camera = new THREE.PerspectiveCamera(), fog = new THREE.Fog(0x223355, 10, 300);
    const greener = (night: number, cloud: number) => {
      worldLight.night.value = night;
      sky.update(camera, fog, [0, 1, 0], 'phone', { cloud, bank: { x: 0, z: 1, much: 0 }, flash: 0 });
      const c = new THREE.Color(0.1, 0.1, 0.1);
      sky.lightGround(c);
      return c.g / c.r;
    };
    expect(greener(0, 0)).toBe(1);
    expect(greener(1, 0)).toBeGreaterThan(1.1);
    expect(greener(1, 1) - 1).toBeLessThan((greener(1, 0) - 1) * 0.3);
    worldLight.night.value = 0;
    sky.dispose();
  });
});
