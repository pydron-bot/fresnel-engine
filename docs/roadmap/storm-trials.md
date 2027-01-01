# Skarv · reading a squall

Run the examples server, then open
`/storm-trials/index.html?tier=phone` or `?tier=high`. Append
`&webgl` to force WebGL 2. The page has no sound or rescue controls.
It uses Storm Rescue's coast and sea models, wind, shelter, depth and
tier limits, Fresnel StormSea and a short camera track. The trees, flag,
gull poses, rescue marker and droplet batch belong to this trial. The
western light is a landmark in this reduced scene.

[Phone comparison](../proof/j305/storm-phone.jpg) ·
[High comparison](../proof/j305/storm-high.jpg)

The sheets show off on the left and on at right. The first row isolates
the travelling gust. The next two isolate the lamp at pickup and entry.

1. Press **Gust**. Toggle **Travelling gust**. Baseline movement has
   local phases. In the trial one crest passes the western harbour wall
   at three seconds, then moves eight metres per second along the game's
   wind direction. Watch the flag, trees, gulls, spray and rain together
   during **Run approach**.
2. Press **Pickup**. Toggle **Light the rain and spray**. The lamp
   stays on. Its cone brightens particles already in the batch, leaving
   a clear central angle and fading to zero before the survivor.
   Drops lose contrast towards both the axis and the edge. The light
   also falls off along the beam and with the distance to the target.
   At entry this removes the bright ring around the jacket.
3. Drag back to zero. The jacket is already visible in both versions.
   There is no evidence here of earlier detection. Try steering by the
   buoy and identifying the jacket in the real game before adopting this.

## Cost on this page

Software Chromium, WebGPU. CPU is milliseconds spent updating poses and
weather per step, median of seven sets of 24 after warmup. The machine
was shared. The timing spread is larger than some differences. These
figures cannot establish a hardware speedup or a GPU frame time.

| Tier and switch | CPU off / on | Draws either way | Triangles either way | Lit particles on |
|---|---:|---:|---:|---:|
| Phone gust at 3 s | 0.583 / 0.329 | 37 | 25,642 | lamp trial off |
| High gust at 3 s | 0.621 / 0.567 | 38 | 63,412 | lamp trial off |
| Phone beam at 8.4 s | 0.488 / 0.554 | 22 | 20,845 | 42 |
| High beam at 8.4 s | 1.617 / 2.754 | 22 | 57,896 | 118 |
| Phone beam at entry | 0.183 / 0.217 | 46 | 26,099 | 72 |
| High beam at entry | 0.900 / 0.908 | 46 | 57,052 | 322 |

Phone retains 960 rain and 290 spray slots. High retains 3,600 and
780. A moving treetop initially changed the count by one draw on High.
The six trees now share one instanced batch with a bound covering the
entire bend. Counts stay equal on both backends.

At entry, orange pixels in the projected jacket area stayed at 15 on
Phone and 43 on High with either lamp setting on WebGPU. WebGL 2 gave
15 and 42. At pickup they stayed at 147 and 408 on both. Wind moves
the droplets independently of lighting. On High at three seconds the
wind change alone moved the count from 80 to 73. Check readability in
motion on a real screen before deciding. The pixel count is a proxy.

## Repeat the comparison

```sh
npm test -- tests/stormTrials.test.ts
node scripts/storm-trials-smoke.mjs
node scripts/storm-trials-smoke.mjs --high
node scripts/storm-trials-smoke.mjs --webgl
node scripts/storm-trials-smoke.mjs --high --webgl
```

Set `ROADMAP_SHOTS` to a different directory for each run to save the
nine views, including the held frame after rotating the touch viewport.
