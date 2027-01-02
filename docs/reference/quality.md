# Quality settings

The tables give the values a new `GamePipeline` receives before you pass your own settings. The generator reads [the presets](../../src/webgpu/core/features.ts) and [the game overrides](../../src/webgpu/game/gamePipeline.ts). Rebuild them with `npm run docs:sync`.

## Which value wins

At creation, the tier preset replaces keys in the defaults. Game overrides then switch off features that need a particular scene, such as the probe grid and campfire smoke. Your settings take precedence. A key in the table is a setting, not a guarantee that the current backend, scene or game implements that effect.

For the next block, `pipeline` is the running game pipeline in your scene. Force bloom off on the low tier, then let the preset decide again.

```ts with=scene
pipeline.setQuality('low', { bloom: 'off' });
pipeline.clearOverrides('bloom');
console.log(pipeline.tier, pipeline.backendName);
```

A change to a shader can mean a compile. Apply a group of choices together and warm up the scene before a timed run. A preset alone does not measure performance.

## Settings that change with the tier

| Setting | phone | low | medium | high | ultra |
| --- | --- | --- | --- | --- | --- |
| `aa` | FXAA | FXAA | SMAA | SMAA | TAA |
| `ao` | false | false | false | true | true |
| `atmosphere` | physical (Hillaire) | Preetham | physical (Hillaire) | physical (Hillaire) | physical (Hillaire) |
| `autoExposure` | true | false | true | true | true |
| `bloom` | energy-conserving | off | energy-conserving | energy-conserving | energy-conserving |
| `boat` | off | off | auto sail | auto sail | auto sail |
| `carExhibit` | false | false | true | true | true |
| `cascadeStagger` | false | false | false | true | true |
| `characterMode` | off | off | reactive IK | reactive IK | reactive IK |
| `clothSim` | false | false | true | true | true |
| `cloudShadows` | false | false | true | true | true |
| `clouds` | flat | off | volumetric | volumetric | volumetric |
| `contactShadows` | false | false | false | true | true |
| `decals` | false | false | true | true | true |
| `detailNormals` | false | false | true | true | true |
| `farFog` | false | false | true | true | true |
| `froxelFog` | false | false | true | true | true |
| `godrays` | false | false | true | true | true |
| `grass` | 0.25 | 0.35 | 0.55 | 0.8 | 1 |
| `lampShadows` | off | off | off | one lamp, baked | all lamps, baked |
| `lens` | false | false | true | true | true |
| `localTonemap` | off | off | off | bilateral grid | bilateral grid |
| `occlusion` | false | false | true | true | true |
| `pom` | false | false | true | true | true |
| `pomShadows` | false | false | true | true | true |
| `probe` | sky only | sky only | scene, baked | scene, baked | scene, live (1 face/frame) |
| `probeRefit` | false | false | true | true | true |
| `renderScale` | 0.78 | 0.85 | 1 | 1 | 0.9 |
| `shadows` | hard | hard | soft (PCF) | soft (PCF) | soft (PCF) |
| `smoothLod` | false | true | true | true | true |
| `specAa` | Kaplanyan curvature | off | both | both | both |
| `ssr` | false | false | false | false | true |
| `stream` | false | false | true | true | true |
| `terrainVt` | true | true | true | false | false |
| `textureGallery` | false | false | true | true | true |
| `thinFilm` | false | false | true | true | true |
| `tilingMode` | tile hiding | tile hiding | hex-tiling | hex-tiling | hex-tiling |
| `transmission` | false | false | true | true | true |
| `upscaler` | FSR 1 (EASU + RCAS) | FSR 1 (EASU + RCAS) | browser bilinear | browser bilinear | TAAU (temporal) |
| `volumetric` | false | false | false | false | true |
| `water` | cheap | cheap | waves (Crest) | waves (Crest) | waves (Crest) |
| `waterCaustics` | false | false | true | true | true |
| `wetCaustics` | false | false | true | true | true |

## Settings shared by all tiers

| Setting | Initial value |
| --- | --- |
| `aniso` | max |
| `aoModel` | interreflection |
| `areaLights` | false |
| `autoRotate` | true |
| `campfireSmoke` | false |
| `carPaint` | metamaterial flop |
| `clearcoat` | true |
| `clothBrdf` | Charlie |
| `cloudAltitude` | 1350 |
| `cloudCirrus` | 0.55 |
| `cloudCoverage` | 0.54 |
| `cloudDensity` | 1.15 |
| `cloudFly` | false |
| `cloudNoise` | Alligator (Nubis³) |
| `cloudPhase` | Horizon (Nubis) |
| `cloudPreset` | Fair-weather cumulus |
| `cloudSilver` | 1.35 |
| `cloudType` | 0.76 |
| `computeSwarm` | false |
| `csm` | false |
| `culling` | true |
| `dof` | off |
| `dofBlades` | 7 |
| `dofFocusBoat` | false |
| `dofFstop` | 2.8 |
| `drawStress` | off |
| `dynRes` | false |
| `exposure` | 1 |
| `festoonLights` | off |
| `flare` | true |
| `fluidSmoke` | false |
| `fog` | true |
| `froxelPhase` | Cornette-Shanks |
| `fsrSharpness` | 0.55 |
| `giEncoding` | SH L2 |
| `giFrozen` | false |
| `giLeak` | Chebyshev + volumes |
| `giMode` | off |
| `grade` | off |
| `grassLod` | true |
| `hour` | 17.6 |
| `ibl` | true |
| `impostors` | true |
| `instancing` | true |
| `interiorGlass` | true |
| `lamps` | true |
| `layerCollapse` | false |
| `layerCoverage` | 0.68 |
| `layerThickness` | 0.55 |
| `localContrast` | 0.45 |
| `lod` | true |
| `lodColours` | false |
| `lodLights` | true |
| `mipmaps` | true |
| `mobileBandwidth` | true |
| `motionBlur` | false |
| `mud` | true |
| `multiScatter` | HDRP |
| `nightLook` | Purkinje |
| `normalMaps` | true |
| `oitMode` | weighted blended OIT |
| `particles` | true |
| `pathTraceRef` | off |
| `pbr` | true |
| `quarterAo` | false |
| `rain` | 0.35 |
| `rayleighSpace` | LMS |
| `season` | Summer |
| `shadowLod` | true |
| `sheen` | true |
| `sky` | true |
| `smokeShadows` | moment |
| `snowCover` | 0 |
| `softwareVrs` | false |
| `specOcc` | cone intersection |
| `sphereSpec` | N·H Newton |
| `ssrQuality` | refined |
| `sssMfp` | 0.65 |
| `sssMode` | wrap |
| `terrainLod` | quadtree LOD |
| `terrainShadows` | false |
| `timeFlow` | false |
| `toneMap` | AgX |
| `toneSpace` | Rec.709 |
| `view` | final |
| `volQuality` | half res + history |
| `vrsRecon` | edge search |
| `weather` | Manual |
| `whiteBalance` | 6500 |
| `whiteFurnace` | false |
| `wind` | 1 |
| `windAnim` | true |
| `worldAo` | true |
