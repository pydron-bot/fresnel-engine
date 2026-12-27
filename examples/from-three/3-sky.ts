// Step 3: the engine's sky in place of the lights and the background, and node materials.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight);
camera.position.set(6, 4, 9);
const pipeline = await GamePipeline.create(scene, camera);
// #region sky
const sky = new GameSky(scene, pipeline, { hour: 9.5, cloudCoverage: 0.3 });

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(1500, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x72806a }),
);
sky.clouds?.injectCloudShadows(ground.material); // needs a node material
ground.receiveShadow = true;
// #endregion sky
const knot = new THREE.Mesh(
  new THREE.TorusKnotGeometry(1, 0.35, 160, 24),
  new THREE.MeshStandardNodeMaterial({ color: 0xd4af37, metalness: 1, roughness: 0.25 }),
);
knot.position.y = 1.9;
knot.castShadow = true;
scene.add(ground, knot);

const controls = new OrbitControls(camera, pipeline.renderer.domElement);
controls.target.set(0, 1.6, 0);
controls.maxPolarAngle = 1.5;

const timer = new THREE.Timer();
// #region loop
function frame(): void {
  requestAnimationFrame(frame);
  timer.update();
  const dt = timer.getDelta();
  knot.rotation.y += dt;
  controls.update();
  sky.update(camera.position, dt); // after the camera has moved
  pipeline.render(dt);
}
frame();
// #endregion loop
export const stats = () => ({ backend: pipeline.backendName });
