// Step 2: the engine draws. The scene, the camera, the lights and the controls are the ones of step 1.
// #region renderer
import * as THREE from 'three/webgpu'; // was 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GamePipeline } from 'fresnel-engine/webgpu';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc4e0);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight);
camera.position.set(6, 4, 9);
const pipeline = await GamePipeline.create(scene, camera);
// #endregion renderer

const sun = new THREE.DirectionalLight(0xfff1d6, 3);
sun.position.set(5, 8, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun, new THREE.HemisphereLight(0xbcdcff, 0x5c6650, 1));

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(200, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x72806a }),
);
ground.receiveShadow = true;
const knot = new THREE.Mesh(
  new THREE.TorusKnotGeometry(1, 0.35, 160, 24),
  new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 1, roughness: 0.25 }),
);
knot.position.y = 1.9;
knot.castShadow = true;
scene.add(ground, knot);

const controls = new OrbitControls(camera, pipeline.renderer.domElement);
controls.target.set(0, 1.6, 0);
controls.maxPolarAngle = 1.5;

// #region loop
const timer = new THREE.Timer();
function frame(): void {
  requestAnimationFrame(frame);
  timer.update();
  const dt = timer.getDelta();
  knot.rotation.y += dt;
  controls.update();
  pipeline.render(dt); // was renderer.render(scene, camera)
}
frame();
// #endregion loop
export const stats = () => ({ backend: pipeline.backendName });
