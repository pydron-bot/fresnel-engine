import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GamePipeline } from '../../src/webgpu/game/gamePipeline';
import {
  driveRoad,
  roadBarriers,
  roadStation,
  type RoadPoint,
  type RoadAlignment,
} from '../../src/experimental/worldRoads';
import { WorldView, forget } from './worldView';
import { ModelCatalog } from './models';
import { townPad } from './townPad';
import { townView } from './townView';
import { roadMesh, trialCar, type SignalLamp } from './roadMesh';
import { tunnelOpening, type RoadProject } from './roadProject';

export async function roadView(viewport: HTMLElement, project: RoadProject, notify: (s: string) => void) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(46, 1, 0.1, 500);
  scene.background = new T.Color(0xa3cce6);
  const sun = new T.DirectionalLight(0xffebc7, 2.15);
  sun.position.set(-35, 60, 20);
  const skyLight = new T.HemisphereLight(0xe1f2ff, 0x886958, 1.6);
  scene.add(sun, skyLight);
  const pipe = await GamePipeline.create(scene, camera, {
    tier: 'phone',
    settings: { fog: false, froxelFog: false, farFog: false, bloom: 'off' },
    container: null,
    autoResize: false,
    backend: new URLSearchParams(location.search).has('webgl') ? 'webgl' : 'auto',
    onFatal: (e) => notify(String(e)),
  });
  const canvas = pipe.renderer.domElement;
  viewport.prepend(canvas);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enabled = false;
  orbit.maxPolarAngle = 1.54;
  orbit.maxDistance = 215;
  const tiles = new WorldView(new ModelCatalog()),
    car = trialCar();
  const grid = new T.GridHelper(120, 3, 0xecd794, 0xfaf6ba);
  grid.position.y = 8;
  const gm = grid.material as T.LineBasicMaterial;
  gm.transparent = true;
  gm.opacity = 0.52;
  scene.add(tiles.root, car, grid);
  car.visible = false;
  let kit: ReturnType<typeof roadMesh> | undefined,
    dirty = true;
  const original = new WeakMap<T.BufferGeometry, T.BufferAttribute>();
  let town: ReturnType<typeof townView> | undefined,
    hour = 13,
    night = 0;
  const sunDay = new T.Color(0xffebc7),
    sunEvening = new T.Color(0xff9465),
    skyDay = new T.Color(0xa3cce6),
    skyEvening = new T.Color(0x756489);
  let controls: ReturnType<typeof townPad> | undefined;
  function resetPlayer() {
    controls?.dispose();
    controls = undefined;
    town?.session.stop();
  }
  function rebuild() {
    resetPlayer();
    const graded = project.plan.tiles;
    town?.dispose();
    warming = true;
    scene.fog = project.town.water !== null ? new T.Fog(skyDay, 122, 260) : null;
    for (const t of graded) tiles.show({ ...t, nodes: [] }, true);
    // Remove only the near-vertical transition faces across tunnel mouths. A
    // heightfield by itself would stretch a curtain from the roof to the road.
    for (const mesh of tiles.terrainMeshes()) {
      const g = mesh.geometry,
        p = g.getAttribute('position'),
        indices = original.get(g) ?? g.index!;
      if (!original.has(g)) original.set(g, indices);
      else if (g.index !== indices) g.dispose();
      const out: number[] = [];
      for (let i = 0; i < indices.count; i += 3) {
        const a = indices.getX(i),
          b = indices.getX(i + 1),
          c = indices.getX(i + 2);
        const y = [p.getY(a), p.getY(b), p.getY(c)];
        if (
          Math.max(...y) - Math.min(...y) >= 2.8 &&
          tunnelOpening(
            project.layout.roads,
            mesh.position.x + (p.getX(a) + p.getX(b) + p.getX(c)) / 3,
            mesh.position.z + (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3,
          )
        )
          continue;
        out.push(a, b, c);
      }
      g.setIndex(out.length === indices.count ? indices : out);
    }
    if (kit) {
      scene.remove(kit);
      forget(kit);
      kit.geometry.dispose();
      kit.material.dispose();
    }
    const lamps: SignalLamp[] = [];
    kit = roadMesh(project, lamps);
    town = townView(project, scene, kit, lamps);
    scene.add(kit);
    dirty = true;
  }
  let mode: 'edit' | 'orbit' | 'drive' | 'play' = 'edit';
  let eye: 'above' | 'street' | 'car' = 'above';
  const pipelineCount = () => {
    const d = pipe.perf.snapshot();
    return d.pipelines + d.computePipelines;
  };
  let baseline = 0,
    warming = true,
    sized = false,
    loading = false;
  function look() {
    const r = project.layout.roads[0];
    if (town?.session.active) {
      const game = town.session,
        p = game.player;
      const dx = Math.sin(game.heading),
        dz = Math.cos(game.heading);
      const range = game.driving ? 7.4 : 4.5;
      const hit = game.walk.collision.raycast(p.x, p.z, -dx, -dz, range);
      const back = hit ? Math.max(0.15, hit.dist - 0.35) : range;
      const lift = game.driving ? 3.65 : 2.55;
      camera.position.set(p.x - dx * back, p.y + lift, p.z - dz * back);
      camera.lookAt(p.x + dx * 2, p.y + 1.2, p.z + dz * 2);
    } else if (eye === 'above' || !r) {
      const zoom = Math.max(1, 1.05 / camera.aspect);
      camera.position.set(-38 * zoom, 42 * zoom, 9 + 61 * zoom);
      camera.lookAt(0, 1, 4);
    } else if (eye === 'car' && town?.traffic.cars.length) {
      const p = town.traffic.pose(town.traffic.cars[0], false);
      camera.position.set(p.x + p.dx * 1.13, p.y + 1.32, p.z + p.dz * 1.13);
      camera.lookAt(p.x + 12 * p.dx, p.y + 1.18, p.z + 12 * p.dz);
    } else {
      const p = roadStation(r, Math.min(22, r.line.at(-1)!.s * 0.28));
      const lateral = -r.style.width / 2 - 0.45;
      camera.position.set(p.x - p.dz * lateral, p.y + 1.72, p.z + p.dx * lateral);
      camera.lookAt(p.x + 14 * p.dx + p.dz * 3, p.y + 3.1, p.z + 14 * p.dz - p.dx * 3);
    }
    camera.updateMatrixWorld();
  }
  let active: RoadAlignment | undefined,
    barriers: ReturnType<typeof roadBarriers> = [];
  let pos = { s: 0, offset: 0 },
    steer = 0,
    hits = 0,
    ended = false;
  const pad = viewport.querySelector<HTMLElement>('#wheel')!;
  function map() {
    camera.position.set(0, 65 / (Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect)), 0.0001);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    dirty = true;
  }
  function change(next: typeof mode, road?: RoadAlignment) {
    if (controls) resetPlayer();
    mode = next;
    camera.near = next === 'edit' ? 5 : 0.1;
    camera.fov = next === 'edit' ? 72 : next === 'drive' ? 65 : 48;
    camera.updateProjectionMatrix();
    active = road;
    car.visible = mode === 'drive';
    pad.hidden = !car.visible;
    grid.visible = mode === 'edit';
    orbit.enabled = mode === 'orbit';
    dirty = true;
    pos = { s: 0, offset: 0 };
    steer = 0;
    hits = 0;
    ended = false;
    if (mode === 'play') {
      town?.navigate();
      camera.fov = eye === 'above' ? 48 : 72;
      camera.updateProjectionMatrix();
      look();
    }
    if (mode === 'edit') map();
    if (mode === 'orbit') {
      const p = road
        ? roadStation(
            road,
            project.layout.crossings.flatMap((c) => c.arms).find((a) => a.id === road.id)?.s ??
              road.line.at(-1)!.s / 2,
          )
        : { x: 0, y: 0, z: 0 };
      orbit.target.set(p.x, p.y, p.z);
      camera.position.set(p.x + 16, 16, p.z + 19);
      orbit.update();
    }
    if (car.visible && road) barriers = roadBarriers(road, project.layout.crossings);
  }
  function advance(dt: number) {
    if (!active || !car.visible) return;
    const r = active,
      limit = r.style.width / 2 + r.style.sidewalk + 1.4;
    const lateral = Math.max(-limit - pos.offset, Math.min(limit - pos.offset, steer * dt * 9));
    const q = driveRoad(r, barriers, pos, dt * 10, lateral);
    pos = { s: q.s, offset: q.offset };
    if (q.hit) hits++;
    const front = roadStation(r, q.s + 1.9),
      rear = roadStation(r, q.s - 1.9);
    car.position.set(q.x, q.y + 0.02, q.z);
    car.rotation.set(-Math.atan2(front.y - rear.y, front.s - rear.s), Math.atan2(q.dx, q.dz), 0, 'YXZ');
    const behind = roadStation(r, q.s - 8);
    const low = q.section === 'tunnel' || behind.section === 'tunnel' || front.section === 'tunnel';
    const back = low ? 5.5 : 9;
    const lift = low ? 2.45 : 5.3;
    camera.position.set(q.x - q.dx * back, q.y + lift - ((q.y - behind.y) * back) / 8, q.z - q.dz * back);
    camera.lookAt(q.x + q.dx * 2, q.y + 1.55, q.z + q.dz * 2);
    ended = q.s >= r.line.at(-1)!.s;
    notify(
      ended
        ? 'End of ' + r.id + ' · Tap Edit to return'
        : r.id +
            ' · ' +
            Math.round(q.s) +
            ' m · ' +
            (q.hit
              ? 'Barrier contact'
              : q.section === 'cut'
                ? 'Road'
                : q.section === 'bridge'
                  ? 'Bridge'
                  : 'Tunnel'),
    );
    dirty = true;
  }
  orbit.addEventListener('change', () => (dirty = true));
  const resize = new ResizeObserver(() => {
    const w = viewport.clientWidth,
      h = viewport.clientHeight;
    if (w < 1 || h < 1) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    pipe.resize(w, h);
    sized = true;
    if (mode === 'edit') map();
    dirty = true;
  });
  resize.observe(viewport);
  const ray = new T.Raycaster();
  function pick(x: number, y: number) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2((2 * (x - r.left)) / r.width - 1, 1 - (2 * (y - r.top)) / r.height), camera);
    const v = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0)), new T.Vector3())!;
    return { x: v.x, z: v.z };
  }
  function screen(p: RoadPoint) {
    const v = new T.Vector3(p.x, p.y, p.z).project(camera);
    return [((1 + v.x) * canvas.clientWidth) / 2, ((1 - v.y) * canvas.clientHeight) / 2];
  }
  for (const b of pad.querySelectorAll('button')) {
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      steer = Number(b.value);
    };
    b.onlostpointercapture = () => (steer = 0);
  }
  window.addEventListener('blur', () => (steer = 0));
  window.addEventListener('keydown', (e) => {
    if (car.visible && e.key.startsWith('Arrow'))
      steer = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  });
  window.addEventListener('keyup', (e) => {
    if (e.key.startsWith('Arrow')) steer = 0;
  });
  let last = performance.now();
  pipe.renderer.setAnimationLoop(() => {
    const now = performance.now(),
      dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const live = mode === 'play' || mode === 'drive' || mode === 'orbit';
    // The camera and the car must see the same fixed-step pose, even at 10 fps.
    if (!sized || loading) return;
    if (live && !warming) {
      controls?.update(dt);
      town?.session.advance(dt);
    }
    if (mode === 'play') look();
    const target = T.MathUtils.smoothstep(hour, 16, 20);
    if (Math.abs(night - target) > 0) {
      night += Math.sign(target - night) * Math.min(dt * 1.5, Math.abs(target - night));
      dirty = true;
    }
    if (live) dirty = true;
    if (!ended) advance(dt);
    if (dirty) {
      dirty = false;
      if (scene.fog instanceof T.Fog) {
        // Portrait views pull the camera back. Keep the town in front of the haze.
        const extra = Math.max(0, camera.position.length() - 100);
        scene.fog.near = 122 + extra;
        scene.fog.far = 260 + extra;
      }
      skyLight.intensity = 1.6 - 0.92 * night;
      sun.intensity = 2.15 - 1.5 * night;
      sun.color.copy(sunDay).lerp(sunEvening, night);
      const bg = scene.background as T.Color;
      bg.copy(skyDay).lerp(skyEvening, night);
      scene.fog?.color.copy(bg);
      sun.position.set(-35, 60 - night * 49, 20);
      town?.update(camera, night);
      if (warming) {
        // Warm even the meshes outside the current view before time starts. With
        // no parallel record, yield or fence the whole draw runs in this task.
        void pipe
          .prewarm({ parallel: false, frames: 1, awaitGpu: false, includeHidden: true, settleFrames: 0 })
          .catch((e) => notify(String(e)));
      }
      pipe.render(warming ? 0 : dt);
      if (warming) {
        // Standard materials schedule the DFG check in two tasks (watchDfgTable,
        // checkTexture). Let that draw submit before starting the simulation.
        warming = false;
        loading = true;
        setTimeout(
          () =>
            setTimeout(() => {
              baseline = pipelineCount();
              // Three may reuse a pass already rendered in the warm-up task.
              // Draw the ordinary view next frame, even for an idle map.
              dirty = true;
              loading = false;
            }, 0),
          0,
        );
      }
    }
  });
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) {
      controls?.dispose();
      resize.disconnect();
      orbit.dispose();
      pipe.renderer.setAnimationLoop(null);
      town?.dispose();
      pipe.dispose();
    }
  });
  return {
    canvas,
    change,
    rebuild,
    pick,
    screen,
    walk(stop?: () => void) {
      if (!town || !town.session.start()) return false;
      mode = 'play';
      orbit.enabled = false;
      car.visible = grid.visible = false;
      pad.hidden = true;
      camera.near = 0.1;
      camera.fov = 65;
      camera.updateProjectionMatrix();
      controls = townPad(viewport, town.session, stop);
      look();
      dirty = true;
      return true;
    },
    get session() {
      return town?.session;
    },
    play(view: typeof eye) {
      eye = view;
      change('play');
    },
    setHour(value: number) {
      hour = value;
      dirty = true;
    },
    get mode() {
      return mode;
    },
    get metrics() {
      return {
        ...pipe.stats,
        ready: sized && !warming && !loading,
        time: town?.traffic.time,
        cars: town?.traffic.cars.length,
        walkers: town?.traffic.people.length,
        dusk: hour >= 18,
        night,
        hour,
        pipelines: pipelineCount() - baseline,
        ...pos,
        hits,
        ended,
        backend: pipe.backendName,
        failed: pipe.failed,
      };
    },
  };
}
