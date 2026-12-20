/**
 * Curbside runtime bridge for Fresnel's GTA V-class Pedestrian AI (`v7.42.0`).
 *
 * Connects `ShockEventBus` (spatial-hash sight cones + staggered ripple delays),
 * district-calibrated `BraveryProfile` rolls (`CURBSIDE_BRAVERY_BY_DISTRICT`),
 * `CURBSIDE_SHOCK_EVENT_OVERRIDES`, weapon-unease rules (held vs slung/holstered),
 * and `CityEventDirector` ambient events directly to `SidewalkCrowdSim`.
 */
import {
  CityEventDirector,
  DEFAULT_BRAVERY_PROFILES,
  ShockEventBus,
  decideFightOrFlee,
  emitWeaponUnease,
  rollBraveryFromMix,
  type BraveryId,
  type PlayerHeldWeapon,
  type ShockEventKind,
  type WeaponCarryState,
} from '../../src/ai/pedestrianAI';
import type { SidewalkCrowdSim, SidewalkPed } from '../../src/ai/sidewalks';
import { crashBystanderReaction, crashReactionPause } from './lifeReactions';
import {
  CURBSIDE_BRAVERY_BY_DISTRICT,
  CURBSIDE_SHOCK_EVENT_OVERRIDES,
  type CurbsideDistrictKind,
} from './crowdProfile';

export interface CurbsidePedAiConfig {
  readonly seed: number;
  readonly districtAt: (x: number, z: number) => CurbsideDistrictKind;
  readonly onCarAlarm?: (x: number, z: number) => void;
  readonly onToast?: (msg: string) => void;
}

export class CurbsidePedAiRuntime {
  readonly bus: ShockEventBus;
  readonly director: CityEventDirector;
  private readonly braveryByPed = new Map<number, BraveryId>();
  private readonly pedById = new Map<number, SidewalkPed>();
  private readonly districtAt: (x: number, z: number) => CurbsideDistrictKind;
  private readonly onCarAlarm?: (x: number, z: number) => void;
  private rngState: number;
  private indexTimer = 0;
  private uneaseTimer = 0;

  constructor(private readonly crowd: SidewalkCrowdSim, cfg: CurbsidePedAiConfig) {
    this.rngState = (cfg.seed ^ 0x9e3779b9) >>> 0 || 1;
    this.districtAt = cfg.districtAt;
    this.onCarAlarm = cfg.onCarAlarm;
    this.bus = new ShockEventBus(cfg.seed, CURBSIDE_SHOCK_EVENT_OVERRIDES, 24);
    this.director = new CityEventDirector(cfg.seed + 17);
    this.refreshIndex();
  }

  private rand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967296;
  }

  private braveryOf(p: SidewalkPed): BraveryId {
    let b = this.braveryByPed.get(p.id);
    if (b) return b;
    if (p.gangId) {
      b = 'gang';
    } else if (p.temper === 'armed') {
      b = this.rand() < 0.45 ? 'guard' : 'tough';
    } else if (p.temper === 'fighter') {
      b = 'tough';
    } else {
      const dist = this.districtAt(p.x, p.z);
      b = rollBraveryFromMix(CURBSIDE_BRAVERY_BY_DISTRICT[dist], () => this.rand());
    }
    this.braveryByPed.set(p.id, b);
    return b;
  }

  refreshIndex(): void {
    this.pedById.clear();
    const peds = this.crowd.pedestrians;
    for (let i = 0; i < peds.length; i++) this.pedById.set(peds[i].id, peds[i]);
    this.bus.rebuildIndex(peds, (p) => (p as SidewalkPed).mode !== 'down');
  }

  /** Broadcast a shock event (gunshot, explosion, crash, ragdoll, weaponDrawn, carAlarm) with ripple delays. */
  emit(
    kind: ShockEventKind,
    x: number,
    z: number,
    opts?: { isPlayerSource?: boolean; sourceId?: number; weaponCarry?: WeaponCarryState },
  ): number {
    return this.bus.emit(kind, x, z, opts);
  }

  /** Tick staggered reactions, weapon-unease pulses, and ambient CityEventDirector timers. */
  tick(
    dt: number,
    playerX: number,
    playerZ: number,
    playerSpeed: number,
    onFoot: boolean,
    heldWeaponId: string,
  ): void {
    this.indexTimer -= dt;
    if (this.indexTimer <= 0) {
      this.indexTimer = 0.18;
      this.refreshIndex();
    }

    // C2: Only a visibly held weapon emits unease; holstered/slung does not.
    const held: PlayerHeldWeapon =
      heldWeaponId === 'pistol' || heldWeaponId === 'smg' || heldWeaponId === 'shotgun'
        ? 'firearm'
        : heldWeaponId === 'taser'
          ? 'melee'
          : 'none';
    if (onFoot && held !== 'none') {
      this.uneaseTimer -= dt;
      if (this.uneaseTimer <= 0) {
        this.uneaseTimer = 0.9;
        emitWeaponUnease(this.bus, playerX, playerZ, 'held', true);
      }
    }

    const ready = this.bus.tick(dt);
    for (let i = 0; i < ready.length; i++) {
      const r = ready[i];
      const ped = this.pedById.get(r.pedId);
      if (!ped || ped.mode === 'down' || ped.burning > 0) continue;
      const profile = DEFAULT_BRAVERY_PROFILES[this.braveryOf(ped)];
      const kind = r.event.kind;

      if (kind === 'weaponDrawn') {
        if (ped.mode === 'walk' && r.dist < 14 && profile.id !== 'gang' && profile.id !== 'guard') {
          this.crowd.scare(ped, r.event.x, r.event.z, 2.8);
        }
        continue;
      }

      if (kind === 'gunshot' || kind === 'explosion') {
        const fight = decideFightOrFlee(profile, held, ped.gangId ? 2 : 0, () => this.rand()) === 'fight';
        if (fight && r.dist <= 26 && (ped.temper === 'armed' || ped.gangId)) {
          this.crowd.provoke(ped, r.event.x, r.event.z);
        } else {
          this.crowd.scare(ped, r.event.x, r.event.z, kind === 'explosion' ? 5.8 : 4.8);
          if (r.dist <= 11 && profile.id !== 'tough' && profile.id !== 'gang' && profile.id !== 'guard') {
            ped.cower = Math.max(ped.cower, 1.1 + this.rand() * 1.1);
          }
        }
        continue;
      }

      if (kind === 'crash') {
        const toward = Math.atan2(r.event.x - ped.x, r.event.z - ped.z);
        const off = Math.atan2(Math.sin(toward - ped.yaw), Math.cos(toward - ped.yaw));
        const reaction = crashBystanderReaction({
          dist: r.dist,
          impact: 14,
          bravery: profile.id,
          facingOffset: off,
          roll: this.rand(),
        });
        if (reaction === 'flee') {
          this.crowd.scare(ped, r.event.x, r.event.z, 3.2);
        } else if (reaction === 'flinch') {
          this.crowd.scare(ped, r.event.x, r.event.z, 1.2);
        } else if (reaction !== 'ignore') {
          ped.yaw = toward;
          ped.pauseTimer = Math.max(ped.pauseTimer, crashReactionPause(reaction, this.rand()));
        }
        continue;
      }

      if (kind === 'ragdoll' && r.dist <= 14) {
        if (decideFightOrFlee(profile, held, 0, () => this.rand()) === 'fight') {
          ped.yaw = Math.atan2(r.event.x - ped.x, r.event.z - ped.z);
          ped.pauseTimer = Math.max(ped.pauseTimer, 0.9);
        } else {
          this.crowd.scare(ped, r.event.x, r.event.z, 3.0);
        }
        continue;
      }

      if (kind === 'carAlarm' && r.dist <= 18 && ped.mode === 'walk') {
        ped.yaw = Math.atan2(r.event.x - ped.x, r.event.z - ped.z);
        ped.pauseTimer = Math.max(ped.pauseTimer, 0.6 + this.rand() * 0.6);
      }
    }

    // P9: Ambient City Event Director (ticks at 0.5× when the player stands still)
    const dirEvents = this.director.tick(dt, playerSpeed);
    for (let i = 0; i < dirEvents.length; i++) {
      const ev = dirEvents[i];
      if (ev === 'carAlarm') {
        const ax = playerX + (this.rand() - 0.5) * 44;
        const az = playerZ + (this.rand() - 0.5) * 44;
        this.bus.emit('carAlarm', ax, az, { isPlayerSource: false });
        this.onCarAlarm?.(ax, az);
      } else if (ev === 'streetFight') {
        // Pair two nearby tough/fighter pedestrians for an ambient scuffle
        const peds = this.crowd.pedestrians;
        let a: SidewalkPed | null = null;
        for (let j = 0; j < peds.length; j++) {
          const p = peds[j];
          if (p.mode !== 'walk') continue;
          const d = Math.hypot(p.x - playerX, p.z - playerZ);
          if (d < 16 || d > 42) continue;
          if (!a) {
            a = p;
          } else if (Math.hypot(p.x - a.x, p.z - a.z) < 9) {
            a.yaw = Math.atan2(p.x - a.x, p.z - a.z);
            p.yaw = Math.atan2(a.x - p.x, a.z - p.z);
            this.bus.emit('ragdoll', (a.x + p.x) * 0.5, (a.z + p.z) * 0.5, { isPlayerSource: false });
            break;
          }
        }
      }
    }
  }
}
