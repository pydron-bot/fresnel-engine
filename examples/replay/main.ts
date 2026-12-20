import * as T from 'three/webgpu';
import { createGpuRenderer } from '../../src/webgpu/core/renderer';
import { mapNames, routes, selection } from './tracks';
import { makeBoard } from './board';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
const menu = el<HTMLSelectElement>('tracks'),
  timeline = el<HTMLInputElement>('time'),
  screen = el('screen');
const list = routes();
const query = new URLSearchParams(location.search);
let selected = selection(list, query);
let current = list[selected],
  board = makeBoard(current),
  t = 0,
  azimuth = 0.48,
  plan = false,
  follow = false;
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches,
  dirty = true,
  failed = false;
function format(s: number) {
  const ticks = Math.round(s * 10);
  return Math.floor(ticks / 600) + ':' + ((ticks % 600) / 10).toFixed(1).padStart(4, '0');
}
function drawSpeed() {
  const { track } = current;
  const a = { x: 0, z: 0, yaw: 0 },
    b = { ...a };
  const samples = Array.from({ length: 321 }, (_, i) => {
    const time = track.start + ((track.end - track.start) * i) / 320;
    return track.sample(time, a) && track.sample(time + 0.2, b) ? Math.hypot(a.x - b.x, a.z - b.z) : 0;
  });
  const max = Math.max(...samples, 0.01);
  el('wave').setAttribute(
    'd',
    'M0 50 ' + samples.map((y, i) => 'L' + 2 * i + ' ' + (50 - (46 * y) / max).toFixed(2)).join(' ') + ' L640 50Z',
  );
}
const graph = el('profile');
function scrub(e: PointerEvent) {
  const r = graph.getBoundingClientRect();
  const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  t = current.track.start + (current.track.end - current.track.start) * f;
  paused = true;
  sync();
}
graph.onpointerdown = (e) => {
  graph.setPointerCapture(e.pointerId);
  scrub(e);
};
graph.onpointermove = (e) => {
  if (graph.hasPointerCapture(e.pointerId)) scrub(e);
};
for (const [i, r] of list.entries())
  menu.add(
    new Option(r.city ? mapNames[r.map] + ' / ' + r.title + ' · ' + r.source : 'TETHER / ' + r.source, String(i)),
  );
menu.value = String(selected);
function reset() {
  t = current.track.start;
  timeline.min = String(t);
  timeline.max = String(current.track.end);
  timeline.value = String(t);
  el('title').textContent = current.title;
  el('source').textContent = current.city ? mapNames[current.map] + ' · ' + current.source : current.source;
  el('length').textContent = format(current.track.end);
  el('elapsed').textContent = format(t);
  el('count').textContent = String(current.track.length);
  el('hint').textContent =
    'Drag to rotate. ' +
    (current.city
      ? 'Finish a Curbside contract in the showcase to replay your best drive.'
      : 'Play Nightfall solo in the showcase for at least two seconds. Finish or leave the round to save your route.');
  const link = el<HTMLAnchorElement>('game');
  link.href = current.city
    ? '../curbside-city/index.html?afterhours=1' + (current.map === 'city' ? '' : '&map=' + current.map)
    : '../tethered/index.html?map=nightfall';
  link.textContent = current.city
    ? current.map === 'city'
      ? 'Drive After Hours →'
      : 'Drive ' + mapNames[current.map] + ' →'
    : 'Play TETHER →';
  azimuth = 0.48;
  follow = false;
  plan = false;
  drawSpeed();
  sync();
}
function sync() {
  el('play').textContent = paused ? 'Play' : 'Pause';
  el('follow').setAttribute('aria-pressed', String(follow));
  el('plan').setAttribute('aria-pressed', String(plan));
  dirty = true;
}
menu.onchange = () => {
  selected = Number(menu.value);
  current = list[selected];
  board.dispose();
  board = makeBoard(current);
  reset();
};
el('play').onclick = () => {
  paused = !paused;
  if (!paused && t >= current.track.end) t = current.track.start;
  sync();
};
el('reset').onclick = reset;
timeline.oninput = () => {
  t = timeline.valueAsNumber;
  paused = true;
  sync();
};
el('follow').onclick = () => {
  follow = !follow;
  sync();
};
el('plan').onclick = () => {
  plan = !plan;
  sync();
};
reset();
function failure(message: string) {
  failed = true;
  el('load').hidden = false;
  el('load').textContent = message;
}
async function run() {
  const { renderer, backendName } = await createGpuRenderer({
    forceWebGL: query.get('backend') === 'webgl',
    antialias: true,
    trackTimestamp: false,
    onFatal: failure,
  });
  el('backend').textContent = backendName;
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 800000);
  const canvas = renderer.domElement;
  screen.append(canvas);
  let w = 0,
    h = 0,
    last = performance.now(),
    start = 0,
    angle = 0;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    start = e.clientX;
    angle = azimuth;
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) {
      plan = false;
      azimuth = angle - (e.clientX - start) * 0.01;
      sync();
    }
  };
  const resize = () => {
    w = screen.clientWidth;
    h = screen.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
    renderer.setSize(w, h, false);
    dirty = true;
  };
  new ResizeObserver(resize).observe(screen);
  resize();
  function frame(now: number) {
    if (failed) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!paused) {
      t += dt * Number(el<HTMLSelectElement>('rate').value);
      if (t > current.track.end) t = current.track.start;
      dirty = true;
    }
    if (dirty && h && w) {
      dirty = false;
      timeline.value = String(t);
      el('mark').setAttribute(
        'd',
        'M' + ((640 * (t - current.track.start)) / (current.track.end - current.track.start)).toFixed(2) + ' 0V50',
      );
      el('elapsed').textContent = format(t);
      const speed = board.render(camera, t, azimuth, plan, follow, w / h);
      el('speed').textContent =
        speed === null ? '—' : current.city ? Math.round(speed * 3.6) + ' km/h' : speed.toFixed(1) + ' m/s';
      renderer.render(board.scene, camera);
      el('load').hidden = true;
    }
    requestAnimationFrame(frame);
  }
  frame(last);
}
run().catch((e) => failure(String(e)));
