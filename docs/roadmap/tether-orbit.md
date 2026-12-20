# Tether · Cassius orbit

[Watch Ore Terminal](https://deeek.org/fresnel-engine/tethered/index.html?autoplay&map=terminal&seed=71) or [fly through an open-ground fight on the phone profile](https://deeek.org/fresnel-engine/tethered/index.html?autoplay&map=basin&tier=phone&seed=71). In a match, look toward negative X and negative Z, above the refinery. A camera-relative gas giant, tilted ring and colored limb sit behind the arena. The upper decks, edge of the courtyard and open ground give the clearest views.

## Rendering paths

- Standard combat uses Fresnel GameSky for the key light, shadows and environment reflections. A TSL twilight dome and a banded planet replace the visible terrestrial sky. The ring uses one double-sided transparent pass. The planet texture is generated once and shared between maps.
- [Bay weather](https://deeek.org/fresnel-engine/tethered/index.html?autoplay&bay=1&front=1&rain=0.75) keeps the physical atmosphere and weather effects. Storm clouds and the orbital dome do not compete for the sky.
- The phone tier uses three orbital meshes and two merged skyline meshes, including the service lights. No extra muzzle lights, animated smoke or beacon sprites are required for that path.
- High and Ultra add stars, a smaller moon, lattice braces and beacon lights. Two tiled noise samples modulate albedo and roughness on kit surfaces. A grazing-angle armor highlight complements team colors while preserving thermal, cloak and damage feedback.
- All tiers use a baked vertex gradient on vertical kit surfaces. Lens grain is off and motion blur is reduced during camera turns. None of the scenery enters simulation, navigation or hitscan geometry.

## Combat checks

[Watch Nightfall Array](https://deeek.org/fresnel-engine/tethered/index.html?autoplay&map=nightfall&seed=71). The outer ring marks the seven-metre capture radius. Each lit inner segment represents a second before the relay moves. Mint indicates an empty point, amber pulses during a contest and team colors indicate control. The beacon uses three draws with no dynamic lighting.

Choose Support and the Duplex Carbine in a match. Tap to fire two rounds 50 ms apart, or hold to repeat every 14 simulation ticks. Each round uses the current aim, with gold tracers to distinguish it from standard Pulse fire. Switching weapons or launching an EMP interrupts the pending round. The two variants share ammo pickups.

Watch a strafing player aim down sights. The shoulder compensates for chest rotation and elbow bend. Hit reactions follow the attacker's location at impact, with a frontal fallback for unknown sources. First-person weapon sway settles when aiming and leaves the simulation's firing direction unchanged.

## Verify

```sh
npm test -- tests/tethered/orbit.test.ts tests/tethered/reactions.test.ts tests/tethered/duplex.test.ts
mkdir -p "$HOME/dev/tether-proof/after"
TETHER_PROOF="$HOME/dev/tether-proof/after" xvfb-run -a node examples/tethered/orbit-smoke.mjs
```

The Playwright run uses a local Vite server and Chromium with Vulkan. It samples 60 rendered frames after 48 warmup frames for each map. The high tier requests WebGPU at 1200 × 680 and the phone profile requests WebGL 2 at 844 × 390 with touch emulation. Set `TETHER_MAPS=terminal,deepcut` or `TETHER_TIERS=phone` for a shorter run. The reported median frame interval includes browser scheduling and scene complexity. It does not isolate GPU time or predict physical phone performance. Bot cameras vary, so compare the additional fixed-camera screenshots ending in `-vista.jpg` for composition.
