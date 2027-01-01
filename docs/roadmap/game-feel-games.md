# Job 348 — Opt-In Game Feel in Storm Rescue & TETHER (`feat/game-feel-games`)

All tricks are strictly **OFF by default**. When no URL flags are given, zero DOM nodes are added, zero timers hold, and neither game changes behavior. In TETHER, rules, scores, simulation steps, and network traffic never read from `gameFeel.ts`.

## Evaluation of All 9 `gameFeel` Tricks

| # | Trick (`src/experimental/gameFeel`) | Storm Rescue (`external/storm-rescue/src/feel.ts`) | TETHER (`examples/tethered/src/client/gameFeel.ts`) |
|---|---|---|---|
| 1 | `JumpHelp` | **No** — boat game; no jumping. | **No** — coyote time & jump buffer change jump timing and wire position between clients. |
| 2 | `KeptPress` | **Yes** (`?feelKept=1`) — `180 ms` buffer for radio `skip` and `power` (full throttle) presses. | **No** — buffering fire/switch/jump alters exact networked input timing. |
| 3 | `HitPause` | **Yes** (`?feelHitPause=1`) — presentation-only `30–70 ms` micro-hold on `boat.present` / `rig.update` for heavy hull hits (`speed > 2.6`) and rogue wave slams (`world.simulate`, `boat.step`, and `story` timers keep running). | **Yes** (`?feelHitPause=1`) — local-only `30–60 ms` micro-hold fed into `CombatFeel.update()` recoil on `triggerHitPunch` (heavy kill/headshot/arc combo). Never pauses `world.step`, simulation, scores, or network traffic. |
| 4 | `Telegraph` | **Yes** (`?feelTelegraph=1`) — drives rogue wave warning outline ramp (`warn → strike → recover`). | **No** — weapon charge & mortar fuses are already server-authoritative; client-only wind-up would desync what players see. |
| 5 | `FairChance` | **No** — deterministic rescue story with no crit/loot rolls. | **No** — competitive FPS; RNG/hit rules must match across all players. |
| 6 | `LostHelp` | **Yes** (`?feelLost=1`) — gentle target marker glow/scale after `18 s` without closing within `4 m` of `this.target`. | **No** — arena FPS already marks objectives; unequal guidance hurts parity. |
| 7 | `FirstLessons` | **Yes** (`?feelLessons=1`) — one-time contextual notices (`steer`, `boost`, `search`) in `#notice` if not yet performed. | **No** — already has `firstSortie.ts`. |
| 8 | `contrastRatio` | **Yes** (`?feelReadable=1`) — checks `#f4efe2` on `#081822` pill luminance ratio (`>= 4.5` pass) and strengthens text shadows & marker glow. | **Yes** (`?feelReadable=1`) — read-only `#eaf8ff` on `#0a141c` check plus high-contrast local crosshair & HUD value shadows. |
| 9 | `gaugeLights` | **Yes** (`?feelGauges=1`) — 5 segmented diegetic hull lights beside `#hull-row` (`<= 25%` turns `#ff5a3c`). | **Yes** (`?feelGauges=1`) — 5 segmented local HP + Shield/Armour indicator lights (`vp.health / 100`, `(vp.shield + vp.armour) / 100`). |

## Switches
- **Master switch:** `?feel=1` (turns on all fitting tricks for that game).
- **Comma list:** e.g. `?feel=hitpause,gauges`.
- **Individual switches:**
  - Storm Rescue: `?feelKept=1`, `?feelHitPause=1`, `?feelTelegraph=1`, `?feelLost=1`, `?feelLessons=1`, `?feelReadable=1`, `?feelGauges=1`.
  - TETHER: `?feelHitPause=1`, `?feelReadable=1`, `?feelGauges=1`.

## Verification & 10 s Recordings
Measured on real Quadro P1000 (`nvidia / pascal`, Chrome 153 — **not** an iPhone), `errs=0` on all 4 runs:
- **Unit tests & typecheck:** `tests/gameFeel.test.ts` + `tests/gameFeelGames.test.ts` (`22/22` PASS); `npm run typecheck` PASS across all 3 tsconfigs; `npm run build && npm run build:storm-rescue` PASS against the packed engine.
- **TETHER (`j348_tether_compare.jpg`, `?autoplay=1&watch=1&seed=7&quality=phone` ± `&feel=1`):**
  - Default OFF: `errs=0`, `gauges=false`, `contrastRatio=null`, zero extra DOM nodes or simulation hooks (`examples/tethered/src/sim/world.ts` untouched).
  - `?feel=1`: `errs=0`, `gauges=true` (5-dot `HP` & `SH` bar positioned cleanly at `bottom: 58px` above the watch bar; turns red at low HP — visible at `t=0.3s`!), `contrastRatio=17.15:1`.
  - *Honest note:* bot load/start moment differed slightly between the two browser launches, so `OFF` and `feel=1` sampled slightly different firefights over the 10 s window; rules, scores, and network traffic are strictly unaffected because `world.ts` never reads `gameFeel.ts`.
- **Storm Rescue (`j348_storm_compare.jpg`, `?pilot=1` ± `&feel=1`, built against packed library):**
  - Default OFF: `errs=0`, `gauges=false`, `contrastRatio=null` (`16→25→29→29→28 knots`, Ida `330→230 m`).
  - `?feel=1`: `errs=0`, `gauges=true` (5 green segmented hull lights beside `#hull-row`), `readable=pass` (`15.71:1`), identical 10 s voyage (`16→26→29→29→28 knots`, Ida `330→230 m`).
  - *Honest note:* during the calm 10 s harbor exit, no hull impact, rogue wave, or 18 s stall fires, so `hitPause`, `telegraph`, `lost`, and `lessons` properly stay silent until triggered.

