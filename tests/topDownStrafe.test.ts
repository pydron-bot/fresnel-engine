import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CharacterActor } from '../src/physics/character';

describe('Top-down screen-relative strafing (Task 30)', () => {
  it('moves strictly screen-up (North, -Z) on W while body faces East cursor aimYaw', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0);
    actor.position.set(0, 0, 0);
    actor.yaw = 0;

    const eastYaw = Math.PI / 2; // facing +X
    for (let i = 0; i < 30; i++) {
      actor.update(1 / 60, i / 60, {
        moveX: 0,
        moveY: 1, // W = screen-up = -Z when cameraYaw = 0
        cameraYaw: 0,
        sprint: false,
        jump: false,
        aimYaw: eastYaw,
      });
    }

    expect(actor.position.z).toBeLessThan(-1.5);
    expect(Math.abs(actor.position.x)).toBeLessThan(1e-5);
    expect(Math.abs(actor.yaw - eastYaw)).toBeLessThan(0.05);
  });

  it('strafes West (-X) on A while facing South (+Z, aimYaw = 0)', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0);
    actor.position.set(0, 0, 0);
    actor.yaw = 0;

    for (let i = 0; i < 30; i++) {
      actor.update(1 / 60, i / 60, {
        moveX: -1, // A = screen-left = -X when cameraYaw = 0
        moveY: 0,
        cameraYaw: 0,
        sprint: false,
        jump: false,
        aimYaw: 0,
      });
    }

    expect(actor.position.x).toBeLessThan(-1.5);
    expect(Math.abs(actor.position.z)).toBeLessThan(1e-5);
    expect(Math.abs(actor.yaw)).toBeLessThan(0.05);
  });

  it('backpedals South (+Z) on S while facing North (aimYaw = Math.PI)', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0);
    actor.position.set(0, 0, 0);
    actor.yaw = Math.PI;

    for (let i = 0; i < 30; i++) {
      actor.update(1 / 60, i / 60, {
        moveX: 0,
        moveY: -1, // S = screen-down = +Z when cameraYaw = 0
        cameraYaw: 0,
        sprint: false,
        jump: false,
        aimYaw: Math.PI,
      });
    }

    expect(actor.position.z).toBeGreaterThan(1.5);
    expect(Math.abs(actor.position.x)).toBeLessThan(1e-5);
    expect(Math.abs(Math.abs(actor.yaw) - Math.PI)).toBeLessThan(0.05);
  });

  it('keeps chase / first-person movement unchanged when aimYaw is omitted', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0);
    actor.position.set(0, 0, 0);
    actor.yaw = 0;

    for (let i = 0; i < 30; i++) {
      actor.update(1 / 60, i / 60, {
        moveX: 1, // D = +X when cameraYaw = 0
        moveY: 0,
        cameraYaw: 0,
        sprint: false,
        jump: false,
      });
    }

    // Without aimYaw, body turns toward movement (+X, yaw ~ +PI/2) and moves along +X
    expect(actor.position.x).toBeGreaterThan(1.2);
    expect(Math.abs(actor.yaw - Math.PI / 2)).toBeLessThan(0.05);
  });
});
