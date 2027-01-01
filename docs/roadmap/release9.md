# Fresnel 9.0 integration and phone walkthrough

[Release review](nine-final.md) · [Current plan](../../plan.md) · [Support matrix](support.md) · [RC19 snapshot](../archive/roadmap/release9.md)

Use the scenes below for a quick functional check. For release qualification, [record a device session](support.md#measure-a-device) and follow the [hardware procedure](production-plan.md#hardware-and-release-checks).

## A phone walkthrough

1. In [Amber Reach](https://deeek.org/fresnel-engine/stream-lab/index.html), open the tile map and jump 4,096 km. Check the tile count while the new terrain appears. In [Moonrise](https://deeek.org/fresnel-engine/bay/index.html?stop=moon), drag around the sailboat and change the hour.
2. Open [Recovery](https://deeek.org/fresnel-engine/bay/index.html?stop=recover). Replay at half speed, then compare a diagonal shove with the original Step response. On level ground Recovery held 116 of 128 simulated trials. Six fell and six were unstable. The [sweep](step17.md) describes the conditions.
3. Select a button in [Call station](https://deeek.org/fresnel-engine/bay/index.html?stop=reach). At the [crossing](https://deeek.org/fresnel-engine/bay/index.html?stop=crowd), close the shortcut when occupied. The pedestrians should wait or go around the planters.
4. Launch [Wet handling](https://deeek.org/fresnel-engine/bay/index.html?stop=handling) for the driving course. Run the [road comparisons](frame23.md) separately. Enable **FPS and CPU/GPU time** under Options for a live counter. GPU time is available only when the renderer supplies timestamp results.
5. Try [Studio Signals](https://deeek.org/fresnel-engine/studio/index.html?sample=signals). Play the gate sequence, stop, change a wait and apply the shader. The [Relay Lab](https://deeek.org/fresnel-engine/sync-lab/index.html) lets you test delay and reconnect entirely within a browser.
6. Take the [pickup](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&vehicle=pickup&seed=17&hour=16.5) through Glass Heights. Brake, turn, then orbit to inspect the cab and wheel arches. Try the [police SUV on wet streets](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&vehicle=police_suv&hour=22&rain=1) in chase and overhead. Use the [RC11–14 comparisons](https://deeek.org/fresnel-engine/#milestones) for frame pacing and material tests.

## Integrating the candidate

Use Node 24. From the repository run `npm ci`, `npm run build` and `npm run test:package`. `npm run test:external` goes further: it [builds and plays a whole game](external-game.md) on the packed library. To test another project, run `npm pack` and install the resulting tarball there with matching Three.js r186 and its types. The [packaging guide](packaging9.md) covers module resolution. The candidate is distributed here through source and the showcase. Pin the revision when using preview APIs.

The character kit owns `createReachLayer` and `createBalanceTrial`. If you tried the 8.18 development snapshot, update the reach import to `fresnel-engine/characters`. Use `fresnel-engine/urban` for `CrowdNavigation`. The experimental entry point includes `WheelDynamics`, `WorldLod`, `FrameWindow`, `createBayAuthority`, `moonDirection` and graph helpers.

```ts
import { createBalanceTrial } from 'fresnel-engine/characters';
import { canonicalGraph, starterGraph } from 'fresnel-engine/experimental';

const trial = createBalanceTrial('recover', 32, Math.PI / 2);
for (let tick = 0; tick < 180; tick++) trial.update(1 / 60);
const { status, stepLateral, assistJ } = trial.report();
const gate = canonicalGraph(starterGraph());
console.log(status, stepLateral, assistJ, gate.color);
```

The [compiled examples](../../tests/docs/release9.ts) also exercise steering, wheel loads, movement limits, timings and lighting. Run `npm test -- tests/release9.test.ts tests/docsSnippets.test.ts` to check them.

## Roadmap status by project

See the [fourteen project handoffs](../../plan.md#the-fourteen-engine-projects) for the next task in each area and the [integration guide](README.md#integrate-by-feature) for runnable examples.

## Reproduce the release checks

Use [package verification](packaging9.md), the [release commands](README.md#verify-a-release) and the [support matrix](support.md) to select the checks for the affected systems.
