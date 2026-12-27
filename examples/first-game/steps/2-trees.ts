// Night Round, step 2: trees and grass.
import * as THREE from 'three/webgpu';
import { EngineLoop, SeededRandom, TerrainSystem } from 'fresnel-engine';
import {
  buildWind, FOLIAGE_BUDGETS, FoliageField, GamePipeline, GameSky, type FoliagePlant,
} from 'fresnel-engine/webgpu';

const { smoothstep } = THREE.MathUtils; // 0 below the first number, 1 above the second, smooth between
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 2000);
const settings = { grade: 'vivid', contactShadows: false }; // (these draw stripes when the sun is low)
const pipeline = await GamePipeline.create(scene, camera, { settings });
const sky = new GameSky(scene, pipeline, { hour: 19.3, timeOfDay: 'keyframes' });
sky.aerosol = 3; // haze: a big glow round the low sun

// The trail is a wavy ring round the hills. How many metres is a place from it?
const trailRadius = (angle: number) => 85 + 16 * Math.sin(3 * angle);
const offTrail = (x: number, z: number) =>
  Math.abs(Math.hypot(x, z) - trailRadius(Math.atan2(z, x)));

// How high is the ground? Everything that stands on it asks this function.
function heightAt(x: number, z: number): number {
  const waves = 6 * Math.sin(x * 0.04) * Math.cos(z * 0.035) + 2 * Math.sin(x * 0.09 + z * 0.06);
  const hills = (8 + waves) * (0.5 + 0.5 * smoothstep(offTrail(x, z), 3, 30)); // flatter by the trail
  const west = Math.max(0, -x); // no mountains there: that is where the sun sets
  const peaks = 95 + 35 * Math.sin(x * 0.031 + 1) * Math.sin(z * 0.037) + 12 * Math.sin(x * 0.11);
  return hills + peaks * smoothstep(Math.hypot(x, z) - west, 110, 290);
}
const ground = new TerrainSystem(scene, {
  size: 640, segments: 200, heightAt, waterLevel: -10, snowLine: null,
  palette: { grass: 0x64662a, meadow: 0x8c7230, rock: 0xb09a6c },
  rockAt: (x, z) => 1 - smoothstep(offTrail(x, z), 1.5, 4), // bare earth on the trail
});
ground.mesh.castShadow = false; // hills this soft throw no shadow worth drawing them twice

// 900 trees, anywhere but on the trail. The same seed gives the same wood every time.
const random = new SeededRandom(7);
function plant(kind: FoliagePlant['kind'], x: number, z: number, scale: number): FoliagePlant {
  // `turn` and `seed`: any numbers that differ, so that no two plants look alike.
  return { kind, x, y: heightAt(x, z), z, scale, turn: x % 6, seed: Math.abs(z % 1) };
}
const woods = ['birch', 'maple', 'spruce', 'spruce'] as const;
const trees: FoliagePlant[] = [];
while (trees.length < 900) {
  const x = random.range(-220, 220), z = random.range(-220, 220);
  if (offTrail(x, z) > 9) trees.push(plant(woods[random.int(4)], x, z, random.range(0.7, 1.1)));
}

// How much can this machine draw? A phone may have a little more grass than the engine gives it.
const budget = { ...FOLIAGE_BUDGETS[pipeline.tier] };
budget.cover = Math.max(32, budget.cover); // grown as far as this, in metres
budget.low = Math.max(0.8, budget.low); // seen as far as this, 1 is the whole way
budget.coverDensity = Math.max(0.8, budget.coverDensity);

// Grass grows only near the camera, a square at a time: `cover` says what stands in a square.
const wind = buildWind();
const plants = new FoliageField({
  budget, season: 'autumn', wind, plants: trees,
  kinds: ['grass', 'flowers'], coverPerKind: 5000,
  cover: (left, top, side, density) => {
    const random = new SeededRandom(left * 1000 + top); // the same grass when we come back
    return Array.from({ length: 5000 * density }, () => {
      const x = left + random.next() * side, z = top + random.next() * side;
      return plant(random.next() < 0.96 ? 'grass' : 'flowers', x, z, random.range(0.5, 1));
    }).filter(({ x, z }) => offTrail(x, z) > 3);
  },
});
scene.add(plants.group);
plants.prepare(pipeline.renderer); // trees far away are pictures: take them now

let time = 0;
const noBoat = new THREE.Vector4(); // the wind can also come from a boat. We have none
new EngineLoop({
  onFixedUpdate(dt) {
    time += dt;
  },
  onRender(dt) {
    // Fly slowly along the trail, looking west.
    const angle = 1.2 + time * 0.02;
    const x = Math.cos(angle) * trailRadius(angle), z = Math.sin(angle) * trailRadius(angle);
    camera.position.set(x, heightAt(x, z) + 14, z);
    camera.lookAt(x - 100, camera.position.y - 8, z - 35);

    sky.update(camera.position, dt);
    pipeline.setExposure(0.9 + 0.5 * sky.night); // in the dark our eyes open wide
    wind.update(dt, time, 0.6, camera, noBoat);
    plants.light({ dir: sky.sunDir, color: sky.sun.color });
    plants.update(camera, pipeline.renderer.domElement.height);
    pipeline.render(dt);
  },
}).start();
