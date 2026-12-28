# Music that follows the game

In the music editor play two contrasting sections at the same tempo. Choose one for ordinary travel and one for danger. A change needs enough time to be heard.

## Register your score

The caller supplies a button and the game's `MusicDef` data. Keep one director for the session. Start it in the button handler.

```ts
import { MusicDirector, type MusicDef } from 'fresnel-engine';

function soundtrack(play: HTMLButtonElement, tracks: MusicDef[]) {
  const music = new MusicDirector(tracks);
  play.onclick = () => { music.enable(); };
  return {
    update(time: number, daylight: number) {
      music.updateAdaptive(time, daylight);
    },
    danger(time: number) { music.reportCombat(time); },
    end() { play.onclick = null; music.dispose(); },
  };
}
```

Use the same simulation seconds for combat and updates. Daylight ranges from zero at night to one in full daylight. Register moods for the uses the game can enter. Play through sunset twice. The director should not switch tracks every frame near the boundary.

## Let the story take over

Call `holdMood` with a registered ID for a cutscene. Call `releaseHold` at its end, including the skip path. A quiet interior can use `setMuffled(true)`. Reset it when returning outside.

Each voice, effect and overlapping fade adds audio work. Start with one layer per mood. Test a hidden tab and a return from a phone call. An audio context can need a fresh gesture. Use the [sound guide](sound.md) to check the output route.
