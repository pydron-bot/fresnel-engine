# Music in Fresnel Studio

Open the [music editor](https://deeek.org/fresnel-engine/studio/music.html) or choose **Scene → Music → Open music editor** in classic Studio. For local development run `npm run studio` and open `music.html` on the printed origin. The score editor and sequencer come from Exo Genesis. Playback uses Fresnel's procedural Web Audio engine.

## Score a scene

1. Tap **Listen** to start Night Ferry. Section A plays twice, B answers it, and A returns. The eight bars last 20 seconds at 96 BPM. The first tap enables sound.
2. Stop playback. Select **B**, choose **Melody** and tap the grid to place a note. Drag a note to move it or drag its right edge to extend it. **Erase** removes notes. On a phone, **Pan** lets you scroll without drawing. Choose **Draw** to resume editing.
3. Tap a bar number to edit the notes as text. Try `D5 - E5 - F#5 - E5 D5` on the melody lane. A dash holds a note and a dot rests. The same sheet has a second melody, a written bassline and a rhythm part. An empty chord field holds the previous chord. One row in the roll is one semitone.
4. Use **Loop it** below the roll to audition a section. Check the enabled layer buttons and the instrument gains if a part is silent. The step sequencer plays drums and bassline independently. **Drums** above it switches to a named beat; a bar plays that beat when you type its name in the bar's **Beat** field. Tap a drum step to cycle through a hit, a soft hit and a rest. Each track wraps at its own length.
5. Select a block in the arrangement and use the arrows to move it. **+ add** appends an occurrence. The × on a block drops that occurrence. **Delete** below the roll removes a section and every occurrence. Use **Undo** or **Redo** to compare edits.
6. Return to the [scene editor](https://deeek.org/fresnel-engine/studio/index.html?sample=signals) on the same site and browser. Under **Scene → Music**, choose **Attach draft** and press **Play**. Pause freezes the audio clock. Stop releases the audio context. The scene keeps an independent copy. Attach again to pick up edits or **Detach** to remove it.
7. **Export** in the scene editor includes the attached track. **Get JSON** saves the score by itself. To change an attached score in a different browser, import that JSON in Music, edit it, then attach the draft again.

## Presets and files

**Load preset** offers a blank score, Night Ferry and six Exo Genesis presets. A free mood has a chord palette and can vary on each pass. Use **Next chord** to advance it or **Write a score** to lay its chords out in order. Use the mixer to adjust sound, tempo and step lengths. Scheduled notes can finish before an edit takes effect. Restart to hear a complete pass.

The editor keeps **one draft per browser origin**. Import and preset selection replace it. Undo lasts until the page reloads. Export JSON before changing tracks or clearing browser storage. If another tab saved a different draft, export your changes and reload before importing them. The editor works locally and never publishes your score.

The file contains one `MusicDef` object. Import accepts up to 256 KiB, 26 named sections, 64 bars per section, 128 arrangement entries and eight drum tracks. Section names must be unique and contain no spaces or commas. Files contain synthesized notes and settings. For a game, load the JSON from your own assets and start playback on a user gesture.

```ts
import { ProceduralMusicEngine } from 'fresnel-engine';
import { readMusic } from 'fresnel-engine/experimental';

export function playScoreFromTap(json: string) {
  const track = readMusic(json);
  const context = new AudioContext();
  const music = new ProceduralMusicEngine(context, context.destination, () => track, 0.5);
  void context.resume();
  return () => {
    music.dispose();
    void context.close();
  };
}
```

Classic scenes play one attached track. Tiled Worlds preserves it on import to tile 0,0 and export back to a scene. World Play, Curbside and TETHER have no automatic connection to the draft; [Curbside's own music](curbside-music.md) is written in code with the same engine. Cue labels describe intended use. Switching music as a mission changes requires game logic.

## Verification

Run `npm run build:studio` followed by `npm run test:studio-music`. To test a deployed copy, set `STUDIO_BASE` to its Studio directory URL including the trailing slash. The Chromium test checks touch edits, reload, playback through a real Web Audio analyser, JSON round trips and the scene playback lifecycle. It does not check physical speakers or phone performance.
