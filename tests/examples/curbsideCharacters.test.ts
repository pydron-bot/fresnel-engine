import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CharacterBodies } from '../../src/kits/characters/index';
import {
  BODY_KINDS,
  CURBSIDE_CHARACTER_BODIES,
  CURBSIDE_HELD_WEAPONS,
  pickCrowdBody,
  randomCrowdOutfit,
} from '../../examples/curbside-city/characterProfile';

describe('Curbside character data (bodies, crowd looks & held weapons)', () => {
  it('registers all 9 Curbside GLB BodyKinds and generates varied street & tourist CrowdLook outfits', () => {
    expect(BODY_KINDS).toEqual(['player', 'player_f', 'ped_slim', 'ped_stocky', 'ped_coat', 'cop', 'vex', 'tuna', 'pike']);
    const scene = new THREE.Scene();
    const bodies = new CharacterBodies(scene, '', CURBSIDE_CHARACTER_BODIES);
    expect(bodies.batchList.length).toBe(9);

    let s = 42;
    const rng = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const seenBodies = new Set<string>();
    const seenPatterns = new Set<number>();
    for (let i = 0; i < 80; i++) {
      const b = pickCrowdBody(rng);
      seenBodies.add(b);
      const o = randomCrowdOutfit(b, rng, i % 2 === 0);
      seenPatterns.add(o.look?.pattern ?? 0);
    }
    expect(seenBodies.size).toBe(5);
    expect(seenPatterns.size).toBeGreaterThanOrEqual(4);
    bodies.dispose();
  });

  it('maps the 11 weapons.glb held weapons onto aim poses', () => {
    expect(CURBSIDE_HELD_WEAPONS.map((w) => w.id)).toEqual([
      'pistol', 'smg', 'shotgun', 'grenade', 'molotov', 'rocket', 'horn', 'taser', 'stinger', 'smoke', 'charge',
    ]);
    const pose = Object.fromEntries(CURBSIDE_HELD_WEAPONS.map((w) => [w.id, w.pose]));
    expect(pose).toMatchObject({ pistol: 'one', horn: 'one', taser: 'one', smg: 'two', shotgun: 'two', rocket: 'rocket', grenade: false });
  });
});
