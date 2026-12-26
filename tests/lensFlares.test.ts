/**
 * `LensFlares` without a GPU: which lights glare and how strongly, where their quads go, how they come and go, how much
 * of the picture they cover, and both shaders on both renderers. (What hides a light is the GPU's work:
 * `scripts/lens-flares.mjs` looks at that in a browser.)
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { float, screenUV, texture } from 'three/tsl';
import { EffectsSystem } from '../src/vfx/effects';
import { FLARES, FLARE_TIERS, flareBeam, flareFalloff, flareRoom, flareShare, LensFlares, type FlareLight } from '../src/vfx/lensFlares';
import { compileNodeMaterial, wgslTextureBindings, wgslVertexInputs } from './fixtures/nodeShaders';

const FRAME = 1 / 60;

function camera(x = 0, y = 1.4, z = 0, aspect = 16 / 9): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(50, aspect, 0.1, 900);
  c.position.set(x, y, z);
  c.lookAt(x, y, z - 10);
  c.updateMatrixWorld();
  return c;
}

/** A headlight `d` metres ahead, shining back at the camera `turned` degrees off it. */
function headlight(key: unknown, d: number, turned = 0, x = 0): FlareLight {
  const a = (turned * Math.PI) / 180;
  return { key, kind: FLARES.headlight, x, y: 1.4, z: -d, dx: Math.sin(a), dy: 0, dz: Math.cos(a), level: 1, r: 1, g: 0.93, b: 0.8 };
}

const sun = (x: number, y: number, z: number, level = 1): FlareLight => ({ key: 'sun', kind: FLARES.sun, far: true, x, y, z, level, r: 1, g: 0.9, b: 0.7 });

function frame(f: LensFlares, cam: THREE.Camera, lights: FlareLight[], dt = FRAME): void {
  f.begin();
  for (const l of lights) f.offer(l);
  f.update(dt, cam);
}

const quads = (f: LensFlares) => Array.from({ length: f.drawn }, (_, i) => f.quadAt(i));
const glows = (f: LensFlares) => quads(f).filter((q) => q.shape === 0);

describe('how strong a light glares', () => {
  it('falls with distance: half at `half`, gone at `reach`, never up again', () => {
    expect(flareFalloff(0, 30, 150)).toBe(1);
    expect(flareFalloff(30, 30, 150)).toBeCloseTo(0.5, 5);
    expect(flareFalloff(150, 30, 150)).toBe(0);
    let last = 1;
    for (let d = 0; d <= 160; d += 2) {
      const s = flareFalloff(d, 30, 150);
      expect(s).toBeLessThanOrEqual(last);
      last = s;
    }
    expect(flareFalloff(1e6, Infinity, Infinity)).toBe(1);
  });

  it('is there only where the beam points: all of it head on, none from the side or behind', () => {
    const at = (deg: number) => flareBeam(Math.cos((deg * Math.PI) / 180), FLARES.headlight.beam);
    expect(at(0)).toBe(1);
    expect(at(4)).toBe(1);
    expect(at(15)).toBeGreaterThan(0.1);
    expect(at(15)).toBeLessThan(0.75);
    expect(at(40)).toBe(0);
    expect(at(180)).toBe(0);
    expect(flareBeam(-1, null)).toBe(1);
  });

  it('is nothing for a camera that looks down on the lamp', () => {
    const f = new LensFlares();
    const at = (deg: number) => f.strengthAt({ ...headlight('a', 0), y: 0, z: 0, kind: { ...FLARES.headlight, beam: null } }, { x: 0, y: 20 * Math.sin((deg * Math.PI) / 180), z: 20 * Math.cos((deg * Math.PI) / 180) });
    expect(at(5)).toBeGreaterThan(0.6);
    expect(at(24)).toBeLessThan(at(5));
    expect(at(40)).toBe(0);
    expect(at(90)).toBe(0);
  });

  it('carries less far in wet air, and glows wider there', () => {
    const cam = camera(), dry = new LensFlares(), wet = new LensFlares();
    wet.air = 1;
    const l = headlight('a', 60);
    expect(wet.strengthAt(l, cam.position)).toBeLessThan(dry.strengthAt(l, cam.position));
    frame(dry, cam, [headlight('a', 5)]);
    frame(wet, cam, [headlight('a', 5)]);
    expect(glows(wet)[0].h).toBeGreaterThan(glows(dry)[0].h);
  });
});

describe('where flares are drawn', () => {
  it('puts the glow on the light and the reflections on the line through the middle', () => {
    const f = new LensFlares(), cam = camera();
    const l = sun(0.2, 0.15, -1);
    frame(f, cam, [l]);
    const at = new THREE.Vector3(l.x, l.y, l.z).normalize().multiplyScalar(500).add(cam.position).project(cam);
    const [glow] = glows(f);
    expect(glow.x).toBeCloseTo(at.x, 4);
    expect(glow.y).toBeCloseTo(at.y, 4);
    const ghosts = quads(f).filter((q) => q.shape === 2);
    expect(ghosts.length).toBeGreaterThanOrEqual(2);
    expect(ghosts.length).toBeLessThanOrEqual(5);
    for (const g of ghosts) {
      expect(g.x * at.y - g.y * at.x).toBeCloseTo(0, 5);
      // Faint: a hundredth of the light, not a row of coloured discs.
      expect(Math.max(g.r, g.g, g.b)).toBeLessThan(0.03);
    }
  });

  it('keeps its size on the screen as the light comes nearer, and is round on any screen', () => {
    for (const aspect of [16 / 9, 2.16, 0.46]) {
      const f = new LensFlares(), cam = camera(0, 1.4, 0, aspect);
      frame(f, cam, [headlight('a', 8)]);
      const near = glows(f)[0].h;
      frame(f, cam, [headlight('a', 60)]);
      const far = glows(f)[0];
      expect(far.h / near).toBeGreaterThan(0.7);
      expect(far.h / near).toBeLessThanOrEqual(1);
      expect(far.w * aspect).toBeCloseTo(far.h, 4);
      expect(far.w).toBeLessThan(0.45);
    }
  });

  it('has nothing for lights behind the camera, and lets go little by little past the edge of the picture', () => {
    const f = new LensFlares(), cam = camera();
    frame(f, cam, [sun(0, 0.1, 1), { ...headlight('b', -5), kind: FLARES.lamp }]);
    expect(f.active).toBe(false);
    let last = Infinity;
    const edge = Math.tan((25 * Math.PI) / 180) * (16 / 9);
    for (let k = 0.8; k < 1.35; k += 0.05) {
      const g = new LensFlares();
      frame(g, cam, [sun(edge * k, 0, -1)]);
      const now = glows(g)[0]?.r ?? 0;
      expect(now).toBeLessThanOrEqual(last + 1e-6);
      last = now;
    }
    expect(last).toBe(0);
  });
});

describe('many lights', () => {
  it('draws the strongest, all in one draw', () => {
    const f = new LensFlares({ lights: 4 }), cam = camera();
    frame(f, cam, Array.from({ length: 40 }, (_, i) => headlight(i, 10 + i * 3, 0, (i % 5) - 2)));
    expect(glows(f).length).toBeLessThanOrEqual(4);
    expect(glows(f).length).toBeGreaterThan(1);
    const objects: THREE.Object3D[] = [];
    f.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) objects.push(o); });
    expect(objects).toEqual([f.mesh]);
  });

  it('lets a light in and out without a jump: at the strength of the first one left out it counts for nothing', () => {
    expect(flareShare(1, 1)).toBe(0);
    expect(flareShare(3, 1)).toBe(1);
    expect(flareShare(0.5, 0)).toBe(1);
    const f = new LensFlares({ lights: 3 }), cam = camera();
    const last = new Map<number, number>();
    let most = 0;
    // Six cars drive past each other for ten seconds.
    for (let t = 0; t < 10; t += FRAME) {
      frame(f, cam, Array.from({ length: 6 }, (_, i) => headlight(i, 30 + 22 * Math.sin(t * 0.7 + i), 0, i - 3)));
      const now = new Map(glows(f).map((q) => [q.slot, q.r]));
      if (t > 0) for (const slot of new Set([...now.keys(), ...last.keys()])) most = Math.max(most, Math.abs((now.get(slot) ?? 0) - (last.get(slot) ?? 0)));
      last.clear();
      for (const [k, v] of now) last.set(k, v);
    }
    expect(most).toBeLessThan(FLARES.headlight.glow * 0.1);
  });

  it('fades a light that is switched off within a fifth of a second, where it was', () => {
    const f = new LensFlares(), cam = camera();
    for (let i = 0; i < 10; i++) frame(f, cam, [headlight('a', 10)]);
    const before = glows(f)[0];
    frame(f, cam, []);
    const after = glows(f)[0];
    expect(after.r).toBeLessThan(before.r);
    expect(after.r).toBeGreaterThan(before.r * 0.5);
    expect(after.x).toBeCloseTo(before.x, 5);
    for (let i = 0; i < 18; i++) frame(f, cam, []);
    expect(glows(f)[0]?.r ?? 0).toBeLessThan(before.r * 0.05);
    for (let i = 0; i < 10; i++) frame(f, cam, []);
    expect(f.active).toBe(false);
  });

  it('never covers more of the picture than its level allows', () => {
    for (const tier of ['phone', 'high'] as const) {
      const f = new LensFlares({ tier }), cam = camera(0, 1.4, 0, 2.16);
      frame(f, cam, [sun(0.05, 0.05, -1), ...Array.from({ length: 30 }, (_, i) => headlight(i, 6 + i, 0, (i % 7) - 3))]);
      let area = 0;
      for (const q of quads(f)) area += Math.max(0, Math.min(1, q.x + q.w) - Math.max(-1, q.x - q.w)) * Math.max(0, Math.min(1, q.y + q.h) - Math.max(-1, q.y - q.h)) / 4;
      expect(area).toBeLessThanOrEqual(FLARE_TIERS[tier].cover + 1e-4);
      expect(f.coverage).toBeLessThanOrEqual(FLARE_TIERS[tier].cover);
    }
  });
});

describe('when they would cover too much', () => {
  it('the strongest keeps its size longest, and none jumps in size', () => {
    const cam = camera(0, 1.4, 0, 2.16), size = (n: number, far: number) => {
      const f = new LensFlares({ tier: 'phone', cover: 0.45 });
      frame(f, cam, [sun(0.05, 0.05, -1), ...Array.from({ length: n }, (_, i) => headlight(i, far + i, 0, i - 3))]);
      return glows(f);
    };
    const alone = size(0, 0)[0].h, [first, ...others] = size(6, 40);
    expect(first.h).toBeGreaterThan(alone * 0.75);
    expect(others[0].h).toBeLessThan(first.h);
    let last = 0;
    for (let d = 150; d > 6; d -= 0.5) {
      const now = size(5, d)[0].h;
      if (last) expect(Math.abs(now - last)).toBeLessThan(0.03);
      last = now;
    }
  });
});

describe('lights that are out of sight take no room', () => {
  const area = (f: LensFlares, seen: (slot: number) => number): number => quads(f).reduce((sum, q) => {
    if (seen(q.slot) <= 0.004) return sum;
    const k = f.sizeOf(q.slot, seen) / f.sizeOf(q.slot, () => 1);
    return sum + (Math.max(0, Math.min(1, q.x + q.w * k) - Math.max(-1, q.x - q.w * k)) * Math.max(0, Math.min(1, q.y + q.h * k) - Math.max(-1, q.y - q.h * k))) / 4;
  }, 0);

  it('one car in sight is as big beside nine hidden ones as alone', () => {
    const cam = camera(0, 1.4, 0, 2.16), alone = new LensFlares({ tier: 'phone' }), f = new LensFlares({ tier: 'phone' });
    frame(alone, cam, [headlight('me', 30)]);
    frame(f, cam, [headlight('me', 30), ...Array.from({ length: 9 }, (_, i) => headlight(i, 9 + i, 0, (i - 4) * 0.7))]);
    const mine = glows(f).find((q) => Math.abs(q.x) < 1e-6 && q.r === Math.min(...glows(f).map((g) => g.r)))!;
    expect(mine.h).toBeLessThan(glows(alone)[0].h * 0.95);
    const only = (slot: number) => (slot === mine.slot ? 1 : 0);
    expect((mine.h * f.sizeOf(mine.slot, only)) / f.sizeOf(mine.slot, () => 1)).toBeCloseTo(glows(alone)[0].h, 3);
  });

  it('whichever are in sight, they cover what the level allows and no more, and grow without a jump', () => {
    const cam = camera(0, 1.4, 0, 2.16), f = new LensFlares({ tier: 'phone' });
    frame(f, cam, [sun(0.3, 0.2, -1), ...Array.from({ length: 9 }, (_, i) => headlight(i, 7 + i * 2, 0, i - 4))]);
    const slots = [...new Set(quads(f).map((q) => q.slot))];
    expect(slots.length).toBe(10);
    for (let bits = 1; bits < 1024; bits += 7) expect(area(f, (s) => (bits >> slots.indexOf(s)) & 1)).toBeLessThanOrEqual(FLARE_TIERS.phone.cover * 1.02);
    let last = f.sizeOf(slots[1], () => 1);
    for (let left = 1; left >= 0; left -= 0.01) {
      const now = f.sizeOf(slots[1], (s) => (s === slots[1] ? 1 : left));
      expect(now).toBeGreaterThanOrEqual(last - 1e-6);
      expect(now - last).toBeLessThan(0.12);
      last = now;
    }
    expect(flareRoom([1, 2, 3, 4], 4)).toBe(1);
    expect(flareRoom([1, 2, 3, 4], 2.5)).toBeCloseTo(0.5, 6);
    expect(flareRoom([1, 2, 3, 4], 1)).toBe(0);
  });
});

describe('what a player and a game can ask for', () => {
  it('respects the strength, one camera without flares, and reduced motion', () => {
    const cam = camera(), other = camera();
    const f = new LensFlares();
    frame(f, cam, [sun(0.2, 0.1, -1)]);
    const full = glows(f)[0].r;
    f.strength = 0.5;
    frame(f, cam, [sun(0.2, 0.1, -1)]);
    expect(glows(f)[0].r).toBeCloseTo(full / 2, 5);
    f.strength = 1;
    f.setCameraStrength(other, 0);
    frame(f, other, [sun(0.2, 0.1, -1)]);
    expect(f.active).toBe(false);
    frame(f, cam, [sun(0.2, 0.1, -1)]);
    expect(f.active).toBe(true);
    f.calm = true;
    frame(f, cam, [sun(0.2, 0.1, -1)]);
    expect(quads(f).every((q) => q.shape !== 2)).toBe(true);
    f.strength = 0;
    frame(f, cam, [sun(0.2, 0.1, -1)]);
    expect(f.active).toBe(false);
  });

  it('is drawn for a prewarm frame and put back', () => {
    const f = new LensFlares();
    const undo = f.forPrewarm();
    expect(f.mesh.visible).toBe(true);
    expect((f.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(1);
    undo();
    expect(f.mesh.visible).toBe(false);
    expect((f.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(0);
  });

  it('lives in the effects layer beside the explosions', () => {
    const fx = new EffectsSystem({ tier: 'phone' });
    const f = new LensFlares({ tier: 'phone', sceneDepth: fx.sceneDepth });
    fx.addExtra(f, f.mesh);
    const cam = camera();
    fx.update(FRAME, cam);
    expect(fx.active).toBe(false);
    f.offer(headlight('a', 10));
    fx.update(FRAME, cam);
    expect(fx.active).toBe(true);
    fx.dispose();
    expect(f.mesh.parent).toBe(null);
  });
});

describe('its shaders', () => {
  it('read the drawn clouds where the layer has them, for lights in the sky', () => {
    const depth = texture(new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType), screenUV);
    const fx = new EffectsSystem({ tier: 'high' }), cam = camera();
    expect(new LensFlares({}).sceneClouds).toBeTruthy();
    expect(new LensFlares({ sceneDepth: fx.sceneDepth }).sceneClouds).toBeUndefined();
    const f = new LensFlares({ sceneDepth: depth, sceneClouds: fx.sceneClouds });
    const look = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), (f as unknown as { stripMaterial: THREE.Material }).stripMaterial);
    const scene = new THREE.Scene().add(look);
    for (const backend of ['wgsl', 'glsl'] as const) expect(compileNodeMaterial(look, scene, cam, backend).fragment.length).toBeGreaterThan(200);
    expect(wgslTextureBindings(compileNodeMaterial(look, scene, cam, 'wgsl').fragment)).toBe(2);
    fx.dispose();
  });

  for (const sky of [false, true]) {
    it(`build for both renderers (the sky's clouds ${sky ? 'count' : 'left out'})`, () => {
      // (In Node a float texture stands in for the depth texture, as in vfxEffects.test.ts.)
      const depth = texture(new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType), screenUV);
      const f = new LensFlares({ sceneDepth: depth, sky: sky ? (to) => float(to.y) : null });
      f.forPrewarm();
      const cam = camera();
      const look = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), (f as unknown as { stripMaterial: THREE.Material }).stripMaterial);
      const scene = new THREE.Scene().add(look);
      for (const backend of ['wgsl', 'glsl'] as const) {
        const flare = compileNodeMaterial(f.mesh, f.scene, cam, backend);
        const strip = compileNodeMaterial(look, scene, cam, backend);
        expect(flare.fragment).not.toMatch(/velocity/i);
        expect(strip.fragment.length).toBeGreaterThan(200);
        if (backend !== 'wgsl') continue;
        expect(wgslVertexInputs(flare.vertex)).toBeLessThanOrEqual(8);
        // The glare itself reads no picture.
        expect(wgslTextureBindings(flare.fragment)).toBe(0);
        expect(wgslTextureBindings(strip.fragment)).toBe(1);
      }
      const m = f.mesh.material as THREE.MeshBasicNodeMaterial;
      expect([m.blending, m.blendSrc, m.blendDst, m.depthTest, m.depthWrite, m.toneMapped]).toEqual([THREE.CustomBlending, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor, false, false, false]);
      f.dispose();
    });
  }
});
