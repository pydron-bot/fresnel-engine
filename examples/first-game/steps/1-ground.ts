// Night Round, step 1: a sky and hills.
import * as THREE from 'three/webgpu';
import { EngineLoop, TerrainSystem } from 'fresnel-engine';
import { CloudSheet, GamePipeline, GameSky } from 'fresnel-engine/webgpu';

const { smoothstep } = THREE.MathUtils; // 0 below the first number, 1 above the second, smooth between
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 2000);
const pipeline = await GamePipeline.create(scene, camera, {
  exposure: 1.05, settings: { contactShadows: false }, // they draw stripes when the sun is this low
});
const sky = new GameSky(scene, pipeline, { hour: 18.8, timeOfDay: 'keyframes' });
sky.aerosol = 4; // haze in the air: a big warm glow round the low sun
// The sky's own clouds are for strong machines. A phone gets this one light sheet.
const clouds = new CloudSheet({ radius: 1500, coverage: 0.65 });
clouds.mesh.visible = pipeline.tier === 'phone' || pipeline.tier === 'low';
scene.add(clouds.mesh);

// The trail is a wavy ring round the hills. How many metres is a place from it?
const trailRadius = (angle: number) => 85 + 16 * Math.sin(3 * angle);
const offTrail = (x: number, z: number) =>
  Math.abs(Math.hypot(x, z) - trailRadius(Math.atan2(z, x)));

// How high is the ground? Everything that stands on it asks this function.
function heightAt(x: number, z: number): number {
  const waves = 6 * Math.sin(x * 0.04) * Math.cos(z * 0.035) + 2 * Math.sin(x * 0.09 + z * 0.06);
  const hills = (8 + waves) * (0.5 + 0.5 * smoothstep(offTrail(x, z), 3, 30)); // flatter by the trail
  const west = Math.max(0, -x); // no mountains there: that is where the sun sets
  const peaks = 95 + 35 * Math.sin(x * 0.031 + 1) * Math.sin(z * 0.037) + 12 * Math.sin(x * 0.11 + z * 0.07);
  return hills + peaks * smoothstep(Math.hypot(x, z) - west, 110, 290);
}
const ground = new TerrainSystem(scene, {
  size: 640, segments: 200, heightAt, waterLevel: -10, snowLine: [75, 105],
  palette: { grass: 0x4f5a1e, meadow: 0x7a6a22, rock: 0x80683c },
  rockAt: (x, z) => 1 - smoothstep(offTrail(x, z), 1.5, 4), // bare earth on the trail
});
ground.mesh.castShadow = false; // hills this soft throw no shadow worth drawing them twice

const sunlight = new THREE.Color();
function updateSky(dt: number): void {
  sky.update(camera.position, dt);
  sunlight.copy(sky.sun.color).multiplyScalar(sky.sun.intensity);
  const { sunDir, skyHorizon: horizon, skyZenith: zenith } = sky;
  clouds.setLighting({ sunDir, sunColor: sunlight, horizon, zenith });
  clouds.update(dt, camera.position);
}

let time = 0;
new EngineLoop({
  onFixedUpdate(dt) {
    time += dt;
  },
  onRender(dt) {
    // Fly slowly along the trail, looking at the sun.
    const angle = 1.2 + time * 0.02;
    const x = Math.cos(angle) * trailRadius(angle), z = Math.sin(angle) * trailRadius(angle);
    camera.position.set(x, heightAt(x, z) + 4, z);
    camera.lookAt(x - 100, camera.position.y + 2, z + 12);

    updateSky(dt);
    pipeline.render(dt);
  },
}).start();
