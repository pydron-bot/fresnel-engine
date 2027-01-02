import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { EffectsSystem } from '../src/vfx/effects';
import { FxKind, fxEmit } from '../src/vfx/fxParticles';
import { LensFlares } from '../src/vfx/lensFlares';
import { SfxVolumetricHero } from '../src/vfx/sfxVolumetric';
import type { LateLayerExtra } from '../src/vfx/effects';
import { buildPost, type PostFrame } from '../src/webgpu/post/post';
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

describe('the late layer\'s copy of the picture', () => {
  /** How wide High's copy is drawn while no effect asks for it, and while one does. */
  const widths = (more = {}): number[] => {
    const fx = new EffectsSystem({ tier: 'high' });
    let asked = false;
    Object.defineProperty(fx, 'sceneColorNeeded', { get: () => asked });
    const post = buildPost(createWorldQuery(), new THREE.WebGPURenderer({ canvas: { style: {}, addEventListener() {} } as never }), new THREE.Scene(), new THREE.PerspectiveCamera(),
      { ...DEFAULTS, ...PRESETS.High, ...GAME_SETTING_OVERRIDES, aa: 'SMAA', fog: false, farFog: false, froxelFog: false, volumetric: false, clouds: 'off', ssr: false, contactShadows: false, motionBlur: false, godrays: false, horizonHaze: false, dof: 'off', localTonemap: 'off', bloom: 'energy-conserving', ...more } as never,
      [], null, null, null, { bloomThreshold: true }, fx as never);
    post.warmedUp();
    const copy = (fx.sceneColor as unknown as { value: { renderTarget: THREE.RenderTarget } }).value.renderTarget;
    copy.setSize(640, 360);
    const got = [false, true].map((ask) => {
      asked = ask;
      post.update({ dt: 1 / 60, time: 0, focus: 20, night: 0, sunDir: new THREE.Vector3(0, 1, 0), sunColor: new THREE.Color(1, 1, 1), motionBlurStrength: 0, smokeOn: false } as unknown as PostFrame);
      return copy.viewport.width;
    });
    post.dispose();
    fx.dispose();
    return got;
  };

  it('is whole while bloom reads it, also when no effect asks', () => {
    expect(widths()).toEqual([640, 640]);
  });

  it('is one pixel when neither bloom nor an effect reads it', () => {
    expect(widths({ bloom: 'off' })).toEqual([1, 640]);
  });

  it('is one pixel when bloom draws a copy of its own, as local tone mapping has it', () => {
    expect(widths({ localTonemap: 'post (log-bilateral)' })).toEqual([1, 640]);
  });
});
