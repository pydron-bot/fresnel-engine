/**
 * TSL node-graph construction in Node: the module factories build their node materials, geometry and CPU-side data
 * without a GPU (compilation to WGSL/GLSL happens on first render and is covered by the browser checks).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { float, positionWorld, time, uniform, vec2 } from 'three/tsl';
import { createWorldQuery, NO_DEPTH, type WorldQuery } from '../src/webgpu/core/world';
import { fx, problems } from '../src/webgpu/core/shaderfx';
import { skyLit } from '../src/webgpu/sky/skylight';
import { rainRippleSlope } from '../src/webgpu/water/ripples';
import { buildWind } from '../src/webgpu/foliage/wind';
import { buildHeroClusters } from '../src/webgpu/foliage/clusters';
import { buildBoat } from '../examples/render-lab/exhibits/boat';
import { buildCrestWater } from '../src/webgpu/water/water';
import { buildStream } from '../src/webgpu/water/stream';
import { buildAtmosphere } from '../src/webgpu/sky/atmosphere';
import { buildCloudSystem } from '../src/webgpu/sky/clouds';
import { buildCampfire, buildTerrainShadowMap } from '../src/webgpu/sky/froxels';
import { buildTerrainMaps } from '../src/webgpu/terrain/terrainLod';
import { buildBatchH } from '../examples/render-lab/exhibits/perfLab';
import { buildCharacterSystem } from '../examples/render-lab/exhibits/characterIk';
import { buildCarShowcase } from '../examples/render-lab/exhibits/carShowcase';
import { buildWorldOcclusion } from '../src/webgpu/post/topdown';
import { buildPavilionInterior } from '../examples/render-lab/exhibits/interior';
import { createSurfaceUniforms } from '../src/webgpu/terrain/surface';

const world: WorldQuery = createWorldQuery({
  heightAt: (x, z) => (Math.hypot(x, (z - 78) * 0.8) < 50 ? -4 : 0.1),
  waterY: -0.8,
  lake: { x: 0, z: 78, r: 58 },
  plaza: { half: 12, top: 0.25 },
  mud: { x: -20, z: 2, half: 6, y: 0.08 },
  stream: [[58, 7, 3.25, 1.05], [45, 13, 1.72, 1.4], [33, 23, 0.08, 1.75], [23.2, 36.2, -0.8, 4.3]],
});
const tex = () => { const t = new THREE.DataTexture(new Uint8Array(4 * 4 * 4).fill(128), 4, 4); t.needsUpdate = true; return t; };

describe('shader feature layer', () => {
  it('composes features per slot and rebuilds from pristine nodes on removal', () => {
    const m = new THREE.MeshStandardNodeMaterial();
    const set = fx(m);
    set.add({ id: 'tint', slots: { color: (prev) => prev.mul(0.5) } });
    set.add({ id: 'wet', slots: { roughness: () => float(0.1) } });
    expect(set.ids()).toEqual(['tint', 'wet']);
    expect(m.colorNode).toBeTruthy();
    set.remove('tint');
    expect(set.ids()).toEqual(['wet']);
    expect(problems.length).toBe(0);
  });
  it('skyLit and rain ripples build node graphs', () => {
    expect(skyLit(new THREE.MeshLambertNodeMaterial())).toBeInstanceOf(THREE.MeshLambertNodeMaterial);
    expect(rainRippleSlope(positionWorld.xz, time, uniform(1), float(10))).toBeTruthy();
    expect(vec2(1, 2)).toBeTruthy();
  });
});

describe('module factories build without a GPU', () => {
  const scene = new THREE.Scene();
  const csm: THREE.Material[] = [];
  const disposers: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T): T => { disposers.push(x); return x; };

  it('wind field', () => { const w = keep(buildWind()); expect(w.windAt).toBeTypeOf('function'); });
  it('hero cluster cliff (Nanite-style cluster LOD)', () => { const c = keep(buildHeroClusters(world, scene, csm)); expect(c.material).toBeTruthy(); });
  it('boat + wake', () => { const b = keep(buildBoat(world, scene, csm)); expect(b.wake).toBeTruthy(); });
  it('Crest lake water', () => {
    const boat = keep(buildBoat(world, new THREE.Scene(), []));
    const w = keep(buildCrestWater(world, scene, tex(), [], boat.wake));
    expect(w.mesh.position.y).toBe(world.waterY);
    expect(w.mesh.position.z).toBe(world.lake.z);
  });
  it('mountain stream', () => { const s = keep(buildStream(world, scene, tex(), { map: tex(), normal: tex() }, [], csm)); expect(s.mesh).toBeTruthy(); });
  // ~4 s on its own (LUT bakes, star catalogue, moon map): over vitest's 5 s default under a full parallel run.
  it('physical atmosphere', () => { const a = keep(buildAtmosphere(scene, NO_DEPTH)); expect(a).toBeTruthy(); }, 20000);
  it('volumetric clouds', () => { const c = keep(buildCloudSystem(scene)); expect(c.reflectionDome).toBeTruthy(); });
  it('campfire on the injected ground + terrain horizon shadows', () => {
    const fire = keep(buildCampfire(createWorldQuery({ heightAt: () => 3 }), scene));
    expect(fire).toBeTruthy();
    const maps = keep(buildTerrainMaps(createWorldQuery({ heightAt: () => 0 })));
    keep(buildTerrainShadowMap(maps));
  });
  it('performance lab (draw stress, OIT, particle light atlas)', () => { keep(buildBatchH(world, scene)); });
  it('IK character', () => { const c = keep(buildCharacterSystem(world, scene)); expect(c).toBeTruthy(); });
  it('car showcase', () => { keep(buildCarShowcase(world, scene)); });
  it('top-down world occlusion', () => { keep(buildWorldOcclusion()); });
  it('pavilion interior mapping', () => {
    const p = keep(buildPavilionInterior(scene, tex(), world.plaza.top));
    expect(p.windowMesh.position.y).toBeGreaterThan(world.plaza.top);
    void createSurfaceUniforms();
  });
  it('every system disposes idempotently', () => {
    for (const d of disposers) { d.dispose(); d.dispose(); }
  });
});
