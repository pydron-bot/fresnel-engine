import { readFileSync } from 'node:fs';
import { Scene } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CurbsideBoats } from '../examples/curbside-city/curbsideBoats';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { coastDistance, sandDistance } from '../examples/curbside-city/island/islandField';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { coastalSea } from '../examples/curbside-city/seaField';
import type { CityMapFile } from '../src/world/cityMap';

function place(id: string, saved?: unknown): CurbsideBoats {
  const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile, graph = graphFromMap(map), field = bakeMapField(map, graph);
  const sea = coastalSea({ shoreAt: (x, z) => coastDistance(field, x, z), sandAt: (x, z) => sandDistance(field, x, z), quay: !!map.terrain?.sea, time: () => 0 });
  return new CurbsideBoats({ scene: new Scene(), harbour: { map, graph, sea, bounds: islandBounds(map, graph), boats: [], spawn: map.places.spawn }, saved, traffic: 2, range: 400, shadows: false, record: { bestRace: () => undefined, rescued: () => false } });
}

describe('boats that belong to a place', () => {
  it('a place built ahead takes up what was saved since, and two places know nothing of each other', () => {
    const here = place('lowkey'), ahead = place('palmera'), behind = place('lowkey'), before = ahead.save();
    const b = here.fleet.boats[0];
    here.board(b);
    b.hull.place(here.race!.start.x, 0, here.race!.start.z, 1);
    const saved = JSON.parse(JSON.stringify(here.save()));
    // Built before that, entered after it.
    expect(behind.save()).not.toEqual(saved);
    behind.resume(saved);
    expect(behind.save()).toEqual(saved);
    expect(behind.fleet.boats.length).toBe(here.fleet.boats.length);
    expect(ahead.save()).toEqual(before);
    // The traffic isn't saved, and its boats never take the number of one that is.
    expect(new Set(behind.fleet.boats.map((x) => x.id)).size).toBe(behind.fleet.boats.length);
  });

  it('entering again while at a helm or chased leaves nobody aboard and no launch behind', () => {
    const p = place('lowkey'), count = p.fleet.boats.length;
    p.board(p.fleet.boats[1]);
    const h = p.aboard!.hull.position;
    p.pursue(1 / 60, { x: h.x, z: h.z, speed: 0 }, true);
    expect(p.fleet.boats.length).toBe(count + 1);
    p.resume(p.save());
    expect(p.aboard).toBeNull();
    expect(p.fleet.boats.length).toBeLessThanOrEqual(count);
  });

  it('the launch comes alongside somebody who drifts, and has them; it gives up when they aren’t wanted', () => {
    const p = place('lowkey'), b = p.fleet.boats[0];
    p.board(b);
    b.hull.place(p.race!.start.x, 0, p.race!.start.z, 0);
    let caught = -1;
    for (let i = 0; i < 60 * 90 && caught < 0; i++) {
      const at = b.hull.position;
      if (p.pursue(1 / 60, { x: at.x, z: at.z, speed: Math.hypot(b.hull.velocity.x, b.hull.velocity.z) }, true)) caught = i / 60;
      p.step(1 / 60, { throttle: 0, steer: 0, boost: false });
    }
    expect(caught).toBeGreaterThan(3);
    const n = p.fleet.boats.length;
    for (let i = 0; i < 60; i++) p.pursue(1 / 60, null, false);
    expect(p.fleet.boats.length).toBe(n - 1);
  });
});
