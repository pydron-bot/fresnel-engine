// Night Round, step 2: trees and grass.
// #region imports
import * as THREE from 'three/webgpu';
import { EngineLoop, SeededRandom, TerrainSystem } from 'fresnel-engine';
import {
  buildWind, FOLIAGE_BUDGETS, FoliageField, GamePipeline, GameSky,
  type FoliagePlant,
} from 'fresnel-engine/webgpu';
// #endregion imports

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

// The trail is a wavy ring. How many meters is a place from it?
const trailRadius = (angle: number) => 85 + 16 * Math.sin(3 * angle);
const offTrail = (x: number, z: number) =>
  Math.abs(Math.hypot(x, z) - trailRadius(Math.atan2(z, x)));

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
const ground = new TerrainSystem(scene, {
  size: 640, segments: 200, heightAt, waterLevel: -10, snowLine: null,
  palette: { grass: 0x64662a, meadow: 0x8c7230, rock: 0xb09a6c },
  // Bare earth on the trail.
  rockAt: (x, z) => 1 - smoothstep(offTrail(x, z), 1.5, 4),
});
// Hills this soft throw no shadow worth drawing them twice.
ground.mesh.castShadow = false;

// #region trees
// 900 trees, anywhere but on the trail. The same seed: the same forest.
const random = new SeededRandom(7);
type Kind = FoliagePlant['kind'];
function plant(kind: Kind, x: number, z: number, scale = 1): FoliagePlant {
  // Any numbers that differ, so that no two plants look alike.
  const turn = x % 6, seed = Math.abs(z % 1);
  return { kind, x, y: heightAt(x, z), z, scale, turn, seed };
}
const woods = ['birch', 'maple', 'spruce', 'spruce'] as const;
const trees: FoliagePlant[] = [];
while (trees.length < 900) {
  const x = random.range(-220, 220), z = random.range(-220, 220);
  if (offTrail(x, z) < 9) continue;
  trees.push(plant(woods[random.int(4)], x, z, random.range(0.7, 1.1)));
}
// #endregion trees

// #region budget
// How much can this machine draw? A phone gets a little more grass here
// than the engine would give it.
const budget = { ...FOLIAGE_BUDGETS[pipeline.tier] };
budget.cover = Math.max(32, budget.cover); // how far it grows, in meters
budget.low = Math.max(0.8, budget.low); // seen as far as this, 1: in full
budget.coverDensity = Math.max(0.8, budget.coverDensity);
// #endregion budget

// #region grass
// Grass grows only near the camera, a square at a time. `cover` says what
// stands in a square.
const wind = buildWind();
const plants = new FoliageField({
  budget, season: 'autumn', wind, plants: trees,
  kinds: ['grass', 'flowers'], coverPerKind: 5000,
  cover: (left, top, side, density) => {
    // The same seed for a square: the same grass when you come back.
    const random = new SeededRandom(left * 1000 + top);
    return Array.from({ length: 5000 * density }, () => {
      const x = left + random.next() * side, z = top + random.next() * side;
      const kind = random.next() < 0.96 ? 'grass' : 'flowers';
      return plant(kind, x, z, random.range(0.5, 1));
    }).filter(({ x, z }) => offTrail(x, z) > 3);
  },
});
scene.add(plants.group);
// Trees far away are drawn as flat pictures. Take those pictures now.
plants.prepare(pipeline.renderer);
// #endregion grass

let time = 0;
// #region boat
const noBoat = new THREE.Vector4(); // a boat can stir the air. We have none
// #endregion boat
new EngineLoop({
  onFixedUpdate(dt) {
    time += dt;
  },
  // #region draw
  onRender(dt) {
    // Fly slowly along the trail, looking west.
    const angle = 1.2 + time * 0.02;
    const away = trailRadius(angle);
    const x = away * Math.cos(angle), z = away * Math.sin(angle);
    camera.position.set(x, heightAt(x, z) + 8, z);
    camera.lookAt(x - 100, camera.position.y - 4, z - 35);

    sky.update(camera.position, dt);
    pipeline.setExposure(0.9 + 0.5 * sky.night); // brighter in the dark
    wind.update(dt, time, 0.6, camera, noBoat);
    plants.light({ dir: sky.sunDir, color: sky.sun.color });
    plants.update(camera, pipeline.renderer.domElement.height);
    pipeline.render(dt);
  },
  // #endregion draw
}).start();
