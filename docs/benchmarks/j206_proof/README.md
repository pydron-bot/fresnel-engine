# Mơ — Job 206 Gray-Box Prototype Proof

Gray-box action fight prototype for **Mơ** (`examples/mo/`), branched from `main` (`da276e4e`) with `docs/roadmap/mo.md` from `wip/mo` (`e41ba3dd`). Pure gray shapes only — zero art, zero external assets. **Job 205 (lacquer look) waits for the owner to play Job 206 first.**

## Gameplay Clip & Screenshots

- **Gameplay clip (`844×390`, sideways phone WebGPU, 516 KB):** [j206-gameplay.webm](./j206-gameplay.webm) — recorded directly on the Quadro P1000 via Playwright `recordVideo`.
- **Desktop WebGPU + `?tune` drawer + Roll Call arc wedge + Whisper line telegraphs:** [j206-desktop-fight-tune.png](./j206-desktop-fight-tune.png)
- **Gift choice overlay (3 of 10 gifts):** [j206-desktop-gifts.png](./j206-desktop-gifts.png)
- **Mirror Girl (*Con Nhà Người Ta*) boss room & spinning hat throw:** [j206-desktop-boss.png](./j206-desktop-boss.png)
- **Waking screen (never "game over"):** [j206-desktop-wake.png](./j206-desktop-wake.png)
- **Sideways phone WebGPU (`844×390`, touch):** [j206-phone-webgpu.png](./j206-phone-webgpu.png)
- **Sideways phone WebGL 2 fallback (`844×390`, touch):** [j206-phone-webgl.png](./j206-phone-webgl.png)

## Real Hardware Verification (NVIDIA Quadro P1000, Vulkan)

| Configuration | Backend | Draws | Triangles | Materials | Compiled in Play | Frame ms | Errors / Warnings |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Desktop fight (`1280×720`, `?tune&seed=11`) | WebGPU | 55 | 2,183 | 16 | 0 | 17.4 ms | 0 / 0 |
| Desktop boss (`1280×720`, Mirror Girl) | WebGPU | 17 | 819 | 16 | 0 | 16.7 ms | 0 / 0 |
| Sideways phone (`844×390`, `?touch=1&seed=23`) | WebGPU | 25 | 979 | 16 | 0 | 16.7 ms | 0 / 0 |
| Sideways phone (`844×390`, `?webgl&touch=1&seed=23`) | WebGL 2 | 56 | 2,155 | 16 | 0 | 17.0 ms | 0 / 0 |

Budgets from `docs/roadmap/mo.md`: ≤ 120 draws, ≤ 180,000 tris, ≤ 40 materials, 0 pipelines compiled during play. All held with large headroom on both WebGPU and WebGL 2.

Live `?tune` check verified moving `Move speed` slider updates `sim.tuning.playerSpeed` immediately (`7.4 → 10.4`).

## Pure-TS Rule & Bot Verification (`tests/moRules.test.ts`)

All 6 Vitest suites pass with zero Three.js/DOM imports inside `examples/mo/rules/`:
- **40 seeded whole nights (simple reactive bot, Sleep well off):** `wins=21`, `losses=19`, `avgDmgTaken=108.1`, `avgHpLeft=20.2`, `avgSec=32.6`, `minLight=0.48s`, `minHeavy=0.82s`.
- **No stuck nights:** 40/40 terminated cleanly in `woke_won` or `woke_lost`, with > 20 distinct room orders across 40 seeds.
- **Determinism:** exact `stateHash()` match replaying seed + input tape.
- **Feel & telegraph invariants:** attack responds on the very next tick; dash cancels any attack and clears hitstop immediately; telegraph floor clamping enforces `>= 0.45 s` light / `>= 0.80 s` heavy even if `?tune` lowers them.
- **Enemy rules:** Perfect Score revives once at 2 HP; Roll Call strips `Mơ → Mo → M → …` (weakening player damage by 14%/stage until the last Roll Call in the room is beaten, restoring the name); `I Know That Name` blocks stripping; all 10 gifts defined + `Rising Water` + `Turtle's Claw` synergy emits waves and hats on dash.
- **Builds:** `tsc --noEmit`, `tsc -p tsconfig.examples.json --noEmit`, and `vite build` all exit 0.

## Final `examples/mo/rules/tuning.ts` Numbers

| Parameter | Value | Parameter | Value |
| --- | ---: | --- | ---: |
| `playerRadius` | `0.45` | `rollCallHp` / `Speed` / `Range` | `120` / `3.3` / `4.1` |
| `playerMaxHp` | `100` | `rollCallTelegraphSec` / `Dmg` / `Cd` | `0.84` / `24` / `1.05` |
| `playerSpeed` | `7.4` | `whisperHp` / `Speed` / `ChaseBoost` | `42` / `4.0` / `1.5` |
| `dashSpeed` / `Dur` / `Cd` / `Invuln` | `19.5` / `0.19` / `0.38` / `0.24` | `whisperScatterSpeed` / `Warn` / `Dmg` / `Cd` | `3.9` / `0.48` / `14` / `0.72` |
| `inputBufferSec` | `0.12` | `perfectHp` / `ReviveHp` / `Speed` | `100` / `2` / `2.6` |
| `hitstopLightSec` / `Heavy` / `Kill` | `0.052` / `0.078` / `0.082` | `perfectTelegraphSec` / `Dmg` / `GridR` / `Cd` | `0.85` / `28` / `2.05` / `1.35` |
| `shakeLight` / `Heavy` / `hurtInvulnSec` | `0.14` / `0.28` / `0.55` | `mirrorHp` / `Speed` / `Dmg` | `380` / `5.5` / `22` |
| `staffSwingDuration` / `ComboWindow` | `0.22` / `0.52` | `mirrorLightWarn` / `HeavyWarn` | `0.48` / `0.82` |
| `staffRange` / `ArcRad` / `SweepRange` | `2.35` / `1.95` / `3.15` | `mirrorPhase2PointsTarget` | `5` |
| `staffDamage1` / `2` / `Sweep` / `Knock` | `13` / `15` / `26` / `6.2` | `banyanHeal` | `22` |
| `hatSpeed` / `MaxDist` / `Dmg` / `Cd` | `15.5` / `7.2` / `16` / `0.34` | `waveDmg` / `Speed` / `Push` | `14` / `8.5` / `11.0` |
| `hatCatchWindowSec` / `CatchMult` | `0.28` / `1.55` | `slowFactor` / `undertowPull` | `0.55` / `3.8` |
| `chargeTimeSec` / `Range` / `Dmg` / `Knock` | `0.48` / `3.4` / `38` / `11.0` | `warDrumBonus` / `Window` / `Hits` | `1.35` / `6.5` / `6` |
| `giftMeterMax` / `GainPerHit` / `BurstDmg` | `100` / `10` / `28` | `sleepWellPerLoss` / `MaxCut` | `0.15` / `0.6` |
| `roomHalfW` / `roomHalfH` | `11.0` / `7.5` | | |

## Honest Notes & Next Step

- **Open for owner playtest:** combat length for a full 6-room gray-box run averaged `32.6 s` with the fast reactive bot (human players pacing around telegraphs and reading gifts/doors will be longer; day scenes are not part of Job 206). Also note `water_puppet_stage` floor fire markers are low gold-translucent boxes in gray-box and can be differentiated further once Job 205 begins.
- **No `ffmpeg` installed:** gameplay clip is Playwright `recordVideo` `.webm` directly.
- **Touch joystick:** appears where the left thumb lands inside the left 48% of the screen; the automated screenshot didn't hold a pointer down simultaneously so the idle right-thumb cluster is pictured.
- **Held before Job 205:** awaiting owner play feedback on `feat/mo` before starting the lacquer (*sơn mài*) water puppet stage look.
