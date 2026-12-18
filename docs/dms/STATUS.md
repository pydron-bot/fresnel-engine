# DMS status: where it stands today

Measured numbers at v7.16.0, the hand-of-god finding, and parked items. [← index](../DMS.md)

**Stability** (`dms:batch --all`, 24 runs, seed 1, default assists): shove 96 %, knockdown / shot / dropped / ledge 100 %,
no re-falls. Median time to stand 4–5 s; 17–42 % of get-ups hand over by timeout rather than settling.

**Realism score 60 %, 6 of 10 in range** (`dms:batch --realism`, seed 1). It was 80 % until the quiet-sway ranges were
replaced with real data from Santos & Duarte 2016: the old ranges were too wide, and the character turns out to stand
too still, not too much:

| Metric | Value | Human range | |
|---|---|---|---|
| **quiet sway RMS / speed** | **1.5 mm / 2.2 mm/s** | 1.9–4.2 / 2.3–5.1 | **out** (too still; human median 2.8 mm / 3.4 mm/s) |
| step onset | 0.21 s | 0.2–0.4 | in |
| first step length | 0.36 m | 0.2–0.7 | in |
| step / fall threshold | 0.38 / 1.37 m/s | 0.2–0.5 / 1–2 | in |
| fall duration | 0.74 s | 0.6–1.2 | in |
| rise time | 3.20 s | 1.5–3.5 | in |
| **head impact speed (p90)** | **4.20 m/s** | 0–3 | **out** (no head protection) |
| **assist power** | **66.9 J/s** | 0–10 | **out** (the hand of god) |

The forward / backward step thresholds (0.44 / 0.43 m/s) show no asymmetry yet; a person is far more sensitive to
backward pushes. That is what R2 should change.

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
