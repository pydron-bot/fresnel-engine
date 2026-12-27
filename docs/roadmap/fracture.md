# Things that break

A mesh breaks into its own pieces from the point where it is hit, or is cut along a plane. The pieces fit each other, are closed, and have an inside. The same seed gives the same pieces.

It is in `fresnel-engine/experimental`, so names may still change between releases. [Try it](https://deeek.org/fresnel-engine/features/fracture/index.html): shoot at a crate, a vase, a pane and a stone cat, or cut them with a drag.

The way to break a mesh is [three-pinata](https://github.com/dgreenheck/three-pinata)'s, by Daniel Greenheck (MIT, see [ASSETS_CREDITS.md](../../ASSETS_CREDITS.md)). The engine has its own code for it.

## Use it

```ts
import { Mesh, Scene, Vector3 } from 'three/webgpu';
import type { QualityTier } from 'fresnel-engine';
import {
  breakModel, BrokenPieces, brokenPiecesFor, InFrames, meshArrays,
} from 'fresnel-engine/experimental';

declare const scene: Scene, crate: Mesh, camera: { position: Vector3 }, tier: QualityTier;

// While loading: one buffer and one material for all that will ever lie about.
const limits = brokenPiecesFor(tier), pieces = new BrokenPieces({ ...limits, ground: 0 });
const work = new InFrames(), mesh = meshArrays(crate);
scene.add(pieces.mesh);

// It is hit at `point`, in the world, by something that moves along `velocity`.
export async function hit(point: Vector3, velocity: Vector3): Promise<void> {
  const impact = crate.worldToLocal(point.clone()).toArray();
  const model = await work.add(
    breakModel(mesh, { pieces: limits.pieces, triangles: limits.triangles, impact }),
  );
  crate.visible = false;
  pieces.add(
    model, crate.matrixWorld, { impact: point.toArray(), velocity: velocity.toArray() },
  );
}

export function frame(dt: number): void {
  work.frame(1); // about a millisecond, nothing when there is nothing to do
  pieces.update(dt, camera.position);
}
```

`meshArrays` takes the material's colour along, or of several materials each its own. Give `add` a `color` only to tint that.

Warm the pieces' shader up with the rest of the scene (`pipeline.registerPrewarm(pieces.mesh)`). After that nothing compiles.

## When to break

| | How | Good for |
|---|---|---|
| Ahead of time | `packBroken` in a build script, `unpackBroken` in the game | Many of the same thing, large models. Pieces don't know where they were hit. |
| While loading | Run the steps with `allAtOnce`, or `inSteps` with a rest | Things that will surely break |
| When it is hit | `InFrames` | Up to a few thousand triangles. It breaks from the point of impact, some frames later. |

Everything is plain arrays, so the steps can also run in a worker of your own and the result be posted back.

## What it takes

Medians of 20 seeds, Node on one build machine (hive1). A phone takes several times as long.

| Pieces | 10 | 30 | 60 | Longest step |
|---|---:|---:|---:|---:|
| Crate | 1 ms | 4 ms | 10 ms | 0.8 ms |
| Glass pane, straight through | 1 ms | 3 ms | 7 ms | 0.6 ms |
| Vase, 384 triangles | 4 ms | 10 ms | 17 ms | 0.8 ms |
| Figure, 2,500 triangles | 11 ms | 19 ms | 31 ms | 1.1 ms |

The very first break of a page is slower, because the browser compiles the code then: single steps of up to 6 ms. Break something small while loading.

The pieces have more triangles than the whole: a crate in 30 pieces about 1,000, the figure 6,500. `BrokenPieces` draws no more triangles of one thing than its limit, and leaves the smallest pieces out beyond that. A crate never comes near it; a round thing does, because its own triangles go along. So give `breakModel` the same `triangles`: it breaks into fewer pieces until all fit, and `why` says if even two don't. Then use a simpler mesh, or a higher limit. `BrokenPieces` warns once in the console when more than a tenth of a thing is missing.

A model broken for one tier (`packBroken`) is best kept once for a phone and once for the larger ones.

## Which meshes

- **Closed** is best: every side of every triangle has a neighbour. Points in the same place are joined first, also where they differ by a rounding error (up to three millionths of the size).
- **With holes**, such as a crate without a bottom: each hole is filled, flat. A hole without a width, where a point of one side lies on an edge of the other, is closed as well.
- **Open all over**, or flat: the hull is broken instead, or with `open: 'box'` its box. `how` and `why` in the result say what was done. It never throws for what a mesh is like.
- **Of many parts**, such as a bench: parts that don't touch become pieces of their own. `apart: false` keeps what lies in one cell together, so that there are about as many pieces as you asked for.
- Colours go along (one for each triangle), and so do texture coordinates. On the inside they are metres across the face, divided by `uvScale`. Textures of the inside: `insideColor`, a colour node.

## The pieces

- One draw for all of one `BrokenPieces`, and one more for the shadow. None while nothing is broken.
- The thing may be turned, scaled and mirrored (a negative scale).
- They fall with `gravity`, 9.81 m/s² by default. In a game where cars and debris fall faster, give them the same.
- They are boxes to the physics ([`RigidFragments`](rigid8.md)): they know the ground (`ground`, a height or a function) and the other pieces of the same thing. They don't know walls, cars or people.
- They sleep once they lie still, go after `stay` seconds or beyond `far` metres, and make room for the next thing when there are too many: the oldest goes at once. `room` tells beforehand how old that one is, in seconds, and is `Infinity` while there is a free place.
- `push` is a blast among them. `hit` finds the piece on a line; `pieceMesh` and `remove` let you break it again.
- With motion blur or temporal antialiasing, pieces leave no motion vectors of their own.
