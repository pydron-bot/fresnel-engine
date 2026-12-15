/**
 * 6.10.1: in first person a gunshot's tracer starts at the view model's barrel, not at the eye. From the eye the
 * thin additive box ran down the view axis through the near plane and showed as a pale wedge mid-screen
 * (found on the Quadro P1000 re-test of 6.10.0: `weapons.ts` tracer from `origin`).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld } from '../src/index';
import { CurbsideWeapons, WEAPON_SPECS } from '../examples/curbside-city/weapons';

function weapons() {
  const ctx = {
    scene: new THREE.Scene(),
    collision: new CollisionWorld(24),
    particles: { burst: () => {}, emit: () => {} },
    decals: { spawn: () => {} },
    debris: { spawnExplosion: () => {} },
    flashes: { flash: () => {}, addFrameLight: () => {} },
    audio: { playWeaponSfx: () => {} },
    traffic: [], peds: [], police: [], officers: [],
    heliPos: new THREE.Vector3(0, -100, 0), heliActive: false,
    onAddHeat: () => {}, onAddCred: () => {}, onCameraShake: () => {}, onToast: () => {},
  };
  return new CurbsideWeapons(ctx as never);
}

describe('6.10.1 first-person tracer start', () => {
  const spec = WEAPON_SPECS.find((s) => s.id === 'pistol')!;
  const eye = new THREE.Vector3(3, 1.6, 4);

  it('third person: the tracer starts at the shot origin', () => {
    const w = weapons();
    w.fpRoot.visible = false;
    expect(w.tracerStart(spec, eye)).toBe(eye);
  });

  it('first person: the tracer starts at the view model barrel, ahead of and off the eye', () => {
    const w = weapons();
    const camera = new THREE.PerspectiveCamera(70, 1, 0.15, 500);
    camera.position.copy(eye);
    camera.add(w.fpRoot);
    w.fpRoot.position.set(0.22, -0.2, -0.35);
    w.fpRoot.visible = true;
    (w as unknown as { fpMesh: THREE.Object3D }).fpMesh = new THREE.Object3D();
    camera.updateMatrixWorld(true);
    const from = w.tracerStart(spec, eye);
    expect(from).not.toBe(eye);
    const local = camera.worldToLocal(from.clone());
    // In front of the near plane, and off the view axis (so it can't fill the screen's middle).
    expect(-local.z).toBeGreaterThan(0.15);
    expect(Math.hypot(local.x, local.y)).toBeGreaterThan(0.1);
  });
});
