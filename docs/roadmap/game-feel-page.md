# Game Feel Course Page (Job 314)

Branch: `feat/game-feel-page` (base `origin/wip/game-feel` @ `b10af3e8a`).
Page: `examples/features/game-feel/` (registered in `vite.config.ts` and `examples/features/catalog.ts`).

## Summary

A playable 3–5 minute sunlit courtyard course built strictly from engine modules — zero edits to `src/experimental/gameFeel`, zero downloaded assets, zero gore, zero voices, and zero references to existing games:

- **`src/experimental/gameFeel` (all 8 exports reused unchanged; nothing missing):**
  - `FirstLessons` — quiet caption only if the player spends `12 s` without moving, jumping, swinging, or opening the chest.
  - `JumpHelp` — `0.10 s` coyote time and `0.12 s` jump buffer across a forgiving `3.2 m` timber gap (with a teaching step before the lip and soft moss trough below).
  - `HitPause` — `0.03–0.08 s` frame-rate-independent freeze on wooden-stick blows (`0.12 s` gap so quick presses never stutter).
  - `Telegraph` — wooden guard automaton with `0.50 s` raised-arm warning, glowing amber visor/floor ring, and metallic chime before `0.12 s` strike and `0.50 s` recover.
  - `gaugeLights` — 5 health + 5 stamina LED bars mounted directly on Scout Bot's backpack (`low` turns warm red/amber), plus an optional `Plain numbers` HUD pill.
  - `FairChance` — `25%` chest odds (`atMost: 6`) beside plain `Math.random() < 0.25`, with a live **40-try comparison strip** and a `Roll ×10` button.
  - `LostHelp` — silent for `20 s` of stalling, then fades up a soft golden pulse on the side climbing ledge and gate crest (`+20 s idle` test button included).
  - `contrastRatio` — caught our initial gold-on-stone strip at `2.13:1` (below `3:1`); adding a recessed `#26323a` slate inlay with `#ffe066` raised measured contrast to **`10.07:1`**.
- **Other engine parts reused:** `GameCameraRig` (`addShake` trauma shake, off under `prefers-reduced-motion: reduce`), `shapeStick` (`src/input/stick.ts` left thumbstick), `MaterialSoundEngine` (`src/experimental/materialSound`, procedural wood/metal/concrete modal hits), `createLab`, `startLoading` (`onFatal: load.fail`), and `watchGraphics(renderer)`.
- **Controls:** Keyboard (`WASD`/Arrows, `Space` jump, `F`/`J` stick, `E` chest, `T` slow-mo `0.25×`, `M` mute, `R` reset), touch thumbstick + `Jump`/`Stick`/`Chest` buttons, and Web Gamepad API.
- **Every trick has an ON/OFF toggle and a 1-line "Try this:" tip** inside the lab panel. Slow motion (`T`) runs at `0.25×` so the `0.10 s` / `0.12 s` windows and `0.03–0.08 s` hit pause are easy to feel.

## Verification (Quadro P1000, Chrome 153, Linux Vulkan)

- `NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p tsconfig.examples.json` — exit `0`.
- **Devices & backends (`docs/proof/j314/j314_devices_and_backends.jpg`, `102 KB`, visually inspected):** Desktop `1280×720` WebGPU (`0` errors), Desktop `1280×720` WebGL 2 (`0` errors), Phone sideways `844×390` WebGPU (`0` errors), Phone upright `390×844` WebGPU (`0` errors).
- **Tricks ON vs OFF (`docs/proof/j314/j314_tricks_on_off.jpg`, `154 KB`, visually inspected):** Leading lines & lanterns ON vs OFF, wooden guard telegraph warning ON vs OFF, lost-player glow (`35 s`) + low backpack LEDs (`HP 2/5`) + plain numbers + 40-try Fair vs Plain strip (`9/40` vs `8/40`), and dummy hit (`hit pause 0.06 s` + dust puff + backpack LEDs OFF).
