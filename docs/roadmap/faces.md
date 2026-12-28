# Lively faces

People who blink, whose eyes go to things before their head does, whose mouth opens when they speak, and who are calm, happy, angry, afraid or hurt.

It is in `fresnel-engine/characters` and still experimental, so names may still change between releases. [Try it](https://deeek.org/fresnel-engine/features/faces/index.html): one face, large, that follows your finger, and a crowd of 40 behind it.

## In a crowd

`CharacterBodies` hands the heads of the nearest people over by itself. The bodies' files stay as they are.

```ts
import { Scene, type PerspectiveCamera } from 'three/webgpu';
import { CharacterBodies } from 'fresnel-engine/characters';
import { SpeechMeter } from 'fresnel-engine/experimental';

declare const scene: Scene, camera: PerspectiveCamera, voice: AudioNode;

const people = new CharacterBodies(scene, 'assets/people', {
  bodies: ['clerk', 'guard'],
  lod: { distance: 14, split: true, near: 10 },
  faces: { count: 4, distance: 12 }, // the four nearest within 12 m
});
const guard = people.create('guard'), meter = new SpeechMeter(voice);
guard.faceLook = { eyes: 0x3c5a72, jaw: 0.8, stubble: 0.5 };

export function frame(dt: number): void {
  guard.face.mood = 'angry';
  guard.face.look(camera.position);
  guard.face.loudness = meter.read();
  guard.update(dt, 0);
  people.flushAll(undefined, undefined, camera.position, undefined, dt);
}
```

`face` may be set for everybody: it shows once they are near enough. `faceCount` turns the number down, 0 is off.

- `look()` takes a vector that moves or a new one every frame. A new place within 0.3 m of the last is the same thing.
- `reset()` of a person makes the face calm, silent and looking at nothing. `faceLook` stays, as the outfit does: give the next person their own.
- Nobody near means no faces to draw, so a loading screen that compiles only what it sees leaves their shader for the first person who comes close. Name them to it: `pipeline.registerPrewarm(people.faces.mesh)` before `pipeline.prewarm()`.
- The sky's reflection in the eyes goes away with `people.setLighting(night)`. `livelyFaceGlint.value` says how bright it is by day (0.9).

### Hair, and who looks like whom

```ts
import { someFace, type CharacterModel } from 'fresnel-engine/characters';

declare const clerk: CharacterModel, guest: CharacterModel;

clerk.faceLook = { hairStyle: 'tied', old: 0.6, full: 0.4 };
guest.faceLook = { ...someFace(12), hairStyle: 'curly' }; // the same face for the same number
```

- `hairStyle` is one of `HAIR_STYLES`: `none`, `buzz`, `parted`, `curly`, `long`, `tied`, `locs`, `shaved`, `thinning`. Solid locks, nothing see-through, in the same draw as the face.
- Leave it out and a person wears the cut nearest to the hair they were given (`look`). Whatever else `faceLook` doesn't say comes from `someFace`, so nobody has the same face as the next one.
- Under a hat the hair lies flat. What hangs below the hat stays.
- `far: false` in `faces` leaves the small bodies in the distance without a face. Otherwise they have eyes, brows and a mouth: 22 triangles in the draw they are in anyway.

## For a player with bones of their own

```ts
import { type Group, type Object3D, type Vector3 } from 'three/webgpu';
import { dropHeadParts, FaceMotion, humanoidDims, LivelyFace, mergeRigidParts, type CharacterBodies } from 'fresnel-engine/characters';
import type { AnimCharacter } from 'fresnel-engine/experimental';

declare const people: CharacterBodies, character: AnimCharacter, body: Group, head: Object3D, bones: Object3D[], door: Vector3;

dropHeadParts(body, true); // before the parts are merged; true: the still hair too
mergeRigidParts(body);
body.updateMatrixWorld(true);
const rest = head.matrixWorld.clone().invert();
const face = people.faces!.add(new LivelyFace({ skin: 0xc08a66, hair: 0x2b1c14, hairStyle: 'parted' }, humanoidDims()));
const motion = new FaceMotion(1);
motion.look(door);

export function frame(dt: number): void {
  character.look(motion.forHead); // the same thing, a moment after the eyes
  character.update(dt);
  character.write(body, bones);
  body.updateMatrixWorld(true);
  face.place(head.matrixWorld, rest);
  motion.update(dt, face, face.matrix);
}
```

Without a crowd, `new LivelyFaces()` draws them: add its `mesh` to the scene and call `update()` every frame. Its second argument `'standard'` lights them like a body with a standard material.

## How it works

- One head for everybody, 5,000 triangles and as many again for hair, worked out from numbers when it is first needed. The slits of the eyes and the mouth are real ones, so lids and lips close.
- A shape is the difference between two such heads. There are 12 that move (lids, jaw, corners of the mouth, lips, brows) and 8 that make one person differ from the next (narrower, fuller, longer, older, softer, nose, lips, jaw). `FACE_SHAPES` lists them.
- Iris, lips, brows and stubble are painted by where a spot is on the still face, so they are sharp however near you are, and eyes turn without moving a vertex.
- Every cut has the same corners joined in the same way, a shell and 56 locks. So a cut is only a table of places, and changing it compiles nothing.
- Each pixel works out only the part it shows. On a Quadro P1000 at 1280 x 720 four faces with hair close by cost 0.6 to 1.0 ms, depending on its clock, as much as four without hair did before.
- All faces of a game are one draw, with one row of numbers each. In the crowd's own draw the still head of that person is put away by the same switch that hides hats.
- `FaceMotion` has its own seed and its own clock. It never asks a game's random numbers, and nothing of it belongs in a save.

## Limits

- Speech opens the mouth by its loudness. Lips are not read. Browsers give no sound before the first touch or key; until then, and while the sound is stopped, `SpeechMeter.read()` is 0. Call `resume()` on the `AudioContext` in a `pointerup` or `keydown` handler.
- The far, small body has a still face. A lively one needs the near body.
- Bodies without the engine's own head parts (`<name>_head` and so on) keep the head they have.
- Hair is stiff: it doesn't swing, and long hair goes through a raised shoulder.
- Only the faces that move have these cuts. Everybody else keeps the body's smooth hair, so somebody who comes near changes from one to the other at `distance`.
