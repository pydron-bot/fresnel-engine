import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ContactShadows } from '../src/assets/characterBatch';
import type { CityMapFile } from '../src/kits/urban/index';
import { HeadlightCones } from '../examples/curbside-city/headlightCones';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { buildDecks, buildPavingGeometry, padRises, pavingMaterials, Y_STREET_LIGHT, Y_STREET_SHADOW, type PavingPad } from '../examples/curbside-city/island/islandPaving';
import type { Pose } from '../examples/curbside-city/island/roadGraph';
import { placeFor } from '../examples/curbside-city/places';
import { PLACE_IDS } from '../examples/curbside-city/places/ids';

const ROOT = resolve(__dirname, '..');
const load = (id: string): CityMapFile & { terrain?: unknown } => JSON.parse(readFileSync(resolve(ROOT, `examples/public/assets/curbside/maps/${id}.json`), 'utf8'));

function paving(id: string, painted: boolean) {
  const map = load(id), graph = graphFromMap(map);
  const b = buildPavingGeometry(graph, map.pads ?? [], graph.cityStreets);
  buildDecks(b, graph);
  const g = b.build(painted);
  b.splitGroups(g, painted);
  return { g, b };
}

describe('the paving’s layers', () => {
  it('writes depth from the top down, or paints from the bottom up', () => {
    const { g: flat, b } = paving('northpass', false);
    const { g: hills } = paving('northpass', true);
    const order = (g: THREE.BufferGeometry): number[] => Array.from(g.index!.array);
    expect(order(hills)).toEqual(b.layers.flat());
    expect(order(flat)).toEqual([...b.layers].reverse().flat());
    // The same triangles, each still drawn by its own material.
    expect(hills.groups.map((x) => [x.count, x.materialIndex]).reverse()).toEqual(flat.groups.map((x) => [x.count, x.materialIndex]));
    for (const g of [flat, hills]) expect(g.groups.reduce((sum, x) => { expect(x.start).toBe(sum); return sum + x.count; }, 0)).toBe(g.index!.count);
    // Painted, nothing is raised.
    const y = (g: THREE.BufferGeometry): Set<number> => new Set(Array.from({ length: b.pos.length / 3 }, (_, i) => g.getAttribute('position').getY(i)).filter((_, i) => b.a0[i * 4] < 5).map((v) => +v.toFixed(4)));
    expect(y(flat).size).toBe(y(hills).size + 3);

    const opts = { city: false, country: true, zones: null, glyph: () => [0, 0, 0, 0, 0, 0, 0] };
    for (const m of pavingMaterials({ ...opts })) expect([m.depthWrite, m.depthFunc]).toEqual([true, THREE.LessDepth]);
    for (const m of pavingMaterials({ ...opts, painted: true })) expect([m.depthWrite, m.depthFunc]).toEqual([false, THREE.LessEqualDepth]);
  });

  // Depth can't tell two roads or two car parks at one height apart.
  it.each(PLACE_IDS)('knows whether the roads of %s lie over one another', (id) => {
    const g = graphFromMap(load(id)), P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
    const at: { x: number; z: number; e: number; half: number }[] = [];
    g.edges.forEach((E, e) => {
      if (E.deck) return;
      for (let s = g.nodes[E.a].radius; s <= E.length - g.nodes[E.b].radius; s += 2) {
        g.centre(e, s, P);
        at.push({ x: P.x, z: P.z, e, half: E.width / 2 });
      }
    });
    const meets = (a: (typeof at)[number], b: (typeof at)[number]): boolean => a.e !== b.e && Math.hypot(a.x - b.x, a.z - b.z) < a.half + b.half - 0.3
      && !g.nodes.some((n) => Math.hypot(n.x - (a.x + b.x) / 2, n.z - (a.z + b.z) / 2) < n.radius + 0.5);
    const over = at.some((a, i) => at.slice(i + 1).some((b) => meets(a, b)));
    const { ground } = placeFor(id);
    if (!load(id).terrain) expect(!!ground.roadsOverlap).toBe(over);
  }, 60_000);

  // The paving writes depth: a streak of neon at the 5 cm it was made for lay under the road, and nobody saw it.
  // (The City's; Palmera, the other town with neon, has hills: its paving is painted, hides nothing, and keeps its own streaks.)
  it('keeps the neon’s streaks over every layer of the City’s streets', () => {
    const y = paving('city', false).g.getAttribute('position');
    const top = Array.from({ length: y.count }, (_, i) => y.getY(i)).reduce((a, b) => Math.max(a, b), 0);
    expect(top).toBeGreaterThan(0.05);
    expect(Y_STREET_LIGHT - top, `the top of the streets is at ${top}`).toBeGreaterThan(0.01);
    const game = readFileSync(resolve(ROOT, 'examples/curbside-city/game.ts'), 'utf8');
    expect(game).toMatch(/neonReflect\.update\([^;]*\.\.\.\(ownNeon \? null : CITY_STREAKS\) \}\)/);
    expect(game).toMatch(/const CITY_STREAKS = \{ y: Y_STREET_LIGHT, /);
  });

  // People's shadows lay at 3 cm, under the paving of every town whose paving writes depth.
  const flat = PLACE_IDS.filter((id) => !load(id).terrain && !placeFor(id).ground.roadsOverlap);
  it.each(flat)('keeps people’s and cars’ soft shadows over the streets of %s, and under the neon’s light', (id) => {
    // What is walked and driven on, bridges too; not the parapets beside them (concrete, kind 5).
    const { g, b } = paving(id, false), y = g.getAttribute('position');
    const top = Array.from({ length: y.count }, (_, i) => (b.a0[i * 4] < 5 ? y.getY(i) : 0)).reduce((a, c) => Math.max(a, c), 0);
    expect(Y_STREET_SHADOW - top, `the top of the streets is at ${top}`).toBeGreaterThan(0.005);
    expect(Y_STREET_LIGHT - Y_STREET_SHADOW).toBeGreaterThan(0.005);
  });

  it('puts the shadows of people at that height, and leaves other games theirs', () => {
    expect(flat).toEqual(expect.arrayContaining(['city', 'lowkey', 'testlake', 'sterling']));
    const at = (shadows: ContactShadows): number => {
      const m = new THREE.Matrix4();
      shadows.begin();
      shadows.add(0, 0, 0, 0.3, 0.3, 0.25, 0.5, 2);
      shadows.end();
      shadows.mesh.getMatrixAt(0, m);
      shadows.dispose();
      return m.elements[13] - 2;
    };
    expect(at(new ContactShadows(2))).toBeCloseTo(0.032, 5);
    expect(at(new ContactShadows(2, Y_STREET_SHADOW))).toBeCloseTo(Y_STREET_SHADOW, 5);
    const has = (name: string, text: string) => expect(readFileSync(resolve(ROOT, `examples/curbside-city/${name}.ts`), 'utf8').includes(text), text).toBe(true);
    has('game', 'shadowLift: Y_STREET_SHADOW');
    has('game', 'groundY + Y_STREET_SHADOW');
    has('curbsideFlourishes', 'd.position.set(p.x, p.y + Y_STREET_SHADOW, p.z)');
  });

  it('lays a drive that crosses another a hair over it, and under the road', () => {
    const pad = (x: number, rot = 0) => ({ x, z: 0, w: 6, d: 4, rot, bays: 0 }) as unknown as PavingPad;
    expect(padRises([pad(0), pad(6.1), pad(3, 0.4), pad(3), pad(40)])).toEqual([0, 0, 0.0005, 0.001, 0]);
    for (const id of PLACE_IDS) expect(Math.max(...padRises(load(id).pads ?? [])), id).toBeLessThan(0.002);
  });
});

it('leaves the motion of what is behind a beam as it is', () => {
  expect(new HeadlightCones().material.userData.keepSceneVelocity).toBe(true);
});
