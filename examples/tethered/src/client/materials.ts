/**
 * TETHER Phase 2 WebGPU / TSL materials & procedural PBR armor textures:
 *  - Flowing molten slag & cooling basalt crust shader (`createSlagMaterial`)
 *  - Multi-layer height + slope splat PBR terrain shader (`createTerrainMaterial`)
 *  - Optical-camo Fresnel shimmer cloak shader (`createCloakMaterial`)
 *  - Shared brushed/riveted armor bump + roughness maps (`getArmorPbrMaps`)
 */
import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  dot,
  float,
  floor,
  Fn,
  fract,
  mix,
  normalize,
  normalView,
  normalWorld,
  normalWorldGeometry,
  positionViewDirection,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { addClusteredLighting, type ClusteredLightManager } from '../../../../src/webgpu/lighting/clusteredLights.ts';
import { specularAaRoughness } from '../../../../src/webgpu/materials/surfaceFx.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Deterministic smooth 2D value noise in TSL (zero texture fetches, WGSL + GLSL 2 safe). */
const hash21 = Fn(([p]: [N]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453123)));

const noise2D = Fn(([p]: [N]) => {
  const i: N = floor(p);
  const f: N = fract(p);
  const u: N = f.mul(f).mul(float(3).sub(f.mul(2)));
  const a = hash21(i);
  const b = hash21(i.add(vec2(1, 0)));
  const c = hash21(i.add(vec2(0, 1)));
  const d = hash21(i.add(vec2(1, 1)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});

const fbm2 = Fn(([p]: [N]) => {
  const v0 = noise2D(p).mul(0.55);
  const v1 = noise2D(p.mul(2.07).add(vec2(17.3, 9.1))).mul(0.30);
  const v2 = noise2D(p.mul(4.19).sub(vec2(5.7, 13.4))).mul(0.15);
  return v0.add(v1).add(v2);
});

/** Flowing molten magma with dark cooling crust plates and bright incandescent fissures. */
export function createSlagMaterial(uTime: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    color: 0x160b07,
    roughness: 0.72,
    metalness: 0.08,
  });
  mat.name = 'tether-slag-magma';
  const p = positionWorld.xz.mul(0.28);
  const t = uTime as N;
  const warp = vec2(
    fbm2(p.add(vec2(t.mul(0.08), t.mul(-0.04)))),
    fbm2(p.sub(vec2(t.mul(0.05), t.mul(0.07))).add(vec2(4.2, 8.7))),
  );
  const lava = fbm2(p.add(warp.mul(1.15)).add(vec2(t.mul(0.04), 0)));
  // Narrow incandescent fissures between broad cooling basalt plates.
  const fissure = smoothstep(0.36, 0.72, lava);
  const whiteHot = smoothstep(0.68, 0.90, lava);
  const pulse = sin(t.mul(1.8).add(lava.mul(6.2))).mul(0.12).add(1.0);
  const coolCol = vec3(0.08, 0.05, 0.04);
  const warmCol = vec3(1.1, 0.24, 0.02);
  const hotCol = vec3(2.8, 1.35, 0.28);
  mat.colorNode = mix(coolCol, vec3(0.24, 0.09, 0.04), fissure);
  mat.emissiveNode = mix(vec3(0.02, 0.0, 0.0), warmCol, fissure).add(hotCol.mul(whiteHot)).mul(pulse);
  mat.roughnessNode = mix(float(0.86), float(0.28), fissure);
  return mat;
}

/** Multi-layer height + slope splat PBR terrain material for Tailings Basin & open-world maps. */
export function createTerrainMaterial(
  lo: number,
  hi: number,
  clustered?: ClusteredLightManager | null,
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: 0.92,
    metalness: 0.04,
  });
  mat.name = 'tether-terrain-pbr';
  const wp = positionWorld;
  const nY = abs(normalWorld.y);
  const macro = fbm2(wp.xz.mul(0.042));
  const detail = fbm2(wp.xz.mul(0.36));
  const fine = fbm2(wp.xz.mul(1.65));
  // Warp sedimentary strata with macro + detail noise to eliminate regular banding on valley walls.
  const strata = sin(wp.y.mul(1.9).add(macro.mul(5.8)).add(detail.mul(2.4))).mul(0.5).add(0.5);

  const silt = vec3(0.11, 0.085, 0.068).mul(detail.mul(0.34).add(0.82)).mul(fine.mul(0.16).add(0.92));
  const gravel = vec3(0.33, 0.24, 0.16).mul(detail.mul(0.38).add(0.80)).mul(macro.mul(0.28).add(0.84)).mul(fine.mul(0.14).add(0.93));
  const dust = vec3(0.42, 0.34, 0.26).mul(detail.mul(0.26).add(0.86)).mul(macro.mul(0.18).add(0.9));
  const rock = vec3(0.18, 0.16, 0.155).mul(strata.mul(0.15).add(0.88)).mul(detail.mul(0.30).add(0.84)).mul(fine.mul(0.18).add(0.91));

  const span = Math.max(1, hi - lo);
  const lowT = float(1).sub(smoothstep(lo, lo + 3.6, wp.y));
  const highT = smoothstep(lo + span * 0.52, hi + 0.8, wp.y);
  const steepT = float(1).sub(smoothstep(0.66, 0.91, nY));

  let col = mix(gravel, silt, lowT.mul(0.85));
  col = mix(col, dust, highT.mul(0.52));
  col = mix(col, rock, steepT.mul(0.94));

  const baseRough = mix(float(0.94), float(0.66), lowT.mul(0.7)).add(detail.sub(0.5).mul(0.16)).add(fine.sub(0.5).mul(0.08));
  mat.colorNode = col;
  mat.roughnessNode = specularAaRoughness(clamp(baseRough, float(0.35), float(0.98)), normalWorldGeometry);
  if (clustered) addClusteredLighting(mat, clustered);
  return mat;
}

/** Optical-camo Fresnel rim + animated scanline shimmer cloak material for Infiltrators. */
export function createCloakMaterial(friendly: boolean, uTime: THREE.UniformNode<'float', number>): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  mat.name = friendly ? 'tether-cloak-ally' : 'tether-cloak-enemy';
  mat.lights = false;
  mat.fog = false;
  const ndv = clamp(abs(dot(normalize(normalView as N), normalize(positionViewDirection as N))), 0, 1);
  const rim = pow(float(1).sub(ndv), float(friendly ? 2.1 : 2.6));
  const scan = sin(positionWorld.y.mul(36.0).sub((uTime as N).mul(6.5))).mul(0.5).add(0.5);
  const hexFlick = fract(sin(dot(floor(positionWorld.xz.mul(18.0)), vec2(12.9, 78.2))).mul(43758.5));
  const shimmer = scan.mul(0.35).add(hexFlick.mul(0.15)).add(0.65);
  const baseCol = friendly ? vec3(0.45, 0.85, 1.0) : vec3(0.58, 0.82, 0.96);
  const baseA = friendly ? float(0.14) : float(0.03);
  const rimA = friendly ? float(0.68) : float(0.34);
  const alpha = clamp(baseA.add(rim.mul(rimA)).mul(shimmer), float(0.0), float(0.85));
  mat.colorNode = vec4(baseCol.mul(rim.mul(1.9).add(0.55)), alpha);
  mat.opacityNode = float(1);
  return mat;
}

export interface ArmorPbrMaps {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

let cachedArmorMaps: ArmorPbrMaps | null = null;

/** Cached procedural brushed/riveted industrial armor bump + roughness maps for vehicles & sentries. */
export function getArmorPbrMaps(): ArmorPbrMaps | null {
  if (cachedArmorMaps) return cachedArmorMaps;
  if (typeof document === 'undefined') return null;
  const size = 256;

  const bc = document.createElement('canvas');
  bc.width = bc.height = size;
  const bg = bc.getContext('2d')!;
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, size, size);
  // Brushed directional grain.
  for (let i = 0; i < 650; i++) {
    const y = Math.random() * size;
    const shade = 112 + Math.floor(Math.random() * 32);
    bg.fillStyle = `rgba(${shade},${shade},${shade},0.35)`;
    bg.fillRect(0, y, size, 1);
  }
  // Panel seams and rivets.
  bg.strokeStyle = '#383838';
  bg.lineWidth = 2;
  for (const pos of [64, 128, 192]) {
    bg.beginPath();
    bg.moveTo(pos, 0);
    bg.lineTo(pos, size);
    bg.moveTo(0, pos);
    bg.lineTo(size, pos);
    bg.stroke();
  }
  bg.fillStyle = '#c8c8c8';
  for (const px of [12, 52, 76, 116, 140, 180, 204, 244]) {
    for (const py of [12, 116, 140, 244]) {
      bg.beginPath();
      bg.arc(px, py, 2.2, 0, Math.PI * 2);
      bg.fill();
    }
  }

  const rc = document.createElement('canvas');
  rc.width = rc.height = size;
  const rg = rc.getContext('2d')!;
  rg.fillStyle = '#7c7c7c';
  rg.fillRect(0, 0, size, size);
  for (let i = 0; i < 380; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 8 + Math.random() * 28;
    const h = 4 + Math.random() * 14;
    const v = 90 + Math.floor(Math.random() * 80);
    rg.fillStyle = `rgba(${v},${v},${v},0.28)`;
    rg.fillRect(x, y, w, h);
  }
  // Darker (smoother) edge wear strips along seams.
  rg.strokeStyle = '#505050';
  rg.lineWidth = 3;
  for (const pos of [64, 128, 192]) {
    rg.beginPath();
    rg.moveTo(pos, 0);
    rg.lineTo(pos, size);
    rg.moveTo(0, pos);
    rg.lineTo(size, pos);
    rg.stroke();
  }

  const bumpMap = new THREE.CanvasTexture(bc);
  const roughnessMap = new THREE.CanvasTexture(rc);
  for (const t of [bumpMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
  }
  cachedArmorMaps = { bumpMap, roughnessMap };
  return cachedArmorMaps;
}
