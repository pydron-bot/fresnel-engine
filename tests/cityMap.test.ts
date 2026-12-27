import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld } from '../src/index';
import { AreaMap, MapCityBuilder, type CityMapFile } from '../src/kits/urban/index';

describe('Fresnel Engine v1.4.0 — Data-Driven 1:1 CityMap Loader & AreaMap', () => {
  it('loads the full 1:1 Curbside city.json (290 road nodes, 545 roads, 1405 buildings, 5 districts)', () => {
    const raw = fs.readFileSync(
      path.resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'),
      'utf8',
    );
    const map = JSON.parse(raw) as CityMapFile;
    const scene = new THREE.Scene();
    const cw = new CollisionWorld(24);
    const builder = new MapCityBuilder(scene, map, cw);

    expect(builder.buildingCount).toBe(1405);
    expect(builder.civicVehicleCount).toBe(8); // 4 police cruisers + 2 fire engines + 2 ambulances
    expect(builder.awningCount).toBeGreaterThan(200);
    expect(builder.props).not.toBeNull();
    expect(builder.props!.totalPlaced).toBe(7788);
    expect(builder.props!.lampCount).toBeGreaterThan(500);
    expect(builder.props!.treeCount).toBe(220);
    expect(builder.fountainCount).toBe(11);
    expect(builder.sprinklerCount).toBe(13);
    expect(builder.steamVentCount).toBeGreaterThan(40);
    expect(builder.graph.realNodes().length).toBe(290);
    expect(builder.graph.edges.length).toBeGreaterThanOrEqual(1090); // 545 bidirectional edges * 2 (plus curved causeway pieces)
    expect(cw.size).toBeGreaterThanOrEqual(1405);

    // Exact spawn (9.5, 9.5) must be clear of buildings and inside GLASS HEIGHTS (downtown)
    expect(cw.resolveCircle(map.places.spawn.x, map.places.spawn.z, 1.4).hit).toBe(false);
    expect(builder.getDistrictAt(0, 0).name).toBe('GLASS HEIGHTS');
    expect(builder.getDistrictAt(-300, -300).name).toBe('COBBLE ROW');
    expect(builder.getDistrictAt(300, -300).name).toBe('NEON MILE');
    expect(builder.getDistrictAt(300, 300).name).toBe('RUSTWATER DOCKS');
    expect(builder.getDistrictAt(-300, 300).name).toBe('MAPLE FLATS');

    // A* route across the full 1024m city solves cleanly
    const route = builder.graph.findRoutePoints(-400, -400, 400, 400);
    expect(route.length).toBeGreaterThan(10);

    builder.dispose();
  });

  it('resolves polygon point-in-area accurately via AreaMap', () => {
    const am = new AreaMap(
      [
        { name: 'NORTH', style: 'arts', poly: [[-50, -50], [50, -50], [50, 0], [-50, 0]] },
        { name: 'SOUTH', style: 'oldtown', poly: [[-50, 0], [50, 0], [50, 50], [-50, 50]] },
      ],
      { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
      5,
    );
    expect(am.lookup(0, -25).name).toBe('NORTH');
    expect(am.lookup(0, 25).name).toBe('SOUTH');
  });
});
