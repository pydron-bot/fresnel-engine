/**
 * Sign Off's WebGPU / TSL toolkit, built in Node (no GPU): flash lights as a shaderfx feature, banded toon + rim,
 * skinned outlines on a welded-normal geometry view, zero-RT planar reflections and the broadcast post node.
 * WGSL/GLSL compilation and the look are covered by the browser smoke/screenshots.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { fx } from '../src/webgpu/core/shaderfx';
import { DynamicFlashLights, FLASH_FEATURE_ID, FLASH_SLOTS } from '../src/webgpu/stylized/flashLights';
import {
  addPlanarReflection,
  addStylizedOutline,
  applyBandedRimShader,
  BANDED_RIM_FEATURE_ID,
  BandedLambertLightingModel,
  createReflectionPlane,
  createStylizedRimController,
  outlineGeometryView,
} from '../src/webgpu/stylized/stylizedShaders';
import { BROADCAST_BLOOM_LEVELS, BroadcastNode, BroadcastPost } from '../src/webgpu/stylized/broadcastPost';
import * as legacyFlash from '../src/render/webgl/flashLights';
import * as legacyBroadcast from '../src/render/webgl/broadcastPost';

function skinnedBox(): { root: THREE.Group; mesh: THREE.SkinnedMesh } {
  const g = new THREE.BoxGeometry(1, 2, 1, 1, 2, 1).toNonIndexed();
  const n = g.getAttribute('position').count;
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  const w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) w[i * 4] = 1;
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
  const bone = new THREE.Bone();
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshLambertNodeMaterial({ color: 0x8844ff }));
  mesh.name = 'body';
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  const root = new THREE.Group();
  root.add(mesh);
  return { root, mesh };
}

describe('DynamicFlashLights (TSL + legacy GLSL)', () => {
  it('adds one shaderfx emissive feature to node materials and patches classic ones', () => {
    const flashes = new DynamicFlashLights();
    const m = new THREE.MeshLambertNodeMaterial();
    flashes.injectMaterial(m);
    flashes.injectMaterial(m);
    expect(fx(m).ids()).toEqual([FLASH_FEATURE_ID]);
    expect((m as unknown as { emissiveNode: unknown }).emissiveNode).toBeTruthy();
    const classic = new THREE.MeshStandardMaterial();
    flashes.injectMaterial(classic);
    expect(classic.customProgramCacheKey()).toContain('fresnel-flash4');
    expect(flashes.lightNode()).toBeTruthy();
  });

  it('writes view-space slots the TSL uniforms read without rebuilding', () => {
    const flashes = new DynamicFlashLights();
    const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    cam.position.set(0, 0, 10);
    cam.updateMatrixWorld();
    flashes.flash(1, 2, 0, 0xffffff, 2, 6, 0.3);
    flashes.update(cam, 0, 0);
    expect(flashes.activeSlots).toBe(1);
    const p = flashes.uniforms.pos.value[0];
    expect([p.x, p.y, p.z, p.w]).toEqual([1, 2, -10, 6]);
    expect(flashes.uniforms.col.value[0].x).toBeCloseTo(flashes.gain * 2);
    expect(flashes.uniforms.pos.value.length).toBe(FLASH_SLOTS);
  });

  it('old import path re-exports the same class', () => {
    expect(legacyFlash.DynamicFlashLights).toBe(DynamicFlashLights);
  });
});

describe('stylized shaders', () => {
  it('banded rim: quantized lighting model + one output feature (re-applying replaces it)', () => {
    const rim = createStylizedRimController(0x99ccff, 0.6, 0.8);
    rim.setRim(0xff0000, 0.4);
    rim.setSignal(2, 0.5);
    expect(rim.rimStrength.value).toBe(0.4);
    expect(rim.signalTape.value).toBe(0.5);
    const mat = new THREE.MeshLambertNodeMaterial();
    const wear = { value: 0.3 };
    applyBandedRimShader(mat, rim, { wear, flashes: new DynamicFlashLights() });
    applyBandedRimShader(mat, rim, { wear });
    expect(fx(mat).ids()).toEqual([BANDED_RIM_FEATURE_ID]);
    expect((mat as unknown as { setupLightingModel(): unknown }).setupLightingModel()).toBeInstanceOf(BandedLambertLightingModel);
    expect(mat.userData.fresnelStylized).toBe('banded-rim');
  });

  it('skinned outline: shares the skeleton and buffers, skins the welded normal', () => {
    const { root, mesh } = skinnedBox();
    const [outline, ...rest] = addStylizedOutline(root, 0x112233);
    expect(rest.length).toBe(0);
    const o = outline as THREE.SkinnedMesh;
    expect(o.isSkinnedMesh).toBe(true);
    expect(o.skeleton).toBe(mesh.skeleton);
    expect(o.geometry).not.toBe(mesh.geometry);
    expect(o.geometry.getAttribute('position')).toBe(mesh.geometry.getAttribute('position'));
    expect(o.geometry.getAttribute('skinIndex')).toBe(mesh.geometry.getAttribute('skinIndex'));
    expect(o.geometry.getAttribute('normal')).toBe(mesh.geometry.getAttribute('outlineNormal'));
    expect(outlineGeometryView(mesh.geometry)).toBe(o.geometry);
    const mat = o.material as THREE.MeshBasicNodeMaterial;
    expect(mat.side).toBe(THREE.BackSide);
    expect(mat.vertexNode).toBeTruthy();
    // Welded normals: every vertex at the same position gets the same (averaged) normal.
    const pos = o.geometry.getAttribute('position');
    const nor = o.geometry.getAttribute('normal');
    const seen = new Map<string, string>();
    for (let i = 0; i < pos.count; i++) {
      const k = `${pos.getX(i)},${pos.getY(i)},${pos.getZ(i)}`;
      const v = `${nor.getX(i).toFixed(4)},${nor.getY(i).toFixed(4)},${nor.getZ(i).toFixed(4)}`;
      if (seen.has(k)) expect(seen.get(k)).toBe(v);
      seen.set(k, v);
    }
  });

  it('planar reflection: mirrored vertex node, clip mask and fade on a back-face lambert copy', () => {
    const { root, mesh } = skinnedBox();
    const plane = createReflectionPlane([0, 1, 0], 0, 1.5, [-5, 5, -2, 2]);
    plane.strength.value = 0.4;
    plane.plane.value.w = 0.1;
    const [copy] = addPlanarReflection(root, plane);
    expect((copy as THREE.SkinnedMesh).skeleton).toBe(mesh.skeleton);
    expect(copy.renderOrder).toBe(2);
    const m = copy.material as THREE.MeshLambertNodeMaterial;
    expect(m.side).toBe(THREE.BackSide);
    expect(m.transparent).toBe(true);
    expect(m.vertexNode && m.maskNode && m.opacityNode && m.normalNode).toBeTruthy();
  });
});

describe('BroadcastPost', () => {
  it('pushes its fields into shared uniforms', () => {
    const post = new BroadcastPost();
    post.split = 0.5;
    post.shock = 0.5;
    post.shockX = 0.3;
    post.grade = { lift: [0.1, 0, 0], gain: [1, 2, 3], saturation: 1.5, contrast: 1.2, bloom: 0.8 };
    post.saturation = 0.5;
    post.update(2500);
    const u = post.uniforms as unknown as Record<string, { value: number & THREE.Vector4 & THREE.Vector3 }>;
    expect(u.split.value).toBeCloseTo(0.003);
    expect(u.shock.value.w).toBeCloseTo(0.4);
    expect(u.shock.value.x).toBeCloseTo(0.3);
    expect(u.bloom.value).toBeCloseTo(0.8 / BROADCAST_BLOOM_LEVELS);
    expect(u.saturation.value).toBeCloseTo(0.75);
    expect(u.gain.value.z).toBe(3);
    expect(u.time.value).toBeCloseTo(2.5);
    post.stillGrain = true;
    post.update(2500);
    expect(u.time.value).toBe(0);
  });

  it('builds a node per source and as a pipeline effect (owned, disposed once)', () => {
    const post = new BroadcastPost();
    const src = new THREE.TextureNode(new THREE.Texture());
    const n = post.createNode(src, { resolutionScale: 0.5 });
    expect(n).toBeInstanceOf(BroadcastNode);
    expect(n.resolutionScale).toBe(0.5);
    expect(n.bloomTexture).toBeTruthy();
    const owned: { dispose(): void }[] = [];
    const ctx = {
      toTexture: (x: unknown) => x,
      toLinear: (c: unknown) => c,
      toDisplay: (c: unknown) => c,
      own: <T extends { dispose(): void }>(x: T) => { owned.push(x); return x; },
    };
    const out = post.effect()(src, ctx);
    expect(out).toBeInstanceOf(BroadcastNode);
    expect(owned).toEqual([out]);
    post.dispose();
    post.dispose();
    expect(legacyBroadcast.BroadcastPost).toBe(BroadcastPost);
  });
});
