# Effects and 3D sound

In Storm Rescue turn the camera while listening to a nearby boat. The engine should change sides. A button sound should stay in the centre.

## Unlock on the first gesture

This example uses your `camera`. Invoke the audio start directly from a button. Waiting for a level to load first can lose the browser's permission to start sound.

```ts with=scene
import { SoundKit } from 'fresnel-engine';

const kit = new SoundKit({ horn: { near: 9, far: 120 } }, Math.random,
  { voices: 12 });
const start = document.createElement('button');
start.textContent = 'Enable audio';
document.body.append(start);
let audio: AudioContext | undefined;
start.onclick = () => {
  audio ??= new AudioContext();
  void audio.resume();
};

function listen(seconds: number) {
  const dir = camera.getWorldDirection(new THREE.Vector3());
  Object.assign(kit.ear, camera.position, { dirX: dir.x, dirZ: dir.z });
  if (audio) kit.step(audio, audio.destination, seconds);
}
```

## Connect the source

Call `listen` before submitting sources every frame. The example sets up the listener. A distance rule alone produces no waveform. Connect your game's sound to the source. For a moving loop submit the same source ID with its X and Z position and velocity in metres per second. Varying the ID creates competing voices. [The compiled sound example](../../tests/docs/sound3d.ts) includes moving sources, walls and a coastline.

Use `SoundSpace` for placed sources and `WideSound` for a shoreline. With walls, test one known obstruction before enabling a query for every source. On pause pass `null, null, 0` to `step` so loops can fade.

## Check the mix

A sound can be inaudible because the context is suspended, the bus is muted, the source is far away or the voice limit is full. Check in that order. Start with one dry source, then add attenuation and effects. Release audio resources when leaving the game.
