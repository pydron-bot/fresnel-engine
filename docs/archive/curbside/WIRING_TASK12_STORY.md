# Wiring Guide — Task 12: Story, Progression, Save & WASTED/BUSTED State Machines

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical: wired into Curbside in 6.18.0** (`ext/story-wiring`, `ext/story-jobs`: saves, WASTED/BUSTED, perks, the cold open and payphone jobs).

Standalone 1:1 modules added on branch `ext/story-logic`. Engine-generic state machines live in `src/core/storyState.ts` (exported from `src/index.ts`); Curbside 1:1 data, CRED/perks, save migration, and per-map spawns live in `examples/curbside-city/story/`.

---

## 1. Per-Map Spawn Points (`CURBSIDE_MAP_SPAWNS`)

| Map | Safe House (post-opening load) | Police Station Steps (BUSTED) | Hospital Steps (WASTED) |
|---|---|---|---|
| `city` | `(9.5, 9.5, h=0)` | `(-103.96, 118.5, h=0)` | `(174.67, -54.5, h=1.5708)` |
| `lowkey` | `(-51.06, -10.26, h=1.4325)` | `(41.78, -17.13, h=-0.2069)` | `(257.66, -5.74, h=0.1489)` |
| `northridge` | `(-48, 64, h=1.5708)` | `(-71, 70.5, h=3.1416)` | `(-3.21, 211.03, h=1.7303)` |
| `testlake` | `(-60, 6, h=1.5708)` | `(-60, 6, h=1.5708)` | `(-60, 6, h=1.5708)` |

---

## 2. Exact Calls in `examples/curbside-city/main.ts`

```ts
import { ColdOpenMachine } from '../../src/index';
import {
  loadCurbsideSave,
  storeCurbsideSave,
  createCurbsideLifeCycle,
  curbsideArcRings,
  curbsideNextJob,
  computeLifeLostBill,
  credForLife,
  perkEffects,
  StoryBustMeter,
} from './story/index';

// 1. Boot: load per-map save + shared wallet (`curbside.save` + `curbside.player`)
const save = loadCurbsideSave(localStorage, mapId);
const lifeCycle = createCurbsideLifeCycle(mapId);
const coldOpen = new ColdOpenMachine();
const bustMeter = new StoryBustMeter();

// 2. Initial spawn: post-opening loads start at safe house; fresh saves start cold open
const loadSpawn = lifeCycle.initialLoadSpawn(save.opening);
if (loadSpawn) {
  teleport(loadSpawn.pose.x, loadSpawn.pose.z, loadSpawn.pose.heading);
} else {
  coldOpen.start();
}

// 3. Fixed-step update: cold open sequencing
if (coldOpen.phase !== 'idle' && coldOpen.phase !== 'done') {
  const res = coldOpen.step(dt, getawayCrashed, playerEnteredGetawayCar);
  if (res.spawnFallbackCrash) spawnFallbackGetawaySedan();
  if (res.launchOpeningJob) startStoryJob('s1-wrongstop');
  if (res.grantHeatStars > 0) setHeat(res.grantHeatStars);
  if (res.markOpeningDone) {
    save.opening = true;
    storeCurbsideSave(save, localStorage, mapId);
  }
}

// 4. BUSTED hook (replaces existing busted trigger)
const fx = perkEffects(save.cred);
bustMeter.slow = fx.grabTime;
if (bustMeter.step(dt, arrestSituation)) {
  const ev = lifeCycle.triggerBusted(!onFoot, driverDoorPose);
  if (ev?.kind === 'pullOutOfVehicle') exitVehicleTo(ev.pose);
  const fine = computeLifeLostBill(save.cash, true, fx.bills);
  save.cash -= fine;
  save.cred.total += credForLife(lifeSummary);
  storeCurbsideSave(save, localStorage, mapId);
}

// 5. WASTED hook (when playerHealth reaches 0)
if (lifeCycle.triggerWasted()) {
  const bill = computeLifeLostBill(save.cash, false, fx.bills);
  save.cash -= bill;
  save.cred.total += credForLife(lifeSummary);
  storeCurbsideSave(save, localStorage, mapId);
}

// 6. Fixed-step update: WASTED (3.0 s) / BUSTED (3.5 s) completion
const respawn = lifeCycle.step(dt);
if (respawn) {
  // Always on foot at hospitalSteps (WASTED) or policeSteps (BUSTED)
  if (!onFoot) toggleOnFoot();
  teleport(respawn.pose.x, respawn.pose.z, respawn.pose.heading);
}

// 7. Payphone ring check (main: hour >= 6, night: hour >= 20 || hour < 6)
const mainNext = curbsideArcRings('main', clock.hour)
  ? curbsideNextJob('main', save.missions, save.stats.jobsReplayed, save.opening)
  : null;
const nightNext = curbsideArcRings('night', clock.hour)
  ? curbsideNextJob('night', save.missions, save.stats.jobsReplayed, save.opening)
  : null;
```
