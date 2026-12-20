import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../src/index';
import { RoadGraph } from '../src/kits/urban/index';
import { CurbsidePoliceForce, WantedDirector, type PoliceStepContext } from '../examples/curbside-city/police';
import {
  CurbsidePursuitAI,
  createPhysicsCar,
  setCarArchetype,
  stepCurbsideCar,
} from '../examples/curbside-city/curbsidePhysics';

const graph = RoadGraph.createGrid({ cols: 9, rows: 9, spacing: 64 });
function context(stars: number): PoliceStepContext {
  return {
    dt: 0.05,
    simTime: 0,
    stars,
    tracked: false,
    suspectX: 0,
    suspectZ: 0,
    suspectVx: 0,
    suspectVz: 0,
    suspectHeading: 0,
    suspectInCar: true,
    suspectArmed: true,
    suspectStunned: false,
    viewRect: null,
    graph,
    collision: null,
    otherCars: [],
  };
}

describe('local police response', () => {
  it.each([1, 2])(
    'dispatches to the report at %i star(s), with no fresh fixes or reinforcements while hidden',
    (stars) => {
      const force = new CurbsidePoliceForce();
      const ctx = context(stars);
      ctx.lead = { x: 0, z: 0 };
      ctx.tracked = true;
      ctx.suspectX = 68;
      ctx.viewRect = { minX: 26, maxX: 110, minZ: -42, maxZ: 42 };
      ctx.suspectVx = 18;
      for (let i = 0; i < 20; i++) force.step(ctx);
      expect(force.activePursuitCount).toBe(1);
      expect(force.radioTarget).toMatchObject({ x: 0, z: 0, vx: 0, vz: 0, known: true, seen: false });
      const { x, z } = force.slots[0].phys;
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(140);
      ctx.tracked = false;
      for (let i = 0; i < 120; i++) force.step(ctx);
      expect(force.radioTarget.known).toBe(false);
      expect(force.activePursuitCount).toBeLessThanOrEqual(1);
      force.loseCar(0);
      for (let i = 0; i < 120; i++) force.step(ctx);
      expect(force.activePursuitCount).toBe(0);
    },
  );

  it.each([1, 2])('lets a driver break contact at %i star(s) by ducking behind a building', (stars) => {
    const force = new CurbsidePoliceForce();
    const ctx = context(stars);
    force.spawnCrossingPursuit(0, 0, 0, 1);
    const car = force.slots[0].phys;
    car.z = -12;
    car.vz = 0;
    ctx.collision = new CollisionWorld(16);
    ctx.collision.addBoxCenter('block', 0, -6, 20, 4, 'building', 12);
    for (let i = 0; i < 80; i++) force.step(ctx);
    expect(force.seen).toBe(false);
    expect(force.slots[0].officerIds).toHaveLength(0);
    ctx.collision = null;
    for (let i = 0; i < 8; i++) force.step(ctx);
    expect(force.seen).toBe(true);
    expect(force.slots[0].officerIds).toHaveLength(stars);
  });

  it.each([1, 2])('a dispatch still reaches a stationary player before %i star(s) expire', (stars) => {
    const force = new CurbsidePoliceForce();
    const wanted = new WantedDirector();
    const ctx = context(stars);
    wanted.setHeatDirect(stars, 0, 0);
    for (let i = 0; i < 360 && wanted.stars > 0; i++) {
      ctx.tracked = wanted.tracked;
      ctx.lead = wanted.searchCircle;
      ctx.stars = wanted.stars;
      if (force.step(ctx).seen) break;
      for (const slot of force.slots) {
        if (!slot.inDuty) continue;
        const input = force.driveSlot(slot, ctx.stars, ctx.dt, graph, []);
        stepCurbsideCar(slot.phys, input, ctx.dt);
      }
      wanted.step(ctx.dt, 0, 0, force.seen, false, 0, 'Downtown', 'Sedan');
    }
    expect(force.seen).toBe(true);
  });

  it.each(['police', 'cop_bike'] as const)(
    'lets a driver outpace a %s at low stars but keeps three-star pursuit fast',
    (kind) => {
      for (const stars of [1, 2, 3]) {
        const force = new CurbsidePoliceForce(1);
        force.spawnCrossingPursuit(0, 0, 0, 1);
        const slot = force.slots[0];
        setCarArchetype(slot.phys, kind);
        slot.phys.vz = 26;
        const ctx = context(stars);
        ctx.suspectVz = 28;
        expect(force.step(ctx).seen).toBe(true);
        for (let i = 0; i < 300; i++) {
          const input = force.driveSlot(slot, stars, ctx.dt, graph, []);
          stepCurbsideCar(slot.phys, input, ctx.dt);
          ctx.suspectZ += ctx.suspectVz * ctx.dt;
          if (!force.step(ctx).seen) break;
        }
        expect(force.seen).toBe(stars === 3);
      }
    },
  );

  it.each([1, 2])('follows a slower driver without rear ending them at %i star(s)', (stars) => {
    const ai = new CurbsidePursuitAI();
    const patrol = createPhysicsCar('police', 0, -22, 0);
    patrol.vz = 21;
    const driver = { x: 0, z: 0, vx: 0, vz: 10, heading: 0, inCar: true, seen: true };
    let minGap = Infinity;
    for (let i = 0; i < 600; i++) {
      const input = ai.step(patrol, driver, stars, 1, 1 / 60, graph, []);
      stepCurbsideCar(patrol, input, 1 / 60);
      if (i >= 360) driver.vz = Math.max(0, driver.vz - 22 / 60);
      driver.z += driver.vz / 60;
      minGap = Math.min(minGap, driver.z - patrol.z);
    }
    expect(minGap).toBeGreaterThan(4.8);
    expect(driver.z - patrol.z).toBeLessThan(12);
    expect(Math.abs(patrol.vz)).toBeLessThan(1);
  });

  it('retires lone roadblocks before they can locate the player when heat drops below three', () => {
    for (const stars of [2, 0]) {
      const force = new CurbsidePoliceForce();
      const unit = force.slots[0];
      Object.assign(unit, { inDuty: true, role: 'roadblock', officerIds: [0] });
      unit.phys.x = 0;
      unit.phys.z = -15;
      const officer = force.officers[0];
      Object.assign(officer, { active: true, x: 0, z: -12, unitSlot: 0, mode: 'roadblock' });
      expect(force.step(context(stars)).seen).toBe(false);
      expect(unit.dismissed).toBe(true);
      expect(officer.mode).toBe('returning');
    }
  });

  it('newly ejected officers do not inherit a previous sighting', () => {
    const force = new CurbsidePoliceForce();
    const rider = force.officers[0];
    rider.seesPlayer = true;
    rider.sightTimer = 0.23;
    const bike = force.slots[0];
    Object.assign(bike, { inDuty: true, kind: 'bike', aboard: 1 });
    bike.phys.x = 0;
    bike.phys.z = -5;
    expect(force.tipBike(0)).toBe(true);
    expect(rider.seesPlayer).toBe(false);
    expect(rider.sightTimer).toBe(0);
    expect(force.step(context(1)).seen).toBe(false);
  });

  it('holds fire at low stars even when the player is armed, then escalates at three', () => {
    const force = new CurbsidePoliceForce();
    const ctx = context(1);
    const officer = force.officers[0];
    Object.assign(officer, { active: true, x: 0, z: -18, yaw: 0, shootCooldown: 0 });
    for (const stars of [1, 2, 3]) {
      ctx.stars = stars;
      const response = force.step(ctx);
      expect(response.seen).toBe(true);
      expect(response.shots).toHaveLength(stars === 3 ? 1 : 0);
    }
  });
});
