# Sky and clouds · integration notes

[Current guide](../guides/sky.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 2.4 `GameSky`

`GameSky` (`src/webgpu/game/gameSky.ts`) adds the lighting environment to the scene and registers itself with the
pipeline. It consists of:

- **Physical sky.** A Hillaire 2020 atmosphere with transmittance and sky-view LUTs, multiple scattering, moon, stars
  and rainbow. The dome follows the camera and is scaled to fit inside its far plane.
- **Sun and moon key light.** A shadow-casting `DirectionalLight` with **one** orthographic shadow map. The map is
  centred on the camera (`shadowHalfSpan`, default 58 m) and snapped to texels in light space, so shadows do not
  swim. At night a dim blue moon light replaces the sun. There are no cascades: shadows end beyond the span.
- **Ambient light.** A `HemisphereLight`, plus `scene.environment` set to a PMREM of an analytic sky. The PMREM bake
  removes the sun disc and includes a ground disc. It is **re-baked whenever the sun moves more than
  `envRefreshDegrees`** (default 2°), spread over some 15 frames: a face of the cube or a part of the filtering in each. When
  the clock is set (more than 20° at once) or `invalidateEnvironment()` asks for it, it is baked in one frame.
- **Fog.** The post chain draws the fog. `sky.fog` (a `FogExp2`) is only the control: its density drives `fogMul`.
  It is deliberately not set as `scene.fog`, which would fog the scene twice. With `froxelFog` on (Medium and up) the
  froxel volume covers the first 180 m and, since 6.25, `farFog` ray-marches the same medium past it at half
  resolution (lit through the cloud and terrain shadows). The medium is a ground mist plus a haze layer e-folding
  every 1.2 km, both × `fogMul`; without froxels the analytic height fog runs instead.
- **Sky irradiance probes** (6.25, with volumetric clouds). A 32×32 grid of probes 256 m apart follows the camera, each
  the sky light at the ground through the clouds. Materials passed to `sky.clouds?.injectCloudShadows(material)` get
  the local sky light relative to the camera's on their `ao` slot (indirect light only), and the fog's ambient term
  uses it, so ground under a thick cloud is greyer and sunlit gaps brighter. `sky.cloudSystem.quality.skyProbes =
  false` turns them off; `sky.cloudSystem.skyAmbientAt(positionWorld)` gives the factor to custom node materials.
- **Clouds** (optional, `clouds: true` by default). Nubis-style volumetric clouds are ray-marched by the post chain
  when the `clouds` setting is `'volumetric'`. The Medium and higher presets use that; Phone (`'flat'`) and Low
  (`'off'`) draw none in a game: add a `CloudSheet` there, one dome lit with `sky.skyHorizon` and `sky.skyZenith`. Drifting cloud shadows reach any node material that you pass to `sky.clouds?.injectCloudShadows(material)`.
  Their look beyond coverage is `sky.cloudLook` (type, density, silver, cirrus, altitude, phase, noise; 6.12; 6.13
  adds the low deck's depth / shape scale / detail, cumulonimbus `towering` + `towerTop`, a `mid` (alto) deck and the
  high layer's `cirrocumulus` / `cirrostratus`). `sky.setCloudType('Cumulonimbus')` applies one of `CLOUD_TYPES`
  (every WMO genus plus mixed skies). Phase `'Dual-lobe HG'` is the textbook energy-normalised two-lobe phase function.
  `sky.sunOverride = { azimuth, elevation }` pins the sun (degrees); `null` follows `hour`. Their
  cost is `sky.cloudSystem.quality` (6.12, `CloudQuality`): `block` (`'auto'` = one ray per 4×4 block per frame, 2×2
  near or inside the deck), `lightMap` (precomputed sun optical depth instead of 6 taps per step), `lod` (detail
  fades with distance, far steps lengthen) and `skyMask` (covered pixels skip the resolve; frames with no sky in
  view skip the clouds entirely). The default is all on; `CLOUD_QUALITY_CLASSIC` restores the 6.11 path. Cloud Lab
  (`examples/cloud-lab`) shows each one and times them. Note: the post chain treats depth ≥ 0.9995 as sky, about
  2000 × the camera's near plane with a standard depth buffer, so a far view needs a near plane to match.

```ts
const sky = new GameSky(scene, pipeline, {
  hour: 17.4,
  cloudCoverage: 0.3,
  shadowMapSize: 2048, // 0 = no sun shadows; default 1024 on phone/low tiers, else 2048
  shadowHalfSpan: 58, // camera-centred shadow frustum half-size, m
  autoExposure: false, // true: exposure follows sky luminance
});
// Per frame, before pipeline.render():
sky.rain = weather.rainIntensity;
sky.wind = wind.strength;
sky.cloudCoverage = 0.3 + 0.5 * weather.rainIntensity;
```

The fields you read and write:

- **Read by game code:** `sunDir`, `sunColor`, `night` (0–1), `skyHorizon`, `skyZenith`. Vehicles, water and
  foliage take these as inputs.
- **Writable:** `hour`, `rain`, `wind`, `cloudCoverage`, and the light scales `sunIntensity`, `envIntensity`,
  `hemiIntensity`.
- **Methods:** `setShadowMapSize(n)`, `invalidateEnvironment()` (force a re-bake after a large weather change),
  `dispose()`.

The field names match the removed `SkyAtmosphere`.

#### Night sky objects, eclipses and contrails (6.19)

On top of 6.16's stars, Milky Way and phased moon (`date`, `latitude`, `sunPath`, `moonPhase`, `lightPollution`),
`GameSky` draws the rest of what's up there. The maths lives in `src/world/` (pure, tested, no three.js); the
drawing in `src/webgpu/sky/nightSky.ts` and `contrails.ts`.

- **Planets** (`planets: true`): Mercury to Uranus from JPL's Keplerian elements, at their real magnitudes and
  colours, through the stars' own shader (so they come out in twilight by the same sky-brightness test). Venus is
  often up by day. `sky.planetBrightness` scales them; `sky.planetPositions` has each one's direction and magnitude.
- **Comets** (`comets`, default `GREAT_COMETS`): coma, a straight blue ion tail and a curved dust tail, both pointing
  away from the sun, from conic orbits. Each shows only within `window` days of its perihelion. Add your own: any
  `CometElements` (a made-up comet for a story is just numbers).
- **Meteors** (`meteorRate`, default 1 = real): the ten major showers by date (Perseids, Geminids, …) and sporadics,
  at the rates a real observer sees (radiant altitude, light pollution, moonlight). Real rates are low (a Perseid
  night is about one a minute), so games use 10–60. `sky.spawnMeteor({ shower: 'PER' })` or `{ mag: -6 }` (a
  fireball, with a glowing train) for scripted ones; `sky.activeMeteorShowers` and `sky.meteorRates` for HUDs.
- **Eclipses** (`eclipses: true`): solar eclipses where the date and place really have one (the moon covers the
  sun, the sky darkens, the corona and prominences show in totality, `night` rises so lamps come on), and lunar
  eclipses (penumbral shading, the copper umbra with its turquoise edge, moonlight dimmed). The dome's sun is drawn
  ~3.7× its real size, so near an eclipse the moon is drawn to the same scale: the discs keep their real ratio.
  `sky.findNextEclipse({ kind: 'solar' })` and `sky.setInstant(e.maxMs)` jump to one; `sky.eclipseOverride =
  { kind: 'solar', progress }` (−1 … 1) plays one at any time. `sky.eclipse` says what is happening.
- **Contrails** (`contrails: { traffic, humidity }`, off until `traffic` > 0): aircraft at 9–12 km crossing the sky,
  each trail forming a few hundred metres behind the engines, spreading with age, drifting with the cloud wind and
  fading. `humidity` 0 gives trails gone in seconds; 1 persistent ones that spread a kilometre wide over half an
  hour. `sky.contrails.addAircraft(camera.position, { heading, offset })` sends one over. Trail bodies are aged on
  the GPU; the CPU builds only each aircraft's head (0.15 ms a frame for a full sky of 32).

```ts
const sky = new GameSky(scene, pipeline, {
  sunPath: 'astronomical', latitude: 42.34, longitude: -3.7, date: '2026-08-12', // Burgos
  meteorRate: 30, contrails: { traffic: 20, humidity: 0.7 },
});
const e = sky.findNextEclipse({ kind: 'solar' }); // 2026-08-12 18:29 UTC, total
if (e) sky.setInstant(e.maxMs);
```

Cloud Lab (`examples/cloud-lab`) has a control for each (`?meteors=`, `?contrails=`, `?humidity=`, `?eclipse=solar`).

**Weather (6.20).** Rain (`sky.rain`) darkens and thickens the clouds and the haze and, under a low sun, makes a
double rainbow; `sky.snow` hazes and whitens the light. The falling drops and flakes, splashes and the wet / snowy
ground scalars are `WeatherSystem` (`src/vfx/weather.ts`; drive it from the same values). Storms flash inside the
clouds (C7) and, since 6.20, strike the ground: `sky.lightning` draws bolts with branches and restrikes, lights the
scene (`sky.lightningFlash`), and calls `sky.lightning.onStrike` for thunder. `WeatherSound` (`src/audio/weatherSound.ts`)
plays rain, wind and thunder:

```ts
const weatherSound = new WeatherSound(audio.context!, audio.output!); // after a user gesture
sky.lightning.onStrike = (s) => weatherSound.thunder(s.distance);       // heard distance / 343 s later
// per frame
weatherSound.rain = sky.rain; weatherSound.wind = sky.wind; weatherSound.update(dt);
```

Thunder and wind can come from their own side: see [3D sound](sound.md#3d-sound).

Cloud Lab's 🎬 Observe cycles through all of it (`?observe=1`).
