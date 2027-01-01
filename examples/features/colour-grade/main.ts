import { measuring, meter } from '../compare/measure';
/**
 * Feature page: colour grade and neon. Left of the divider: stock AgX. Right: the custom AgX curve with its seven-control
 * grade (`agxGradeNode`), the threshold bloom and `NeonReflectRenderer`. URL: `?hour=`, `?exposure=`, `?sat=` …,
 * `?split=`, `?bloom=`, `?neon=0`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { Fn, mix, screenUV, texture, uniform, vec4 } from 'three/tsl';
import {
  agxGradeNode,
  backendFromUrl,
  createAgxGradeUniforms,
  DEFAULT_AGX_GRADE_TUNING,
  gpu,
  createSkyState,
  sampleSky,
  type AgxGradeTuning,
} from '../../../src/index';
import {
  NeonReflectRenderer,
  packNeonSources,
  type NeonSourceInput,
} from '../../../src/kits/urban/index';
import { ROOF_NEON_BY_DISTRICT, SHOP_NEON_COLOURS } from '../../curbside-city/lookData';
import { CurbsideEnergyBloom } from '../../look-grade/curbsideBloom';
import { bindViewportResize } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('colour-grade', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

/** Curbside's sky keys at an hour: the grade's exposure and how night it is. */
const skyAt = createSkyState();
const sampleGradeTimePreset = (h: number) => sampleSky(h, skyAt);

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

await load.step('scene');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.5, 220);
camera.position.set(0, 10.5, 26);
camera.lookAt(0, 3.2, -6);
const hemi = new THREE.HemisphereLight(0x8aa8e8, 0x261a32, 1.2);
const sun = new THREE.DirectionalLight(0xffe4c0, 2.2);
sun.position.set(22, 32, 18);
scene.add(hemi, sun);

// ---- wet road, sidewalks, a row of neon shops and pastel houses
const road = new THREE.Mesh(new THREE.PlaneGeometry(18, 90), new THREE.MeshStandardMaterial({ color: 0x1a1d26, roughness: 0.24, metalness: 0.15 }));
road.rotation.x = -Math.PI / 2;
scene.add(road);
const walkMat = new THREE.MeshStandardMaterial({ color: 0x565a66, roughness: 0.8 });
for (const side of [-1, 1]) {
  const walk = new THREE.Mesh(new THREE.BoxGeometry(5, 0.18, 90), walkMat);
  walk.position.set(side * 11.5, 0.09, 0);
  scene.add(walk);
}
const neonSources: NeonSourceInput[] = [];
const buildingCols = [0x3b3248, 0x2e3b4e, 0x4b3844, 0xd8a8b8, 0x98d0d8, 0xf2d2a2];
const artsCols = ROOF_NEON_BY_DISTRICT.arts.colours;
for (let i = 0; i < 6; i++) {
  const z = -22 + i * 9;
  for (const side of [-1, 1]) {
    const h = 6 + ((i * 3 + (side > 0 ? 2 : 0)) % 7);
    const x = side * 15.5;
    const b = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, h, 7.6),
      new THREE.MeshStandardMaterial({ color: buildingCols[(i + (side > 0 ? 3 : 0)) % buildingCols.length], roughness: 0.72 }),
    );
    b.position.set(x, h / 2, z);
    scene.add(b);
    const shopCol = SHOP_NEON_COLOURS[(i * 2 + (side > 0 ? 1 : 0)) % SHOP_NEON_COLOURS.length];
    const awning = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.22, 6.2), new THREE.MeshStandardMaterial({ color: 0x242838, roughness: 0.7 }));
    awning.position.set(x - side * 4.2, 2.8, z);
    scene.add(awning);
    const tube = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 6.0), new THREE.MeshBasicMaterial({ color: new THREE.Color(shopCol).multiplyScalar(2.8) }));
    tube.position.set(x - side * 4.85, 2.55, z);
    scene.add(tube);
    neonSources.push({ x: x - side * 4.85, z, height: 2.4, length: 6.0, color: shopCol });
    const roofCol = artsCols[(i + (side > 0 ? 2 : 0)) % artsCols.length];
    const roofTube = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 7.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(roofCol).multiplyScalar(2.4) }));
    roofTube.position.set(x - side * 3.6, h + 0.12, z);
    scene.add(roofTube);
    neonSources.push({ x: x - side * 3.6, z, height: h, length: 7.6, color: roofCol });
  }
}
const packedSources = packNeonSources(neonSources);
const neonReflect = new NeonReflectRenderer(128);
scene.add(neonReflect.mesh);

// ---- HDR scene target, bloom, and the split-screen composite
const sceneRT = new THREE.RenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
const bloom = new CurbsideEnergyBloom();
const gradeUniforms = createAgxGradeUniforms(DEFAULT_AGX_GRADE_TUNING);
const neutralUniforms = createAgxGradeUniforms({
  exposure: 1, saturation: 1 / 1.24, darkSaturation: 1 / 0.9, violetShadows: 0, roseHighlights: 0, pinkMids: 0, contrast: 1 / 1.08,
});
const uSplit = uniform(0.5);
const compScene = new THREE.Scene();
const compCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const sceneTexNode = texture(sceneRT.texture);
const bloomTexNode = texture(bloom.outputTexture);
const compMat = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
compMat.colorNode = Fn(() => {
  // Both render targets use screen coordinates. The plane UV would
  // put the pavement at the top and the sky below the buildings.
  const hdr = sceneTexNode.sample(screenUV);
  const withBloom = vec4(hdr.rgb.add(bloomTexNode.sample(screenUV).rgb.mul(bloom.uStrength)), 1.0);
  const leftStock = agxGradeNode(hdr, neutralUniforms);
  const rightGraded = agxGradeNode(withBloom, gradeUniforms);
  return mix(leftStock, rightGraded, screenUV.x.greaterThan(uSplit).toFloat());
})();
compScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), compMat));

const divider = document.createElement('div');
divider.className = 'split-divider';
const tagL = document.createElement('div');
tagL.className = 'split-tag left';
tagL.textContent = 'BEFORE · stock AgX';
const tagR = document.createElement('div');
tagR.className = 'split-tag right';
tagR.textContent = 'AFTER · grade + bloom + neon';
document.body.append(divider, tagL, tagR);

// ---- state the controls drive
const tuning: AgxGradeTuning = { ...DEFAULT_AGX_GRADE_TUNING };
let hour = 22;
let exposureMul = 1;
let bloomMul = 1;
let neonOn = true;

function applyTime(h: number): void {
  hour = h;
  const p = sampleGradeTimePreset(h);
  tuning.exposure = p.exposure * exposureMul;
  gradeUniforms.apply(tuning);
  neutralUniforms.setExposure(p.exposure * exposureMul);
  bloom.setNight(p.night, bloomMul);
  scene.background = new THREE.Color(p.night > 0.7 ? 0x100c24 : p.night > 0.15 ? 0x5c3658 : 0x9ec0e8);
  sun.intensity = 2.6 * (1 - p.night * 0.75);
  hemi.intensity = 1.1 + p.night * 0.35;
}
const gradeSlider = (id: string, label: string, key: Exclude<keyof AgxGradeTuning, 'exposure'>, max: number) => ({
  kind: 'slider' as const, id, label, min: 0, max, step: 0.05, value: 1, unit: '×',
  onInput: (v: number) => { tuning[key] = v; gradeUniforms.apply(tuning); },
});

const lab = createLab('colour-grade', [
  {
    kind: 'buttons', label: 'Time of day',
    buttons: [
      { id: 'night', label: 'Night 22:00', onClick: () => lab.set('hour', 22) },
      { id: 'sunset', label: 'Sunset 19:00', onClick: () => lab.set('hour', 19) },
      { id: 'day', label: 'Day 12:30', onClick: () => lab.set('hour', 12.5) },
    ],
  },
  { kind: 'slider', id: 'hour', label: 'Hour', min: 0, max: 24, step: 0.25, value: 22, unit: ' h', onInput: applyTime },
  { kind: 'section', label: 'Grade (right side)' },
  { kind: 'slider', id: 'exposure', label: 'Exposure', min: 0.4, max: 2, step: 0.05, value: 1, unit: '×', onInput: (v) => { exposureMul = v; applyTime(hour); } },
  gradeSlider('sat', 'Saturation', 'saturation', 2),
  gradeSlider('darksat', 'Dark-area saturation', 'darkSaturation', 2),
  gradeSlider('violet', 'Violet shadows', 'violetShadows', 3),
  gradeSlider('rose', 'Rose highlights', 'roseHighlights', 3),
  gradeSlider('pink', 'Pink mid-tones', 'pinkMids', 3),
  gradeSlider('contrast', 'Contrast', 'contrast', 1.6),
  { kind: 'section', label: 'Bloom and neon' },
  { kind: 'slider', id: 'bloom', label: 'Bloom strength', min: 0, max: 2.5, step: 0.05, value: 1, unit: '×', onInput: (v) => { bloomMul = v; applyTime(hour); } },
  { kind: 'toggle', id: 'neon', label: 'Neon reflections on the road', value: true, onChange: (v) => { neonOn = v; neonReflect.mesh.visible = v; } },
  { kind: 'section', label: 'Compare' },
  {
    kind: 'slider', id: 'split', label: 'Divider position', min: 0, max: 1, step: 0.01, value: 0.5,
    onInput: (v) => { uSplit.value = v; divider.style.left = `${v * 100}%`; },
  },
]);
lab.setBackend(info.backendName);

function resize(w: number, h: number): void {
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  sceneRT.setSize(w, h);
}
// Canvas sized by CSS; follows window, visualViewport and orientation changes (iOS Safari).
bindViewportResize(renderer.domElement, resize);

let frames = 0;
let lastT = measuring ? 0 : performance.now();
let fpsEma = 60;
function drawFrame(now: number): void {
  renderer.info.reset();
  const t = now * 0.001;
  camera.position.x = Math.sin(t * 0.35) * 2.2;
  // A portrait camera looking down the centre lane sees blank sky and tarmac.
  // Turn towards the right shop row so both halves show the same row of tubes.
  const narrow = measuring ? 0 : THREE.MathUtils.smoothstep(1 - camera.aspect, 0, 0.5);
  camera.lookAt(11 * narrow, 3.2, -6);
  const p = sampleGradeTimePreset(hour);
  neonReflect.update(packedSources, camera.position, p.night, 0.85, 1.0, { isOnRoad: () => true });
  renderer.setRenderTarget(sceneRT);
  renderer.render(scene, camera);
  if (!measuring || uSplit.value < 1) bloom.render(renderer, sceneRT.texture, sceneRT.width, sceneRT.height);
  bloomTexNode.value = bloom.outputTexture;
  renderer.setRenderTarget(null);
  renderer.render(compScene, compCam);
}

// Compile the whole chain (scene, bloom passes, composite) before the first shown frame, then apply the URL's values.
drawFrame(performance.now());
await load.step('shaders');
await renderer.compileAsync(scene, camera);
lab.apply();

function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  const dt = now - lastT;
  lastT = now;
  fpsEma += (1000 / Math.max(1, dt) - fpsEma) * 0.05;
  drawFrame(now);
  frames++;
  if (frames % 15 === 1) {
    const p = sampleGradeTimePreset(hour);
    lab.setStats(`${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · hour ${hour.toFixed(1)} · night ${p.night.toFixed(2)}${neonOn ? '' : ' · neon off'}`);
  }
}
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, hour }),
  lookGradeDemo: { applyTime, tuning, gradeUniforms, bloom, neonReflect },
  lab,
};
