/**
 * The City's buildings as the original dresses them (6.8.0, look parity), from its per-building plan (`cityPlan.ts`):
 * - roofs in their own colours (tar, gravel, metal, garden, membrane, terracotta, helipad) inside a rim of the wall's
 *   paint, as `cityMesh.ts`'s roof shader draws them (the port's grey roof slab and parapet are off on these lots);
 * - shopfront awnings in the district's colours, and along some a neon tube with its coloured light on the pavement;
 * - rooftop neon: tubes on the street edges, down the corners where two lit edges meet, a lit sign leaning back over
 *   the roof, halos on the roof and over the street; steady, flickering, chasing, colour-cycling or sweeping, lit at
 *   night (and faintly by day), as `propMaterial` animates them;
 * - the neon's sources for the wet-road reflections (`neonReflect.ts` neonSources).
 *
 * Four draws whatever the city's size: the roofs (two instanced quads a building), the tubes and signs, the awnings
 * (instanced boxes) and the halos (instanced additive quads). Tubes, awnings and halos are packed each time the camera
 * crosses a 32 m cell to those within `range` of it, so a phone pays only for what is near.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, float, Fn, fract, floor, max, min, mix, positionLocal, positionWorld, select, sin, smoothstep, step, texture, uv, vec2, vec3, vec4, dot, length } from 'three/tsl';
import { getMapLotHeight, worldLight, type CityMapFile, type MapLotDef } from '../../src/index';
import {
  AWNING_DEPTH,
  AWNING_HEIGHT,
  awningSign,
  hexRgb,
  SHOP_WORDS,
  NEON_ANIM,
  planCity,
  roofColour,
  wallColour,
  type BuildingLook,
  type PlanBuilding,
  type PlanMap,
  type RoofNeon,
  type Side,
} from './cityPlan';

/** TSL graphs mix node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const OUTWARD: ReadonlyArray<readonly [number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
/** Neon glow (`cityMesh.ts`): rooftop tubes, roof signs, shop tubes. */
const ROOF_TUBE_GLOW = 0.8;
const ROOF_SIGN_GLOW = 0.7;
const SHOP_TUBE_GLOW = 2.2;
/** Tube thickness, m: thick enough to read as a line from the camera above. */
const TUBE = 0.2;
const HALO_PIECE = 7;
const SIGN_HEIGHT = 1.5;
const SIGN_LEAN = 0.95;
const BILLBOARD_HEIGHT = 2.4;
/** The roof's painted rim, m (`roofSurface`: the parapet's edge in the wall's colour × 1.12). */
const RIM = 0.34;
/** Packing cells, m. */
const CELL = 32;

/** One thing to draw: a matrix, a linear colour, and (tubes) the neon's glow, animation, flicker and painted flag. */
interface Item {
  m: THREE.Matrix4;
  rgb: [number, number, number];
  neon?: [glow: number, anim: number, flicker: number, painted: number];
  cx: number;
  cz: number;
}

/** Linear rgb of an sRGB hex, times `k` (three's `Color.set(hex).multiplyScalar(k)`). */
function lin(hex: string, k = 1): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r * k, c.g * k, c.b * k];
}

export interface CityNeonSources {
  /** Packed `[x, z, height, length, r, g, b]` (linear), `NeonReflectRenderer`'s layout. */
  readonly sources: Float32Array;
}

/**
 * Pack items into an instanced mesh (count = items in range). `glow` (tubes) goes in the `aNeon` attribute.
 */
class Packed {
  readonly mesh: THREE.InstancedMesh;
  private readonly colour: THREE.InstancedBufferAttribute;
  private readonly glow: THREE.InstancedBufferAttribute | null;
  private readonly cells = new Map<number, number[]>();

  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    private readonly items: Item[],
    withGlow: boolean,
    name: string,
  ) {
    const n = Math.max(1, items.length);
    this.colour = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.colour.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aTint', this.colour);
    this.glow = withGlow ? new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4) : null;
    if (this.glow) {
      this.glow.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aNeon', this.glow);
    }
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    items.forEach((it, i) => {
      const key = Math.floor(it.cx / CELL) * 100003 + Math.floor(it.cz / CELL);
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    });
    this.mesh.count = 0;
  }

  /** Fill the mesh with the items within `range` of (x, z) (whole cells); all of them when `range` is Infinity. */
  pack(x: number, z: number, range: number): void {
    let k = 0;
    const put = (i: number) => {
      const it = this.items[i];
      this.mesh.setMatrixAt(k, it.m);
      this.colour.setXYZ(k, it.rgb[0], it.rgb[1], it.rgb[2]);
      if (this.glow && it.neon) this.glow.setXYZW(k, it.neon[0], it.neon[1], it.neon[2], it.neon[3]);
      k++;
    };
    if (!Number.isFinite(range)) for (let i = 0; i < this.items.length; i++) put(i);
    else {
      const r = Math.ceil(range / CELL);
      const cx = Math.floor(x / CELL);
      const cz = Math.floor(z / CELL);
      for (let a = cx - r; a <= cx + r; a++) {
        for (let b = cz - r; b <= cz + r; b++) {
          const list = this.cells.get(a * 100003 + b);
          if (list) for (const i of list) put(i);
        }
      }
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.colour.needsUpdate = true;
    if (this.glow) this.glow.needsUpdate = true;
  }

  get total(): number {
    return this.items.length;
  }
}

/** The neon's emission (`propMaterial`): `neon × glow × (0.12 + night)`, with the sign animations and the flicker. */
function neonEmissive(): N {
  return Fn(() => {
    const g = attribute('aNeon', 'vec4') as N;
    const tint = attribute('aTint', 'vec3') as N;
    const t = worldLight.time as N;
    const night = worldLight.night as N;
    const wp = positionWorld as N;
    const seed = fract(sin(dot(floor(wp.xz.div(32)) as N, vec2(12.9898, 78.233)) as N).mul(43758.5453)) as N;
    const anim = g.y;
    const glowK = g.x.toVar();
    // A tired tube: now and then it stutters.
    const burst = step(0.88, fract(t.mul(0.23).add(seed.mul(7))));
    glowK.mulAssign(select(g.z.greaterThan(0.5), float(1).sub(burst.mul(0.8).mul(step(0.45, fract(t.mul(11).add(seed.mul(3)))))), float(1)));
    const along = wp.x.add(wp.z);
    // Chase lights: bright bands running along the tube.
    glowK.mulAssign(select(abs(anim.sub(2)).lessThan(0.5), float(0.3).add(step(0.5, fract(along.mul(1.1).sub(t.mul(1.6)).add(seed))).mul(0.7)), float(1)));
    // Sweep: lights up along its length, holds, goes out, starts again.
    const sw = fract(t.mul(0.22).add(seed)).mul(1.5);
    const at = fract(along.mul(0.11));
    glowK.mulAssign(select(abs(anim.sub(3)).lessThan(0.5), select(sw.lessThan(1.25).and(at.lessThan(sw)), float(1), float(0.12)), float(1)));
    // Colour cycle: the hue turns through its channel rotations.
    const cy = fract(t.mul(0.11).add(seed)).mul(3);
    const cyc = select(cy.lessThan(1), mix(tint, tint.gbr, smoothstep(0.6, 1, cy)), select(cy.lessThan(2), mix(tint.gbr, tint.brg, smoothstep(1.6, 2, cy)), mix(tint.brg, tint, smoothstep(2.6, 3, cy))));
    const neon = select(abs(anim.sub(1)).lessThan(0.5), cyc, tint);
    // A painted sign's neon fades in with the night (by day it shows its paint).
    const day = float(1).sub(smoothstep(0.25, 0.75, night));
    glowK.mulAssign(select(g.w.greaterThan(0.5), float(1).sub(day), float(1)));
    return neon.mul(glowK).mul(float(0.12).add(night));
  })();
}

/** Lit like the rest of the city (sun, sky fill, the street lamps by `addWorldLightTo`), in the item's colour. */
function litMaterial(name: string, emissive: boolean): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  m.name = name;
  m.colorNode = vec4(attribute('aTint', 'vec3') as N, 1);
  if (emissive) m.emissiveNode = neonEmissive();
  return m;
}

/** Characters a row of the shop-word atlas holds (the longest trade, DRY CLEAN / PHARMACY / HOSPITAL, is 9). */
const ATLAS_CHARS = 9;
/** The atlas: one row per SHOP_WORDS entry, each character in its own cell, white on black (a blocky 5×7-ish face). */
function shopWordAtlas(): THREE.CanvasTexture {
  const cw = 40;
  const rh = 56;
  const c = document.createElement('canvas');
  c.width = cw * ATLAS_CHARS;
  c.height = rh * SHOP_WORDS.length;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 50px monospace';
  SHOP_WORDS.forEach((w, row) => {
    for (let k = 0; k < w.length; k++) ctx.fillText(w[k], cw * (k + 0.5), rh * (row + 0.55), cw * 0.92);
  });
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  return t;
}

/**
 * Awnings (`cityMesh.ts` awning()): the canvas in the awning's colour, cream stripes on some, a darker hem along the
 * street edge, and on about half the shop's trade in capitals across the top (dark ink on pale canvas, cream on dark).
 * `aNeon` holds (word, stripes + 2 × north-facing, letters, width).
 */
function awningMaterial(atlas: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  m.name = 'curbside-awnings';
  m.colorNode = Fn(() => {
    const base = attribute('aTint', 'vec3') as N;
    const a = attribute('aNeon', 'vec4') as N;
    const l = positionLocal as N;
    const width = a.w;
    const stripes = fract(a.y.mul(0.5)).mul(2);
    const north = step(1.5, a.y);
    const p = vec2(l.x.mul(width), l.z.mul(AWNING_DEPTH)).toVar();
    const cream = vec3(0.8, 0.76, 0.66);
    const c = mix(base, cream, stripes.mul(step(0.5, fract(p.x.div(0.7))))).toVar();
    c.assign(mix(c, base.mul(0.7), step(AWNING_DEPTH * 0.5 - 0.09, p.y)));
    // Read upright on screen: a north-facing awning's name is turned round.
    p.assign(select(north.greaterThan(0.5), p.negate(), p));
    const len = a.z;
    const cols = len.mul(6).sub(1);
    const cwid = min(float(0.1), width.sub(0.4).div(max(cols, 1)));
    const ch = min(float(0.11), cwid.mul(1.3));
    const x = p.x.div(cwid).add(cols.mul(0.5));
    const y = p.y.add(ch.mul(3.5)).div(ch);
    const inWord = step(0, x).mul(step(x, cols)).mul(step(0, y)).mul(step(y, 7)).mul(step(0.5, len)).mul(step(0.45, l.y));
    c.assign(mix(c, base, inWord.mul(stripes)));
    const ink = select(dot(base, vec3(0.3, 0.55, 0.15)).greaterThan(0.4), vec3(0.05, 0.05, 0.06), cream);
    // The atlas: character cell = 6 columns; row = the word; flipped v (canvas top row is v = 1).
    const u = x.div(6).div(ATLAS_CHARS);
    const v = float(1).sub(a.x.add(float(1).sub(y.div(7))).div(SHOP_WORDS.length));
    const glyph = texture(atlas, vec2(u, v)).r;
    c.assign(mix(c, ink, inWord.mul(smoothstep(0.35, 0.65, glyph))));
    return vec4(c, 1);
  })();
  return m;
}

/** Additive light pools and halos, faded in with the night (`cityMesh.ts` glowMaterial). */
function haloMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.name = 'curbside-neon-halos';
  m.userData.noWorldLight = true;
  m.userData.keepSceneVelocity = true;
  m.colorNode = Fn(() => {
    const d = length(uv().sub(0.5)).mul(2);
    const a = max(float(1).sub(d), 0);
    return vec4((attribute('aTint', 'vec3') as N).mul(a.mul(a)).mul(worldLight.night as N), 1);
  })();
  return m;
}

export interface CityNeon {
  readonly group: THREE.Group;
  /** The neon that can shine in the wet road (packed for `NeonReflectRenderer`). */
  readonly sources: Float32Array;
  /** Buildings dressed, lit roofs and lit shop tubes (for the HUD and tests). */
  readonly counts: { buildings: number; roofNeon: number; shopNeon: number; tubes: number; awnings: number; halos: number };
  /** The plan, by building (in the map's city-lot order). */
  readonly buildings: readonly PlanBuilding[];
  readonly looks: readonly BuildingLook[];
  /** Repack what is near the camera (only when it has moved to another cell or the range changed). */
  update(x: number, z: number, range: number): void;
  dispose(): void;
}

/** Box matrix for the unit box standing on its base (`cityMesh.ts` unitBox): base centre (x, y, z), size, a turn. */
function box(x: number, y: number, z: number, sx: number, sy: number, sz: number, q?: THREE.Quaternion): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  return q ? m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)) : m.makeScale(sx, sy, sz).setPosition(x, y, z);
}

/** A flat quad matrix on the ground (unit plane in XZ), centre (x, y, z), size (sx, sz). */
const flat = (x: number, y: number, z: number, sx: number, sz: number): THREE.Matrix4 => new THREE.Matrix4().makeScale(sx, 1, sz).setPosition(x, y, z);

/**
 * Dress a map's city lots (null for a map with none). Everything sits on the roof the player sees: the rendered wall
 * height (`getMapLotHeight`: the port draws some districts taller than the map file).
 */
export function buildCityNeon(map: CityMapFile): CityNeon | null {
  const plan = planCity(map as unknown as PlanMap);
  if (plan.buildings.length === 0) return null;
  const roofs: Item[] = [];
  const tubes: Item[] = [];
  const awnings: Item[] = [];
  const halos: Item[] = [];
  const sources: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(1, 0, 0);
  let shopNeon = 0;
  let roofNeon = 0;

  plan.buildings.forEach((b, i) => {
    const look = plan.looks[i];
    const lot = map.lots[b.lot] as MapLotDef;
    const h = getMapLotHeight(lot);
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    // The roof: the wall's paint as the rim, the roof's colour inside it. A terracotta roof is the pitched roof
    // (`curbsideWorld.ts`), so it has no flat cap.
    if (look.roof !== 'terracotta') {
      roofs.push({ m: flat(cx, h + 0.02, cz, w, d), rgb: lin(wallColour(b), 1.12), cx, cz });
      roofs.push({ m: flat(cx, h + 0.03, cz, Math.max(0.1, w - 2 * RIM), Math.max(0.1, d - 2 * RIM)), rgb: lin(roofColour(look)), cx, cz });
    }
    const face = (side: number) => (side === 0 ? b.minZ : side === 1 ? b.maxX : side === 2 ? b.maxZ : b.minX);

    // Shopfronts: awnings sloping down and out, a neon tube along some, its light on the pavement.
    for (const s of look.shopfronts) {
      if (!s.awning) continue;
      const [ox, oz] = OUTWARD[s.side];
      const alongX = s.side === 0 || s.side === 2;
      const f = face(s.side);
      const mid = (s.from + s.to) / 2;
      const width = s.to - s.from;
      const ax = alongX ? mid : f + (ox * AWNING_DEPTH) / 2;
      const az = alongX ? f + (oz * AWNING_DEPTH) / 2 : mid;
      const slope = 0.28;
      const q = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(ox, oz)).multiply(new THREE.Quaternion().setFromAxisAngle(xAxis, slope));
      const sign = awningSign(s, b, map.seed);
      const len = sign.word >= 0 ? SHOP_WORDS[sign.word].length : 0;
      awnings.push({ m: box(ax, AWNING_HEIGHT - 0.1, az, width, 0.1, AWNING_DEPTH, q), rgb: lin(s.awning), neon: [sign.word, (sign.stripes ? 1 : 0) + (s.side === 0 ? 2 : 0), len, width], cx: ax, cz: az });
      if (!s.neon) continue;
      shopNeon++;
      const ex = alongX ? mid : f + ox * (AWNING_DEPTH + 0.05);
      const ez = alongX ? f + oz * (AWNING_DEPTH + 0.05) : mid;
      const drop = AWNING_HEIGHT - 0.1 - Math.sin(slope) * (AWNING_DEPTH / 2) - 0.12;
      tubes.push({ m: box(ex, drop, ez, alongX ? width : 0.08, 0.08, alongX ? 0.08 : width), rgb: lin(s.neon), neon: [SHOP_TUBE_GLOW, NEON_ANIM.steady, 0, 0], cx: ex, cz: ez });
      const gx = alongX ? mid : f + ox * 2.4;
      const gz = alongX ? f + oz * 2.4 : mid;
      halos.push({ m: flat(gx, 0.04, gz, alongX ? width + 2 : 4.2, alongX ? 4.2 : width + 2), rgb: lin(s.neon, 0.55), cx: gx, cz: gz });
      sources.push(alongX ? mid : f + ox * AWNING_DEPTH, alongX ? f + oz * AWNING_DEPTH : mid, AWNING_HEIGHT - 0.4, width, ...lin(s.neon));
    }

    const n = look.roofNeon;
    if (n) {
      roofNeon++;
      addRoofNeon(b, h, n, tubes, halos, sources);
    }
  });

  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const roofMesh = new Packed(quad.clone(), litMaterial('curbside-city-roofs', false), roofs, false, 'curbside-city-roofs');
  const tubeMesh = new Packed(unit.clone(), litMaterial('curbside-neon-tubes', true), tubes, true, 'curbside-neon-tubes');
  const atlas = shopWordAtlas();
  const awningMesh = new Packed(unit.clone(), awningMaterial(atlas), awnings, true, 'curbside-awnings');
  const haloMesh = new Packed(quad.clone(), haloMaterial(), halos, false, 'curbside-neon-halos');
  unit.dispose();
  quad.dispose();
  roofMesh.mesh.receiveShadow = true;
  awningMesh.mesh.receiveShadow = true;
  haloMesh.mesh.renderOrder = 1;
  roofMesh.pack(0, 0, Infinity);
  const group = new THREE.Group();
  group.name = 'curbside-city-look';
  group.add(roofMesh.mesh, tubeMesh.mesh, awningMesh.mesh, haloMesh.mesh);

  let lastKey = NaN;
  let lastRange = -1;
  return {
    group,
    sources: new Float32Array(sources),
    counts: { buildings: plan.buildings.length, roofNeon, shopNeon, tubes: tubes.length, awnings: awnings.length, halos: halos.length },
    buildings: plan.buildings,
    looks: plan.looks,
    update(x, z, range) {
      const key = Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
      if (key === lastKey && range === lastRange) return;
      lastKey = key;
      lastRange = range;
      tubeMesh.pack(x, z, range);
      awningMesh.pack(x, z, range);
      haloMesh.pack(x, z, range);
    },
    dispose() {
      group.removeFromParent();
      atlas.dispose();
      for (const p of [roofMesh, tubeMesh, awningMesh, haloMesh]) {
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        p.mesh.dispose();
      }
    },
  };
}

/** Rooftop neon (`cityMesh.ts` addRoofNeon): tubes on the street edges and corners, a leaning sign, halos. */
function addRoofNeon(b: PlanBuilding, height: number, n: RoofNeon, tubes: Item[], halos: Item[], sources: number[]): void {
  const glow: [number, number, number, number] = [ROOF_TUBE_GLOW, n.chase ? NEON_ANIM.chase : NEON_ANIM.steady, n.flicker ? 1 : 0, 0];
  const top = height + 0.08;
  const rgb = lin(n.colour);
  for (let side = 0 as Side; side < 4; side = (side + 1) as Side) {
    if (!(n.edges & (1 << side))) continue;
    const [ox, oz] = OUTWARD[side];
    const alongX = side === 0 || side === 2;
    const face = side === 0 ? b.minZ : side === 1 ? b.maxX : side === 2 ? b.maxZ : b.minX;
    const lo = alongX ? b.minX : b.minZ;
    const hi = alongX ? b.maxX : b.maxZ;
    const len = hi - lo + TUBE;
    const ex = alongX ? (lo + hi) / 2 : face + (ox * TUBE) / 2;
    const ez = alongX ? face + (oz * TUBE) / 2 : (lo + hi) / 2;
    tubes.push({ m: box(ex, top, ez, alongX ? len : TUBE, TUBE, alongX ? TUBE : len), rgb, neon: glow, cx: ex, cz: ez });
    const pieces = Math.max(1, Math.round((hi - lo) / HALO_PIECE));
    const step = (hi - lo) / pieces;
    for (let k = 0; k < pieces; k++) {
      const at = lo + step * (k + 0.5);
      const hx = alongX ? at : face;
      const hz = alongX ? face : at;
      halos.push({ m: flat(hx, top + 0.1, hz, alongX ? step * 1.4 : 3, alongX ? 3 : step * 1.4), rgb: lin(n.colour, 0.2), cx: hx, cz: hz });
      // The wet-road reflections mirror the tube where it is drawn (the port's walls can stand taller than the map's).
      sources.push(hx, hz, height, step, ...rgb);
    }
  }
  if (n.corners) {
    const corners: Array<[number, number, number, number]> = [
      [0, 1, b.maxX, b.minZ],
      [1, 2, b.maxX, b.maxZ],
      [2, 3, b.minX, b.maxZ],
      [3, 0, b.minX, b.minZ],
    ];
    const from = AWNING_HEIGHT + 0.6;
    for (const [s1, s2, x, z] of corners) {
      if (!(n.edges & (1 << s1)) || !(n.edges & (1 << s2)) || height - from < 2) continue;
      const dx = x === b.maxX ? TUBE / 2 : -TUBE / 2;
      const dz = z === b.maxZ ? TUBE / 2 : -TUBE / 2;
      tubes.push({ m: box(x + dx, from, z + dz, TUBE, height - from, TUBE), rgb, neon: glow, cx: x, cz: z });
      halos.push({ m: flat(x + dx * 8, 0.05, z + dz * 8, 3.2, 3.2), rgb: lin(n.colour, 0.25), cx: x, cz: z });
    }
  }
  if (n.sign) {
    const s = n.sign;
    const alongX = s.side === 0 || s.side === 2;
    const mid = (s.from + s.to) / 2;
    const width = s.to - s.from;
    const inset = 0.35;
    const bx = alongX ? mid : s.side === 1 ? b.maxX - inset : b.minX + inset;
    const bz = alongX ? (s.side === 0 ? b.minZ + inset : b.maxZ - inset) : mid;
    const angle = s.side === 0 || s.side === 1 ? SIGN_LEAN : -SIGN_LEAN;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(alongX ? 1 : 0, 0, alongX ? 0 : 1), angle);
    const tall = s.painted ? BILLBOARD_HEIGHT : SIGN_HEIGHT;
    const sign = new THREE.Matrix4().compose(new THREE.Vector3(bx, height, bz), q, new THREE.Vector3(alongX ? width : 0.12, tall, alongX ? 0.12 : width));
    tubes.push({ m: sign, rgb: lin(s.colour), neon: [ROOF_SIGN_GLOW, s.anim, n.flicker ? 1 : 0, s.painted ? 1 : 0], cx: bx, cz: bz });
    const reach = Math.sin(SIGN_LEAN) * tall;
    const gx = alongX ? mid : s.side === 1 ? b.maxX - inset - reach / 2 : b.minX + inset + reach / 2;
    const gz = alongX ? (s.side === 0 ? b.minZ + inset + reach / 2 : b.maxZ - inset - reach / 2) : mid;
    halos.push({ m: flat(gx, height + 0.1, gz, alongX ? width + 3 : 4.5, alongX ? 4.5 : width + 3), rgb: lin(s.colour, 0.28), cx: gx, cz: gz });
    sources.push(alongX ? mid : s.side === 1 ? b.maxX : b.minX, alongX ? (s.side === 0 ? b.minZ : b.maxZ) : mid, height + 0.7, width, ...lin(s.colour));
  }
}

export { hexRgb };
