import { measuring, meter } from '../features/compare/measure';
import { landmark } from '../../src/experimental/buildings/landmarks';
import { doorway } from './doorway';
import { openRooms, walk } from './walk';
import { furnish } from './furnish';
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inSteps } from '../../src/core/steps';
import { districtSteps } from '../../src/experimental/buildings/district';
import { buildStreetHouse } from '../../src/experimental/buildings/street';
import { townBlocks } from '../../src/experimental/townBlocks';
import { air } from '../features/buildings/air';
import { loadI44Route, type RouteUrls } from '../night-drive/route/routeData';
import manifest from '../night-drive/route/data/route.json';
import binUrl from '../night-drive/route/data/route.bin.gz?url';
import rawExits from '../night-drive/route/data/exits.json';
import { exitLand } from './land';
import { survey } from './survey';
import { datum, landscape } from './landscape';
import { trees } from './trees';

const loading = document.querySelector<HTMLElement>('#loading')!;
async function open() {
  const query = new URLSearchParams(location.search);
  const seed = Number(query.get('seed') ?? 17) >>> 0;
  const phone = matchMedia('(pointer:coarse)').matches || innerWidth < 700;
  const renderer = new T.WebGPURenderer({
    forceWebGL: query.has('webgl') || query.get('backend') === 'webgl',
    antialias: true,
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.35 : 1.8));
  const [{ service }] = await Promise.all([
    loadI44Route({ binUrl, manifest, rawExits } as RouteUrls),
    renderer.init(),
  ]);
  document.body.prepend(renderer.domElement);
  const site = survey(exitLand(service)),
    plan = townBlocks(site, seed);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(48, 1, 0.2, 3000);
  const orbit = new OrbitControls(camera, renderer.domElement);
  const sky = air(phone);
  scene.add(sky.dome, sky.sun, sky.sun.target, new T.HemisphereLight(0xfff9e3, 0x95a3a6, 1.65));
  scene.fog = sky.fog;
  const { ground, elevation } = landscape(service, plan, phone, sky.shade);
  scene.add(
    ground,
    trees(plan, (x, z) => site.height(x, z) - datum),
  );
  loading.textContent = 'Building ' + plan.lots.length + ' lots…';
  const doors = plan.lots.filter((l) => l.recipe.kind === 'diner' || l.recipe.kind === 'motel').map(doorway);
  const rooms = openRooms(scene, doors, phone);
  const lots = plan.lots.map((lot) => {
    const { x, y, z, turn, recipe } = lot;
    const door = doors.find((d) => d.lot === lot);
    return {
      x,
      y: y - datum + 0.02,
      z: -z,
      turn,
      building: door ? landmark(recipe, door.front) : buildStreetHouse(recipe),
    };
  });
  let start = performance.now();
  const block = await inSteps(
    districtSteps(lots, 13, { atlasSide: phone ? 2048 : 4096, shade: sky.shade }),
    () => {
      if (performance.now() - start > 18)
        return new Promise<void>((done) =>
          requestAnimationFrame(() => {
            start = performance.now();
            done();
          }),
        );
    },
  );
  block.mesh.castShadow = block.mesh.receiveShadow = true;
  scene.add(block.mesh, furnish(plan));
  document.querySelector('#summary')!.textContent =
    plan.lots.length + ' lots · ' + plan.streets.length + ' streets';
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-place]'));
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[aria-label]'));
  let place = '',
    queued = false;
  function draw() {
    queued = false;
    const high = camera.position.y > 55;
    for (const { door, group } of rooms)
      group.visible = !high && Math.hypot(door.lot.x - camera.position.x, door.lot.z + camera.position.z) < 145;
    sky.update(camera, 0);
    block.update(camera, high ? 2 : undefined);
    renderer.render(scene, camera);
    loading.hidden = true;
    document.body.dataset.view = place;
  }
  function request() {
    if (!queued) {
      queued = true;
      requestAnimationFrame(draw);
    }
  }
  const enter = walk(doors, camera, renderer.domElement, elevation, request);
  function view(name: string, resize = false) {
    place = buttons.some((b) => b.dataset.place === name) ? name : 'above';
    const high = place === 'above',
      narrow = innerWidth < innerHeight;
    const door = doors.find((d) => d.kind === place);
    orbit.enabled = !door;
    if (!door) enter(place);
    const [, a, , c] = plan.spine;
    const z = door
      ? door.lot.z
      : place === 'ramp'
        ? 45
        : place === 'main'
          ? a.a.z + (narrow ? 7 : 2)
          : c.a.z + (narrow ? 9 : 4);
    const y = plan.spine.find((s) => s.a.z <= z && z <= s.b.z)!;
    const at = y.a.y - datum + ((y.b.y - y.a.y) * (z - y.a.z)) / (y.b.z - y.a.z);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = high ? 48 : narrow ? 80 : 63;
    renderer.setSize(innerWidth, innerHeight);
    camera.updateProjectionMatrix();
    orbit.enablePan = high;
    orbit.minDistance = high ? 50 : 4;
    orbit.maxDistance = high ? 900 : 50;
    orbit.minPolarAngle = high ? 0.01 : 0.6;
    orbit.maxPolarAngle = high ? 1.35 : Math.PI / 2 + 0.06;
    if (door) {
      if (!resize) enter(place);
      else {
        camera.fov = narrow ? 82 : 68;
        camera.updateProjectionMatrix();
      }
    } else if (high) {
      if (camera.aspect < 1.28) {
        const span = Math.max(560, 315 / camera.aspect);
        camera.position.set(0, span * 0.91, span * 0.58 - 200);
        orbit.target.set(0, 3, -205);
      } else {
        const span = Math.max(455, 760 / camera.aspect);
        camera.position.set(span * 0.67, span * 0.72, span * 0.24 - 200);
        orbit.target.set(0, 3, -210);
      }
    } else {
      camera.position.set(-1.45, at + 1.85, -z);
      const focus =
        place === 'ramp' ? (narrow ? 12 : 2) : place === 'main' ? (narrow ? 28 : 3) : narrow ? -26 : -5;
      orbit.target.set(focus, at + 3, -z - 22);
    }
    if (!door) orbit.update();
    sky.set(13, high ? 0.00026 : 0.0029);
    sky.aim(0, high ? -240 : -z - 42, high ? 300 : 108, 42);
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.place === place));
    query.set('view', place);
    history.replaceState(null, '', '?' + query);
    for (const link of links) {
      const n = Number(new URL(link.href).searchParams.get('seed'));
      if (n === seed) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
      const q = new URLSearchParams(query);
      q.set('seed', String(n));
      link.href = '?' + q;
    }
    request();
  }
  orbit.addEventListener('change', request);
  for (const button of buttons) button.onclick = () => view(button.dataset.place!);
  window.addEventListener('resize', () => view(place, true));
  view(query.get('view') ?? 'above');
  if (measuring) meter({ renderer })!(draw);
}
open().catch((e) => {
  loading.textContent = 'Could not open town. ' + e.message;
  console.error(e);
});
