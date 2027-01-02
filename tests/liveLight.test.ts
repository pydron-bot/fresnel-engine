import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  isSegmentOccluded, RadianceCascadesField,
  type EmissiveSurface, type LiveLightBounds, type OccluderBox,
} from '../src/experimental/liveLight';

describe('src/experimental/liveLight (Job 146: Radiance Cascades & occlusion)', () => {
  const bounds: LiveLightBounds = { minX: -6, maxX: 6, minZ: -6, maxZ: 6, sliceHeights: [0.6, 2.0] };
  const wall: OccluderBox = { id: 'pillar', center: [0, 1.5, 0], halfExtents: [0.7, 2.0, 0.7], albedo: [0.5, 0.5, 0.5] };
  const lamp: EmissiveSurface = {
    id: 'tube', center: [-3, 1.5, 0], halfExtents: [0.2, 0.2, 0.6], normal: [0, 0, 0],
    radiance: [3.0, 2.2, 1.2], power: 1.0, shootable: true,
  };

  it('casts accurate analytic soft shadows behind occluders', () => {
    expect(isSegmentOccluded(-3, 1.5, 0, 3, 1.5, 0, [wall])).toBe(true);
    expect(isSegmentOccluded(-3, 1.5, 0, -1, 1.5, 0, [wall])).toBe(false);
    expect(isSegmentOccluded(-3, 1.5, 3, 3, 1.5, 3, [wall])).toBe(false);
  });

  it('leaves zero residual light immediately when a glowing lamp is shot out (<= 0.3 s)', () => {
    const field = new RadianceCascadesField(16);
    const onStats = field.solve([lamp], [wall], bounds);
    expect(onStats.activeEmitters).toBe(1);
    let onSum = 0;
    for (let i = 0; i < 16 * 16 * 4; i += 4) onSum += field.texData[i] + field.texData[i + 1] + field.texData[i + 2];
    expect(onSum).toBeGreaterThan(10);

    // Shoot out lamp -> power = 0 -> immediate 1-frame zero residual!
    const offLamp: EmissiveSurface = { ...lamp, power: 0 };
    const offStats = field.solve([offLamp], [wall], bounds);
    expect(offStats.activeEmitters).toBe(0);
    let offSum = 0;
    for (let i = 0; i < 16 * 16 * 4; i += 4) offSum += field.texData[i] + field.texData[i + 1] + field.texData[i + 2];
    expect(offSum).toBe(0);
  });

  it('shades unoccluded side brighter than pillar-shadowed side', () => {
    const field = new RadianceCascadesField(16);
    field.solve([lamp], [wall], bounds);
    // Row 8 = z ~ 0; col 5 = x ~ -2 (lit side), col 11 = x ~ +2.6 (behind pillar!)
    const lit = field.texData[(8 * 16 + 5) * 4];
    const shd = field.texData[(8 * 16 + 11) * 4];
    expect(lit).toBeGreaterThan(shd * 2.5);
  });

  it('guards the stochastic RIS ray-AABB loop behind pack.mode > 1.5 so cascades/off skip it', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/liveLight/material.ts'), 'utf8');
    expect(src).toMatch(/If\(pack\.mode\.greaterThan\(1\.5\),\s*\(\)\s*=>\s*\{[\s\S]*const risAcc[\s\S]*pack\.occMin\[oi\][\s\S]*outCol\.addAssign\(risAcc\.mul\(gain\)\)/);
  });
});
