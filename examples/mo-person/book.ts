import * as T from 'three/webgpu';
import { createMoGirl } from './model';
import { daylight, seconds, type Move } from './moves';

const $ = (id: string) => document.getElementById(id)!;
const select = document.querySelector('select')!,
  scrub = document.querySelector('input')!,
  out = document.querySelector('output')!;
const params = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas')!;
const renderer = new T.WebGPURenderer({ canvas, antialias: true, forceWebGL: params.has('webgl') });
await renderer.init();
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(42, 1, 0.1, 60);
const key = new T.DirectionalLight(0xffefd6, 2.05);
key.position.set(-3, 5, 4);
const rim = new T.DirectionalLight(0xffd699, 2.4);
rim.position.set(2, 2, -3);
scene.add(key, rim, new T.HemisphereLight(0xfffaff, 0xffd7c2, 1.6));
const girl = createMoGirl(),
  kitchen = createMoGirl(true);
scene.add(girl.group, kitchen.group);
const shade = new T.Mesh(
  new T.CircleGeometry(1, 48),
  new T.MeshBasicMaterial({ color: 0x190f1a, transparent: true, opacity: 0.23 }),
);
shade.rotation.x = -Math.PI / 2;
const bench = new T.Mesh(new T.BoxGeometry(1.24, 0.085, 0.46), new T.MeshStandardMaterial({ color: 0x884623 }));
bench.position.set(0, 0.324, -0.32);
scene.add(shade, bench);
const ground = new T.Color();
scene.background = ground;
const moves = Object.keys(seconds) as Move[];
const inspect = params.has('inspect');
type View = 'side' | 'game' | 'front';
let view: View = 'game',
  m: Move = 'ready',
  playing = !inspect,
  t = 0,
  rate = 1;
for (const name of moves) select.add(new Option(name[0].toUpperCase() + name.slice(1), name));
function draw(move: Move, phase: number, side: View) {
  const day = daylight(move);
  ground.setHex(day ? 0xe8d7bc : 0x494048);
  const close = day && side !== 'game';
  kitchen.group.visible = close;
  girl.group.visible = !close;
  const model = close ? kitchen : girl;
  model.move(move, phase);
  // In combat the hat is an independent projectile. For a throw study,
  // show the brim leaving the grip on the first tick along local +Z.
  if (move === 'throw') {
    const hat = model.group.getObjectByName('leaf')!;
    hat.scale.setScalar(1);
    hat.parent!.worldToLocal(hat.position.set(0.29, 0.86, 0.5 + seconds.throw * phase * 15.5));
    hat
      .parent!.getWorldQuaternion(hat.quaternion)
      .invert()
      .multiply(new T.Quaternion().setFromEuler(new T.Euler(0, phase * 19, Math.PI / 2, 'YXZ')));
  }
  shade.scale.set(move === 'beaten' ? 0.85 : 0.45, 0.33, 1);
  shade.position.set(model.rig.root.position.x, 0, model.rig.root.position.z);
  bench.visible = ['chapel', 'table', 'laugh', 'wake'].includes(move);
  const aspect = camera.aspect;
  if (side === 'game') {
    // The game's 16:9 room camera with a centered crop for review.
    camera.position.set(0, 17.5, 13.65);
    camera.lookAt(0, 0, 0.2);
    camera.setViewOffset(canvas.width, canvas.height, 0, -canvas.height * 0.11, canvas.width, canvas.height);
    camera.zoom = 4.7 * Math.min(1, aspect * 0.95);
  } else {
    camera.position.set(
      side === 'side' && move === 'beaten' ? 5 : side === 'side' ? -5 : 0,
      1.34,
      side === 'side' ? 0 : 5,
    );
    camera.clearViewOffset();
    const tall = ['charge', 'fore', 'hit'].includes(move);
    camera.lookAt(0, tall ? 1.06 : 0.8, 0);
    camera.zoom = (tall ? 1.47 : move === 'beaten' ? 1.51 : 1.8) * Math.min(1, aspect * 0.62);
  }
  if (!inspect) camera.zoom *= innerHeight < 460 ? 0.78 : innerWidth < 540 ? 1.28 : 0.86;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}
// Three updates skinning once per animation frame. Coalesce input events
// so the final pose is still drawn if scrubbing also paused playback.
let dirty = true;
function invalidate() {
  dirty = true;
}
function refresh() {
  draw(m, t, view);
  document.body.classList.toggle('night', !daylight(m));
  scrub.value = String(Math.round(t * 1000));
  out.value = (seconds[m] * t).toFixed(3) + ' / ' + seconds[m].toFixed(3) + ' s';
  $('play').textContent = playing ? 'Pause' : 'Play';
  for (const name of ['front', 'side', 'game']) $(name).setAttribute('aria-pressed', String(view === name));
}
function resize() {
  renderer.setPixelRatio(inspect ? 1 : Math.min(devicePixelRatio, 2));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  camera.aspect = canvas.clientWidth / canvas.clientHeight;
  invalidate();
}
resize();
for (const move of ['ready', 'chapel', 'pocket', 'table'] as const)
  for (const side of ['side', 'game'] as const) draw(move, 0, side);
if (inspect) {
  const backend = renderer.backend as unknown as {
    isWebGPUBackend?: boolean;
    createRenderPipeline: (...a: unknown[]) => void;
  };
  const create = backend.createRenderPipeline.bind(backend);
  let compiled = 0;
  backend.createRenderPipeline = (...a) => {
    compiled++;
    return create(...a);
  };
  Object.assign(window, {
    film: {
      seconds,
      backend: backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2',
      async frame(move: Move, phase: number, side: View) {
        await new Promise(requestAnimationFrame);
        draw(move, phase, side);
        return { compiled, jpg: canvas.toDataURL('image/jpeg', 0.95).split(',')[1] };
      },
    },
  });
} else {
  window.addEventListener('resize', resize);
  select.onchange = () => {
    m = select.value as Move;
    t = 0;
    playing = true;
    invalidate();
  };
  $('play').onclick = () => {
    playing = !playing;
    invalidate();
  };
  $('rate').onclick = () => {
    rate = rate === 1 ? 0.25 : 1;
    $('rate').textContent = rate + '×';
  };
  for (const name of ['front', 'side', 'game'] as const)
    $(name).onclick = () => {
      view = name;
      invalidate();
    };
  scrub.oninput = () => {
    playing = false;
    t = Number(scrub.value) / 1000;
    invalidate();
  };
  let last = performance.now();
  function tick(now: number) {
    if (playing) {
      t = (t + (rate * Math.min(0.1, (now - last) / 1000)) / seconds[m]) % 1;
      invalidate();
    }
    if (dirty) {
      refresh();
      dirty = false;
    }
    last = now;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
