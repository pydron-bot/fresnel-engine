/** Two marbles take the same steps. One is drawn between its last two steps, the other where its last step ended. */
import * as THREE from 'three/webgpu';
import { EngineLoop, QualityManager } from 'fresnel-engine';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';
import { jumpTo, Marble } from './marble';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 500);
const pipeline = await GamePipeline.create(scene, camera, {
  container: document.getElementById('view'),
  settings: { lens: false }, // no dark corners: the floor should look the same everywhere
});
const sky = new GameSky(scene, pipeline, { hour: 16 });
const quality = new QualityManager({ initial: pipeline.tier, notifyInitial: false, onChange: (tier) => pipeline.setQuality(tier) });

const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardNodeMaterial({ color: 0x2f443b, roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const ball = new THREE.SphereGeometry(1, 40, 24);
function marble(z: number, color: number): Marble {
  const mesh = new THREE.Mesh(ball, new THREE.MeshStandardNodeMaterial({ color, roughness: 0.3 }));
  const band = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 8, 40).rotateY(Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.4 }));
  mesh.add(band);
  mesh.traverse((part) => (part.castShadow = true));
  scene.add(mesh);
  const it = new Marble(mesh);
  jumpTo(it, -7, z);
  return it;
}
const between = marble(-3.2, 0x1f9d86);
const atTheStep = marble(1.8, 0xd9693b);

/** A name painted on the floor before a lane. */
function label(text: string, z: number): void {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const paint = canvas.getContext('2d')!;
  paint.font = '600 84px system-ui, sans-serif';
  paint.textAlign = 'center';
  paint.fillStyle = '#ffffff';
  paint.fillText(text, 512, 92);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.2), new THREE.MeshBasicNodeMaterial({ map, transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.02, z);
  scene.add(mesh);
}
label('drawn between two steps', -1.5);
label('drawn at the last step', 3.5);

function look(): void {
  const wide = innerWidth / innerHeight;
  const far = wide < 1 ? 9 + 8 / wide : 14;
  camera.position.set(0, far * 0.75, far * 0.8);
  camera.lookAt(0, 0, wide < 1 ? 4.5 : 3.4);
}
look();
addEventListener('resize', look);

let steps = 0, pictures = 0, frames = 0;
let cap = 0; // pictures a second at most, 0 for as many as the screen shows
// #region loop
function step(dt: number): void {
  between.step(dt);
  atTheStep.step(dt);
  steps++;
}
function draw(dt: number, alpha: number, frameMs: number): void {
  between.draw(alpha); // between the last two steps
  atTheStep.draw(1); // where the last step ended
  sky.update(camera.position, dt);
  pipeline.render(dt);
  // By the clock on the wall, for `dt` is 0 in a pause. Not while we ask for
  // fewer pictures ourselves: that would look like a slow machine.
  if (!cap) quality.sample(frameMs);
  pictures++;
}
let loop = new EngineLoop({ onFixedUpdate: step, onRender: draw });
loop.start();
// #endregion loop

function newLoop(stepsASecond: number): void {
  const { timeScale } = loop;
  loop.stop();
  loop = new EngineLoop({ fixedStep: 1 / stepsASecond, onFixedUpdate: step, onRender: draw });
  loop.timeScale = timeScale;
  loop.setFrameCap(cap);
  loop.start();
}

const choices: Record<string, (value: number) => void> = {
  steps: newLoop,
  pictures: (value) => loop.setFrameCap((cap = value)),
  time: (value) => (loop.timeScale = value),
};
for (const set of document.querySelectorAll('fieldset')) {
  const buttons = [...set.querySelectorAll('button')];
  const choose = (button: HTMLButtonElement) => {
    for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
    choices[set.dataset.set!](Number(button.value));
  };
  for (const button of buttons) button.onclick = () => choose(button);
  buttons[0].setAttribute('aria-pressed', 'true');
}

let since = performance.now();
setInterval(() => {
  const seconds = (performance.now() - since) / 1000;
  const per = (count: number) => Math.round(count / seconds);
  document.getElementById('counts')!.textContent = `In the last second: ${per(steps)} steps, ${per(pictures)} pictures. One picture every ${Math.round(loop.averageFrameMs)} ms.`;
  frames += pictures;
  steps = pictures = 0;
  since = performance.now();
}, 1000);

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames: frames + pictures, tier: pipeline.tier, ...pipeline.stats }),
};
