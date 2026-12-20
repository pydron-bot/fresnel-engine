import * as T from 'three/webgpu';
import { ENGINE_VERSION } from '../../src/version';
import type { QualityTier } from '../../src/core/quality';
import { WorldLod } from '../../src/experimental/worldLod';
import { GamePipeline } from '../../src/webgpu/game/gamePipeline';
import { balloon, haze, horizon } from './horizon';
import { costs, limits, river, terrain } from './terrain';

const el = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const fail = (message: unknown) => {
  el('error').hidden = false;
  el('error').textContent = String(message);
};
async function start() {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(57, innerWidth / innerHeight, 0.25, 2100);
  const pipeline = await GamePipeline.create(scene, camera, {
    container: el('view'),
    onFatal: fail,
    exposure: 1.08,
    bloomStrength: 0.24,
    settings: {
      fog: false,
      froxelFog: false,
      farFog: false,
      lens: false,
      toneMap: 'Neutral',
      localTonemap: 'off',
      ssr: false,
      motionBlur: false,
      autoExposure: false,
    },
    maxPixelRatioByTier: { phone: 1.1, low: 1.25, medium: 1.5, high: 1.75, ultra: 2 },
  });
  const canvas = pipeline.renderer.domElement;
  const fog = new T.Fog(haze, 70, 590);
  scene.fog = fog;
  const sky = horizon(scene),
    airship = balloon(scene);
  const palette = ['#ffb35d', '#86e1c3', '#8ba1cc'];
  const land = new T.MeshBasicMaterial({ vertexColors: true });
  const diagnostic = palette.map((color) => new T.MeshBasicMaterial({ color }));
  let tint = false,
    peakBuild = 0,
    peakRelease = 0;
  function createStream(tier: QualityTier) {
    const budget = limits(tier);
    fog.near = 0.16 * budget.size * budget.radius;
    fog.far = 0.98 * budget.size * budget.radius;
    return new WorldLod(
      {
        costs,
        build(tile) {
          const mesh = new T.Mesh(terrain(tile), tint ? diagnostic[tile.level] : land);
          scene.add(mesh);
          return mesh;
        },
        release(mesh) {
          mesh.removeFromParent();
          mesh.geometry.dispose();
        },
      },
      budget,
    );
  }
  let stream = createStream(pipeline.tier);
  const map = el('map') as HTMLCanvasElement,
    ctx = map.getContext('2d')!;
  const details = el('details');
  function toggleDetails(open: boolean) {
    details.hidden = !open;
    el('meter').setAttribute('aria-expanded', String(open));
  }
  toggleDetails(query.has('details'));
  el('meter').onclick = () => toggleDetails(details.hidden);
  el('tint').onclick = () => {
    tint = !tint;
    el('tint').setAttribute('aria-pressed', String(tint));
    stream.visit((mesh, tile) => (mesh.material = tint ? diagnostic[tile.level] : land));
  };
  const profile = el('tier') as HTMLSelectElement;
  profile.value = pipeline.tier;
  profile.onchange = () => {
    const tier = profile.value as QualityTier;
    stream.dispose();
    pipeline.setQuality(tier);
    stream = createStream(tier);
    peakBuild = peakRelease = 0;
    query.set('tier', tier);
    history.replaceState(null, '', '?' + query);
  };
  el('backend').textContent = pipeline.backendName;
  const speeds = [1, 4, 12];
  let rate = 0,
    paused = query.has('paused'),
    z = 0,
    t = 0;
  let yaw = 0,
    pitch = 0,
    holding = false,
    lastX = 0,
    lastY = 0;
  function setPause() {
    el('pause').textContent = paused ? '▶' : 'Ⅱ';
    el('pause').setAttribute('aria-label', paused ? 'Resume flight' : 'Pause flight');
  }
  setPause();
  el('pause').onclick = () => {
    paused = !paused;
    setPause();
  };
  el('speed').onclick = () => {
    rate = (rate + 1) % speeds.length;
    el('speed').textContent = speeds[rate] + '×';
  };
  el('jump').onclick = () => {
    z -= 4096000;
    yaw = pitch = 0;
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    holding = true;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  canvas.onlostpointercapture = () => (holding = false);
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    yaw += (e.clientX - lastX) * 0.005;
    pitch = T.MathUtils.clamp(pitch + (e.clientY - lastY) * 0.004, -0.86, 0.64);
    lastX = e.clientX;
    lastY = e.clientY;
  };

  let last = performance.now(),
    stamp = last,
    frames = 0;
  function loop() {
    const now = performance.now(),
      dt = Math.min(0.08, (now - last) / 1000);
    last = now;
    if (!paused) {
      t += dt;
      z -= dt * speeds[rate] * 16;
      if (!holding) {
        yaw = T.MathUtils.damp(yaw, 0, 1.2, dt);
        pitch = T.MathUtils.damp(pitch, 0, 1.2, dt);
      }
    }
    const x = river(z),
      s = stream.tick(x, z),
      budget = stream.limits;
    peakBuild = Math.max(peakBuild, s.builds);
    peakRelease = Math.max(peakRelease, s.releases);
    const px = x - s.originX,
      pz = z - s.originZ;
    stream.visit((mesh, _tile, tx, tz, visible) => {
      mesh.position.set(tx, 0, tz);
      mesh.visible = visible;
    });
    const fov = 57 + 25 * T.MathUtils.clamp(1.28 - camera.aspect, 0, 1);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.position.set(px, 53 + 7 * Math.sin(z / 174), pz);
    const bearing = (river(z - 144) - x) * 0.003;
    camera.rotation.set(-0.167 + pitch, yaw - bearing, 0, 'YXZ');
    sky.update(camera, s.originX, s.originZ, t);
    airship.update(x, z, s.originX, s.originZ, t);
    pipeline.render(dt);
    frames++;
    if (now - stamp < 260) return;
    el('fps').textContent = Math.round((frames * 1000) / (now - stamp)) + ' fps';
    stamp = now;
    frames = 0;
    el('count').textContent = s.resident + ' / ' + budget.tiles + ' tiles';
    el('location').textContent =
      (Math.abs(z) / 1000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      ' km · ' +
      (paused ? 'Paused' : 16 * speeds[rate] + ' m/s') +
      ' · v' +
      ENGINE_VERSION;
    el('meter').dataset.stats = JSON.stringify({ ...s, budget, peakBuild, peakRelease });
    if (details.hidden) return;
    const scale = 160 / (budget.radius * 2 + 1);
    ctx.clearRect(0, 0, 160, 160);
    stream.visit((_mesh, tile, tx, tz, visible) => {
      if (!visible) return;
      ctx.fillStyle = palette[tile.level];
      ctx.fillRect(
        81 + scale * (tx / budget.size - 0.5),
        81 + scale * (tz / budget.size - 0.5),
        scale - 2,
        scale - 2,
      );
    });
    ctx.fillStyle = '#11222e';
    ctx.beginPath();
    ctx.arc(80 + scale * (px / budget.size - 0.5), 80 + scale * (pz / budget.size - 0.5), 3.4, 0, 2 * Math.PI);
    ctx.fill();
    el('numbers').textContent = [
      'Levels     ' + s.levels.join('  /  '),
      'Geometry     ' + Math.ceil(s.bytes / 1024) + ' / ' + budget.bytes / 1024 + ' KiB',
      'Triangles     ' + (s.triangles / 1000).toFixed(1) + ' / ' + budget.triangles / 1000 + 'k',
      'Peak builds     ' + peakBuild + ' / ' + budget.builds,
      'Peak releases     ' + peakRelease + ' / ' + budget.releases,
      'Origin Z     ' + (s.originZ / 1000).toFixed(2) + ' km',
    ].join('\n');
  }
  pipeline.renderer.setAnimationLoop(loop);
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) return;
    pipeline.renderer.setAnimationLoop(null);
    stream.dispose();
    sky.dispose();
    airship.dispose();
    for (const material of [land, ...diagnostic]) material.dispose();
    pipeline.dispose();
  });
}
start().catch(fail);
