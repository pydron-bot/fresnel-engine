// Night Round, step 1: a sky and hills.
import * as THREE from 'three/webgpu';
import { EngineLoop, TerrainSystem } from 'fresnel-engine';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';

const { smoothstep } = THREE.MathUtils; // 0 below the first number, 1 above the second, smooth between
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 2000);
const pipeline = await GamePipeline.create(scene, camera, { exposure: 1.5 });
const sky = new GameSky(scene, pipeline, { hour: 17.4, cloudCoverage: 0.45 });

// The trail is a wavy ring round the hills. How many metres is a place from it?
const trailRadius = (angle: number) => 85 + 16 * Math.sin(3 * angle);
const offTrail = (x: number, z: number) =>
  Math.abs(Math.hypot(x, z) - trailRadius(Math.atan2(z, x)));

// How high is the ground? Everything that stands on it asks this function.
function heightAt(x: number, z: number): number {
  const waves = 6 * Math.sin(x * 0.04) * Math.cos(z * 0.035) + 2 * Math.sin(x * 0.09 + z * 0.06);
  const hills = (8 + waves) * (0.5 + 0.5 * smoothstep(offTrail(x, z), 3, 30)); // flatter by the trail
  const west = Math.max(0, 0.56 * z - 0.82 * x); // no mountains there: that is where the sun sets
  return hills + 80 * smoothstep(Math.hypot(x, z) - west, 90, 280);
}
new TerrainSystem(scene, {
  size: 600, segments: 200, heightAt, waterLevel: -10, snowLine: null,
  palette: { grass: 0x57521c, meadow: 0x75601f, rock: 0x7a5a38 },
  rockAt: (x, z) => 1 - smoothstep(offTrail(x, z), 1.5, 4), // bare earth on the trail
});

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
    camera.lookAt(x - 82, camera.position.y + 2, z + 56);

    sky.update(camera.position, dt);
    pipeline.render(dt);
  },
}).start();
