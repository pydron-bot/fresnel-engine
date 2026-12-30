/**
 * What is painted on a canvas and read from a mesh says the right name, the right way up: the roof boards and awnings
 * (whose shaders find the row), and every other sheet of signs (whose geometry does). The canvas only notes where each
 * word is painted; the place a point of the board takes its colour from is worked out from the mesh and its material as
 * they are built for WebGL 2 and for WebGPU. (`scripts/curbside-boards` reads the finished pictures.)
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { WorldLift, worldLight, type CityMapFile } from '../src/kits/urban/index';
import { buildNodeMaterial } from './fixtures/nodeShaders';
import { marketDetail } from '../examples/bay/marketDetail';
import { AfterHours } from '../examples/curbside-city/afterHours';
import { buildCityNeon } from '../examples/curbside-city/cityNeon';
import { SHOP_WORDS } from '../examples/curbside-city/cityPlan';
import { createIslandBuildings, planIslandBuildings, pyramidRoof, SIGNS } from '../examples/curbside-city/island/islandBuildings';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeTerrain } from '../examples/curbside-city/island/terrain';
import { placeFor } from '../examples/curbside-city/places/index';
import { buildParkSteps } from '../examples/curbside-city/park';
import { quaySigns } from '../examples/curbside-city/quaySigns';
import { murals } from '../examples/curbside-city/resort/murals';
import { hangSigns } from '../examples/curbside-city/resort/signs';
import { onSign, RoadSigns } from '../examples/curbside-city/travel/roadSigns';
import { servicePlates } from '../examples/tethered/src/client/gantry';

const load = (id: string) => JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile;
const TOWNS = ['city', 'lowkey', 'northridge', 'testlake', 'sterling', 'northpass', 'palmera'];

/** A word on a canvas: where its middle is and which way its lines run, in pixels. */
interface Word { text: string; at: THREE.Vector2; right: THREE.Vector2; down: THREE.Vector2 }
class Paper {
  width = 300;
  height = 150;
  readonly words: Word[] = [];
  private readonly m = [new THREE.Matrix3()];
  getContext(): unknown {
    const { m, words } = this, by = (n: THREE.Matrix3) => { m[m.length - 1] = m[m.length - 1].clone().multiply(n); };
    const set = (a: number, b: number, c: number, d: number, e: number, f: number) => new THREE.Matrix3().set(a, c, e, b, d, f, 0, 0, 1);
    const write = (text: string, x: number, y: number) => {
      const now = m[m.length - 1], at = new THREE.Vector2(x, y).applyMatrix3(now);
      words.push({ text, at, right: new THREE.Vector2(x + 1, y).applyMatrix3(now).sub(at), down: new THREE.Vector2(x, y + 1).applyMatrix3(now).sub(at) });
    };
    const does: Record<string, unknown> = {
      save: () => m.push(m[m.length - 1].clone()), restore: () => { if (m.length > 1) m.pop(); },
      translate: (x: number, y: number) => by(set(1, 0, 0, 1, x, y)), scale: (x: number, y: number) => by(set(x, 0, 0, y, 0, 0)),
      rotate: (a: number) => by(set(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0)), transform: (...n: Parameters<typeof set>) => by(set(...n)),
      fillText: write, strokeText: write, measureText: (t: string) => ({ width: t.length * 20 }),
    };
    return new Proxy({}, { get: (_, k) => does[k as string] ?? (() => ({ addColorStop() {} })), set: () => true });
  }
}
beforeEach(() => { vi.stubGlobal('document', { createElement: () => new Paper() }); });
afterEach(() => { vi.unstubAllGlobals(); });

/** A node of a built material at a point of its mesh, whose attributes are `at`. Only what looking up a name takes. */
interface N { type: string; value: number; op?: string; method?: string; components: string; name?: string; _attributeName?: string; nodes: N[]; node: N; aNode: N; bNode?: N; condNode: N; ifNode: N; elseNode: N }
const own: Record<string, (a: number, b: number) => number> = {
  '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '>': (a, b) => +(a > b), '<': (a, b) => +(a < b),
  min: Math.min, max: Math.max, oneMinus: (a) => 1 - a, step: (a, b) => +(b >= a),
};
function value(n: N, at: Record<string, number[]>): number[] {
  switch (n.type) {
    case 'VarNode': case 'ConvertNode': return value(n.node, at);
    case 'ConstNode': return [n.value];
    case 'UniformNode': { const u = n.value as unknown as number | THREE.Vector2; return typeof u === 'number' ? [u] : u.toArray(); }
    case 'AttributeNode': return at[n._attributeName!];
    case 'JoinNode': return n.nodes.flatMap((k) => value(k, at));
    case 'SplitNode': { const v = value(n.node, at); return [...n.components].map((c) => v['xyzw'.indexOf(c)]); }
    case 'ConditionalNode': return value(value(n.condNode, at)[0] ? n.ifNode : n.elseNode, at);
    case 'OperatorNode': case 'MathNode': {
      const f = own[(n.op ?? n.method)!], a = value(n.aNode, at), b = n.bNode ? value(n.bNode, at) : [0];
      if (f) return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => f(a[i] ?? a[0], b[i] ?? b[0]));
    }
  }
  if (n.name === 'positionGeometry') return at.position;
  // (By the time a fragment asks, an instance's matrix is in it: `placed`.)
  if (n.name === 'positionLocal') return at.placed;
  throw new Error(`${n.type} ${n.op ?? n.method ?? n.name ?? ''} in the way to a name`);
}

/** A triangle of a mesh: its corners in the world, the way it faces, and its attributes at any point of it. */
function* triangles(mesh: THREE.Mesh, own4?: (i: number) => THREE.Matrix4) {
  const g = mesh.geometry, names = Object.keys(g.attributes), each = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1, corners = Math.min(g.drawRange.count, g.index?.count ?? g.attributes.position.count);
  for (let k = 0; k < each; k++) for (let c = 0; c < corners; c += 3) {
    const v = [0, 1, 2].map((i) => g.index?.getX(c + i) ?? c + i), read = (name: string, i: number) => { const a = g.attributes[name]; const row = (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute ? k : i; return Array.from({ length: a.itemSize }, (_, j) => a.getComponent(row, j)); };
    const p = v.map((i) => { const q = new THREE.Vector3().fromBufferAttribute(g.attributes.position, i); return own4 ? q.applyMatrix4(own4(k)) : q; });
    const a = p[1].clone().sub(p[0]), b = p[2].clone().sub(p[0]), out = a.clone().cross(b).normalize();
    /** The attributes at `s` of the way along the first side and `t` along the last. */
    const mixed = (s: number, t: number): Record<string, number[]> => ({ placed: p[0].clone().addScaledVector(a, s).addScaledVector(b, t).toArray(), ...Object.fromEntries(names.map((name) => { const [x, y, z] = v.map((i) => read(name, i)); return [name, x.map((q, i) => q + (y[i] - q) * s + (z[i] - q) * t)]; })) });
    const where = (q: THREE.Vector3): [number, number] => { const d = q.clone().sub(p[0]), aa = a.dot(a), ab = a.dot(b), bb = b.dot(b), da = d.dot(a), db = d.dot(b), det = aa * bb - ab * ab; return [(da * bb - db * ab) / det, (db * aa - da * ab) / det]; };
    yield { k, p, a, b, out, mixed, where, attributes: () => mixed(0, 0) };
  }
}
/** Which way is up and right for whoever stands before a face: against the slope it leans down. */
function reader(out: THREE.Vector3): { up: THREE.Vector3; right: THREE.Vector3 } {
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(out, -out.y).normalize();
  return { up, right: up.clone().cross(out) };
}
/** The pixel of its canvas a texture shows at (u, v). */
const pixel = (map: THREE.Texture, [u, v]: number[]): THREE.Vector2 => { const { width, height } = map.image as Paper; return new THREE.Vector2(u * width, (map.flipY ? 1 - v : v) * height); };

/** The sheet a mesh's shader reads and where it does, as the renderer would build it. */
function sheetOf(mesh: THREE.Mesh, backend: 'glsl' | 'wgsl'): { map: THREE.Texture; uv: N } {
  const scene = new THREE.Scene();
  scene.add(mesh);
  const { builder } = buildNodeMaterial(mesh, scene, new THREE.PerspectiveCamera(), backend);
  const read = (builder as unknown as { uniforms: { fragment: { node: { value: THREE.Texture; uvNode: N } }[] } }).uniforms.fragment.map((u) => u.node).filter((n) => n.value instanceof THREE.CanvasTexture);
  expect(read).toHaveLength(1);
  return { map: read[0].value, uv: read[0].uvNode };
}

describe('names on boards', () => {
  for (const backend of ['glsl', 'wgsl'] as const) {
    it(`every roof board says what its shop is called, the right way up (${backend})`, () => {
      for (const id of ['lowkey', 'northridge', 'testlake', 'sterling', 'northpass']) {
        const map = load(id), named = map.lots.filter((l) => SIGNS.some((s) => s.name === l.sign));
        const mesh = createIslandBuildings(map, false).getObjectByName('island-signs') as THREE.Mesh, { map: sheet, uv } = sheetOf(mesh, backend);
        const { words } = sheet.image as Paper;
        let boards = 0;
        for (const t of triangles(mesh)) {
          if (t.attributes().aLocalN[1] < 0.5) continue;
          // The middle of the board is that of its long side.
          const mid = t.p.reduce((a, q) => a.add(q), new THREE.Vector3()).divideScalar(3), long = [0, 1, 2].map((i) => t.p[i].clone().add(t.p[(i + 1) % 3]).multiplyScalar(0.5)).sort((a, b) => a.distanceTo(mid) - b.distanceTo(mid))[0];
          const at = (q: THREE.Vector3) => pixel(sheet, value(uv, t.mixed(...t.where(q)))), here = at(long), { up, right } = reader(t.out);
          const lot = named.reduce((a, l) => (Math.hypot(l.x - long.x, l.z - long.z) < Math.hypot(a.x - long.x, a.z - long.z) ? l : a));
          const word = words.reduce((a, w) => (w.at.distanceTo(here) < a.at.distanceTo(here) ? w : a));
          expect(word.text, `${id} at ${lot.x}, ${lot.z}`).toBe(lot.sign);
          expect(word.at.distanceTo(here)).toBeLessThan(8);
          const over = at(long.clone().addScaledVector(up, 0.1)).sub(here), beside = at(long.clone().addScaledVector(right, 0.1)).sub(here);
          expect(over.y, `${lot.sign} stands on its feet`).toBeLessThan(-0.5);
          expect(beside.x, `${lot.sign} runs to the right`).toBeGreaterThan(0.5);
          expect(Math.abs(over.x) + Math.abs(beside.y)).toBeLessThan(0.01);
          boards++;
        }
        expect(boards, id).toBe(2 * planIslandBuildings(map, false).signs.length);
        expect(boards).toBeGreaterThan(15);
      }
    });

    it(`the trade on an awning stands on the street, or is turned round to the camera (${backend})`, () => {
      const neon = buildCityNeon(load('city'))!;
      neon.update(0, 0, 150);
      const mesh = neon.group.getObjectByName('curbside-awnings') as THREE.InstancedMesh, { map: sheet, uv } = sheetOf(mesh, backend);
      const m = new THREE.Matrix4(), { width, height } = sheet.image as Paper, rowH = height / SHOP_WORDS.length, seen = [0, 0];
      for (const t of triangles(mesh, (k) => { mesh.getMatrixAt(k, m); return m; })) {
        const { aNeon: [row, facts, letters, wide] } = t.attributes(), { up, right } = reader(t.out);
        if (row < 0 || t.p.some((_, i) => t.mixed(+(i === 1), +(i === 2)).position[1] < 1)) continue;
        const north = facts > 1.5;
        if (north) { up.negate(); right.negate(); }
        // The word's corners, from the awning's middle: rows of pixels as in `awningMaterial`.
        const across = letters * 6 - 1, px = Math.min(0.1, (wide - 0.4) / across), py = Math.min(0.11, px * 1.3), middle = new THREE.Vector3(0, 1, 0).applyMatrix4((mesh.getMatrixAt(t.k, m), m));
        const at = (x: number, y: number) => pixel(sheet, value(uv, t.mixed(...t.where(middle.clone().addScaledVector(right, x * px).addScaledVector(up, y * py)))));
        const head = at(-across / 2, 3.5), foot = at(across / 2, -3.5);
        expect(head.x).toBeCloseTo(0, 2);
        expect(head.y, `${SHOP_WORDS[row]}'s head`).toBeCloseTo(row * rowH, 2);
        expect(foot.x).toBeCloseTo((across / 54) * width, 2);
        expect(foot.y, `${SHOP_WORDS[row]}'s feet`).toBeCloseTo((row + 1) * rowH, 2);
        seen[+north]++;
      }
      expect(Math.min(...seen)).toBeGreaterThan(20);
      neon.dispose();
    });

    it(`the shade under a ledge goes by the ledge's own height, not by how high up the house it is (${backend})`, () => {
      const neon = buildCityNeon(load('city'))!;
      neon.update(0, 0, 150);
      const mesh = neon.group.getObjectByName('curbside-building-trim') as THREE.InstancedMesh, scene = new THREE.Scene();
      scene.add(mesh);
      const { vertex, fragment } = buildNodeMaterial(mesh, scene, new THREE.PerspectiveCamera(), backend);
      const [, height] = /mix\( 0\.62, 1\.0, max\( smoothstep\( 0\.0, 0\.35, (\w+)\.y/.exec(fragment)!;
      // What the vertex shader leaves in it last. (`positionLocal` is given the ledge's place in the town after that.)
      expect([...vertex.matchAll(new RegExp(`\\b${height} = (.+);`, 'g'))].at(-1)![1]).toBe('position');
      // The fins between a tower's windows stand in the light: no shade at their feet.
      const facts = mesh.geometry.getAttribute('aNeon'), m = new THREE.Matrix4(), kinds = [0, 0];
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        const tall = new THREE.Vector3().setFromMatrixScale(m).y > 1;
        expect(facts.getZ(i)).toBe(+tall);
        kinds[+tall]++;
      }
      expect(Math.min(...kinds)).toBeGreaterThan(100);
      neon.dispose();
    });
  }

  it('every board on a pitched roof lies on its slope, clear of the roof and not above it', () => {
    const seen: Record<string, number> = {};
    for (const id of ['lowkey', 'northridge', 'northpass']) {
      const map = load(id), { signs } = planIslandBuildings(map, true);
      for (const s of signs) {
        const lot = map.lots.filter((l) => l.sign === SIGNS[s.row].name).reduce((a, l) => (Math.hypot(l.x - s.x, l.z - s.z) < Math.hypot(a.x - s.x, a.z - s.z) ? l : a));
        const pyramid = placeFor(id).buildings.pitched === 'all';
        if (!pyramid && lot.kind !== 'boathouse') continue;
        const { rise, reach, eaves } = pyramidRoof(lot.w, lot.d);
        /** The roof's height over a point of the building, as `curbsideWorld.ts` and `gablePrism` draw it. */
        const roof = (u: number, v: number) => (pyramid ? lot.h + eaves + rise * (1 - Math.max(Math.abs(u) / (0.527 * lot.w), Math.abs(v) / reach)) : lot.h + 2.4 * (1 - Math.abs(v) / (lot.d / 2 + 0.3)));
        const m = new THREE.Matrix4().makeRotationY(s.rot).multiply(new THREE.Matrix4().makeRotationX(s.tilt!)).setPosition(s.x, s.y, s.z), c = Math.cos(lot.rot), n = Math.sin(lot.rot);
        for (const [a, b] of [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1], [0, 1], [0, -1]]) {
          const p = new THREE.Vector3((a * s.w) / 2, 0, (b * s.d) / 2).applyMatrix4(m), dx = p.x - lot.x, dz = p.z - lot.z, over = p.y - roof(dx * c - dz * n, dx * n + dz * c);
          expect(over, `${id}, ${lot.sign}`).toBeGreaterThan(0.05);
          if (!a) expect(over, `${id}, ${lot.sign}`).toBeLessThan(0.15);
        }
        // Which way it looks: the way it is read from above, up the screen.
        expect(Math.cos(s.rot), `${id}, ${lot.sign}`).toBeGreaterThan(-0.01);
        seen[id] = (seen[id] ?? 0) + 1;
      }
    }
    expect(seen).toEqual({ lowkey: 1, northridge: 18, northpass: 10 });
  });

  /** Every word a mesh with texture coordinates shows, seen from the front: upright, and not mirrored. */
  function* shown(mesh: THREE.Mesh, map: THREE.Texture) {
    for (const t of triangles(mesh)) {
      const [o, a, b] = [[0, 0], [1, 0], [0, 1]].map(([s, u]) => pixel(map, t.mixed(s, u).uv)), da = a.sub(o), db = b.sub(o), det = da.x * db.y - da.y * db.x;
      if (Math.abs(det) < 1) continue;
      const back = (d: THREE.Vector2): [number, number] => [(d.x * db.y - d.y * db.x) / det, (da.x * d.y - da.y * d.x) / det], { up, right } = reader(t.out);
      const run = (d: THREE.Vector2) => { const [s, u] = back(d); return t.a.clone().multiplyScalar(s).addScaledVector(t.b, u).normalize(); };
      for (const w of (map.image as Paper).words) {
        const [s, u] = back(w.at.clone().sub(o));
        if (s < 0 || u < 0 || s + u > 1) continue;
        expect(run(w.right).dot(right), `${w.text} runs to the right`).toBeGreaterThan(0.7);
        expect(run(w.down).dot(up), `${w.text} stands on its feet`).toBeLessThan(-0.7);
        yield { text: w.text, at: t.a.clone().multiplyScalar(s).addScaledVector(t.b, u).add(t.p[0]) };
      }
    }
  }
  const sheetIn = (mesh: THREE.Mesh) => sheetOf(mesh, 'glsl').map;

  it('the road signs of all seven towns name the place they stand for', () => {
    for (const id of TOWNS) {
      const { mesh } = new RoadSigns(new THREE.Scene(), load(id), (w) => w);
      if (!mesh) continue;
      const found = new Set([...shown(mesh, (mesh.material as THREE.MeshStandardNodeMaterial).map!)].map((w) => w.text));
      expect(found, id).toContain(onSign(id));
      for (const { text } of ((mesh.material as THREE.MeshStandardNodeMaterial).map!.image as unknown as Paper).words) expect(found, id).toContain(text);
    }
  });

  it("Palmera's names and murals", () => {
    const spots = ['EL REY', 'BAR BOLERO', 'EL REY', 'MARISOL'].map((text, i) => ({ text, x: i * 20, y: 5, z: 3, w: i === 3 ? 1 : 6, h: i === 3 ? 6 : 1, rot: i, accent: i, tall: i === 3 })) as unknown as Parameters<typeof hangSigns>[0];
    const signs = hangSigns(spots, false)!, seen = [...shown(signs.mesh, sheetIn(signs.mesh))];
    for (const s of spots) {
      const here = [...new Set(seen.filter((w) => Math.hypot(w.at.x - s.x, w.at.z - s.z) < 5).sort((a, b) => b.at.y - a.at.y).map((w) => `${w.text}${s.tall ? ` ${w.at.y.toFixed(1)}` : ''}`))].map((w) => w.split(' ').slice(0, s.tall ? 1 : 9).join(' '));
      expect(here.join(''), s.text).toBe(s.text);
    }
    const walls = murals(load('palmera').lots)!;
    expect(new Set([...shown(walls.mesh, sheetIn(walls.mesh))].map((w) => w.text))).toEqual(new Set(['siempre verano', 'MERCADO']));
  });

  it("the City's lit shop windows and the Bay's market", () => {
    const night = worldLight.night.value, lots = [0, 1, 2, 3, 4, 5, 6, 7].map((lot) => ({ lot, street: 15, district: 'arts', tint: 43, minX: lot * 14 - 60, maxX: lot * 14 - 50, minZ: -5, maxZ: 5, height: 12 })) as unknown as ConstructorParameters<typeof AfterHours>[0];
    const shops = new AfterHours(lots, [], 'high');
    try {
      worldLight.night.value = 0.8;
      shops.update(new THREE.PerspectiveCamera(), 'high', false);
    } finally {
      worldLight.night.value = night;
    }
    const lit = shops.group.getObjectByName('lightboxes') as THREE.Mesh;
    expect(new Set([...shown(lit, (lit.material as THREE.MeshBasicNodeMaterial).map!)].map((w) => w.text).filter((w) => w.length > 1)).size).toBeGreaterThan(7);

    const bay = new THREE.Scene();
    marketDetail(bay, false);
    const stalls = bay.getObjectByName('Harbour Row · enamel signs') as THREE.Mesh;
    expect(new Set([...shown(stalls, (stalls.material as THREE.MeshBasicMaterial).map!)].map((w) => w.text))).toContain('LIMONE');
  });

  it("Port Sterling's quay, Northpass's park and TETHER's plates", () => {
    const { mesh: quay } = quaySigns(), port = [...shown(quay, quay.material.map!)];
    // The nameplates of the bridge, and the café's front by the café.
    expect(port.filter((w) => w.text === 'PORT  STERLING' && Math.abs(w.at.x + 140) < 1)).not.toHaveLength(0);
    expect(port.filter((w) => w.text === 'TIDE  /  CAFE' && Math.abs(w.at.x - 85) < 6)).not.toHaveLength(0);

    const map = load('northpass'), parent = new THREE.Group();
    // (As far as the signs: its models come over the network after them.)
    const steps = buildParkSteps({ parent, map, tier: 'phone', lift: new WorldLift(bakeTerrain(map, graphFromMap(map))!) } as Parameters<typeof buildParkSteps>[0]);
    while (!parent.getObjectByName('northpass-signs')) expect(steps.next().done).toBe(false);
    const park = parent.getObjectByName('northpass-signs') as THREE.Mesh;
    expect(new Set([...shown(park, park.userData.map as THREE.Texture)].map((w) => w.text)).size).toBeGreaterThan(7);

    const box = (x: number, z: number, w: number, d: number) => ({ kind: 'wall', min: { x: x - w, y: 0, z: z - d }, max: { x: x + w, y: 3, z: z + d } });
    const plates = servicePlates({ boxes: [box(0, 0, 4, 0.3), box(20, -20, 0.3, 4), box(-20, 20, 4, 0.3)] } as unknown as Parameters<typeof servicePlates>[0]);
    const said = [...shown(plates, (plates.material as THREE.MeshBasicMaterial).map!)];
    for (const [x, letter] of [[0, 'A'], [20, 'B'], [-20, 'C']] as const) expect(new Set(said.filter((w) => w.text.length === 1 && Math.abs(w.at.x - x) < 2).map((w) => w.text))).toEqual(new Set([letter]));
  });
});
