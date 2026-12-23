# Fresnel archive

[Current plan](../../plan.md) · [Active documentation](../README.md) · [Engine release notes](../../CHANGELOG.md)

These records preserve decisions, measurements and instructions at their original revisions. A checkbox, priority, branch name or device claim here describes that snapshot. For current support use the [support matrix](../roadmap/support.md). For a remaining task use the [project table](../../plan.md#the-fourteen-engine-projects).

## Original engine roadmap

[Original scope and dependencies](roadmap/FRESNEL_ENGINE_ROADMAP.md) · [Integration log through RC50](roadmap/ENGINE_ROADMAP_PROGRESS.md) · [RC19 release checklist](roadmap/release9.md)

The 7.x implementation notes below trace the fourteen projects. Later work is indexed by [feature](../roadmap/README.md#integrate-by-feature). The RC19 checklist predates the RC48 audit and the current Studio model tools.

| Area | Milestone records |
|---|---|
| Projects and tools | [01 Serialization](roadmap/01-progress.md) · [02 Profiling](roadmap/02-progress.md) · [03 Assets](roadmap/03-progress.md) · [04 Editor](roadmap/04-progress.md) |
| World simulation | [05 Physics inspection](roadmap/05-progress.md) · [06 Streaming](roadmap/06-progress.md) · [07 Destruction](roadmap/07-progress.md) |
| Characters and surfaces | [08 Motion](roadmap/08-progress.md) · [09 Materials](roadmap/09-progress.md) · [10 Navigation](roadmap/10-progress.md) · [11 IK](roadmap/11-progress.md) |
| Vehicles and shared worlds | [12 Vehicles](roadmap/12-progress.md) · [13 Weather](roadmap/13-progress.md) · [14 Replication](roadmap/14-progress.md) |

## Engine investigations

| Snapshot | Report and evidence |
|---|---|
| 3.x WebGL and 6.x review | [Renderer audit](engine/PERFORMANCE_AUDIT.md) · [6.1 findings rechecked at 6.7](engine/ENGINE_REVIEW_STATUS.md) |
| 6.10 Quadro P1000 | [Hardware retest](engine/quadro-6100.md) · [Captures](../gpu-retest-6100/) |
| Tier changes, 6.10–6.14 | [Initial trace](engine/tier-freeze-trace.md) · [Second trace](engine/tier-freeze-retrace.md) · [Fix](engine/tier-freeze-fix.md) · [Retrace evidence](../tier-freeze-retrace/) · [Fix evidence](../tier-freeze-fix/) |
| 6.x–7.2 optimization | [Decisions and measurements](engine/OPTIMIZATION_BACKLOG.md) · [Shader stalls](engine/stall-shaders.md) · [Captures](../stall-shaders/) |
| Sound research | [SFX Lab trial](engine/SFXLAB_SPIKE.md) · [Results](../sfxlab-spike/) · [6.19 audio review](engine/AUDIO_REVIEW.md) |

## Physical characters

[Original R0–R7 acceptance criteria](dms/REALISM_PHASES.md) · [7.45 execution and experiments](dms/FRESNEL_ENGINE_PROGRESS.md)

The [DMS history](../dms/HISTORY.md) tracks completed work. Follow the [DMS roadmap](../dms/ROADMAP.md) for outstanding experiments and [Workbench](../roadmap/workbench.md) for evaluation.

## Curbside port

The [current game guide](../roadmap/curbside.md) and [game changelog](../../examples/curbside-city/CHANGELOG.md) supersede the old handoff. The HUD and shop phase listed as open in the earlier plans shipped in [7.1.0](../../CHANGELOG.md#710). The pedestrian checklist records its implementation in 7.42.0.

| Topic | Records |
|---|---|
| Original scope | [Vehicle and environment plan](curbside/CURBSIDE_1TO1_VEHICLES_AND_ENVIRONMENT_PLAN.md) · [Port handoff](curbside/STATUS.md) · [Map audit](curbside/MAP_AUDIT.md) |
| Interface and story | [Port plan](curbside/UI_STORY_PORT_PLAN.md) · [10 UI kit](curbside/WIRING_TASK10_UI_KIT.md) · [12 Story](curbside/WIRING_TASK12_STORY.md) · [13 Screens](curbside/WIRING_TASK13_UI_SCREENS.md) · [25 Front door](curbside/WIRING_TASK25_FRONT_DOOR.md) |
| Rendering and maps | [08 Grade](curbside/WIRING_TASK8_LOOK_GRADE.md) · [09 World effects](curbside/WIRING_TASK9_PHASE6.md) · [19 Water and effects](curbside/WIRING_TASK19_PHASE6_MORE.md) · [22 Map details](curbside/WIRING_TASK22_MAP_LEFTOVERS.md) |
| Driving and people | [26 Classic steering](curbside/WIRING_TASK26_CLASSIC_STEERING.md) · [Pedestrian AI checklist](curbside/PEDESTRIAN_AI_TODO.md) |

## Earlier captures

Evidence stays in its original directory so release notes, scripts and image comparisons keep their paths.

- **6.8–6.10** · [Map audit](../map-audit/) · [6.7.1 tests](../gpu-retest-671/) · [6.8 tests](../gpu-retest-680/) · [6.9 Curbside](../curbside-690/) · [Map fidelity](../map-fidelity/) · [Effects](../vfx/)
- **6.10–6.15** · [Map leftovers](../map-leftovers/) · [Classic steering](../classic-steering/) · [Front door](../front-door/) · [Traffic](../curved-traffic/) · [Menu integration](../wire-front-door/) · [Map integration](../wire-map-leftovers/) · [6.14 fixes](../fix-6141/)
- **6.18** · [Map edges](../edge-polish/) · [Parity details](../parity-small/) · [Story jobs](../story-jobs/) · [Story integration](../story-wiring/)
