# DMS open data

Motion capture, human measurement and muscle / joint parameter sources, with licences. [← index](../DMS.md)

Licences must be re-read before use; entries marked *verify* are from memory.

## Motion capture

| Source | Use | Licence |
|---|---|---|
| CMU Graphics Lab Motion Capture Database (BVH conversions) | locomotion, jumps, some stumbles / falls; shippable reactions | free incl. commercial; raw data may not be resold |
| Ubisoft La Forge LAFAN1 | fall-and-get-up and high-quality clips; **get-up reference** | CC BY-NC-ND 4.0: validation only unless non-commercial |
| Mixamo (Adobe) | falls, hit reactions, get-ups, stumbles | free in projects; no redistribution of raw files |
| 100STYLE | locomotion styles (tired, injured, crouched) for R5 gaits | CC BY 4.0 (*verify*) |
| AMASS, Bandai Namco Research Motion Dataset | large variety | non-commercial / research only |

## Human measurement data (realism score)

| Source | Use | Licence |
|---|---|---|
| Moore, Hnat & van den Bogert 2015 (PeerJ): gait with mechanical perturbations | push response, step onset, step length | CC0 (*verify*) |
| Santos & Duarte 2016 (PeerJ): Human Balance Evaluation Database, 163 people, force plate, 60 s at 100 Hz. [PhysioNet](https://doi.org/10.13026/C2WW2W) / [figshare](https://doi.org/10.6084/m9.figshare.3394432), 376 MB | quiet-standing sway: **in use** (ranges in `dmsRealism.ts` come from it; reproduce with `scripts/dms-reference/santos-duarte-sway.mjs`) | **Open Data Commons Attribution v1.0** (PhysioNet, confirmed; figshare lists no licence field). Attribution required, commercial use allowed. |
| Fukuchi et al. 2018 (PeerJ): overground and treadmill walking | normal gait reference | CC BY 4.0 (*verify*) |
| Published reactive-stepping and floor-rise studies | push thresholds, latencies, time to stand, fall duration, head impact speed | facts usable with citation |

**Figures taken from papers so far** (read from the PubMed abstracts):

| Paper | Figure | Used for |
|---|---|---|
| Schwickert et al. 2016, *Aging Clin Exp Res* 28:277, PMID 26130427 | lie-to-stand median **3.7 s** (14 adults 20–50), **5.7 s** (10 adults 60+) | `riseTime` range 3.0–4.5 s (median ±20 %; the abstract has no spread) |
| Ulbrich et al. 2000, *JAGS* 48:1626, PMID 11129753 | young adults (n = 22, mean 23) rise fastest and use the fewest intermediate body positions; "Sit and Crouch" is their preferred strategy. No figures in the abstract | strategy for the R3 get-up |
| Klima et al. 2016, *J Aging Phys Act* 24:207, PMID 26291641 | older adults: 90 % use an initial roll then an asymmetrical squat | strategy for the R3 get-up |

**Still unverified placeholders** (the range in `DMS_REALISM_REFERENCES` is from memory, not a source): fall duration (0.6–1.2 s),
head impact speed (0–3 m/s), first step length, step and fall thresholds, step onset. Candidates to read in full:
Khorami et al. 2023 (PMC10685694, per-fall durations of five video-captured backward falls), Inoue 2005 (PMID 16079583,
head impact velocities of sideways falls in 80 volunteers). Web-search summaries of these topics were vague and are not
a source.

## Muscle and joint parameters

| Source | Use | Licence |
|---|---|---|
| Anderson et al. 2007: joint torque-angle-velocity surfaces | R2 cap curves | published, cite |
| OpenSim models (e.g. Rajagopal 2016) | strength, ROM, segment data | software Apache 2.0; models mostly CC BY (*verify*) |
| Soucie et al. 2011: normative joint ROM | R2 asymmetric limits | published, cite |
| de Leva 1996 | segment masses / inertia (already used) | published |
| MyoSuite, LocoMuJoCo | musculoskeletal models and mocap-driven tasks to compare against | Apache 2.0 / MIT (*verify*) |
