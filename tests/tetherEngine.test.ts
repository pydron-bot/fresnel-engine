import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  buildArenaSurfaceTone,
  buildTetherHitSparksEffect,
  buildTetherShieldBurstEffect,
  clipSegmentToBoxes,
  isTetherNextEnabled,
  TetherEndFilmCamera,
} from '../examples/tethered/src/client/nextEngine';
import { validateEffectFile } from '../src/experimental/effects';
import type { MapBox } from '../examples/tethered/src/sim/map';
import type { World } from '../examples/tethered/src/sim/world';

describe('Job 389 — TETHER ?next=1 engine wiring (color-faithful + chest film cam)', () => {
  it('stays strictly OFF unless ?next=1 is explicitly set', () => {
    expect(isTetherNextEnabled('')).toBe(false);
    expect(isTetherNextEnabled('?map=yard')).toBe(false);
    expect(isTetherNextEnabled('?next=0')).toBe(false);
    expect(isTetherNextEnabled('?next=true')).toBe(false);
    expect(isTetherNextEnabled('?next=1')).toBe(true);
    expect(isTetherNextEnabled('?map=yard&next=1&mood=storm')).toBe(true);
  });

  it('bounds under-ledge/cavity darkening under 10% and modulates top roughness per mood', () => {
    const dry = buildArenaSurfaceTone('twilight', false);
    const storm = buildArenaSurfaceTone('storm', true);
    const dust = buildArenaSurfaceTone('dust', false);
    expect(dry.underLedgeDarken).toBeLessThanOrEqual(0.10);
    expect(dry.cavityDarken).toBeLessThanOrEqual(0.10);
    expect(storm.topWetMul).toBeLessThan(dry.topWetMul);
    expect(dust.topDustMul).toBeGreaterThan(dry.topDustMul);
  });

  it('defines schema-valid hit-spark and shield-burst effect presets', () => {
    const hit = buildTetherHitSparksEffect();
    const shield = buildTetherShieldBurstEffect();
    expect(validateEffectFile(hit)).toEqual({ ok: true, errors: [] });
    expect(validateEffectFile(shield)).toEqual({ ok: true, errors: [] });
  });

  it('clips camera rays before solid walls', () => {
    const wall: MapBox = { kind: 'wall', team: -1, min: { x: 2, y: 0, z: -4 }, max: { x: 4, y: 5, z: 4 } };
    const tBlocked = clipSegmentToBoxes(0, 1.2, 0, 10, 1.2, 0, [wall], 0.48);
    expect(tBlocked).toBeGreaterThan(0.1);
    expect(tBlocked).toBeLessThan(0.2);
    const tClear = clipSegmentToBoxes(0, 1.2, 0, 0, 1.2, 10, [wall], 0.48);
    expect(tClear).toBe(1);
  });

  it('frames full hero body (feet & head with headroom), avoids walls, and restores exposure', () => {
    const film = new TetherEndFilmCamera();
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 500);
    let exposure = 1.04;
    const base = 1.04;
    const blockingWall: MapBox = { kind: 'wall', team: -1, min: { x: 1.5, y: 0, z: -8 }, max: { x: 3.5, y: 6, z: 8 } };
    const world = {
      over: false,
      winner: 0,
      map: { look: { night: false }, boxes: [blockingWall] },
      relay: null,
      players: [{ team: 0, kills: 5, alive: true, pos: { x: -2, y: 0, z: 0 } }],
    } as unknown as World;

    expect(film.apply(cam, world, 0.016, base, (v) => { exposure = v; })).toBeNull();
    expect(film.isActive).toBe(false);
    expect(exposure).toBe(base);

    world.over = true;
    const shot1 = film.apply(cam, world, 0.5, base, (v) => { exposure = v; });
    expect(shot1).not.toBeNull();
    expect(shot1!.rig).toBe('crane');
    expect(film.isActive).toBe(true);
    expect(shot1!.exposureGain).toBeGreaterThanOrEqual(0.84);
    expect(shot1!.exposureGain).toBeLessThanOrEqual(1.22);

    // Camera must not land inside the blocking wall.
    expect(
      cam.position.x > blockingWall.min.x && cam.position.x < blockingWall.max.x &&
      cam.position.z > blockingWall.min.z && cam.position.z < blockingWall.max.z,
    ).toBe(false);

    // Feet (y=0) and head top (y=2.15) must both fit inside the letterboxed frame (|ndc.y| < 0.84).
    cam.fov = shot1!.fovDeg;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    const feetNdc = new THREE.Vector3(-2, 0, 0).project(cam);
    const headNdc = new THREE.Vector3(-2, 2.15, 0).project(cam);
    expect(Math.abs(feetNdc.y)).toBeLessThan(0.84);
    expect(Math.abs(headNdc.y)).toBeLessThan(0.84);
    expect(headNdc.y).toBeGreaterThan(feetNdc.y);

    const shot2 = film.apply(cam, world, 4.6, base, (v) => { exposure = v; });
    expect(shot2!.rig).toBe('drone');

    world.over = false;
    expect(film.apply(cam, world, 0.016, base, (v) => { exposure = v; })).toBeNull();
    expect(film.isActive).toBe(false);
    expect(exposure).toBe(base);
    film.dispose();
  });
});
