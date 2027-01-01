# Public names without an outside mention

Checked 3362 tracked text files outside src, including games, guides, tests, tools, archive and comments. Two inventories are excluded (scripts/api/api.json and scripts/codemod-7.0/symbol-map.json). The API snapshot test still protects public names. The package table counts name and entry-point pairs. Byte counts measure UTF-8 declarations, including overloads and bodies. Types erase. Rows may overlap.

## Entry points (10)

| Path | Barrel | Names | No mention |
| --- | --- | --- | --- |
| . | src/index.ts | 953 | 262 |
| ./experimental | src/experimental/index.ts | 1172 | 350 |
| ./webgpu | src/webgpu/index.ts | 658 | 190 |
| ./urban | src/kits/urban/index.ts | 529 | 151 |
| ./vehicles | src/kits/vehicles/index.ts | 412 | 88 |
| ./characters | src/kits/characters/index.ts | 471 | 149 |
| ./combat | src/kits/combat/index.ts | 39 | 3 |
| ./stylized | src/kits/stylized/index.ts | 36 | 11 |
| ./offline | src/offline/index.ts | 21 | 3 |
| ./vite | src/vite/index.ts | 7 | 0 |

An internal path with a line is a TypeScript symbol reference elsewhere in the declaring file. Other internal matches are non-index files in src with the same spelling. All public names could have external clients. A match can be a comment or an unrelated identifier. Dynamic lookups, uses within a declaration and projects outside the repository are unknown.

## No outside mention (1207)

| Path | Name | Kind | Declaration | Bytes | Possible internal readers or clients | Confidence |
| --- | --- | --- | --- | --- | --- | --- |
| ./experimental | createBurleySssPostEffect | value | src/experimental/subsurface/burleyPost.ts:49 | 5055 | src/experimental/subsurface/sss.ts | High for spelling |
| ./experimental | FurLightingModel | value | src/experimental/fur/light.ts:35 | 3735 | src/experimental/fur/materials.ts | High for spelling |
| ./experimental | NavAgent | value | src/ai/navigation/agents.ts:55 | 3280 | src/ai/navigation/agents.ts:180 | High for spelling |
| ./experimental | WebRTCRoomHost | value | src/experimental/net/rooms.ts:105 | 3218 | External ./experimental clients | High for spelling |
| ./experimental | FireVolumeOptions | type | src/experimental/fireVolume/fireVolume.ts:108 | 2920 | src/experimental/fireVolume/fireVolume.ts:333 | High for spelling |
| ./experimental | WebRTCRoomClient | value | src/experimental/net/rooms.ts:189 | 2666 | External ./experimental clients | High for spelling |
| . | VirtualControllerOptions | type | src/input/virtualController.ts:68 | 2252 | src/input/virtualController.ts:172 | High for spelling |
| ./experimental | LiquidMaterialPreset | type | src/experimental/liquids/types.ts:14 | 2004 | src/experimental/liquids/types.ts:58 + 1 | High for spelling |
| . | QualityManagerOptions | type | src/core/qualityManager.ts:16 | 1838 | src/core/qualityManager.ts:59 | High for spelling |
| ./webgpu | NightSkySystem | type | src/webgpu/sky/nightSky.ts:118 | 1801 | src/webgpu/sky/nightSky.ts:483 + 1 | High for spelling |
| ./experimental | WornStrandSpec | type | src/experimental/cloth/worn.ts:83 | 1788 | src/experimental/cloth/worn.ts:223 | High for spelling |
| ./urban | TrafficPhysicsTables | type | src/ai/traffic.ts:477 | 1748 | src/ai/traffic.ts:1061 | High for spelling |
| ./characters | ArticulatedBodyLink | type | src/physics/articulatedBody.ts:191 | 1746 | src/physics/articulatedBody.ts:357 | High for spelling |
| ./experimental | FlockRules | type | src/experimental/flocks/rules.ts:9 | 1732 | src/experimental/flocks/rules.ts:55 + 3 | High for spelling |
| . | GpuBudgetGovernorOptions | type | src/core/gpuGovernor.ts:42 | 1716 | src/core/gpuGovernor.ts:198 + 1 | High for spelling |
| ./webgpu | NightSkyUpdate | type | src/webgpu/sky/nightSky.ts:75 | 1695 | src/webgpu/sky/nightSky.ts:144 + 2 | High for spelling |
| ./urban | InteriorRoomInputs | type | src/world/interiorRoom.ts:19 | 1693 | src/world/interiorRoom.ts:100 | High for spelling |
| ./urban | DEFAULT_SHOCK_EVENT_SPECS | value | src/ai/pedestrianAI.ts:68 | 1448 | src/ai/pedestrianAI.ts:198 | High for spelling |
| ./experimental | ReactingGroundOptions | type | src/webgpu/terrain/reactingGround.ts:110 | 1429 | src/webgpu/terrain/reactingGround.ts:255 | High for spelling |
| ./webgpu | ImpostorSpec | type | src/webgpu/foliage/impostor.ts:98 | 1409 | src/webgpu/foliage/impostor.ts:126 | High for spelling |
| . | SkyEphemeris | type | src/world/astronomy.ts:250 | 1292 | src/world/astronomy.ts:280 + 4 | High for spelling |
| ./experimental | validateTextureRef | value | src/experimental/materials.ts:41 | 1280 | src/experimental/materials.ts:82 | High for spelling |
| ./characters | EnvironmentReactionConfig | type | src/physics/environmentReaction.ts:31 | 1276 | src/physics/environmentReaction.ts:56 | High for spelling |
| . | GameBenchScenarioResult | type | src/webgpu/game/benchmark.ts:56 | 1260 | src/webgpu/game/benchmark.ts:102 | High for spelling |
| ./webgpu | GameBenchScenarioResult | type | src/webgpu/game/benchmark.ts:56 | 1260 | src/webgpu/game/benchmark.ts:102 | High for spelling |
| . | TouchControlsOptions | type | src/ui/touchControls.ts:51 | 1231 | src/ui/touchControls.ts:566 | High for spelling |
| ./experimental | BrokenPiecesOptions | type | src/experimental/fracture/brokenPieces.ts:12 | 1224 | src/experimental/fracture/brokenPieces.ts:69 | High for spelling |
| ./experimental | validateManifest | value | src/experimental/worldTiles.ts:139 | 1214 | src/experimental/worldTiles.ts:299 + 2 | High for spelling |
| ./experimental | FlockOptions | type | src/experimental/flocks/flock.ts:25 | 1197 | src/experimental/flocks/flock.ts:91 | High for spelling |
| . | TerrainOptions | type | src/world/terrain.ts:15 | 1168 | src/world/terrain.ts:102 | High for spelling |
| ./characters | ArticulatedJointMotor | type | src/physics/articulatedBody.ts:124 | 1139 | src/physics/articulatedBody.ts:359 + 1 | High for spelling |
| ./characters | BvhDriverConfig | type | src/physics/dmsBvhDriver.ts:70 | 1123 | src/physics/dmsBvhDriver.ts:91 | High for spelling |
| ./urban | DEFAULT_MAP_DISTRICT_STYLES | value | src/world/cityMap.ts:254 | 1116 | src/world/cityMap.ts:292 | High for spelling |
| ./experimental | applyWetShoreAlbedo | value | src/webgpu/water/shorePhysics.ts:154 | 1102 | src/experimental/openWaterPro.ts | High for spelling |
| ./experimental | BuildSteps | value | src/experimental/imports/buildSteps.ts:39 | 1092 | src/experimental/imports/buildModel.ts | High for spelling |
| ./experimental | FabricMaterialOptions | type | src/experimental/cloth/fabricMaterial.ts:45 | 1092 | src/experimental/cloth/fabricMaterial.ts:98 | High for spelling |
| ./experimental | AssetPipelineOptions | type | src/experimental/imports/assetPipeline.ts:55 | 1078 | src/experimental/imports/assetPipeline.ts:181 | High for spelling |
| ./vehicles | VehicleReplayOptions | type | src/kits/vehicles/vehicleReplay.ts:26 | 1072 | src/kits/vehicles/vehicleReplay.ts:86 | High for spelling |
| ./experimental | WornSkirtSpec | type | src/experimental/cloth/worn.ts:55 | 1036 | src/experimental/cloth/worn.ts:410 | High for spelling |
| . | DebugDiagnosticsOptions | type | src/ui/debugDiagnostics.ts:58 | 1024 | src/ui/debugDiagnostics.ts:267 | High for spelling |
| . | GameBenchmarkOptions | type | src/webgpu/game/benchmark.ts:105 | 1004 | src/webgpu/game/benchmark.ts:237 | High for spelling |
| ./webgpu | GameBenchmarkOptions | type | src/webgpu/game/benchmark.ts:105 | 1004 | src/webgpu/game/benchmark.ts:237 | High for spelling |
| ./characters | DmsPresetContext | type | src/physics/dmsPresets.ts:143 | 990 | src/physics/dmsPresets.ts:185 | High for spelling |
| ./urban | WetAsphaltTuning | type | src/world/cityShading.ts:26 | 973 | src/world/cityShading.ts:53 | High for spelling |
| ./webgpu | RefinedSSRInputs | type | src/webgpu/post/ssr.ts:50 | 951 | src/webgpu/post/ssr.ts:120 | High for spelling |
| ./characters | AnticipationConfig | type | src/physics/dmsAnticipation.ts:55 | 951 | src/physics/dmsAnticipation.ts:79 | High for spelling |
| . | HorizonBackdropOptions | type | src/world/horizonBackdrop.ts:12 | 929 | src/world/horizonBackdrop.ts:68 | High for spelling |
| ./webgpu | ProbeOptions | type | src/webgpu/post/probe.ts:41 | 923 | src/webgpu/post/probe.ts:58 | High for spelling |
| ./webgpu | FoliageKind | type | src/webgpu/foliage/foliageKinds.ts:18 | 912 | src/webgpu/foliage/foliageKinds.ts:534 + 1 | High for spelling |
| ./experimental | AnimMotionOptions | type | src/animation/motion.ts:19 | 911 | src/animation/motion.ts:73 | High for spelling |
| ./experimental | validateSurface | value | src/experimental/materials.ts:66 | 896 | src/experimental/materials.ts:115 + 1 | High for spelling |
| ./webgpu | OcclusionBatchOptions | type | src/webgpu/core/occlusion.ts:159 | 894 | src/webgpu/core/occlusion.ts:236 | High for spelling |
| . | EngineLoopOptions | type | src/core/loop.ts:6 | 893 | src/core/loop.ts:56 | High for spelling |
| ./experimental | SubsurfaceOptions | type | src/experimental/subsurface/sss.ts:34 | 893 | src/experimental/subsurface/sss.ts:70 | High for spelling |
| ./webgpu | WorldOcclusion | type | src/webgpu/post/topdown.ts:36 | 881 | src/webgpu/post/topdown.ts:50 | High for spelling |
| ./webgpu | VirtualShadowMap | type | src/webgpu/lighting/virtualShadowMaps.ts:39 | 881 | src/webgpu/lighting/virtualShadowMaps.ts:63 + 1 | High for spelling |
| ./webgpu | OctImpostor | type | src/webgpu/foliage/impostor.ts:78 | 856 | src/webgpu/foliage/impostor.ts:126 + 1 | High for spelling |
| ./webgpu | BakedProbeSampleOptions | type | src/webgpu/lighting/bakedLight.ts:88 | 842 | src/webgpu/lighting/bakedLight.ts:136 | High for spelling |
| ./experimental | BroadcastChannelSignaling | value | src/experimental/net/rooms.ts:43 | 833 | src/experimental/net/rooms.ts:120 | High for spelling |
| . | Contrail | type | src/world/contrails.ts:26 | 830 | src/world/contrails.ts:91 + 1 | High for spelling |
| ./experimental | ReplicatedFieldOptions | type | src/experimental/net/fields.ts:9 | 815 | src/experimental/net/fields.ts:76 | High for spelling |
| ./characters | DmsBehaviorRule | type | src/physics/dmsCore.ts:71 | 808 | src/physics/dmsCore.ts:92 + 1 | High for spelling |
| . | ClusteredLightDesc | type | src/webgpu/lighting/clusteredLights.ts:38 | 807 | src/webgpu/lighting/clusteredLights.ts:259 | High for spelling |
| ./experimental | WornPanelSpec | type | src/experimental/cloth/worn.ts:32 | 807 | src/experimental/cloth/worn.ts:205 | High for spelling |
| ./webgpu | ClusteredLightDesc | type | src/webgpu/lighting/clusteredLights.ts:38 | 807 | src/webgpu/lighting/clusteredLights.ts:259 | High for spelling |
| ./experimental | SnowSparkleInputs | type | src/world/snowSparkle.ts:67 | 805 | src/world/snowSparkle.ts:94 | High for spelling |
| ./urban | SnowSparkleInputs | type | src/world/snowSparkle.ts:67 | 805 | src/world/snowSparkle.ts:94 | High for spelling |
| ./characters | ArticulatedSensors | type | src/physics/articulatedBody.ts:228 | 799 | src/physics/articulatedBody.ts:1435 + 9 | High for spelling |
| ./characters | DmsPushSample | type | src/physics/dmsRealism.ts:166 | 790 | src/physics/dmsRealism.ts:222 | High for spelling |
| ./characters | LeanMessage | type | src/physics/dmsExtendedBehaviors.ts:320 | 789 | src/physics/dmsExtendedBehaviors.ts:364 + 1 | High for spelling |
| ./experimental | HeardOptions | type | src/audio/listening/listeningMix.ts:10 | 786 | src/audio/listening/listeningMix.ts:56 | High for spelling |
| ./characters | DmsScenario | type | src/physics/dmsBatch.ts:45 | 769 | src/physics/dmsBatch.ts:67 | High for spelling |
| ./characters | ThreatMessage | type | src/physics/dmsAnticipation.ts:37 | 769 | src/physics/dmsAnticipation.ts:160 + 1 | High for spelling |
| . | ControllerButtonDef | type | src/input/virtualController.ts:41 | 763 | src/input/virtualController.ts:110 | High for spelling |
| ./experimental | PlanetBudget | type | src/experimental/planet/planet.ts:26 | 759 | src/experimental/planet/planet.ts:48 | High for spelling |
| ./characters | WalkScaffoldConfig | type | src/physics/dmsWalkPolicy.ts:65 | 752 | src/physics/dmsWalkPolicy.ts:84 | High for spelling |
| . | OverheadFraming | type | src/core/overheadCamera.ts:29 | 747 | src/core/overheadCamera.ts:84 | High for spelling |
| ./experimental | RibbonViewOptions | type | src/experimental/roads/ribbon.ts:210 | 742 | src/experimental/roads/ribbon.ts:230 | High for spelling |
| . | EffectBudget | type | src/core/gpuGovernor.ts:27 | 739 | src/core/gpuGovernor.ts:71 | High for spelling |
| ./characters | HybridTrackerConfig | type | src/physics/dmsHybridTracking.ts:111 | 733 | src/physics/dmsHybridTracking.ts:127 | High for spelling |
| ./urban | TrafficIncidentEvent | type | src/ai/traffic.ts:200 | 730 | src/ai/traffic.ts:895 | High for spelling |
| ./webgpu | StandaloneHyperTreeMaterialOptions | type | src/webgpu/foliage/hyperTrees.ts:1282 | 729 | src/webgpu/foliage/hyperTrees.ts:1319 | High for spelling |
| . | CompressorOptions | type | src/audio/dynamics.ts:14 | 725 | src/audio/dynamics.ts:33 | High for spelling |
| ./webgpu | GpuRendererInfo | type | src/webgpu/core/renderer.ts:64 | 725 | src/webgpu/core/renderer.ts:196 + 1 | High for spelling |
| ./experimental | BreakInto | type | src/experimental/fracture/brokenPieces.ts:36 | 723 | src/experimental/fracture/brokenPieces.ts:184 | High for spelling |
| . | InputSnapshot | type | src/core/input.ts:12 | 722 | src/core/input.ts:224 | High for spelling |
| . | LampHaloOptions | type | src/vfx/lampHalos.ts:15 | 722 | src/vfx/lampHalos.ts:52 | High for spelling |
| ./characters | AnimPhysicsOptions | type | src/kits/characters/animatedPerson.ts:47 | 720 | src/kits/characters/animatedPerson.ts:80 | High for spelling |
| ./urban | PropInstancerOptions | type | src/world/propInstancer.ts:103 | 717 | src/world/propInstancer.ts:250 + 1 | High for spelling |
| ./experimental | validateCampaign | value | src/experimental/directorCampaign.ts:9 | 716 | src/experimental/director.ts | High for spelling |
| ./webgpu | StormSeaMeshOptions | type | src/webgpu/water/stormSea.ts:92 | 713 | src/webgpu/water/stormSea.ts:787 + 1 | High for spelling |
| . | LensFlaresOptions | type | src/vfx/lensFlares.ts:130 | 707 | src/vfx/lensFlares.ts:270 | High for spelling |
| ./experimental | TileStreamOptions | type | src/experimental/tileStream.ts:17 | 706 | src/experimental/tileStream.ts:74 | High for spelling |
| ./webgpu | CloudSheetOptions | type | src/webgpu/sky/cloudSheet.ts:16 | 697 | src/webgpu/sky/cloudSheet.ts:93 | High for spelling |
| . | ClusteredLightingOptions | type | src/webgpu/lighting/clusteredLights.ts:95 | 693 | src/webgpu/lighting/clusteredLights.ts:379 | High for spelling |
| ./webgpu | ClusteredLightingOptions | type | src/webgpu/lighting/clusteredLights.ts:95 | 693 | src/webgpu/lighting/clusteredLights.ts:379 | High for spelling |
| . | TouchControlsState | type | src/ui/touchControls.ts:33 | 687 | src/ui/touchControls.ts:520 | High for spelling |
| ./urban | DestructionDeps | type | src/vfx/destruction.ts:59 | 685 | src/vfx/destruction.ts:137 | High for spelling |
| . | LunarEclipseState | type | src/world/eclipses.ts:38 | 683 | src/world/eclipses.ts:60 + 2 | High for spelling |
| . | getSfxLabNoise3DTexture | value | src/vfx/sfxVolumetric.ts:48 | 679 | src/vfx/sfxVolumetric.ts:211 | High for spelling |
| ./characters | RagdollTelemetry | type | src/physics/activeRagdoll.ts:104 | 677 | src/physics/activeRagdoll.ts:895 + 1 | High for spelling |
| ./characters | WalkReferenceCycle | type | src/physics/dmsWalkPolicy.ts:206 | 674 | src/physics/dmsWalkPolicy.ts:227 | High for spelling |
| . | SfxFlipbookSpawnOptions | type | src/vfx/sfxFlipbook.ts:209 | 673 | src/vfx/sfxFlipbook.ts:399 | High for spelling |
| ./webgpu | WaterWakesOptions | type | src/webgpu/water/waterWakes.ts:52 | 672 | src/webgpu/water/waterWakes.ts:109 | High for spelling |
| . | SoundReading | type | src/audio/soundMeter.ts:101 | 668 | src/audio/soundMeter.ts:126 | High for spelling |
| ./stylized | PrintUniforms | type | src/webgpu/stylized/printedConstruction.ts:31 | 667 | src/webgpu/stylized/printedConstruction.ts:50 | High for spelling |
| ./experimental | ReplicatorOptions | type | src/experimental/replication.ts:49 | 666 | src/experimental/replication.ts:400 | High for spelling |
| ./experimental | MotionDatabaseOptions | type | src/animation/motionMatcher.ts:28 | 665 | src/animation/motionMatcher.ts:187 | High for spelling |
| ./experimental | SenseWatcherSpec | type | src/ai/navigation/senses.ts:19 | 664 | src/ai/navigation/senses.ts:73 | High for spelling |
| ./urban | TrafficCall | type | src/ai/traffic.ts:214 | 661 | src/ai/traffic.ts:299 | High for spelling |
| ./experimental | AnimTransition | type | src/animation/graph.ts:49 | 660 | src/animation/graph.ts:67 | High for spelling |
| ./webgpu | InstanceCullStats | type | src/webgpu/core/instanceCuller.ts:64 | 660 | src/webgpu/core/instanceCuller.ts:593 | High for spelling |
| ./webgpu | OcclusionStats | type | src/webgpu/core/occlusion.ts:177 | 655 | src/webgpu/core/occlusion.ts:805 | High for spelling |
| . | SfxVolumetricHeroOptions | type | src/vfx/sfxVolumetric.ts:67 | 650 | src/vfx/sfxVolumetric.ts:101 | High for spelling |
| ./characters | DmsRealismMetric | type | src/physics/dmsRealism.ts:85 | 645 | src/physics/dmsRealism.ts:122 | High for spelling |
| ./webgpu | FeatureSet | type | src/webgpu/core/shaderfx.ts:117 | 639 | src/webgpu/core/shaderfx.ts:135 | High for spelling |
| ./experimental | MobileBudgetStats | type | src/experimental/mobileBudget.ts:25 | 634 | src/experimental/mobileBudget.ts:199 | High for spelling |
| . | WaterOptions | type | src/world/water.ts:111 | 632 | src/world/water.ts:171 | High for spelling |
| ./webgpu | TurnResolutionOptions | type | src/webgpu/core/motionDetail.ts:143 | 628 | src/webgpu/core/motionDetail.ts:181 | High for spelling |
| ./webgpu | StormCellState | type | src/webgpu/sky/stormModel.ts:4 | 626 | src/webgpu/sky/stormModel.ts:39 + 1 | High for spelling |
| ./characters | ArticulatedWater | type | src/physics/articulatedBody.ts:101 | 621 | src/physics/articulatedBody.ts:121 + 1 | High for spelling |
| ./experimental | ReplicaMetrics | type | src/experimental/replication.ts:108 | 618 | src/experimental/replication.ts:773 | High for spelling |
| ./experimental | addPose | value | src/animation/pose.ts:279 | 616 | src/animation/animator.ts | High for spelling |
| ./characters | ConditionConfig | type | src/physics/dmsCondition.ts:73 | 615 | src/physics/dmsCondition.ts:86 | High for spelling |
| . | FramePacerOptions | type | src/core/framePacer.ts:26 | 612 | src/core/framePacer.ts:109 | High for spelling |
| ./experimental | MotionMatcherOptions | type | src/animation/motionMatcher.ts:50 | 610 | src/animation/motionMatcher.ts:486 | High for spelling |
| ./experimental | ModelBuild | type | src/experimental/imports/modelSetup.ts:70 | 610 | src/experimental/imports/modelSetup.ts:94 + 2 | High for spelling |
| ./experimental | ReplicationTrialOptions | type | src/experimental/replicationTrial.ts:11 | 609 | src/experimental/replicationTrial.ts:48 | High for spelling |
| . | LightingHealth | type | src/core/lightingHealth.ts:7 | 606 | src/core/lightingHealth.ts:29 + 2 | High for spelling |
| . | GateOptions | type | src/audio/dynamics.ts:200 | 606 | src/audio/dynamics.ts:216 | High for spelling |
| ./experimental | HighlandProfile | type | src/experimental/highlands.ts:126 | 603 | src/experimental/highlands.ts:141 | High for spelling |
| ./webgpu | Fluid3DSystem | type | src/webgpu/water/fluid3d.ts:34 | 602 | src/webgpu/water/fluid3d.ts:76 + 1 | High for spelling |
| ./characters | HumanoidGlbInput | type | src/assets/humanoid/glb.ts:15 | 601 | src/assets/humanoid/glb.ts:41 | High for spelling |
| . | EclipseEvent | type | src/world/eclipses.ts:145 | 598 | src/world/eclipses.ts:219 + 1 | High for spelling |
| ./characters | BulletConfig | type | src/physics/dmsSupervisor.ts:498 | 597 | src/physics/dmsSupervisor.ts:312 | High for spelling |
| ./experimental | WheelLayout | type | src/experimental/roadConditions.ts:28 | 593 | src/experimental/roadConditions.ts:46 | High for spelling |
| ./experimental | FurCoatOptions | type | src/experimental/fur/furCoat.ts:34 | 593 | src/experimental/fur/furCoat.ts:116 | High for spelling |
| ./characters | HandGuardOptions | type | src/assets/humanoid/keepHandsOut.ts:29 | 592 | src/assets/humanoid/keepHandsOut.ts:157 | High for spelling |
| ./experimental | PhysicsCharacterSpec | type | src/physics/world/types.ts:232 | 586 | src/physics/world/types.ts:378 + 2 | High for spelling |
| ./experimental | RoadLineOptions | type | src/experimental/roads/line.ts:7 | 586 | src/experimental/roads/line.ts:71 | High for spelling |
| ./characters | EnvironmentReactionTelemetry | type | src/physics/environmentReaction.ts:72 | 585 | src/physics/environmentReaction.ts:646 | High for spelling |
| ./experimental | canonicalSurface | value | src/experimental/materials.ts:114 | 583 | src/experimental/materials.ts:151 | High for spelling |
| ./characters | BalanceTelemetry | type | src/physics/balanceController.ts:126 | 580 | src/physics/balanceController.ts:1235 | High for spelling |
| . | FirstPictureOptions | type | src/core/firstPicture.ts:14 | 578 | src/core/firstPicture.ts:60 | High for spelling |
| ./vehicles | BlastSpec | type | src/physics/vehicleDamage.ts:144 | 578 | src/physics/vehicleDamage.ts:163 | High for spelling |
| ./experimental | FurAt | type | src/experimental/fur/furCoat.ts:17 | 574 | src/experimental/fur/furCoat.ts:32 + 1 | High for spelling |
| ./characters | FaceLook | type | src/assets/livelyFaces.ts:23 | 573 | src/assets/livelyFaces.ts:48 + 1 | High for spelling |
| . | PerfCounters | type | src/webgpu/core/perfProbe.ts:39 | 571 | src/webgpu/core/perfProbe.ts:61 + 1 | High for spelling |
| ./webgpu | PerfCounters | type | src/webgpu/core/perfProbe.ts:39 | 571 | src/webgpu/core/perfProbe.ts:61 + 1 | High for spelling |
| ./experimental | RoadPlacesOptions | type | src/experimental/roads/places.ts:17 | 569 | src/experimental/roads/places.ts:60 | High for spelling |
| . | EffectsSystemOptions | type | src/vfx/effects.ts:81 | 567 | src/vfx/effects.ts:122 | High for spelling |
| ./urban | HighwayOptions | type | src/ai/highway.ts:69 | 562 | src/ai/highway.ts:175 | High for spelling |
| ./experimental | GroundKindParams | type | src/webgpu/terrain/reactingGround.ts:41 | 561 | src/webgpu/terrain/reactingGround.ts:56 | High for spelling |
| ./experimental | PhysicsEvents | type | src/physics/world/types.ts:206 | 557 | src/physics/world/types.ts:404 + 1 | High for spelling |
| ./experimental | LiveEntity | type | src/experimental/components/play.ts:9 | 557 | src/experimental/components/play.ts:23 | High for spelling |
| ./vehicles | RoadTrailerSpec | type | src/physics/roadVehicle.ts:22 | 555 | src/physics/roadVehicle.ts:85 | High for spelling |
| ./characters | ArticulatedPin | type | src/physics/articulatedBody.ts:280 | 555 | src/physics/articulatedBody.ts:371 | High for spelling |
| ./urban | DriverPersonality | type | src/ai/pedestrianAI.ts:921 | 549 | src/ai/pedestrianAI.ts:946 + 1 | High for spelling |
| . | SfxFlipbookLayerOptions | type | src/vfx/sfxFlipbook.ts:234 | 548 | src/vfx/sfxFlipbook.ts:306 + 1 | High for spelling |
| ./characters | BalanceEpisodeSpec | type | src/physics/dmsBalancePolicy.ts:428 | 547 | src/physics/dmsBalancePolicy.ts:505 | High for spelling |
| ./experimental | AnimLayer | type | src/animation/graph.ts:63 | 546 | src/animation/graph.ts:82 | High for spelling |
| . | SessionSegment | type | src/core/sessionReport.ts:18 | 544 | src/core/sessionReport.ts:108 | High for spelling |
| ./experimental | validateTile | value | src/experimental/worldTiles.ts:104 | 543 | src/experimental/worldTiles.ts:115 | High for spelling |
| . | FreezeStaticOptions | type | src/core/staticTransforms.ts:11 | 542 | src/core/staticTransforms.ts:50 | High for spelling |
| ./characters | BodyCapsule | type | src/assets/humanoid/keepHandsOut.ts:14 | 537 | src/assets/humanoid/keepHandsOut.ts:39 | High for spelling |
| ./experimental | HudOptions | type | src/ui/hudRuntime.ts:16 | 534 | src/ui/hudRuntime.ts:34 | High for spelling |
| ./webgpu | PrePassCullConfig | type | src/webgpu/post/post.ts:753 | 534 | src/webgpu/post/post.ts:774 | High for spelling |
| ./urban | BreachSpec | type | src/world/breaches.ts:44 | 534 | src/world/breaches.ts:79 | High for spelling |
| . | VrsClassifyInput | type | src/webgpu/core/distantShading.ts:138 | 531 | src/webgpu/core/distantShading.ts:160 | High for spelling |
| ./webgpu | VrsClassifyInput | type | src/webgpu/core/distantShading.ts:138 | 531 | src/webgpu/core/distantShading.ts:160 | High for spelling |
| ./characters | ShotArmsConfig | type | src/physics/dmsSupervisor.ts:536 | 531 | src/physics/dmsSupervisor.ts:315 | High for spelling |
| . | PatchyPlaceInput | type | src/world/puddles.ts:34 | 529 | src/world/puddles.ts:48 | High for spelling |
| ./urban | RoadNode | type | src/ai/roadGraph.ts:12 | 529 | src/ai/roadGraph.ts:153 | High for spelling |
| ./experimental | AnimBody | type | src/animation/character.ts:43 | 527 | src/animation/character.ts:55 + 1 | High for spelling |
| ./experimental | BakeThicknessOptions | type | src/experimental/subsurface/thickness.ts:7 | 527 | src/experimental/subsurface/thickness.ts:73 | High for spelling |
| ./experimental | NavPath | type | src/ai/navigation/path.ts:11 | 524 | src/ai/navigation/path.ts:42 + 2 | High for spelling |
| ./experimental | ComponentBehavior | type | src/experimental/components/play.ts:21 | 519 | src/experimental/components/play.ts:30 | High for spelling |
| . | PageView | type | src/core/sessionReport.ts:124 | 513 | src/core/sessionReport.ts:116 + 1 | High for spelling |
| ./urban | DispatchOptions | type | src/ai/traffic.ts:234 | 513 | src/ai/traffic.ts:1563 | High for spelling |
| . | ShaderWarmupCacheOptions | type | src/webgpu/core/shaderCache.ts:46 | 512 | src/webgpu/core/shaderCache.ts:107 | High for spelling |
| ./webgpu | ShaderWarmupCacheOptions | type | src/webgpu/core/shaderCache.ts:46 | 512 | src/webgpu/core/shaderCache.ts:107 | High for spelling |
| ./characters | DEFAULT_BALANCE_CONFIG | value | src/physics/balanceController.ts:101 | 512 | src/physics/balanceController.ts:394 | High for spelling |
| ./webgpu | CloudLayer | type | src/webgpu/sky/clouds.ts:558 | 507 | src/webgpu/sky/clouds.ts:706 + 1 | High for spelling |
| ./experimental | AnimMotion | type | src/animation/motion.ts:54 | 502 | src/animation/motion.ts:71 + 2 | High for spelling |
| . | DelaySettings | type | src/audio/effects.ts:197 | 500 | src/audio/effects.ts:218 | High for spelling |
| ./experimental | HIGHLAND_PROFILES | value | src/experimental/highlands.ts:141 | 500 | src/experimental/highlands.ts:165 | High for spelling |
| . | DecalSpawnOptions | type | src/vfx/decals.ts:23 | 499 | src/vfx/decals.ts:292 | High for spelling |
| . | MeteorShower | type | src/world/meteors.ts:18 | 497 | src/world/meteors.ts:36 + 1 | High for spelling |
| ./webgpu | BakedProbeGridData | type | src/webgpu/lighting/lightBaker.ts:84 | 497 | src/webgpu/lighting/lightBaker.ts:108 + 1 | High for spelling |
| ./webgpu | InstanceCullOptions | type | src/webgpu/core/instanceCuller.ts:50 | 494 | src/webgpu/core/instanceCuller.ts:597 | High for spelling |
| . | ContrailOptions | type | src/world/contrails.ts:14 | 492 | src/world/contrails.ts:98 + 1 | High for spelling |
| ./urban | DestructionBudget | type | src/vfx/rubble.ts:60 | 489 | src/vfx/rubble.ts:85 + 1 | High for spelling |
| . | LimiterOptions | type | src/audio/dynamics.ts:245 | 487 | src/audio/dynamics.ts:258 | High for spelling |
| ./urban | MapDistrictStyle | type | src/world/cityMap.ts:190 | 485 | src/world/cityMap.ts:206 | High for spelling |
| ./characters | DmsBatchOptions | type | src/physics/dmsBatch.ts:302 | 484 | src/physics/dmsBatch.ts:319 | High for spelling |
| . | PerfProbeOptions | type | src/webgpu/core/perfProbe.ts:108 | 483 | src/webgpu/core/perfProbe.ts:173 | High for spelling |
| ./webgpu | PerfProbeOptions | type | src/webgpu/core/perfProbe.ts:108 | 483 | src/webgpu/core/perfProbe.ts:173 | High for spelling |
| ./webgpu | BenchAfterWarmup | type | src/webgpu/game/benchmark.ts:42 | 481 | src/webgpu/game/benchmark.ts:72 | High for spelling |
| ./experimental | WorldRuntimeOptions | type | src/experimental/worldRuntime.ts:15 | 474 | src/experimental/worldRuntime.ts:51 | High for spelling |
| ./experimental | PlanetFrame | type | src/experimental/planet/planet.ts:55 | 473 | src/experimental/planet/planet.ts:136 | High for spelling |
| ./experimental | canonicalTextureRef | value | src/experimental/materials.ts:103 | 471 | src/experimental/materials.ts:87 | High for spelling |
| ./experimental | BrokenPiece | type | src/experimental/fracture/broken.ts:13 | 468 | src/experimental/fracture/broken.ts:34 | High for spelling |
| . | KeyBinding | type | src/input/actions.ts:102 | 467 | src/input/actions.ts:136 | High for spelling |
| ./experimental | LimbTargetOptions | type | src/experimental/locomotion.ts:171 | 466 | src/experimental/locomotion.ts:197 | High for spelling |
| . | ActionInputOptions | type | src/input/actions.ts:178 | 464 | src/input/actions.ts:305 + 1 | High for spelling |
| . | ReverbSettings | type | src/audio/effects.ts:102 | 462 | src/audio/effects.ts:114 | High for spelling |
| ./webgpu | PerfRecorderOptions | type | src/webgpu/core/perfRecording.ts:72 | 461 | src/webgpu/core/perfRecording.ts:175 | High for spelling |
| ./webgpu | CloudSheetWeather | type | src/webgpu/sky/cloudSheet.ts:31 | 461 | src/webgpu/sky/cloudSheet.ts:243 | High for spelling |
| ./experimental | ClothViewOptions | type | src/experimental/cloth/view.ts:30 | 460 | src/experimental/cloth/view.ts:91 | High for spelling |
| ./experimental | FromMeshesOptions | type | src/experimental/splats/fromMeshes.ts:8 | 459 | src/experimental/splats/fromMeshes.ts:35 | High for spelling |
| ./experimental | PhysicsWater | type | src/physics/world/types.ts:221 | 457 | src/physics/world/types.ts:310 + 1 | High for spelling |
| ./characters | ConstraintsConfig | type | src/physics/dmsSupervisor.ts:254 | 456 | src/physics/dmsSupervisor.ts:267 | High for spelling |
| ./experimental | RopeSpec | type | src/experimental/ropes/sim.ts:14 | 455 | src/experimental/ropes/sim.ts:133 | High for spelling |
| . | AdaptiveScoreOptions | type | src/audio/adaptiveScore.ts:30 | 453 | src/audio/adaptiveScore.ts:58 | High for spelling |
| ./webgpu | ContrailDrawState | type | src/webgpu/sky/contrails.ts:37 | 453 | src/webgpu/sky/contrails.ts:57 | High for spelling |
| ./webgpu | OceanUniforms | type | src/webgpu/water/ocean.ts:58 | 450 | src/webgpu/water/ocean.ts:126 | High for spelling |
| ./experimental | SenseMemory | type | src/ai/navigation/senses.ts:42 | 448 | src/ai/navigation/senses.ts:75 | High for spelling |
| ./experimental | HearingRange | type | src/audio/listening/window.ts:11 | 446 | src/audio/listening/window.ts:23 | High for spelling |
| ./characters | HumanoidHandKey | type | src/assets/humanoid/moves.ts:49 | 446 | src/assets/humanoid/moves.ts:257 | High for spelling |
| . | SmokeColumnOptions | type | src/vfx/smoke.ts:12 | 442 | src/vfx/smoke.ts:66 | High for spelling |
| ./experimental | PackedSplats | type | src/experimental/splats/pack.ts:8 | 440 | src/experimental/splats/pack.ts:38 + 2 | High for spelling |
| ./characters | HairShape | type | src/assets/humanoid/head.ts:102 | 439 | src/assets/humanoid/head.ts:118 + 1 | High for spelling |
| ./experimental | pinBlobs | value | src/experimental/worldTiles.ts:856 | 438 | src/experimental/worldArchive.ts | High for spelling |
| ./experimental | BehaviorAct | type | src/ai/navigation/tree.ts:12 | 435 | src/ai/navigation/tree.ts:182 | High for spelling |
| ./webgpu | EclipseInfo | type | src/webgpu/game/gameSky.ts:71 | 434 | src/webgpu/game/gameSky.ts:347 | High for spelling |
| ./experimental | setupForFile | value | src/experimental/imports/projectModels.ts:23 | 433 | src/experimental/imports/projectModels.ts:40 | High for spelling |
| . | SessionSpot | type | src/core/sessionReport.ts:64 | 432 | src/core/sessionReport.ts:113 | High for spelling |
| . | DistantMaterialOptions | type | src/webgpu/core/distantShading.ts:33 | 431 | src/webgpu/core/distantShading.ts:52 | High for spelling |
| ./experimental | validateAssetEntry | value | src/experimental/worldAssets.ts:48 | 431 | src/experimental/worldAssets.ts:63 + 1 | High for spelling |
| ./webgpu | DistantMaterialOptions | type | src/webgpu/core/distantShading.ts:33 | 431 | src/webgpu/core/distantShading.ts:52 | High for spelling |
| ./experimental | RetargetOptions | type | src/animation/retarget.ts:22 | 430 | src/animation/retarget.ts:37 + 1 | High for spelling |
| ./experimental | TowSpec | type | src/experimental/ropes/tow.ts:10 | 430 | src/experimental/ropes/tow.ts:42 | High for spelling |
| ./webgpu | TurnLodOptions | type | src/webgpu/core/motionDetail.ts:377 | 430 | src/webgpu/core/motionDetail.ts:396 | High for spelling |
| . | ShaderWarmupManifest | type | src/webgpu/core/shaderCache.ts:25 | 429 | src/webgpu/core/shaderCache.ts:104 | High for spelling |
| . | FindEclipseOptions | type | src/world/eclipses.ts:158 | 429 | src/world/eclipses.ts:218 + 1 | High for spelling |
| ./webgpu | ShaderWarmupManifest | type | src/webgpu/core/shaderCache.ts:25 | 429 | src/webgpu/core/shaderCache.ts:104 | High for spelling |
| ./experimental | ExportReport | type | src/experimental/worldArchive.ts:103 | 427 | src/experimental/worldArchive.ts:128 | High for spelling |
| ./urban | SurfaceRoadHit | type | src/world/looseGround.ts:302 | 427 | src/world/looseGround.ts:455 + 1 | High for spelling |
| . | MeteorSkyState | type | src/world/meteors.ts:82 | 426 | src/world/meteors.ts:161 | High for spelling |
| ./experimental | ReplicatorMetrics | type | src/experimental/replication.ts:64 | 426 | src/experimental/replication.ts:590 | High for spelling |
| ./vehicles | CarSky | type | src/assets/carFinish.ts:25 | 425 | src/assets/carFinish.ts:49 | High for spelling |
| ./experimental | OpenOptions | type | src/experimental/splats/scan.ts:21 | 424 | src/experimental/splats/scan.ts:43 | High for spelling |
| . | FxParticleBatchOptions | type | src/vfx/fxParticles.ts:86 | 422 | src/vfx/fxParticles.ts:143 | High for spelling |
| . | OrientedBoxCollider | type | src/physics/collision.ts:45 | 421 | src/physics/collision.ts:60 | High for spelling |
| ./characters | PointGunExtraConfig | type | src/physics/dmsExtendedBehaviors.ts:617 | 420 | src/physics/dmsExtendedBehaviors.ts:628 + 1 | High for spelling |
| ./urban | WildlifePoseNodes | type | src/ai/wildlifeAndDogs.ts:780 | 419 | src/ai/wildlifeAndDogs.ts:819 | High for spelling |
| ./characters | DmsRealismReference | type | src/physics/dmsRealism.ts:52 | 417 | src/physics/dmsRealism.ts:67 | High for spelling |
| ./urban | KerbOptions | type | src/world/kerbs.ts:26 | 416 | src/world/kerbs.ts:93 | High for spelling |
| ./characters | BvhRetargetOptions | type | src/physics/bvhRetarget.ts:189 | 416 | src/physics/bvhRetarget.ts:239 | High for spelling |
| ./characters | HumanoidStanceLimb | type | src/assets/humanoid/stance.ts:22 | 416 | src/assets/humanoid/stance.ts:108 + 2 | High for spelling |
| ./stylized | StylizedRimController | type | src/webgpu/stylized/stylizedShaders.ts:32 | 415 | src/webgpu/stylized/stylizedShaders.ts:47 | High for spelling |
| ./experimental | GroundData | type | src/experimental/splats/ground.ts:116 | 414 | src/experimental/splats/ground.ts:134 + 1 | High for spelling |
| . | AimState | type | src/input/aim.ts:22 | 413 | src/input/actions.ts | High for spelling |
| ./experimental | EntityComponent | type | src/experimental/components/types.ts:70 | 412 | src/experimental/components/types.ts:79 + 5 | High for spelling |
| ./experimental | WornClothOptions | type | src/experimental/cloth/worn.ts:129 | 412 | src/experimental/cloth/worn.ts:308 | High for spelling |
| ./experimental | applyWetRockAlbedo | value | src/webgpu/water/breakerFoam.ts:218 | 411 | src/experimental/openWaterPro.ts | High for spelling |
| ./experimental | ClothLook | type | src/experimental/cloth/view.ts:19 | 410 | src/experimental/cloth/view.ts:82 | High for spelling |
| ./experimental | LocomotionOptions | type | src/experimental/locomotion.ts:18 | 409 | src/experimental/locomotion.ts:57 | High for spelling |
| . | SolarEclipseState | type | src/world/eclipses.ts:26 | 408 | src/world/eclipses.ts:56 + 1 | High for spelling |
| ./experimental | AnimatorView | type | src/animation/animator.ts:44 | 405 | src/animation/animator.ts:586 | High for spelling |
| ./urban | SurfaceRoadSpec | type | src/world/looseGround.ts:289 | 405 | src/world/looseGround.ts:344 | High for spelling |
| ./characters | BalanceEpisodeResult | type | src/physics/dmsBalancePolicy.ts:444 | 404 | src/physics/dmsBalancePolicy.ts:507 | High for spelling |
| ./experimental | FourWheelForces | type | src/experimental/roadConditions.ts:162 | 403 | src/experimental/roadConditions.ts:192 | High for spelling |
| ./experimental | ImportedModel | type | src/experimental/imports/projectModels.ts:9 | 403 | src/experimental/imports/projectModels.ts:37 | High for spelling |
| ./experimental | WorldLodSource | type | src/experimental/worldLod.ts:24 | 402 | src/experimental/worldLod.ts:56 | High for spelling |
| ./webgpu | NightSkySolarEclipse | type | src/webgpu/sky/nightSky.ts:65 | 402 | src/webgpu/sky/nightSky.ts:108 + 1 | High for spelling |
| ./stylized | BroadcastNodeOptions | type | src/webgpu/stylized/broadcastPost.ts:47 | 401 | src/webgpu/stylized/broadcastPost.ts:94 | High for spelling |
| ./webgpu | ContrailRenderer | type | src/webgpu/sky/contrails.ts:52 | 400 | src/webgpu/sky/contrails.ts:103 + 1 | High for spelling |
| ./characters | LimbTarget | type | src/assets/humanoid/pose.ts:16 | 400 | src/assets/humanoid/pose.ts:31 + 1 | High for spelling |
| ./webgpu | WaterMeshLike | type | src/webgpu/water/waterMesh.ts:246 | 397 | src/webgpu/water/waterMesh.ts:259 | High for spelling |
| . | VariableRateShadingOptions | type | src/webgpu/core/distantShading.ts:177 | 396 | src/webgpu/core/distantShading.ts:216 | High for spelling |
| ./webgpu | VariableRateShadingOptions | type | src/webgpu/core/distantShading.ts:177 | 396 | src/webgpu/core/distantShading.ts:216 | High for spelling |
| ./webgpu | OceanMeshOptions | type | src/webgpu/water/ocean.ts:72 | 396 | src/webgpu/water/ocean.ts:126 | High for spelling |
| ./experimental | ReactingGroundStats | type | src/webgpu/terrain/reactingGround.ts:135 | 394 | src/webgpu/terrain/reactingGround.ts:157 | High for spelling |
| . | MixerOptions | type | src/audio/mixer.ts:23 | 392 | src/audio/mixer.ts:85 | High for spelling |
| ./experimental | CoverOptions | type | src/ai/navigation/cover.ts:6 | 392 | src/ai/navigation/cover.ts:34 | High for spelling |
| ./experimental | applySubmergedCaustics | value | src/webgpu/water/waterOptics.ts:231 | 391 | src/experimental/openWaterPro.ts | High for spelling |
| ./urban | WorldLightOptions | type | src/world/worldLight.ts:823 | 391 | src/world/worldLight.ts:852 | High for spelling |
| ./offline | SHARE_ICON | value | src/offline/installOffer.ts:44 | 391 | src/offline/installOffer.ts:51 | High for spelling |
| . | StripOptions | type | src/audio/mixer.ts:11 | 389 | src/audio/mixer.ts:25 | High for spelling |
| ./experimental | validateLandscape | value | src/experimental/landscape.ts:13 | 387 | src/experimental/scene.ts + 2 | High for spelling |
| ./urban | DEFAULT_DIRECTOR_TIMERS | value | src/ai/pedestrianAI.ts:847 | 387 | src/ai/pedestrianAI.ts:860 | High for spelling |
| ./urban | RadarRenderState | type | src/ui/radar.ts:52 | 387 | src/ui/radar.ts:202 | High for spelling |
| ./characters | BakedBvhCycle | type | src/physics/dmsBvhDriver.ts:56 | 387 | src/physics/dmsBvhDriver.ts:108 | High for spelling |
| ./webgpu | BiomeSpeciesGeometry | type | src/webgpu/foliage/hyperBiomes.ts:664 | 386 | src/webgpu/foliage/hyperBiomes.ts:675 | High for spelling |
| ./webgpu | PbrArrayMaps | type | src/webgpu/terrain/pbrTextures.ts:23 | 384 | src/webgpu/terrain/pbrTextures.ts:36 + 1 | High for spelling |
| ./urban | RadarTheme | type | src/ui/radar.ts:23 | 384 | src/ui/radar.ts:39 | High for spelling |
| ./experimental | BaySessionMetrics | type | src/experimental/baySession.ts:69 | 383 | src/experimental/baySession.ts:80 | High for spelling |
| ./webgpu | FoamPatchInput | type | src/webgpu/water/foamField.ts:25 | 382 | src/webgpu/water/foamField.ts:136 | High for spelling |
| ./experimental | PartSettings | type | src/experimental/imports/modelSetup.ts:58 | 381 | src/experimental/imports/modelSetup.ts:90 + 1 | High for spelling |
| ./experimental | ArchiveHeader | type | src/experimental/worldArchive.ts:62 | 378 | src/experimental/worldArchive.ts:132 | High for spelling |
| ./experimental | CarriedSetting | type | src/experimental/imports/reimport.ts:23 | 378 | src/experimental/imports/reimport.ts:46 | High for spelling |
| . | BodyPosition | type | src/world/solarSystem.ts:95 | 377 | src/world/solarSystem.ts:109 + 1 | High for spelling |
| ./experimental | NavMeshTile | type | src/ai/navigation/build.ts:31 | 377 | src/ai/navigation/build.ts:224 + 1 | High for spelling |
| ./experimental | ArchiveSummary | type | src/experimental/worldArchive.ts:435 | 377 | src/experimental/worldArchive.ts:466 | High for spelling |
| ./experimental | ShelfMaterialOptions | type | src/experimental/materialsShelf/shelfMaterial.ts:41 | 377 | src/experimental/materialsShelf/shelfMaterial.ts:125 | High for spelling |
| . | FrameGapEvidence | type | src/core/frameStats.ts:116 | 374 | src/core/frameStats.ts:134 | High for spelling |
| ./webgpu | PbrMaterialMaps | type | src/webgpu/terrain/pbrTextures.ts:14 | 372 | src/webgpu/terrain/pbrTextures.ts:31 + 1 | High for spelling |
| . | RendererLostCard | type | src/core/rendererRecovery.ts:224 | 370 | src/core/rendererRecovery.ts:237 | High for spelling |
| ./urban | DogAgent | type | src/ai/wildlifeAndDogs.ts:123 | 370 | src/ai/wildlifeAndDogs.ts:162 | High for spelling |
| ./experimental | CLOTH_KINDS | value | src/experimental/cloth/sim.ts:57 | 369 | src/experimental/cloth/sim.ts:247 | High for spelling |
| ./experimental | RewindOptions | type | src/experimental/rewind/rewind.ts:17 | 369 | src/experimental/rewind/rewind.ts:52 | High for spelling |
| . | EffectsTierSettings | type | src/vfx/effects.ts:60 | 367 | src/vfx/effects.ts:73 | High for spelling |
| . | SeeThroughUniforms | type | src/render/seeThrough.ts:90 | 367 | src/render/seeThrough.ts:97 | High for spelling |
| ./experimental | projectAssetKinds | value | src/experimental/projectKinds.ts:154 | 366 | src/experimental/projectKinds.ts:35 | High for spelling |
| ./urban | breachUniformSlots | value | src/world/breachScars.ts:72 | 366 | src/world/breachScars.ts:113 | High for spelling |
| ./urban | SightConeConfig | type | src/ai/pedestrianAI.ts:110 | 364 | src/ai/pedestrianAI.ts:119 | High for spelling |
| ./experimental | PieceHit | type | src/experimental/fracture/brokenPieces.ts:55 | 361 | src/experimental/fracture/brokenPieces.ts:284 | High for spelling |
| ./characters | GetUpEpisodeSpec | type | src/physics/dmsGetUpPolicy.ts:459 | 360 | src/physics/dmsGetUpPolicy.ts:573 | High for spelling |
| ./urban | ShockEvent | type | src/ai/pedestrianAI.ts:86 | 359 | src/ai/pedestrianAI.ts:171 | High for spelling |
| ./characters | BalancePolicyScratch | type | src/physics/dmsBalancePolicy.ts:70 | 359 | src/physics/dmsBalancePolicy.ts:82 + 1 | High for spelling |
| ./experimental | BurleySssPostHandle | type | src/experimental/subsurface/burleyPost.ts:26 | 358 | src/experimental/subsurface/burleyPost.ts:49 | High for spelling |
| ./experimental | ClothBody | type | src/experimental/cloth/sim.ts:35 | 357 | src/experimental/cloth/sim.ts:155 | High for spelling |
| ./vehicles | StuntResult | type | src/physics/stunts.ts:21 | 356 | src/physics/stunts.ts:55 | High for spelling |
| . | BenchmarkScenario | type | src/ui/benchmark.ts:17 | 355 | src/ui/benchmark.ts:89 | High for spelling |
| . | BlockImpostorBakeOptions | type | src/webgpu/core/meshLod.ts:461 | 355 | src/webgpu/core/meshLod.ts:488 | High for spelling |
| ./experimental | WebRTCRoomOptions | type | src/experimental/net/rooms.ts:89 | 355 | src/experimental/net/rooms.ts:117 | High for spelling |
| ./webgpu | BlockImpostorBakeOptions | type | src/webgpu/core/meshLod.ts:461 | 355 | src/webgpu/core/meshLod.ts:488 | High for spelling |
| . | BenchRun | type | src/core/benchRunner.ts:42 | 354 | src/core/benchRunner.ts:60 + 1 | High for spelling |
| ./webgpu | BiomeStats | type | src/webgpu/foliage/hyperBiomes.ts:93 | 354 | src/webgpu/foliage/hyperBiomes.ts:112 | High for spelling |
| ./experimental | ReferenceState | type | src/experimental/projectManifest.ts:158 | 353 | src/experimental/projectManifest.ts:175 | High for spelling |
| . | BenchRunnerOptions | type | src/core/benchRunner.ts:75 | 352 | src/core/benchRunner.ts:103 | High for spelling |
| ./experimental | WornCapsuleCollider | type | src/experimental/cloth/worn.ts:17 | 352 | src/experimental/cloth/worn.ts:264 | High for spelling |
| ./characters | DmsScenarioRun | type | src/physics/dmsBatch.ts:35 | 352 | src/physics/dmsBatch.ts:52 | High for spelling |
| . | BudgetSample | type | src/core/gpuGovernor.ts:17 | 351 | src/core/gpuGovernor.ts:322 | High for spelling |
| ./experimental | StateTapeOptions | type | src/experimental/rewind/stateTape.ts:8 | 350 | src/experimental/rewind/stateTape.ts:38 + 1 | High for spelling |
| . | InstanceLodLevel | type | src/webgpu/core/meshLod.ts:29 | 349 | src/webgpu/core/meshLod.ts:53 | High for spelling |
| ./experimental | ModelExtras | type | src/experimental/imports/buildModel.ts:38 | 349 | src/experimental/imports/buildModel.ts:48 + 1 | High for spelling |
| ./experimental | ClothSave | type | src/experimental/cloth/sim.ts:164 | 349 | src/experimental/cloth/sim.ts:914 | High for spelling |
| ./webgpu | InstanceLodLevel | type | src/webgpu/core/meshLod.ts:29 | 349 | src/webgpu/core/meshLod.ts:53 | High for spelling |
| ./urban | MAP_ROAD_WET | value | src/world/cityShading.ts:53 | 349 | src/world/cityMap.ts | High for spelling |
| ./characters | HumanoidRagdollSegment | type | src/assets/humanoid/rig.ts:240 | 349 | src/assets/humanoid/rig.ts:251 | High for spelling |
| . | SettingsStoreOptions | type | src/ui/settingsSheet.ts:15 | 348 | src/ui/settingsSheet.ts:30 | High for spelling |
| ./characters | DEFAULT_DMS_CONFIG | value | src/physics/dmsSupervisor.ts:227 | 347 | src/physics/dmsSupervisor.ts:1717 | High for spelling |
| ./webgpu | HyperForest | type | src/webgpu/foliage/hyperTrees.ts:1237 | 346 | src/webgpu/foliage/hyperTrees.ts:1440 | High for spelling |
| ./urban | GRID_ROAD_WET | value | src/world/cityShading.ts:72 | 346 | src/world/city.ts | High for spelling |
| ./urban | NetworkEdgeInput | type | src/ai/roadGraph.ts:58 | 345 | src/ai/roadGraph.ts:312 + 1 | High for spelling |
| ./experimental | SensesState | type | src/ai/navigation/senses.ts:123 | 344 | src/ai/navigation/senses.ts:292 | High for spelling |
| ./webgpu | SubRectViewport | type | src/webgpu/core/motionDetail.ts:158 | 344 | src/webgpu/core/motionDetail.ts:226 | High for spelling |
| . | ParticleBurstOptions | type | src/vfx/particles.ts:55 | 343 | src/vfx/particles.ts:340 | High for spelling |
| . | ShadowBox | type | src/world/sunShadow.ts:33 | 343 | src/world/sunShadow.ts:46 | High for spelling |
| ./experimental | ReplicationPlayer | type | src/experimental/net/server.ts:14 | 343 | src/experimental/net/server.ts:42 | High for spelling |
| ./webgpu | LookAheadWorkItem | type | src/webgpu/core/motionDetail.ts:37 | 342 | src/webgpu/core/motionDetail.ts:51 | High for spelling |
| ./webgpu | FoamFieldOptions | type | src/webgpu/water/foamField.ts:13 | 342 | src/webgpu/water/foamField.ts:90 | High for spelling |
| . | HitchAggregate | type | src/core/frameStats.ts:285 | 341 | src/core/frameStats.ts:297 | High for spelling |
| ./urban | standingPosition | value | src/world/worldLift.ts:468 | 340 | src/world/worldLight.ts | High for spelling |
| ./experimental | BehaviorNodeView | type | src/ai/navigation/tree.ts:21 | 339 | src/ai/navigation/tree.ts:41 | High for spelling |
| ./webgpu | StandaloneHyperTreeMaterialHandle | type | src/webgpu/foliage/hyperTrees.ts:1300 | 338 | src/webgpu/foliage/hyperTrees.ts:1320 | High for spelling |
| ./characters | GrabMessage | type | src/physics/dmsSupervisor.ts:149 | 338 | src/physics/dmsSupervisor.ts:279 | High for spelling |
| ./characters | TinyMlpSpec | type | src/physics/dmsLearnedPolicy.ts:50 | 338 | src/physics/dmsLearnedPolicy.ts:74 + 3 | High for spelling |
| . | MeteorSpawnerOptions | type | src/world/meteors.ts:132 | 336 | src/world/meteors.ts:154 | High for spelling |
| ./characters | DmsPresetDef | type | src/physics/dmsPresets.ts:88 | 335 | src/physics/dmsPresets.ts:98 | High for spelling |
| ./urban | InteriorRoomResult | type | src/world/interiorRoom.ts:66 | 334 | src/world/interiorRoom.ts:100 | High for spelling |
| ./urban | RADAR_THEME | value | src/ui/radar.ts:39 | 334 | src/ui/radar.ts:130 | High for spelling |
| . | EventDirectorOptions | type | src/world/eventDirector.ts:52 | 333 | src/world/eventDirector.ts:104 | High for spelling |
| ./experimental | SplatLamp | type | src/experimental/splats/splats.ts:36 | 332 | src/experimental/splats/splats.ts:132 | High for spelling |
| ./urban | BreachSlotsOut | type | src/world/breachScars.ts:61 | 332 | src/world/breachScars.ts:72 | High for spelling |
| ./experimental | AnimBone | type | src/animation/pose.ts:121 | 331 | src/animation/pose.ts:139 | High for spelling |
| ./experimental | StrandSpot | type | src/experimental/fur/light.ts:9 | 331 | src/experimental/fur/light.ts:36 + 1 | High for spelling |
| . | FollowBand | type | src/audio/equalizer.ts:24 | 330 | src/audio/equalizer.ts:21 | High for spelling |
| ./webgpu | EclipseOverride | type | src/webgpu/game/gameSky.ts:61 | 330 | src/webgpu/game/gameSky.ts:345 | High for spelling |
| ./urban | StreetWearInputs | type | src/world/streetWear.ts:82 | 329 | src/world/streetWear.ts:98 | High for spelling |
| ./characters | HumanoidFootKey | type | src/assets/humanoid/moves.ts:60 | 329 | src/assets/humanoid/moves.ts:264 | High for spelling |
| ./characters | HumanoidClipOptions | type | src/assets/humanoid/clips.ts:28 | 329 | src/assets/humanoid/clips.ts:84 | High for spelling |
| . | FoliageOptions | type | src/world/foliage.ts:29 | 328 | src/world/foliage.ts:92 | High for spelling |
| . | WaterDisturbersOptions | type | src/webgpu/water/disturbers.ts:53 | 327 | src/webgpu/water/disturbers.ts:121 | High for spelling |
| ./webgpu | WaterDisturbersOptions | type | src/webgpu/water/disturbers.ts:53 | 327 | src/webgpu/water/disturbers.ts:121 | High for spelling |
| ./urban | PedLootTable | type | src/ai/sidewalks.ts:49 | 327 | src/ai/sidewalks.ts:62 | High for spelling |
| ./characters | DmsTunableSpec | type | src/physics/dmsTune.ts:10 | 326 | src/physics/dmsTune.ts:168 + 1 | High for spelling |
| ./experimental | GroundOptions | type | src/experimental/splats/ground.ts:105 | 325 | src/experimental/splats/ground.ts:134 + 1 | High for spelling |
| ./experimental | SolidOptions | type | src/experimental/splats/solid.ts:7 | 325 | src/experimental/splats/solid.ts:31 | High for spelling |
| . | EventTrack | type | src/world/eventDirector.ts:42 | 324 | src/world/eventDirector.ts:54 | High for spelling |
| ./experimental | RopeLook | type | src/experimental/ropes/view.ts:19 | 323 | src/experimental/ropes/view.ts:153 | High for spelling |
| ./stylized | ReflectionPlane | type | src/webgpu/stylized/stylizedShaders.ts:285 | 323 | src/webgpu/stylized/stylizedShaders.ts:299 | High for spelling |
| ./offline | ScreenSize | type | src/offline/homeScreen.ts:33 | 320 | src/offline/homeScreen.ts:45 | High for spelling |
| ./urban | DecisionRule | type | src/ai/pedestrianAI.ts:450 | 317 | src/ai/pedestrianAI.ts:460 | High for spelling |
| ./characters | HybridTrackingTelemetry | type | src/physics/dmsHybridTracking.ts:262 | 316 | src/physics/dmsHybridTracking.ts:512 | High for spelling |
| ./webgpu | WorldQueryOptions | type | src/webgpu/core/world.ts:179 | 315 | src/webgpu/core/world.ts:193 | High for spelling |
| . | EndRunSummary | type | src/ui/hudScreens.ts:319 | 312 | src/ui/hudScreens.ts:345 | High for spelling |
| ./experimental | BuiltModel | type | src/experimental/imports/buildModel.ts:46 | 312 | src/experimental/imports/buildModel.ts:223 + 1 | High for spelling |
| ./experimental | NavAgentsState | type | src/ai/navigation/agents.ts:169 | 311 | src/ai/navigation/agents.ts:479 | High for spelling |
| ./webgpu | RainbowChanceOptions | type | src/webgpu/sky/rainbow.ts:28 | 311 | src/webgpu/sky/rainbow.ts:57 | High for spelling |
| ./vehicles | RoadGround | type | src/physics/roadVehicle.ts:89 | 311 | src/physics/roadVehicle.ts:109 | High for spelling |
| ./characters | DmsRealismMetricId | type | src/physics/dmsRealism.ts:30 | 311 | src/physics/dmsRealism.ts:67 | High for spelling |
| ./webgpu | LookAheadCameraState | type | src/webgpu/core/motionDetail.ts:25 | 310 | src/webgpu/core/motionDetail.ts:69 | High for spelling |
| . | LateLayerExtra | type | src/vfx/effects.ts:95 | 309 | src/vfx/effects.ts:118 + 2 | High for spelling |
| ./experimental | PartRecord | type | src/experimental/imports/modelSetup.ts:21 | 308 | src/experimental/imports/modelSetup.ts:87 + 1 | High for spelling |
| ./characters | WalkEpisodeResult | type | src/physics/dmsWalkPolicy.ts:380 | 308 | src/physics/dmsWalkPolicy.ts:733 | High for spelling |
| ./characters | HandGuard | type | src/assets/humanoid/keepHandsOut.ts:42 | 308 | src/assets/humanoid/keepHandsOut.ts:157 | High for spelling |
| ./webgpu | StrikeOptions | type | src/webgpu/sky/lightning.ts:43 | 307 | src/webgpu/sky/lightning.ts:191 | High for spelling |
| . | DirectionalState | type | src/input/pointSteering.ts:30 | 305 | src/input/pointSteering.ts:84 | High for spelling |
| ./characters | DEFAULT_ENVIRONMENT_REACTION_CONFIG | value | src/physics/environmentReaction.ts:56 | 305 | src/physics/environmentReaction.ts:97 | High for spelling |
| ./experimental | BehaviorTreeView | type | src/ai/navigation/tree.ts:33 | 302 | src/ai/navigation/tree.ts:328 | High for spelling |
| ./experimental | playableBox | value | src/ui/hudLayout.ts:75 | 301 | src/ui/hudLayout.ts:167 | High for spelling |
| ./experimental | PhysicsFilter | type | src/physics/world/types.ts:152 | 300 | src/physics/world/types.ts:382 + 2 | High for spelling |
| ./webgpu | PerfRecordingSummary | type | src/webgpu/core/perfRecording.ts:41 | 300 | src/webgpu/core/perfRecording.ts:69 | High for spelling |
| ./experimental | GlbMaterialMetadata | type | src/experimental/assetMetadata.ts:15 | 297 | src/experimental/assetMetadata.ts:61 | High for spelling |
| ./urban | DestructionStats | type | src/vfx/destruction.ts:76 | 297 | src/vfx/destruction.ts:304 | High for spelling |
| . | SweepSettings | type | src/audio/effects.ts:580 | 295 | src/audio/effects.ts:591 | High for spelling |
| ./experimental | TileEntry | type | src/experimental/worldTiles.ts:60 | 295 | src/experimental/worldTiles.ts:78 | High for spelling |
| ./vehicles | RoadSoundOptions | type | src/audio/roadSound.ts:79 | 294 | src/audio/roadSound.ts:132 | High for spelling |
| ./characters | BvhDriverClipSpec | type | src/physics/dmsBvhDriver.ts:45 | 294 | src/physics/dmsBvhDriver.ts:108 | High for spelling |
| . | EngineProfilerOptions | type | src/ui/profiler.ts:13 | 293 | src/ui/profiler.ts:34 | High for spelling |
| ./webgpu | BakedLightFile | type | src/webgpu/lighting/lightBaker.ts:100 | 293 | src/webgpu/lighting/lightBaker.ts:434 + 1 | High for spelling |
| . | DEFAULT_NAV_KEYS | value | src/input/actions.ts:224 | 292 | src/input/actions.ts:317 | High for spelling |
| ./experimental | GlbDependencyMetadata | type | src/experimental/assetMetadata.ts:38 | 292 | src/experimental/assetMetadata.ts:63 | High for spelling |
| . | ShaderCacheHold | type | src/webgpu/game/worldSwap.ts:40 | 291 | src/webgpu/game/worldSwap.ts:57 | High for spelling |
| . | PuddlePatchyOptions | type | src/world/puddles.ts:97 | 291 | src/world/puddles.ts:338 | High for spelling |
| ./experimental | SceneAckMessage | type | src/experimental/replication.ts:37 | 291 | src/experimental/replication.ts:162 | High for spelling |
| ./webgpu | ShaderCacheHold | type | src/webgpu/game/worldSwap.ts:40 | 291 | src/webgpu/game/worldSwap.ts:57 | High for spelling |
| . | LeadTone | type | src/audio/musicTypes.ts:28 | 290 | src/audio/musicTypes.ts:122 + 2 | High for spelling |
| ./characters | HelperBudgetOptions | type | src/assets/humanoid/helpers.ts:438 | 290 | src/assets/humanoid/helpers.ts:452 | High for spelling |
| ./characters | ShotRelaxMessage | type | src/physics/dmsSupervisor.ts:244 | 289 | src/physics/dmsSupervisor.ts:314 | High for spelling |
| . | HapticsOptions | type | src/input/haptics.ts:23 | 287 | src/input/haptics.ts:43 | High for spelling |
| ./characters | LearnedStyleParams | type | src/physics/dmsLearnedPolicy.ts:401 | 287 | src/physics/dmsLearnedPolicy.ts:410 | High for spelling |
| ./characters | DmsRegression | type | src/physics/dmsBatch.ts:482 | 284 | src/physics/dmsBatch.ts:515 | High for spelling |
| ./vehicles | CarPartDebrisOptions | type | src/vfx/carDebris.ts:44 | 283 | src/vfx/carDebris.ts:87 | High for spelling |
| ./webgpu | FoliageTileTextures | type | src/webgpu/foliage/foliageTiles.ts:445 | 281 | src/webgpu/foliage/foliageTiles.ts:456 + 1 | High for spelling |
| . | PointSpriteOptions | type | src/vfx/particles.ts:437 | 280 | src/vfx/particles.ts:462 | High for spelling |
| ./urban | BuildingBox | type | src/world/facadeRooms.ts:32 | 279 | src/world/facadeRooms.ts:90 + 2 | High for spelling |
| . | TransientOptions | type | src/audio/dynamics.ts:270 | 278 | src/audio/dynamics.ts:281 | High for spelling |
| ./urban | NetworkNodeInput | type | src/ai/roadGraph.ts:47 | 278 | src/ai/roadGraph.ts:312 + 1 | High for spelling |
| ./characters | HumanoidHelperRig | type | src/assets/humanoid/helpers.ts:28 | 278 | src/assets/humanoid/helpers.ts:74 + 1 | High for spelling |
| . | DebrisBurstOptions | type | src/physics/debris.ts:20 | 274 | src/physics/debris.ts:116 | High for spelling |
| ./webgpu | HyperTreeLodWeights | type | src/webgpu/foliage/hyperTrees.ts:51 | 274 | src/webgpu/foliage/hyperTrees.ts:76 | High for spelling |
| ./webgpu | HyperSpeciesGeometry | type | src/webgpu/foliage/hyperTrees.ts:397 | 274 | src/webgpu/foliage/hyperTrees.ts:494 | High for spelling |
| ./characters | TinyMlpLayerSpec | type | src/physics/dmsLearnedPolicy.ts:40 | 273 | src/physics/dmsLearnedPolicy.ts:57 | High for spelling |
| . | RingSpot | type | src/world/natureBackdrop.ts:62 | 271 | src/world/natureBackdrop.ts:97 | High for spelling |
| ./experimental | WornStrandHandle | type | src/experimental/cloth/worn.ts:119 | 271 | src/experimental/cloth/worn.ts:512 | High for spelling |
| ./experimental | BehaviorTreeState | type | src/ai/navigation/tree.ts:44 | 270 | src/ai/navigation/tree.ts:348 | High for spelling |
| . | FxLighting | type | src/vfx/fxParticles.ts:98 | 268 | src/vfx/fxParticles.ts:180 | High for spelling |
| ./experimental | BayPoseMessage | type | src/experimental/baySession.ts:34 | 268 | src/experimental/baySession.ts:53 | High for spelling |
| ./characters | DEFAULT_ANTICIPATION_CONFIG | value | src/physics/dmsAnticipation.ts:79 | 268 | src/physics/dmsAnticipation.ts:136 + 1 | High for spelling |
| ./experimental | KelvinBoatInput | type | src/webgpu/water/kelvinWake.ts:18 | 266 | src/webgpu/water/kelvinWake.ts:31 + 1 | High for spelling |
| . | ClusteredLightingFeatureOptions | type | src/webgpu/lighting/clusteredLights.ts:123 | 264 | src/webgpu/lighting/clusteredLights.ts:796 | High for spelling |
| ./experimental | LocalWeatherSample | type | src/experimental/weatherZones.ts:33 | 264 | src/experimental/weatherZones.ts:132 | High for spelling |
| ./experimental | ROPE_KINDS | value | src/experimental/ropes/sim.ts:41 | 264 | src/experimental/ropes/sim.ts:142 | High for spelling |
| ./webgpu | SlotTypes | type | src/webgpu/core/shaderfx.ts:52 | 264 | src/webgpu/core/shaderfx.ts:61 | High for spelling |
| ./webgpu | ClusteredLightingFeatureOptions | type | src/webgpu/lighting/clusteredLights.ts:123 | 264 | src/webgpu/lighting/clusteredLights.ts:796 | High for spelling |
| ./urban | BreachSite | type | src/vfx/rubble.ts:137 | 264 | src/vfx/rubble.ts:193 | High for spelling |
| ./vehicles | RampRect | type | src/physics/ramps.ts:79 | 264 | src/physics/ramps.ts:92 | High for spelling |
| ./experimental | ReplicaOptions | type | src/experimental/replication.ts:101 | 262 | src/experimental/replication.ts:644 | High for spelling |
| ./experimental | PROJECT_FOLDERS | value | src/experimental/projectManifest.ts:38 | 262 | src/experimental/projectArchive.ts | High for spelling |
| ./characters | DmsPresetResult | type | src/physics/dmsPresets.ts:165 | 262 | src/physics/dmsPresets.ts:185 | High for spelling |
| ./webgpu | BiomeTextureLibrary | type | src/webgpu/foliage/hyperBiomes.ts:37 | 261 | src/webgpu/foliage/hyperBiomes.ts:460 | High for spelling |
| ./webgpu | MotionTileRates | type | src/webgpu/core/motionDetail.ts:255 | 260 | src/webgpu/core/motionDetail.ts:271 | High for spelling |
| ./urban | MountainReliefData | type | src/world/mountainRelief.ts:29 | 260 | src/world/mountainRelief.ts:42 | High for spelling |
| ./characters | DEFAULT_WALK_SCAFFOLD | value | src/physics/dmsWalkPolicy.ts:84 | 260 | src/physics/dmsWalkPolicy.ts:435 | High for spelling |
| ./experimental | ReceiveResult | type | src/experimental/replication.ts:91 | 259 | src/experimental/replication.ts:694 | High for spelling |
| ./experimental | MaterialLook | type | src/experimental/imports/modelSetup.ts:39 | 257 | src/experimental/imports/modelSetup.ts:36 + 1 | High for spelling |
| . | SaveStoreOptions | type | src/core/storage.ts:36 | 256 | src/core/storage.ts:82 | High for spelling |
| . | StereoWidthSettings | type | src/audio/effects.ts:544 | 255 | src/audio/effects.ts:552 | High for spelling |
| . | PauseButtonSpec | type | src/ui/screens.ts:94 | 255 | src/ui/screens.ts:108 | High for spelling |
| . | PadButtonBinding | type | src/input/actions.ts:115 | 255 | src/input/actions.ts:159 | High for spelling |
| ./experimental | AnimCharacterOptions | type | src/animation/character.ts:53 | 255 | src/animation/character.ts:400 | High for spelling |
| ./characters | DmsRealismOptions | type | src/physics/dmsRealism.ts:140 | 255 | src/physics/dmsRealism.ts:154 | High for spelling |
| ./experimental | PhysicsStats | type | src/physics/world/types.ts:291 | 254 | src/physics/world/types.ts:412 + 1 | High for spelling |
| ./experimental | ListeningMixOptions | type | src/audio/listening/listeningMix.ts:81 | 254 | src/audio/listening/listeningMix.ts:145 | High for spelling |
| ./vehicles | VehicleReplayResult | type | src/kits/vehicles/vehicleReplay.ts:49 | 254 | src/kits/vehicles/vehicleReplay.ts:86 | High for spelling |
| ./experimental | RopeSave | type | src/experimental/ropes/sim.ts:83 | 253 | src/experimental/ropes/sim.ts:528 | High for spelling |
| ./webgpu | CloudTypeLook | type | src/webgpu/sky/clouds.ts:647 | 253 | src/webgpu/sky/clouds.ts:657 | High for spelling |
| ./urban | WallAhead | type | src/world/breaches.ts:521 | 253 | src/world/breaches.ts:566 | High for spelling |
| ./characters | PointArmMessage | type | src/physics/dmsExtendedBehaviors.ts:527 | 253 | src/physics/dmsExtendedBehaviors.ts:554 + 1 | High for spelling |
| ./characters | LoftOptions | type | src/assets/humanoid/shapes.ts:24 | 252 | src/assets/humanoid/shapes.ts:58 | High for spelling |
| ./webgpu | bakeSceneHash | value | src/webgpu/lighting/lightBaker.ts:426 | 251 | src/webgpu/lighting/lightBaker.ts:435 | High for spelling |
| ./characters | CharacterFaceOptions | type | src/assets/characterBatch.ts:604 | 251 | src/assets/characterBatch.ts:2167 | High for spelling |
| . | RingLayout | type | src/world/natureBackdrop.ts:75 | 250 | src/world/natureBackdrop.ts:94 | High for spelling |
| . | TremoloSettings | type | src/audio/effects.ts:370 | 250 | src/audio/effects.ts:380 | High for spelling |
| ./experimental | GlbStats | type | src/experimental/imports/assetPipeline.ts:30 | 250 | src/experimental/imports/assetPipeline.ts:82 | High for spelling |
| ./webgpu | HyperForestStats | type | src/webgpu/foliage/hyperTrees.ts:1225 | 250 | src/webgpu/foliage/hyperTrees.ts:1239 | High for spelling |
| . | SoundClip | type | src/audio/soundPack.ts:11 | 249 | src/audio/soundPack.ts:21 | High for spelling |
| . | CometPosition | type | src/world/solarSystem.ts:200 | 249 | src/world/solarSystem.ts:208 + 1 | High for spelling |
| ./urban | LiftedGroundOptions | type | src/world/worldLift.ts:579 | 249 | src/world/worldLift.ts:591 | High for spelling |
| ./urban | SidewalkSegment | type | src/ai/sidewalks.ts:178 | 249 | src/ai/sidewalks.ts:240 | High for spelling |
| ./combat | PlayerHealthHooks | type | src/combat/playerHealth.ts:68 | 249 | src/combat/playerHealth.ts:89 | High for spelling |
| . | TerrainPalette | type | src/world/terrain.ts:37 | 248 | src/world/terrain.ts:25 | High for spelling |
| ./experimental | CoverPlace | type | src/ai/navigation/cover.ts:17 | 248 | src/ai/navigation/cover.ts:28 | High for spelling |
| ./experimental | DebrisShard | type | src/experimental/debris.ts:3 | 247 | src/experimental/debris.ts:196 | High for spelling |
| . | EdgeProjection | type | src/core/overheadCamera.ts:54 | 245 | src/core/overheadCamera.ts:173 | High for spelling |
| ./webgpu | HedgeSpot | type | src/webgpu/foliage/hyperUndergrowth.ts:42 | 245 | src/webgpu/foliage/hyperUndergrowth.ts:55 | High for spelling |
| ./characters | DEFAULT_BVH_DRIVER_CONFIG | value | src/physics/dmsBvhDriver.ts:91 | 245 | src/physics/dmsBvhDriver.ts:284 | High for spelling |
| ./experimental | NavAgentsOptions | type | src/ai/navigation/agents.ts:21 | 241 | src/ai/navigation/agents.ts:191 | High for spelling |
| ./urban | DeferredHeadlightOptions | type | src/world/worldLight.ts:785 | 240 | src/world/worldLight.ts:796 | High for spelling |
| ./experimental | ProjectWrite | type | src/experimental/projectStore.ts:50 | 238 | src/experimental/projectStore.ts:61 + 1 | High for spelling |
| ./urban | RuralField | type | src/world/looseGround.ts:134 | 237 | src/world/looseGround.ts:190 | High for spelling |
| . | ScoreBar | type | src/audio/musicEngine.ts:62 | 236 | src/audio/musicEngine.ts:144 | High for spelling |
| ./experimental | textureRefsEqual | value | src/experimental/materials.ts:128 | 236 | src/experimental/materials.ts:141 | High for spelling |
| ./webgpu | SilhouetteRim | type | src/webgpu/materials/surfaceFx.ts:39 | 236 | src/webgpu/materials/surfaceFx.ts:53 | High for spelling |
| ./experimental | SoundRingOptions | type | src/audio/listening/soundRing.ts:8 | 235 | src/audio/listening/soundRing.ts:26 | High for spelling |
| ./experimental | ProjectFiles | type | src/experimental/projectFiles.ts:26 | 234 | src/experimental/projectFiles.ts:42 | High for spelling |
| ./webgpu | FoliageAtlasSet | type | src/webgpu/foliage/hyperTextures.ts:28 | 234 | src/webgpu/foliage/hyperTextures.ts:42 + 1 | High for spelling |
| ./urban | LampStreakUniforms | type | src/world/lampStreaks.ts:225 | 234 | src/world/lampStreaks.ts:232 | High for spelling |
| ./stylized | BroadcastUniforms | type | src/webgpu/stylized/broadcastPost.ts:57 | 234 | src/webgpu/stylized/broadcastPost.ts:94 | High for spelling |
| ./experimental | NavAgentSpec | type | src/ai/navigation/agents.ts:12 | 233 | src/ai/navigation/agents.ts:84 | High for spelling |
| ./experimental | WheelRoad | type | src/experimental/wheelDynamics.ts:12 | 232 | src/experimental/wheelDynamics.ts:18 | High for spelling |
| ./webgpu | PerfFrameSample | type | src/webgpu/core/perfRecording.ts:12 | 232 | src/webgpu/core/perfRecording.ts:64 | High for spelling |
| ./urban | WorldMapRenderInput | type | src/ui/worldMap.ts:54 | 232 | src/ui/worldMap.ts:236 | High for spelling |
| ./experimental | PhysicsHitEvent | type | src/physics/world/types.ts:195 | 231 | src/physics/world/types.ts:211 + 1 | High for spelling |
| ./experimental | SpzOptions | type | src/experimental/splats/formats.ts:389 | 231 | src/experimental/splats/formats.ts:397 | High for spelling |
| ./urban | PedPerceptionTarget | type | src/ai/pedestrianAI.ts:100 | 231 | src/ai/pedestrianAI.ts:183 | High for spelling |
| ./experimental | HouseLayout | type | src/experimental/buildings/layout.ts:21 | 230 | src/experimental/buildings/layout.ts:121 + 3 | High for spelling |
| ./experimental | SoundSign | type | src/audio/listening/listeningMix.ts:70 | 230 | src/audio/listening/listeningMix.ts:141 + 1 | High for spelling |
| ./webgpu | StrikeInfo | type | src/webgpu/sky/lightning.ts:35 | 229 | src/webgpu/sky/lightning.ts:59 | High for spelling |
| ./webgpu | HyperUndergrowthStats | type | src/webgpu/foliage/hyperUndergrowth.ts:78 | 229 | src/webgpu/foliage/hyperUndergrowth.ts:92 | High for spelling |
| . | DeterminismAuditResult | type | src/webgpu/core/shaderCache.ts:38 | 228 | src/webgpu/core/shaderCache.ts:144 | High for spelling |
| ./experimental | RoadPlaceNow | type | src/experimental/roads/places.ts:32 | 228 | src/experimental/roads/places.ts:42 | High for spelling |
| ./webgpu | DeterminismAuditResult | type | src/webgpu/core/shaderCache.ts:38 | 228 | src/webgpu/core/shaderCache.ts:144 | High for spelling |
| ./experimental | AssetBudget | type | src/experimental/imports/assetPipeline.ts:12 | 227 | src/experimental/imports/assetPipeline.ts:22 | High for spelling |
| ./webgpu | StormWeather | type | src/webgpu/sky/stormWeather.ts:5 | 227 | src/webgpu/sky/stormWeather.ts:54 + 2 | High for spelling |
| ./webgpu | CloudFormationOptions | type | src/webgpu/sky/formation.ts:52 | 227 | src/webgpu/sky/formation.ts:93 + 1 | High for spelling |
| ./characters | HelperDistanceCandidate | type | src/assets/humanoid/helpers.ts:431 | 227 | src/assets/humanoid/helpers.ts:449 | High for spelling |
| ./experimental | TileWaypointResult | type | src/experimental/panel.ts:197 | 225 | src/experimental/panel.ts:406 | High for spelling |
| ./experimental | SplatLimits | type | src/experimental/splats/splats.ts:20 | 225 | src/experimental/splats/splats.ts:26 | High for spelling |
| . | TuningRegistryOptions | type | src/input/tuning.ts:46 | 224 | src/input/tuning.ts:67 | High for spelling |
| ./urban | LampFieldGrid | type | src/world/lampStreaks.ts:40 | 223 | src/world/lampStreaks.ts:163 | High for spelling |
| ./vehicles | AutopilotStepInput | type | src/ai/autopilot.ts:25 | 223 | src/ai/autopilot.ts:121 | High for spelling |
| . | GpuGovernorStats | type | src/core/gpuGovernor.ts:74 | 222 | src/core/gpuGovernor.ts:500 | High for spelling |
| . | ColdOpenStepResult | type | src/core/storyState.ts:111 | 222 | src/core/storyState.ts:135 | High for spelling |
| ./urban | Flyer | type | src/vfx/knockFx.ts:38 | 222 | src/vfx/knockFx.ts:67 | High for spelling |
| ./characters | GetUpEpisodeResult | type | src/physics/dmsGetUpPolicy.ts:468 | 222 | src/physics/dmsGetUpPolicy.ts:574 | High for spelling |
| . | DriveSettings | type | src/audio/effects.ts:407 | 220 | src/audio/effects.ts:429 | High for spelling |
| ./experimental | SplatsOptions | type | src/experimental/splats/splats.ts:66 | 218 | src/experimental/splats/splats.ts:153 | High for spelling |
| . | CloneModelOptions | type | src/assets/gltfLibrary.ts:26 | 217 | src/assets/gltfLibrary.ts:151 | High for spelling |
| ./experimental | PhysicsJointState | type | src/physics/world/types.ts:145 | 217 | src/physics/world/types.ts:376 + 1 | High for spelling |
| . | STEAM_TINTS | value | src/world/worldEffects.ts:111 | 216 | src/world/worldEffects.ts:118 | High for spelling |
| ./experimental | InstanceEntity | type | src/experimental/components/document.ts:49 | 216 | src/experimental/components/document.ts:57 + 2 | High for spelling |
| ./experimental | ReplicationConnection | type | src/experimental/net/server.ts:61 | 215 | src/experimental/net/server.ts:176 | High for spelling |
| ./characters | BulletExtraConfig | type | src/physics/dmsSupervisor.ts:520 | 215 | src/physics/dmsSupervisor.ts:313 | High for spelling |
| ./characters | InjuredArmConfig | type | src/physics/dmsSupervisor.ts:555 | 215 | src/physics/dmsSupervisor.ts:316 | High for spelling |
| . | ChordSymbol | type | src/audio/chords.ts:29 | 214 | src/audio/chords.ts:39 + 1 | High for spelling |
| ./experimental | PlainEntity | type | src/experimental/components/document.ts:41 | 213 | src/experimental/components/document.ts:57 | High for spelling |
| ./experimental | RopeViewOptions | type | src/experimental/ropes/view.ts:27 | 213 | src/experimental/ropes/view.ts:67 | High for spelling |
| ./urban | CrowdPlayerTarget | type | src/ai/sidewalks.ts:867 | 212 | src/ai/sidewalks.ts:897 | High for spelling |
| ./experimental | SceneBaselineMessage | type | src/experimental/replication.ts:6 | 209 | src/experimental/replication.ts:47 | High for spelling |
| ./characters | DEFAULT_HYBRID_TRACKER_CONFIG | value | src/physics/dmsHybridTracking.ts:127 | 209 | src/physics/dmsHybridTracking.ts:300 | High for spelling |
| . | SimplifyOptions | type | src/webgpu/core/meshLod.ts:21 | 208 | src/webgpu/core/meshLod.ts:218 | High for spelling |
| ./webgpu | SimplifyOptions | type | src/webgpu/core/meshLod.ts:21 | 208 | src/webgpu/core/meshLod.ts:218 | High for spelling |
| . | AnimEventDef | type | src/animation/stateMachine.ts:12 | 207 | src/animation/stateMachine.ts:30 | High for spelling |
| . | BenchmarkRow | type | src/ui/benchmark.ts:28 | 207 | src/ui/benchmark.ts:44 | High for spelling |
| . | ClusteredLightingStats | type | src/webgpu/lighting/clusteredLights.ts:114 | 206 | src/webgpu/lighting/clusteredLights.ts:370 | High for spelling |
| ./experimental | ProjectBuild | type | src/experimental/projectManifest.ts:87 | 206 | src/experimental/projectManifest.ts:102 + 1 | High for spelling |
| ./webgpu | ClusteredLightingStats | type | src/webgpu/lighting/clusteredLights.ts:114 | 206 | src/webgpu/lighting/clusteredLights.ts:370 | High for spelling |
| ./urban | CrowdWalker | type | src/ai/crowdNavigation.ts:12 | 206 | src/ai/crowdNavigation.ts:27 | High for spelling |
| . | TapeSettings | type | src/audio/effects.ts:457 | 205 | src/audio/effects.ts:466 | High for spelling |
| ./experimental | ImportReport | type | src/experimental/worldArchive.ts:603 | 205 | src/experimental/worldArchive.ts:626 | High for spelling |
| ./experimental | PartChange | type | src/experimental/imports/reimport.ts:14 | 205 | src/experimental/imports/reimport.ts:44 | High for spelling |
| . | AnimStateOptions | type | src/animation/stateMachine.ts:19 | 204 | src/animation/stateMachine.ts:68 | High for spelling |
| . | ThreeBandsOptions | type | src/audio/dynamics.ts:291 | 204 | src/audio/dynamics.ts:307 | High for spelling |
| ./webgpu | BiomeTreeSpot | type | src/webgpu/foliage/hyperBiomes.ts:48 | 204 | src/webgpu/foliage/hyperBiomes.ts:68 | High for spelling |
| ./characters | RagdollHingeLimit | type | src/physics/activeRagdoll.ts:123 | 204 | src/physics/activeRagdoll.ts:329 | High for spelling |
| ./characters | EnvironmentReactionGeometry | type | src/physics/environmentReaction.ts:25 | 203 | src/physics/environmentReaction.ts:96 | High for spelling |
| . | RaycastHit3D | type | src/physics/collision.ts:170 | 202 | src/physics/collision.ts:856 + 1 | High for spelling |
| ./experimental | PhysicsDebugOptions | type | src/physics/world/debugView.ts:6 | 201 | src/physics/world/debugView.ts:106 | High for spelling |
| ./webgpu | LookAheadPriority | type | src/webgpu/core/motionDetail.ts:49 | 200 | src/webgpu/core/motionDetail.ts:95 | High for spelling |
| ./characters | DmsRealismRegression | type | src/physics/dmsRealism.ts:600 | 200 | src/physics/dmsRealism.ts:613 | High for spelling |
| ./experimental | PhysicsHit | type | src/physics/world/types.ts:162 | 199 | src/physics/world/types.ts:382 + 2 | High for spelling |
| ./experimental | StreamLimits | type | src/experimental/streaming.ts:14 | 199 | src/experimental/streaming.ts:38 | High for spelling |
| ./characters | DmsActiveSpan | type | src/physics/dmsRecorder.ts:33 | 199 | src/physics/dmsRecorder.ts:164 | High for spelling |
| ./experimental | PhysicsJointMotor | type | src/physics/world/types.ts:101 | 197 | src/physics/world/types.ts:123 + 2 | High for spelling |
| ./experimental | PartQuestion | type | src/experimental/imports/reimport.ts:34 | 197 | src/experimental/imports/reimport.ts:48 | High for spelling |
| ./experimental | parseTileKey | value | src/experimental/worldTiles.ts:41 | 196 | External ./experimental clients | High for spelling |
| ./urban | HighwayPlayer | type | src/ai/highway.ts:98 | 196 | src/ai/highway.ts:140 | High for spelling |
| ./vehicles | EngineReadout | type | src/audio/carSound.ts:267 | 196 | src/audio/carSound.ts:280 | High for spelling |
| ./experimental | PhysicsContact | type | src/physics/world/types.ts:179 | 194 | src/physics/world/types.ts:397 + 1 | High for spelling |
| ./characters | CharacterTemplateInput | type | src/assets/characterBatch.ts:641 | 194 | src/assets/characterBatch.ts:770 | High for spelling |
| . | ClassicPedalLayout | type | src/ui/touchControls.ts:96 | 192 | src/ui/touchControls.ts:112 | High for spelling |
| ./experimental | newEntityId | value | src/experimental/components/document.ts:66 | 192 | src/experimental/components/edit.ts | High for spelling |
| ./webgpu | NightSkyComet | type | src/webgpu/sky/nightSky.ts:55 | 192 | src/webgpu/sky/nightSky.ts:106 + 1 | High for spelling |
| ./characters | WindmillMessage | type | src/physics/dmsExtendedBehaviors.ts:832 | 191 | src/physics/dmsExtendedBehaviors.ts:851 + 1 | High for spelling |
| ./experimental | RoomSignalMessage | type | src/experimental/net/rooms.ts:27 | 190 | src/experimental/net/rooms.ts:37 | High for spelling |
| ./experimental | directorText | value | src/experimental/director.ts:32 | 189 | src/experimental/director.ts:45 | High for spelling |
| . | ClusteredTierBudget | type | src/webgpu/lighting/clusteredLights.ts:80 | 188 | src/webgpu/lighting/clusteredLights.ts:87 | High for spelling |
| ./experimental | ContactMarker | type | src/experimental/locomotion.ts:11 | 188 | src/experimental/locomotion.ts:20 | High for spelling |
| ./webgpu | ClusteredTierBudget | type | src/webgpu/lighting/clusteredLights.ts:80 | 188 | src/webgpu/lighting/clusteredLights.ts:87 | High for spelling |
| ./urban | CityBuilderOptions | type | src/world/city.ts:16 | 188 | src/world/city.ts:161 | High for spelling |
| . | ReverbOptions | type | src/audio/effects.ts:114 | 187 | src/audio/effects.ts:158 | High for spelling |
| . | Knob | type | src/audio/soundDesk.ts:40 | 187 | src/audio/soundDesk.ts:51 + 1 | High for spelling |
| . | WantedEventKind | type | src/ui/hudScreens.ts:38 | 187 | src/ui/hudScreens.ts:54 | High for spelling |
| ./experimental | ProjectDependency | type | src/experimental/projectManifest.ts:180 | 186 | src/experimental/projectManifest.ts:189 + 1 | High for spelling |
| ./urban | WallLayout | type | src/world/facadeRooms.ts:71 | 186 | src/world/facadeRooms.ts:80 | High for spelling |
| ./characters | DEFAULT_ARTICULATED_CONFIG | value | src/physics/articulatedBody.ts:295 | 186 | src/physics/articulatedBody.ts:441 | High for spelling |
| ./webgpu | BakeProbeGridSpec | type | src/webgpu/lighting/lightBaker.ts:55 | 184 | src/webgpu/lighting/lightBaker.ts:81 | High for spelling |
| ./characters | ClimbStyle | type | src/assets/humanoid/climb.ts:40 | 184 | src/assets/humanoid/climb.ts:78 | High for spelling |
| ./experimental | GlbAnimationMetadata | type | src/experimental/assetMetadata.ts:28 | 183 | src/experimental/assetMetadata.ts:62 | High for spelling |
| . | ChorusSettings | type | src/audio/effects.ts:288 | 181 | src/audio/effects.ts:297 | High for spelling |
| . | CompileEvent | type | src/webgpu/core/perfProbe.ts:98 | 181 | src/webgpu/core/perfProbe.ts:187 + 1 | High for spelling |
| ./experimental | RigidFragment | type | src/experimental/rigidFragments.ts:13 | 181 | src/experimental/rigidFragments.ts:31 | High for spelling |
| ./webgpu | MotionTileSummary | type | src/webgpu/core/motionDetail.ts:264 | 181 | src/webgpu/core/motionDetail.ts:308 | High for spelling |
| ./webgpu | CompileEvent | type | src/webgpu/core/perfProbe.ts:98 | 181 | src/webgpu/core/perfProbe.ts:187 + 1 | High for spelling |
| ./characters | PlayRecipeMessage | type | src/physics/dmsRecipe.ts:98 | 181 | src/physics/dmsRecipe.ts:239 + 1 | High for spelling |
| ./characters | FaceTarget | type | src/assets/humanoid/faceMotion.ts:33 | 180 | src/assets/humanoid/faceMotion.ts:138 + 1 | High for spelling |
| ./webgpu | CloudPresetConfig | type | src/webgpu/sky/clouds.ts:90 | 179 | src/webgpu/sky/clouds.ts:99 | High for spelling |
| . | BlockImpostorAtlas | type | src/webgpu/core/meshLod.ts:470 | 178 | src/webgpu/core/meshLod.ts:489 | High for spelling |
| ./experimental | TownTraveller | type | src/experimental/townTraffic.ts:126 | 178 | src/experimental/townTraffic.ts:139 | High for spelling |
| ./webgpu | BlockImpostorAtlas | type | src/webgpu/core/meshLod.ts:470 | 178 | src/webgpu/core/meshLod.ts:489 | High for spelling |
| ./characters | DEFAULT_CONDITION_CONFIG | value | src/physics/dmsCondition.ts:86 | 178 | src/physics/dmsCondition.ts:114 | High for spelling |
| . | ViewModelUpdateInput | type | src/ui/viewmodel.ts:24 | 177 | src/ui/viewmodel.ts:152 | High for spelling |
| ./experimental | ProjectMerge | type | src/experimental/projectManifest.ts:393 | 177 | src/experimental/projectManifest.ts:404 + 1 | High for spelling |
| ./vehicles | ReplaySample | type | src/kits/vehicles/vehicleReplay.ts:14 | 177 | src/kits/vehicles/vehicleReplay.ts:57 | High for spelling |
| . | SwarmOptions | type | src/vfx/swarmField.ts:8 | 176 | src/vfx/swarmField.ts:38 | High for spelling |
| ./urban | CityShadingUniforms | type | src/world/cityShading.ts:19 | 176 | src/world/cityShading.ts:91 | High for spelling |
| ./experimental | WorldStash | type | src/experimental/worldTiles.ts:1180 | 175 | src/experimental/worldTiles.ts:880 | High for spelling |
| ./experimental | PhysicsOverlap | type | src/physics/world/types.ts:171 | 174 | src/physics/world/types.ts:393 + 1 | High for spelling |
| ./experimental | WheelLoads | type | src/experimental/roadConditions.ts:57 | 174 | src/experimental/roadConditions.ts:82 | High for spelling |
| ./characters | LearnedTrackerTelemetry | type | src/physics/dmsLearnedPolicy.ts:587 | 174 | src/physics/dmsLearnedPolicy.ts:782 | High for spelling |
| ./experimental | MotionMatcherStats | type | src/animation/motionMatcher.ts:63 | 173 | src/animation/motionMatcher.ts:605 | High for spelling |
| ./characters | RagdollConeLimit | type | src/physics/activeRagdoll.ts:133 | 172 | src/physics/activeRagdoll.ts:334 | High for spelling |
| ./characters | DmsPresetCategory | type | src/physics/dmsPresets.ts:72 | 172 | src/physics/dmsPresets.ts:91 | High for spelling |
| ./urban | AttentionCandidate | type | src/ai/pedestrianAI.ts:711 | 171 | src/ai/pedestrianAI.ts:726 | High for spelling |
| ./experimental | BuiltPacket | type | src/experimental/replication.ts:80 | 170 | src/experimental/replication.ts:438 | High for spelling |
| ./experimental | PartCollision | type | src/experimental/imports/buildModel.ts:32 | 170 | src/experimental/imports/buildModel.ts:44 | High for spelling |
| . | FrameHistogram | type | src/core/frameStats.ts:83 | 169 | src/core/frameStats.ts:90 + 1 | High for spelling |
| ./experimental | ConstrainedTwoBoneOptions | type | src/experimental/motion.ts:114 | 169 | src/experimental/motion.ts:158 | High for spelling |
| ./urban | DEFAULT_SIGHT_CONE | value | src/ai/pedestrianAI.ts:119 | 169 | src/ai/pedestrianAI.ts:144 | High for spelling |
| ./vehicles | BodyRoot | type | src/vfx/carBody.ts:222 | 169 | src/vfx/carBody.ts:229 | High for spelling |
| ./webgpu | PerfMemorySample | type | src/webgpu/core/perfRecording.ts:25 | 168 | src/webgpu/core/perfRecording.ts:67 | High for spelling |
| ./urban | ATTENTION_WEIGHTS | value | src/ai/pedestrianAI.ts:701 | 168 | src/ai/pedestrianAI.ts:732 | High for spelling |
| ./characters | ClipData | type | src/assets/characterBatch.ts:117 | 168 | src/assets/characterBatch.ts:148 | High for spelling |
| . | TitleButtonSpec | type | src/ui/screens.ts:12 | 167 | src/ui/screens.ts:27 | High for spelling |
| ./experimental | hudProfile | value | src/ui/hudLayout.ts:155 | 167 | src/ui/hudLayout.ts:162 | High for spelling |
| ./webgpu | CloudLayerLook | type | src/webgpu/sky/clouds.ts:579 | 167 | src/webgpu/sky/clouds.ts:635 + 1 | High for spelling |
| ./urban | PedBarkEvent | type | src/ai/pedestrianAI.ts:592 | 167 | src/ai/pedestrianAI.ts:618 | High for spelling |
| ./experimental | ConstrainedTwoBoneResult | type | src/experimental/motion.ts:120 | 166 | src/experimental/motion.ts:159 + 1 | High for spelling |
| ./experimental | RopeAnchor | type | src/experimental/ropes/sim.ts:9 | 166 | src/experimental/ropes/sim.ts:16 + 1 | High for spelling |
| . | EclipticPosition | type | src/world/astronomy.ts:59 | 165 | src/world/astronomy.ts:68 | High for spelling |
| . | CrusherSettings | type | src/audio/effects.ts:503 | 165 | src/audio/effects.ts:513 | High for spelling |
| ./experimental | TileWaypointOptions | type | src/experimental/panel.ts:189 | 165 | src/experimental/panel.ts:405 | High for spelling |
| ./experimental | FloaterSpec | type | src/experimental/liquids/types.ts:238 | 165 | src/experimental/liquids/types.ts:245 | High for spelling |
| ./webgpu | BakeProbeRoom | type | src/webgpu/lighting/lightBaker.ts:50 | 165 | src/webgpu/lighting/lightBaker.ts:62 | High for spelling |
| ./experimental | DebrisEmitOptions | type | src/experimental/debris.ts:14 | 164 | src/experimental/debris.ts:127 | High for spelling |
| ./experimental | TileWaypointBlockedReason | type | src/experimental/panel.ts:180 | 163 | src/experimental/panel.ts:203 | High for spelling |
| ./experimental | PhysicsRotation | type | src/physics/world/types.ts:12 | 163 | src/physics/world/types.ts:28 + 2 | High for spelling |
| ./experimental | FireVolumeLayer | type | src/experimental/fireVolume/fireVolume.ts:102 | 163 | src/experimental/fireVolume/fireVolume.ts:117 | High for spelling |
| . | SettingsSheetOptions | type | src/ui/settingsSheet.ts:163 | 162 | src/ui/settingsSheet.ts:184 | High for spelling |
| . | TuningPanel | type | src/input/tuningPanel.ts:9 | 162 | src/input/tuningPanel.ts:16 | High for spelling |
| ./vehicles | ReplayComparison | type | src/kits/vehicles/vehicleReplay.ts:61 | 162 | src/kits/vehicles/vehicleReplay.ts:189 | High for spelling |
| ./stylized | BroadcastEffectContext | type | src/webgpu/stylized/broadcastPost.ts:329 | 162 | src/webgpu/stylized/broadcastPost.ts:410 | High for spelling |
| . | LiveEvent | type | src/world/eventDirector.ts:67 | 161 | src/world/eventDirector.ts:90 | High for spelling |
| . | TuneSpec | type | src/input/tuning.ts:12 | 160 | src/input/tuning.ts:41 | High for spelling |
| ./webgpu | HyperUndergrowth | type | src/webgpu/foliage/hyperUndergrowth.ts:90 | 159 | src/webgpu/foliage/hyperUndergrowth.ts:404 | High for spelling |
| ./urban | KNOCK_LIGHT_KINDS | value | src/vfx/knockFx.ts:32 | 159 | src/vfx/knockFx.ts:133 | High for spelling |
| ./vehicles | AutopilotOptions | type | src/ai/autopilot.ts:17 | 159 | src/ai/autopilot.ts:73 | High for spelling |
| . | SessionPlace | type | src/core/sessionReport.ts:55 | 158 | src/core/sessionReport.ts:219 + 1 | High for spelling |
| . | GpuUseLog | type | src/webgpu/game/worldSwap.ts:94 | 158 | src/webgpu/game/worldSwap.ts:105 | High for spelling |
| . | PauseOverlayShellOptions | type | src/ui/screens.ts:104 | 158 | src/ui/screens.ts:120 | High for spelling |
| ./experimental | holdsProject | value | src/experimental/projectFolder.ts:43 | 158 | src/experimental/projectFolder.ts:54 | High for spelling |
| ./webgpu | GpuUseLog | type | src/webgpu/game/worldSwap.ts:94 | 158 | src/webgpu/game/worldSwap.ts:105 | High for spelling |
| . | ComponentType | type | src/core/ecs.ts:12 | 157 | src/core/ecs.ts:19 + 5 | High for spelling |
| . | TitleScreenShellOptions | type | src/ui/screens.ts:22 | 157 | src/ui/screens.ts:37 | High for spelling |
| ./experimental | FieldState | type | src/experimental/components/edit.ts:40 | 157 | src/experimental/components/edit.ts:476 | High for spelling |
| ./experimental | BurleyTarget | type | src/experimental/subsurface/burleyPost.ts:20 | 157 | src/experimental/subsurface/burleyPost.ts:31 | High for spelling |
| ./characters | WindmillState | type | src/physics/dmsExtendedBehaviors.ts:220 | 157 | src/physics/dmsExtendedBehaviors.ts:228 + 1 | High for spelling |
| ./combat | HitscanOutcome | type | src/combat/weapons.ts:62 | 157 | src/combat/weapons.ts:86 | High for spelling |
| ./experimental | AssetPipelineResult | type | src/experimental/imports/assetPipeline.ts:93 | 155 | src/experimental/imports/assetPipeline.ts:181 | High for spelling |
| ./experimental | SignalingAdapter | type | src/experimental/net/rooms.ts:36 | 155 | src/experimental/net/rooms.ts:43 | High for spelling |
| ./webgpu | TurnLodItem | type | src/webgpu/core/motionDetail.ts:371 | 155 | src/webgpu/core/motionDetail.ts:415 | High for spelling |
| . | GerstnerWave | type | src/world/water.ts:23 | 154 | src/world/water.ts:32 | High for spelling |
| ./experimental | SensesOptions | type | src/ai/navigation/senses.ts:118 | 154 | src/ai/navigation/senses.ts:150 | High for spelling |
| ./characters | DEFAULT_FALL_OVER_WALL | value | src/physics/dmsExtendedBehaviors.ts:1054 | 154 | src/physics/dmsExtendedBehaviors.ts:1074 + 1 | High for spelling |
| . | PitchShiftSettings | type | src/audio/effects.ts:524 | 153 | src/audio/effects.ts:532 | High for spelling |
| ./experimental | SplatFile | type | src/experimental/splats/formats.ts:8 | 151 | src/experimental/splats/formats.ts:26 | High for spelling |
| ./urban | BREACH_FLOOR_HEIGHT | value | src/world/breachScars.ts:31 | 150 | src/world/breachScars.ts:249 | High for spelling |
| ./characters | DEFAULT_CONSTRAINTS | value | src/physics/dmsSupervisor.ts:267 | 150 | src/physics/dmsSupervisor.ts:1620 | High for spelling |
| ./experimental | VisualStep | type | src/experimental/visual.ts:5 | 148 | src/experimental/visual.ts:13 | High for spelling |
| ./experimental | LivingSoundOptions | type | src/audio/living/livingSound.ts:27 | 148 | src/audio/living/livingSound.ts:62 | High for spelling |
| . | RaycastHit | type | src/physics/collision.ts:159 | 146 | src/physics/collision.ts:759 | High for spelling |
| ./experimental | BuiltHouse | type | src/experimental/buildings/cottage.ts:41 | 146 | src/experimental/buildings/cottage.ts:47 + 1 | High for spelling |
| ./webgpu | FoliageLight | type | src/webgpu/foliage/foliageField.ts:113 | 146 | src/webgpu/foliage/foliageField.ts:587 | High for spelling |
| ./urban | MapSurfaceDef | type | src/world/cityMap.ts:53 | 146 | src/world/cityMap.ts:162 + 1 | High for spelling |
| ./urban | PerceptionResult | type | src/ai/pedestrianAI.ts:125 | 146 | src/ai/pedestrianAI.ts:145 | High for spelling |
| ./stylized | NEUTRAL_BROADCAST_GRADE | value | src/webgpu/stylized/broadcastPost.ts:35 | 146 | src/webgpu/stylized/broadcastPost.ts:361 | High for spelling |
| ./experimental | highlandSlope | value | src/experimental/highlands.ts:229 | 145 | External ./experimental clients | High for spelling |
| ./webgpu | PerfDownloadSample | type | src/webgpu/core/perfRecording.ts:33 | 145 | src/webgpu/core/perfRecording.ts:68 | High for spelling |
| ./characters | BuildHumanoidRigOptions | type | src/assets/humanoid/rig.ts:175 | 145 | src/assets/humanoid/rig.ts:184 | High for spelling |
| ./characters | ClimbPassage | type | src/assets/humanoid/climb.ts:93 | 143 | src/assets/humanoid/climb.ts:78 | High for spelling |
| . | RadarBlipProjection | type | src/ui/mapProjection.ts:101 | 142 | src/ui/mapProjection.ts:121 | High for spelling |
| ./experimental | GlbBounds | type | src/experimental/assetMetadata.ts:6 | 142 | src/experimental/assetMetadata.ts:60 | High for spelling |
| ./experimental | BreakablePanelOptions | type | src/experimental/panel.ts:29 | 142 | src/experimental/panel.ts:50 | High for spelling |
| . | DeskStrip | type | src/audio/soundDesk.ts:25 | 141 | src/audio/soundDesk.ts:34 | High for spelling |
| ./urban | LawnLot | type | src/world/looseGround.ts:217 | 140 | src/world/looseGround.ts:232 | High for spelling |
| ./characters | BakedTrack | type | src/animation/bakedTrack.ts:10 | 140 | src/animation/bakedTrack.ts:39 + 2 | High for spelling |
| . | FlangerSettings | type | src/audio/effects.ts:320 | 139 | src/audio/effects.ts:329 | High for spelling |
| ./experimental | RewindPart | type | src/experimental/rewind/rewind.ts:11 | 139 | src/experimental/rewind/rewind.ts:24 | High for spelling |
| ./webgpu | MotionPinRect | type | src/webgpu/core/motionDetail.ts:247 | 139 | src/webgpu/core/motionDetail.ts:307 | High for spelling |
| ./webgpu | UNDERGROWTH_ATLAS_QUAD | value | src/webgpu/foliage/hyperTextures.ts:66 | 139 | src/webgpu/foliage/hyperUndergrowth.ts | High for spelling |
| ./experimental | AssetCatalogEntry | type | src/experimental/assetMetadata.ts:67 | 138 | src/experimental/assetMetadata.ts:554 | High for spelling |
| ./webgpu | BiomePropSpot | type | src/webgpu/foliage/hyperBiomes.ts:59 | 138 | src/webgpu/foliage/hyperBiomes.ts:69 | High for spelling |
| ./urban | CityBlockInfo | type | src/world/city.ts:44 | 138 | src/world/city.ts:141 | High for spelling |
| . | ExpanderOptions | type | src/audio/dynamics.ts:216 | 137 | src/audio/dynamics.ts:223 | High for spelling |
| ./experimental | FoundReference | type | src/experimental/projectManifest.ts:125 | 137 | src/experimental/projectManifest.ts:131 + 1 | High for spelling |
| ./experimental | FireVolumeFireOptions | type | src/experimental/fireVolume/fireVolume.ts:161 | 137 | src/experimental/fireVolume/fireVolume.ts:510 | High for spelling |
| ./characters | DmsTuneFile | type | src/physics/dmsTune.ts:470 | 137 | src/physics/dmsTune.ts:477 | High for spelling |
| . | SoundMeterOptions | type | src/audio/soundMeter.ts:119 | 135 | src/audio/soundMeter.ts:138 | High for spelling |
| ./characters | DEFAULT_BULLET_CONFIG | value | src/physics/dmsSupervisor.ts:511 | 135 | src/physics/dmsSupervisor.ts:593 | High for spelling |
| . | OverheadTargetState | type | src/core/overheadCamera.ts:20 | 134 | src/core/overheadCamera.ts:82 | High for spelling |
| ./experimental | AnimEvent | type | src/animation/animator.ts:14 | 134 | src/animation/animator.ts:445 | High for spelling |
| ./webgpu | BakedLightUniforms | type | src/webgpu/lighting/bakedLight.ts:29 | 134 | src/webgpu/lighting/bakedLight.ts:37 | High for spelling |
| . | PLANET_COLOR_K | value | src/world/solarSystem.ts:46 | 133 | src/webgpu/game/gameSky.ts | High for spelling |
| ./urban | WalkPolyline | type | src/ai/sidewalks.ts:194 | 133 | src/ai/sidewalks.ts:241 | High for spelling |
| . | ClassicPedalResult | type | src/ui/touchControls.ts:103 | 132 | src/ui/touchControls.ts:160 | High for spelling |
| ./experimental | DEFAULT_BUILD | value | src/experimental/imports/modelSetup.ts:96 | 132 | src/experimental/imports/reimport.ts | High for spelling |
| ./urban | KNOCK_NO_SPARKS | value | src/vfx/knockFx.ts:34 | 132 | src/vfx/knockFx.ts:155 | High for spelling |
| ./experimental | DebrisPoolStats | type | src/experimental/debris.ts:24 | 131 | src/experimental/debris.ts:215 | High for spelling |
| ./experimental | SenseTarget | type | src/ai/navigation/senses.ts:35 | 131 | src/ai/navigation/senses.ts:142 | High for spelling |
| ./experimental | MaterialRecord | type | src/experimental/imports/modelSetup.ts:33 | 131 | src/experimental/imports/modelSetup.ts:88 + 1 | High for spelling |
| ./webgpu | SPECIES_ATLAS_QUAD | value | src/webgpu/foliage/hyperTextures.ts:58 | 131 | src/webgpu/foliage/hyperTrees.ts | High for spelling |
| ./webgpu | BenchUrlRequest | type | src/webgpu/game/benchmark.ts:131 | 131 | src/webgpu/game/benchmark.ts:141 | High for spelling |
| ./urban | DistrictInfo | type | src/world/city.ts:28 | 131 | src/world/city.ts:36 | High for spelling |
| ./characters | DEFAULT_POINT_GUN_EXTRA | value | src/physics/dmsExtendedBehaviors.ts:628 | 131 | src/physics/dmsExtendedBehaviors.ts:697 + 1 | High for spelling |
| ./characters | RelaxMessage | type | src/physics/dmsExtendedBehaviors.ts:1318 | 131 | src/physics/dmsExtendedBehaviors.ts:1336 + 1 | High for spelling |
| ./characters | MouthCue | type | src/kits/characters/faceTake.ts:58 | 131 | src/kits/characters/faceTake.ts:92 | High for spelling |
| . | DebugLogEntry | type | src/ui/debugDiagnostics.ts:50 | 129 | src/ui/debugDiagnostics.ts:244 | High for spelling |
| ./characters | HeadFrame | type | src/assets/humanoid/head.ts:7 | 129 | src/assets/humanoid/head.ts:60 | High for spelling |
| ./experimental | projectDocumentKinds | value | src/experimental/projectKinds.ts:150 | 128 | src/experimental/projectKinds.ts:35 | High for spelling |
| ./experimental | ClothPins | type | src/experimental/cloth/sim.ts:12 | 128 | src/experimental/cloth/sim.ts:19 | High for spelling |
| ./characters | DEFAULT_BULLET_EXTRA | value | src/physics/dmsSupervisor.ts:528 | 128 | src/physics/dmsSupervisor.ts:594 | High for spelling |
| ./experimental | PhysicsVector | type | src/physics/world/types.ts:11 | 127 | src/physics/world/types.ts:27 + 3 | High for spelling |
| ./experimental | NavWalk | type | src/ai/navigation/mesh.ts:84 | 126 | src/ai/navigation/mesh.ts:430 | High for spelling |
| ./experimental | baseState | value | src/experimental/worldTiles.ts:766 | 126 | src/experimental/worldTiles.ts:926 | High for spelling |
| ./urban | AttentionActivity | type | src/ai/pedestrianAI.ts:692 | 126 | src/ai/pedestrianAI.ts:701 | High for spelling |
| ./vehicles | CarWearTarget | type | src/assets/carWear.ts:162 | 126 | src/assets/carWear.ts:176 | High for spelling |
| ./stylized | FlashUniformBlock | type | src/webgpu/stylized/flashLights.ts:30 | 126 | src/webgpu/stylized/flashLights.ts:67 | High for spelling |
| . | PerkCardOption | type | src/ui/hudScreens.ts:382 | 125 | src/ui/hudScreens.ts:409 | High for spelling |
| ./experimental | AnimMark | type | src/animation/motion.ts:13 | 125 | src/animation/motion.ts:36 | High for spelling |
| ./experimental | WheelChassis | type | src/experimental/wheelDynamics.ts:4 | 125 | src/experimental/wheelDynamics.ts:45 | High for spelling |
| ./webgpu | BarkTextureSet | type | src/webgpu/foliage/hyperTextures.ts:22 | 125 | src/webgpu/foliage/hyperTextures.ts:36 + 1 | High for spelling |
| ./characters | TimedMessage | type | src/physics/dmsExtendedBehaviors.ts:1266 | 125 | src/physics/dmsExtendedBehaviors.ts:1283 + 1 | High for spelling |
| . | ControllerButton | type | src/input/virtualController.ts:124 | 124 | src/input/virtualController.ts:321 | High for spelling |
| ./experimental | ProjectAssetKind | type | src/experimental/projectKinds.ts:26 | 124 | src/experimental/projectKinds.ts:34 | High for spelling |
| ./characters | DEFAULT_SHOT_ARMS | value | src/physics/dmsSupervisor.ts:547 | 124 | src/physics/dmsSupervisor.ts:595 | High for spelling |
| ./experimental | BoundedRouteResult | type | src/experimental/spatial.ts:127 | 123 | src/experimental/spatial.ts:144 | High for spelling |
| ./experimental | BayGateSnapshot | type | src/experimental/baySession.ts:58 | 123 | src/experimental/baySession.ts:201 | High for spelling |
| ./experimental | RoadCrossing | type | src/experimental/worldRoads.ts:32 | 123 | src/experimental/worldRoads.ts:115 | High for spelling |
| . | FlowFieldOptions | type | src/ai/flowField.ts:10 | 122 | src/ai/flowField.ts:36 | High for spelling |
| ./experimental | BudgetCheckResult | type | src/experimental/imports/assetPipeline.ts:49 | 122 | src/experimental/imports/assetPipeline.ts:89 | High for spelling |
| ./urban | WalkPlace | type | src/ai/sidewalks.ts:203 | 122 | src/ai/sidewalks.ts:666 + 1 | High for spelling |
| ./experimental | SceneDeltaMeta | type | src/experimental/replication.ts:15 | 121 | src/experimental/replication.ts:34 | High for spelling |
| ./stylized | PrintedConstructionOptions | type | src/webgpu/stylized/printedConstruction.ts:45 | 121 | src/webgpu/stylized/printedConstruction.ts:127 | High for spelling |
| ./experimental | MotionMatchQuery | type | src/animation/motionMatcher.ts:44 | 120 | src/animation/motionMatcher.ts:385 | High for spelling |
| ./webgpu | HdrState | type | src/webgpu/post/hdrOutput.ts:32 | 120 | src/webgpu/game/gamePipeline.ts | High for spelling |
| . | KeyValueStore | type | src/input/tuning.ts:23 | 118 | src/input/tuning.ts:50 | High for spelling |
| ./characters | DistillOptions | type | src/physics/dmsLearnedPolicy.ts:256 | 118 | src/physics/dmsLearnedPolicy.ts:271 | High for spelling |
| . | PadTone | type | src/audio/musicTypes.ts:23 | 117 | src/audio/musicTypes.ts:88 | High for spelling |
| . | MenuButtonOptions | type | src/ui/menuNav.ts:174 | 117 | src/ui/menuNav.ts:181 | High for spelling |
| ./experimental | AnimShared | type | src/animation/animator.ts:666 | 117 | src/animation/animator.ts:456 | High for spelling |
| ./experimental | BayLeaveMessage | type | src/experimental/baySession.ts:46 | 117 | src/experimental/baySession.ts:53 | High for spelling |
| ./urban | BreachFace | type | src/world/breaches.ts:92 | 117 | src/world/breaches.ts:108 | High for spelling |
| ./characters | PoseResult | type | src/assets/humanoid/pose.ts:43 | 117 | src/assets/humanoid/pose.ts:176 | High for spelling |
| ./experimental | ProjectConflict | type | src/experimental/projectManifest.ts:387 | 116 | src/experimental/projectManifest.ts:395 + 1 | High for spelling |
| . | RadarLegendEntry | type | src/ui/mapProjection.ts:145 | 115 | src/ui/mapProjection.ts:151 | High for spelling |
| . | BlockImpostorInstance | type | src/webgpu/core/meshLod.ts:562 | 115 | src/webgpu/core/meshLod.ts:638 | High for spelling |
| ./webgpu | BakeLamp | type | src/webgpu/lighting/lightBaker.ts:32 | 115 | src/webgpu/lighting/lightBaker.ts:80 | High for spelling |
| ./webgpu | StreamSample | type | src/webgpu/core/world.ts:85 | 115 | src/webgpu/core/world.ts:92 | High for spelling |
| ./webgpu | BlockImpostorInstance | type | src/webgpu/core/meshLod.ts:562 | 115 | src/webgpu/core/meshLod.ts:638 | High for spelling |
| ./urban | WorldMapMarker | type | src/ui/worldMap.ts:10 | 115 | src/ui/worldMap.ts:59 | High for spelling |
| ./vehicles | StingerRoadHit | type | src/physics/stinger.ts:70 | 115 | src/physics/stinger.ts:89 | High for spelling |
| . | BandOptions | type | src/audio/dynamics.ts:290 | 114 | src/audio/dynamics.ts:295 + 1 | High for spelling |
| . | SpeechBubbleItem | type | src/ui/screens.ts:224 | 114 | src/ui/screens.ts:243 | High for spelling |
| . | PATCHY_DRY_THRESHOLD | value | src/world/puddles.ts:24 | 114 | src/world/puddles.ts:51 | High for spelling |
| . | MaterialBuildTiming | type | src/webgpu/core/shaderCache.ts:18 | 114 | src/webgpu/core/shaderCache.ts:103 | High for spelling |
| ./webgpu | MaterialBuildTiming | type | src/webgpu/core/shaderCache.ts:18 | 114 | src/webgpu/core/shaderCache.ts:103 | High for spelling |
| ./vehicles | CarLamps | type | src/vfx/carLights.ts:45 | 114 | src/vfx/carLights.ts:41 | High for spelling |
| ./characters | BALANCE_STATE_CODE | value | src/physics/dmsRecorder.ts:30 | 114 | src/physics/dmsRecorder.ts:112 | High for spelling |
| ./experimental | SenseClearLine | type | src/ai/navigation/senses.ts:9 | 113 | src/ai/navigation/senses.ts:12 + 1 | High for spelling |
| ./experimental | TownProp | type | src/experimental/town.ts:50 | 113 | src/experimental/town.ts:282 | High for spelling |
| ./experimental | LandRule | type | src/experimental/townLand.ts:31 | 113 | src/experimental/townLand.ts:40 | High for spelling |
| ./urban | CornerLinks | type | src/ai/sidewalks.ts:232 | 113 | src/ai/sidewalks.ts:246 | High for spelling |
| . | BellTone | type | src/audio/musicTypes.ts:24 | 112 | src/audio/musicTypes.ts:98 | High for spelling |
| ./experimental | decodedSize | value | src/experimental/worldAssets.ts:135 | 112 | src/experimental/worldArchive.ts + 1 | High for spelling |
| . | Equatorial | type | src/world/astronomy.ts:192 | 111 | src/world/astronomy.ts:199 + 1 | High for spelling |
| . | ToastOptions | type | src/ui/screens.ts:184 | 111 | src/ui/screens.ts:202 | High for spelling |
| . | WantedFrameState | type | src/ui/hudScreens.ts:31 | 111 | src/ui/hudScreens.ts:78 | High for spelling |
| ./experimental | WheelPatchForce | type | src/experimental/roadConditions.ts:155 | 111 | src/experimental/roadConditions.ts:163 | High for spelling |
| ./experimental | BuildModelOptions | type | src/experimental/imports/buildModel.ts:27 | 111 | src/experimental/imports/buildModel.ts:223 + 1 | High for spelling |
| ./urban | SurfaceDeck | type | src/world/looseGround.ts:282 | 111 | src/world/looseGround.ts:298 | High for spelling |
| . | FlipbookFrameSample | type | src/vfx/sfxFlipbook.ts:151 | 110 | src/vfx/sfxFlipbook.ts:167 | High for spelling |
| ./experimental | withExclusive | value | src/experimental/worldTiles.ts:837 | 110 | src/experimental/worldTiles.ts:911 + 1 | High for spelling |
| ./urban | DirectorTimerConfig | type | src/ai/pedestrianAI.ts:842 | 110 | src/ai/pedestrianAI.ts:847 | High for spelling |
| ./vehicles | BoatInput | type | src/physics/boat.ts:9 | 110 | src/physics/boat.ts:132 | High for spelling |
| ./experimental | PatternPixelOptions | type | src/experimental/materials.ts:266 | 109 | src/experimental/materials.ts:276 | High for spelling |
| ./experimental | RoomPeerHandle | type | src/experimental/net/rooms.ts:98 | 108 | src/experimental/net/rooms.ts:113 | High for spelling |
| ./webgpu | RainbowStepInput | type | src/webgpu/sky/rainbow.ts:37 | 108 | src/webgpu/sky/rainbow.ts:74 | High for spelling |
| ./urban | MapBoatDef | type | src/world/cityMap.ts:97 | 108 | src/world/cityMap.ts:171 | High for spelling |
| ./experimental | PartPoint | type | src/experimental/imports/modelSetup.ts:52 | 107 | src/experimental/imports/modelSetup.ts:61 + 1 | High for spelling |
| ./urban | DirectorEventKind | type | src/ai/pedestrianAI.ts:840 | 107 | src/ai/pedestrianAI.ts:847 | High for spelling |
| . | BasslineTone | type | src/audio/musicTypes.ts:33 | 105 | src/audio/musicTypes.ts:120 | High for spelling |
| . | MusicDrum | type | src/audio/musicTypes.ts:41 | 105 | src/audio/musicTypes.ts:106 + 3 | High for spelling |
| ./experimental | RoadBarrier | type | src/experimental/worldRoads.ts:267 | 105 | src/experimental/worldRoads.ts:274 | High for spelling |
| ./characters | ArticulatedBodyIndex | type | src/physics/articulatedBody.ts:49 | 105 | External ./characters clients | High for spelling |
| . | VisibleGroundBounds | type | src/core/overheadCamera.ts:47 | 104 | src/core/overheadCamera.ts:144 | High for spelling |
| ./experimental | PhysicsSensorEvent | type | src/physics/world/types.ts:189 | 104 | src/physics/world/types.ts:208 | High for spelling |
| ./experimental | ArchiveOptions | type | src/experimental/worldArchive.ts:83 | 104 | src/experimental/worldArchive.ts:127 | High for spelling |
| ./webgpu | hyperTexturePainters | value | src/webgpu/foliage/hyperTextures.ts:1029 | 104 | src/experimental/trees/cluster.ts + 2 | High for spelling |
| ./vehicles | VehiclePaintMode | type | src/physics/vehicle.ts:29 | 104 | src/physics/vehicle.ts:30 | High for spelling |
| . | OverheadRoomBounds | type | src/core/overheadCamera.ts:13 | 103 | src/core/overheadCamera.ts:83 | High for spelling |
| ./experimental | ReceiveReason | type | src/experimental/replication.ts:89 | 103 | src/experimental/replication.ts:94 | High for spelling |
| . | BenchStep | type | src/core/benchRunner.ts:17 | 102 | src/core/benchRunner.ts:35 + 1 | High for spelling |
| . | ArpTone | type | src/audio/musicTypes.ts:27 | 102 | src/audio/musicTypes.ts:115 | High for spelling |
| ./webgpu | ignDither | value | src/webgpu/foliage/hyperTrees.ts:48 | 102 | src/webgpu/foliage/hyperTrees.ts:1094 + 2 | High for spelling |
| . | MusicKey | type | src/audio/chords.ts:86 | 101 | src/audio/chords.ts:93 | High for spelling |
| ./experimental | WeatherSnapshot | type | src/experimental/weatherZones.ts:6 | 101 | src/experimental/weatherZones.ts:69 | High for spelling |
| ./vehicles | BodySim | type | src/vfx/carBody.ts:45 | 101 | src/vfx/carBody.ts:86 | High for spelling |
| . | BenchmarkReport | type | src/ui/benchmark.ts:41 | 100 | src/ui/benchmark.ts:70 | High for spelling |
| ./experimental | BudgetViolation | type | src/experimental/imports/assetPipeline.ts:43 | 100 | src/experimental/imports/assetPipeline.ts:52 | High for spelling |
| . | PedalDef | type | src/input/virtualController.ts:62 | 99 | src/input/virtualController.ts:104 | High for spelling |
| ./experimental | cloneTextureRef | value | src/experimental/materials.ts:86 | 99 | src/experimental/materials.ts:98 | High for spelling |
| ./urban | WorldMapBounds | type | src/ui/worldMap.ts:18 | 99 | src/ui/worldMap.ts:28 | High for spelling |
| ./characters | EnvironmentReactionState | type | src/physics/environmentReaction.ts:70 | 99 | src/physics/environmentReaction.ts:73 | High for spelling |
| ./urban | PedTemperOdds | type | src/ai/sidewalks.ts:43 | 98 | src/ai/sidewalks.ts:61 | High for spelling |
| ./experimental | BayPlayer | type | src/experimental/baySession.ts:28 | 97 | src/experimental/baySession.ts:86 | High for spelling |
| ./webgpu | BakeBounds | type | src/webgpu/lighting/lightBaker.ts:40 | 97 | src/webgpu/lighting/lightBaker.ts:50 | High for spelling |
| ./characters | ConditionLocomotion | type | src/physics/dmsCondition.ts:103 | 97 | src/physics/dmsCondition.ts:202 | High for spelling |
| . | TensionLevel | type | src/audio/adaptiveScore.ts:16 | 96 | src/audio/adaptiveScore.ts:22 | High for spelling |
| ./vehicles | ReplayTolerances | type | src/kits/vehicles/vehicleReplay.ts:69 | 96 | src/kits/vehicles/vehicleReplay.ts:188 | High for spelling |
| . | GpuUse | type | src/webgpu/game/worldSwap.ts:88 | 95 | src/webgpu/game/worldSwap.ts:96 | High for spelling |
| ./webgpu | OceanWaveSample | type | src/webgpu/water/ocean.ts:35 | 95 | src/webgpu/water/ocean.ts:100 | High for spelling |
| ./webgpu | GpuUse | type | src/webgpu/game/worldSwap.ts:88 | 95 | src/webgpu/game/worldSwap.ts:96 | High for spelling |
| ./urban | BreachGrid | type | src/world/breaches.ts:231 | 95 | src/world/breaches.ts:239 | High for spelling |
| ./characters | DEFAULT_INJURED_ARM | value | src/physics/dmsSupervisor.ts:563 | 95 | src/physics/dmsSupervisor.ts:596 | High for spelling |
| ./characters | DEFAULT_LEARNED_STYLE | value | src/physics/dmsLearnedPolicy.ts:410 | 95 | src/physics/dmsLearnedPolicy.ts:638 | High for spelling |
| ./characters | ClimbLine | type | src/assets/humanoid/climb.ts:55 | 95 | src/assets/humanoid/climb.ts:63 | High for spelling |
| . | TapRect | type | src/ui/tap.ts:22 | 94 | src/ui/tap.ts:96 | High for spelling |
| ./experimental | RoadLinePoint | type | src/experimental/roads/line.ts:5 | 94 | src/experimental/roads/line.ts:71 | High for spelling |
| ./webgpu | NightSkyPlanet | type | src/webgpu/sky/nightSky.ts:48 | 94 | src/webgpu/sky/nightSky.ts:102 + 1 | High for spelling |
| ./urban | CrowdRect | type | src/ai/crowdNavigation.ts:5 | 94 | src/ai/crowdNavigation.ts:34 | High for spelling |
| . | MusicScoreSection | type | src/audio/musicTypes.ts:65 | 93 | src/audio/musicTypes.ts:139 + 1 | High for spelling |
| . | FullMapBlip | type | src/ui/hudScreens.ts:451 | 93 | src/ui/hudScreens.ts:465 | High for spelling |
| . | Insets | type | src/input/safeArea.ts:8 | 93 | src/input/safeArea.ts:15 | High for spelling |
| ./urban | NeonGlint | type | src/webgpu/grade/neonReflect.ts:16 | 93 | src/webgpu/grade/neonReflect.ts:71 | High for spelling |
| . | PLANETS | value | src/world/solarSystem.ts:43 | 92 | src/webgpu/game/gameSky.ts | High for spelling |
| ./experimental | DirectorChoice | type | src/experimental/directorStory.ts:1 | 92 | src/experimental/directorStory.ts:9 | High for spelling |
| ./experimental | FurGroom | type | src/experimental/fur/furCoat.ts:32 | 92 | src/experimental/fur/furCoat.ts:39 | High for spelling |
| ./urban | MapAreaDef | type | src/world/cityMap.ts:47 | 92 | src/world/cityMap.ts:163 + 1 | High for spelling |
| ./urban | POLE_DRAG | value | src/world/poles.ts:49 | 92 | src/world/poles.ts:80 | High for spelling |
| ./experimental | BayConnection | type | src/experimental/baySession.ts:55 | 91 | src/experimental/baySession.ts:81 | High for spelling |
| ./webgpu | LocalToneMode | type | src/webgpu/post/cameraOptics.ts:25 | 91 | External ./webgpu clients | High for spelling |
| ./urban | PedTaskStep | type | src/ai/pedestrianAI.ts:445 | 91 | src/ai/pedestrianAI.ts:457 | High for spelling |
| . | POINT_STEER_DEFAULTS | value | src/input/pointSteering.ts:49 | 90 | src/input/pointSteering.ts:112 + 1 | High for spelling |
| ./experimental | AnimRate | type | src/animation/graph.ts:32 | 90 | src/animation/graph.ts:13 | High for spelling |
| ./experimental | ClothPoint | type | src/experimental/cloth/sim.ts:6 | 90 | src/experimental/cloth/sim.ts:7 | High for spelling |
| ./webgpu | UpscalerMode | type | src/webgpu/post/cameraOptics.ts:27 | 90 | External ./webgpu clients | High for spelling |
| ./stylized | DEFAULT_VOICE_PROFILE | value | src/audio/formantVoice.ts:22 | 90 | src/audio/formantVoice.ts:75 | High for spelling |
| . | HitchCounts | type | src/core/frameStats.ts:140 | 89 | src/core/frameStats.ts:146 + 2 | High for spelling |
| . | HitchCauseTotal | type | src/core/frameStats.ts:279 | 89 | src/core/frameStats.ts:288 + 2 | High for spelling |
| . | DecalKind | type | src/vfx/decals.ts:21 | 89 | src/vfx/decals.ts:24 | High for spelling |
| ./experimental | NavObstacle | type | src/ai/navigation/agents.ts:29 | 89 | src/ai/navigation/agents.ts:36 | High for spelling |
| ./experimental | FieldsData | type | src/experimental/components/fields.ts:43 | 89 | src/experimental/components/fields.ts:77 + 2 | High for spelling |
| ./experimental | LiquidInset | type | src/experimental/liquids/view.ts:10 | 89 | src/experimental/liquids/view.ts:12 + 2 | High for spelling |
| ./urban | DogVehicleView | type | src/ai/wildlifeAndDogs.ts:152 | 89 | src/ai/wildlifeAndDogs.ts:280 | High for spelling |
| . | TapLoss | type | src/ui/tap.ts:85 | 88 | src/ui/tap.ts:121 | High for spelling |
| . | PlanetName | type | src/world/solarSystem.ts:42 | 88 | src/world/solarSystem.ts:43 + 1 | High for spelling |
| ./experimental | ComponentData | type | src/experimental/components/types.ts:79 | 88 | src/experimental/components/play.ts + 2 | High for spelling |
| ./experimental | BayWeatherInput | type | src/experimental/bayWeather.ts:17 | 88 | src/experimental/bayWeather.ts:60 | High for spelling |
| ./webgpu | CaptureHandle | type | src/webgpu/tools/diagnostics.ts:29 | 88 | src/webgpu/tools/diagnostics.ts:87 | High for spelling |
| ./urban | DistrictId | type | src/world/city.ts:26 | 88 | src/world/city.ts:29 + 2 | High for spelling |
| ./urban | PoleGrid | type | src/world/poles.ts:31 | 88 | src/world/poles.ts:173 | High for spelling |
| ./urban | BREACH_DISTRICTS | value | src/world/breaches.ts:26 | 88 | src/world/breaches.ts:27 + 2 | High for spelling |
| ./experimental | FlockThing | type | src/experimental/flocks/rules.ts:98 | 87 | src/experimental/flocks/flock.ts | High for spelling |
| ./experimental | ClothPattern | type | src/experimental/cloth/view.ts:16 | 87 | src/experimental/cloth/view.ts:17 | High for spelling |
| ./urban | ArgumentState | type | src/ai/pedestrianAI.ts:590 | 87 | src/ai/pedestrianAI.ts:599 | High for spelling |
| ./characters | DmsTunableChange | type | src/physics/dmsTune.ts:334 | 87 | src/physics/dmsTune.ts:348 | High for spelling |
| ./characters | BalanceTrialStatus | type | src/kits/characters/balanceTrial.ts:6 | 87 | src/kits/characters/balanceTrial.ts:10 | High for spelling |
| ./experimental | WorldCost | type | src/experimental/worldLod.ts:4 | 86 | src/experimental/worldLod.ts:15 | High for spelling |
| ./experimental | isAssetId | value | src/experimental/worldAssets.ts:35 | 86 | src/experimental/worldAssets.ts:49 + 1 | High for spelling |
| ./experimental | ReplicationState | type | src/experimental/net/client.ts:31 | 86 | src/experimental/net/client.ts:49 | High for spelling |
| ./webgpu | StreamInfo | type | src/webgpu/core/world.ts:87 | 86 | src/webgpu/core/world.ts:94 | High for spelling |
| ./urban | SirenSource | type | src/ai/traffic.ts:193 | 86 | src/ai/traffic.ts:963 | High for spelling |
| ./vehicles | StingerPose | type | src/physics/stinger.ts:79 | 86 | src/physics/stinger.ts:90 | High for spelling |
| ./experimental | CollisionShape | type | src/experimental/imports/modelSetup.ts:57 | 85 | src/experimental/imports/modelSetup.ts:64 + 1 | High for spelling |
| ./webgpu | biomeBuilders | value | src/webgpu/foliage/hyperBiomes.ts:1316 | 85 | src/webgpu/foliage/foliageKinds.ts + 1 | High for spelling |
| . | TAP_STILL | value | src/ui/tap.ts:58 | 84 | src/ui/tap.ts:136 | High for spelling |
| ./experimental | FurHit | type | src/experimental/fur/furCoat.ts:50 | 84 | src/experimental/fur/furCoat.ts:113 | High for spelling |
| ./urban | SNOW_GRIP | value | src/world/looseGround.ts:48 | 84 | src/world/looseGround.ts:52 | High for spelling |
| ./vehicles | PedBody | type | src/physics/vehicleContacts.ts:197 | 84 | src/physics/vehicleContacts.ts:213 | High for spelling |
| . | MusicChord | type | src/audio/musicTypes.ts:35 | 83 | src/audio/musicTypes.ts:80 + 1 | High for spelling |
| . | MapScaleLimits | type | src/ui/mapProjection.ts:21 | 83 | src/ui/mapProjection.ts:49 | High for spelling |
| ./experimental | isEntityPath | value | src/experimental/components/fields.ts:50 | 83 | src/experimental/components/fields.ts:127 + 2 | High for spelling |
| ./experimental | RefusedReason | type | src/experimental/net/protocol.ts:22 | 83 | src/experimental/net/protocol.ts:23 + 2 | High for spelling |
| ./experimental | FurDetail | type | src/experimental/fur/coat.ts:116 | 83 | src/experimental/fur/coat.ts:127 + 1 | High for spelling |
| ./urban | KnockPed | type | src/world/knockables.ts:35 | 83 | src/world/knockables.ts:220 | High for spelling |
| ./characters | RagdollJointIndex | type | src/physics/activeRagdoll.ts:32 | 83 | External ./characters clients | High for spelling |
| ./characters | ThreatKind | type | src/physics/dmsAnticipation.ts:32 | 83 | src/physics/dmsAnticipation.ts:35 | High for spelling |
| ./experimental | FieldInfo | type | src/experimental/components/fields.ts:17 | 82 | src/experimental/components/fields.ts:22 | High for spelling |
| ./urban | ProvocationKind | type | src/ai/pedestrianAI.ts:589 | 82 | src/ai/pedestrianAI.ts:615 | High for spelling |
| ./characters | OutfitSlot | type | src/assets/characterBatch.ts:58 | 82 | src/assets/characterBatch.ts:59 | High for spelling |
| . | SessionEvent | type | src/core/sessionReport.ts:83 | 81 | src/core/sessionReport.ts:114 | High for spelling |
| ./experimental | NavStatus | type | src/ai/navigation/agents.ts:10 | 81 | src/ai/navigation/agents.ts:65 | High for spelling |
| ./characters | DmsBehaviorRole | type | src/physics/dmsCore.ts:69 | 81 | src/physics/dmsCore.ts:72 | High for spelling |
| . | ColdOpenPhase | type | src/core/storyState.ts:109 | 80 | src/core/storyState.ts:112 | High for spelling |
| ./experimental | SplatFocus | type | src/experimental/splats/cloud.ts:68 | 80 | src/experimental/splats/cloud.ts:78 + 1 | High for spelling |
| ./experimental | FabricWeaveKind | type | src/experimental/cloth/fabricMaterial.ts:42 | 80 | src/experimental/cloth/fabricMaterial.ts:53 | High for spelling |
| ./webgpu | CloudPostUniforms | type | src/webgpu/sky/clouds.ts:2022 | 80 | src/webgpu/sky/clouds.ts:2080 + 1 | High for spelling |
| ./experimental | TileRequest | type | src/experimental/tileStream.ts:12 | 79 | src/experimental/tileStream.ts:99 | High for spelling |
| ./experimental | PartMatch | type | src/experimental/imports/reimport.ts:13 | 79 | src/experimental/imports/reimport.ts:20 | High for spelling |
| ./vehicles | CarSoundSim | type | src/audio/carSound.ts:46 | 79 | src/audio/carSound.ts:55 | High for spelling |
| ./characters | BvhDriverState | type | src/physics/dmsBvhDriver.ts:43 | 79 | src/physics/dmsBvhDriver.ts:244 | High for spelling |
| . | CameraRigMode | type | src/core/camera.ts:8 | 78 | src/core/camera.ts:74 | High for spelling |
| . | SkyBand | type | src/world/timeOfDay.ts:59 | 78 | src/world/timeOfDay.ts:63 | High for spelling |
| . | ClassicPedalCircle | type | src/ui/touchControls.ts:90 | 78 | src/ui/touchControls.ts:97 | High for spelling |
| . | FRAME_HISTOGRAM_EDGES_MS | value | src/core/frameStats.ts:22 | 77 | src/core/frameStats.ts:90 | High for spelling |
| ./urban | MapPlaceBay | type | src/world/cityMap.ts:105 | 77 | src/world/cityMap.ts:156 | High for spelling |
| ./urban | PoleContact | type | src/world/poles.ts:37 | 77 | src/world/poles.ts:127 | High for spelling |
| ./characters | FallingReaction | type | src/physics/dmsSupervisor.ts:161 | 77 | src/physics/dmsSupervisor.ts:183 | High for spelling |
| . | GerstnerSample | type | src/world/water.ts:58 | 76 | src/world/water.ts:69 | High for spelling |
| . | VrsReconstructionMode | type | src/webgpu/core/distantShading.ts:136 | 76 | src/webgpu/core/distantShading.ts:181 | High for spelling |
| ./experimental | ProjectArchiveProgress | type | src/experimental/projectArchive.ts:18 | 76 | src/experimental/projectArchive.ts:22 | High for spelling |
| ./webgpu | VrsReconstructionMode | type | src/webgpu/core/distantShading.ts:136 | 76 | src/webgpu/core/distantShading.ts:181 | High for spelling |
| ./webgpu | FoliageTileImage | type | src/webgpu/foliage/foliageTiles.ts:31 | 76 | src/webgpu/foliage/foliageTiles.ts:55 | High for spelling |
| ./characters | BalanceState | type | src/physics/balanceController.ts:31 | 76 | src/physics/balanceController.ts:127 + 2 | High for spelling |
| . | FreezeStaticStats | type | src/core/staticTransforms.ts:23 | 75 | src/core/staticTransforms.ts:51 | High for spelling |
| ./urban | PIXEL_FONT_CHARS | value | src/world/pixelFont.ts:42 | 75 | External ./urban clients | High for spelling |
| ./urban | DogMode | type | src/ai/wildlifeAndDogs.ts:121 | 75 | src/ai/wildlifeAndDogs.ts:129 | High for spelling |
| ./urban | PredatorState | type | src/ai/wildlifeAndDogs.ts:586 | 75 | src/ai/wildlifeAndDogs.ts:593 | High for spelling |
| . | KnobCurve | type | src/audio/soundDesk.ts:174 | 74 | src/audio/soundDesk.ts:175 | High for spelling |
| . | LunarEclipseType | type | src/world/eclipses.ts:24 | 74 | src/world/eclipses.ts:39 | High for spelling |
| ./experimental | GlbSourceManifest | type | src/experimental/glb.ts:39 | 74 | src/experimental/glb.ts:328 + 1 | High for spelling |
| ./experimental | OpenWaterTier | type | src/experimental/openWaterPro.ts:61 | 74 | src/experimental/openWaterPro.ts:64 | High for spelling |
| ./webgpu | MudSpec | type | src/webgpu/core/world.ts:83 | 74 | src/webgpu/core/world.ts:108 | High for spelling |
| ./experimental | ReplicationPacket | type | src/experimental/replication.ts:47 | 73 | src/experimental/replication.ts:82 | High for spelling |
| ./webgpu | FLUID_SIZE | value | src/webgpu/water/fluid3d.ts:32 | 73 | src/webgpu/sky/froxels.ts | High for spelling |
| ./characters | LoftCap | type | src/assets/humanoid/shapes.ts:22 | 73 | src/assets/humanoid/shapes.ts:25 | High for spelling |
| . | SolarEclipseType | type | src/world/eclipses.ts:23 | 72 | src/world/eclipses.ts:27 | High for spelling |
| ./experimental | RainOn | type | src/audio/living/weave.ts:7 | 72 | src/audio/living/weave.ts:8 + 1 | High for spelling |
| ./experimental | ClothKind | type | src/experimental/cloth/sim.ts:10 | 72 | src/experimental/cloth/sim.ts:21 + 1 | High for spelling |
| ./experimental | WornSkirtBudget | type | src/experimental/cloth/worn.ts:145 | 72 | src/experimental/cloth/worn.ts:180 | High for spelling |
| ./characters | HumanoidHelperName | type | src/assets/humanoid/helpers.ts:26 | 72 | src/assets/humanoid/helpers.ts:29 | High for spelling |
| . | PedalCircle | type | src/input/pedalZones.ts:9 | 71 | src/input/pedalZones.ts:16 + 1 | High for spelling |
| ./experimental | GhostPose | type | src/experimental/ghostTrack.ts:2 | 71 | src/experimental/ghostTrack.ts:77 | High for spelling |
| ./experimental | HouseMesh | type | src/experimental/buildings/surface.ts:36 | 70 | src/experimental/buildings/surface.ts:8 + 1 | High for spelling |
| ./urban | STEAM_TINT_WARM | value | src/world/steamVents.ts:32 | 70 | src/world/steamVents.ts:109 | High for spelling |
| . | TouchHapticsSink | type | src/ui/touchControls.ts:17 | 69 | src/ui/touchControls.ts:59 | High for spelling |
| . | MusicSection | type | src/audio/musicTypes.ts:71 | 69 | src/audio/musicTypes.ts:109 | High for spelling |
| ./experimental | StampShape | type | src/webgpu/terrain/reactingGround.ts:77 | 69 | src/webgpu/terrain/reactingGround.ts:78 | High for spelling |
| ./webgpu | HexTileTap | type | src/webgpu/terrain/surface.ts:87 | 69 | src/webgpu/terrain/surface.ts:95 + 1 | High for spelling |
| ./urban | STEAM_TINT_PINK | value | src/world/steamVents.ts:30 | 69 | src/world/steamVents.ts:106 | High for spelling |
| ./urban | STEAM_TINT_CYAN | value | src/world/steamVents.ts:31 | 69 | src/world/steamVents.ts:106 | High for spelling |
| . | ArpMode | type | src/audio/musicTypes.ts:25 | 68 | src/audio/musicTypes.ts:111 | High for spelling |
| ./experimental | ClothTurn | type | src/experimental/cloth/sim.ts:7 | 68 | src/experimental/cloth/sim.ts:9 | High for spelling |
| ./characters | DmsPresetEngine | type | src/physics/dmsPresets.ts:86 | 68 | src/physics/dmsPresets.ts:92 | High for spelling |
| ./combat | SplashHit | type | src/combat/weapons.ts:154 | 68 | src/combat/weapons.ts:236 | High for spelling |
| . | TouchSteeringInput | type | src/ui/touchControls.ts:15 | 67 | src/ui/touchControls.ts:55 | High for spelling |
| ./experimental | WornGridBudget | type | src/experimental/cloth/worn.ts:140 | 67 | src/experimental/cloth/worn.ts:158 | High for spelling |
| ./webgpu | CaptureResult | type | src/webgpu/tools/diagnostics.ts:30 | 67 | src/webgpu/tools/diagnostics.ts:205 | High for spelling |
| ./urban | DestructionStyle | type | src/vfx/rubble.ts:21 | 67 | src/vfx/rubble.ts:30 + 1 | High for spelling |
| ./urban | PedMode | type | src/ai/sidewalks.ts:749 | 67 | src/ai/sidewalks.ts:808 | High for spelling |
| ./vehicles | DamageStage | type | src/physics/vehicleDamage.ts:31 | 67 | src/physics/vehicleDamage.ts:119 | High for spelling |
| ./characters | DmsEventKind | type | src/physics/dmsEvents.ts:9 | 67 | src/physics/dmsEvents.ts:16 | High for spelling |
| . | MUSIC_USES | value | src/audio/musicTypes.ts:8 | 66 | src/audio/musicTypes.ts:9 + 1 | High for spelling |
| ./experimental | AnimNode | type | src/animation/graph.ts:13 | 66 | src/animation/graph.ts:19 | High for spelling |
| ./experimental | blobKey | value | src/experimental/worldTiles.ts:834 | 66 | src/experimental/worldTiles.ts:835 + 1 | High for spelling |
| ./experimental | OpenProgress | type | src/experimental/splats/scan.ts:34 | 66 | src/experimental/splats/scan.ts:43 | High for spelling |
| ./webgpu | GpuPowerPreference | type | src/webgpu/core/renderer.ts:85 | 66 | src/webgpu/core/renderer.ts:32 | High for spelling |
| ./webgpu | ToneSpaceMode | type | src/webgpu/post/cameraOptics.ts:26 | 66 | External ./webgpu clients | High for spelling |
| ./webgpu | GiLeakMode | type | src/webgpu/lighting/gi.ts:44 | 66 | External ./webgpu clients | High for spelling |
| ./urban | POLE_KINDS | value | src/world/poles.ts:71 | 66 | External ./urban clients | High for spelling |
| ./characters | ControllerPerformance | type | src/physics/balanceController.ts:32 | 66 | src/physics/balanceController.ts:128 + 6 | High for spelling |
| ./offline | OfflineState | type | src/offline/install.ts:4 | 66 | src/offline/install.ts:7 | High for spelling |
| ./experimental | PhysicsBodyKind | type | src/physics/world/types.ts:55 | 65 | src/physics/world/types.ts:59 + 1 | High for spelling |
| ./experimental | HudIssue | type | src/ui/hudLayout.ts:43 | 65 | src/ui/hudLayout.ts:180 | High for spelling |
| ./webgpu | HdrPeakRange | type | src/webgpu/post/hdrOutput.ts:27 | 65 | src/webgpu/post/hdrOutput.ts:61 + 1 | High for spelling |
| ./webgpu | BvhHit | type | src/webgpu/compute/bvhRt.ts:341 | 65 | src/webgpu/compute/bvhRt.ts:347 | High for spelling |
| ./vehicles | Spinnable | type | src/physics/vehicleContacts.ts:394 | 65 | src/physics/vehicleContacts.ts:415 | High for spelling |
| ./characters | HUMANOID_VARIANT | value | src/assets/humanoid/body.ts:26 | 65 | src/assets/humanoid/body.ts:191 + 1 | High for spelling |
| ./experimental | FieldData | type | src/experimental/components/fields.ts:42 | 64 | src/experimental/components/fields.ts:43 | High for spelling |
| ./experimental | TextValues | type | src/ui/localization.ts:7 | 64 | src/ui/localization.ts:115 | High for spelling |
| ./urban | CarjackReaction | type | src/ai/pedestrianAI.ts:412 | 64 | src/ai/pedestrianAI.ts:419 | High for spelling |
| ./experimental | hudProfiles | value | src/ui/hudLayout.ts:47 | 63 | src/ui/hudLayout.ts:125 | High for spelling |
| ./urban | BreachDistrict | type | src/world/breaches.ts:27 | 63 | src/world/breaches.ts:32 + 2 | High for spelling |
| ./characters | HybridTrackingMode | type | src/physics/dmsHybridTracking.ts:82 | 63 | src/physics/dmsHybridTracking.ts:112 | High for spelling |
| . | StepRate | type | src/audio/musicTypes.ts:26 | 62 | src/audio/musicTypes.ts:112 | High for spelling |
| ./experimental | OpenStep | type | src/experimental/splats/scan.ts:33 | 62 | src/experimental/splats/scan.ts:34 | High for spelling |
| ./experimental | RopeKind | type | src/experimental/ropes/sim.ts:12 | 62 | src/experimental/ropes/sim.ts:21 + 1 | High for spelling |
| ./webgpu | TilingMode | type | src/webgpu/terrain/surface.ts:23 | 62 | External ./webgpu clients | High for spelling |
| ./vehicles | RampEvent | type | src/physics/ramps.ts:160 | 62 | src/physics/ramps.ts:166 | High for spelling |
| ./experimental | SplatFormat | type | src/experimental/splats/formats.ts:7 | 61 | src/experimental/splats/formats.ts:10 + 1 | High for spelling |
| ./webgpu | LakeSpec | type | src/webgpu/core/world.ts:79 | 61 | src/webgpu/core/world.ts:106 | High for spelling |
| ./webgpu | DofMode | type | src/webgpu/post/cameraOptics.ts:24 | 61 | External ./webgpu clients | High for spelling |
| ./vehicles | VehicleMaterial | type | src/assets/vehicleGlb.ts:22 | 61 | src/assets/vehicleGlb.ts:25 | High for spelling |
| ./characters | DmsExpectedOutcome | type | src/physics/dmsBatch.ts:33 | 61 | src/physics/dmsBatch.ts:50 | High for spelling |
| . | MusicOverlay | type | src/audio/musicTypes.ts:21 | 59 | src/audio/musicTypes.ts:164 + 2 | High for spelling |
| ./experimental | AnimBoneMap | type | src/animation/retarget.ts:19 | 59 | src/animation/retarget.ts:23 | High for spelling |
| ./urban | PedHurtResult | type | src/ai/sidewalks.ts:751 | 59 | src/ai/sidewalks.ts:1185 | High for spelling |
| ./experimental | BayMessage | type | src/experimental/baySession.ts:53 | 58 | src/experimental/baySession.ts:151 | High for spelling |
| ./webgpu | AppInfo | type | src/webgpu/core/appInfo.ts:7 | 58 | src/webgpu/core/appInfo.ts:8 | High for spelling |
| ./webgpu | SpecOccModel | type | src/webgpu/lighting/gi.ts:46 | 58 | External ./webgpu clients | High for spelling |
| ./stylized | FlashFlicker | type | src/webgpu/stylized/flashLights.ts:28 | 58 | src/webgpu/stylized/flashLights.ts:47 | High for spelling |
| . | GlowShape | type | src/vfx/glowSprites.ts:41 | 57 | src/vfx/glowSprites.ts:217 | High for spelling |
| ./experimental | Vec4Tuple | type | src/experimental/assetMetadata.ts:4 | 57 | src/experimental/assetMetadata.ts:20 | High for spelling |
| ./webgpu | FoliageTile | type | src/webgpu/foliage/foliageTiles.ts:23 | 57 | src/webgpu/foliage/foliageTiles.ts:25 + 2 | High for spelling |
| ./urban | PIXEL_FONT_ORDER | value | src/world/pixelFont.ts:41 | 57 | src/world/pixelFont.ts:42 | High for spelling |
| ./characters | ArmedPose | type | src/assets/characterBatch.ts:79 | 57 | src/assets/characterBatch.ts:88 | High for spelling |
| ./experimental | BayWeatherMode | type | src/experimental/bayWeather.ts:15 | 56 | src/experimental/bayWeather.ts:29 | High for spelling |
| ./webgpu | PlazaSpec | type | src/webgpu/core/world.ts:81 | 56 | src/webgpu/core/world.ts:107 | High for spelling |
| ./webgpu | HdrStrengthPreset | type | src/webgpu/post/hdrOutput.ts:25 | 56 | src/webgpu/post/hdrOutput.ts:112 | High for spelling |
| ./webgpu | ClusterDebug | type | src/webgpu/foliage/clusters.ts:21 | 56 | src/webgpu/foliage/clusters.ts:26 | High for spelling |
| . | MusicLayer | type | src/audio/musicTypes.ts:14 | 55 | src/audio/musicTypes.ts:164 + 2 | High for spelling |
| ./experimental | PlaceState | type | src/experimental/roads/places.ts:30 | 55 | src/experimental/roads/places.ts:36 | High for spelling |
| ./webgpu | FxPanel | type | src/webgpu/tools/fxPanel.ts:5 | 55 | src/webgpu/tools/fxPanel.ts:9 | High for spelling |
| ./urban | FacadeKind | type | src/world/facadeRooms.ts:43 | 55 | src/world/facadeRooms.ts:44 | High for spelling |
| . | DebugLogLevel | type | src/ui/debugDiagnostics.ts:48 | 54 | src/ui/debugDiagnostics.ts:52 | High for spelling |
| . | StringBass | type | src/audio/bandKit.ts:30 | 54 | src/audio/bandKit.ts:297 + 2 | High for spelling |
| . | GameBenchStep | type | src/webgpu/game/benchmark.ts:39 | 54 | External . clients | High for spelling |
| . | LifePhase | type | src/core/storyState.ts:21 | 54 | src/core/storyState.ts:36 | High for spelling |
| ./webgpu | GameBenchStep | type | src/webgpu/game/benchmark.ts:39 | 54 | External ./webgpu clients | High for spelling |
| ./urban | RageOutcome | type | src/ai/traffic.ts:71 | 54 | src/ai/traffic.ts:151 | High for spelling |
| . | GlowFacing | type | src/vfx/glowSprites.ts:44 | 53 | src/vfx/glowSprites.ts:274 | High for spelling |
| . | SoundQuality | type | src/audio/effects.ts:13 | 53 | src/audio/effects.ts:117 + 1 | High for spelling |
| ./experimental | FireVolumeTimeMode | type | src/experimental/fireVolume/fireVolume.ts:99 | 53 | src/experimental/fireVolume/fireVolume.ts:138 | High for spelling |
| ./urban | SignalState | type | src/ai/roadGraph.ts:10 | 53 | src/ai/roadGraph.ts:407 | High for spelling |
| ./urban | PedTemper | type | src/ai/sidewalks.ts:750 | 53 | src/ai/sidewalks.ts:809 | High for spelling |
| ./vehicles | CarPartName | type | src/vfx/carDebris.ts:24 | 53 | External ./vehicles clients | High for spelling |
| . | TouchSteeringMode | type | src/ui/touchControls.ts:14 | 52 | src/ui/touchControls.ts:15 | High for spelling |
| . | VrsRate | type | src/webgpu/core/distantShading.ts:135 | 52 | src/webgpu/core/distantShading.ts:160 | High for spelling |
| ./webgpu | VrsRate | type | src/webgpu/core/distantShading.ts:135 | 52 | src/webgpu/core/distantShading.ts:160 | High for spelling |
| ./webgpu | AoModel | type | src/webgpu/lighting/gi.ts:45 | 52 | External ./webgpu clients | High for spelling |
| . | CompTone | type | src/audio/bandKit.ts:28 | 51 | src/audio/bandKit.ts:431 + 2 | High for spelling |
| . | ScoreLayer | type | src/audio/adaptiveScore.ts:14 | 51 | src/audio/adaptiveScore.ts:18 | High for spelling |
| . | MusicUse | type | src/audio/musicTypes.ts:9 | 51 | src/audio/musicTypes.ts:79 + 1 | High for spelling |
| ./experimental | AnimParams | type | src/animation/graph.ts:10 | 51 | src/animation/graph.ts:76 + 2 | High for spelling |
| ./experimental | SplatProgress | type | src/experimental/splats/formats.ts:15 | 51 | src/experimental/splats/formats.ts:26 | High for spelling |
| ./webgpu | CloudSheetShading | type | src/webgpu/sky/cloudSheet.ts:14 | 51 | src/webgpu/sky/cloudSheet.ts:28 | High for spelling |
| ./webgpu | FLUID_MIN_OFF | value | src/webgpu/water/fluid3d.ts:30 | 51 | src/webgpu/water/fluid3d.ts:32 + 1 | High for spelling |
| . | ClusteredLightKind | type | src/webgpu/lighting/clusteredLights.ts:36 | 50 | src/webgpu/lighting/clusteredLights.ts:39 | High for spelling |
| ./webgpu | GiEncoding | type | src/webgpu/lighting/gi.ts:43 | 50 | External ./webgpu clients | High for spelling |
| ./webgpu | ClusteredLightKind | type | src/webgpu/lighting/clusteredLights.ts:36 | 50 | src/webgpu/lighting/clusteredLights.ts:39 | High for spelling |
| ./vehicles | PLOUGH_BAR | value | src/vfx/carLights.ts:450 | 50 | src/vfx/carLights.ts:459 | High for spelling |
| ./characters | LeanKind | type | src/physics/dmsExtendedBehaviors.ts:316 | 50 | src/physics/dmsExtendedBehaviors.ts:360 | High for spelling |
| . | DriveKind | type | src/audio/effects.ts:406 | 49 | src/audio/effects.ts:408 | High for spelling |
| ./experimental | Vec3Tuple | type | src/experimental/assetMetadata.ts:3 | 49 | src/experimental/assetMetadata.ts:7 | High for spelling |
| ./webgpu | FLUID_MAX_OFF | value | src/webgpu/water/fluid3d.ts:31 | 49 | src/webgpu/water/fluid3d.ts:32 + 1 | High for spelling |
| ./characters | DmsMessageType | type | src/physics/dmsSupervisor.ts:338 | 49 | src/physics/dmsSupervisor.ts:2295 | High for spelling |
| ./characters | DmsLyingPosture | type | src/physics/dmsRealism.ts:326 | 49 | src/physics/dmsRealism.ts:332 | High for spelling |
| ./characters | HumanoidBodyFrame | type | src/assets/humanoid/moves.ts:47 | 49 | src/assets/humanoid/moves.ts:359 | High for spelling |
| ./experimental | BrokenHow | type | src/experimental/fracture/broken.ts:27 | 48 | src/experimental/fracture/broken.ts:31 | High for spelling |
| ./experimental | FabricStyle | type | src/experimental/cloth/fabricMaterial.ts:43 | 48 | src/experimental/cloth/fabricMaterial.ts:51 | High for spelling |
| ./webgpu | SSRDebug | type | src/webgpu/post/ssr.ts:48 | 48 | src/webgpu/post/ssr.ts:71 + 1 | High for spelling |
| . | HITCH_THRESHOLDS_MS | value | src/core/frameStats.ts:16 | 46 | src/core/frameStats.ts:151 + 2 | High for spelling |
| ./characters | DmsTune | type | src/physics/dmsTune.ts:165 | 46 | src/physics/dmsTune.ts:166 + 4 | High for spelling |
| ./experimental | NavRules | type | src/ai/navigation/build.ts:22 | 45 | src/ai/navigation/build.ts:33 + 1 | High for spelling |
| ./vehicles | RimState | type | src/physics/stinger.ts:229 | 44 | src/physics/stinger.ts:238 | High for spelling |
| ./characters | MlpActivation | type | src/physics/dmsLearnedPolicy.ts:38 | 44 | src/physics/dmsLearnedPolicy.ts:43 | High for spelling |
| ./experimental | PROJECT_ARCHIVE_EXTENSION | value | src/experimental/projectArchive.ts:13 | 42 | src/experimental/projectArchive.ts:32 | High for spelling |
| ./characters | WeaponHand | type | src/physics/dmsExtendedBehaviors.ts:603 | 42 | src/physics/dmsExtendedBehaviors.ts:608 + 1 | High for spelling |
| . | StickRole | type | src/input/virtualController.ts:39 | 41 | src/input/virtualController.ts:81 | High for spelling |
| ./characters | DmsTuneGroup | type | src/physics/dmsTune.ts:166 | 41 | src/physics/dmsTune.ts:180 + 1 | High for spelling |
| ./experimental | TreeTier | type | src/experimental/trees/grow.ts:43 | 40 | src/experimental/trees/grow.ts:498 | High for spelling |
| ./experimental | AnimSide | type | src/animation/character.ts:40 | 40 | src/animation/character.ts:44 | High for spelling |
| ./experimental | PhysicsCharacterId | type | src/physics/world/types.ts:23 | 40 | src/physics/world/types.ts:254 | High for spelling |
| ./experimental | ARCHIVE_FORMAT | value | src/experimental/worldArchive.ts:43 | 40 | src/experimental/worldArchive.ts:63 | High for spelling |
| ./experimental | Point2D | type | src/experimental/panel.ts:178 | 39 | src/experimental/panel.ts:190 | High for spelling |
| ./webgpu | VT_WORLD_SPAN | value | src/webgpu/terrain/terrainVt.ts:34 | 39 | src/webgpu/terrain/terrainVt.ts:35 + 1 | High for spelling |
| ./urban | CrowdDistrictKind | type | src/ai/sidewalks.ts:28 | 39 | src/ai/sidewalks.ts:33 | High for spelling |
| ./webgpu | SUN_DRAWN_RADIUS | value | src/webgpu/sky/nightSky.ts:45 | 38 | src/webgpu/sky/nightSky.ts:557 + 1 | High for spelling |
| ./urban | TrafficArchetype | type | src/ai/traffic.ts:68 | 38 | src/ai/traffic.ts:109 | High for spelling |
| . | SESSION_FORMAT | value | src/core/sessionReport.ts:13 | 37 | src/core/sessionReport.ts:90 | High for spelling |
| ./webgpu | FLUID_ATLAS_W | value | src/webgpu/water/fluid3d.ts:26 | 37 | src/webgpu/water/fluid3d.ts:67 | High for spelling |
| ./webgpu | FLUID_ATLAS_H | value | src/webgpu/water/fluid3d.ts:27 | 37 | src/webgpu/water/fluid3d.ts:68 | High for spelling |
| ./experimental | RopeEnd | type | src/experimental/ropes/sim.ts:10 | 36 | src/experimental/ropes/sim.ts:176 | High for spelling |
| ./vehicles | RAMP_LENGTH | value | src/physics/ramps.ts:45 | 36 | src/physics/ramps.ts:55 | High for spelling |
| ./vehicles | RAMP_HEIGHT | value | src/physics/ramps.ts:47 | 36 | src/physics/ramps.ts:55 | High for spelling |
| ./characters | HeldWeaponKind | type | src/assets/characterBatch.ts:77 | 36 | src/assets/characterBatch.ts:84 | High for spelling |
| ./webgpu | VT_WORLD_HALF | value | src/webgpu/terrain/terrainVt.ts:35 | 35 | src/webgpu/terrain/terrainVt.ts:281 + 1 | High for spelling |
| ./webgpu | FoliageLod | type | src/webgpu/foliage/foliageKinds.ts:16 | 35 | src/webgpu/foliage/foliageKinds.ts:38 + 1 | High for spelling |
| ./urban | DEFAULT_PREDATOR_SAFE_DISTANCE | value | src/ai/wildlifeAndDogs.ts:588 | 35 | src/ai/wildlifeAndDogs.ts:613 | High for spelling |
| ./urban | WildlifeKind | type | src/ai/wildlifeAndDogs.ts:752 | 34 | src/ai/wildlifeAndDogs.ts:757 | High for spelling |
| ./vehicles | RAMP_WIDTH | value | src/physics/ramps.ts:46 | 34 | External ./vehicles clients | High for spelling |
| ./experimental | PROJECT_CACHE_FOLDER | value | src/experimental/projectManifest.ts:23 | 33 | src/experimental/projectArchive.ts | High for spelling |
| ./urban | DriverTrait | type | src/ai/traffic.ts:70 | 33 | src/ai/traffic.ts:118 | High for spelling |
| ./experimental | PROJECT_FILE | value | src/experimental/projectManifest.ts:21 | 32 | src/experimental/projectManifest.ts:320 + 3 | High for spelling |
| ./experimental | ASSET_ID | value | src/experimental/worldAssets.ts:16 | 31 | src/experimental/worldAssets.ts:35 | High for spelling |
| ./urban | BREACH_FEATURE | value | src/world/breachScars.ts:360 | 31 | src/world/breachScars.ts:369 | High for spelling |
| . | CLASSIC_CHORD_INTO_HAND | value | src/ui/touchControls.ts:81 | 30 | src/ui/touchControls.ts:115 | High for spelling |
| ./experimental | PROJECT_ENGINE | value | src/experimental/projectManifest.ts:25 | 30 | src/experimental/projectManifest.ts:264 | High for spelling |
| ./experimental | ARCHIVE_EXTENSION | value | src/experimental/worldArchive.ts:45 | 29 | src/experimental/worldArchive.ts:255 | High for spelling |
| ./characters | BALANCE_SENSE_MAX_DELAY | value | src/physics/balanceController.ts:206 | 29 | src/physics/balanceController.ts:404 + 1 | High for spelling |
| . | CLASSIC_CHORD_INTO_GAS | value | src/ui/touchControls.ts:82 | 28 | src/ui/touchControls.ts:116 | High for spelling |
| . | PATCHY_DRY_HALF_WIDTH | value | src/world/puddles.ts:32 | 28 | src/world/puddles.ts:68 | High for spelling |
| ./urban | PED_KNOCKDOWN_SECONDS | value | src/ai/sidewalks.ts:755 | 27 | src/ai/sidewalks.ts:1210 | High for spelling |
| ./experimental | BAY_SEND_INTERVAL_MS | value | src/experimental/baySession.ts:17 | 26 | src/experimental/baySession.ts:601 | High for spelling |
| ./experimental | BAY_STORM_THRESHOLD | value | src/experimental/bayWeather.ts:13 | 26 | src/experimental/bayWeather.ts:77 | High for spelling |
| ./urban | STEAM_BLOCKS_PER_SIDE | value | src/world/steamVents.ts:23 | 26 | src/world/steamVents.ts:61 | High for spelling |
| ./characters | CHARACTER_CULL_MARGIN | value | src/assets/characterBatch.ts:565 | 26 | src/assets/characterBatch.ts:970 | High for spelling |
| ./webgpu | SKY_PROBE_SPACING | value | src/webgpu/sky/clouds.ts:82 | 25 | src/webgpu/sky/clouds.ts:83 | High for spelling |
| ./urban | DEFAULT_KNOCK_DRAG | value | src/world/knockables.ts:86 | 25 | src/world/knockables.ts:91 | High for spelling |
| ./urban | PED_STAGGER_SECONDS | value | src/ai/sidewalks.ts:754 | 25 | src/ai/sidewalks.ts:1214 | High for spelling |
| ./vehicles | STUNT_PER_HALF_TURN | value | src/physics/stunts.ts:16 | 25 | src/physics/stunts.ts:37 | High for spelling |
| ./characters | HUMANOID_GRIP_L | value | src/assets/humanoid/rig.ts:83 | 25 | src/assets/humanoid/rig.ts:201 + 1 | High for spelling |
| . | SHADOW_CASTER_REACH | value | src/world/sunShadow.ts:23 | 24 | src/world/sunShadow.ts:105 | High for spelling |
| ./experimental | RESOLVED_LIMIT | value | src/experimental/components/resolve.ts:39 | 24 | src/experimental/components/resolve.ts:130 | High for spelling |
| ./experimental | BAY_MOVEMENT_BURST_M | value | src/experimental/bayAuthority.ts:3 | 24 | src/experimental/bayAuthority.ts:40 | High for spelling |
| ./vehicles | NEAR_MISS_MIN_GAP | value | src/physics/stunts.ts:113 | 24 | src/physics/stunts.ts:138 | High for spelling |
| ./vehicles | CHARRED_ROUGHNESS | value | src/assets/carWear.ts:159 | 24 | src/assets/carWear.ts:198 | High for spelling |
| ./vehicles | TOP_GEAR_HEADROOM | value | src/audio/carSound.ts:105 | 24 | src/audio/carSound.ts:167 | High for spelling |
| ./vehicles | DOWNSHIFT_DRIVING | value | src/audio/carSound.ts:109 | 24 | src/audio/carSound.ts:255 | High for spelling |
| ./vehicles | DOWNSHIFT_COASTING | value | src/audio/carSound.ts:110 | 24 | src/audio/carSound.ts:255 | High for spelling |
| ./vehicles | CARJACK_WINDOW_MS | value | src/audio/carSound.ts:346 | 24 | src/audio/carSound.ts:747 | High for spelling |
| . | RAIN_SHADOW_KEEP | value | src/world/weatherCycle.ts:12 | 23 | src/world/weatherCycle.ts:74 | High for spelling |
| ./experimental | ENTITIES_LIMIT | value | src/experimental/components/document.ts:23 | 23 | src/experimental/components/document.ts:112 | High for spelling |
| ./webgpu | HAZE_FALLOFF | value | src/webgpu/sky/froxels.ts:97 | 23 | src/webgpu/sky/froxels.ts:108 + 1 | High for spelling |
| ./urban | STEAM_HALF_EXTENT | value | src/world/steamVents.ts:25 | 23 | src/world/steamVents.ts:79 | High for spelling |
| ./vehicles | CHAIN_FUSE_SPREAD | value | src/physics/vehicleDamage.ts:176 | 23 | src/physics/vehicleDamage.ts:199 | High for spelling |
| ./vehicles | STUNT_PER_SECOND | value | src/physics/stunts.ts:14 | 23 | src/physics/stunts.ts:37 | High for spelling |
| ./vehicles | STINGER_ROAD_WIDTH | value | src/physics/stinger.ts:17 | 23 | src/physics/stinger.ts:19 | High for spelling |
| ./vehicles | PARAM_INTERVAL | value | src/audio/carSound.ts:344 | 23 | src/audio/carSound.ts:738 | High for spelling |
| ./vehicles | ROAD_SOUND_SPEED | value | src/audio/roadSound.ts:17 | 23 | src/audio/roadSound.ts:24 | High for spelling |
| . | SHADOW_VIEW_MARGIN | value | src/world/sunShadow.ts:19 | 22 | src/world/sunShadow.ts:76 | High for spelling |
| ./urban | STEAM_VENT_ODDS | value | src/world/steamVents.ts:27 | 22 | src/world/steamVents.ts:84 | High for spelling |
| ./urban | NEON_SOURCE_STRIDE | value | src/webgpu/grade/neonReflect.ts:12 | 22 | src/webgpu/grade/neonReflect.ts:43 | High for spelling |
| ./urban | NEON_REFLECT_PIECE | value | src/webgpu/grade/neonReflect.ts:14 | 22 | External ./urban clients | High for spelling |
| ./urban | POLE_BOUNCE_TIME | value | src/world/poles.ts:61 | 22 | src/world/poles.ts:122 | High for spelling |
| ./urban | PED_PUNCH_REACH | value | src/ai/sidewalks.ts:762 | 22 | src/ai/sidewalks.ts:1631 | High for spelling |
| ./urban | PED_SHOOT_RANGE | value | src/ai/sidewalks.ts:765 | 22 | src/ai/sidewalks.ts:1649 | High for spelling |
| ./vehicles | CAR_RESTITUTION | value | src/physics/vehicleContacts.ts:25 | 22 | src/physics/vehicleContacts.ts:304 | High for spelling |
| ./vehicles | NEAR_MISS_REPEAT | value | src/physics/stunts.ts:117 | 22 | src/physics/stunts.ts:140 | High for spelling |
| ./vehicles | NITRO_DRIFT_SLIP | value | src/physics/nitro.ts:22 | 22 | src/physics/nitro.ts:72 | High for spelling |
| ./experimental | BAY_MOVEMENT_MPS | value | src/experimental/bayAuthority.ts:2 | 21 | src/experimental/bayAuthority.ts:40 | High for spelling |
| ./experimental | PROJECT_BIN_DAYS | value | src/experimental/projectStore.ts:149 | 21 | src/experimental/projectStore.ts:216 | High for spelling |
| ./webgpu | GI_BOUNCE_GAIN | value | src/webgpu/lighting/gi.ts:317 | 21 | src/webgpu/post/post.ts | High for spelling |
| ./urban | STEAM_BLOCK_SIZE | value | src/world/steamVents.ts:24 | 21 | src/world/steamVents.ts:79 | High for spelling |
| ./urban | STEAM_ROAD_WIDTH | value | src/world/steamVents.ts:26 | 21 | src/world/steamVents.ts:77 | High for spelling |
| ./urban | RUBBLE_CAPACITY | value | src/vfx/rubble.ts:110 | 21 | src/vfx/rubble.ts:1031 + 1 | High for spelling |
| ./vehicles | PIT_MIN_OWN_SPEED | value | src/physics/vehicleContacts.ts:383 | 21 | src/physics/vehicleContacts.ts:416 | High for spelling |
| ./vehicles | NITRO_DRIFT_SPEED | value | src/physics/nitro.ts:23 | 21 | src/physics/nitro.ts:72 | High for spelling |
| . | RAIN_FILL_GAIN | value | src/world/weatherCycle.ts:11 | 20 | src/world/weatherCycle.ts:79 | High for spelling |
| ./urban | WALL_BLAST_OUT | value | src/world/breaches.ts:518 | 20 | src/world/breaches.ts:607 | High for spelling |
| ./urban | PED_KO_SECONDS | value | src/ai/sidewalks.ts:756 | 20 | src/ai/sidewalks.ts:1191 | High for spelling |
| ./vehicles | IMPACT_THRESHOLD | value | src/physics/vehicleDamage.ts:43 | 20 | src/physics/vehicleDamage.ts:76 | High for spelling |
| ./vehicles | CHAIN_FUSE_MIN | value | src/physics/vehicleDamage.ts:175 | 20 | src/physics/vehicleDamage.ts:199 | High for spelling |
| ./vehicles | STUNT_PER_METRE | value | src/physics/stunts.ts:15 | 20 | src/physics/stunts.ts:37 | High for spelling |
| ./vehicles | NEAR_MISS_DIST | value | src/physics/stunts.ts:112 | 20 | src/physics/stunts.ts:138 | High for spelling |
| ./vehicles | NEAR_MISS_SPEED | value | src/physics/stunts.ts:115 | 20 | src/physics/stunts.ts:130 | High for spelling |
| ./vehicles | CAR_NOISE_SIZE | value | src/assets/carWear.ts:52 | 20 | src/assets/carWear.ts:56 | High for spelling |
| ./vehicles | TINE_SPACING | value | src/audio/roadSound.ts:21 | 20 | src/audio/roadSound.ts:223 | High for spelling |
| . | PAUSE_GAP_MS | value | src/core/frameStats.ts:113 | 19 | src/core/frameStats.ts:134 | High for spelling |
| . | RAIN_SUN_CUT | value | src/world/weatherCycle.ts:10 | 19 | src/world/weatherCycle.ts:69 | High for spelling |
| ./webgpu | CLOUD_BASE | value | src/webgpu/sky/clouds.ts:54 | 19 | src/webgpu/sky/clouds.ts:801 + 2 | High for spelling |
| ./webgpu | FOG_FALLOFF | value | src/webgpu/sky/froxels.ts:95 | 19 | src/webgpu/sky/froxels.ts:107 + 1 | High for spelling |
| ./urban | ALONG_TRAVEL | value | src/world/poles.ts:63 | 19 | src/world/poles.ts:95 | High for spelling |
| ./urban | RUBBLE_GRAVITY | value | src/vfx/rubble.ts:477 | 19 | src/vfx/rubble.ts:533 + 1 | High for spelling |
| ./vehicles | SPIN_FULL_SPEED | value | src/physics/vehicleContacts.ts:41 | 19 | src/physics/vehicleContacts.ts:369 | High for spelling |
| ./vehicles | DAMAGE_PER_MS | value | src/physics/vehicleDamage.ts:44 | 19 | src/physics/vehicleDamage.ts:76 | High for spelling |
| ./vehicles | STUNT_INSANE | value | src/physics/stunts.ts:19 | 19 | src/physics/stunts.ts:42 | High for spelling |
| ./vehicles | RIM_SPARK_SPEED | value | src/physics/stinger.ts:44 | 19 | External ./vehicles clients | High for spelling |
| ./vehicles | DEBRIS_GRAVITY | value | src/vfx/carDebris.ts:27 | 19 | src/vfx/carDebris.ts:270 | High for spelling |
| ./vehicles | DEBRIS_FLOOR | value | src/vfx/carDebris.ts:28 | 19 | src/vfx/carDebris.ts:274 | High for spelling |
| ./vehicles | RIBBON_QUADS | value | src/vfx/groundRibbons.ts:27 | 19 | src/vfx/groundRibbons.ts:80 | High for spelling |
| ./vehicles | ENGINE_LEVEL | value | src/audio/carSound.ts:342 | 19 | src/audio/carSound.ts:588 | High for spelling |
| . | TAP_HUD_REACH | value | src/ui/tap.ts:73 | 18 | src/ui/tap.ts:339 | High for spelling |
| . | AIM_FIRE_AT | value | src/input/aim.ts:17 | 18 | src/input/virtualController.ts | High for spelling |
| . | AIM_TURN_RATE | value | src/input/aim.ts:19 | 18 | External . clients | High for spelling |
| . | AIM_DEADZONE | value | src/input/actions.ts:193 | 18 | src/input/actions.ts:542 | High for spelling |
| . | SKY_RANGE | value | src/world/contrails.ts:54 | 18 | src/world/contrails.ts:124 | High for spelling |
| ./experimental | BAY_LERP_RATE | value | src/experimental/baySession.ts:18 | 18 | src/experimental/baySession.ts:576 | High for spelling |
| ./experimental | SPLAT_CONTACTS | value | src/experimental/splats/splats.ts:33 | 18 | src/experimental/splats/splats.ts:134 | High for spelling |
| ./webgpu | SKY_PROBE_RES | value | src/webgpu/sky/clouds.ts:81 | 18 | src/webgpu/sky/clouds.ts:83 | High for spelling |
| ./webgpu | FROXEL_FAR | value | src/webgpu/sky/froxels.ts:36 | 18 | src/webgpu/sky/froxels.ts:43 + 1 | High for spelling |
| ./webgpu | FAR_FOG_STEPS | value | src/webgpu/sky/farFog.ts:31 | 18 | src/webgpu/sky/farFog.ts:143 | High for spelling |
| ./webgpu | VT_PAGE_WORLD | value | src/webgpu/terrain/terrainVt.ts:33 | 18 | src/webgpu/terrain/terrainVt.ts:34 + 1 | High for spelling |
| ./urban | POLE_BOUNCE | value | src/world/poles.ts:60 | 18 | src/world/poles.ts:123 | High for spelling |
| ./urban | RUBBLE_PROXIES | value | src/vfx/rubble.ts:493 | 18 | src/vfx/rubble.ts:533 + 1 | High for spelling |
| ./vehicles | SPIN_FULL_DV | value | src/physics/vehicleContacts.ts:37 | 18 | src/physics/vehicleContacts.ts:372 | High for spelling |
| ./vehicles | STUNT_GREAT | value | src/physics/stunts.ts:18 | 18 | src/physics/stunts.ts:42 | High for spelling |
| ./vehicles | LANDING_PER_MS | value | src/physics/stunts.ts:104 | 18 | src/physics/stunts.ts:108 | High for spelling |
| ./vehicles | PART_BOUNCE | value | src/vfx/carDebris.ts:32 | 18 | src/vfx/carDebris.ts:278 | High for spelling |
| ./vehicles | DRIFT_GRACE | value | src/vfx/drivingFx.ts:214 | 18 | src/vfx/drivingFx.ts:233 | High for spelling |
| ./vehicles | SKID_SEGMENT | value | src/vfx/drivingFx.ts:16 | 18 | src/vfx/drivingFx.ts:164 | High for spelling |
| . | SPRINKLER_ON | value | src/world/worldEffects.ts:62 | 17 | src/world/worldEffects.ts:67 | High for spelling |
| . | EMIT_INTERVAL | value | src/world/contrails.ts:50 | 17 | src/world/contrails.ts:133 | High for spelling |
| ./webgpu | VT_ATLAS_W | value | src/webgpu/terrain/terrainVt.ts:24 | 17 | src/webgpu/terrain/terrainVt.ts:29 | High for spelling |
| ./webgpu | VT_ATLAS_H | value | src/webgpu/terrain/terrainVt.ts:25 | 17 | src/webgpu/terrain/terrainVt.ts:30 | High for spelling |
| ./webgpu | VT_MID_SPAN | value | src/webgpu/terrain/terrainVt.ts:43 | 17 | src/webgpu/terrain/terrainVt.ts:117 | High for spelling |
| ./vehicles | SPIN_MIN_DV | value | src/physics/vehicleContacts.ts:38 | 17 | src/physics/vehicleContacts.ts:368 | High for spelling |
| ./vehicles | PIT_MIN_SPEED | value | src/physics/vehicleContacts.ts:381 | 17 | src/physics/vehicleContacts.ts:416 | High for spelling |
| ./vehicles | DUST_PER_CAR | value | src/vfx/drivingFx.ts:26 | 17 | src/vfx/drivingFx.ts:122 | High for spelling |
| ./characters | HUMANOID_FPS | value | src/assets/humanoid/clips.ts:26 | 17 | src/assets/humanoid/clips.ts:94 | High for spelling |
| . | BEAM_LAMP | value | src/vfx/glowSprites.ts:20 | 16 | src/vfx/glowSprites.ts:78 + 1 | High for spelling |
| . | MAX_POINTS | value | src/world/contrails.ts:49 | 16 | src/world/contrails.ts:134 + 1 | High for spelling |
| ./webgpu | FOG_FLOOR | value | src/webgpu/sky/froxels.ts:96 | 16 | src/webgpu/sky/froxels.ts:107 + 1 | High for spelling |
| ./webgpu | HAZE_FLOOR | value | src/webgpu/sky/froxels.ts:98 | 16 | src/webgpu/sky/froxels.ts:108 + 1 | High for spelling |
| ./webgpu | MAX_METEORS | value | src/webgpu/sky/nightSky.ts:116 | 16 | src/webgpu/sky/nightSky.ts:800 | High for spelling |
| ./urban | RAIN_THIN | value | src/ai/sidewalks.ts:75 | 16 | src/ai/sidewalks.ts:109 | High for spelling |
| ./urban | RAIN_HURRY | value | src/ai/sidewalks.ts:76 | 16 | src/ai/sidewalks.ts:114 | High for spelling |
| ./vehicles | PART_REST | value | src/vfx/carDebris.ts:30 | 16 | src/vfx/carDebris.ts:274 | High for spelling |
| ./vehicles | TYRE_WIDTH | value | src/vfx/drivingFx.ts:12 | 16 | src/vfx/drivingFx.ts:169 | High for spelling |
| ./vehicles | SPRAY_WET | value | src/vfx/drivingFx.ts:32 | 16 | src/vfx/drivingFx.ts:117 | High for spelling |
| ./vehicles | UPSHIFT_AT | value | src/audio/carSound.ts:107 | 16 | src/audio/carSound.ts:247 | High for spelling |
| ./vehicles | CLUTCH_SPEED | value | src/audio/carSound.ts:114 | 16 | src/audio/carSound.ts:224 | High for spelling |
| ./vehicles | WARM_BLIP | value | src/audio/carSound.ts:120 | 16 | src/audio/carSound.ts:189 | High for spelling |
| ./experimental | SPLAT_LAMPS | value | src/experimental/splats/splats.ts:31 | 15 | src/experimental/splats/splats.ts:132 | High for spelling |
| ./urban | SIREN_SLOTS | value | src/world/worldLight.ts:34 | 15 | src/world/worldLight.ts:97 | High for spelling |
| ./urban | BLAST_SLOTS | value | src/world/worldLight.ts:43 | 15 | src/world/worldLight.ts:98 | High for spelling |
| ./urban | POLE_HURT | value | src/world/poles.ts:54 | 15 | src/world/poles.ts:85 | High for spelling |
| ./urban | MAX_FLYERS | value | src/vfx/knockFx.ts:24 | 15 | src/vfx/knockFx.ts:132 | High for spelling |
| ./vehicles | MAX_ROLL | value | src/vfx/carBody.ts:57 | 15 | src/vfx/carBody.ts:104 | High for spelling |
| ./vehicles | DRIFT_RATE | value | src/vfx/drivingFx.ts:212 | 15 | src/vfx/drivingFx.ts:227 | High for spelling |
| ./vehicles | FREE_REV | value | src/audio/carSound.ts:116 | 15 | src/audio/carSound.ts:226 | High for spelling |
| ./webgpu | MAX_COMETS | value | src/webgpu/sky/nightSky.ts:114 | 14 | src/webgpu/sky/nightSky.ts:890 | High for spelling |
| ./urban | MAX_SPRAYS | value | src/vfx/knockFx.ts:30 | 14 | src/vfx/knockFx.ts:157 | High for spelling |
| ./vehicles | PIT_TURN | value | src/physics/vehicleContacts.ts:385 | 14 | src/physics/vehicleContacts.ts:431 | High for spelling |
| ./vehicles | SKID_BREAK | value | src/vfx/drivingFx.ts:18 | 14 | src/vfx/drivingFx.ts:165 | High for spelling |
| ./webgpu | FLUID_NX | value | src/webgpu/water/fluid3d.ts:20 | 13 | src/webgpu/water/fluid3d.ts:23 | High for spelling |
| ./webgpu | FLUID_NY | value | src/webgpu/water/fluid3d.ts:21 | 13 | src/webgpu/water/fluid3d.ts:23 | High for spelling |
| ./webgpu | FLUID_NZ | value | src/webgpu/water/fluid3d.ts:22 | 13 | src/webgpu/water/fluid3d.ts:23 | High for spelling |
| ./characters | BAKE_FPS | value | src/animation/bakedTrack.ts:7 | 13 | src/animation/bakedTrack.ts:41 + 2 | High for spelling |
| ./webgpu | HIZ_MIPS | value | src/webgpu/post/hiz.ts:20 | 12 | src/webgpu/post/hiz.ts:49 + 1 | High for spelling |
| ./webgpu | VT_GRID | value | src/webgpu/terrain/terrainVt.ts:32 | 12 | src/webgpu/terrain/terrainVt.ts:34 + 1 | High for spelling |
| ./webgpu | TOPDOWN | value | src/webgpu/post/topdown.ts:20 | 11 | src/webgpu/post/topdown.ts:64 + 1 | High for spelling |
