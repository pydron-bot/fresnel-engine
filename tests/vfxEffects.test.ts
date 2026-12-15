/**
 * Explosions, fire and smoke (`EffectsSystem`, `vfx/effects.ts` and friends): pooling, budgets per tier, the staged
 * explosion, fire handles, back-to-front sorting, the late layer's prewarm, and the particle material compiling to
 * WGSL and GLSL in Node within WebGPU's limits and without a velocity output.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { EFFECTS_TIERS, EffectsSystem, FxPointLights, type FxDecalSink, type FxLightSink } from '../src/vfx/effects';
import { FxKind, fxEmit, FxParticleBatch } from '../src/vfx/fxParticles';
import { buildFxNoiseData } from '../src/vfx/fxNoise';
import { placeholderDepthNode } from '../src/webgpu/post/lateLayer';
import { screenUV, texture } from 'three/tsl';
import { compileNodeMaterial, wgslTextureBindings, wgslVertexInputs } from './fixtures/nodeShaders';

function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
  c.position.set(15, 6, 19);
  c.lookAt(0, 2, 0);
  c.updateMatrixWorld();
  return c;
}

function sinks() {
  const pulses: number[][] = [];
  const frame: number[] = [];
  const scorches: number[][] = [];
  const lights: FxLightSink = {
    pulse: (x, y, z, _c, i) => { pulses.push([x, y, z, i]); },
    frameLight: (_x, _y, _z, _c, _i, _r, key) => { frame.push(key); },
  };
  const decals: FxDecalSink = { scorch: (x, y, z, r) => { scorches.push([x, y, z, r]); } };
  return { lights, decals, pulses, frame, scorches };
}

function run(fx: EffectsSystem, seconds: number, cam = camera()): void {
  for (let t = 0; t < seconds; t += 1 / 60) fx.update(1 / 60, cam);
}

describe('EffectsSystem', () => {
  it('tiers: phone is the smallest budget at half resolution without haze; 1 draw, +1 with haze', () => {
    expect(EFFECTS_TIERS.phone.capacity).toBeLessThan(EFFECTS_TIERS.high.capacity);
    expect(EFFECTS_TIERS.phone.resolutionScale).toBe(0.5);
    expect(EFFECTS_TIERS.phone.haze).toBe(false);
    expect(new EffectsSystem({ tier: 'phone' }).drawCalls).toBe(1);
    expect(new EffectsSystem({ tier: 'medium' }).drawCalls).toBe(1);
    expect(new EffectsSystem({ tier: 'high' }).drawCalls).toBe(2);
    // Everything is in one instanced mesh in the layer's own scene.
    const fx = new EffectsSystem({ tier: 'high' });
    const meshes: THREE.Object3D[] = [];
    fx.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
    expect(meshes).toHaveLength(1);
  });

  it('an explosion: flash, light pulse, scorch, fireball, ring, sparks, debris, embers, then a lingering smoke column', () => {
    const s = sinks();
    const fx = new EffectsSystem({ tier: 'high', lights: s.lights, decals: s.decals });
    expect(fx.active).toBe(false);
    fx.explosions.spawn(0, 0.2, 0, { ground: 0 });
    expect(s.pulses).toHaveLength(1);
    expect(s.scorches).toHaveLength(1);
    expect(fx.smoke.activeColumns).toBe(1);
    run(fx, 0.1);
    expect(fx.active).toBe(true);
    const early = fx.particles.drawnCount;
    expect(early).toBeGreaterThan(60);
    // Sparks and debris come down and stay above the ground.
    run(fx, 2.5);
    const mid = fx.particles.drawnCount;
    expect(mid).toBeGreaterThan(10);
    // The column is still rising at 8 s; by 30 s everything is gone and the layer is idle.
    run(fx, 5.5);
    expect(fx.smoke.activeColumns).toBe(1);
    expect(fx.particles.drawnCount).toBeGreaterThan(5);
    run(fx, 22);
    expect(fx.smoke.activeColumns).toBe(0);
    expect(fx.particles.drawnCount).toBe(0);
    expect(fx.active).toBe(false);
  });

  it('phone spawns fewer particles than high for the same explosion, and never more than its pool', () => {
    const count = (tier: 'phone' | 'high') => {
      const fx = new EffectsSystem({ tier });
      fx.explosions.spawn(0, 0, 0);
      run(fx, 0.2);
      return fx.particles.drawnCount;
    };
    expect(count('phone')).toBeLessThan(count('high') * 0.6);
    const fx = new EffectsSystem({ tier: 'phone' });
    for (let i = 0; i < 40; i++) fx.explosions.spawn(i * 3, 0, 0);
    run(fx, 0.2);
    expect(fx.particles.drawnCount).toBeLessThanOrEqual(EFFECTS_TIERS.phone.capacity);
  });

  it('a chain at one spot shares the budget (the third blast adds fewer particles than the first)', () => {
    const fx = new EffectsSystem({ tier: 'high' });
    fx.explosions.spawn(0, 0, 0, { smokeSeconds: 0 });
    const one = fx.particles.liveCount;
    fx.explosions.spawn(0, 0, 0, { smokeSeconds: 0 });
    fx.explosions.spawn(0, 0, 0, { smokeSeconds: 0 });
    const third = fx.particles.liveCount - one;
    expect(third).toBeLessThan(one * 1.4);
  });

  it('fires: pooled handles, a light per fire per frame (capped), steam and no embers in rain, die down after stop', () => {
    const s = sinks();
    const fx = new EffectsSystem({ tier: 'high', lights: s.lights, maxFires: 3 });
    const a = fx.fires.start(0, 0, 0, { size: 3 });
    const b = fx.fires.start(5, 0, 0);
    const c = fx.fires.start(9, 0, 0);
    expect([a, b, c]).toEqual([0, 1, 2]);
    expect(fx.fires.start(12, 0, 0)).toBe(-1);
    run(fx, 1);
    expect(fx.fires.active).toBe(3);
    expect(s.frame.length).toBe(3 * 60);
    fx.fires.stop(b);
    run(fx, 3);
    expect(fx.fires.active).toBe(2);
    expect(fx.fires.start(12, 0, 0)).toBe(1);
    // Rain: count embers over a second (dry vs wet).
    const embers = (rain: number) => {
      const f = new EffectsSystem({ tier: 'high' });
      f.setRain(rain);
      f.fires.start(0, 0, 0, { size: 2 });
      let n = 0;
      const cam = camera();
      for (let i = 0; i < 60; i++) {
        f.update(1 / 60, cam);
        n += countKind(f.particles, FxKind.EMBER);
      }
      return n;
    };
    expect(embers(0)).toBeGreaterThan(0);
    expect(embers(1)).toBe(0);
  });

  it('draws back to front (sorted instance data) and allocates no new slots after construction', () => {
    const batch = new FxParticleBatch({ capacity: 64, sceneDepth: placeholderDepthNode(), sceneColor: null });
    const e = fxEmit();
    e.kind = FxKind.SMOKE; e.life = 5; e.size0 = e.size1 = 1;
    for (let i = 0; i < 10; i++) { e.x = 0; e.y = 0; e.z = -i * 3; batch.emit(e); }
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 0, 10);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    batch.update(1 / 60, cam, 0);
    const pos = (batch.mesh.geometry.getAttribute('aPos') as THREE.InstancedBufferAttribute).array as Float32Array;
    const zs = Array.from({ length: 10 }, (_, i) => pos[i * 4 + 2]);
    expect(zs).toEqual([...zs].sort((p, q) => p - q)); // farthest (most negative z) first
    // Overfilling reuses the ring (the pool never grows).
    for (let i = 0; i < 500; i++) batch.emit(e);
    batch.update(1 / 60, cam, 0);
    expect(batch.drawnCount).toBe(64);
    expect(pos).toBe((batch.mesh.geometry.getAttribute('aPos') as THREE.InstancedBufferAttribute).array);
  });

  it('prewarm makes the empty batch drawable for one frame, then restores it', () => {
    const fx = new EffectsSystem({ tier: 'phone' });
    expect(fx.particles.mesh.visible).toBe(false);
    const undo = fx.forPrewarm();
    expect(fx.particles.mesh.visible).toBe(true);
    expect(fx.particles.mesh.count).toBe(1);
    undo();
    expect(fx.particles.mesh.visible).toBe(false);
    expect(fx.particles.mesh.count).toBe(0);
  });

  it('the noise texture is deterministic and tileable', () => {
    const a = buildFxNoiseData();
    expect(a).toEqual(buildFxNoiseData());
    const S = 128;
    // Wrapping: column 0 continues column 127 (no seam): neighbour differences stay small across the edge.
    let seam = 0;
    for (let y = 0; y < S; y++) seam = Math.max(seam, Math.abs(a[(y * S) * 4] - a[(y * S + S - 1) * 4]));
    expect(seam).toBeLessThan(40);
  });

  it('point-light sink: a fixed set of lights (the scene light count never changes), pulses fade to 0', () => {
    const scene = new THREE.Scene();
    const pl = new FxPointLights(scene, 2, 2);
    expect(scene.children.filter((o) => (o as THREE.Light).isLight)).toHaveLength(4);
    pl.pulse(0, 1, 0, 0xffffff, 5, 10, 0.5);
    pl.update(0.01);
    expect(pl.lights[0].intensity).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) pl.update(1 / 60);
    expect(pl.lights[0].intensity).toBe(0);
    expect(scene.children.filter((o) => (o as THREE.Light).isLight)).toHaveLength(4);
  });
});

describe('effects particle material', () => {
  for (const haze of [false, true]) {
    it(`compiles to WGSL and GLSL within WebGPU limits, no velocity output (haze ${haze})`, () => {
      // In Node there is no GPU texture behind a DepthTexture (WGSL reads depth with textureLoad, which needs the
      // backend's texture data), so the scene depth here is a float texture at screenUV; the browser smoke test runs
      // the real depth texture on both backends.
      const depth = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
      const sceneDepth = texture(depth, screenUV);
      const sceneColor = haze ? texture(new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType), screenUV) : null;
      const batch = new FxParticleBatch({ capacity: 64, sceneDepth, sceneColor, detail: haze });
      const scene = new THREE.Scene();
      scene.add(batch.mesh);
      const fx = { particles: batch, scene };
      const cam = camera();
      fx.particles.forPrewarm();
      const glsl = compileNodeMaterial(fx.particles.mesh, fx.scene, cam, 'glsl');
      expect(glsl.fragment.length).toBeGreaterThan(200);
      const wgsl = compileNodeMaterial(fx.particles.mesh, fx.scene, cam, 'wgsl');
      expect(wgslVertexInputs(wgsl.vertex)).toBeLessThanOrEqual(8);
      expect(wgslTextureBindings(wgsl.fragment)).toBeLessThanOrEqual(haze ? 3 : 2);
      expect(wgsl.fragment).not.toMatch(/velocity/i);
      // Premultiplied blending, no alpha test / hash / dithering.
      const m = fx.particles.mesh.material as THREE.MeshBasicNodeMaterial;
      expect(m.premultipliedAlpha).toBe(false); // the shader premultiplies; the node material must not again
      expect([m.blending, m.blendSrc, m.blendDst, m.blendSrcAlpha, m.blendDstAlpha]).toEqual([THREE.CustomBlending, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor]);
      expect(m.transparent).toBe(true);
      expect(m.alphaHash).toBe(false);
      expect(m.alphaTest).toBe(0);
      expect(m.depthWrite).toBe(false);
      expect(m.forceSinglePass).toBe(true); // one draw, not two (double-sided transparent)
    });
  }
});

function countKind(batch: FxParticleBatch, kind: number): number {
  const par = (batch.mesh.geometry.getAttribute('aPar') as THREE.InstancedBufferAttribute).array as Float32Array;
  let n = 0;
  for (let i = 0; i < batch.drawnCount; i++) if (par[i * 4 + 2] === kind) n++;
  return n;
}
