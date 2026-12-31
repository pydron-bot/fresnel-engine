# Listening to Fresnel

Run `npm run dev` and open **Features → Sound**. Start at a low volume. All four experiments synthesize their sounds after input. They need no recordings or speech. Both the phone and desktop versions have touch controls.

| Page | First thing to try | Listen for |
| --- | --- | --- |
| A place that lives by ear | Tap the pond. Start running, then stop. | Nearby creatures fall quiet. Rain has a different rhythm on each surface. A day takes two minutes. |
| A mix that listens | Tap the street. Switch the mix off and back on. | A hundred competing sounds take turns. Switch off ringing before trying a blast if you prefer. The ring on screen shows direction. |
| Rooms you can hear | Bounce a ball in the tunnel, then the forest. Turn off the room. | Early reflections, flutter and the tail fall away in the open. Try a wall between you and the ball. |
| The sound of materials | Tap raw oak. Choose Half Plank. Try a larger size, then drag with Scrape. | Halving the bar raises the pitch. Before replaces the material with a generic thud. Storm requests 40 hits with a cap of 24 simultaneous sounds. |

## Using the two new trials in a game

Call this once inside a tap handler. A game that already owns an audio context can pass an existing bus from that context to both constructors. Dispose each effect when leaving the scene. The owner closes the context.

```ts
import { roomSound, materialSound } from 'fresnel-engine/experimental';

function start(context: AudioContext, bus: AudioNode) {
  void context.resume();
  const room = new roomSound.RoomSoundEngine(context, bus);
  const objects = new materialSound.MaterialSoundEngine(context, bus);
  const walls = roomSound.buildDemoAcousticWorld();
  room.update(roomSound.estimateRoomAcoustics([2, 1.6, 0], [3, 0.5, 0], walls));
  room.playBallBounce();
  objects.trigger({ recipeId: 'glass_clear', size: 'small', kind: 'hit' });
  return () => {
    objects.dispose();
    room.dispose();
  };
}
```

Update the estimate as the listener and source move. The trial samples box walls with 20 rays and models two early echoes. The existing reverb feeds four damped delays. Movement changes their settings without generating another impulse. The material example uses a separate dry path. Connect it to the desired bus to apply game effects.

Curbside uses the [sound desk](studio-sound-desk.md). The radio narrows and the street gains a wet return when tunnel depth exceeds 0.30. The effect releases at 0.12 to avoid toggling at the entrance. The pause sheet has a separate music setting.

## Measurements

Run `node scripts/sound-complete-cost.mjs` in a checkout with Chromium. The first run measured 480 frames per profile after 60 warm-up frames. It stepped 100 competing sources, 24 creatures, rain, foliage, town, hearing, spatial audio, the sound desk, room estimates, bounces and material impacts on one context.

| Chromium profile | Street sounds active | Creature limit | Mean JS per frame | p95 | p99 | Worst |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Phone, 390 × 844 | 14 | 6 | 0.22 ms | 0.60 ms | 1.00 ms | 1.90 ms |
| High, 1280 × 720 | 26 | 12 | 0.26 ms | 0.70 ms | 1.50 ms | 3.00 ms |

These are desktop CPU measurements for two quality settings. They exclude rendering and the Web Audio processing thread. The 1 ms target holds at p95. Individual frames exceeded it. A second run under concurrent test load reached 3.5 ms on Phone and 4 ms on High. A sustained hardware phone budget remains unverified.

The script renders the same dry input through the original and updated street, radio and score routes outside the tunnel. Both profiles had **0 changed samples out of 96,000** at 48 kHz. This checks the routing with a test signal. It does not compare an entire drive. A separate impulse through the live room effect measured left-channel tail energy from 100 ms after the impulse. The tunnel measured −9.53 dB, garage −12.80 dB, small room −13.88 dB and forest −28.93 dB relative to unit energy.

Run `node scripts/sound-complete-smoke.mjs` and repeat with `--webgpu`. The checks cover both layouts on each page, zero audio contexts before interaction, one running context after interaction, the material cap and browser errors. Set `ROADMAP_SHOTS` to a directory for screenshots. These software browser runs cannot judge speaker quality or iOS audio routing.

See the [phone workbench](studio-proof/sound/phone-material-sound.jpg) and [tunnel](studio-proof/sound/phone-room-sound.jpg) in software WebGPU.
