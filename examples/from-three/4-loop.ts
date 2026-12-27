// Step 4: steps of one length, quality that fits the machine, an effect over the picture, and a way to end it all.
import * as THREE from 'three/webgpu';
import { screenUV, select, vec4 } from 'three/tsl';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EngineLoop, QualityManager } from 'fresnel-engine';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight);
camera.position.set(6, 4, 9);
const pipeline = await GamePipeline.create(scene, camera);
const sky = new GameSky(scene, pipeline, { hour: 9.5, cloudCoverage: 0.3 });

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(1500, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x72806a }),
);
sky.clouds?.injectCloudShadows(ground.material);
ground.receiveShadow = true;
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

// #region effect
// Black bars above and below, as in a film.
pipeline.addPostEffect('bars', (picture) => {
  const inside = screenUV.y.sub(0.5).abs().lessThan(0.42);
  return vec4(picture.rgb.mul(select(inside, 1, 0)), 1);
});
// #endregion effect

// #region loop
const quality = new QualityManager({
  initial: pipeline.tier,
  notifyInitial: false,
  onChange: (tier) => pipeline.setQuality(tier),
});
let turned = 0; // where the knot is in the game
const loop = new EngineLoop({
  onFixedUpdate(dt) {
    turned += dt; // 60 times a second on every screen
  },
  onRender(dt, alpha, frameMs) {
    // Between the last two steps: 0 is the older one, 1 the newer.
    knot.rotation.y = turned - (1 - alpha) / 60;
    controls.update();
    sky.update(camera.position, dt);
    pipeline.render(dt);
    quality.sample(frameMs); // too slow for a while: a lower tier
  },
});
loop.start();
// #endregion loop

// #region end
export function end(): void {
  loop.stop();
  controls.dispose();
  sky.dispose();
  for (const mesh of [ground, knot]) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  pipeline.dispose(); // the renderer, its canvas and its listeners too
}
// #endregion end
export const stats = () => ({ backend: pipeline.backendName });
