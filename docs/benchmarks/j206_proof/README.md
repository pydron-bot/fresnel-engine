# Mơ — Job 206 b Fairness & Pacing Rebalance Proof

Follow-up to Job 206 (`47ab7af2`) after owner touch playtest (`2026-12-29 15:20 UTC`). Rules remain pure TypeScript in `examples/mo/rules/` (zero Three.js/DOM imports).

## Human-Reaction Player Matrix (`tests/moRules.test.ts`, 60 seeds each, Sleep well off)

Replaced the zero-latency bot with reaction-delayed players (`delay` queue + per-telegraph dodge decision + recover punish window):

| Player | Wins | Reaches Room 3 | Median Night | Stuck |
| --- | ---: | ---: | ---: | ---: |
| Does nothing (Room 1, 12 seeds) | 0 | 0 | **`58.9 s` min alive** (≥ 20 s) | 0 |
| `0.35 s` late, dodges `40%` | **`9 / 60`** (`15%`) | **`50 / 60`** (`83%`) | `214 s` | **0** |
| `0.27 s` late, dodges `65%` | **`19 / 60`** (`32%`) | **`50 / 60`** (`83%`) | `291 s` | **0** |
| `0.22 s` late, dodges `85%` | **`29 / 60`** (`48%`) | **`49 / 60`** (`82%`) | `333 s` | **0** |

### Pacing & Fairness Metrics (180 full nights + 12 idle runs)
- **More dodging always wins more:** `9 → 19 → 29` wins out of 60.
- **Fight room length:** avg **`75 s`** (target `45–75 s`), 4 waves with **`3.3 s` calm breath** between waves.
- **Boss length (*Con Nhà Người Ta*):** avg **`113 s`** (target `90–120 s`), **all 3 phases (`1, 2, 3`)** seen.
- **Won night length:** avg **`411 s` (`6.9 min` combat-only; ~`7.3–7.8 min` with reading gifts/doors)** (target `7–10 min`).
- **Max simultaneous attackers:** **`2`** (strictly capped; non-attackers circle and wait their turn).
- **Warnings:** min light **`0.64 s`** (≥ 0.45 s), min heavy **`0.98 s`** (≥ 0.80 s), first *Roll Call* warning **`1.35 s`**.
- **Room entry grace:** **`2.2 s`** (`1.0 s` after each wave spawn); no enemy strikes from outside the visible arena (`|x| ≤ roomHalfW - 0.9`, `|z| ≤ roomHalfH - 0.9`).
- **Hurt safety:** **`1.15 s`** invulnerability after a hit.
- **Room 1 teaching:** safe opener pool (`water_puppet_stage`, `lantern_street`, `classroom`); waves are `1 Whisper → 2 Whispers → 3 Whispers → 1 Roll Call alone`. Room 2 adds *Perfect Score* (at most 1 new kind per room).

## Seed 30 Stuck Bug Root Cause & Fix
- **Found:** in `classroom`, 5 wide horizontal desks (`hw = 1.35`) blocked straight-line chase horizontally/vertically, pinning enemies flat against desk edges where straight-line bots couldn't reach them (reproduced 3× across 180 nights!).
- **Fixed:** (1) re-clamped & re-resolved obstacles **after** enemy separation; (2) added tangential slide + look-ahead desk/pillar avoidance with side bias in `sim.ts`; (3) widened `classroom` center aisle (4 outer flanking desks at `±6.4, -3.2 / +2.8`). Result: **`0` stuck nights across 180 human-delay runs**.

## 10 Real-Touch Nights on Sideways Phone WebGPU (`844×390`, Quadro P1000)

Screenshot with live floating left joystick: [j206b-phone-stick-live.png](./j206b-phone-stick-live.png)

All 10 nights (seeds `100..253`): `stickVisible: true`, `0` errors/warnings, **`compiledAfterStart: 0`**, **`23–27` draws**, **`855–903` tris**, **`16` materials**, locked **`16.7 ms`** (`60 fps`), `0` damage taken, `85–120` damage dealt in opening ~3 s.

### Honest friction / annoyance notes from playing those 10 nights
1. **Floating thumb stick drifted behind a thumb on fast reversals** (fixed in `main.ts`: stick origin now follows thumb past `42 px` radius).
2. **Touch buttons lacked cooldown/ready feedback** (fixed in `main.ts`: `DASH` / `HAT` dim while on cooldown, `GIFT` fills bright gold when full).
3. **First teaching Whisper takes ~14–16 hits to pop** (`185 HP` vs `11/13/22` dmg) so rooms hit the `75 s` target cleanly — a lone Wave 1 Whisper can feel slightly slow until the player weaves in charged hits or hat catches. Keeping it noted for the owner's next playtest.
4. **Night 10 movement drag while attacking (`0.78 m` displacement):** swinging slows movement to `0.65×`; fine on desktop, slightly sticky when holding Attack while dodging on phone (dash still cancels immediately).

## Updated `examples/mo/rules/tuning.ts` Key Numbers
- `dashSpeed`: `21.0`, `dashDuration`: `0.22`, `dashInvuln`: `0.30`, `hurtInvulnSec`: `1.15`
- `maxSimultaneousAttackers`: `2`, `roomEntryGraceSec`: `2.2`, `waveBreathSec`: `3.3`, `enemyRecoverLightSec`: `1.05`, `enemyRecoverHeavySec`: `1.40`, `firstRollCallWarnSec`: `1.35`
- `staffDamage1/2/3/Sweep`: `11/13/20/22`, `hatDamage`: `14`, `giftGainPerHit`: `8`, `giftBurstDamage`: `24`
- `whisperHp`: `185`, `whisperDmg`: `4`, `whisperWarn`: `0.66 s`, `whisperCd`: `2.25 s`
- `rollCallHp`: `430`, `rollCallDmg`: `7`, `rollCallWarn`: `0.98 s` (`1.35 s` first), `rollCallCd`: `2.65 s`
- `perfectHp`: `460`, `perfectDmg`: `8`, `perfectWarn`: `1.04 s`, `perfectCd`: `2.80 s`
- `mirrorHp`: `6200`, `mirrorDmg`: `4`, `mirrorLightWarn`: `0.64 s`, `mirrorHeavyWarn`: `1.00 s`, `mirrorPhase2PointsTarget`: `28` (`≥ 2.2 s` per point)
- Room breather heal: `+26 HP` (`+40 HP` at *Laughing Pavilion*, `+15 HP` at *Altar Room*).
