# Experimental API used in games

Snapshot at 9.0.0-rc.120. Regenerate from the root with `node scripts/api/game-use.mjs`. See [the release decisions](nine-final.md).

The TypeScript checker matched value references against the experimental names in [the API list](../../scripts/api/api.json), including calls through renamed imports, direct source imports and members one level into an exported namespace. Links give the first reference in each file. The scan includes tools and optional paths inside the four game trees. It excludes type-only references, internal engine calls and computed names. This is a source inventory, not runtime coverage.

## `examples/curbside-city`

20 functions and 20 other exported values, counting each public spelling once.

| Entry | Export | Kind | Source |
| --- | --- | --- | --- |
| `fresnel-engine` | `WideSound` | class | [game.ts:4824](../../examples/curbside-city/game.ts#L4824) |
| `fresnel-engine` | `emitLampHalos` | function | [game.ts:4455](../../examples/curbside-city/game.ts#L4455) |
| `fresnel-engine` | `lampHaloAmount` | function | [game.ts:4448](../../examples/curbside-city/game.ts#L4448) |
| `fresnel-engine` | `locate` | function | [citySounds.ts:481](../../examples/curbside-city/citySounds.ts#L481) |
| `fresnel-engine/characters` | `HUMANOID_BODY` | value | [people/skeleton.ts:7](../../examples/curbside-city/people/skeleton.ts#L7) |
| `fresnel-engine/experimental` | `AnimCharacter` | class | [people/near.ts:86](../../examples/curbside-city/people/near.ts#L86), [people/playerBody.ts:223](../../examples/curbside-city/people/playerBody.ts#L223) |
| `fresnel-engine/experimental` | `AnimLibrary` | class | [people/playerBody.ts:168](../../examples/curbside-city/people/playerBody.ts#L168) |
| `fresnel-engine/experimental` | `AnimSkeleton` | class | [people/skeleton.ts:13](../../examples/curbside-city/people/skeleton.ts#L13) |
| `fresnel-engine/experimental` | `Animator` | class | [people/playerBody.ts:222](../../examples/curbside-city/people/playerBody.ts#L222) |
| `fresnel-engine/experimental` | `BrokenPieces` | class | [ownPieces.ts:62](../../examples/curbside-city/ownPieces.ts#L62) |
| `fresnel-engine/experimental` | `CanopyWind` | class | [game.ts:742](../../examples/curbside-city/game.ts#L742) |
| `fresnel-engine/experimental` | `FireVolume` | class | [curbsideFx.ts:244](../../examples/curbside-city/curbsideFx.ts#L244) |
| `fresnel-engine/experimental` | `GhostTrack` | class | [nightCircuit.ts:34](../../examples/curbside-city/nightCircuit.ts#L34) |
| `fresnel-engine/experimental` | `MobileDetailBudget` | class | [phonePacing.ts:21](../../examples/curbside-city/phonePacing.ts#L21), [tierSizes.ts:54](../../examples/curbside-city/tierSizes.ts#L54) |
| `fresnel-engine/experimental` | `SupportGraph` | class | [facadeDamage.ts:24](../../examples/curbside-city/facadeDamage.ts#L24) |
| `fresnel-engine/experimental` | `applyBayWeatherAfterSky` | function | [game.ts:10609](../../examples/curbside-city/game.ts#L10609) |
| `fresnel-engine/experimental` | `applyBayWeatherBeforeSky` | function | [game.ts:10607](../../examples/curbside-city/game.ts#L10607) |
| `fresnel-engine/experimental` | `applyBayWeatherGround` | function | [game.ts:1796](../../examples/curbside-city/game.ts#L1796) |
| `fresnel-engine/experimental` | `bayLaunchWeather` | function | [game.ts:1755](../../examples/curbside-city/game.ts#L1755) |
| `fresnel-engine/experimental` | `breakModel` | function | [ownPieces.ts:83](../../examples/curbside-city/ownPieces.ts#L83) |
| `fresnel-engine/experimental` | `buildReactingGround` | function | [game.ts:1182](../../examples/curbside-city/game.ts#L1182) |
| `fresnel-engine/experimental` | `clipOfPoses` | function | [people/doors.ts:90](../../examples/curbside-city/people/doors.ts#L90) |
| `fresnel-engine/experimental` | `computeWheelLoads` | function | [sportDrive.ts:49](../../examples/curbside-city/sportDrive.ts#L49) |
| `fresnel-engine/experimental` | `createStormFrontFromSearch` | function | [game.ts:1757](../../examples/curbside-city/game.ts#L1757) |
| `fresnel-engine/experimental` | `gameFeel.KeptPress` | class | [game.ts:5797](../../examples/curbside-city/game.ts#L5797) |
| `fresnel-engine/experimental` | `meshArrays` | function | [ownPieces.ts:78](../../examples/curbside-city/ownPieces.ts#L78) |
| `fresnel-engine/experimental` | `placedDecals.PlacedDecalSet` | class | [streetDecals.ts:38](../../examples/curbside-city/streetDecals.ts#L38) |
| `fresnel-engine/experimental` | `roadConditions` | function | [roadmapWeather.ts:139](../../examples/curbside-city/roadmapWeather.ts#L139) |
| `fresnel-engine/experimental` | `snowSparkle` | function | [island/grassTsl.ts:244](../../examples/curbside-city/island/grassTsl.ts#L244), [island/islandPaving.ts:1775](../../examples/curbside-city/island/islandPaving.ts#L1775), [island/mountainLand.ts:150](../../examples/curbside-city/island/mountainLand.ts#L150) |
| `fresnel-engine/experimental` | `stepWeather` | function | [roadmapWeather.ts:111](../../examples/curbside-city/roadmapWeather.ts#L111) |
| `fresnel-engine/experimental` | `weathering.WEATHER_CLIMATES` | value | [sterling.ts:96](../../examples/curbside-city/sterling.ts#L96) |
| `fresnel-engine/urban` | `interiorRoom` | function | [island/islandBuildings.ts:620](../../examples/curbside-city/island/islandBuildings.ts#L620) |
| `fresnel-engine/urban` | `snowSparkle` | function | [island/grassTsl.ts:244](../../examples/curbside-city/island/grassTsl.ts#L244), [island/islandPaving.ts:1775](../../examples/curbside-city/island/islandPaving.ts#L1775), [island/mountainLand.ts:150](../../examples/curbside-city/island/mountainLand.ts#L150) |
| `fresnel-engine/webgpu` | `FOLIAGE_BUDGETS` | value | [foliage/index.ts:47](../../examples/curbside-city/foliage/index.ts#L47) |
| `fresnel-engine/webgpu` | `FOLIAGE_KINDS` | value | [foliage/plan.ts:309](../../examples/curbside-city/foliage/plan.ts#L309), [island/mountainLand.ts:28](../../examples/curbside-city/island/mountainLand.ts#L28) |
| `fresnel-engine/webgpu` | `FoliageField` | class | [foliage/index.ts:138](../../examples/curbside-city/foliage/index.ts#L138) |
| `fresnel-engine/webgpu` | `PaintedFoliageTiles` | class | [foliage/index.ts:53](../../examples/curbside-city/foliage/index.ts#L53) |
| `fresnel-engine/webgpu` | `RainbowChance` | class | [game.ts:1241](../../examples/curbside-city/game.ts#L1241) |
| `fresnel-engine/webgpu` | `applyRainbow` | function | [island/sky.ts:421](../../examples/curbside-city/island/sky.ts#L421) |
| `fresnel-engine/webgpu` | `rainbowSunFactor` | function | [game.ts:10930](../../examples/curbside-city/game.ts#L10930) |

## `examples/tethered`

3 functions and 3 other exported values, counting each public spelling once.

| Entry | Export | Kind | Source |
| --- | --- | --- | --- |
| `fresnel-engine` | `SoundSpace` | class | [src/client/audio.ts:113](../../examples/tethered/src/client/audio.ts#L113) |
| `fresnel-engine/experimental` | `GhostTrack` | class | [src/main.ts:999](../../examples/tethered/src/main.ts#L999) |
| `fresnel-engine/experimental` | `ScopeCapture` | class | [src/dev/roadmapCapture.ts:93](../../examples/tethered/src/dev/roadmapCapture.ts#L93) |
| `fresnel-engine/experimental` | `applyBayWeatherAfterSky` | function | [src/client/render.ts:3091](../../examples/tethered/src/client/render.ts#L3091) |
| `fresnel-engine/experimental` | `bayLaunchWeather` | function | [src/main.ts:195](../../examples/tethered/src/main.ts#L195) |
| `fresnel-engine/experimental` | `createStormFrontFromSearch` | function | [src/main.ts:196](../../examples/tethered/src/main.ts#L196) |

## `examples/night-drive`

12 functions and 4 other exported values, counting each public spelling once.

| Entry | Export | Kind | Source |
| --- | --- | --- | --- |
| `fresnel-engine/experimental` | `animals.ANIMAL_COAT_PROFILES` | value | [world/deerHost.ts:169](../../examples/night-drive/world/deerHost.ts#L169) |
| `fresnel-engine/experimental` | `animals.AnimalWalker` | class | [world/deerHost.ts:181](../../examples/night-drive/world/deerHost.ts#L181) |
| `fresnel-engine/experimental` | `animals.DEER_PARAMS` | value | [world/deerHost.ts:254](../../examples/night-drive/world/deerHost.ts#L254) |
| `fresnel-engine/experimental` | `animals.buildAnimalMesh` | function | [world/deerHost.ts:180](../../examples/night-drive/world/deerHost.ts#L180) |
| `fresnel-engine/experimental` | `animals.evaluateAnimalGroom` | function | [world/deerHost.ts:199](../../examples/night-drive/world/deerHost.ts#L199) |
| `fresnel-engine/experimental` | `buildStreetHouse` | function | [world/exitTownHost.ts:691](../../examples/night-drive/world/exitTownHost.ts#L691) |
| `fresnel-engine/experimental` | `districtSteps` | function | [world/exitTownHost.ts:703](../../examples/night-drive/world/exitTownHost.ts#L703) |
| `fresnel-engine/experimental` | `filmCamera.adaptExposure` | function | [main.ts:1023](../../examples/night-drive/main.ts#L1023) |
| `fresnel-engine/experimental` | `filmCamera.updateRackFocus` | function | [main.ts:985](../../examples/night-drive/main.ts#L985) |
| `fresnel-engine/experimental` | `vehicleRules.VEHICLE_PRESET_MAP` | value | [traffic/kinds.ts:9](../../examples/night-drive/traffic/kinds.ts#L9), [vehicles/trafficFleet.ts:30](../../examples/night-drive/vehicles/trafficFleet.ts#L30) |
| `fresnel-engine/experimental` | `vehicleRules.buildVehicle` | function | [vehicles/trafficFleet.ts:103](../../examples/night-drive/vehicles/trafficFleet.ts#L103) |
| `fresnel-engine/webgpu` | `buildGrassClumpGeometry` | function | [world/roadsideInstancer.ts:252](../../examples/night-drive/world/roadsideInstancer.ts#L252) |
| `fresnel-engine/webgpu` | `buildHyperSpeciesGeometry` | function | [world/roadsideInstancer.ts:818](../../examples/night-drive/world/roadsideInstancer.ts#L818) |
| `fresnel-engine/webgpu` | `buildHyperTextureLibrary` | function | [world/roadsideInstancer.ts:382](../../examples/night-drive/world/roadsideInstancer.ts#L382) |
| `fresnel-engine/webgpu` | `buildShrubGeometry` | function | [world/roadsideInstancer.ts:830](../../examples/night-drive/world/roadsideInstancer.ts#L830) |
| `fresnel-engine/webgpu` | `buildTallGrassGeometry` | function | [world/roadsideInstancer.ts:251](../../examples/night-drive/world/roadsideInstancer.ts#L251) |

## `external/storm-rescue/src`

7 functions and 11 other exported values, counting each public spelling once.

| Entry | Export | Kind | Source |
| --- | --- | --- | --- |
| `fresnel-engine` | `PlacedSound` | class | [sound.ts:416](../../external/storm-rescue/src/sound.ts#L416) |
| `fresnel-engine` | `SoundSpace` | class | [sound.ts:124](../../external/storm-rescue/src/sound.ts#L124) |
| `fresnel-engine` | `WideSound` | class | [sound.ts:74](../../external/storm-rescue/src/sound.ts#L74) |
| `fresnel-engine` | `locate` | function | [sound.ts:24](../../external/storm-rescue/src/sound.ts#L24) |
| `fresnel-engine/experimental` | `DEFAULT_FFT_HIGH_CASCADES` | value | [world.ts:147](../../external/storm-rescue/src/world.ts#L147) |
| `fresnel-engine/experimental` | `DEFAULT_FFT_ULTRA_CASCADES` | value | [world.ts:147](../../external/storm-rescue/src/world.ts#L147) |
| `fresnel-engine/experimental` | `FftWaveCascades` | class | [world.ts:146](../../external/storm-rescue/src/world.ts#L146) |
| `fresnel-engine/experimental` | `WATER_TYPES` | value | [world.ts:156](../../external/storm-rescue/src/world.ts#L156) |
| `fresnel-engine/experimental` | `applyBreakerFoam` | function | [world.ts:175](../../external/storm-rescue/src/world.ts#L175) |
| `fresnel-engine/experimental` | `applyShorePhysics` | function | [world.ts:170](../../external/storm-rescue/src/world.ts#L170) |
| `fresnel-engine/experimental` | `glass` | namespace | [kit.ts:84](../../external/storm-rescue/src/kit.ts#L84) |
| `fresnel-engine/experimental` | `glass.GLASS_PRESETS` | value | [kit.ts:84](../../external/storm-rescue/src/kit.ts#L84) |
| `fresnel-engine/experimental` | `glass.createOpticalGlassUniforms` | function | [kit.ts:85](../../external/storm-rescue/src/kit.ts#L85) |
| `fresnel-engine/experimental` | `shadeWaterOptics` | function | [world.ts:183](../../external/storm-rescue/src/world.ts#L183) |
| `fresnel-engine/experimental` | `weathering` | namespace | [kit.ts:28](../../external/storm-rescue/src/kit.ts#L28) |
| `fresnel-engine/experimental` | `weathering.WEATHER_CLIMATES` | value | [kit.ts:28](../../external/storm-rescue/src/kit.ts#L28) |
| `fresnel-engine/webgpu` | `buildBiomeSystem` | function | [world.ts:393](../../external/storm-rescue/src/world.ts#L393) |
| `fresnel-engine/webgpu` | `buildBiomeTextureLibrary` | function | [world.ts:393](../../external/storm-rescue/src/world.ts#L393) |

## Deprecations

Declarations tagged `@deprecated` in the public entries — none.

No removal dates in [the change register](../../scripts/api/changes.json).
