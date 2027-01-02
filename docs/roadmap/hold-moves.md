# Job 439 — Hands That Carry (`feat/hold-moves`)

Six keyframe motions authored at `24 fps` on the engine's standard 18-bone humanoid rig (`src/assets/humanoid/rig.ts`, `src/assets/humanoid/pose.ts`), branched off `origin/feat/train-129-mends` (`c75bb736c`). No game models or motions were modified.

- **Generator:** [`scripts/motion/hold-moves.ts`](../../scripts/motion/hold-moves.ts)
- **Grip integration:** uses [`src/kits/characters/dress.ts`](../../src/kits/characters/dress.ts) (`Wardrobe.hold`, `Wardrobe.takeOff`, `Wardrobe.hand`, `Wardrobe.update`) and the rig's `gripL` / `gripR` attachment frames directly so held props stay pinned at the grip point and finger pose updates on grab/release/transfer.
- **Clips (`docs/proof/j439/`):** `pickupOneHand.json`, `pickupCrate.json`, `carryCrateWalk.json`, `putDownCrate.json`, `handOffGive.json`, `handOffReceive.json`
- **Film strips:** [hold_moves_side.jpg](../proof/j439/hold_moves_side.jpg) | [hold_moves_34.jpg](../proof/j439/hold_moves_34.jpg)

## Metrics

| Clip | Frames / Dur | Max Slide | `legShort` | `armShort` | Max Lumbar Bend | Loop `q` Diff | Notes |
|---|---:|---:|---:|---:|---:|---:|---|
| **`pickupOneHand`** (a) | `37` / `1.50 s` | **`0.00 mm`** | **`0.000 m`** | `0.001 m` | `6.1°` | — | `grabFrame = 16`, right hand (`pinch`), left hand steadies near knee |
| **`pickupCrate`** (b) | `37` / `1.50 s` | **`0.00 mm`** | **`0.000 m`** | **`0.000 m`** | **`0.0°`** | — | `grabFrame = 16`, two hands on `0.42×0.32×0.30 m` crate, straight-back squat from knees |
| **`carryCrateWalk`** (c) | `25` / `1.00 s` | **`0.00 mm`** | **`0.000 m`** | **`0.000 m`** | `1.0°` | **`0.0001`** | Seamless loop at `0.92 m/s`, `0.55` stance duty |
| **`putDownCrate`** (d) | `37` / `1.50 s` | **`0.00 mm`** | **`0.000 m`** | **`0.000 m`** | **`0.0°`** | — | `releaseFrame = 20`, straight-back squat placing crate flush on `y = 0` |
| **`handOffGive`** (e1) | `37` / `1.50 s` | **`0.00 mm`** | **`0.000 m`** | **`0.000 m`** | `2.0°` | — | `transferFrame = 18`, partner at `z = 0.86 m` facing `-z` |
| **`handOffReceive`** (e2) | `37` / `1.50 s` | **`0.00 mm`** | **`0.000 m`** | **`0.000 m`** | `2.0°` | — | `transferFrame = 18`, opens hand (`f10..f17`) then grips (`f18`) |

- **Handoff meet (`f16..f21`):** giver `gripR` (`x = -0.055`) and receiver `gripR` (mirrored to world `x = +0.055` at `partnerDistanceM = 0.86 m`) hold **`110.0 mm`** apart across the parcel (`maxErr = 0.00 mm`).
- **Visual inspection (side & 3/4 strips):** relaxed standing arms hang naturally with soft elbows; crate lifts and lowers keep a straight back (`hips`, `spine`, `chest` aligned at `0.0°` lumbar bend) with feet planted flat; `carryCrateWalk` closes `f0 === f24`; `handoff` meets cleanly on opposite sides of the parcel at `f18 TRANSFER`.

## Verification

- `npx vitest run tests/j439HoldMoves.test.ts` → passed.
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` → passed.
