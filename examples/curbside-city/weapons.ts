/**
 * Complete Curbside Arsenal & Combat System (`CurbsideWeapons`) built on Fresnel Engine:
 *  - All 12 Curbside weapon slots: Fists (3-hit combo), Pistol, SMG (auto), Shotgun (7-pellet),
 *    Grenade, Molotov (fire patch), Rocket Launcher (flying GLB rocket), Air Horn (cone blast),
 *    Taser (twin electric arcs), Stinger (road spike strip + rear car drop), Smoke Grenade,
 *    and Sticky Charge (sticks to cars/road + remote G / BOOM detonation)!
 *  - Loads Curbside's real `weapons.glb` and mounts the equipped weapon directly in the player GLB's
 *    right hand (`armR` grip socket) in 3P and as a crisp viewmodel in 1P!
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CurbsideFxSink } from './curbsideFx';
import { onePart, onePartMaterial } from './onePart';

const fpMuzzleAt = new THREE.Vector3();
const fpTracerAt = new THREE.Vector3();
import {
  type AudioBus,
  type CollisionWorld,
  type DebrisSystem,
  type DecalSystem,
  type ParticleSystem,
} from '../../src/index';
import {
  createUrbanMetalPbrMaps,
  isLifted,
  type SidewalkPed as PedestrianAgent,
  type TrafficAgent,
} from '../../src/kits/urban/index';
import {
  BLASTS,
  DROP_BEHIND,
  FIRE_LIFE,
  FIRE_RADIUS,
  STINGER_LENGTH,
  STINGER_UNROLL,
  Stingers,
  blastFalloff,
  bodyDistance,
  fireReach,
  stingerAcross,
  type BlastKind,
  type StingerPlace,
  type StingerRoads,
  type CarBody,
  type DamageState,
  type VehicleState,
} from '../../src/kits/vehicles/index';
import {
  type DynamicFlashLights,
} from '../../src/kits/stylized/index';

export type WeaponId =
  | 'fists'
  | 'pistol'
  | 'smg'
  | 'shotgun'
  | 'grenade'
  | 'molotov'
  | 'rocket'
  | 'horn'
  | 'taser'
  | 'stinger'
  | 'smoke'
  | 'charge';

export type WeaponMode = 'melee' | 'gun' | 'throw' | 'launcher' | 'horn' | 'taser' | 'stinger';

export interface WeaponSpec {
  id: WeaponId;
  label: string;
  shortLabel: string;
  icon: string;
  mode: WeaponMode;
  damage: number;
  pellets: number;
  interval: number;
  spread: number;
  range: number;
  startAmmo: number;
  pickupAmmo: number;
  maxAmmo: number;
  auto: boolean;
  driveBy: boolean;
  glbName: string | null;
  muzzleLen: number;
  aimClip: 'aim' | 'aimboth' | 'aimrocket' | null;
  shootClip: 'shoot' | 'shootboth' | 'shootrocket' | 'throw' | 'punch';
  tracerColor: number;
}

export const WEAPON_SPECS: readonly WeaponSpec[] = [
  {
    id: 'fists', label: 'FISTS', shortLabel: 'FISTS', icon: '👊', mode: 'melee',
    damage: 24, pellets: 1, interval: 0.28, spread: 0, range: 2.1,
    startAmmo: 999, pickupAmmo: 0, maxAmmo: 999, auto: false, driveBy: false,
    glbName: null, muzzleLen: 0, aimClip: null, shootClip: 'punch', tracerColor: 0xffffff,
  },
  {
    id: 'pistol', label: 'PISTOL', shortLabel: 'PISTOL', icon: '🔫', mode: 'gun',
    damage: 34, pellets: 1, interval: 0.28, spread: 0.025, range: 38,
    startAmmo: 48, pickupAmmo: 24, maxAmmo: 120, auto: false, driveBy: true,
    glbName: 'pistol', muzzleLen: 0.20, aimClip: 'aim', shootClip: 'shoot', tracerColor: 0xffe49a,
  },
  {
    id: 'smg', label: 'SMG', shortLabel: 'SMG', icon: '⚡', mode: 'gun',
    damage: 15, pellets: 1, interval: 0.09, spread: 0.048, range: 32,
    startAmmo: 150, pickupAmmo: 90, maxAmmo: 300, auto: true, driveBy: true,
    glbName: 'smg', muzzleLen: 0.38, aimClip: 'aimboth', shootClip: 'shootboth', tracerColor: 0xffd166,
  },
  {
    id: 'shotgun', label: 'SHOTGUN', shortLabel: 'SHOTGN', icon: '💥', mode: 'gun',
    damage: 16, pellets: 7, interval: 0.82, spread: 0.19, range: 20,
    startAmmo: 18, pickupAmmo: 12, maxAmmo: 48, auto: false, driveBy: false,
    glbName: 'shotgun', muzzleLen: 0.73, aimClip: 'aimboth', shootClip: 'shootboth', tracerColor: 0xff9f43,
  },
  {
    id: 'grenade', label: 'GRENADE', shortLabel: 'GREN', icon: '💣', mode: 'throw',
    damage: 150, pellets: 1, interval: 0.80, spread: 0, range: 20,
    startAmmo: 6, pickupAmmo: 4, maxAmmo: 12, auto: false, driveBy: false,
    glbName: 'grenade', muzzleLen: 0, aimClip: null, shootClip: 'throw', tracerColor: 0xff5c5c,
  },
  {
    id: 'molotov', label: 'MOLOTOV', shortLabel: 'FIRE', icon: '🔥', mode: 'throw',
    damage: 90, pellets: 1, interval: 0.80, spread: 0, range: 18,
    startAmmo: 4, pickupAmmo: 3, maxAmmo: 10, auto: false, driveBy: false,
    glbName: 'molotov', muzzleLen: 0, aimClip: null, shootClip: 'throw', tracerColor: 0xff6b1a,
  },
  {
    id: 'rocket', label: 'ROCKETS', shortLabel: 'RPG', icon: '🚀', mode: 'launcher',
    damage: 200, pellets: 1, interval: 1.25, spread: 0.01, range: 75,
    startAmmo: 4, pickupAmmo: 3, maxAmmo: 8, auto: false, driveBy: false,
    glbName: 'rocket_launcher', muzzleLen: 0.61, aimClip: 'aimrocket', shootClip: 'shootrocket', tracerColor: 0xffb703,
  },
  {
    id: 'horn', label: 'AIR HORN', shortLabel: 'HORN', icon: '📣', mode: 'horn',
    damage: 0, pellets: 1, interval: 1.05, spread: 0.50, range: 15,
    startAmmo: 8, pickupAmmo: 6, maxAmmo: 12, auto: false, driveBy: false,
    glbName: 'air_horn', muzzleLen: 0.20, aimClip: 'aim', shootClip: 'shoot', tracerColor: 0x38e8ff,
  },
  {
    id: 'taser', label: 'TASER', shortLabel: 'TASER', icon: '⚡', mode: 'taser',
    damage: 0, pellets: 1, interval: 1.20, spread: 0, range: 10,
    startAmmo: 6, pickupAmmo: 4, maxAmmo: 8, auto: false, driveBy: false,
    glbName: 'taser', muzzleLen: 0.15, aimClip: 'aim', shootClip: 'shoot', tracerColor: 0x67e8f9,
  },
  {
    id: 'stinger', label: 'STINGER', shortLabel: 'SPIKE', icon: '🔺', mode: 'stinger',
    damage: 0, pellets: 1, interval: 0.95, spread: 0, range: 14,
    startAmmo: 3, pickupAmmo: 2, maxAmmo: 4, auto: false, driveBy: true,
    glbName: 'stinger', muzzleLen: 0, aimClip: null, shootClip: 'throw', tracerColor: 0xfacc15,
  },
  {
    id: 'smoke', label: 'SMOKE', shortLabel: 'SMOKE', icon: '💨', mode: 'throw',
    damage: 0, pellets: 1, interval: 0.80, spread: 0, range: 20,
    startAmmo: 3, pickupAmmo: 2, maxAmmo: 6, auto: false, driveBy: false,
    glbName: 'smoke_grenade', muzzleLen: 0, aimClip: null, shootClip: 'throw', tracerColor: 0xcbd5e1,
  },
  {
    id: 'charge', label: 'STICKY C4', shortLabel: 'C4', icon: '🧨', mode: 'throw',
    damage: 165, pellets: 1, interval: 0.75, spread: 0, range: 16,
    startAmmo: 4, pickupAmmo: 2, maxAmmo: 6, auto: false, driveBy: false,
    glbName: 'sticky_charge', muzzleLen: 0, aimClip: null, shootClip: 'throw', tracerColor: 0xff385c,
  },
];

/** v6.3.0, 1:1 original `systems/weapons.ts`: a round into a car does this share of its damage to people. */
export const VEHICLE_SHARE = 0.35;

/** The stinger mesh's own length (scaled to STINGER_LENGTH on the road). */
const STINGER_MESH_LENGTH = 4.8;

export const WEAPON_MAP = new Map<WeaponId, WeaponSpec>(WEAPON_SPECS.map((w) => [w.id, w]));

export interface CombatPoliceTarget {
  active?: boolean;
  /** 6.6.1: a burnt-out car left where it burnt (still in the way of a bullet). */
  husk?: boolean;
  /** 6.6.1: its sim (pose and collision body): bullets hit its real footprint. */
  phys?: VehicleState;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  hp: number;
  stunTimer: number;
}

export interface CombatOfficerTarget {
  id: number;
  active: boolean;
  x: number;
  z: number;
  hp: number;
  stunTimer: number;
  mode: string;
  isSwat: boolean;
}

/** What hit a pedestrian (`CombatContext.onPedHit`). */
export type PedHitCause = 'melee' | 'shot' | 'horn' | 'taser' | 'blast' | 'fire';

export interface CombatContext {
  scene: THREE.Scene;
  collision: CollisionWorld;
  particles: ParticleSystem;
  decals: DecalSystem;
  debris: DebrisSystem;
  flashes: DynamicFlashLights;
  /**
   * 6.9.0: the effects layer (`curbsideFx.ts`): blasts, muzzle flashes, sparks, fire pools and smoke clouds drawn
   * after TAA. Without it, the 6.8.0 look on the shared `ParticleSystem`.
   */
  fx?: CurbsideFxSink | null;
  audio: Pick<AudioBus, 'playImpact'> & { playWeaponSfx(kind: Parameters<AudioBus['playWeaponSfx']>[0], x?: number, z?: number): void };
  traffic: readonly TrafficAgent[];
  peds: readonly PedestrianAgent[];
  police: readonly CombatPoliceTarget[];
  officers?: readonly CombatOfficerTarget[];
  heliPos: THREE.Vector3;
  heliActive: boolean;
  onAddHeat: (amount: number, againstPolice?: boolean, crime?: string) => void;
  onAddCred: (amount: number, reason: string) => void;
  onCameraShake: (amount: number) => void;
  onToast: (msg: string) => void;
  onPedHit?: (
    ped: PedestrianAgent,
    stunSec: number,
    fatal: boolean,
    damage?: number,
    knockPush?: number,
    fromX?: number,
    fromZ?: number,
    isFire?: boolean,
    /** 6.9.0: what hit them (the ragdoll's reaction: a shot whips the shoulder it hits, a blast throws them). */
    cause?: PedHitCause,
    /** 6.9.0: where a shot struck (height above the ground, m), if a shot. */
    hitY?: number,
    byPlayer?: boolean,
  ) => void;
  onPoliceDamaged?: (unit: CombatPoliceTarget, dmg: number, pos: THREE.Vector3) => void;
  onOfficerDamaged?: (officer: CombatOfficerTarget, dmg: number, stunSec: number, byPlayer?: boolean) => void;
  onTrafficDamaged?: (agent: TrafficAgent, dmg: number, impactSpeed?: number) => void;
  onHeliDamaged?: (dmg: number) => void;
  /**
   * v6.3.0: a blast of `kind` at (x, z) (1:1 original `Combat.blast`): the game does the cars (fire on a short fuse
   * inside `igniteRadius`, the falloff, the shove; the player's own car too) and the player on foot (hurt by the
   * falloff, knocked down). The weapons do the fireball, the crowd, officers and the helicopter.
   */
  onBlast?: (kind: BlastKind, x: number, z: number, byPlayer: boolean) => void;
  /**
   * v6.3.0: a sticky charge stuck to a car went off: the game sets that car alight on a breath of a fuse (1:1
   * original `detonate`: the car's own wreck and blast). Return false if the car is gone (it goes off as a grenade).
   */
  onChargeOnCar?: (trafficRef: TrafficAgent | null, policeRef: CombatPoliceTarget | null) => boolean;
  /** v6.3.0: the roads a stinger squares itself across (the original's road graph), or null off any map. */
  stingerRoads?: StingerRoads | null;
  /**
   * 6.6.1: the player's own car while they're out of it (1:1 original: a bullet hits any car but the one being
   * driven), or null; and the game's damage for it.
   */
  leftCar?: () => { sim: VehicleState; damage: DamageState } | null;
  onLeftCarDamaged?: (dmg: number) => void;
  /** Called when a bullet strikes open water (returns true to spawn a water splash instead of dry dust). */
  onWaterHit?: (x: number, z: number) => boolean;
}

/**
 * 6.6.1: a car's height over the road for bullets, m, from its body: tall bodies (a bus, the trucks, an ambulance)
 * 3.1, a van's width 2.5, a two-wheeler 1.4, a car 1.7. (The original's bullets are 2D: this keeps a shot over a car's
 * roof, e.g. from a high first-person view, from hitting it, and one into its side from missing.)
 */
const VEHICLE_FALLBACK_BODY: CarBody = { radius: 0.98, offsets: [-1.38, 0, 1.38], reach: 2.36, halfWidth: 0.98 };

export function vehicleHeight(body: CarBody): number {
  if (body.radius < 0.7) return 1.4;
  if (body.halfWidth >= 1.25) return 3.1;
  if (body.halfWidth >= 1.1) return 2.5;
  return 1.7;
}

/**
 * 6.6.1: where a ray from (ox, oy, oz) along unit (rx, ry, rz) first enters vehicle `v`'s body, as a distance along
 * the ray, or Infinity. The body is its collision circles at the original's bullet radius (0.9 × each circle's:
 * `traceBullet`), stood up from the road to `vehicleHeight`: a shot into its side, either end or down onto its roof.
 */
export function rayHitVehicle(ox: number, oy: number, oz: number, rx: number, ry: number, rz: number, v: VehicleState, maxT = Infinity): number {
  const body = v.body ?? VEHICLE_FALLBACK_BODY;
  const hLen = Math.hypot(rx, rz);
  const top = (v.floor ?? 0) + v.y + vehicleHeight(body);
  const bottom = (v.floor ?? 0) + v.y - 0.2;
  const r = body.radius * 0.9;
  if (hLen < 1e-4) {
    // Straight down (or up): only if it starts over the body.
    return bodyContains(v, body, ox, oz, r) && oy > top && ry < 0 ? (oy - top) / -ry : Infinity;
  }
  const dx = rx / hLen;
  const dz = rz / hLen;
  // Cheap reject: the ray's line passes nowhere near the body.
  const cx = v.x - ox, cz = v.z - oz;
  const along = cx * dx + cz * dz;
  if (along < -body.reach - r || Math.abs(cx * dz - cz * dx) > body.reach + r) return Infinity;
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  let best = Infinity;
  for (let i = 0; i < body.offsets.length; i++) {
    const qx = v.x + fx * body.offsets[i] - ox;
    const qz = v.z + fz * body.offsets[i] - oz;
    const b = qx * dx + qz * dz;
    const c2 = qx * qx + qz * qz - r * r;
    const disc = b * b - c2;
    if (disc < 0) continue;
    const root = Math.sqrt(disc);
    const sIn = Math.max(0, b - root);
    const sOut = b + root;
    if (sOut <= 0) continue;
    // Along the ray (3D) to where it's over this circle, and the height there.
    const tIn = sIn / hLen;
    const yIn = oy + ry * tIn;
    let t = Infinity;
    if (yIn >= bottom && yIn <= top) t = tIn;
    else if (yIn > top && ry < 0) {
      // Over the roof as it comes over the circle: down through the roof inside it?
      const tRoof = (top - oy) / ry;
      if (tRoof * hLen <= sOut) t = tRoof;
    }
    if (t < best) best = t;
  }
  return best <= maxT ? best : Infinity;
}

function bodyContains(v: VehicleState, body: CarBody, x: number, z: number, r: number): boolean {
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  for (let i = 0; i < body.offsets.length; i++) {
    const dx = v.x + fx * body.offsets[i] - x;
    const dz = v.z + fz * body.offsets[i] - z;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

interface TracerBeam {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface ThrownProj {
  kind: 'grenade' | 'molotov' | 'smoke' | 'charge' | 'rocket';
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fuse: number;
  age: number;
}

interface FirePatch {
  x: number;
  z: number;
  life: number;
  age: number;
  tick: number;
  lightTimer: number;
}

interface SmokeCloud {
  x: number;
  z: number;
  life: number;
  maxLife: number;
  emitTimer: number;
}

/** A molotov's fire on the ground (the original's `FirePatch`). */
export interface FireView {
  x: number;
  z: number;
  /** How far it reaches now (it spreads out over its first moments: `fireReach`), m. */
  reach: number;
  byPlayer: boolean;
}

interface StuckCharge {
  mesh: THREE.Group;
  ledMat: THREE.MeshBasicMaterial;
  pos: THREE.Vector3;
  trafficRef: TrafficAgent | null;
  policeRef: CombatPoliceTarget | null;
  localOff: THREE.Vector3;
}

interface RingWave {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxRadius: number;
}

export class CurbsideWeapons {
  private readonly templates = new Map<string, THREE.Object3D>();
  private readonly ammo = new Map<WeaponId, number>();
  private readonly tracers: TracerBeam[] = [];
  private readonly projectiles: ThrownProj[] = [];
  private readonly firePatches: FirePatch[] = [];
  private readonly smokeClouds: SmokeCloud[] = [];
  /** v6.3.0: the strips down on the road (1:1 original `Stingers`: 3 at once, 40 s or 6 cars each). */
  readonly stingers = new Stingers();
  private readonly stingerMeshes: THREE.Group[] = [];
  private readonly stingerAt: StingerPlace = { x: 0, z: 0, ax: 1, az: 0 };
  private readonly fireViews: FireView[] = [];
  private readonly fireOut: FireView[] = [];
  readonly stuckCharges: StuckCharge[] = [];
  private readonly ringWaves: RingWave[] = [];

  /** Held weapon container mounted onto player hand bone in 3P. */
  readonly heldRoot = new THREE.Group();
  /** Out of the way of hands that swim or climb, but for the moment it fires. */
  stow(on: boolean): void {
    this.heldRoot.visible = !on || this.cooldown > 0;
  }
  /** Held weapon container mounted onto camera in 1P on-foot mode. */
  readonly fpRoot = new THREE.Group();

  private heldMesh: THREE.Object3D | null = null;
  private fpMesh: THREE.Object3D | null = null;
  private equippedIdx = 1; // Start with Pistol ready so user can immediately fire & swap!
  private cooldown = 0;
  private comboStep = 0;
  private comboResetTimer = 0;
  private hideHeldTimer = 0;
  private sinceShot = 99;
  private fpRecoil = 0;
  private loaded = false;

  // Reusable geometries for lightweight VFX
  private readonly tracerGeo = new THREE.BoxGeometry(0.055, 0.055, 1);
  private readonly ringGeo = new THREE.RingGeometry(0.72, 1.0, 24);
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  constructor(private readonly ctx: CombatContext) {
    this.ringGeo.rotateX(-Math.PI * 0.5);
    this.refillAll();
  }

  get current(): WeaponSpec {
    return WEAPON_SPECS[this.equippedIdx];
  }

  get currentAmmo(): number {
    const w = this.current;
    return w.id === 'fists' ? Infinity : (this.ammo.get(w.id) ?? 0);
  }

  get hasLiveCharges(): boolean {
    return this.stuckCharges.length > 0;
  }

  get isRecentlyFiring(): boolean {
    return this.sinceShot < 1.35;
  }

  /**
   * Smoke sight query matching Original Curbside (`systems/smoke.ts`):
   *  - `inCloud(x, z)`: true inside `6.5 m` radius of an active smoke grenade cloud
   *  - `blocksSight(ax, az, bx, bz)`: true when line segment intersects `6.5 m` smoke cloud (`> 2.5 m`)
   */
  getSmokeView(): {
    inCloud: (x: number, z: number) => boolean;
    blocksSight: (ax: number, az: number, bx: number, bz: number) => boolean;
  } {
    return {
      inCloud: (x: number, z: number) => {
        for (let i = 0; i < this.smokeClouds.length; i++) {
          const sc = this.smokeClouds[i];
          if (Math.hypot(x - sc.x, z - sc.z) <= 6.5) return true;
        }
        return false;
      },
      blocksSight: (ax: number, az: number, bx: number, bz: number) => {
        if (this.smokeClouds.length === 0) return false;
        const dx = bx - ax;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 2.5) return false;
        const ux = dx / segLen;
        const uz = dz / segLen;
        for (let i = 0; i < this.smokeClouds.length; i++) {
          const sc = this.smokeClouds[i];
          const fx = sc.x - ax;
          const fz = sc.z - az;
          const t = Math.max(0, Math.min(segLen, fx * ux + fz * uz));
          const px = ax + ux * t - sc.x;
          const pz = az + uz * t - sc.z;
          if (px * px + pz * pz <= 6.5 * 6.5) return true;
        }
        return false;
      },
    };
  }

  /** Render an incoming tracer + muzzle flash from an officer, 4★+ cruiser, or 5★ chopper door gunner! */
  fireEnemyTracer(
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    color = 0xffc857,
    isBurst = false,
  ): void {
    this.spawnTracer(ox, oy, oz, tx, ty, tz, color, isBurst ? 0.095 : 0.085);
    if (this.ctx.fx) {
      const l = Math.hypot(tx - ox, ty - oy, tz - oz) || 1;
      this.ctx.fx.muzzle('enemy', ox, oy, oz, (tx - ox) / l, (ty - oy) / l, (tz - oz) / l);
      return;
    }
    this.ctx.particles.burst({
      x: ox,
      y: oy,
      z: oz,
      count: 3,
      speedMax: 4,
      colorStart: 0xfff3c4,
      colorEnd: 0xff7b29,
      additive: true,
    });
  }

  getAmmo(id: WeaponId): number {
    return id === 'fists' ? Infinity : (this.ammo.get(id) ?? 0);
  }

  addAmmo(id: WeaponId, amount: number): void {
    const spec = WEAPON_MAP.get(id);
    if (!spec || id === 'fists') return;
    const cur = this.ammo.get(id) ?? 0;
    this.ammo.set(id, Math.min(spec.maxAmmo, cur + amount));
  }

  /** What is in hand and what is left in each, to go on with elsewhere ({@link carryOn}). */
  carry(): { held: string; ammo: Record<string, number> } {
    return { held: this.current.id, ammo: Object.fromEntries(this.ammo) };
  }

  carryOn(arms: { held: string; ammo: Record<string, number> }): void {
    for (const w of WEAPON_SPECS) {
      const n = arms.ammo[w.id];
      if (Number.isFinite(n)) this.ammo.set(w.id, Math.max(0, Math.min(w.maxAmmo, n)));
    }
    this.selectId(arms.held as WeaponId);
  }

  refillAll(): void {
    for (const w of WEAPON_SPECS) {
      this.ammo.set(w.id, w.startAmmo);
    }
  }

  /** Load Curbside's real `weapons.glb` containing all 12 weapon meshes & apply brushed gunmetal PBR detail. */
  async loadGlb(url: string): Promise<void> {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    const metalMaps = createUrbanMetalPbrMaps(128);
    // Every part takes the same gunmetal finish, so a weapon is one mesh and they all share one material.
    const finish = onePartMaterial('weapons', {
      map: metalMaps.map, roughnessMap: metalMaps.roughnessMap, bumpMap: metalMaps.bumpMap, bumpScale: 0.025,
      metalness: 0.42, side: THREE.DoubleSide,
    });
    for (const child of [...gltf.scene.children]) {
      child.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          if (!m.geometry.getAttribute('uv')) {
            const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
            if (pos) {
              if (!m.geometry.getAttribute('normal')) m.geometry.computeVertexNormals();
              const nrm = m.geometry.getAttribute('normal') as THREE.BufferAttribute;
              const uvs = new Float32Array(pos.count * 2);
              for (let i = 0; i < pos.count; i++) {
                const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
                const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
                if (ay >= ax && ay >= az) { uvs[i * 2] = px * 3.5; uvs[i * 2 + 1] = pz * 3.5; }
                else if (ax >= az) { uvs[i * 2] = pz * 3.5; uvs[i * 2 + 1] = py * 3.5; }
                else { uvs[i * 2] = px * 3.5; uvs[i * 2 + 1] = py * 3.5; }
              }
              m.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
            }
          }
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat && mat.isMeshStandardMaterial) mat.roughness = 0.9;
        }
      });
      const weapon = onePart(child, finish);
      if (!weapon) continue;
      weapon.castShadow = true;
      this.templates.set(child.name, weapon);
    }
    this.loaded = true;
    this.rebuildHeldMesh();
  }

  /** Select a specific weapon by index or ID. */
  selectIndex(idx: number, driving = false): WeaponSpec {
    const n = WEAPON_SPECS.length;
    this.equippedIdx = ((idx % n) + n) % n;
    if (driving && !this.current.driveBy) {
      return this.cycle(1, true);
    }
    this.rebuildHeldMesh();
    return this.current;
  }

  selectId(id: WeaponId): WeaponSpec {
    const idx = WEAPON_SPECS.findIndex((w) => w.id === id);
    if (idx >= 0) {
      this.equippedIdx = idx;
      this.rebuildHeldMesh();
    }
    return this.current;
  }

  /** Cycle to next/previous weapon (skipping empty ammo & optionally filtering to drive-by weapons). */
  cycle(dir: 1 | -1, driving = false): WeaponSpec {
    const n = WEAPON_SPECS.length;
    for (let step = 1; step <= n; step++) {
      const idx = (this.equippedIdx + dir * step + n * 4) % n;
      const spec = WEAPON_SPECS[idx];
      if (driving && !spec.driveBy) continue;
      if (spec.id !== 'fists' && (this.ammo.get(spec.id) ?? 0) <= 0) continue;
      this.equippedIdx = idx;
      this.rebuildHeldMesh();
      return spec;
    }
    if (!driving) {
      this.equippedIdx = 0; // Fists fallback
      this.rebuildHeldMesh();
    }
    return this.current;
  }

  /** Get active drive-by weapon (pistol, smg, or stinger) if any has ammo. */
  getDriveByWeapon(): WeaponSpec | null {
    if (this.current.driveBy && (this.ammo.get(this.current.id) ?? 0) > 0) return this.current;
    for (const id of ['smg', 'pistol', 'stinger'] as WeaponId[]) {
      if ((this.ammo.get(id) ?? 0) > 0) return WEAPON_MAP.get(id) ?? null;
    }
    return null;
  }

  private cloneTemplate(name: string | null): THREE.Object3D | null {
    if (!name || !this.loaded) return null;
    const tpl = this.templates.get(name);
    if (!tpl) return null;
    const c = tpl.clone(true);
    // Zero out Blender shelf X-offset (weapons.glb lays out roots side-by-side along +X)
    c.position.set(0, 0, 0);
    c.rotation.set(0, 0, 0);
    return c;
  }

  // ---- Runtime FX objects. One factory each, so `prewarmGroup()` builds exactly what play spawns.

  private makeRocket(): THREE.Object3D {
    return this.cloneTemplate('rocket') ?? new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.65, 8).rotateX(Math.PI * 0.5),
      new THREE.MeshStandardNodeMaterial({ color: 0xd97706, emissive: 0xff5722, emissiveIntensity: 1.5 }),
    );
  }

  private makeThrown(spec: WeaponSpec): THREE.Object3D {
    return this.cloneTemplate(spec.glbName) ?? new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 10, 8),
      new THREE.MeshStandardNodeMaterial({ color: spec.tracerColor, emissive: spec.tracerColor, emissiveIntensity: 0.7 }),
    );
  }

  /**
   * What every strip is made of, shared with the one in {@link prewarmGroup}. A strip with materials of its own has no
   * street light (the game gives that to the prewarmed ones), and so a shader that is only made when the first is laid.
   */
  private stingerParts: { base: THREE.Mesh; stripe: THREE.Mesh; spike: THREE.Mesh } | null = null;

  private makeStinger(): THREE.Group {
    const parts = (this.stingerParts ??= {
      base: new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 0.06, 0.36),
        new THREE.MeshStandardNodeMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.7 }),
      ),
      stripe: new THREE.Mesh(
        new THREE.BoxGeometry(4.82, 0.07, 0.08),
        new THREE.MeshStandardNodeMaterial({ color: 0xfacc15, emissive: 0xfacc15, emissiveIntensity: 1.4 }),
      ),
      spike: new THREE.Mesh(
        new THREE.ConeGeometry(0.055, 0.18, 4),
        new THREE.MeshStandardNodeMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 }),
      ),
    });
    const g = new THREE.Group(), base = parts.base.clone(), stripe = parts.stripe.clone();
    base.position.y = 0.04;
    stripe.position.y = 0.05;
    g.add(base, stripe);
    for (let i = -8; i <= 8; i++) {
      const sp = parts.spike.clone();
      sp.position.set(i * 0.28, 0.12, 0);
      g.add(sp);
    }
    return g;
  }

  private makeTracer(color: number): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, depthWrite: false });
    return { mesh: new THREE.Mesh(this.tracerGeo, mat), mat };
  }

  private makeRing(color: number): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, depthWrite: false });
    return { mesh: new THREE.Mesh(this.ringGeo, mat), mat };
  }

  private makeCharge(): { g: THREE.Group; ledMat: THREE.MeshBasicMaterial } {
    const g = new THREE.Group();
    const m = this.cloneTemplate('sticky_charge') ?? new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.14, 0.22),
      new THREE.MeshStandardNodeMaterial({ color: 0x334155, roughness: 0.5 }),
    );
    m.scale.setScalar(1.4);
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xff2e55 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), ledMat);
    led.position.set(0, 0.14, 0);
    g.add(m, led);
    return { g, ledMat };
  }

  /**
   * One of every object combat creates at runtime (tracers, shock rings, rockets, thrown weapons, stingers, sticky
   * charges) and a clone of every weapon model, for `GamePipeline.prewarm`: their materials compile before the first
   * shot instead of freezing the frame of it. Materials are property-keyed, so per-spawn copies reuse these pipelines.
   * Call after the weapons GLB loaded; keep it registered (a tier change prewarms again).
   */
  prewarmGroup(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'curbside-weapons-prewarm';
    g.add(this.makeTracer(0xffd27a).mesh, this.makeRing(0xff9f43).mesh, this.makeRocket(), this.makeStinger(), this.makeCharge().g);
    for (const spec of WEAPON_SPECS) if (spec.mode === 'throw') g.add(this.makeThrown(spec));
    for (const name of this.templates.keys()) {
      const c = this.cloneTemplate(name);
      if (c) g.add(c);
    }
    return g;
  }

  /** First-person copies of the weapons' materials, one of each. */
  private readonly handMaterials = new Map<THREE.Material, THREE.Material>();
  private inHand(m: THREE.Material): THREE.Material {
    let mine = this.handMaterials.get(m);
    if (!mine) {
      mine = m.clone();
      mine.userData.unlifted = true;
      this.handMaterials.set(m, mine);
    }
    return mine;
  }

  rebuildHeldMesh(): void {
    if (this.heldMesh) {
      this.heldMesh.removeFromParent();
      this.heldMesh = null;
    }
    if (this.fpMesh) {
      this.fpMesh.removeFromParent();
      this.fpMesh = null;
    }
    const spec = this.current;
    const m3 = this.cloneTemplate(spec.glbName);
    if (m3) {
      m3.scale.setScalar(1.05);
      this.heldRoot.add(m3);
      this.heldMesh = m3;
    }
    const m1 = this.cloneTemplate(spec.glbName);
    if (m1) {
      m1.scale.setScalar(1.1);
      // Orient weapon forward along camera -Z in 1P viewmodel
      m1.rotation.set(0, Math.PI, 0);
      // In your hands, not on the ground: hills leave it alone (`WorldLift`).
      if (isLifted(this.ctx.scene)) m1.traverse((o) => { if (o instanceof THREE.Mesh) o.material = Array.isArray(o.material) ? o.material.map((m) => this.inHand(m)) : this.inHand(o.material); });
      this.fpRoot.add(m1);
      this.fpMesh = m1;
    }
  }

  /** Trigger primary fire / punch / throw / launch / horn / taser / stinger. Returns clip name if fired. */
  tryFire(opts: {
    origin: THREE.Vector3;
    aimDir: THREE.Vector3;
    driving: boolean;
    carYaw?: number;
    carPos?: THREE.Vector3;
    /** The car's body reach (centre to bumper), m: a stinger drops DROP_BEHIND behind it. */
    carReach?: number;
    isTriggerDown: boolean;
    justPressed: boolean;
    /**
     * A throwable's landing distance, m (Original Curbside: the mouse cursor's ground point, or the aim
     * stick's push — further = further, full push = full range). Omitted: the default lob.
     */
    throwDist?: number;
  }): { fired: boolean; animClip?: string; weapon?: WeaponSpec } {
    if (this.cooldown > 0) return { fired: false };
    const spec = opts.driving ? this.getDriveByWeapon() : this.current;
    if (!spec) return { fired: false };

    if (spec.auto) {
      if (!opts.isTriggerDown && !opts.justPressed) return { fired: false };
    } else {
      if (!opts.justPressed) return { fired: false };
    }

    if (spec.id !== 'fists') {
      const rem = this.ammo.get(spec.id) ?? 0;
      if (rem <= 0) {
        this.cycle(1, opts.driving);
        return { fired: false };
      }
      this.ammo.set(spec.id, rem - 1);
    }

    this.cooldown = spec.interval;
    this.sinceShot = 0;
    this.fpRecoil = 1.0;

    const dir = this.tmpDir.copy(opts.aimDir).normalize();
    let animClip: string = spec.shootClip;

    if (spec.mode === 'melee') {
      const clips = ['punch', 'punch2', 'uppercut'] as const;
      const dmgTable = [22, 22, 42];
      animClip = clips[this.comboStep % 3];
      const dmg = dmgTable[this.comboStep % 3];
      this.comboStep = (this.comboStep + 1) % 3;
      this.comboResetTimer = 0.85;
      this.doMeleeStrike(opts.origin, dir, spec.range, dmg, animClip === 'uppercut');
    } else if (spec.mode === 'gun') {
      this.doGunShot(spec, opts.origin, dir, opts.driving);
    } else if (spec.mode === 'launcher') {
      this.doRocketLaunch(spec, opts.origin, dir);
    } else if (spec.mode === 'horn') {
      this.doAirHorn(spec, opts.origin, dir);
    } else if (spec.mode === 'taser') {
      this.doTaser(spec, opts.origin, dir);
    } else if (spec.mode === 'stinger') {
      this.doDeployStinger(opts.origin, dir, opts.driving, opts.carPos, opts.carYaw, opts.carReach, opts.throwDist ?? spec.range * 0.5);
      this.hideHeldTimer = 0.35;
    } else if (spec.mode === 'throw') {
      this.doThrowProjectile(spec, opts.origin, dir, opts.throwDist);
      this.hideHeldTimer = 0.42;
    }

    // Auto-cycle if we just emptied a weapon
    if (spec.id !== 'fists' && (this.ammo.get(spec.id) ?? 0) <= 0) {
      this.ctx.onToast(`${spec.label} empty — switched weapon`);
      this.cycle(1, opts.driving);
    }

    return { fired: true, animClip, weapon: spec };
  }

  /** A car blew up with charges stuck to it: they go with it (no extra blast). Returns how many. */
  dropChargesOn(trafficRef: TrafficAgent | null, policeRef: CombatPoliceTarget | null): number {
    let n = 0;
    for (let i = this.stuckCharges.length - 1; i >= 0; i--) {
      const ch = this.stuckCharges[i];
      if ((trafficRef && ch.trafficRef === trafficRef) || (policeRef && ch.policeRef === policeRef)) {
        ch.mesh.removeFromParent();
        this.stuckCharges.splice(i, 1);
        n++;
      }
    }
    return n;
  }

  /** Remote-detonate all planted Sticky C4 Charges simultaneously (`G` / `BOOM`)! */
  detonateCharges(): number {
    if (this.stuckCharges.length === 0) return 0;
    const list = this.stuckCharges.splice(0, this.stuckCharges.length);
    for (const ch of list) {
      const p = ch.pos.clone();
      ch.mesh.removeFromParent();
      // On a car: that car goes up on a breath of a fuse (its own blast); on the road: a grenade.
      if ((ch.trafficRef || ch.policeRef) && this.ctx.onChargeOnCar?.(ch.trafficRef, ch.policeRef)) {
        this.ctx.flashes.flash(p.x, p.y + 0.6, p.z, 0xff4518, 2.4, 12, 0.2, 'fire');
        continue;
      }
      this.explode(p, 'grenade', 0xff4518);
    }
    this.ctx.onToast(`🧨 DETONATED ${list.length} STICKY CHARGE${list.length > 1 ? 'S' : ''}!`);
    return list.length;
  }

  private doMeleeStrike(origin: THREE.Vector3, dir: THREE.Vector3, range: number, dmg: number, heavy: boolean): void {
    this.ctx.audio.playWeaponSfx('punch');
    let hitAny = false;
    for (const p of this.ctx.peds) {
      if ((p as { mode?: string }).mode === 'down') continue;
      const dx = p.x - origin.x;
      const dz = p.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d < range && (dx * dir.x + dz * dir.z) / Math.max(0.01, d) > 0.35) {
        hitAny = true;
        this.ctx.particles.burst({ x: p.x, y: 1.25, z: p.z, count: heavy ? 16 : 9, speedMax: 6, colorStart: 0xffe49a, colorEnd: 0xff5c5c, additive: true });
        this.ctx.onPedHit?.(p, heavy ? 3.5 : 1.8, heavy, dmg, heavy ? 3.4 : 0, origin.x, origin.z, false, 'melee');
        this.ctx.onAddHeat(0.30, false, 'assault');
      }
    }
    if (this.ctx.officers) {
      for (const off of this.ctx.officers) {
        if (!off.active || off.mode === 'down') continue;
        const dx = off.x - origin.x;
        const dz = off.z - origin.z;
        const d = Math.hypot(dx, dz);
        if (d < range && (dx * dir.x + dz * dir.z) / Math.max(0.01, d) > 0.32) {
          hitAny = true;
          this.ctx.particles.burst({ x: off.x, y: 1.25, z: off.z, count: heavy ? 16 : 9, speedMax: 6, colorStart: 0xffe49a, colorEnd: 0xff5c5c, additive: true });
          this.ctx.onOfficerDamaged?.(off, dmg, heavy ? 2.5 : 1.0);
          this.ctx.onAddHeat(0.60, true, 'shootCop');
        }
      }
    }
    // Can also punch nearby traffic/parked/police doors! (6.6.1: within reach of the car's body, not its middle.)
    for (const pol of this.ctx.police) {
      if (pol.active === false) continue;
      if (pol.phys ? bodyDistance(pol.phys, origin.x, origin.z) < range + 0.3 : Math.hypot(pol.pos.x - origin.x, pol.pos.z - origin.z) < range + 1.5) {
        hitAny = true;
        this.ctx.onPoliceDamaged?.(pol, dmg * 0.4, pol.pos);
        this.ctx.particles.burst({ x: pol.pos.x, y: 0.9, z: pol.pos.z, count: 10, speedMax: 5, colorStart: 0xffd26a, colorEnd: 0xff6210, additive: true });
        this.ctx.onAddHeat(0.60, true, 'ramCop');
      }
    }
    for (const ag of this.ctx.traffic) {
      if (ag.away) continue;
      const dx = ag.x - origin.x;
      const dz = ag.z - origin.z;
      const d = Math.hypot(dx, dz);
      const gap = bodyDistance(ag.sim, origin.x, origin.z);
      if (gap < range + 0.3 && (gap < 0.6 || (dx * dir.x + dz * dir.z) / Math.max(0.01, d) > 0.25)) {
        hitAny = true;
        this.ctx.onTrafficDamaged?.(ag, dmg * 0.45, heavy ? 5.0 : 3.2);
        this.ctx.particles.burst({ x: ag.x, y: 0.9, z: ag.z, count: 8, speedMax: 5, colorStart: 0xffd26a, colorEnd: 0xff6210, additive: true });
        this.ctx.onAddHeat(ag.isPolice ? 0.60 : 0.12, ag.isPolice, ag.isPolice ? 'ramCop' : 'nuisance');
      }
    }
    if (hitAny) this.ctx.onCameraShake(heavy ? 0.32 : 0.16);
  }

  /** Where a gunshot's tracer starts: the first-person view model's barrel tip when it is shown, else the shot's origin. */
  tracerStart(spec: WeaponSpec, origin: THREE.Vector3): THREE.Vector3 {
    if (!(this.fpRoot.visible && this.fpMesh)) return origin;
    this.fpRoot.updateWorldMatrix(true, false);
    return fpTracerAt.set(0, 0.035, -(spec.muzzleLen * 1.1 + 0.05)).applyMatrix4(this.fpRoot.matrixWorld);
  }

  private doGunShot(spec: WeaponSpec, origin: THREE.Vector3, dir: THREE.Vector3, driving: boolean): void {
    this.ctx.audio.playWeaponSfx(spec.id === 'shotgun' ? 'shotgun' : spec.id === 'smg' ? 'smg' : 'pistol');
    this.ctx.flashes.flash(origin.x + dir.x * 0.4, origin.y + dir.y * 0.4, origin.z + dir.z * 0.4, 0xffd27a, spec.id === 'shotgun' ? 2.4 : 1.6, 9, 0.08);
    if (this.ctx.fx) {
      // In first person, at the view model's barrel (the camera's child); else ahead of the hand.
      const kind = spec.id === 'shotgun' ? 'shotgun' : spec.id === 'smg' ? 'smg' : 'pistol';
      if (this.fpRoot.visible && this.fpMesh) {
        this.fpRoot.updateWorldMatrix(true, false);
        const m = fpMuzzleAt.set(0, 0.035, -(spec.muzzleLen * 1.1 + 0.05)).applyMatrix4(this.fpRoot.matrixWorld);
        this.ctx.fx.muzzle(kind, m.x, m.y, m.z, dir.x, dir.y, dir.z);
      } else this.ctx.fx.muzzle(kind, origin.x + dir.x * 0.45, origin.y + dir.y * 0.45, origin.z + dir.z * 0.45, dir.x, dir.y, dir.z);
    }
    else this.ctx.particles.burst({
      x: origin.x + dir.x * 0.45,
      y: origin.y + dir.y * 0.45,
      z: origin.z + dir.z * 0.45,
      count: spec.id === 'shotgun' ? 10 : 5,
      speedMax: 7,
      colorStart: 0xfff3c4,
      colorEnd: 0xff7b29,
      additive: true,
    });
    this.ctx.onCameraShake(spec.id === 'shotgun' ? 0.28 : spec.id === 'smg' ? 0.06 : 0.11);

    const spreadMult = driving ? 1.4 : 1.0;
    for (let pel = 0; pel < spec.pellets; pel++) {
      const s = spec.spread * spreadMult;
      const sx = dir.x + (Math.random() - 0.5) * s * 2;
      const sy = dir.y + (Math.random() - 0.5) * s * 1.1;
      const sz = dir.z + (Math.random() - 0.5) * s * 2;
      const len = Math.hypot(sx, sy, sz) || 1;
      const rx = sx / len, ry = sy / len, rz = sz / len;

      let hitDist = spec.range;
      let hitKind: 'none' | 'wall' | 'ped' | 'officer' | 'car' | 'police' | 'ownCar' | 'heli' = 'none';
      let hitPed: PedestrianAgent | null = null;
      let hitOff: CombatOfficerTarget | null = null;
      let hitPol: CombatPoliceTarget | null = null;
      let hitCar: TrafficAgent | null = null;

      // 1. Wall / building raycast (2D XZ)
      const hLen = Math.hypot(rx, rz);
      if (hLen > 0.05) {
        const wall = this.ctx.collision.raycast(origin.x, origin.z, rx / hLen, rz / hLen, spec.range * hLen);
        if (wall) {
          hitDist = Math.min(hitDist, wall.dist / hLen);
          hitKind = 'wall';
        }
      }
      // Ground plane hit if shooting downward
      if (ry < -0.02) {
        const tG = -origin.y / ry;
        if (tG > 0.3 && tG < hitDist) {
          hitDist = tG;
          hitKind = 'wall';
        }
      }

      // 2. Pedestrians
      for (const p of this.ctx.peds) {
        if ((p as { mode?: string }).mode === 'down') continue;
        const px = p.x - origin.x;
        const pz = p.z - origin.z;
        const proj = px * rx + pz * rz;
        if (proj < 0.4 || proj > hitDist) continue;
        const py = origin.y + ry * proj;
        if (py < 0 || py > 2.05) continue;
        const perp2 = (px - rx * proj) ** 2 + (pz - rz * proj) ** 2;
        if (perp2 < 0.65 * 0.65) {
          hitDist = proj;
          hitKind = 'ped';
          hitPed = p;
        }
      }

      // 2b. Deployed On-Foot Police Officers
      if (this.ctx.officers) {
        for (const off of this.ctx.officers) {
          if (!off.active || off.mode === 'down') continue;
          const px = off.x - origin.x;
          const pz = off.z - origin.z;
          const proj = px * rx + pz * rz;
          if (proj < 0.4 || proj > hitDist) continue;
          const py = origin.y + ry * proj;
          if (py < 0 || py > 2.05) continue;
          const perp2 = (px - rx * proj) ** 2 + (pz - rz * proj) ** 2;
          if (perp2 < 0.68 * 0.68) {
            hitDist = proj;
            hitKind = 'officer';
            hitOff = off;
          }
        }
      }

      // 3. Vehicles (6.6.1): police cars (and burnt-out ones), traffic (moving, parked, woken, wrecks) and the
      // player's car left standing, each by its real footprint and height (`rayHitVehicle`; was a 1.8 m circle round
      // its middle, which missed most of a bus, and a 2D projection that a pitched first-person or chase shot fooled).
      for (const pol of this.ctx.police) {
        if (pol.active === false && !pol.husk) continue;
        if (pol.phys) {
          const t = rayHitVehicle(origin.x, origin.y, origin.z, rx, ry, rz, pol.phys, hitDist);
          if (t > 0.5 && t < hitDist) {
            hitDist = t;
            hitKind = 'police';
            hitPol = pol;
          }
          continue;
        }
        const px = pol.pos.x - origin.x;
        const pz = pol.pos.z - origin.z;
        const proj = px * rx + pz * rz;
        if (proj < 0.5 || proj > hitDist) continue;
        const py = origin.y + ry * proj;
        if (py < -0.2 || py > 2.1) continue;
        const perp2 = (px - rx * proj) ** 2 + (pz - rz * proj) ** 2;
        if (perp2 < 1.9 * 1.9) {
          hitDist = proj;
          hitKind = 'police';
          hitPol = pol;
        }
      }
      for (const ag of this.ctx.traffic) {
        if (ag.away) continue;
        const t = rayHitVehicle(origin.x, origin.y, origin.z, rx, ry, rz, ag.sim, hitDist);
        if (t > 0.5 && t < hitDist) {
          hitDist = t;
          hitKind = 'car';
          hitCar = ag;
        }
      }
      const left = this.ctx.leftCar?.() ?? null;
      if (left) {
        const t = rayHitVehicle(origin.x, origin.y, origin.z, rx, ry, rz, left.sim, hitDist);
        if (t > 0.5 && t < hitDist) {
          hitDist = t;
          hitKind = 'ownCar';
        }
      }

      // 5. Police helicopter
      if (this.ctx.heliActive) {
        const hx = this.ctx.heliPos.x - origin.x;
        const hy = this.ctx.heliPos.y - origin.y;
        const hz = this.ctx.heliPos.z - origin.z;
        const proj = hx * rx + hy * ry + hz * rz;
        if (proj > 2 && proj < hitDist) {
          const perp2 = (hx - rx * proj) ** 2 + (hy - ry * proj) ** 2 + (hz - rz * proj) ** 2;
          if (perp2 < 3.4 * 3.4) {
            hitDist = proj;
            hitKind = 'heli';
          }
        }
      }

      const endX = origin.x + rx * hitDist;
      const endY = Math.max(0.05, origin.y + ry * hitDist);
      const endZ = origin.z + rz * hitDist;
      // In first person the tracer leaves the view model's barrel: from the eye it would run down the view axis
      // through the near plane and show as a pale wedge in the middle of the screen.
      const from = this.tracerStart(spec, origin);
      this.spawnTracer(from.x, from.y, from.z, endX, endY, endZ, spec.tracerColor, 0.075);

      if (pel === 0) this.ctx.onAddHeat(0.05, false, 'gunfire');

      if (hitKind === 'wall' && endY <= 0.14 && this.ctx.onWaterHit?.(endX, endZ)) {
        this.ctx.particles.burst({ x: endX, y: 0.15, z: endZ, count: 6, speedMax: 4.5, colorStart: 0xe6f6f9, colorEnd: 0x7cb8c9 });
      } else if (hitKind === 'wall') {
        this.ctx.particles.burst({ x: endX, y: endY, z: endZ, count: 5, speedMax: 5, colorStart: 0xffe49a, colorEnd: 0x94a3b8, additive: true });
        if (endY < 0.35) {
          this.ctx.decals.spawn({ kind: 'bullet', x: endX, y: 0.08, z: endZ, width: 0.32, length: 0.32, life: 24 });
        }
      } else if (hitKind === 'none' && ry < -0.01 && origin.y > 0) {
        const wt = -origin.y / ry;
        if (wt > 0.5 && wt <= hitDist) {
          const wx = origin.x + rx * wt, wz = origin.z + rz * wt;
          if (this.ctx.onWaterHit?.(wx, wz)) {
            this.ctx.particles.burst({ x: wx, y: 0.15, z: wz, count: 6, speedMax: 4.5, colorStart: 0xe6f6f9, colorEnd: 0x7cb8c9 });
          }
        }
      } else if (hitKind === 'ped' && hitPed) {
        this.ctx.particles.burst({ x: endX, y: endY, z: endZ, count: 8, speedMax: 6, colorStart: 0xff6b6b, colorEnd: 0xffc857, additive: true });
        this.ctx.onPedHit?.(hitPed, 4.0, spec.damage >= 50, spec.damage, spec.id === 'shotgun' ? 3.2 : 0, origin.x, origin.z, false, 'shot', endY);
        this.ctx.onAddHeat(0.30 / spec.pellets, false, 'assault');
      } else if (hitKind === 'officer' && hitOff) {
        this.ctx.particles.burst({ x: endX, y: endY, z: endZ, count: 9, speedMax: 6, colorStart: 0xff6b6b, colorEnd: 0xffc857, additive: true });
        this.ctx.onOfficerDamaged?.(hitOff, spec.damage, 0.3);
        this.ctx.onAddHeat(0.15 / spec.pellets, true, 'shootCop');
      } else if (hitKind === 'police' && hitPol) {
        this.vehicleHitFx(endX, endY, endZ, origin.x, origin.z);
        this.ctx.onPoliceDamaged?.(hitPol, spec.damage * VEHICLE_SHARE, this.tmpA.set(endX, endY, endZ));
        if (hitPol.active !== false) this.ctx.onAddHeat(0.15 / spec.pellets, true, 'shootCop');
      } else if (hitKind === 'car' && hitCar) {
        hitCar.speed = Math.max(0, hitCar.speed * 0.65);
        this.ctx.onTrafficDamaged?.(hitCar, spec.damage * VEHICLE_SHARE, 6.0);
        this.vehicleHitFx(endX, endY, endZ, origin.x, origin.z);
        this.ctx.onAddHeat((hitCar.isPolice ? 0.15 : 0.10) / spec.pellets, hitCar.isPolice, hitCar.isPolice ? 'shootCop' : 'nuisance');
      } else if (hitKind === 'ownCar') {
        this.ctx.onLeftCarDamaged?.(spec.damage * VEHICLE_SHARE);
        this.vehicleHitFx(endX, endY, endZ, origin.x, origin.z);
      } else if (hitKind === 'heli') {
        this.ctx.particles.burst({ x: endX, y: endY, z: endZ, count: 12, speedMax: 9, colorStart: 0xffd26a, colorEnd: 0xff4518, additive: true });
        this.ctx.onHeliDamaged?.(spec.damage);
        this.ctx.onAddHeat(0.15 / spec.pellets, true, 'shootCop');
      }
    }
  }

  /**
   * A bullet into a car (1:1 original `Effects.impact` for a vehicle): sparks thrown back toward the shooter, a hot
   * flare and a wisp of smoke where it struck. Its dents and smoke come from the damage it did (the car's own look).
   */
  private vehicleHitFx(x: number, y: number, z: number, fromX: number, fromZ: number): void {
    const dx = fromX - x, dz = fromZ - z;
    const d = Math.hypot(dx, dz) || 1;
    const bx = (dx / d) * 0.25, bz = (dz / d) * 0.25;
    if (this.ctx.fx) {
      this.ctx.fx.sparks(x + bx, y, z + bz, 1, dx / d, dz / d);
      this.ctx.fx.puff(x + bx, y, z + bz, 0.6, 0.45, 0.8);
      this.ctx.flashes.flash(x + bx, y, z + bz, 0xffd27a, 1.4, 5, 0.06);
      return;
    }
    this.ctx.particles.burst({ x: x + bx, y, z: z + bz, count: 7, speedMin: 5, speedMax: 13, upBias: 1.5, gravity: -14, lifeMin: 0.12, lifeMax: 0.3, sizeStart: 0.12, sizeEnd: 0.02, colorStart: 0xfff3c4, colorEnd: 0xff7b29, additive: true });
    this.ctx.particles.burst({ x: x + bx, y, z: z + bz, count: 2, speedMin: 0.3, speedMax: 1.2, upBias: 0.6, lifeMin: 0.6, lifeMax: 0.9, sizeStart: 0.35, sizeEnd: 1.2, colorStart: 0x9aa0a8, colorEnd: 0x5b6068 });
    this.ctx.flashes.flash(x + bx, y, z + bz, 0xffd27a, 1.4, 5, 0.06);
  }

  private doRocketLaunch(spec: WeaponSpec, origin: THREE.Vector3, dir: THREE.Vector3): void {
    this.ctx.audio.playWeaponSfx('rocket');
    this.ctx.onCameraShake(0.42);
    this.ctx.flashes.flash(origin.x, origin.y, origin.z, 0xff9f43, 2.6, 12, 0.14);
    // Backblast smoke behind launcher!
    if (this.ctx.fx) {
      this.ctx.fx.muzzle('rocket', origin.x, origin.y, origin.z, dir.x, dir.y, dir.z);
      for (let k = 0; k < 4; k++) this.ctx.fx.puff(origin.x - dir.x * (0.8 + k * 0.5), origin.y - dir.y * 0.4, origin.z - dir.z * (0.8 + k * 0.5), 1.1 + k * 0.3, 0.3, 1.6);
    } else this.ctx.particles.burst({
      x: origin.x - dir.x * 0.8,
      y: origin.y - dir.y * 0.4,
      z: origin.z - dir.z * 0.8,
      count: 14,
      speedMax: 6,
      colorStart: 0xffe0a3,
      colorEnd: 0x64748b,
      additive: false,
    });

    const rocketMesh = this.makeRocket();
    rocketMesh.position.copy(origin).addScaledVector(dir, 0.7);
    rocketMesh.lookAt(rocketMesh.position.clone().add(dir));
    this.ctx.scene.add(rocketMesh);

    this.projectiles.push({
      kind: 'rocket',
      mesh: rocketMesh,
      pos: rocketMesh.position.clone(),
      vel: dir.clone().multiplyScalar(28),
      fuse: spec.range / 28,
      age: 0,
    });
  }

  private doThrowProjectile(spec: WeaponSpec, origin: THREE.Vector3, dir: THREE.Vector3, throwDist?: number): void {
    this.ctx.audio.playWeaponSfx('throw');
    const mesh = this.makeThrown(spec);
    mesh.scale.setScalar(1.35);
    const startPos = origin.clone().addScaledVector(dir, 0.5);
    mesh.position.copy(startPos);
    this.ctx.scene.add(mesh);

    const speed = spec.id === 'charge' ? 14.5 : 17.5;
    const vel = dir.clone().multiplyScalar(speed);
    vel.y = Math.max(4.5, dir.y * speed + 5.8);
    if (throwDist !== undefined && Number.isFinite(throwDist)) {
      // Land `throwDist` metres out (ballistic arc under the 20 m/s² below, down to the 0.14 m ground line).
      const flat = Math.hypot(dir.x, dir.z) || 1;
      const drop = Math.max(0, startPos.y - 0.14);
      const t = (vel.y + Math.sqrt(vel.y * vel.y + 2 * 20.0 * drop)) / 20.0;
      const hSpeed = Math.max(0.5, Math.max(0, throwDist - 0.5) / t);
      vel.x = (dir.x / flat) * hSpeed;
      vel.z = (dir.z / flat) * hSpeed;
    }

    this.projectiles.push({
      kind: spec.id as 'grenade' | 'molotov' | 'smoke' | 'charge',
      mesh,
      pos: startPos,
      vel,
      fuse: spec.id === 'grenade' ? 2.0 : spec.id === 'smoke' ? 1.2 : 3.5,
      age: 0,
    });
  }

  private doAirHorn(spec: WeaponSpec, origin: THREE.Vector3, dir: THREE.Vector3): void {
    this.ctx.audio.playWeaponSfx('horn');
    this.ctx.onCameraShake(0.22);
    for (let i = 0; i < 3; i++) {
      this.spawnRingWave(origin.x + dir.x * (1.2 + i * 1.4), origin.z + dir.z * (1.2 + i * 1.4), 0x38e8ff, 4.5 + i * 2.5, 0.42 + i * 0.1);
    }
    let affected = 0;
    for (const p of this.ctx.peds) {
      if ((p as { mode?: string }).mode === 'down') continue;
      const dx = p.x - origin.x;
      const dz = p.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d < spec.range && (dx * dir.x + dz * dir.z) / Math.max(0.01, d) > 0.72) {
        this.ctx.onPedHit?.(p, 3.2, false, 5, 4.2, origin.x, origin.z, false, 'horn');
        affected++;
      }
    }
    for (const ag of this.ctx.traffic) {
      const dx = ag.x - origin.x;
      const dz = ag.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d < spec.range && (dx * dir.x + dz * dir.z) / Math.max(0.01, d) > 0.72) {
        ag.speed *= 0.15;
        ag.braking = true;
        affected++;
      }
    }
    if (affected > 0) this.ctx.onToast(`📣 AIR HORN blasted ${affected} nearby!`);
  }

  private doTaser(spec: WeaponSpec, origin: THREE.Vector3, dir: THREE.Vector3): void {
    this.ctx.audio.playWeaponSfx('taser');
    let bestDist = spec.range;
    let targetPed: PedestrianAgent | null = null;
    for (const p of this.ctx.peds) {
      if ((p as { mode?: string }).mode === 'down') continue;
      const dx = p.x - origin.x;
      const dz = p.z - origin.z;
      const proj = dx * dir.x + dz * dir.z;
      if (proj < 0.4 || proj > bestDist) continue;
      const perp2 = (dx - dir.x * proj) ** 2 + (dz - dir.z * proj) ** 2;
      if (perp2 < 0.85 * 0.85) {
        bestDist = proj;
        targetPed = p;
      }
    }
    const endX = targetPed ? targetPed.x : origin.x + dir.x * bestDist;
    const endY = targetPed ? 1.15 : Math.max(0.3, origin.y + dir.y * bestDist);
    const endZ = targetPed ? targetPed.z : origin.z + dir.z * bestDist;

    // Twin crackling cyan-white taser arcs!
    this.spawnTracer(origin.x, origin.y + 0.04, origin.z, endX + 0.08, endY + 0.08, endZ, 0x67e8f9, 0.35);
    this.spawnTracer(origin.x, origin.y - 0.04, origin.z, endX - 0.08, endY - 0.08, endZ, 0xe0f2fe, 0.35);
    this.ctx.flashes.flash(endX, endY, endZ, 0x38bdf8, 2.2, 8, 0.18, 'electric');
    this.ctx.particles.burst({ x: endX, y: endY, z: endZ, count: 16, speedMax: 6, colorStart: 0xe0f2fe, colorEnd: 0x0284c7, additive: true });

    if (targetPed) {
      this.ctx.onPedHit?.(targetPed, 4.0, false, 15, 2.2, origin.x, origin.z, false, 'taser');
      this.ctx.onToast('⚡ TASER STUNNED TARGET (4s)!');
      if (!(targetPed as { suspect?: boolean }).suspect) {
        this.ctx.onAddHeat(0.30, false, 'assault');
      }
    } else if (this.ctx.officers) {
      for (const off of this.ctx.officers) {
        if (!off.active || off.mode === 'down') continue;
        if (Math.hypot(off.x - endX, off.z - endZ) < 1.6) {
          this.ctx.onOfficerDamaged?.(off, 0, 4.0);
          this.ctx.onToast('⚡ TASER STUNNED OFFICER (4s)!');
          this.ctx.onAddHeat(0.60, true, 'shootCop');
          break;
        }
      }
    }
  }

  /**
   * Lay a stinger (1:1 original `Combat.layStinger` / `dropStinger`): on foot it lands where thrown (`dist` m out);
   * in a car it drops DROP_BEHIND m behind the back bumper. Square across the road it lands on (`stingerAcross`),
   * else square to the throw or the car.
   */
  private doDeployStinger(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    driving: boolean,
    carPos?: THREE.Vector3,
    carYaw?: number,
    carReach = 2.4,
    dist = 8,
  ): void {
    this.ctx.audio.playWeaponSfx('throw');
    let sx = origin.x + dir.x * dist;
    let sz = origin.z + dir.z * dist;
    let dx = dir.x;
    let dz = dir.z;
    if (driving && carPos && carYaw !== undefined) {
      const back = carReach + DROP_BEHIND;
      sx = carPos.x - Math.sin(carYaw) * back;
      sz = carPos.z - Math.cos(carYaw) * back;
      dx = Math.sin(carYaw);
      dz = Math.cos(carYaw);
    }
    const at = stingerAcross(sx, sz, dx, dz, this.stingerAt, this.ctx.stingerRoads ?? null);
    this.stingers.lay(at, true);
    this.ctx.onToast(driving ? '🔺 STINGER DROPPED ACROSS THE ROAD!' : '🔺 STINGER LAID ACROSS THE ROAD!');
  }

  /** The strips' meshes (one each, pooled), unrolling from their middle as they land (original `stingerLook`). */
  private syncStingerMeshes(): void {
    const list = this.stingers.list;
    for (let i = 0; i < list.length; i++) {
      let g = this.stingerMeshes[i];
      if (!g) {
        g = this.stingerMeshes[i] = this.makeStinger();
        g.visible = false;
        g.userData.noPrewarm = true;
        this.ctx.scene.add(g);
      }
      const st = list[i];
      g.visible = st.alive;
      if (!st.alive) continue;
      g.position.set(st.x, 0, st.z);
      // Local +X along the strip.
      g.rotation.set(0, Math.atan2(-st.az, st.ax), 0);
      g.scale.set(Math.max(0.02, Math.min(1, st.age / STINGER_UNROLL)) * (STINGER_LENGTH / STINGER_MESH_LENGTH), 1, 1);
    }
  }

  /** Molotov fires burning now, with their reach (the game burns cars and the player in them). */
  getFires(): readonly FireView[] {
    const views = this.fireViews;
    while (views.length < this.firePatches.length) views.push({ x: 0, z: 0, reach: 0, byPlayer: true });
    this.fireOut.length = 0;
    for (let i = 0; i < this.firePatches.length; i++) {
      const fp = this.firePatches[i];
      const v = views[i];
      v.x = fp.x;
      v.z = fp.z;
      v.reach = fireReach(FIRE_RADIUS, fp.age);
      this.fireOut.push(v);
    }
    return this.fireOut;
  }

  private spawnTracer(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, color: number, maxLife: number): void {
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return;
    const { mesh, mat } = this.makeTracer(color);
    mesh.position.set((x1 + x2) * 0.5, (y1 + y2) * 0.5, (z1 + z2) * 0.5);
    mesh.scale.set(1, 1, len);
    mesh.lookAt(x2, y2, z2);
    this.ctx.scene.add(mesh);
    this.tracers.push({ mesh, mat, life: maxLife, maxLife });
  }

  private spawnRingWave(x: number, z: number, color: number, maxRadius: number, maxAge: number): void {
    const { mesh, mat } = this.makeRing(color);
    mesh.position.set(x, 0.25, z);
    mesh.scale.setScalar(0.5);
    this.ctx.scene.add(mesh);
    this.ringWaves.push({ mesh, mat, age: 0, maxAge, maxRadius });
  }

  /**
   * A blast of `kind` (1:1 original `BLASTS`: grenade 8 m, rocket 10 m) at `center`: the fireball, the crowd, officers
   * and the helicopter here; the cars and the player through `onBlast`.
   */
  private explode(center: THREE.Vector3, kind: BlastKind, flashHex: number): void {
    const radius = BLASTS[kind].radius;
    this.ctx.audio.playWeaponSfx('explosion', center.x, center.z);
    this.ctx.onCameraShake(0.65);
    this.ctx.flashes.flash(center.x, center.y + 1.1, center.z, flashHex, 3.2, 22, 0.35, 'fire');
    if (this.ctx.fx) {
      // 6.9.0: fireball, shockwave, sparks, soot, scraps and smoke on the effects layer.
      this.ctx.fx.blast(kind, center.x, Math.max(0, center.y - 0.14), center.z, radius);
    } else {
      this.ctx.particles.burst({ x: center.x, y: center.y + 0.8, z: center.z, count: 44, speedMax: 15, colorStart: 0xfff0a0, colorEnd: 0xff3b14, additive: true });
      this.ctx.particles.burst({ x: center.x, y: center.y + 1.0, z: center.z, count: 22, speedMax: 6, colorStart: 0x475569, colorEnd: 0x1e293b, additive: false });
      this.ctx.debris.spawnExplosion({ x: center.x, y: center.y + 0.6, z: center.z, count: 22, speedMin: 6, speedMax: 18, color: 0xff9f43 });
      this.spawnRingWave(center.x, center.z, 0xff9f43, radius, 0.45);
    }
    this.ctx.decals.spawn({ kind: 'scorch', x: center.x, y: 0.08, z: center.z, width: radius * 0.7, length: radius * 0.7, life: 45 });
    this.blastPeople(center.x, center.z, kind, true);
    this.ctx.onBlast?.(kind, center.x, center.z, true);
  }

  /**
   * The people a blast of `kind` at (x, z) reaches (1:1 original: `pedDamage` falling off to 0 at the radius), the
   * officers too, the helicopter within radius + 4.5 m (`carDamage` × 1.3). The player's blasts add heat. Returns
   * whether it reached anyone.
   */
  blastPeople(x: number, z: number, kind: BlastKind, byPlayer: boolean): boolean {
    const b = BLASTS[kind];
    const radius = b.radius;
    let hitSomething = false;
    for (const p of this.ctx.peds) {
      if ((p as { mode?: string }).mode === 'down') continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < radius) {
        hitSomething = true;
        const dmg = blastFalloff(d, radius, b.pedDamage);
        this.ctx.onPedHit?.(p, 5.0, dmg > 50, dmg, 4.8 * (1 - d / radius) + 1.5, x, z, false, 'blast', undefined, byPlayer);
      }
    }
    let hitPolice = false;
    if (this.ctx.officers) {
      for (const off of this.ctx.officers) {
        if (!off.active || off.mode === 'down') continue;
        const d = Math.hypot(off.x - x, off.z - z);
        if (d < radius) {
          hitSomething = true;
          hitPolice = true;
          this.ctx.onOfficerDamaged?.(off, blastFalloff(d, radius, b.pedDamage), 3.0, byPlayer);
        }
      }
    }
    if (this.ctx.heliActive && Math.hypot(this.ctx.heliPos.x - x, this.ctx.heliPos.y - 1, this.ctx.heliPos.z - z) < radius + 4.5) {
      hitSomething = true;
      hitPolice = true;
      this.ctx.onHeliDamaged?.(b.carDamage * 1.3);
    }
    for (const pol of this.ctx.police) {
      if (pol.active !== false && Math.hypot(pol.pos.x - x, pol.pos.z - z) < radius) hitPolice = true;
    }
    if (byPlayer) this.ctx.onAddHeat(hitSomething ? 0.85 : 0.60, hitPolice, hitPolice ? 'shootCop' : 'explosion');
    return hitSomething;
  }

  private plantStickyCharge(pos: THREE.Vector3): void {
    // Check if near a police cruiser or traffic car to stick directly onto its body!
    let trafficRef: TrafficAgent | null = null;
    let policeRef: CombatPoliceTarget | null = null;
    const localOff = new THREE.Vector3();

    for (const pol of this.ctx.police) {
      if (Math.hypot(pol.pos.x - pos.x, pol.pos.z - pos.z) < 2.8) {
        policeRef = pol;
        localOff.set(0, 1.05, 0);
        break;
      }
    }
    if (!policeRef) {
      for (const ag of this.ctx.traffic) {
        if (Math.hypot(ag.x - pos.x, ag.z - pos.z) < 2.6) {
          trafficRef = ag;
          localOff.set(0, 1.05, 0);
          break;
        }
      }
    }

    const { g, ledMat } = this.makeCharge();
    g.position.copy(pos);
    g.position.y = Math.max(0.08, pos.y);
    this.ctx.scene.add(g);

    if (this.stuckCharges.length >= 3) {
      const old = this.stuckCharges.shift()!;
      old.mesh.removeFromParent();
    }
    this.stuckCharges.push({ mesh: g, ledMat, pos: g.position.clone(), trafficRef, policeRef, localOff });
    this.ctx.audio.playImpact(0.45);
    this.ctx.onToast(
      policeRef || trafficRef
        ? `🧨 STICKY C4 ATTACHED TO VEHICLE (${this.stuckCharges.length}) — press G / BOOM!`
        : `🧨 STICKY C4 PLANTED (${this.stuckCharges.length}) — press G / BOOM to detonate!`,
    );
  }

  /** Step all projectiles, fire patches, smoke clouds, stingers, sticky charges, and tracers. */
  update(dt: number, simTime: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.sinceShot += dt;
    this.fpRecoil = Math.max(0, this.fpRecoil - dt * 5.5);
    if (this.hideHeldTimer > 0) {
      this.hideHeldTimer = Math.max(0, this.hideHeldTimer - dt);
    }
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0) this.comboStep = 0;
    }

    if (this.heldMesh) {
      this.heldMesh.visible = this.hideHeldTimer <= 0;
    }
    if (this.fpMesh) {
      const bob = Math.sin(simTime * 3.2) * 0.006;
      this.fpRoot.position.set(0.28, -0.24 + bob + this.fpRecoil * 0.04, -0.52 + this.fpRecoil * 0.08);
      this.fpRoot.rotation.set(this.fpRecoil * 0.24, 0, 0);
    }

    // 1. Tracers fade
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.mesh.removeFromParent();
        tr.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.mat.opacity = (tr.life / tr.maxLife) * 0.92;
      }
    }

    // 2. Acoustic / shockwave rings
    for (let i = this.ringWaves.length - 1; i >= 0; i--) {
      const rw = this.ringWaves[i];
      rw.age += dt;
      if (rw.age >= rw.maxAge) {
        rw.mesh.removeFromParent();
        rw.mat.dispose();
        this.ringWaves.splice(i, 1);
      } else {
        const u = rw.age / rw.maxAge;
        rw.mesh.scale.setScalar(0.5 + u * rw.maxRadius);
        rw.mat.opacity = (1 - u) * 0.8;
      }
    }

    // 3. Flying / arcing projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.age += dt;
      pr.fuse -= dt;

      if (pr.kind === 'rocket') {
        pr.pos.addScaledVector(pr.vel, dt);
        pr.mesh.position.copy(pr.pos);
        // Smoke trail
        if (this.ctx.fx) {
          if (Math.random() < 0.7) this.ctx.fx.puff(pr.pos.x, pr.pos.y, pr.pos.z, 0.8, 0.3, 0.9);
        } else if (Math.random() < 0.7) {
          this.ctx.particles.emit({
            x: pr.pos.x, y: pr.pos.y, z: pr.pos.z,
            vx: (Math.random() - 0.5) * 0.8, vy: 0.6, vz: (Math.random() - 0.5) * 0.8,
            sizeStart: 0.45, sizeEnd: 1.5, life: 0.55,
            colorStart: 0xffe49a, colorEnd: 0x64748b, additive: false,
          });
        }
        const hitWall = this.ctx.collision.resolveCircle(pr.pos.x, pr.pos.z, 0.45).hit || pr.pos.y <= 0.15;
        let hitTarget = hitWall || pr.fuse <= 0;
        if (!hitTarget && pr.age > 0.08) {
          // 6.6.1: against each car's real body and height (a bus's end, not 2 m round its middle).
          for (const pol of this.ctx.police) {
            if (pol.active === false && !pol.husk) continue;
            const near = pol.phys ? bodyDistance(pol.phys, pr.pos.x, pr.pos.z) < 0.35 && pr.pos.y < vehicleHeight(pol.phys.body ?? VEHICLE_FALLBACK_BODY) + 0.2 : Math.hypot(pol.pos.x - pr.pos.x, pol.pos.z - pr.pos.z) < 2.2 && pr.pos.y < 2.4;
            if (near) { hitTarget = true; break; }
          }
          if (!hitTarget) {
            for (const ag of this.ctx.traffic) {
              if (!ag.away && bodyDistance(ag.sim, pr.pos.x, pr.pos.z) < 0.35 && pr.pos.y < vehicleHeight(ag.sim.body ?? VEHICLE_FALLBACK_BODY) + 0.2) { hitTarget = true; break; }
            }
          }
          const left = this.ctx.leftCar?.() ?? null;
          if (!hitTarget && left && bodyDistance(left.sim, pr.pos.x, pr.pos.z) < 0.35 && pr.pos.y < vehicleHeight(left.sim.body ?? VEHICLE_FALLBACK_BODY) + 0.2) hitTarget = true;
          if (!hitTarget && this.ctx.heliActive && pr.pos.distanceTo(this.ctx.heliPos) < 4.5) {
            hitTarget = true;
          }
        }
        if (hitTarget) {
          pr.mesh.removeFromParent();
          this.projectiles.splice(i, 1);
          this.explode(pr.pos, 'rocket', 0xff7b1a);
        }
        continue;
      }

      // Thrown ballistic arc (grenade, molotov, smoke, sticky charge)
      pr.vel.y -= 20.0 * dt;
      pr.pos.addScaledVector(pr.vel, dt);
      pr.mesh.position.copy(pr.pos);
      pr.mesh.rotation.x += dt * 7;
      pr.mesh.rotation.z += dt * 5;

      const wallRes = this.ctx.collision.resolveCircle(pr.pos.x, pr.pos.z, 0.25);
      if (wallRes.hit) {
        pr.pos.x = wallRes.x;
        pr.pos.z = wallRes.z;
        pr.vel.x *= -0.35;
        pr.vel.z *= -0.35;
      }

      const hitGround = pr.pos.y <= 0.14;
      if (hitGround) {
        pr.pos.y = 0.14;
        if (pr.kind === 'molotov') {
          pr.mesh.removeFromParent();
          this.projectiles.splice(i, 1);
          this.ctx.audio.playWeaponSfx('explosion', pr.pos.x, pr.pos.z);
          this.ctx.flashes.flash(pr.pos.x, 0.8, pr.pos.z, 0xff6b1a, 2.5, 14, 0.25, 'fire');
          this.ctx.decals.spawn({ kind: 'scorch', x: pr.pos.x, y: 0.08, z: pr.pos.z, width: 5.5, length: 5.5, life: 22 });
          this.firePatches.push({ x: pr.pos.x, z: pr.pos.z, life: FIRE_LIFE, age: 0, tick: 0, lightTimer: 0 });
          this.ctx.onAddHeat(0.6);
          continue;
        }
        if (pr.kind === 'charge') {
          pr.mesh.removeFromParent();
          this.projectiles.splice(i, 1);
          this.plantStickyCharge(pr.pos);
          continue;
        }
        // Bounce grenade / smoke canister
        pr.vel.y = Math.abs(pr.vel.y) * 0.32;
        pr.vel.x *= 0.58;
        pr.vel.z *= 0.58;
      }

      // Sticky charge also sticks directly to cars in mid-air!
      if (pr.kind === 'charge' && pr.pos.y < 1.85) {
        let hitCar = false;
        for (const pol of this.ctx.police) {
          if (Math.hypot(pol.pos.x - pr.pos.x, pol.pos.z - pr.pos.z) < 2.2) { hitCar = true; break; }
        }
        if (!hitCar) {
          for (const ag of this.ctx.traffic) {
            if (Math.hypot(ag.x - pr.pos.x, ag.z - pr.pos.z) < 2.1) { hitCar = true; break; }
          }
        }
        if (hitCar) {
          pr.mesh.removeFromParent();
          this.projectiles.splice(i, 1);
          this.plantStickyCharge(pr.pos);
          continue;
        }
      }

      if (pr.fuse <= 0) {
        pr.mesh.removeFromParent();
        this.projectiles.splice(i, 1);
        if (pr.kind === 'grenade') {
          this.explode(pr.pos, 'grenade', 0xff6b22);
        } else if (pr.kind === 'smoke') {
          this.ctx.audio.playWeaponSfx('throw');
          this.smokeClouds.push({ x: pr.pos.x, z: pr.pos.z, life: 10.5, maxLife: 10.5, emitTimer: 0 });
          this.ctx.fx?.smokeCloud(pr.pos.x, pr.pos.z, 10.5);
          this.ctx.onToast('💨 SMOKE SCREEN DEPLOYED — breaks cop line of sight!');
        } else if (pr.kind === 'charge') {
          this.plantStickyCharge(pr.pos);
        }
      }
    }

    // 4. Molotov Fire Patches
    for (let i = this.firePatches.length - 1; i >= 0; i--) {
      const fp = this.firePatches[i];
      fp.life -= dt;
      fp.age += dt;
      fp.tick -= dt;
      fp.lightTimer -= dt;
      if (fp.life <= 0) {
        this.firePatches.splice(i, 1);
        continue;
      }
      if (fp.lightTimer <= 0) {
        fp.lightTimer = 0.14;
        this.ctx.flashes.flash(fp.x, 0.9, fp.z, 0xff6b1a, 1.5, 10, 0.18, 'fire');
      }
      if (this.ctx.fx) {
        this.ctx.fx.firePool(fp, fp.x, fp.z, fireReach(FIRE_RADIUS, fp.age), fp.life);
      } else if (Math.random() < 0.75) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 2.8;
        this.ctx.particles.emit({
          x: fp.x + Math.cos(a) * r,
          y: 0.18,
          z: fp.z + Math.sin(a) * r,
          vx: (Math.random() - 0.5) * 0.7,
          vy: 2.2 + Math.random() * 1.8,
          vz: (Math.random() - 0.5) * 0.7,
          sizeStart: 0.75,
          sizeEnd: 1.9,
          life: 0.65,
          colorStart: 0xffe066,
          colorEnd: 0xff3b0a,
          additive: true,
        });
      }
      if (fp.tick <= 0) {
        fp.tick = 0.35;
        // The fuel spreads out quickly (1:1 original `stepFires`); cars and the player in it burn through `getFires`.
        const reach = fireReach(FIRE_RADIUS, fp.age);
        for (const p of this.ctx.peds) {
          if (Math.hypot(p.x - fp.x, p.z - fp.z) < reach) {
            this.ctx.onPedHit?.(p, 3.0, false, 18, 0, fp.x, fp.z, true, 'fire');
          }
        }
      }
    }

    this.ctx.fx?.endFirePools();

    // 5. Smoke Grenade Clouds (billowy soft Gaussian smoke!)
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const sc = this.smokeClouds[i];
      sc.life -= dt;
      sc.emitTimer -= dt;
      if (sc.life <= 0) {
        this.smokeClouds.splice(i, 1);
        continue;
      }
      if (sc.emitTimer <= 0 && !this.ctx.fx) {
        sc.emitTimer = 0.08;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 4.2;
        this.ctx.particles.emit({
          x: sc.x + Math.cos(a) * r,
          y: 0.6 + Math.random() * 1.4,
          z: sc.z + Math.sin(a) * r,
          vx: (Math.random() - 0.5) * 1.1,
          vy: 0.8 + Math.random() * 0.9,
          vz: (Math.random() - 0.5) * 1.1,
          sizeStart: 2.2,
          sizeEnd: 5.5,
          life: 1.9,
          colorStart: 0xcbd5e1,
          colorEnd: 0x94a3b8,
          additive: false,
        });
      }
      // Confuse cops & stall traffic inside smoke!
      for (const pol of this.ctx.police) {
        if (Math.hypot(pol.pos.x - sc.x, pol.pos.z - sc.z) < 6.8) {
          pol.speed *= Math.exp(-dt * 4);
        }
      }
      for (const ag of this.ctx.traffic) {
        if (Math.hypot(ag.x - sc.x, ag.z - sc.z) < 6.5) {
          ag.speed *= Math.exp(-dt * 4);
          ag.braking = true;
        }
      }
    }

    // 6. Stinger Spike Strips (1:1 original: they age out after 40 s; the game bursts the tyres that cross them)
    this.stingers.step(dt);
    this.syncStingerMeshes();

    // 7. Planted Sticky Charges (track vehicle position + blink red LED!)
    const blink = Math.sin(simTime * 14) > 0;
    for (const ch of this.stuckCharges) {
      if (ch.policeRef) {
        ch.pos.set(ch.policeRef.pos.x, ch.localOff.y, ch.policeRef.pos.z);
        ch.mesh.position.copy(ch.pos);
        ch.mesh.rotation.y = ch.policeRef.yaw;
      } else if (ch.trafficRef) {
        ch.pos.set(ch.trafficRef.x, ch.localOff.y, ch.trafficRef.z);
        ch.mesh.position.copy(ch.pos);
        ch.mesh.rotation.y = ch.trafficRef.yaw;
      }
      ch.ledMat.color.setHex(blink ? 0xff2e55 : 0x550816);
    }
  }
}
