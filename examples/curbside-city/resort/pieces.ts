/**
 * The modelled kit (`resort.glb`) put where `layout.ts` says: what stands still joined into a mesh a scene, the boats
 * into one that rides the water, and what turns: the wheel with its cars, the carousel, the chair swing, two launches
 * on their round of the canals and the liner that goes by out at sea.
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CURBSIDE_GAME_VERSION, curbsideAssetUrl } from '../curbsideRelease';
import type { ParkScene } from '../parkLayout';
import { allAtOnce, inSteps, type Rest, type Steps } from '../../../src/core/steps';
import type { CityMapFile } from '../../../src/kits/urban/index';
import { islandEnv } from '../island/ubTsl';
import { frontPeople, type FrontPeople } from './people';
import { CANAL_ROUND, CAROUSEL, SWING, WHEEL, type Mooring } from './layout';

interface Put { model: string; x: number; z: number; rot: number; y?: number }
interface Looks { plain: THREE.Material; afloat: THREE.Material; lit: THREE.Material }
export interface Pieces { ready: Promise<void>; update(time: number, night: number, x: number, z: number): void; dispose(): void }

const LENGTH: Readonly<Record<string, number>> = { Yacht: 27, Cruiser: 14, Sloop: 10.5, Launch: 7.4, CruiseShip: 180 };

/** Models put down where they stand, in one mesh; `afloat`: each corner knows its boat. */
const join = (put: readonly Put[], models: ReadonlyMap<string, THREE.Mesh>, afloat = false): THREE.BufferGeometry => allAtOnce(joinSteps(put, models, afloat));

/** A few thousand corners at a time. */
const CORNERS_AT_ONCE = 1500;
export function* joinSteps(put: readonly Put[], models: ReadonlyMap<string, THREE.Mesh>, afloat = false): Steps<THREE.BufferGeometry> {
  let corners = 0, turns = 0;
  for (const p of put) { const g = models.get(p.model)!.geometry; corners += g.attributes.position.count; turns += g.index!.count; }
  const place = new Float32Array(corners * 3), facing = new Int8Array(corners * 4), paint = new Uint8Array(corners * 4), berth = afloat ? new Float32Array(corners * 4) : null, index = corners > 65535 ? new Uint32Array(turns) : new Uint16Array(turns);
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  let c = 0, i = 0;
  for (const [own, p] of put.entries()) {
    const mesh = models.get(p.model)!, g = mesh.geometry, { position, normal, color } = g.attributes, cs = Math.cos(p.rot), sn = Math.sin(p.rot);
    for (let k = 0; k < g.index!.count; k++) index[i++] = c + g.index!.getX(k);
    for (let k = 0; k < position.count; k++, c++) {
      v.fromBufferAttribute(position, k).applyMatrix4(mesh.matrixWorld);
      n.fromBufferAttribute(normal, k);
      place.set([p.x + v.x * cs + v.z * sn, v.y + (p.y ?? 0), p.z - v.x * sn + v.z * cs], c * 3);
      facing.set([(n.x * cs + n.z * sn) * 127, n.y * 127, (-n.x * sn + n.z * cs) * 127, 0], c * 4);
      for (let j = 0; j < 4; j++) paint[c * 4 + j] = Math.round(color.getComponent(k, j) * 255);
      berth?.set([p.x, p.z, LENGTH[p.model] ?? 9, (own * 0.381) % 1], c * 4);
      if (c % CORNERS_AT_ONCE === CORNERS_AT_ONCE - 1) yield 'palmera: its models';
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(place, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(facing, 4, true));
  out.setAttribute('color', new THREE.BufferAttribute(paint, 4, true));
  if (berth) out.setAttribute('aBerth', new THREE.BufferAttribute(berth, 4));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}

/** Along a closed line at a steady speed: where, and the way it heads. */
function round(line: readonly (readonly [number, number])[], s: number, out: { x: number; z: number; rot: number }): void {
  const n = line.length, long = line.map((a, i) => { const b = line[(i + 1) % n]; return Math.hypot(b[0] - a[0], b[1] - a[1]); });
  let left = s % long.reduce((a, b) => a + b, 0);
  for (let i = 0; i < n; i++) {
    if (left > long[i]) { left -= long[i]; continue; }
    const a = line[i], b = line[(i + 1) % n], t = left / long[i];
    out.x = a[0] + (b[0] - a[0]) * t;
    out.z = a[1] + (b[1] - a[1]) * t;
    out.rot = Math.atan2(b[0] - a[0], b[1] - a[1]);
    return;
  }
}

export function placePieces(group: THREE.Group, scenes: readonly ParkScene[], boats: readonly Mooring[], { plain, afloat, lit }: Looks, map: Pick<CityMapFile, 'props'>, phone: boolean, rest?: Rest): Pieces {
  const made: THREE.Object3D[] = [], shown: { mesh: THREE.Object3D; x: number; z: number; reach: number }[] = [];
  const add = <T extends THREE.Mesh>(mesh: T, name: string, casts = true): T => { mesh.name = `palmera-${name}`; mesh.castShadow = casts; mesh.receiveShadow = true; made.push(mesh); group.add(mesh); return mesh; };
  let wheel: THREE.Mesh | null = null, cars: THREE.InstancedMesh | null = null, horses: THREE.Mesh | null = null, chairs: THREE.Mesh | null = null, liner: THREE.Mesh | null = null, gone = false;
  const launches: THREE.Mesh[] = [];
  let people: FrontPeople | null = null;
  const m = new THREE.Matrix4(), tilt = new THREE.Euler(), at = { x: 0, z: 0, rot: 0 };
  let last = 0;
  /** The round trip of the liner: up the coast, away over the edge, back again, s. */
  const PASS = 640;
  /** Once it is here: a piece at a time (`rest`), and no further when the place was let go of meanwhile. */
  function* takeIn(scene: THREE.Object3D): Steps<void> {
    const models = new Map<string, THREE.Mesh>();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => { if (o instanceof THREE.Mesh) { models.set(o.name, o); for (const x of [o.material].flat() as THREE.Material[]) x.dispose(); } });
    try {
      for (const x of models.values()) { x.geometry.computeVertexNormals(); yield 'palmera: its models'; if (gone) return; }
      for (const s of scenes) {
        const joined = yield* joinSteps(s.pieces, models);
        if (gone) return joined.dispose();
        const mesh = add(new THREE.Mesh(joined, plain), s.id), { center, radius } = mesh.geometry.boundingSphere!;
        shown.push({ mesh, x: center.x, z: center.z, reach: s.reach * (phone ? 0.7 : 1) + radius });
      }
      // Moorings by the hundred and fifty metres, so a phone draws the ones about it.
      const berths = new Map<string, Mooring[]>();
      for (const b of boats) { const k = `${b.x > 200 ? 'm' : 'c'}${Math.floor(b.z / 150)}`; berths.set(k, [...(berths.get(k) ?? []), b]); }
      for (const [k, put] of berths) {
        const joined = yield* joinSteps(put, models, true);
        if (gone) return joined.dispose();
        const mesh = add(new THREE.Mesh(joined, afloat), `boats-${k}`), { center, radius } = mesh.geometry.boundingSphere!;
        shown.push({ mesh, x: center.x, z: center.z, reach: (phone ? 190 : 620) + radius });
      }
      // The big wheel turns about its axle; the cars hang.
      const spin = (model: string, x: number, z: number, y: number, rot: number, look: THREE.Material, name: string, casts = true) => {
        const mesh = add(new THREE.Mesh(join([{ model, x: 0, z: 0, rot: 0 }], models), look), name, casts);
        mesh.position.set(x, y, z);
        mesh.rotation.set(0, rot, 0);
        return mesh;
      };
      wheel = spin('FerrisWheel', WHEEL.x, WHEEL.z, WHEEL.hub, WHEEL.rot, lit, 'wheel');
      cars = add(new THREE.InstancedMesh(join([{ model: 'FerrisCar', x: 0, z: 0, rot: 0 }], models), plain, WHEEL.cars), 'wheel-cars') as THREE.InstancedMesh;
      // Wherever they are on it, and however high it stands over the sea.
      cars.boundingSphere = new THREE.Sphere(new THREE.Vector3(WHEEL.x, WHEEL.hub, WHEEL.z), WHEEL.radius + 12);
      horses = spin('CarouselTurn', CAROUSEL.x, CAROUSEL.z, 0, 0, plain, 'horses');
      chairs = spin('SwingTurn', SWING.x, SWING.z, 0, 0, plain, 'chairs');
      const sail = (model: string, name: string) => { const mesh = add(new THREE.Mesh(join([{ model, x: 0, z: 0, rot: 0 }], models, true), afloat), name, false); mesh.rotation.order = 'YXZ'; return mesh; };
      for (let k = 0; k < 2; k++) launches.push(sail('Launch', `launch-${k}`));
      liner = sail('CruiseShip', 'liner');
      for (const [mesh, reach] of [[wheel, 1400], [cars, phone ? 340 : 900], [horses, 240], [chairs, 320]] as const) shown.push({ mesh, x: WHEEL.x, z: WHEEL.z, reach });
      yield 'palmera: its models';
      if (gone) return;
      people = frontPeople(group, new Map((['Figure', 'Sunbather', 'Dog', 'Surfboard'] as const).map((k) => [k, join([{ model: k, x: 0, z: 0, rot: 0 }], models)])), map, phone ? { reach: 105, share: 0.5 } : { reach: 240, share: 1 });
    } finally {
      for (const x of models.values()) x.geometry.dispose();
    }
  }
  const ready = new GLTFLoader().loadAsync(curbsideAssetUrl('curbside/resort.glb') + '?v=' + CURBSIDE_GAME_VERSION).then(({ scene }) => inSteps(takeIn(scene), rest)).catch((error) => console.warn('Palmera kit unavailable', error));
  return {
    ready,
    update(time, night, x, z) {
      people?.update(time, night, x, z, islandEnv.wetness.value);
      for (const s of shown) s.mesh.visible = Math.hypot(s.x - x, s.z - z) < s.reach;
      if (!wheel || !cars || !horses || !chairs || !liner) return;
      const turn = time * 0.055;
      wheel.rotation.z = turn;
      if (cars.visible) {
        const c = Math.cos(WHEEL.rot), s = Math.sin(WHEEL.rot);
        for (let i = 0; i < WHEEL.cars; i++) {
          const a = turn + (i / WHEEL.cars) * Math.PI * 2, off = Math.cos(a) * WHEEL.radius, sway = Math.sin(time * 0.9 + i * 1.7) * 0.03;
          m.makeRotationFromEuler(tilt.set(0, WHEEL.rot, sway)).setPosition(WHEEL.x + off * c, WHEEL.hub + Math.sin(a) * WHEEL.radius, WHEEL.z - off * s);
          cars.setMatrixAt(i, m);
        }
        cars.instanceMatrix.needsUpdate = true;
      }
      horses.rotation.y = time * 0.42;
      chairs.rotation.y = -time * 0.62;
      launches.forEach((boat, k) => {
        round(CANAL_ROUND, time * 2.6 + k * 460, at);
        boat.position.set(at.x, 0, at.z);
        // Round the end of the canal in its own length.
        const d = Math.atan2(Math.sin(at.rot - boat.rotation.y), Math.cos(at.rot - boat.rotation.y));
        boat.rotation.y += d * (last ? 1 - Math.exp(-Math.max(0, time - last) * 0.9) : 1);
      });
      last = time;
      const t = (time % PASS) / PASS, north = t < 0.5, along = (north ? t : t - 0.5) * 2;
      liner.position.set(-1010, 0, north ? 1500 - 3000 * along : -1500 + 3000 * along);
      liner.rotation.y = north ? Math.PI : 0;
    },
    dispose() {
      gone = true;
      people?.dispose();
      for (const o of made) { o.removeFromParent(); if (o instanceof THREE.InstancedMesh) o.dispose(); (o as THREE.Mesh).geometry.dispose(); }
    },
  };
}
