import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  EffectsSystem,
  SFX_FLIPBOOK_KINDS,
  SFX_FLIPBOOK_SPECS,
  SFXLAB_NOISE_SEED,
  SFXLAB_NOISE_SIZE,
  SfxFlipbookLayer,
  SfxVolumetricHero,
  computeFlipbookCellUv,
  computeFlipbookFrame,
  flipbookCellSizeForTier,
  generateSfxLabNoiseBytes,
  placeholderDepthNode,
} from '../src/index';

describe('SFX Lab spike (Option A flipbooks & Option B volumetric)', () => {
  it('generates the exact 64^3 xorshift32 noise volume matching sfxlab src/render.rs', () => {
    const bytes = generateSfxLabNoiseBytes();
    expect(bytes.length).toBe(SFXLAB_NOISE_SIZE ** 3);
    expect(bytes.length).toBe(262_144);

    // Independent Rust xorshift32 reference check for the first 8 bytes
    let s = SFXLAB_NOISE_SEED >>> 0;
    const expected: number[] = [];
    for (let i = 0; i < 8; i++) {
      s = (s ^ ((s << 13) >>> 0)) >>> 0;
      s = (s ^ (s >>> 17)) >>> 0;
      s = (s ^ ((s << 5) >>> 0)) >>> 0;
      expected.push((s >>> 24) & 0xff);
    }
    expect(Array.from(bytes.subarray(0, 8))).toEqual(expected);

    // Verify mean is close to 127.5 (uniform R8 distribution)
    let sum = 0;
    for (let i = 0; i < bytes.length; i++) sum += bytes[i];
    const mean = sum / bytes.length;
    expect(mean).toBeGreaterThan(125);
    expect(mean).toBeLessThan(130);
  });

  it('computes flipbook frame blending for both looping and one-shot effects', () => {
    // Looping wraps cleanly from frame 63 -> frame 0
    const wrap = computeFlipbookFrame(63.25 / 32, 32, 64, true);
    expect(wrap.frameA).toBe(63);
    expect(wrap.frameB).toBe(0);
    expect(wrap.blend).toBeCloseTo(0.25, 6);
    expect(wrap.done).toBe(false);

    // One-shot interpolates mid-flight and marks done past end
    const mid = computeFlipbookFrame(10.6 / 40, 40, 64, false);
    expect(mid.frameA).toBe(10);
    expect(mid.frameB).toBe(11);
    expect(mid.blend).toBeCloseTo(0.6, 6);
    expect(mid.done).toBe(false);

    const end = computeFlipbookFrame(65 / 40, 40, 64, false);
    expect(end.frameA).toBe(63);
    expect(end.frameB).toBe(63);
    expect(end.done).toBe(true);
  });

  it('maps 8x8 flipbook cell UVs top-to-bottom for flipY=true textures', () => {
    expect(computeFlipbookCellUv(0, 8, 8)).toEqual([0, 0.875, 0.125, 0.125]);
    expect(computeFlipbookCellUv(7, 8, 8)).toEqual([0.875, 0.875, 0.125, 0.125]);
    expect(computeFlipbookCellUv(63, 8, 8)).toEqual([0.875, 0, 0.125, 0.125]);
  });

  it('selects 128px cells for phone/low/medium and 256px for high/ultra', () => {
    expect(flipbookCellSizeForTier('phone')).toBe(128);
    expect(flipbookCellSizeForTier('low')).toBe(128);
    expect(flipbookCellSizeForTier('medium')).toBe(128);
    expect(flipbookCellSizeForTier('high')).toBe(256);
    expect(flipbookCellSizeForTier('ultra')).toBe(256);
  });

  it('SfxFlipbookLayer uses 0 draws when idle, 1 draw per active kind, and prewarms cleanly', () => {
    const layer = new SfxFlipbookLayer({ sceneDepth: placeholderDepthNode(), tier: 'phone' });
    const cam = new THREE.PerspectiveCamera(50, 1.6, 0.1, 100);
    cam.position.set(0, 5, 15);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();

    expect(SFX_FLIPBOOK_KINDS.length).toBe(6);
    expect(Object.keys(SFX_FLIPBOOK_SPECS).length).toBe(6);
    expect(layer.activeCount).toBe(0);
    expect(layer.activeDrawCalls).toBe(0);

    // Prewarm toggles meshes visible temporarily then restores
    const undo = layer.forPrewarm();
    undo();
    expect(layer.activeDrawCalls).toBe(0);

    // Spawn 5 burning fires -> still 1 draw call!
    const handles: number[] = [];
    for (let i = 0; i < 5; i++) handles.push(layer.spawn('burning', i * 3, 0, 0));
    layer.update(0.016, cam);
    expect(layer.activeCount).toBe(5);
    expect(layer.activeDrawCalls).toBe(1);

    // Add an explosion -> 6 instances, 2 draw calls
    layer.spawn('explosion', 0, 0, 0);
    layer.update(0.016, cam);
    expect(layer.activeCount).toBe(6);
    expect(layer.activeDrawCalls).toBe(2);

    // Stop one burning fire and advance past fadeout (0.4s)
    layer.stop(handles[0]);
    layer.update(0.45, cam);
    expect(layer.activeCount).toBe(5);

    layer.clear();
    expect(layer.activeCount).toBe(0);
    expect(layer.activeDrawCalls).toBe(0);
    layer.dispose();
  });

  it('integrates SfxFlipbookLayer and SfxVolumetricHero into EffectsSystem LateLayer', () => {
    const fx = new EffectsSystem({ tier: 'high', flipbooks: true });
    const vol = new SfxVolumetricHero({ sceneDepth: fx.sceneDepth, steps: 32, scale: 9 });
    fx.addExtra(vol, vol.mesh);

    const cam = new THREE.PerspectiveCamera(50, 1.6, 0.1, 100);
    cam.position.set(0, 5, 15);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();

    expect(fx.active).toBe(false);
    vol.trigger(0, 0, 0, { loop: false });
    fx.update(0.1, cam);
    expect(fx.active).toBe(true);
    expect(vol.active).toBe(true);

    // One-shot volumetric finishes after ~1.57s (1 / 0.637)
    fx.update(2.0, cam);
    expect(vol.active).toBe(false);
    expect(fx.active).toBe(false);

    const undo = fx.forPrewarm();
    expect(vol.mesh.visible).toBe(true);
    undo();
    expect(vol.mesh.visible).toBe(false);

    fx.dispose();
  });
});
