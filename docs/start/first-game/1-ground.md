# Night Round 1: sky and ground

Night Round is a small game. Six beacons stand on the hills, the sun goes down, and you must light them all before dark, first on foot and then by car. You build it in seven lessons, in one file.

At the end of this lesson you fly over hills with grass and 900 trees, in evening light.

You need the starter from [Get the engine](../get-the-engine.md). If the server from setup is still running, use the same tab. Otherwise run `npm run dev` in the starter folder and open its Local address. Then open `main.ts` in the folder `src`. It already holds the first half of this lesson. Read along, or empty the file and type it. When a step takes several changes, make them all before saving. An error halfway through can mean a later piece is missing.

## The stage

Three.js comes from `three/webgpu`, the loop and the ground from the engine's main part, the picture and the sky from its graphics part.

```ts file=examples/first-game/steps/1-ground.ts#imports
import * as THREE from 'three/webgpu';
import { EngineLoop, TerrainSystem } from 'fresnel-engine';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';
```

```ts file=examples/first-game/steps/1-ground.ts#stage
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
```

`GamePipeline` draws the picture, with its shadows, its glow and its colors. It uses WebGPU where the browser has it, and WebGL 2 where it doesn't. Starting takes a moment, so the line has an `await`. `'vivid'` makes the colors stronger.

`GameSky` makes the sky and the light that comes from it. Hour 19.3 is about twenty past seven in the evening. With `'keyframes'` the light follows a list of colors chosen by hand for each hour. Without it, the engine works the light out from the sun.

## The hills

The trail is a ring around the middle that swings in and out three times. `offTrail` says how far a place is from it.

```ts file=examples/first-game/steps/1-ground.ts#trail
// The trail is a wavy ring. How many meters is a place from it?
const trailRadius = (angle: number) => 85 + 16 * Math.sin(3 * angle);
const offTrail = (x: number, z: number) =>
  Math.abs(Math.hypot(x, z) - trailRadius(Math.atan2(z, x)));
```

The next function is the most important one of the game. The ground, the trees, the walker and the car all ask it how high the ground is. So nothing floats and nothing sinks.

```ts file=examples/first-game/steps/1-ground.ts#height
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
```

Now draw that ground: a square of 640 meters, cut into 200 by 200 pieces. The water level lies far below, and `snowLine: null` means no snow.

```ts file=examples/first-game/steps/1-ground.ts#ground
const ground = new TerrainSystem(scene, {
  size: 640, segments: 200, heightAt, waterLevel: -10, snowLine: null,
  palette: { grass: 0x64662a, meadow: 0x8c7230, rock: 0xb09a6c },
  // Bare earth on the trail.
  rockAt: (x, z) => 1 - smoothstep(offTrail(x, z), 1.5, 4),
});
// Hills this soft throw no shadow worth drawing them twice.
ground.mesh.castShadow = false;
```

## The loop

```ts file=examples/first-game/steps/1-ground.ts#loop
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
```

`EngineLoop` calls two functions. `onFixedUpdate` runs 60 times for each second of the game, on every screen. `onRender` runs once for each picture, as often as the screen can. What moves in the game belongs in the first, what you see in the second. [How a frame is made](../../guides/frame.md) says why.

Save. The camera glides along the trail: [step 1, live](../../../examples/first-game/index.html?step=1).

## Trees and grass

Now put something on the hills. **Replace the imports** with these:

```ts file=examples/first-game/steps/2-trees.ts#imports
import * as THREE from 'three/webgpu';
import { EngineLoop, SeededRandom, TerrainSystem } from 'fresnel-engine';
import {
  buildWind, FOLIAGE_BUDGETS, FoliageField, GamePipeline, GameSky,
  type FoliagePlant,
} from 'fresnel-engine/webgpu';
```

**Put the next three pieces above** `let time = 0;`. First the trees. They are only a list: a kind, a place and a size for each.

```ts file=examples/first-game/steps/2-trees.ts#trees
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
```

`SeededRandom` gives the same numbers each time the game starts, so the forest never changes. With `Math.random` a tree could stand on a beacon tomorrow.

A phone can't draw as much as a computer with a big graphics card. The engine has a list of plant budgets, one for each [tier](../words.md#the-picture):

```ts file=examples/first-game/steps/2-trees.ts#budget
// How much can this machine draw? A phone gets a little more grass here
// than the engine would give it.
const budget = { ...FOLIAGE_BUDGETS[pipeline.tier] };
budget.cover = Math.max(32, budget.cover); // how far it grows, in meters
budget.low = Math.max(0.8, budget.low); // seen as far as this, 1: in full
budget.coverDensity = Math.max(0.8, budget.coverDensity);
```

Then the field that draws it all:

```ts file=examples/first-game/steps/2-trees.ts#grass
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
```

Grass for all the hills would be millions of plants. The field asks `cover` only for the squares near the camera, and forgets the ones behind you.

**Put this under** `let time = 0;`:

```ts file=examples/first-game/steps/2-trees.ts#boat
const noBoat = new THREE.Vector4(); // a boat can stir the air. We have none
```

**Replace all of** `onRender`. The camera flies lower now, and the wind and the plants hear about each picture:

```ts file=examples/first-game/steps/2-trees.ts#draw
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
```

## See it run

[Play step 2](../../../examples/first-game/index.html?step=2), or compare with [the whole file](../../../examples/first-game/steps/2-trees.ts). It is in your project too, as `2-trees.ts` in `steps`. Copy it over `main.ts` if something won't work. The `#region` lines on GitHub only mark the pieces of this lesson. Your copy doesn't have them.

## Change it yourself

- Set `hour: 19.3` to `hour: 12`.
- Set `season: 'autumn'` to `'winter'` or `'spring'`.
- Give `trailRadius` more swing: `85 + 30 * Math.sin(5 * angle)`. The trail, the trees and the camera follow, because they all ask the same function.

## What can go wrong

- **"Night is coming…" stays on a dark page.** The code stopped before the first picture. The browser's console says where: [a dark page](../when-something-is-wrong.md#a-dark-page).
- **The names from the plant import change.** `FoliageField`, `FoliagePlant` and `FOLIAGE_BUDGETS` are experimental and may change in any release. Your project keeps the engine it came with until you replace the file in `vendor`.

Next, [you walk around in it](2-walk.md).
