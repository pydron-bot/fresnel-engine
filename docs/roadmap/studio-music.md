# Music in Fresnel Studio

Open the [music editor](https://deeek.org/fresnel-engine/studio/music.html) or choose **Scene → Music → Open music editor** in classic Studio. For local development run `npm run studio` and open `music.html` on the printed origin. The score editor and sequencer come from Exo Genesis. Playback uses Fresnel's procedural Web Audio engine.

## Score a scene

1. Tap **Listen** to start Night Ferry. Section A plays twice, B answers it, and A returns. The eight bars last 20 seconds at 96 BPM. The first tap enables sound.
2. Stop playback. Select **B**, choose **Melody** and tap the grid to place a note. Drag a note to move it or drag its right edge to extend it. **Erase** removes notes. On a phone, **Pan** lets you scroll without drawing. Choose **Draw** to resume editing.
3. Tap a bar number to edit the notes as text. Try `D5 - E5 - F#5 - E5 D5` on the melody lane. A dash holds a note and a dot rests. The same sheet has a second melody, a written bassline and a rhythm part. An empty chord field holds the previous chord. One row in the roll is one semitone.
4. Use **Loop it** below the roll to audition a section. Check the enabled layer buttons and the instrument gains if a part is silent. The step sequencer plays drums and bassline independently. **Drums** above it switches to a named beat; a bar plays that beat when you type its name in the bar's **Beat** field. Tap a drum step to cycle through a hit, a soft hit and a rest. Each track wraps at its own length.
5. Select a block in the arrangement and use the arrows to move it. **+ add** appends an occurrence. The × on a block drops that occurrence. **Delete** below the roll removes a section and every occurrence. Use **Undo** or **Redo** to compare edits.
6. Return to the [scene editor](https://deeek.org/fresnel-engine/studio/index.html?sample=signals) on the same site and browser. Under **Scene → Music**, choose **Attach draft** and press **Play**. Pause freezes the audio clock. Stop releases the audio context. The scene keeps an independent copy. Attach again to pick up edits or **Detach** to remove it.
7. **Export** in the scene editor includes the attached track. **Export JSON** saves the score by itself. To change an attached score in a different browser, import that JSON in Music, edit it, then attach the draft again.

## Presets and files

**Load preset** offers a blank score, Night Ferry and 42 Exo Genesis songs grouped under Title, Day, Night, Tension and Scores. Search for a name or group. Press Enter to open a single match or jump to the list. Choosing a song clears the search and keeps playback running if you were listening. Studio requests the selected JSON file at that point. A song you have not loaded may need a connection. Opening the editor leaves your draft alone. Choosing a replacement after editing asks first. **Undo** restores the previous track, including any changes you made.

### Try the instrument controls

1. Search for **Bright Works**, load it, and tap **Listen**. On a phone, **Sound ↓** jumps to the instrument groups. **Score ↑** goes back. The playback button beside Sound works while you scroll.
2. Open **Pad**. Try **Detune** at 19 cents, **Slide in** at 140 cents and **Warble** at 0.25. Tap **?** for the range and what to listen for. Each completed edit creates one undo step. The next scheduled notes use the change. Drag a slider to hear a change and release to save one undo step. A drag back to where it began, or a scroll that starts on a slider, changes nothing. Undo keeps your section, lane and loop. Changing the room, sends, game layers or seed restarts a written score at the start of the current bar.
3. Clear an optional number or tap **↺**. The displayed Auto value is the fallback. For example, an empty longest chord uses the shortest chord length. An empty setting stays absent in JSON. Entering zero keeps an explicit zero where the range allows it. Select **Auto** to remove a menu override.
4. In **Mood sections**, add a four-chord section and tap layer names to choose what plays. Order sections with **Earlier** and **Later**. Edit the **Chord palette** or **Melody phrases** the same way. Use **Next chord** to advance a free mood or **Write a score** to put its chords in bars. For the reverse, add a palette chord if needed and choose **Use palette without score**. Removing the score clears the arrangement too.
5. Load **Landfall**. The bell gaps now say when they are unused. Under **Track**, set **After score** to drift, then enter `pad bass bells` in **Layers after score** or tap the layer buttons. A warning below a field names any unrecognized notes or layers. For **Musical key**, `Am` and `A Minor` both give `A minor`. A rejected key leaves the previous one playing. Text a song cannot hold, such as a beat that does not exist, goes back too, and the reason stands under its field. **Section order** removes the custom arrangement so each section plays once in order.
6. **Layer sends** adds hall or echo to a single layer. Clear both boxes to remove that send. **Game layers** sets the named drum beat, repeated chord figure and pulse a game can bring in. **Hear game layers in preview** auditions them without changing the file. Drive and ostinato need written bars.

A named beat defaults to full gain. The throughout pattern defaults to zero. To duck the backing, use a full kick (`x`) in a named beat. A soft kick (`o`) leaves it alone. For a cymbal at a change of section, enable **crash** in the incoming section and raise **Crash** in Drums.

| Screen | Groups closed | Pad open | Drum rows |
| --- | --- | --- | --- |
| 390 × 844 | [Portrait](studio-proof/music-portrait-closed.jpg) | [Controls](studio-proof/music-portrait-open.jpg) | [Steps](studio-proof/music-portrait-steps.jpg) |
| 844 × 390 | [Landscape](studio-proof/music-landscape-closed.jpg) | [Controls](studio-proof/music-landscape-open.jpg) | [Steps](studio-proof/music-landscape-steps.jpg) |
| 1360 × 920 | [Desktop](studio-proof/music-desktop-closed.jpg) | [Controls](studio-proof/music-desktop-open.jpg) | [Steps](studio-proof/music-desktop-steps.jpg) |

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

Run these additional checks from the repository root after building Studio.

```sh
npm test -- tests/musicLibrary.test.ts tests/studioMusic.test.ts
npm run test:studio-music-audio
ROADMAP_SHOTS=/tmp/music-review npm run test:studio-music-controls
```

The library test reads the TypeScript definition and checks every key against the control groups and the dedicated editors. Each song passes through the reader and JSON writer.

The audio check renders the opening six seconds of every song at 44.1 kHz in stereo with the preview gain and compressor. With the score frozen and air disabled, it requires finite samples, RMS above 0.001 and peaks below full scale. A separate live startup at zero level requires a peak of zero.

The last check uses Chromium at the three viewport sizes above. It checks deferred loading, search, five edits during playback, cancellation, undo, reload, export, import, clearing an override and changing a mood section.

It also tests the first tap after typing (a step, a section, a chord, a bar number), the keyboard's place in the step sequencer, a value half typed while the music moves on, the bar during live edits, preserving the loop and lane on undo, keeping crash in a full layer list, undo from a slider, a slider only brushed by a scroll, refused text, and undo from a free mood back to its score.
