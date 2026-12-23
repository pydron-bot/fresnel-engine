/**
 * Curbside Autonomous "City Life" NPC Street Scenes (burst hydrants geyser through `streetDamage.ts`, v6.6.0),
 * Multi-Map Biomes (City, Low Key Island, Northridge Valley, Test Lake) & Offshore GLB Shark
 * (`examples/curbside-city/livingCity.ts` — Phase 5 `v4.9.0`).
 *
 * Replaces placeholder wireframe incident markers with real physical NPC-acted street scenes
 * borrowing live `TrafficAgent`s and `SidewalkPed`s (`0` extra character/vehicle batches!):
 *  - Ambulance Medics rescuing `injured` KO'd pedestrians
 *  - Fire Engine Crews hosing burning wrecks & Tow Trucks hitching/hauling wrecks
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
  | 'mugging'
  | 'chase'
  | 'busker'
  | 'ice_cream'
  | 'bus_stop'
  | 'bin_day'
  | 'breakdown'
  | 'street_race';

/** A call-out that hasn't arrived by now is given up, s. */
const ENROUTE_SECONDS = 45;
/** A tow truck has no siren: it waits at the lights. */
const TOW_ENROUTE_SECONDS = 75;
/** How far past a wreck a tow truck pulls up, m (middle to middle). */
const TOW_AHEAD = 7;
/** Its hook, behind its middle, and a towed car's middle behind the hook, m. */
const HOOK_BACK = 3.2;
const TOW_BAR = 2.5;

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
  /** Seconds the medic has knelt by the patient. */
  treat?: number;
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
  restorePedLook: (ped: SidewalkPed) => void;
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
  private medicScanTimer = 1.5;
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
    paintHex?: number,
  ): TrafficAgent | null {
    // Prefer an existing off-screen car of matching archetype, else repurpose any non-locked moving slot
    let best: TrafficAgent | null = null;
    let bestScore = -1;
    for (const a of traffic.agents) {
      // v6.6.2: never a car the tier's traffic size put away (`away`, 1e6 m off: always the farthest).
      if (a.sceneLocked || a.call || a.parked || a.wrecked || a.away) continue;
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
    if (paintHex !== undefined) traffic.updateAgentPaint(best, paintHex);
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
      // The medic left with the ambulance.
      if (sc.kind === 'medics') crowd.recycleFarFrom(p, sc.x, sc.z, restorePedLook);
    }
  }

  /** Swing `car` toward its place on `truck`'s hook by share `k` (1: it is on it), trailing the way it is pulled. */
  private trail(truck: TrafficAgent, car: TrafficAgent, k: number, dt: number): void {
    const hx = truck.x - Math.sin(truck.yaw) * HOOK_BACK;
    const hz = truck.z - Math.cos(truck.yaw) * HOOK_BACK;
    const dx = hx - car.x, dz = hz - car.z;
    const pull = Math.hypot(dx, dz) > 0.3 ? Math.atan2(dx, dz) : truck.yaw;
    car.x += (hx - Math.sin(pull) * TOW_BAR - car.x) * k;
    car.z += (hz - Math.cos(pull) * TOW_BAR - car.z) * k;
    // Whichever end is nearer goes on the hook.
    let turn = Math.atan2(Math.sin(pull - car.yaw), Math.cos(pull - car.yaw));
    if (Math.abs(turn) > Math.PI / 2) turn -= Math.sign(turn) * Math.PI;
    car.yaw += turn * Math.min(1, dt * 5);
    car.speed = truck.speed;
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

    // 1. Reactive Emergency Scenes: Ambulance Medics for `injured` KO'd peds & Fire Engine / Tow Truck for `wrecked` cars!
    this.medicScanTimer -= dt;
    if (this.medicScanTimer <= 0 && this.activeScenes.length < 3) {
      this.medicScanTimer = 1.6;
      const hasMedic = this.activeScenes.some((s) => s.kind === 'medics');
      if (!hasMedic) {
        const patient = crowd.pedestrians.find(
          (p) => p.mode === 'down' && p.injured && !p.sceneLocked && !p.gangId && Math.hypot(p.x - playerX, p.z - playerZ) < 95,
        );
        if (patient) {
          const medic = this.borrowFarPed(crowd, playerX, playerZ);
          const amb = medic && traffic.dispatch('ambulance', patient.x, patient.z, { fromX: playerX, fromZ: playerZ, emergency: true, maxOff: 20 });
          const stop = amb?.call ? deps.graph.lanePosition(amb.call.route[amb.call.route.length - 1], amb.call.stopT) : null;
          if (amb && medic && stop && (deps.clearWalk?.(stop.x, stop.z, patient.x, patient.z) ?? true)) {
            medic.x = amb.x;
            medic.z = amb.z;
            const pm = pedModels[medic.id];
            if (pm) {
              const cur: CharacterOutfit = { shirt: 0xeef2f4, pants: 0x1f3a6b, shoes: 0x111827, hair: 0x261c15, skin: 0xe0ac84, accent: 0xef4444, look: { hair: 0, hat: 0, back: 1, pattern: 0 } };
              pm.setOutfit(cur);
            }
            this.activeScenes.push({
              id: `medic-${Math.floor(simTime * 10)}`,
              kind: 'medics',
              title: 'AMBULANCE MEDIC CALLOUT',
              x: patient.x,
              z: patient.z,
              timer: ENROUTE_SECONDS,
              phase: 'enroute',
              reward: 0,
              carIds: [amb.id],
              pedIds: [medic.id],
              targetPatientId: patient.id,
            });
          } else {
            if (amb) traffic.endCall(amb);
            if (medic) medic.sceneLocked = false;
          }
        }
      }

      const hasFire = this.activeScenes.some((s) => s.kind === 'fire_call' || s.kind === 'tow');
      if (!hasFire) {
        const wreck = traffic.agents.find(
          (a) => a.wrecked && !a.sceneLocked && Math.hypot(a.x - playerX, a.z - playerZ) < 95,
        );
        if (wreck) {
          const from = { fromX: playerX, fromZ: playerZ };
          // A tow truck goes round the wreck and stops ahead of it to hitch up; a fire engine stops short of it.
          const tow = () => traffic.dispatch('tow_truck', wreck.x, wreck.z, { ...from, short: -TOW_AHEAD, maxOff: 5 });
          const fire = () => traffic.dispatch('firetruck', wreck.x, wreck.z, { ...from, short: 10, maxOff: 14, emergency: true });
          let useFire = this.rand() < 0.65;
          let srv = useFire ? fire() : tow();
          if (!srv) {
            useFire = !useFire;
            srv = useFire ? fire() : tow();
          }
          if (srv) {
            srv.hazards = !useFire;
            wreck.sceneLocked = true;
            this.activeScenes.push({
              id: `${useFire ? 'fire' : 'tow'}-${Math.floor(simTime * 10)}`,
              kind: useFire ? 'fire_call' : 'tow',
              title: useFire ? 'FIRE CREW EXTINGUISHING WRECK' : 'TOW TRUCK RECOVERY',
              x: wreck.x,
              z: wreck.z,
              timer: useFire ? ENROUTE_SECONDS : TOW_ENROUTE_SECONDS,
              phase: 'enroute',
              reward: 0,
              carIds: [srv.id],
              pedIds: [],
              targetWreckId: wreck.id,
            });
          }
        }
      }
    }

    // 2. Scheduled Ambient Street Life Scenes (Muggings, NPC Police Chases, Buskers, Ice Cream Vans, Bus Stops, Breakdowns, Street Races!)
    this.nextAmbientTimer -= dt;
    if (this.nextAmbientTimer <= 0 && this.activeScenes.length < 2 && deps.graph.edges.length > 0) {
      this.nextAmbientTimer = 18 + this.rand() * 12;
      const roll = this.rand();
      if (roll < 0.24) {
        started = this.startMuggingScene(deps) ?? undefined;
      } else if (roll < 0.46) {
        started = this.startNpcPoliceChaseScene(deps) ?? undefined;
      } else if (roll < 0.66) {
        started = this.startBuskerScene(deps) ?? undefined;
      } else if (roll < 0.84) {
        const kind: CitySceneKind = hour < 21.5 && this.rand() < 0.45 ? 'ice_cream' : this.rand() < 0.5 ? 'bus_stop' : 'bin_day';
        started = this.startKerbStopScene(deps, kind) ?? undefined;
      } else {
        const isNight = hour >= 20 || hour < 5;
        started = (isNight ? this.startStreetRaceScene(deps) : this.startBreakdownScene(deps)) ?? undefined;
      }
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

      if (sc.kind === 'medics') {
        const amb = traffic.agents[sc.carIds[0]];
        const medic = crowd.pedestrians[sc.pedIds[0]];
        const patient = sc.targetPatientId !== undefined ? crowd.pedestrians[sc.targetPatientId] : undefined;
        if (!amb || !medic || !patient) { sc.timer = 0; continue; }
        patient.timer = Math.max(patient.timer, 3.0); // Hold patient until medic reaches them!
        if (sc.phase === 'enroute') {
          // Taken, wrecked or sent off its call: nobody is coming.
          if (!amb.call || amb.wrecked) { sc.timer = 0; continue; }
          medic.x = amb.x;
          medic.z = amb.z;
          if (amb.call.onScene) {
            // Out of the door on the patient's side.
            const right = -Math.cos(amb.yaw) * (patient.x - amb.x) + Math.sin(amb.yaw) * (patient.z - amb.z) >= 0 ? 1 : -1;
            medic.x -= Math.cos(amb.yaw) * 1.8 * right;
            medic.z += Math.sin(amb.yaw) * 1.8 * right;
            sc.phase = 'onsite';
            sc.timer = 16.0;
          }
        } else if (sc.phase === 'onsite') {
          const dx = patient.x - medic.x, dz = patient.z - medic.z;
          const d = Math.hypot(dx, dz);
          if (d > 1.1) {
            medic.speed = 2.6;
            medic.yaw = Math.atan2(dx, dz);
            medic.x += (dx / d) * medic.speed * dt;
            medic.z += (dz / d) * medic.speed * dt;
          } else {
            medic.speed = 0;
            medic.cower = 0.6; // Kneel beside patient to treat!
            sc.treat = (sc.treat ?? 0) + dt;
            if (sc.treat > 3.6) {
              // Revive & load patient into ambulance!
              patient.injured = false;
              patient.hp = 100;
              patient.mode = 'walk';
              patient.timer = 0.2;
              crowd.recycleFarFrom(patient, playerX + 95, playerZ + 95, restorePedLook);
              sc.phase = 'depart';
              sc.timer = 9.0;
            }
          }
        } else {
          // Back aboard, and away into the traffic.
          medic.cower = 0;
          const dx = amb.x - medic.x, dz = amb.z - medic.z;
          const d = Math.hypot(dx, dz);
          if (d > 2 && sc.timer > 1) {
            medic.speed = 2.8;
            medic.yaw = Math.atan2(dx, dz);
            medic.x += (dx / d) * medic.speed * dt;
            medic.z += (dz / d) * medic.speed * dt;
          } else sc.timer = 0;
        }
      } else if (sc.kind === 'fire_call' || sc.kind === 'tow') {
        const srv = traffic.agents[sc.carIds[0]];
        const wreck = sc.targetWreckId !== undefined ? traffic.agents[sc.targetWreckId] : undefined;
        if (!srv || !wreck) { sc.timer = 0; continue; }
        if (sc.phase === 'enroute') {
          if (!srv.call || srv.wrecked) { sc.timer = 0; continue; }
          if (srv.call.onScene) {
            sc.phase = 'onsite';
            sc.timer = sc.kind === 'tow' ? 4 : 7.5;
          }
        } else if (sc.phase === 'onsite') {
          if (sc.kind === 'fire_call') {
            // Pressurized fire-hose water stream particles onto the burning wreck!
            const hx = wreck.x - srv.x, hz = wreck.z - srv.z;
            const hd = Math.max(0.1, Math.hypot(hx, hz));
            for (let k = 0; k < 2; k++) {
              particles.emit({
                x: srv.x + (hx / hd) * 2.2,
                y: surfaceY(srv.x, srv.z) + 1.45,
                z: srv.z + (hz / hd) * 2.2,
                vx: (hx / hd) * 11 + (this.rand() - 0.5) * 1.2,
                vy: 1.6 + (this.rand() - 0.5) * 0.6,
                vz: (hz / hd) * 11 + (this.rand() - 0.5) * 1.2,
                sizeStart: 0.25,
                sizeEnd: 0.85,
                life: 0.55,
                colorStart: 0xe0f2fe,
                colorEnd: 0x38bdf8,
                additive: true,
              });
            }
            if (sc.timer < 2.5) {
              wreck.wrecked = false;
              wreck.hp = 60;
              wreck.sceneLocked = false;
              traffic.recycleAgentNear(wreck, playerX, playerZ, 78, 136);
              sc.phase = 'depart';
            }
          } else {
            // Winched round behind the tow truck, tail first or nose first, whichever is nearer.
            if (!srv.call || srv.wrecked) { sc.timer = 0; continue; }
            this.trail(srv, wreck, 1 - Math.exp(-dt * 2.2), dt);
            if (sc.timer < 1) {
              traffic.endCall(srv);
              srv.hazards = true;
              srv.maxSpeed = 8.5;
              sc.phase = 'depart';
              sc.timer = 45;
            }
          }
        } else {
          if (sc.kind === 'tow') {
            if (srv.wrecked || srv.loose || srv.parked) { sc.timer = 0; continue; }
            this.trail(srv, wreck, 1, dt);
            sc.x = srv.x;
            sc.z = srv.z;
            // Gone once it is well away: the wreck with it.
            if (Math.hypot(srv.x - playerX, srv.z - playerZ) > 95 || sc.timer < 1) {
              wreck.sceneLocked = false;
              if (Math.hypot(srv.x - playerX, srv.z - playerZ) > 60) {
                wreck.wrecked = false;
                traffic.recycleAgentNear(wreck, playerX, playerZ, 78, 136);
              }
              sc.timer = 0;
            }
          } else sc.timer = 0;
        }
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
          mugger.speed = 4.6;
          mugger.x += Math.sin(mugger.yaw) * mugger.speed * dt;
          mugger.z += Math.cos(mugger.yaw) * mugger.speed * dt;
        }
        sc.x = mugger.x;
        sc.z = mugger.z;
        this.suspectRing.visible = true;
        this.suspectRing.position.set(mugger.x, surfaceY(mugger.x, mugger.z) + 0.08, mugger.z);
        this.suspectRing.scale.setScalar(0.95 + Math.sin(simTime * 12) * 0.14);
      } else if (sc.kind === 'chase') {
        const suspect = traffic.agents[sc.carIds[0]];
        const cop = traffic.agents[sc.carIds[1]];
        if (!suspect || !cop) { sc.timer = 0; continue; }
        sc.x = suspect.x;
        sc.z = suspect.z;
        // If player rammed/damaged or boxed in the fleeing suspect -> CITIZEN'S ARREST!
        if (suspect.wrecked || suspect.hp < 82 || (deps.playerInCar && Math.hypot(suspect.x - playerX, suspect.z - playerZ) < 5.5 && suspect.speed < 3.5)) {
          resolved = { title: "CITIZEN'S ARREST — SUSPECT STOPPED!", reward: 250 };
          sc.timer = 0;
          continue;
        }
        // It follows by road (`pursue`); taken, wrecked or shaken off, the chase is over.
        if (!cop.call || cop.wrecked) { sc.timer = 0; continue; }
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

    this.activeIncident = this.activeScenes.find((s) => s.kind === 'chase' || s.kind === 'mugging' || s.kind === 'street_race') ?? this.activeScenes[0] ?? null;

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
        p.baseSpeed = 3.7;
      } else if (night > 0.35 && i % 7 === 0) {
        p.baseSpeed = 0.92;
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

  private pickNearbyEdgeSpot(graph: RoadGraph, px: number, pz: number, minR: number, maxR: number) {
    for (let t = 0; t < 28; t++) {
      const e = graph.edges[Math.floor(this.rand() * graph.edges.length)];
      if (!e || e.length < 24) continue;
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
    const suspect = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'sports', 0xd9383a);
    const cop = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'police', 0xf2f2f2);
    if (!suspect || !cop) {
      if (suspect) suspect.sceneLocked = false;
      if (cop) cop.sceneLocked = false;
      return null;
    }
    // Suspect uses TrafficSystem's smooth lane-following while panicked; cop chases directly behind!
    suspect.sceneLocked = false;
    suspect.edge = spot.edge;
    suspect.t = 0.32;
    suspect.inTurn = false;
    suspect.nextEdge = null;
    suspect.x = spot.x;
    suspect.z = spot.z;
    suspect.yaw = spot.yaw;
    suspect.maxSpeed = 17.5;
    suspect.speed = 15.5;
    suspect.panicTimer = 28;
    cop.isPolice = true;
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
      timer: 28,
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
    const hex = kind === 'ice_cream' ? 0xf7c6d9 : kind === 'bus_stop' ? 0xe8a21e : 0x3f7a3a;
    const veh = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, wantArch, hex);
    const p1 = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    const p2 = this.borrowFarPed(deps.crowd, deps.playerX, deps.playerZ);
    if (!veh || !p1 || !p2) {
      if (veh) veh.sceneLocked = false;
      if (p1) p1.sceneLocked = false;
      if (p2) p2.sceneLocked = false;
      return null;
    }
    veh.x = spot.x - Math.cos(spot.yaw) * 1.4;
    veh.z = spot.z + Math.sin(spot.yaw) * 1.4;
    veh.yaw = spot.yaw;
    veh.speed = 0;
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
    c1.x = spot.x;
    c1.z = spot.z;
    c1.yaw = spot.yaw;
    c2.x = spot.x - Math.sin(spot.yaw) * 4.7;
    c2.z = spot.z - Math.cos(spot.yaw) * 4.7;
    c2.yaw = spot.yaw + 0.14;
    d1.x = spot.x - Math.cos(spot.yaw) * 1.9 - Math.sin(spot.yaw) * 1.4;
    d1.z = spot.z + Math.sin(spot.yaw) * 1.9 - Math.cos(spot.yaw) * 1.4;
    d2.x = spot.x - Math.cos(spot.yaw) * 1.9 - Math.sin(spot.yaw) * 3.0;
    d2.z = spot.z + Math.sin(spot.yaw) * 1.9 - Math.cos(spot.yaw) * 3.0;
    const sc: ActiveCityScene = {
      id: `fender-${Math.floor(deps.simTime * 10)}`,
      kind: 'breakdown',
      title: 'FENDER-BENDER ARGUMENT',
      x: spot.x,
      z: spot.z,
      timer: 25,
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
    const r1 = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'sports', 0x0ea5e9);
    const r2 = this.borrowFarCar(deps.traffic, deps.playerX, deps.playerZ, 'muscle', 0xf43f5e);
    if (!r1 || !r2) {
      if (r1) r1.sceneLocked = false;
      if (r2) r2.sceneLocked = false;
      return null;
    }
    r1.sceneLocked = false;
    r2.sceneLocked = false;
    r1.edge = spot.edge; r1.t = 0.18; r1.inTurn = false; r1.panicTimer = 20; r1.maxSpeed = 19; r1.speed = 17;
    r2.edge = spot.edge; r2.t = 0.15; r2.inTurn = false; r2.panicTimer = 20; r2.maxSpeed = 19.5; r2.speed = 17.5; r2.laneOffset = 0.2;
    const sc: ActiveCityScene = {
      id: `race-${Math.floor(deps.simTime * 10)}`,
      kind: 'street_race',
      title: 'MIDNIGHT STREET RACERS',
      x: spot.x,
      z: spot.z,
      timer: 20,
      phase: 'onsite',
      reward: 0,
      carIds: [],
      pedIds: [],
    };
    this.activeScenes.push(sc);
    return sc;
  }
}
