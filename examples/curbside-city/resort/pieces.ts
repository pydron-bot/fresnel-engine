/**
 * The modelled kit (`resort.glb`) put where `layout.ts` says: what stands still joined into a mesh a scene, the boats
 * into one that rides the water, and what turns: the wheel with its cars, the carousel, the chair swing, two launches
 * on their round of the canals and the liner that goes by out at sea.
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CURBSIDE_GAME_VERSION, curbsideAssetUrl } from '../curbsideRelease';
import { inSteps, type Rest, type Steps } from '../../../src/index';
import { joinKit, kitModels, type KitExtra } from '../modelKit';
import type { ParkScene } from '../parkLayout';
import type { CityMapFile } from '../../../src/kits/urban/index';
import { islandEnv } from '../island/ubTsl';
import { frontPeople, type FrontPeople } from './people';
import { CANAL_ROUND, CAROUSEL, SWING, WHEEL, type Mooring } from './layout';

interface Looks { plain: THREE.Material; afloat: THREE.Material; lit: THREE.Material }
export interface Pieces { ready: Promise<void>; update(time: number, night: number, x: number, z: number): void; dispose(): void }

const LENGTH: Readonly<Record<string, number>> = { Yacht: 27, Cruiser: 14, Sloop: 10.5, Launch: 7.4, CruiseShip: 180 };

/** What a corner of a boat knows: where the boat lies, how long it is, and its own beat on the water. */
const BERTH: KitExtra = { name: 'aBerth', size: 4, write(out, at, p, own) { out[at] = p.x; out[at + 1] = p.z; out[at + 2] = LENGTH[p.model] ?? 9; out[at + 3] = (own * 0.381) % 1; } };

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
  /** All of it, once the file is there. (Each `yield` may be a frame or more: they may have turned back in the meantime.) */
  function* build(scene: THREE.Object3D): Steps<void> {
    const models = yield* kitModels(scene);
    const one = (model: string, extra?: KitExtra) => joinKit([{ model, x: 0, z: 0, rot: 0 }], models, extra);
    for (const s of scenes) {
      const geometry = yield* joinKit(s.pieces, models), { center, radius } = geometry.boundingSphere!;
      if (gone) return;
      shown.push({ mesh: add(new THREE.Mesh(geometry, plain), s.id), x: center.x, z: center.z, reach: s.reach * (phone ? 0.7 : 1) + radius });
    }
    // Moorings by the hundred and fifty metres, so a phone draws the ones about it.
    const berths = new Map<string, Mooring[]>();
    for (const b of boats) { const k = `${b.x > 200 ? 'm' : 'c'}${Math.floor(b.z / 150)}`; berths.set(k, [...(berths.get(k) ?? []), b]); }
    for (const [k, put] of berths) {
      const geometry = yield* joinKit(put, models, BERTH), { center, radius } = geometry.boundingSphere!;
      if (gone) return;
      shown.push({ mesh: add(new THREE.Mesh(geometry, afloat), `boats-${k}`), x: center.x, z: center.z, reach: (phone ? 190 : 620) + radius });
    }
    const [bigWheel, wheelCar, carousel, swing, launch, cruise] = [yield* one('FerrisWheel'), yield* one('FerrisCar'), yield* one('CarouselTurn'), yield* one('SwingTurn'), yield* one('Launch', BERTH), yield* one('CruiseShip', BERTH)];
    const extras = new Map<'Figure' | 'Sunbather' | 'Dog' | 'Surfboard', THREE.BufferGeometry>();
    for (const k of ['Figure', 'Sunbather', 'Dog', 'Surfboard'] as const) extras.set(k, yield* one(k));
    if (gone) return;
    // The big wheel turns about its axle; the cars hang.
    const spin = (geometry: THREE.BufferGeometry, x: number, z: number, y: number, rot: number, look: THREE.Material, name: string) => {
      const mesh = add(new THREE.Mesh(geometry, look), name);
      mesh.position.set(x, y, z);
      mesh.rotation.set(0, rot, 0);
      return mesh;
    };
    wheel = spin(bigWheel, WHEEL.x, WHEEL.z, WHEEL.hub, WHEEL.rot, lit, 'wheel');
    cars = add(new THREE.InstancedMesh(wheelCar, plain, WHEEL.cars), 'wheel-cars');
    // Wherever they are on it, and however high it stands over the sea.
    cars.boundingSphere = new THREE.Sphere(new THREE.Vector3(WHEEL.x, WHEEL.hub, WHEEL.z), WHEEL.radius + 12);
    horses = spin(carousel, CAROUSEL.x, CAROUSEL.z, 0, 0, plain, 'horses');
    chairs = spin(swing, SWING.x, SWING.z, 0, 0, plain, 'chairs');
    const sail = (geometry: THREE.BufferGeometry, name: string) => { const mesh = add(new THREE.Mesh(geometry, afloat), name, false); mesh.rotation.order = 'YXZ'; return mesh; };
    launches.push(sail(launch, 'launch-0'), sail(launch.clone(), 'launch-1'));
    liner = sail(cruise, 'liner');
    for (const [mesh, reach] of [[wheel, 1400], [cars, phone ? 340 : 900], [horses, 240], [chairs, 320]] as const) shown.push({ mesh, x: WHEEL.x, z: WHEEL.z, reach });
    people = frontPeople(group, extras, map, phone ? { reach: 105, share: 0.5 } : { reach: 240, share: 1 });
  }
  const ready = new GLTFLoader().loadAsync(curbsideAssetUrl('curbside/resort.glb') + '?v=' + CURBSIDE_GAME_VERSION).then(({ scene }) => inSteps(build(scene), rest)).catch((error) => console.warn('Palmera kit unavailable', error));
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
