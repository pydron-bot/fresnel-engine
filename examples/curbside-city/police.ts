/**
 * Curbside 1–5★ Wanted Director, Witness System, Police Search Circle, Roadblocks & Scanner
 * (`examples/curbside-city/police.ts`) — 1:1 gameplay parity for Fresnel Engine (`v3.9.0`).
 */
import * as THREE from 'three';
import { PER_RANK } from './economy';

export const WANTED_TITLES = ['', 'WANTED', 'HOT PURSUIT', 'ROADBLOCKS', 'SWAT RESPONSE', 'CHOPPER'] as const;
export const SEARCH_RADII = [0, 75, 100, 125, 150, 170] as const;

export interface PendingWitness {
  x: number;
  z: number;
  timer: number;
  starsToAdd: number;
  reason: string;
}

export interface SearchCircle {
  x: number;
  z: number;
  radius: number;
}

export interface RoadblockState {
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  smashed: boolean;
  group: THREE.Group;
}

export class WantedDirector {
  stars = 0;
  peakStars = 0;
  evadeTimer = 0;
  evading = false;
  blinkPhase = 0;
  searchCircle: SearchCircle | null = null;
  witness: PendingWitness | null = null;
  lastScannerLine = '';
  scannerTimer = 0;

  // 5★ Helicopter Door Gunner warning ring & refuel cycle
  heliFuel = 55;
  heliRefueling = false;
  gunnerCooldown = 4.0;
  gunnerAimPos: { x: number; z: number; charge: number } | null = null;

  roadblock: RoadblockState | null = null;

  /**
   * Report a crime. If a cop is within 60 m or `againstPolice` is true, stars apply immediately;
   * otherwise a 3.2 s passer-by witness call starts (player can flee >45 m or knock out witness to stop!).
   * Civilian crimes cap at 3★; 4★ and 5★ require attacking police!
   */
  reportCrime(opts: {
    x: number;
    z: number;
    deltaStars: number;
    againstPolice: boolean;
    nearestCopDist: number;
    reason: string;
    district: string;
    carLabel: string;
  }): { escalated: boolean; newStars: number; scannerLine?: string; witnessStarted?: boolean } {
    const cap = opts.againstPolice ? 5 : 3;
    const immediate = opts.againstPolice || opts.nearestCopDist < 60 || this.stars >= 1;

    if (!immediate) {
      if (!this.witness) {
        this.witness = { x: opts.x, z: opts.z, timer: 3.2, starsToAdd: Math.max(1, opts.deltaStars), reason: opts.reason };
        return { escalated: false, newStars: this.stars, witnessStarted: true };
      }
      return { escalated: false, newStars: this.stars };
    }

    const prev = this.stars;
    const target = Math.min(cap, Math.max(this.stars, Math.floor(this.stars + opts.deltaStars)));
    this.stars = Math.max(this.stars, target);
    if (this.stars > this.peakStars) this.peakStars = this.stars;
    this.updateSearchCircle(opts.x, opts.z);
    this.evadeTimer = 0;
    this.evading = false;

    let scannerLine: string | undefined;
    if (this.stars > prev) {
      scannerLine = `DISPATCH: ${WANTED_TITLES[this.stars]} (${this.stars}★) — ${opts.carLabel} in ${opts.district} (${opts.reason})`;
      this.lastScannerLine = scannerLine;
      this.scannerTimer = 5.5;
    }
    return { escalated: this.stars > prev, newStars: this.stars, scannerLine };
  }

  updateSearchCircle(x: number, z: number): void {
    if (this.stars <= 0) {
      this.searchCircle = null;
      return;
    }
    this.searchCircle = { x, z, radius: SEARCH_RADII[Math.min(5, Math.max(1, this.stars))] };
  }

  clearHeat(): void {
    this.stars = 0;
    this.evadeTimer = 0;
    this.evading = false;
    this.searchCircle = null;
    this.witness = null;
    this.gunnerAimPos = null;
  }

  /** Step witness countdown, Search Circle star-by-star fade, and 5★ heli gunner cycle. */
  step(
    dt: number,
    playerX: number,
    playerZ: number,
    nearestCopDist: number,
    inSmoke: boolean,
    ghostRank: number,
    district: string,
    carLabel: string,
  ): {
    witnessTriggered: boolean;
    starDropped: boolean;
    scannerLine?: string;
    gunnerFired?: { x: number; z: number };
  } {
    let witnessTriggered = false;
    let starDropped = false;
    let scannerLine: string | undefined;
    let gunnerFired: { x: number; z: number } | undefined;

    if (this.scannerTimer > 0) this.scannerTimer = Math.max(0, this.scannerTimer - dt);

    // 1. Witness call-in timer (escape > 48m or hide in smoke to cancel!)
    if (this.witness) {
      const wd = Math.hypot(playerX - this.witness.x, playerZ - this.witness.z);
      if (wd > 48 || inSmoke) {
        this.witness = null;
      } else {
        this.witness.timer -= dt;
        if (this.witness.timer <= 0) {
          const w = this.witness;
          this.witness = null;
          this.stars = Math.min(3, Math.max(1, this.stars + w.starsToAdd));
          if (this.stars > this.peakStars) this.peakStars = this.stars;
          this.updateSearchCircle(playerX, playerZ);
          witnessTriggered = true;
          scannerLine = `911 CALL: Witness reported ${w.reason} — ${carLabel} in ${district}!`;
          this.lastScannerLine = scannerLine;
          this.scannerTimer = 5.5;
        }
      }
    }

    // 2. Police sight vs Search Circle evasion
    if (this.stars > 0) {
      const spotted = !inSmoke && nearestCopDist < (this.stars >= 4 ? 46 : 36);
      if (spotted) {
        this.updateSearchCircle(playerX, playerZ);
        this.evadeTimer = 0;
        this.evading = false;
      } else if (this.searchCircle) {
        const distOut = Math.hypot(playerX - this.searchCircle.x, playerZ - this.searchCircle.z);
        const outside = distOut > this.searchCircle.radius || inSmoke;
        this.evading = outside;
        if (outside) {
          this.blinkPhase += dt * 7;
          const speedBonus = 1 + ghostRank * PER_RANK.ghost + (inSmoke ? 0.65 : 0);
          this.evadeTimer += dt * speedBonus;
          const fadeInterval = 6.5 + this.stars * 1.4;
          if (this.evadeTimer >= fadeInterval) {
            this.evadeTimer = 0;
            this.stars = Math.max(0, this.stars - 1);
            starDropped = true;
            if (this.stars === 0) {
              this.clearHeat();
              scannerLine = `DISPATCH: Suspect lost in ${district}. All units resume patrol.`;
              this.lastScannerLine = scannerLine;
              this.scannerTimer = 4.5;
            } else {
              this.updateSearchCircle(this.searchCircle.x, this.searchCircle.z);
            }
          }
        } else {
          this.evadeTimer = Math.max(0, this.evadeTimer - dt * 0.4);
        }
      }
    }

    // 3. 5★ Helicopter Refuel & Door Gunner bursts
    if (this.stars >= 5) {
      if (this.heliRefueling) {
        this.heliFuel += dt * 4.2;
        this.gunnerAimPos = null;
        if (this.heliFuel >= 55) {
          this.heliFuel = 55;
          this.heliRefueling = false;
          scannerLine = 'AIR-1: Refueled and back on station!';
          this.lastScannerLine = scannerLine;
          this.scannerTimer = 4.0;
        }
      } else {
        this.heliFuel -= dt;
        if (this.heliFuel <= 0) {
          this.heliRefueling = true;
          this.gunnerAimPos = null;
          scannerLine = 'AIR-1: Low fuel — breaking off to refuel!';
          this.lastScannerLine = scannerLine;
          this.scannerTimer = 4.0;
        } else if (!inSmoke) {
          if (this.gunnerAimPos) {
            this.gunnerAimPos.charge += dt / 1.35;
            if (this.gunnerAimPos.charge >= 1) {
              gunnerFired = { x: this.gunnerAimPos.x, z: this.gunnerAimPos.z };
              this.gunnerAimPos = null;
              this.gunnerCooldown = 4.2;
            }
          } else {
            this.gunnerCooldown -= dt;
            if (this.gunnerCooldown <= 0) {
              this.gunnerAimPos = { x: playerX, z: playerZ, charge: 0 };
            }
          }
        }
      }
    } else {
      this.gunnerAimPos = null;
      this.heliFuel = Math.min(55, this.heliFuel + dt * 2);
      this.heliRefueling = false;
    }

    return { witnessTriggered, starDropped, scannerLine, gunnerFired };
  }

  /** Build or relocate a 3★+ Police Roadblock ahead of the player. */
  ensureRoadblock(scene: THREE.Scene, x: number, z: number, yaw: number): RoadblockState {
    if (!this.roadblock) {
      const g = new THREE.Group();
      const barrierMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.6 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
      for (const ox of [-3.4, 0, 3.4]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.05, 0.55), barrierMat);
        b.position.set(ox, 0.52, 0);
        b.castShadow = true;
        g.add(b);
        const st = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.24, 0.58), stripeMat);
        st.position.set(ox, 0.72, 0);
        g.add(st);
      }
      // Flashing red/blue strobe cones
      const coneL = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.75, 8), new THREE.MeshBasicMaterial({ color: 0x3b82f6 }));
      coneL.position.set(-5.2, 0.38, 0.4);
      const coneR = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.75, 8), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      coneR.position.set(5.2, 0.38, 0.4);
      g.add(coneL, coneR);
      scene.add(g);
      this.roadblock = { active: true, x, z, yaw, smashed: false, group: g };
    }
    this.roadblock.active = true;
    this.roadblock.smashed = false;
    this.roadblock.x = x;
    this.roadblock.z = z;
    this.roadblock.yaw = yaw;
    this.roadblock.group.visible = true;
    this.roadblock.group.position.set(x, 0, z);
    this.roadblock.group.rotation.y = yaw;
    return this.roadblock;
  }

  hideRoadblock(): void {
    if (this.roadblock) {
      this.roadblock.active = false;
      this.roadblock.group.visible = false;
    }
  }
}
