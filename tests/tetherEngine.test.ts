import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  buildArenaShelfLayers,
  buildArenaWeatherProfile,
  buildTetherHitSparksEffect,
  buildTetherShieldBurstEffect,
  isTetherNextEnabled,
  TetherEndFilmCamera,
} from '../examples/tethered/src/client/nextEngine';
import { validateEffectFile } from '../src/experimental/effects';
import type { World } from '../examples/tethered/src/sim/world';

describe('Job 363 — TETHER ?next=1 engine wiring', () => {
  it('stays strictly OFF unless ?next=1 is explicitly set', () => {
    expect(isTetherNextEnabled('')).toBe(false);
    expect(isTetherNextEnabled('?map=yard')).toBe(false);
    expect(isTetherNextEnabled('?next=0')).toBe(false);
    expect(isTetherNextEnabled('?next=true')).toBe(false);
    expect(isTetherNextEnabled('?next=1')).toBe(true);
    expect(isTetherNextEnabled('?map=yard&next=1&mood=storm')).toBe(true);
  });

  it('produces valid weathering and shelf layer profiles per mood', () => {
    const dry = buildArenaWeatherProfile('twilight', false);
    const storm = buildArenaWeatherProfile('storm', true);
    const dust = buildArenaWeatherProfile('dust', false);
    expect(storm.rainStreaks).toBeGreaterThan(dry.rainStreaks);
    expect(dust.dust).toBeGreaterThan(dry.dust);
    expect(dry.rust).toBeGreaterThan(0.15);

    const stormLayers = buildArenaShelfLayers('storm', false);
    const dryLayers = buildArenaShelfLayers('twilight', false);
    expect(stormLayers.wetness).toBeGreaterThan(dryLayers.wetness!);
    expect(dryLayers.wear).toBeGreaterThan(0.15);
  });

  it('defines schema-valid hit-spark and shield-burst effect presets', () => {
    const hit = buildTetherHitSparksEffect();
    const shield = buildTetherShieldBurstEffect();
    expect(validateEffectFile(hit)).toEqual({ ok: true, errors: [] });
    expect(validateEffectFile(shield)).toEqual({ ok: true, errors: [] });
  });

  it('activates match-end film camera only when world.over and restores base exposure on reset', () => {
    const film = new TetherEndFilmCamera();
    const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 500);
    let exposure = 1.04;
    const base = 1.04;
    const world = {
      over: false,
      winner: 0,
      map: { look: { night: false } },
      relay: { x: 0, y: 0, z: 0 },
      players: [{ team: 0, kills: 5, alive: true, pos: { x: 4, y: 0, z: -2 } }],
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

    const shot2 = film.apply(cam, world, 4.6, base, (v) => { exposure = v; });
    expect(shot2!.rig).toBe('drone');

    world.over = false;
    expect(film.apply(cam, world, 0.016, base, (v) => { exposure = v; })).toBeNull();
    expect(film.isActive).toBe(false);
    expect(exposure).toBe(base);
    film.dispose();
  });
});
