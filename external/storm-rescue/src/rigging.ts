/**
 * Opt-in `?next=1` Storm Rescue rigging (`RopeSim`/`RopeView` + `ClothSim`/`ClothView`).
 * Strictly visual — never touches buoyancy, rules, boarding timing, or scores.
 */
import * as THREE from 'three/webgpu';
import { ClothSim, ClothView, RopeSim, RopeView } from 'fresnel-engine/experimental';
import type { Actors } from './actors';
import type { Boat } from './boat';
import * as L from './layout';
import { WIND } from './wind';
import type { World } from './world';

const MOORING_BOW: readonly [number, number, number] = [1.18, 1.32, 3.6];
const MOORING_STERN: readonly [number, number, number] = [1.26, 1.12, -3.2];
const BOLLARD_BOW = { x: L.JETTY.x - L.JETTY_HALF - 0.1, y: L.JETTY.deck + 0.35, z: L.START.z + 5.2 };
const BOLLARD_STERN = { x: L.JETTY.x - L.JETTY_HALF - 0.1, y: L.JETTY.deck + 0.35, z: L.START.z - 5.2 };
const DAVIT_STBD: readonly [number, number, number] = [1.45, 1.48, -0.35];
const DAVIT_PORT: readonly [number, number, number] = [-1.45, 1.48, -0.35];

export function shouldAttachRescueLine(p: { boarded: boolean; doing: string; float: unknown; y: number }): boolean {
  if (p.boarded) return false;
  return p.doing === 'swim' || p.doing === 'hang' || (p.doing === 'move' && p.float !== null && p.y < L.JETTY.deck - 0.5);
}

export class StormRigging {
  readonly ropeSim: RopeSim;
  readonly ropeView: RopeView;
  readonly clothSim: ClothSim;
  readonly clothView: ClothView;
  private readonly mastFlagId: number;
  private readonly jettyFlagId: number;
  private wreckSailId: number | null = null;
  private readonly poleMesh: THREE.Mesh;
  private bowLineId: number | null = null;
  private sternLineId: number | null = null;
  private towLineId: number | null = null;
  private towSide = 1;
  private readonly towTarget = { x: 0, y: 0, z: 0 };
  private readonly boatFrame = {
    position: { x: 0, y: 0, z: 0 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
  };
  private readonly wreckFrame = {
    position: { x: 0, y: 0, z: 0 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
  };
  private readonly windVec = { x: 0, y: 0, z: 0 };

  constructor(
    scene: THREE.Scene,
    private readonly boat: Boat,
    private readonly world: World,
    private readonly actors: Actors,
    phone: boolean,
  ) {
    // 1. Ropes (`1` instanced draw for ropes, `1` for festoon bulbs).
    this.ropeSim = new RopeSim({
      capacity: 8,
      points: phone ? 11 : 17,
      ground: L.footing,
      water: (x, z) => world.sea.sample(x, z).height,
    });
    this.ropeView = new RopeView(this.ropeSim, { pieces: phone ? 20 : 36, lamps: 48 });
    scene.add(this.ropeView.object);

    // Harbour festoon light strings strung between the jetty's real lamp posts.
    const jettyLamps = L.LAMPS.slice(0, 3);
    for (let i = 0; i < jettyLamps.length - 1; i++) {
      const a = jettyLamps[i], b = jettyLamps[i + 1];
      const y = (a.y ?? L.JETTY.deck) + 3.45;
      const dx = b.x - a.x, dz = b.z - a.z;
      const id = this.ropeSim.add({
        from: { x: a.x, y, z: a.z },
        to: { x: b.x, y, z: b.z },
        length: Math.hypot(dx, dz) * 1.07,
        kind: 'lights',
      });
      this.ropeView.dress(id, { lamps: phone ? 10 : 18, lampColours: [0xffb454, 0xff9238, 0xffe0a8] });
    }

    // 2. Cloths (`1` instanced draw for boat pennant, jetty storm flag, & wreck stay-sail).
    this.clothSim = new ClothSim({
      capacity: 4,
      columns: phone ? 8 : 12,
      rows: phone ? 6 : 8,
      passes: phone ? 2 : 4,
      full: phone ? 1 : 3,
      ground: L.footing,
    });
    this.clothView = new ClothView(this.clothSim, { pieces: phone ? 1 : 2, distance: 160, near: 42, tear: true });
    scene.add(this.clothView.mesh);

    // Slim jetty flag pole right behind Rescue Seven's start berth.
    this.poleMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.08, 5.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x3b424b, roughness: 0.55, metalness: 0.72 }),
    );
    this.poleMesh.position.set(28.5, L.JETTY.deck + 2.6, 184);
    scene.add(this.poleMesh);

    this.syncFrames();
    this.mastFlagId = this.clothSim.add({
      kind: 'flag',
      size: [1.55, 0.85],
      pins: 'left',
      on: this.boatFrame,
      place: (u, v) => [0, 3.92 - v * 0.85, -2.31 - u * 1.55],
    });
    // Invented Rescue Seven coastal pennant (orange / navy / cream bands — not any real country's flag).
    this.clothView.dress(this.mastFlagId, {
      colours: [0xf26a1e, 0x183044, 0xf4efe4],
      pattern: 'bands',
      count: 3,
      thin: 0.58,
      tear: 0,
    });

    this.jettyFlagId = this.clothSim.add({
      kind: 'flag',
      size: [2.2, 1.25],
      pins: 'left',
      place: (u, v) => [28.5 + WIND.x * u * 2.2, L.JETTY.deck + 5.15 - v * 1.25, 184 + WIND.z * u * 2.2],
    });
    this.clothView.dress(this.jettyFlagId, {
      colours: [0xe69f24, 0x1b2f45],
      pattern: 'bands',
      count: 3,
      thin: 0.52,
      tear: 0.12,
    });

    this.syncWreckSail();
    this.syncMooring(true);
  }

  private syncWreckSail(): void {
    const show = this.world.wreck.visible && this.world.wreckGone < 1;
    if (show && this.wreckSailId === null) {
      this.wreckSailId = this.clothSim.add({
        kind: 'sail',
        size: [4.2, 3.1],
        pins: 'top',
        on: this.wreckFrame,
        place: (u, v) => [(u - 0.5) * 4.2, 8.2 - v * 3.1, 1.8 - v * 0.5],
      });
      this.clothView.dress(this.wreckSailId, {
        colours: [0xc9b48d, 0x7b5d3f],
        pattern: 'plain',
        thin: 0.42,
        tear: 0.72,
      });
    } else if (!show && this.wreckSailId !== null) {
      this.clothSim.remove(this.wreckSailId);
      this.wreckSailId = null;
    }
  }

  private syncFrames(): void {
    const bp = this.boat.root.position, bq = this.boat.root.quaternion;
    this.boatFrame.position.x = bp.x;
    this.boatFrame.position.y = bp.y;
    this.boatFrame.position.z = bp.z;
    this.boatFrame.quaternion.x = bq.x;
    this.boatFrame.quaternion.y = bq.y;
    this.boatFrame.quaternion.z = bq.z;
    this.boatFrame.quaternion.w = bq.w;
    const wp = this.world.wreck.position, wq = this.world.wreck.quaternion;
    this.wreckFrame.position.x = wp.x;
    this.wreckFrame.position.y = wp.y;
    this.wreckFrame.position.z = wp.z;
    this.wreckFrame.quaternion.x = wq.x;
    this.wreckFrame.quaternion.y = wq.y;
    this.wreckFrame.quaternion.z = wq.z;
    this.wreckFrame.quaternion.w = wq.w;
  }

  private syncMooring(forceAttach = false): void {
    const bp = this.boat.root.position;
    const dist = Math.hypot(bp.x - L.START.x, bp.z - L.START.z);
    if ((forceAttach || dist < 10.5) && this.bowLineId === null) {
      this.bowLineId = this.ropeSim.add({
        from: { on: this.boatFrame, at: MOORING_BOW },
        to: BOLLARD_BOW,
        length: 12.2,
        kind: 'mooring',
      });
      this.ropeView.dress(this.bowLineId, { colour: 0xd0bc92, laid: true });
      this.sternLineId = this.ropeSim.add({
        from: { on: this.boatFrame, at: MOORING_STERN },
        to: BOLLARD_STERN,
        length: 12.6,
        kind: 'mooring',
      });
      this.ropeView.dress(this.sternLineId, { colour: 0xd0bc92, laid: true });
    } else if (!forceAttach && dist >= 10.5 && this.bowLineId !== null) {
      this.ropeSim.remove(this.bowLineId);
      if (this.sternLineId !== null) this.ropeSim.remove(this.sternLineId);
      this.bowLineId = this.sternLineId = null;
    }
  }

  private syncRescueLine(): void {
    const bp = this.boat.root.position;
    let best: { x: number; y: number; z: number; d: number; side: number; taut: boolean } | null = null;
    for (const p of this.actors.boarding.people.values()) {
      // Only attach the rescue line to people actually in/over the water coming aboard — never people stepping ashore!
      if (!shouldAttachRescueLine(p)) continue;
      const d = Math.hypot(p.x - bp.x, p.z - bp.z);
      if (d > 20) continue;
      if (!best || d < best.d) {
        best = { x: p.x, y: p.y + (p.doing === 'swim' ? 0.35 : 0.95), z: p.z, d, side: p.side, taut: p.doing === 'hang' || p.doing === 'move' };
      }
    }
    if (!best) {
      if (this.towLineId !== null) {
        this.ropeSim.remove(this.towLineId);
        this.towLineId = null;
      }
      return;
    }
    this.towTarget.x = best.x;
    this.towTarget.y = best.y;
    this.towTarget.z = best.z;
    if (this.towLineId !== null && this.towSide !== best.side) {
      this.ropeSim.remove(this.towLineId);
      this.towLineId = null;
    }
    this.towSide = best.side;
    if (this.towLineId === null) {
      this.towLineId = this.ropeSim.add({
        from: { on: this.boatFrame, at: best.side >= 0 ? DAVIT_STBD : DAVIT_PORT },
        to: this.towTarget,
        length: Math.max(1.5, best.taut ? best.d * 1.01 : best.d * 1.18),
        kind: 'tow',
      });
      this.ropeView.dress(this.towLineId, { colour: 0xf26a1e, laid: true });
    } else {
      // Slack catenary while swimming toward the boat; taut straight pull when hauled aboard!
      const targetLen = Math.max(1.2, best.taut ? best.d * 1.01 : best.d * 1.16);
      this.ropeSim.setLength(this.towLineId, targetLen);
    }
  }

  get state(): { ropes: number; cloths: number; towActive: boolean; moored: boolean; tearBoat: number; tearJetty: number; tearWreck: number } {
    const sea = this.world.now.sea;
    return {
      ropes: (this.bowLineId !== null ? 2 : 0) + (this.towLineId !== null ? 1 : 0) + 2,
      cloths: this.wreckSailId !== null ? 3 : 2,
      towActive: this.towLineId !== null,
      moored: this.bowLineId !== null,
      tearBoat: Math.max(0, Math.min(0.82, (sea - 0.25) / 0.55)),
      tearJetty: Math.max(0.12, Math.min(0.75, (sea - 0.15) / 0.65)),
      tearWreck: Math.max(0.68, Math.min(0.92, 0.68 + sea * 0.24)),
    };
  }

  update(dt: number, camera: THREE.PerspectiveCamera, height: number): void {
    this.syncFrames();
    this.syncWreckSail();
    this.syncMooring();
    this.syncRescueLine();

    const sea = this.world.now.sea;
    const bp = this.boat.hull.renderPosition;
    const windSpeed = (4.2 + sea * 19.5) * (1 + this.world.gustAt(bp.x, bp.z) * 0.85);
    this.windVec.x = WIND.x * windSpeed;
    this.windVec.z = WIND.z * windSpeed;
    this.ropeSim.setWind(this.windVec.x, this.windVec.z);
    this.ropeSim.update(dt);
    this.ropeView.glow.value = this.world.dusk * 1.6;
    this.ropeView.update(dt, camera, height);

    // Flags whip harder and visibly tear/fray as the gale builds.
    const st = this.state;
    this.clothView.setTear(this.mastFlagId, st.tearBoat);
    this.clothView.setTear(this.jettyFlagId, st.tearJetty);
    if (this.wreckSailId !== null) this.clothView.setTear(this.wreckSailId, st.tearWreck);
    this.clothSim.setWind(this.windVec.x, this.windVec.z, 0);
    this.clothSim.update(dt);
    this.clothView.update(dt, camera);
  }

  dispose(): void {
    this.ropeView.dispose();
    this.clothView.dispose();
    this.poleMesh.removeFromParent();
    this.poleMesh.geometry.dispose();
    (this.poleMesh.material as THREE.Material).dispose();
  }
}
