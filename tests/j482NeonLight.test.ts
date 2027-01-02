import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setHeadlightMode, worldLight } from '../src/world/worldLight';
import { CarHeadlights } from '../examples/curbside-city/carHeadlights';
import { buildCityNeon } from '../examples/curbside-city/cityNeon';
import { AWNING_DEPTH, AWNING_HEIGHT } from '../examples/curbside-city/cityPlan';
import { PowerGridController } from '../examples/curbside-city/powerGrid';
import {
  NEON_HALO_FADE,
  NEON_HIGH_COUNT,
  NEON_SLOTS,
  NEON_ULTRA_COUNT,
  NeonLightSlots,
  NeonLights,
  evalNeonHaloScale,
  evalNeonLight,
  extractNeonLightSources,
  neonLightCap,
  type NeonLightSource,
} from '../examples/curbside-city/neonLights';
import type { CityMapFile } from '../src/kits/urban/index';
import { compileNodeMaterial } from './fixtures/nodeShaders';

afterEach(() => {
  vi.unstubAllGlobals();
  setHeadlightMode('off');
  worldLight.night.value = 0;
  worldLight.headlightActive.value = 0;
});

const src = (id: number, x: number, y: number, z: number, length = 6, r = 1, g = 0.05, b = 0.3): NeonLightSource => ({
  id, x, y, z, length, reach: 15.1, r, g, b,
});

function hasNodeName(root: unknown, needle: string, seen = new Set<unknown>()): boolean {
  if (!root || typeof root !== 'object' || seen.has(root)) return false;
  seen.add(root);
  const rec = root as Record<string, unknown>;
  if (typeof rec.name === 'string' && rec.name.includes(needle)) return true;
  if (typeof rec.type === 'string' && rec.type.includes(needle)) return true;
  if (typeof rec.getNodeType === 'function' && rec.toString().includes(needle)) return true;
  for (const val of Object.values(rec)) {
    if (Array.isArray(val)) {
      for (const item of val) if (hasNodeName(item, needle, seen)) return true;
    } else if (val && typeof val === 'object' && !(val as THREE.Object3D).isObject3D && !(val as THREE.Texture).isTexture) {
      if (hasNodeName(val, needle, seen)) return true;
    }
  }
  return false;
}

describe('Job 482 deferred neon lights (?neonLight=1)', () => {
  it('unpacks CityNeon.sources and filters invalid or completely dark entries', () => {
    const packed = new Float32Array([
      10, 20, 2.4, 6, 1, 0.1, 0.2,
      30, 40, 2.4, 20, 0.02, 0.8, 1,
      5, 5, 2.4, 4, 0, 0, 0,
      Number.NaN, 0, 2.4, 4, 1, 1, 1,
      1, 2, 3,
    ]);
    const out = extractNeonLightSources(packed);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: 0, x: 10, z: 20, length: 6, r: 1 });
    expect(out[0].y).toBeCloseTo(2.4, 5);
    expect(out[0].g).toBeCloseTo(0.1, 5);
    expect(out[0].b).toBeCloseTo(0.2, 5);
    expect(out[0].reach).toBeCloseTo(15.1, 4);
    expect(out[1]).toMatchObject({ id: 1, x: 30, z: 40, reach: 24 });
    expect(out[1].y).toBeCloseTo(2.4, 5);
    expect(extractNeonLightSources(null)).toEqual([]);
  });

  it('caps active lights at 4 on High, 8 on Ultra, and 0 on Phone/Low/Medium', () => {
    expect(neonLightCap('phone')).toBe(0);
    expect(neonLightCap('low')).toBe(0);
    expect(neonLightCap('medium')).toBe(0);
    expect(neonLightCap('high')).toBe(NEON_HIGH_COUNT);
    expect(neonLightCap('ultra')).toBe(NEON_ULTRA_COUNT);
    expect(NEON_HIGH_COUNT).toBe(4);
    expect(NEON_ULTRA_COUNT).toBe(8);
    expect(NEON_SLOTS).toBe(8);

    const sources = Array.from({ length: 12 }, (_, i) => src(i, (i + 1) * 3, 2.4, 0));
    const slots = new NeonLightSlots();
    slots.setSources(sources);

    slots.setCap(neonLightCap('high'));
    expect(slots.update(0, 0, 0, 0.5, 1)).toBe(4);
    expect(slots.slots.slice(0, 4).map((s) => s.id)).toEqual([0, 1, 2, 3]);
    expect(slots.slots.slice(4).every((s) => s.id === -1 && s.weight === 0)).toBe(true);

    slots.setCap(neonLightCap('ultra'));
    expect(slots.update(0, 0, 0, 0.5, 1)).toBe(8);
    expect(slots.slots.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);

    slots.setCap(neonLightCap('medium'));
    expect(slots.update(0, 0, 0, 0.5, 1)).toBe(0);
    expect(slots.slots.every((s) => s.id === -1 && s.weight === 0)).toBe(true);
  });

  it('prefers street-level shopfront signs over tall rooftop neon overhead', () => {
    const slots = new NeonLightSlots();
    slots.setCap(1);
    slots.setSources([
      src(0, 0, 32, 0), // skyscraper roof directly above
      src(1, 8, 2.4, 0), // shopfront awning across the sidewalk
    ]);
    expect(slots.update(0, 0, 0, 0.5, 1)).toBe(1);
    expect(slots.slots[0].id).toBe(1);
  });

  it('keeps the same light with hysteresis when standing or jittering between two equidistant signs', () => {
    const slots = new NeonLightSlots();
    slots.setCap(1);
    slots.setSources([
      src(10, -10, 2.4, 0),
      src(20, 10, 2.4, 0),
    ]);

    slots.update(-0.1, 0, 0, 0.5, 1);
    expect(slots.slots[0].id).toBe(10);
    expect(slots.slots[0].weight).toBe(1);

    // Jitter back and forth around the midpoint x = 0 for 100 frames: never swap or dip weight.
    for (let i = 0; i < 100; i++) {
      const x = i % 2 === 0 ? 0.6 : -0.6;
      slots.update(x, 0, 0, 1 / 60, 1);
      expect(slots.slots[0].id).toBe(10);
      expect(slots.slots[0].weight).toBe(1);
    }

    // Walk decisively closer to sign 20: sign 10 fades out first, never jumping directly to sign 20 at weight 1.
    slots.update(3.5, 0, 0, 0.08, 1);
    expect(slots.slots[0].id).toBe(10);
    expect(slots.slots[0].weight).toBeLessThan(1);
    expect(slots.slots[0].weight).toBeGreaterThan(0);

    for (let i = 0; i < 8; i++) slots.update(3.5, 0, 0, 0.08, 1);
    expect(slots.slots[0].id).toBe(20);
    expect(slots.slots[0].weight).toBeGreaterThan(0.5);
  });

  it('fades light contribution smoothly to 0 during power-grid blackouts while keeping generator blocks lit', () => {
    const grid = new PowerGridController({
      syncWorld: false,
      areas: [{ id: 'downtown', name: 'DOWNTOWN', poly: [[-100, -100], [100, -100], [100, 100], [-100, 100]] }],
      // Cell center for (20, 20) in the 24x24 46 m grid is (23, 23).
      generators: [{ id: 'hospital', x: 23, z: 23, radius: 20 }],
    });
    const slots = new NeonLightSlots();
    slots.setCap(2);
    slots.setSources([
      src(0, -23, 2.4, -23), // normal grid block
      src(1, 23, 2.4, 23), // hospital generator block
    ]);
    const powerOf = (x: number, z: number) => grid.powerValueAt(x, z);

    expect(slots.update(0, 0, 0, 0.5, 1, powerOf)).toBe(2);
    expect(slots.slots[0].weight * slots.slots[0].power).toBe(1);
    expect(slots.slots[1].weight * slots.slots[1].power).toBe(1);

    grid.failDistrict('downtown', -23, -23, 80);
    for (let i = 0; i < 80; i++) {
      grid.step(0.1);
      slots.update(0, 0, 0, 0.1, 1, powerOf);
    }
    const normalSlot = slots.slots.find((s) => s.id === 0);
    const genSlot = slots.slots.find((s) => s.id === 1);
    expect(normalSlot).toBeUndefined();
    expect(genSlot).toBeDefined();
    expect(genSlot!.weight * genSlot!.power).toBe(1);

    // Instant blackout fade (e.g. event setPowerCut): decays smoothly instead of popping straight to 0.
    slots.update(0, 0, 0, 0.05, 1, () => 0);
    const afterOne = slots.slots.find((s) => s.id === 1);
    expect(afterOne).toBeDefined();
    expect(afterOne!.weight * afterOne!.power).toBeGreaterThan(0);
    expect(afterOne!.weight * afterOne!.power).toBeLessThan(1);

    for (let i = 0; i < 12; i++) slots.update(0, 0, 0, 0.05, 1, () => 0);
    expect(slots.active).toBe(0);
    expect(slots.slots.every((s) => s.weight * s.power === 0)).toBe(true);

    // Daytime turns off neon regardless of power.
    expect(slots.update(0, 0, 0, 0.5, 0, () => 1)).toBe(0);
  });

  it('keeps pavement brightness under shop signs within 5% of today while colouring walls, people and cars', () => {
    const tubeY = AWNING_HEIGHT - 0.4; // 2.4 m
    const tubeX = AWNING_DEPTH; // 1.1 m out from wall
    const reach = 16;
    const haloCenterX = 2.4;
    const origHaloPeak = 0.55;
    const baseNightAsphalt = 0.08;

    const active = [{ x: tubeX, y: tubeY, z: 0, weight: 1, power: 1 }];
    const haloScale = evalNeonHaloScale(haloCenterX, 0.095, 0, active, 4);
    expect(haloScale).toBeCloseTo(1 - NEON_HALO_FADE, 4);

    // Mirror post.ts:2015-2016 albedo estimate on dark night asphalt + dimmed remaining halo.
    const remHalo = origHaloPeak * haloScale;
    const most = baseNightAsphalt + remHalo;
    const albedo = Math.min(1.15, Math.max(0.14, most * 2.4 + 0.14));
    const deferred = evalNeonLight(haloCenterX, 0.0, 0, 0, 1, 0, tubeX, tubeY, 0, reach, 1);
    const totalAdded = remHalo + albedo * deferred;
    expect(Math.abs(totalAdded - origHaloPeak) / origHaloPeak).toBeLessThan(0.05);

    // Wall behind the sign, pedestrian under it, and car beside it all receive strong light.
    expect(evalNeonLight(0, 2.0, 0, 1, 0, 0, tubeX, tubeY, 0, reach, 1)).toBeGreaterThan(1.0);
    expect(evalNeonLight(2.0, 1.5, 0, -1, 0, 0, tubeX, tubeY, 0, reach, 1)).toBeGreaterThan(0.8);
    expect(evalNeonLight(5.0, 1.0, 0, -1, 0, 0, tubeX, tubeY, 0, reach, 1)).toBeGreaterThan(0.2);

    // Distant inactive signs keep 100% of their painted pavement halo.
    expect(evalNeonHaloScale(20, 0.095, 0, active, 4)).toBe(1);
    // Two overlapping active signs never dim past 1 - NEON_HALO_FADE.
    const two = [
      { x: tubeX, y: tubeY, z: 0, weight: 1, power: 1 },
      { x: tubeX + 0.5, y: tubeY, z: 0.5, weight: 1, power: 1 },
    ];
    expect(evalNeonHaloScale(haloCenterX, 0.095, 0, two, 4)).toBeCloseTo(1 - NEON_HALO_FADE, 4);
  });

  it('leaves default-off shaders and deferredHeadlightsNode untouched, and runs independently of headlightActive', () => {
    const tex = null as unknown as THREE.Node;
    const lights = new CarHeadlights(new THREE.Scene());
    expect(lights.neon).toBeNull();

    lights.setTier('phone');
    expect(lights.light(tex, tex, tex, tex, tex)).toBeNull();

    lights.setTier('high');
    const offLight = lights.light(tex, tex, tex, tex, tex)!;
    expect(offLight).not.toBeNull();
    // Default off returns deferredHeadlightsNode directly (not an OperatorNode sum).
    expect((offLight.light as { isOperatorNode?: boolean }).isOperatorNode).not.toBe(true);

    lights.setNeonEnabled(true);
    lights.setTier('high');
    expect(lights.neon).not.toBeNull();
    expect(lights.neon!.uniforms.count.value).toBe(4);
    const onLight = lights.light(tex, tex, tex, tex, tex)!;
    expect((onLight.light as { op?: string }).op).toBe('+');

    // Switching to Ultra updates the count uniform to 8 without recreating NeonLights.
    const neonRef = lights.neon;
    lights.setTier('ultra');
    expect(lights.neon).toBe(neonRef);
    expect(lights.neon!.uniforms.count.value).toBe(8);

    // Safe disposal clears active state and ignores subsequent updates.
    lights.neon!.setSources(new Float32Array([0, 0, 2.4, 6, 1, 0, 0.2]));
    expect(lights.neon!.update(0, 0, 0, 0.5, 1)).toBe(1);
    expect(lights.neon!.uniforms.active.value).toBe(1);
    lights.dispose();
    expect(lights.neon).toBeNull();
    expect(neonRef!.uniforms.active.value).toBe(0);
    expect(neonRef!.update(0, 0, 0, 0.5, 1)).toBe(0);

    // Verify source guards: deferredHeadlightsNode still untouched and neonLights.ts never reads headlightActive.
    const worldLightSrc = readFileSync(new URL('../src/world/worldLight.ts', import.meta.url), 'utf8');
    expect(worldLightSrc).toContain('worldLight.headlightActive.greaterThan(0)');
    expect(worldLightSrc.toLowerCase()).not.toContain('neonlight');

    const neonCode = readFileSync(new URL('../examples/curbside-city/neonLights.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(neonCode).not.toContain('headlightActive');
    expect(neonCode).not.toContain('sirenWash');
    expect(neonCode).not.toContain('blastFlash');
  });

  it('compiles deferredHeadlightsNode + deferredNeonLightsNode to WGSL cleanly', () => {
    const depthRt = new THREE.RenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) });
    const depthTex = texture(depthRt.depthTexture!);
    const normalTex = texture(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    const projInv = uniform(new THREE.Matrix4());
    const camWorld = uniform(new THREE.Matrix4());
    const camPos = uniform(new THREE.Vector3());
    const lights = new CarHeadlights(new THREE.Scene());
    lights.setNeonEnabled(true);
    lights.setTier('high');
    const combined = lights.light(depthTex, normalTex, projInv, camWorld, camPos)!;
    const mat = new THREE.NodeMaterial();
    mat.fragmentNode = combined.light;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    const { fragment } = compileNodeMaterial(quad, new THREE.Scene(), new THREE.PerspectiveCamera(), 'wgsl');
    expect(fragment).toContain('feHeadlightTerm');
    expect(fragment).toContain('10.5');
    // Confirm the neon loop is compiled with fixed NEON_SLOTS = 8.
    expect(fragment).toContain('< 8');
    mat.dispose();
    quad.geometry.dispose();
    depthRt.dispose();
    lights.dispose();
  });

  it('handles town switches safely and keeps default-off halo WGSL/GLSL free of neon fade uniforms', () => {
    const ctx = new Proxy({}, { get: () => () => ({ width: 1 }), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    const cityMap = JSON.parse(readFileSync(new URL('../examples/public/assets/curbside/maps/city.json', import.meta.url), 'utf8')) as CityMapFile;
    const neonDefault = buildCityNeon(cityMap)!;
    expect(neonDefault.sources.length).toBeGreaterThan(0);

    const nl = new NeonLights();
    nl.setTier('high');
    nl.setSources(neonDefault.sources);
    expect(nl.update(0, 0, 0, 0.5, 1)).toBeGreaterThanOrEqual(0);
    // Simulate travelling to another town with no cityNeon.
    nl.setSources(null);
    expect(nl.uniforms.active.value).toBe(0);
    expect(nl.update(0, 0, 0, 0.5, 1)).toBe(0);
    nl.dispose();

    // Default buildCityNeon keeps haloMaterial untouched (no NeonHaloFade uniform wired in).
    const haloDefault = neonDefault.group.children.find((c) => c.name === 'curbside-neon-halos') as THREE.Mesh;
    const matDefault = haloDefault.material as THREE.MeshBasicNodeMaterial;
    expect(hasNodeName(matDefault.colorNode, 'neonHaloFade')).toBe(false);
    const wgslDefault = compileNodeMaterial(haloDefault, new THREE.Scene(), new THREE.PerspectiveCamera(), 'wgsl').fragment;
    expect(wgslDefault).not.toContain('0.82');
    neonDefault.dispose();

    // With neonHaloFade supplied (opt-in ?neonLight=1 on High/Ultra WebGPU), haloMaterial compiles with the fade loop.
    const optNeon = new NeonLights();
    const neonWithFade = buildCityNeon(cityMap, { neonHaloFade: optNeon.haloFade })!;
    const haloOpt = neonWithFade.group.children.find((c) => c.name === 'curbside-neon-halos') as THREE.Mesh;
    const matOpt = haloOpt.material as THREE.MeshBasicNodeMaterial;
    expect(matOpt.colorNode).not.toBe(matDefault.colorNode);
    const wgslOpt = compileNodeMaterial(haloOpt, new THREE.Scene(), new THREE.PerspectiveCamera(), 'wgsl').fragment;
    expect(wgslOpt).toContain('0.82');
    expect(wgslOpt).toContain('smoothstep');
    expect(wgslOpt).toContain('< 8');
    // Default-off shader must stay strictly shorter and omit neonHaloFade entirely.
    expect(wgslDefault).not.toContain('smoothstep');
    expect(wgslDefault.length).toBeLessThan(wgslOpt.length);
    neonWithFade.dispose();
    optNeon.dispose();
  });
});
