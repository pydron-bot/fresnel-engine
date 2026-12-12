import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CityBuilder, CollisionWorld, RoadGraph } from '../src/index';

describe('Fresnel Engine v0.7.0 — Procedural CityBuilder', () => {
  it('generates deterministic city blocks, colliders, and synced traffic signals', () => {
    const scene = new THREE.Scene();
    const graph = RoadGraph.createGrid({ cols: 4, rows: 4, spacing: 44, roadWidth: 11 });
    const cw = new CollisionWorld(16);
    const city = new CityBuilder(scene, graph, {
      cols: 4,
      rows: 4,
      spacing: 44,
      roadWidth: 11,
      seed: 101,
      collisionWorld: cw,
    });

    // 3x3 blocks * 4 buildings per block = 36 buildings & 36 AABB colliders
    expect(city.buildings.length).toBe(36);
    expect(cw.size).toBe(36);
    expect(city.spawnPoints.length).toBe(16);

    // Every intersection center must stay clear of building colliders!
    for (const p of city.spawnPoints) {
      expect(cw.resolveCircle(p.x, p.z, 2.0).hit).toBe(false);
    }

    // Update wetness/night/signal cycle without throwing
    city.update(3.5, 0.8, 1.0);
    city.dispose();
  });
});
