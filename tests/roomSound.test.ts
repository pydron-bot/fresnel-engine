import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildDemoAcousticWorld,
  estimateRoomAcoustics,
  testLineOcclusion,
} from '../src/experimental/roomSound';

describe('src/experimental/roomSound (Job 149: rooms you can hear)', () => {
  it('keeps acoustics.ts pure TypeScript (zero Three.js / DOM / Web Audio)', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/roomSound/acoustics.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toMatch(/\b(document|window|AudioContext|HTMLElement)\b/);
  });

  it('produces clearly distinct RT60, sky escape & flutter across all 4 zones', () => {
    const world = buildDemoAcousticWorld();
    const garage = estimateRoomAcoustics([-12, 1.6, 0], [-10, 0.5, 0], world);
    const tunnel = estimateRoomAcoustics([3, 1.6, 0], [5, 0.5, 0], world);
    const forest = estimateRoomAcoustics([19, 1.6, 0], [20, 0.5, 0], world);
    const room = estimateRoomAcoustics([28.5, 1.6, 0], [29.5, 0.5, 0], world);

    // Garage booms longest; forest has open sky & tightest decay; tunnel detects parallel flutter!
    expect(garage.rt60Sec).toBeGreaterThan(forest.rt60Sec * 3.0);
    expect(garage.rt60Sec).toBeGreaterThan(room.rt60Sec * 1.5);
    expect(forest.openSkyFraction).toBeGreaterThan(0.20);
    expect(tunnel.flutterMs).toBeGreaterThan(15);
    expect(tunnel.flutterFeedback).toBeGreaterThan(0.35);
    expect(forest.flutterMs).toBe(0);
  });

  it('transmits sound cleanly through open doorways and occludes behind solid concrete walls', () => {
    const world = buildDemoAcousticWorld();
    const throughDoor = testLineOcclusion([-8, 1.5, 0], [-3, 1.5, 0], world);
    const throughWall = testLineOcclusion([-8, 1.5, 3.2], [-3, 1.5, 3.2], world);
    expect(throughDoor.occluded).toBe(false);
    expect(throughWall.occluded).toBe(true);
    expect(throughWall.occlusionHz).toBeLessThan(throughDoor.occlusionHz * 0.25);
  });
});
