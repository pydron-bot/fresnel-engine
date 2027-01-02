/** Everything in the bay that stands still, and the things that float in it. */
import * as THREE from 'three/webgpu';
import { attribute, clamp, float, mix, positionWorld, smoothstep, uniform, vec3, vec4 } from 'three/tsl';
import { causticWebNode, OpenWaterPro, type OpenWaterProOptions, type SprayBarrier } from 'fresnel-engine/experimental';
import { inSteps, TerrainSystem, yieldToPaint, type QualityTier } from '../../../src/index';
import { buildBiomeSystem, buildBiomeTextureLibrarySteps, buildWind, FoamField, type BiomeLayout, type BiomeSystem } from '../../../src/webgpu';
import { fx, fxNoise } from '../../../src/webgpu/core/shaderfx';
import * as B from './bay';
import { Dolphins, fish, uSkyLight, uSunLight, uTime, weed } from './life';
import { at, Models, type Spot } from './models';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What each quality level draws. */
export interface Amounts {
  ground: number;
  sea: { around: number; rings: number };
  coast: number;
  foam: number;
  trees: number;
  leaf: number;
  rocks: number;
  weed: number;
  fish: number;
  specks: number;
  shadow: number;
  shadowSpan: number;
  clouds: boolean;
  pixelRatio: number;
}
const PHONE: Amounts = { ground: 230, sea: { around: 160, rings: 84 }, coast: 512, foam: 112, trees: 120, leaf: 192, rocks: 60, weed: 90, fish: 90, specks: 90, shadow: 1024, shadowSpan: 36, clouds: false, pixelRatio: 1.6 };
const HIGH: Amounts = { ground: 400, sea: { around: 288, rings: 150 }, coast: 1024, foam: 176, trees: 620, leaf: 256, rocks: 190, weed: 260, fish: 320, specks: 260, shadow: 2048, shadowSpan: 60, clouds: true, pixelRatio: 2 };
export const AMOUNTS: Record<QualityTier, Amounts> = {
  phone: PHONE,
  low: { ...PHONE, coast: 640, pixelRatio: 1.25 },
  medium: { ...HIGH, ground: 300, sea: { around: 208, rings: 110 }, coast: 768, trees: 340, rocks: 120, weed: 160, fish: 180, pixelRatio: 1.5 },
  high: HIGH,
  ultra: { ...HIGH, sea: { around: 336, rings: 176 }, fish: 420, weed: 340 },
};

/** The waves run towards the beach, a little aslant. */
export const WIND = -72;

const random = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The net of sunlight on the bed, only while the eye is down there: from above the water's own shader draws it. */
export const uBelow = uniform(0);
export const uSun = uniform(new THREE.Vector3(0, 1, 0));

/** Yield to the browser at most once per `budgetMs` so sliced work stays smooth without adding unnecessary frame waits. */
export function sliceRest(budgetMs = 40): () => Promise<void> | void {
  let start = performance.now();
  return () => {
    if (performance.now() - start < budgetMs) return;
    return yieldToPaint().then(() => { start = performance.now(); });
  };
}

/** Bake the shared coast texture once in row slices, yielding every `budgetMs` so both seas reuse it without doubling work. */
export async function prebakeCoastAsync(
  res: number,
  budgetMs = 40,
): Promise<{ res: number; coast: Float32Array; half: Uint16Array }> {
  const coast = new Float32Array(res * res * 2);
  const half = new Uint16Array(res * res * 4);
  const cell = B.SIZE / res;
  const halfZero = 0;
  const halfOne = THREE.DataUtils.toHalfFloat(1);
  let sliceStart = performance.now();
  for (let j = 0; j < res; j++) {
    const z = (j + 0.5) * cell - B.SIZE / 2;
    const row = j * res;
    for (let i = 0; i < res; i++) {
      const x = (i + 0.5) * cell - B.SIZE / 2;
      const depth = THREE.MathUtils.clamp(B.depthAt(x, z), -8, 24);
      const shelter = THREE.MathUtils.clamp(B.shelterAt(x, z), 0, 1);
      const o = row + i;
      coast[o * 2] = depth;
      coast[o * 2 + 1] = shelter;
      half[o * 4] = THREE.DataUtils.toHalfFloat(depth);
      half[o * 4 + 1] = THREE.DataUtils.toHalfFloat(shelter);
      half[o * 4 + 2] = halfZero;
      half[o * 4 + 3] = halfOne;
    }
    if (j + 1 < res && performance.now() - sliceStart >= budgetMs) {
      await yieldToPaint();
      sliceStart = performance.now();
    }
  }
  return { res, coast, half };
}

export function ground(scene: THREE.Scene, n: Amounts): TerrainSystem {
  const stride = n.ground + 1;
  const cachedH = new Float32Array(stride * stride).fill(NaN);
  const cachedR = new Float32Array(stride * stride).fill(NaN);
  const gridIndex = (x: number, z: number): number => {
    const gx = ((x / B.SIZE) + 0.5) * n.ground;
    const gz = ((z / B.SIZE) + 0.5) * n.ground;
    const ix = Math.round(gx), iz = Math.round(gz);
    if (ix < 0 || ix > n.ground || iz < 0 || iz > n.ground || Math.abs(gx - ix) > 1e-3 || Math.abs(gz - iz) > 1e-3) return -1;
    return iz * stride + ix;
  };
  const heightAt = (x: number, z: number): number => {
    const k = gridIndex(x, z);
    if (k < 0) return B.heightAt(x, z);
    let h = cachedH[k];
    if (Number.isNaN(h)) cachedH[k] = h = B.heightAt(x, z);
    return h;
  };
  const rockAt = (x: number, z: number): number => {
    const k = gridIndex(x, z);
    if (k < 0) return B.rockAt(x, z);
    let r = cachedR[k];
    if (Number.isNaN(r)) cachedR[k] = r = B.rockAt(x, z);
    return r;
  };
  const terrain = new TerrainSystem(scene, {
    size: B.SIZE, segments: n.ground, waterLevel: 0, heightAt, rockAt, floor: -19, snowLine: null,
    palette: { bed: 0xd9cba4, shore: 0xe6d3a8, grass: 0x46552a, meadow: 0x666a38, rock: 0x6a6259 },
  });
  const place = terrain.mesh.geometry.getAttribute('position'), colour = terrain.mesh.geometry.getAttribute('color'), c = new THREE.Color();
  const normal = terrain.mesh.geometry.getAttribute('normal'), grass = new THREE.Color(0x4f5f2a), sandy = new Float32Array(place.count);
  for (let i = 0; i < place.count; i++) {
    const x = place.getX(i), z = place.getZ(i), s = B.sandAt(x, z), y = place.getY(i);
    // Grass holds on slopes that are not the bare edge of the heads.
    const green = Math.min(1, Math.max(0, (y - 3) / 3)) * (1 - rockAt(x, z)) * Math.min(1, Math.max(0, (normal.getY(i) - 0.62) / 0.14));
    if (green > 0) {
      c.fromBufferAttribute(colour, i).lerp(grass, green * 0.85);
      colour.setXYZ(i, c.r, c.g, c.b);
    }
    // Under the sand there is grass: where the two meet is worked out for each pixel, not here.
    if (s > 0 && y > 0.4) colour.setXYZ(i, grass.r, grass.g, grass.b);
    sandy[i] = Math.min(1, s * 2);
  }
  terrain.mesh.geometry.setAttribute('aSand', new THREE.BufferAttribute(sandy, 1));
  fx(terrain.material).add({
    id: 'sunlight under water',
    slots: {
      color: (prev: N) => {
        // Dry sand runs up into the grass, darker where the last wave has been.
        const p: N = positionWorld, edge: N = fxNoise(p.xz.mul(0.09)).mul(2.4).add(fxNoise(p.xz.mul(0.63)).mul(0.9)).add(1.7).toVar();
        const grain: N = fxNoise(p.xz.mul(2.3)).mul(0.1).add(fxNoise(p.xz.mul(vec3(0.31, 0, 0.9).xz)).mul(0.1)).add(0.88);
        const sand: N = vec3(0.66, 0.52, 0.32).mul(grain).mul(smoothstep(0.12, 0.62, p.y).mul(0.42).add(0.58));
        const on: N = clamp(attribute('aSand', 'float') as N, 0, 1).mul(smoothstep(edge.add(0.9), edge.sub(0.9), p.y)).mul(smoothstep(-0.9, -0.1, p.y));
        return vec4(mix(prev.rgb, sand, on).mul(causticWebNode(p.xz.mul(2.4), p.y.mul(-0.55), uTime.mul(1.3), uSun).mul(4.5).mul(uBelow).add(float(1))), prev.a);
      },
    },
  });
  return terrain;
}

/** Rocks at the foot of the heads, on the bed round the wreck, and spray where the swell meets the stacks. */
function rocks(n: Amounts): Spot[] {
  const rand = random(12), out: Spot[] = [], kind = n.clouds ? 'rock' : 'stone', pick = (): string => `${kind}_${'abc'[Math.floor(rand() * 3)]}`;
  for (let tries = 0; tries < 9000 && out.length < n.rocks; tries++) {
    const x = -290 + rand() * 580, z = -60 + rand() * 230, h = B.heightAt(x, z);
    if (h < -1.6 || h > 2.2 || B.sandAt(x, z) > 0.45) continue;
    out.push({ name: pick(), matrix: at(x, h - 0.2, z, rand() * 6.3, 1.1 + rand() * 2.6) });
  }
  for (const [x, z, s] of [[24, 90, 2.1], [27, 86.5, 1.2], [9, 92, 1.5], [-12, 86, 2.6], [-15, 82, 1.3], [-9.5, 90, 1.1], [33, 74, 2.4], [36, 78, 1.2], [2, 64, 1.1], [-22, 98, 3.1], [45, 96, 3.4], [41, 100, 1.6], [12, 108, 2.8], [-34, 78, 1.8]]) {
    out.push({ name: pick(), matrix: at(x, B.heightAt(x, z) - s * 0.12, z, rand() * 6.3, s) });
  }
  return out;
}
export const barriers = (): SprayBarrier[] => {
  const a = THREE.MathUtils.degToRad(WIND), nx = -Math.cos(a), nz = -Math.sin(a);
  return B.STACKS.map((s) => ({ x: s.x + nx * s.r, z: s.z + nz * s.r, nx, nz, width: s.r * 1.3, height: 0.4 }));
};

export function buildings(scene: THREE.Scene, models: Models, n: Amounts): void {
  const y = (x: number, z: number): number => B.heightAt(x, z), { LIGHTHOUSE: l, JETTY: j, WRECK: w } = B;
  const spots: Spot[] = B.COTTAGES.map((c) => ({ name: c.name, matrix: at(c.x, y(c.x, c.z) + 0.1, c.z, c.yaw) }));
  for (let z = j.z0 + 3; z < j.z1; z += 6) spots.push({ name: 'jetty', matrix: at(j.x, j.deck, z) });
  for (const z of [j.z0 + 12, j.z0 + 30, j.z1 - 3]) spots.push({ name: 'lamp_post', matrix: at(j.x - 1.7, j.deck, z, Math.PI / 2) });
  spots.push({ name: 'harbour_clutter', matrix: at(j.x + 0.6, j.deck + 0.05, j.z1 - 9, 0.3, 0.62) });
  scene.add(models.still(spots, 'village'));
  const top = y(l.x, l.z) + 0.4;
  scene.add(models.still([{ name: 'lighthouse', matrix: at(l.x, top, l.z, l.yaw) }, { name: 'lighthouse_lens', matrix: at(l.x, top + B.LENS_Y, l.z) }], 'lighthouse'));
  scene.add(models.still(B.STACKS.map((s) => ({ name: s.name, matrix: at(s.x, 0, s.z, s.yaw, s.scale) })), 'stacks'));
  scene.add(models.still(rocks(n), 'rocks', n.clouds));
  // Heeled over, half full of sand.
  const lies = at(w.x, y(w.x, w.z) + 0.12, w.z, w.yaw, 1.5).multiply(new THREE.Matrix4().makeRotationZ(0.34)).multiply(new THREE.Matrix4().makeRotationX(-0.06));
  scene.add(models.still([{ name: 'rowing_boat', matrix: lies }], 'wreck'));
}

export function life(scene: THREE.Scene, n: Amounts): void {
  const third = Math.round(n.fish / 3), w = B.WRECK;
  scene.add(fish([
    { x: w.x, y: -2.3, z: w.z + 1, round: 4.4, count: third, length: 0.3 },
    { x: -4, y: -1.9, z: 92, round: 7.5, count: third, length: 0.2 },
    { x: 34, y: -2.8, z: 100, round: 9, count: n.fish - third * 2, length: 0.38 },
  ]));
  const rand = random(31), spots: { x: number; y: number; z: number; tall: number }[] = [];
  // In clumps, by the rocks.
  const clumps = [[-14, 87], [-20, 94], [27, 92], [35, 80], [43, 94], [10, 103], [-33, 82], [50, 86], [-6, 104], [22, 78]];
  while (spots.length < n.weed) {
    const [cx, cz] = clumps[Math.floor(rand() * clumps.length)], a = rand() * 6.283, r = Math.sqrt(rand()) * 3.2, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = B.heightAt(x, z);
    spots.push({ x, y: y - 0.1, z, tall: Math.min(-y * 0.8, 1.2 + rand() * 2.4) });
  }
  scene.add(weed(spots));
}

export async function treesAsync(scene: THREE.Scene, renderer: THREE.WebGPURenderer, n: Amounts): Promise<{ system: BiomeSystem; wind: ReturnType<typeof buildWind> }> {
  const wind = buildWind(), rand = random(77), layout: BiomeLayout = { trees: [], sagebrush: [], tropical: [], agave: [], boulders: [] };
  const a = THREE.MathUtils.degToRad(WIND);
  wind.setDirection?.(Math.cos(a), Math.sin(a));
  for (let tries = 0; tries < 60000 && layout.trees.length < n.trees; tries++) {
    // Thick on the hill, a few on the heads; the lighthouse and the houses stand free.
    const x = -300 + rand() * 600, z = -230 + rand() * 320, h = B.heightAt(x, z);
    if (h < 5.5 || B.sandAt(x, z) > 0.5 || Math.hypot(x - B.LIGHTHOUSE.x, z - B.LIGHTHOUSE.z) < 46 || B.COTTAGES.some((c) => Math.hypot(c.x - x, c.z - z) < 10)) continue;
    const slope = Math.hypot(B.heightAt(x + 3, z) - B.heightAt(x - 3, z), B.heightAt(x, z + 3) - B.heightAt(x, z - 3)) / 6;
    if (slope > 0.7 || Math.sin(x * 0.024 + 1.2) * Math.cos(z * 0.03) + Math.sin((x + z) * 0.012) < -0.5) continue;
    // Few can be seen behind the first rows.
    if (z < -130 && rand() < 0.75) continue;
    const scale = 0.62 + rand() * 0.5;
    layout.trees.push({ x, y: h - 0.35 - Math.max(0, slope - 0.15) * 0.75, z, rotY: rand() * 6.3, scaleXZ: scale, scaleY: scale * (0.86 + rand() * 0.28), species: 'pine', leanX: 0.02, leanZ: -0.03, seed: rand() });
  }
  const lib = await inSteps(buildBiomeTextureLibrarySteps(n.clouds ? 256 : 128, n.leaf), sliceRest(40));
  const system = buildBiomeSystem(layout, wind, lib, renderer);
  if (!n.clouds) system.group.traverse((o) => { o.castShadow = false; });
  scene.add(system.group);
  return { system, wind };
}

export function sea(
  renderer: THREE.WebGPURenderer,
  tier: QualityTier,
  n: Amounts,
  foam: FoamField,
  plain: boolean,
  mirror = false,
  prebakedCoast?: { res: number; coast: Float32Array; half: Uint16Array },
): OpenWaterPro {
  const options: OpenWaterProOptions = {
    tier, baselineOnly: plain, windAngle: WIND, depthAt: B.depthAt, shelterAt: B.shelterAt, coastSize: B.SIZE, coastResolution: n.coast, prebakedCoast, clipLand: true, softShore: true, surfScale: plain ? 0.8 : 0.55,
    mesh: { ...n.sea, foam, radius: 1600, lamps: 0 }, ...(plain ? {} : { waterType: 'lagoon' as const, barriers: barriers(), ...(mirror ? { mirror: true } : {}) }),
  };
  return new OpenWaterPro(renderer, options);
}

const q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
/** A hull that lies in the water: as high and as heeled as the water under its ends and sides, with some weight to it. */
export class Afloat {
  private y = NaN;
  private pitch = 0;
  private roll = 0;
  constructor(readonly object: THREE.Object3D, public x: number, public z: number, public yaw: number, private readonly long: number, private readonly wide: number, private readonly lift = 0, private readonly weight = 1.1) {}

  update(dt: number, heightAt: (x: number, z: number) => number): void {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), l = this.long / 2, w = this.wide / 2, { x, z } = this;
    const bow = heightAt(x + s * l, z + c * l), stern = heightAt(x - s * l, z - c * l), left = heightAt(x + c * w, z - s * w), right = heightAt(x - c * w, z + s * w);
    const y = (bow + stern + left + right) / 4 + this.lift, pitch = -Math.atan2(bow - stern, this.long), roll = Math.atan2(left - right, this.wide) * 0.8;
    const k = Number.isNaN(this.y) ? 1 : 1 - Math.exp(-dt * 3.2 / this.weight);
    this.y = Number.isNaN(this.y) ? y : this.y + (y - this.y) * k;
    this.pitch += (pitch - this.pitch) * k;
    this.roll += (roll - this.roll) * k;
    this.object.position.set(x, this.y, z);
    this.object.quaternion.copy(q.setFromEuler(e.set(this.pitch, this.yaw, this.roll)));
  }
}

export { Dolphins, uSkyLight, uSunLight, uTime };
