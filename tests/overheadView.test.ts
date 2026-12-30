/**
 * Direct unit tests for `OverheadCameraRig` and `FlowFieldGrid.distanceAt` / `isReachable`.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FlowFieldGrid } from '../src/ai/flowField';
import { OverheadCameraRig } from '../src/core/overheadCamera';

describe('OverheadCameraRig', () => {
  it('keeps the horizon strictly level across movement, lead, and shake', () => {
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    const rig = new OverheadCameraRig(cam);
    const bounds = { minX: -22, maxX: 22, minZ: -14, maxZ: 14 };
    const framing = { height: 6.5, offsetZ: 9.0, lookY: 1.0 };

    rig.update(0.016, { x: 3.5, z: -2.0, vx: 6.0, vz: -4.0, shakeX: 0.25, shakeZ: -0.15 }, bounds, framing);

    // Horizon vector (camera local right = +X cross up) must stay strictly horizontal (world Y === 0).
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    expect(Math.abs(right.y)).toBeLessThan(1e-6);
    expect(cam.up.x).toBe(0);
    expect(cam.up.y).toBe(1);
    expect(cam.up.z).toBe(0);
    expect(cam.position.y).toBeCloseTo(framing.height, 6);
  });

  it('centers in a small room and clamps inside edges of a large room', () => {
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    const rig = new OverheadCameraRig(cam);
    const framing = { height: 6.0, offsetZ: 9.0, lookY: 0.5, boundsPadX: 0.8, boundsPadZ: 0.6 };

    // Small room narrower than the viewport centers cleanly along X/Z even when target is near corner.
    const small = { minX: -3, maxX: 3, minZ: -2, maxZ: 2 };
    rig.snap();
    rig.update(0.016, { x: -2.8, z: 1.8 }, small, framing);
    expect(cam.position.x).toBeCloseTo(0, 5);
    expect(cam.position.z - framing.offsetZ).toBeCloseTo(0, 5);

    // Large room clamps camera well inside the room bounds rather than exposing void past ±22 / ±14.
    const large = { minX: -22, maxX: 22, minZ: -14, maxZ: 14 };
    rig.snap();
    rig.update(0.016, { x: -21.5, z: -13.5 }, large, framing);
    expect(cam.position.x).toBeGreaterThan(-22);
    expect(cam.position.x).toBeLessThan(-10);
    expect(cam.position.z - framing.offsetZ).toBeGreaterThan(-14);
    expect(cam.position.z - framing.offsetZ).toBeLessThan(-4);

    // Opposite corner clamps symmetrically on +X/+Z.
    rig.snap();
    rig.update(0.016, { x: 21.5, z: 13.5 }, large, framing);
    expect(cam.position.x).toBeLessThan(22);
    expect(cam.position.x).toBeGreaterThan(10);
    expect(cam.position.z - framing.offsetZ).toBeLessThan(14);
    expect(cam.position.z - framing.offsetZ).toBeGreaterThan(4);
  });

  it('projects on-screen targets directly and clamps targets behind the camera to the viewport edge', () => {
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    const rig = new OverheadCameraRig(cam);
    rig.update(0.016, { x: 0, z: 0 }, { minX: -20, maxX: 20, minZ: -20, maxZ: 20 }, { height: 5.0, offsetZ: 9.0, lookY: 0.5 });

    const vw = 1280;
    const vh = 720;
    const pad = 22;

    const center = rig.projectToEdge(0, 0.5, 0, vw, vh, pad);
    expect(center.onScreen).toBe(true);
    expect(center.x).toBeCloseTo(vw * 0.5, 0);

    // Behind the camera along +Z (past camera.position.z = 9).
    const behind = rig.projectToEdge(2.0, 0.0, cam.position.z + 10, vw, vh, pad);
    expect(behind.onScreen).toBe(false);
    expect(behind.x).toBeGreaterThanOrEqual(pad - 0.5);
    expect(behind.x).toBeLessThanOrEqual(vw - pad + 0.5);
    expect(behind.y).toBeGreaterThanOrEqual(pad - 0.5);
    expect(behind.y).toBeLessThanOrEqual(vh - pad + 0.5);
    // Arrow for a target behind the camera should point downward (towards bottom edge, sin(angle) > 0).
    expect(Math.sin(behind.angle)).toBeGreaterThan(0.3);
    expect(behind.y).toBeCloseTo(vh - pad, 1);

    // Target far to the left clamps to left edge.
    const left = rig.projectToEdge(-30, 0.5, 0, vw, vh, pad);
    expect(left.onScreen).toBe(false);
    expect(left.x).toBeCloseTo(pad, 1);
  });
});

describe('FlowFieldGrid distanceAt and isReachable', () => {
  it('reports finite increasing distances for reachable cells and Infinity/false for blocked or walled-off cells', () => {
    const grid = new FlowFieldGrid({ minX: -6, minZ: -6, maxX: 6, maxZ: 6, cellSize: 1 });
    // Seal off a corner pocket (x >= 2 && z >= 2) with impassable walls (margin = 0 so pocket interior stays unblocked).
    grid.addBoxObstacle(1.0, 0.5, 6.0, 1.8, 0);
    grid.addBoxObstacle(0.5, 0.5, 1.8, 6.0, 0);

    grid.computeField(-3, -3);

    expect(grid.isReachable(-3, -3)).toBe(true);
    expect(grid.distanceAt(-3, -3)).toBe(0);

    const dNear = grid.distanceAt(-1, -3);
    const dFar = grid.distanceAt(3, -3);
    expect(Number.isFinite(dNear)).toBe(true);
    expect(Number.isFinite(dFar)).toBe(true);
    expect(dFar).toBeGreaterThan(dNear);

    // Wall cell itself is blocked and unreachable.
    expect(grid.isReachable(1, 3)).toBe(false);
    expect(grid.distanceAt(1, 3)).toBe(Infinity);

    // Sealed interior cell is unblocked yet unreachable from goal (-3, -3).
    expect(grid.isBlocked(4, 4)).toBe(false);
    expect(grid.isReachable(4, 4)).toBe(false);
    expect(grid.distanceAt(4, 4)).toBe(Infinity);
  });
});
