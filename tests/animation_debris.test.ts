import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AnimationStateMachine, DebrisSystem, CollisionWorld } from '../src/index';

describe('Fresnel Engine v2.9.0 — AnimationStateMachine & 3D DebrisSystem', () => {
  it('cross-fades clips, triggers normalized clip events, and auto-returns one-shot states', () => {
    const root = new THREE.Object3D();
    const idleClip = new THREE.AnimationClip('idle', 1.0, [
      new THREE.NumberKeyframeTrack('.position[y]', [0, 1], [0, 0.1]),
    ]);
    const kickClip = new THREE.AnimationClip('kick', 0.4, [
      new THREE.NumberKeyframeTrack('.rotation[x]', [0, 0.4], [0, 1.2]),
    ]);

    const fsm = new AnimationStateMachine(root, [idleClip, kickClip]);
    const fired: string[] = [];
    fsm.addEvent('kick', 0.5, 'hit_frame', (_s, ev) => fired.push(ev));

    expect(fsm.fadeTo('idle', { loop: true, fadeSec: 0 })).toBe(true);
    expect(fsm.activeState).toBe('idle');

    expect(fsm.fadeTo('kick', { loop: false, fadeSec: 0.05, nextState: 'idle' })).toBe(true);
    expect(fsm.activeState).toBe('kick');

    fsm.update(0.25); // crosses 0.5 -> fires 'hit_frame'
    expect(fired).toEqual(['hit_frame']);

    fsm.update(0.2); // finishes 0.4s clip -> auto-returns to 'idle'
    expect(fsm.activeState).toBe('idle');
    fsm.dispose();
  });

  it('simulates tumbling 3D rigid-body debris with gravity, ground bounce, wall rebound & expiry', () => {
    const scene = new THREE.Scene();
    const cw = new CollisionWorld(8);
    cw.addBoxCenter('wall', 4, 0, 2, 10, 'solid');

    const debris = new DebrisSystem(scene, { maxChunks: 64, heightAt: () => 0 });
    debris.spawnExplosion({ x: 0, y: 2, z: 0, count: 16, lifeMin: 0.6, lifeMax: 0.8 });
    expect(debris.activeCount).toBe(16);

    for (let i = 0; i < 20; i++) debris.update(0.02, cw);
    expect(debris.activeCount).toBe(16);

    for (let i = 0; i < 40; i++) debris.update(0.02, cw);
    expect(debris.activeCount).toBe(0);
    debris.dispose();
  });
});
