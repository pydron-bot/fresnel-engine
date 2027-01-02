import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { EffectsSystem } from '../src/vfx/effects';
import { FxKind, fxEmit } from '../src/vfx/fxParticles';
import { LensFlares } from '../src/vfx/lensFlares';
import { SfxVolumetricHero } from '../src/vfx/sfxVolumetric';
import type { LateLayerExtra } from '../src/vfx/effects';
import { readsOfCopy } from '../src/webgpu/post/bloomReads';
import { buildPost } from '../src/webgpu/post/post';
import { createWorldQuery } from '../src/webgpu/core/world';
import { DEFAULTS, PRESETS } from '../src/webgpu/core/features';
import { GAME_SETTING_OVERRIDES } from '../src/webgpu/game/gamePipeline';

// three's SMAANode loads its lookup textures through `Image`, which Node lacks: a stub that never loads.
(globalThis as { Image?: unknown }).Image ??= class { src = ''; onload: (() => void) | null = null; addEventListener(): void {} };

describe('Job 438 late-layer scene-colour and depth gating', () => {
  it('keeps depthBuffer enabled on Phone/Low/Medium (shader-book parity) and disables it on High/Ultra', () => {
    const phone = new EffectsSystem({ tier: 'phone' });
    const low = new EffectsSystem({ tier: 'low' });
    const med = new EffectsSystem({ tier: 'medium' });
    const high = new EffectsSystem({ tier: 'high' });
    const ultra = new EffectsSystem({ tier: 'ultra' });

    expect(phone.sceneColor).toBeNull();
    expect(phone.needsDepthBuffer).toBe(true);
    expect(low.needsDepthBuffer).toBe(true);
    expect(med.needsDepthBuffer).toBe(true);

    expect(high.sceneColor).not.toBeNull();
    expect(high.needsDepthBuffer).toBe(false);
    expect(ultra.sceneColor).not.toBeNull();
    expect(ultra.needsDepthBuffer).toBe(false);

    phone.dispose();
    low.dispose();
    med.dispose();
    high.dispose();
    ultra.dispose();
  });

  it('tracks live heat-haze particles via sceneColorNeeded so the HDR copy shrinks to 1x1 while idle', () => {
    const fx = new EffectsSystem({ tier: 'high' });
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
    cam.position.set(0, 2, 5);
    cam.lookAt(0, 1, 0);
    cam.updateMatrixWorld(true);

    expect(fx.sceneColorNeeded).toBe(false);

    const smoke = fxEmit();
    smoke.kind = FxKind.SMOKE;
    smoke.life = 2;
    fx.particles.emit(smoke);
    fx.particles.update(0.016, cam, 0.016);
    expect(fx.particles.drawnCount).toBe(1);
    expect(fx.sceneColorNeeded).toBe(false);

    const haze = fxEmit();
    haze.kind = FxKind.HAZE;
    haze.life = 0.5;
    fx.particles.emit(haze);
    fx.particles.update(0.016, cam, 0.032);
    expect(fx.particles.hazeCount).toBe(1);
    expect(fx.sceneColorNeeded).toBe(true);

    fx.particles.update(1.0, cam, 1.032);
    expect(fx.particles.hazeCount).toBe(0);
    expect(fx.sceneColorNeeded).toBe(false);

    fx.particles.emit(haze);
    fx.particles.update(0.016, cam, 1.048);
    expect(fx.sceneColorNeeded).toBe(true);
    fx.particles.clear();
    expect(fx.sceneColorNeeded).toBe(false);

    fx.dispose();
  });
});

describe('extras of a game\'s own in the late layer', () => {
  const extra = (more: Partial<LateLayerExtra> = {}): LateLayerExtra & { active: boolean } => ({
    active: true, drawCalls: 1, update() {}, forPrewarm: () => () => {}, clear() {}, dispose() {}, ...more,
  });

  it('one that says nothing gets a fresh picture while it is active; one that says no does not', () => {
    const fx = new EffectsSystem({ tier: 'high' });
    const silent = extra(), plain = extra({ sceneColorNeeded: false });
    fx.addExtra(plain);
    expect(fx.sceneColorNeeded).toBe(false);
    fx.addExtra(silent);
    expect(fx.sceneColorNeeded).toBe(true);
    silent.active = false;
    expect(fx.sceneColorNeeded).toBe(false);
    fx.addExtra(extra({ sceneColorNeeded: true }));
    expect(fx.sceneColorNeeded).toBe(true);
    fx.dispose();
  });

  it('the built-in ones never ask for it', () => {
    const fx = new EffectsSystem({ tier: 'high' });
    const flares = new LensFlares({ tier: 'high', sceneDepth: fx.sceneDepth }), hero = new SfxVolumetricHero({ sceneDepth: fx.sceneDepth });
    hero.trigger(0, 0, 0);
    expect(hero.active).toBe(true);
    fx.addExtra(hero, hero.mesh);
    Object.defineProperty(flares, 'active', { value: true });
    fx.addExtra(flares, flares.mesh);
    expect(fx.sceneColorNeeded).toBe(false);
    fx.dispose();
  });

  it('can have a depth buffer on every tier', () => {
    for (const tier of ['phone', 'high', 'ultra'] as const) {
      const fx = new EffectsSystem({ tier, depthBuffer: true });
      expect(fx.needsDepthBuffer, tier).toBe(true);
      fx.dispose();
    }
  });
});

/** Numbers with the node methods `readsOfCopy` uses. */
class Num {
  constructor(readonly v: number[]) {}
  private with(o: Num | number, f: (a: number, b: number) => number): Num {
    return new Num(this.v.map((a, i) => f(a, typeof o === 'number' ? o : o.v[o.v.length === 1 ? 0 : i])));
  }
  get x(): Num { return new Num([this.v[0]]); }
  get y(): Num { return new Num([this.v[1]]); }
  add(o: Num | number): Num { return this.with(o, (a, b) => a + b); }
  sub(o: Num | number): Num { return this.with(o, (a, b) => a - b); }
  mul(o: Num | number): Num { return this.with(o, (a, b) => a * b); }
  div(o: Num | number): Num { return this.with(o, (a, b) => a / b); }
  floor(): Num { return new Num(this.v.map(Math.floor)); }
  clamp(lo: number, hi: Num): Num { return this.with(hi, (a, b) => Math.min(Math.max(a, lo), b)); }
  toVar(): Num { return this; }
}

describe('bloom without the copy of the picture (`readsOfCopy`)', () => {
  const W = 9, H = 6, CAP = 60;
  /** A picture and its clamped copy read at a UV with a linear filter, clamped to the edge. */
  const linear = (at: (x: number, y: number) => number, u: number, v: number): number => {
    const px = u * W - 0.5, py = v * H - 0.5, x = Math.floor(px), y = Math.floor(py), fx = px - x, fy = py - y;
    const t = (i: number, j: number) => at(Math.min(W - 1, Math.max(0, i)), Math.min(H - 1, Math.max(0, j)));
    return (t(x, y) * (1 - fx) + t(x + 1, y) * fx) * (1 - fy) + (t(x, y + 1) * (1 - fx) + t(x + 1, y + 1) * fx) * fy;
  };
  const taps = [[-2, 2], [0, 2], [2, 2], [-1, 1], [1, 1], [-2, 0], [0, 0], [2, 0], [-1, -1], [1, -1], [-2, -2], [0, -2], [2, -2]] as const;
  const read = (picture: (x: number, y: number) => number, u: number, v: number) => {
    const middles: [number, number][] = [];
    const got = readsOfCopy((x: Num, y: Num) => {
      middles.push([x.v[0] * W - 0.5, y.v[0] * H - 0.5]);
      return new Num([Math.min(CAP, picture(Math.round(x.v[0] * W - 0.5), Math.round(y.v[0] * H - 0.5)))]);
    }, new Num([W, H]), new Num([u, v]), taps).map((n: Num) => n.v[0]);
    return { got, middles };
  };

  it('one pixel of 600 beside three of 1 counts as 60, not as 600', () => {
    const glint = (x: number, y: number) => (x === 4 && y === 3 ? 600 : 1);
    // On the corner between pixels 3, 4 and 2, 3, where a half-size level's taps are.
    const at = [4 / W, 3 / H] as const;
    expect(read(glint, ...at).got[6]).toBeCloseTo((60 + 1 + 1 + 1) / 4, 6);
    expect(Math.min(CAP, linear(glint, ...at))).toBe(60);
  });

  it('is the copy\'s linear read for every tap: between pixels, off them, and past the edges', () => {
    const picture = (x: number, y: number) => [0.2, 3, 600, 0, 59, 2000, 7][(x * 3 + y * 5) % 7];
    for (const [u, v] of [[4 / W, 3 / H], [0.5 / W, 0.5 / H], [0.013, 0.97], [0.61, 0.37], [1, 1], [0, 0.5]]) {
      const { got, middles } = read(picture, u, v);
      taps.forEach(([x, y], i) => {
        expect(got[i], `${u},${v} tap ${x},${y}`).toBeCloseTo(linear((a, b) => Math.min(CAP, picture(a, b)), u + x / W, v + y / H), 6);
      });
      // Each pixel is worked out once, in its middle.
      expect(middles).toHaveLength(36);
      for (const m of middles.flat()) expect(m).toBeCloseTo(Math.round(m), 6);
    }
  });

  it('is what High\'s chain reads its first level by, and only where the copy can be left out', () => {
    const taken = (preset: keyof typeof PRESETS, tier: 'phone' | 'high', more = {}) => {
      const fx = new EffectsSystem({ tier });
      const post = buildPost(createWorldQuery(), new THREE.WebGPURenderer({ canvas: { style: {}, addEventListener() {} } as never }), new THREE.Scene(), new THREE.PerspectiveCamera(),
        { ...DEFAULTS, ...PRESETS[preset], ...GAME_SETTING_OVERRIDES, aa: 'SMAA', fog: false, froxelFog: false, volumetric: false, clouds: 'off', ssr: false, contactShadows: false, dof: 'off', localTonemap: 'off', bloom: 'energy-conserving', ...more } as never,
        [], null, null, null, { bloomThreshold: true }, fx as never);
      const taps = !!(post.nodes.energyBloom as { sampleTaps?: unknown }).sampleTaps;
      post.dispose();
      fx.dispose();
      return taps;
    };
    expect(taken('High', 'high')).toBe(true);
    expect(taken('High', 'high', { fog: true })).toBe(false);
    expect(taken('Phone', 'phone')).toBe(false);
  });
});
