# DMS status: where it stands today

Measured numbers at v7.32.0 (21-body rig, damped vertical assist & inelastic ground rebound), the hand-of-god finding, R3 zero-assist policies, and parked items. [← index](../DMS.md)

**Stability** (`dms:batch --all`, 24 runs, seed 1, default assists): **92–100 % across all 5 scenarios** (`shove` 92 %, `knockdown` 100 %, `shot` 100 %, `dropped` 100 %, `ledge` 100 %), **0 % re-falls, 0 % give-ups**. Median time to stand 4.47–4.58 s; 0–4 % get-up timeouts.

**Realism score 30 %, 3 of 10 in range** (`dms:batch --realism`, seed 1, default procedural assists). Every scored range comes from a published source (see [DATA_SOURCES.md](DATA_SOURCES.md)). Quiet sway and step threshold are in human range; fall threshold, fall duration, head impact speed, and assist power remain dominated by the default procedural assist (whereas R3 opt-in learned balance runs at `0.00 J` assist with 75 % unseen-seed survival):

| Metric | Value | Human range | |
|---|---|---|---|
| quiet sway RMS / speed | 3.3 mm / 4.8 mm/s | 1.9–4.2 / 2.3–5.1 | in (human median 2.8 / 3.4) |
| **step onset** | **0.22 s** | 0.47–0.61 (PMC5466798 / Rogers 2003, Mansfield & Maki 2009) | **out** (no unloading / APA phase; short impulse vs ramped pull) |
| **first step length** | **0.25 m** | 0.29–0.37 (PMC5466798 / Mansfield & Maki 2009) | **out** (shorter under concentric roll-off) |
| step threshold | 0.38 m/s | 0.25–0.41 (Robinovitch 2002 feet-in-place lean limit 5.9 ± 1.1°, as Δv) | in |
| **fall threshold** | **1.78 m/s** | 1.3–1.65 (Thelen 1997, Wojcik 1999, Carbonneau & Smeesters 2014 lean limits 25–32.5°, as Δv) | **out** (recovers from pushes a young adult would not: default procedural assist) |
| **fall duration** | **1.14 s** | 0.55–0.88 (Hsiao & Robinovitch 1998: pelvis impact 715 ± 160 ms after perturbation onset) | **out** (only 6 falls in 48 pushes) |
| **rise time** | **2.72 s** | 3.0–4.5 (Schwickert 2016: young median 3.7 s) | **out** (slightly faster on the 21-body rig) |
| rise time from supine / prone | 2.73 s (n = 17) / 2.28 s (n = 7) | info | prone skips the roll-over stage |
| **head impact speed (p90)** | **4.91 m/s** | 2.0–4.5 (real falls ≈ 2.2 mean; young adults not protecting the head 4.2) | **out** (n = 9 falls) |
| **assist power** | **65.8 J/s** | 0–10 | **out** (procedural default; R3 learned mode runs at `0.00 J/s`) |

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
