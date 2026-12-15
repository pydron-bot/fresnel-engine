/**
 * 6.8.0 look parity, Low Key: the original's flame trees (fixture: every `flame_tree` its `buildIslandWorld` places on
 * the shipped Low Key map, run headless from its sources), and its beach and sea colours.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { withFlameTrees } from '../examples/curbside-city/islandFlameTrees';

const MAP = JSON.parse(readFileSync(resolve(process.cwd(), 'examples/public/assets/curbside/maps/lowkey.json'), 'utf8'));
const FIX: [number, number, number][] = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/curbsideLowKeyFlameTrees1to1.json'), 'utf8'));

describe('Low Key look', () => {
  it("turns the original's yard trees and median palms into flame trees", () => {
    const out = withFlameTrees(MAP, MAP.props as { kind: string; x: number; z: number; scale?: number }[]);
    const flames = out.filter((p) => p.kind === 'flame_tree').map((p) => [Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100, Math.round((p.scale ?? 1) * 1e4) / 1e4]);
    expect(flames.length).toBe(FIX.length);
    expect(flames).toEqual(FIX);
    // Nothing else changes.
    expect(out.length).toBe(MAP.props.length);
  });
});
