/**
 * Curbside Phase 5 (v6.6.0): what cars and blasts break in the street, wired as the original's `main.ts` does
 * (`Knockables` / `KnockFx`, `Poles` / `PoleFx`, `BreachSystem` / `Destruction`).
 *
 *  - Street furniture a car knocks flying (`KNOCKABLE` below: the original's radii per kind), from the moment
 *    props.glb is in (the original's `look.props.loaded`): the prop's collider is people-only (`PED_ONLY_TAG`) and
 *    taken out while it's away; a copy tumbles off in the props' own batch; a hydrant geysers.
 *    Benches, café tables and beach loungers break into their own pieces instead (`ownPieces.ts`).
 *  - Lamp posts (and signal poles, on a map with any) snap under a car above their speed (a bike bounces off): the
 *    post's box leaves the collision grid, the car is slowed and takes `poleDamage`, the pole topples, its light goes
 *    out in the shaders (`uOutLamps`).
 *  - Blasts (`car`, `grenade`, `rocket`) near a building breach its wall (`Destruction`): scar, spill, dust, rubble.
 *
 * Each car is checked where it steps, before its walls (`car`), on one sim clock (`advance`); what's knocked comes
 * back `KNOCK_RESPAWN` s later once out of view (`restore`, once a second), or on a respawn (`reset`).
 */
import * as THREE from 'three/webgpu';
import type { CurbsideFracture } from './fracture';
import type { StreetPieces } from './ownPieces';
import {
  type Collider,
  type CollisionWorld,
  type DebrisSystem,
  type DecalSystem,
  type GroundRect,
  type ParticleSystem,
} from '../../src/index';
import {
  Breaches,
  Destruction,
  KnockFx,
  Knockables,
  ParticleStreetEffects,
  PoleFx,
  Poles,
  POST_HALF,
  liftOf,
  destructionFromUrl,
  poleDamage,
  wallToBlow,
  type BreachKind,
  type KnockableItem,
  type MapCityBuilder,
  type PoleItem,
  type RubbleProxyCar,
} from '../../src/kits/urban/index';
import {
  type VehicleState,
} from '../../src/kits/vehicles/index';

/**
 * What a car knocks flying and how far each reaches (m): the original's `world/islandWorld.ts` KNOCKABLE (with
 * `countryProps.ts` COUNTRY_KNOCK), plus the City kerbside kinds its `KNOCK_DRAG` table names (newspaper boxes,
 * parking meters, café tables, recycling bins, bike racks, shopping carts), which its map-file City leaves solid-less.
 * Only kinds props.glb draws are knocked.
 */
export const KNOCKABLE: Readonly<Record<string, number>> = {
  hydrant: 0.35,
  trash_bin: 0.45,
  mailbox: 0.4,
  bench: 0.9,
  beach_umbrella: 0.5,
  beach_lounger: 0.7,
  potted_plant: 0.35,
  trash_bags: 0.5,
  cardboard_boxes: 0.5,
  pallets: 0.6,
  lawn_flamingo: 0.35,
  cooler: 0.35,
  lawn_chairs: 0.9,
  bicycle: 0.5,
  stop_sign: 0.25,
  street_sign: 0.25,
  mailbox_post: 0.3,
  yard_sign: 0.4,
  garden_gnome: 0.25,
  bird_bath: 0.4,
  wishing_well: 0.85,
  tyres: 0.55,
  mattress: 0.95,
  milk_crates: 0.4,
  old_sofa: 0.95,
  old_fridge: 0.85,
  delineator: 0.15,
  split_rail_fence: 1.0,
  mailbox_rural: 0.3,
  mailbox_row: 0.9,
  deer_sign: 0.25,
  bear_bin: 0.6,
  picnic_table: 0.9,
  chainsaw_bear: 0.4,
  // The City's kerbside (Fresnel: the drag table's kinds the map file places).
  newspaper_box: 0.35,
  parking_meter: 0.2,
  cafe_table: 0.55,
  recycling_bin: 0.4,
  bike_rack: 0.5,
  shopping_cart: 0.45,
  // Before a closed road's barrier.
  traffic_barrel: 0.4,
};

/** The snappable poles' kinds. */
const POLE_PROP_KINDS: ReadonlySet<string> = new Set(['streetlamp', 'traffic_light']);
/** Collider ids PropInstancer gives a placed prop. */
const PROP_COLLIDER_IDS = ['pcyl-', 'pbox-', 'ppot-'];

export interface StreetDamageDeps {
  scene: THREE.Scene;
  city: MapCityBuilder;
  collision: CollisionWorld;
  particles: ParticleSystem;
  debris: DebrisSystem;
  fracture?: CurbsideFracture | null;
  /** Furniture that breaks into its own pieces, once it is made (`ownPieces.ts`). */
  own?(): StreetPieces | null;
  /** Where from the street is seen. */
  viewer?(): THREE.Vector3;
  decals: DecalSystem;
  /** The live quality tier name. */
  tier(): string;
  /** The shaders' clock (`worldLight.time`). */
  time(): number;
  /** The cars rubble can be pushed by (their sims). */
  cars(): readonly RubbleProxyCar[];
  playerCar(): RubbleProxyCar | null;
  /** A car hit something (the crash's sound and body jolt), at (x, z), `impact` m/s. */
  onCrash(x: number, z: number, impact: number, mine: boolean): void;
}

/** One car's say in a knock: its damage and whether it can snap poles (a bike bounces off). */
export interface CarKnockContext {
  /** Hurt by snapping a pole (`poleDamage(closing)`; the player's share is the caller's). */
  hurt(amount: number, closing: number): void;
  canSnap: boolean;
  mine: boolean;
}

export class CurbsideStreetDamage {
  readonly effects: ParticleStreetEffects;
  readonly breaches: Breaches;
  readonly destruction: Destruction;
  knockables: Knockables | null = null;
  poles: Poles | null = null;
  knockFx: KnockFx | null = null;
  poleFx: PoleFx | null = null;
  /** A knockable's collider, kept while it's away (put back on restore). */
  private readonly away = new Map<number, Collider>();
  private readonly poleColliders = new Map<GroundRect, Collider>();
  private restoreClock = 0;
  private ctx: CarKnockContext | null = null;
  /** Props knocked flying and poles snapped this session (tests, the HUD's debug line). */
  knockedTotal = 0;
  snappedTotal = 0;

  constructor(private readonly d: StreetDamageDeps) {
    this.effects = new ParticleStreetEffects(d.particles, d.debris);
    this.breaches = new Breaches(d.city.breachBuildings, undefined, undefined, d.city.breachAwnings);
    this.destruction = new Destruction(
      {
        scene: d.scene,
        effects: this.effects,
        decals: d.decals,
        breaches: this.breaches,
        cars: d.cars,
        playerCar: d.playerCar,
        tier: d.tier,
        time: d.time,
      },
      destructionFromUrl(typeof location !== 'undefined' ? location.search : '') ?? 'auto',
    );
  }

  /** props.glb is in: the furniture and poles it draws become knockable (the original's `look.props.loaded`). */
  propsLoaded(): void {
    const props = this.d.city.props;
    if (!props || this.knockables) return;
    const list = this.d.city.map.props ?? [];
    const items: KnockableItem[] = [];
    const poles: PoleItem[] = [];
    const collision = this.d.collision;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!props.isGlbProp(i)) continue;
      const r = KNOCKABLE[p.kind];
      if (r !== undefined) items.push({ id: i, kind: p.kind, x: p.x, z: p.z, radius: r });
      else if (POLE_PROP_KINDS.has(p.kind)) {
        const c = collision.get(p.kind === 'streetlamp' ? `plamp-${i}` : `ptlight-${i}`);
        const rect = { minX: p.x - POST_HALF, minZ: p.z - POST_HALF, maxX: p.x + POST_HALF, maxZ: p.z + POST_HALF };
        if (c) this.poleColliders.set(rect, c);
        poles.push({ id: i, kind: p.kind, x: p.x, z: p.z, heading: p.heading ?? 0, rect });
      }
    }
    this.knockables = new Knockables(items);
    this.poles = new Poles(poles, {
      add: (r) => {
        const c = this.poleColliders.get(r);
        if (c) collision.readd(c);
      },
      remove: (r) => {
        const c = this.poleColliders.get(r);
        if (c) collision.remove(c.id);
      },
    });
    this.knockFx = new KnockFx(props, this.effects);
    this.poleFx = new PoleFx(props, this.effects);
  }

  /** The sim clock (once per fixed step, before any car). */
  advance(dt: number): void {
    this.knockables?.advance(dt);
    this.poles?.advance(dt);
  }

  /** Car `s` this step, before its walls: what it knocks flying, what it snaps. */
  car(s: VehicleState, ctx: CarKnockContext): void {
    // The original's `vehicleStates`: cars on the ground (not mid-jump).
    if (!this.knockables || !this.poles || s.y >= 0.8) return;
    this.ctx = ctx;
    this.knockables.stepCar(s, this.onKnock);
    if (ctx.canSnap) this.poles.stepCar(s, this.onSnap);
    this.ctx = null;
  }

  private readonly onKnock = (k: KnockableItem, car: VehicleState): void => {
    this.knockedTotal++;
    const broke = this.d.own?.()?.hit(this.d.city.props!, k.id, k.kind, car, this.d.viewer?.()) ?? false;
    if (!broke) this.d.fracture?.knock(k.x, k.z, car.vx, car.vz, false);
    this.takeCollider(k.id);
    this.knockFx!.hit(k.id, k.kind, k.x, k.z, car.vx, car.vz, !broke);
    const impact = Math.min(7, Math.max(3, Math.hypot(car.vx, car.vz) * 0.3));
    this.d.onCrash(k.x, k.z, impact, this.ctx?.mine ?? false);
  };

  private readonly onSnap = (k: PoleItem, _car: VehicleState, dirX: number, dirZ: number, closing: number): void => {
    this.snappedTotal++;
    this.d.fracture?.knock(k.x, k.z, dirX * closing, dirZ * closing, true);
    this.poleFx!.topple(k, dirX, dirZ);
    this.ctx?.hurt(poleDamage(closing), closing);
    this.d.onCrash(k.x, k.z, closing, this.ctx?.mine ?? false);
  };

  /** A knockable's people-only collider out while it's away. */
  private takeCollider(id: number): void {
    const col = this.d.collision;
    for (const pre of PROP_COLLIDER_IDS) {
      const c = col.get(pre + id);
      if (!c) continue;
      this.away.set(id, c);
      col.remove(c.id);
      return;
    }
  }

  private readonly putBack = (k: KnockableItem): void => {
    this.d.city.props?.restore(k.id);
    const c = this.away.get(k.id);
    if (c) {
      this.d.collision.readd(c);
      this.away.delete(k.id);
    }
  };

  private readonly lift = (k: PoleItem): void => this.poleFx?.lift(k);

  /** A blast of `kind` at (x, z): a wall in reach is breached. */
  blast(kind: BreachKind, x: number, z: number): void {
    const hit = this.destruction.blast(kind, x, z);
    if (hit) this.d.fracture?.wall(hit, this.breaches.buildings[hit.building].wall);
  }

  /** Direct a repeatable demonstration at a visible wall. Skip damage to actors and vehicles. */
  previewWall(camera: THREE.Camera, playerX: number, playerZ: number): 'wall' | 'fragments' | 'off' {
    if (this.destruction.mode === 'off') return 'off';
    camera.updateMatrixWorld();
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const heading = Math.atan2(dir.x, dir.z);
    const reach = Math.hypot(dir.x, dir.z) < 0.2 ? 3 : 11;
    const x = playerX + Math.sin(heading) * reach;
    const z = playerZ + Math.cos(heading) * reach;
    const projected = new THREE.Vector3(), lift = liftOf(this.d.scene);
    const target = wallToBlow(
      this.breaches, x, z, heading, camera.position.x, camera.position.z,
      { minX: x - 25, maxX: x + 25, minZ: z - 25, maxZ: z + 25 },
      { building: 0, side: 0, x: 0, z: 0, dist: 0, offScreen: false },
      (px, py, pz) => {
        projected.set(px, py + (lift?.at(px, pz) ?? 0), pz).project(camera);
        return Math.abs(projected.x) < 0.83 && Math.abs(projected.y) < 0.75 && Math.abs(projected.z) < 1;
      },
    );
    if (target && !target.offScreen) {
      this.blast('rocket', target.x, target.z);
      return 'wall';
    }
    if (!this.d.fracture?.ready) return 'off';
    this.d.fracture.preview(x, z, -Math.sin(heading), -Math.cos(heading));
    return 'fragments';
  }

  /**
   * Per rendered frame, after the props' culling: the flying copies, the toppled poles, the rubble; once a second,
   * what's been away a minute and is out of `view` comes back. `dt` 0 while paused.
   */
  frame(dt: number, simDt: number, view: GroundRect): void {
    const props = this.d.city.props;
    if (props && this.knockFx && this.poleFx) {
      props.beginDynamic();
      this.knockFx.update(dt, view);
      this.poleFx.update(dt, view);
      props.endDynamic();
      this.restoreClock += dt;
      if (this.restoreClock >= 1) {
        this.restoreClock = 0;
        this.knockables!.restore(view, this.putBack);
        this.poles!.restore(view, this.lift);
      }
    }
    this.d.fracture?.frame(simDt, view);
    this.d.own?.()?.pieces.update(simDt, this.d.viewer?.());
    this.destruction.update(simDt);
    this.destruction.draw(view);
  }

  /** A fresh life: everything stands again, the walls are whole. */
  reset(): void {
    this.knockables?.reset(this.putBack);
    this.knockFx?.clear();
    this.poles?.reset(this.lift);
    this.breaches.reset();
    this.d.fracture?.clear();
    this.d.own?.()?.pieces.clear();
    this.destruction.clear();
  }
}
