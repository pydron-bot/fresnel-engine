# Fresnel Engine docs

[7.51 editor and roadmap examples](roadmap/README.md) · [Workbench](roadmap/workbench.md)

An index of `docs/`. Entries marked *historical* describe finished work and are kept for reference. The project
README is [`../README.md`](../README.md) and release notes are in [`../CHANGELOG.md`](../CHANGELOG.md).

## Using the engine

| Doc | What it covers |
|---|---|
| [GUIDE.md](GUIDE.md) | The developer guide: setup, the loop, scenes, input, rendering, physics, audio, performance and verification. Its samples compile (`tests/docs/`). |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the pieces fit: frame flow, layers, where things live. |
| [WEBGPU_MODULES.md](WEBGPU_MODULES.md) | `fresnel-engine/webgpu` module by module (the TSL renderer, post chain, sky, water, foliage, lighting). |
| [MIGRATION_7_0.md](MIGRATION_7_0.md) | Moving from 6.x to 7.0: the new kit import paths, the codemod, removed Render Lab exhibits. |

## Engine design, plans and backlogs

| Doc | What it covers |
|---|---|
| [SPLIT_7_0.md](SPLIT_7_0.md) | The 7.0 core / kits split: module classification, dependency rules, migration steps (Steps 1–5 done). |
| [OPTIMIZATION_BACKLOG.md](OPTIMIZATION_BACKLOG.md) | Performance work in suggested order, with what is done and measured. |
| [SKY_CLOUDS_TODO.md](SKY_CLOUDS_TODO.md) | Sky, cloud and fog gaps compared with Frostbite 2016 and RDR2 2019. |
| [GDC_FEATURE_IDEAS.md](GDC_FEATURE_IDEAS.md) | A backlog of GDC techniques that fit the engine's constraints. |
| [AUDIO_REVIEW.md](AUDIO_REVIEW.md) | The sound stack: what it is, what 6.19 fixed, what to build next. |
| [ENGINE_REVIEW_STATUS.md](ENGINE_REVIEW_STATUS.md) | The 6.1.0 engine audit, re-checked finding by finding against 6.7.0. |

## Studies and investigations

| Doc | What it covers |
|---|---|
| [OCCLUSION_STUDY.md](OCCLUSION_STUDY.md) | Does GPU occlusion culling pay for Curbside? Measured before building it (6.16). |
| [WEBGPU_PERF_INVESTIGATION.md](WEBGPU_PERF_INVESTIGATION.md) | A reported WebGPU-slower-than-WebGL 2 gap on the high tier (did not reproduce). |
| [SFXLAB_SPIKE.md](SFXLAB_SPIKE.md) | *Historical.* Evaluation of SFX Lab's procedural effects; its hybrid shipped in 6.9.0. |
| [PERFORMANCE_AUDIT.md](PERFORMANCE_AUDIT.md) | *Historical.* The 3.x WebGL pipeline audit (that renderer was removed in 6.0). |

## Curbside port

[STATUS.md](STATUS.md) is the place to start: releases, what is left, and how releases are checked.

| Doc | What it covers |
|---|---|
| [STATUS.md](STATUS.md) | Port status and handoff. |
| [PORTING_1TO1_GUIDELINES.md](PORTING_1TO1_GUIDELINES.md) | The standing workflow for porting an original game 1:1. |
| [UI_STORY_PORT_PLAN.md](UI_STORY_PORT_PLAN.md) | UI and story port plan. Phases 1–4 are in the game; phase 5 is open. |
| [MAP_FIDELITY.md](MAP_FIDELITY.md) | Map fidelity and engine water: what was ported and how. |
| [VFX_EXPLOSIONS_INTEGRATION.md](VFX_EXPLOSIONS_INTEGRATION.md) | Explosions, fire and smoke (`EffectsSystem`) and how Curbside uses them. |
| [WIRING_TASK8_LOOK_GRADE.md](WIRING_TASK8_LOOK_GRADE.md) | How the grade, bloom, neon and paint are wired (6.8.0). Current. |
| [MAP_AUDIT.md](MAP_AUDIT.md) | *Historical.* Map quality audit of 6.7.1. |
| [CURBSIDE_1TO1_VEHICLES_AND_ENVIRONMENT_PLAN.md](CURBSIDE_1TO1_VEHICLES_AND_ENVIRONMENT_PLAN.md) | *Historical.* The 5.0 → 6.7 vehicles and environment plan. |

### Wiring notes

Each note lists how to wire a set of standalone modules into the game.

| Note | State |
|---|---|
| [WIRING_TASK13_UI_SCREENS.md](WIRING_TASK13_UI_SCREENS.md) | **Open:** UI port phase 5 (the full HUD, shop and progress sheets). |
| [WIRING_TASK9_PHASE6.md](WIRING_TASK9_PHASE6.md) | *Historical:* wired in 6.11.0; its world effects after 7.4.1. |
| [WIRING_TASK12_STORY.md](WIRING_TASK12_STORY.md) | *Historical:* wired in 6.18.0. |
| [WIRING_TASK19_PHASE6_MORE.md](WIRING_TASK19_PHASE6_MORE.md) | *Historical:* wired in 6.11.0. |
| [WIRING_TASK10_UI_KIT.md](WIRING_TASK10_UI_KIT.md) | *Historical:* wired through the front door in 6.14.0. |
| [WIRING_TASK22_MAP_LEFTOVERS.md](WIRING_TASK22_MAP_LEFTOVERS.md) | *Historical:* wired in 6.14.0. |
| [WIRING_TASK25_FRONT_DOOR.md](WIRING_TASK25_FRONT_DOOR.md) | *Historical:* wired in 6.14.0. |
| [WIRING_TASK26_CLASSIC_STEERING.md](WIRING_TASK26_CLASSIC_STEERING.md) | *Historical:* wired in 6.14.0. |

## Evidence folders

Screenshots, captures, traces and probe logs behind specific releases and docs. They stay in the repository but
are left out of the npm package (`docs/.npmignore`).

| Folder | Release | Cited by |
|---|---|---|
| [map-audit/](map-audit/) | 6.8.0 | MAP_AUDIT.md |
| [gpu-retest-671/](gpu-retest-671/) | 6.8.0 | CHANGELOG, MAP_AUDIT.md |
| [map-fidelity/](map-fidelity/) | 6.10.0 | MAP_FIDELITY.md |
| [gpu-retest-680/](gpu-retest-680/) | 6.9.0 | CHANGELOG |
| [curbside-690/](curbside-690/) | 6.9.0 | CHANGELOG |
| [sfxlab-spike/](sfxlab-spike/) | 6.9.0 | SFXLAB_SPIKE.md |
| [vfx/](vfx/) | 6.9.0 | VFX_EXPLOSIONS_INTEGRATION.md |
| [gpu-retest-6100/](gpu-retest-6100/) | 6.10.1 | CHANGELOG |
| [tier-freeze-trace/](tier-freeze-trace/) | 6.10.1 | — (its REPORT.md; the raw traces are on branch `ext/tier-freeze-trace`) |
| [map-leftovers/](map-leftovers/) | 6.10.1 | CHANGELOG, WIRING_TASK22 |
| [classic-steering/](classic-steering/) | 6.11.1 | CHANGELOG |
| [front-door/](front-door/) | 6.11.1 | CHANGELOG |
| [tier-freeze-retrace/](tier-freeze-retrace/) | 6.11.1 | CHANGELOG |
| [curved-traffic/](curved-traffic/) | 6.14.0 | CHANGELOG |
| [tier-freeze-fix/](tier-freeze-fix/) | 6.14.0 | CHANGELOG, STATUS.md |
| [wire-front-door/](wire-front-door/) | 6.14.0 | CHANGELOG |
| [wire-map-leftovers/](wire-map-leftovers/) | 6.14.0 | CHANGELOG |
| [fix-6141/](fix-6141/) | 6.15.2 | CHANGELOG, STATUS.md |
| [edge-polish/](edge-polish/) | 6.18.0 | CHANGELOG |
| [parity-small/](parity-small/) | 6.18.0 | CHANGELOG |
| [stall-shaders/](stall-shaders/) | 6.18.0 | CHANGELOG, OPTIMIZATION_BACKLOG.md |
| [story-jobs/](story-jobs/) | 6.18.0 | CHANGELOG |
| [story-wiring/](story-wiring/) | 6.18.0 | CHANGELOG |
