import { measuring, meter } from '../compare/measure';
/** A captured place made of soft splats, with solid things of the engine standing in it, or a scan of the visitor's own. */
import * as THREE from 'three/webgpu';
import { clamp, float, Fn, fract, length, lights, max, min, pmremTexture, select, sin, dot, smoothstep, texture, uniform, uv, vec2, vec3, vec4, screenCoordinate, mix } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gpu, backendFromUrl, tierFromUrlOrDevice, type QualityTier } from '../../../src/index';
import { EnergyBloomNode } from '../../../src/webgpu/post/bloom';
import { SplatGround, turnBy, type ScanPose } from '../../../src/experimental/splats/ground';
import { ScanOpener, type OpenedScan } from '../../../src/experimental/splats/scan';
import { SplatShadows } from '../../../src/experimental/splats/shadows';
import { SplatLook, Splats, splatLimitsFor } from '../../../src/experimental/splats/splats';
import { followThumb, shapeStick } from '../../../src/input/stick';
import { observeLoss, restoreView } from '../restoreView';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';
import { butterflies, Day, motes, petals, Sky, SUN } from './day';
import { Drive } from './drive';
import { glassBall, lantern, toyCar, windowLight, type ThingLight } from './things';
import gardenInfo from './garden.json';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const loading = startLoading('scans', [STAGE.renderer, { ...STAGE.assets, label: 'Downloading the garden' }, { ...STAGE.scene, label: 'Finding the floor' }, STAGE.shaders, STAGE.warm], { recovers: true });
await loading.step('renderer');
const params = new URLSearchParams(location.search), tier: QualityTier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low', touch = matchMedia('(pointer: coarse)').matches;
const limits = splatLimitsFor(tier), asked = Number(params.get('splats'));
if (asked) limits.splats = asked;
const fixedScale = Number(params.get('scale')) || 0;
let lost = (): void => {};
async function start(): Promise<{ renderer: THREE.WebGPURenderer; name: string }> {
  const info = await gpu.createGpuRenderer({ antialias: false, forceWebGL: backendFromUrl() === 'webgl', onFatal: loading.fail } as never);
  const renderer = info.renderer as THREE.WebGPURenderer;
  // The picture is made in the colours of a screen from the start: nothing is left to convert at the end.
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setPixelRatio(1);
  observeLoss(renderer, () => lost());
  return { renderer, name: info.backendName };
}
let { renderer, name: backend } = await start();
document.body.prepend(renderer.domElement);

// ---- The scan

await loading.step('assets');
const opener = new ScanOpener((() => {
  try {
    return new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
})());
const GARDEN: ScanPose = { rotation: [0, 0, 0, 1], scale: 1, floor: 0, middle: [0.7, 7.4] };
async function garden(progress?: (f: number) => void): Promise<OpenedScan> {
  const answer = await fetch(new URL('./garden.spz', import.meta.url));
  if (!answer.ok) throw new Error('The garden could not be downloaded.');
  progress?.(1);
  // Wind only where there is a graphics card to spare for leaves that move; it costs next to nothing, so everywhere.
  return opener.open(await answer.arrayBuffer(), 'garden.spz', { ...limits, degree: Math.min(limits.degree, 1) as 0 | 1, pose: GARDEN, swayFrom: gardenInfo.still, focus: { at: [0.7, 0.8, 7.2], reach: 3 }, ground: { reach: 6.2, cell: 0.06 } });
}
const stopCounting = loading.trackDownloads('assets');
const first = garden();
let scan = await first;
stopCounting();
await loading.step('scene');

// ---- Everything that is drawn

const look = new SplatLook(), day = new Day(look), sky = new Sky(look, day), scene = new THREE.Scene(), things = new THREE.Group();
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.04, 600), time: N = uniform(0), pixels: N = uniform(new THREE.Vector2(1, 1)), floorY: N = uniform(0);
const shadows = new SplatShadows(small ? 512 : 1024, small ? 1.6 : 2.2);
shadows.sun.copy(SUN);
const CUBE = small ? 128 : 256;
const cubeOf = (size: number): THREE.CubeRenderTarget => new THREE.CubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.LinearSRGBColorSpace });
const cube = cubeOf(CUBE), eyes = new THREE.CubeCamera(0.05, 600, cube);
// The surroundings, softened for paint and rubber. Taken once; the hour is laid over it like over the place.
let soft: THREE.RenderTarget | null = null;
const surround: N = pmremTexture(cube.texture);
const lightOf = (): { light: ThingLight; sun: THREE.DirectionalLight } => {
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.position.copy(SUN);
  return { light: { around: look.apply(surround).mul(1.15), lights: lights([sun, lampLight]) }, sun };
};
const lampLight = new THREE.PointLight(0xffa04a, 0, 5, 2);
const forCar = lightOf(), forLamp = lightOf(), car = toyCar(forCar.light, !small), lamp = lantern(forLamp.light), BALL = 0.17, flame = { at: uniform(new THREE.Vector3()), light: uniform(new THREE.Color(0, 0, 0)) }, ball = glassBall(BALL, cube.texture, look, vec3(SUN.x, SUN.y, SUN.z), day.sunLight, flame), windowsOn: N = uniform(0), hearth: N = uniform(1), panes = windowLight(windowsOn, hearth);
things.add(car.root, lamp.root, ball);
things.traverse((o) => {
  const m = o as THREE.Mesh;
  if (m.isMesh && (m.material as THREE.Material).transparent) m.renderOrder = 5;
});
shadows.add(things);
const dust = motes(small ? 90 : 260, day, time, pixels, floorY), alive = uniform(0), blossom = petals(small ? 26 : 60, look, time, alive), flutter = butterflies(4, look, time, alive);
scene.add(sky.mesh, panes, things, dust, blossom, flutter, lampLight, forCar.sun, forLamp.sun);

let splats!: Splats, ground!: SplatGround;
const middle = new THREE.Vector3(), room = { wide: 1.5, long: 1.2, x: 0, z: 0 };
let mine = false, roomy = false;
/** Puts a scan into the scene, in place of the one that stood there. */
function show(s: OpenedScan, own: boolean): void {
  const old = splats as Splats | undefined;
  scan = s;
  mine = own;
  splats = new Splats(s.cloud, { look }, shadows.depth, s.packed);
  if (old) {
    splats.pixels.value.copy(old.pixels.value);
    splats.wind.value = old.wind.value;
    old.mesh.removeFromParent();
    old.dispose();
  }
  scene.add(splats.mesh);
  sky.garden.value = own ? 0 : 1;
  stand(s.pose);
  settle();
}
function stand(p: ScanPose): void {
  scan.pose = p;
  splats.mesh.quaternion.set(...p.rotation);
  splats.mesh.scale.setScalar(p.scale);
  splats.mesh.updateMatrixWorld();
  ground = new SplatGround(scan.ground);
}
const lampAt = new THREE.Vector3(), ballAt = new THREE.Vector3();
/** Finds places for the things on the floor of this scan. */
function settle(): void {
  const c = mine ? turnBy(scan.pose.rotation, splats.center.x, splats.center.y, splats.center.z).map((v) => v * scan.pose.scale) : [0.7, 0.5, 7.2];
  middle.set(c[0], c[1], c[2]);
  const at = mine ? ground.nearestFit(c[0], c[2], 0.24, 5) ?? ground.nearestFit(c[0], c[2], 0.13, 5) : [0.7, 6.85];
  roomy = !!at;
  things.visible = roomy;
  if (at) {
    room.x = at[0];
    room.z = at[1];
    // As much of a round as there is room for.
    let r = 0.3;
    if (mine) for (let q = 0.3; q < 1.8; q += 0.15) {
      let ok = 0;
      for (let a = 0; a < 16; a++) if (ground.fits(at[0] + Math.cos(a * 0.3927) * q, at[1] + Math.sin(a * 0.3927) * q, 0.12)) ok++;
      if (ok < 14) break;
      r = q;
    }
    room.wide = mine ? r : 1.55;
    room.long = mine ? r : 0.9;
    const start = ground.nearestFit(at[0] + (mine ? 0 : 1.2), at[1] + (mine ? 0 : 0.55), 0.24, 2) ?? at;
    drive.place(ground, start[0], start[1], mine ? 0.6 : -1.9);
    const put = (v: THREE.Vector3, x: number, z: number, r2: number): void => {
      const f = ground.nearestFit(x, z, r2, 3) ?? [x, z];
      v.set(f[0], ground.heightAt(f[0], f[1]), f[1]);
    };
    if (mine) {
      put(lampAt, at[0] + room.wide * 0.5 + 0.35, at[1] - 0.2, 0.1);
      put(ballAt, at[0] - room.wide * 0.5 - 0.35, at[1] + 0.15, 0.2);
    } else {
      put(lampAt, -0.95, 5.5, 0.1);
      put(ballAt, 0.75, 6.8, 0.2);
    }
  }
  floorY.value = scan.pose.floor;
  splats.from.value.copy(mine ? splats.center : middle);
  splats.reach.value = mine ? splats.radius * 1.5 : 11;
  if (mine) planRound();
  moveThings();
}
function moveThings(): void {
  lamp.root.position.copy(lampAt);
  ball.position.copy(ballAt).setY(ballAt.y + BALL * 0.97);
  faces = 6;
}
let faces = 6;
const probe = new THREE.PerspectiveCamera();
/** One side of the ball's picture of the place. Without the things, and as the place was caught. */
const kept = { exposure: 1, saturation: 1, thickness: 0, tint: new THREE.Color(), shade: new THREE.Color(), light: new THREE.Color(), dark: 0, w: 1, h: 1, reveal: 1, shadow: 0, blur: 0 };
const lampReach = [0, 0, 0, 0], contactSize = [0, 0, 0, 0];
function catchFace(face: number): void {
  const l = look, k = kept;
  k.exposure = l.exposure.value; k.saturation = l.saturation.value; k.thickness = l.thickness.value; k.dark = day.dark.value; k.reveal = splats.reveal.value; k.shadow = splats.shadowStrength.value; k.blur = splats.blur.value;
  k.tint.copy(l.tint.value); k.shade.copy(l.shade.value); k.light.copy(l.light.value); k.w = splats.pixels.value.x; k.h = splats.pixels.value.y;
  l.exposure.value = l.saturation.value = splats.reveal.value = 1;
  l.thickness.value = day.dark.value = splats.shadowStrength.value = splats.blur.value = 0;
  const opened = sky.open.value;
  sky.open.value = 1;
  l.tint.value.set(1, 1, 1); l.shade.value.set(1, 1, 1); l.light.value.set(1, 1, 1);
  splats.pixels.value.set(CUBE, CUBE);
  splats.asLight.value = sky.asLight.value = 1;
  for (let i = 0; i < 4; i++) { lampReach[i] = splats.lamps[i].reach; contactSize[i] = splats.contacts[i].w; splats.lamps[i].reach = splats.contacts[i].w = 0; }
  things.visible = dust.visible = panes.visible = blossom.visible = flutter.visible = false;
  eyes.position.copy(ball.position);
  eyes.updateMatrixWorld(true);
  if (eyes.coordinateSystem !== renderer.coordinateSystem) {
    eyes.coordinateSystem = renderer.coordinateSystem;
    eyes.updateCoordinateSystem();
    eyes.updateMatrixWorld(true);
  }
  // Drawn in the order that was last sorted: at the start that is the ball's own, later the camera's, which stands close by.
  splats.update(camera, 1e9);
  cube.texture.generateMipmaps = face === 5;
  renderer.setRenderTarget(cube, face);
  renderer.render(scene, eyes.children[face] as THREE.PerspectiveCamera);
  renderer.setRenderTarget(null);
  things.visible = roomy;
  dust.visible = true;
  blossom.visible = flutter.visible = !mine;
  sky.open.value = opened;
  splats.asLight.value = sky.asLight.value = 0;
  for (let i = 0; i < 4; i++) { splats.lamps[i].reach = lampReach[i]; splats.contacts[i].w = contactSize[i]; }
  l.exposure.value = k.exposure; l.saturation.value = k.saturation; l.thickness.value = k.thickness; day.dark.value = k.dark; splats.reveal.value = k.reveal; splats.shadowStrength.value = k.shadow; splats.blur.value = k.blur;
  l.tint.value.copy(k.tint); l.shade.value.copy(k.shade); l.light.value.copy(k.light); splats.pixels.value.set(k.w, k.h);
}

// ---- The picture: display colours in half floats, then glow, a darker rim and fine grain against bands.

// One sample for each pixel, also on Ultra: four would blend every one of the many layers of splats four times, and `last` smooths the edges of solid things.
const target = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0, colorSpace: THREE.NoColorSpace, depthBuffer: true });
const source: N = texture(target.texture, uv()), glow: N = new EnergyBloomNode(source, small ? 4 : 6, 'threshold');
glow.threshold.value = 0.93;
glow.knee.value = 0.25;
glow.maxLuma.value = 3.5;
glow.strength.value = 0.13;
const sharp: N = uniform(1.1);
const last = new THREE.NodeMaterial();
last.depthTest = last.depthWrite = false;
last.fragmentNode = Fn(() => {
  // Many splats lie over each other in every pixel, and more samples would multiply that. So the hard edges of the solid
  // things are smoothed here, along the way they run, and everything soft is made a little crisper instead.
  const px: N = vec2(1).div(pixels).toVar(), at: N = uv(), tap = (x: N): N => (source.sample(at.add(x)) as N).rgb, luma = (c: N): N => dot(c, vec3(0.3, 0.59, 0.11));
  const m: N = tap(vec2(0)).toVar(), nw: N = tap(px.mul(vec2(-0.75, -0.75))).toVar(), ne: N = tap(px.mul(vec2(0.75, -0.75))).toVar(), sw: N = tap(px.mul(vec2(-0.75, 0.75))).toVar(), se: N = tap(px.mul(vec2(0.75, 0.75))).toVar();
  const a: N = luma(nw).toVar(), b: N = luma(ne).toVar(), d: N = luma(sw).toVar(), e: N = luma(se).toVar(), lm: N = luma(m), lo: N = min(min(min(a, b), min(d, e)), lm).toVar(), hi: N = max(max(max(a, b), max(d, e)), lm).toVar();
  const run: N = vec2(d.add(e).sub(a).sub(b), a.add(d).sub(b).sub(e)).toVar(), way: N = clamp(run.div(min(run.x.abs(), run.y.abs()).add(max(a.add(b).add(d).add(e).mul(0.03), 0.008))), -6, 6).mul(px).toVar();
  const near: N = tap(way.mul(-1 / 6)).add(tap(way.mul(1 / 6))).mul(0.5).toVar(), wide: N = near.mul(0.5).add(tap(way.mul(-0.5)).add(tap(way.mul(0.5))).mul(0.25)).toVar(), lw: N = luma(wide);
  const smooth_: N = select(lw.lessThan(lo).or(lw.greaterThan(hi)), near, wide), edge: N = smoothstep(0.1, 0.3, hi.sub(lo)).toVar();
  const crisp: N = m.sub(nw.add(ne).add(sw).add(se).mul(0.25)).mul(sharp).mul(edge.mul(-0.75).add(1));
  const c: N = mix(m, smooth_, edge.mul(0.85)).add(crisp).clamp(min(min(min(nw, ne), min(sw, se)), m).mul(0.97), max(max(max(nw, ne), max(sw, se)), m).mul(1.03).add(0.004)).toVar();
  // The glow alone, without the picture that it comes with.
  c.addAssign((glow as N).rgb.sub(source.rgb).max(0));
  const p: N = uv().sub(0.5), l: N = dot(c, vec3(0.3, 0.59, 0.11));
  // A photograph's curve: a little more contrast, warm lights over cooler darks.
  const s: N = c.clamp(0, 1), curve: N = s.mul(s).mul(float(3).sub(s.mul(2)));
  c.assign(mix(c, curve, 0.2));
  c.mulAssign(mix(vec3(0.97, 0.993, 1.045), vec3(1.01, 1.0, 0.99), smoothstep(0.1, 0.8, l)));
  c.mulAssign(float(1).sub(smoothstep(0.32, 0.95, length(p.mul(vec2(1, 0.92)))).mul(0.42)));
  const grain: N = fract(sin(dot(screenCoordinate.xy.add(fract(time).mul(61)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
  return vec4(c.add(grain.mul(0.012)).clamp(0, 1), 1);
})();
const quad = new THREE.QuadMesh(last);

// ---- Size, and fewer pixels where frames take too long

const budget = { phone: 0.62e6, low: 0.8e6, medium: 1.3e6, high: 2.1e6, ultra: 4.2e6 }[tier];
let scale = 1;
function resize(): void {
  const w = innerWidth, h = innerHeight, ratio = fixedScale || Math.min(devicePixelRatio, Math.sqrt(budget / (w * h))) * scale, W = Math.max(2, Math.round(w * ratio)), H = Math.max(2, Math.round(h * ratio));
  renderer.setSize(W, H, false);
  renderer.domElement.style.width = `${w}px`;
  renderer.domElement.style.height = `${h}px`;
  target.setSize(W, H);
  splats.pixels.value.set(W, H);
  pixels.value.set(W, H);
  camera.aspect = w / h;
  // Upright, the picture is narrow: open it up.
  camera.fov = w < h ? 64 : h < 500 ? 46 : 48;
  center();
}
function center(): void {
  const { left, right, bottom } = lab.insets(), dock = Math.max(bottom, 96);
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, dock * 0.32, innerWidth, innerHeight);
  camera.updateProjectionMatrix();
  ui.style.setProperty('--mid', `${(left + innerWidth - right) / 2}px`);
}
const pace = { slow: 0, seen: 0, mean: 0, from: 1, misses: 0, done: false };
/** Fewer pixels where frames take too long; the old number again where that did not help, as on a phone that saves power. */
function watch(dt: number): void {
  const p = pace;
  if (fixedScale || p.done || document.hidden || dt > 0.4) return;
  p.seen++;
  p.slow += dt;
  if (p.seen < 45) return;
  const mean = p.slow / p.seen;
  p.seen = p.slow = 0;
  if (mean <= (small ? 0.027 : 0.021) || scale <= 0.5) {
    p.mean = 0;
    return;
  }
  if (p.mean && mean > p.mean * 0.95) {
    if (++p.misses === 2) {
      scale = p.from;
      p.done = true;
      resize();
      return;
    }
  } else {
    p.misses = 0;
    p.from = scale;
  }
  p.mean = mean;
  scale = Math.max(0.5, scale * 0.86);
  resize();
}

// ---- Camera

type Mode = 'tour' | 'look' | 'drive';
let mode: Mode = 'tour', tour = 0;
const path = (points: number[][]): THREE.CatmullRomCurve3 => new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), true, 'centripetal');
// Through the gate, along the flowers, round to the tree against the sun; then the house by night, and back to the gate.
const STOPS: [number[], number[]][] = [
  [[1.95, 1.6, 11.1], [0, 0.72, 3.6]], [[2.9, 1.1, 9.0], [0.2, 0.6, 4.6]], [[2.6, 0.7, 6.9], [-0.3, 0.75, 3.9]], [[1.5, 0.8, 5.9], [-1.6, 0.9, 3.2]], [[2.7, 1.1, 5.8], [-3.2, 1.0, 9.4]],
  [[1.2, 1.1, 8.6], [-2.4, 0.75, 6.0]], [[-0.6, 0.75, 9.3], [0.3, 0.8, 4.2]], [[-2.7, 0.95, 8.7], [0.9, 0.85, 4.0]], [[-0.9, 1.25, 10.4], [0.4, 0.8, 3.8]], [[1.1, 1.6, 11.0], [0.2, 0.75, 3.6]],
];
const way = path(STOPS.map((s) => s[0])), aim = path(STOPS.map((s) => s[1])), LAP = 96, DUSK = 43, DAWN = 86;
const eye = new THREE.Vector3(), goal = new THREE.Vector3(), aimed = new THREE.Vector3(0, 1, 0), wantEye = new THREE.Vector3(), wantAim = new THREE.Vector3();
let controls = new OrbitControls(camera, renderer.domElement);
function hold(): void {
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.07, minDistance: 0.25, maxDistance: 30, maxPolarAngle: 1.62, zoomSpeed: 0.7, rotateSpeed: 0.55 });
}
hold();
/** The round through a scan of one's own: how far back to stand on each side, and the part of the circle with a good view. */
const round = { back: new Float32Array(48), mid: 0, half: 4 };
function planRound(): void {
  const far = Math.max(0.6, splats.radius * scan.pose.scale * 0.95), raw = ground.standBack(middle.x, middle.y, middle.z, far, 0.32), n = raw.length, at = (i: number): number => raw[((i % n) + n) % n];
  // A thing seen from all round has no walls to stay inside of.
  if (raw.filter((v) => v === 0).length > n / 2) raw.fill(far);
  const low = raw.map((_, i) => Math.min(at(i - 2), at(i - 1), at(i), at(i + 1), at(i + 2)));
  let best = 0, from = 0;
  const most = Math.max(...low);
  for (let i = 0; i < n; i++) {
    round.back[i] = Math.max(far * 0.25, (low[(i + n - 1) % n] + low[i] * 2 + low[(i + 1) % n]) / 4);
    let long = 0;
    while (long < n && low[(i + long) % n] > most * 0.72) long++;
    if (long > best) { best = long; from = i; }
  }
  round.half = best >= n ? 4 : Math.max(0.2, ((best / 2 - 1) / n) * Math.PI * 2);
  round.mid = ((from + (best - 1) / 2) / n) * Math.PI * 2;
}
function tourAt(t: number): void {
  if (!mine) {
    way.getPoint((t / LAP) % 1, wantEye);
    aim.getPoint((t / LAP) % 1, wantAim);
    return;
  }
  const a = round.half < 3 ? round.mid + round.half * Math.sin((t * 0.075) / round.half) : t * 0.075 + 0.7, n = round.back.length, f = (((a / (Math.PI * 2)) % 1) + 1) % 1 * n, i = Math.floor(f) % n, r = round.back[i] + (round.back[(i + 1) % n] - round.back[i]) * (f - Math.floor(f));
  wantAim.copy(middle);
  wantEye.set(middle.x + Math.sin(a) * r, Math.max(middle.y + r * (0.32 + 0.1 * Math.sin(t * 0.11)), scan.pose.floor + 0.3), middle.z + Math.cos(a) * r);
}
/** `quick` is how closely it follows, for each second. */
function follow(dt: number, quick: number): void {
  const k = 1 - Math.exp(-dt * quick);
  eye.lerp(wantEye, k);
  aimed.lerp(wantAim, k);
}
function moveCamera(dt: number): void {
  if (mode === 'look') {
    controls.update();
    const low = ground.heightAt(camera.position.x, camera.position.z) + 0.12;
    if (camera.position.y < low && Math.abs(scan.pose.floor - low) < 1.5) camera.position.y = low;
    eye.copy(camera.position);
    aimed.copy(controls.target);
    return;
  }
  if (mode === 'tour') {
    tourAt(tour);
    follow(dt, 1.6);
  } else {
    const s = Math.sin(drive.yaw), c = Math.cos(drive.yaw), back = (innerWidth < innerHeight ? 1.45 : 1.2) + Math.abs(drive.speed) * 0.14;
    wantAim.set(drive.x + s * 0.5, drive.y + 0.2, drive.z + c * 0.5);
    // As far behind the car as there is room.
    let d = 0.45;
    while (d < back && ground.isOpen(drive.x - s * d, drive.z - c * d)) d += 0.06;
    wantEye.set(drive.x - s * d, drive.y + 0.56 + (back - d) * 0.4, drive.z - c * d);
    follow(dt, 5);
  }
  camera.position.copy(eye);
  camera.lookAt(aimed);
}
/** Sharp where one looks: on the car, on what the camera turns about, or on what the tour shows. */
function focusLens(dt: number): void {
  const c = camera.position, to = mode === 'drive' ? Math.hypot(drive.x - c.x, drive.y - c.y, drive.z - c.z) : mode === 'look' ? c.distanceTo(controls.target) : c.distanceTo(aimed) * 0.8;
  splats.focus.value = chase(splats.focus.value, Math.max(0.3, to), dt, 3);
  splats.blur.value = lens * (mode === 'drive' ? 2.4 : 1.3) * (small ? 0.7 : 1);
}
function setMode(m: Mode): void {
  if (m === 'drive' && !roomy) return say('There is no floor for the car yet. Turn or scale the scan in the panel.', 5);
  mode = m;
  for (const b of modes) b.classList.toggle('on', b.dataset.mode === m);
  controls.enabled = m === 'look';
  if (m === 'look') {
    // Turn about what is in the middle of the picture, close enough to walk round it.
    goal.copy(aimed).sub(eye);
    controls.target.copy(eye).addScaledVector(goal.normalize(), Math.min(2.6, Math.max(0.8, aimed.distanceTo(eye))));
    controls.update();
  }
  stick.hidden = !(m === 'drive' && touch);
  ui.classList.toggle('driving', m === 'drive');
  drive.gas = drive.steer = 0;
}

// ---- Page

const ui = document.getElementById('scan-ui')!, sayEl = document.getElementById('scan-say')!, stick = document.getElementById('scan-stick')!, knob = stick.firstElementChild as HTMLElement, file = document.getElementById('scan-file') as HTMLInputElement, drop = document.getElementById('scan-drop')!, modes = [...ui.querySelectorAll<HTMLButtonElement>('.modes button')];
let quiet = 0;
function say(text: string, seconds = 6): void {
  clearTimeout(quiet);
  sayEl.textContent = text;
  sayEl.classList.toggle('on', !!text);
  if (seconds) quiet = window.setTimeout(() => sayEl.classList.remove('on'), seconds * 1000);
}
for (const b of modes) b.onclick = () => setMode(b.dataset.mode as Mode);
const drive = new Drive(car, null);
let hourNow = 19, hourWant = 19, gain = 1, warmth = 0, lens = 1, reveal = 0, opening = false, moves = 'lamp', tourDay = true;
const setHour = (h: number): void => { hourWant = h; };
const pick = (h: number) => () => { tourDay = false; lab.set('hour', h); };
const lab = createLab('scans', [
  { kind: 'section', label: 'Light' },
  { kind: 'slider', id: 'hour', label: 'Time of day', min: 5.5, max: 23, step: 0.1, value: 19, unit: ' h', onInput: (v) => { tourDay = tourDay && v === 19; setHour(v); } },
  { kind: 'buttons', buttons: [{ id: 'h1', label: 'Morning', onClick: pick(7.5) }, { id: 'h2', label: 'Noon', onClick: pick(12) }, { id: 'h3', label: 'Evening', onClick: pick(19) }, { id: 'h4', label: 'Night', onClick: pick(21.6) }] },
  { kind: 'slider', id: 'exposure', label: 'Exposure', min: 0.4, max: 2.5, step: 0.05, value: 1, unit: '×', onInput: (v) => (gain = v) },
  { kind: 'slider', id: 'warmth', label: 'Warmth', min: -1, max: 1, step: 0.05, value: 0, onInput: (v) => (warmth = v) },
  { kind: 'slider', id: 'lens', label: 'Lens blur', min: 0, max: 3, step: 0.1, value: 1, unit: '×', onInput: (v) => (lens = v) },
  { kind: 'section', label: 'Place' },
  { kind: 'buttons', buttons: [{ id: 'again', label: 'Gather again', onClick: () => (reveal = 0) }, { id: 'garden', label: 'Back to the garden', onClick: () => void back() }] },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 3, step: 0.1, value: 1, onInput: (v) => (splats.wind.value = v) },
  { kind: 'select', id: 'tap', label: 'A tap on the floor moves', value: 'lamp', options: [{ value: 'lamp', label: 'The lamp' }, { value: 'ball', label: 'The glass ball' }, { value: 'car', label: 'The car' }], onChange: (v) => (moves = v) },
  { kind: 'section', label: 'How your scan stands' },
  { kind: 'buttons', buttons: [{ id: 'flip', label: 'Upside down', onClick: () => void turn(1, 0, 0, Math.PI) }, { id: 'tip', label: 'Tip 90°', onClick: () => void turn(1, 0, 0, Math.PI / 2) }, { id: 'side', label: 'Roll 90°', onClick: () => void turn(0, 0, 1, Math.PI / 2) }] },
  { kind: 'slider', id: 'size', label: 'Size', min: 0.1, max: 5, step: 0.05, value: 1, unit: '×', onInput: (v) => { clearTimeout(sizing); sizing = window.setTimeout(() => void resizeScan(v), 250); } },
], { tier });
let sizing = 0, sized = 1;
lab.setBackend(backend);
new MutationObserver(center).observe(lab.panel, { attributes: true, attributeFilter: ['class'] });

/** Turns the open scan and looks for its floor again. */
async function turn(x: number, y: number, z: number, angle: number): Promise<void> {
  if (!mine) return say('This is for a scan of your own. The garden stands as it should.', 4);
  if (opening) return;
  const s = Math.sin(angle / 2), q = new THREE.Quaternion(x * s, y * s, z * s, Math.cos(angle / 2)).multiply(new THREE.Quaternion(...scan.pose.rotation));
  await stands([q.x, q.y, q.z, q.w], scan.pose.scale);
}
async function resizeScan(v: number): Promise<void> {
  if (mine && !opening && v !== sized) {
    const k = v / sized;
    sized = v;
    await stands(scan.pose.rotation, scan.pose.scale * k);
  }
}
async function stands(rotation: ScanPose['rotation'], size: number): Promise<void> {
  opening = true;
  try {
    // The lowest layer with much in it is the floor.
    const p = scan.cloud.position, ys: number[] = [], c = turnBy(rotation, splats.center.x, splats.center.y, splats.center.z), step = Math.max(1, Math.floor(p.length / 3 / 6000)) * 3;
    for (let i = 0; i < p.length; i += step) if (Math.hypot(p[i] - splats.center.x, p[i + 1] - splats.center.y, p[i + 2] - splats.center.z) < splats.radius * 1.4) ys.push(turnBy(rotation, p[i], p[i + 1], p[i + 2])[1]);
    ys.sort((a, b) => a - b);
    const pose: ScanPose = { rotation, scale: size, floor: (ys[Math.floor(ys.length * 0.06)] ?? 0) * size, middle: [c[0] * size, c[2] * size] };
    scan.ground = await opener.ground(pose);
    stand(pose);
    settle();
    say(roomy ? 'A floor was found.' : 'No floor was found this way up.', 3);
  } catch (e) {
    say(e instanceof Error ? e.message : String(e));
  } finally {
    opening = false;
  }
}
const count = (n: number): string => n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : n.toLocaleString('en');
async function open(f: File): Promise<void> {
  if (opening) return;
  const own = ++job;
  opening = true;
  try {
    say(`Opening ${f.name}…`, 0);
    const s = await opener.open(f, f.name, limits, (step, done) => say(step === 'read' ? `Reading ${f.name}: ${Math.round(done * 100)} %` : step === 'floor' ? 'Looking for the floor…' : 'Sorting it out…', 0));
    sized = 1;
    lab.set('size', 1);
    await swap(s, true);
    say(`${count(s.given)} splats${s.given > s.cloud.count ? `. This device draws the ${count(s.cloud.count)} that matter most` : ''}.${s.cut ? ' The file breaks off early; this is what was in it.' : ''}${roomy ? '' : ' No floor was found: turn it in the panel.'}`, 9);
  } catch (e) {
    if (e !== GONE) say(e instanceof Error ? e.message : String(e), 9);
  } finally {
    if (job === own) opening = false;
    file.value = '';
  }
}
async function back(): Promise<void> {
  if (!mine || opening) return;
  const own = ++job;
  opening = true;
  try {
    say('Back to the garden…', 0);
    await swap(await garden(), false);
    say('', 0);
  } catch (e) {
    if (e !== GONE) say(e instanceof Error ? e.message : String(e));
  } finally {
    if (job === own) opening = false;
  }
}
/** `losses` counts how often the graphics device went away. What was begun before the last time is over: `GONE`. */
let ready = false, job = 0, losses = 0, putting = false, healed: Promise<void> = Promise.resolve();
const GONE = new Error('The graphics device was lost.');
async function swap(s: OpenedScan, own: boolean): Promise<void> {
  await healed;
  const at = losses;
  ready = false;
  putting = true;
  try {
    show(s, own);
    await prepare();
    reveal = tour = 0;
    setMode('tour');
    tourAt(0);
    eye.copy(wantEye);
    aimed.copy(wantAim);
  } catch (e) {
    // A device on its way out can fail here a moment before it says so.
    if (losses === at) await new Promise((r) => setTimeout(r, 300));
    throw losses === at ? e : GONE;
  } finally {
    if (losses === at) {
      ready = true;
      putting = false;
    }
  }
}
document.getElementById('scan-open')!.onclick = () => file.click();
file.onchange = () => { if (file.files?.[0]) void open(file.files[0]); };
let over = 0;
addEventListener('dragenter', (e) => { e.preventDefault(); over++; drop.hidden = false; });
addEventListener('dragleave', () => { if (--over <= 0) { over = 0; drop.hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  over = 0;
  drop.hidden = true;
  if (e.dataTransfer?.files[0]) void open(e.dataTransfer.files[0]);
});

// ---- Hands: keys, a stick, a tap on the floor

const keys = new Set<string>(), DRIVE_KEYS: Record<string, [number, number]> = { KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyA: [0, 1], ArrowLeft: [0, 1], KeyD: [0, -1], ArrowRight: [0, -1] };
addEventListener('keydown', (e) => {
  if (!DRIVE_KEYS[e.code] || e.ctrlKey || e.metaKey || (e.target as HTMLElement).matches?.('input,select')) return;
  e.preventDefault();
  keys.add(e.code);
  if (mode !== 'drive') setMode('drive');
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const base = { x: 0, y: 0 }, bent = { x: 0, y: 0 };
let thumb = -1, downX = 0, downY = 0, downAt = 0, moved = false;
const ray = new THREE.Raycaster(), spot = new THREE.Vector2();
function hands(canvas: HTMLElement): void {
  canvas.addEventListener('pointerdown', (e) => {
    downX = e.clientX;
    downY = e.clientY;
    downAt = e.timeStamp;
    moved = false;
    if (mode === 'drive' && e.pointerType !== 'mouse' && thumb < 0) {
      // The stick comes to the thumb.
      thumb = e.pointerId;
      base.x = e.clientX;
      base.y = e.clientY;
      Object.assign(stick.style, { left: `${base.x}px`, top: `${base.y}px`, bottom: 'auto' });
      canvas.setPointerCapture(e.pointerId);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId === thumb) {
      followThumb(base, e.clientX, e.clientY, 52);
      shapeStick(e.clientX - base.x, e.clientY - base.y, 52, 0.12, 1.4, bent);
      Object.assign(stick.style, { left: `${base.x}px`, top: `${base.y}px` });
      knob.style.transform = `translate(${e.clientX - base.x}px, ${e.clientY - base.y}px)`;
      return;
    }
    if (e.buttons && !moved && Math.hypot(e.clientX - downX, e.clientY - downY) > 7) {
      moved = true;
      if (mode === 'tour') {
        setMode('look');
        // The controls missed the start of this drag: hand it to them.
        canvas.dispatchEvent(new PointerEvent('pointerdown', e));
      }
    }
  });
  const up = (e: PointerEvent): void => {
    if (e.pointerId === thumb) {
      thumb = -1;
      bent.x = bent.y = 0;
      knob.style.transform = '';
      Object.assign(stick.style, { left: '', top: '', bottom: '' });
      return;
    }
    if (e.type === 'pointerup' && !moved && e.timeStamp - downAt < 400 && Math.hypot(e.clientX - downX, e.clientY - downY) < 7) tap(e.clientX, e.clientY);
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', () => { if (mode === 'tour') setMode('look'); }, { passive: true });
}
function tap(x: number, y: number): void {
  if (!ready || !roomy) return;
  spot.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
  ray.setFromCamera(spot, camera);
  const o = ray.ray.origin, d = ray.ray.direction, at = ground.hit(o.x, o.y, o.z, d.x, d.y, d.z);
  if (!at) return;
  const f = ground.nearestFit(at[0], at[2], moves === 'lamp' ? 0.08 : 0.18, 0.6);
  if (!f) return say('There is no room there.', 2);
  const v = moves === 'lamp' ? lampAt : ballAt;
  if (moves === 'car') drive.place(ground, f[0], f[1], drive.yaw);
  else {
    v.set(f[0], ground.heightAt(f[0], f[1]), f[1]);
    if (moves === 'lamp') lamp.root.position.copy(v);
    else moveThings();
  }
}
hands(renderer.domElement);

// ---- One frame

const smooth = (t: number): number => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
const chase = (now: number, to: number, dt: number, per: number): number => now + (to - now) * (1 - Math.exp(-dt * per));
let homeNow = 0, clock = 0, carShade = 1, lampShade = 1, ballShade = 1, frames = 0, sinceShade = 1;
const focus = new THREE.Vector3(), LAMP = new THREE.Color(1, 0.57, 0.28), HEAD = new THREE.Color(1, 0.83, 0.56);
function live(dt: number): void {
  clock += dt;
  time.value = splats.time.value = sky.time.value = clock;
  // The drifting takes its time at first, and the last ones settle softly.
  if (reveal < 1) reveal = Math.min(1, reveal + dt / 6.5);
  splats.reveal.value = reveal < 1 ? reveal * (0.55 + 0.45 * reveal) : 1;
  sky.open.value = smooth((reveal - 0.3) / 0.45);
  if (mode === 'tour') tour += dt * Math.min(1, 0.25 + reveal * 0.75);
  // On the tour the evening goes by once each round.
  let want = hourWant;
  if (mode === 'tour' && tourDay && !mine) {
    const t = tour % LAP;
    want = t < DUSK || t > DAWN ? 19 : 21.15;
  }
  hourNow = chase(hourNow, want, dt, tourDay ? 0.34 : 2.2);
  if (Math.abs(hourNow - want) < 0.004) hourNow = want;
  day.set(hourNow, gain, warmth, mine ? 0 : 1);
  const dark = day.dark.value, here = Math.max(0, Math.min(1, (reveal - 0.62) / 0.2));

  // Who drives.
  if (mode === 'drive') {
    let g = -bent.y, s = -bent.x;
    if (keys.size) for (const k of keys) { g += DRIVE_KEYS[k][0]; s += DRIVE_KEYS[k][1]; }
    drive.gas = Math.max(-1, Math.min(1, g));
    drive.steer = Math.max(-1, Math.min(1, s));
  } else if (reveal > 0.9 && roomy && room.wide > 0.5) drive.auto(room.x, room.z, room.wide, room.long, dt);
  else drive.gas = drive.steer = 0;
  if (roomy) for (let left = Math.min(dt, 0.1); left > 0; left -= 0.02) drive.step(Math.min(left, 0.02));

  // The place throws its shade on the things.
  sinceShade += dt;
  if (sinceShade > 0.05 && roomy) {
    sinceShade = 0;
    const g = ground, y = 0.1;
    carShade = (g.lightFrom(drive.x, drive.y + y, drive.z, SUN.x, SUN.y, SUN.z) + g.lightFrom(drive.x + Math.sin(drive.yaw) * 0.12, drive.y + y, drive.z + Math.cos(drive.yaw) * 0.12, SUN.x, SUN.y, SUN.z)) / 2;
    lampShade = g.lightFrom(lampAt.x, lampAt.y + 0.15, lampAt.z, SUN.x, SUN.y, SUN.z);
    ballShade = g.lightFrom(ballAt.x, ballAt.y + BALL, ballAt.z, SUN.x, SUN.y, SUN.z);
  }
  const soft = 1 - Math.exp(-dt * 9), one = forCar.sun, two = forLamp.sun;
  one.color.copy(day.sun);
  one.intensity += (carShade * here - one.intensity) * soft;
  two.color.copy(day.sun);
  two.intensity += (lampShade * here - two.intensity) * soft;

  // Things come up as their floor settles.
  const grow = here * here * (3 - 2 * here);
  things.visible = roomy && here > 0;
  car.root.scale.setScalar(Math.max(0.001, grow));
  lamp.root.scale.setScalar(Math.max(0.001, grow));
  ball.scale.setScalar(Math.max(0.001, grow));

  // Lamps on the place.
  const flicker = 1 + Math.sin(clock * 11.3) * 0.035 + Math.sin(clock * 23.1 + 1) * 0.03 + Math.sin(clock * 5.7) * 0.03, on = (0.1 + 0.9 * Math.min(1, dark * 1.4)) * here * (roomy ? 1 : 0), a = splats.lamps[0], b = splats.lamps[1], c = splats.lamps[2], d = splats.lamps[3];
  a.position.copy(lampAt).setY(lampAt.y + lamp.high);
  a.color.copy(LAMP).multiplyScalar(1.7 * flicker * on);
  flame.at.value.copy(a.position);
  flame.light.value.copy(LAMP).multiplyScalar(flicker * on * 0.8);
  a.reach = on > 0.02 ? 5.2 : 0;
  lamp.flame.value = flicker * (0.35 + 0.65 * Math.min(1, dark * 1.4));
  lampLight.position.copy(a.position);
  lampLight.intensity = 1.5 * flicker * on;
  const beam = Math.max(0, Math.min(1, (dark - 0.3) * 3)) * here, s = Math.sin(drive.yaw), k = Math.cos(drive.yaw);
  car.lamps.value = beam;
  b.position.set(drive.x + s * 0.21, drive.y + 0.095, drive.z + k * 0.21);
  b.direction.set(s, -0.14, k).normalize();
  b.cone = 0.86;
  b.color.copy(HEAD).multiplyScalar(3.2 * beam);
  b.reach = beam > 0 && roomy ? 7 : 0;
  // A light left on in the house: it shines into the room, and out of the door onto the path.
  // Somebody switches it on when it gets dark.
  homeNow = mine ? 0 : chase(homeNow, dark > 0.42 ? 1 : 0, dt, 5);
  const home = homeNow > 0.01 ? homeNow * here : 0;
  windowsOn.value = home;
  hearth.value = 0.94 + 0.06 * flicker;
  panes.visible = home > 0;
  c.position.set(0.2, 1.9, 0.9);
  c.direction.set(0, -0.1, -1).normalize();
  c.cone = -0.12;
  c.color.setRGB(1, 0.52, 0.19).multiplyScalar(24 * home);
  c.reach = home > 0 ? 8 : 0;
  // The ball gathers the sun into a small bright spot on the floor.
  const bright = ballShade * here * (1 - dark);
  d.cone = -1;
  if (home > 0) {
    // By night there is no sun to gather: the same lamp is the light out of the door.
    d.position.set(0.25, 2.05, 2.35);
    d.direction.set(0.04, -0.62, 1).normalize();
    d.cone = 0.86;
    d.color.setRGB(1, 0.55, 0.2).multiplyScalar(4 * home);
    d.reach = 6.5;
  } else {
    d.position.set(ballAt.x - SUN.x * BALL * 1.75, ballAt.y + 0.07, ballAt.z - SUN.z * BALL * 1.75);
    d.color.copy(day.sun).multiplyScalar(0.13 * bright);
    d.reach = bright > 0.02 && roomy ? 0.24 : 0;
  }

  alive.value = mine ? 0 : here * (1 - dark);
  blossom.visible = flutter.visible = alive.value > 0.01;

  // Shadows, straight and soft.
  const near = splats.contacts, w = roomy ? grow : 0;
  near[0].set(drive.x + s * 0.12, drive.y + 0.03, drive.z + k * 0.12, 0.13 * w);
  near[1].set(drive.x - s * 0.12, drive.y + 0.03, drive.z - k * 0.12, 0.13 * w);
  near[2].set(lampAt.x, lampAt.y + 0.02, lampAt.z, 0.075 * w);
  near[3].set(ballAt.x, ballAt.y + 0.03, ballAt.z, 0.11 * w);
  splats.shadowStrength.value = here * Math.min(1, (day.sun.r + day.sun.g) * 0.4) * 0.92;
  splats.shadowColor.value.setRGB(0.3, 0.35, 0.48);
}
const drawn = { place: 0, all: 0, triangles: 0 };
function render(): void {
  renderer.info.reset();
  if (roomy && things.visible && splats.shadowStrength.value > 0.01) {
    focus.set(drive.x, drive.y, drive.z);
    // The round spot that the shadows cover goes where the camera sees most of the things.
    if (!mine && mode !== 'drive') focus.set(0.4, 0.1, 6.9);
    shadows.render(renderer, focus, splats);
  } else splats.shadowStrength.value = 0;
  if (faces > 0 && ready) catchFace(6 - faces--);
  splats.update(camera, 0.012);
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  quad.render(renderer);
  const i = renderer.info.render as { drawCalls: number; triangles: number };
  drawn.all = i.drawCalls;
  drawn.triangles = i.triangles;
}
/** Everything the graphics card needs before the first picture: also after it was lost, and for another scan. */
async function prepare(step?: (f: number) => void): Promise<void> {
  const at = losses, still = (): void => { if (losses !== at) throw GONE; };
  const sorted = async (from: THREE.Camera): Promise<void> => {
    from.updateMatrixWorld();
    splats.update(from, -1);
    // Until it rests: an order for an older place may still have been on its way.
    for (let i = 0; i < 400 && splats.sorter.busy; i++) await new Promise((r) => setTimeout(r, 10));
  };
  probe.position.copy(ball.position);
  await sorted(probe);
  still();
  const was = things.visible;
  things.visible = dust.visible = blossom.visible = flutter.visible = false;
  renderer.setRenderTarget(cube, 0);
  await renderer.compileAsync(scene, camera);
  still();
  step?.(0.3);
  for (let i = 0; i < 6; i++) catchFace(i);
  faces = 0;
  const generator = new THREE.PMREMGenerator(renderer);
  soft = generator.fromCubemap(cube.texture, soft as never) as THREE.RenderTarget;
  surround.value = soft.texture;
  generator.dispose();
  step?.(0.5);
  await sorted(camera);
  still();
  things.visible = dust.visible = panes.visible = blossom.visible = flutter.visible = true;
  // Also what the camera does not see just now.
  const culled: THREE.Object3D[] = [];
  scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
  renderer.setRenderTarget(target);
  await renderer.compileAsync(scene, camera).finally(() => { for (const o of culled) o.frustumCulled = true; });
  still();
  renderer.setRenderTarget(null);
  step?.(0.85);
  things.visible = was;
  blossom.visible = flutter.visible = !mine;
}
show(scan, false);
lab.apply();
resize();
addEventListener('resize', () => resize());
await loading.step('shaders');
tourAt(0);
eye.copy(wantEye);
aimed.copy(wantAim);
moveCamera(0);
await prepare((f) => loading.set('shaders', f));
await loading.step('warm');
ready = true;
// Once with everything in the picture, so that nothing is made later.
reveal = 1;
live(0);
render();
reveal = Number(params.get('reveal')) || 0;
if (params.has('t')) {
  tour = Number(params.get('t'));
  reveal = 1;
  if (tour % LAP >= DUSK && tour % LAP < DAWN && tourDay) hourNow = 21.15;
  tourAt(tour);
  eye.copy(wantEye);
  aimed.copy(wantAim);
}
if (params.has('hour')) hourNow = hourWant;
live(0);
moveCamera(0);
render();
ui.hidden = false;
setMode((params.get('mode') as Mode) || 'tour');
const pipelines = (): number => (renderer as N)._pipelines?.caches?.size ?? -1;
const madeAtStart = pipelines();
await loading.done();

let then = measuring ? 0 : performance.now(), statAt = 0, stopped = params.has('hold');
function step(dt: number): void {
  live(dt);
  moveCamera(dt);
  focusLens(dt);
  camera.updateMatrixWorld();
  render();
  frames++;
}
const animate = (now: number): void => {
  const dt = (now - then) / 1000;
  then = now;
  if (!ready || stopped) return;
  step(Math.min(0.1, Math.max(0, dt)));
  watch(dt);
  if (now - statAt > 500) {
    statAt = now;
    lab.setStats(`${splats.count.toLocaleString('en')} splats · ${drawn.all} draws · sort ${splats.sorter.took.toFixed(0)} ms${splats.given < scan.given ? ` · of ${count(scan.given)}` : ''}`);
  }
};
const recovery = restoreView('scans', document.body, () => {
  const work = heal();
  healed = work.then(() => {}, () => {});
  return work;
});
async function heal(): Promise<THREE.WebGPURenderer> {
  ready = false;
  losses++;
  const next = await start(), old = renderer;
  old.domElement.replaceWith(next.renderer.domElement);
  controls.dispose();
  renderer = next.renderer;
  backend = next.name;
  lab.setBackend(backend);
  const target_ = controls.target.clone();
  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(target_);
  controls.enabled = mode === 'look';
  hold();
  hands(renderer.domElement);
  resize();
  try {
    old.dispose();
  } catch {
    /* It has already gone. */
  }
  await prepare();
  if (putting) {
    // Lost while a scan was being put up. It is up now; what waited for the old device may wait for ever.
    putting = opening = false;
    job++;
    reveal = tour = 0;
    say('', 0);
  }
  // One picture behind the cover: shadow, glow and the last step get their programs too.
  render();
  ready = true;
  await renderer.setAnimationLoop(animate);
  return renderer;
}
lost = () => { ready = false; };
recovery.watch(renderer);
if (measuring) meter({ renderer })!(animate);
else await renderer.setAnimationLoop(animate);
if (scan.given > scan.cloud.count) say(`The garden has ${count(scan.given)} splats. This device draws the ${count(scan.cloud.count)} that matter most.`, 7);
Object.assign(window, {
  done: true,
  __fresnel: { stats: () => ({ frames, draws: drawn.all, triangles: drawn.triangles, splats: splats.count, given: scan.given, sorts: splats.sorter.sorts, sortMs: splats.sorter.took, worker: splats.sorter.inWorker, pipelines: pipelines(), madeAtStart, backend, tier, size: [target.width, target.height], roomy, mode, x: drive.x, z: drive.z }) },
  __scans: {
    /** `n` steps, and a picture of the last. */
    step: (dt: number, n = 1) => { stopped = true; for (let i = 1; i < n; i++) { live(dt); moveCamera(dt); } step(dt); }, live, open, back, drive, setMode, lab, camera, eye, aimed,
    /** For pictures: a camera held still. */
    from(e: number[], a: number[], hour = hourNow) { stopped = true; hourNow = hourWant = hour; tourDay = false; mode = 'tour'; reveal = 1; live(0); camera.position.set(e[0], e[1], e[2]); camera.lookAt(a[0], a[1], a[2]); camera.updateMatrixWorld(); render(); },
    get renderer() { return renderer; }, get splats() { return splats; }, get ground() { return ground; }, get scan() { return scan; },
  },
});
