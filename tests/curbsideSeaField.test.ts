import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { coastalSea } from '../examples/curbside-city/seaField';
import { coastDistance, sandDistance } from '../examples/curbside-city/island/islandField';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import type { CityMapFile } from '../src/world/cityMap';
import { CrestOcean } from '../src/webgpu/water/ocean';

const straight = (x: number): number => -x;
const sample = () => ({ height: 0, normal: new Vector3(), foam: 0 });

describe('the sea as boats know it', () => {
  it('is the drawn ocean’s surface in open water', () => {
    let t = 0;
    const sea = coastalSea({ shoreAt: straight, time: () => t, chop: 0.95 });
    const ocean = new CrestOcean({ chopScale: 0.95 });
    for (t = 0; t < 40; t += 3.7) {
      const theirs = ocean.sample(600 + t, 31, t), mine = sea.sample(600 + t, 31, sample());
      expect(mine.height).toBeCloseTo(theirs.height, 9);
      expect(mine.normal.distanceTo(theirs.normal)).toBeLessThan(1e-9);
      expect(mine.foam).toBeCloseTo(theirs.foam, 9);
      expect(sea.heightAt(600 + t, 31)).toBeCloseTo(mine.height, 9);
    }
  });

  it('lies still on land and at the water’s edge, and moves on with the clock', () => {
    let t = 1;
    const sea = coastalSea({ shoreAt: straight, time: () => t });
    expect(sea.heightAt(-5, 0)).toBe(0);
    expect(sea.heightAt(0, 0)).toBe(0);
    expect(Math.abs(sea.heightAt(1, 0))).toBeLessThan(0.02);
    const before = sea.heightAt(300, 0);
    t = 2;
    expect(sea.heightAt(300, 0)).not.toBe(before);
  });

  it('gets deeper going out, is negative on land, and drops at once off a quay but not off its beach', () => {
    const sea = coastalSea({ shoreAt: straight, time: () => 0 });
    let last = -Infinity;
    for (let x = -30; x < 200; x += 0.5) {
      const d = sea.depthAt(x, 0);
      expect(d).toBeGreaterThanOrEqual(last);
      expect(Math.sign(d)).toBe(Math.sign(x));
      last = d;
    }
    const quay = coastalSea({ shoreAt: straight, sandAt: (_x, z) => -z, quay: true, time: () => 0 });
    expect(quay.depthAt(3, 100)).toBeGreaterThan(6);
    expect(quay.depthAt(3, 0)).toBeLessThan(1);
  });

  it('tells a lake from the open sea, whatever was asked first', () => {
    const lake = (x: number, z: number): number => Math.hypot(x, z) - 90;
    const make = () => coastalSea({ shoreAt: lake, time: () => 5 });
    expect(make().shelterAt(0, 0)).toBe(0);
    expect(coastalSea({ shoreAt: straight, time: () => 5 }).shelterAt(500, 0)).toBe(1);
    expect(Math.abs(make().heightAt(10, 10))).toBeLessThan(0.08);
    const a = make(), b = make();
    a.shelterAt(-70, 30);
    a.shelterAt(55, -12);
    expect(a.shelterAt(20, 20)).toBe(b.shelterAt(20, 20));
  });

  it.each(['lowkey', 'palmera', 'sterling', 'testlake'])('answers with finite numbers all over %s, where water is', (id) => {
    const map = JSON.parse(readFileSync(new URL(`../examples/public/assets/curbside/maps/${id}.json`, import.meta.url), 'utf8')) as CityMapFile;
    const graph = graphFromMap(map), field = bakeMapField(map, graph), b = islandBounds(map, graph);
    const sea = coastalSea({ shoreAt: (x, z) => coastDistance(field, x, z), sandAt: (x, z) => sandDistance(field, x, z), quay: !!map.terrain?.sea, time: () => 12, chop: 0.95 });
    let wet = 0, open = 0;
    for (let x = b.minX; x < b.maxX; x += 23) for (let z = b.minZ; z < b.maxZ; z += 23) {
      const h = sea.heightAt(x, z), d = sea.depthAt(x, z), s = sea.shelterAt(x, z);
      expect(Math.abs(h)).toBeLessThan(0.45);
      expect(Number.isFinite(d)).toBe(true);
      expect(s >= 0 && s <= 1).toBe(true);
      if (d > 0) wet++;
      if (d > 5 && s > 0.9) open++;
    }
    expect(wet).toBeGreaterThan(10);
    if (id !== 'testlake') expect(open).toBeGreaterThan(50);
  });
});
