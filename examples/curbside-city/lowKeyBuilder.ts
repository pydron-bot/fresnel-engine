/**
 * Low Key Island 1:1 Fidelity Builder (`examples/curbside-city/lowKeyBuilder.ts`, ported from
 * Original Curbside `src/render/island/islandBuildings.ts`, `src/world/lowKey.ts`, and
 * `src/world/islandDressing.ts`):
 *
 * Builds Low Key's distinctive visual identity in **5 batched draws total** (prewarmed, phone-safe):
 *  1. `lowkey-sidewalks` (1 merged draw): white concrete roadside sidewalks (`SIDEWALK_W = 3 m`) +
 *     junction apron hulls along every curved non-causeway street, with `1.5 m` expansion joints and
 *     `0.28 m` crisp white kerb lip (`srgb(0.86, 0.85, 0.8)`).
 *  2. `lowkey-cottage-walls` (1 instanced draw): all 200 Key West lots with pastel walls, bottom
 *     `0.45 m` crawl-space lattice, lap/board-and-batten/shingle siding, white corner boards & eave
 *     frieze, front accent door, 2 front windows with glazing bars, **louvred shutters on 55% of
 *     houses**, and side/back windows.
 *  3. `lowkey-cottage-roofs` (1 instanced draw): pitched gable & 45% hipped roofs (`0.35 m` overhang,
 *     standing-seam tin / shingles, attic vent, 22% solar panels).
 *  4. `lowkey-neon-signs` (1 instanced draw): all 23 Low Key shop/civic neon signs (`SUNNY SIDE DINER`,
 *     `LOW TIDE BAR`, `GULL GAS`, `USED CARS`, etc.) with exact hex palettes, day/night board
 *     crossfade, glowing border, and subtle flicker.
 *  5. `lowkey-bunting` (1 merged draw): festive red/yellow/blue pennant bunting strings across the
 *     `USED CARS` parking pad (`10 m` span, `0.7 m` parabolic sag, 16 alternating triangles).
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, clamp, dot, float, floor, Fn, fract, instancedBufferAttribute, max, mix,
  mx_noise_float, normalLocal, positionLocal, positionWorld, select, sin, smoothstep, step,
  texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityMapFile, MapLotDef } from '../../src/kits/urban/index';
import { sampleCurve } from './ramps';
import { textureContext } from '../../src/core/paper';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const SIDEWALK_W = 3.0;
const srgb = (r: number, g: number, b: number) => vec3(r ** 2.2, g ** 2.2, b ** 2.2);

/** Exact 12 pastel cottage wall colours (`lowKey.ts:206`). */
export const LOWKEY_WALLS = [
  '#f4c7b8', '#f7e3a1', '#b9e4d0', '#a9d2ef', '#f2b5c9', '#efe9dc',
  '#d9c2ef', '#f6d0a0', '#c9e8a8', '#ffffff', '#e5d3b3', '#9fd8e0',
] as const;

/** Exact 8 cottage roof colours (`lowKey.ts:208`). */
export const LOWKEY_ROOFS = [
  '#8b9096', '#b45a3c', '#6d4c3d', '#5f8f8a', '#a7a49b', '#7e5a44', '#4f6a7a', '#c0b8a8',
] as const;

/** Exact 23 Low Key sign neon palettes (`lowKey.ts:159-182`). */
export const LOWKEY_SIGN_NEON: Record<string, string> = {
  'SUNNY SIDE DINER': '#ff5a7a',
  'LOW TIDE BAR': '#3fe0ff',
  'GULL GAS': '#ffd23f',
  'REEF PAWN': '#ffb03f',
  'WASH & FOLD': '#8cf0ff',
  'SURF SHACK': '#5dff9a',
  'TACKLE BOX': '#ff7b3f',
  'TIKI LOUNGE': '#ff4fd8',
  'KEY LIME PIES': '#b6ff4f',
  'SALT & SAND': '#ffe9a8',
  'SCOOTERS': '#4fa8ff',
  'FROZEN CUSTARD': '#ff9ad5',
  'LIQUOR': '#ff3b3b',
  'USED CARS': '#ffd23f',
  'TATTOO': '#c77dff',
  'SHRIMP HUT': '#ff8a5c',
  'BAIT & BEER': '#7dffcf',
  'LAUNDRY': '#8cf0ff',
  'PALM MOTEL': '#ff5a7a',
  'MARINA': '#3fe0ff',
  'RESPRAY': '#5dff9a',
  'POLICE': '#4fa8ff',
  'HOSPITAL': '#ff4a5a',
};

const frac = (n: number) => n - Math.floor(n);

/** Pure cottage traits helper (pinned 1:1 in `tests/mapFidelity1to1.test.ts`). */
export function computeLowKeyCottageTraits(l: Pick<MapLotDef, 'kind' | 'w' | 'd' | 'h' | 'seed'>): {
  hip: number;
  shutters: boolean;
  siding: 'lap' | 'batten' | 'shingle';
  solar: boolean;
  roofH: number;
} {
  const isHouse = l.kind === 'house';
  const hip = isHouse && frac(l.seed * 7.13 + 0.3) < 0.45
    ? Math.min(0.5, (l.d + 0.7) / 2 / (l.w + 0.7))
    : 0;
  const shutters = isHouse && frac(l.seed * 11.3) <= 0.55;
  const sid = frac(l.seed * 37.0);
  const siding = sid < 0.6 ? 'lap' : sid < 0.85 ? 'batten' : 'shingle';
  const solar = isHouse && frac(l.seed * 13.7) < 0.22;
  const roofH = l.kind === 'boathouse' ? 2.4 : 1.6 + l.seed * 1.0;
  return { hip, shutters, siding, solar, roofH };
}

/** Pure `USED CARS` parking-lot bunting placement (`islandDressing.ts:223-233`). */
export function computeLowKeyBunting(map: CityMapFile): Array<{ x: number; z: number; heading: number }> {
  const usedCarsLot = map.lots.find((l) => l.sign === 'USED CARS');
  if (!usedCarsLot || !map.pads || map.pads.length === 0) return [];
  let bestPad = map.pads[0];
  let bestD = Infinity;
  for (const p of map.pads) {
    const d = Math.hypot(p.x - usedCarsLot.x, p.z - usedCarsLot.z);
    if (d < bestD) { bestD = d; bestPad = p; }
  }
  const n = Math.max(1, Math.floor(bestPad.w / 10.5));
  const rot = bestPad.rot || 0;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const out: Array<{ x: number; z: number; heading: number }> = [];
  for (const along of [bestPad.d / 2 - 0.4, 0]) {
    for (let i = 0; i < n; i++) {
      const across = -bestPad.w / 2 + (i + 0.5) * (bestPad.w / n);
      out.push({
        x: bestPad.x + across * c + along * s,
        z: bestPad.z - across * s + along * c,
        heading: rot,
      });
    }
  }
  return out;
}

/** Unit gable roof geometry (`islandBuildings.ts:403-425`): ridge along local X at y = 1, eaves at z = ±0.5, y = 0. */
function createGableRoofGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const inv = 1 / Math.max(1e-6, Math.hypot(nx, ny, nz));
    positions.push(...a, ...b, ...c);
    normals.push(nx * inv, ny * inv, nz * inv, nx * inv, ny * inv, nz * inv, nx * inv, ny * inv, nz * inv);
  };
  const fl: [number, number, number] = [-0.5, 0, 0.5];
  const fr: [number, number, number] = [0.5, 0, 0.5];
  const bl: [number, number, number] = [-0.5, 0, -0.5];
  const br: [number, number, number] = [0.5, 0, -0.5];
  const rl: [number, number, number] = [-0.5, 1, 0];
  const rr: [number, number, number] = [0.5, 1, 0];
  // Front slope (+Z)
  pushTri(fl, fr, rr);
  pushTri(fl, rr, rl);
  // Back slope (-Z)
  pushTri(br, bl, rl);
  pushTri(br, rl, rr);
  // Left gable (-X)
  pushTri(bl, fl, rl);
  // Right gable (+X)
  pushTri(fr, br, rr);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.computeBoundingSphere();
  return g;
}

/** Build Low Key white concrete sidewalks & kerbs along every curved non-causeway street (`islandPaving.ts:289-355`). */
function buildLowKeySidewalks(map: CityMapFile): THREE.Mesh | null {
  const nodeMap = new Map<string, { x: number; z: number }>();
  for (const n of map.roads.nodes) nodeMap.set(n.id, { x: n.x, z: n.z });

  const pos: number[] = [];
  const uvArr: number[] = [];
  const idx: number[] = [];

  for (const e of map.roads.edges) {
    const a = nodeMap.get(e.a);
    const b = nodeMap.get(e.b);
    if (!a || !b) continue;
    const style = (e as { style?: string }).style ?? '';
    if (style === 'causeway' || style === 'rural' || style === 'dirt') continue;
    const via = (e as { via?: readonly (readonly [number, number])[] }).via;
    const pts = [a, ...(via ? via.map(([x, z]) => ({ x, z })) : []), b];
    const raw = sampleCurve(pts, 4); // 4 m stations for clean curved ribbons
    const nPts = raw.length / 2;
    if (nPts < 2) continue;

    const hw = (e.width || 10) * 0.5;
    for (const side of [-1, 1]) {
      const baseV = pos.length / 3;
      let dist = 0;
      for (let i = 0; i < nPts; i++) {
        const x = raw[i * 2], z = raw[i * 2 + 1];
        if (i > 0) dist += Math.hypot(x - raw[(i - 1) * 2], z - raw[(i - 1) * 2 + 1]);
        const i0 = Math.max(0, i - 1);
        const i1 = Math.min(nPts - 1, i + 1);
        let tx = raw[i1 * 2] - raw[i0 * 2];
        let tz = raw[i1 * 2 + 1] - raw[i0 * 2 + 1];
        const len = Math.max(1e-5, Math.hypot(tx, tz));
        tx /= len; tz /= len;
        const rx = -tz * side;
        const rz = tx * side;
        // Inner kerb vertex at hw, outer edge at hw + SIDEWALK_W
        const y = 0.028;
        pos.push(x + rx * hw, y, z + rz * hw);
        uvArr.push(0, dist);
        pos.push(x + rx * (hw + SIDEWALK_W), y, z + rz * (hw + SIDEWALK_W));
        uvArr.push(SIDEWALK_W, dist);
      }
      for (let i = 0; i < nPts - 1; i++) {
        const k = baseV + i * 2;
        if (side > 0) {
          idx.push(k, k + 1, k + 3, k, k + 3, k + 2);
        } else {
          idx.push(k, k + 3, k + 1, k, k + 2, k + 3);
        }
      }
    }
  }

  // Junction sidewalk circles under intersections so corners join smoothly
  for (const n of map.roads.nodes) {
    let maxW = 0;
    let hasCurb = false;
    for (const e of map.roads.edges) {
      if (e.a !== n.id && e.b !== n.id) continue;
      const st = (e as { style?: string }).style ?? '';
      if (st === 'causeway' || st === 'rural' || st === 'dirt') continue;
      hasCurb = true;
      maxW = Math.max(maxW, e.width || 10);
    }
    if (!hasCurb) continue;
    const rad = maxW * 0.5 + SIDEWALK_W + 0.8;
    const segs = 12;
    const centerV = pos.length / 3;
    pos.push(n.x, 0.024, n.z);
    uvArr.push(SIDEWALK_W, 0);
    for (let s = 0; s <= segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      pos.push(n.x + Math.cos(ang) * rad, 0.024, n.z + Math.sin(ang) * rad);
      uvArr.push(SIDEWALK_W, 0);
    }
    for (let s = 0; s < segs; s++) {
      idx.push(centerV, centerV + 1 + s + 1, centerV + 1 + s);
    }
  }

  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  mat.name = 'lowkey-sidewalks';
  mat.colorNode = Fn(() => {
    const w = positionWorld.xz as N;
    const st = uv() as N; // st.x = u (0 at kerb .. 3 outer), st.y = v (along road)
    const n = mx_noise_float(vec3(w.mul(0.9), 2.0)).mul(0.5).add(0.5);
    const slab = srgb(0.74, 0.73, 0.69).mul(float(0.92).add(n.mul(0.1)));
    // Expansion joints every 1.5 m along v
    const jDist = abs(fract(st.y.div(1.5)).sub(0.5));
    const joint = smoothstep(0.45, 0.49, jDist);
    const jointed = slab.mul(float(1.0).sub(joint.mul(0.12)));
    // White kerb lip along inner edge (`u < 0.28 m`)
    const kerb = float(1.0).sub(smoothstep(0.18, 0.28, st.x));
    return vec4(mix(jointed, srgb(0.86, 0.85, 0.80), kerb), 1);
  })();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'lowkey-sidewalks';
  mesh.receiveShadow = true;
  return mesh;
}

/** Build the `USED CARS` parking-lot bunting strings (`props.py:1060-1089`). */
function buildLowKeyBunting(map: CityMapFile): THREE.Mesh | null {
  const spots = computeLowKeyBunting(map);
  if (spots.length === 0) return null;

  const geos: THREE.BufferGeometry[] = [];
  const pushBox = (sx: number, sy: number, sz: number, tx: number, ty: number, tz: number, hex: number, rotY: number, wx: number, wz: number) => {
    const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
    g.deleteAttribute('uv');
    g.translate(tx, ty, tz);
    g.rotateY(rotY);
    g.translate(wx, 0, wz);
    const c = new THREE.Color(hex);
    const n = g.attributes.position.count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geos.push(g);
  };

  const pennantHex = [0xde2824, 0xf6cc28, 0x245cc8];
  const half = 5.0;
  const top = 3.2;
  const sag = 0.7;
  const cordY = (x: number) => top - sag * (1 - (x / half) * (x / half));

  for (const sp of spots) {
    // 2 end poles
    pushBox(0.08, 3.3, 0.08, -half, 1.65, 0, 0x464c52, sp.heading, sp.x, sp.z);
    pushBox(0.08, 3.3, 0.08, half, 1.65, 0, 0x464c52, sp.heading, sp.x, sp.z);
    // 8-segment parabolic cord
    for (let s = 0; s < 8; s++) {
      const x0 = -half + (s / 8) * 10;
      const x1 = -half + ((s + 1) / 8) * 10;
      const ym = (cordY(x0) + cordY(x1)) * 0.5;
      pushBox(1.28, 0.04, 0.04, (x0 + x1) * 0.5, ym, 0, 0x24262a, sp.heading, sp.x, sp.z);
    }
    // 16 alternating red/yellow/blue triangular pennants
    const triPos: number[] = [];
    const triNorm: number[] = [];
    const triCol: number[] = [];
    for (let i = 0; i < 16; i++) {
      const xc = -half + (i + 0.5) * (10 / 16);
      const xl = xc - 0.24, xr = xc + 0.24;
      const yl = cordY(xl), yr = cordY(xr);
      const tipY = (yl + yr) * 0.5 - 0.48;
      const tipZ = i % 2 === 0 ? -0.34 : 0.34;
      const c = new THREE.Color(pennantHex[i % 3]);
      // Front & back faces
      triPos.push(xl, yl, 0, xr, yr, 0, xc, tipY, tipZ);
      triPos.push(xr, yr, 0, xl, yl, 0, xc, tipY, tipZ);
      for (let v = 0; v < 6; v++) {
        triNorm.push(0, 0.7, v < 3 ? 0.7 : -0.7);
        triCol.push(c.r, c.g, c.b);
      }
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(triPos, 3));
    tg.setAttribute('normal', new THREE.Float32BufferAttribute(triNorm, 3));
    tg.setAttribute('color', new THREE.Float32BufferAttribute(triCol, 3));
    tg.rotateY(sp.heading);
    tg.translate(sp.x, 0, sp.z);
    geos.push(tg);
  }

  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (!merged) return null;
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05 });
  mat.name = 'lowkey-bunting';
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = 'lowkey-bunting';
  mesh.castShadow = false;
  return mesh;
}

export interface LowKeyFidelityBuild {
  readonly group: THREE.Group;
  update(time: number, night: number): void;
  dispose(): void;
}

export function buildLowKeyFidelity(map: CityMapFile, opts: { buildings?: boolean } = {}): LowKeyFidelityBuild {
  // The cottages and signs are the original's island buildings now (`island/islandBuildings.ts`) unless asked for.
  const buildings = opts.buildings ?? false;
  const group = new THREE.Group();
  group.name = 'curbside-lowkey-fidelity';
  const disposables: Array<{ dispose(): void }> = [];

  const uTime = uniform(0);
  const uNight = uniform(0);

  // 1. White sidewalks & kerbs (1 draw)
  // (The sidewalks are the original's paving's now: `island/islandPaving.ts`.)
  const sidewalks = null as THREE.Mesh | null;
  void buildLowKeySidewalks;
  if (sidewalks) {
    group.add(sidewalks);
    disposables.push(sidewalks.geometry, sidewalks.material as THREE.Material);
  }

  // 2. Key West Cottage Walls (1 instanced draw) & Pitched Gable/Hipped Roofs (1 instanced draw)
  const lots = map.lots;
  if (buildings && lots.length > 0) {
    const wallGeo = new THREE.BoxGeometry(1, 1, 1);
    wallGeo.translate(0, 0.5, 0);
    const aSize = new Float32Array(lots.length * 3);
    const aRoof = new Float32Array(lots.length * 3);
    const aBox = new Float32Array(lots.length * 4); // [seed, hip, isHouse, solar]
    const wallColArr = new Float32Array(lots.length * 3);

    const roofGeo = createGableRoofGeometry();
    const rSize = new Float32Array(lots.length * 3);
    const rWallCol = new Float32Array(lots.length * 3);
    const rRoofCol = new Float32Array(lots.length * 3);
    const rBox = new Float32Array(lots.length * 4); // [seed, hip, solar, 0]

    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    const wallMatrices: THREE.Matrix4[] = [];
    const roofMatrices: THREE.Matrix4[] = [];

    for (let i = 0; i < lots.length; i++) {
      const l = lots[i];
      const traits = computeLowKeyCottageTraits(l);
      const wallHex = l.wall ?? LOWKEY_WALLS[Math.floor(frac(l.seed * 17.3) * LOWKEY_WALLS.length)];
      const roofHex = l.roof ?? LOWKEY_ROOFS[Math.floor(frac(l.seed * 29.1) * LOWKEY_ROOFS.length)];

      tmpCol.set(wallHex);
      wallColArr[i * 3] = tmpCol.r;
      wallColArr[i * 3 + 1] = tmpCol.g;
      wallColArr[i * 3 + 2] = tmpCol.b;
      rWallCol[i * 3] = tmpCol.r;
      rWallCol[i * 3 + 1] = tmpCol.g;
      rWallCol[i * 3 + 2] = tmpCol.b;

      tmpCol.set(roofHex);
      aRoof[i * 3] = tmpCol.r;
      aRoof[i * 3 + 1] = tmpCol.g;
      aRoof[i * 3 + 2] = tmpCol.b;
      rRoofCol[i * 3] = tmpCol.r;
      rRoofCol[i * 3 + 1] = tmpCol.g;
      rRoofCol[i * 3 + 2] = tmpCol.b;

      aSize[i * 3] = l.w;
      aSize[i * 3 + 1] = l.h;
      aSize[i * 3 + 2] = l.d;
      aBox[i * 4] = l.seed;
      aBox[i * 4 + 1] = traits.hip;
      aBox[i * 4 + 2] = l.kind === 'house' ? 1 : 0;
      aBox[i * 4 + 3] = traits.solar ? 1 : 0;

      dummy.position.set(l.x, 0, l.z);
      dummy.rotation.set(0, l.rot || 0, 0);
      dummy.scale.set(l.w, l.h, l.d);
      dummy.updateMatrix();
      wallMatrices.push(dummy.matrix.clone());

      const rw = l.w + (l.kind === 'boathouse' ? 0.6 : 0.7);
      const rd = l.d + (l.kind === 'boathouse' ? 0.6 : 0.7);
      const rh = traits.roofH;
      rSize[i * 3] = rw;
      rSize[i * 3 + 1] = rh;
      rSize[i * 3 + 2] = rd;
      rBox[i * 4] = l.seed;
      rBox[i * 4 + 1] = traits.hip;
      rBox[i * 4 + 2] = traits.solar ? 1 : 0;
      rBox[i * 4 + 3] = 0;

      dummy.position.set(l.x, l.h, l.z);
      dummy.rotation.set(0, l.rot || 0, 0);
      dummy.scale.set(rw, rh, rd);
      dummy.updateMatrix();
      roofMatrices.push(dummy.matrix.clone());
    }

    // Wall TSL material: crawl-space lattice, siding, corner boards, front door, windows + 55% louvred shutters
    const wallMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0 });
    wallMat.name = 'lowkey-cottage-walls';
    const vWallCol = instancedBufferAttribute(new THREE.InstancedBufferAttribute(wallColArr, 3)) as N;
    const vRoofCol = instancedBufferAttribute(new THREE.InstancedBufferAttribute(aRoof, 3)) as N;
    const vSize = instancedBufferAttribute(new THREE.InstancedBufferAttribute(aSize, 3)) as N;
    const vBox = instancedBufferAttribute(new THREE.InstancedBufferAttribute(aBox, 4)) as N;

    wallMat.colorNode = Fn(() => {
      const nrm = normalLocal as N;
      const lp = positionLocal as N;
      const w = vSize.x;
      const h = vSize.y;
      const d = vSize.z;
      const seed = vBox.x;
      const isHouse = vBox.z;
      const isFront = nrm.z.greaterThan(0.5);
      const isZFace = abs(nrm.z).greaterThan(0.5);
      const u = select(isZFace, lp.x.mul(w), lp.z.mul(d));
      const halfSpan = select(isZFace, w.mul(0.5), d.mul(0.5));
      const v = lp.y.mul(h);

      const wallC = vWallCol as N;
      const trim = select(
        dot(wallC, vec3(0.333, 0.333, 0.333)).greaterThan(0.92),
        vRoofCol.mul(1.15).min(vec3(1.0)),
        vec3(0.95, 0.94, 0.9),
      );
      // Accent palette (`islandBuildings.ts:588-593`)
      const accK = fract(seed.mul(23.7));
      const accCol = select(
        accK.lessThan(0.2), vec3(0.1, 0.42, 0.45),
        select(
          accK.lessThan(0.4), vec3(0.14, 0.2, 0.36),
          select(
            accK.lessThan(0.6), vec3(0.17, 0.33, 0.22),
            select(accK.lessThan(0.8), vec3(0.85, 0.42, 0.35), vec3(0.95, 0.78, 0.3)),
          ),
        ),
      );

      // Siding: lap boards (0.2 m) / board-and-batten (0.6 m) / shingles
      const sid = fract(seed.mul(37.0));
      const lap = float(0.94).add(step(0.15, fract(v.div(0.2))).mul(0.06));
      const bat = float(0.92).add(step(0.14, fract(u.div(0.6))).mul(0.08));
      const sidingShade = select(sid.lessThan(0.6), lap, bat);
      const c = wallC.mul(sidingShade).toVar();

      // Corner boards & eave frieze + eave shadow
      const isTrim = abs(u).greaterThan(halfSpan.sub(0.14)).or(v.greaterThan(h.sub(0.2)));
      c.assign(select(isTrim, trim, c));
      c.mulAssign(float(1.0).sub(smoothstep(h.sub(0.5), h, v).mul(0.18)));

      // Crawl-space lattice (`v < 0.45 m`)
      const lat = max(step(fract(u.add(v).div(0.2)), 0.25), step(fract(u.sub(v).div(0.2)), 0.25));
      const crawlC = mix(vec3(0.07), trim.mul(0.8), max(lat, step(0.38, v)));
      c.assign(select(v.lessThan(0.45).and(isHouse.greaterThan(0.5)), crawlC, c));

      // Front door (`u = 0, v = 1.1, hw = 0.48, hh = 1.05`) + trim frame
      const inDoorFrame = isFront.and(abs(u).lessThan(0.58)).and(abs(v.sub(1.1)).lessThan(1.15));
      const inDoor = isFront.and(abs(u).lessThan(0.48)).and(abs(v.sub(1.1)).lessThan(1.05));
      c.assign(select(inDoorFrame, trim, c));
      c.assign(select(inDoor, accCol, c));

      // Front windows (`u = ±w*0.28, v = 1.6, hw = 0.55, hh = 0.55`) + 55% louvred shutters
      const winU = abs(u).sub(w.mul(0.28));
      const inWinFrame = isFront.and(abs(winU).lessThan(0.63)).and(abs(v.sub(1.6)).lessThan(0.63));
      const inWin = isFront.and(abs(winU).lessThan(0.55)).and(abs(v.sub(1.6)).lessThan(0.55));
      const glassC = mix(vec3(0.12, 0.20, 0.28), vec3(0.95, 0.72, 0.35), uNight.mul(step(0.35, fract(seed.mul(19.3)))));
      const glazing = abs(winU).lessThan(0.04).or(abs(v.sub(1.6)).lessThan(0.04));
      c.assign(select(inWinFrame, trim, c));
      c.assign(select(inWin, select(glazing, trim, glassC), c));

      // Shutters on 55% of houses (`|du| - hw - 0.3`, width 0.4 m, louvred 0.09 m pitch)
      const hasShutters = isFront.and(isHouse.greaterThan(0.5)).and(fract(seed.mul(11.3)).lessThanEqual(0.55));
      const inShutter = hasShutters
        .and(abs(abs(winU).sub(0.85)).lessThan(0.2))
        .and(abs(v.sub(1.6)).lessThan(0.63));
      const louvre = float(0.84).add(step(0.35, fract(v.div(0.09))).mul(0.16));
      c.assign(select(inShutter, accCol.mul(louvre), c));

      // Side / back windows every 3.0 m
      const sideU = abs(fract(u.div(3.0).add(0.5)).sub(0.5)).mul(3.0);
      const inSideWin = isFront.not()
        .and(abs(u).lessThan(halfSpan.sub(1.0)))
        .and(sideU.lessThan(0.42))
        .and(abs(v.sub(1.6)).lessThan(0.5));
      c.assign(select(inSideWin, glassC, c));

      return vec4(c, 1);
    })();

    const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, lots.length);
    wallMesh.name = 'lowkey-cottage-walls';
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    for (let i = 0; i < lots.length; i++) wallMesh.setMatrixAt(i, wallMatrices[i]);
    wallMesh.instanceMatrix.needsUpdate = true;
    group.add(wallMesh);
    disposables.push(wallGeo, wallMat);

    // Roof TSL material: hipped vertex pull, standing-seam tin / shingles, drip edge, 22% solar panels
    const roofMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0.08 });
    roofMat.name = 'lowkey-cottage-roofs';
    const rColAttr = instancedBufferAttribute(new THREE.InstancedBufferAttribute(rRoofCol, 3)) as N;
    const rWallAttr = instancedBufferAttribute(new THREE.InstancedBufferAttribute(rWallCol, 3)) as N;
    const rSizeAttr = instancedBufferAttribute(new THREE.InstancedBufferAttribute(rSize, 3)) as N;
    const rBoxAttr = instancedBufferAttribute(new THREE.InstancedBufferAttribute(rBox, 4)) as N;

    roofMat.positionNode = Fn(() => {
      const p = positionLocal.toVar();
      const hip = rBoxAttr.y;
      const pull = float(1.0).sub(hip.mul(2.0));
      p.x.assign(select(p.y.greaterThan(0.5), p.x.mul(pull), p.x));
      return p;
    })();

    roofMat.colorNode = Fn(() => {
      const lp = positionLocal as N;
      const nrm = normalLocal as N;
      const rw = rSizeAttr.x;
      const rd = rSizeAttr.z;
      const seed = rBoxAttr.x;
      const hip = rBoxAttr.y;
      const hasSolar = rBoxAttr.z;
      const isGableEnd = abs(nrm.x).greaterThan(0.5).and(hip.lessThan(0.01));

      const xPos = lp.x.mul(rw);
      const zPos = lp.z.mul(rd);
      const isTin = seed.lessThanEqual(0.5);
      const tinRib = float(0.92).add(step(0.12, fract(xPos.div(0.45))).mul(0.08));
      const shingle = float(0.88).add(step(0.15, fract(zPos.div(0.3))).mul(0.12));
      const baseRoof = rColAttr.mul(select(isTin, tinRib, shingle)).toVar();

      // Ridge cap & white drip edge
      const onRidge = lp.y.greaterThan(0.94);
      const onEave = lp.y.lessThan(0.06);
      baseRoof.assign(select(onRidge, rColAttr.mul(0.72), baseRoof));
      baseRoof.assign(select(onEave, vec3(0.9, 0.89, 0.85), baseRoof));

      // 22% front-slope solar panels
      const onSolar = hasSolar.greaterThan(0.5)
        .and(nrm.z.greaterThan(0.2))
        .and(abs(lp.x).lessThan(0.28))
        .and(lp.y.greaterThan(0.25))
        .and(lp.y.lessThan(0.78));
      baseRoof.assign(select(onSolar, vec3(0.06, 0.11, 0.22), baseRoof));

      // Gable end carries wall siding + attic vent
      const onVent = isGableEnd.and(abs(zPos).lessThan(0.32)).and(abs(lp.y.sub(0.55)).lessThan(0.16));
      const gableC = select(onVent, vec3(0.18, 0.19, 0.21), rWallAttr);
      return vec4(select(isGableEnd, gableC, baseRoof), 1);
    })();

    const roofMesh = new THREE.InstancedMesh(roofGeo, roofMat, lots.length);
    roofMesh.name = 'lowkey-cottage-roofs';
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    for (let i = 0; i < lots.length; i++) roofMesh.setMatrixAt(i, roofMatrices[i]);
    roofMesh.instanceMatrix.needsUpdate = true;
    group.add(roofMesh);
    disposables.push(roofGeo, roofMat);
  }

  // 3. Low Key 23 Neon Signs (1 instanced draw with canvas text atlas)
  const signedLots = lots.filter((l) => Boolean(l.sign));
  if (buildings && signedLots.length > 0 && typeof document !== 'undefined') {
    const uniqueNames = [...new Set(signedLots.map((l) => l.sign!))];
    const rowH = 64;
    const atlasW = 512;
    const atlasH = Math.max(64, uniqueNames.length * rowH);
    const canvas = document.createElement('canvas');
    canvas.width = atlasW;
    canvas.height = atlasH;
    const ctx = textureContext(canvas)!;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, atlasW, atlasH);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    uniqueNames.forEach((name, idx) => {
      const fontSize = Math.min(36, Math.floor(420 / Math.max(4, name.length) * 1.45));
      ctx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.fillText(name, atlasW * 0.5, idx * rowH + rowH * 0.52);
    });
    const atlasTex = new THREE.CanvasTexture(canvas);
    atlasTex.minFilter = THREE.LinearFilter;
    atlasTex.magFilter = THREE.LinearFilter;
    atlasTex.flipY = false;
    atlasTex.needsUpdate = true;
    disposables.push(atlasTex);

    const signGeo = new THREE.BoxGeometry(1, 1, 1);
    const aRow = new Float32Array(signedLots.length);
    const aNeon = new Float32Array(signedLots.length * 3);
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();

    const signMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.45, metalness: 0.1 });
    signMat.name = 'lowkey-neon-signs';
    const vRow = instancedBufferAttribute(new THREE.InstancedBufferAttribute(aRow, 1)) as N;
    const vNeon = instancedBufferAttribute(new THREE.InstancedBufferAttribute(aNeon, 3)) as N;
    const rowCountF = float(uniqueNames.length);

    const signSample = Fn(() => {
      const st = uv() as N;
      const vUv = vRow.add(float(1.0).sub(st.y)).div(rowCountF);
      const txt = texture(atlasTex, vec2(st.x, vUv)).r;
      const border = st.x.lessThan(0.04).or(st.x.greaterThan(0.96)).or(st.y.lessThan(0.08)).or(st.y.greaterThan(0.92));
      return max(txt, select(border, float(0.85), float(0.0)));
    });

    signMat.colorNode = Fn(() => {
      const inkMask = signSample() as N;
      const board = mix(vec3(0.86, 0.82, 0.72), vec3(0.05, 0.05, 0.07), uNight);
      const ink = mix(vNeon.mul(0.8), mix(vNeon, vec3(1.0), 0.35), uNight);
      return vec4(mix(board, ink, inkMask), 1);
    })();

    signMat.emissiveNode = Fn(() => {
      const inkMask = signSample() as N;
      const flick = float(1.0).sub(step(0.985, fract(sin(floor(uTime.mul(9.0)).add(vRow.mul(7.1))).mul(43758.5))).mul(0.7));
      return vNeon.mul(inkMask).mul(float(0.25).add(uNight.mul(2.6))).mul(flick);
    })();

    const signMesh = new THREE.InstancedMesh(signGeo, signMat, signedLots.length);
    signMesh.name = 'lowkey-neon-signs';
    for (let i = 0; i < signedLots.length; i++) {
      const l = signedLots[i];
      const name = l.sign!;
      aRow[i] = uniqueNames.indexOf(name);
      tmpCol.set(LOWKEY_SIGN_NEON[name] ?? '#3fe0ff');
      aNeon[i * 3] = tmpCol.r;
      aNeon[i * 3 + 1] = tmpCol.g;
      aNeon[i * 3 + 2] = tmpCol.b;

      const sw = Math.min(l.w * 0.86, 4 + name.length * 0.72);
      const sd = Math.min(l.d * 0.36, 2.4);
      const rot = l.rot || 0;
      const fwdX = Math.sin(rot);
      const fwdZ = Math.cos(rot);
      dummy.position.set(l.x + fwdX * (l.d * 0.36), l.h + 1.35, l.z + fwdZ * (l.d * 0.36));
      dummy.rotation.set(-0.45, rot, 0, 'YXZ');
      dummy.scale.set(sw, sd, 0.22);
      dummy.updateMatrix();
      signMesh.setMatrixAt(i, dummy.matrix);
    }
    signMesh.instanceMatrix.needsUpdate = true;
    group.add(signMesh);
    disposables.push(signGeo, signMat);
  }

  // 4. Parking-lot bunting & pennants (1 merged draw)
  const bunting = buildLowKeyBunting(map);
  if (bunting) {
    group.add(bunting);
    disposables.push(bunting.geometry, bunting.material as THREE.Material);
  }

  return {
    group,
    update(time: number, night: number) {
      uTime.value = time;
      uNight.value = night;
    },
    dispose() {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
