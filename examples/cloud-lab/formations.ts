import {
  cameraPosition,
  distance,
  mix,
  normalWorld,
  normalize,
  positionLocal,
  positionWorld,
  smoothstep,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import {
  CloudFormation,
  StormFront,
  GamePipeline,
  GameSky,
  type CloudShape,
  type FormationQuality,
} from '../../src/webgpu';
import { ENGINE_VERSION } from '../../src';
import { createValley, heightAt } from './terrain';

const query = new URLSearchParams(location.search);
const byId = (id: string) => document.getElementById(id)!;
const message = byId('status');
const stormMode = query.get('storm') === '1' || query.get('tornado') === '1';
const modeLink = byId('mode') as HTMLAnchorElement;
const labLink = byId('lab') as HTMLAnchorElement;
const clock = byId('clock');
const timeInput = byId('time') as HTMLInputElement;
const elapsed = byId('elapsed');
const lightning = byId('lightning');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (stormMode) {
  document.body.classList.add('storm');
  document.title = 'Storm front · Fresnel';
  message.textContent = 'Building storm front…';
  modeLink.querySelector('span')!.textContent = 'Single cloud';
  modeLink.querySelector('svg')!.remove();
  labLink.querySelector('span')!.textContent = 'Fly the valley';
  labLink.setAttribute('aria-label', 'Fly the valley in Cloud Lab');
  byId('title').textContent = 'Storm front';
  byId('cell').hidden = false;
  byId('cell').append(byId('shape'), byId('next'));
  byId('controls').prepend(byId('pause'));
  byId('cutout').hidden = true;
  clock.hidden = lightning.hidden = false;
  labLink.search = '?storm=1';
  modeLink.search = '';
}
if (query.get('ui') === '0') document.body.classList.add('clean');

function fatal(m: string) {
  message.hidden = false;
  message.textContent = m;
}
window.addEventListener('unhandledrejection', (e) => fatal(String(e.reason)));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 10, 60000);
const pipeline = await GamePipeline.create(scene, camera, {
  onFatal: fatal,
  settings: {
    clouds: stormMode ? 'volumetric' : 'off',
    cloudShadows: false,
    ao: false,
    giMode: 'off',
    ssr: false,
    volumetric: false,
    froxelFog: false,
    godrays: false,
    grain: false,
    toneMap: 'ACES',
    lens: false,
    aa: 'FXAA',
    bloom: 'off',
    upscaler: 'browser bilinear',
    renderScale: 1,
  },
  maxPixelRatioByTier: { phone: 1.5, low: 1.5, medium: 1.5, high: 1.5, ultra: 1.5 },
});
const sky = new GameSky(scene, pipeline, {
  cloudCoverage: stormMode ? 0.08 : 0,
  hour: 17,
  contrails: { traffic: 0 },
  lightning: { rate: 0 },
});
if (stormMode) sky.cloudLook = { altitude: 6400, depth: 1400, cirrus: 0.11 };
const cs = sky.cloudSystem!;
// Graduated sky filter for the lab camera. Preserve the engine's solar disc and sky LUT.
const dome = sky.atmosphere.skyMesh.material as THREE.MeshBasicNodeMaterial;
const elevation = normalize(positionLocal).y;
const filter = mix(vec3(0.62, 0.45, 0.36), vec3(0.17, 0.21, 0.33), smoothstep(-0.03, 0.44, elevation));
dome.colorNode = (dome.colorNode as THREE.Node<'vec3'>).mul(filter);
const land = createValley();
// Give the foreground a quiet silhouette and separate successive ridges with aerial perspective.
const ridges = new THREE.MeshBasicNodeMaterial();
const haze = smoothstep(800, 22000, distance(positionWorld, cameraPosition));
const slope = normalWorld.y.mul(0.5).add(0.5);
ridges.colorNode = mix(vec3(0.021, 0.035, 0.069).mul(slope), cs.uniforms.skyHoriz.mul(0.48), haze);
for (const mesh of land.children) {
  if (mesh instanceof THREE.Mesh) {
    mesh.visible = !(mesh.geometry instanceof THREE.CircleGeometry);
    mesh.material = ridges;
  }
}
scene.add(land);

function numeric(name: string, fallback: number, min: number, max: number) {
  const raw = query.get(name);
  const x = Number(raw);
  return raw && Number.isFinite(x) ? THREE.MathUtils.clamp(x, min, max) : fallback;
}
function choice(id: string, fallback: string) {
  const el = byId(id) as HTMLSelectElement;
  el.value = query.get(id) ?? fallback;
  if (el.selectedIndex < 0) el.value = fallback;
  return el;
}
const low = ['low', 'phone'].includes(pipeline.tier);
const quality = choice('quality', low ? 'phone' : pipeline.tier === 'medium' ? 'balanced' : 'fine');
const shape = choice('shape', stormMode ? 'anvil' : 'cumulus');
const seed = byId('seed') as HTMLInputElement;
const light = choice('light', 'gold');
const options = {
  shape: shape.value as CloudShape,
  seed: numeric('seed', 18, 0, 4294967295),
  quality: quality.value as FormationQuality,
};
const eventType = choice(
  'event',
  query.get('tornado') === '1' ? 'tornado' : query.get('snow') === '1' ? 'snow' : 'rain',
);
const storm = stormMode ? new StormFront(options) : null;
const cloud = (cs.formation = storm ?? new CloudFormation(options));
seed.value = String(cloud.seed);
const c = cloud.controls;
const sun: Record<string, [number, number]> = { gold: [47, 8], day: [115, 43], rim: [-15, 16], dusk: [37, 1] };
function relight() {
  const [azimuth, elevation] = sun[light.value];
  sky.sunOverride = { azimuth, elevation };
}
relight();
const defaultErosion = () => (cloud.shape === 'lenticular' ? 0.26 : cloud.shape === 'supercell' ? 0.47 : 1);
const wind = { value: 1 };
const sliders = new Map<string, HTMLInputElement>();
const period = Number(timeInput.max);
let flashes = query.get('lightning') === '1' && !reducedMotion;
let scrubbing = false;
if (storm) {
  byId('phenomena').hidden = false;
  const applyEvent = () => {
    storm.tornado.enabled = eventType.value === 'tornado';
    storm.tornado.persistent = storm.tornado.enabled;
    storm.snowFraction = eventType.value === 'snow' ? 1 : 0;
    storm.adaptive = query.get('adaptive') !== '0';
  };
  applyEvent();
  eventType.onchange = () => {
    applyEvent();
    sync();
  };
  storm.autoAdvance = false;
  storm.time = numeric('time', 0, 0, 100000);
  lightning.setAttribute('aria-pressed', String(flashes));
  lightning.onclick = () => {
    flashes = !flashes;
    lightning.setAttribute('aria-pressed', String(flashes));
    sync();
  };
  // Suppress flashes while a pointer or held arrow key skips rapidly across strikes.
  timeInput.onpointerdown = timeInput.onkeydown = () => {
    scrubbing = true;
  };
  timeInput.onpointerup =
    timeInput.onpointercancel =
    timeInput.onkeyup =
    timeInput.onblur =
      () => {
        scrubbing = false;
      };
  timeInput.oninput = () => {
    if (playing) {
      playing = false;
      playIcon();
    }
    const cycle = Math.max(0, Math.ceil(storm.time / period) - 1);
    storm.time = cycle * period + timeInput.valueAsNumber;
    sync();
  };
}

function slider(
  key: string,
  label: string,
  initial: number,
  max: number,
  apply: (x: number) => void,
  weather = false,
) {
  const row = document.createElement('label');
  const name = document.createElement('span');
  name.textContent = label;
  const input = document.createElement('input');
  input.type = 'range';
  input.id = key;
  input.min = '0';
  input.max = String(max);
  input.step = '0.01';
  input.value = String(numeric(key, initial, 0, max));
  row.append(name, input);
  const output = weather ? document.createElement('span') : null;
  if (output) {
    output.setAttribute('aria-hidden', 'true');
    row.append(output);
  }
  function update() {
    const value = input.valueAsNumber;
    apply(value);
    if (output) {
      output.textContent = key === 'wind' ? value.toFixed(1) + '×' : Math.round(value * 100) + '%';
      input.setAttribute('aria-valuetext', output.textContent);
    }
  }
  update();
  input.oninput = () => {
    update();
    sync();
  };
  byId(weather ? 'weather' : 'sliders').append(row);
  sliders.set(key, input);
}
if (storm) {
  slider('humidity', 'Humidity', 0.8, 1, (x) => (storm.humidity = x), true);
  slider('rain', 'Precip.', 1, 1, (x) => (storm.precipitation = x), true);
  slider(
    'wind',
    'Wind',
    1,
    3,
    (x) => {
      storm.wind = x;
      sky.wind = x;
    },
    true,
  );
}
for (const [key, label, control, initial, max] of [
  ['erosion', 'Erosion', c.erosion, defaultErosion(), 2],
  ['density', 'Density', c.density, 1, 2],
  ['bounce', 'Scatter', c.bounce, 1, 2],
  ['wind', 'Wind', wind, 1, 5],
  ['shear', 'Shear', c.shear, 1, 3],
  ['spin', 'Rotation', c.spin, c.spin.value, 3],
  ['haze', 'Haze', c.haze, 1, 3],
] as const) {
  if (storm && key === 'wind') continue;
  slider(key, label, initial, max, (x) => (control.value = x));
}
let yaw = numeric('orbit', 0, -Math.PI, Math.PI),
  pitch = numeric('pitch', storm ? -0.18 : -0.34, -1.3, 1.3),
  zoom = numeric('zoom', 1, 0.56, 2.4);
let playing = query.get('pause') !== '1' && !reducedMotion;
let flight = 0;
if (!storm) c.time.value = numeric('time', 0, 0, 100000);
let saveTimer = 0;
function updateLinks() {
  const shared = new URLSearchParams();
  for (const name of ['backend', 'tier']) {
    const value = query.get(name);
    if (value !== null) shared.set(name, value);
  }
  for (const el of [seed, light, quality]) shared.set(el.id, el.value);
  if (!storm) shared.set('storm', '1');
  modeLink.search = shared.toString();
  if (storm) {
    shared.set('storm', '1');
    shared.set('shape', shape.value);
    shared.set('event', eventType.value);
    shared.set('time', storm.time.toFixed(2));
    shared.set('lightning', flashes ? '1' : '0');
    for (const key of ['humidity', 'rain', 'wind']) shared.set(key, sliders.get(key)!.value);
    labLink.search = shared.toString();
  }
}
updateLinks();
if (storm) labLink.onclick = labLink.onpointerdown = updateLinks;
function sync() {
  updateLinks();
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(writeLocation, 160);
}
function writeLocation() {
  for (const el of [shape, seed, light, quality]) query.set(el.id, el.value);
  for (const [key, input] of sliders) query.set(key, input.value);
  query.set('orbit', yaw.toFixed(4));
  query.set('pitch', pitch.toFixed(4));
  query.set('zoom', zoom.toFixed(3));
  query.set('pause', playing ? '0' : '1');
  query.set('time', (storm?.time ?? c.time.value).toFixed(2));
  if (storm) {
    query.set('storm', '1');
    query.set('event', eventType.value);
    query.delete('tornado');
    query.delete('snow');
    query.set('lightning', flashes ? '1' : '0');
  }
  history.replaceState(null, '', '?' + query.toString());
}
function regenerate() {
  const changed = shape.value !== cloud.shape;
  cloud.regenerate(
    shape.value as CloudShape,
    Math.round(THREE.MathUtils.clamp(seed.valueAsNumber || 0, 0, 4294967295)),
  );
  seed.value = String(cloud.seed);
  if (changed) {
    c.erosion.value = defaultErosion();
    sliders.get('erosion')!.value = String(c.erosion.value);
    sliders.get('spin')!.value = String(c.spin.value);
  }
  sync();
}
shape.onchange = seed.onchange = regenerate;
quality.onchange = () => {
  writeLocation();
  location.reload();
};
light.onchange = () => {
  relight();
  sync();
};
byId('next').onclick = () => {
  seed.value = String(crypto.getRandomValues(new Uint32Array(1))[0]);
  regenerate();
};
const panel = byId('panel');
function togglePanel() {
  panel.hidden = !panel.hidden;
  byId('tune').setAttribute('aria-expanded', String(!panel.hidden));
}
byId('tune').onclick = byId('close').onclick = togglePanel;
byId('copy').onclick = async () => {
  writeLocation();
  try {
    await navigator.clipboard.writeText(location.href);
    byId('copy').textContent = 'Copied';
    setTimeout(() => (byId('copy').textContent = 'Copy link'), 1500);
  } catch {
    prompt('Copy this formation link', location.href);
  }
};
const canvas = pipeline.renderer.domElement;
function save(image: HTMLCanvasElement, kind: string) {
  image.toBlob((blob) => {
    if (!blob) {
      message.hidden = false;
      message.textContent = 'Image unavailable';
      return;
    }
    const a = document.createElement('a');
    a.download = (storm ? 'fresnel-storm-' : 'fresnel-') + cloud.shape + '-' + cloud.seed + '-' + kind + '.png';
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }, 'image/png');
}
const cutout = byId('cutout') as HTMLButtonElement;
cutout.onclick = async () => {
  const node = pipeline.postNodes.formation as import('../../src/webgpu/sky/formation').FormationNode | undefined;
  if (!node) return;
  cutout.disabled = true;
  try {
    const image = await node.cutout(pipeline.renderer);
    const buffer = document.createElement('canvas');
    buffer.width = image.width;
    buffer.height = image.height;
    const ctx = buffer.getContext('2d')!;
    const pixels = ctx.createImageData(image.width, image.height);
    pixels.data.set(image.data);
    ctx.putImageData(pixels, 0, 0);
    save(buffer, 'cloud');
  } catch (e) {
    console.error(e);
    cutout.textContent = 'Export failed. Retry';
  } finally {
    cutout.disabled = false;
  }
};
let photo = false;
byId('photo').onclick = () => {
  photo = true;
};
function playIcon() {
  const button = byId('pause');
  button.setAttribute('aria-label', playing ? 'Pause motion' : 'Resume motion');
  button.innerHTML = playing
    ? '<svg viewBox="0 0 24 24"><path stroke-width="4" d="M8 6v12m8-12v12"/></svg>'
    : '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 4l13 8L6 20z"/></svg>';
}
playIcon();
byId('pause').onclick = () => {
  playing = !playing;
  playIcon();
  sync();
};
const flightOffset = new THREE.Vector3();
function setFlight(on: boolean) {
  if (on && storm) {
    // Steer through a developed cell even while the central one is dormant.
    const wet = storm.volumes.reduce((a, b) => (a.activity.value.x > b.activity.value.x ? a : b));
    flightOffset.copy(wet.center.value).multiplyScalar(storm.controls.size.value);
    flightOffset.y -= wet.extent.value.y * storm.controls.size.value * 0.14;
  }
  flight = on ? 0.001 : 0;
  byId('flight').setAttribute('aria-pressed', String(on));
  byId('flight').textContent = on ? 'End flight' : 'Fly through';
}
byId('flight').onclick = () => setFlight(!flight);
const touches = new Map<number, THREE.Vector2>();
const span = () => {
  const [a, b] = touches.values();
  return Math.max(1, a.distanceTo(b));
};
canvas.onpointerdown = (e) => {
  if (!panel.hidden) togglePanel();
  setFlight(false);
  canvas.setPointerCapture(e.pointerId);
  touches.set(e.pointerId, new THREE.Vector2(e.clientX, e.clientY));
};
canvas.onpointermove = (e) => {
  const pt = touches.get(e.pointerId);
  if (!pt) return;
  if (touches.size === 2) {
    const d = span();
    pt.set(e.clientX, e.clientY);
    zoom = THREE.MathUtils.clamp((zoom * d) / span(), 0.56, 2.4);
  } else {
    yaw -= 0.007 * (e.clientX - pt.x);
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    pitch = THREE.MathUtils.clamp(pitch + 0.005 * (e.clientY - pt.y), -1.3, 1.3);
    pt.set(e.clientX, e.clientY);
  }
};
canvas.onlostpointercapture = (e) => {
  touches.delete(e.pointerId);
  sync();
};
canvas.onwheel = (e) => {
  zoom = THREE.MathUtils.clamp(zoom * Math.exp(e.deltaY * 0.001), 0.56, 2.4);
  sync();
};
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!panel.hidden) togglePanel();
    setFlight(false);
  }
});
const target = new THREE.Vector3();
function place(dt: number) {
  const distance = zoom * (storm ? 8800 : 7100);
  // Keep the whole three-cell front in the horizontal field of view when rotating a phone.
  const extent = storm
    ? Math.max(storm.tornado.enabled ? 0.49 : 0.385, 0.532 / camera.aspect)
    : 0.397 / Math.min(1, camera.aspect * 0.92);
  const fov = 2 * THREE.MathUtils.radToDeg(Math.atan(extent));
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  const dir = camera.position.set(
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(yaw) * Math.cos(pitch),
  );
  target.copy(cloud.center);
  if (!flight && storm?.tornado.enabled && camera.aspect > 1) target.y -= innerHeight < 420 ? 860 : 630;
  if (flight) {
    flight += dt / 21;
    if (flight >= 1) setFlight(false);
    else {
      const progress = flight * flight * (3 - 2 * flight);
      target.addScaledVector(dir, -distance * 2);
      dir.multiplyScalar(distance * (1 - 2 * progress)).add(cloud.center);
      if (storm) {
        const across = Math.sin(Math.PI * progress) ** 2;
        dir.addScaledVector(flightOffset, across);
        target.addScaledVector(flightOffset, across);
      }
    }
  }
  if (!flight) dir.multiplyScalar(distance).add(cloud.center);
  // A valley ridge can sit between a pulled-back orbit camera and the cloud.
  // Raise the eye until the sightline clears every sampled ridge.
  for (let i = 1; i <= 16; i++) {
    const f = i / 16;
    const floor = heightAt(dir.x * f, dir.z * f) + 160;
    dir.y = Math.max(dir.y, cloud.center.y + (floor - cloud.center.y) / f);
  }
  camera.lookAt(target);
}
let last = 0,
  frames = 0,
  ema = 16.67;
function frame(now: number) {
  const ms = last ? now - last : 16.67;
  last = now;
  const dt = Math.min(ms / 1000, 0.08);
  if (document.hidden) {
    requestAnimationFrame(frame);
    return;
  }
  if (storm) {
    // Only the display wraps. A continuous clock keeps the wind and high deck moving smoothly.
    if (playing) storm.time += dt;
    storm.lightning = flashes && !scrubbing;
    const t = storm.time % period || (!playing && storm.time > 0 ? period : 0);
    const seconds = Math.floor(t);
    const text = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    if (elapsed.textContent !== text) elapsed.textContent = text;
    if (Math.abs(timeInput.valueAsNumber - t) > 0.05) timeInput.valueAsNumber = t;
  } else if (playing) c.time.value += dt * wind.value;
  place(dt);
  sky.update(camera.position, playing ? dt : 0);
  pipeline.render(dt);
  if (pipeline.failed) return;
  if (photo) {
    photo = false;
    save(canvas, 'scene');
  }
  if (++frames === 3) message.hidden = true;
  ema += (ms - ema) * 0.08;
  if (frames % 15 === 0)
    byId('meter').textContent =
      'v' +
      ENGINE_VERSION +
      ' · ' +
      pipeline.backendName +
      ' · ' +
      Math.round(1000 / ema) +
      ' fps' +
      (storm ? ' · ' + Math.round(storm.budget.scale * 100) + '% detail' : '');
  requestAnimationFrame(frame);
}
Object.assign(globalThis, {
  __fresnel: {
    sky,
    camera,
    cloud,
    storm,
    pipeline,
    stats: () => ({ frames, backend: pipeline.backendName, fps: 1000 / ema }),
  },
});
requestAnimationFrame(frame);
