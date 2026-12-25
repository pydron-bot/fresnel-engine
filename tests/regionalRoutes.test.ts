import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CityMapFile } from '../src/world/cityMap';
import { crossingRoads, MIST_FROM, onRoad, type CrossingMap } from '../examples/curbside-city/crossing';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { waterAt } from '../examples/curbside-city/island/islandBuoys';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { laneBack, laneEdge } from '../examples/curbside-city/island/roadGraph';
import { NightCircuit } from '../examples/curbside-city/nightCircuit';
import { regionalRoutes } from '../examples/curbside-city/regionalRoutes';

for (const region of ['lowkey', 'northridge', 'testlake', 'sterling', 'northpass', 'palmera'] as const) {
  describe(region + ' After Hours', () => {
    const map: CityMapFile & CrossingMap = JSON.parse(
      readFileSync('examples/public/assets/curbside/maps/' + region + '.json', 'utf8'),
    );
    const roads = graphFromMap(map);
    const crossings = crossingRoads(map, roads);
    const routes = regionalRoutes[region];
    const wet = waterAt(roads, bakeMapField(map, roads), [], true);

    it('keeps the map spawn, hospital and police release points on dry land', () => {
      const { spawn, hospital, police } = map.places;
      for (const point of [spawn, hospital ?? spawn, police ?? spawn]) {
        expect(wet(point.x, point.z)).toBe(false);
      }
    });

    if (region === 'testlake') {
      it('keeps both driving lanes on the lake bridge dry while allowing swimming beside it', () => {
        expect(wet(96, 75)).toBe(true);
        expect(wet(72, 75)).toBe(false);
        expect(wet(78, 75)).toBe(false);
      });
    }

    for (const route of routes) {
      it(route.name + ' follows open lanes without a crossing or U-turn', () => {
        const points = [route.start!, ...route.gates];
        const nodes = points.map(([x, z]) => {
          const node = roads.nodes.findIndex((n) => n.x === x && n.z === z);
          expect(node, 'missing road junction at ' + [x, z]).toBeGreaterThanOrEqual(0);
          expect(roads.nodes[node].barrier || roads.nodes[node].linked).toBe(false);
          return node;
        });
        expect(new Set(nodes).size).toBe(nodes.length);
        const [x, z] = route.start!,
          [gx, gz] = route.gates[0];
        const heading = Math.atan2(gx - x, gz - z);
        expect(roads.onRoad(x + 3 * Math.cos(heading), z - 3 * Math.sin(heading))).toBe(true);

        const lanes = nodes.slice(1).map((to, i) => {
          const lane = roads.lanesFrom(nodes[i]).find((lane) => roads.laneTo(lane) === to);
          expect(lane, 'no legal direct road to gate ' + (i + 1)).toBeDefined();
          return lane!;
        });

        const p = { x: 0, z: 0, tx: 0, tz: 0 };
        const spot = { d: 0, lateral: 0, ox: 0, oz: 0 };
        let distance = 0;
        let turns = 0;
        for (const [i, lane] of lanes.entries()) {
          const edge = laneEdge(lane);
          const length = roads.laneLength(lane);
          distance += length;
          expect(length).toBeGreaterThan(20); // 10 m capture radius on both ends
          const offset = roads.laneOffset(edge);
          // Sample the curved lane, including ramp and deck heights at Test Lake.
          for (let s = 0; s <= length; s += 5) {
            roads.lanePose(lane, s, offset, p);
            const y = roads.heightAt(edge, laneBack(lane) ? length - s : s);
            expect(roads.onRoad(p.x, p.z, y)).toBe(true);
            expect(wet(p.x, p.z), 'Road is under water at ' + [p.x, p.z]).toBe(false);
            // The Elk Meadow turn meets a pass road. Stay outside even its approach mist.
            for (const road of crossings) {
              const hit = onRoad(road, p.x, p.z, spot);
              if (hit) expect(hit.d).toBeGreaterThan(MIST_FROM);
            }
          }
          if (i + 1 === lanes.length) continue;
          const kind = roads.turnKind(lane, lanes[i + 1]);
          expect(kind).not.toBe('uturn');
          if (kind !== 'straight') turns++;
          // A car following the road's own turning curve can trigger the marker.
          let closest = Infinity;
          for (let k = 0; k <= 20; k++) {
            roads.turnPose(lane, lanes[i + 1], k / 20, p);
            closest = Math.min(closest, Math.hypot(p.x - route.gates[i][0], p.z - route.gates[i][1]));
          }
          expect(closest).toBeLessThan(10);
        }
        expect(turns).toBeGreaterThan(0);
        expect(distance / route.gold).toBeLessThan(22);
        expect(route.limit).toBeGreaterThan(route.gold);
      });
    }

    it('unlocks three contracts and enforces delivery, speed and cumulative seal objectives', () => {
      const circuit = new NightCircuit({ getItem: () => null, setItem: () => {} }, region);
      expect(routes).toHaveLength(3);
      expect(routes[0].maxSpeed).toBeGreaterThan(0);
      expect(routes[1].minSpeed).toBeGreaterThan(0);
      expect(routes[2].seal).toBeGreaterThan(0);
      expect(routes[2].maxSpeed!).toBeLessThan(routes[0].maxSpeed!);
      for (const [index, route] of routes.entries()) {
        if (index > 0) expect(route.pay).toBeGreaterThan(routes[index - 1].pay);
        expect(circuit.start(index, 1, 'sports')).toBe(true);
        expect(circuit.origin).toEqual(route.start);
        if (route.seal) {
          const hit = (1 - route.seal) * 0.6;
          for (const hp of [1 - hit, 1]) circuit.step(0.1, ...circuit.origin, 0, hp, 'sports', true, false);
          expect(circuit.step(0.1, ...circuit.origin, 0, 1 - hit, 'sports', true, false)).toBe('failed');
          expect(circuit.reason).toBe('Broken seal');
          expect(circuit.start(index, 1, 'sports')).toBe(true);
        }
        for (const [i, gate] of route.gates.entries()) {
          const last = i === route.gates.length - 1;
          const stop = last && route.maxSpeed !== undefined;
          const fast = i % 2 === 1 && route.minSpeed !== undefined;
          expect(circuit.speedGate).toBe(fast);
          expect(circuit.stopGate).toBe(stop);
          if (stop || fast) {
            const miss = stop ? route.maxSpeed! + 1 : route.minSpeed! - 1;
            circuit.step(0.1, ...gate, miss / 3.6, 1, 'sports', true, false);
            expect(circuit.gate).toBe(i);
            expect(circuit.missed).toBe(true);
          }
          const speed = stop ? 0 : ((route.minSpeed ?? 40) + 1) / 3.6;
          expect(circuit.step(4, ...gate, speed, 1, 'sports', true, false)).toBe(last ? 'won' : 'gate');
        }
      }
      expect(circuit.records).toHaveLength(3);
    });
  });
}
