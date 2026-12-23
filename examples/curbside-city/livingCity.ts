/**
 * Curbside Autonomous "City Life" NPC Street Scenes (burst hydrants geyser through `streetDamage.ts`, v6.6.0),
 * Multi-Map Biomes (City, Low Key Island, Northridge Valley, Test Lake) & Offshore GLB Shark
 * (`examples/curbside-city/livingCity.ts` — Phase 5 `v4.9.0`).
 *
 * Replaces placeholder wireframe incident markers with real physical NPC-acted street scenes
 * borrowing live `TrafficAgent`s and `SidewalkPed`s (`0` extra character/vehicle batches!):
 *  - Ambulances, fire engines, tow trucks and patrol cars (`cityServices.ts`)
 *  - City Bus Stops, Ice Cream Van Chime Queues & Bin Day Garbage Loaders
 *  - NPC-vs-NPC Police Chases (ram suspect for Citizen's Arrest!)
 *  - Muggings with Red Suspect Ring & Recoverable Amber Bag (Have-a-Go Hero!)
 *  - Street Buskers with Onlooker Arc & Parabolic Glinting Tossed Gold Coins
 *  - Fender-Bender Breakdowns, Nightlife Street Races, Joggers, Night Phone Zombies & Supercar Photographers!
 */
import * as THREE from 'three/webgpu';
import {
  ENGINE_VERSION,
  type ParticleSystem,
} from '../../src/index';
import {
  OffshorePredatorSystem,
  type SidewalkCrowdSim,
  type SidewalkPed,
  type RoadGraph,
  type TrafficAgent,
  type TrafficSystem,
} from '../../src/kits/urban/index';
import {
  type CharacterModel,
  type Outfit as CharacterOutfit,
} from '../../src/kits/characters/index';
import {
  type DynamicFlashLights,
} from '../../src/kits/stylized/index';
import { CrestOcean, type OceanUniforms } from '../../src/webgpu/water/ocean';
import { CityServices, walkTo } from './cityServices';
import { FootLife, runOff } from './footLife';
import { ROOM_TO_PASS, VERGE } from './laneTrack';
import { PlaceLife, type LifePlace } from './placeLife';
import { StreetRows, type StreetRow } from './streetRows';
import { SHARK_GLB, SHARK_NODE, SHARK_WATERS } from './wildlifeProfile';

export type CurbsideMapId = 'city' | 'lowkey' | 'northridge' | 'testlake' | 'sterling';

export interface CurbsideMapMeta {
  id: CurbsideMapId;
  name: string;
  tagline: string;
  defaultHour: number;
  hasWater: boolean;
  waterLevel: number;
  hasSnow: boolean;
  hasShark: boolean;
  crossingTo?: { targetMap: CurbsideMapId; label: string; x: number; z: number }[];
}

export const CURBSIDE_MAPS: Readonly<Record<CurbsideMapId, CurbsideMapMeta>> = {
  city: {
    id: 'city',
    name: 'THE CITY',
    tagline: '5 districts · 1,405 buildings · KEEP IT LOUD (12) + Night Shift (13)',
    defaultHour: 15.2,
    hasWater: false,
    waterLevel: -2.2,
    hasSnow: false,
    hasShark: false,
    crossingTo: [
      { targetMap: 'lowkey', label: 'Causeway to LOW KEY ISLAND', x: 460, z: 224 },
      { targetMap: 'northridge', label: 'Highway to NORTHRIDGE VALLEY', x: -450, z: -220 },
    ],
  },
  lowkey: {
    id: 'lowkey',
    name: 'LOW KEY',
    tagline: 'Sunlit tropical island · marina, lighthouse, shark & RICO’s 3 jobs',
    defaultHour: 15.8,
    hasWater: true,
    waterLevel: -0.35,
    hasSnow: false,
    hasShark: true,
    crossingTo: [
      { targetMap: 'city', label: 'Causeway back to THE CITY', x: -240, z: 0 },
    ],
  },
  northridge: {
    id: 'northridge',
    name: 'NORTHRIDGE',
    tagline: 'Alpine mountain valley · ski lodge, quarry, wildlife & MAVIS’s 3 jobs',
    defaultHour: 13.5,
    hasWater: true,
    waterLevel: -1.4,
    hasSnow: true,
    hasShark: false,
    crossingTo: [
      { targetMap: 'city', label: 'Tunnel back to THE CITY', x: 240, z: 0 },
    ],
  },
  sterling: {
    id: 'sterling', name: 'PORT STERLING', tagline: 'Twin spans · the container port & Nell’s 2 jobs',
    defaultHour: 17.9, hasWater: true, waterLevel: -0.35, hasSnow: false, hasShark: false,
  },
  testlake: {
    id: 'testlake',
    name: 'TEST LAKE',
    tagline: 'Lakeside bridge, overpass deck & driving sandbox',
    defaultHour: 16.4,
    hasWater: true,
    waterLevel: -0.25,
    hasSnow: false,
    hasShark: false,
    crossingTo: [
      { targetMap: 'city', label: 'Return to THE CITY', x: 0, z: -120 },
    ],
  },
};

export interface CitizenProfile {
  id: number;
  name: string;
  job: string;
  district: string;
  attitude: number;
  temper?: string;
  colorHex?: number;
  homeX?: number;
  homeZ?: number;
}

export class TownsfolkDirector {
  readonly roster: CitizenProfile[] = [];
  activeBark: { speaker: string; text: string; timer: number } | null = null;
  constructor(seed = 1337, count = 180) {
    const first = ['Doreen', 'Lionel', 'Vex', 'Manny', 'Todd', 'Rico', 'Mavis', 'Deacon', 'Tuna', 'Sable'];
    const last = ['Kerb', 'Vance', 'Holloway', 'Mercer', 'Lull', 'Pike', 'Clamp', 'Baxter', 'Vega', 'Storm'];
    const jobs = ['Paramedic', 'Firefighter', 'Barista', 'Busker', 'Mechanic', 'Courier'];
    const districts = ['Glass Heights', 'Cobble Row', 'Neon Mile', 'Rustwater Docks', 'Maple Flats'];
    for (let i = 0; i < count; i++) {
      const h = (seed * 31 + i * 97) >>> 0;
      this.roster.push({
        id: i,
        name: `${first[h % first.length]} ${last[(h >> 5) % last.length]}`,
        job: jobs[(h >> 9) % jobs.length],
        district: districts[i % districts.length],
        attitude: 0,
        homeX: (h % 600) - 300,
        homeZ: ((h >> 4) % 600) - 300,
      });
    }
  }
  getCitizen(pedIdx: number): CitizenProfile {
    return this.roster[Math.abs(pedIdx) % this.roster.length];
  }
  triggerBark(pedIdx: number, panic: boolean): void {
    const c = this.getCitizen(pedIdx);
    this.activeBark = { speaker: `${c.name} (${c.job})`, text: panic ? 'WATCH IT!!' : 'Keep it loud, friend!', timer: 3.2 };
  }
  step(dt: number): void {
    if (this.activeBark) {
      this.activeBark.timer -= dt;
      if (this.activeBark.timer <= 0) this.activeBark = null;
    }
  }
}

export type CitySceneKind =
  | 'medics'
  | 'fire_call'
  | 'tow'
  | 'patrol'
  | 'mugging'
  | 'chase'
  | 'busker'
  | 'ice_cream'
  | 'bus_stop'
  | 'bin_day'
  | 'breakdown'
  | 'crash'
  | 'road_rage'
  | 'street_fight'
  | 'foot_patrol'
  | 'shoplifter'
  | 'pickpocket'
  | 'road_works'
  | 'delivery'
  | 'plough'
  | 'hunters'
  | 'street_race';

/** How often each street scene may come round, s, and whether a mountain valley (Northridge) has it at all. */
const AMBIENT: ReadonlyArray<{ kind: CitySceneKind; every: number; weight: number; mountain: boolean; only?: CurbsideMapId; snow?: boolean; when?: (hour: number) => boolean }> = [
  { kind: 'mugging', every: 95, weight: 1, mountain: false },
  { kind: 'chase', every: 110, weight: 1, mountain: true },
  { kind: 'breakdown', every: 80, weight: 1, mountain: true },
  { kind: 'crash', every: 100, weight: 1.2, mountain: true },
  { kind: 'road_rage', every: 140, weight: 1.2, mountain: true },
  { kind: 'street_fight', every: 130, weight: 1, mountain: true },
  { kind: 'foot_patrol', every: 150, weight: 1, mountain: false },
  { kind: 'shoplifter', every: 170, weight: 0.8, mountain: false, when: (h) => h > 9 && h < 21 },
  { kind: 'pickpocket', every: 240, weight: 0.7, mountain: false },
  { kind: 'road_works', every: 200, weight: 0.9, mountain: true, when: (h) => h > 7 && h < 18 },
  { kind: 'delivery', every: 90, weight: 1, mountain: true, when: (h) => h > 7 && h < 21 },
  { kind: 'plough', every: 45, weight: 3, mountain: true, only: 'northridge', snow: true },
  { kind: 'hunters', every: 200, weight: 1.2, mountain: true, only: 'northridge', when: (h) => h > 6.5 && h < 17.5 },
  { kind: 'busker', every: 75, weight: 0.9, mountain: false, when: (h) => h > 8 && h < 23 },
  { kind: 'ice_cream', every: 100, weight: 0.6, mountain: false, when: (h) => h > 10 && h < 21.5 },
  { kind: 'bus_stop', every: 60, weight: 0.8, mountain: false },
  { kind: 'bin_day', every: 120, weight: 0.5, mountain: false, when: (h) => h > 5 && h < 14 },
  { kind: 'street_race', every: 150, weight: 1, mountain: true, when: (h) => h >= 20 || h < 5 },
];
/** These go on in the background: they don't keep anything else from happening. */
const BACKGROUND: ReadonlySet<CitySceneKind> = new Set(['foot_patrol', 'pickpocket', 'plough', 'hunters', 'road_works']);
/** A chased driver gives up after this long, s: pulls over, and is arrested. */
const CHASE_SECONDS = 17;
/** Of the crowd's walking pace: a jogger, and somebody reading their phone. */
const JOG_PACE = 1.6;
const PHONE_PACE = 0.42;
/** Never borrowed to be somebody's car. */
const SPECIAL: ReadonlySet<string> = new Set(['ambulance', 'firetruck', 'tow_truck', 'bus', 'garbage_truck', 'ice_cream_van', 'logging_truck', 'snowplough']);

export interface ActiveCityScene {
  id: string;
  kind: CitySceneKind;
  title: string;
  x: number;
  z: number;
  timer: number;
  phase: 'enroute' | 'onsite' | 'depart';
  reward: number;
  carIds: number[];
  pedIds: number[];
  targetWreckId?: number;
  targetPatientId?: number;
  /** A door, for a delivery. */
  targetX?: number;
  targetZ?: number;
  /** Where the job has got to, and seconds at it (`cityServices.ts`). */
  stage?: number;
  clock?: number;
  /** The scene a patrol car was called to; and that one has been sent to this scene. */
  aboutId?: string;
  attended?: boolean;
  /** When the player last hit the car being chased, as the chase began. */
  hitBefore?: number;
  /** Two people having it out, or their cars on the way to it (`streetRows.ts`). */
  row?: StreetRow;
}

interface TossedCoin {
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  age: number;
}

interface DroppedMuggerBag {
  active: boolean;
  x: number;
  z: number;
  life: number;
  victimPedId: number;
}

export interface CityLifeStepDeps {
  dt: number;
  simTime: number;
  hour: number;
  night: number;
  playerX: number;
  playerZ: number;
  playerInCar: boolean;
  playerSpeed: number;
  playerCarArch: string;
  sunDir: THREE.Vector3;
  graph: RoadGraph;
  traffic: TrafficSystem;
  crowd: SidewalkCrowdSim;
  pedModels: readonly CharacterModel[];
  particles: ParticleSystem;
  flashes: DynamicFlashLights;
  surfaceY: (x: number, z: number) => number;
  /** Can someone on foot walk straight from one point to the other? */
  clearWalk?: (x0: number, z0: number, x1: number, z1: number) => boolean;
  /** Where someone at (x, z) stands clear of walls and props. */
  collide?: (x: number, z: number) => { x: number; z: number };
  /** The player's stars: the police have no time for anybody else. */
  wanted?: number;
  /** A valley of country roads, not a town. */
  mountain?: boolean;
  mapId?: CurbsideMapId;
  /** Places on this map for people to be at (`placesOf`). */
  places?: readonly LifePlace[];
  /** How far inland (x, z) is, m (below 0: in the water). */
  shore?: (x: number, z: number) => number;
  /** Is (x, z) among trees? */
  woods?: (x: number, z: number) => boolean;
  /** Can the player see (x, z), as far as the camera's direction goes? */
  inView?: (x: number, z: number) => boolean;
  /** Snow falling or lying, 0..1; and raining hard enough to clear a beach. */
  snow?: number;
  wet?: boolean;
  /** A hunter's shot, a long way off. */
  onFarShot?: (x: number, z: number) => void;
  restorePedLook: (ped: SidewalkPed) => void;
  /** Someone in a scene says something about it. */
  say?: (ped: SidewalkPed, cue: 'crashed' | 'roadRage' | 'row' | 'pickpocketed') => void;
  /** Two cars of a scene run into each other; a driver leans on the horn; somebody lands a punch. */
  onBump?: (a: TrafficAgent, b: TrafficAgent, impact: number) => void;
  onHorn?: (a: TrafficAgent) => void;
  onPunch?: (ped: SidewalkPed) => void;
  /** Police on foot can see the player, who is wanted. */
  onSpotted?: () => void;
  /** A hand in the player's pocket: what it came out with, $. */
  lift?: () => number;
  onPlayChime?: (note: number) => void;
  onSharkBite?: (x: number, z: number) => void;
  /** The player while swimming and alive, else null (1:1 original `main.ts`: only a swimmer draws the shark). */
  swimmer?: { x: number; z: number } | null;
  /** How far out the swimmer is from the coast, m (≤ 0 on land): original `world.water.offshore()`. */
  offshore?: number;
}

export class LivingCityDirector {
  activeIncident: ActiveCityScene | null = null;
  readonly activeScenes: ActiveCityScene[] = [];
  private nextAmbientTimer = 9;
  private readonly lastOf = new Map<CitySceneKind, number>();
  /** Ambulances, fire engines, tow trucks and patrol cars, and what they are out on. */
  readonly services = new CityServices(this.activeScenes, (crowd, x, z) => this.borrowFarPed(crowd, x, z), () => this.rand());
  /** Crashes, road rage and scuffles; and what goes on along the pavement. */
  readonly rows = new StreetRows(this.activeScenes, this.services, () => this.rand());
  readonly footLife = new FootLife(this.activeScenes, (crowd, x, z) => this.borrowFarPed(crowd, x, z), () => this.rand());
  readonly placeLife: PlaceLife;
  private photoCooldown = 6;
  private rng = 0xc1711fe5;


  // Physical scene props (pulsing red mugger suspect ring, recoverable amber bag, glinting tossed busker coins, night phone-zombie screens!)
  private readonly suspectRing: THREE.Mesh;
  private readonly droppedBagMesh: THREE.Mesh;
  private readonly droppedBag: DroppedMuggerBag = { active: false, x: 0, z: 0, life: 0, victimPedId: -1 };
  private readonly coinMesh: THREE.InstancedMesh;
  private readonly coins: TossedCoin[] = Array.from({ length: 6 }, () => ({ fromX: 0, fromZ: 0, toX: 0, toZ: 0, age: 1 }));
  private readonly phoneZombieMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  // Coastal Crest ocean, ambient boats & `island.glb` Offshore Shark
  private waveField: CrestOcean | null = null;
  private waterUniforms: OceanUniforms | null = null;
  sharkSystem: OffshorePredatorSystem | null = null;
  private waterLevel = -2.2;
  private boatMeshes: { mesh: THREE.Object3D; cx: number; cz: number; r: number; speed: number; phase: number }[] = [];

  constructor(private readonly scene: THREE.Scene) {
    this.placeLife = new PlaceLife(scene, this.activeScenes, this.services, (crowd, x, z) => this.borrowFarPed(crowd, x, z),
      (traffic, x, z, archetype) => this.borrowFarCar(traffic, x, z, archetype, true), () => this.rand());
    this.suspectRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.78, 24).rotateX(-Math.PI * 0.5),
      new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.suspectRing.visible = false;
    scene.add(this.suspectRing);

    this.droppedBagMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.28, 0.24),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 2.2, roughness: 0.4 }),
    );
    this.droppedBagMesh.visible = false;
    scene.add(this.droppedBagMesh);

    this.coinMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.07, 0.07, 0.02, 8),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
      6,
    );
    this.coinMesh.frustumCulled = false;
    this.coinMesh.visible = false;
    this.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.coinMesh);

    this.phoneZombieMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.12, 0.19),
      new THREE.MeshBasicMaterial({ color: 0xbae6fd, side: THREE.DoubleSide, fog: false }),
      14,
    );
    this.phoneZombieMesh.frustumCulled = false;
    this.phoneZombieMesh.name = 'walkers-phones';
    this.phoneZombieMesh.visible = false;
    this.phoneZombieMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.phoneZombieMesh);
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }

  /** Spawn coastal Crest ocean, ambient boats & `OffshorePredatorSystem` shark on water maps! */
  setupMapBiome(meta: CurbsideMapMeta, assetBaseUrl?: string): void {
    this.waterLevel = meta.waterLevel;
    if (!meta.hasWater) return;
    this.waveField = new CrestOcean({ waterLevel: meta.waterLevel, chopScale: meta.id === 'lowkey' ? 0.95 : 0.45 });
    const { mesh, uniforms } = this.waveField.createMesh({
      size: 1600,
      segments: 72,
      deepColor: meta.id === 'lowkey' ? 0x053a54 : 0x0b2938,
      shallowColor: meta.id === 'lowkey' ? 0x16a3a8 : 0x265d6e,
    });
    mesh.position.set(0, meta.waterLevel, 0);
    this.waterUniforms = uniforms;
    this.scene.add(mesh);

    const boatGeo = new THREE.BoxGeometry(2.4, 0.9, 6.2);
    const boatMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    for (let i = 0; i < 6; i++) {
      const bm = new THREE.Mesh(boatGeo, boatMat);
      this.scene.add(bm);
      this.boatMeshes.push({
        mesh: bm,
        cx: 0,
        cz: 0,
        r: 230 + i * 38,
        speed: (i % 2 === 0 ? 1 : -1) * (0.045 + i * 0.008),
        phase: i * 1.1,
      });
    }

    if (meta.hasShark) {
      this.sharkSystem = new OffshorePredatorSystem(this.scene, meta.waterLevel, true, { safeDistance: SHARK_WATERS });
      if (assetBaseUrl) {
        void this.sharkSystem.upgradeFromGlb(`${assetBaseUrl}${SHARK_GLB}?v=${ENGINE_VERSION}`, SHARK_NODE);
      }
    }
  }

  private borrowFarCar(
    traffic: TrafficSystem,
    px: number,
    pz: number,
    wantArch: TrafficAgent['archetype'],
    exact = false,
  ): TrafficAgent | null {
    // A far-off car of the kind wanted; without one, any other, unless it has to be that kind (a bus is a bus).
    let best: TrafficAgent | null = null;
    let bestScore = -1;
    for (const a of traffic.agents) {
      // v6.6.2: never a car the tier's traffic size put away (`away`, 1e6 m off: always the farthest).
      if (a.sceneLocked || a.call || a.parked || a.wrecked || a.away || a.home || a.loose) continue;
      if (a.archetype !== wantArch && (exact || a.isPolice || SPECIAL.has(a.archetype))) continue;
      const d = Math.hypot(a.x - px, a.z - pz);
      if (d < 34) continue;
      const bonus = a.archetype === wantArch ? 500 : 0;
      if (d + bonus > bestScore) {
        bestScore = d + bonus;
        best = a;
      }
    }
    if (!best) return null;
    best.sceneLocked = true;
    best.occupied = true;
    best.parked = false;
    best.wrecked = false;
    best.hp = 100;
    best.rageTimer = 0;
    best.panicTimer = 0;
    return best;
  }

  private borrowFarPed(crowd: SidewalkCrowdSim, px: number, pz: number): SidewalkPed | null {
    let best: SidewalkPed | null = null;
    let bestD2 = -1;
    for (const p of crowd.pedestrians) {
      if (p.sceneLocked || p.gangId !== null || p.mode === 'down') continue;
      const d2 = (p.x - px) ** 2 + (p.z - pz) ** 2;
      if (d2 < 32 * 32) continue;
      if (d2 > bestD2) {
        bestD2 = d2;
        best = p;
      }
    }
    if (!best) return null;
    best.sceneLocked = true;
    best.hp = 100;
    best.injured = false;
    best.burning = 0;
    best.cower = 0;
    best.suspect = false;
    best.mode = 'walk';
    return best;
  }

  private releaseScene(sc: ActiveCityScene, traffic: TrafficSystem, crowd: SidewalkCrowdSim, restorePedLook: (p: SidewalkPed) => void): void {
    for (const cid of sc.carIds) {
      const a = traffic.agents[cid];
      if (!a) continue;
      a.sceneLocked = false;
      if (a.call) traffic.endCall(a);
      a.hazards = false;
      a.emergency = false;
      a.braking = false;
      a.siteAhead = 0;
      if (a.occupied) a.offRoad = false;
      if (sc.kind === 'chase' || sc.kind === 'street_race') a.maxSpeed = a.edge.speedLimit * 0.85;
    }
    const wreck = sc.targetWreckId !== undefined ? traffic.agents[sc.targetWreckId] : undefined;
    if (wreck) wreck.sceneLocked = false;
    for (const pid of sc.pedIds) {
      const p = crowd.pedestrians[pid];
      if (!p) continue;
      p.cower = 0;
      p.sceneLocked = false;
      p.suspect = false;
      restorePedLook(p);
      if (p.mode === 'walk') crowd.resumeWalking(p);
    }
  }

  /** Step all autonomous physical NPC City Life street scenes, ocean/shark, coins & phone zombies! */
  stepCityLife(deps: CityLifeStepDeps): {
    started?: ActiveCityScene;
    resolved?: { title: string; reward: number; fondnessPedId?: number };
    photographerFlashed?: boolean;
  } {
    const { dt, simTime, hour, night, playerX, playerZ, traffic, crowd, pedModels, particles, flashes, surfaceY, restorePedLook } = deps;

    if (this.waterUniforms) {
      this.waterUniforms.uTime.value = simTime;
      this.waterUniforms.uSunDir.value.copy(deps.sunDir);
    }
    for (const b of this.boatMeshes) {
      const a = simTime * b.speed + b.phase;
      const bx = b.cx + Math.cos(a) * b.r;
      const bz = b.cz + Math.sin(a) * b.r;
      const wy = this.waveField ? this.waveField.sample(bx, bz, simTime).height : this.waterLevel;
      b.mesh.position.set(bx, wy + 0.25, bz);
      b.mesh.rotation.y = -a + (b.speed > 0 ? 0 : Math.PI);
    }
    if (this.sharkSystem) {
      // Distance from the coast, never from the map's origin: on Low Key the hospital is far enough from (0, 0)
      // that an origin-radius test bit the player on dry land after every respawn.
      const swimmer = deps.swimmer ?? null;
      this.sharkSystem.update(dt, simTime, swimmer, swimmer ? Math.max(0, deps.offshore ?? 0) : 0, deps.onSharkBite);
    }

    let started: ActiveCityScene | undefined;
    let resolved: { title: string; reward: number; fondnessPedId?: number } | undefined;
    let photographerFlashed = false;

    // 1. The town's services, for whatever has happened (each has its own slot).
    this.services.scan(deps);
    this.rows.scan(deps);
    this.footLife.stepPassersBy(deps);
    this.placeLife.props.begin();
    this.placeLife.stepPlaces(deps);

    // 2. Street life: each kind on a clock of its own, up to two at once.
    this.nextAmbientTimer -= dt;
    if (this.nextAmbientTimer <= 0 && deps.graph.edges.length > 0) {
      const on = this.activeScenes.filter((s) => !BACKGROUND.has(s.kind) && AMBIENT.some((k) => k.kind === s.kind));
      const due = on.length >= 2 ? [] : AMBIENT.filter((k) =>
        (k.mountain || !deps.mountain) && (!k.only || k.only === deps.mapId) && (!k.snow || (deps.snow ?? 0) > 0.15) && (k.when?.(hour) ?? true) && !this.activeScenes.some((s) => s.kind === k.kind) &&
        !(k.kind === 'chase' && ((deps.wanted ?? 0) > 0 || this.services.has('patrol'))) &&
        simTime - (this.lastOf.get(k.kind) ?? -Infinity) > k.every);
      // One of them, by weight; if there is nobody about for it just now, another.
      while (!started && due.length > 0) {
        let pick = this.rand() * due.reduce((w, k) => w + k.weight, 0);
        const next = Math.max(0, due.findIndex((k) => (pick -= k.weight) <= 0));
        started = this.startAmbient(due.splice(next, 1)[0].kind, deps) ?? undefined;
      }
      if (started) this.lastOf.set(started.kind, simTime);
      this.nextAmbientTimer = started ? 14 + this.rand() * 12 : 4;
    }

    // 3. Step all active physical NPC street scenes!
    this.suspectRing.visible = false;
    for (let i = this.activeScenes.length - 1; i >= 0; i--) {
      const sc = this.activeScenes[i];
      sc.timer -= dt;
      const distPlayer = Math.hypot(sc.x - playerX, sc.z - playerZ);
      if (sc.timer <= 0 || distPlayer > 175) {
        this.releaseScene(sc, traffic, crowd, restorePedLook);
        this.activeScenes.splice(i, 1);
        continue;
      }

      if (sc.kind === 'medics' || sc.kind === 'fire_call' || sc.kind === 'tow' || sc.kind === 'patrol') {
        this.services.step(sc, deps);
      } else if (sc.row) {
        this.rows.step(sc, deps);
      } else if (sc.kind === 'road_works') {
        this.placeLife.stepWorks(sc, deps);
      } else if (sc.kind === 'delivery') {
        this.placeLife.stepDelivery(sc, deps);
      } else if (sc.kind === 'plough') {
        this.placeLife.stepPlough(sc, deps);
      } else if (sc.kind === 'hunters') {
        this.placeLife.stepHunters(sc, deps);
      } else if (sc.kind === 'foot_patrol') {
        this.footLife.stepBeat(sc, deps);
      } else if (sc.kind === 'shoplifter') {
        this.footLife.stepShoplifter(sc, deps);
        const thief = crowd.pedestrians[sc.pedIds[0]];
        if (thief?.suspect) this.markSuspect(thief, deps);
      } else if (sc.kind === 'pickpocket') {
        const back = this.footLife.stepPickpocket(sc, deps);
        if (back > 0) resolved = { title: 'YOUR MONEY BACK', reward: back };
        const thief = crowd.pedestrians[sc.pedIds[0]];
        if (thief?.suspect) this.markSuspect(thief, deps);
      } else if (sc.kind === 'mugging') {
        const mugger = crowd.pedestrians[sc.pedIds[0]];
        const victim = crowd.pedestrians[sc.pedIds[1]];
        if (!mugger || !victim) { sc.timer = 0; continue; }
        victim.speed = 0;
        victim.yaw = Math.atan2(mugger.x - victim.x, mugger.z - victim.z);
        if (Math.sin(simTime * 5) > 0.6) pedModels[victim.id]?.hail(0.6);

        if (mugger.mode === 'down' || !mugger.suspect) {
          // Player stopped the mugger! Drop the recoverable amber bag!
          this.droppedBag.active = true;
          this.droppedBag.x = mugger.x;
          this.droppedBag.z = mugger.z;
          this.droppedBag.life = 35;
          this.droppedBag.victimPedId = victim.id;
          mugger.suspect = false;
          sc.timer = 0;
          continue;
        }
        // v6.6.1: hit, a mugger with a temper turns on the player (the crowd's fight / shoot steps them: the scene
        // used to keep running them off at the same time, so they never reached the player); the bag drops when
        // they're knocked down, as ever.
        if (mugger.mode !== 'fight' && mugger.mode !== 'shoot') {
          // Away along the pavement, round a corner when something is in the way, and out of breath after a while.
          sc.clock = (sc.clock ?? 0) + dt;
          runOff(mugger, sc.clock, deps, () => this.rand());
        }
        sc.x = mugger.x;
        sc.z = mugger.z;
        this.markSuspect(mugger, deps);
      } else if (sc.kind === 'chase') {
        const suspect = traffic.agents[sc.carIds[0]];
        const cop = traffic.agents[sc.carIds[1]];
        if (!suspect || !cop || cop.wrecked) { sc.timer = 0; continue; }
        sc.x = suspect.x;
        sc.z = suspect.z;
        const byPlayer = suspect.damage.lastPlayerHit !== sc.hitBefore;
        if (sc.phase === 'onsite') {
          // The player rammed or boxed them in: a citizen's arrest.
          if ((byPlayer && (suspect.wrecked || suspect.hp < 82)) || (deps.playerInCar && Math.hypot(suspect.x - playerX, suspect.z - playerZ) < 5.5 && suspect.speed < 3.5)) {
            resolved = { title: "CITIZEN'S ARREST — SUSPECT STOPPED!", reward: 250 };
            if (suspect.wrecked) { sc.timer = 0; continue; }
            sc.clock = CHASE_SECONDS;
            sc.reward = 0;
          }
          if (suspect.wrecked || !cop.call) { sc.timer = 0; continue; }
          sc.clock = (sc.clock ?? 0) + dt;
          if (sc.clock < CHASE_SECONDS) continue;
          // Not before the patrol car is on their tail; shaken off, they get away.
          const tail = cop.edge === suspect.edge && suspect.t > cop.t && (1 - suspect.t) * suspect.edge.length > 14;
          const boxedIn = suspect.speed < 0.3 && !suspect.inTurn && Math.hypot(cop.x - suspect.x, cop.z - suspect.z) < 10;
          if (!suspect.hazards && !tail && !boxedIn) {
            if (sc.clock > CHASE_SECONDS + 22) sc.timer = 0;
            continue;
          }
          // The game is up: they slow, pull up, and the patrol car stops behind them.
          suspect.panicTimer = 0;
          suspect.hazards = true;
          suspect.maxSpeed = Math.max(3, suspect.maxSpeed - 7 * dt);
          if (suspect.speed > 3.4 || suspect.inTurn || suspect.loose) continue;
          suspect.sceneLocked = true;
          suspect.speed = 0;
          const gap = Math.hypot(cop.x - suspect.x, cop.z - suspect.z);
          if (gap > 16 || cop.speed > 0.6 || cop.inTurn) {
            // Round to them, if it overshot. Shaken off: it never got there.
            if (Math.floor(sc.clock / 3) !== Math.floor((sc.clock - dt) / 3) && !(cop.edge === suspect.edge && cop.t < suspect.t)) {
              if (traffic.redirect(cop, suspect.x, suspect.z, 9)) cop.emergency = true;
            }
            if (sc.clock > CHASE_SECONDS + 34) sc.timer = 0;
            continue;
          }
          cop.sceneLocked = true;
          cop.speed = 0;
          sc.phase = 'depart';
          sc.timer = 45;
          if (!this.services.pullOver(sc, cop, suspect, deps)) sc.timer = 0;
        } else if (this.services.arrest(sc, crowd.pedestrians[sc.pedIds[0]], crowd.pedestrians[sc.pedIds[1]], cop, deps)) {
          // Their car stays where it stopped: the tow truck's next job.
          suspect.occupied = false;
          sc.timer = 0;
        }
      } else if (sc.kind === 'busker') {
        const busker = crowd.pedestrians[sc.pedIds[0]];
        if (!busker) { sc.timer = 0; continue; }
        busker.speed = 0;
        busker.yaw += Math.sin(simTime * 3) * dt * 1.4;
        if (Math.floor((simTime + dt) * 0.9) !== Math.floor(simTime * 0.9)) {
          pedModels[busker.id]?.hail(0.6);
        }
        for (let w = 1; w < sc.pedIds.length; w++) {
          const watcher = crowd.pedestrians[sc.pedIds[w]];
          if (!watcher) continue;
          watcher.speed = 0;
          watcher.yaw = Math.atan2(busker.x - watcher.x, busker.z - watcher.z);
          if (this.rand() < dt * 0.45) {
            const freeCoin = this.coins.find((c) => c.age >= 0.65);
            if (freeCoin) {
              freeCoin.fromX = watcher.x;
              freeCoin.fromZ = watcher.z;
              freeCoin.toX = busker.x + Math.sin(busker.yaw) * 0.65;
              freeCoin.toZ = busker.z + Math.cos(busker.yaw) * 0.65;
              freeCoin.age = 0;
            }
          }
        }
      } else if (sc.kind === 'ice_cream' || sc.kind === 'bus_stop' || sc.kind === 'bin_day') {
        const veh = traffic.agents[sc.carIds[0]];
        if (!veh) { sc.timer = 0; continue; }
        veh.speed = 0;
        veh.hazards = true;
        if (sc.kind === 'ice_cream' && hour < 22 && Math.floor((simTime + dt) * 0.7) !== Math.floor(simTime * 0.7)) {
          if (Math.hypot(veh.x - playerX, veh.z - playerZ) < 36) deps.onPlayChime?.(4);
        }
        for (let q = 0; q < sc.pedIds.length; q++) {
          const qp = crowd.pedestrians[sc.pedIds[q]];
          if (!qp) continue;
          // On the kerb side, which is its right.
          const sideX = veh.x - Math.cos(veh.yaw) * (2.6 + q * 1.15);
          const sideZ = veh.z + Math.sin(veh.yaw) * (2.6 + q * 1.15);
          const dx = sideX - qp.x, dz = sideZ - qp.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.35) {
            qp.speed = 1.35;
            qp.yaw = Math.atan2(dx, dz);
            qp.x += (dx / d) * qp.speed * dt;
            qp.z += (dz / d) * qp.speed * dt;
          } else {
            qp.speed = 0;
            qp.yaw = Math.atan2(veh.x - qp.x, veh.z - qp.z);
          }
        }
      } else if (sc.kind === 'breakdown') {
        const carA = traffic.agents[sc.carIds[0]];
        const carB = traffic.agents[sc.carIds[1]];
        if (carA) {
          carA.speed = 0;
          carA.hazards = true;
          if (this.rand() < 0.35) {
            particles.emit({
              x: carA.x + Math.sin(carA.yaw) * 1.6,
              y: surfaceY(carA.x, carA.z) + 0.95,
              z: carA.z + Math.cos(carA.yaw) * 1.6,
              vx: (this.rand() - 0.5) * 0.3,
              vy: 1.0 + this.rand() * 0.7,
              vz: (this.rand() - 0.5) * 0.3,
              sizeStart: 0.35,
              sizeEnd: 1.2,
              life: 0.9,
              colorStart: 0xe2e8f0,
              colorEnd: 0x94a3b8,
              additive: false,
            });
          }
        }
        if (carB) { carB.speed = 0; carB.hazards = true; }
        // The one that won't start is left for the tow truck.
        if (sc.timer <= dt * 1.5 && carA) carA.occupied = false;
        const d0 = crowd.pedestrians[sc.pedIds[0]];
        const d1 = crowd.pedestrians[sc.pedIds[1]];
        if (d0 && d1) {
          d0.speed = 0; d1.speed = 0;
          d0.yaw = Math.atan2(d1.x - d0.x, d1.z - d0.z);
          d1.yaw = Math.atan2(d0.x - d1.x, d0.z - d1.z);
          if (Math.floor((simTime + dt) * 1.1) !== Math.floor(simTime * 1.1)) pedModels[d0.id]?.hail(0.6);
        }
      }
    }

    this.placeLife.props.end();

    this.activeIncident = this.activeScenes.find((s) => s.kind === 'chase' || s.kind === 'mugging' || s.kind === 'shoplifter' || s.kind === 'street_race') ?? this.activeScenes.find((s) => !BACKGROUND.has(s.kind)) ?? null;

    // 4. Step Recoverable Dropped Mugger Bag (`Have-a-Go Hero!`)
    if (this.droppedBag.active) {
      this.droppedBag.life -= dt;
      this.droppedBagMesh.visible = true;
      this.droppedBagMesh.position.set(
        this.droppedBag.x,
        surfaceY(this.droppedBag.x, this.droppedBag.z) + 0.24 + Math.sin(simTime * 5) * 0.08,
        this.droppedBag.z,
      );
      this.droppedBagMesh.rotation.y = simTime * 2.5;
      if (Math.hypot(playerX - this.droppedBag.x, playerZ - this.droppedBag.z) < 2.2) {
        this.droppedBag.active = false;
        this.droppedBagMesh.visible = false;
        const vic = crowd.pedestrians[this.droppedBag.victimPedId];
        if (vic) pedModels[vic.id]?.hail(0.6);
        resolved = {
          title: '👜 BAG RETURNED — HAVE-A-GO HERO!',
          reward: 75,
          fondnessPedId: this.droppedBag.victimPedId,
        };
      } else if (this.droppedBag.life <= 0) {
        this.droppedBag.active = false;
        this.droppedBagMesh.visible = false;
      }
    }

    // 5. Step Parabolic Glinting Tossed Busker Coins (`TIP_FLIGHT = 0.65 s`)
    let coinShown = 0;
    for (const c of this.coins) {
      if (c.age >= 0.65) continue;
      c.age += dt;
      const u = Math.min(1, c.age / 0.65);
      const cx = c.fromX + (c.toX - c.fromX) * u;
      const cz = c.fromZ + (c.toZ - c.fromZ) * u;
      const arcY = surfaceY(cx, cz) + 0.95 * (1 - u) + 0.12 * u + Math.sin(u * Math.PI) * 0.85;
      this.dummy.position.set(cx, arcY, cz);
      this.dummy.rotation.set(simTime * 12, simTime * 9, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.coinMesh.setMatrixAt(coinShown++, this.dummy.matrix);
    }
    this.coinMesh.count = coinShown;
    this.coinMesh.visible = coinShown > 0;
    if (coinShown > 0) this.coinMesh.instanceMatrix.needsUpdate = true;

    // 6. Everyday Street Details: Joggers, Nighttime Phone Zombies & Supercar Photographers!
    if (this.photoCooldown > 0) this.photoCooldown = Math.max(0, this.photoCooldown - dt);
    const flashWorthyCar = deps.playerInCar && (deps.playerCarArch === 'sports' || deps.playerCarArch === 'limo' || deps.playerCarArch === 'muscle');
    let zombiePhones = 0;
    for (let i = 0; i < crowd.pedestrians.length; i++) {
      const p = crowd.pedestrians[i];
      if (p.mode !== 'walk' || p.sceneLocked) continue;
      // Every 11th pedestrian is an energetic street jogger (`3.7 m/s`); at night every 7th is a slow phone zombie!
      if (i % 11 === 0) {
        p.pace = JOG_PACE;
      } else if (night > 0.35 && i % 7 === 0) {
        p.pace = PHONE_PACE;
        if (zombiePhones < 14 && Math.hypot(p.x - playerX, p.z - playerZ) < 42) {
          const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
          this.dummy.position.set(p.x + fx * 0.36, surfaceY(p.x, p.z) + 1.18, p.z + fz * 0.36);
          this.dummy.rotation.set(-0.55, p.yaw, 0);
          this.dummy.scale.setScalar(1);
          this.dummy.updateMatrix();
          this.phoneZombieMesh.setMatrixAt(zombiePhones++, this.dummy.matrix);
        }
      }
      // Supercar photographer camera flash!
      if (flashWorthyCar && this.photoCooldown <= 0 && deps.playerSpeed < 16 && i % 9 === 0) {
        const d = Math.hypot(p.x - playerX, p.z - playerZ);
        if (d > 4.5 && d < 13.5) {
          this.photoCooldown = 14.0;
          p.speed = 0;
          p.yaw = Math.atan2(playerX - p.x, playerZ - p.z);
          flashes.flash(p.x + Math.sin(p.yaw) * 0.4, surfaceY(p.x, p.z) + 1.45, p.z + Math.cos(p.yaw) * 0.4, 0xffffff, 2.8, 12, 0.12);
          photographerFlashed = true;
        }
      }
    }
    this.phoneZombieMesh.count = zombiePhones;
    this.phoneZombieMesh.visible = zombiePhones > 0;
    if (zombiePhones > 0) this.phoneZombieMesh.instanceMatrix.needsUpdate = true;

    return { started, resolved, photographerFlashed };
  }

  /** The red ring round whoever is running. */
  private markSuspect(p: SidewalkPed, deps: CityLifeStepDeps): void {
    this.suspectRing.visible = true;
    this.suspectRing.position.set(p.x, deps.surfaceY(p.x, p.z) + 0.08, p.z);
    this.suspectRing.scale.setScalar(0.95 + Math.sin(deps.simTime * 12) * 0.14);
  }

  private startAmbient(kind: CitySceneKind, deps: CityLifeStepDeps): ActiveCityScene | null {
    switch (kind) {
      case 'mugging': return this.startMuggingScene(deps);
      case 'chase': return this.startNpcPoliceChaseScene(deps);
      case 'road_works': return this.placeLife.startWorks(deps);
      case 'delivery': return this.placeLife.startDelivery(deps);
      case 'plough': return this.placeLife.startPlough(deps);
      case 'hunters': return this.placeLife.startHunters(deps);
      case 'crash': return this.rows.startCrash(deps);
      case 'road_rage': return this.rows.startRage(deps);
      case 'street_fight': return this.rows.startFight(deps);
      case 'foot_patrol': return this.footLife.startBeat(deps);
      case 'shoplifter': return this.footLife.startShoplifter(deps);
      case 'pickpocket': return this.footLife.startPickpocket(deps);
      case 'busker': return this.startBuskerScene(deps);
      case 'breakdown': return this.startBreakdownScene(deps);
      case 'street_race': return this.startStreetRaceScene(deps);
      case 'ice_cream':
      case 'bus_stop':
      case 'bin_day': return this.startKerbStopScene(deps, kind);
      default: return null;
    }
  }

  private pickNearbyEdgeSpot(graph: RoadGraph, px: number, pz: number, minR: number, maxR: number) {
    // Every road from a random one on: a handful of tries over a whole map mostly found none near by.
    const n = graph.edges.length;
    const from = Math.floor(this.rand() * n);
    for (let t = 0; t < n; t++) {
      const e = graph.edges[(from + t) % n];
      if (e.length < 24) continue;
      const pos = graph.lanePosition(e, 0.5, 2.6);
      const d = Math.hypot(pos.x - px, pos.z - pz);
      if (d >= minR && d <= maxR) return { edge: e, x: pos.x, z: pos.z, yaw: Math.atan2(e.dx, e.dz) };
    }
    return null;
  }

  private startMuggingScene(deps: CityLifeStepDeps): ActiveCityScene | null {
    const spot = this.pickNearbyEdgeSpot(deps.graph, deps.playerX, deps.playerZ, 16, 40);
    if (!spot) return null;
    const mugger = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    const victim = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    if (!mugger || !victim) {
      if (mugger) mugger.sceneLocked = false;
      if (victim) victim.sceneLocked = false;
      return null;
    }
    const kerbX = spot.x - Math.cos(spot.yaw) * 4.8;
    const kerbZ = spot.z + Math.sin(spot.yaw) * 4.8;
    victim.x = kerbX;
    victim.z = kerbZ;
    mugger.x = kerbX + Math.sin(spot.yaw) * 1.4;
    mugger.z = kerbZ + Math.cos(spot.yaw) * 1.4;
    mugger.yaw = spot.yaw;
    mugger.suspect = true;
    const sc: ActiveCityScene = {
      id: `mug-${Math.floor(deps.simTime * 10)}`,
      kind: 'mugging',
      title: 'PURSE SNATCHER — STOP THE RED-RINGED MUGGER!',
      x: mugger.x,
      z: mugger.z,
      timer: 26,
      phase: 'onsite',
      reward: 75,
      carIds: [],
      pedIds: [mugger.id, victim.id],
    };
    this.activeScenes.push(sc);
    return sc;
  }

  private startNpcPoliceChaseScene(deps: CityLifeStepDeps): ActiveCityScene | null {
    const spot = this.pickNearbyEdgeSpot(deps.graph, deps.playerX, deps.playerZ, 26, 65);
    if (!spot) return null;
    const suspect = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'sports');
    const cop = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'police', true);
    if (!suspect || !cop) {
      if (suspect) suspect.sceneLocked = false;
      if (cop) cop.sceneLocked = false;
      return null;
    }
    // The suspect drives as a panicked car in traffic; the patrol car follows by road.
    deps.traffic.standOnLane(suspect, spot.edge, 0.32);
    suspect.sceneLocked = false;
    suspect.maxSpeed = 17.5;
    suspect.speed = 15.5;
    suspect.panicTimer = 28;
    cop.emergency = true;
    deps.traffic.pursue(cop, suspect, 11);
    cop.maxSpeed = 24;
    cop.speed = 16.0;
    const sc: ActiveCityScene = {
      id: `chase-${Math.floor(deps.simTime * 10)}`,
      kind: 'chase',
      title: "POLICE PURSUIT — RAM SUSPECT FOR CITIZEN'S ARREST!",
      x: spot.x,
      z: spot.z,
      timer: 70,
      hitBefore: suspect.damage.lastPlayerHit,
      phase: 'onsite',
      reward: 250,
      carIds: [suspect.id, cop.id],
      pedIds: [],
    };
    this.activeScenes.push(sc);
    return sc;
  }

  private startBuskerScene(deps: CityLifeStepDeps): ActiveCityScene | null {
    const spot = this.pickNearbyEdgeSpot(deps.graph, deps.playerX, deps.playerZ, 18, 48);
    if (!spot) return null;
    const busker = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    const w1 = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    const w2 = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    if (!busker || !w1 || !w2) {
      if (busker) busker.sceneLocked = false;
      if (w1) w1.sceneLocked = false;
      if (w2) w2.sceneLocked = false;
      return null;
    }
    const bx = spot.x - Math.cos(spot.yaw) * 5.6;
    const bz = spot.z + Math.sin(spot.yaw) * 5.6;
    busker.x = bx;
    busker.z = bz;
    busker.yaw = spot.yaw + Math.PI * 0.5;
    w1.x = bx + Math.cos(spot.yaw) * 2.1 + Math.sin(spot.yaw) * 1.1;
    w1.z = bz - Math.sin(spot.yaw) * 2.1 + Math.cos(spot.yaw) * 1.1;
    w2.x = bx + Math.cos(spot.yaw) * 2.1 - Math.sin(spot.yaw) * 1.1;
    w2.z = bz - Math.sin(spot.yaw) * 2.1 - Math.cos(spot.yaw) * 1.1;
    const sc: ActiveCityScene = {
      id: `busk-${Math.floor(deps.simTime * 10)}`,
      kind: 'busker',
      title: 'STREET BUSKER PERFORMANCE',
      x: bx,
      z: bz,
      timer: 32,
      phase: 'onsite',
      reward: 0,
      carIds: [],
      pedIds: [busker.id, w1.id, w2.id],
    };
    this.activeScenes.push(sc);
    return sc;
  }

  private startKerbStopScene(deps: CityLifeStepDeps, kind: 'ice_cream' | 'bus_stop' | 'bin_day'): ActiveCityScene | null {
    const spot = this.pickNearbyEdgeSpot(deps.graph, deps.playerX, deps.playerZ, 22, 56);
    if (!spot) return null;
    const wantArch = kind === 'ice_cream' ? 'ice_cream_van' : kind === 'bus_stop' ? 'bus' : 'garbage_truck';
    const veh = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, wantArch, true);
    const p1 = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    const p2 = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    if (!veh || !p1 || !p2) {
      if (veh) veh.sceneLocked = false;
      if (p1) p1.sceneLocked = false;
      if (p2) p2.sceneLocked = false;
      return null;
    }
    deps.traffic.standOnLane(veh, spot.edge, 0.5, spot.edge.length < ROOM_TO_PASS ? VERGE : 4);
    veh.hazards = true;
    p1.x = veh.x - Math.cos(veh.yaw) * 2.8;
    p1.z = veh.z + Math.sin(veh.yaw) * 2.8;
    p2.x = veh.x - Math.cos(veh.yaw) * 4.0;
    p2.z = veh.z + Math.sin(veh.yaw) * 4.0;
    const sc: ActiveCityScene = {
      id: `${kind}-${Math.floor(deps.simTime * 10)}`,
      kind,
      title: kind === 'ice_cream' ? 'ICE CREAM VAN QUEUE' : kind === 'bus_stop' ? 'CITY BUS STOP' : 'BIN DAY COLLECTION',
      x: veh.x,
      z: veh.z,
      timer: 24,
      phase: 'onsite',
      reward: 0,
      carIds: [veh.id],
      pedIds: [p1.id, p2.id],
    };
    this.activeScenes.push(sc);
    return sc;
  }

  private startBreakdownScene(deps: CityLifeStepDeps): ActiveCityScene | null {
    const spot = this.pickNearbyEdgeSpot(deps.graph, deps.playerX, deps.playerZ, 24, 58);
    if (!spot) return null;
    const c1 = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'sedan');
    const c2 = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'compact');
    const d1 = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    const d2 = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    if (!c1 || !c2 || !d1 || !d2) {
      if (c1) c1.sceneLocked = false;
      if (c2) c2.sceneLocked = false;
      if (d1) d1.sceneLocked = false;
      if (d2) d2.sceneLocked = false;
      return null;
    }
    // On a bend nobody could get round them: off the road there.
    const off = spot.edge.length < ROOM_TO_PASS ? VERGE : 2.6;
    deps.traffic.standOnLane(c1, spot.edge, 0.5, off);
    deps.traffic.standOnLane(c2, spot.edge, 0.5 - 4.9 / spot.edge.length, off);
    spot.x = c1.x;
    spot.z = c1.z;
    c1.hazards = c2.hazards = true;
    d1.x = spot.x - Math.cos(spot.yaw) * 1.9 - Math.sin(spot.yaw) * 1.4;
    d1.z = spot.z + Math.sin(spot.yaw) * 1.9 - Math.cos(spot.yaw) * 1.4;
    d2.x = spot.x - Math.cos(spot.yaw) * 1.9 - Math.sin(spot.yaw) * 3.0;
    d2.z = spot.z + Math.sin(spot.yaw) * 1.9 - Math.cos(spot.yaw) * 3.0;
    const sc: ActiveCityScene = {
      id: `fender-${Math.floor(deps.simTime * 10)}`,
      kind: 'breakdown',
      title: 'BREAKDOWN — SOMEBODY HAS STOPPED TO HELP',
      x: spot.x,
      z: spot.z,
      timer: 32,
      phase: 'onsite',
      reward: 0,
      carIds: [c1.id, c2.id],
      pedIds: [d1.id, d2.id],
    };
    this.activeScenes.push(sc);
    return sc;
  }

  private startStreetRaceScene(deps: CityLifeStepDeps): ActiveCityScene | null {
    const spot = this.pickNearbyEdgeSpot(deps.graph, deps.playerX, deps.playerZ, 26, 62);
    if (!spot) return null;
    const r1 = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'sports');
    const r2 = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'muscle');
    if (!r1 || !r2) {
      if (r1) r1.sceneLocked = false;
      if (r2) r2.sceneLocked = false;
      return null;
    }
    [r1, r2].forEach((r, k) => {
      deps.traffic.standOnLane(r, spot.edge, k === 0 ? 0.4 : 0.4 - 9 / spot.edge.length);
      r.sceneLocked = false;
      r.panicTimer = 20;
      r.maxSpeed = 19 + k * 0.5;
      r.speed = 17;
    });
    const sc: ActiveCityScene = {
      id: `race-${Math.floor(deps.simTime * 10)}`,
      kind: 'street_race',
      title: 'MIDNIGHT STREET RACERS',
      x: spot.x,
      z: spot.z,
      timer: 20,
      phase: 'onsite',
      reward: 0,
      carIds: [r1.id, r2.id],
      pedIds: [],
    };
    this.activeScenes.push(sc);
    return sc;
  }
}
