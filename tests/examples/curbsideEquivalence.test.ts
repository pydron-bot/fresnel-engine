import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runAllScenarios } from './simHarness';
import { curbsideAdapter } from './curbsideAdapter';

/**
 * Behaviour-equivalence guard: seeded runs of the engine's traffic, sidewalk crowd, wildlife,
 * predator, dog, character-look and map-builder systems driven with Curbside's game data must
 * reproduce the snapshots captured before the engine/game-data split bit-for-bit. 6.6.1 re-captured the traffic ones
 * (lane cars now stop short of every body, length-aware headway, the steadier yaw and recovery driver) and added
 * `trafficCityPhysics` (Curbside's bodies and rear axles, cars knocked onto physics).
 */
const golden = JSON.parse(
  readFileSync(resolve(__dirname, '__fixtures__/curbside-sim-golden.json'), 'utf8'),
) as Record<string, unknown>;

describe('Curbside behaviour equivalence (seeded golden snapshots)', () => {
  const actual = JSON.parse(JSON.stringify(runAllScenarios(curbsideAdapter))) as Record<string, unknown>;
  for (const key of Object.keys(golden)) {
    it(`${key} matches the pre-refactor snapshot`, () => {
      expect(actual[key]).toEqual(golden[key]);
    });
  }
});
