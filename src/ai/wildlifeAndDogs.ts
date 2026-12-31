/**
 * Ambient Animals & Map Wildlife (`src/ai/wildlifeAndDogs.ts`):
 *  - `DogPackSystem`: GPU-instanced articulated stray dogs & leashed dog-walker companions (`trot, sniff, chase, flee, down, led`)
 *    trotting sidewalks, sniffing, barking & chasing sprinting runners (`3.5 s`), bolting from gunfire (`32 m`), and tumbling on impact.
 *  - `SeagullFlockSystem` & `OffshorePredatorSystem`: Coastal wheeling gulls + an offshore circling/charging predator that menaces
 *    swimmers beyond a safe distance (default `45 m`), optionally upgraded to a GLB model node.
 *  - `WildlifeHerdSystem`: Data-driven species (`WildlifeSpeciesDef`) spawned in herds (GLB pose-swapping instanced meshes +
 *    procedural fallback), dawn/dusk road crossings, rearing species, perching fliers, nighttime retro-reflective headlight
 *    eye-shine, freeze-in-headlights, and non-lethal car knockdown tumble & bolt.
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RoadGraph } from './roadGraph';
import { chooseWalkAtEnd, nearestWalkPlace, type SidewalkNetwork, type WalkPlace } from './sidewalks';

/** Dispose every geometry/material under `root` once (shared resources de-duplicated). */
function disposeTree(root: THREE.Object3D): void {
  const seen = new Set<object>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!seen.has(mesh.geometry)) {
      seen.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (m && !seen.has(m)) {
        seen.add(m);
        m.dispose();
      }
    }
  });
}

function makeEmptyWalkPlace(): WalkPlace {
  return { walk: 0, i: 0, dir: 1, cross: -1, from: 0, leg: 0 };
}

function walkVertex(net: SidewalkNetwork, wp: WalkPlace): { x: number; z: number } {
  const wk = net.walks[wp.walk];
  if (!wk || wk.xs.length === 0) return { x: 0, z: 0 };
  const idx = Math.max(0, Math.min(wk.xs.length - 1, wp.i));
  return { x: wk.xs[idx], z: wk.zs[idx] };
}

/**
 * Give a batch its coat colours from the start. `setColorAt` makes them on first use, and an instanced mesh that gains
 * colours needs another shader: the first animal to trot into view would compile it.
 */
function ownColours(mesh: THREE.InstancedMesh): void {
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
}

function prepSimpleGeo(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  }
  src.dispose();
  return g;
}

function buildLowPolyDogGeometry(stridePose = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const torso = new THREE.BoxGeometry(0.24, 0.24, 0.56);
  torso.translate(0, 0.34, 0);
  parts.push(prepSimpleGeo(torso));

  const chest = new THREE.BoxGeometry(0.26, 0.25, 0.22);
  chest.translate(0, 0.36, 0.22);
  parts.push(prepSimpleGeo(chest));

  const neck = new THREE.BoxGeometry(0.16, 0.20, 0.16);
  neck.rotateX(0.35);
  neck.translate(0, 0.48, 0.30);
  parts.push(prepSimpleGeo(neck));

  const head = new THREE.BoxGeometry(0.20, 0.18, 0.22);
  head.translate(0, 0.54, 0.38);
  parts.push(prepSimpleGeo(head));

  const snout = new THREE.BoxGeometry(0.11, 0.10, 0.15);
  snout.translate(0, 0.51, 0.52);
  parts.push(prepSimpleGeo(snout));

  for (const sx of [-1, 1]) {
    const ear = new THREE.BoxGeometry(0.05, 0.11, 0.08);
    ear.rotateZ(sx * 0.25);
    ear.translate(sx * 0.10, 0.61, 0.34);
    parts.push(prepSimpleGeo(ear));
  }

  const tail = new THREE.BoxGeometry(0.05, 0.22, 0.05);
  tail.rotateX(-0.75);
  tail.translate(0, 0.48, -0.32);
  parts.push(prepSimpleGeo(tail));

  const legOffsets: readonly [number, number, number][] = [
    [-0.08, 0.22, stridePose ? 0.38 : 0],
    [0.08, 0.22, stridePose ? -0.38 : 0],
    [-0.08, -0.22, stridePose ? -0.38 : 0],
    [0.08, -0.22, stridePose ? 0.38 : 0],
  ];
  for (const [lx, lz, swing] of legOffsets) {
    const leg = new THREE.BoxGeometry(0.065, 0.26, 0.065);
    leg.rotateX(swing);
    leg.translate(lx, 0.14, lz);
    parts.push(prepSimpleGeo(leg));
  }

  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return merged;
}

// ============================================================================
// 1. Stray Dogs & Leashed Dog Walkers (`DogPackSystem`)
// ============================================================================
export type DogMode = 'trot' | 'sniff' | 'chase' | 'flee' | 'down' | 'led';

export interface DogAgent {
  id: number;
  x: number;
  z: number;
  heading: number;
  speed: number;
  mode: DogMode;
  timer: number;
  walk: WalkPlace | null;
  lane: number;
  targetRunnerIdx: number;
  fromX: number;
  fromZ: number;
  awayX: number;
  awayZ: number;
  calm: number;
  barkIn: number;
  stride: number;
  coatHex: number;
  walkerPedId: number;
}

export interface DogRunnerView {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export interface DogVehicleView {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

const DOG_COATS = [0xb57c45, 0x262220, 0xd8cfc2, 0x7a4b2a, 0x8c8f94, 0xc97a40];

export class DogPackSystem {
  readonly dogs: DogAgent[] = [];
  readonly standMesh: THREE.InstancedMesh;
  readonly strideMesh: THREE.InstancedMesh;
  private readonly leashLines: THREE.LineSegments;
  private readonly leashPositions: Float32Array;
  private readonly dummy = new THREE.Object3D();
  private readonly col = new THREE.Color();
  private rng = 0x51a7d06;
  private readonly externalRng: (() => number) | null;
  private disposed = false;

  onDogBark?: (dog: DogAgent) => void;
  onDogYelp?: (dog: DogAgent) => void;

  constructor(
    scene: THREE.Scene,
    private readonly network: SidewalkNetwork,
    count = 8,
    leashedCount = 2,
    opts: { rng?: () => number } = {},
  ) {
    this.externalRng = opts.rng ?? null;
    const mat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.05 });
    this.standMesh = new THREE.InstancedMesh(buildLowPolyDogGeometry(false), mat, count);
    this.strideMesh = new THREE.InstancedMesh(buildLowPolyDogGeometry(true), mat, count);
    this.standMesh.name = 'dogs-standing';
    this.strideMesh.name = 'dogs-striding';
    this.standMesh.frustumCulled = false;
    this.strideMesh.frustumCulled = false;
    this.standMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.strideMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ownColours(this.standMesh);
    ownColours(this.strideMesh);
    scene.add(this.standMesh, this.strideMesh);

    this.leashPositions = new Float32Array(Math.max(1, leashedCount) * 6);
    const leashGeo = new THREE.BufferGeometry();
    leashGeo.setAttribute('position', new THREE.BufferAttribute(this.leashPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.leashLines = new THREE.LineSegments(
      leashGeo,
      new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.7, depthWrite: false }),
    );
    this.leashLines.frustumCulled = false;
    scene.add(this.leashLines);

    for (let i = 0; i < count; i++) {
      const wIdx = this.network.walks.length > 0 ? Math.floor(this.rand() * this.network.walks.length) : -1;
      const walk: WalkPlace | null = wIdx >= 0
        ? { walk: wIdx, i: 0, dir: i % 2 === 0 ? 1 : -1, cross: -1, from: 0, leg: 0 }
        : null;
      const pt = walk ? walkVertex(this.network, walk) : { x: (i - 3) * 8, z: 12 };
      const coatHex = DOG_COATS[i % DOG_COATS.length];
      this.dogs.push({
        id: i,
        x: pt.x,
        z: pt.z,
        heading: this.rand() * Math.PI * 2,
        speed: 1.5,
        mode: i < leashedCount ? 'led' : 'trot',
        timer: 2 + this.rand() * 3,
        walk,
        lane: (this.rand() * 2 - 1) * 0.65,
        targetRunnerIdx: -1,
        fromX: pt.x,
        fromZ: pt.z,
        awayX: 0,
        awayZ: 1,
        calm: 1.5,
        barkIn: 0,
        stride: this.rand(),
        coatHex,
        walkerPedId: i < leashedCount ? i * 5 + 2 : -1,
      });
    }
  }

  private rand(): number {
    if (this.externalRng) return this.externalRng();
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }

  /** Remove & free dog meshes (shared material once), leash lines and instanced GL buffers. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const m of [this.standMesh, this.strideMesh]) {
      m.removeFromParent();
      m.geometry.dispose();
      m.dispose();
    }
    (this.standMesh.material as THREE.Material).dispose();
    this.leashLines.removeFromParent();
    this.leashLines.geometry.dispose();
    (this.leashLines.material as THREE.Material).dispose();
  }

  scareFromGunshot(sx: number, sz: number): void {
    for (const d of this.dogs) {
      if (d.mode === 'down') continue;
      const dx = d.x - sx;
      const dz = d.z - sz;
      const dist = Math.hypot(dx, dz);
      if (dist < 32) {
        d.mode = 'flee';
        d.timer = 4.0;
        d.awayX = dist > 0.1 ? dx / dist : 1;
        d.awayZ = dist > 0.1 ? dz / dist : 0;
        this.onDogYelp?.(d);
      }
    }
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    runners: readonly DogRunnerView[],
    vehicles: readonly DogVehicleView[],
    pedPositions: ReadonlyArray<{ x: number; z: number; yaw: number; mode: string }>,
    surfaceY: (x: number, z: number) => number,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    let standCount = 0;
    let strideCount = 0;
    let leashSlot = 0;

    for (let i = 0; i < this.dogs.length; i++) {
      const d = this.dogs[i];
      if (d.calm > 0) d.calm = Math.max(0, d.calm - safeDt);

      // Recycle far stray dogs into the ring [28, 72]m around the player!
      const pDist2 = (d.x - playerX) ** 2 + (d.z - playerZ) ** 2;
      if (d.walkerPedId < 0 && pDist2 > 86 * 86 && this.network.walks.length > 0) {
        const ang = this.rand() * Math.PI * 2;
        const rad = 32 + this.rand() * 36;
        const nw = nearestWalkPlace(this.network, playerX + Math.cos(ang) * rad, playerZ + Math.sin(ang) * rad, 60, () => this.rand(), makeEmptyWalkPlace());
        if (nw) {
          d.walk = nw;
          const pt = walkVertex(this.network, nw);
          d.x = pt.x;
          d.z = pt.z;
          d.mode = 'trot';
          d.timer = 3.0;
        }
      }

      // Check car knockdown (`CAR_KNOCK = 3.5 m/s`)
      if (d.mode !== 'down') {
        for (let vi = 0; vi < vehicles.length; vi++) {
          const v = vehicles[vi];
          const spd = Math.hypot(v.vx, v.vz);
          if (spd < 3.5) continue;
          const dx = d.x - v.x;
          const dz = d.z - v.z;
          if (dx * dx + dz * dz < 1.85 * 1.85) {
            d.mode = 'down';
            d.timer = 2.6;
            d.speed = 0;
            const len = Math.hypot(dx, dz) || 1;
            d.awayX = dx / len;
            d.awayZ = dz / len;
            this.onDogYelp?.(d);
            break;
          }
        }
      }

      if (d.mode === 'down') {
        d.timer -= safeDt;
        d.speed = 0;
        if (d.timer <= 0) {
          d.mode = 'flee';
          d.timer = 3.6;
        }
      } else if (d.mode === 'led' && d.walkerPedId >= 0 && d.walkerPedId < pedPositions.length) {
        const owner = pedPositions[d.walkerPedId];
        if (owner.mode === 'down' || owner.mode === 'flee') {
          d.mode = 'flee';
          d.timer = 3.5;
          d.awayX = Math.sin(owner.yaw);
          d.awayZ = Math.cos(owner.yaw);
        } else {
          const goalX = owner.x + Math.cos(owner.yaw) * 0.72 + Math.sin(owner.yaw) * 0.55;
          const goalZ = owner.z - Math.sin(owner.yaw) * 0.72 + Math.cos(owner.yaw) * 0.55;
          const gx = goalX - d.x;
          const gz = goalZ - d.z;
          const gd = Math.hypot(gx, gz);
          if (gd > 14) {
            d.x = goalX;
            d.z = goalZ;
            d.speed = 0;
          } else if (gd > 0.18) {
            d.speed = Math.min(3.8, gd * 3.2);
            d.heading = Math.atan2(gx, gz);
            d.x += (gx / gd) * d.speed * safeDt;
            d.z += (gz / gd) * d.speed * safeDt;
          } else {
            d.speed = 0;
            d.heading = owner.yaw;
          }
          if (leashSlot * 6 + 5 < this.leashPositions.length && Math.hypot(owner.x - playerX, owner.z - playerZ) < 65) {
            const base = leashSlot * 6;
            this.leashPositions[base] = owner.x;
            this.leashPositions[base + 1] = surfaceY(owner.x, owner.z) + 0.92;
            this.leashPositions[base + 2] = owner.z;
            this.leashPositions[base + 3] = d.x + Math.sin(d.heading) * 0.26;
            this.leashPositions[base + 4] = surfaceY(d.x, d.z) + 0.46;
            this.leashPositions[base + 5] = d.z + Math.cos(d.heading) * 0.26;
            leashSlot++;
          }
        }
      } else if (d.mode === 'flee') {
        d.timer -= safeDt;
        d.speed = 6.5;
        d.heading = Math.atan2(d.awayX, d.awayZ);
        d.x += d.awayX * d.speed * safeDt;
        d.z += d.awayZ * d.speed * safeDt;
        if (d.timer <= 0) {
          d.mode = d.walkerPedId >= 0 ? 'led' : 'trot';
          d.walk = nearestWalkPlace(this.network, d.x, d.z, 35, () => this.rand(), makeEmptyWalkPlace());
          d.calm = 5.0;
        }
      } else if (d.mode === 'chase') {
        d.timer -= safeDt;
        const r = runners[d.targetRunnerIdx];
        if (!r || d.timer <= 0 || Math.hypot(d.x - d.fromX, d.z - d.fromZ) > 22) {
          d.mode = 'trot';
          d.calm = 7.0;
          d.walk = nearestWalkPlace(this.network, d.x, d.z, 35, () => this.rand(), makeEmptyWalkPlace());
        } else {
          const rx = r.x - d.x;
          const rz = r.z - d.z;
          const rd = Math.hypot(rx, rz);
          d.heading = Math.atan2(rx, rz);
          d.speed = rd > 1.1 ? 5.6 : 1.5;
          if (rd > 1.1) {
            d.x += (rx / rd) * d.speed * safeDt;
            d.z += (rz / rd) * d.speed * safeDt;
          }
          d.barkIn -= safeDt;
          if (d.barkIn <= 0) {
            d.barkIn = 0.48;
            this.onDogBark?.(d);
          }
        }
      } else if (d.mode === 'sniff') {
        d.timer -= safeDt;
        d.speed = 0;
        if (d.timer <= 0) {
          d.mode = 'trot';
          d.timer = 3 + this.rand() * 4;
        }
      } else {
        // 'trot' along sidewalk, watching for sprinting runners (`> 3.8 m/s` within `8 m`)!
        if (d.calm <= 0) {
          for (let ri = 0; ri < runners.length; ri++) {
            const r = runners[ri];
            if (Math.hypot(r.vx, r.vz) > 3.8 && Math.hypot(r.x - d.x, r.z - d.z) < 8.0) {
              d.mode = 'chase';
              d.targetRunnerIdx = ri;
              d.fromX = d.x;
              d.fromZ = d.z;
              d.timer = 3.5;
              d.barkIn = 0.05;
              break;
            }
          }
        }
        if (d.mode === 'trot') {
          if (this.rand() < 0.12 * safeDt) {
            d.mode = 'sniff';
            d.timer = 1.5 + this.rand() * 2.0;
            d.speed = 0;
          } else {
            d.speed = 1.5;
            if (!d.walk && this.network.walks.length > 0) {
              d.walk = nearestWalkPlace(this.network, d.x, d.z, 40, () => this.rand(), makeEmptyWalkPlace());
            }
            if (d.walk) {
              const target = walkVertex(this.network, d.walk);
              const tx = target.x - d.x;
              const tz = target.z - d.z;
              const td = Math.hypot(tx, tz);
              if (td < 0.45) {
                const wk = this.network.walks[d.walk.walk];
                const nextI = d.walk.i + d.walk.dir;
                if (!wk || nextI < 0 || nextI >= wk.xs.length) {
                  chooseWalkAtEnd(this.network, d.walk, () => this.rand());
                } else {
                  d.walk.i = nextI;
                }
              } else {
                d.heading = Math.atan2(tx, tz);
                d.x += (tx / td) * d.speed * safeDt;
                d.z += (tz / td) * d.speed * safeDt;
              }
            } else {
              d.x += Math.sin(d.heading) * d.speed * safeDt;
              d.z += Math.cos(d.heading) * d.speed * safeDt;
            }
          }
        }
      }

      d.stride = (d.stride + (d.speed * safeDt) / 0.6) % 1;
      const moving = d.speed > 0.22 && d.mode !== 'down';
      const hop = moving ? Math.abs(Math.sin(d.stride * Math.PI * 2)) * 0.035 : 0;
      const pitch = d.mode === 'sniff' ? 0.28 : 0;
      const roll = d.mode === 'down' ? Math.PI * 0.5 : 0;
      this.dummy.position.set(d.x, surfaceY(d.x, d.z) + hop + (d.mode === 'down' ? 0.14 : 0), d.z);
      this.dummy.rotation.set(pitch, d.heading, roll);
      this.dummy.scale.setScalar(1.05);
      this.dummy.updateMatrix();
      this.col.setHex(d.coatHex);

      if (moving && d.stride < 0.5) {
        this.strideMesh.setMatrixAt(strideCount, this.dummy.matrix);
        this.strideMesh.setColorAt(strideCount, this.col);
        strideCount++;
      } else {
        this.standMesh.setMatrixAt(standCount, this.dummy.matrix);
        this.standMesh.setColorAt(standCount, this.col);
        standCount++;
      }
    }

    this.standMesh.count = standCount;
    this.strideMesh.count = strideCount;
    this.standMesh.visible = standCount > 0;
    this.strideMesh.visible = strideCount > 0;
    if (standCount > 0) {
      this.standMesh.instanceMatrix.needsUpdate = true;
      if (this.standMesh.instanceColor) this.standMesh.instanceColor.needsUpdate = true;
    }
    if (strideCount > 0) {
      this.strideMesh.instanceMatrix.needsUpdate = true;
      if (this.strideMesh.instanceColor) this.strideMesh.instanceColor.needsUpdate = true;
    }

    for (let k = leashSlot * 6; k < this.leashPositions.length; k++) this.leashPositions[k] = 0;
    this.leashLines.visible = leashSlot > 0;
    (this.leashLines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }
}

// ============================================================================
// 2. Coastal Seagulls & Offshore Circling Predator
// ============================================================================
export class SeagullFlockSystem {
  readonly mesh: THREE.InstancedMesh;
  private readonly gulls: { cx: number; cz: number; r: number; alt: number; speed: number; phase: number }[] = [];
  private readonly dummy = new THREE.Object3D();
  private disposed = false;

  /** Remove & free the gull mesh, its material and instanced GL buffers. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }

  constructor(scene: THREE.Scene, count = 12, originX = 0, originZ = 0) {
    const parts: THREE.BufferGeometry[] = [];
    const body = new THREE.ConeGeometry(0.11, 0.52, 5);
    body.rotateX(Math.PI * 0.5);
    parts.push(prepSimpleGeo(body));
    for (const sx of [-1, 1]) {
      const wing = new THREE.BoxGeometry(0.58, 0.03, 0.18);
      wing.rotateZ(sx * 0.14);
      wing.translate(sx * 0.30, 0.02, 0.02);
      parts.push(prepSimpleGeo(wing));
    }
    const geo = mergeGeometries(parts)!;
    for (const p of parts) p.dispose();

    this.mesh = new THREE.InstancedMesh(
      geo,
      new THREE.MeshStandardNodeMaterial({ color: 0xf8fafc, roughness: 0.55 }),
      count,
    );
    this.mesh.name = 'seagulls';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);

    for (let i = 0; i < count; i++) {
      this.gulls.push({
        cx: originX + ((i * 83) % 220) - 110,
        cz: originZ + ((i * 67) % 220) - 110,
        r: 18 + (i % 5) * 9,
        alt: 14 + (i % 4) * 5,
        speed: (0.32 + (i % 4) * 0.07) * (i % 2 === 0 ? 1 : -1),
        phase: i * 1.05,
      });
    }
  }

  /** `startled`: how frightened a bird over (x, z) is just now, 0..1. It climbs away and comes back down. */
  update(simTime: number, anchorX: number, anchorZ: number, startled?: (x: number, z: number) => number): void {
    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i];
      if (Math.hypot(g.cx - anchorX, g.cz - anchorZ) > 190) {
        g.cx = anchorX + (((i * 73) % 140) - 70);
        g.cz = anchorZ + (((i * 59) % 140) - 70);
      }
      const a = simTime * g.speed + g.phase;
      const x = g.cx + Math.cos(a) * g.r;
      const z = g.cz + Math.sin(a) * g.r;
      const y = g.alt + Math.sin(simTime * 2.3 + g.phase) * 1.6 + (startled ? startled(g.cx, g.cz) * 15 : 0);
      const bank = Math.sin(simTime * 5.2 + g.phase) * 0.22;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, -a + (g.speed > 0 ? 0 : Math.PI), bank);
      this.dummy.scale.setScalar(1.25);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export type PredatorState = 'patrol' | 'circling' | 'charging' | 'leaving';
/** Default distance offshore (m) beyond which a swimmer starts building the predator's menace. */
export const DEFAULT_PREDATOR_SAFE_DISTANCE = 45;

export class OffshorePredatorSystem {
  readonly group = new THREE.Group();
  private fallbackGroup = new THREE.Group();
  state: PredatorState = 'patrol';
  menace = 0;
  x = 165;
  z = 0;
  heading = 0;
  /** Led by a scene: it swims here, and has no interest in anybody, until this is null again. */
  lead: { x: number; z: number; heading: number } | null = null;
  private angle = 0;
  private leaveTimer = 0;
  private disposed = false;
  private glbModel: THREE.Object3D | null = null;
  /** Swimmers further offshore than this (m) build menace. */
  readonly safeDistance: number;

  constructor(
    scene: THREE.Scene,
    private readonly waterLevel = -0.35,
    enabled = false,
    opts: { safeDistance?: number } = {},
  ) {
    this.safeDistance = opts.safeDistance ?? DEFAULT_PREDATOR_SAFE_DISTANCE;
    const fin = new THREE.Mesh(
      new THREE.ConeGeometry(0.38, 0.95, 4),
      new THREE.MeshStandardNodeMaterial({ color: 0x334155, roughness: 0.35 }),
    );
    fin.position.y = 0.36;
    fin.rotation.x = -0.28;
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.42, 2.1, 6, 10),
      new THREE.MeshStandardNodeMaterial({ color: 0x475569, roughness: 0.42 }),
    );
    body.rotation.x = Math.PI * 0.5;
    body.position.y = -0.32;
    this.fallbackGroup.add(fin, body);
    this.group.add(this.fallbackGroup);
    this.group.visible = enabled;
    scene.add(this.group);
  }

  /** Replace the procedural fin with node `nodeName` of the GLB at `url` (kept on failure / missing node). */
  async upgradeFromGlb(url: string, nodeName: string): Promise<void> {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      if (this.disposed) return; // torn down while loading: never touch the scene graph again
      const node = gltf.scene.getObjectByName(nodeName);
      if (node) {
        const clone = node.clone(true);
        clone.position.set(0, 0, 0);
        this.fallbackGroup.visible = false;
        this.group.add(clone);
        this.glbModel = clone;
      }
    } catch {
      // Keep crisp procedural dorsal fin fallback
    }
  }

  /** Remove the predator group and free its procedural + GLB meshes. Pending GLB upgrades become no-ops. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    disposeTree(this.group);
    this.glbModel = null;
  }

  update(
    dt: number,
    simTime: number,
    swimmer: { x: number; z: number } | null,
    offshoreDist: number,
    onBite?: (x: number, z: number) => void,
    onCircling?: (x: number, z: number) => void,
  ): void {
    if (!this.group.visible) return;
    if (this.lead) {
      this.x = this.lead.x;
      this.z = this.lead.z;
      this.heading = this.lead.heading;
      this.menace = 0;
      this.state = 'patrol';
      this.place(simTime);
      return;
    }
    const outDeep = swimmer !== null && offshoreDist > this.safeDistance;
    if (outDeep) {
      this.menace = Math.min(1, this.menace + dt * (0.14 + (offshoreDist - this.safeDistance) * 0.01));
    } else {
      this.menace = Math.max(0, this.menace - dt * 0.3);
    }

    if (this.state === 'patrol') {
      if (swimmer && this.menace >= 0.15) {
        this.state = 'circling';
        this.angle = simTime;
        this.x = swimmer.x + Math.sin(this.angle) * 16;
        this.z = swimmer.z + Math.cos(this.angle) * 16;
        onCircling?.(this.x, this.z);
      } else {
        const a = simTime * 0.28;
        this.x = Math.cos(a) * 175;
        this.z = Math.sin(a) * 175;
        this.heading = -a;
      }
    } else if (this.state === 'circling') {
      if (!swimmer || this.menace <= 0) {
        this.state = 'leaving';
        this.leaveTimer = 4.0;
      } else if (this.menace >= 1) {
        this.state = 'charging';
      } else {
        const k = (this.menace - 0.15) / 0.85;
        const r = 16 + (6 - 16) * Math.max(0, k);
        this.angle += (dt * 8.0) / r;
        const tx = swimmer.x + Math.sin(this.angle) * r;
        const tz = swimmer.z + Math.cos(this.angle) * r;
        this.heading = Math.atan2(tx - this.x, tz - this.z);
        this.x = tx;
        this.z = tz;
      }
    } else if (this.state === 'charging') {
      if (!swimmer) {
        this.state = 'leaving';
        this.leaveTimer = 4.0;
      } else {
        const dx = swimmer.x - this.x;
        const dz = swimmer.z - this.z;
        const d = Math.hypot(dx, dz);
        this.heading = Math.atan2(dx, dz);
        if (d <= 1.6) {
          onBite?.(this.x, this.z);
          this.menace = 0;
          this.state = 'leaving';
          this.leaveTimer = 4.0;
        } else {
          this.x += (dx / d) * 13.0 * dt;
          this.z += (dz / d) * 13.0 * dt;
        }
      }
    } else {
      this.leaveTimer -= dt;
      this.x += Math.sin(this.heading) * 7.0 * dt;
      this.z += Math.cos(this.heading) * 7.0 * dt;
      if (this.leaveTimer <= 0) this.state = 'patrol';
    }

    this.place(simTime);
  }

  private place(simTime: number): void {
    this.group.position.set(this.x, this.waterLevel + Math.sin(simTime * 3.2) * 0.06, this.z);
    this.group.rotation.y = this.heading;
  }
}

// ============================================================================
// 3. Data-Driven Wildlife Herds (`WildlifeHerdSystem`)
// ============================================================================
/** Species id (free-form, chosen by the game). */
export type WildlifeKind = string;
export type WildlifeMode = 'graze' | 'look' | 'walk' | 'cross' | 'freeze' | 'flee' | 'down' | 'rear' | 'perch' | 'fly';

export interface WildlifeAnimal {
  id: number;
  kind: WildlifeKind;
  herdId: number;
  x: number;
  z: number;
  y: number;
  heading: number;
  speed: number;
  mode: WildlifeMode;
  timer: number;
  goalX: number;
  goalZ: number;
  awayX: number;
  awayZ: number;
  tumble: number;
  stride: number;
  eyeShine: number;
  frozeOnce: boolean;
  onRoad: boolean;
  scale: number;
  mass: number;
}

/** GLB node names of a species' poses (all optional except the implied `base`). */
export interface WildlifePoseNodes {
  /** Standing / idle pose (defaults to the species id). */
  readonly base?: string;
  /** Mid-stride pose alternated with `base` while moving. */
  readonly stride?: string;
  /** Head-down grazing pose. */
  readonly graze?: string;
  /** Rearing pose (species with `rears`). */
  readonly rear?: string;
  /** In-flight pose (species with `flier`). */
  readonly fly?: string;
}

/** One wildlife species: herd size, look, physique and behaviour flags. */
export interface WildlifeSpeciesDef {
  readonly id: WildlifeKind;
  /** Animals spawned in this species' herd. */
  readonly herdSize: number;
  /** Coat colour (instance colour). */
  readonly coat: number;
  /** Uniform scale of the procedural fallback body. */
  readonly fallbackScale: number;
  /** Uniform scale applied to GLB pose meshes. */
  readonly modelScale: number;
  /** Relative mass, exposed on each animal for game-side impact response. */
  readonly mass: number;
  /** Eye-shine placement `[forward, up, halfApart]` (m, before scale). */
  readonly eyes: readonly [number, number, number];
  /** Flee speed (m/s). */
  readonly fleeSpeed: number;
  /** Perching flier: perches at `perchHeight`, takes flight instead of fleeing, never struck by cars. */
  readonly flier?: boolean;
  /** Freezes when caught in headlights at night. */
  readonly freezesInHeadlights?: boolean;
  /** Herd leader spawns rearing; rears (35%) after walking at dawn/dusk. */
  readonly rears?: boolean;
  /** Bob height while moving (default `0.04`). */
  readonly hopHeight?: number;
  /** GLB pose node names. */
  readonly poses?: WildlifePoseNodes;
}

/** Height (m) at which flier species perch. */
const PERCH_HEIGHT = 1.4;

function mergeRootNodeGeometry(root: THREE.Object3D): THREE.BufferGeometry | null {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const toRoot = new THREE.Matrix4();
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    toRoot.multiplyMatrices(inv, m.matrixWorld);
    let g = m.geometry.clone();
    if (g.index) g = g.toNonIndexed();
    g.applyMatrix4(toRoot);
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    }
    parts.push(g);
  });
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

export class WildlifeHerdSystem {
  readonly animals: WildlifeAnimal[] = [];
  readonly species: readonly WildlifeSpeciesDef[];
  private readonly speciesById = new Map<WildlifeKind, WildlifeSpeciesDef>();
  private readonly minModelPoses: number;
  private readonly fallbackMesh: THREE.InstancedMesh;
  private readonly eyeShineMesh: THREE.InstancedMesh;
  private readonly glbPoseMeshes = new Map<string, THREE.InstancedMesh>();
  private glbReady = false;
  private readonly dummy = new THREE.Object3D();
  private readonly col = new THREE.Color();
  private rng = 0x7711d1fe;
  private readonly externalRng: (() => number) | null;
  private readonly stands: ((x: number, z: number) => boolean) | null;
  private disposed = false;
  readonly enabled: boolean;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly graph: RoadGraph,
    enabled = false,
    opts: {
      rng?: () => number;
      /** Species to spawn, one herd each (spread evenly on a `78 m` ring). */
      species?: readonly WildlifeSpeciesDef[];
      /** Distinct GLB pose meshes required before switching from the procedural fallback (default 6). */
      minModelPoses?: number;
      /** Can one stand at (x, z)? False on water, a cliff: they are never put there, and turn back from it. Default: anywhere. */
      stands?: (x: number, z: number) => boolean;
    } = {},
  ) {
    this.externalRng = opts.rng ?? null;
    this.stands = opts.stands ?? null;
    this.enabled = enabled;
    this.species = opts.species ?? [];
    for (const sp of this.species) this.speciesById.set(sp.id, sp);
    this.minModelPoses = opts.minModelPoses ?? 6;
    const cap = enabled ? Math.max(1, this.species.reduce((n, sp) => n + sp.herdSize, 0)) : 1;
    this.fallbackMesh = new THREE.InstancedMesh(
      buildLowPolyDogGeometry(false),
      new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.82 }),
      cap,
    );
    ownColours(this.fallbackMesh);
    this.fallbackMesh.frustumCulled = false;
    this.fallbackMesh.visible = false;
    this.fallbackMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.fallbackMesh);

    this.eyeShineMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.055, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xd9f99d }),
      cap * 2,
    );
    this.eyeShineMesh.frustumCulled = false;
    this.eyeShineMesh.visible = false;
    this.eyeShineMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.eyeShineMesh);

    if (!enabled) return;

    // One herd per species, spread evenly around a ring.
    let herdId = 0;
    for (const sp of this.species) {
      const kind = sp.id;
      const cnt = sp.herdSize;
      const ang = (herdId / this.species.length) * Math.PI * 2;
      const hx = Math.cos(ang) * 78;
      const hz = Math.sin(ang) * 78;
      for (let m = 0; m < cnt; m++) {
        let ax = hx + (this.rand() - 0.5) * 12;
        const az = hz + (this.rand() - 0.5) * 12;
        // In the lake: far off, to be found a place by the first step.
        if (this.stands && !this.stands(ax, az)) ax += 4000;
        this.animals.push({
          id: this.animals.length,
          kind,
          herdId,
          x: ax,
          z: az,
          y: sp.flier ? PERCH_HEIGHT : 0,
          heading: this.rand() * Math.PI * 2,
          speed: 0,
          mode: sp.flier ? 'perch' : sp.rears && m === 0 ? 'rear' : m % 2 === 0 ? 'graze' : 'walk',
          timer: 3 + this.rand() * 5,
          goalX: ax + (this.rand() - 0.5) * 14,
          goalZ: az + (this.rand() - 0.5) * 14,
          awayX: 1,
          awayZ: 0,
          tumble: 0,
          stride: this.rand(),
          eyeShine: 0,
          frozeOnce: false,
          onRoad: false,
          scale: 1,
          mass: sp.mass,
        });
      }
      herdId++;
    }
  }

  private rand(): number {
    if (this.externalRng) return this.externalRng();
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }

  /** Remove & free fallback, eye-shine and GLB pose meshes (+ instanced GL buffers). Late GLB loads are discarded. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const m of [this.fallbackMesh, this.eyeShineMesh]) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
    let shared: THREE.Material | null = null;
    for (const m of this.glbPoseMeshes.values()) {
      m.removeFromParent();
      m.geometry.dispose();
      shared = m.material as THREE.Material;
      m.dispose();
    }
    shared?.dispose();
    this.glbPoseMeshes.clear();
    this.glbReady = false;
  }

  private speciesOf(a: WildlifeAnimal): WildlifeSpeciesDef {
    return this.speciesById.get(a.kind)!;
  }

  /** Upgrade wildlife visuals to multi-pose GLB models: every species' pose nodes are looked up by name. */
  async upgradeFromGlb(url: string): Promise<void> {
    if (!this.enabled) return;
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      // Torn down while the GLB was in flight: don't add meshes to a scene we no longer own.
      if (this.disposed) return;
      const poseNames: string[] = [];
      for (const sp of this.species) {
        const p = sp.poses ?? {};
        for (const n of [p.base ?? sp.id, p.stride, p.graze, p.rear, p.fly]) if (n && !poseNames.includes(n)) poseNames.push(n);
      }
      const sharedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
      for (const name of poseNames) {
        const node = gltf.scene.getObjectByName(name);
        if (!node) continue;
        const geo = mergeRootNodeGeometry(node);
        if (!geo) continue;
        const inst = new THREE.InstancedMesh(geo, sharedMat, this.animals.length);
        inst.name = `wildlife-${name}`;
        ownColours(inst);
        inst.frustumCulled = false;
        inst.visible = false;
        inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.scene.add(inst);
        this.glbPoseMeshes.set(name, inst);
      }
      if (this.glbPoseMeshes.size >= this.minModelPoses) {
        this.glbReady = true;
        this.fallbackMesh.visible = false;
      }
    } catch {
      // Keep procedural wildlife fallback
    }
  }

  private poseNameFor(a: WildlifeAnimal): string {
    const moving = a.speed > 0.2;
    const sp = this.speciesOf(a);
    const p = sp.poses ?? {};
    const base = p.base ?? sp.id;
    if (a.mode === 'rear' && p.rear) return p.rear;
    if (sp.flier) return a.mode === 'fly' && p.fly ? p.fly : base;
    if (a.mode === 'graze' && p.graze) return p.graze;
    return moving && a.stride < 0.5 && p.stride ? p.stride : base;
  }

  /** A shot at (`sx`, `sz`): whatever is within `range` m bolts away from it, and birds go up. */
  scareFromGunshot(sx: number, sz: number, range = 75): void {
    if (!this.enabled) return;
    for (const a of this.animals) {
      const dx = a.x - sx;
      const dz = a.z - sz;
      const d = Math.hypot(dx, dz);
      if (d > range || a.mode === 'down' || a.mode === 'fly') continue;
      const flier = this.speciesOf(a).flier;
      a.mode = flier ? 'fly' : 'flee';
      a.timer = 4.2;
      a.awayX = d > 0.1 ? dx / d : 1;
      a.awayZ = d > 0.1 ? dz / d : 0;
    }
  }

  update(
    dt: number,
    hour: number,
    night: number,
    playerCar: { x: number; z: number; yaw: number; speed: number; inCar: boolean },
    surfaceY: (x: number, z: number) => number,
    onCarHitAnimal?: (animal: WildlifeAnimal, impact: number) => void,
  ): void {
    if (!this.enabled) return;
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const isCrepuscular = (hour >= 5 && hour <= 8.5) || (hour >= 16.5 && hour <= 20.5);
    const hdx = Math.sin(playerCar.yaw);
    const hdz = Math.cos(playerCar.yaw);

    for (const a of this.animals) {
      const sp = this.speciesOf(a);
      // Keep herds recycled in [52, 118]m ring around player
      const pdx = a.x - playerCar.x;
      const pdz = a.z - playerCar.z;
      const pDist = Math.hypot(pdx, pdz);
      if (pDist > 130) {
        // Respawn ahead of the player's HEADING (not along the world-origin -> player bearing, which
        // biased every herd to one side of the map wherever the player happened to be).
        for (let tries = 0; tries < 8; tries++) {
          const ang = Math.atan2(hdz, hdx) + (this.rand() - 0.5) * 2.2;
          const rad = 58 + this.rand() * 44;
          a.x = playerCar.x + Math.cos(ang) * rad;
          a.z = playerCar.z + Math.sin(ang) * rad;
          if (!this.stands || this.stands(a.x, a.z)) break;
          // Nowhere to stand that way: out of sight behind, and again next step.
          if (tries === 7) {
            a.x = playerCar.x - hdx * 400;
            a.z = playerCar.z - hdz * 400;
          }
        }
        a.goalX = a.x + (this.rand() - 0.5) * 16;
        a.goalZ = a.z + (this.rand() - 0.5) * 16;
        a.mode = sp.flier ? 'perch' : 'graze';
        a.y = sp.flier ? PERCH_HEIGHT : 0;
        a.scale = 1;
        a.tumble = 0;
        a.frozeOnce = false;
      }

      // Headlight cone check at night -> retro-reflective eye shine + deer-in-headlights `freeze`!
      a.eyeShine = 0;
      if (night > 0.2 && playerCar.inCar && pDist < 48 && pDist > 2.5) {
        const fwd = pdx * hdx + pdz * hdz;
        const lat = Math.abs(-pdx * hdz + pdz * hdx);
        if (fwd > 2 && fwd < 46 && lat < 4.5 + fwd * 0.16) {
          a.eyeShine = Math.min(1, (1 - fwd / 48) * 1.4) * night;
          if (!a.frozeOnce && a.mode !== 'down' && a.mode !== 'flee' && sp.freezesInHeadlights) {
            a.frozeOnce = true;
            a.mode = 'freeze';
            a.timer = 2.4;
            a.speed = 0;
            a.heading = Math.atan2(-pdx, -pdz); // Look straight into the headlights!
          }
        }
      }

      // Non-lethal car collision -> tumble, stun, rise & bolt!
      if (playerCar.inCar && Math.abs(playerCar.speed) > 3.5 && a.mode !== 'down' && !sp.flier && pDist < 2.2) {
        a.mode = 'down';
        a.timer = 2.4;
        a.speed = 0;
        a.tumble = 1;
        const len = Math.max(0.1, pDist);
        a.awayX = pdx / len;
        a.awayZ = pdz / len;
        onCarHitAnimal?.(a, Math.abs(playerCar.speed));
      } else if (pDist < (playerCar.inCar ? 14 : 10) && a.mode !== 'down' && a.mode !== 'flee' && a.mode !== 'freeze' && a.mode !== 'fly') {
        if (sp.flier) {
          a.mode = 'fly';
          a.timer = 4.0;
        } else {
          a.mode = 'flee';
          a.timer = 4.2;
          const len = Math.max(0.1, pDist);
          a.awayX = pdx / len;
          a.awayZ = pdz / len;
        }
      }

      // Step animal state machine
      a.timer -= safeDt;
      const wasX = a.x, wasZ = a.z;
      if (a.mode === 'down') {
        a.tumble = Math.min(1, a.tumble + safeDt * 6);
        if (a.timer <= 0) {
          a.mode = 'flee';
          a.timer = 4.0;
        }
      } else {
        a.tumble = Math.max(0, a.tumble - safeDt * 5);
        if (a.mode === 'fly') {
          a.speed = 7.5;
          a.y += safeDt * 2.8;
          a.x += Math.sin(a.heading) * a.speed * safeDt;
          a.z += Math.cos(a.heading) * a.speed * safeDt;
          a.scale = Math.max(0.05, a.timer / 4.0);
          if (a.timer <= 0) {
            // No branch over the lake: gone, and back elsewhere.
            if (this.stands && !this.stands(a.x, a.z)) a.x += 400;
            a.mode = 'perch';
            a.y = PERCH_HEIGHT;
            a.scale = 1;
            a.timer = 8.0;
          }
        } else if (a.mode === 'flee') {
          a.speed = sp.fleeSpeed;
          a.heading = Math.atan2(a.awayX, a.awayZ);
          a.x += a.awayX * a.speed * safeDt;
          a.z += a.awayZ * a.speed * safeDt;
          if (a.timer <= 0) {
            a.mode = 'graze';
            a.timer = 5.0;
            a.frozeOnce = false;
          }
        } else if (a.mode === 'freeze') {
          a.speed = 0;
          if (a.timer <= 0) {
            a.mode = 'flee';
            a.timer = 3.5;
            const len = Math.max(0.1, pDist);
            a.awayX = pdx / len;
            a.awayZ = pdz / len;
          }
        } else if (a.mode === 'walk' || a.mode === 'cross') {
          const gx = a.goalX - a.x;
          const gz = a.goalZ - a.z;
          const gd = Math.hypot(gx, gz);
          if (gd < 0.8 || a.timer <= 0) {
            a.mode = sp.rears && isCrepuscular && this.rand() < 0.35 ? 'rear' : 'graze';
            a.timer = 3 + this.rand() * 4;
            a.speed = 0;
          } else {
            a.speed = a.mode === 'cross' ? 2.4 : 1.5;
            a.heading = Math.atan2(gx, gz);
            a.x += (gx / gd) * a.speed * safeDt;
            a.z += (gz / gd) * a.speed * safeDt;
          }
        } else {
          // graze / look / rear / perch
          a.speed = 0;
          if (a.timer <= 0 && !sp.flier) {
            // At dawn & dusk, herds cross roads more frequently!
            if (isCrepuscular && this.graph.edges.length > 0 && this.rand() < 0.32) {
              const e = this.graph.edges[Math.floor(this.rand() * this.graph.edges.length)];
              const pos = this.graph.lanePosition(e, 0.5, -5.5);
              if (Math.hypot(pos.x - a.x, pos.z - a.z) < 42) {
                a.mode = 'cross';
                a.goalX = pos.x;
                a.goalZ = pos.z;
                a.timer = 10;
              }
            }
            if (a.mode !== 'cross') {
              a.mode = 'walk';
              a.goalX = a.x + (this.rand() - 0.5) * 18;
              a.goalZ = a.z + (this.rand() - 0.5) * 18;
              a.timer = 6 + this.rand() * 4;
            }
          }
        }
      }
      // At the water's edge: back off the way it came, along the shore if it is running. (One already where it may not
      // stand is let go, or it would never get off.)
      if (this.stands && !sp.flier && (a.x !== wasX || a.z !== wasZ) && !this.stands(a.x, a.z) && this.stands(wasX, wasZ)) {
        a.x = wasX;
        a.z = wasZ;
        const turn = a.id % 2 ? 0.9 : -0.9, ax = a.awayX * Math.cos(turn) - a.awayZ * Math.sin(turn);
        a.awayZ = a.awayX * Math.sin(turn) + a.awayZ * Math.cos(turn);
        a.awayX = ax;
        if (a.mode !== 'flee') a.timer = 0;
      }
      a.stride = (a.stride + (a.speed * safeDt) / 0.85) % 1;
      a.onRoad = a.mode === 'cross' || a.mode === 'freeze';
    }

    // Sync instanced visuals + retro-reflective nighttime headlight eye-shine!
    let eyeCount = 0;
    if (this.glbReady) {
      const counts = new Map<string, number>();
      for (const a of this.animals) {
        const sp = this.speciesOf(a);
        let pName = this.poseNameFor(a);
        if (!this.glbPoseMeshes.has(pName)) pName = sp.poses?.base ?? sp.id;
        const mesh = this.glbPoseMeshes.get(pName);
        if (!mesh) continue;
        const idx = counts.get(pName) ?? 0;
        counts.set(pName, idx + 1);

        const groundY = surfaceY(a.x, a.z);
        const hop = a.speed > 0.2 ? Math.abs(Math.sin(a.stride * Math.PI * 2)) * (sp.hopHeight ?? 0.04) : 0;
        this.dummy.position.set(a.x, groundY + a.y + hop + a.tumble * 0.25, a.z);
        this.dummy.rotation.set(0, a.heading, a.tumble * Math.PI * 0.5);
        this.dummy.scale.setScalar(sp.modelScale * a.scale);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(idx, this.dummy.matrix);
        this.col.setHex(sp.coat);
        mesh.setColorAt(idx, this.col);
      }
      for (const [name, mesh] of this.glbPoseMeshes) {
        const c = counts.get(name) ?? 0;
        mesh.count = c;
        mesh.visible = c > 0;
        if (c > 0) {
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
    } else {
      for (let i = 0; i < this.animals.length; i++) {
        const a = this.animals[i];
        const sp = this.speciesOf(a);
        const groundY = surfaceY(a.x, a.z);
        this.dummy.position.set(a.x, groundY + a.y + a.tumble * 0.24, a.z);
        this.dummy.rotation.set(a.mode === 'graze' ? 0.24 : 0, a.heading, a.tumble * Math.PI * 0.5);
        this.dummy.scale.setScalar(sp.fallbackScale * a.scale);
        this.dummy.updateMatrix();
        this.fallbackMesh.setMatrixAt(i, this.dummy.matrix);
        this.col.setHex(sp.coat);
        this.fallbackMesh.setColorAt(i, this.col);
      }
      this.fallbackMesh.count = this.animals.length;
      this.fallbackMesh.visible = this.animals.length > 0;
      if (this.animals.length > 0) {
        this.fallbackMesh.instanceMatrix.needsUpdate = true;
        if (this.fallbackMesh.instanceColor) this.fallbackMesh.instanceColor.needsUpdate = true;
      }
    }

    for (const a of this.animals) {
      if (a.eyeShine > 0.05 && a.tumble < 0.3 && a.mode !== 'graze' && eyeCount + 2 <= this.eyeShineMesh.instanceMatrix.count) {
        const [fwd, up, apart] = this.speciesOf(a).eyes;
        const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
        const baseY = surfaceY(a.x, a.z) + a.y + up;
        for (const side of [-1, 1]) {
          this.dummy.position.set(
            a.x + fx * fwd - fz * apart * side,
            baseY,
            a.z + fz * fwd + fx * apart * side,
          );
          this.dummy.rotation.set(0, 0, 0);
          this.dummy.scale.setScalar(0.8 + a.eyeShine * 0.7);
          this.dummy.updateMatrix();
          this.eyeShineMesh.setMatrixAt(eyeCount++, this.dummy.matrix);
        }
      }
    }
    this.eyeShineMesh.count = eyeCount;
    this.eyeShineMesh.visible = eyeCount > 0;
    if (eyeCount > 0) this.eyeShineMesh.instanceMatrix.needsUpdate = true;
  }
}
