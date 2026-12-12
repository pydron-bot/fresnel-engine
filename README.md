# @render-lab/engine

A lean, battle-tested **Three.js (`0.186+`) rendering & game-runtime foundation** distilled from [Render Lab](../render-lab) — built to drop directly into both **WebGL 2** games (such as [Curbside](../curbside) and [Tethered](../tethered)) and next-generation **WebGPU + TSL** games.

## Modules

- **`core/loop`** — Fixed-timestep (`60 Hz`) simulation loop with spiral-of-death clamping, render interpolation `alpha`, and EMA frame-time tracking.
- **`core/quality`** — 5-tier device-aware quality manager (`phone | low | medium | high | ultra`) with iOS/iPadOS DPR caps and `visualViewport`-safe resize helper.
- **`render/webgl/EnergyBloomPass`** — Call of Duty: Advanced Warfare 13-tap Karis-weighted downsample + 9-tap tent upsample HDR bloom (`Pass` compatible with both `EffectComposer` and `renderer.setEffects`), eliminating firefly aliasing and NaN blowups.
- **`render/webgl/agxGlsl`** — Production **AgX Filmic** GLSL tone-mapping snippet preserving true neon/plasma/brake-light hues through bright highlights (no ACES orange/purple skew).
- **`render/webgl/surfaceGlsl`** — Composable GLSL chunks for stochastic **Hex-Tiling**, **Kaplanyan Specular AA**, **Metamaterial Car Paint** (dual-lobe clearcoat + Bragg iridescence + 3D metallic flakes), **Corner-Cube Optical Retroreflection**, **Physical Wet Puddles + Raindrop Ripples**, and **Silhouette Fresnel Rim**.
- **`render/webgl/skyIbl`** — Procedural time-of-day **Sky + Ground + City/Industrial Floodlight PMREM IBL** baker (replaces generic studio `RoomEnvironment`).
- **`render/webgpu/bootstrap`** — Hardened WebGPU (`WebGPURenderer`) setup helpers: 16-sampler / 32-texture limit probing, `holdShadows`, `LensflareMesh` TAAU RT bounds guard, and async shadow disposal.

## Architecture & Roadmap

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the 3-phase extraction plan from Render Lab into a full modular game engine.
