/**
 * Everything Palmera builds for itself, from its map: the hotels and towers (`deco.ts`), the quays, bridges, Skyway and
 * piers (`shore.ts`), the rides, boats and people of the modelled kit (`layout.ts`, `pieces.ts`, `resort.glb`), its
 * lettering, murals and lights. A block of town is one mesh near the player; every plainer one far away is in one draw (`FarTown`).
 * All of one material, so a turn of the camera costs a handful of draws and nothing is compiled in play.
 */
import * as THREE from 'three/webgpu';
import { allAtOnce, type QualityTier, type Steps } from '../../../src/index';
import { IndexBatch } from '../../../src/world/indexBatch';
import { packNeonSources } from '../../../src/kits/urban/index';
import { coastDistance } from '../island/islandField';
import { pavedAt, pavingOf } from '../island/coastGround';
import type { ParkSolid } from '../parkLayout';
import type { PlaceKit, PlaceKitContext } from '../places/types';
import { buildLot, tub, type Built } from './deco';
import { resortMaterial } from './material';
import { Mesher } from './mesher';
import { bridges, decks, onWalk, quays, skyway, type Shore } from './shore';
import { hangSigns } from './signs';
import { moorings, resortLetters, resortScenes, resortSolids } from './layout';
import { murals } from './murals';
import { placePieces } from './pieces';
import { fireworks, searchlights } from './show';

/** A block of town, m: what is swapped between near and far together. A phone's are small: what stands past `NEAR` costs it twice, in its shadow too. */
const BLOCK = (tier: QualityTier): number => (tier === 'phone' || tier === 'low' ? 52 : 105);
/** Within this of the player a block is drawn in full, m. */
const NEAR = { phone: 60, low: 80, medium: 150, high: 230, ultra: 330 } as const;

export function meshOf(m: Mesher, material: THREE.Material, name: string): THREE.Mesh {
  const g = new THREE.BufferGeometry(), n = m.position.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.position), 3));
  const nor = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) nor[i * 4 + j] = Math.round(m.normal[i * 3 + j] * 127);
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(m.color, (v) => Math.round(v * 255)), 4, true));
  g.setAttribute('aFace', new THREE.BufferAttribute(new Float32Array(m.face), 4));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(m.index) : new Uint16Array(m.index), 1));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  return mesh;
}

/**
 * The town as it looks from afar: every lot's plain shape in one draw, of which the camera is given those it looks
 * towards in the blocks that are far now.
 */
export class FarTown {
  readonly batch: IndexBatch;
  private readonly spheres: Float32Array;
  private readonly ranges: Uint32Array;
  private readonly source: Uint32Array;
  private readonly near = new Set<number>();
  private readonly nowSpheres: Float32Array;
  private readonly nowRanges: Uint32Array;

  /** `items`: the first index of each and the block it is in, in the order `m` was made. */
  constructor(m: Mesher, private readonly items: readonly { from: number; block: number }[], material: THREE.Material) {
    const whole = meshOf(m, material, 'palmera-far').geometry, n = items.length, box = new THREE.Box3(), v = new THREE.Vector3(), sphere = new THREE.Sphere();
    this.source = Uint32Array.from(m.index);
    this.spheres = new Float32Array(n * 4);
    this.ranges = new Uint32Array(n * 4);
    items.forEach(({ from }, i) => {
      const to = items[i + 1]?.from ?? m.index.length;
      box.makeEmpty();
      for (let k = from; k < to; k++) box.expandByPoint(v.fromArray(m.position, m.index[k] * 3));
      box.getBoundingSphere(sphere);
      this.spheres.set([...sphere.center.toArray(), sphere.radius], i * 4);
      this.ranges.set([from, to - from], i * 4);
    });
    this.nowSpheres = this.spheres.slice();
    this.nowRanges = this.ranges.slice();
    this.batch = new IndexBatch(whole, material, m.index.length);
    this.batch.mesh.name = 'palmera-far';
    this.batch.mesh.receiveShadow = true;
    this.batch.setItems(n, this.nowSpheres, this.nowRanges, this.source);
  }

  /** Whether `block` is drawn here, or near the player as a mesh of its own. */
  show(block: number, far: boolean): void {
    if (this.near.has(block) !== far) return;
    if (far) this.near.delete(block); else this.near.add(block);
    let n = 0;
    this.items.forEach((item, i) => {
      if (this.near.has(item.block)) return;
      for (let k = 0; k < 4; k++) { this.nowSpheres[n * 4 + k] = this.spheres[i * 4 + k]; this.nowRanges[n * 4 + k] = this.ranges[i * 4 + k]; }
      n++;
    });
    this.batch.setItems(n, this.nowSpheres, this.nowRanges, this.source);
  }
}

export function buildResort(ctx: PlaceKitContext): PlaceKit | null {
  return allAtOnce(buildResortSteps(ctx));
}

/** Sliced version of {@link buildResort} so blocks and shore pieces yield between frames during road crossings. */
export function* buildResortSteps({ parent, map, tier, collision, lift, graph, field }: PlaceKitContext): Steps<PlaceKit | null> {
  if (!lift) return null;
  const group = new THREE.Group();
  group.name = 'palmera-resort';
  parent.add(group);
  const phone = tier === 'phone' || tier === 'low', material = resortMaterial(phone, { walls: true }), plain = resortMaterial(phone), afloat = resortMaterial(phone, { afloat: true }), lit = resortMaterial(phone, { chase: true }), reach = NEAR[tier];
  const solids: ParkSolid[] = [], meshes: THREE.Mesh[] = [];
  const add = (m: Mesher, name: string, casts: boolean): THREE.Mesh | null => {
    if (!m.triangles) return null;
    const mesh = meshOf(m, material, name);
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    meshes.push(mesh);
    group.add(mesh);
    return mesh;
  };

  // The town, block by block.
  const blocks = new Map<string, typeof map.lots>(), tubs = (map.props ?? []).filter((p) => p.kind === 'planter'), side = BLOCK(tier), blockOf = (p: { x: number; z: number }) => `${Math.floor(p.x / side)},${Math.floor(p.z / side)}`, all: Built = { signs: [], neon: [] };
  for (const l of map.lots) { const k = blockOf(l); blocks.set(k, [...(blocks.get(k) ?? []), l]); }
  const shown: { near: THREE.Mesh; block: number; x: number; z: number; r: number }[] = [], far = new Mesher(), afar: { from: number; block: number }[] = [];
  let block = -1;
  for (const [k, lots] of blocks) {
    const near = new Mesher();
    block++;
    for (const l of lots) {
      const built = buildLot(near, l, true);
      all.signs.push(...built.signs);
      all.neon.push(...built.neon);
      afar.push({ from: far.index.length, block });
      buildLot(far, l, false);
    }
    afar.push({ from: far.index.length, block });
    for (const p of tubs) if (blockOf(p) === k) { tub(near, p.x, p.z, true); tub(far, p.x, p.z, false); }
    // (A lot whose building is one of the kit's pieces has nothing here.)
    const a = add(near, `palmera-block-${k}`, true);
    if (a) { const { center, radius } = a.geometry.boundingSphere!; shown.push({ near: a, block, x: center.x, z: center.z, r: Math.min(radius, side * 0.6) }); }
    yield 'palmera: town blocks';
  }
  const town = new FarTown(far, afar.filter((o, i) => o.from < (afar[i + 1]?.from ?? far.index.length)), material);
  group.add(town.batch.mesh);
  yield 'palmera: the town from afar';

  // Its edges with the water.
  const shore: Shore = { map, graph, field, land: lift, detail: !phone };
  const parts: [string, (m: Mesher) => void][] = [['quays', (m) => { quays(m, shore); }], ['bridges', (m) => bridges(m, shore, solids)], ['skyway', (m) => { skyway(m, shore, solids); }], ['decks', (m) => decks(m, shore, solids)]];
  for (const [name, make] of parts) {
    const m = new Mesher();
    make(m);
    m.split(name === 'skyway' ? 420 : 300).forEach((part) => add(part, `palmera-${name}`, name !== 'quays'));
    yield `palmera: ${name}`;
  }

  const scenes = resortScenes(map);
  solids.push(...resortSolids(scenes));
  all.signs.push(...resortLetters(scenes));
  const pieces = placePieces(group, scenes, moorings(map), { plain, afloat, lit }, map, phone);
  yield 'palmera: kit';
  const walls = murals(map.lots), beams = searchlights(lift), sparks = fireworks(phone ? 5 : tier === 'medium' ? 7 : 9, phone ? 64 : tier === 'medium' ? 110 : 180, lift);
  if (walls) group.add(walls.mesh);
  group.add(beams, sparks.mesh);
  yield 'palmera: murals & show';
  const boards = hangSigns(all.signs, phone);
  if (boards) group.add(boards.mesh);
  yield 'palmera: signs';

  const keys: string[] = [];
  if (collision) for (const s of solids) { const key = `resort-${keys.length}`; collision.addOrientedBox(key, s.x, s.z, s.w, s.d, s.rot, 'solid', s.h); keys.push(key); }

  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const paving = pavingOf(map, field);
  const neon = {
    bright: 2.2,
    sources: packNeonSources(all.neon.map((s) => ({ x: s.x, z: s.z, height: s.y, length: s.long, color: s.colour.reduce((n, v) => n * 256 + Math.round(v * 255), 0) }))),
    // In the street's wet asphalt, and always in the water.
    wetAt: (x: number, z: number) => (coastDistance(field, x, z) < -1 ? 1 : 0),
    wet: (x: number, z: number) => { const h = graph.nearest(x, z, 16, hit); return (!!h && h.dist < graph.edges[h.edge].width / 2 + 2.6) || coastDistance(field, x, z) < -1; },
  };
  return {
    group,
    ready: pieces.ready,
    neon,
    views: [town.batch],
    stands: solids,
    paved: (x, z) => pavedAt(paving, field, x, z) || onWalk(shore, x, z),
    update(time, night, x, z) {
      pieces.update(time, night, x, z);
      beams.visible = night > 0.02;
      sparks.mesh.visible = sparks.update(time, night);
      for (const b of shown) {
        const near = Math.hypot(b.x - x, b.z - z) - b.r < reach;
        b.near.visible = near;
        town.show(b.block, !near);
      }
    },
    dispose() {
      group.removeFromParent();
      for (const key of keys) collision?.remove(key);
      for (const m of meshes) m.geometry.dispose();
      town.batch.dispose();
      boards?.dispose();
      pieces.dispose();
      walls?.dispose();
      beams.geometry.dispose();
      (beams.material as THREE.Material).dispose();
      sparks.dispose();
      for (const m of [material, plain, afloat, lit]) m.dispose();
    },
  };
}
