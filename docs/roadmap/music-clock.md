# One playhead for music and motion

Create one clock per independently playing song. At a fixed simulation tick, advance song seconds by the time that actually passed in the world. Sample once and let every system read that result, even when sound is muted. A lane repeats after its last subdivision.

```ts
import { MusicClock, inKey } from 'fresnel-engine/experimental';

const song = new MusicClock(108);
const light = [1, 0, 0, 0, 0.6, 0, 0, 0];
function tick(seconds: number) {
  song.seek(seconds);
  return {
    glow: song.envelope(light),
    walkCycle: (song.beat / 2) % 1,
    warningSeconds: song.align(0.91, 0.14, 0.8),
    pitch: inKey(61, 2, [0, 2, 5, 7, 10]),
  };
}
```

For an impact, play the attack now. Schedule its pitched accent at `context.currentTime + song.accentDelay(rate)`. A nearby sixteenth can delay only the accent, by at most 35 ms by default. The rate is song seconds per real second, e.g. 0.5 for half speed.

For a repeating instrument use `song.next(context.currentTime, rate)`. It gives the audio time of step `song.step + 1` inside a short lookahead window. Schedule each step once. After a stall play only the current step if needed. Cancel pending sources on seek, pause or speed change. No timers, nodes or buffers are created by the clock. The owner controls the transport, BPM and loop length.

Run `npx vitest run tests/musicClock.test.ts` for examples including fractional beats, a loop boundary and slow motion.
