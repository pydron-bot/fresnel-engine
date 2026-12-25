import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLACES, PLACE_IDS, eachPlace, isPlaceId, placeFor, placeList } from '../examples/curbside-city/places';
import { forestSolids } from '../examples/curbside-city/island/forest';
import { curbsideRampsFor, nearSpan, type RampMapSource } from '../examples/curbside-city/ramps';
import { mapExtent, parseMapFile } from '../examples/curbside-city/workshop/mapFile';

const root = join(__dirname, '..');
const mapsDir = join(root, 'examples/public/assets/curbside/maps');
const extent = (id: string) => mapExtent(parseMapFile(readFileSync(join(mapsDir, `${id}.json`), 'utf8')).map!);

const mapOf = (id: string) => JSON.parse(readFileSync(join(mapsDir, `${id}.json`), 'utf8')) as RampMapSource & { props: { kind: string; x: number; z: number }[] };
/** The models in one of the prop packs, by name. */
const modelsIn = (pack: string): Set<string> => {
  const b = readFileSync(join(mapsDir, `../${pack}.glb`));
  const gltf = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as { scenes: { nodes: number[] }[]; nodes: { name: string }[] };
  return new Set(gltf.scenes[0].nodes.map((i) => gltf.nodes[i].name));
};

describe('Curbside places', () => {
  it('loads the pack that has the models its map stands about', () => {
    const stock = modelsIn('props'), forest = modelsIn('forest');
    for (const p of placeList) {
      const only = [...new Set((mapOf(p.id).props ?? []).map((q) => q.kind))].filter((k) => forest.has(k) && !stock.has(k));
      if (!p.forestProps) expect(only, p.id).toEqual([]);
    }
    // And they stop a car: every rail of the hill roads.
    const rails = mapOf('palmera').props.filter((q) => q.kind === 'guard_rail');
    const solids = forestSolids(null, rails);
    expect(solids).toHaveLength(299);
    rails.forEach((r, i) => expect([solids[i].x, solids[i].z]).toEqual([r.x, r.z]));
  });

  it('jumps nobody into a bridge, a tunnel or a palm on the median', () => {
    for (const id of ['northpass', 'palmera']) {
      const map = mapOf(id), ramps = curbsideRampsFor(map).filter((r) => r.id !== 'pier-ramp');
      expect(ramps.length, id).toBe(12);
      for (const r of ramps) {
        // (Fitting one to the road drawn moves it a few metres.)
        expect(nearSpan(map, r.x, r.z, 30), `${id}: ${r.kind} at ${r.x}, ${r.z}`).toBe(false);
        expect(map.props.filter((q) => q.kind === 'palm' && Math.hypot(q.x - r.x, q.z - r.z) < 6), `${id}: ${r.x}, ${r.z}`).toEqual([]);
      }
    }
    const tunnel = { terrain: { spans: [{ from: [0, 0], to: [0, 100], width: 15 }] } } as const;
    expect([[0, 50], [7, 50], [40, 50], [0, 130], [0, 140], [-20, 120]].map(([x, z]) => nearSpan(tunnel, x, z, 35))).toEqual([true, true, true, true, false, true]);
  });

  it('has one definition for every published map and one map for every definition', () => {
    const maps = readdirSync(mapsDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
    expect([...PLACE_IDS].sort()).toEqual(maps);
    for (const p of placeList) {
      expect(PLACES[p.id]).toBe(p);
      expect(existsSync(join(root, `examples/curbside-city/places/${p.id}.ts`)), p.id).toBe(true);
    }
  });

  it('falls back to the City for a map built in the Studio', () => {
    expect(placeFor('my-map')).toBe(PLACES.city);
    expect(placeFor(undefined)).toBe(PLACES.city);
    expect(isPlaceId('toString')).toBe(false);
    expect(eachPlace((p) => p.id)).toEqual(Object.fromEntries(PLACE_IDS.map((id) => [id, id])));
  });

  it('lists the title screen in one order, with a word for every arrival', () => {
    const orders = placeList.map((p) => p.title.order);
    expect(new Set(orders).size).toBe(orders.length);
    for (const p of placeList) {
      expect(p.title.sub.length, p.id).toBeGreaterThan(3);
      for (const from of Object.keys(p.title.subFrom ?? {})) expect(isPlaceId(from), `${p.id} from ${from}`).toBe(true);
    }
  });

  it('only leads to places there are, and never to itself', () => {
    for (const p of placeList) for (const c of p.meta.crossingTo ?? []) {
      expect(isPlaceId(c.targetMap)).toBe(true);
      expect(c.targetMap).not.toBe(p.id);
    }
  });

  it('wakes the player, starts contracts and buys cars inside its map', () => {
    for (const p of placeList) {
      const bounds = extent(p.id);
      const inside = (x: number, z: number, what: string) => {
        expect(x, `${p.id} ${what} x`).toBeGreaterThanOrEqual(bounds.minX);
        expect(x, `${p.id} ${what} x`).toBeLessThanOrEqual(bounds.maxX);
        expect(z, `${p.id} ${what} z`).toBeGreaterThanOrEqual(bounds.minZ);
        expect(z, `${p.id} ${what} z`).toBeLessThanOrEqual(bounds.maxZ);
      };
      for (const [k, s] of Object.entries(p.spawns)) if (s) inside(s.x, s.z, k);
      if (p.start) inside(p.start.x, p.start.z, 'start');
      if (p.exportBay) inside(p.exportBay.x, p.exportBay.z, 'export bay');
      expect(p.afterHours.routes).toHaveLength(3);
      for (const r of p.afterHours.routes) for (const [x, z] of r.start ? [r.start, ...r.gates] : r.gates) inside(x, z, r.name);
    }
  });

  it('has a sky key at every hour the light changes, in order', () => {
    for (const p of placeList) {
      const hours = p.look.keys.map((k) => k.h);
      expect([...hours].sort((a, b) => a - b), p.id).toEqual(hours);
      expect(hours[0]).toBeLessThanOrEqual(0.001);
    }
  });

  // A place is its definition: nothing outside `places/` may ask which map this is and act on the answer.
  it('keeps every map to its own file', () => {
    // The first map's saves have no suffix: they are older than the others. `citySounds` names kinds of place, not maps.
    const allowed = new Set(['story/curbsideSave.ts', 'nightCircuit.ts', 'citySounds.ts']);
    const asks = new RegExp(`(===|!==)\\s*'(${PLACE_IDS.join('|')})'|'(${PLACE_IDS.join('|')})'\\s*(===|!==)|case '(${PLACE_IDS.join('|')})':`);
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const path = join(dir, f);
        if (statSync(path).isDirectory()) { if (f !== 'places') walk(path); continue; }
        if (!/\.ts$/.test(f)) continue;
        const name = path.slice(join(root, 'examples/curbside-city/').length);
        if (allowed.has(name)) continue;
        readFileSync(path, 'utf8').split('\n').forEach((line, i) => { if (asks.test(line)) found.push(`${name}:${i + 1} ${line.trim()}`); });
      }
    };
    walk(join(root, 'examples/curbside-city'));
    expect(found).toEqual([]);
  });
});
