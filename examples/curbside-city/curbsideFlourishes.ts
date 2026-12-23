/**
 * Curbside inexpensive visual flourishes (0–1 draw call each) + bonus park `hyperTrees` grove:
 *
 *  1. Exhaust puffs & shift backfire pops (0 new draws — reuses `curbsideFx.puff`)
 *  2. Wind-blown street litter & leaves (1 instanced draw, camera-local box + car wake kick)
 *  3. Ejected brass shell casings (1 instanced draw, ring-buffered spinning gravity/bounce)
 *  4. Brake-light & turn-signal ground pools (0 new draws — reuses `FlatGlows`)
 *  5. Footstep splashes & dust kicks (0 new draws — reuses `curbsideFx.puff`)
 *  6. Dusk / rain-reactive manhole steam vents (`SteamVentRenderer`, 0–1 draw)
 *  7. Drifting golden-hour sun motes & night lamp bugs (1 instanced draw)
 *  8. Screen-space rain lens droplets overlay (DOM/CSS, 0 GPU draws, respects `reduceMotion`)
 *  9. Soft grounded contact shadow discs under pedestrians (1 instanced draw)
 * 10. Subtle awning cloth sway (`applyAwningSway` in `curbsideWorld.ts`, 0 new draws)
 * 11. Bonus: park / plaza `hyperTrees` grove (4-tier LOD + 12×12 impostors, desktop/medium+)
 */
import * as THREE from 'three/webgpu';
import {
  buildHyperForest,
  buildHyperTextureLibrary,
  buildWind,
  HYPER_SPECIES,
  type HyperForest,
  type HyperTextureLibrary,
  type HyperTreeSpot,
  type Season,
  type WindField,
} from '../../src/webgpu/index';
import { planSteamVents, SteamVentRenderer } from '../../src/kits/urban/index';
import type { QualityTier } from '../../src/core/quality';
import type { FlatGlows } from './curbsidePhase6';
import type { CurbsideFxSink } from './curbsideFx';

export interface ShellCasingState {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  vrx: number; vry: number;
  age: number;
  life: number;
  scale: number;
  bounced: boolean;
}

export interface LitterPieceState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  phase: number;
  scale: number;
  kind: number; // 0 leaf, 1 paper, 2 wrapper
}

export interface BrakePoolParams {
  backX: number;
  backZ: number;
  width: number;
  length: number;
  r: number; g: number; b: number;
}

/** Pure helper: compute world-space red brake-light ground pool behind a braking car. */
export function brakePoolParams(
  x: number,
  z: number,
  yaw: number,
  brakeIntensity: number,
  wetness: number,
  night: number,
  rearOffset = 2.45,
): BrakePoolParams | null {
  if (brakeIntensity < 0.12) return null;
  const dist = rearOffset + 0.9;
  const backX = x - Math.sin(yaw) * dist;
  const backZ = z - Math.cos(yaw) * dist;
  const gain = brakeIntensity * (0.28 + night * 0.65 + wetness * 0.52);
  return {
    backX,
    backZ,
    width: 2.3 + wetness * 0.5,
    length: 2.8 + wetness * 1.4 + night * 0.8,
    r: 1.05 * gain,
    g: 0.08 * gain,
    b: 0.06 * gain,
  };
}

/** Pure helper: advance shell casings with gravity, ground bounce, spin, and fade. */
export function stepShellCasings(list: ShellCasingState[], dt: number, groundAt: (x: number, z: number) => number): number {
  let live = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c.active) continue;
    c.age += dt;
    if (c.age >= c.life) {
      c.active = false;
      continue;
    }
    c.vy -= 14.5 * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.z += c.vz * dt;
    const gy = groundAt(c.x, c.z) + 0.025;
    if (c.y < gy) {
      c.y = gy;
      if (!c.bounced && Math.abs(c.vy) > 0.6) {
        c.vy = -c.vy * 0.36;
        c.vx *= 0.52;
        c.vz *= 0.52;
        c.vrx *= 0.4;
        c.vry *= 0.4;
        c.bounced = true;
      } else {
        c.vy = 0;
        c.vx *= 0.82;
        c.vz *= 0.82;
        c.vrx *= 0.8;
        c.vry *= 0.8;
      }
    }
    c.rx += c.vrx * dt;
    c.ry += c.vry * dt;
    live++;
  }
  return live;
}

/** Pure helper: step wind-blown litter & leaves wrapping inside a camera-local box + car wake kick. */
export function stepLitterParticles(
  list: LitterPieceState[],
  dt: number,
  time: number,
  focusX: number,
  focusZ: number,
  windX: number,
  windZ: number,
  carX: number,
  carZ: number,
  carSpeed: number,
  halfSpan = 24,
): void {
  const span = halfSpan * 2;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const swirl = Math.sin(time * 2.1 + p.phase) * 0.9;
    p.vx += ((windX * 1.45 + swirl) - p.vx) * Math.min(1, dt * 1.6);
    p.vz += ((windZ * 1.45 + Math.cos(time * 1.7 + p.phase) * 0.9) - p.vz) * Math.min(1, dt * 1.6);
    // Passing car aerodynamic wake tosses leaves & papers upward and outward!
    if (Math.abs(carSpeed) > 3.5) {
      const dx = p.x - carX;
      const dz = p.z - carZ;
      const d2 = dx * dx + dz * dz;
      if (d2 < 36 && d2 > 0.05) {
        const inv = 1 / Math.sqrt(d2);
        const kick = (1 - Math.sqrt(d2) / 6) * Math.min(16, Math.abs(carSpeed)) * 0.55 * dt;
        p.vx += dx * inv * kick;
        p.vz += dz * inv * kick;
        p.vy += kick * 0.95;
      }
    }
    // Gentle fluttering lift and settling
    p.vy += (-1.35 + Math.sin(time * 4.4 + p.phase) * 1.15) * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.y < 0.06) {
      p.y = 0.06;
      p.vy = Math.max(0.15, Math.abs(windX) + Math.abs(windZ)) * (0.25 + (i % 3) * 0.12);
    } else if (p.y > 5.8) {
      p.vy -= 2.2 * dt;
    }
    // Wrap seamlessly around focus
    while (p.x - focusX > halfSpan) p.x -= span;
    while (p.x - focusX < -halfSpan) p.x += span;
    while (p.z - focusZ > halfSpan) p.z -= span;
    while (p.z - focusZ < -halfSpan) p.z += span;
    p.rx += (2.4 + (i % 5) * 0.4) * dt;
    p.ry += (1.8 + (i % 4) * 0.5) * dt;
    p.rz += Math.sin(time * 3 + p.phase) * 1.4 * dt;
  }
}

export interface CurbsideFlourishesOptions {
  scene: THREE.Scene;
  renderer: THREE.WebGPURenderer;
  tier: QualityTier;
  mapId: string;
  citySeed: number;
  /** Optional clear park / plaza anchor positions for bonus `hyperTrees` groves. */
  parkCenters?: { x: number; z: number }[];
  groundAt: (x: number, z: number) => number;
}

export interface PedShadowInput {
  x: number;
  y: number;
  z: number;
  scale?: number;
}

export class CurbsideFlourishes {
  readonly group = new THREE.Group();
  private readonly tier: QualityTier;
  private readonly groundAt: (x: number, z: number) => number;

  // 2. Wind-blown street litter & leaves (1 instanced draw)
  private readonly litter: LitterPieceState[] = [];
  private readonly litterMesh: THREE.InstancedMesh;
  private readonly litterHalfSpan: number;

  // 3. Ejected brass shell casings (1 instanced draw, ring-buffered)
  private readonly casings: ShellCasingState[] = [];
  private readonly casingMesh: THREE.InstancedMesh;
  private casingCursor = 0;

  // 6. Rain / dusk manhole steam vents (0–1 draw)
  private readonly steamVents: SteamVentRenderer | null = null;

  // 7. Drifting sun motes / night lamp bugs (1 instanced draw)
  private readonly motesMesh: THREE.InstancedMesh;
  private readonly motes: { x: number; y: number; z: number; phase: number; speed: number }[] = [];

  // 8. Rain lens droplet DOM overlay (0 GPU draws)
  private readonly lensEl: HTMLDivElement;
  private readonly droplets: HTMLDivElement[] = [];

  // 9. Pedestrian & player soft contact shadow discs (1 instanced draw)
  private readonly pedShadowMesh: THREE.InstancedMesh;
  private readonly pedShadowTex: THREE.DataTexture;

  // 11. Bonus park `hyperTrees` grove (optional, medium+ / non-lowkey)
  private readonly hyperTexLib: HyperTextureLibrary | null = null;
  private readonly hyperWind: WindField | null = null;
  private readonly hyperForest: HyperForest | null = null;

  // 1 & 5. Rate accumulators for exhaust & footstep puffs
  private exhaustAcc = 0;
  private stepAcc = 0;
  private wasHardGas = false;

  // Reusable scratch objects (zero per-frame GC)
  private readonly dummy = new THREE.Object3D();
  private readonly tmpCol = new THREE.Color();
  private readonly noBoat = new THREE.Vector4(0, 0, 0, 0);
  private readonly disposables: { dispose(): void }[] = [];

  constructor(opts: CurbsideFlourishesOptions) {
    this.tier = opts.tier;
    this.groundAt = opts.groundAt;
    this.group.name = 'curbside-flourishes';
    const isPhone = opts.tier === 'phone';
    const isLow = opts.tier === 'low';

    // ---- 2. Wind-blown street litter & leaves (1 instanced draw)
    const litterCount = isPhone ? 36 : isLow ? 56 : 96;
    this.litterHalfSpan = isPhone ? 18 : 26;
    const litterGeo = new THREE.PlaneGeometry(0.24, 0.16);
    const litterMat = new THREE.MeshStandardNodeMaterial({ vertexColors: false, roughness: 0.82, side: THREE.DoubleSide });
    this.litterMesh = new THREE.InstancedMesh(litterGeo, litterMat, litterCount);
    this.litterMesh.frustumCulled = false;
    this.litterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.litterMesh.name = 'flourish:litter';
    const palette = [0xc27a34, 0xa8582a, 0xd8c8a0, 0x8e7240, 0xe8e4dc, 0xb88628];
    for (let i = 0; i < litterCount; i++) {
      this.litter.push({
        x: ((i * 37.3) % (this.litterHalfSpan * 2)) - this.litterHalfSpan,
        y: 0.1 + ((i * 1.7) % 3.2),
        z: ((i * 53.7) % (this.litterHalfSpan * 2)) - this.litterHalfSpan,
        vx: 0, vy: 0, vz: 0,
        rx: i * 0.7, ry: i * 1.1, rz: i * 0.3,
        phase: i * 1.618,
        scale: 0.7 + (i % 5) * 0.16,
        kind: i % 3,
      });
      this.litterMesh.setColorAt(i, this.tmpCol.setHex(palette[i % palette.length]));
    }
    if (this.litterMesh.instanceColor) this.litterMesh.instanceColor.needsUpdate = true;
    this.group.add(this.litterMesh);
    this.disposables.push(litterGeo, litterMat);

    // ---- 3. Ejected brass shell casings (1 instanced draw)
    const casingCap = isPhone ? 24 : 64;
    const casingGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.055, 6);
    const casingMat = new THREE.MeshStandardNodeMaterial({ color: 0xf2c652, metalness: 0.92, roughness: 0.24 });
    this.casingMesh = new THREE.InstancedMesh(casingGeo, casingMat, casingCap);
    this.casingMesh.frustumCulled = false;
    this.casingMesh.count = 0;
    this.casingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.casingMesh.name = 'flourish:casings';
    for (let i = 0; i < casingCap; i++) {
      this.casings.push({
        active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, age: 0, life: 4, scale: 1, bounced: false,
      });
    }
    this.group.add(this.casingMesh);
    this.disposables.push(casingGeo, casingMat);

    // ---- 6. Dusk / rain-reactive manhole steam vents (downtown grates)
    if (opts.mapId === 'city' || opts.mapId === 'lowkey') {
      const vents = planSteamVents(opts.citySeed || 1337).slice(0, isPhone ? 10 : 22);
      if (vents.length > 0) {
        this.steamVents = new SteamVentRenderer(vents, isPhone ? 64 : 140);
        this.steamVents.mesh.name = 'flourish:steam-vents';
        this.group.add(this.steamVents.mesh);
      }
    }

    // ---- 7. Drifting sun motes / night lamp bugs (1 instanced draw)
    const moteCount = isPhone ? 28 : 68;
    const moteGeo = new THREE.PlaneGeometry(0.075, 0.075);
    const moteMat = new THREE.MeshBasicNodeMaterial({
      color: 0xffdf9e,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.motesMesh = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
    this.motesMesh.frustumCulled = false;
    this.motesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.motesMesh.name = 'flourish:motes';
    for (let i = 0; i < moteCount; i++) {
      this.motes.push({
        x: ((i * 23.1) % 34) - 17,
        y: 0.8 + ((i * 0.9) % 5.5),
        z: ((i * 41.3) % 34) - 17,
        phase: i * 2.39996,
        speed: 0.5 + (i % 5) * 0.22,
      });
    }
    this.group.add(this.motesMesh);
    this.disposables.push(moteGeo, moteMat);

    // ---- 8. Screen-space rain lens droplets overlay (DOM/CSS, 0 GPU draws)
    this.lensEl = document.createElement('div');
    this.lensEl.className = 'curbside-rain-lens';
    this.lensEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:12;overflow:hidden;opacity:0;transition:opacity 0.35s ease;';
    const dropCount = isPhone ? 10 : 18;
    for (let i = 0; i < dropCount; i++) {
      const d = document.createElement('div');
      const px = (i * 37.3 + 7) % 96;
      const py = (i * 23.7 + 5) % 88;
      const sz = 6 + (i % 4) * 4;
      d.style.cssText =
        `position:absolute;left:${px}%;top:${py}%;width:${sz}px;height:${Math.round(sz * 1.45)}px;` +
        'border-radius:50% 50% 45% 45%;background:radial-gradient(circle at 35% 30%,rgba(255,255,255,0.48),rgba(200,225,255,0.14) 65%,rgba(140,180,220,0.02));' +
        'box-shadow:inset 0 -1px 2px rgba(0,20,40,0.22),0 1px 2px rgba(255,255,255,0.15);opacity:0.75;';
      this.lensEl.appendChild(d);
      this.droplets.push(d);
    }
    if (typeof document !== 'undefined') document.body.appendChild(this.lensEl);

    // ---- 9. Soft grounded contact shadow discs under pedestrians & player (1 instanced draw)
    const S = 64;
    const texData = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (x / (S - 1)) * 2 - 1;
        const dy = (y / (S - 1)) * 2 - 1;
        const d = Math.min(1, Math.hypot(dx, dy));
        const a = Math.pow(1 - d, 1.8) * 140;
        const o = (y * S + x) * 4;
        texData[o] = 10;
        texData[o + 1] = 14;
        texData[o + 2] = 22;
        texData[o + 3] = Math.round(a);
      }
    }
    this.pedShadowTex = new THREE.DataTexture(texData, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.pedShadowTex.needsUpdate = true;
    const psGeo = new THREE.PlaneGeometry(1.15, 1.15);
    psGeo.rotateX(-Math.PI / 2);
    const psMat = new THREE.MeshBasicNodeMaterial({
      map: this.pedShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
    });
    const maxPedShadows = isPhone ? 48 : 112;
    this.pedShadowMesh = new THREE.InstancedMesh(psGeo, psMat, maxPedShadows);
    this.pedShadowMesh.frustumCulled = false;
    this.pedShadowMesh.count = 0;
    this.pedShadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pedShadowMesh.name = 'flourish:ped-shadows';
    this.group.add(this.pedShadowMesh);
    this.disposables.push(psGeo, psMat, this.pedShadowTex);

    // ---- 11. Bonus: Park / plaza `hyperTrees` grove (4-tier LOD + 12×12 impostors, non-phone)
    if (!isPhone && opts.parkCenters && opts.parkCenters.length > 0 && opts.mapId !== 'lowkey') {
      const spots: HyperTreeSpot[] = [];
      const ferns: { x: number; y: number; z: number; scale: number; rotY: number }[] = [];
      for (let pi = 0; pi < opts.parkCenters.length; pi++) {
        const pc = opts.parkCenters[pi];
        const count = isLow ? 3 : 6;
        for (let t = 0; t < count; t++) {
          const ang = (t / count) * Math.PI * 2 + pi * 0.7;
          const rad = 7 + (t % 3) * 5.2;
          const tx = pc.x + Math.cos(ang) * rad;
          const tz = pc.z + Math.sin(ang) * rad;
          const sc = 0.72 + ((t + pi) % 4) * 0.1;
          spots.push({
            x: tx,
            y: opts.groundAt(tx, tz),
            z: tz,
            rotY: (t * 1.9 + pi) % (Math.PI * 2),
            scaleXZ: sc,
            scaleY: sc * (0.9 + (t % 3) * 0.08),
            species: HYPER_SPECIES[(pi + t) % 4],
            seed: ((pi * 17 + t * 31) % 100) / 100,
          });
          if (!isLow) {
            for (let f = 0; f < 3; f++) {
              const fa = ang + (f - 1) * 0.9;
              const fx = tx + Math.cos(fa) * 1.8;
              const fz = tz + Math.sin(fa) * 1.8;
              ferns.push({ x: fx, y: opts.groundAt(fx, fz), z: fz, scale: 0.8 + (f % 2) * 0.25, rotY: fa });
            }
          }
        }
      }
      if (spots.length > 0) {
        this.hyperTexLib = buildHyperTextureLibrary(256, 256);
        this.hyperWind = buildWind();
        this.hyperForest = buildHyperForest(spots, ferns, opts.renderer, this.hyperWind, this.hyperTexLib);
        this.group.add(this.hyperForest.group);
      }
    }

    opts.scene.add(this.group);
  }

  /** Eject a spinning brass shell casing from a weapon muzzle/breech. */
  ejectCasing(x: number, y: number, z: number, aimX: number, aimZ: number, weaponId: string): void {
    const c = this.casings[this.casingCursor];
    this.casingCursor = (this.casingCursor + 1) % this.casings.length;
    // Eject to the shooter's right + slightly up & back
    const rx = -aimZ;
    const rz = aimX;
    const jitter = Math.random();
    c.active = true;
    c.x = x;
    c.y = y;
    c.z = z;
    c.vx = rx * (2.2 + jitter * 1.6) - aimX * 0.45;
    c.vy = 2.6 + Math.random() * 1.4;
    c.vz = rz * (2.2 + jitter * 1.6) - aimZ * 0.45;
    c.rx = Math.random() * 6.28;
    c.ry = Math.random() * 6.28;
    c.rz = 0;
    c.vrx = 18 + Math.random() * 14;
    c.vry = 10 + Math.random() * 12;
    c.age = 0;
    c.life = 4.2;
    c.scale = weaponId === 'shotgun' ? 1.55 : weaponId === 'smg' ? 0.85 : 1.0;
    c.bounced = false;
  }

  /** Emit tailpipe exhaust puffs + sports-car lift-off pop using existing `curbsideFx` (0 new draws). */
  emitCarExhaust(
    fx: CurbsideFxSink,
    dt: number,
    carX: number,
    carY: number,
    carZ: number,
    carYaw: number,
    speed: number,
    throttle: number,
    night: number,
    rain: number,
    isSports: boolean,
  ): void {
    const hardGas = throttle > 0.72 && Math.abs(speed) > 4;
    if (this.wasHardGas && throttle < 0.15 && isSports && Math.abs(speed) > 8) {
      // Crisp lift-off pop behind exhaust!
      const px = carX - Math.sin(carYaw) * 2.4;
      const pz = carZ - Math.cos(carYaw) * 2.4;
      fx.sparks(px, carY + 0.36, pz, 0.55, -Math.sin(carYaw), -Math.cos(carYaw));
    }
    this.wasHardGas = hardGas;

    const rate = 2.2 + Math.abs(throttle) * 8.5 + (night + rain) * 2.8;
    this.exhaustAcc += dt * rate;
    if (this.exhaustAcc < 1) return;
    this.exhaustAcc -= Math.floor(this.exhaustAcc);

    const side = 0.55;
    const back = 2.38;
    const ex = carX - Math.sin(carYaw) * back + Math.cos(carYaw) * side;
    const ez = carZ - Math.cos(carYaw) * back - Math.sin(carYaw) * side;
    const darkness = hardGas ? 0.55 : 0.18 + (1 - night) * 0.14;
    const size = 0.32 + Math.abs(throttle) * 0.28 + night * 0.12;
    fx.puff(ex, carY + 0.32, ez, size, darkness, 0.65 + night * 0.35);
  }

  /** Emit running footstep dust/splash puffs using existing `curbsideFx` (0 new draws). */
  emitFootstepFx(
    fx: CurbsideFxSink,
    dt: number,
    x: number,
    y: number,
    z: number,
    speed: number,
    rain: number,
    wetness: number,
  ): void {
    if (speed < 3.4) {
      this.stepAcc = 0;
      return;
    }
    const strideRate = Math.min(4.8, speed * 0.58);
    this.stepAcc += dt * strideRate;
    if (this.stepAcc < 1) return;
    this.stepAcc -= 1;
    const wet = Math.max(rain, wetness);
    const size = wet > 0.25 ? 0.42 : 0.26;
    const darkness = wet > 0.25 ? 0.08 : 0.42;
    fx.puff(x + (Math.random() - 0.5) * 0.28, y + 0.08, z + (Math.random() - 0.5) * 0.28, size, darkness, 0.38);
  }

  /** Add red brake-light ground pools to existing `FlatGlows` batch (0 new draws). */
  addBrakeGlows(
    g: FlatGlows,
    discShape: number,
    vehicles: { x: number; z: number; yaw: number; brake: number }[],
    wetness: number,
    night: number,
  ): void {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const p = brakePoolParams(v.x, v.z, v.yaw, v.brake, wetness, night);
      if (!p) continue;
      g.addFlat(p.backX, 0.05, p.backZ, v.yaw, p.width, p.length, p.r, p.g, p.b, discShape);
    }
  }

  /** Update all active instanced flourishes once per frame. */
  update(opts: {
    dt: number;
    time: number;
    camera: THREE.Camera;
    focusX: number;
    focusZ: number;
    carX: number;
    carZ: number;
    carSpeed: number;
    windX: number;
    windZ: number;
    night: number;
    rain: number;
    snow: number;
    firstPerson: boolean;
    reduceMotion: boolean;
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    season?: Season;
    pedShadows: readonly PedShadowInput[];
  }): void {
    const dt = Math.min(0.05, Math.max(0.001, opts.dt));
    const d = this.dummy;

    // 2. Litter & leaves
    stepLitterParticles(
      this.litter, dt, opts.time, opts.focusX, opts.focusZ,
      opts.windX, opts.windZ, opts.carX, opts.carZ, opts.carSpeed, this.litterHalfSpan,
    );
    for (let i = 0; i < this.litter.length; i++) {
      const p = this.litter[i];
      d.position.set(p.x, this.groundAt(p.x, p.z) + p.y, p.z);
      d.rotation.set(p.rx, p.ry, p.rz);
      d.scale.setScalar(p.scale);
      d.updateMatrix();
      this.litterMesh.setMatrixAt(i, d.matrix);
    }
    this.litterMesh.instanceMatrix.needsUpdate = true;

    // 3. Ejected brass shell casings
    stepShellCasings(this.casings, dt, this.groundAt);
    let cOut = 0;
    for (let i = 0; i < this.casings.length; i++) {
      const c = this.casings[i];
      if (!c.active) continue;
      const fade = c.age > c.life - 0.6 ? Math.max(0, (c.life - c.age) / 0.6) : 1;
      d.position.set(c.x, c.y, c.z);
      d.rotation.set(c.rx, c.ry, c.rz);
      d.scale.setScalar(c.scale * fade);
      d.updateMatrix();
      this.casingMesh.setMatrixAt(cOut++, d.matrix);
    }
    this.casingMesh.count = cOut;
    this.casingMesh.visible = cOut > 0;
    if (cOut > 0) this.casingMesh.instanceMatrix.needsUpdate = true;

    // 6. Rain / dusk manhole steam vents (complements night-only phase6 vents)
    if (this.steamVents) {
      const steamFactor = Math.max(opts.night * 0.75, opts.rain * 0.9);
      this.steamVents.update(dt, opts.focusX, opts.focusZ, steamFactor, {
        windX: opts.windX * 0.5,
        windZ: opts.windZ * 0.5,
        particleScale: this.tier === 'phone' ? 0.6 : 1.0,
        range: this.tier === 'phone' ? 95 : 155,
      });
    }

    // 7. Sun motes (golden hour) / lamp bugs (night)
    const moteMat = this.motesMesh.material as THREE.MeshBasicNodeMaterial;
    const golden = Math.max(0, 1 - Math.abs(opts.sunDir.y - 0.22) * 3.5);
    const moteVis = Math.max(golden * 0.55, opts.night * 0.72) * (1 - opts.rain * 0.8);
    moteMat.opacity = moteVis;
    this.motesMesh.visible = moteVis > 0.04;
    if (this.motesMesh.visible) {
      moteMat.color.setHex(opts.night > 0.45 ? 0xffe49c : 0xfff0c8);
      for (let i = 0; i < this.motes.length; i++) {
        const m = this.motes[i];
        const t = opts.time * m.speed + m.phase;
        const mx = opts.focusX + m.x + Math.sin(t * 0.7) * 1.4;
        const mz = opts.focusZ + m.z + Math.cos(t * 0.55) * 1.4;
        const my = this.groundAt(mx, mz) + m.y + Math.sin(t * 1.3) * 0.45;
        d.position.set(mx, my, mz);
        d.quaternion.copy(opts.camera.quaternion);
        d.scale.setScalar(0.75 + Math.sin(t * 2.5) * 0.35);
        d.updateMatrix();
        this.motesMesh.setMatrixAt(i, d.matrix);
      }
      this.motesMesh.instanceMatrix.needsUpdate = true;
    }

    // 8. Rain lens droplet overlay (0 GPU draws, honors Reduce Shake & Flashes)
    const lensAlpha = opts.reduceMotion ? 0 : opts.rain * (opts.firstPerson ? 0.92 : 0.42);
    this.lensEl.style.opacity = lensAlpha > 0.04 ? lensAlpha.toFixed(2) : '0';
    if (lensAlpha > 0.04) {
      for (let i = 0; i < this.droplets.length; i++) {
        const drift = (opts.time * (8 + (i % 4) * 5) + i * 19) % 98;
        this.droplets[i].style.top = `${drift}%`;
      }
    }

    // 9. Soft grounded contact shadow discs under pedestrians & player
    const psMax = this.pedShadowMesh.instanceMatrix.count;
    let psi = 0;
    for (let i = 0; i < opts.pedShadows.length && psi < psMax; i++) {
      const p = opts.pedShadows[i];
      const sc = p.scale ?? 1;
      d.position.set(p.x, p.y + 0.035, p.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(sc, 1, sc);
      d.updateMatrix();
      this.pedShadowMesh.setMatrixAt(psi++, d.matrix);
    }
    this.pedShadowMesh.count = psi;
    this.pedShadowMesh.visible = psi > 0;
    if (psi > 0) this.pedShadowMesh.instanceMatrix.needsUpdate = true;

    // 11. Bonus park `hyperTrees` grove (4-tier LOD + impostors)
    if (this.hyperForest && this.hyperWind) {
      this.hyperWind.update(dt, opts.time, Math.max(0.4, Math.hypot(opts.windX, opts.windZ) * 0.35), opts.camera, this.noBoat);
      this.hyperForest.update(opts.camera, {
        season: opts.season ?? (opts.snow > 0.15 ? 'Winter' : 'Autumn'),
        sunDir: opts.sunDir,
        sunColor: opts.sunColor,
        windAnim: true,
        lodBias: 0.9,
        forceLod: -1,
        smoothLod: true,
        impostors: true,
        culling: true,
        debugMode: 'off',
        snow: opts.snow,
        wetness: opts.rain,
        sssStrength: 1.0,
      });
    }
  }

  dispose(): void {
    this.lensEl.remove();
    this.steamVents?.dispose();
    this.hyperForest?.dispose();
    this.hyperWind?.dispose();
    this.hyperTexLib?.dispose();
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }
}
