# Wiring Note — Task 25: Front-Door UI (`examples/curbside-city/ui/*`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical: wired into Curbside in 6.14.0** (`ext/wire-front-door`).

This note lists the exact additions to wire the unwired 1:1 front-door UI (`TitleScreen`, `PauseOverlay`, `CharacterPicker`, `HowToPlay`, `VersionHistory`, `RotateOverlay`, `Countdown`, `FrontDoor`) into `examples/curbside-city/main.ts` without breaking `?play`, `?smoke`, or `?bench`.

## 1. HTML container (`examples/curbside-city/index.html`)
Ensure a `<div id="paused" hidden></div>` container exists inside `<body>` (before the module script).

## 2. Imports (`examples/curbside-city/main.ts`, near line 270)
```ts
import {
  FrontDoor,
  type FrontDoorInputSource,
  type InputDevice,
  type PauseReason,
} from './ui/index';
import { curbsideTitleOffer } from '../curbside-ui/curbsideSettings';
```

## 3. Skip-title URL flags (`examples/curbside-city/main.ts`, near line 328)
```ts
const skipFrontDoor =
  urlParams.has('play') ||
  urlParams.has('smoke') ||
  urlParams.has('bench') ||
  urlParams.get('demo') === 'auto';
```

## 4. Pause state & `FrontDoor` instantiation (near line 533 / line 3829)
Replace the bare `let paused = false;` + `onPauseChange` wiring with:
```ts
let paused = false;
let pauseReason: PauseReason = 'paused';
let frontDoor!: FrontDoor;

function setPaused(next: boolean, reason: PauseReason = 'paused'): void {
  paused = next;
  pauseReason = reason;
  if (next) frontDoor.showPause(reason);
  else frontDoor.hidePause();
}
```
Instantiate `FrontDoor` once `settingsStore` and `parityUi` (or `SettingsSheet`) are ready:
```ts
const frontDoorInput: FrontDoorInputSource = {
  get lastDevice(): InputDevice {
    return lastInputDevice; // 'touch' | 'keyboard' | 'gamepad'
  },
  consumePause: () => input.consumePause(),
  consumeNav: () => input.consumeNav(),
};

frontDoor = new FrontDoor(
  document.body,
  document.getElementById('paused')!,
  frontDoorInput,
  {
    startGame: () => {
      document.body.dataset.scene = 'play';
      setPaused(false);
    },
    enterTitle: () => {
      document.body.dataset.scene = 'title';
      frontDoor.showTitle(bestScore);
    },
    restart: () => respawnPlayer(),
    setPaused,
    isPaused: () => paused,
    pauseReason: () => pauseReason,
    applyUpdate: () => location.reload(),
  },
  {
    version: import.meta.env.VITE_APP_VERSION ?? '6.10.0',
    buildId: 'web',
    getCharacter: () => settingsStore.current.character,
    setCharacter: (c) => settingsStore.update({ character: c }),
    getTouchSettings: () => ({
      leftHanded: settingsStore.current.leftHanded,
      steering: settingsStore.current.steering,
    }),
    onSettingsChange: (fn) => settingsStore.subscribe(() => fn()),
    settingsSheet,
  },
  {
    unlock: () => audio.unlock(),
    ui: (sound) => audio.playUi(sound),
  },
);

frontDoor.title.addStandardEntries({
  currentWorld: mapParam,
  onSwitchWorld: (worldId) => {
    const u = new URL(location.href);
    u.searchParams.set('map', worldId);
    u.searchParams.set('play', '1');
    location.assign(u.toString());
  },
  onMyMaps: () => openMyMapsSheet(),
});
frontDoor.title.gateExtras(() => curbsideTitleOffer(saveProgress, settingsStore.current.testTools).extras);
frontDoor.pause.setMap(() => openFullMap());
```

## 5. Boot into Title vs. Skip (`examples/curbside-city/main.ts`, after `prewarmCurbside()`)
```ts
if (!skipFrontDoor) {
  document.body.dataset.scene = 'title';
  frontDoor.showTitle(bestScore);
} else {
  document.body.dataset.scene = 'play';
}
```

## 6. Per-frame update & HUD pause hook
- At the top of the frame loop (before reading gameplay input):
  ```ts
  frontDoor.update();
  if (frontDoor.menuUp) return; // menus own keyboard / pad input
  ```
- Wire the HUD `❚❚` pause button (around line 601) to `frontDoor.openPause()`.
- Wire `onPauseChange` (line 3829) to `setPaused(p, 'paused')`.
- Wire WebGL/WebGPU context loss to `setPaused(true, 'contextLost')` and restore to `setPaused(false)`.

## 7. Respawn / Rotate 3-2-1 Countdown
- `FrontDoor` already triggers `frontDoor.countdown.start(...)` automatically when rotating back from portrait to landscape.
- After WASTED / BUSTED respawn (near line 3462 / line 5468), optionally guard resume with:
  ```ts
  setPaused(true, 'rotate'); // hides pause card, lets thumbs rest on touch controls
  frontDoor.countdown.start(() => setPaused(false));
  ```

## 8. Smoke & Bench compatibility
Because `?smoke` and `?bench` are included in `skipFrontDoor`, `scripts/smoke.mjs` and `npm run bench:ci` boot straight into play without requiring a Title click.
