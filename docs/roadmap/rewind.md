# Take hold of time

`Rewind` (`fresnel-engine/experimental`) keeps the last minute of a [physics world](physics-world.md). Pause it, go back to any
moment, turn the camera round it, let it run slowly or backward, and play on from there. The page is
[Take hold of time](../../examples/features/rewind/): two cars crash, and the second time you brake.

```ts
const time = new Rewind(world, {
  seconds: 60,
  parts: [{ save: () => [health, ammo], load: ([h, a]) => { health = h; ammo = a; } }],
});
world.on('hit', (e) => { if (e.impulse > 700) time.mark({ at: e.point.clone(), impulse: e.impulse }); });

time.update(dt);          // every frame, in place of world.step(dt)
time.hold();              // everything stands still; the camera is yours
time.show(time.last - 3); // three seconds back
time.go();                // and on from there
time.rate = 0.1;          // a tenth of the speed
```

While time is held, `rate` runs what was: 1 on, -1 backward. Read the bodies with `world.position` as always; between two
steps they are in between.

## How it works

The world's `snapshot()` is its whole state as bytes. `Rewind` takes one after every step. One in 30 is kept whole; the others
keep only the bytes that differ from the step before, in runs. To show a moment, the whole one before it is read and the
differences are laid over it. A body that sleeps differs in nothing and costs almost nothing.

The world is the same to the bit afterward, so the same input gives the same crash. `go()` cuts off what came after: it hasn't
happened.

**Your own numbers** go along as `parts`: health, a clock, the seed of a random number. What a part forgets stays as it is
*now*, and that is the usual mistake.

**Effects aren't kept.** `mark` notes that something happened. Draw sparks, glass and dents from how long ago that was, and they
run backward too. An effect that adds up from frame to frame can't.

## What it costs

Measured on a small PC (hive1), with the page's crash over a full minute:

| | bodies | memory | reaches back |
|---|---|---|---|
| `phone` | 97 | 29.5 MB | 60 s |
| `high` | 151 | 58.7 MB | 58 s |

Keeping a step takes 0.2 to 1 ms with 150 bodies. With more going on than fits in `budget`, it reaches back less far; it never
takes more. **No phone has been measured.**

## Limits

- It keeps a `PhysicsWorld` and your parts. Traffic, crowds and the older vehicle classes keep their own state and don't go back.
- Everything that changes the world must go through its steps. A world that was restored by something else throws.
- Sound isn't played backward. The page is silent.
- What was removed from the world comes back as it was; what you made for it (a mesh, a sound) is yours to bring back.
