/**
 * GI bounce albedo + relight trigger (lighting/gi.ts) and lightning in front of volumetric clouds (sky/lightning.ts):
 * the CPU side and the shaders' compilation, without a GPU.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { normalView, vec4 } from 'three/tsl';
import { createWorldQuery } from '../src/webgpu/core/world';
import {
  buildGiSystem, giLightingKey, giLightingMoved, GI_LIGHTING_KEY_SIZE, SurfaceAlbedoNode, type GiSystem,
} from '../src/webgpu/lighting/gi';
import { boltInCloud, IN_CLOUD_RAMP, LightningSystem } from '../src/webgpu/sky/lightning';
import { buildNodeMaterial, compileNodeMaterial } from './fixtures/nodeShaders';

type UpdateOpts = Parameters<GiSystem['update']>[0];

function lighting(over: Partial<UpdateOpts> = {}): UpdateOpts {
  return {
    sunDir: new THREE.Vector3(0.4, 0.8, 0.3).normalize(),
    sunColor: new THREE.Color(1, 0.95, 0.85),
    skyZenith: new THREE.Color(0.3, 0.45, 0.8),
    skyHorizon: new THREE.Color(0.6, 0.65, 0.75),
    night: 0, lampsOn: false, fireIntensity: 0, mode: 'probes only', frozen: false, debugView: 'final',
    ...over,
  };
}

function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 3000);
  c.position.set(0, 1.7, 0);
  c.lookAt(0, 200, -3000);
  c.updateMatrixWorld();
  return c;
}

describe('GI relight trigger', () => {
  const key = (o: UpdateOpts) => giLightingKey(o, new Float64Array(GI_LIGHTING_KEY_SIZE));

  it('sees sun and sky colour changes, not just the sun direction', () => {
    const a = key(lighting());
    expect(giLightingMoved(a, key(lighting()))).toBe(false);
    expect(giLightingMoved(a, key(lighting({ sunColor: new THREE.Color(1, 0.6, 0.4) })))).toBe(true);
    expect(giLightingMoved(a, key(lighting({ skyZenith: new THREE.Color(0.3, 0.45, 0.4) })))).toBe(true);
    expect(giLightingMoved(a, key(lighting({ skyHorizon: new THREE.Color(0.3, 0.65, 0.75) })))).toBe(true);
    expect(giLightingMoved(a, key(lighting({ fireIntensity: 1 })))).toBe(true);
    // below the thresholds: a hair of sun motion, a 0.5% colour drift
    expect(giLightingMoved(a, key(lighting({ sunDir: new THREE.Vector3(0.4, 0.8, 0.3).normalize().addScalar(0.0005) })))).toBe(false);
    expect(giLightingMoved(a, key(lighting({ sunColor: new THREE.Color(1, 0.95, 0.85).multiplyScalar(1.005) })))).toBe(false);
    // the first frame (no previous key) always counts as moved
    expect(giLightingMoved(new Float64Array(GI_LIGHTING_KEY_SIZE).fill(NaN), a)).toBe(true);
  });

  it('a sun colour change relights at the fast rate (48 probes a frame), not the 2-a-frame steady state', () => {
    const world = createWorldQuery({ heightAt: () => 0.08, waterY: -10, plaza: { half: 12, top: 0.25 } });
    const gi = buildGiSystem(world, new THREE.Scene());
    expect(gi.uniforms.uStrength.value).toBe(1);
    for (let i = 0; i < 40; i++) gi.update(lighting()); // all relit, settled
    const data = gi.gridTex.image.data as Uint16Array;
    const changedProbes = (before: Uint16Array) => {
      let n = 0;
      for (let p = 0; p < 192; p++) {
        let diff = false;
        for (let row = 0; row < 12 && !diff; row++) {
          const o = (row * 64 + (p % 64)) * 4;
          if (Math.floor(p / 64) !== Math.floor(row / 4)) continue;
          for (let k = 0; k < 3; k++) if (data[o + k] !== before[o + k]) diff = true;
        }
        if (diff) n++;
      }
      return n;
    };
    const snap = data.slice();
    gi.update(lighting({ sunColor: new THREE.Color(0.5, 0.3, 0.2) }));
    expect(changedProbes(snap)).toBeGreaterThanOrEqual(40);
    gi.dispose();
  });
});

describe('GI albedo pre-pass output', () => {
  const scene = new THREE.Scene();
  scene.add(new THREE.DirectionalLight());
  for (const backend of ['wgsl', 'glsl'] as const) {
    it(`compiles as a pre-pass MRT target for PBR and unlit materials (${backend})`, () => {
      const cam = camera();
      const pbr = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial({ color: 0xc22a22, metalness: 0.3 }));
      const basic = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicNodeMaterial({ color: 0x2a9d4a }));
      for (const mesh of [pbr, basic]) {
        const out = buildNodeMaterial(mesh, scene, cam, backend, { mrt: { output: vec4(normalView, 1), albedo: new SurfaceAlbedoNode() } });
        // the second attachment is the albedo: the base colour, less the metallic part on the PBR one
        const line = out.fragment.split('\n').find((l) => /DiffuseColor/.test(l) && /clamp/.test(l)) ?? '';
        expect(line).not.toBe('');
        expect(/Metalness/.test(line)).toBe(mesh === pbr);
      }
    });
  }
});

describe('lightning in front of volumetric clouds', () => {
  it('a bolt point is in front of the clouds below their base, inside them above, behind them from above', () => {
    expect(boltInCloud(500, 2, 1200)).toBe(0);
    expect(boltInCloud(1200, 2, 1200)).toBe(0);
    expect(boltInCloud(1200 + IN_CLOUD_RAMP / 2, 2, 1200)).toBeCloseTo(0.5);
    expect(boltInCloud(1200 + IN_CLOUD_RAMP, 2, 1200)).toBe(1);
    // camera at (or within 120 m of) the deck: the whole bolt is behind / inside it
    expect(boltInCloud(500, 1150, 1200)).toBe(1);
    expect(boltInCloud(500, 3000, 1200)).toBe(1);
  });

  it('draws its below-base part into the front layer while a bolt is lit', () => {
    const L = new LightningSystem(1, 1234);
    L.cloudBase = 1100;
    const cam = new THREE.Vector3(0, 1.7, 0);
    expect(L.front.active).toBe(false);
    L.strike(cam, { azimuth: 0, distance: 3000 });
    L.update(0.115, cam, 0.001); // the return stroke
    expect(L.mesh.visible).toBe(true);
    expect(L.front.active).toBe(true);
    const info = L.mesh.geometry.getAttribute('lInfo') as THREE.BufferAttribute;
    expect(info.itemSize).toBe(3);
    let front = 0, inCloud = 0;
    for (let v = 0; v < info.count; v++) {
      if (info.getX(v) <= 0) continue;
      if (info.getZ(v) === 0) front++;
      else inCloud++;
    }
    expect(front).toBeGreaterThan(50); // the channel below the base
    expect(inCloud).toBeGreaterThan(0); // its top, which starts 0–250 m into the cloud, fading into it
    // from above the deck nothing is in front of it
    const high = new THREE.Vector3(0, 2500, 0);
    L.update(0, high, 0.001);
    expect(L.front.active).toBe(false);
    L.dispose();
  });

  it('collapses unused ribbon points onto the line end (no streak toward the nadir from branch tips)', () => {
    const L = new LightningSystem(1, 99);
    L.cloudBase = 1100;
    const cam = new THREE.Vector3(0, 1.7, 0);
    L.strike(cam, { azimuth: 90, distance: 2500 });
    L.update(0.115, cam, 0.001);
    const pos = L.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    // Lines are MAX_PTS = 65 points (2 vertices each); a branch has 17. Every vertex past a line's end must sit on it.
    let checked = 0;
    for (let line = 0; line < 12; line++) {
      const base = line * 65 * 2;
      let n = 65;
      while (n > 1 && pos.getY(base + (n - 1) * 2) === pos.getY(base + (n - 2) * 2) && pos.getX(base + (n - 1) * 2) === pos.getX(base + (n - 2) * 2)) n--;
      for (let i = n; i < 65; i++) {
        expect(pos.getY(base + i * 2)).toBe(pos.getY(base + (n - 1) * 2));
        checked++;
      }
      for (let i = 0; i < 65; i++) expect(pos.getY(base + i * 2)).not.toBe(-1);
    }
    expect(checked).toBeGreaterThan(0);
    L.dispose();
  });

  for (const backend of ['wgsl', 'glsl'] as const) {
    it(`front-layer and scene materials compile (${backend})`, () => {
      const L = new LightningSystem(1, 7);
      const cam = camera();
      const undo = L.front.forPrewarm();
      const front = L.front.scene.children[0] as THREE.Mesh;
      expect(front.geometry).toBe(L.mesh.geometry);
      expect(compileNodeMaterial(front, L.front.scene, cam, backend).fragment.length).toBeGreaterThan(100);
      const s = new THREE.Scene();
      s.add(L.mesh);
      expect(compileNodeMaterial(L.mesh, s, cam, backend).fragment.length).toBeGreaterThan(100);
      undo();
      L.dispose();
    });
  }
});
