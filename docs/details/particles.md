# Explosions, fire and particles · integration notes

[Current guide](../guides/particles.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 4.4 Particles, decals, sprites

```ts
particles.burst({ x, y, z, count: 16, colorStart: 0xffd26a, colorEnd: 0xff5a1a, additive: true });
const n = terrain.normalAt(x, z);
decals.spawn({ kind: 'scorch', x, y: y + 0.02, z, nx: n.x, ny: n.y, nz: n.z, width: 3, life: 24 });

// THREE.Points draw 1 px wide on WebGPU: use world-sized sprites instead.
const embers = new PointSpriteCloud(64, { color: 0xffb347, size: 0.09, additive: true, glow: true });
embers.positions.set([x, y + 1, z], 0);
embers.count = 1;
embers.commit();
scene.add(embers.mesh);
```

`ParticleSystem` uses two instanced batches, soft and glow. Particles are simulated on the CPU and billboarded in the
vertex shader. Presets: `emitTireSmoke`, `emitNitroFlame`, `emitWaterSpray`. `DecalSystem` is one instanced batch
whose decals fade out over their `life`. All three are transparent: pass their meshes to `hideFromPrePass`.

`GlowSprites` draws every halo, beam and light pool of a frame in one additive batch. Fill it anew each frame:

```ts
const glows = new GlowSprites(256);
scene.add(glows.mesh);
// Each frame: shapes are GLOW.disc, cone, ring, chevron, bar, beam and search.
glows.setEye(camera.position.x, camera.position.y, camera.position.z);
glows.begin();
glows.addFlat(x, 0.05, z, 0, 4, 4, 1, 0.6, 0.25, GLOW.disc); // a pool of light on the ground
glows.end();
```

`LensFlares` is what a strong light does to the camera: a soft glow with a few uneven rays, a thin streak for
headlights, and for the strongest a few faint reflections. Any number of lights share one draw. Offer every light each
frame; the strongest are drawn, and none of them pops in or out:

```ts
const flares = new LensFlares({ tier: pipeline.tier });
pipeline.setLateLayer(flares); // before prewarm()
// Each frame, before pipeline.render():
flares.begin();
flares.offer({ key: 'sun', kind: FLARES.sun, far: true, x: sun.x, y: sun.y, z: sun.z, level: clearSky, r: 1, g: 0.9, b: 0.75 });
flares.offer({ key: car, kind: FLARES.headlight, x, y: 0.7, z, dx: dirX, dy: 0, dz: dirZ, level: 1, r: 1, g: 0.92, b: 0.8 });
flares.update(dt, camera);
```

- **Kinds.** `FLARES` has `sun`, `headlight`, `lamp` and `spotlight`. Each is a `FlareKind`: spread one and change what
  you like (size, glow, rays, streak, reflections, how far it carries, how wide its beam is). What you offer is a
  `FlareLight`; reuse one object for all of them, its values are read at once.
- **Hidden lights.** The GPU looks at the scene's depth round each light. A house or a car in front hides the glare in
  about 0.1 s, and a light half hidden glares half as much. `clear` is the room its own glass and body need. The volumetric
  clouds of `GameSky` count for the sun by themselves; for clouds of your own give `sky` a node. The CPU doesn't know
  which lights are hidden, so they still count among the lights drawn at once: don't offer one you know to be behind
  something.
- **Two lamps side by side.** A car's two headlights look alike from close by if you work out `flareBeam` once, from
  between them, and give it as the `level` of both, with a kind whose `beam` is null.
- **Bloom.** The heart of a glare is brighter than white, so bloom takes it up where it is on. Without bloom the glare
  gives the same impression for a fraction of a full-screen pass.
- **Settings.** `strength` is the player's, `calm` is for reduced motion, `air` for rain and mist, `exposure` for a
  grade whose exposure moves. `setCameraStrength(camera, 0)` keeps one view clean. Lights seen from high above, from
  behind their beam or from far off have no glare.
- **With other effects.** A pipeline has one late layer. Beside an `EffectsSystem`, make the flares with
  `sceneDepth: effects.sceneDepth, sceneClouds: effects.sceneClouds` and call `effects.addExtra(flares, flares.mesh)`; it then updates them for you.
- **Cost.** Two draw calls, one of them a strip of a few pixels, and the late layer's pass: a target of
  `resolutionScale` times the picture's size (half on phones) and its blend over the picture. Without other effects in
  that layer the flares bring that pass with them; it rests while no light is strong enough to glare. `FLARE_TIERS` holds
  the lights and the share of the picture their quads may cover on each quality level. Past that they shrink, the
  strongest last; lights out of sight take no room.

### 13.11 `EffectsSystem`, Late Layer and `CurbsideFx` (`core` + game VFX)

- **`EffectsSystem` & late layer (`src/vfx/effects.ts`, `core`):** unified explosion, fireball, shockwave, fire, smoke,
  sparks, and debris renderer attached to `GamePipeline`'s dedicated late transparent pass (*after* TAA and motion blur,
  *before* bloom and the AgX grade) with zero velocity-buffer writes — eliminating temporal smearing behind burning
  vehicles.
- **`CurbsideFx` & KTX2 SFX Lab flipbooks (`examples/curbside-city/curbsideFx.ts` + `src/vfx/sfxFlipbook.ts`):**
  combines offline-baked KTX2/Basis flipbook atlases (MIT, `octopus7/rustlab`, credited in `ASSETS_CREDITS.md` —
  `flashover` fireballs, `inferno` flames, `airburst` shockwaves, `spiral-flare` sparks, `catalyst-flare` muzzle
  flashes) with procedural sky-lit rising smoke columns. Compiled snippet:
  [`tests/docs/release6100.ts`](../../tests/docs/release6100.ts).
