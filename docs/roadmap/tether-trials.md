# Rift Crossing · break test

Open `/tether-trials/index.html?tier=phone` on the running examples
server. Use `?tier=high` for the larger batch. This is a separate page
using TETHER's renderer and Rift Crossing map. A fixed six-second camera
track approaches the western pillar. The same two frames stand in for
the shooter and guard. It sends no network messages and makes no change
to a match. The approach is scripted. It does not simulate a full match.

- [Phone](../proof/j305/tether-phone.jpg) and [High](../proof/j305/tether-high.jpg)
  show the regular shield hit beside the trial, then an armour break
  and a miss in grayscale.
- [Phone spectator](../proof/j305/chase-phone.jpg) and
  [High spectator](../proof/j305/chase-high.jpg) follow the same approach.

## Listen

Tap **Play with sound**. Keep **Mono** on and **Ringing** off. A short
ally ping starts at 2.55 seconds. Four alternating capture tones start at
2.94 seconds. At 3.2 seconds a close impact competes with both over a
continuous engine. Toggle **Listening mix** and let the loop play again.
These are four generated non-speech signals, including the teammate's
ping. Both passes use the same buffers, positions and playback chain.
The switch changes the priority and loudness window in ListeningMix.

A five-second offline audio test measures both alert frequencies in
four 200 ms windows of the rendered mono output. Values give tone energy
relative to everything else. A larger number means a more prominent
warning. The channels matched sample for sample. All four sources were
active at 3.34 s. The highest sample magnitude was 0.436.

| Outlet | Plain | Listening | Script time per step, plain / listening |
|---|---:|---:|---:|
| Phone | −13.93 dB | +0.67 dB | 108 / 94 µs |
| High speakers | −21.45 dB | +0.80 dB | 49.6 / 46.4 µs |

## Inspect

Choose **Shield**, then toggle **Break shapes** at the held instant.
The original burst stays. One pooled batch adds a segmented ring around
a broken shield or two falling banks of heavy plates for armour. Both
use an unlit fading material, clear of the centre. **Wall miss** reuses
the actual impact event and hides the batch. Enable **Grayscale** and
try each in **Spectator**. **Inspect hit** holds 160 ms after the hit.

| Shield at the held frame | Draws off / on | Triangles off / on | Batch update off / on |
|---|---:|---:|---:|
| Phone | 119 / 120 | 216,353 / 216,569 | 0.26 / 14.80 µs |
| High | 395 / 396 | 1,175,200 / 1,175,632 | 0.32 / 60.58 µs |

The extra 18 or 36 boxes share one instance buffer. CPU values are
averages of 5,000 updates for the batch and 250 steps for audio on a
busy shared machine. Software Chromium measures script time and submitted
geometry here. It cannot predict a phone's GPU cost, the audibility of
actual game assets or how a full firefight feels.

## Repeat

```sh
npm test -- tests/tetherTrials.test.ts
node scripts/tether-trials-mix.mjs
node scripts/tether-trials-smoke.mjs --phone
node scripts/tether-trials-smoke.mjs --high
```

Append `--webgl` to a browser run to test fallback without WebGPU.
Set `ROADMAP_SHOTS` to save the player, grayscale and chase views.
