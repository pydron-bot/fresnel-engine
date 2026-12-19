import * as T from 'three/webgpu';
import { GamePipeline, tierFromUrlOrDevice } from '../../src/webgpu/game/gamePipeline';
import { collisionScene } from '../../src/experimental/hierarchy';
import { ScopeCapture } from '../../src/experimental/capture';
import { ENGINE_VERSION } from '../../src/version';
import { district, onLand } from './district';
import { buildHarbour } from './harbour';
import { controls } from './input';

const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const options = document.querySelector('dialog')!;
const params = new URLSearchParams(location.search);
let timer = 0;
function message(text: string, ms = 3800) {
  el('notice').textContent = text;
  clearTimeout(timer);
  if (ms) timer = window.setTimeout(() => (el('notice').textContent = ''), ms);
}
async function launch() {
  const doc = district();
  const world = collisionScene(doc).world;
  const scene = new T.Scene();
  scene.background = new T.Color(0xffcda3);
  const camera = new T.PerspectiveCamera(60, 1, 0.08, 500);
  const pipeline = await GamePipeline.create(scene, camera, {
    tier: tierFromUrlOrDevice(),
    container: el('view'),
    maxPixelRatioByTier: { phone: 1.2, low: 1.4 },
    onFatal: (s) => message(s, 0),
  });
  const phone = ['phone', 'low'].includes(pipeline.tier);
  const canvas = pipeline.renderer.domElement;
  const control = controls(canvas);
  const harbour = buildHarbour(scene, doc);
  const sea = new T.Mesh(
    new T.PlaneGeometry(750, 750),
    new T.MeshStandardMaterial({ color: 0x258590, roughness: 0.25 }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.65;
  scene.add(sea);
  const sun = new T.DirectionalLight(0xffdfb4, 2.9);
  sun.position.set(-27, 32, -52);
  sun.castShadow = !phone;
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 155 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.normalBias = 0.026;
  sun.shadow.bias = -0.00018;
  const sky = new T.HemisphereLight(0xfff3df, 0xc2a4a5, 1.65);
  scene.add(sun, sun.target, sky);
  let time = 0,
    frames = 0,
    last = 0,
    hour = 17,
    rain = 0,
    day = 1;
  const timings = new ScopeCapture('frame', 600);
  const eye = new T.Vector3();
  let yaw = 0,
    pitch = 0,
    mode = 'tour';
  function travel(next: string) {
    control.release();
    if (next === 'walk') {
      const [x, z] = doc.spawn ?? [1, -5];
      const p = world.resolveCircle(x, z, 0.32);
      eye.set(p.x, 1.62, p.z);
      yaw = -0.52;
      pitch = -0.045;
    }
    if (next === 'fly') {
      eye.copy(camera.position);
      const e = new T.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      yaw = -e.y;
      pitch = e.x;
    }
    mode = next;
    document.body.dataset.mode = mode;
    document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-pressed', String(b.id === mode)));
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('nav button')) b.onclick = () => travel(b.id);
  travel('tour');
  el('menu').onclick = () => {
    control.release();
    options.showModal();
  };
  input('tier').value = pipeline.tier;
  input('tier').onchange = () => {
    params.set('tier', input('tier').value);
    location.search = params.toString();
  };
  function stats() {
    return {
      version: ENGINE_VERSION,
      frames,
      mode,
      hour,
      rain,
      backend: pipeline.backendName,
      tier: pipeline.tier,
      x: eye.x,
      z: eye.z,
      draws: pipeline.stats.draws,
      triangles: pipeline.stats.triangles,
      resolution: [canvas.width, canvas.height],
      ...timings.report(),
    };
  }
  Object.assign(window, { __fresnel: { stats } });
  el('capture').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ ...stats(), samplesMs: timings.trace() }, null, 2)], {
        type: 'application/json',
      }),
    );
    a.download = 'fresnel-bay-' + ENGINE_VERSION + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  el('info').textContent = 'Engine ' + ENGINE_VERSION + ' · ' + pipeline.backendName;
  const target = new T.Vector3();
  const clamp = T.MathUtils.clamp;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const loop = new T.CatmullRomCurve3(
    [
      [12, 7, -3],
      [-1, 5, -5],
      [-31, 10, -14],
      [-17, 12, -32],
      [8, 7, -25],
      [27, 11, -10],
      [32, 29, 27],
      [2, 27, 41],
      [-35, 23, 18],
      [-24, 16, -5],
      [0, 12, -3],
    ].map((v) => new T.Vector3(...v)),
    true,
  );
  function update(dt: number) {
    const v = control.sample();
    if (mode === 'tour' && (v.dx || v.dy || v.x || v.y)) travel('fly');
    if (mode === 'tour') {
      const u = reduced ? 0 : (time / 82) % 1;
      loop.getPointAt(u, eye);
      target.set(-10, 3, -12).lerp(new T.Vector3(0, 3, 6), clamp(Math.sin(u * Math.PI) * 1.7 - 0.43, 0, 1));
      camera.position.copy(eye);
      camera.lookAt(target);
    } else {
      yaw += v.dx * 0.005 + v.turn * dt * 1.9;
      pitch = clamp(pitch - v.dy * 0.004, -1.42, 1.42);
      const d = (dt * (mode === 'walk' ? 4.5 : 12) * (v.fast ? 2 : 1)) / Math.max(1, Math.hypot(v.x, v.y));
      const x = eye.x + (Math.cos(yaw) * v.x + Math.sin(yaw) * v.y) * d;
      const z = eye.z + (Math.sin(yaw) * v.x - Math.cos(yaw) * v.y) * d;
      if (mode === 'walk') {
        const p = world.resolveCircle(x, z, 0.32);
        if (onLand(p.x, p.z)) {
          eye.x = p.x;
          eye.z = p.z;
        }
      } else
        eye.set(
          clamp(x, -125, 125),
          clamp(eye.y + d * (v.up + v.y * Math.sin(pitch)), 0.45, 90),
          clamp(z, -90, 95),
        );
      camera.position.copy(eye);
      camera.rotation.set(pitch, -yaw, 0, 'YXZ');
    }
    harbour.update(time, rain, day);
  }
  document.addEventListener('visibilitychange', () => {
    last = 0;
    control.release();
  });
  pipeline.renderer.setAnimationLoop(() => {
    const now = performance.now(),
      ms = last ? now - last : 0;
    last = now;
    const dt = Math.min(0.05, ms / 1000);
    if (!options.open) {
      time += dt;
      update(dt);
      if (frames >= 60 && ms > 0) timings.record(ms);
    }
    pipeline.render(dt);
    frames++;
    if (frames === 1) message('Drag to explore · Choose Walk to start on the quay');
    if (frames % 15 === 0) {
      el('location').textContent =
        eye.z > 20 ? 'HIGHLANDS' : eye.z > 3 ? 'MARKET ROW' : eye.z < -9 ? 'THE SOUND' : 'NORTH QUAY';
      if (options.open) {
        const r = stats();
        el('perf').textContent =
          r.resolution.join(' × ') +
          ' · ' +
          r.draws +
          ' draws · ' +
          (r.count ? r.p95.toFixed(1) + ' ms p95 · ' + r.count + ' frames' : 'Warming up');
      }
    }
  });
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    pipeline.renderer.setAnimationLoop(null);
    harbour.dispose();
    const resources = new Set<{ dispose(): void }>();
    scene.traverse((obj) => {
      if (obj instanceof T.Mesh) {
        resources.add(obj.geometry);
        for (const m of [obj.material].flat()) resources.add(m);
        if (obj instanceof T.InstancedMesh) resources.add(obj);
      }
    });
    for (const r of resources) r.dispose();
    sun.dispose();
    pipeline.dispose();
  });
}
launch().catch((e) => {
  message('Could not load Fresnel Bay · ' + e, 0);
  console.error(e);
});
