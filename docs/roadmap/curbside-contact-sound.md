# Curbside: car door contact sounds (Job 300)

- **Branch:** `feat/curbside-contact-sound` (base: `origin/wip/release-117` `636d43c26`)
- **Scope:** Trial 3 of `docs/roadmap/games-curbside.md` — car door contact sounds against a **metal post**, **wooden fence**, and **wall**.

## What was built

- [`examples/curbside-city/people/doorContactSound.ts`](../../examples/curbside-city/people/doorContactSound.ts):
  - `classifyDoorProp(kind)`: maps map-prop kinds to `metal_post` (`lamp_post`, `signal_pole`, `mailbox_post`, `parking_meter`, `bollard`, `hydrant`, `sign`), `wooden_fence` (`split_rail_fence`, `fence`, `bench`, `wood`, `crate`, `planter`, `picket`), or `null` (leaves soft/unrelated props silent).
  - `probeDoorContact(points, propsNear, wallHit)`: zero-allocation rising-edge probe along two outer-edge points of the swinging car door against Curbside's existing `propsAt` (`4 m` cell map) and `collision.resolveCircle(...)`.
  - `DoorContactSound`: reuses Curbside's existing `AudioContext` + `audio.output` (zero downloads, zero GPU memory, zero new render pass).
    - **Strictly one short voice at a time:** cancels/disconnects any active prior voice before starting a new one (`maxConcurrentVoices === 1`), plus a `140 ms` cooldown.
    - **Below speech + ducked under speech:** peak gain capped at `DOOR_CONTACT_MAX_GAIN = 0.18` (vs `citySounds` speech `1.7`), scaled by `sfxVol`, and ducked `× 0.35` (`DOOR_CONTACT_SPEECH_DUCK`) whenever `citySounds.onVoice` reports active dialogue/barks/scanner speech.
    - **Three distinct procedural acoustic signatures (`120–200 ms`):**
      - `metal_post`: bright dual-mode ring (`640 Hz → 620 Hz` triangle + `1,490 Hz` sine overtone, `200 ms`).
      - `wooden_fence`: warm hollow knock (`215 Hz → 142 Hz` sine + `465 Hz` overtone, `135 ms`).
      - `wall`: deadened masonry thump (`102 Hz → 56 Hz` sine + `190 Hz` overtone, `120 ms`).
- [`examples/curbside-city/people/doors.ts`](../../examples/curbside-city/people/doors.ts): optional `onSwing(angle, prevAngle, car, place)` hook on `InAndOut` (3 lines; door swing physics untouched).
- [`examples/curbside-city/game.ts`](../../examples/curbside-city/game.ts): wires `DoorContactSound` to `playerBody.cars.onSwing`, `citySounds.onVoice`, `window.curbsideDemo.doorContact`, and teardown `dispose()`.
- [`tests/curbsideDoorContactSound.test.ts`](../../tests/curbsideDoorContactSound.test.ts): verifies prop classification, edge probing, single-voice enforcement (`maxConcurrentVoices === 1`), speech ducking, distinct signatures across all three surfaces, short durations (`≤ 210 ms`), and safe disabled/null context no-op.

## Budget & memory impact

- **New render passes:** `0`
- **Audio downloads / assets added:** `0`
- **GPU memory / buffers added:** `0`
- **Persistent JS objects:** 1 `DoorContactSound`, 2 scratch `Vector3`, 2 scratch `{ x, z }` coordinates (`< 200` bytes).

## Checks

- `npx vitest run tests/curbsideDoorContactSound.test.ts` — **4/4 passed**
- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --noEmit` — **0 errors**
- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p tsconfig.examples.json` — **0 errors**
