import * as T from 'three/webgpu';
import { StormSea } from '../../src/webgpu/water/stormSea';
import { WIND_ANGLE } from '../../external/storm-rescue/src/wind';
import { seaDepthAt, shelterAt, MAP_SIZE } from '../../external/storm-rescue/src/layout';
import { TIERS } from '../../external/storm-rescue/src/tiers';
import { duration, route } from './squall';
import { station } from './setting';
import { Weather } from './weather';

const canvas = document.querySelector('canvas')!;
const el = (id: string) => document.getElementById(id)!;
const field = (id: string) => el(id) as HTMLInputElement;
const params = new URLSearchParams(location.search);
const tier = params.get('tier') === 'high' ? TIERS.high : TIERS.phone;
field('tier').value = tier.name;
field('tier').onchange = () => {
  const url = new URL(location.href);
  url.searchParams.set('tier', field('tier').value);
  location.assign(url);
};

async function start() {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(62, 1, 0.08, 700);
  const renderer = new T.WebGPURenderer({ canvas, forceWebGL: params.has('webgl'), antialias: false });
  await renderer.init();
  renderer.info.autoReset = false;
  renderer.setPixelRatio(Math.min(tier.pixelRatio, devicePixelRatio));
  renderer.onDeviceLost = () => {
    el('state').textContent = 'Graphics lost · Reload to resume';
    active = false;
  };
  const horizon = new T.Color(0x546880);
  scene.fog = new T.FogExp2(horizon, 0.012);
  scene.background = horizon;
  const sky = new T.Mesh(
    new T.SphereGeometry(450, 48, 24),
    new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false }),
  );
  const dir = new T.Vector3();
  const colors = [];
  for (let i = 0; i < sky.geometry.attributes.position.count; i++) {
    dir.fromBufferAttribute(sky.geometry.attributes.position, i).normalize();
    const band = Math.max(0, dir.y + 0.045 * Math.sin(dir.x * 24 + dir.y * 21) * Math.sin(dir.y * 48 + dir.z * 14));
    const c = horizon.clone().lerp(new T.Color(0x101c33), 1 - Math.exp(-band * 5.8));
    colors.push(c.r, c.g, c.b);
  }
  sky.geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  scene.add(sky);
  scene.add(new T.HemisphereLight(0xdcecff, 0x59698b, 1.12));
  const moon = new T.DirectionalLight(0xd8e8ff, 1.24);
  moon.position.set(-83, 37, 46);
  scene.add(moon);
  const sea = new StormSea({
    windAngle: WIND_ANGLE,
    depthAt: seaDepthAt,
    shelterAt,
    coastSize: MAP_SIZE,
    coastResolution: 192,
  });
  sea.state = 0.55;
  scene.add(sea.createMesh({ ...tier.sea, radius: 500 }));
  sea.setLighting({
    sunDir: moon.position.clone().normalize(),
    sunColor: new T.Color(0xb5d3ff),
    horizon,
    zenith: new T.Color(0x182441),
  });
  sea.setFog(horizon, 0.012);
  const { pose, person } = await station(scene);
  const weather = new Weather(tier.rain, tier.spray);
  scene.add(weather.mesh);
  const resize = () => {
    camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    camera.updateProjectionMatrix();
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  const aim = new T.Vector3(),
    look = new T.Vector3(),
    point = new T.Vector3();
  const sample = { height: 0, normal: new T.Vector3(), foam: 0 };
  const height = (x: number, z: number) => sea.sample(x, z, sample).height;
  const spot = {
    position: camera.position,
    direction: aim,
    color: new T.Color(0xffefc4),
    intensity: 3.5,
    angle: 23,
    range: 25,
  };
  let active = true,
    playing = false,
    now = performance.now(),
    raf = 0;
  let t = Number(field('seek').value),
    cost = 0;
  function simulate() {
    const front = field('front').checked,
      beam = field('scatter').checked;
    pose(t, front, height);
    aim.subVectors(person.position, camera.position);
    aim.y += 0.45;
    const range = aim.length();
    aim.normalize();
    weather.update(t, camera.position, aim, range, front, beam);
  }
  function draw() {
    camera.position.copy(route(t));
    sea.time = 42 + t;
    sea.update(0, camera.position);
    camera.position.y += height(camera.position.x, camera.position.z) * 0.35;
    sky.position.copy(camera.position);
    const begin = performance.now();
    simulate();
    cost = performance.now() - begin;
    sea.setSpot(0, spot);
    look.copy(person.position);
    look.y += 1.35;
    const coast = Math.max(0, Math.min(1, (6.1 - t) / 2.3));
    look.x -= 9 * coast;
    look.y += 3.5 * coast;
    camera.lookAt(look);
    renderer.info.reset();
    renderer.render(scene, camera);
    el('state').textContent = t.toFixed(2) + ' s · ' + (playing ? 'Under way' : 'Held');
    el('metrics').textContent =
      tier.rain.toLocaleString() +
      ' rain · ' +
      tier.spray +
      ' spray · ' +
      weather.lit +
      ' lit\n' +
      renderer.info.render.drawCalls +
      ' calls · ' +
      renderer.info.render.triangles.toLocaleString() +
      ' triangles\nWeather and poses · ' +
      cost.toFixed(2) +
      ' ms CPU';
  }
  let dirty = true;
  function loop(clock: number) {
    if (!active) return;
    if (playing && !document.hidden) {
      t = (t + Math.min(0.16, Math.max(0, (clock - now) / 1000))) % duration;
      field('seek').value = String(t);
    }
    now = clock;
    if (dirty || playing) {
      draw();
      dirty = false;
    }
    raf = requestAnimationFrame(loop);
  }
  function hold(v: number) {
    t = v;
    playing = false;
    el('play').textContent = 'Run approach';
    field('seek').value = String(t);
    dirty = true;
  }
  document
    .querySelectorAll('[data-time]')
    .forEach((b) => b.addEventListener('click', () => hold(Number(b.getAttribute('data-time')))));
  field('seek').oninput = () => hold(Number(field('seek').value));
  field('front').onchange = field('scatter').onchange = () => {
    dirty = true;
  };
  el('play').onclick = () => {
    if (playing) {
      hold(t);
      return;
    }
    t = 0;
    now = performance.now();
    playing = true;
    el('play').textContent = 'Pause';
  };
  const redraw = new ResizeObserver(() => {
    dirty = true;
  });
  redraw.observe(canvas);
  document.addEventListener('visibilitychange', () => {
    dirty = true;
    now = performance.now();
  });
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    active = false;
    cancelAnimationFrame(raf);
    redraw.disconnect();
    ro.disconnect();
    scene.traverse((m) => {
      if (m instanceof T.Mesh) {
        m.geometry.dispose();
        m.material.dispose();
      }
    });
    sea.dispose();
    renderer.dispose();
  });
  if (import.meta.env.DEV)
    Object.assign(window, {
      stormInfo: (measure = false) => {
        let ms = cost;
        if (measure) {
          const batches: number[] = [];
          for (let j = 0; j < 8; j++) {
            const a = performance.now();
            for (let i = 0; i < 24; i++) simulate();
            if (j) batches.push((performance.now() - a) / 24);
          }
          ms = batches.sort((a, b) => a - b)[3];
        }
        point.copy(person.position);
        point.y += 0.5;
        point.project(camera);
        return {
          t,
          ms,
          lit: weather.lit,
          calls: renderer.info.render.drawCalls,
          tris: renderer.info.render.triangles,
          x: (point.x + 1) / 2,
          y: (1 - point.y) / 2,
          backend: renderer.backend.constructor.name,
        };
      },
    });
  draw();
  dirty = false;
  raf = requestAnimationFrame(loop);
}
start().catch((e) => {
  el('state').textContent = String(e);
  console.error(e);
});
