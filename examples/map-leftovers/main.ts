import * as THREE from 'three/webgpu';
import { GlowSprites } from '../../src/index';
import { PropInstancer, worldLight, type CityMapFile, type MapPropDef } from '../../src/kits/urban/index';
import { buildIslandLook } from '../curbside-city/island/islandLook';
import { bakeMapField } from '../curbside-city/island/islandGround';
import { createPowerLines, planMapPowerLines } from '../curbside-city/island/powerLines';
import { planMapClutter } from '../curbside-city/island/islandClutter';
import { GraphSignals, createSignalGlows } from '../curbside-city/island/signalGlows';

const hud = document.getElementById('hud')!;

async function main() {
  const params = new URLSearchParams(window.location.search);
  const mapId = params.get('map') ?? 'lowkey';
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: params.get('backend') === 'webgl' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x88b4dc);
  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.4, 900);

  const hemi = new THREE.HemisphereLight(0xcce4ff, 0x3b4a3f, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 1.8);
  sun.position.set(120, 180, 90);
  scene.add(sun);

  const res = await fetch(`../assets/curbside/maps/${mapId}.json`);
  const map = (await res.json()) as CityMapFile;
  const look = buildIslandLook(map, { tier: 'high', assetBase: '../assets/curbside/' });
  scene.add(look.group);
  await look.ready;

  const g = look.graph;
  const field = bakeMapField(map, g);

  // Task 22 modules: Power lines + Yard clutter + Glowing traffic light lenses
  const power = planMapPowerLines(map, g, field);
  const powerMesh = createPowerLines(power);
  scene.add(powerMesh);

  const clutter = planMapClutter(map, g, field, power.poles, power.solids);
  const allProps: MapPropDef[] = [
    ...(map.props ?? []),
    ...power.poles.map((p) => ({ kind: p.kind, x: p.x, z: p.z, heading: p.heading, scale: p.scale })),
    ...clutter.map((c) => ({ kind: c.kind, x: c.x, z: c.z, heading: c.heading, scale: c.scale, tint: c.tint })),
  ];
  const props = new PropInstancer(scene, allProps, undefined, () => 0, { modelPaints: true });
  await props.upgradeFromGlb(['../assets/curbside/props.glb', '../assets/curbside/island.glb']);

  const signals = new GraphSignals(g);
  signals.time = 4.0;
  const sigGlows = createSignalGlows(g, signals);
  const glows = new GlowSprites(2048);
  scene.add(glows.mesh);

  let night = 0;
  let camX = map.places.spawn?.x ?? 0;
  let camZ = map.places.spawn?.z ?? 0;
  const sunDir = new THREE.Vector3(0.5, 0.75, 0.4).normalize();
  camera.position.set(camX, 18, camZ + 28);
  camera.lookAt(camX, 2, camZ);

  await renderer.compileAsync(scene, camera);

  (window as unknown as Record<string, unknown>).leftoversPreview = {
    power,
    clutter,
    heads: sigGlows.heads,
    setShot(x: number, y: number, z: number, tx: number, ty: number, tz: number, n = 0, sigT = 4.0) {
      night = n;
      signals.time = sigT;
      worldLight.night.value = n;
      scene.background = new THREE.Color(n > 0.5 ? 0x0a1020 : 0x88b4dc);
      sun.intensity = n > 0.5 ? 0.25 : 1.8;
      hemi.intensity = n > 0.5 ? 0.35 : 1.0;
      camera.position.set(x, y, z);
      camera.lookAt(tx, ty, tz);
      camX = tx;
      camZ = tz;
    },
    stats: () => ({
      draws: renderer.info.render.calls,
      tris: renderer.info.render.triangles,
      poles: power.poles.length,
      spans: power.spans.length,
      clutter: clutter.length,
      signalHeads: sigGlows.heads.length,
    }),
  };

  hud.textContent = `${mapId}: ${power.poles.length} poles, ${power.spans.length} spans, ${clutter.length} clutter, ${sigGlows.heads.length} signal heads`;

  renderer.setAnimationLoop(() => {
    look.update({ sunDir, x: camX, z: camZ });
    glows.begin();
    sigGlows.emit(glows, { minX: camX - 180, maxX: camX + 180, minZ: camZ - 180, maxZ: camZ + 180 }, night);
    glows.end();
    renderer.render(scene, camera);
  });
}

main().catch((err) => {
  hud.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
