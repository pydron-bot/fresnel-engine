# Fresnel 9 RC4 · From game sessions to reusable tools

[Replay a Nightfall sortie](https://deeek.org/fresnel-engine/replay/index.html) · [Inspect a city run](https://deeek.org/fresnel-engine/replay/index.html?game=city) · [Compiled examples](../../tests/docs/playback.ts)

## Record and replay

1. Open [Nightfall Array](https://deeek.org/fresnel-engine/tethered/index.html?map=nightfall) from the showcase. Deploy solo and move for several seconds. Finish the match or pause and leave it. Go back to **Replay** on the showcase. Choose **Your last sortie**. Training, spectating, private rooms and rounds with fewer than ten live samples leave the previous route intact.
2. In [After Hours](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1), finish Signal Run and open the city replay above. The best time for each completed contract has its own track. Repeat a contract to race its ghost in the actual city.
3. Drag the board horizontally to orbit. Drag the speed plot or time slider to pause and seek. **Follow** centres the camera on the marker. **Top view** aligns the map with the axes. Use **Reset** to return to the beginning.
4. The board uses the engine's WebGPU renderer and also runs on [WebGL 2](https://deeek.org/fresnel-engine/replay/index.html?backend=webgl). The board represents horizontal movement. Height, city building masses and inactive gaps are simplified. Shooting, other agents and vehicle damage are outside the track format.

The selector labels the bundled seeded TETHER bot recording and illustrative Curbside routes. Try [Low Key](https://deeek.org/fresnel-engine/replay/index.html?map=lowkey), [Northridge](https://deeek.org/fresnel-engine/replay/index.html?map=northridge) or [Test Lake](https://deeek.org/fresnel-engine/replay/index.html?map=testlake). The simplified boards follow the authored road bends and shorelines. After editing the maps run `node examples/replay/extract-regions.mjs` to refresh the atlas. Local routes take priority when present. The examples read from the same browser origin. Use the showcase game links above to populate the viewer. A standalone Curbside installation has its own save namespace. Transfer a campaign backup using My Maps to use those tracks in the showcase. TETHER stores just the most recent Nightfall path in `tether.nightfall.route.1`. Clear that entry or the site's storage to discard it. No route is uploaded.

## A reusable track

```ts
import { GhostTrack } from 'fresnel-engine/experimental';

const track = new GhostTrack();
track.record(0, 0, 0, Math.PI - 0.1);
track.record(0.2, 1, 3, -Math.PI + 0.1);
const saved = JSON.stringify(track);
const replay = GhostTrack.read(JSON.parse(saved));
const pose = { x: 0, z: 0, yaw: 0 };
if (replay.sample(0.1, pose)) console.log(pose); // 0.5 m, 1.5 m, about π radians
```

Call `record(timeSeconds, x, z, yaw)` from fixed updates. Positive local Z is forward at zero yaw. The recorder accepts at most five poses per second for ten minutes within ±100 km. It rounds to milliseconds, centimetres and milliradians. Playback binary-searches the timeline, interpolates heading over the shortest arc and writes into an existing object. When a gap exceeds 600 ms or 30 m, the marker disappears between the two known poses. Invalid data decodes to an empty track. A track is visual history and provides no proof of score or eligibility.

## Crowd contacts

`CrowdImpact` from `fresnel-engine/characters` maps a DMS articulated body onto a compatible crowd rig. Create a controller for each budgeted contact. Use a rest rig from `CharacterModel.cloneRig()`. Call `begin(rig, x, z, yaw, dx, dz, push)` with a horizontal impact direction and speed. On success pass the rig to `model.followRig(rig)`, step the contact before updating the crowd, then call `model.followRig(null, 0.35)` and `release()`. The caller chooses who receives a slot and when animation resumes. The [Curbside adapter](../../examples/curbside-city/pedRagdolls.ts) keeps the player's priority and limits this treatment to one eligible High or Ultra impact. An ordinary skinned character needs compatible bone names and offsets.

## Other changes in this build

- [Adaptive detail](mobile-budget.md) applies the phone weather controller to Curbside and an [opt-in Bay drive](https://deeek.org/fresnel-engine/bay/index.html?tier=phone&stop=handling&detailBudget=1). It uses measured frame intervals, separate from GPU timings.
- [Studio recovery](studio-recovery.md) preserves conflicting edits and the referenced GLBs. The Drafts dialog supports export and promotion.
- [Replication trials](replication-trials.md) model delayed, reordered and dropped packets. [Run the comparison](https://deeek.org/fresnel-engine/sync-lab/index.html#trial) to see bytes per simulation tick and recovery time. These are seeded simulations. The local WebSocket harness tests the transport separately.

## Verify from a checkout

Use Node 24 and a Chromium installation for Playwright. Headed commands need a display. On a headless Linux desktop use `xvfb-run -a`.

```sh
npm test -- tests/playback.test.ts tests/nightCircuit.test.ts tests/mobileBudget.test.ts tests/replicationRecovery.test.ts
npm run test:replication
npm run build
npm run test:package
npm run build:demo
npm run test:playback
npm run test:studio-recovery
```

Run `node scripts/sample-nightfall.mjs` to regenerate the 45-second reference match after simulation changes. The seed and selected bot index are reproducible. The original game repositories and their independent deployment paths are separate from the Fresnel editions.
