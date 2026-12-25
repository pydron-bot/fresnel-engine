/**
 * Curbside's roads over the water (`examples/curbside-city/causeways.ts`):
 * builds the entire structural, lighting, wildlife, and landmark kit from `causewayPlan.ts` in 5 draws total
 * using stock `MeshStandardNodeMaterial` / `MeshBasicNodeMaterial` (zero custom shaders, zero in-play compiles):
 *   1. `curbside-causeway-concrete`: piers + waterline collars + pile caps + deck fascia thickness + expansion joints
 *      + lay-by deck/bollards/cooler + Skyway A-frame pylons & crossbeams (vertexColors).
 *   2. `curbside-causeway-steel`: coastal lamp poles/arms + Skyway stay cables + cable anchor plates + timber rails
 *      + distance board frames & posts (vertexColors).
 *   3. `curbside-causeway-glow`: lamp luminaire heads + crimson tower aviation warning beacons (unlit emissive).
 *   4. `curbside-causeway-parapets`: instanced breakable jersey barrier / steel rail panels (hold at 60 km/h, snap
 *      and tumble into the sea at 150 km/h).
 *   5. `curbside-causeway-life`: instanced perched gulls (on lamps, scatter upward when a car blasts past) plus
 *      merged angler silhouettes holding curved fishing rods in the lay-by.
 */
import * as THREE from 'three/webgpu';
import {
  PARAPET_BREAK_SPEED,
  planCauseways,
  type CausewayPlan,
  type ParapetSeg,
} from './causewayPlan';
import type { IslandField } from './island/islandField';
import type { RoadGraph } from './island/roadGraph';
import type { QualityTier } from '../../src/index';
import type { SoftEmit } from './curbsidePhase6';

const UP = new THREE.Vector3(0, 1, 0);
const TMP_MAT = new THREE.Matrix4();
const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_SCALE = new THREE.Vector3();
const TMP_EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const TMP_COL = new THREE.Color();

interface GeoBuilder {
  pos: number[];
  norm: number[];
  col: number[];
  idx: number[];
}

function makeBuilder(): GeoBuilder {
  return { pos: [], norm: [], col: [], idx: [] };
}

function pushBox(
  b: GeoBuilder,
  cx: number, cy: number, cz: number,
  sx: number, sy: number, sz: number,
  yaw: number,
  hex: number,
  pitch = 0,
): void {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  const q = new THREE.Quaternion().setFromEuler(TMP_EULER.set(pitch, yaw, 0, 'YXZ'));
  const m = new THREE.Matrix4().compose(TMP_POS.set(cx, cy, cz), q, TMP_SCALE.set(1, 1, 1));
  geo.applyMatrix4(m);
  appendGeo(b, geo, hex);
  geo.dispose();
}

function pushCyl(
  b: GeoBuilder,
  cx: number, cy: number, cz: number,
  rt: number, rb: number, h: number, segs: number,
  hex: number,
  rx = 0, rz = 0, yaw = 0,
): void {
  const geo = new THREE.CylinderGeometry(rt, rb, h, segs, 1);
  const q = new THREE.Quaternion().setFromEuler(TMP_EULER.set(rx, yaw, rz, 'YXZ'));
  const m = new THREE.Matrix4().compose(TMP_POS.set(cx, cy, cz), q, TMP_SCALE.set(1, 1, 1));
  geo.applyMatrix4(m);
  appendGeo(b, geo, hex);
  geo.dispose();
}

function pushBeam(
  b: GeoBuilder,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  radius: number,
  segs: number,
  hex: number,
): void {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.05) return;
  const geo = new THREE.CylinderGeometry(radius, radius, len, segs, 1);
  const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
  const m = new THREE.Matrix4().compose(
    TMP_POS.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5),
    q,
    TMP_SCALE.set(1, 1, 1),
  );
  geo.applyMatrix4(m);
  appendGeo(b, geo, hex);
  geo.dispose();
}

function appendGeo(b: GeoBuilder, geo: THREE.BufferGeometry, hex: number): void {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  const p = nonIdx.attributes.position as THREE.BufferAttribute;
  const n = nonIdx.attributes.normal as THREE.BufferAttribute;
  const base = b.pos.length / 3;
  TMP_COL.setHex(hex);
  for (let i = 0; i < p.count; i++) {
    b.pos.push(p.getX(i), p.getY(i), p.getZ(i));
    b.norm.push(n.getX(i), n.getY(i), n.getZ(i));
    b.col.push(TMP_COL.r, TMP_COL.g, TMP_COL.b);
    b.idx.push(base + i);
  }
  if (nonIdx !== geo) nonIdx.dispose();
}

function buildGeometry(b: GeoBuilder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setIndex(b.idx);
  g.computeBoundingSphere();
  return g;
}

/** Build a small crisp gull silhouette (wings tucked while perched, raised when flushed). */
function makeGullGeometry(): THREE.BufferGeometry {
  const b = makeBuilder();
  pushBox(b, 0, 0.14, 0, 0.22, 0.14, 0.42, 0, 0xf3f6fa); // body
  pushBox(b, 0, 0.24, 0.16, 0.13, 0.13, 0.14, 0, 0xffffff); // head
  pushBox(b, 0, 0.22, 0.26, 0.04, 0.04, 0.12, 0, 0xf59e0b); // beak
  pushBox(b, -0.18, 0.16, -0.02, 0.22, 0.05, 0.34, 0.06, 0x9aa7b6); // left folded wing
  pushBox(b, 0.18, 0.16, -0.02, 0.22, 0.05, 0.34, -0.06, 0x9aa7b6); // right folded wing
  return buildGeometry(b);
}

/** Build one modular jersey barrier + top galvanized rail panel (`length` scaled along local Z). */
function makeParapetGeometry(): THREE.BufferGeometry {
  const b = makeBuilder();
  // Tapered concrete jersey base (0.95 m high total with rail)
  pushBox(b, 0, 0.22, 0, 0.56, 0.44, 1, 0, 0xbfc4c9);
  pushBox(b, 0, 0.54, 0, 0.32, 0.28, 1, 0, 0xd0d4d8);
  // Steel top rail & end posts
  pushBox(b, 0, 0.90, 0, 0.10, 0.10, 1, 0, 0x6c7580);
  pushBox(b, 0, 0.78, -0.34, 0.12, 0.26, 0.08, 0, 0x5c646e);
  pushBox(b, 0, 0.78, 0.34, 0.12, 0.26, 0.08, 0, 0x5c646e);
  // Subtle hazard stripe band facing road
  pushBox(b, 0, 0.58, 0, 0.34, 0.08, 0.24, 0, 0xf5b82e);
  return buildGeometry(b);
}

/** Make a crisp distance board canvas texture (1 small texture shared across all mid-span boards). */
function makeBoardTexture(km: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0d5b44';
  g.fillRect(0, 0, 256, 96);
  g.strokeStyle = '#f4f7f5';
  g.lineWidth = 6;
  g.strokeRect(6, 6, 244, 84);
  g.fillStyle = '#f4f7f5';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 42px system-ui, sans-serif';
  g.fillText(`BAY SPAN ${km} km`, 128, 49);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface ParapetRuntime {
  seg: ParapetSeg;
  broken: boolean;
  flying: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  splashed: boolean;
}

interface GullRuntime {
  baseX: number;
  baseY: number;
  baseZ: number;
  yaw: number;
  seed: number;
  scared: boolean;
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface CausewayCarImpact {
  hit: boolean;
  broke: boolean;
  impactSpeed: number;
  x: number;
  z: number;
  jointThump: boolean;
}

export interface CausewayPhysicsCar {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  y: number;
  airborne?: boolean;
}

export class CurbsideCauseways {
  readonly group = new THREE.Group();
  readonly plan: CausewayPlan;
  readonly lampHeads: { x: number; y: number; z: number; color?: number }[];
  private readonly parapets: ParapetRuntime[] = [];
  private readonly gulls: GullRuntime[] = [];
  private readonly parapetMesh: THREE.InstancedMesh | null = null;
  private readonly gullMesh: THREE.InstancedMesh | null = null;
  private readonly glowMat: THREE.MeshBasicNodeMaterial;
  private readonly beaconMat: THREE.MeshBasicNodeMaterial;
  private readonly disposables: { dispose(): void }[] = [];
  private readonly prevCar = new Map<object, { x: number; z: number; rearPending: number; rearGain: number }>();
  private sprayTimer = 0;
  private readonly sprayRgb = { r: 0.78, g: 0.86, b: 0.92 };
  private readonly phone: boolean;

  constructor(
    scene: THREE.Scene,
    graph: RoadGraph,
    field: IslandField,
    tier: QualityTier,
  ) {
    this.phone = tier === 'phone';
    this.group.name = 'curbside-causeways';
    this.plan = planCauseways(graph, field);
    this.lampHeads = this.plan.lampHeads;

    this.glowMat = new THREE.MeshBasicNodeMaterial({ color: 0xffe0a8 });
    this.beaconMat = new THREE.MeshBasicNodeMaterial({ color: 0xff2f2f });
    this.disposables.push(this.glowMat, this.beaconMat);

    if (
      this.plan.piers.length === 0 &&
      this.plan.edges.length === 0 &&
      this.plan.parapets.length === 0
    ) {
      return;
    }

    const castShadow = tier === 'high' || tier === 'ultra';
    const concrete = makeBuilder();
    const steel = makeBuilder();
    const glow = makeBuilder();
    const beacons = makeBuilder();
    const life = makeBuilder();
    const segs = this.phone ? 6 : 8;

    // 1. Concrete piers with waterline collar flares + pile caps (aligned 1:1 with StormSea collarAt).
    for (const p of this.plan.piers) {
      const r = p.heavy ? 1.55 : 0.92;
      const yaw = Math.atan2(p.tx, p.tz);
      // Submerged column down to y = -6 m so waves never reveal pier undersides.
      pushCyl(concrete, p.x, -2.9, p.z, r, r * 1.12, 6.2, segs, 0x8f949a, 0, 0, yaw);
      // Wet tidal waterline collar (darker algae/wet band right at sea surface y = -0.35..+0.45).
      pushCyl(concrete, p.x, 0.08, p.z, r * 1.24, r * 1.38, 0.85, segs, 0x5c6368, 0, 0, yaw);
      // Concrete cap beam projecting slightly above water beneath the deck edge.
      pushBox(concrete, p.x, -0.36, p.z, p.heavy ? 4.2 : 2.8, 0.72, p.heavy ? 4.2 : 2.5, yaw, 0xa8adb3);
    }

    // 2. Solid bridge deck slab (depthWrite: true under painted WorldLift roads like Palmera's Skyway so StormSea
    //    never shows through the asphalt) + fascia girders (real bridge thickness & coping lip).
    const deckSegsDone = new Set<string>();
    for (const e of this.plan.edges) {
      const dx = e.bx - e.ax, dz = e.bz - e.az;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const mx = (e.ax + e.bx) * 0.5;
      const mz = (e.az + e.bz) * 0.5;
      const yaw = Math.atan2(dx, dz);
      // Main fascia girder (y = topY down to topY - 0.93)
      pushBox(concrete, mx, e.topY - 0.46, mz, 0.65, 0.94, len + 0.14, yaw, 0xa8adb4);
      // Top overhang coping lip (subtle crisp shadow rim)
      pushBox(concrete, mx + e.nx * 0.08, e.topY - 0.08, mz + e.nz * 0.08, 0.82, 0.20, len + 0.16, yaw, 0xc3c8ce);
      // Darker drip shadow soffit underneath
      pushBox(concrete, mx - e.nx * 0.12, e.topY - 0.92, mz - e.nz * 0.12, 0.70, 0.14, len + 0.12, yaw, 0x676d74);
      // Full-width structural deck slab once per segment pair (sits strictly under islandPaving at topY - 0.07).
      if (e.side === 1) {
        const cx = mx - e.nx * (e.hw + 0.15);
        const cz = mz - e.nz * (e.hw + 0.15);
        const key = `${Math.round(cx)}:${Math.round(cz)}`;
        if (!deckSegsDone.has(key)) {
          deckSegsDone.add(key);
          pushBox(concrete, cx, e.topY - 0.50, cz, e.hw * 2 + 0.55, 0.86, len + 0.25, yaw, 0x7b8088);
        }
      }
    }

    // 3. Transverse steel expansion joint strips flush on the asphalt (0 extra draws).
    for (const j of this.plan.joints) {
      const yaw = Math.atan2(j.nx, j.nz);
      pushBox(concrete, j.x, 0.068, j.z, 0.42, 0.018, j.hw * 2 - 0.2, yaw, 0x393d42);
    }

    // 4. Fishing lay-bys: widened deck, timber railing, cooler box, and anglers holding curved rods.
    for (const lb of this.plan.laybys) {
      const yaw = Math.atan2(lb.tx, lb.tz);
      pushBox(concrete, lb.x, -0.42, lb.z, lb.depth + 0.4, 0.96, lb.length, yaw, 0xb6bbc0);
      pushBox(concrete, lb.x, 0.06, lb.z, lb.depth + 0.2, 0.08, lb.length - 0.4, yaw, 0x9aa0a6);
      // Support piers beneath the lay-by outer corners
      for (const sgn of [-1, 1]) {
        const px = lb.x + lb.nx * (lb.depth * 0.42) + lb.tx * (lb.length * 0.36 * sgn);
        const pz = lb.z + lb.nz * (lb.depth * 0.42) + lb.tz * (lb.length * 0.36 * sgn);
        pushCyl(concrete, px, -3.0, pz, 0.75, 0.85, 6.1, 6, 0x7b8187, 0, 0, yaw);
      }
      // Outer timber rail & posts
      const rx = lb.x + lb.nx * (lb.depth * 0.46);
      const rz = lb.z + lb.nz * (lb.depth * 0.46);
      pushBox(steel, rx, 1.05, rz, 0.14, 0.10, lb.length, yaw, 0x8b6b49);
      pushBox(steel, rx, 0.62, rz, 0.10, 0.08, lb.length, yaw, 0x785a3c);
      for (let k = -2; k <= 2; k++) {
        pushBox(steel, rx + lb.tx * (k * lb.length * 0.22), 0.58, rz + lb.tz * (k * lb.length * 0.22), 0.14, 1.12, 0.14, yaw, 0x6b4e34);
      }
      // Tackle box & cooler
      pushBox(life, lb.x + lb.nx * 1.1 - lb.tx * 2.2, 0.32, lb.z + lb.nz * 1.1 - lb.tz * 2.2, 0.55, 0.44, 0.85, yaw, 0x3b82f6);
      pushBox(life, lb.x + lb.nx * 1.1 + lb.tx * 4.5, 0.24, lb.z + lb.nz * 1.1 + lb.tz * 4.5, 0.38, 0.30, 0.56, yaw + 0.3, 0xef4444);
      // Anglers holding curved fishing rods out over the water
      for (const a of lb.anglers) {
        const ax = a.x, az = a.z;
        const fy = Math.sin(a.yaw), fz = Math.cos(a.yaw);
        pushBox(life, ax, 0.48, az, 0.36, 0.86, 0.28, a.yaw, 0x334155); // legs
        pushBox(life, ax, 1.18, az, 0.42, 0.62, 0.26, a.yaw, a.color); // windbreaker
        pushCyl(life, ax, 1.66, az, 0.15, 0.14, 0.28, 6, 0xe8c4a2); // head
        pushCyl(life, ax, 1.80, az, 0.24, 0.26, 0.07, 6, 0xd4b483); // sun hat
        // Angled fishing rod arching out past the rail over the water
        pushBeam(life, ax + fy * 0.25, 1.25, az + fz * 0.25, ax + fy * 2.6, 2.35, az + fz * 2.6, 0.025, 4, 0x40444a);
        pushBeam(life, ax + fy * 2.6, 2.35, az + fz * 2.6, ax + fy * 4.1, 2.15, az + fz * 4.1, 0.018, 4, 0x525760);
      }
    }

    // 5. Coastal road lamps + luminaire heads + perched gull targets.
    for (const l of this.plan.lamps) {
      const armYaw = Math.atan2(l.ix, l.iz);
      pushCyl(steel, l.x, 4.35, l.z, 0.10, 0.16, 8.7, 6, 0x535c66);
      pushBox(steel, l.x, 0.38, l.z, 0.44, 0.76, 0.44, armYaw, 0x7b838c); // base plinth
      pushBeam(steel, l.x, 8.2, l.z, l.headX, l.headY + 0.15, l.headZ, 0.07, 5, 0x5e6873);
      pushBox(steel, l.headX, l.headY + 0.06, l.headZ, 0.46, 0.12, 0.86, armYaw, 0x3b434d);
      // Warm emissive lamp lens underneath
      pushBox(glow, l.headX, l.headY - 0.03, l.headZ, 0.38, 0.08, 0.74, armYaw, 0xffe4ad);
      if (l.gull && !this.phone) {
        this.gulls.push({
          baseX: l.headX,
          baseY: l.headY + 0.12,
          baseZ: l.headZ,
          yaw: armYaw + (l.seed % 5) * 0.4,
          seed: l.seed,
          scared: false,
          t: 0,
          x: l.headX,
          y: l.headY + 0.12,
          z: l.headZ,
          vx: 0,
          vy: 0,
          vz: 0,
        });
      }
    }

    // 6. Signature twin cable-stayed Skyway towers + fanned stay cables + aviation beacons.
    for (const t of this.plan.towers) {
      const yaw = Math.atan2(t.tx, t.tz);
      const h = t.height;
      // Left & right slightly inward-canting A-frame concrete pylons (set cleanly outside the parapets)
      const foot = t.hw + 1.85;
      for (const sgn of [-1, 1]) {
        const bx = t.x + t.nx * foot * sgn;
        const bz = t.z + t.nz * foot * sgn;
        const tx = t.x + t.nx * (foot * 0.52) * sgn;
        const tz = t.z + t.nz * (foot * 0.52) * sgn;
        pushBeam(concrete, bx, -2.5, bz, tx, h, tz, 1.25, 6, 0xb8bec6);
        // Heavy stepped fender base in the water
        pushBox(concrete, bx, 0.15, bz, 3.6, 2.2, 5.2, yaw, 0x8e959e);
        // Crimson warning beacon at apex
        pushCyl(beacons, tx, h + 1.0, tz, 0.48, 0.48, 1.1, 6, 0xff2b2b);
        // Fan of 5 stay cables each way along deck (clean cable-stayed silhouette)
        const nStay = this.phone ? 3 : 5;
        for (let k = 1; k <= nStay; k++) {
          const frac = k / nStay;
          const anchorH = h * (0.48 + 0.48 * frac);
          const ax = bx + (tx - bx) * (anchorH / h);
          const az = bz + (tz - bz) * (anchorH / h);
          const reach = t.reach * (0.28 + 0.72 * frac);
          for (const dir of [-1, 1]) {
            const dx = t.x + t.nx * (t.hw - 0.1) * sgn + t.tx * reach * dir;
            const dz = t.z + t.nz * (t.hw - 0.1) * sgn + t.tz * reach * dir;
            pushBeam(steel, ax, anchorH, az, dx, 0.85, dz, 0.085, 4, 0xd0d7e0);
          }
        }
      }
      // Upper and lower portal crossbeams tying the pylons together high above traffic
      for (const frac of [0.38, 0.82]) {
        const y = h * frac;
        const span = foot * (1 - 0.48 * frac) * 2;
        pushBox(concrete, t.x, y, t.z, span + 1.4, frac > 0.5 ? 2.2 : 1.7, 2.2, yaw, 0xc3c9d1);
      }
      // Decorative crisp cyan coastal accent stripe on upper portal
      pushBox(glow, t.x, h * 0.82 + 0.1, t.z, foot * 1.18, 0.35, 2.52, yaw, 0x9de6ff);
    }

    // 7. Mid-span distance boards (1 small shared CanvasTexture, crisp posts).
    for (const b of this.plan.boards) {
      const yaw = Math.atan2(b.tx, b.tz);
      pushBox(steel, b.x, 2.1, b.z, 0.14, 4.2, 0.14, yaw, 0x5c646e);
      const boardGeo = new THREE.BoxGeometry(0.18, 1.35, 3.6);
      const boardTex = makeBoardTexture(b.km);
      const boardMat = new THREE.MeshStandardNodeMaterial({ map: boardTex, roughness: 0.45 });
      const boardMesh = new THREE.Mesh(boardGeo, boardMat);
      boardMesh.position.set(b.x, 3.8, b.z);
      boardMesh.rotation.y = yaw;
      this.group.add(boardMesh);
      this.disposables.push(boardGeo, boardTex, boardMat);
    }

    const addStatic = (builder: GeoBuilder, name: string, mat: THREE.Material, shadows: boolean): void => {
      if (builder.idx.length === 0) return;
      const geo = buildGeometry(builder);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows || mat instanceof THREE.MeshStandardNodeMaterial;
      this.group.add(mesh);
      this.disposables.push(geo);
    };

    const concreteMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.04 });
    const steelMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.62 });
    const lifeMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.78 });
    this.disposables.push(concreteMat, steelMat, lifeMat);

    addStatic(concrete, 'curbside-causeway-concrete', concreteMat, castShadow);
    addStatic(steel, 'curbside-causeway-steel', steelMat, castShadow);
    addStatic(glow, 'curbside-causeway-glow', this.glowMat, false);
    addStatic(beacons, 'curbside-causeway-beacons', this.beaconMat, false);
    addStatic(life, 'curbside-causeway-anglers', lifeMat, castShadow);

    // 8. Instanced breakable parapet / guardrail panels (1 draw for the entire bridge!).
    if (this.plan.parapets.length > 0) {
      const pGeo = makeParapetGeometry();
      const pMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.22 });
      const pMesh = new THREE.InstancedMesh(pGeo, pMat, this.plan.parapets.length);
      pMesh.name = 'curbside-causeway-parapets';
      pMesh.castShadow = castShadow;
      pMesh.receiveShadow = true;
      pMesh.frustumCulled = false;
      pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.parapetMesh = pMesh;
      this.disposables.push(pGeo, pMat);
      this.plan.parapets.forEach((seg, i) => {
        const yaw = Math.atan2(seg.tx, seg.tz);
        TMP_POS.set(seg.x, 0.04, seg.z);
        TMP_QUAT.setFromEuler(TMP_EULER.set(0, yaw, 0, 'YXZ'));
        TMP_SCALE.set(1, 1, seg.length);
        TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
        pMesh.setMatrixAt(i, TMP_MAT);
        this.parapets.push({
          seg,
          broken: false,
          flying: false,
          x: seg.x,
          y: 0.04,
          z: seg.z,
          vx: 0,
          vy: 0,
          vz: 0,
          rx: 0,
          ry: yaw,
          rz: 0,
          vrx: 0,
          vry: 0,
          vrz: 0,
          splashed: false,
        });
      });
      pMesh.instanceMatrix.needsUpdate = true;
      this.group.add(pMesh);
    }

    // 9. Instanced gulls perched on lamps (1 draw, scatter upward when blasted past).
    if (this.gulls.length > 0) {
      const gGeo = makeGullGeometry();
      const gMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.65 });
      const gMesh = new THREE.InstancedMesh(gGeo, gMat, this.gulls.length);
      gMesh.name = 'curbside-causeway-gulls';
      gMesh.frustumCulled = false;
      gMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.gullMesh = gMesh;
      this.disposables.push(gGeo, gMat);
      this.gulls.forEach((g, i) => {
        TMP_POS.set(g.baseX, g.baseY, g.baseZ);
        TMP_QUAT.setFromEuler(TMP_EULER.set(0, g.yaw, 0, 'YXZ'));
        TMP_SCALE.set(1, 1, 1);
        TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
        gMesh.setMatrixAt(i, TMP_MAT);
      });
      gMesh.instanceMatrix.needsUpdate = true;
      this.group.add(gMesh);
    }

    scene.add(this.group);
  }

  /**
   * Check car against intact parapets (holds solidly under 105 km/h / 29 m/s, breaks away at >= 125 km/h / 34.5 m/s)
   * and check expansion joint crossings for subtle double-axle wheel thumps.
   */
  stepCar(
    phys: CausewayPhysicsCar,
    fromX: number,
    fromZ: number,
    dt: number,
    onJointThump?: (gain: number) => void,
    onParapetHold?: (x: number, z: number, imp: number) => void,
    onParapetBreak?: (x: number, z: number, imp: number) => void,
  ): CausewayCarImpact {
    const out: CausewayCarImpact = { hit: false, broke: false, impactSpeed: 0, x: phys.x, z: phys.z, jointThump: false };
    if (phys.airborne || phys.y > 1.2) return out;
    const speed = Math.hypot(phys.vx, phys.vz);

    // Expansion joint wheel thumps (front axle now, rear axle ~2.6 m later).
    let state = this.prevCar.get(phys);
    if (!state) {
      state = { x: fromX, z: fromZ, rearPending: 0, rearGain: 0 };
      this.prevCar.set(phys, state);
    }
    if (state.rearPending > 0) {
      state.rearPending -= dt;
      if (state.rearPending <= 0) {
        onJointThump?.(state.rearGain * 0.78);
        out.jointThump = true;
      }
    }
    if (speed > 3 && this.plan.joints.length > 0) {
      for (let i = 0; i < this.plan.joints.length; i++) {
        const j = this.plan.joints[i];
        const dx = phys.x - j.x, dz = phys.z - j.z;
        if (dx * dx + dz * dz > (j.hw + 2) ** 2) continue;
        const dPrev = (fromX - j.x) * j.tx + (fromZ - j.z) * j.tz;
        const dNow = dx * j.tx + dz * j.tz;
        const lat = Math.abs(dx * j.nx + dz * j.nz);
        if (lat < j.hw - 0.3 && dPrev * dNow <= 0 && Math.abs(dNow - dPrev) > 0.01) {
          const gain = Math.min(0.42, 0.12 + speed / 95);
          onJointThump?.(gain);
          out.jointThump = true;
          state.rearPending = Math.max(0.055, Math.min(0.28, 2.6 / speed));
          state.rearGain = gain;
          break;
        }
      }
    }

    // Parapet containment & high-speed breakaway.
    const carR = 1.05;
    for (let i = 0; i < this.parapets.length; i++) {
      const p = this.parapets[i];
      if (p.broken) continue;
      const seg = p.seg;
      const dx = phys.x - seg.x, dz = phys.z - seg.z;
      const halfL = seg.length * 0.5 + 0.35;
      const along = dx * seg.tx + dz * seg.tz;
      if (Math.abs(along) > halfL) continue;
      const prevOut = (fromX - seg.x) * seg.nx + (fromZ - seg.z) * seg.nz;
      const nowOut = dx * seg.nx + dz * seg.nz;
      if (prevOut > 0.8) continue; // already outside in the sea
      if (nowOut <= -carR - 0.25) continue;

      const vn = phys.vx * seg.nx + phys.vz * seg.nz;
      if (vn <= 0.2 && nowOut < -carR) continue;
      out.hit = true;
      out.impactSpeed = speed;
      out.x = phys.x;
      out.z = phys.z;

      // High-speed breakaway: >= ~125 km/h (34.5 m/s) total speed (or hard direct hit) shatters the rail!
      if (speed >= PARAPET_BREAK_SPEED && vn > 4.5) {
        p.broken = true;
        p.flying = true;
        p.vx = seg.nx * Math.max(9, vn * 0.78) + phys.vx * 0.25;
        p.vy = 3.2 + Math.random() * 2.1;
        p.vz = seg.nz * Math.max(9, vn * 0.78) + phys.vz * 0.25;
        p.vrx = (Math.random() - 0.5) * 4.5;
        p.vry = (Math.random() - 0.5) * 3.0;
        p.vrz = (Math.random() - 0.5) * 4.5;
        // Brief speed scrub so the car bursts cleanly through into the air over the water.
        phys.vx *= 0.84;
        phys.vz *= 0.84;
        out.broke = true;
        onParapetBreak?.(seg.x, seg.z, speed);
      } else {
        // Hold the car solidly on the bridge (60 km/h and ordinary glancing bumps).
        const push = nowOut + carR + 0.22;
        if (push > 0) {
          phys.x -= seg.nx * push;
          phys.z -= seg.nz * push;
        }
        if (vn > 0) {
          phys.vx -= seg.nx * vn * 1.28;
          phys.vz -= seg.nz * vn * 1.28;
          phys.vx *= 0.94;
          phys.vz *= 0.94;
        }
        onParapetHold?.(seg.x, seg.z, Math.max(2.5, vn));
      }
      break;
    }
    return out;
  }

  /** Step flying broken parapets, gull scatter, beacon pulse, and storm spray over windward parapets. */
  update(
    dt: number,
    time: number,
    night: number,
    cityGlow: number,
    storm: number,
    carX: number,
    carZ: number,
    carSpeed: number,
    sprayEmit?: SoftEmit | null,
    onSplash?: (x: number, z: number) => void,
  ): void {
    // Dim/brighten lamps & pulse crimson tower aviation beacons.
    const lampOn = Math.max(0.08, night * cityGlow);
    this.glowMat.color.setRGB(lampOn * 1.0, lampOn * 0.86, lampOn * 0.62);
    const pulse = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(time * 3.1), 4);
    this.beaconMat.color.setRGB(Math.max(0.2, pulse * (0.4 + 0.6 * night)), 0.04, 0.04);

    // Animate broken parapet panels tumbling into the sea.
    if (this.parapetMesh) {
      let dirty = false;
      for (let i = 0; i < this.parapets.length; i++) {
        const p = this.parapets[i];
        if (!p.flying) continue;
        p.vy -= 9.8 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        p.rz += p.vrz * dt;
        if (!p.splashed && p.y <= 0.0) {
          p.splashed = true;
          p.vx *= 0.25;
          p.vz *= 0.25;
          p.vy = -1.2;
          onSplash?.(p.x, p.z);
        }
        if (p.y < -5) p.flying = false;
        TMP_POS.set(p.x, p.y, p.z);
        TMP_QUAT.setFromEuler(TMP_EULER.set(p.rx, p.ry, p.rz, 'YXZ'));
        TMP_SCALE.set(1, 1, p.seg.length);
        TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
        this.parapetMesh.setMatrixAt(i, TMP_MAT);
        dirty = true;
      }
      if (dirty) this.parapetMesh.instanceMatrix.needsUpdate = true;
    }

    // Animate perched gulls bobbing & scattering when a fast car approaches.
    if (this.gullMesh) {
      let dirty = false;
      for (let i = 0; i < this.gulls.length; i++) {
        const g = this.gulls[i];
        if (!g.scared) {
          const d2 = (g.baseX - carX) ** 2 + (g.baseZ - carZ) ** 2;
          if (carSpeed > 14 && d2 < 24 * 24) {
            g.scared = true;
            g.t = 0;
            const ang = Math.atan2(g.baseX - carX, g.baseZ - carZ) + (Math.random() - 0.5) * 0.8;
            g.vx = Math.sin(ang) * (7 + Math.random() * 4);
            g.vz = Math.cos(ang) * (7 + Math.random() * 4);
            g.vy = 3.2 + Math.random() * 2.2;
          } else {
            const bob = Math.sin(time * 2.1 + g.seed) * 0.02;
            const yaw = g.yaw + Math.sin(time * 0.9 + g.seed * 1.7) * 0.16;
            TMP_POS.set(g.baseX, g.baseY + bob, g.baseZ);
            TMP_QUAT.setFromEuler(TMP_EULER.set(0, yaw, 0, 'YXZ'));
            TMP_SCALE.set(1, 1, 1);
            TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
            this.gullMesh.setMatrixAt(i, TMP_MAT);
            dirty = true;
          }
        } else {
          g.t += dt;
          g.x += g.vx * dt;
          g.y += g.vy * dt;
          g.z += g.vz * dt;
          g.vy = Math.sin(g.t * 4.5) * 0.6 + 1.4;
          const bank = Math.sin(g.t * 8.0) * 0.25;
          TMP_POS.set(g.x, g.y, g.z);
          TMP_QUAT.setFromEuler(TMP_EULER.set(bank, Math.atan2(g.vx, g.vz), 0, 'YXZ'));
          TMP_SCALE.set(1 + Math.abs(Math.sin(g.t * 9)) * 1.2, 1, 1);
          TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
          this.gullMesh.setMatrixAt(i, TMP_MAT);
          dirty = true;
          if (g.t > 12) {
            g.scared = false;
            g.x = g.baseX;
            g.y = g.baseY;
            g.z = g.baseZ;
          }
        }
      }
      if (dirty) this.gullMesh.instanceMatrix.needsUpdate = true;
    }

    // Wind-driven storm spray bursting over windward parapets (shared soft particle pool: 0 extra draws).
    if (sprayEmit && storm > 0.32 && this.plan.spraySpots.length > 0 && !this.phone) {
      this.sprayTimer -= dt;
      if (this.sprayTimer <= 0) {
        this.sprayTimer = 0.08 + (1 - storm) * 0.22;
        const nearSpots = this.plan.spraySpots;
        const stride = Math.max(1, Math.floor(nearSpots.length / 8));
        for (let i = Math.floor(Math.random() * stride); i < nearSpots.length; i += stride) {
          const s = nearSpots[i];
          const d2 = (s.x - carX) ** 2 + (s.z - carZ) ** 2;
          if (d2 > 130 * 130) continue;
          const strength = 0.55 + storm * 0.85;
          sprayEmit.emit({
            x: s.x + s.nx * 0.6,
            y: 0.45,
            z: s.z + s.nz * 0.6,
            vx: -s.nx * (4.5 + Math.random() * 3.5) * strength,
            vy: (3.8 + Math.random() * 3.2) * strength,
            vz: -s.nz * (4.5 + Math.random() * 3.5) * strength,
            gravity: -9.8,
            drag: 0.65,
            life: 0.85 + Math.random() * 0.4,
            sizeStart: 0.9,
            sizeEnd: 2.8,
            rgb: this.sprayRgb,
            alpha: 0.45 * storm,
          });
        }
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
