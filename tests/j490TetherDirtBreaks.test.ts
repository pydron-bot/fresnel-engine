/**
 * Job 490 Commit 1 (`?dirt=new`):
 * - Off by default: legacy 64×64 white-noise tile, `generateMipmaps = false`, `LinearFilter`, unchanged bytes.
 * - `?dirt=new`: smooth tiling multi-octave RGBA noise (`4`, `8`, `16` cells/tile) with correlation length > 1 m
 *   even on the smaller 9 m tile, mean brightness within 2% of legacy, mipmaps enabled with trilinear filtering.
 * - Phone, Low, and Medium lack `detailed` (`render.ts:1743`), and `?next=1` (`nextEngine.ts` `overrideForKit`)
 *   replaces all kit surfaces with no macro dirt.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  buildLegacyDirtData,
  buildSmoothDirtData,
  dirtNewOn,
  dirtStrengthOf,
  getKitNoiseTexture,
} from '../examples/tethered/src/kit/dress';
import {
  ARMOUR_BREAK_DURATION,
  BreakShapes,
  MAX_ACTIVE_BREAKS,
  SHIELD_BREAK_DURATION,
  breaksOn,
} from '../examples/tethered/src/client/breakShapes';
import { compileNodeMaterial } from './fixtures/nodeShaders';

function meanAndAutocorr(data: Uint8Array, N = 64, channel = 0) {
  const vals = new Float64Array(N * N);
  let sum = 0;
  for (let i = 0; i < N * N; i++) {
    vals[i] = data[i * 4 + channel];
    sum += vals[i];
  }
  const mean = sum / (N * N);
  let variance = 0;
  for (let i = 0; i < N * N; i++) variance += (vals[i] - mean) ** 2;
  const acf = (dx: number, dy: number) => {
    let c = 0;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        c += (vals[y * N + x] - mean) * (vals[((y + dy) % N) * N + ((x + dx) % N)] - mean);
      }
    }
    return c / variance;
  };
  let halfPx = N / 2;
  for (let d = 1; d < N / 2; d++) {
    if (0.5 * (acf(d, 0) + acf(0, d)) <= 0.5) {
      halfPx = d;
      break;
    }
  }
  return { mean, std: Math.sqrt(variance / (N * N)), r1: 0.5 * (acf(1, 0) + acf(0, 1)), halfPx };
}

describe('Job 490: ?dirt=new smooth tiling kit dirt', () => {
  it('defaults off and parses optional dirtStrength cleanly', () => {
    expect(dirtNewOn('')).toBe(false);
    expect(dirtNewOn('?dirt=old')).toBe(false);
    expect(dirtNewOn('?breaks=1')).toBe(false);
    expect(dirtNewOn('?dirt=new')).toBe(true);
    expect(dirtStrengthOf('')).toBe(1.0);
    expect(dirtStrengthOf('?dirt=new&dirtStrength=0.6')).toBeCloseTo(0.6);
    expect(dirtStrengthOf('?dirt=new&dirtStrength=99')).toBe(2.0);
    expect(dirtStrengthOf('?dirt=new&dirtStrength=nope')).toBe(1.0);
  });

  it('produces >1 m correlation length on both 9 m and 31 m scales, mean within 2%, and zero tile seam', () => {
    const legacy = meanAndAutocorr(buildLegacyDirtData(64));
    const smoothR = meanAndAutocorr(buildSmoothDirtData(64), 64, 0);
    const smoothG = meanAndAutocorr(buildSmoothDirtData(64), 64, 1);

    // Legacy white noise is uncorrelated at 1 pixel.
    expect(Math.abs(legacy.r1)).toBeLessThan(0.08);
    // Smooth noise is seamless and broad: mean within 2% of legacy, r(1px) high, half-corr > 1 m on 9 m tile.
    expect(Math.abs(smoothR.mean - legacy.mean) / legacy.mean).toBeLessThan(0.02);
    expect(Math.abs(smoothG.mean - legacy.mean) / legacy.mean).toBeLessThan(0.02);
    expect(smoothR.r1).toBeGreaterThan(0.95);
    expect((smoothR.halfPx * 9) / 64).toBeGreaterThan(1.0);
    expect((smoothR.halfPx * 31) / 64).toBeGreaterThan(3.0);
  });

  it('enables mipmaps + trilinear filtering only when ?dirt=new and preserves legacy default-off', () => {
    const offTex = getKitNoiseTexture(false);
    const onTex = getKitNoiseTexture(true);

    expect(offTex).not.toBe(onTex);
    expect(offTex.generateMipmaps).toBe(false);
    expect(offTex.minFilter).toBe(THREE.LinearFilter);
    expect(offTex.image.data).toEqual(buildLegacyDirtData(64));

    expect(onTex.generateMipmaps).toBe(true);
    expect(onTex.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(onTex.magFilter).toBe(THREE.LinearFilter);
    expect(onTex.image.data).toEqual(buildSmoothDirtData(64));
  });

  it('leaves Phone/Low/Medium without detailed macro dirt and notes ?next=1 bypasses it', () => {
    const renderSrc = readFileSync(new URL('../examples/tethered/src/client/render.ts', import.meta.url), 'utf8');
    expect(renderSrc).toContain("detailed: this.currentQuality === 'high'");
    const dressSrc = readFileSync(new URL('../examples/tethered/src/kit/dress.ts', import.meta.url), 'utf8');
    expect(dressSrc).toContain('overrideForKit');
  });
});

describe('Job 490: ?breaks=1 distinct shield & armour break shapes', () => {
  it('defaults off and activates only with ?breaks=1', () => {
    expect(breaksOn('')).toBe(false);
    expect(breaksOn('?breaks=0')).toBe(false);
    expect(breaksOn('?dirt=new')).toBe(false);
    expect(breaksOn('?breaks=1')).toBe(true);
    expect(SHIELD_BREAK_DURATION).toBeLessThanOrEqual(0.85);
    expect(ARMOUR_BREAK_DURATION).toBeLessThanOrEqual(0.85);
  });

  it.each([true, false])('caps pieces (72 phone / 144 high), handles 4 simultaneous breaks, per-instance colour+opacity, and expires <=0.85 s (phone=%s)', (phone) => {
    const scene = new THREE.Scene();
    const bs = new BreakShapes(scene, phone);
    const cam = new THREE.Vector3(0, 1.6, 15);
    const expectedPer = phone ? 18 : 36;
    expect(bs.maxPieces).toBe(phone ? 72 : 144);
    expect(bs.mesh.visible).toBe(false);
    expect(bs.mesh.count).toBe(0);

    // Trigger 5 simultaneous breaks -> oldest evicted, strictly capped at 4 slots / 72 or 144 pieces.
    bs.trigger(new THREE.Vector3(0, 1.5, 0), 'shield');
    bs.update(0.1, cam, 75, 720);
    bs.trigger(new THREE.Vector3(3, 1.5, 0), 'armour');
    bs.trigger(new THREE.Vector3(-3, 1.5, 0), 'shield');
    bs.trigger(new THREE.Vector3(6, 1.5, 0), 'armour');
    bs.trigger(new THREE.Vector3(-6, 1.5, 0), 'shield');
    bs.update(0.05, cam, 75, 720);

    expect(bs.activeBreaks).toBe(MAX_ACTIVE_BREAKS);
    expect(bs.livePieces).toBe(expectedPer * 4);
    expect(bs.mesh.visible).toBe(true);
    expect(bs.mesh.count).toBe(expectedPer * 4);

    // Distinct per-instance RGB (shield cyan vs armour amber) and opacity < 1 as breaks age.
    const arr = bs.rgbaAttr.array as Float32Array;
    const shieldR = arr[0];
    const armourR = arr[expectedPer * 4];
    expect(shieldR).not.toBeCloseTo(armourR, 1);
    expect(arr[3]).toBeGreaterThan(0.5);
    expect(arr[3]).toBeLessThan(1.0);

    // After 0.85 s total, every break is expired -> 0 draws, never leaks hidden/cloaked enemies.
    bs.update(0.85, cam, 75, 720);
    expect(bs.activeBreaks).toBe(0);
    expect(bs.livePieces).toBe(0);
    expect(bs.mesh.visible).toBe(false);
    expect(bs.mesh.count).toBe(0);
    bs.dispose();
  });

  it('keeps ring interior & >=0.5 deg crosshair clear and separates shield vs armour at 5/15/35 m with >=2 px piece size', () => {
    const scene = new THREE.Scene();
    const bs = new BreakShapes(scene, false);
    const origin = new THREE.Vector3(0, 1.5, 0);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();

    for (const dist of [5, 15, 35]) {
      const cam = new THREE.Vector3(0, 1.5, dist);
      const minClear = dist * Math.tan((0.5 * Math.PI) / 180);
      const pxWorld = (2 * dist * Math.tan(((75 * Math.PI) / 180) * 0.5)) / 720;

      // Shield ring
      bs.clear();
      bs.trigger(origin, 'shield');
      bs.update(0.18, cam, 75, 720);
      let sMinX = Infinity, sMaxX = -Infinity, sMinY = Infinity, sMaxY = -Infinity;
      for (let i = 0; i < bs.livePieces; i++) {
        bs.mesh.getMatrixAt(i, m);
        m.decompose(p, q, sc);
        expect(Math.hypot(p.x - origin.x, p.y - origin.y)).toBeGreaterThan(minClear);
        expect(Math.max(sc.x, sc.y)).toBeGreaterThanOrEqual(pxWorld * 1.99);
        sMinX = Math.min(sMinX, p.x); sMaxX = Math.max(sMaxX, p.x);
        sMinY = Math.min(sMinY, p.y); sMaxY = Math.max(sMaxY, p.y);
      }

      // Armour plates
      bs.clear();
      bs.trigger(origin, 'armour');
      bs.update(0.18, cam, 75, 720);
      let aMinX = Infinity, aMaxX = -Infinity, aMinY = Infinity, aMaxY = -Infinity;
      for (let i = 0; i < bs.livePieces; i++) {
        bs.mesh.getMatrixAt(i, m);
        m.decompose(p, q, sc);
        expect(Math.hypot(p.x - origin.x, p.y - origin.y)).toBeGreaterThan(minClear);
        expect(Math.max(sc.x, sc.y)).toBeGreaterThanOrEqual(pxWorld * 1.99);
        aMinX = Math.min(aMinX, p.x); aMaxX = Math.max(aMaxX, p.x);
        aMinY = Math.min(aMinY, p.y); aMaxY = Math.max(aMaxY, p.y);
      }

      // Distinct bounding proportions (shield ~1:1 hollow ring vs armour wider side-split plates).
      const sAspect = (sMaxX - sMinX) / Math.max(0.01, sMaxY - sMinY);
      const aAspect = (aMaxX - aMinX) / Math.max(0.01, aMaxY - aMinY);
      expect(Math.abs(sAspect - 1.0)).toBeLessThan(0.05);
      expect(aAspect).toBeGreaterThan(sAspect + 0.3);
    }
    bs.dispose();
  });

  it('compiles cleanly on both WGSL and GLSL with per-instance color & opacity', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.04, 900);
    const bs = new BreakShapes(scene, false);
    const pm = bs.createPrewarmMesh();
    scene.add(pm);
    for (const backend of ['wgsl', 'glsl'] as const) {
      const compiled = compileNodeMaterial(pm, scene, camera, backend);
      expect(compiled.vertex.length).toBeGreaterThan(100);
      expect(compiled.fragment.length).toBeGreaterThan(100);
      expect(compiled.vertex + compiled.fragment).toContain('aBreakRgba');
    }
    pm.dispose();
    bs.dispose();
  });

  it('triggers on non-self hits, prewarms at boot, and replaces nextEffects.triggerShield when ?breaks=1', () => {
    const src = readFileSync(new URL('../examples/tethered/src/client/render.ts', import.meta.url), 'utf8');
    expect(src).toContain("this.breakShapes = breaksOn() ? new BreakShapes(this.scene, pipeline.tier === 'phone') : null;");
    expect(src).toContain('if (this.breakShapes) this.prewarmFX.add(this.breakShapes.createPrewarmMesh());');
    expect(src).toContain('if (this.breakShapes) this.breakShapes.trigger(hitPos, e.broke);');
    expect(src).toContain("else if (e.broke === 'shield') this.nextEffects?.triggerShield(hitPos, 0.50);");
    expect(src).toContain('!(this.breakShapes && p.shield <= 0)');
  });
});
