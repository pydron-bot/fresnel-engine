# DMS status: where it stands today

Measured numbers at v7.18.0, the hand-of-god finding, R3.1 zero-assist PoC, and parked items. [← index](../DMS.md)

**Stability** (`dms:batch --all`, 24 runs, seed 1, default assists): **100 % across all 5 scenarios** (shove / knockdown /
shot / dropped / ledge), no re-falls, no give-ups. Median time to stand 4–5 s; 29–38 % of get-ups hand over by timeout.

**Realism score 50 %, 5 of 10 in range** (`dms:batch --realism`, seed 1). Every scored range now comes from a published source
(see [DATA_SOURCES.md](DATA_SOURCES.md)); the drop from 60 % is the sourced fall-threshold range, not a behaviour change. Quiet-sway ranges come from real data
(Santos & Duarte 2016); with those the character scored 60 % because it stood too still, so a seeded postural-sway term
(`sense.sway`) was added and brings it back into range:

| Metric | Value | Human range | |
|---|---|---|---|
| quiet sway RMS / speed | 2.7 mm / 4.2 mm/s | 1.9–4.2 / 2.3–5.1 | in (human median 2.8 / 3.4) |
| **step onset** | **0.21 s** | 0.47–0.61 (PMC5466798 / Rogers 2003, Mansfield & Maki 2009) | **out** (no unloading / APA phase; short impulse vs ramped pull) |
| **first step length** | **0.21 m** | 0.29–0.37 (PMC5466798 / Mansfield & Maki 2009) | **out** (shorter under concentric roll-off) |
| step threshold | 0.38 m/s | 0.25–0.41 (Robinovitch 2002 feet-in-place lean limit 5.9 ± 1.1°, as Δv) | in |
| **fall threshold** | **1.78 m/s** | 1.3–1.65 (Thelen 1997, Wojcik 1999, Carbonneau & Smeesters 2014 lean limits 25–32.5°, as Δv) | **out** (recovers from pushes a young adult would not: the hand-of-god assist) |
| **fall duration** | **0.97 s** | 0.55–0.88 (Hsiao & Robinovitch 1998: pelvis impact 715 ± 160 ms after perturbation onset) | **out** (now measured from the push, like the source; only 5 falls in 48 pushes) |
| rise time | 3.21 s | 3.0–4.5 (Schwickert 2016: young median 3.7 s) | in |
| rise time from supine / prone | 3.22 s (n = 21) / 1.45 s (n = 3) | info | prone skips the roll-over stage |
| head impact speed (p90) | 4.37 m/s | 2.0–4.5 (real falls ≈ 2.2 mean; young adults not protecting the head 4.2) | in |
| **assist power** | **57.7 J/s** | 0–10 | **out** (down 15 % with R2; still dominated by hand of god) |

The forward / backward step thresholds (0.44 / 0.43 m/s) show no asymmetry yet; a person is far more sensitive to
backward pushes. R2's weak ankle dorsiflexion is masked by the external pelvis assist and will surface once R3 removes it.

**The central gap — the "hand of god".** Characters stand and get up only because external forces help:

| Scenario | Success (default) | Assist work / impulse | With `assist=0` |
|---|---|---|---|
| shove | 98 % | 556 J, 87 N·s | 0 %, fell 100 % |
| knockdown | 100 % (5.0 s to stand) | 1651 J, 1872 N·s | 0 %, gave up 100 % |
| shot | 100 % (4.4 s) | 1029 J, 608 N·s | 0 %, gave up 100 % |
| dropped | 100 % (4.8 s) | 1566 J, 1741 N·s | 0 %, gave up 100 % |
| ledge | 98 % | 173 J, 44 N·s | 0 %, fell 100 % |

(48 runs.) Why: with `balance.assist=0` the character cannot stand still (leaves balance after a median 3.2 s with no
push at all), so shove and ledge failures are not push failures. With `supervisor.getUpAssist=0` no get-up ever finishes:
every attempt times out in the `rise` stage and the supervisor gives up after three. Balance assist off with get-up
assist on stands the character up repeatedly but it falls again, for 2.5–5.5× the assist work.

**Known limits and parked items**

- Auto get-up on a raised platform needs `send('getUp')`: `sensors.pelvisHeight` ignores boxes, and making it box-aware
  cuts `teeter` saves from 11 to 7 until teeter is retuned with it.
- `carried` preset advances its circle with `t += 1/60` inside the getter (no public `time` on the supervisor yet).
- `solveBodyContacts()` recomputes per-probe transforms and box `cos`/`sin` each substep (optional caching).
- Falls are validated against staged-fall clips only; real unplanned-fall kinematics are essentially unavailable.
