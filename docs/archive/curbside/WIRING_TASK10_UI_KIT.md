# Wiring Guide — Task 10: Engine UI Kit (Phase 1) & Curbside Options / Title / Pause

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical: done.** The UI kit was wired into Curbside through the front door in 6.14.0 (`WIRING_TASK25_FRONT_DOOR.md`). Kept for the module notes.

Standalone engine-generic UI kit (`src/ui/`) and 1:1 Curbside UI preview (`examples/curbside-ui/`) added on branch `ext/ui-kit`. None of these touch `examples/curbside-city/main.ts` yet; wire them into Curbside with the steps below.

---

## 1. Engine UI Kit Exports (`src/index.ts`)
- `src/ui/domWrite.ts`: `textSetter`, `styleSetter`, `hiddenSetter`
- `src/ui/tap.ts`: `TapTracker`, `onTap`, `TAP_SLOP`, `TAP_EDGE`, `TAP_MAX_MS`, `FLING_GAP_MS`, `CLICK_TRAIL_MS`, `CLICK_TRAIL_PX`
- `src/ui/menuNav.ts`: `MenuNav`, `selectNearestNavIndex`, `menuButton`, `overlay`, `keyToNavCommand`, `Panel`
- `src/ui/menuStack.ts`: `MenuStack`, `ConfirmArm`, `RotateOverlay`, `CountdownOverlay`
- `src/ui/settingsSheet.ts`: `SettingsStore<T>`, `SettingsSheet`, `SettingsSectionSpec`, `SettingsControlSpec`
- `src/ui/screens.ts`: `TitleScreenShell`, `PauseOverlayShell`, `ToastBanner`, `SpeechBubbleOverlay`

---

## 2. Swapping the Handling Settings Stub for `6.7.1`'s `handlingSettings.ts`
`examples/curbside-city/handlingSettings.ts` lands in `6.7.1` (not on `origin/main` `6.7.0`). Until then, `examples/curbside-ui/curbsideSettings.ts` stubs `HandlingSettings` (`steerGain`, `driftGrip`, `brakeBias`, `accelScale`, `suspensionStiffness`) with `createHandlingSettingsStore()`.

When `6.7.1` merges:
1. Replace `createHandlingSettingsStore()` in the `handling` section of `SettingsSheet` with the real store from `examples/curbside-city/handlingSettings.ts`.
2. Keep the `HANDLING` section inside `SettingsSheet` (no separate floating handling overlay) so keyboard, gamepad, and touch navigation stay unified.

---

## 3. Wiring into `examples/curbside-city/main.ts`

```ts
import {
  MenuStack,
  SettingsSheet,
  TitleScreenShell,
  PauseOverlayShell,
  ToastBanner,
  SpeechBubbleOverlay,
  CountdownOverlay,
} from '../../src/index';
import { createCurbsideSettingsStore, curbsideTitleOffer } from '../curbside-ui/curbsideSettings';

// 1. Settings & menu stack
const settings = createCurbsideSettingsStore();
const menuStack = new MenuStack();
const unbindKeys = menuStack.bindKeyboard(window);
const toast = new ToastBanner(document.body);
const speech = new SpeechBubbleOverlay(document.body);
const countdown = new CountdownOverlay(document.body);

// 2. Boot into Title unless ?play / ?smoke / ?bench is present
if (!skipTitle) {
  titleScreen.open();
  menuStack.push(titleScreen);
}

// 3. Per frame (in animate loop)
menuStack.pollGamepad(padMask);
speech.update(activeNpcBubbles, camera, window.innerWidth, window.innerHeight);
```

## 4. Standalone Preview & Gate
- Preview URL: `npm run dev` → `/examples/curbside-ui/index.html` (prewarmed via `renderer.compileAsync`, zero changes to `examples/curbside-city/main.ts`).
- 1:1 Fixture tests: `tests/uiKit1to1.test.ts` pinned against `tests/fixtures/curbsideUiKit1to1.json`.
