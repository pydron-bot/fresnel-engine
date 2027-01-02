import { measuring, meter } from '../compare/measure';
/**
 * Feature page: open water (`OpenWaterPro`, `fresnel-engine/experimental`). A bay with a beach, and a tour of it: a
 * trawler in the swell, a boat and its wake, the surf, and down to a wreck. It goes by itself until somebody touches it.
 * URL: `?place=sea|boat|beach|below`, `?water=plain`, `?hour=`, `?sea=`, `?kind=`, `?wind=`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { WaterTypeName } from 'fresnel-engine/experimental';
import { CALM_MIRROR_MAX_STATE, WaterOnLens, WaterSpecks } from 'fresnel-engine/experimental';
import { BuoyantHull } from 'fresnel-engine/vehicles';
import { backendFromUrl, bindViewportResize, createAgxGradeUniforms, EngineLoop, inSteps, RendererRecovery, recoveryStores, tierFromUrlOrDevice, yieldToPaint } from '../../../src/index';
import { agxGradeNode, CloudSheet, createWorldQuery, FoamField, GamePipeline, GameSky } from '../../../src/webgpu';
import { compileAhead } from '../../../src/webgpu/core/compileAhead';
import { gpuIdle } from '../../../src/webgpu/core/gpuIdle';
import { seaTextureSteps } from '../../../src/webgpu/water/stormSea';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';
import { BUOYS, SIZE } from './bay';
import { Models } from './models';
import { PLACES, type Movers, type Place, type PlaceId, type View } from './places';
import { Afloat, AMOUNTS, buildings, Dolphins, ground, life, prebakeCoastAsync, sea, sliceRest, treesAsync, uBelow, uSkyLight, uSun, uSunLight, uTime, WIND } from './scenery';

const load = startLoading('open-water', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders, STAGE.warm]);
const params = new URLSearchParams(location.search), tier = tierFromUrlOrDevice(), n = AMOUNTS[tier], still = params.has('still');

// ---- The graphics card may go (iOS takes it back from a page in the background): start again where the visitor was.
let loop: EngineLoop | null = null;
const recovery = new RendererRecovery({
  key: 'open-water-recovery', stores: recoveryStores(),
  stop: () => loop?.stop(),
  keep: () => history.replaceState(null, '', `${location.pathname}?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(location.search)), ...(touring ? {} : { place: place.id }) })}`),
  cover: () => cover('Starting the graphics again…'),
  restore: () => location.reload(),
  giveUp: () => cover('The graphics stopped twice in a row. Tap to try once more.', () => recovery.retry()),
});
function cover(text: string, tap?: () => void): void {
  const b = document.createElement('button');
  b.style.cssText = 'position:fixed;inset:0;z-index:99;border:0;background:#06131c;color:#e6f2f7;font:600 17px system-ui,sans-serif;padding:24px';
  b.textContent = text;
  if (tap) b.onclick = tap;
  document.body.append(b);
}
const lost = (why: string): void => {
  if (document.getElementById('lab-loader')) load.fail(why);
  else recovery.lost(why);
};

await load.step('renderer');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.5, 1750);
const grade = createAgxGradeUniforms({ exposure: 0.3, contrast: 1.16, saturation: 1.3, darkSaturation: 1.1, violetShadows: 0, roseHighlights: 0.15, pinkMids: 0 });
/** Clear daylight is a little cooler than the eye expects from a screen; a low sun stays as it is. */
const balance = uniform(new THREE.Vector4(1, 1, 1, 1));
const lens = new WaterOnLens({ glass: camera.near, bend: n.clouds });
const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  tier, backend: backendFromUrl(), maxPixelRatioByTier: { [tier]: n.pixelRatio }, bloomStrength: 0.07, toneMapNode: (hdr) => agxGradeNode(hdr.mul(balance), grade), waterline: lens.line, waterKind: lens.kind,
  world: createWorldQuery({ waterY: 0 }), settings: { lens: false, contactShadows: false, horizonHaze: true }, governor: { enabled: !still, targetMs: n.clouds ? 1000 / 60 : 1000 / 30 }, onFatal: lost, onLost: lost,
});
pipeline.addPostEffect('water on the lens', lens.effect);
const canvas = pipeline.renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('assets');
const counted = load.trackDownloads(), models = new Models();
await models.load();
counted();

await load.step('scene');
const sky = new GameSky(scene, pipeline, { hour: PLACES[0].hour, clouds: n.clouds, cloudCoverage: 0.4, shadowMapSize: n.shadow, shadowHalfSpan: n.shadowSpan, envSource: 'atmosphere', latitude: 46, date: '2026-09-18' });
// Sun and sky as far apart as on a clear day.
sky.sunIntensity = 3;
sky.horizonHaze = 0.25;
if (sky.cloudSystem) sky.cloudSystem.quality.block = 2;
const sheet = n.clouds ? null : new CloudSheet({ radius: 1550 });
if (sheet) {
  scene.add(sheet.mesh);
  pipeline.hideFromPrePass(sheet.mesh);
}
ground(scene, n);
await yieldToPaint();
buildings(scene, models, n);
life(scene, n);
await yieldToPaint();
const wood = await treesAsync(scene, pipeline.renderer, n);
await yieldToPaint();

// The new water, and the sea as it was, to compare. Same waves, same clock, one shared coast bake.
const canMirror = (tier === 'high' || tier === 'ultra') && pipeline.isWebGPU;
await inSteps(seaTextureSteps(), sliceRest(40));
const prebakedCoast = await prebakeCoastAsync(n.coast, 40);
const foam = new FoamField({ span: 170, resolution: n.foam });
const water = sea(pipeline.renderer, tier, n, foam, false, canMirror, prebakedCoast), plain = sea(pipeline.renderer, tier, n, foam, true, false, prebakedCoast);
plain.sea.setColors(0x06324a, 0x1f8f96, 0xb9ab84);
scene.add(water.group, plain.group);
const specks = new WaterSpecks(n.specks);
scene.add(specks.mesh);
if (water.spray) pipeline.hideFromPrePass(water.spray.mesh);
pipeline.hideFromPrePass(specks.mesh);

// ---- What floats.
const trawler = new Afloat(models.one('trawler'), 335, 40, 2.6, 13, 4.6, 0.5, 1.5);
const boatModel = models.one('boat'), radar = models.one('boat_radar', false), lamp = models.one('boat_light', false);
radar.position.set(0, 3.06, -2.31);
lamp.position.set(0, 2.72, 0.95);
boatModel.add(radar, lamp);
const hull = new BuoyantHull(), buoys = BUOYS.map((b) => new Afloat(models.one(b.name, false), b.x, b.z, b.yaw ?? 0, 1.8, 1.8, 0.1, 0.6));
const dolphins = new Dolphins(models.get('dolphin').paint!, models.skins.paint, n.clouds ? 3 : 2);
scene.add(trawler.object, boatModel, dolphins.mesh, ...buoys.map((b) => b.object));
const seaAt = { heightAt: (x: number, z: number) => water.sea.heightAt(x, z) }, wind = { x: 0, z: -4 }, helm = { throttle: 0.72, steer: 0 };
hull.place(96, 0, 252, 0);

/** She goes round and round in the mouth of the bay. */
function steer(dt: number): void {
  const cx = 22, cz = 268, dx = hull.position.x - cx, dz = hull.position.z - cz, r = Math.hypot(dx, dz) || 1;
  const want = Math.atan2(dz / r - (dx / r) * (r - 74) * 0.05, -dx / r - (dz / r) * (r - 74) * 0.05), off = Math.atan2(Math.sin(want - hull.yaw), Math.cos(want - hull.yaw));
  helm.steer = Math.max(-1, Math.min(1, -off * 1.8));
  hull.update(dt, helm, seaAt, wind);
  if (hull.slam && hull.slam.speed > 2.4) water.spray?.burst(hull.slam.x, water.heightAt(hull.slam.x, hull.slam.z) + 0.1, hull.slam.z, Math.sin(hull.yaw), Math.cos(hull.yaw), 7, Math.min(1.1, hull.slam.speed * 0.16));
}

// ---- The places, and the visitor's own choices on top.
let place: Place = PLACES.find((p) => p.id === params.get('place')) ?? PLACES[0], since = 0, touring = !params.has('place'), next: Place | null = null, dark = 1;
let hour = NaN, state = NaN, kind = '', turn = 0, tilt = 0, zoom = 1, turnTo = 0, tiltTo = 0, zoomTo = 1, fps = 60;
const view: View = { eye: new THREE.Vector3(), at: new THREE.Vector3(), wide: 0.5 };
const movers: Movers = { boat: { x: 0, y: 0, z: 0, yaw: 0 }, trawler: { x: trawler.x, y: 0, z: trawler.z }, heightAt: (x, z) => water.heightAt(x, z) };

const HOURS = { dawn: 6.6, morning: 9, noon: 12, golden: 17.35, dusk: 18.35, night: 21.5 };
const SEAS = { calm: 0.04, breeze: 0.3, rough: 0.62, storm: 1 };
const startPlain = params.get('water') === 'plain';
const startBelow = place.id === 'below';
const startNeedsMirror = canMirror && !startPlain && place.sea < CALM_MIRROR_MAX_STATE;
let mirrorWarmed = false;
let othersReady = false;
let deferredReady: Promise<void> = Promise.resolve();
let waterSwitchGen = 0;
const applyWaterVisibility = (useNew: boolean): void => {
  water.group.visible = useNew;
  plain.group.visible = !useNew;
};
const measure = meter(pipeline);
const lab = createLab('open-water', [
  { kind: 'select', id: 'water', label: 'Water', value: 'new', options: [{ value: 'new', label: 'New' }, { value: 'plain', label: 'As it was' }], onChange: (v) => {
    const useNew = v === 'new';
    const needsDeferred = !othersReady && (startPlain ? useNew : !useNew);
    const gen = ++waterSwitchGen;
    if (!needsDeferred) {
      applyWaterVisibility(useNew);
      return;
    }
    dark = 1;
    shade.style.opacity = '1';
    shade.style.visibility = 'visible';
    void deferredReady.then(() => {
      if (gen === waterSwitchGen) applyWaterVisibility(useNew);
    });
  } },
  ...(canMirror ? [{ kind: 'toggle' as const, id: 'reflect', label: 'Reflections', value: true, onChange: (v: boolean) => { water.setMirror(v); } }] : []),
  { kind: 'select', id: 'hour', label: 'Time of day', value: 'place', options: [{ value: 'place', label: 'Each place its own' }, { value: 'dawn', label: 'Sunrise' }, { value: 'morning', label: 'Morning' }, { value: 'noon', label: 'Noon' }, { value: 'golden', label: 'Late afternoon' }, { value: 'dusk', label: 'Sunset' }, { value: 'night', label: 'Night' }], onChange: (v) => { hour = HOURS[v as keyof typeof HOURS] ?? NaN; settle(); } },
  { kind: 'select', id: 'sea', label: 'Sea', value: 'place', options: [{ value: 'place', label: 'Each place its own' }, { value: 'calm', label: 'Calm' }, { value: 'breeze', label: 'Breeze' }, { value: 'rough', label: 'Rough' }, { value: 'storm', label: 'Storm' }], onChange: (v) => { state = SEAS[v as keyof typeof SEAS] ?? NaN; settle(3); } },
  { kind: 'select', id: 'kind', label: 'Kind of water', value: 'place', options: [{ value: 'place', label: 'Each place its own' }, { value: 'lagoon', label: 'Clear lagoon' }, { value: 'openOcean', label: 'Deep blue' }, { value: 'harbour', label: 'Harbour' }, { value: 'murkyCoast', label: 'Murky green' }], onChange: (v) => { kind = v === 'place' ? '' : v; settle(); } },
  { kind: 'slider', id: 'wind', label: 'Wind turned by', min: -60, max: 60, step: 5, value: 0, unit: '°', onInput: () => settle(2) },
], { tier });
lab.setBackend(pipeline.backendName);

/** Make the weather what it should be here, at once or over some seconds. */
function settle(ease = 0): void {
  if (!lab) return;
  const s = Number.isNaN(state) ? place.sea : state, windAngle = WIND + (lab.get('wind') as number);
  for (const w of [water, plain]) w.setEnvironment({ windSpeed: s * 25, windAngle }, ease);
  if (!ease) water.sea.state = plain.sea.state = s;
  sky.hour = Number.isNaN(hour) ? place.hour : hour;
  water.setWaterType((kind || place.water) as WaterTypeName);
  lens.setWaterType((kind || place.water) as WaterTypeName);
}
/** Through a short dark, so that the light may change. */
function go(to: Place): void {
  if (to !== place || since > 1) next = to;
  mark();
}
function arrive(): void {
  place = next ?? place;
  next = null;
  since = 0;
  lens.dry();
  turn = tilt = turnTo = tiltTo = 0;
  zoom = zoomTo = 1;
  settle();
  if (place.id === 'boat') before(7);
  mark();
}

// ---- In reach of a thumb: the places, and what is to be seen there.
const css = document.createElement('style');
css.textContent = `
#ow{position:fixed;left:0;right:0;bottom:calc(12px + env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:center;gap:9px;z-index:5;pointer-events:none;font-family:system-ui,sans-serif}
#ow p{margin:0 14px;max-width:560px;text-align:center;color:#f2f8fa;font-size:14.5px;line-height:1.4;text-shadow:0 1px 3px #0009,0 0 14px #0007;transition:opacity .4s}
#ow div{display:flex;gap:6px;pointer-events:auto;padding:5px;border-radius:999px;background:#07141db8;max-width:calc(100vw - 16px);box-sizing:border-box}
#ow button{position:relative;overflow:hidden;min-height:44px;padding:0 15px;border:0;border-radius:999px;background:transparent;color:#dcebf0;font:600 14.5px system-ui,sans-serif;white-space:nowrap;cursor:pointer}
#ow button.on{background:#e9f5f7;color:#0a2430}
#ow button i{position:absolute;left:0;bottom:0;height:3px;width:100%;background:#17a3a8;transform-origin:left;transform:scaleX(0)}
#ow button:focus-visible{outline:2px solid #7fe3ea;outline-offset:-2px}
#ow-dark{position:fixed;inset:0;background:#02090e;pointer-events:none;z-index:3}
@media(max-width:480px){#ow button{min-width:44px;padding:0 clamp(2px,calc(7vw - 21px),10px);font-size:clamp(12px,3.4vw,13.5px);white-space:normal}#ow p{font-size:13.5px}#ow div{gap:2px}}
@media(max-height:480px){#ow p{display:none}}`;
const bar = document.createElement('div'), says = document.createElement('p'), row = document.createElement('div'), shade = document.createElement('div');
bar.id = 'ow';
shade.id = 'ow-dark';
row.setAttribute('role', 'group');
row.setAttribute('aria-label', 'Places');
const button = (label: string, on: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.onclick = on;
  row.append(b);
  return b;
};
const buttons = PLACES.map((p) => button(p.label, () => {
  touring = false;
  go(p);
}));
const bars = buttons.map((b) => b.appendChild(document.createElement('i')));
const tour = button('Tour', () => {
  touring = !touring;
  if (touring) go(PLACES[(PLACES.indexOf(place) + 1) % PLACES.length]);
  mark();
});
addEventListener('keydown', (ev) => {
  const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyT'].indexOf(ev.code);
  if (i >= 0 && !ev.repeat && !(ev.target as HTMLElement | null)?.closest?.('input,select')) (buttons[i] ?? tour).click();
});
bar.append(says, row);
document.head.append(css);
document.body.append(shade, bar);
function mark(): void {
  const to = next ?? place;
  PLACES.forEach((p, i) => {
    buttons[i].classList.toggle('on', p === to);
    buttons[i].setAttribute('aria-pressed', String(p === to));
    if (!touring) bars[i].style.transform = 'scaleX(0)';
  });
  tour.classList.toggle('on', touring);
  tour.setAttribute('aria-pressed', String(touring));
  says.textContent = to.says;
}

// ---- Drag looks around, two fingers or the wheel go nearer. Either ends the tour.
const fingers = new Map<number, { x: number; y: number }>();
const closer = (by: number): void => {
  zoomTo = Math.min(2.2, Math.max(0.45, zoomTo * by));
  touring = false;
  mark();
};
canvas.addEventListener('pointerdown', (ev) => {
  fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  canvas.setPointerCapture(ev.pointerId);
});
canvas.addEventListener('pointermove', (ev) => {
  const f = fingers.get(ev.pointerId);
  if (!f) return;
  const other = [...fingers].find(([id]) => id !== ev.pointerId)?.[1];
  if (other) closer(Math.hypot(f.x - other.x, f.y - other.y) / Math.max(1, Math.hypot(ev.clientX - other.x, ev.clientY - other.y)));
  else {
    turnTo -= (ev.clientX - f.x) * 0.005;
    tiltTo = Math.min(1.1, Math.max(-0.6, tiltTo + (ev.clientY - f.y) * 0.004));
  }
  if (touring) {
    touring = false;
    mark();
  }
  f.x = ev.clientX;
  f.y = ev.clientY;
});
for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, (ev) => fingers.delete(ev.pointerId));
canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  closer(Math.exp(ev.deltaY * 0.001));
}, { passive: false });

// ---- One frame.
let width = innerWidth, height = innerHeight, left = 0, shift = -1, foot = 0, lift = 0;
bindViewportResize(canvas, (w, h) => {
  width = w;
  height = h;
});
const smooth = THREE.MathUtils.smoothstep, offset = new THREE.Vector3(), ball = new THREE.Spherical(), key = new THREE.Color(), light = { sunDir: sky.lightDir, sunColor: key, horizon: sky.skyHorizon, zenith: sky.skyZenith }, speckLight = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
const wake = { x: 0, z: 0, yaw: 0, speed: 0, length: hull.spec.length, beam: hull.spec.beam }, churn = { ...wake, thrust: 0 }, look = { season: 'Summer' as const, sunDir: sky.lightDir, sunColor: sky.sunColor, windAnim: true, snow: 0, wetness: 0, sssStrength: 0.7, gameBudget: true, crossFadeMode: 'cut' as const, lodBias: n.clouds ? 1.2 : 0.7 }, NOBODY = new THREE.Vector4(), under = { underwater: 0, underwaterDepth: 0 };
const eye = { open: 1 };
let treesWait = 0;
const treesTurn = new THREE.Quaternion(0, 0, 0, 0);

function aim(dt: number): void {
  place.look(since, movers, view);
  const k = 1 - Math.exp(-dt * 9);
  turn += (turnTo - turn) * k;
  tilt += (tiltTo - tilt) * k;
  zoom += (zoomTo - zoom) * k;
  // Round what is looked at; at the surface and below, the head turns instead.
  const below = place.id === 'below';
  offset.copy(below ? view.at : view.eye).sub(below ? view.eye : view.at);
  ball.setFromVector3(offset);
  ball.theta += turn;
  ball.phi = Math.min(3, Math.max(0.12, ball.phi + (below ? tilt : -tilt)));
  if (!below) ball.radius *= zoom;
  offset.setFromSpherical(ball);
  if (below) view.at.copy(view.eye).add(offset);
  else {
    view.eye.copy(view.at).add(offset);
    view.eye.y = Math.max(view.eye.y, water.heightAt(view.eye.x, view.eye.z) + 1.15);
  }
  camera.position.copy(view.eye);
  // A tall screen sees more up and down, so that the subject still fits across.
  const aspect = width / height, tall = Math.tan(THREE.MathUtils.degToRad(21)) * (aspect < 1.5 ? 1 + (1.5 / aspect - 1) * view.wide : 1);
  camera.fov = Math.min(78, THREE.MathUtils.radToDeg(Math.atan(tall)) * 2) * (below ? Math.max(0.6, Math.min(1.25, zoom)) : 1);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  camera.lookAt(view.at);
  // The panel covers the left: look a little that way, so that the subject stands in the middle of what is left.
  shift = shift < 0 ? left : shift + (left - shift) * k;
  // On a phone it comes up from below: look down, and the subject stands above it.
  lift += (foot - lift) * k;
  if (lift > 0.5) camera.rotateX(-Math.atan((lift / height) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))));
  if (shift > 0.5) camera.rotateOnWorldAxis(UP, Math.atan((shift / width) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect));
  camera.updateMatrixWorld();
}

/** What moves by itself. */
function move(dt: number, alpha: number): void {
  hull.interpolate(alpha);
  boatModel.position.copy(hull.renderPosition);
  boatModel.quaternion.copy(hull.renderQuaternion);
  radar.rotation.y += dt * 2.4;
  const b = movers.boat, p = hull.renderPosition;
  b.x = p.x;
  b.y = p.y;
  b.z = p.z;
  b.yaw = hull.renderYaw;
  trawler.update(dt, seaAt.heightAt);
  movers.trawler.y = trawler.object.position.y;
  for (const o of buoys) o.update(dt, movers.heightAt);
}
/** The water, and what stirs it; `drawn` false only counts the time. */
function live(dt: number, drawn: boolean): void {
  // The water. The wake only where the boat is to be seen.
  const close = place.id === 'boat' || camera.position.distanceToSquared(hull.renderPosition) < 260 * 260;
  wake.x = churn.x = hull.renderPosition.x;
  wake.z = churn.z = hull.renderPosition.z;
  wake.yaw = churn.yaw = hull.renderYaw;
  wake.speed = churn.speed = close ? hull.speed * Math.min(1, hull.wet * 1.4) : 0;
  water.update(drawn ? pipeline.renderer : null, dt, camera, wake);
  plain.sea.time = water.sea.time;
  plain.update(null, 0, camera, null);
  if (close) {
    churn.thrust = hull.propWet ? Math.abs(hull.power) : 0;
    foam.wake(churn, dt);
    dolphins.update(water.sea.time, movers.boat, seaAt.heightAt);
    for (const p of dolphins.splashes) if (p) {
      foam.splash(p.x, p.z, 1.3, 0.8);
      water.spray?.burst(p.x, seaAt.heightAt(p.x, p.z), p.z, Math.sin(hull.yaw), Math.cos(hull.yaw), 5, 0.42);
    }
  }
  dolphins.mesh.visible = close;
  foam.update(dt, hull.renderPosition.x, hull.renderPosition.z);
}
/** Advance the water/foam/dolphins for `before`: skip redundant KelvinWakeField overwrites until the final tick. */
function stepBefore(dt: number, updateWake: boolean): void {
  for (let i = 0; i < 4; i++) steer(1 / 60);
  move(dt, 1);
  if (updateWake) {
    live(dt, false);
    return;
  }
  const close = place.id === 'boat' || camera.position.distanceToSquared(hull.renderPosition) < 260 * 260;
  water.sea.update(dt, camera.position);
  water.spray?.update(dt, water.sea.time, water.sea.state);
  plain.sea.time = water.sea.time;
  plain.update(null, 0, camera, null);
  if (close) {
    churn.x = hull.renderPosition.x;
    churn.z = hull.renderPosition.z;
    churn.yaw = hull.renderYaw;
    churn.speed = hull.speed * Math.min(1, hull.wet * 1.4);
    churn.thrust = hull.propWet ? Math.abs(hull.power) : 0;
    foam.wake(churn, dt);
    dolphins.update(water.sea.time, movers.boat, seaAt.heightAt);
    for (const p of dolphins.splashes) if (p) {
      foam.splash(p.x, p.z, 1.3, 0.8);
      water.spray?.burst(p.x, seaAt.heightAt(p.x, p.z), p.z, Math.sin(hull.yaw), Math.cos(hull.yaw), 5, 0.42);
    }
  }
  dolphins.mesh.visible = close;
  foam.update(dt, hull.renderPosition.x, hull.renderPosition.z);
}
/** The boat has been here for a while: its wake lies behind it. */
function before(seconds: number): void {
  const dt = 1 / 15, ticks = Math.ceil(seconds / dt);
  for (let i = 0; i < ticks; i++) stepBefore(dt, i === ticks - 1);
}
/** Same as {@link before}, sliced with yields so startup never stalls the main thread. */
async function beforeAsync(seconds: number, budgetMs = 40): Promise<void> {
  const dt = 1 / 15, ticks = Math.ceil(seconds / dt), rest = sliceRest(budgetMs);
  for (let i = 0; i < ticks; i++) {
    stepBefore(dt, i === ticks - 1);
    if (i + 1 < ticks) {
      const wait = rest();
      if (wait) await wait;
    }
  }
}

function frame(dt: number, alpha: number): void {
  since += dt;
  if (touring && !next && since > place.stay && othersReady) go(PLACES[(PLACES.indexOf(place) + 1) % PLACES.length]);
  if (next) {
    dark = Math.min(1, dark + dt * 3.2);
    if (dark === 1) arrive();
  } else dark = Math.max(0, dark - dt * 1.6);
  uTime.value += dt;

  move(dt, alpha);
  aim(dt);

  // The sky, and an eye that opens as it darkens.
  const s = water.sea.state;
  sky.cloudCoverage = Math.min(0.92, place.clouds + Math.max(0, s - place.sea) * 0.7);
  sky.wind = 0.35 + s * 1.2;
  sky.update(camera.position, dt);
  const h = sky.skyHorizon, night = smooth(sky.night, 0.1, 0.9);
  // (Under water it opens further.)
  const day = smooth(sky.sunDir.y, 0.15, 0.5);
  balance.value.set(1 - day * 0.12, 1 + day * 0.01, 1 + day * 0.06, 1);
  grade.setExposure((place.open * eye.open * (1 + 0.35 * smooth(lens.depth, 0.5, 2.5))) / (1 + 1.1 * (h.r * 0.2126 + h.g * 0.7152 + h.b * 0.0722)));
  key.copy(sky.sun.color).multiplyScalar(sky.sun.intensity * 0.155);
  for (const w of [water, plain]) {
    w.setLighting(light);
    w.sea.setFog(h);
  }
  if (sheet) {
    sheet.coverage = sky.cloudCoverage + 0.05;
    sheet.setLighting(light);
    sheet.update(dt, camera.position, 0, -6 - s * 10);
  }
  models.lit.value = Math.max(night, smooth(sky.sunDir.y, 0.12, -0.02));

  live(dt, true);
  // Under it.
  lens.update(dt, water.sea.time, camera, movers.heightAt, 1 - night * 0.85);
  const down = lens.under > 0;
  uBelow.value = lens.depth > 0 ? 1 / lens.kind.value.w : 0;
  uSun.value.copy(sky.lightDir);
  uSunLight.value.copy(key).multiplyScalar(0.8);
  uSkyLight.value.copy(sky.skyHorizon).lerp(sky.skyZenith, 0.5).multiplyScalar(0.9);
  specks.update(water.sea.time, down, camera.position.y + lens.depth, speckLight.copy(uSkyLight.value).add(uSunLight.value));
  under.underwater = lens.under;
  under.underwaterDepth = lens.depth;

  treesWait -= dt;
  wood.wind.update(dt, uTime.value, 0.6 + s, camera, NOBODY);
  // (At once when the view has turned or jumped: what stood outside the picture is not in the lists.)
  if (treesWait <= 0 || Math.abs(camera.quaternion.dot(treesTurn)) < 0.9998) {
    treesTurn.copy(camera.quaternion);
    treesWait = 0.15;
    wood.system.update(camera, look);
  }
  if (canMirror && water.group.visible) water.renderMirror(pipeline.renderer, scene, camera, { hide: [plain.group, specks.mesh] });
  pipeline.render(dt, undefined, under);
}

let told = 0, frames = 0;
function show(dt: number, alpha: number, ms: number): void {
  if (pipeline.failed) return;
  frames++;
  frame(dt, alpha);
  shade.style.opacity = String(dark);
  shade.style.visibility = dark > 0 ? 'visible' : 'hidden';
  if (touring) bars[PLACES.indexOf(place)].style.transform = `scaleX(${next ? 0 : Math.min(1, since / place.stay).toFixed(3)})`;
  fps = 1000 / Math.max(1, ms);
  if ((told -= dt) > 0) return;
  told = 0.4;
  const covered = lab.insets();
  left = covered.left > width * 0.5 ? 0 : covered.left;
  foot = covered.bottom > height * 0.3 ? covered.bottom * 0.7 : 0;
  bar.style.left = `${left}px`;
  lab.setStats(`${fps.toFixed(0)} fps · ${pipeline.stats.draws} draws · ${(pipeline.stats.triangles / 1000).toFixed(0)}k triangles`);
}

lab.addOverlay(bar);
lab.apply();
settle();
mark();
// A few seconds of sea, so that the boat is under way and has a wake (sliced so load never blocks).
await beforeAsync(9, 40);
await load.step('shaders');
// Pace the sky's PMREM light bake and flush it before compiling shaders so neither piles behind the other.
await sky.prepareEnvironment(yieldToPaint);
await gpuIdle(pipeline.renderer);
// Prepare only the opening sea and place before opening; warm the other sea, spray, specks and calm mirror behind the picture.
applyWaterVisibility(!startPlain);
specks.mesh.visible = startBelow;
await pipeline.prewarm({ onProgress: load.prewarmProgress, includeHidden: false, batches: 2, frames: 1, sliceMs: 40 });
frame(1 / 60, 1);
if (startNeedsMirror) {
  water.renderMirror(pipeline.renderer, scene, camera, { hide: [plain.group, specks.mesh], force: true });
  mirrorWarmed = true;
}
dark = 1;
since = 0;
loop = new EngineLoop({ fixedStep: 1 / 60, onFixedUpdate: steer, onRender: show });
if (measure) measure(ms=>loop!.step(ms));
else if (!still) loop.start();
else show(1 / 60, 1, 16);
void load.done();

// Warm the inactive sea, spray, underwater specks and deferred calm mirror behind the opening picture (well inside the 12 s stay).
deferredReady = (async () => {
  await new Promise<void>((res) => setTimeout(res, 0));
  if (pipeline.failed) return;
  if (canMirror && !mirrorWarmed) {
    await compileAhead(pipeline.renderer, () => {
      water.renderMirror(pipeline.renderer, scene, camera, { hide: [plain.group, specks.mesh], force: true });
    });
    mirrorWarmed = true;
  }
  const deferred: THREE.Object3D[] = [startPlain ? water.group : plain.group];
  if (water.spray) deferred.push(water.spray.mesh);
  if (!startBelow) deferred.push(specks.mesh);
  await pipeline.warmObjects(deferred);
  othersReady = true;
})().catch((err) => {
  console.warn('[open-water] background warm failed:', err);
  othersReady = true;
});

// For scripts that look at the page. (Some passes are drawn once a browser frame, so each picture waits for its own.)
const drawn = (dt: number): Promise<void> => new Promise((done) => requestAnimationFrame(() => {
  show(dt, 1, 16);
  done();
}));
const forScripts = {
  ready: true, tier, backend: pipeline.backendName, pipeline, water, plain, camera, lab, sky, grade, eye, SIZE,
  stats: () => ({ frames, backend: pipeline.backendName, place: place.id, since, touring, ...pipeline.stats, fps, under: lens.under, depth: lens.depth, mirrorDraws: water.mirrorDraws, mirrorWeight: water.mirrorWeight, othersReady, failed: pipeline.failed }),
  /** Go to a place and a moment in it, a little of the sea before it. */
  at: async (id: PlaceId, t = 0) => {
    const target = PLACES.find((p) => p.id === id)!;
    if (!othersReady && (id === 'below' || (canMirror && target.sea < CALM_MIRROR_MAX_STATE && !mirrorWarmed))) {
      await deferredReady;
    }
    next = target;
    touring = false;
    arrive();
    dark = 0;
    since = Math.max(0, t - 0.8);
    for (let i = 0; i < 16; i++) frame(0.05, 1);
    return drawn(0);
  },
  /** Let time go by, `each` seconds a frame. */
  run: async (seconds: number, each = 1 / 30) => {
    for (let i = 0; i < Math.round(seconds / each); i++) {
      steer(each / 2);
      steer(each / 2);
      await drawn(each);
    }
  },
};
Object.assign(window, { openWater: forScripts, __fresnel: forScripts });
