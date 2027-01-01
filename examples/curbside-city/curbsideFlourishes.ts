/**
 * Curbside inexpensive visual flourishes (0–1 draw call each):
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
 */
import * as THREE from 'three/webgpu';
import { float, materialOpacity, positionView, smoothstep, uv } from 'three/tsl';
import { planSteamVents, SteamVentRenderer } from '../../src/kits/urban/index';
import type { QualityTier } from '../../src/core/quality';
import type { FlatGlows } from './curbsidePhase6';
import type { CurbsideFxSink } from './curbsideFx';
import { Y_STREET_SHADOW } from './island/islandPaving';
import { placeFor } from './places/index';

/** A leaf, from its stalk to its tip, cupped along the middle. */
function leafShape(): THREE.BufferGeometry {
  const half = [[-0.09, 0], [-0.055, 0.034], [0, 0.055], [0.055, 0.036], [0.125, 0]];
  const rim = [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [x, -y])];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, ...rim.flatMap(([x, y]) => [x, y, Math.abs(y) * 0.38])], 3));
  g.setIndex(rim.flatMap((_, i) => [0, ((i + 1) % rim.length) + 1, i + 1]));
  g.computeVertexNormals();
  return g;
}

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
  floorY: number;
  r: number; g: number; b: number;
}

/**
 * Pure helper: compute shorter, wider twin-lamp rear-aligned red brake-light wash behind a braking vehicle.
 * Avoids a single long straight-edged slab on wet asphalt, sand, or shallow water.
 */
export function brakePoolParams(
  x: number,
  z: number,
  yaw: number,
  brakeIntensity: number,
  wetness: number,
  night: number,
  rearOffset = 2.45,
  halfWidth = 0.95,
  floorY = 0,
  out: BrakePoolParams = { backX: 0, backZ: 0, width: 0, length: 0, floorY: 0, r: 0, g: 0, b: 0 },
): BrakePoolParams | null {
  if (brakeIntensity < 0.12) return null;
  const width = Math.max(1.85, halfWidth * 2.75);
  const length = 2.0 + wetness * 0.8 + night * 0.55;
  // GLOW.tailWash runs from uv.y = 0 (starts right behind bumper) toward uv.y = 1 (widens & fades quickly astern).
  const dist = rearOffset + length * 0.5 - 0.15;
  const gain = brakeIntensity * (0.04 + night * 0.08 + wetness * 0.14);
  out.backX = x - Math.sin(yaw) * dist;
  out.backZ = z - Math.cos(yaw) * dist;
  out.width = width;
  out.length = length;
  out.floorY = floorY;
  out.r = 1.05 * gain;
  out.g = 0.08 * gain;
  out.b = 0.06 * gain;
  return out;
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

/** How high a piece lies above the ground, so it neither sinks into the road nor flickers against it, m. */
export const LITTER_LIES = 0.05;
/** How fast each kind sinks through still air (leaf, paper, wrapper), m/s. */
const SINK = [1.0, 0.75, 1.35];
const turnTo = (angle: number, to: number, period: number, k: number): number =>
  angle + (to - angle - Math.round((to - angle) / period) * period) * k;

/**
 * Gusts that travel with the wind, 0..1 at a place and time: nothing for seconds, then a push that comes down the
 * street. A light breeze only stirs things, a storm keeps them going.
 */
export function gustAt(x: number, z: number, time: number, windX: number, windZ: number): number {
  const wind = Math.hypot(windX, windZ);
  if (wind < 0.05) return 0;
  const along = (x * windX + z * windZ) / wind, across = (x * windZ - z * windX) / wind, on = time * (2 + wind);
  const wave = 0.5 + 0.3 * Math.sin((along - on) * 0.13 + across * 0.05) + 0.2 * Math.sin((along - on * 0.8) * 0.31 - across * 0.11);
  const k = Math.min(1, Math.max(0, (wave - 0.62) / 0.33));
  return k * k * (3 - 2 * k) * Math.min(1, 0.45 + wind * 0.11);
}

/**
 * Pure helper: step litter and leaves inside a box that follows the player.
 *
 * A piece lies flat until a gust or a passing car lifts it. Then it glides down once, rocking from side to side and
 * slowing at the end of each swing, and lies still again: in the air it never climbs by itself. `wet` 0..1 (rain or
 * snow) sticks it to the ground. A leaf that comes back in at the far side of the box may do so in the air.
 */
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
  wet = 0,
): void {
  const span = halfSpan * 2, dry = 1 - 0.9 * Math.min(1, Math.max(0, wet));
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const gust = gustAt(p.x, p.z, time, windX, windZ) * dry;
    let lies = p.y <= LITTER_LIES;
    if (lies) {
      // Some let go in a breeze, others only in a storm. A gust takes a piece as it arrives, once: a piece that comes
      // down before it is over scrapes along instead of hopping.
      const light = (i * 0.618) % 1, holds = 0.3 + light * 0.6;
      if (gust > holds && gustAt(p.x, p.z, time - dt, windX, windZ) * dry <= holds) {
        p.vy = 1.4 + gust * (1.2 + light * 1.6) + Math.min(2.2, Math.hypot(windX, windZ) * 0.28);
        lies = false;
      } else {
        // Nearly enough and it scrapes along the ground.
        const scrape = gust > 0.22 ? gust * 0.8 : 0, k = Math.min(1, dt * 5);
        p.vx += (windX * scrape - p.vx) * k;
        p.vz += (windZ * scrape - p.vz) * k;
        p.vy = 0;
      }
    }
    // The air behind a passing car throws them up and outward.
    if (Math.abs(carSpeed) > 3.5) {
      const dx = p.x - carX;
      const dz = p.z - carZ;
      const d2 = dx * dx + dz * dz;
      if (d2 < 36 && d2 > 0.05) {
        const inv = 1 / Math.sqrt(d2);
        const kick = (1 - Math.sqrt(d2) / 6) * Math.min(16, Math.abs(carSpeed)) * 0.55 * dt * dry;
        p.vx += dx * inv * kick;
        p.vz += dz * inv * kick;
        p.vy += kick * 1.6;
        if (p.vy > 0) lies = false;
      }
    }
    if (!lies) {
      const swing = time * (2.1 + (i % 4) * 0.25) + p.phase, side = Math.cos(swing) * 0.75;
      const k = Math.min(1, dt * 1.6), push = 0.55 + gust * 0.9;
      p.vx += (windX * push + Math.cos(p.phase) * side - p.vx) * k;
      p.vz += (windZ * push + Math.sin(p.phase) * side - p.vz) * k;
      // It drops fastest in the middle of a swing and hangs at the ends.
      const sink = (SINK[p.kind] ?? 1) * (0.55 + 0.45 * Math.cos(swing) ** 2);
      p.vy += (-sink - p.vy) * Math.min(1, dt * 2.6);
      p.y += p.vy * dt;
      const ease = Math.min(1, dt * 5);
      p.rx = turnTo(p.rx, -Math.PI / 2 + Math.sin(swing) * 0.6, Math.PI * 2, ease);
      p.ry = turnTo(p.ry, Math.sin(swing * 0.7 + 1) * 0.45, Math.PI * 2, ease);
      p.rz += (0.5 + (i % 4) * 0.3) * (i % 2 ? 1 : -1) * dt;
      if (p.y <= LITTER_LIES) {
        p.y = LITTER_LIES;
        p.vy = 0;
      }
    }
    if (p.y <= LITTER_LIES) {
      const flat = Math.min(1, dt * 14);
      p.rx = turnTo(p.rx, -Math.PI / 2, Math.PI * 2, flat);
      p.ry = turnTo(p.ry, 0, Math.PI * 2, flat);
    }
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    // Wrap seamlessly around focus
    const fromX = p.x, fromZ = p.z;
    while (p.x - focusX > halfSpan) p.x -= span;
    while (p.x - focusX < -halfSpan) p.x += span;
    while (p.z - focusZ > halfSpan) p.z -= span;
    while (p.z - focusZ < -halfSpan) p.z += span;
    if (p.x !== fromX || p.z !== fromZ) {
      p.y = p.kind === 0 && i % 2 === 0 ? 1.5 + ((i * 0.377 + time * 0.13) % 1) * 3 : LITTER_LIES;
      p.vx = p.vy = p.vz = 0;
    }
  }
}

export interface CurbsideFlourishesOptions {
  scene: THREE.Scene;
  tier: QualityTier;
  mapId: string;
  citySeed: number;
  groundAt: (x: number, z: number) => number;
  /** Optional water mask so floating lamp bugs never drift out across open sea. */
  waterAt?: ((x: number, z: number) => boolean) | null;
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
  private readonly waterAt: ((x: number, z: number) => boolean) | null;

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

  // 1 & 5. Rate accumulators for exhaust & footstep puffs
  private exhaustAcc = 0;
  private stepAcc = 0;
  private wasHardGas = false;

  // Reusable scratch objects (zero per-frame GC)
  private readonly dummy = new THREE.Object3D();
  private readonly tmpCol = new THREE.Color();
  private readonly disposables: { dispose(): void }[] = [];

  constructor(opts: CurbsideFlourishesOptions) {
    this.tier = opts.tier;
    this.groundAt = opts.groundAt;
    this.waterAt = opts.waterAt ?? null;
    this.group.name = 'curbside-flourishes';
    const isPhone = opts.tier === 'phone';
    const isLow = opts.tier === 'low';

    // ---- 2. Wind-blown street litter & leaves (1 instanced draw)
    const { leaves } = placeFor(opts.mapId).air;
    const litterCount = (isPhone ? 36 : isLow ? 56 : 96) * (leaves && !isPhone ? 2 : 1);
    this.litterHalfSpan = isPhone ? 18 : 26;
    const oneSided = leaves ? leafShape() : new THREE.PlaneGeometry(0.24, 0.16);
    // On a phone a piece has a back of its own: one-sided materials share a pipeline, and it still turns over in the wind.
    const litterGeo = isPhone ? withBack(oneSided) : oneSided;
    const litterMat = new THREE.MeshStandardNodeMaterial({ vertexColors: false, roughness: 0.82, side: isPhone ? THREE.FrontSide : THREE.DoubleSide });
    this.litterMesh = new THREE.InstancedMesh(litterGeo, litterMat, litterCount);
    this.litterMesh.frustumCulled = false;
    this.litterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.litterMesh.name = 'flourish:litter';
    const palette = leaves ?? [0xc27a34, 0xa8582a, 0xd8c8a0, 0x8e7240, 0xe8e4dc, 0xb88628];
    for (let i = 0; i < litterCount; i++) {
      this.litter.push({
        x: ((i * 37.3) % (this.litterHalfSpan * 2)) - this.litterHalfSpan,
        y: i % 6 === 0 ? 0.6 + ((i * 1.7) % 3.2) : LITTER_LIES,
        z: ((i * 53.7) % (this.litterHalfSpan * 2)) - this.litterHalfSpan,
        vx: 0, vy: 0, vz: 0,
        rx: -Math.PI / 2, ry: 0, rz: i * 1.1,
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
    if (placeFor(opts.mapId).air.steam) {
      const vents = planSteamVents(opts.citySeed || 1337).filter((v) => !opts.waterAt?.(v.x, v.z)).slice(0, isPhone ? 10 : 22);
      if (vents.length > 0) {
        this.steamVents = new SteamVentRenderer(vents, isPhone ? 64 : 140);
        this.steamVents.mesh.name = 'flourish:steam-vents';
        this.group.add(this.steamVents.mesh);
      }
    }

    // ---- 7. Drifting sun motes / night lamp bugs (1 instanced draw)
    const moteCount = isPhone ? 28 : 68;
    const moteGeo = new THREE.PlaneGeometry(0.1, 0.1);
    const moteMat = new THREE.MeshBasicNodeMaterial({
      color: 0xffdf9e,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    // Round, with a soft edge: a bare square looks like a square star against the night sky. Gone before one drifts across the lens.
    moteMat.opacityNode = materialOpacity.mul(smoothstep(0.2, 0.5, uv().sub(0.5).length()).oneMinus()).mul(smoothstep(float(0.8), 2.4, positionView.z.negate()));
    this.motesMesh = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
    this.motesMesh.frustumCulled = false;
    this.motesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.motesMesh.name = 'flourish:motes';
    if (!isPhone) {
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
    }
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
        // Black: any colour of its own would glow on a dark street or the sea at night.
        texData[o + 3] = Math.round(a);
      }
    }
    this.pedShadowTex = new THREE.DataTexture(texData, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.pedShadowTex.userData.keepCpuData = true;
    this.pedShadowTex.minFilter = THREE.LinearMipmapLinearFilter;
    this.pedShadowTex.magFilter = THREE.LinearFilter;
    this.pedShadowTex.generateMipmaps = true;
    this.pedShadowTex.needsUpdate = true;
    const psGeo = new THREE.PlaneGeometry(1.15, 1.15);
    psGeo.rotateX(-Math.PI / 2);
    const psMat = new THREE.MeshBasicMaterial({
      map: this.pedShadowTex,
      transparent: true,
      depthWrite: false,
      fog: false,
      opacity: 0.68,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const maxPedShadows = isPhone ? 48 : 112;
    this.pedShadowMesh = new THREE.InstancedMesh(psGeo, psMat, maxPedShadows);
    this.pedShadowMesh.frustumCulled = false;
    this.pedShadowMesh.count = 0;
    this.pedShadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pedShadowMesh.name = 'flourish:ped-shadows';
    this.group.add(this.pedShadowMesh);
    this.disposables.push(psGeo, psMat, this.pedShadowTex);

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

  private readonly brakePool: BrakePoolParams = { backX: 0.5, backZ: 0.5, width: 0.5, length: 0.5, floorY: 0.5, r: 0.5, g: 0.5, b: 0.5 };

  /** Add soft twin-lamp red brake-light ground/water washes to existing `FlatGlows` batch (0 new draws). */
  addBrakeGlows(
    g: FlatGlows,
    tailWashShape: number,
    vehicles: { x: number; z: number; yaw: number; brake: number; rear?: number; halfWidth?: number; y?: number }[],
    wetness: number,
    night: number,
    discShape = 0,
    time = 0,
  ): void {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const p = brakePoolParams(v.x, v.z, v.yaw, v.brake, wetness, night, v.rear, v.halfWidth, v.y, this.brakePool);
      if (!p) continue;
      const inWater = this.waterAt?.(v.x, v.z) ?? false;
      if (inWater) {
        // Broken twin-lamp water reflection: dim wide base + staggered ripple patches fanning outward and dying short.
        g.addFlat(p.backX, p.floorY + 0.095, p.backZ, v.yaw + Math.PI, p.width * 1.15, p.length * 0.85, p.r * 0.42, p.g * 0.42, p.b * 0.42, tailWashShape);
        const sinY = Math.sin(v.yaw);
        const cosY = Math.cos(v.yaw);
        const hw = v.halfWidth ?? 0.95;
        const rear = v.rear ?? 2.45;
        for (let side = -1; side <= 1; side += 2) {
          for (let k = 0; k < 3; k++) {
            const wave = 0.5 + 0.5 * Math.sin(time * 5.2 + k * 2.4 + side * 1.7 + v.x * 0.8 + v.z * 0.6);
            if (wave < 0.25) continue;
            const along = rear + 0.48 + k * 0.68;
            const lateral = side * hw * (0.64 + k * 0.24) + Math.sin(time * 3.1 + k * 1.9 + side) * 0.12;
            const px = v.x - sinY * along + cosY * lateral;
            const pz = v.z - cosY * along - sinY * lateral;
            const w = 0.58 + k * 0.36;
            const l = 0.42 + (2 - k) * 0.12;
            const amp = (0.72 - k * 0.2) * (0.55 + wave * 0.9);
            g.addFlat(px, p.floorY + 0.1, pz, v.yaw + Math.PI, w, l, p.r * amp, p.g * amp, p.b * amp, discShape);
          }
        }
      } else {
        // Point twin wash astern (+Math.PI) lifted above depth-writing paving so uv.y fades softly from the two lamps.
        g.addFlat(p.backX, p.floorY + 0.095, p.backZ, v.yaw + Math.PI, p.width, p.length, p.r, p.g, p.b, tailWashShape);
      }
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
    pedShadows: readonly PedShadowInput[];
  }): void {
    const dt = Math.min(0.05, Math.max(0.001, opts.dt));
    const d = this.dummy;

    // 2. Litter & leaves
    stepLitterParticles(
      this.litter, dt, opts.time, opts.focusX, opts.focusZ,
      opts.windX, opts.windZ, opts.carX, opts.carZ, opts.carSpeed, this.litterHalfSpan, Math.max(opts.rain, opts.snow),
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

    // 7. Sun motes (golden hour) / lamp bugs (night, kept off open sea)
    const moteMat = this.motesMesh.material as THREE.MeshBasicNodeMaterial;
    const golden = Math.max(0, 1 - Math.abs(opts.sunDir.y - 0.22) * 3.5);
    const moteVis = Math.max(golden * 0.45, opts.night * 0.34) * (1 - opts.rain * 0.8);
    moteMat.opacity = moteVis;
    this.motesMesh.visible = this.motes.length > 0 && moteVis > 0.04;
    if (this.motesMesh.visible) {
      moteMat.color.setHex(opts.night > 0.45 ? 0xffe49c : 0xfff0c8);
      for (let i = 0; i < this.motes.length; i++) {
        const m = this.motes[i];
        const t = opts.time * m.speed + m.phase;
        const mx = opts.focusX + m.x + Math.sin(t * 0.7) * 1.4;
        const mz = opts.focusZ + m.z + Math.cos(t * 0.55) * 1.4;
        if (this.waterAt?.(mx, mz)) {
          d.scale.setScalar(0);
        } else {
          const my = this.groundAt(mx, mz) + m.y + Math.sin(t * 1.3) * 0.45;
          d.position.set(mx, my, mz);
          d.quaternion.copy(opts.camera.quaternion);
          d.scale.setScalar(0.65 + Math.sin(t * 2.5) * 0.28);
        }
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
      // None under somebody who swims.
      if (p.y < -0.5) continue;
      const sc = p.scale ?? 1;
      d.position.set(p.x, p.y + Y_STREET_SHADOW, p.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(sc, 1, sc);
      d.updateMatrix();
      this.pedShadowMesh.setMatrixAt(psi++, d.matrix);
    }
    this.pedShadowMesh.count = psi;
    this.pedShadowMesh.visible = psi > 0;
    if (psi > 0) this.pedShadowMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.lensEl.remove();
    this.steamVents?.dispose();
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }
}

/** The flat `front` with a back: its triangles once more, the other way round and lit from the other side. */
export function withBack(front: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = front.index ? front.toNonIndexed() : front, out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(flat.attributes) as [string, THREE.BufferAttribute][]) {
    const n = a.itemSize, half = a.count * n, both = new Float32Array(half * 2), sign = name === 'normal' ? -1 : 1;
    both.set(a.array.subarray(0, half) as Float32Array);
    for (let v = 0; v < a.count; v++) {
      // The corners of each triangle in reverse.
      const from = v - (v % 3) + (2 - (v % 3));
      for (let k = 0; k < n; k++) both[half + v * n + k] = a.array[from * n + k] * sign;
    }
    out.setAttribute(name, new THREE.BufferAttribute(both, n, a.normalized));
  }
  if (flat !== front) flat.dispose();
  front.dispose();
  return out;
}
