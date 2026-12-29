# School enemies in three dimensions

Run `npm run dev` and open `/mo-person/school.html`. Start with **All**, then tap **Whispers** to inspect a single fold. Tap **Above** to switch between overhead and front, **Turn** to rotate by 45 degrees or drag to select any angle. **Pause** holds the jaw pose. Reduced motion starts paused. Add `?webgl` for WebGL 2.

![Ten Whispers, Roll Call and Perfect Score on a phone layout](school/gl-all.jpg)

| Study | Shape | Another angle |
| --- | --- | --- |
| ![Whispers](whispers.jpg) | ![Folded](school/gpu-whisper.jpg) | ![Open](school/gpu-open.jpg) |
| ![Roll Call](roll-call.jpg) | ![Curling pages](school/gpu-book.jpg) | ![Arm](school/gpu-book-angle.jpg) |
| ![Perfect Score](perfect-score.jpg) | ![Stamp](school/gpu-stamp.jpg) | ![Grid under the stamp](school/gpu-stamp-angle.jpg) |

| Model | Triangles each | Instances | Draws |
| --- | ---: | ---: | ---: |
| Whispers | 46 | 10 | 1 |
| Roll Call | 1,628 | 1 | 1 |
| Perfect Score | 1,037 | 1 | 1 |

Together the models use three materials and 3,125 triangles. The gallery readout includes the renderer’s fullscreen color conversion, so it shows four draws and 3,126 triangles. Software WebGL 2 and WebGPU agree. No hardware timings.

The three factories live in [examples/mo-person](../../../examples/mo-person). `rollCall()` and `perfectScore()` return ordinary meshes. For a flock, call `whispers()`, set its mesh’s instance transforms, mark `instanceMatrix.needsUpdate` and call `computeBoundingSphere()` when the bounds change. Update `setTime(seconds)` once per frame. The shader uses the instance index to offset each jaw’s phase. The fold must happen before Three applies the instance matrix. Doing it afterward collapsed the ten mouths into a single spot.

```sh
npm test -- tests/moEnemies.test.ts
ROADMAP_SHOTS=$(mktemp -d) node scripts/mo-school-views.mjs
```

The browser check looks for separate positions in the group view and measures pixel changes between open and closed poses. The outer paper folds can appear very thin edge-on. These are models for review. Combat, collision, the pencil swipe and the stamp strike are still separate work.
