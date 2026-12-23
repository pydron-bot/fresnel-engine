import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Mesh } from 'three/webgpu';
import type { CityMapFile } from '../src/world/cityMap';
import { withCausewayShapeNodes } from '../examples/curbside-city/bridges';
import { planIslandBuildings } from '../examples/curbside-city/island/islandBuildings';
import { frontage, portFronts } from '../examples/curbside-city/facades';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { cranes, dockShade, dockSites, projectDockPaint, stacks } from '../examples/curbside-city/sterling';
import { CURBSIDE_CITY_TRAFFIC, CURBSIDE_PORT_TRAFFIC } from '../examples/curbside-city/trafficProfile';
import { readMap } from '../examples/curbside-city/workshop/roads';

const base = 'examples/public/assets/curbside/';
const port = readMap(readFileSync(base + 'maps/sterling.json', 'utf8'));
const map = port as unknown as CityMapFile;
describe('Port Sterling', () => {
  it('faces retail windows toward both quay streets and keeps loading and emergency bays clear', () => {
    const plans = portFronts(map.lots);
    expect(plans.length).toBeGreaterThan(30);
    for (const plan of plans) {
      const lot = map.lots[plan.lot];
      expect(['shop', 'motel']).toContain(lot.kind);
      const bays = frontage(plan);
      expect(bays.some(b => Math.cos(b.yaw) * Math.sign(lot.z) < -.9)).toBe(true);
      if (lot.sign === 'FREIGHT') expect(bays.every(b => b.room === 3 && !b.counter)).toBe(true);
      if (lot.sign === 'TIDE CAFE') expect(bays.every(b => b.room === 0)).toBe(true);
    }
  });
  it('batches finite fading footprints for the published lots and dock furniture', () => {
    const batch = dockShade(map.lots);
    const geo = batch.mesh.geometry;
    expect(geo.attributes.position.count).toBe(
      (map.lots.length + dockSites.length + stacks.length + 4 * cranes.length) * 8,
    );
    expect(geo.attributes.position.array.every(Number.isFinite)).toBe(true);
    expect(geo.attributes.color.getW(0)).toBeGreaterThan(0);
    expect(geo.attributes.color.getW(4)).toBe(0);
    expect(batch.mesh.material.depthWrite).toBe(false);
    batch.dispose();
  });
  it('reserves a drivable van near the second job phone', () => {
    const shed = port.content!.payphones.find((spot) => spot.id === 'shed')!;
    const van = port.parking.find((spot) => spot.archetype === 'van')!;
    expect(Math.hypot(shed.x - van.x, shed.z - van.z)).toBeLessThan(35);
  });
  it('uses more commercial vehicles without increasing emergency or police traffic', () => {
    const port = new Map(CURBSIDE_PORT_TRAFFIC.mix);
    const city = new Map(CURBSIDE_CITY_TRAFFIC.mix);
    expect([...port.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    for (const id of ['van', 'pickup']) expect(port.get(id)).toBeGreaterThan(city.get(id)!);
    for (const id of ['police', 'ambulance', 'firetruck']) expect(port.get(id)).toBe(city.get(id));
  });
  it('ships the full baked kit with bounded bytes and vertex shading', async () => {
    const bytes = readFileSync(base + 'harbor.glb');
    expect(bytes.byteLength).toBeLessThan(512 * 1024);
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
    for (const name of [
      'Gantry',
      'Spreader',
      'Tower',
      'Freighter',
      'Dockhand',
      'Broom',
      'Parcel',
      ...Array.from({ length: 5 }, (_, i) => 'Ribs' + i),
      ...dockSites.map((s) => s[0]),
      'Box0',
      'Box1',
      'Box2',
      'Box3',
      'Box4',
    ]) {
      const geo = (scene.getObjectByName(name) as Mesh).geometry;
      expect(geo.hasAttribute('color')).toBe(true);
      expect(geo.index).toBeTruthy();
      projectDockPaint(name, geo);
      const { dockPaint, normal, position } = geo.attributes;
      expect(dockPaint.array.every(Number.isFinite)).toBe(true);
      let lamps = 0, faces = 0;
      for (let i=0; i<dockPaint.count; i++) {
        if (dockPaint.getW(i)) lamps++;
        if (!dockPaint.getZ(i)) continue;
        faces++;
        if (name === 'Freighter') continue;
        expect(Math.floor((1-dockPaint.getY(i))*5)).toBe(Number(name.slice(-1)));
        expect(Math.sign(dockPaint.getX(i)-.5)).toBe(Math.sign(normal.getZ(i)*position.getX(i)));
      }
      expect(lamps > 0, name).toBe(['Gantry','Tower','Spreader','Delivery','Freighter'].includes(name));
      expect(faces > 0, name).toBe(/^(Box|Ribs|Freighter)/.test(name));
    }
  });
  it('keeps cargo and crane feet clear of the roads and maps curved traffic lanes', () => {
    const graph = graphFromMap(map);
    for (const [x, z] of [...cranes, ...stacks.map((s) => [s.x, s.z])]) {
      for (const dx of [-6, 6]) for (const dz of [-6, 6]) expect(graph.onRoad(x + dx, z + dz)).toBe(false);
    }
    for (const [name, x, z, w, d] of dockSites) {
      for (const dx of [-w / 2, w / 2 + (name === 'Delivery' ? 3 : 0)])
        for (const dz of [-d / 2, d / 2]) {
          expect(graph.onRoad(x + dx, z + dz)).toBe(false);
        }
      for (const l of map.lots)
        expect(Math.abs(x - l.x) > (w + l.w) / 2 || Math.abs(z - l.z) > (d + l.d) / 2).toBe(true);
    }
    expect(withCausewayShapeNodes(map).nodes.length).toBeGreaterThan(map.roads.nodes.length);
    expect(planIslandBuildings(map, false).signs.length).toBeGreaterThanOrEqual(28);
  });
});
