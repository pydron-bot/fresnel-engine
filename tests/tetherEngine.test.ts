import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import {
  buildArenaSurfaceTone,
  buildTetherHitSparksEffect,
  buildTetherShieldBurstEffect,
  clipSegmentToBoxes,
  clipSegmentToWorld,
  isTetherNextEnabled,
  TetherEndFilmCamera,
} from '../examples/tethered/src/client/nextEngine';
import { createEffectRuntime, validateEffectFile } from '../src/experimental/effects';
import { CpuEffectRunner } from '../src/experimental/effects/cpuRunner';
import type { MapBox } from '../examples/tethered/src/sim/map';
import type { World } from '../examples/tethered/src/sim/world';

describe('Job 405 — TETHER ?next=1 engine wiring fixes', () => {
  it('stays strictly OFF unless ?next=1 is explicitly set', () => {
    expect(isTetherNextEnabled('')).toBe(false);
    expect(isTetherNextEnabled('?map=yard')).toBe(false);
    expect(isTetherNextEnabled('?next=0')).toBe(false);
    expect(isTetherNextEnabled('?next=true')).toBe(false);
    expect(isTetherNextEnabled('?next=1')).toBe(true);
    expect(isTetherNextEnabled('?map=yard&next=1&mood=storm')).toBe(true);
  });

  it('loads nextEngine lazily behind isTetherNextQuery() in render.ts (no static value import)', () => {
    const renderSrc = readFileSync(resolve('examples/tethered/src/client/render.ts'), 'utf8');
    expect(renderSrc).not.toMatch(/^import\s+\{[^}]+\}\s+from\s+['"]\.\/nextEngine\.ts['"]/m);
    expect(renderSrc).toContain("isTetherNextQuery() ? await import('./nextEngine.ts') : null");
    expect(renderSrc).toContain('warmCompute(');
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

  it('keeps film bars below #round-actions and keeps touch spectator exit visible', () => {
    const lobbyCss = readFileSync(resolve('examples/tethered/src/lobby.css'), 'utf8');
    const styleCss = readFileSync(resolve('examples/tethered/src/style.css'), 'utf8');
    const nextSrc = readFileSync(resolve('examples/tethered/src/client/nextEngine.ts'), 'utf8');
    const roundZ = Number(lobbyCss.match(/#round-actions\s*\{[^}]*z-index:\s*(\d+)/s)?.[1] ?? NaN);
    const uiZ = Number(styleCss.match(/#ui\s*\{[^}]*z-index:\s*(\d+)/s)?.[1] ?? NaN);
    const barZ = Number(nextSrc.match(/tether-next-letterbox[\s\S]*?z-index:\s*(\d+)/)?.[1] ?? NaN);
    expect(Number.isFinite(roundZ) && Number.isFinite(uiZ) && Number.isFinite(barZ)).toBe(true);
    expect(barZ).toBeLessThan(uiZ);
    expect(barZ).toBeLessThan(roundZ);
    expect(styleCss).not.toMatch(/body\.tether-film-cam\s+#spectate\s*,/);
    expect(styleCss).toContain('#spectate .spec-btns button:not(#spec-exit)');
  });

  it('defines schema-valid hit-spark and shield-burst effect presets and restarts immediately at the new origin', () => {
    const hit = buildTetherHitSparksEffect();
    const shield = buildTetherShieldBurstEffect();
    expect(validateEffectFile(hit)).toEqual({ ok: true, errors: [] });
    expect(validateEffectFile(shield)).toEqual({ ok: true, errors: [] });

    const sim = new CpuEffectRunner(hit, 'high');
    sim.restart(12, 3, -7);
    const em = sim.emitters[0];
    expect(em.liveCount).toBeGreaterThan(0);
    expect(Math.abs(em.posLife[0] - 12)).toBeLessThan(0.5);
    expect(Math.abs(em.posLife[1] - 3)).toBeLessThan(0.5);
    expect(Math.abs(em.posLife[2] - -7)).toBeLessThan(0.5);

    const rt = createEffectRuntime(hit, { mode: 'cpu', isWebGpu: false, tier: 'high' });
    rt.setOrigin(-4, 2, 9);
    rt.restart();
    rt.dispose();
  });

  it('clips camera rays before solid walls (even when hero stands within pad) and above hills', () => {
    const wall: MapBox = { kind: 'wall', team: -1, min: { x: 2, y: 0, z: -4 }, max: { x: 4, y: 5, z: 4 } };
    const tBlocked = clipSegmentToBoxes(0, 1.2, 0, 10, 1.2, 0, [wall], 0.48);
    expect(tBlocked).toBeGreaterThan(0.14);
    expect(tBlocked).toBeLessThan(0.18);
    // Hero only 0.25 m from wall (inside old 0.48 m pad): must NOT skip the wall and land behind x=4!
    const tClose = clipSegmentToBoxes(1.75, 1.2, 0, 10, 1.2, 0, [wall], 0.48);
    const landX = 1.75 + (10 - 1.75) * tClose;
    expect(landX).toBeLessThanOrEqual(wall.min.x);

    const tClear = clipSegmentToBoxes(0, 1.2, 0, 0, 1.2, 10, [wall], 0.48);
    expect(tClear).toBe(1);

    // Hill crest blocking the line of sight must pull the camera forward.
    const tHill = clipSegmentToWorld(0, 1.2, 0, 0, 1.2, 10, [], {
      groundBelow: (p) => (p.z > 4 ? 3.5 : 0),
    });
    expect(tHill).toBeLessThan(0.5);
  });

  it('picks a living winning-team hero when the top fragger is dead, frames full body, and clears cleanly', () => {
    const film = new TetherEndFilmCamera();
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 500);
    let exposure = 1.04;
    const base = 1.04;
    const blockingWall: MapBox = { kind: 'wall', team: -1, min: { x: 1.5, y: 0, z: -8 }, max: { x: 3.5, y: 6, z: 8 } };
    const world = {
      over: false,
      winner: 0,
      map: { look: { night: false }, boxes: [blockingWall] },
      col: undefined,
      relay: null,
      players: [
        { team: 0, kills: 12, alive: false, pos: { x: 20, y: 0, z: 20 } },
        { team: 0, kills: 5, alive: true, pos: { x: -2, y: 0, z: 0 } },
      ],
    } as unknown as World;

    expect(film.apply(cam, world, 0.016, base, (v) => { exposure = v; })).toBeNull();
    expect(film.isActive).toBe(false);
    expect(exposure).toBe(base);

    world.over = true;
    const shot1 = film.apply(cam, world, 0.5, base, (v) => { exposure = v; });
    expect(shot1).not.toBeNull();
    expect(shot1!.rig).toBe('crane');
    expect(film.isActive).toBe(true);
    // Camera must focus around living hero (-2, 0, 0), NOT dead top fragger (20, 0, 20).
    expect(Math.hypot(cam.position.x - -2, cam.position.z - 0)).toBeLessThan(12);

    // Camera must never land inside or behind the blocking wall relative to (-2, 0, 0).
    expect(cam.position.x).toBeLessThanOrEqual(blockingWall.min.x);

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

    film.clear(base, (v) => { exposure = v; });
    expect(film.isActive).toBe(false);
    expect(exposure).toBe(base);
    film.dispose();
  });
});
