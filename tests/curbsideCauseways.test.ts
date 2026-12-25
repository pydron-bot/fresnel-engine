import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CityMapFile } from '../src/kits/urban/index';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { withLinks } from '../examples/curbside-city/travel/links';
import { planCausewayPiers, planCauseways, PARAPET_BREAK_SPEED, PARAPET_HOLD_SPEED } from '../examples/curbside-city/causewayPlan';
import { FOG_FROM, stretchAir } from '../examples/curbside-city/travel/stretch';

const load = (id: string): CityMapFile =>
  withLinks(JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8')));

describe('Curbside causeways (roads over the water)', () => {
  it('places real piers, deck edges, expansion joints, parapets, lamps, towers, and lay-bys on coastal maps', () => {
    for (const id of ['city', 'lowkey', 'sterling', 'palmera']) {
      const map = load(id);
      const graph = graphFromMap(map);
      const field = bakeMapField(map, graph);
      const piers = planCausewayPiers(graph, field);
      const plan = planCauseways(graph, field);

      expect(plan.piers.length, id).toBeGreaterThan(0);
      expect(plan.piers.length, id).toBe(piers.length);
      expect(plan.edges.length, id).toBeGreaterThan(0);
      expect(plan.joints.length, id).toBeGreaterThan(0);
      expect(plan.parapets.length, id).toBeGreaterThan(0);
      expect(plan.lamps.length, id).toBeGreaterThan(0);
      expect(plan.lampHeads.length, id).toBe(plan.lamps.length);
      // Every coastal map has long linked causeways receiving Skyway cable-stayed towers & fishing lay-bys.
      expect(plan.towers.length, id).toBeGreaterThan(0);
      expect(plan.laybys.length, id).toBeGreaterThan(0);
      expect(plan.laybys[0].anglers.length, id).toBe(3);
      // Parapet hold/break speed window spans 60 km/h (16.7 m/s) to 150 km/h (41.7 m/s).
      expect(16.7).toBeLessThan(PARAPET_HOLD_SPEED);
      expect(41.7).toBeGreaterThan(PARAPET_BREAK_SPEED);
    }
  });

  it('keeps daytime crossing mist lighter than night/storm so you can see across', () => {
    expect(FOG_FROM).toBeLessThan(100);
    const dayFog = { near: 120, far: 400 };
    const nightFog = { near: 120, far: 400 };
    const stormFog = { near: 120, far: 400 };
    stretchAir(dayFog, 1, 0, 0);
    stretchAir(nightFog, 1, 1, 0);
    stretchAir(stormFog, 1, 0, 1);
    expect(dayFog.far).toBeGreaterThan(250);
    expect(nightFog.far).toBeLessThan(dayFog.far * 0.7);
    expect(stormFog.far).toBeLessThan(dayFog.far * 0.6);
  });

  it('emits no causeways or towers on dry inland roads', () => {
    const map = load('northpass');
    const graph = graphFromMap(map);
    const field = bakeMapField(map, graph);
    const plan = planCauseways(graph, field);
    expect(plan.towers).toEqual([]);
    expect(plan.laybys).toEqual([]);
  });
});
