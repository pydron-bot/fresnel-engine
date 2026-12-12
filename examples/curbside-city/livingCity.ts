/**
 * Curbside Living City Director, Destructible Props/Hydrants, Townsfolk Roster/Talk-To,
 * Multi-Map Biomes (City, Low Key Island, Northridge Valley, Test Lake) & Custom Map Loader
 * (`examples/curbside-city/livingCity.ts`) — `v4.0.0 / v4.1.0`.
 */
import * as THREE from 'three';
import { CrestWaveField } from '../../src/index';

export type CurbsideMapId = 'city' | 'lowkey' | 'northridge' | 'testlake';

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
    defaultHour: 21.8,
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

/** Named Townsfolk Roster & Persistent Relationship Memory! */
export interface CitizenProfile {
  id: number;
  name: string;
  job: string;
  district: string;
  attitude: number; // -100 grudge .. +100 fan
  homeX: number;
  homeZ: number;
}

const FIRST_NAMES = [
  'Doreen', 'Lionel', 'Vex', 'Manny', 'Todd', 'Rico', 'Mavis', 'Deacon', 'Tuna', 'Sable',
  'Mina', 'Gavin', 'Tessa', 'Kieran', 'Nadia', 'Bram', 'Cleo', 'Jules', 'Owen', 'Priya',
  'Rory', 'Sonia', 'Hector', 'Vera', 'Callum', 'Zara', 'Declan', 'Iris', 'Felix', 'Margo',
];
const LAST_NAMES = [
  'Kerb', 'Vance', 'Holloway', 'Mercer', 'Lull', 'Pike', 'Clamp', 'Baxter', 'Vega', 'Storm',
  'Okafor', 'Patel', 'Sato', 'Kowalski', 'Morales', 'Byrne', 'Novak', 'Alvarez', 'Quinn', 'Diaz',
];
const JOBS = [
  'Alarm Fitter', 'Cab Driver', 'Ice Cream Vendor', 'Dock Foreman', 'Paramedic',
  'Firefighter', 'Barista', 'Busker', 'Mechanic', 'Reporter', 'Security Guard', 'Courier',
];

const BARK_CALM = [
  'Nice wheels!', 'Keep it loud, friend!', 'Mayor Lull ruined the chimes...',
  'Careful on the wet tarmac.', 'Docks pay good for clean sports cars.',
  'Heard Vex is hiring at night.', 'Watch out for the Vipers in Neon Mile.',
];
const BARK_PANIC = [
  'WATCH IT!!', 'CALL THE COPS!', 'MY COFFEE!!', 'LUNATIC ON THE KERB!',
  'SOMEBODY STOP THEM!', 'GET OUTTA THE WAY!',
];

export interface TalkOption {
  id: string;
  label: string;
  reply: (c: CitizenProfile) => string;
  attitudeDelta: number;
  cashDelta?: number;
  heatDelta?: number;
}

export const TALK_OPTIONS: readonly TalkOption[] = [
  { id: 'greet', label: '1. Say Hi', reply: (c) => `${c.name}: "Alright? Tough shift as a ${c.job}, but we keep rolling."`, attitudeDelta: 12 },
  { id: 'rumour', label: '2. Ask Street Rumour', reply: (c) => `${c.name}: "Word in ${c.district} is a red sports car gets top dollar at the Docks."`, attitudeDelta: 6 },
  { id: 'tip', label: '3. Drop $25 Tip', reply: (c) => `${c.name}: "Whoa, cheers! If the cops ask, I saw nobody!"`, attitudeDelta: 28, cashDelta: -25 },
  { id: 'lift', label: '4. Offer Free Lift', reply: (c) => `${c.name}: "Legend! Hop in a cab anytime for paid fares."`, attitudeDelta: 20 },
  { id: 'boast', label: '5. Brag About Heat', reply: (c) => `${c.name}: "You're the one from the scanner?! Don't drag them over here!"`, attitudeDelta: -8 },
  { id: 'heckle', label: '6. Heckle', reply: (c) => `${c.name}: "Keep walking before I call dispatch!"`, attitudeDelta: -25, heatDelta: 0.4 },
  { id: 'apologise', label: '7. Apologise', reply: (c) => `${c.name}: "Fair enough. Just watch the bumper next time."`, attitudeDelta: 15 },
];

export class TownsfolkDirector {
  readonly roster: CitizenProfile[] = [];
  activeBark: { speaker: string; text: string; timer: number } | null = null;

  constructor(seed = 1337, count = 180) {
    const districts = ['Glass Heights', 'Cobble Row', 'Neon Mile', 'Rustwater Docks', 'Maple Flats'];
    for (let i = 0; i < count; i++) {
      const h = (seed * 31 + i * 97) >>> 0;
      this.roster.push({
        id: i,
        name: `${FIRST_NAMES[h % FIRST_NAMES.length]} ${LAST_NAMES[(h >> 5) % LAST_NAMES.length]}`,
        job: JOBS[(h >> 9) % JOBS.length],
        district: districts[i % districts.length],
        attitude: 0,
        homeX: ((h % 600) - 300),
        homeZ: (((h >> 4) % 600) - 300),
      });
    }
  }

  getCitizen(pedIdx: number): CitizenProfile {
    return this.roster[Math.abs(pedIdx) % this.roster.length];
  }

  triggerBark(pedIdx: number, panic: boolean): void {
    const c = this.getCitizen(pedIdx);
    const pool = panic ? BARK_PANIC : BARK_CALM;
    const line = pool[(pedIdx + Math.floor(performance.now() * 0.01)) % pool.length];
    this.activeBark = { speaker: `${c.name} (${c.job})`, text: line, timer: 3.4 };
  }

  step(dt: number): void {
    if (this.activeBark) {
      this.activeBark.timer -= dt;
      if (this.activeBark.timer <= 0) this.activeBark = null;
    }
  }
}

/** Living City Dynamic Incident & Destructible Hydrant Geyser Director! */
export interface DynamicIncident {
  id: string;
  kind: 'chase' | 'cash_van' | 'street_race' | 'busker' | 'fire_call' | 'accident';
  title: string;
  x: number;
  z: number;
  timer: number;
  reward: number;
  markerMesh: THREE.Mesh;
}

export interface HydrantGeyser {
  x: number;
  z: number;
  timer: number;
  mesh: THREE.Mesh;
}

export class LivingCityDirector {
  activeIncident: DynamicIncident | null = null;
  readonly geysers: HydrantGeyser[] = [];
  private nextIncidentTimer = 18;
  private readonly geyserGeo = new THREE.CylinderGeometry(0.18, 0.55, 4.8, 10, 1, true);
  private readonly geyserMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
  });

  // Optional island water, circling shark & ambient boats for Low Key / Northridge / Test Lake
  private waveField: CrestWaveField | null = null;
  private waterUniforms: Record<string, THREE.IUniform> | null = null;
  private sharkMesh: THREE.Group | null = null;
  private boatMeshes: { mesh: THREE.Mesh; cx: number; cz: number; r: number; speed: number; phase: number }[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  /** Spawn coastal Crest ocean, piers, ambient boats & circling shark on water maps! */
  setupMapBiome(meta: CurbsideMapMeta): void {
    if (!meta.hasWater) return;
    this.waveField = new CrestWaveField({ waterLevel: meta.waterLevel, chopScale: meta.id === 'lowkey' ? 0.95 : 0.45 });
    const { mesh, uniforms } = this.waveField.createMesh({
      size: 1600,
      segments: 72,
      deepColor: meta.id === 'lowkey' ? 0x053a54 : 0x0b2938,
      shallowColor: meta.id === 'lowkey' ? 0x16a3a8 : 0x265d6e,
    });
    mesh.position.set(0, meta.waterLevel, 0);
    this.waterUniforms = uniforms;
    this.scene.add(mesh);

    // Ambient cruising coastal boats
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

    // Iconic Low Key circling offshore shark fin!
    if (meta.hasShark) {
      const g = new THREE.Group();
      const fin = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 1.1, 4),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4 }),
      );
      fin.position.y = 0.35;
      fin.rotation.x = -0.3;
      const body = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.45, 2.2, 6, 10),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45 }),
      );
      body.rotation.x = Math.PI * 0.5;
      body.position.y = -0.35;
      g.add(fin, body);
      this.scene.add(g);
      this.sharkMesh = g;
    }
  }

  /** Spawn a dramatic burst fire-hydrant water geyser when a car smashes a hydrant! */
  spawnHydrantGeyser(x: number, z: number): void {
    if (this.geysers.length >= 6) {
      const old = this.geysers.shift()!;
      old.mesh.removeFromParent();
    }
    const m = new THREE.Mesh(this.geyserGeo, this.geyserMat);
    m.position.set(x, 2.4, z);
    this.scene.add(m);
    this.geysers.push({ x, z, timer: 18, mesh: m });
  }

  /** Step living-city incidents, geysers, island waves, boats & shark! */
  step(
    dt: number,
    simTime: number,
    playerX: number,
    playerZ: number,
    sunDir: THREE.Vector3,
    pickNodePos: () => { x: number; z: number },
  ): { started?: DynamicIncident; resolved?: { title: string; reward: number } } {
    if (this.waterUniforms) {
      this.waterUniforms.uTime.value = simTime;
      this.waterUniforms.uSunDir.value.copy(sunDir);
    }
    for (const b of this.boatMeshes) {
      const a = simTime * b.speed + b.phase;
      const bx = b.cx + Math.cos(a) * b.r;
      const bz = b.cz + Math.sin(a) * b.r;
      const wy = this.waveField ? this.waveField.sample(bx, bz, simTime).height : 0;
      b.mesh.position.set(bx, wy + 0.25, bz);
      b.mesh.rotation.y = -a + (b.speed > 0 ? 0 : Math.PI);
    }
    if (this.sharkMesh) {
      const sa = simTime * 0.34;
      const sx = Math.cos(sa) * 185;
      const sz = Math.sin(sa) * 185;
      const sy = this.waveField ? this.waveField.sample(sx, sz, simTime).height : -0.35;
      this.sharkMesh.position.set(sx, sy, sz);
      this.sharkMesh.rotation.y = -sa;
    }

    // Animate hydrant geysers
    for (let i = this.geysers.length - 1; i >= 0; i--) {
      const g = this.geysers[i];
      g.timer -= dt;
      const pulse = 0.88 + Math.sin(simTime * 18 + i) * 0.14;
      g.mesh.scale.set(pulse, 0.9 + Math.sin(simTime * 11 + i) * 0.15, pulse);
      if (g.timer <= 0) {
        g.mesh.removeFromParent();
        this.geysers.splice(i, 1);
      }
    }

    // Dynamic Living City Incidents (Cash Van, Busker, Fire Call, Street Race, Police Chase)
    if (this.activeIncident) {
      this.activeIncident.timer -= dt;
      this.activeIncident.markerMesh.rotation.y = simTime * 2.4;
      const d = Math.hypot(playerX - this.activeIncident.x, playerZ - this.activeIncident.z);
      if (d < 11) {
        const res = { title: this.activeIncident.title, reward: this.activeIncident.reward };
        this.activeIncident.markerMesh.removeFromParent();
        this.activeIncident = null;
        this.nextIncidentTimer = 26;
        return { resolved: res };
      }
      if (this.activeIncident.timer <= 0) {
        this.activeIncident.markerMesh.removeFromParent();
        this.activeIncident = null;
        this.nextIncidentTimer = 22;
      }
      return {};
    }

    this.nextIncidentTimer -= dt;
    if (this.nextIncidentTimer <= 0) {
      const pt = pickNodePos();
      const kinds: { kind: DynamicIncident['kind']; title: string; reward: number; color: number }[] = [
        { kind: 'cash_van', title: 'CASH-IN-TRANSIT VAN', reward: 900, color: 0x22c55e },
        { kind: 'fire_call', title: 'VEHICLE BLAZE CALLOUT', reward: 450, color: 0xf97316 },
        { kind: 'street_race', title: 'AMBIENT STREET RACE', reward: 650, color: 0xe879f9 },
        { kind: 'busker', title: 'STREET BUSKER JAM', reward: 250, color: 0x38bdf8 },
        { kind: 'chase', title: "CITIZEN'S ARREST CHASE", reward: 550, color: 0xef4444 },
      ];
      const pick = kinds[Math.floor(simTime * 7) % kinds.length];
      const markerMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.1, 0),
        new THREE.MeshBasicMaterial({ color: pick.color, wireframe: true }),
      );
      markerMesh.position.set(pt.x, 3.2, pt.z);
      this.scene.add(markerMesh);
      this.activeIncident = {
        id: `inc-${Math.floor(simTime)}`,
        kind: pick.kind,
        title: pick.title,
        x: pt.x,
        z: pt.z,
        timer: 55,
        reward: pick.reward,
        markerMesh,
      };
      return { started: this.activeIncident };
    }
    return {};
  }
}
