# Audio review (6.19)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

A review of the engine's sound stack: what it is, what was wrong, what 6.19 fixed, and what to build next.

## What there is

All of it is procedural Web Audio: there is no sample playback at all.

| Piece | File | What it does |
| --- | --- | --- |
| `AudioBus` | `src/core/audio.ts` | Its own `AudioContext`, made on the first `toggle()` inside a gesture. Master gain (0.32) → destination. Two endless loops: a wind bed and a sawtooth engine hum. One-shots: impacts, chimes, weapon sounds. Exposes `context` / `output` for a game's own voices. |
| `MusicDirector` | `src/audio/musicDirector.ts` | A **second** `AudioContext`: muffle low-pass → compressor → master. Picks moods (title / day / night / tension), crossfades by building a new engine, escalates to tension on combat. |
| `ProceduralMusicEngine` | `src/audio/musicEngine.ts` | Pads, bells, arpeggio, lead, drums, a convolution hall, ping-pong echo, an air bed. A 200 ms `setInterval` scheduler with 1.2 s lookahead on the audio clock. |
| `CarEngineAudio` | `src/audio/carSound.ts` | A pure, tested `EngineModel` (rpm, gears, clutch, overrun) driving engine and tyre voices that play into `AudioBus.output`. |
| `FormantVoice`, `drums.ts`, `noise.ts` | `src/audio/` | Formant vocal barks; 15 synthesized drums; one shared noise buffer per context. |

## Done well

- The music scheduler runs on `currentTime` with lookahead and resyncs after a main-thread stall without firing a
  burst of past notes (tested).
- `holdParamAt` (`cancelAndHoldAtTime`) cuts automation without clicks; exponential ramps end at 0.0001, never 0;
  `fin()` keeps NaN out of params in the music engine.
- The car sound keeps a pure, unit-tested model apart from its voices, caps parameter pushes to ~45 Hz, and fades
  old voices out before disposing them.
- Drum and music voices disconnect themselves `onended`; contexts are only made inside user gestures.

## Fixed in 6.19

| Problem | Effect | Fix |
| --- | --- | --- |
| No suspend on hidden tab | A backgrounded tab kept the wind, engine and tyre loops droning at their last pitch (rAF stops, nothing updates them) and the music playing (its scheduler is `setInterval`). | `suspendWhenHidden(ctx, wanted)` (`src/audio/lifecycle.ts`), used by `AudioBus` and `MusicDirector`. |
| `AudioBus.dispose()` left `enabled = true` | The next `toggle()` took the "turn off" branch: sound needed two clicks to come back. | `dispose()` resets the state. |
| `CarVoice.dispose()` only disconnected | Looping noise sources and oscillators kept running (and alive) after a dispose. | Sources are stopped first. |
| Tyre voice kept with `??=` | After the context changed (sound off and on) the tyres stayed bound to the closed context: silent. | Rebuilt with the engine voice when the context changes. |
| `ProceduralMusicEngine.setVolume` used `cancelScheduledValues` | Called during the fade-in, the gain snapped back to the fade's 0 start: a dropout. (No caller yet.) | `holdParamAt`. |
| `AudioBus` had no volume | Curbside's SFX slider only reached the radio; impacts, weapons, engine and tyres ignored it. | `AudioBus.setVolume(v)`; Curbside calls it from the slider (`sfxVol / 0.65`, so the default mix is unchanged). |

Tests: `tests/audioLifecycle619.test.ts`.

## What's next, by priority

1. **One mixer, one context.** Curbside runs two contexts (`AudioBus` and the radio's), and Sign Off writes its hit
   sounds into the music's muffle filter. An engine `AudioMixer` owning the single context, with category buses
   (`sfx`, `music`, `voice`, `ui`, `ambience`), per-category volume and mute, a limiter on the master, and **ducking**
   (music under dialogue and big impacts) would replace each game's own wiring. Persist the levels with `SaveStore`.
2. **Spatial audio.** Nothing uses a `PannerNode`; distance is a gain ramp, and the radio's "Doppler" sirens only
   scale gain. A `SpatialVoice` (HRTF on desktop, equal-power on phones), the listener following the camera each
   frame, inverse-distance rolloff, Doppler from velocity, and an occlusion low-pass when geometry is in the way.
3. **Voice limits.** `AudioBus` one-shots are unbounded (Curbside fires an impact for every crash within 60 m).
   Per-sound caps with stealing (oldest or quietest first) and a global budget; measure first with Chrome's
   WebAudio inspector.
4. **Off the frame.** The hall impulse (up to 12 s stereo with `pow`/`exp` per sample), the 11 s air bed and the
   car noise bank are built synchronously on the main thread, the hall inside a mood switch that can happen mid-game.
   Build them in `enable()` or with an `OfflineAudioContext`.
5. **Samples.** A `SoundLibrary` (`decodeAudioData`, a cache, streaming for long music) for games that want
   recorded sounds alongside the synthesized ones.
6. **Smaller items.** Clamp inputs that can reach params as NaN or invalid values (`playImpact` with a negative
   strength, `FormantVoice` pitch 0, `driveCurve(0)`); stop re-parsing scores and chords every scheduler tick;
   write the music `levels()` params only when they change; seed the cached hall and air buffers from the mood's
   own RNG so a seeded score is fully deterministic; retry `resume()` on later gestures and handle iOS's
   `interrupted` state.
