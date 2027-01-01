/**
 * Job 134 — Host integration for Studio's `exits/` places (`feat/night-places`).
 * Streams `242-wb`, `240-wb`, and `84-wb` (Glimmerjack's travel center, loaded > 1 mile ahead
 * so its approach beacon appears on schedule) in a worker via `createPlaceBuilder`,
 * flattens terrain & clears trees via `flattenPads`, connects highway ramps to the front
 * driveway openings (`X = 0` enter, `X = -60` return), and places closed side-road barricades.
 *
 * Never edits `exits/` or `ads/`.
 */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { QualityTier, RouteService, Vec3d } from '../contract';
import { canDrive, createPlaceBuilder, lotPoint, planFor, refuel, type Place } from '../exits';
import { placeView } from '../exits/view';
import { rotate } from '../exits/site';
import type { signPainter } from '../ads';
import { makeNightLitMaterial, SODIUM_TINT } from '../light/nightShader';
import { uExposure } from '../light/units';

/** Exit IDs that receive full Studio lots (`exits/`). */
export const INTEGRATED_EXITS = [
  '247-wb',
  '242-wb',
  '240-wb',
  '239-wb',
  '225-wb',
  '208-wb',
  '159-wb',
  '130-wb',
  '100-wb',
  '84-wb',
] as const;

const EXIT_LABELS: Readonly<Record<string, string>> = {
  '247': 'Union · US 50 Services',
  '242': 'St. Clair West Services',
  '240': 'St. Clair Services',
  '239': 'St. Clair · MO 30 Services',
  '225': 'Sullivan Services',
  '208': 'Cuba · MO 19 Services',
  '159': 'Waynesville Truck Stop',
  '130': 'Lebanon · MO 32 Services',
  '100': 'Marshfield Truck Stop',
  '84': "Glimmerjack's Travel Center",
};

export interface FlattenPad {
  readonly exitId: string;
  readonly ox: number;
  readonly oy: number;
  readonly oz: number;
  readonly yaw: number;
  readonly cx: number;
  readonly cz: number;
  readonly hx: number;
  readonly hz: number;
  readonly fade: number;
  readonly exitS: number;
  /** Clear roadside trees/props without flat-flattening sloped town terrain. */
  readonly noFlatten?: boolean;
}

interface ActivePlace {
  place: Place;
  view: Awaited<ReturnType<typeof placeView>>;
  apronGroup: THREE.Group;
  cleanup: () => void;
}

/** Exact lot footprints matching `exits/arrival.ts` and `exits/build.ts` (`[-cx, -cz, hw, hd]`). */
export function buildFlattenPads(service: RouteService, tier: QualityTier): FlattenPad[] {
  const pads: FlattenPad[] = [];
  for (const id of INTEGRATED_EXITS) {
    const exit = service.getExit(id);
    if (!exit) continue;
    const plan = planFor(service, id, tier);
    const isArrival = plan.kit === 'arrival';
    const [cx, cz, hx, hz] = isArrival ? [-2, -94, 120, 102] : [-22, -48, 89, 56];
    pads.push({
      exitId: id,
      ox: plan.origin[0],
      oy: plan.origin[1],
      oz: plan.origin[2],
      yaw: plan.yaw,
      cx,
      cz,
      hx: hx + 6,
      hz: hz + 6,
      fade: 24,
      exitS: exit.s,
    });
  }
  return pads;
}

/** Convert a point in a lot's local `[x, y, z]` coordinate space to double-precision world space. */
export function lotToWorld(origin: Vec3d, yaw: number, local: [number, number, number]): Vec3d {
  const r = rotate(local, yaw);
  return [origin[0] + r[0], origin[1] + r[1], origin[2] + r[2]];
}

/** Build yellow/black striped asphalt apron + off/on-ramp connectors & closed side-road barricade. */
function buildApronAndBarricades(
  service: RouteService,
  place: Place,
  exitId: string,
): { group: THREE.Group; cleanup: () => void } {
  const group = new THREE.Group();
  group.name = `place-apron-${exitId}`;
  const disposables: { dispose(): void }[] = [];

  const exit = service.getExit(exitId);
  const asphaltMat = makeNightLitMaterial(`nd-ramp-asphalt-${exitId}`, [0.055, 0.055, 0.06], 0.04, 0.0);
  const yellowMat = makeNightLitMaterial(`nd-barricade-y-${exitId}`, [0.92, 0.68, 0.08], 0.14, 1.8);
  const blackMat = makeNightLitMaterial(`nd-barricade-b-${exitId}`, [0.06, 0.06, 0.07], 0.06, 0.0);
  const flashMat = new THREE.MeshBasicNodeMaterial();
  flashMat.colorNode = uniform(new THREE.Color(SODIUM_TINT.x * 120, SODIUM_TINT.y * 85, SODIUM_TINT.z * 12)).mul(uExposure) as never;
  disposables.push(asphaltMat, yellowMat, blackMat, flashMat);

  // Off-ramp and on-ramp asphalt strips merged into ONE mesh (`1 draw`, not 2!).
  if (exit) {
    const rPos: number[] = [];
    const rNrm: number[] = [];
    const rIdx: number[] = [];
    for (const rId of exit.ramps) {
      const ramp = service.getRamp(rId);
      if (!ramp) continue;
      const baseV = rPos.length / 3;
      const segs = 28;
      for (let i = 0; i <= segs; i++) {
        const sR = (i / segs) * ramp.length;
        const f = service.sample({ way: ramp.id, s: sR, offset: 0 });
        const hw = 4.2;
        const ly = f.position[1] - place.origin[1] - 0.03;
        rPos.push(
          f.position[0] - place.origin[0] - f.right[0] * hw, ly, f.position[2] - place.origin[2] - f.right[2] * hw,
          f.position[0] - place.origin[0] + f.right[0] * hw, ly, f.position[2] - place.origin[2] + f.right[2] * hw,
        );
        rNrm.push(0, 1, 0, 0, 1, 0);
        if (i < segs) {
          const a = baseV + i * 2, b = a + 1, c = a + 2, d = a + 3;
          rIdx.push(a, c, b, b, c, d);
        }
      }
    }
    if (rIdx.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(rNrm, 3));
      geo.setIndex(rIdx);
      disposables.push(geo);
      group.add(new THREE.Mesh(geo, asphaltMat));
    }
  }

  // Batched Type III closed side-road barricades + Job 243 reflective exit-ramp delineator posts
  // and warm amber gore beacons along every drivable ramp curve (0 extra draws/materials/compiles!).
  const [, cz, , hd] = place.lot.boundary;
  const backZ = cz - hd + 1.8;
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const lampGeo = new THREE.SphereGeometry(0.09, 6, 4);
  const xs = [-18, -10, -2, 6];
  // Gather ramp shoulder post transforms (both edges every ~18 m along each open ramp!).
  const rampPostMats: { pos: [number, number, number]; q: THREE.Quaternion }[] = [];
  const rampCapMats: { pos: [number, number, number]; q: THREE.Quaternion }[] = [];
  const rampLampMats: [number, number, number][] = [];
  if (exit) {
    for (const rId of exit.ramps) {
      const ramp = service.getRamp(rId);
      if (!ramp) continue;
      const steps = Math.max(4, Math.min(18, Math.floor(ramp.length / 18)));
      for (let i = 0; i <= steps; i++) {
        const sR = (i / steps) * ramp.length;
        const f = service.sample({ way: ramp.id, s: sR, offset: 0 });
        const yawR = Math.atan2(f.forward[0], f.forward[2]);
        const qR = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawR);
        const ly = f.position[1] - place.origin[1];
        for (const side of [-1, 1]) {
          const px = f.position[0] - place.origin[0] + f.right[0] * (side * 4.65);
          const pz = f.position[2] - place.origin[2] + f.right[2] * (side * 4.65);
          rampPostMats.push({ pos: [px, ly + 0.56, pz], q: qR });
          rampCapMats.push({ pos: [px, ly + 0.92, pz], q: qR });
          // Glowing amber beacon at gore entry, midpoint & lot apron so drivers spot open exits from far away!
          if (i === 0 || i === Math.floor(steps * 0.5) || i === steps) {
            rampLampMats.push([px, ly + 1.14, pz]);
          }
        }
      }
    }
  }
  const yellowIM = new THREE.InstancedMesh(unitBox, yellowMat, xs.length * 2 + rampCapMats.length);
  const blackIM = new THREE.InstancedMesh(unitBox, blackMat, xs.length * 3 + rampPostMats.length);
  const flashIM = new THREE.InstancedMesh(lampGeo, flashMat, xs.length + rampLampMats.length);
  const tmp = new THREE.Object3D();
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), place.lot.yaw);
  let yi = 0, bi = 0, fi = 0;
  for (const bx of xs) {
    for (const ry of [0.45, 1.12]) {
      const p = rotate([bx, ry, backZ], place.lot.yaw);
      tmp.position.set(p[0], p[1], p[2]); tmp.quaternion.copy(qYaw); tmp.scale.set(2.6, 0.22, 0.14); tmp.updateMatrix();
      yellowIM.setMatrixAt(yi++, tmp.matrix);
    }
    {
      const p = rotate([bx, 0.78, backZ], place.lot.yaw);
      tmp.position.set(p[0], p[1], p[2]); tmp.quaternion.copy(qYaw); tmp.scale.set(2.6, 0.22, 0.14); tmp.updateMatrix();
      blackIM.setMatrixAt(bi++, tmp.matrix);
    }
    for (const px of [-1.1, 1.1]) {
      const p = rotate([bx + px, 0.67, backZ], place.lot.yaw);
      tmp.position.set(p[0], p[1], p[2]); tmp.quaternion.copy(qYaw); tmp.scale.set(0.12, 1.35, 0.12); tmp.updateMatrix();
      blackIM.setMatrixAt(bi++, tmp.matrix);
    }
    {
      const p = rotate([bx, 1.38, backZ], place.lot.yaw);
      tmp.position.set(p[0], p[1], p[2]); tmp.quaternion.copy(qYaw); tmp.scale.set(1, 1, 1); tmp.updateMatrix();
      flashIM.setMatrixAt(fi++, tmp.matrix);
    }
  }
  for (const rp of rampPostMats) {
    tmp.position.set(rp.pos[0], rp.pos[1], rp.pos[2]); tmp.quaternion.copy(rp.q); tmp.scale.set(0.10, 1.12, 0.10); tmp.updateMatrix();
    blackIM.setMatrixAt(bi++, tmp.matrix);
  }
  for (const rc of rampCapMats) {
    tmp.position.set(rc.pos[0], rc.pos[1], rc.pos[2]); tmp.quaternion.copy(rc.q); tmp.scale.set(0.16, 0.30, 0.08); tmp.updateMatrix();
    yellowIM.setMatrixAt(yi++, tmp.matrix);
  }
  for (const rl of rampLampMats) {
    tmp.position.set(rl[0], rl[1], rl[2]); tmp.quaternion.identity(); tmp.scale.set(1.35, 1.35, 1.35); tmp.updateMatrix();
    flashIM.setMatrixAt(fi++, tmp.matrix);
  }
  yellowIM.instanceMatrix.needsUpdate = true;
  blackIM.instanceMatrix.needsUpdate = true;
  flashIM.instanceMatrix.needsUpdate = true;
  disposables.push(unitBox, lampGeo);
  group.add(yellowIM, blackIM, flashIM);

  return {
    group,
    cleanup: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export class PlaceHost {
  readonly group = new THREE.Group();
  readonly pads: FlattenPad[];
  private readonly builder: ReturnType<typeof createPlaceBuilder>;
  private readonly active = new Map<string, ActivePlace>();
  private readonly inflight = new Set<string>();
  private disposed = false;

  constructor(
    private readonly service: RouteService,
    private readonly painter: ReturnType<typeof signPainter>,
    private readonly tier: QualityTier,
  ) {
    this.group.name = 'night-drive-places';
    this.builder = createPlaceBuilder(service);
    this.pads = buildFlattenPads(service, tier);
  }

  /** Preload a specific exit lot cleanly before dismissing loading screen. */
  async ensureLoaded(exitId: string): Promise<Place | null> {
    if (this.active.has(exitId)) return this.active.get(exitId)!.place;
    const pad = this.pads.find((p) => p.exitId === exitId);
    if (!pad) return null;
    if (this.inflight.has(exitId)) {
      while (this.inflight.has(exitId) && !this.disposed) {
        await new Promise((r) => setTimeout(r, 20));
      }
      return this.active.get(exitId)?.place ?? null;
    }
    this.inflight.add(exitId);
    try {
      const place = await this.builder.build(exitId, this.tier);
      if (this.disposed) { place.dispose(); return null; }
      const view = await placeView(place, this.painter);
      if (this.disposed) { view.dispose(); place.dispose(); return null; }
      const apron = buildApronAndBarricades(this.service, place, exitId);
      this.group.add(view.group, apron.group);
      this.active.set(exitId, { place, view, apronGroup: apron.group, cleanup: apron.cleanup });
      return place;
    } finally {
      this.inflight.delete(exitId);
    }
  }

  /** Stream integrated exits asynchronously (`84-wb` loads > 3 km ahead so beacon appears > 1 mile away). */
  update(playerS: number, origin: Vec3d): void {
    for (const pad of this.pads) {
      const loadDist = pad.exitId === '84-wb' ? 3400 : 2200;
      const dropDist = pad.exitId === '84-wb' ? 4200 : 3000;
      const d = Math.abs(playerS - pad.exitS);
      if (d <= loadDist && !this.active.has(pad.exitId) && !this.inflight.has(pad.exitId)) {
        void this.ensureLoaded(pad.exitId);
      } else if (d > dropDist && this.active.has(pad.exitId)) {
        const entry = this.active.get(pad.exitId)!;
        this.active.delete(pad.exitId);
        this.group.remove(entry.view.group, entry.apronGroup);
        entry.cleanup();
        entry.view.dispose();
        entry.place.dispose();
      }
    }
    for (const entry of this.active.values()) {
      entry.view.update(origin);
      entry.apronGroup.position.set(
        entry.place.origin[0] - origin[0],
        entry.place.origin[1] - origin[1],
        entry.place.origin[2] - origin[2],
      );
    }
  }

  getPlace(exitId: string): Place | undefined {
    return this.active.get(exitId)?.place;
  }

  /** Find nearest loaded exit whose entrance apron is reachable right now (`exit.s .. exit.s + 680`). */
  nearbyExit(playerS: number): { exitId: string; place: Place; number: string; label: string } | null {
    for (const pad of this.pads) {
      if (playerS >= pad.exitS - 180 && playerS <= pad.exitS + 720) {
        const place = this.active.get(pad.exitId)?.place;
        if (!place) continue;
        const num = pad.exitId.split('-')[0];
        const label = EXIT_LABELS[num] ?? `Exit ${num} Services`;
        return { exitId: pad.exitId, place, number: num, label };
      }
    }
    return null;
  }

  /** Test collision discs along chassis spine against Studio's lot boundary & solids. */
  canDriveLot(place: Place, world: Vec3d, yaw: number, halfLen: number, radius = 0.95): boolean {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    if (!canDrive(place, [world[0] + fx * halfLen * 0.65, world[1], world[2] + fz * halfLen * 0.65], radius)) return false;
    if (!canDrive(place, [world[0] - fx * halfLen * 0.65, world[1], world[2] - fz * halfLen * 0.65], radius)) return false;
    return true;
  }

  tryRefuel(place: Place, world: Vec3d, speedMps: number, litres: number, cap: number, dt: number): number {
    return refuel(place, world, speedMps, litres, cap, dt);
  }

  isNearPump(place: Place, world: Vec3d): boolean {
    const [x, , z] = lotPoint(place, world);
    return place.lot.pumps.some((r) => Math.abs(x - r[0]) <= r[2] && Math.abs(z - r[1]) <= r[3]);
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.active.values()) {
      this.group.remove(entry.view.group, entry.apronGroup);
      entry.cleanup();
      entry.view.dispose();
      entry.place.dispose();
    }
    this.active.clear();
    this.builder.dispose();
  }
}
