import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ARREST_HAUL_SECONDS, CurbsideLife, curbsideLifeSpawns } from '../examples/curbside-city/lifeRespawn';
import { CURBSIDE_MAP_SPAWNS } from '../examples/curbside-city/story/curbsideSpawns';
import {
  CHASE_PITCH_HOME,
  CHASE_PITCH_MAX,
  CHASE_PITCH_MIN,
  ORBIT_EASE_AFTER,
  orbitHoldsFollow,
  stepChaseOrbit,
  type LookState,
} from '../examples/curbside-city/firstPersonLook';
import { GameCameraRig } from '../src/core/camera';
import * as THREE from 'three';

const MAPS = ['city', 'lowkey', 'northridge', 'testlake'] as const;
const places = (id: string) =>
  (JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8')) as { places: Parameters<typeof curbsideLifeSpawns>[0] }).places;

describe('6.7.2 BUSTED / WASTED respawn (1:1 original Player.arrest / respawn)', () => {
  it('every map has police and hospital steps, matching the story spawns (the spawn where a map has none)', () => {
    for (const id of MAPS) {
      const s = curbsideLifeSpawns(places(id));
      const want = CURBSIDE_MAP_SPAWNS[id];
      expect(s.policeSteps).toEqual(want.policeSteps);
      expect(s.hospitalSteps).toEqual(want.hospitalSteps);
    }
  });

  it('busted in a car: pulled out at the door, held 3.5 s (hauled, then kneeling), released at the police steps', () => {
    const life = new CurbsideLife(curbsideLifeSpawns(places('city')));
    const door = { x: 10, z: 20, heading: 1 };
    const ev = life.arrest(true, door);
    expect(ev).toEqual({ kind: 'pullOutOfVehicle', pose: door });
    expect(life.inCustody).toBe(true);
    expect(life.arrest(true, door)).toBeNull();
    let release = null;
    let t = 0;
    let kneelAt = -1;
    while (!release && t < 10) {
      release = life.step(1 / 60);
      t += 1 / 60;
      if (kneelAt < 0 && life.kneeling) kneelAt = t;
    }
    expect(t).toBeCloseTo(3.5, 1);
    expect(kneelAt).toBeCloseTo(ARREST_HAUL_SECONDS, 1);
    expect(release).toEqual({ kind: 'releasePoliceStation', pose: CURBSIDE_MAP_SPAWNS.city.policeSteps });
    expect(life.inCustody).toBe(false);
    expect(life.respawnPose('BUSTED')).toEqual(CURBSIDE_MAP_SPAWNS.city.policeSteps);
  });

  it('busted on foot kneels at once; wasted respawns at the hospital steps', () => {
    const life = new CurbsideLife(curbsideLifeSpawns(places('northridge')));
    life.arrest(false, { x: 0, z: 0, heading: 0 });
    expect(life.kneeling).toBe(true);
    life.reset();
    expect(life.died()).toBe(true);
    expect(life.inCustody).toBe(false);
    expect(life.respawnPose('WASTED')).toEqual(CURBSIDE_MAP_SPAWNS.northridge.hospitalSteps);
  });
});

describe('6.7.2 chase orbit maths', () => {
  const st = (): LookState => ({ yaw: 0, pitch: CHASE_PITCH_HOME, idle: 0 });

  it('orbits freely in yaw and keeps pitch within its limits (up the screen lowers the camera)', () => {
    const s = st();
    stepChaseOrbit(s, 1.2, 0, 1 / 60, null, false);
    expect(s.yaw).toBeCloseTo(1.2);
    stepChaseOrbit(s, 0, 5, 1 / 60, null, false);
    expect(s.pitch).toBe(CHASE_PITCH_MIN);
    stepChaseOrbit(s, 0, -5, 1 / 60, null, false);
    expect(s.pitch).toBe(CHASE_PITCH_MAX);
  });

  it('on foot: eases back behind the player only after ORBIT_EASE_AFTER s idle while moving', () => {
    const s = st();
    stepChaseOrbit(s, 1.5, 0, 1 / 60, null, false);
    // Standing still: kept for good.
    for (let i = 0; i < 600; i++) stepChaseOrbit(s, 0, 0, 1 / 60, 0, false);
    expect(s.yaw).toBeCloseTo(1.5);
    // Moving: held until 1.5 s of no input, then back behind (yaw 0).
    s.idle = 0;
    for (let i = 0; i < Math.floor(ORBIT_EASE_AFTER * 60) - 2; i++) stepChaseOrbit(s, 0, 0, 1 / 60, 0, true);
    expect(s.yaw).toBeCloseTo(1.5);
    for (let i = 0; i < 300; i++) stepChaseOrbit(s, 0, 0, 1 / 60, 0, true);
    expect(Math.abs(s.yaw)).toBeLessThan(0.01);
    expect(s.pitch).toBeCloseTo(CHASE_PITCH_HOME);
  });

  it('in a vehicle: the rig holds its swing-round while orbiting, then swings back behind the moving car', () => {
    const rig = new GameCameraRig(new THREE.PerspectiveCamera());
    rig.mode = 'chase';
    const s = st();
    s.yaw = Math.PI + 1.4; // orbited round to the side of a car heading 0 (behind = π)
    const target = { position: new THREE.Vector3(), yaw: 0, speed: 10 };
    for (let i = 0; i < 60; i++) {
      stepChaseOrbit(s, 0, 0, 1 / 60, null, true);
      rig.yaw = s.yaw;
      rig.holdFollow = orbitHoldsFollow(s);
      rig.update(1 / 60, target, 0, 0, 0);
      s.yaw = rig.yaw;
    }
    expect(Math.abs(Math.atan2(Math.sin(rig.yaw - Math.PI - 1.4), Math.cos(rig.yaw - Math.PI - 1.4)))).toBeLessThan(1e-6);
    for (let i = 0; i < 300; i++) {
      stepChaseOrbit(s, 0, 0, 1 / 60, null, true);
      rig.yaw = s.yaw;
      rig.holdFollow = orbitHoldsFollow(s);
      rig.update(1 / 60, target, 0, 0, 0);
      s.yaw = rig.yaw;
    }
    expect(Math.abs(Math.atan2(Math.sin(rig.yaw - Math.PI), Math.cos(rig.yaw - Math.PI)))).toBeLessThan(0.05);
  });
});
