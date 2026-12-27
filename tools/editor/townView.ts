import * as T from 'three/webgpu';
import { uniform } from 'three/tsl';
import { townWater } from '../../src/experimental/town';
import { allAtOnce } from '../../src/core/steps';
import { RoadGraph } from '../../src/ai/roadGraph';
import { TownTraffic, townNavigation } from '../../src/experimental/townTraffic';
import { districtSteps, type Lot } from '../../src/experimental/buildings/district';
import { buildStreetHouse } from '../../src/experimental/buildings/street';
import { villageSteps, type CottageSite } from '../../src/experimental/buildings/village';
import { buildCottage } from '../../src/experimental/buildings/cottage';
import { sample } from '../../src/experimental/buildings/layout';
import type { RoadStation } from '../../src/experimental/worldRoads';
import { dockBuilding } from './dockBuildings';
import { TownPlay, type Parked } from './townPlay';
import { garden } from './townGarden';
import { Batch, trialCar, type SignalLamp } from './roadMesh';
import { forget } from './worldView';
import type { RoadProject } from './roadProject';

function standing(x: number, y: number, z: number, turn = 0): RoadStation {
  return { x, y, z, dx: Math.sin(turn), dz: Math.cos(turn), s: 0, section: 'cut' };
}
function scenery(project: RoadProject) {
  const fades: ((night: number) => void)[] = [];

  const b = new Batch(),
    lights = new Batch(),
    ground = new Batch();
  const parked: Parked[] = [];
  const lamps: T.Vector3[] = [];
  for (const h of project.plan.houses) {
    const p = standing(h.x, h.y, h.z, h.turn);
    const spot = garden(b, p, h, project);
    if (spot) parked.push(spot);
    b.box(p, 0, -2.7, h.width + 0.04, h.depth + 0.04, 2.7, 0x827669);
    b.box(p, 0, -0.14, h.width + 0.3, h.depth + 0.3, 0.14, 0xb9a88d);
  }
  const water = townWater(project.town);
  const harbour = project.town.water !== null;
  if (water !== null && !harbour) ground.box(standing(0, water, 0), 0, -0.3, 120, 120, 0.3, 0x287e96);
  if (water !== null && harbour) {
    ground.box(standing(0, water, 0), 0, -0.3, 800, 800, 0.3, 0x287e96);
    for (let i = 0; i < 340; i++) {
      const p = standing(sample(i, 1) * 220 - 110, water + 0.03, 35 + sample(i, 2) * 86);
      ground.box(p, 0, 0, 0.6 + sample(i, 4) * 4, 0.12, 0.01, 0x66b6bc);
    }
    for (let i = 0; i < 20; i++) {
      const x = i * 14 - 133,
        z = 115 + sample(i, 2) * 46;
      b.solid(
        new T.ConeGeometry(19 + sample(i, 4) * 24, 16 + sample(i, 1) * 30, 7).translate(x, water - 1, z),
        0x567e83,
      );
    }
    // Float, timber fingers, mooring posts and rail below the bridge deck.
    const dock = standing(44, water, 43);
    b.box(dock, 0, 0.18, 3.4, 21, 0.42, 0x986f46);
    for (let j = -10; j <= 10; j++) b.box(dock, 0, 0.6, 3.4, 0.035, 0.025, 0x563a27, j);
    for (const side of [-1, 1])
      for (const k of [-6, 2, 10]) {
        b.box(dock, side * 5, 0.17, 7, 0.9, 0.42, 0xad855b, k);
        b.box(dock, side * 1.65, -2, 0.3, 0.3, 3.4, 0x63432c, k);
        b.box(dock, side * 1.65, 1.4, 0.32, 0.32, 0.18, 0xe9e1cc, k);
      }
    for (let i = 0; i < 8; i++) {
      const p =
        i < 4
          ? standing(44 + (i % 2 ? 5.3 : -5.3), water, 41 + Math.floor(i / 2) * 8, Math.PI / 2)
          : standing(-53 + (i - 4) * 16, water, 45 + sample(i, 4) * 12, i * 0.5);
      b.box(p, 0, -0.2, 2.1, 5, 1, 0xfbf0d9);
      b.box(p, 0, 0.8, 1.4, 2, 0.76, 0x417184);
      b.box(p, 0, 0.81, 0.08, 0.08, 6, 0xd3bc98);
      const a = new T.Vector3(p.x, water + 6.7, p.z);
      b.quad(
        a,
        new T.Vector3(p.x, water + 1.7, p.z),
        new T.Vector3(p.x - 2, water + 1.7, p.z + 0.5),
        a,
        i % 2 ? 0xf49a64 : 0xffedc9,
      );
    }
  }
  for (const { kind, x, y, z, seed, turn } of project.plan.props) {
    const p = standing(x, y, z, turn);
    if (kind === 'tree') {
      const h = 4 + sample(seed, 2) * 4;
      b.solid(new T.CylinderGeometry(0.09, 0.23, h * 0.69, 7).translate(x, y + h * 0.28, z), 0x654332);
      const greens = [0x236058, 0x41794a, 0x719045, 0x416f59];
      for (let k = 0; k < 3; k++) {
        const q = sample(seed, k + 3) * 6.28,
          r = h * (0.24 + 0.07 * sample(seed, k + 7));
        b.solid(
          new T.DodecahedronGeometry(r)
            .scale(1, 1.18, 1)
            .translate(x + 0.64 * Math.cos(q), y + h * (0.64 + 0.12 * k), z + 0.64 * Math.sin(q)),
          greens[((seed + k) % 4) | 0],
        );
      }
    } else if (kind === 'lamp') {
      b.box(p, 0, -0.3, 0.13, 0.13, 5.4, 0x34434c);
      b.box(p, 0, 4.97, 0.15, 1.4, 0.14, 0x34434c, 0.68);
      b.box(p, 0, 4.86, 0.55, 0.89, 0.21, 0x314756, 1.3);
      lights.box(p, 0, 4.75, 0.49, 0.78, 0.13, 0xced0bf, 1.3);
      lamps.push(new T.Vector3(x + 1.3 * p.dx, y + 4.75, z + 1.3 * p.dz));
    } else {
      b.box(p, 0, -0.26, 0.12, 0.12, 2.7, 0x535755);
      b.box(p, 0, 1.74, 1.2, 0.14, 0.7, 0xf9e3aa);
      b.box(p, 0, 1.8, 1.08, 0.16, 0.58, 0x19757c);
      b.box(p, 0, 2.04, 0.75, 0.18, 0.09, 0xffffff);
    }
  }
  const root = new T.Group();
  if (water !== null && harbour) {
    // Rim islands break up the far edge of the water behind the town.
    for (let i = 0; i < 23; i++) {
      const x = 180 - i * 16;
      b.solid(
        new T.ConeGeometry(30 + sample(i, 8) * 25, 19 + sample(i, 6) * 26, 8).translate(
          x,
          water,
          -125 - sample(i, 9) * 50,
        ),
        i % 2 ? 0x577f7b : 0x426e72,
      );
    }
    const dome = new T.SphereGeometry(315, 48, 36);
    const position = dome.getAttribute('position'),
      colors: number[] = [];
    const zenith = new T.Color(0x368cdc);
    const rim = new T.Color(0xffefd2);
    for (let i = 0; i < position.count; i++) {
      const altitude = Math.max(0, position.getY(i) / 315);
      const c = rim.clone().lerp(zenith, 1 - Math.exp(-5 * altitude));
      colors.push(c.r, c.g, c.b);
    }
    dome.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    const sky = new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false });
    const duskRim = new T.Color(0xff9873),
      duskSky = new T.Color(0x29214f);
    const c = new T.Color(),
      atDusk = colors.slice();
    for (let i = 0; i < position.count; i++)
      c.copy(duskRim)
        .lerp(duskSky, 1 - Math.exp(-5 * Math.max(0, position.getY(i) / 315)))
        .toArray(atDusk, i * 3);
    fades.push((n) => {
      const rgb = dome.getAttribute('color');
      for (let i = 0; i < colors.length; i++) rgb.array[i] = colors[i] + n * (atDusk[i] - colors[i]);
      rgb.needsUpdate = true;
    });
    root.add(new T.Mesh(dome, sky));
  }
  for (const batch of [b, lights, ground])
    if (batch.positions.length) {
      const mesh = batch.mesh();
      root.add(mesh);
      if (batch === lights) {
        mesh.material.emissive.set(0xffbd54);
        fades.push((n) => {
          mesh.material.emissiveIntensity = 2 * n;
        });
      }
    }
  if (lamps.length) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d')!,
      g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#fff4ba');
    g.addColorStop(0.22, '#ffa63677');
    g.addColorStop(1, '#ff990000');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    const map = new T.CanvasTexture(canvas),
      material = new T.SpriteMaterial({ map, transparent: true, blending: T.AdditiveBlending, depthWrite: false });
    material.addEventListener('dispose', () => map.dispose());
    fades.push((n) => {
      material.opacity = n;
    });
    for (const p of lamps) {
      const s = new T.Sprite(material);
      s.position.copy(p);
      s.scale.setScalar(3.6);
      root.add(s);
    }
  }
  return { root, fades, parked };
}

const colours = [0xe96435, 0x319598, 0xf2b43e, 0xedeee0, 0x467cb4, 0xa73f46];
function pedestrians(count: number) {
  const mat = new T.MeshStandardMaterial({ roughness: 0.95 });
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), mat, Math.max(1, count * 7));
  mesh.count = count * 7;
  mesh.frustumCulled = false;
  const transform = new T.Object3D(),
    local = new T.Object3D(),
    matrix = new T.Matrix4(),
    col = new T.Color();
  function place(i: number, p: RoadStation, phase: number) {
    transform.position.set(p.x, p.y, p.z);
    transform.rotation.y = Math.atan2(p.dx, p.dz);
    transform.updateMatrix();
    let slot = i * 7;
    function part(x: number, y: number, z: number, w: number, h: number, d: number, a: number, tint: number) {
      local.position.set(x, y, z);
      local.rotation.x = a;
      local.scale.set(w, h, d);
      local.updateMatrix();
      mesh.setMatrixAt(slot, matrix.multiplyMatrices(transform.matrix, local.matrix));
      mesh.setColorAt(slot++, col.setHex(tint));
    }
    const skin = [0xe4ae86, 0x8e5a3b, 0xc88051][i % 3];
    const shirt = colours[i % colours.length];
    part(0, 1.1, 0, 0.41, 0.59, 0.26, 0, shirt);
    part(0, 1.56, 0, 0.26, 0.31, 0.27, 0, skin);
    part(0, 1.71, -0.02, 0.28, 0.13, 0.28, 0, 0x402e2a);
    for (const side of [-1, 1]) {
      const a = Math.sin(phase) * side * 0.38;
      part(side * 0.112, 0.82 - 0.4 * Math.cos(a), -0.4 * Math.sin(a), 0.17, 0.82, 0.2, a, 0x223247);
      part(side * 0.262, 1.04, 0.29 * Math.sin(a), 0.11, 0.57, 0.14, -a, shirt);
    }
  }
  return { mesh, place };
}
export function townView(
  project: RoadProject,
  scene: T.Scene,
  kit: ReturnType<Batch['mesh']>,
  lamps: SignalLamp[],
) {
  const lots: Lot[] = [],
    cottages: CottageSite[] = [];
  for (const h of project.plan.houses) {
    const { kind, x, y, z, turn, seed, width, depth, palette } = h;
    if (kind === 'cottage') cottages.push({ x, y, z, turn, house: buildCottage({ seed, width, depth }) });
    else
      lots.push({
        x,
        y,
        z,
        turn,
        building:
          kind === 'factory' || kind === 'warehouse'
            ? dockBuilding(h)
            : buildStreetHouse({
                kind,
                seed,
                width,
                depth,
                palette,
                ...(kind === 'brick' ? { floors: 3 + (seed % 4) } : {}),
                sign: ['QUAY', 'ORCHARD', 'PORT', 'MARKET', 'SALT', 'FERRY'][seed % 6],
              }),
      });
  }
  const night = uniform(0);
  let last = -1;
  const district = lots.length ? allAtOnce(districtSteps(lots, 13, { atlasSide: 2048, night })) : null;
  const village = cottages.length ? allAtOnce(villageSteps(cottages, false)) : null;
  if (district) scene.add(district.mesh);
  if (village) scene.add(village.group);
  const { root, fades, parked } = scenery(project);
  scene.add(root);
  const traffic = new TownTraffic(project.layout, project.town.cars, project.town.people, RoadGraph);
  const cars = traffic.cars.map((_, i) => trialCar(colours[(i + Math.floor(i / 3)) % colours.length]));
  const session = new TownPlay(project, traffic, parked);
  cars.push(...parked.map((p) => trialCar(p.paint)));
  const shade = new T.InstancedMesh(
    new T.CircleGeometry(1, 18).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0x172031, transparent: true, opacity: 0.53, depthWrite: false }),
    Math.max(cars.length, 1),
  );
  shade.count = cars.length;
  shade.frustumCulled = false;
  const shadow = new T.Object3D();
  shadow.scale.set(1.2, 1, 2.24);
  root.add(shade);
  const walkers = pedestrians(traffic.people.length + 1);
  // Allocate and colour the player's slot before the first upload, even in
  // towns with no pedestrians. Only its transforms change during play.
  walkers.place(traffic.people.length, standing(0, 0, 0), 0);
  root.add(walkers.mesh, ...cars);
  const signals = kit.geometry.getAttribute('color'),
    colour = new T.Color();
  let nav: ReturnType<typeof townNavigation> | undefined;
  return {
    traffic,
    session,
    navigate() {
      return (nav ??= townNavigation(project.layout));
    },
    update(camera: T.Camera, n: number) {
      if (n !== last) {
        night.value = last = n;
        for (const fade of fades) fade(n);
      }
      district?.update(camera);
      village?.update(camera);
      cars.forEach((car, i) => {
        const p = session.car(i);
        car.position.set(p.x, p.y, p.z);
        car.rotation.y = Math.atan2(p.dx, p.dz);
        shadow.position.set(p.x, p.y + 0.015, p.z);
        shadow.rotation.y = car.rotation.y;
        shadow.updateMatrix();
        shade.setMatrixAt(i, shadow.matrix);
        shade.instanceMatrix.needsUpdate = true;
      });
      traffic.people.forEach((m, i) => walkers.place(i, traffic.pose(m, true), m.s * 3.6));
      const show = session.active && !session.driving;
      walkers.mesh.count = 7 * (traffic.people.length + Number(show));
      if (show) {
        const yaw = session.heading;
        const p = session.player;
        walkers.place(traffic.people.length, standing(p.x, p.y, p.z, yaw), session.stride);
      }
      walkers.mesh.instanceMatrix.needsUpdate = true;
      for (const l of lamps) {
        const state = traffic.routes.signal(l.junction, l.road, traffic.time);
        const lit = ['red', 'yellow', 'green'][l.index] === state;
        colour.setHex(lit ? [0xff352c, 0xffc141, 0x31ff86][l.index] : 0x253644);
        for (let i = l.start; i < l.end; i++) signals.setXYZ(i, colour.r, colour.g, colour.b);
      }
      signals.needsUpdate = true;
    },
    dispose() {
      session.dispose();
      district?.dispose();
      village?.dispose();
      root.removeFromParent();
      const mats = new Set<T.Material>();
      root.traverse((o) => {
        if (o instanceof T.Mesh) {
          forget(o);
          o.geometry.dispose();
          if (o instanceof T.InstancedMesh) o.dispose();
        }
        if (o instanceof T.Mesh || o instanceof T.Sprite) mats.add(o.material);
      });
      for (const m of mats) m.dispose();
    },
  };
}
