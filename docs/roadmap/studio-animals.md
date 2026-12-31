# Make a rigged animal

Open **Studio → Animal designer**. Pick an existing project or create **My models**. Inside a project, use **New → Animal designer**. Every design begins with the [sable shepherd](../benchmarks/studio-animals/README.md).

1. Choose a species and breed. Each breed has its own shape or coat defaults. Try **Cow → Longhorn**, then **Young** to see the shorter body, larger head and absence of horns. **Senior** lightens the muzzle.
2. Set the scale from 50% to 180%. The footer gives the approximate standing shoulder height in centimetres. Drag to orbit, pinch to zoom or choose a fixed angle.
3. Scroll down to set coat and accent colours. **Natural** follows the species. **Solid** ignores the accent. **Socks**, **Saddle**, **Spots** and **Stripes** replace the natural markings. Undo and redo track changes to the model. The name is separate.
4. Choose a motion. Pause to inspect the shape. Hoofed animals fold their legs under the chest when seated. Stand, Walk, Trot, Run, Sit and Sleep are separate loops. Movement plays in place. Drive the animal's position in game code.
5. Choose the detail you intend to ship. **Save animal** adds a GLB to the project. In **Assets**, select the model and **Place in scene**, or **Edit animal** to update it in place. **Export GLB** writes an independent copy. **Open GLB** reads the settings of another animal made by this designer.

| Detail | Triangle limit including eyes, nose, hooves, horns and mane | Shepherd |
| --- | ---: | ---: |
| Near | 20,000 | 19,256 |
| Middle (default) | 8,500 | 6,984 |
| Far | 3,000 | 2,312 |

Each file contains one detail level, one skinned mesh, 25 bones, linear vertex colours and all six clips with the selected clip first. Save separate copies if you need multiple distances. Settings are stored in `asset.extras.fresnelAnimal` version 1. A converter that discards extras can retain the visible model but loses the editable recipe. The preview uses the exported file itself. Coats use vertex colours without individual strands. Far simplifies each part separately, so fine facial features and bent legs can become angular.

## Example

From a Studio tool in this repository, make a young retriever and inspect its saved recipe.

```ts
import { start, readAnimal } from './examples/studio/animals/design';
import { animalGlb } from './examples/studio/animals/asset';

const pup = start('Dog', 'Golden retriever');
const { bytes, triangles } = animalGlb({ ...pup, age: 'Young', motion: 'Sit', pattern: 'Socks' });
console.log(readAnimal(bytes).breed, triangles);
```

## Verification

```sh
npx vitest run tests/studioAnimals.test.ts tests/animals.test.ts
node scripts/studio-animals-smoke.mjs --webgl
node scripts/studio-animals-smoke.mjs
```

The browser script exercises 390 × 844 portrait and 844 × 390 landscape. Use ROADMAP_SHOTS for a local capture directory. The tests check actual exported geometry, animation tracks, malformed settings, reload and replacement. Software rendering cannot establish a phone frame budget.
