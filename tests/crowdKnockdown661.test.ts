/**
 * v6.6.1 fixes: the crowd waits at the kerb without jittering, keeps out of each other and out of the player on
 * foot; the player's ragdoll rests on the ground in one piece, and always gets back up (stun timers + watchdog).
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  PED_BODY_GAP,
  PED_PLAYER_GAP,
  RoadGraph,
  SidewalkCrowdSim,
  crossingPoint,
  type CrossingVehicleView,
} from '../src/kits/urban/index';
import {
  CharacterActor,
  RAGDOLL_REST_HEIGHT,
} from '../src/kits/characters/index';
import { KNOCK_DEFAULT, KNOCK_WATCHDOG, PlayerKnockdown } from '../examples/curbside-city/knockdown';

const DT = 1 / 60;
const PLAYER_FAR = { x: 9999, z: 9999, inCar: true, alive: true };

function minPairDistance(sim: SidewalkCrowdSim, ids: number[]): number {
  let m = Infinity;
  for (let a = 0; a < ids.length; a++) {
    for (let b = a + 1; b < ids.length; b++) {
      const p = sim.pedestrians[ids[a]];
      const q = sim.pedestrians[ids[b]];
      m = Math.min(m, Math.hypot(p.x - q.x, p.z - q.z));
    }
  }
  return m;
}

describe('v6.6.1 crowd: kerb waiting and personal space', () => {
  it('a crowd waiting at a busy crossing settles and stands still (no shuffling, no turning to and fro)', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 64, roadWidth: 16 });
    const sim = new SidewalkCrowdSim(graph, 12, { seed: 7 });
    const c = sim.network.crossings.find((cr) => !cr.hasSignal) ?? sim.network.crossings[0];
    // Six people arrive at the same kerb together, all with nearly the same line over (the worst case).
    const ids = [0, 1, 2, 3, 4, 5];
    const spot = crossingPoint(c, 1, 0, false, { x: 0, z: 0 });
    ids.forEach((id, k) => {
      const p = sim.pedestrians[id];
      p.pace = 0.6 + k * 1e-4;
      p.mode = 'walk';
      p.x = spot.x + c.ox * (1.5 + (k % 3) * 0.4) + c.ax * 1.2;
      p.z = spot.z + c.oz * (1.5 + (k % 3) * 0.4) + c.az * 1.2;
      p.walk.cross = c.id;
      p.walk.from = 1;
      p.walk.leg = 0;
      p.kerb = true;
      p.kerbWait = 0;
      p.kerbGo = -1;
    });
    // Everyone else far away.
    for (let i = 6; i < sim.pedestrians.length; i++) {
      sim.pedestrians[i].x = 5000 + i * 3;
      sim.pedestrians[i].z = 5000;
    }
    // A stream of traffic keeps the crossing from ever being clear.
    const car: CrossingVehicleView = { x: c.x + c.ox * 10, z: c.z + c.oz * 10, vx: -c.ox * 14, vz: -c.oz * 14 };
    const cars = [car];
    const step = () => sim.update(DT, 10, 13, 0, PLAYER_FAR, cars, null);
    for (let i = 0; i < 240; i++) step();
    const yaw0 = ids.map((id) => sim.pedestrians[id].yaw);
    const pos0 = ids.map((id) => [sim.pedestrians[id].x, sim.pedestrians[id].z]);
    let travel = 0;
    let turn = 0;
    for (let i = 0; i < 360; i++) {
      const before = ids.map((id) => [sim.pedestrians[id].x, sim.pedestrians[id].z, sim.pedestrians[id].yaw]);
      step();
      ids.forEach((id, k) => {
        const p = sim.pedestrians[id];
        travel = Math.max(travel, Math.hypot(p.x - before[k][0], p.z - before[k][1]));
        let dy = Math.abs(p.yaw - before[k][2]);
        if (dy > Math.PI) dy = Math.PI * 2 - dy;
        turn = Math.max(turn, dy);
      });
    }
    for (const id of ids) expect(sim.pedestrians[id].kerb).toBe(true);
    // Still: under 2 mm a frame and no visible turning, nobody more than a few cm from where they settled.
    expect(travel).toBeLessThan(0.002);
    expect(turn).toBeLessThan(0.01);
    ids.forEach((id, k) => {
      const p = sim.pedestrians[id];
      expect(Math.hypot(p.x - pos0[k][0], p.z - pos0[k][1])).toBeLessThan(0.05);
      let dy = Math.abs(p.yaw - yaw0[k]);
      if (dy > Math.PI) dy = Math.PI * 2 - dy;
      expect(dy).toBeLessThan(0.05);
    });
    // …and apart.
    expect(minPairDistance(sim, ids)).toBeGreaterThan(PED_BODY_GAP - 0.03);
    // The traffic stops: every one of them, the back of the queue too, steps off and crosses.
    cars.length = 0;
    const crossed = new Set<number>();
    for (let i = 0; i < 60 * 20; i++) {
      step();
      for (const id of ids) if (sim.pedestrians[id].crossing) crossed.add(id);
    }
    expect([...crossed].sort()).toEqual(ids);
  });

  it('people never stand inside each other, nor inside the player on foot', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 64, roadWidth: 16 });
    const sim = new SidewalkCrowdSim(graph, 30, { seed: 11 });
    sim.seedAround(0, 0);
    // Pile 20 of them onto the player's spot, half walking each way.
    const w = sim.network.walks[0];
    const px = w.xs[1];
    const pz = w.zs[1];
    const ids: number[] = [];
    for (let i = 0; i < 20; i++) {
      const p = sim.pedestrians[i];
      p.x = px + (i % 5) * 0.05;
      p.z = pz + Math.floor(i / 5) * 0.05;
      p.mode = 'walk';
      ids.push(i);
    }
    const player = { x: px + 0.1, z: pz + 0.1, inCar: false, alive: true };
    for (let i = 0; i < 90; i++) sim.update(DT, 10 + i * DT, 13, 0, player, [], null);
    expect(minPairDistance(sim, ids)).toBeGreaterThan(PED_BODY_GAP * 0.9);
    for (const id of ids) {
      const p = sim.pedestrians[id];
      expect(Math.hypot(p.x - player.x, p.z - player.z)).toBeGreaterThan(PED_PLAYER_GAP - 0.02);
    }
  });

  it('two walking straight at each other step aside and pass instead of stopping nose to nose', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 64, roadWidth: 16 });
    const sim = new SidewalkCrowdSim(graph, 2, { seed: 3 });
    const [a, b] = sim.pedestrians;
    // Both on the same walk, facing each other 6 m apart.
    const w = sim.network.walks[0];
    a.walk.walk = b.walk.walk = 0;
    a.walk.i = w.xs.length - 1;
    a.walk.dir = 1;
    b.walk.i = 0;
    b.walk.dir = -1;
    const mx = (w.xs[0] + w.xs[w.xs.length - 1]) / 2;
    const mz = (w.zs[0] + w.zs[w.zs.length - 1]) / 2;
    const ux = (w.xs[w.xs.length - 1] - w.xs[0]) / Math.hypot(w.xs[w.xs.length - 1] - w.xs[0], w.zs[w.zs.length - 1] - w.zs[0]);
    const uz = (w.zs[w.zs.length - 1] - w.zs[0]) / Math.hypot(w.xs[w.xs.length - 1] - w.xs[0], w.zs[w.zs.length - 1] - w.zs[0]);
    a.x = mx - ux * 3;
    a.z = mz - uz * 3;
    b.x = mx + ux * 3;
    b.z = mz + uz * 3;
    for (const p of [a, b]) {
      p.mode = 'walk';
      p.pace = 0.7;
      p.pauseTimer = 0;
    }
    const along0 = (b.x - a.x) * ux + (b.z - a.z) * uz;
    let closest = Infinity;
    for (let i = 0; i < 300; i++) {
      a.pauseTimer = b.pauseTimer = 0;
      sim.update(DT, 10 + i * DT, 13, 0, PLAYER_FAR, [], null);
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
    }
    const along1 = (b.x - a.x) * ux + (b.z - a.z) * uz;
    expect(along0).toBeGreaterThan(0);
    // They got past each other…
    expect(along1).toBeLessThan(0);
    // …without walking through each other.
    expect(closest).toBeGreaterThan(PED_BODY_GAP - 0.03);
  });
});

describe('v6.6.1 player knockdowns: rest on the ground, in one piece, and always get up', () => {
  it('times each knockdown (blast 2 s, own car 2.5 s, bike 1.6 s), never shortening a longer stun', () => {
    for (const secs of [2, 2.5, 1.6]) {
      const k = new PlayerKnockdown();
      k.knock(secs);
      let t = 0;
      let up = false;
      while (!up && t < 10) {
        up = k.step(DT, true);
        t += DT;
      }
      expect(t).toBeCloseTo(secs, 1);
    }
    const k = new PlayerKnockdown();
    k.knock(2.5);
    for (let i = 0; i < 30; i++) k.step(DT, true);
    k.knock(1);
    let t = 0.5;
    while (!k.step(DT, true)) t += DT;
    expect(t).toBeCloseTo(2.5, 1);
  });

  it('an untimed ragdoll (a car hit) is up after KNOCK_DEFAULT s; the watchdog stands anyone up within KNOCK_WATCHDOG s of the last knock', () => {
    const k = new PlayerKnockdown();
    let t = 0;
    while (!k.step(DT, true)) t += DT;
    expect(t).toBeCloseTo(KNOCK_DEFAULT, 1);
    // A stun far too long (a bad caller): the watchdog wins.
    const w = new PlayerKnockdown();
    w.knock(60);
    t = 0;
    while (!w.step(DT, true)) t += DT;
    expect(t).toBeCloseTo(KNOCK_WATCHDOG, 1);
    expect(w.watchdogTrips).toBe(1);
    // Standing (or in a car) clears whatever was pending.
    w.knock(2);
    w.step(DT, false);
    expect(w.stunned).toBe(0);
  });

  it('the ragdoll comes to rest on the ground surface (not 8 cm up the middle of the body) with every link attached', () => {
    const scene = new THREE.Scene();
    const ground = (x: number) => (x > 2 ? 0.15 : 0); // a kerb
    const actor = new CharacterActor(scene, (x) => ground(x), new THREE.Vector3(0, 0, 0));
    actor.update(DT, 0, { moveX: 0, moveY: 0, cameraYaw: 0, sprint: false, jump: false });
    actor.triggerRagdoll(new THREE.Vector3(1, 0.4, 0.2), 10);
    for (let i = 0; i < 180; i++) actor.update(DT, i * DT, null);
    expect(actor.ragdoll).toBe(true);
    const a = actor as unknown as { joints: THREE.Vector3[]; links: { a: number; b: number; len: number }[] };
    a.joints.forEach((j, i) => {
      expect(j.y).toBeGreaterThanOrEqual(ground(j.x) + RAGDOLL_REST_HEIGHT[i] - 0.02);
      // …and lying there, not floating.
      expect(j.y).toBeLessThan(ground(j.x) + RAGDOLL_REST_HEIGHT[i] + 0.35);
    });
    let stretch = 0;
    for (const l of a.links) stretch = Math.max(stretch, Math.abs(a.joints[l.a].distanceTo(a.joints[l.b]) - l.len));
    expect(stretch).toBeLessThan(0.04);
    // Standing up puts it back upright on its feet.
    actor.standUp();
    for (let i = 0; i < 120; i++) actor.update(DT, 3 + i * DT, { moveX: 0, moveY: 0, cameraYaw: 0, sprint: false, jump: false });
    expect(actor.ragdoll).toBe(false);
    expect(a.joints[0].y).toBeGreaterThan(0.8);
  });
});

describe('v6.6.1 road-ragers come for the player (original draggedOut.ts rager, npcActs.ts odds)', () => {
  it('goes for the door by temper, and fights or shouts once the player is out', async () => {
    const { rageGoesForDoor, rageDragOutcome, RoadRageDoor, STOPPED_FOR, DOOR_STILL, RAGE_RETRY } = await import('../examples/curbside-city/roadRageDoor');
    // RAGE_DOOR: hothead 0.9, cautious 0.15.
    expect(rageGoesForDoor('hothead', 0.89)).toBe(true);
    expect(rageGoesForDoor('hothead', 0.91)).toBe(false);
    expect(rageGoesForDoor('cautious', 0.2)).toBe(false);
    // RAGE: hothead [0.35 steal, 0.45 fight]: steal fights here, the rest shout.
    expect(rageDragOutcome('hothead', 0.1)).toBe('fight');
    expect(rageDragOutcome('hothead', 0.79)).toBe('fight');
    expect(rageDragOutcome('hothead', 0.81)).toBe('shout');
    expect(rageDragOutcome('unknown-trait', 0.5)).toBe('fight');
    // Only once the player's car has stood still STOPPED_FOR s (on foot: at once); one try per rager per RAGE_RETRY s.
    const door = new RoadRageDoor();
    let looked = false;
    for (let t = 0; t < STOPPED_FOR - 0.1; t += 0.1) looked ||= door.tick(0.1, true, DOOR_STILL - 0.5);
    expect(looked).toBe(false);
    for (let t = 0; t < 0.6 && !looked; t += 0.1) looked = door.tick(0.1, true, 0);
    expect(looked).toBe(true);
    expect(door.tick(0.6, true, DOOR_STILL + 1)).toBe(false);
    expect(new RoadRageDoor().tick(0.6, false, 30)).toBe(true);
    const rager = {};
    expect(door.tryRager(rager, 10)).toBe(true);
    expect(door.tryRager(rager, 10 + RAGE_RETRY - 1)).toBe(false);
    expect(door.tryRager(rager, 10 + RAGE_RETRY + 1)).toBe(true);
  });
});
