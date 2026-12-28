// Night Round, step 1: a sky and hills.
// #region imports
import * as THREE from 'three/webgpu';
import { EngineLoop, TerrainSystem } from 'fresnel-engine';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';
// #endregion imports

// #region stage
// 0 below the first number, 1 above the second, smooth between them.
const { smoothstep } = THREE.MathUtils;

const scene = new THREE.Scene();
const shape = innerWidth / innerHeight;
const camera = new THREE.PerspectiveCamera(58, shape, 0.1, 2000);
// Contact shadows draw stripes when the sun is as low as here.
const settings = { grade: 'vivid', contactShadows: false };
const pipeline = await GamePipeline.create(scene, camera, { settings });
const evening = { hour: 19.3, timeOfDay: 'keyframes' } as const;
const sky = new GameSky(scene, pipeline, evening);
sky.aerosol = 3; // haze: a big glow around the low sun
// #endregion stage

// #region trail
// The trail is a wavy ring. How many meters is a place from it?
const trailRadius = (angle: number) => 85 + 16 * Math.sin(3 * angle);
const offTrail = (x: number, z: number) =>
  Math.abs(Math.hypot(x, z) - trailRadius(Math.atan2(z, x)));
// #endregion trail

// #region height
// How high is the ground? Everything that stands on it asks this function.
function heightAt(x: number, z: number): number {
  const waves = 6 * Math.sin(x * 0.04) * Math.cos(z * 0.035)
    + 2 * Math.sin(x * 0.09 + z * 0.06);
  const flat = 0.5 + 0.5 * smoothstep(offTrail(x, z), 3, 30); // by the trail
  const hills = (8 + waves) * flat;
  const peaks = 95 + 35 * Math.sin(x * 0.031 + 1) * Math.sin(z * 0.037)
    + 12 * Math.sin(x * 0.11);
  const west = Math.max(0, -x); // no mountains there, for the sunset
  return hills + peaks * smoothstep(Math.hypot(x, z) - west, 110, 290);
}
// #endregion height
// #region ground
const ground = new TerrainSystem(scene, {
  size: 640, segments: 200, heightAt, waterLevel: -10, snowLine: null,
  palette: { grass: 0x64662a, meadow: 0x8c7230, rock: 0xb09a6c },
  // Bare earth on the trail.
  rockAt: (x, z) => 1 - smoothstep(offTrail(x, z), 1.5, 4),
});
// Hills this soft throw no shadow worth drawing them twice.
ground.mesh.castShadow = false;
// #endregion ground

// #region loop
let time = 0;
new EngineLoop({
  onFixedUpdate(dt) {
    time += dt;
  },
  onRender(dt) {
    // Fly slowly along the trail, looking west.
    const angle = 1.2 + time * 0.02;
    const away = trailRadius(angle);
    const x = away * Math.cos(angle), z = away * Math.sin(angle);
    camera.position.set(x, heightAt(x, z) + 14, z);
    camera.lookAt(x - 100, camera.position.y - 8, z - 35);

    sky.update(camera.position, dt);
    pipeline.setExposure(0.9 + 0.5 * sky.night); // brighter in the dark
    pipeline.render(dt);
  },
}).start();
// #endregion loop
