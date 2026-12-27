// Step 1: a small scene in plain three.js. Nothing of the engine.
// #region renderer
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc4e0);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight);
camera.position.set(6, 4, 9);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
// #endregion renderer

// #region light
const sun = new THREE.DirectionalLight(0xfff1d6, 3);
sun.position.set(5, 8, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun, new THREE.HemisphereLight(0xbcdcff, 0x5c6650, 1));
// #endregion light

// #region things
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
// #endregion things

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.6, 0);
controls.maxPolarAngle = 1.5;

// #region loop
const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = timer.getDelta();
  knot.rotation.y += dt;
  controls.update();
  renderer.render(scene, camera);
});
// #endregion loop
export const stats = () => ({ backend: 'three.js, WebGL 2' });
