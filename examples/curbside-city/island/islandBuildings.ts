/**
 * The original's island buildings (`render/island/islandBuildings.ts`), ported 1:1: every box (walls, the piers'
 * decks and posts, rooftop units) one draw, the gable and hip roofs one, the shop signs one. Facades are painted in the
 * shader from each box's local coordinates, as the original's GLSL (here TSL): the Key West houses' siding, corner
 * boards, lattice, doors and shuttered windows, the shops' glass fronts and awnings, the motel's two floors, the
 * police station's band, the trailers' corrugation, plank decks; tin or shingle roofs, ridge caps, drip edges and
 * solar panels; windows lit at night. A country map (Northridge) wears its mountain town's look: log and plank
 * siding, stone chimneys and footings, porches, false fronts.
 *
 * The boxes are merged (each vertex carries its box's local coordinates, size and paints) rather than instanced: the
 * hip roofs bend their own vertices, which the engine's instancing would apply after.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { allAtOnce, type Steps } from '../../../src/core/steps';
import { addWorldLight, interiorRoom, powerAt, worldLight, type CityMapFile } from '../../../src/kits/urban/index';
import { registerPrewarmTextures } from '../../../src/webgpu/core/prewarmTextures';
import { NO_CUT, setShadowCut } from '../../../src/webgpu/core/shadowCut';
import { islandEnv, sheetV, srgb, ubCloudShade, ubHash, ubNoise, type N } from './ubTsl';
import { placeFor } from '../places/index';
import { sharedShadersOn } from '../sharedShaders';
import { textureContext } from '../../../src/core/paper';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, atan, attribute, cameraPosition, clamp, cross, dFdx, dFdy, dot, float, floor, fract, If, length, max, min, mix, normalWorldGeometry, normalize, positionWorld, select, sign, sin, smoothstep, step, texture, uniform, vec2, vec3, vec4 } = TSL as any;
const uRoomsOn = uniform(typeof location === 'undefined' || new URLSearchParams(location.search).get('rooms') !== '0' ? 1 : 0);

/** Facade kinds (aBox.x). */
const KIND = { house: 0, shop: 1, motel: 2, trailer: 3, boathouse: 4, lighthouse: 5, wood: 6, police: 7, fire: 8, hospital: 9, unit: 10, skylight: 11, front: 12, stone: 13 } as const;
const COUNTRY_WALLS: readonly string[] = ['#ece6d8', '#8e3b2e', '#5d6b4a', '#4e5d6e', '#c9a24a', '#efe9dc', '#7a5a40', '#a8584a', '#9aa38a', '#ffffff', '#b89a74', '#6f7f86'];
/** The original's paints (`world/lowKey.ts` WALLS, ROOFS) and shop signs (SIGNS). */
export const WALLS: readonly string[] = ['#f4c7b8', '#f7e3a1', '#b9e4d0', '#a9d2ef', '#f2b5c9', '#efe9dc', '#d9c2ef', '#f6d0a0', '#c9e8a8', '#ffffff', '#e5d3b3', '#9fd8e0'];
export const ROOFS: readonly string[] = ['#8b9096', '#b45a3c', '#6d4c3d', '#5f8f8a', '#a7a49b', '#7e5a44', '#4f6a7a', '#c0b8a8'];
export const SIGNS: ReadonlyArray<{ name: string; colour: string }> = [
  { name: 'SUNNY SIDE DINER', colour: '#ff5a7a' }, { name: 'LOW TIDE BAR', colour: '#3fe0ff' }, { name: 'GULL GAS', colour: '#ffd23f' },
  { name: 'REEF PAWN', colour: '#ffb03f' }, { name: 'WASH & FOLD', colour: '#8cf0ff' }, { name: 'SURF SHACK', colour: '#5dff9a' },
  { name: 'TACKLE BOX', colour: '#ff7b3f' }, { name: 'TIKI LOUNGE', colour: '#ff4fd8' }, { name: 'KEY LIME PIES', colour: '#b6ff4f' },
  { name: 'SALT & SAND', colour: '#ffe9a8' }, { name: 'SCOOTERS', colour: '#4fa8ff' }, { name: 'FROZEN CUSTARD', colour: '#ff9ad5' },
  { name: 'LIQUOR', colour: '#ff3b3b' }, { name: 'USED CARS', colour: '#ffd23f' }, { name: 'TATTOO', colour: '#c77dff' },
  { name: 'SHRIMP HUT', colour: '#ff8a5c' }, { name: 'BAIT & BEER', colour: '#7dffcf' }, { name: 'LAUNDRY', colour: '#8cf0ff' },
  { name: 'PALM MOTEL', colour: '#ff5a7a' }, { name: 'MARINA', colour: '#3fe0ff' }, { name: 'RESPRAY', colour: '#5dff9a' },
  { name: 'POLICE', colour: '#4fa8ff' }, { name: 'HOSPITAL', colour: '#ff4a5a' },
  { name: 'GENERAL STORE', colour: '#ffd98a' }, { name: 'RIDGE GAS', colour: '#5dff9a' }, { name: 'TIMBER DINER', colour: '#ff6a4f' },
  { name: 'ELK LODGE', colour: '#ffb03f' }, { name: 'STUMP BAR', colour: '#ff4fd8' }, { name: 'HARDWARE', colour: '#4fa8ff' },
  { name: 'FEED & SEED', colour: '#b6ff4f' }, { name: 'TRADING POST', colour: '#ffe9a8' }, { name: 'BAKERY', colour: '#ff9ad5' },
  { name: 'CHAINSAW ART', colour: '#ff8a5c' }, { name: 'SALVAGE', colour: '#ffd23f' }, { name: 'MOTOR LODGE', colour: '#3fe0ff' },
  ...['BRINE', 'NIGHT BAIT', 'WAVEBAND', 'NET WORKS', 'TUG CLUB', 'PAWN', 'CUSTOMS', 'HOOK & LINE',
    'FREIGHT', 'TIDE CAFE', 'ICE', 'CRATE 9', 'RADIO', 'UNION', 'DRY GOODS'].map((name, i) =>
    ({ name, colour: ['#ffbb52', '#78efe2', '#f77759'][i % 3] })),
];
const PORCH = 1.8;
/** How far a board's back stays off the slope it lies on, m. */
const LIE = 0.08;
const FLAT = new Set(['shop', 'motel', 'police', 'hospital']);
const rowHeight = (rows: number) => Math.min(112, Math.floor(4096 / rows));
const ATLAS_W = 512;
/** A pier deck's top over the water (`world/islandWater.ts` DECK_TOP), m. */
export const DECK_TOP = 0.75;

const frac = (v: number) => v - Math.floor(v);

/** A box (or roof prism) placed: centre foot (x, y, z), heading, tilt back about its x, size, paints and facts. */
export interface Box { x: number; y: number; z: number; rot: number; w: number; h: number; d: number; kind: number; seed: number; wall: string; roof: string; tilt?: number; hip?: number; solar?: number }
export interface SignBox extends Box { row: number; neon: string }

/** How a pitched roof rises over a building `w` × `d` m: a pyramid from `reach` m either side of the middle (`curbsideWorld.ts`). */
export const pyramidRoof = (w: number, d: number) => ({ rise: Math.min(3.6, Math.min(w, d) * 0.22), reach: 0.527 * d, eaves: -0.04 });

/** What the original's `createIslandBuildings` places: wall boxes, roof prisms, signs (pure: tests pin it). */
export function planIslandBuildings(map: Pick<CityMapFile, 'lots' | 'piers'> & { id?: string }, country: boolean): { boxes: Box[]; gables: Box[]; signs: SignBox[] } {
  const signIndex = new Map(SIGNS.map((s, i) => [s.name, i]));
  const boxes: Box[] = [];
  const gables: Box[] = [];
  const signs: SignBox[] = [];
  const pyramids = placeFor(map.id).buildings.pitched === 'all';
  for (const l of map.lots) {
    if (l.kind === 'lighthouse' || l.kind === 'fire' || l.kind === 'building' || l.style) continue;
    const wall = (country ? COUNTRY_WALLS : placeFor(map.id).buildings.walls ?? WALLS)[l.wall ?? 0];
    const roof = ROOFS[l.roof ?? 0];
    const sign = l.sign ? (signIndex.get(l.sign) ?? -1) : -1;
    const c = Math.cos(l.rot), sn = Math.sin(l.rot);
    const part = (u: number, v: number, y: number, w: number, h: number, d: number, kind: number, paint = wall) =>
      boxes.push({ x: l.x + c * u + sn * v, y, z: l.z - sn * u + c * v, rot: l.rot, w, h, d, kind, seed: l.seed, wall: paint, roof });
    const porch = country && l.kind === 'house' && l.d >= 7 && frac(l.seed * 5.3) < 0.65;
    if (porch) {
      part(0, -PORCH / 2, 0, l.w, l.h, l.d - PORCH, KIND.house);
      part(0, l.d / 2 - PORCH / 2, 0, l.w - 0.6, 0.35, PORCH, KIND.wood, '#8a6a4c');
      for (const u of [-(l.w / 2 - 0.5), l.w / 2 - 0.5, -0.9, 0.9]) part(u, l.d / 2 - 0.2, 0.35, 0.18, l.h - 0.35, 0.18, KIND.wood, '#efe6d6');
    } else boxes.push({ x: l.x, y: 0, z: l.z, rot: l.rot, w: l.w, h: l.h, d: l.d, kind: KIND[l.kind as keyof typeof KIND] ?? KIND.house, seed: l.seed, wall, roof });
    if (country && l.kind === 'house' && frac(l.seed * 3.7) < 0.7) {
      const end = frac(l.seed * 9.1) < 0.5 ? -1 : 1;
      part(end * (l.w / 2 + 0.25), -l.d * 0.12, 0, 1.0, l.h + 2.9 + l.seed, 0.9, KIND.stone, '#8d8a84');
    }
    if (country && l.kind === 'shop' && sign >= 0) part(0, l.d / 2 - 0.12, l.h - 0.3, l.w + 0.3, 1.7, 0.24, KIND.front);
    if (l.kind === 'house') {
      const hip = frac(l.seed * 7.13 + 0.3) < 0.45 ? Math.min(0.5, (l.d + 0.7) / 2 / (l.w + 0.7)) : 0;
      const solar = !country && frac(l.seed * 13.7) < 0.22 ? 1 : 0;
      gables.push({ x: l.x, y: l.h, z: l.z, rot: l.rot, w: l.w + 0.7, h: 1.6 + l.seed * 1.0, d: l.d + 0.7, kind: 0, seed: l.seed, wall, roof, hip, solar });
    }
    if (FLAT.has(l.kind)) rooftop(l.x, l.z, l.rot, l.w, l.d, l.h, l.seed, l.kind === 'hospital');
    if (l.kind === 'boathouse') gables.push({ x: l.x, y: l.h, z: l.z, rot: l.rot, w: l.w + 0.6, h: 2.4, d: l.d + 0.6, kind: 0, seed: l.seed, wall, roof });
    if (sign >= 0) {
      const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
      let sw = Math.min(l.w * 0.86, 4 + SIGNS[sign].name.length * 0.8);
      let sd = Math.min(l.d * 0.4, 3.2);
      const flip = Math.cos(l.rot) < 0 ? Math.PI : 0;
      // On a flat roof it leans over the front. On a pitched one it lies on the slope that looks the reader's way.
      let v = l.d / 2 - sd * 0.75, y = l.h + 0.4, tilt = 0.45;
      const gable = l.kind === 'boathouse';
      if (gable || pyramids) {
        const { rise, reach, eaves } = gable ? { rise: 2.4, reach: l.d / 2 + 0.3, eaves: 0 } : pyramidRoof(l.w, l.d);
        // A pyramid's side narrows to its top: the board keeps to the lower half, clear of the false front.
        if (!gable) { sw = Math.min(sw, l.w * 0.65); sd = Math.min(sd, l.d * 0.2); }
        const up = gable ? 0.5 : 0.28;
        tilt = Math.atan2(rise, reach);
        v = (reach * (1 - up) + LIE * Math.sin(tilt)) * (flip ? -1 : 1);
        y = l.h + eaves + rise * up + LIE * Math.cos(tilt);
      }
      signs.push({ x: l.x + fx * v, y, z: l.z + fz * v, rot: l.rot + flip, tilt, w: sw, h: 0.22, d: sd, kind: 0, seed: l.seed, wall: '#1d1f26', roof: '#1d1f26', row: sign, neon: SIGNS[sign].colour });
    }
  }
  for (const p of map.piers ?? []) {
    const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
    const mid = (p.length - 1) / 2;
    boxes.push({ x: p.x + fx * mid, y: DECK_TOP - 0.3, z: p.z + fz * mid, rot: p.rot, w: p.width, h: 0.3, d: p.length + 1, kind: KIND.wood, seed: 0.3, wall: '#9a7656', roof: '#9a7656' });
    for (let a = 3; a < p.length; a += 4) {
      for (const side of [-1, 1]) {
        const ox = Math.cos(p.rot) * side * (p.width / 2 - 0.1);
        const oz = -Math.sin(p.rot) * side * (p.width / 2 - 0.1);
        boxes.push({ x: p.x + fx * a + ox, y: -0.6, z: p.z + fz * a + oz, rot: p.rot, w: 0.28, h: 1.7, d: 0.28, kind: KIND.wood, seed: 0.7, wall: '#6e5440', roof: '#6e5440' });
      }
    }
  }
  return { boxes, gables, signs };

  function rooftop(x: number, z: number, rot: number, w: number, d: number, h: number, seed: number, helipad: boolean): void {
    let s = Math.floor(seed * 2 ** 31) | 1;
    const rand = () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5), ((s >>> 8) & 0xffff) / 0x10000);
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const put: Array<{ u: number; v: number; r: number }> = [];
    const add = (u: number, v: number, bw: number, bh: number, bd: number, kind: number) => {
      boxes.push({ x: x + c * u + sn * v, y: h, z: z - sn * u + c * v, rot, w: bw, h: bh, d: bd, kind, seed: rand(), wall: '#b8bcc0', roof: '#b8bcc0' });
    };
    const units = Math.min(5, 1 + Math.floor(w / 9) + (rand() < 0.5 ? 1 : 0));
    for (let i = 0, tries = 0; i < units && tries < 30; tries++) {
      const u = (rand() - 0.5) * (w - 3);
      const v = -d / 2 + 1.3 + rand() * (d * 0.42 - 1.3);
      if (helipad && Math.hypot(u, v + d * 0.18) < 4.4) continue;
      if (put.some((p) => Math.hypot(p.u - u, p.v - v) < p.r + 1.1)) continue;
      put.push({ u, v, r: 1.1 });
      add(u, v, 1.3, 0.85, 1.1, KIND.unit);
      if (rand() < 0.5) add(u + 1.1, v + 0.4, 0.22, 0.7, 0.22, KIND.unit);
      i++;
    }
    if (!helipad && rand() < 0.6) {
      const u = (rand() - 0.5) * (w - 4);
      const v = -d / 2 + 1.6 + rand() * (d * 0.3);
      if (!put.some((p) => Math.hypot(p.u - u, p.v - v) < p.r + 1.2)) add(u, v, 1.6, 0.2, 1.1, KIND.skylight);
    }
  }
}

/** A unit box (x, z ±0.5, y 0..1): positions and normals, non-indexed. */
function unitBox(): { p: number[]; n: number[] } {
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  g.translate(0, 0.5, 0);
  const out = { p: Array.from(g.getAttribute('position').array as Float32Array), n: Array.from(g.getAttribute('normal').array as Float32Array) };
  g.dispose();
  return out;
}

/** A gable roof's prism (`gableGeometry`): ridge along x at y = 1, eaves at z = ±0.5. */
function gablePrism(): { p: number[]; n: number[] } {
  const p: number[] = [];
  const n: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], nx: number, ny: number, nz: number) => {
    p.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) n.push(nx, ny, nz);
  };
  const s = 1 / Math.SQRT2;
  quad([-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0], [-0.5, 1, 0], 0, s, s);
  quad([0.5, 0, -0.5], [-0.5, 0, -0.5], [-0.5, 1, 0], [0.5, 1, 0], 0, s, -s);
  p.push(-0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0);
  for (let i = 0; i < 3; i++) n.push(-1, 0, 0);
  p.push(0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0);
  for (let i = 0; i < 3; i++) n.push(1, 0, 0);
  return { p, n };
}

/** Boxes merged into one geometry; each vertex carries its local position and normal, size, facts and paints. */
function* mergeBoxes(list: readonly Box[], shape: { p: number[]; n: number[] }, roof: boolean, extra?: (b: Box) => number[]): Steps<THREE.BufferGeometry> {
  const vc = shape.p.length / 3;
  const total = vc * list.length;
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3);
  const local = new Float32Array(total * 3), localN = new Float32Array(total * 3);
  const size = new Float32Array(total * 3), meta = new Float32Array(total * 4);
  const wall = new Float32Array(total * 3), roofC = new Float32Array(total * 3);
  const ex = extra ? new Float32Array(total * 4) : null;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qt = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(1, 0, 0);
  const v = new THREE.Vector3(), nv = new THREE.Vector3(), col = new THREE.Color();
  const nm = new THREE.Matrix3();
  let k = 0;
  for (const [at, b] of list.entries()) {
    if (at % 64 === 63) yield 'houses';
    q.setFromAxisAngle(up, b.rot);
    if (b.tilt) q.multiply(qt.setFromAxisAngle(side, b.tilt));
    m.compose(new THREE.Vector3(b.x, b.y, b.z), q, new THREE.Vector3(b.w, b.h, b.d));
    nm.getNormalMatrix(m);
    const hip = b.hip ?? 0;
    col.set(b.wall);
    const wr = col.r, wg = col.g, wb = col.b;
    col.set(b.roof);
    const e = extra?.(b);
    for (let i = 0; i < vc; i++, k++) {
      let lx = shape.p[i * 3], ly = shape.p[i * 3 + 1], lz = shape.p[i * 3 + 2];
      let lnx = shape.n[i * 3], lny = shape.n[i * 3 + 1], lnz = shape.n[i * 3 + 2];
      local.set([lx, ly, lz], k * 3);
      localN.set([lnx, lny, lnz], k * 3);
      if (roof) {
        // A hip: the ridge's ends come in, and the ends lean back at the same pitch.
        if (Math.abs(lnx) > 0.5) {
          const l = Math.hypot(lnx, 2 * hip);
          lnx /= l;
          lny = (2 * hip) / l;
          lnz = 0;
        }
        if (ly > 0.5) lx *= 1 - 2 * hip;
      }
      v.set(lx, ly, lz).applyMatrix4(m);
      pos.set([v.x, v.y, v.z], k * 3);
      nv.set(lnx, lny, lnz).applyMatrix3(nm).normalize();
      nrm.set([nv.x, nv.y, nv.z], k * 3);
      size.set([b.w, b.h, b.d], k * 3);
      meta.set([b.kind, b.seed, hip, b.solar ?? 0], k * 4);
      wall.set([wr, wg, wb], k * 3);
      roofC.set([col.r, col.g, col.b], k * 3);
      if (ex && e) ex.set(e, k * 4);
      void lz;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('aLocal', new THREE.BufferAttribute(local, 3));
  g.setAttribute('aLocalN', new THREE.BufferAttribute(localN, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 3));
  g.setAttribute('aBox', new THREE.BufferAttribute(meta, 4));
  g.setAttribute('aWall', new THREE.BufferAttribute(wall, 3));
  g.setAttribute('aRoof', new THREE.BufferAttribute(roofC, 3));
  if (ex) g.setAttribute('aExtra', new THREE.BufferAttribute(ex, 4));
  g.computeBoundingSphere();
  return g;
}

/** The varyings every box material reads. */
function boxInputs() {
  return {
    box: attribute('aBox', 'vec4') as N,
    roofC: attribute('aRoof', 'vec3') as N,
    wallC: attribute('aWall', 'vec3') as N,
    local: attribute('aLocal', 'vec3') as N,
    localN: attribute('aLocalN', 'vec3') as N,
    size: attribute('aSize', 'vec3') as N,
    world: positionWorld,
  };
}

/** Log courses (`LOGS_GLSL`). */
function logs(y: N, seed: N): N {
  const f = fract(y.div(0.3));
  const row = floor(y.div(0.3));
  const wood = vec3(0.5, 0.33, 0.2).mul(ubHash(vec2(row, seed.mul(53))).mul(0.3).add(0.82));
  const c = wood.mul(sin(f.mul(3.1416)).mul(0.45).add(0.62));
  return mix(c, vec3(0.78, 0.74, 0.64), step(f, 0.07));
}

/** Snow on a mountain town's upward faces in a snow shower (`SNOWED`). */
function snowed(c: N, world: N): N {
  const up = abs(normalize(cross(dFdx(world), dFdy(world))).y);
  const k = smoothstep(0.3, 0.7, up).mul(islandEnv.snow.mul(1.5).sub(0.1).clamp(0, 1));
  return mix(c, vec3(0.6, 0.62, 0.66).mul(ubNoise(world.xz.mul(0.7)).mul(0.1).add(0.92)), k);
}

/** The walls' material (`wallMaterial` + `FACADE_GLSL`). */
function wallMaterial(country: boolean, port: boolean): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  mat.name = 'curbside-island-walls';
  const shared = sharedShadersOn() && !port;
  const uCountry = shared ? uniform(country ? 1 : 0) : null;
  const masonry = (TSL.property as N)('float', 'portMasonry');
  if (port) mat.userData.portMasonry = masonry;
  const I = boxInputs();
  const night = worldLight.night;
  const late = worldLight.late;
  const skyTint = worldLight.skyTint;
  const glowOut = vec3(0).toVar('islGlow');
  const facade = TSL.Fn(() => {
    const kind = I.box.x.toVar();
    const seed = I.box.y.toVar();
    const n = I.localN;
    const vLocal = I.local;
    const vSize = I.size;
    const wall = I.wallC;
    const roofC = I.roofC;
    const h = vLocal.y.mul(vSize.y).toVar();
    const out = vec3(0).toVar();
    const done = float(0).toVar();
    const winHash = (p: N) => ubHash(p.add(floor(seed.mul(997))));
    const accent = (hsh: N): N => {
      const aCountry = select(hsh.lessThan(0.22), vec3(0.5, 0.14, 0.1), select(hsh.lessThan(0.42), vec3(0.14, 0.26, 0.17), select(hsh.lessThan(0.58), vec3(0.13, 0.17, 0.28), select(hsh.lessThan(0.7), vec3(0.7, 0.52, 0.18), roofC.mul(0.85)))));
      const aTown = select(hsh.lessThan(0.18), vec3(0.1, 0.42, 0.45), select(hsh.lessThan(0.34), vec3(0.14, 0.2, 0.36), select(hsh.lessThan(0.5), vec3(0.17, 0.33, 0.22), select(hsh.lessThan(0.64), vec3(0.85, 0.42, 0.35), select(hsh.lessThan(0.74), vec3(0.95, 0.78, 0.3), roofC.mul(0.85))))));
      return uCountry ? mix(aTown, aCountry, uCountry) : (country ? aCountry : aTown);
    };
    glowOut.assign(vec3(0));
    if (port) masonry.assign(0);

    If(kind.greaterThan(12.5), () => {
      // Stone (a chimney): rough courses, a dark flue on top.
      const qx = select(abs(n.x).greaterThan(0.5), vLocal.z.mul(vSize.z), vLocal.x.mul(vSize.x));
      const row = floor(h.div(0.32));
      const st = ubHash(vec2(floor(qx.div(0.42).add(row.mul(0.5))), row));
      const c = wall.mul(st.mul(0.3).add(0.78)).mul(float(1).sub(max(step(0.86, fract(h.div(0.32))), step(fract(qx.div(0.42).add(row.mul(0.5))), 0.07)).mul(0.35))).toVar();
      If(n.y.greaterThan(0.5), () => {
        c.assign(mix(c, vec3(0.05), step(length(vLocal.xz.mul(vSize.xz)), 0.25)));
      });
      out.assign(c);
      done.assign(1);
    }).ElseIf(kind.greaterThan(11.5), () => {
      // A false front.
      const width = select(abs(n.z).greaterThan(0.5), vSize.x, vSize.z);
      const u = vLocal.x.mul(width);
      const c = wall.mul(ubHash(vec2(floor(u.div(0.3)), 2)).mul(0.1).add(0.9)).mul(float(1).sub(step(fract(u.div(0.3)), 0.06).mul(0.18))).toVar();
      If(abs(n.y).greaterThan(0.5), () => {
        out.assign(wall.mul(0.8));
      }).ElseIf(n.z.lessThan(0.5), () => {
        out.assign(c.mul(0.8));
      }).Else(() => {
        c.assign(mix(c, vec3(0.93, 0.9, 0.84), max(step(vSize.y.sub(0.28), h), step(width.mul(0.5).sub(0.16), abs(u)))));
        out.assign(c.mul(float(1).sub(step(abs(h.sub(vSize.y).add(0.33)), 0.04).mul(0.3))));
      });
      done.assign(1);
    }).ElseIf(kind.greaterThan(9.5), () => {
      // Rooftop units, vent pipes, skylights.
      const metal = vec3(0.7, 0.72, 0.74).mul(ubNoise(I.world.xz.mul(2)).mul(0.06).add(0.94)).toVar();
      const p = vLocal.xz.mul(vSize.xz).toVar();
      If(vSize.x.lessThan(0.5), () => {
        out.assign(metal.mul(select(n.y.greaterThan(0.5), float(0.25), float(0.62))));
      }).ElseIf(n.y.lessThan(-0.5), () => {
        out.assign(metal.mul(0.5));
      }).ElseIf(kind.greaterThan(10.5), () => {
        const inner = step(abs(p.x), vSize.x.mul(0.5).sub(0.1)).mul(step(abs(p.y), vSize.z.mul(0.5).sub(0.1)));
        const glass = mix(vec3(0.12, 0.17, 0.22), skyTint.mul(0.7), float(0.45).sub(vLocal.x.mul(0.2)));
        out.assign(select(n.y.lessThan(0.5), metal.mul(0.85), mix(metal, glass, inner)));
      }).ElseIf(n.y.greaterThan(0.5), () => {
        const f = p.sub(vec2(vSize.x.mul(0.15), 0));
        const r = length(f);
        const blade = step(0.5, fract(atan(f.y, f.x).div(6.2832).mul(3).add(worldLight.time.mul(seed.add(1.5)))));
        const c = mix(metal, vec3(0.1).add(blade.mul(0.1)), step(r, 0.38)).toVar();
        c.assign(mix(c, metal.mul(0.6), step(abs(r.sub(0.4)), 0.03)));
        out.assign(c.mul(float(1).sub(step(fract(p.y.div(0.12)), 0.3).mul(step(0.45, r)).mul(step(p.x, -0.15)).mul(0.15))));
      }).Else(() => {
        out.assign(metal.mul(step(0.4, fract(h.div(0.07))).mul(0.22).add(0.78)).mul(step(0.1, h).mul(0.15).add(0.85)));
      });
      done.assign(1);
    }).ElseIf(n.y.greaterThan(0.5), () => {
      // Roof tops (flat roofs).
      const edge = min(float(0.5).sub(abs(vLocal.x)), float(0.5).sub(abs(vLocal.z))).mul(min(vSize.x, vSize.z)).toVar();
      If(kind.greaterThan(5.5).and(kind.lessThan(6.5)), () => {
        out.assign(wall.mul(step(0.5, fract(vLocal.x.mul(vSize.x).div(0.3).add(0.5))).mul(0.15).add(0.85)));
      }).ElseIf(kind.greaterThan(2.5).and(kind.lessThan(3.5)), () => {
        const t = mix(roofC, vec3(0.86, 0.87, 0.88), 0.6).mul(step(0.5, fract(vLocal.z.mul(vSize.z).div(0.6))).mul(0.1).add(0.9));
        out.assign(t.mul(mix(0.8, 1, smoothstep(0, 0.3, edge))));
      }).Else(() => {
        const r = mix(roofC, vec3(0.8, 0.8, 0.78), 0.4).mul(ubNoise(I.world.xz.mul(0.7)).mul(0.1).add(0.9)).toVar();
        r.mulAssign(float(1).sub(step(fract(vLocal.z.mul(vSize.z).div(1.5)), 0.04).mul(0.07)));
        r.mulAssign(float(1).sub(step(0.86, ubHash(floor(I.world.xz.div(2.3)).add(7))).mul(0.08)));
        r.mulAssign(mix(0.72, 1, smoothstep(0.3, 0.75, edge)));
        If(kind.greaterThan(8.5), () => {
          const p = vec2(vLocal.x.mul(vSize.x), vLocal.z.mul(vSize.z).add(vSize.z.mul(0.18)));
          const rr = length(p);
          const hx = abs(p.x), hz = abs(p.y);
          const mark = max(step(abs(rr.sub(3)), 0.16), max(step(abs(hx.sub(0.75)), 0.17).mul(step(hz, 1.2)), step(hx, 0.75).mul(step(hz, 0.15))));
          r.assign(mix(r, mix(vec3(0.24, 0.26, 0.28), vec3(0.95), mark), step(rr, 3.4)));
        });
        out.assign(mix(r, wall.mul(1.05), step(edge, 0.3)));
      });
      done.assign(1);
    }).ElseIf(n.y.lessThan(-0.5), () => {
      out.assign(wall.mul(0.5));
      done.assign(1);
    });

    If(done.lessThan(0.5), () => {
      const front = n.z.greaterThan(0.5);
      const back = n.z.lessThan(-0.5);
      const width = select(abs(n.z).greaterThan(0.5), vSize.x, vSize.z).toVar();
      const u = select(abs(n.z).greaterThan(0.5), vLocal.x.mul(sign(n.z)), vLocal.z.negate().mul(sign(n.x))).mul(width).toVar();
      const v = h;
      const c = wall.mul(ubNoise(I.world.xz.mul(1.3).add(I.world.y)).mul(0.06).add(0.94)).toVar();
      If(kind.greaterThan(5.5).and(kind.lessThan(6.5)), () => {
        // Wood: planks across a deck.
        const plank = fract(vLocal.z.mul(vSize.z).div(0.32));
        out.assign(wall.mul(ubHash(vec2(floor(vLocal.z.mul(vSize.z).div(0.32)), 3)).mul(0.18).add(0.82)).mul(step(0.1, plank).mul(0.15).add(0.85)));
      }).Else(() => {
        const gGlass = float(0).toVar();
        const gFrame = float(0).toVar();
        const gShut = float(0).toVar();
        const gLocal = vec2(0).toVar();
        const glass = float(0).toVar();
        const door = float(0).toVar();
        const idx = float(0).toVar();
        const trim = select(wall.x.add(wall.y).add(wall.z).mul(0.333).greaterThan(0.92), min(roofC.mul(1.15), vec3(1)), vec3(0.95, 0.94, 0.9)).toVar();
        const doorC = accent(fract(seed.mul(23.7))).toVar();
        const half = width.mul(0.5);
        const pane = (cu: N, cv: N, hw: number, hh: number, uu: N = u, vv: N = v): N => step(abs(uu.sub(cu)), hw).mul(step(abs(vv.sub(cv)), hh));
        const addWindow = (uu: N, vv: N, cu: N, cv: number, hw: number, hh: number, bars: number, shutters: N) => {
          const du = uu.sub(cu).toVar();
          const dv = vv.sub(cv).toVar();
          const inner = step(abs(du), hw).mul(step(abs(dv), hh)).toVar();
          const outer = step(abs(du), hw + 0.08).mul(step(abs(dv), hh + 0.08));
          const sill = step(abs(du), hw + 0.16).mul(step(abs(dv.add(hh + 0.13)), 0.05));
          const bar = inner.mul(bars).mul(max(step(abs(du), 0.03), step(abs(dv), 0.03)));
          gGlass.assign(max(gGlass, inner.sub(bar)));
          gFrame.assign(max(gFrame, max(max(outer.sub(inner), sill), bar)));
          gShut.assign(max(gShut, float(shutters).mul(step(abs(abs(du).sub(hw + 0.3)), 0.2)).mul(step(abs(dv), hh + 0.08))));
          If(inner.greaterThan(0.5), () => {
            gLocal.assign(vec2(du.div(hw), dv.div(hh)));
          });
        };
        If(kind.lessThan(0.5), () => {
          // House.
          const sid = fract(seed.mul(37)).toVar();
          const isLog = uCountry ? sid.lessThan(0.45).and(uCountry.greaterThan(0.5)) : (country ? sid.lessThan(0.45) : float(0).greaterThan(1));
          if (uCountry) {
            If(uCountry.greaterThan(0.5), () => {
              If(isLog, () => {
                c.assign(logs(I.world.y, seed));
              });
              If(sid.greaterThanEqual(0.45).and(sid.lessThan(0.6)), () => {
                sid.assign(0.7);
              });
            });
          } else if (country) {
            If(isLog, () => {
              c.assign(logs(I.world.y, seed));
            });
            If(sid.greaterThanEqual(0.45).and(sid.lessThan(0.6)), () => {
              sid.assign(0.7);
            });
          }
          If(isLog.not(), () => {
            If(sid.lessThan(0.6), () => {
              const f = fract(v.div(0.2));
              c.mulAssign(f.mul(0.04).add(0.96).mul(float(1).sub(smoothstep(0.8, 1, f).mul(0.13))));
            }).ElseIf(sid.lessThan(0.85), () => {
              const b = abs(fract(u.div(0.6)).sub(0.5)).mul(0.6);
              c.mulAssign(float(1).add(step(b, 0.035).mul(0.07)).sub(step(0.035, b).mul(step(b, 0.06)).mul(0.08)));
            }).Else(() => {
              const row = floor(v.div(0.24));
              const t = u.div(0.22).add(row.mul(0.5));
              c.mulAssign(ubHash(vec2(floor(t), row)).mul(0.08).add(0.92).mul(float(1).sub(step(0.85, fract(v.div(0.24))).mul(0.12)).sub(step(fract(t), 0.06).mul(0.08))));
            });
          });
          const shutters = step(fract(seed.mul(11.3)), 0.55);
          c.mulAssign(float(1).sub(smoothstep(vSize.y.sub(0.7), vSize.y.sub(0.2), v).mul(0.18)));
          c.assign(mix(c, trim, max(step(half.sub(0.14), abs(u)), step(vSize.y.sub(0.2), v))));
          If(v.lessThan(0.45), () => {
            if (uCountry) {
              If(uCountry.greaterThan(0.5), () => {
                const st = ubHash(floor(vec2(u.div(0.5).add(step(0.22, v).mul(0.5)), v.div(0.22))));
                c.assign(vec3(0.5, 0.49, 0.46).mul(st.mul(0.35).add(0.75)).mul(float(1).sub(step(fract(v.div(0.22)), 0.12).mul(0.3))));
              }).Else(() => {
                const lat = max(step(fract(u.add(v).div(0.2)), 0.25), step(fract(u.sub(v).div(0.2)), 0.25));
                c.assign(mix(vec3(0.07), trim.mul(0.8), max(lat, step(0.38, v))));
              });
            } else if (country) {
              const st = ubHash(floor(vec2(u.div(0.5).add(step(0.22, v).mul(0.5)), v.div(0.22))));
              c.assign(vec3(0.5, 0.49, 0.46).mul(st.mul(0.35).add(0.75)).mul(float(1).sub(step(fract(v.div(0.22)), 0.12).mul(0.3))));
            } else {
              const lat = max(step(fract(u.add(v).div(0.2)), 0.25), step(fract(u.sub(v).div(0.2)), 0.25));
              c.assign(mix(vec3(0.07), trim.mul(0.8), max(lat, step(0.38, v))));
            }
          });
          If(front, () => {
            door.assign(pane(float(0), float(1.1), 0.48, 1.05));
            gFrame.assign(pane(float(0), float(1.15), 0.58, 1.15).sub(door));
            addWindow(u, v, width.mul(-0.28), 1.6, 0.55, 0.55, 1, shutters);
            addWindow(u, v, width.mul(0.28), 1.6, 0.55, 0.55, 1, shutters);
            idx.assign(step(0, u));
          }).Else(() => {
            const cell = floor(u.div(3).add(0.5));
            If(abs(u).lessThan(half.sub(1)), () => {
              addWindow(fract(u.div(3).add(0.5)).mul(3).sub(1.5), v, float(0), 1.6, 0.42, 0.5, 1, float(0));
            });
            idx.assign(cell.add(select(back, float(10), float(20))).add(n.x.mul(5)));
          });
        }).ElseIf(kind.lessThan(1.5).or(kind.greaterThan(3.5).and(kind.lessThan(4.5))), () => {
          // Shop / boathouse.
          if (uCountry) {
            If(uCountry.greaterThan(0.5), () => {
              const bb = abs(fract(u.div(0.5)).sub(0.5)).mul(0.5);
              c.mulAssign(ubHash(vec2(floor(u.div(0.5)), 4)).mul(0.08).add(0.92).mul(float(1).add(step(bb, 0.03).mul(0.06)).sub(step(0.03, bb).mul(step(bb, 0.05)).mul(0.08))));
            }).Else(() => {
              c.mulAssign(ubNoise(vec2(u, v).mul(5)).mul(0.08).add(0.95));
            });
          } else if (country) {
            const bb = abs(fract(u.div(0.5)).sub(0.5)).mul(0.5);
            c.mulAssign(ubHash(vec2(floor(u.div(0.5)), 4)).mul(0.08).add(0.92).mul(float(1).add(step(bb, 0.03).mul(0.06)).sub(step(0.03, bb).mul(step(bb, 0.05)).mul(0.08))));
          } else c.mulAssign(ubNoise(vec2(u, v).mul(5)).mul(0.08).add(0.95));
          c.assign(mix(c, trim, step(vSize.y.sub(0.4), v)));
          c.mulAssign(float(1).sub(step(abs(v.sub(vSize.y).add(0.44)), 0.04).mul(0.2)));
          If(front, () => {
            const bay = fract(u.div(3.2).add(0.5));
            glass.assign(step(0.07, bay).mul(step(bay, 0.93)).mul(step(0.35, v)).mul(step(v, 2.8)).mul(step(abs(u), half.sub(0.5))));
            glass.mulAssign(float(1).sub(step(abs(v.sub(2.2)), 0.03)));
            door.assign(pane(float(0), float(1.15), 0.75, 1.15));
            const awning = step(2.9, v).mul(step(v, 3.3)).mul(step(abs(u), half.sub(0.3)));
            c.assign(mix(c, mix(roofC, vec3(0.95), step(0.5, fract(u.div(0.9)))).mul(float(1).sub(step(3.22, v).mul(0.25))), awning));
            If(kind.greaterThan(3.5), () => {
              door.assign(pane(float(0), float(1.8), 2.2, 1.8));
              glass.assign(0);
              doorC.assign(wall.mul(step(0.5, fract(v.div(0.3))).mul(0.1).add(0.75)));
            });
          }).ElseIf(back, () => {
            door.assign(pane(half.mul(0.45), float(1.05), 0.5, 1.05));
            doorC.assign(vec3(0.45, 0.47, 0.5));
          }).Else(() => {
            If(abs(u).lessThan(half.sub(1.5)), () => {
              addWindow(fract(u.div(4).add(0.5)).mul(4).sub(2), v, float(0), 1.9, 0.45, 0.5, 1, float(0));
            });
            idx.assign(floor(u.div(4)).add(30));
          });
        }).ElseIf(kind.lessThan(2.5), () => {
          // Motel: two floors of doors and windows, a walkway with a railing.
          c.mulAssign(ubNoise(vec2(u, v).mul(5)).mul(0.08).add(0.95));
          const floor_ = step(3.3, v);
          const lv = v.sub(floor_.mul(3.3)).toVar();
          const bay = fract(u.div(3.6).add(0.5)).mul(3.6).sub(1.8).toVar();
          doorC.assign(accent(fract(seed.mul(23.7).add(0.3))));
          If(front, () => {
            If(abs(u).lessThan(half.sub(0.8)), () => {
              door.assign(pane(float(-0.9), float(1), 0.45, 1, bay, lv));
              addWindow(bay, lv, float(0.6), 1.5, 0.55, 0.45, 0, float(0));
            });
            idx.assign(floor(u.div(3.6).add(0.5)).add(floor_.mul(40)));
            c.assign(mix(c, vec3(0.85), step(abs(v.sub(3.25)), 0.12)));
            const rail = max(step(abs(v.sub(4.2)), 0.04), step(fract(u.div(0.16)), 0.22).mul(step(3.37, v)).mul(step(v, 4.2)));
            c.assign(mix(c, trim, rail));
            door.mulAssign(float(1).sub(rail));
            gGlass.mulAssign(float(1).sub(rail));
            gFrame.mulAssign(float(1).sub(rail));
          }).Else(() => {
            If(back, () => {
              addWindow(bay, lv, float(0), 1.65, 0.55, 0.42, 1, float(0));
            });
            idx.assign(floor(u.div(3.6).add(0.5)).add(floor_.mul(40)).add(80));
          });
        }).ElseIf(kind.greaterThan(6.5).and(kind.lessThan(7.5)).or(kind.greaterThan(8.5)), () => {
          // Police station / hospital.
          c.mulAssign(float(1).sub(step(fract(v.div(1.4)), 0.03).mul(0.06)).sub(step(fract(u.div(2.4)), 0.02).mul(0.05)));
          const band = step(abs(v.sub(3.35)), 0.22);
          c.assign(mix(c, select(kind.greaterThan(8.5), vec3(0.72, 0.08, 0.1), vec3(0.1, 0.22, 0.55)), band));
          trim.assign(vec3(0.32, 0.34, 0.37));
          If(front, () => {
            glass.assign(pane(float(0), float(1.2), 1.1, 1.2).mul(float(1).sub(step(abs(u), 0.03))));
            If(abs(u).greaterThan(1.9).and(abs(u).lessThan(half.sub(0.9))), () => {
              addWindow(fract(u.div(3).add(0.5)).mul(3).sub(1.5), v, float(0), 1.6, 1.2, 0.55, 0, float(0));
            });
            idx.assign(floor(u.div(3).add(0.5)).add(50));
          }).Else(() => {
            If(back.not().and(abs(u).lessThan(half.sub(1))), () => {
              addWindow(fract(u.div(3).add(0.5)).mul(3).sub(1.5), v, float(0), 1.7, 1.0, 0.45, 0, float(0));
            });
            idx.assign(floor(u.div(3).add(0.5)).add(60).add(n.x.mul(5)));
          });
        }).ElseIf(kind.lessThan(3.5), () => {
          // Trailer.
          c.mulAssign(step(0.5, fract(u.div(0.12))).mul(0.06).add(0.94));
          c.assign(mix(c, roofC, step(abs(v.sub(1.6)), 0.18).mul(0.9)));
          trim.assign(vec3(0.78, 0.8, 0.82));
          doorC.assign(c.mul(0.8));
          If(abs(n.x).greaterThan(0.5), () => {
            addWindow(fract(u.div(3.5).add(0.5)).mul(3.5).sub(1.75), v, float(0), 1.55, 0.6, 0.35, 0, float(0));
            door.assign(pane(float(0), float(1), 0.4, 1).mul(step(0, n.x)));
            idx.assign(floor(u.div(3.5).add(0.5)).add(n.x.mul(7)));
          }).ElseIf(front, () => {
            addWindow(u, v, float(0), 1.55, 0.6, 0.4, 0, float(0));
          });
        });
        if (port) {
          // Upper floors on the port's tall lots. Building-local coordinates
          // keep window spacing and mullions stable across camera movement.
          const start = select(kind.equal(2), float(6.6), float(3.46));
          const row = floor(v.sub(start).div(3.08));
          const rowBase = start.add(row.mul(3.08));
          const columns = max(1, floor(width.div(3.15)));
          const bay = u.div(width).add(0.5).mul(columns);
          const local = fract(bay).sub(0.5).mul(width.div(columns));
          If(v.greaterThan(start).and(rowBase.add(2.44).lessThan(vSize.y)), () => {
            const tall = v.sub(rowBase);
            addWindow(local, tall, float(0), 1.42, 0.98, 0.77, 1, float(0));
            idx.assign(floor(bay).add(row.mul(41)).add(n.x.mul(15)));
            c.mulAssign(mix(0.68, 1, smoothstep(0, 0.23, tall)));
          });
          // Soot under the coping and damp rising out of the plinth.
          c.mulAssign(smoothstep(0, 1.28, v).mul(.34).add(.66));
          c.mulAssign(smoothstep(0, .66, vSize.y.sub(v)).mul(.29).add(.71));
          masonry.assign(float(1).sub(max(max(gGlass, glass), max(gFrame, door))));
        }
        If(kind.greaterThan(0.5), () => {
          c.mulAssign(float(1).sub(float(1).sub(smoothstep(0.25, 0.35, v)).mul(0.18)));
        });
        c.assign(mix(c, trim, gFrame));
        c.assign(mix(c, accent(fract(seed.mul(5.1).add(0.6))).mul(step(0.5, fract(v.div(0.09))).mul(0.15).add(0.85)), gShut.mul(float(1).sub(gFrame))));
        const doorIn = door.mul(float(1).sub(glass));
        c.assign(mix(c, doorC.mul(step(0.5, fract(v.div(0.7))).mul(0.08).add(0.92)), doorIn));
        const wid = winHash(vec2(idx, kind));
        const lit = step(wid, float(1).sub(late).mul(0.5).add(0.25));
        const upv = gLocal.y.mul(0.5).add(0.5);
        const paneC = mix(vec3(0.1, 0.14, 0.19), skyTint.mul(0.75), upv.mul(0.35).add(0.2).mul(float(1).sub(night))).toVar();
        paneC.addAssign(step(fract(u.mul(0.6).add(v.mul(0.9)).div(2.3)), 0.09).mul(0.16).mul(float(1).sub(night)));
        const blind = step(winHash(vec2(idx, kind.add(3))), 0.35).mul(step(float(1).sub(winHash(vec2(idx, 5)).mul(0.7)), upv)).mul(gGlass);
        const slats = vec3(0.84, 0.8, 0.72).mul(step(0.5, fract(v.div(0.06))).mul(0.15).add(0.85));
        c.assign(mix(c, paneC, max(gGlass, glass)));
        c.assign(mix(c, slats.mul(mix(1, 0.25, night)), blind));
        const lamp = select(winHash(vec2(idx, kind.add(7))).greaterThan(0.82), vec3(0.45, 0.62, 1), mix(vec3(1, 0.68, 0.34), vec3(1, 0.85, 0.6), winHash(vec2(idx, 11))));
        const curtain = step(winHash(vec2(idx, 13)), 0.6).mul(step(0.55, abs(gLocal.x)));
        const anyGlass = max(gGlass, glass).toVar();
        const flatGlow = gGlass.mul(lit).mul(lamp).mul(night).mul(port ? 0.42 : 0.9).mul(float(1).sub(curtain.mul(0.6))).mul(mix(1, step(0.5, fract(v.div(0.06))).mul(0.45).add(0.55), blind))
          .add(glass.mul(port ? vec3(0.34, 0.21, 0.12) : vec3(0.9, 0.95, 1)).mul(night.mul(0.85).add(0.15)).mul(0.5).mul(winHash(vec2(floor(u.div(3.2)), 9)).mul(0.4).add(0.6)));
        If(anyGlass.greaterThan(0.01).and(uRoomsOn.greaterThan(0.5)), () => {
          const shopLit = glass.mul(winHash(vec2(floor(u.div(3.2)), 9)).mul(0.4).add(0.6)).mul(night.mul(0.58).add(0.42));
          // (Dark in a power cut: the room shows in the surface colour too, not only in what glows.)
          const rmLit = max(gGlass.mul(lit).mul(night), shopLit).mul(powerAt(I.world.xz)).toVar();
          const ray = normalize(I.world.sub(cameraPosition)).toVar();
          const ng = normalize(normalWorldGeometry).toVar();
          const rx = dot(ray, vec3(ng.z, 0, ng.x.negate())).toVar();
          const ry = ray.y;
          const rz = max(dot(ray, ng).negate(), 0.08).toVar();
          const shopBay = floor(u.div(3.2).add(0.5));
          const shopU = fract(u.div(3.2).add(0.5)).sub(0.5).mul(2.8);
          const roomX = select(glass.greaterThan(0.5), shopU, gLocal.x.mul(1.05));
          const roomY = select(glass.greaterThan(0.5), clamp(v.sub(0.35), 0, 2.45), upv.mul(2.2).add(0.25));
          // Vary room seed per shop bay so neighbouring bays of one shop never duplicate identical shelves.
          const rmSeed = select(glass.greaterThan(0.5), idx.add(shopBay.mul(13.37)), idx);
          const h1 = winHash(vec2(rmSeed, kind.add(17)));
          const h2 = winHash(vec2(rmSeed, kind.add(29)));
          const h3 = winHash(vec2(rmSeed, kind.add(43)));
          const rm = interiorRoom({
            gx: roomX, gy: roomY, width: float(2.8), height: float(2.7), depth: 3.1,
            rx, ry, rz, h1, h2, h3, above: select(glass.greaterThan(0.5), float(0), float(1)),
            night, time: worldLight.time, lit: rmLit, dayGain: 0.16, lampGain: port ? 0.9 : 1.35, lampOrb: true,
          });
          // By day the glass mirrors the sky, the more the flatter it is looked at; at night lamps and flickering TVs carry through.
          const day = float(1).sub(night).toVar();
          const slant = float(1).sub(rz).toVar();
          const skyMix = mix(select(glass.greaterThan(0.5), float(0.10), float(0.3)), select(glass.greaterThan(0.5), float(0.58), float(0.94)), slant.mul(slant)).mul(day).toVar();
          const inside = rm.radiance.mul(mix(float(2.3), select(glass.greaterThan(0.5), float(2.2), float(1.7)), day));
          c.assign(mix(c, mix(inside, paneC, skyMix), anyGlass.mul(float(1).sub(blind.mul(0.85)))));
          glowOut.addAssign(rm.radiance.mul(anyGlass).mul(night.mul(port ? 0.72 : 1.25).add(glass.mul(mix(float(0.22), 0.1, day)))).mul(float(1).sub(blind.mul(0.55))));
          glowOut.addAssign(flatGlow.mul(skyMix));
        }).Else(() => {
          glowOut.addAssign(flatGlow);
        });
        out.assign(c);
      });
    });
    // Approximate light reflected up from the street on low walls and soffits.
    const bounce = float(1).sub(smoothstep(0.3, 4.8, I.world.y)).mul(float(1).sub(night));
    const col = out.mul(ubCloudShade(I.world.xz)).add(vec3(0.055, 0.034, 0.016).mul(bounce));
    return vec4(uCountry ? mix(col, snowed(col, I.world), uCountry) : (country ? snowed(col, I.world) : col), 1);
  });
  mat.colorNode = facade();
  mat.emissiveNode = glowOut.mul(powerAt(I.world.xz));
  if (!port) mat.userData.prePassSkipColor = true;
  addWorldLight(mat, { sirens: true, blasts: true });
  setShadowCut(mat, NO_CUT);
  return mat;
}

/** The roofs' material (`roofMaterial` + `ROOF_GLSL`). */
function roofMaterial(country: boolean): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  mat.name = 'curbside-island-roofs';
  const uCountry = sharedShadersOn() ? uniform(country ? 1 : 0) : null;
  const I = boxInputs();
  mat.colorNode = TSL.Fn(() => {
    const hip = I.box.z;
    const vLocal = I.local;
    const vSize = I.size;
    const wall = I.wallC;
    const vRoofC = I.roofC;
    const end = abs(I.localN.x).greaterThan(0.5);
    const hm = vLocal.y.mul(vSize.y).toVar();
    const out = vec3(0).toVar();
    If(end.and(hip.lessThan(0.001)), () => {
      const zm = vLocal.z.mul(vSize.z);
      const c = wall.mul(0.95).mul(float(1).sub(smoothstep(0.82, 1, fract(I.world.y.div(0.2))).mul(0.1))).toVar();
      if (uCountry) {
        If(uCountry.greaterThan(0.5).and(fract(I.box.y.mul(37)).lessThan(0.45)), () => {
          c.assign(logs(I.world.y, I.box.y));
        });
      } else if (country) {
        If(fract(I.box.y.mul(37)).lessThan(0.45), () => {
          c.assign(logs(I.world.y, I.box.y));
        });
      }
      const vent = step(abs(zm), 0.32).mul(step(abs(hm.sub(vSize.y.mul(0.5))), 0.2));
      c.assign(mix(c, wall.mul(0.45).mul(step(0.5, fract(hm.div(0.08))).mul(0.3).add(0.7)), vent));
      const slopeEdge = float(0.5).sub(abs(vLocal.z)).mul(vSize.z).sub(vLocal.y.mul(0.5).mul(vSize.z));
      out.assign(c.mul(float(1).sub(float(1).sub(smoothstep(0, 0.35, slopeEdge)).mul(0.25))));
    }).Else(() => {
      const tin = step(I.box.y, 0.5);
      const along = select(end, vLocal.z.mul(vSize.z), vLocal.x.mul(vSize.x)).toVar();
      const half = select(end, float(1).sub(vLocal.y).mul(vSize.z).mul(0.5), float(0.5).sub(hip.mul(vLocal.y)).mul(vSize.x));
      const toEdge = half.sub(abs(along)).toVar();
      const rc = vRoofC.mul(ubNoise(I.world.xz.mul(0.35)).mul(0.12).add(0.92));
      const c = vec3(0).toVar();
      If(tin.greaterThan(0.5), () => {
        const f = fract(along.div(0.45));
        c.assign(rc.mul(float(0.9).add(step(f, 0.07).mul(0.16)).sub(step(0.07, f).mul(step(f, 0.14)).mul(0.06))));
        c.mulAssign(float(1).sub(ubNoise(vec2(along.mul(3), hm.mul(0.4))).mul(0.06)));
      }).Else(() => {
        const row = floor(hm.div(0.3));
        const t = along.div(0.9).add(row.mul(0.5));
        const tab = ubHash(vec2(floor(t), row).add(I.box.y.mul(31)));
        c.assign(rc.mul(tab.mul(0.16).add(0.86)));
        c.mulAssign(float(1).sub(step(0.84, fract(hm.div(0.3))).mul(0.22)).sub(step(fract(t), 0.035).mul(0.15)));
      });
      const hipped = hip.greaterThan(0.001);
      const cap = max(step(float(1).sub(vLocal.y).mul(vSize.y), 0.1), select(hipped, step(toEdge, 0.14), float(0)));
      c.assign(mix(c, vRoofC.mul(0.72), cap));
      c.assign(mix(c, vec3(0.9, 0.89, 0.85), max(step(hm, 0.07), select(hipped, float(0), step(toEdge, 0.08)))));
      If(I.box.w.greaterThan(0.5).and(end.not()).and(I.localN.z.greaterThan(0)), () => {
        const pw = float(0.5).sub(hip.mul(0.78)).mul(vSize.x).mul(0.82).sub(0.2);
        const inPanel = step(abs(along), pw).mul(step(0.22, vLocal.y)).mul(step(vLocal.y, 0.78)).toVar();
        const frameP = inPanel.mul(float(1).sub(step(abs(along), pw.sub(0.06)).mul(step(0.235, vLocal.y)).mul(step(vLocal.y, 0.765))));
        const cells = max(step(fract(along), 0.03), step(fract(vLocal.y.mul(vSize.y).div(0.55)), 0.06));
        const panel = mix(vec3(0.06, 0.09, 0.2), worldLight.skyTint.mul(0.35), 0.25).mul(float(1).sub(cells.mul(0.4)));
        c.assign(mix(c, mix(panel, vec3(0.75), frameP), inPanel));
      });
      out.assign(c);
    });
    const col = out.mul(ubCloudShade(I.world.xz));
    return vec4(uCountry ? mix(col, snowed(col, I.world), uCountry) : (country ? snowed(col, I.world) : col), 1);
  })();
  mat.userData.prePassSkipColor = true;
  addWorldLight(mat, { sirens: true, blasts: true });
  setShadowCut(mat, NO_CUT);
  return mat;
}

/** How light the letters on a roof board are by day (luminance; the board is 0.82). */
const DAY_INK = 0.025;

/** Shop names on a canvas, one row each, white on transparent (`signAtlas`). */
function signAtlas(rows: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = rowHeight(rows) * rows;
  const ctx = textureContext(canvas)!;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  SIGNS.slice(0, rows).forEach((s, i) => {
    let size = Math.min(86, rowHeight(rows) - 12);
    ctx.font = `900 ${size}px system-ui, -apple-system, 'Arial Black', sans-serif`;
    while (ctx.measureText(s.name).width > ATLAS_W - 36 && size > 16) {
      size -= 2;
      ctx.font = `900 ${size}px system-ui, -apple-system, 'Arial Black', sans-serif`;
    }
    ctx.fillText(s.name, ATLAS_W / 2, i * rowHeight(rows) + rowHeight(rows) / 2 + 4);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

/** The signs' material (`signMaterial`): a painted board by day, neon by night. */
function signMaterial(atlas: THREE.Texture, rows: number): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  mat.name = 'curbside-island-signs';
  const I = boxInputs();
  const extra = attribute('aExtra', 'vec4') as N;
  const neon = extra.yzw;
  // A name's shape, and how many the sheet has: uniforms, so that every town's signs are one shader.
  const sheet: N = uniform(new THREE.Vector2(ATLAS_W / rowHeight(rows), rows));
  const row = extra.x;
  const night = worldLight.night;
  const signText = TSL.Fn(() => {
    const t = float(0).toVar();
    If(I.localN.y.greaterThan(0.5), () => {
      const u = I.local.x.add(0.5);
      const v = float(0.5).sub(I.local.z);
      // The name keeps its shape: what is left of the board, beside it or above and below, is bare.
      const wider = I.size.x.div(I.size.z).div(sheet.x);
      const uv = vec2(u.sub(0.5).mul(max(wider, 1)).add(0.5), v.sub(0.5).div(min(wider, 1)).add(0.5));
      const inside = uv.x.greaterThan(0).and(uv.x.lessThan(1)).and(uv.y.greaterThan(0)).and(uv.y.lessThan(1));
      const a = texture(atlas, vec2(uv.x, sheetV(row, uv.y, sheet.y))).a;
      t.assign(select(inside, a, float(0)));
      const border = float(1).sub(step(0.12, min(min(u, float(1).sub(u)).mul(I.size.x), min(v, float(1).sub(v)).mul(I.size.z))));
      t.assign(max(t, border.mul(0.85)));
    });
    return t;
  })();
  const board = mix(vec3(0.86, 0.82, 0.72), vec3(0.05, 0.05, 0.07), night);
  // By day letters of the neon's own hue, dark enough for the pale board whatever the hue. They glow from dusk on.
  const paint = neon.mul(DAY_INK).div(neon.dot(vec3(0.2126, 0.7152, 0.0722)));
  const ink = mix(paint, mix(neon, vec3(1), 0.35), night);
  mat.colorNode = vec4(mix(board, ink, signText), 1);
  const flick = float(1).sub(step(0.985, fract(sin(floor(worldLight.time.mul(9)).add(row.mul(7.1))).mul(43758.5))).mul(0.7));
  mat.emissiveNode = neon.mul(signText).mul(night.mul(2.6).add(smoothstep(0, 0.4, night).mul(0.25))).mul(flick).mul(powerAt(I.world.xz));
  mat.userData.prePassSkipColor = true;
  registerPrewarmTextures(mat, atlas);
  addWorldLight(mat, { sirens: true, blasts: true });
  setShadowCut(mat, NO_CUT);
  return mat;
}

/** The island buildings for a map: walls, roofs and signs (three draws). */
export const createIslandBuildings = (map: Pick<CityMapFile, 'lots' | 'piers'> & { id?: string }, country: boolean): THREE.Group => allAtOnce(islandBuildingSteps(map, country));

/** {@link createIslandBuildings} in small steps. */
export function* islandBuildingSteps(map: Pick<CityMapFile, 'lots' | 'piers'> & { id?: string }, country: boolean): Steps<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'island-buildings';
  const plan = planIslandBuildings(map, country);
  const { gables } = plan;
  const signs: SignBox[] = [...plan.signs];
  // False-front mountain shops (`KIND.front`) hide the roof sign from street level: mount a matching
  // painted fascia signboard on the front face (zero extra draw calls; leaves `planIslandBuildings` untouched).
  if (country) {
    const signIndex = new Map(SIGNS.map((s, i) => [s.name, i]));
    for (const l of map.lots) {
      if (l.kind !== 'shop' || !l.sign || l.style) continue;
      const row = signIndex.get(l.sign) ?? -1;
      if (row < 0) continue;
      const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
      const sw = Math.min(l.w * 0.88, 3.8 + SIGNS[row].name.length * 0.48);
      const v = l.d / 2 + 0.01;
      signs.push({ x: l.x + fx * v, y: l.h + 0.55, z: l.z + fz * v, rot: l.rot, tilt: Math.PI / 2, w: sw, h: 0.1, d: 1.05, kind: 0, seed: l.seed, wall: '#1d1f26', roof: '#1d1f26', row, neon: SIGNS[row].colour });
    }
  }
  // Under a pyramid the flat roof's own units would only stick out of its foot, and out of the board on it.
  const boxes = placeFor(map.id).buildings.pitched === 'all' ? plan.boxes.filter((b) => b.kind !== KIND.unit && b.kind !== KIND.skylight) : plan.boxes;
  yield 'houses';
  if (boxes.length > 0) {
    const walls = new THREE.Mesh(yield* mergeBoxes(boxes, unitBox(), false), wallMaterial(country, !!placeFor(map.id).buildings.masonry));
    walls.name = 'island-walls';
    walls.castShadow = walls.receiveShadow = true;
    root.add(walls);
  }
  if (gables.length > 0) {
    const roofs = new THREE.Mesh(yield* mergeBoxes(gables, gablePrism(), true), roofMaterial(country));
    roofs.name = 'island-roofs';
    roofs.castShadow = roofs.receiveShadow = true;
    root.add(roofs);
  }
  if (signs.length > 0 && typeof document !== 'undefined') {
    const rows = Math.max(...signs.map((g) => g.row)) + 1;
    const col = new THREE.Color();
    yield 'houses';
    const geo = yield* mergeBoxes(signs, unitBox(), false, (b) => {
      col.set((b as SignBox).neon);
      return [(b as SignBox).row, col.r, col.g, col.b];
    });
    const mesh = new THREE.Mesh(geo, signMaterial(signAtlas(rows), rows));
    mesh.name = 'island-signs';
    mesh.castShadow = true;
    root.add(mesh);
  }
  return root;
}

export { srgb };
