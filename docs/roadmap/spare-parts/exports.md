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

Internal matches below are other non-index files in src with the same spelling. All public names could have external clients. A match can be a comment or an unrelated identifier. Dynamic lookups, uses within the declaring file and projects outside the repository are unknown.

## No outside mention (1207)

| Path | Name | Kind | Declaration | Bytes | Possible internal readers or clients | Confidence |
| --- | --- | --- | --- | --- | --- | --- |
| ./experimental | createBurleySssPostEffect | value | src/experimental/subsurface/burleyPost.ts:49 | 5055 | src/experimental/subsurface/sss.ts | High for spelling |
| ./experimental | FurLightingModel | value | src/experimental/fur/light.ts:35 | 3735 | src/experimental/fur/materials.ts | High for spelling |
| ./experimental | NavAgent | value | src/ai/navigation/agents.ts:55 | 3280 | External ./experimental clients | High for spelling |
| ./experimental | WebRTCRoomHost | value | src/experimental/net/rooms.ts:105 | 3218 | External ./experimental clients | High for spelling |
| ./experimental | FireVolumeOptions | type | src/experimental/fireVolume/fireVolume.ts:108 | 2920 | External ./experimental clients | High for spelling |
| ./experimental | WebRTCRoomClient | value | src/experimental/net/rooms.ts:189 | 2666 | External ./experimental clients | High for spelling |
| . | VirtualControllerOptions | type | src/input/virtualController.ts:68 | 2252 | External . clients | High for spelling |
| ./experimental | LiquidMaterialPreset | type | src/experimental/liquids/types.ts:14 | 2004 | src/experimental/liquids/latePush.ts | High for spelling |
| . | QualityManagerOptions | type | src/core/qualityManager.ts:16 | 1838 | External . clients | High for spelling |
| ./webgpu | NightSkySystem | type | src/webgpu/sky/nightSky.ts:118 | 1801 | src/webgpu/sky/atmosphere.ts | High for spelling |
| ./experimental | WornStrandSpec | type | src/experimental/cloth/worn.ts:83 | 1788 | External ./experimental clients | High for spelling |
| ./urban | TrafficPhysicsTables | type | src/ai/traffic.ts:477 | 1748 | External ./urban clients | High for spelling |
| ./characters | ArticulatedBodyLink | type | src/physics/articulatedBody.ts:191 | 1746 | External ./characters clients | High for spelling |
| ./experimental | FlockRules | type | src/experimental/flocks/rules.ts:9 | 1732 | src/experimental/flocks/chip.ts + 2 | High for spelling |
| . | GpuBudgetGovernorOptions | type | src/core/gpuGovernor.ts:42 | 1716 | src/webgpu/game/gamePipeline.ts | High for spelling |
| ./webgpu | NightSkyUpdate | type | src/webgpu/sky/nightSky.ts:75 | 1695 | src/webgpu/game/gameSky.ts + 1 | High for spelling |
| ./urban | InteriorRoomInputs | type | src/world/interiorRoom.ts:19 | 1693 | External ./urban clients | High for spelling |
| ./urban | DEFAULT_SHOCK_EVENT_SPECS | value | src/ai/pedestrianAI.ts:68 | 1448 | External ./urban clients | High for spelling |
| ./experimental | ReactingGroundOptions | type | src/webgpu/terrain/reactingGround.ts:110 | 1429 | External ./experimental clients | High for spelling |
| ./webgpu | ImpostorSpec | type | src/webgpu/foliage/impostor.ts:98 | 1409 | External ./webgpu clients | High for spelling |
| . | SkyEphemeris | type | src/world/astronomy.ts:250 | 1292 | src/webgpu/game/gameSky.ts + 3 | High for spelling |
| ./experimental | validateTextureRef | value | src/experimental/materials.ts:41 | 1280 | External ./experimental clients | High for spelling |
| ./characters | EnvironmentReactionConfig | type | src/physics/environmentReaction.ts:31 | 1276 | External ./characters clients | High for spelling |
| . | GameBenchScenarioResult | type | src/webgpu/game/benchmark.ts:56 | 1260 | External . clients | High for spelling |
| ./webgpu | GameBenchScenarioResult | type | src/webgpu/game/benchmark.ts:56 | 1260 | External ./webgpu clients | High for spelling |
| . | TouchControlsOptions | type | src/ui/touchControls.ts:51 | 1231 | External . clients | High for spelling |
| ./experimental | BrokenPiecesOptions | type | src/experimental/fracture/brokenPieces.ts:12 | 1224 | External ./experimental clients | High for spelling |
| ./experimental | validateManifest | value | src/experimental/worldTiles.ts:139 | 1214 | src/experimental/projectPack.ts + 1 | High for spelling |
| ./experimental | FlockOptions | type | src/experimental/flocks/flock.ts:25 | 1197 | External ./experimental clients | High for spelling |
| . | TerrainOptions | type | src/world/terrain.ts:15 | 1168 | External . clients | High for spelling |
| ./characters | ArticulatedJointMotor | type | src/physics/articulatedBody.ts:124 | 1139 | src/physics/dmsExtendedBehaviors.ts | High for spelling |
| ./characters | BvhDriverConfig | type | src/physics/dmsBvhDriver.ts:70 | 1123 | External ./characters clients | High for spelling |
| ./urban | DEFAULT_MAP_DISTRICT_STYLES | value | src/world/cityMap.ts:254 | 1116 | External ./urban clients | High for spelling |
| ./experimental | applyWetShoreAlbedo | value | src/webgpu/water/shorePhysics.ts:154 | 1102 | src/experimental/openWaterPro.ts | High for spelling |
| ./experimental | BuildSteps | value | src/experimental/imports/buildSteps.ts:39 | 1092 | src/experimental/imports/buildModel.ts | High for spelling |
| ./experimental | FabricMaterialOptions | type | src/experimental/cloth/fabricMaterial.ts:45 | 1092 | External ./experimental clients | High for spelling |
| ./experimental | AssetPipelineOptions | type | src/experimental/imports/assetPipeline.ts:55 | 1078 | External ./experimental clients | High for spelling |
| ./vehicles | VehicleReplayOptions | type | src/kits/vehicles/vehicleReplay.ts:26 | 1072 | External ./vehicles clients | High for spelling |
| ./experimental | WornSkirtSpec | type | src/experimental/cloth/worn.ts:55 | 1036 | External ./experimental clients | High for spelling |
| . | DebugDiagnosticsOptions | type | src/ui/debugDiagnostics.ts:58 | 1024 | External . clients | High for spelling |
| . | GameBenchmarkOptions | type | src/webgpu/game/benchmark.ts:105 | 1004 | External . clients | High for spelling |
| ./webgpu | GameBenchmarkOptions | type | src/webgpu/game/benchmark.ts:105 | 1004 | External ./webgpu clients | High for spelling |
| ./characters | DmsPresetContext | type | src/physics/dmsPresets.ts:143 | 990 | External ./characters clients | High for spelling |
| ./urban | WetAsphaltTuning | type | src/world/cityShading.ts:26 | 973 | External ./urban clients | High for spelling |
| ./webgpu | RefinedSSRInputs | type | src/webgpu/post/ssr.ts:50 | 951 | External ./webgpu clients | High for spelling |
| ./characters | AnticipationConfig | type | src/physics/dmsAnticipation.ts:55 | 951 | External ./characters clients | High for spelling |
| . | HorizonBackdropOptions | type | src/world/horizonBackdrop.ts:12 | 929 | External . clients | High for spelling |
| ./webgpu | ProbeOptions | type | src/webgpu/post/probe.ts:41 | 923 | External ./webgpu clients | High for spelling |
| ./webgpu | FoliageKind | type | src/webgpu/foliage/foliageKinds.ts:18 | 912 | src/webgpu/foliage/foliageField.ts | High for spelling |
| ./experimental | AnimMotionOptions | type | src/animation/motion.ts:19 | 911 | External ./experimental clients | High for spelling |
| ./experimental | validateSurface | value | src/experimental/materials.ts:66 | 896 | src/experimental/scene.ts | High for spelling |
| ./webgpu | OcclusionBatchOptions | type | src/webgpu/core/occlusion.ts:159 | 894 | External ./webgpu clients | High for spelling |
| . | EngineLoopOptions | type | src/core/loop.ts:6 | 893 | External . clients | High for spelling |
| ./experimental | SubsurfaceOptions | type | src/experimental/subsurface/sss.ts:34 | 893 | External ./experimental clients | High for spelling |
| ./webgpu | WorldOcclusion | type | src/webgpu/post/topdown.ts:36 | 881 | External ./webgpu clients | High for spelling |
| ./webgpu | VirtualShadowMap | type | src/webgpu/lighting/virtualShadowMaps.ts:39 | 881 | src/webgpu/post/post.ts | High for spelling |
| ./webgpu | OctImpostor | type | src/webgpu/foliage/impostor.ts:78 | 856 | src/webgpu/foliage/trees.ts | High for spelling |
| ./webgpu | BakedProbeSampleOptions | type | src/webgpu/lighting/bakedLight.ts:88 | 842 | External ./webgpu clients | High for spelling |
| ./experimental | BroadcastChannelSignaling | value | src/experimental/net/rooms.ts:43 | 833 | External ./experimental clients | High for spelling |
| . | Contrail | type | src/world/contrails.ts:26 | 830 | src/webgpu/sky/contrails.ts | High for spelling |
| ./experimental | ReplicatedFieldOptions | type | src/experimental/net/fields.ts:9 | 815 | External ./experimental clients | High for spelling |
| ./characters | DmsBehaviorRule | type | src/physics/dmsCore.ts:71 | 808 | src/physics/dmsSupervisor.ts | High for spelling |
| . | ClusteredLightDesc | type | src/webgpu/lighting/clusteredLights.ts:38 | 807 | External . clients | High for spelling |
| ./experimental | WornPanelSpec | type | src/experimental/cloth/worn.ts:32 | 807 | External ./experimental clients | High for spelling |
| ./webgpu | ClusteredLightDesc | type | src/webgpu/lighting/clusteredLights.ts:38 | 807 | External ./webgpu clients | High for spelling |
| ./experimental | SnowSparkleInputs | type | src/world/snowSparkle.ts:67 | 805 | External ./experimental clients | High for spelling |
| ./urban | SnowSparkleInputs | type | src/world/snowSparkle.ts:67 | 805 | External ./urban clients | High for spelling |
| ./characters | ArticulatedSensors | type | src/physics/articulatedBody.ts:228 | 799 | src/physics/balanceController.ts + 8 | High for spelling |
| ./characters | DmsPushSample | type | src/physics/dmsRealism.ts:166 | 790 | External ./characters clients | High for spelling |
| ./characters | LeanMessage | type | src/physics/dmsExtendedBehaviors.ts:320 | 789 | src/physics/dmsSupervisor.ts | High for spelling |
| ./experimental | HeardOptions | type | src/audio/listening/listeningMix.ts:10 | 786 | External ./experimental clients | High for spelling |
| ./characters | DmsScenario | type | src/physics/dmsBatch.ts:45 | 769 | External ./characters clients | High for spelling |
| ./characters | ThreatMessage | type | src/physics/dmsAnticipation.ts:37 | 769 | src/physics/dmsSupervisor.ts | High for spelling |
| . | ControllerButtonDef | type | src/input/virtualController.ts:41 | 763 | External . clients | High for spelling |
| ./experimental | PlanetBudget | type | src/experimental/planet/planet.ts:26 | 759 | External ./experimental clients | High for spelling |
| ./characters | WalkScaffoldConfig | type | src/physics/dmsWalkPolicy.ts:65 | 752 | External ./characters clients | High for spelling |
| . | OverheadFraming | type | src/core/overheadCamera.ts:29 | 747 | External . clients | High for spelling |
| ./experimental | RibbonViewOptions | type | src/experimental/roads/ribbon.ts:210 | 742 | External ./experimental clients | High for spelling |
| . | EffectBudget | type | src/core/gpuGovernor.ts:27 | 739 | External . clients | High for spelling |
| ./characters | HybridTrackerConfig | type | src/physics/dmsHybridTracking.ts:111 | 733 | External ./characters clients | High for spelling |
| ./urban | TrafficIncidentEvent | type | src/ai/traffic.ts:200 | 730 | External ./urban clients | High for spelling |
| ./webgpu | StandaloneHyperTreeMaterialOptions | type | src/webgpu/foliage/hyperTrees.ts:1282 | 729 | External ./webgpu clients | High for spelling |
| . | CompressorOptions | type | src/audio/dynamics.ts:14 | 725 | External . clients | High for spelling |
| ./webgpu | GpuRendererInfo | type | src/webgpu/core/renderer.ts:64 | 725 | src/webgpu/game/gamePipeline.ts | High for spelling |
| ./experimental | BreakInto | type | src/experimental/fracture/brokenPieces.ts:36 | 723 | External ./experimental clients | High for spelling |
| . | InputSnapshot | type | src/core/input.ts:12 | 722 | External . clients | High for spelling |
| . | LampHaloOptions | type | src/vfx/lampHalos.ts:15 | 722 | External . clients | High for spelling |
| ./characters | AnimPhysicsOptions | type | src/kits/characters/animatedPerson.ts:47 | 720 | External ./characters clients | High for spelling |
| ./urban | PropInstancerOptions | type | src/world/propInstancer.ts:103 | 717 | src/world/cityMap.ts | High for spelling |
| ./experimental | validateCampaign | value | src/experimental/directorCampaign.ts:9 | 716 | src/experimental/director.ts | High for spelling |
| ./webgpu | StormSeaMeshOptions | type | src/webgpu/water/stormSea.ts:92 | 713 | src/experimental/openWaterPro.ts | High for spelling |
| . | LensFlaresOptions | type | src/vfx/lensFlares.ts:130 | 707 | External . clients | High for spelling |
| ./experimental | TileStreamOptions | type | src/experimental/tileStream.ts:17 | 706 | External ./experimental clients | High for spelling |
| ./webgpu | CloudSheetOptions | type | src/webgpu/sky/cloudSheet.ts:16 | 697 | External ./webgpu clients | High for spelling |
| . | ClusteredLightingOptions | type | src/webgpu/lighting/clusteredLights.ts:95 | 693 | External . clients | High for spelling |
| ./webgpu | ClusteredLightingOptions | type | src/webgpu/lighting/clusteredLights.ts:95 | 693 | External ./webgpu clients | High for spelling |
| . | TouchControlsState | type | src/ui/touchControls.ts:33 | 687 | External . clients | High for spelling |
| ./urban | DestructionDeps | type | src/vfx/destruction.ts:59 | 685 | External ./urban clients | High for spelling |
| . | LunarEclipseState | type | src/world/eclipses.ts:38 | 683 | src/webgpu/game/gameSky.ts + 1 | High for spelling |
| . | getSfxLabNoise3DTexture | value | src/vfx/sfxVolumetric.ts:48 | 679 | External . clients | High for spelling |
| ./characters | RagdollTelemetry | type | src/physics/activeRagdoll.ts:104 | 677 | src/physics/character.ts | High for spelling |
| ./characters | WalkReferenceCycle | type | src/physics/dmsWalkPolicy.ts:206 | 674 | External ./characters clients | High for spelling |
| . | SfxFlipbookSpawnOptions | type | src/vfx/sfxFlipbook.ts:209 | 673 | External . clients | High for spelling |
| ./webgpu | WaterWakesOptions | type | src/webgpu/water/waterWakes.ts:52 | 672 | External ./webgpu clients | High for spelling |
| . | SoundReading | type | src/audio/soundMeter.ts:101 | 668 | External . clients | High for spelling |
| ./stylized | PrintUniforms | type | src/webgpu/stylized/printedConstruction.ts:31 | 667 | External ./stylized clients | High for spelling |
| ./experimental | ReplicatorOptions | type | src/experimental/replication.ts:49 | 666 | External ./experimental clients | High for spelling |
| ./experimental | MotionDatabaseOptions | type | src/animation/motionMatcher.ts:28 | 665 | External ./experimental clients | High for spelling |
| ./experimental | SenseWatcherSpec | type | src/ai/navigation/senses.ts:19 | 664 | External ./experimental clients | High for spelling |
| ./urban | TrafficCall | type | src/ai/traffic.ts:214 | 661 | External ./urban clients | High for spelling |
| ./experimental | AnimTransition | type | src/animation/graph.ts:49 | 660 | External ./experimental clients | High for spelling |
| ./webgpu | InstanceCullStats | type | src/webgpu/core/instanceCuller.ts:64 | 660 | External ./webgpu clients | High for spelling |
| ./webgpu | OcclusionStats | type | src/webgpu/core/occlusion.ts:177 | 655 | External ./webgpu clients | High for spelling |
| . | SfxVolumetricHeroOptions | type | src/vfx/sfxVolumetric.ts:67 | 650 | External . clients | High for spelling |
| ./characters | DmsRealismMetric | type | src/physics/dmsRealism.ts:85 | 645 | External ./characters clients | High for spelling |
| ./webgpu | FeatureSet | type | src/webgpu/core/shaderfx.ts:117 | 639 | External ./webgpu clients | High for spelling |
| ./experimental | MobileBudgetStats | type | src/experimental/mobileBudget.ts:25 | 634 | External ./experimental clients | High for spelling |
| . | WaterOptions | type | src/world/water.ts:111 | 632 | External . clients | High for spelling |
| ./webgpu | TurnResolutionOptions | type | src/webgpu/core/motionDetail.ts:143 | 628 | External ./webgpu clients | High for spelling |
| ./webgpu | StormCellState | type | src/webgpu/sky/stormModel.ts:4 | 626 | src/webgpu/sky/stormFront.ts | High for spelling |
| ./characters | ArticulatedWater | type | src/physics/articulatedBody.ts:101 | 621 | src/physics/dmsSupervisor.ts | High for spelling |
| ./experimental | ReplicaMetrics | type | src/experimental/replication.ts:108 | 618 | External ./experimental clients | High for spelling |
| ./experimental | addPose | value | src/animation/pose.ts:279 | 616 | src/animation/animator.ts | High for spelling |
| ./characters | ConditionConfig | type | src/physics/dmsCondition.ts:73 | 615 | External ./characters clients | High for spelling |
| . | FramePacerOptions | type | src/core/framePacer.ts:26 | 612 | External . clients | High for spelling |
| ./experimental | MotionMatcherOptions | type | src/animation/motionMatcher.ts:50 | 610 | External ./experimental clients | High for spelling |
| ./experimental | ModelBuild | type | src/experimental/imports/modelSetup.ts:70 | 610 | src/experimental/imports/assetPipeline.ts + 1 | High for spelling |
| ./experimental | ReplicationTrialOptions | type | src/experimental/replicationTrial.ts:11 | 609 | External ./experimental clients | High for spelling |
| . | LightingHealth | type | src/core/lightingHealth.ts:7 | 606 | src/core/sessionReport.ts + 1 | High for spelling |
| . | GateOptions | type | src/audio/dynamics.ts:200 | 606 | External . clients | High for spelling |
| ./experimental | HighlandProfile | type | src/experimental/highlands.ts:126 | 603 | External ./experimental clients | High for spelling |
| ./webgpu | Fluid3DSystem | type | src/webgpu/water/fluid3d.ts:34 | 602 | src/webgpu/post/post.ts | High for spelling |
| ./characters | HumanoidGlbInput | type | src/assets/humanoid/glb.ts:15 | 601 | External ./characters clients | High for spelling |
| . | EclipseEvent | type | src/world/eclipses.ts:145 | 598 | src/webgpu/game/gameSky.ts | High for spelling |
| ./characters | BulletConfig | type | src/physics/dmsSupervisor.ts:498 | 597 | External ./characters clients | High for spelling |
| ./experimental | WheelLayout | type | src/experimental/roadConditions.ts:28 | 593 | External ./experimental clients | High for spelling |
| ./experimental | FurCoatOptions | type | src/experimental/fur/furCoat.ts:34 | 593 | External ./experimental clients | High for spelling |
| ./characters | HandGuardOptions | type | src/assets/humanoid/keepHandsOut.ts:29 | 592 | External ./characters clients | High for spelling |
| ./experimental | PhysicsCharacterSpec | type | src/physics/world/types.ts:232 | 586 | src/physics/world/base.ts + 1 | High for spelling |
| ./experimental | RoadLineOptions | type | src/experimental/roads/line.ts:7 | 586 | External ./experimental clients | High for spelling |
| ./characters | EnvironmentReactionTelemetry | type | src/physics/environmentReaction.ts:72 | 585 | External ./characters clients | High for spelling |
| ./experimental | canonicalSurface | value | src/experimental/materials.ts:114 | 583 | External ./experimental clients | High for spelling |
| ./characters | BalanceTelemetry | type | src/physics/balanceController.ts:126 | 580 | External ./characters clients | High for spelling |
| . | FirstPictureOptions | type | src/core/firstPicture.ts:14 | 578 | External . clients | High for spelling |
| ./vehicles | BlastSpec | type | src/physics/vehicleDamage.ts:144 | 578 | External ./vehicles clients | High for spelling |
| ./experimental | FurAt | type | src/experimental/fur/furCoat.ts:17 | 574 | src/experimental/animals/coats.ts | High for spelling |
| ./characters | FaceLook | type | src/assets/livelyFaces.ts:23 | 573 | src/assets/characterBatch.ts | High for spelling |
| . | PerfCounters | type | src/webgpu/core/perfProbe.ts:39 | 571 | src/webgpu/game/benchmark.ts | High for spelling |
| ./webgpu | PerfCounters | type | src/webgpu/core/perfProbe.ts:39 | 571 | src/webgpu/game/benchmark.ts | High for spelling |
| ./experimental | RoadPlacesOptions | type | src/experimental/roads/places.ts:17 | 569 | External ./experimental clients | High for spelling |
| . | EffectsSystemOptions | type | src/vfx/effects.ts:81 | 567 | External . clients | High for spelling |
| ./urban | HighwayOptions | type | src/ai/highway.ts:69 | 562 | External ./urban clients | High for spelling |
| ./experimental | GroundKindParams | type | src/webgpu/terrain/reactingGround.ts:41 | 561 | External ./experimental clients | High for spelling |
| ./experimental | PhysicsEvents | type | src/physics/world/types.ts:206 | 557 | src/physics/world/base.ts | High for spelling |
| ./experimental | LiveEntity | type | src/experimental/components/play.ts:9 | 557 | External ./experimental clients | High for spelling |
| ./vehicles | RoadTrailerSpec | type | src/physics/roadVehicle.ts:22 | 555 | External ./vehicles clients | High for spelling |
| ./characters | ArticulatedPin | type | src/physics/articulatedBody.ts:280 | 555 | External ./characters clients | High for spelling |
| ./urban | DriverPersonality | type | src/ai/pedestrianAI.ts:921 | 549 | src/ai/traffic.ts | High for spelling |
| . | SfxFlipbookLayerOptions | type | src/vfx/sfxFlipbook.ts:234 | 548 | src/vfx/effects.ts | High for spelling |
| ./characters | BalanceEpisodeSpec | type | src/physics/dmsBalancePolicy.ts:428 | 547 | External ./characters clients | High for spelling |
| ./experimental | AnimLayer | type | src/animation/graph.ts:63 | 546 | External ./experimental clients | High for spelling |
| . | SessionSegment | type | src/core/sessionReport.ts:18 | 544 | External . clients | High for spelling |
| ./experimental | validateTile | value | src/experimental/worldTiles.ts:104 | 543 | External ./experimental clients | High for spelling |
| . | FreezeStaticOptions | type | src/core/staticTransforms.ts:11 | 542 | External . clients | High for spelling |
| ./characters | BodyCapsule | type | src/assets/humanoid/keepHandsOut.ts:14 | 537 | External ./characters clients | High for spelling |
| ./experimental | HudOptions | type | src/ui/hudRuntime.ts:16 | 534 | External ./experimental clients | High for spelling |
| ./webgpu | PrePassCullConfig | type | src/webgpu/post/post.ts:753 | 534 | External ./webgpu clients | High for spelling |
| ./urban | BreachSpec | type | src/world/breaches.ts:44 | 534 | External ./urban clients | High for spelling |
| . | VrsClassifyInput | type | src/webgpu/core/distantShading.ts:138 | 531 | External . clients | High for spelling |
| ./webgpu | VrsClassifyInput | type | src/webgpu/core/distantShading.ts:138 | 531 | External ./webgpu clients | High for spelling |
| ./characters | ShotArmsConfig | type | src/physics/dmsSupervisor.ts:536 | 531 | External ./characters clients | High for spelling |
| . | PatchyPlaceInput | type | src/world/puddles.ts:34 | 529 | External . clients | High for spelling |
| ./urban | RoadNode | type | src/ai/roadGraph.ts:12 | 529 | External ./urban clients | High for spelling |
| ./experimental | AnimBody | type | src/animation/character.ts:43 | 527 | src/kits/characters/animatedPerson.ts | High for spelling |
| ./experimental | BakeThicknessOptions | type | src/experimental/subsurface/thickness.ts:7 | 527 | External ./experimental clients | High for spelling |
| ./experimental | NavPath | type | src/ai/navigation/path.ts:11 | 524 | src/ai/navigation/agents.ts + 1 | High for spelling |
| ./experimental | ComponentBehavior | type | src/experimental/components/play.ts:21 | 519 | External ./experimental clients | High for spelling |
| . | PageView | type | src/core/sessionReport.ts:124 | 513 | src/ui/debugDiagnostics.ts | High for spelling |
| ./urban | DispatchOptions | type | src/ai/traffic.ts:234 | 513 | External ./urban clients | High for spelling |
| . | ShaderWarmupCacheOptions | type | src/webgpu/core/shaderCache.ts:46 | 512 | External . clients | High for spelling |
| ./webgpu | ShaderWarmupCacheOptions | type | src/webgpu/core/shaderCache.ts:46 | 512 | External ./webgpu clients | High for spelling |
| ./characters | DEFAULT_BALANCE_CONFIG | value | src/physics/balanceController.ts:101 | 512 | External ./characters clients | High for spelling |
| ./webgpu | CloudLayer | type | src/webgpu/sky/clouds.ts:558 | 507 | src/webgpu/sky/cachedSkyClouds.ts | High for spelling |
| ./experimental | AnimMotion | type | src/animation/motion.ts:54 | 502 | src/animation/graph.ts + 1 | High for spelling |
| . | DelaySettings | type | src/audio/effects.ts:197 | 500 | External . clients | High for spelling |
| ./experimental | HIGHLAND_PROFILES | value | src/experimental/highlands.ts:141 | 500 | External ./experimental clients | High for spelling |
| . | DecalSpawnOptions | type | src/vfx/decals.ts:23 | 499 | External . clients | High for spelling |
| . | MeteorShower | type | src/world/meteors.ts:18 | 497 | src/webgpu/game/gameSky.ts | High for spelling |
| ./webgpu | BakedProbeGridData | type | src/webgpu/lighting/lightBaker.ts:84 | 497 | src/webgpu/lighting/bakedLight.ts | High for spelling |
| ./webgpu | InstanceCullOptions | type | src/webgpu/core/instanceCuller.ts:50 | 494 | External ./webgpu clients | High for spelling |
| . | ContrailOptions | type | src/world/contrails.ts:14 | 492 | src/webgpu/game/gameSky.ts | High for spelling |
| ./urban | DestructionBudget | type | src/vfx/rubble.ts:60 | 489 | src/vfx/destruction.ts | High for spelling |
| . | LimiterOptions | type | src/audio/dynamics.ts:245 | 487 | External . clients | High for spelling |
| ./urban | MapDistrictStyle | type | src/world/cityMap.ts:190 | 485 | External ./urban clients | High for spelling |
| ./characters | DmsBatchOptions | type | src/physics/dmsBatch.ts:302 | 484 | External ./characters clients | High for spelling |
| . | PerfProbeOptions | type | src/webgpu/core/perfProbe.ts:108 | 483 | External . clients | High for spelling |
| ./webgpu | PerfProbeOptions | type | src/webgpu/core/perfProbe.ts:108 | 483 | External ./webgpu clients | High for spelling |
| ./webgpu | BenchAfterWarmup | type | src/webgpu/game/benchmark.ts:42 | 481 | External ./webgpu clients | High for spelling |
| ./experimental | WorldRuntimeOptions | type | src/experimental/worldRuntime.ts:15 | 474 | External ./experimental clients | High for spelling |
| ./experimental | PlanetFrame | type | src/experimental/planet/planet.ts:55 | 473 | External ./experimental clients | High for spelling |
| ./experimental | canonicalTextureRef | value | src/experimental/materials.ts:103 | 471 | External ./experimental clients | High for spelling |
| ./experimental | BrokenPiece | type | src/experimental/fracture/broken.ts:13 | 468 | External ./experimental clients | High for spelling |
| . | KeyBinding | type | src/input/actions.ts:102 | 467 | External . clients | High for spelling |
| ./experimental | LimbTargetOptions | type | src/experimental/locomotion.ts:171 | 466 | External ./experimental clients | High for spelling |
| . | ActionInputOptions | type | src/input/actions.ts:178 | 464 | src/input/steerShaping.ts | High for spelling |
| . | ReverbSettings | type | src/audio/effects.ts:102 | 462 | External . clients | High for spelling |
| ./webgpu | PerfRecorderOptions | type | src/webgpu/core/perfRecording.ts:72 | 461 | External ./webgpu clients | High for spelling |
| ./webgpu | CloudSheetWeather | type | src/webgpu/sky/cloudSheet.ts:31 | 461 | External ./webgpu clients | High for spelling |
| ./experimental | ClothViewOptions | type | src/experimental/cloth/view.ts:30 | 460 | External ./experimental clients | High for spelling |
| ./experimental | FromMeshesOptions | type | src/experimental/splats/fromMeshes.ts:8 | 459 | External ./experimental clients | High for spelling |
| ./experimental | PhysicsWater | type | src/physics/world/types.ts:221 | 457 | src/physics/world/base.ts | High for spelling |
| ./characters | ConstraintsConfig | type | src/physics/dmsSupervisor.ts:254 | 456 | External ./characters clients | High for spelling |
| ./experimental | RopeSpec | type | src/experimental/ropes/sim.ts:14 | 455 | External ./experimental clients | High for spelling |
| . | AdaptiveScoreOptions | type | src/audio/adaptiveScore.ts:30 | 453 | External . clients | High for spelling |
| ./webgpu | ContrailDrawState | type | src/webgpu/sky/contrails.ts:37 | 453 | External ./webgpu clients | High for spelling |
| ./webgpu | OceanUniforms | type | src/webgpu/water/ocean.ts:58 | 450 | External ./webgpu clients | High for spelling |
| ./experimental | SenseMemory | type | src/ai/navigation/senses.ts:42 | 448 | External ./experimental clients | High for spelling |
| ./experimental | HearingRange | type | src/audio/listening/window.ts:11 | 446 | External ./experimental clients | High for spelling |
| ./characters | HumanoidHandKey | type | src/assets/humanoid/moves.ts:49 | 446 | External ./characters clients | High for spelling |
| . | SmokeColumnOptions | type | src/vfx/smoke.ts:12 | 442 | External . clients | High for spelling |
| ./experimental | PackedSplats | type | src/experimental/splats/pack.ts:8 | 440 | src/experimental/splats/scan.ts + 1 | High for spelling |
| ./characters | HairShape | type | src/assets/humanoid/head.ts:102 | 439 | src/assets/humanoid/body.ts | High for spelling |
| ./experimental | pinBlobs | value | src/experimental/worldTiles.ts:856 | 438 | src/experimental/worldArchive.ts | High for spelling |
| ./experimental | BehaviorAct | type | src/ai/navigation/tree.ts:12 | 435 | External ./experimental clients | High for spelling |
| ./webgpu | EclipseInfo | type | src/webgpu/game/gameSky.ts:71 | 434 | External ./webgpu clients | High for spelling |
| ./experimental | setupForFile | value | src/experimental/imports/projectModels.ts:23 | 433 | External ./experimental clients | High for spelling |
| . | SessionSpot | type | src/core/sessionReport.ts:64 | 432 | External . clients | High for spelling |
| . | DistantMaterialOptions | type | src/webgpu/core/distantShading.ts:33 | 431 | External . clients | High for spelling |
| ./experimental | validateAssetEntry | value | src/experimental/worldAssets.ts:48 | 431 | src/experimental/worldTiles.ts | High for spelling |
| ./webgpu | DistantMaterialOptions | type | src/webgpu/core/distantShading.ts:33 | 431 | External ./webgpu clients | High for spelling |
| ./experimental | RetargetOptions | type | src/animation/retarget.ts:22 | 430 | src/kits/characters/animatedPerson.ts | High for spelling |
| ./experimental | TowSpec | type | src/experimental/ropes/tow.ts:10 | 430 | External ./experimental clients | High for spelling |
| ./webgpu | TurnLodOptions | type | src/webgpu/core/motionDetail.ts:377 | 430 | External ./webgpu clients | High for spelling |
| . | ShaderWarmupManifest | type | src/webgpu/core/shaderCache.ts:25 | 429 | External . clients | High for spelling |
| . | FindEclipseOptions | type | src/world/eclipses.ts:158 | 429 | src/webgpu/game/gameSky.ts | High for spelling |
| ./webgpu | ShaderWarmupManifest | type | src/webgpu/core/shaderCache.ts:25 | 429 | External ./webgpu clients | High for spelling |
| ./experimental | ExportReport | type | src/experimental/worldArchive.ts:103 | 427 | External ./experimental clients | High for spelling |
| ./urban | SurfaceRoadHit | type | src/world/looseGround.ts:302 | 427 | src/physics/stinger.ts | High for spelling |
| . | MeteorSkyState | type | src/world/meteors.ts:82 | 426 | External . clients | High for spelling |
| ./experimental | ReplicatorMetrics | type | src/experimental/replication.ts:64 | 426 | External ./experimental clients | High for spelling |
| ./vehicles | CarSky | type | src/assets/carFinish.ts:25 | 425 | External ./vehicles clients | High for spelling |
| ./experimental | OpenOptions | type | src/experimental/splats/scan.ts:21 | 424 | External ./experimental clients | High for spelling |
| . | FxParticleBatchOptions | type | src/vfx/fxParticles.ts:86 | 422 | External . clients | High for spelling |
| . | OrientedBoxCollider | type | src/physics/collision.ts:45 | 421 | External . clients | High for spelling |
| ./characters | PointGunExtraConfig | type | src/physics/dmsExtendedBehaviors.ts:617 | 420 | src/physics/dmsSupervisor.ts | High for spelling |
| ./urban | WildlifePoseNodes | type | src/ai/wildlifeAndDogs.ts:780 | 419 | External ./urban clients | High for spelling |
| ./characters | DmsRealismReference | type | src/physics/dmsRealism.ts:52 | 417 | External ./characters clients | High for spelling |
| ./urban | KerbOptions | type | src/world/kerbs.ts:26 | 416 | External ./urban clients | High for spelling |
| ./characters | BvhRetargetOptions | type | src/physics/bvhRetarget.ts:189 | 416 | External ./characters clients | High for spelling |
| ./characters | HumanoidStanceLimb | type | src/assets/humanoid/stance.ts:22 | 416 | src/assets/humanoid/afloat.ts + 1 | High for spelling |
| ./stylized | StylizedRimController | type | src/webgpu/stylized/stylizedShaders.ts:32 | 415 | External ./stylized clients | High for spelling |
| ./experimental | GroundData | type | src/experimental/splats/ground.ts:116 | 414 | src/experimental/splats/scan.ts | High for spelling |
| . | AimState | type | src/input/aim.ts:22 | 413 | src/input/actions.ts | High for spelling |
| ./experimental | EntityComponent | type | src/experimental/components/types.ts:70 | 412 | src/core/ecs.ts + 4 | High for spelling |
| ./experimental | WornClothOptions | type | src/experimental/cloth/worn.ts:129 | 412 | External ./experimental clients | High for spelling |
| ./experimental | applyWetRockAlbedo | value | src/webgpu/water/breakerFoam.ts:218 | 411 | src/experimental/openWaterPro.ts | High for spelling |
| ./experimental | ClothLook | type | src/experimental/cloth/view.ts:19 | 410 | External ./experimental clients | High for spelling |
| ./experimental | LocomotionOptions | type | src/experimental/locomotion.ts:18 | 409 | External ./experimental clients | High for spelling |
| . | SolarEclipseState | type | src/world/eclipses.ts:26 | 408 | src/webgpu/game/gameSky.ts | High for spelling |
| ./experimental | AnimatorView | type | src/animation/animator.ts:44 | 405 | External ./experimental clients | High for spelling |
| ./urban | SurfaceRoadSpec | type | src/world/looseGround.ts:289 | 405 | External ./urban clients | High for spelling |
| ./characters | BalanceEpisodeResult | type | src/physics/dmsBalancePolicy.ts:444 | 404 | External ./characters clients | High for spelling |
| ./experimental | FourWheelForces | type | src/experimental/roadConditions.ts:162 | 403 | External ./experimental clients | High for spelling |
| ./experimental | ImportedModel | type | src/experimental/imports/projectModels.ts:9 | 403 | External ./experimental clients | High for spelling |
| ./experimental | WorldLodSource | type | src/experimental/worldLod.ts:24 | 402 | External ./experimental clients | High for spelling |
| ./webgpu | NightSkySolarEclipse | type | src/webgpu/sky/nightSky.ts:65 | 402 | src/webgpu/game/gameSky.ts | High for spelling |
| ./stylized | BroadcastNodeOptions | type | src/webgpu/stylized/broadcastPost.ts:47 | 401 | External ./stylized clients | High for spelling |
| ./webgpu | ContrailRenderer | type | src/webgpu/sky/contrails.ts:52 | 400 | src/webgpu/game/gameSky.ts | High for spelling |
| ./characters | LimbTarget | type | src/assets/humanoid/pose.ts:16 | 400 | src/assets/humanoid/clips.ts | High for spelling |
| ./webgpu | WaterMeshLike | type | src/webgpu/water/waterMesh.ts:246 | 397 | External ./webgpu clients | High for spelling |
| . | VariableRateShadingOptions | type | src/webgpu/core/distantShading.ts:177 | 396 | External . clients | High for spelling |
| ./webgpu | VariableRateShadingOptions | type | src/webgpu/core/distantShading.ts:177 | 396 | External ./webgpu clients | High for spelling |
| ./webgpu | OceanMeshOptions | type | src/webgpu/water/ocean.ts:72 | 396 | External ./webgpu clients | High for spelling |
| ./experimental | ReactingGroundStats | type | src/webgpu/terrain/reactingGround.ts:135 | 394 | External ./experimental clients | High for spelling |
| . | MixerOptions | type | src/audio/mixer.ts:23 | 392 | External . clients | High for spelling |
| ./experimental | CoverOptions | type | src/ai/navigation/cover.ts:6 | 392 | External ./experimental clients | High for spelling |
| ./experimental | applySubmergedCaustics | value | src/webgpu/water/waterOptics.ts:231 | 391 | src/experimental/openWaterPro.ts | High for spelling |
| ./urban | WorldLightOptions | type | src/world/worldLight.ts:823 | 391 | External ./urban clients | High for spelling |
| ./offline | SHARE_ICON | value | src/offline/installOffer.ts:44 | 391 | External ./offline clients | High for spelling |
| . | StripOptions | type | src/audio/mixer.ts:11 | 389 | External . clients | High for spelling |
| ./experimental | validateLandscape | value | src/experimental/landscape.ts:13 | 387 | src/experimental/scene.ts + 2 | High for spelling |
| ./urban | DEFAULT_DIRECTOR_TIMERS | value | src/ai/pedestrianAI.ts:847 | 387 | External ./urban clients | High for spelling |
| ./urban | RadarRenderState | type | src/ui/radar.ts:52 | 387 | External ./urban clients | High for spelling |
| ./characters | BakedBvhCycle | type | src/physics/dmsBvhDriver.ts:56 | 387 | External ./characters clients | High for spelling |
| ./webgpu | BiomeSpeciesGeometry | type | src/webgpu/foliage/hyperBiomes.ts:664 | 386 | External ./webgpu clients | High for spelling |
| ./webgpu | PbrArrayMaps | type | src/webgpu/terrain/pbrTextures.ts:23 | 384 | src/webgpu/terrain/surface.ts | High for spelling |
| ./urban | RadarTheme | type | src/ui/radar.ts:23 | 384 | External ./urban clients | High for spelling |
| ./experimental | BaySessionMetrics | type | src/experimental/baySession.ts:69 | 383 | External ./experimental clients | High for spelling |
| ./webgpu | FoamPatchInput | type | src/webgpu/water/foamField.ts:25 | 382 | External ./webgpu clients | High for spelling |
| ./experimental | PartSettings | type | src/experimental/imports/modelSetup.ts:58 | 381 | src/experimental/imports/reimport.ts | High for spelling |
| ./experimental | ArchiveHeader | type | src/experimental/worldArchive.ts:62 | 378 | External ./experimental clients | High for spelling |
| ./experimental | CarriedSetting | type | src/experimental/imports/reimport.ts:23 | 378 | External ./experimental clients | High for spelling |
| . | BodyPosition | type | src/world/solarSystem.ts:95 | 377 | src/webgpu/game/gameSky.ts | High for spelling |
| ./experimental | NavMeshTile | type | src/ai/navigation/build.ts:31 | 377 | src/ai/navigation/mesh.ts | High for spelling |
| ./experimental | ArchiveSummary | type | src/experimental/worldArchive.ts:435 | 377 | External ./experimental clients | High for spelling |
| ./experimental | ShelfMaterialOptions | type | src/experimental/materialsShelf/shelfMaterial.ts:41 | 377 | External ./experimental clients | High for spelling |
| . | FrameGapEvidence | type | src/core/frameStats.ts:116 | 374 | External . clients | High for spelling |
| ./webgpu | PbrMaterialMaps | type | src/webgpu/terrain/pbrTextures.ts:14 | 372 | src/webgpu/terrain/surface.ts | High for spelling |
| . | RendererLostCard | type | src/core/rendererRecovery.ts:224 | 370 | External . clients | High for spelling |
| ./urban | DogAgent | type | src/ai/wildlifeAndDogs.ts:123 | 370 | External ./urban clients | High for spelling |
| ./experimental | CLOTH_KINDS | value | src/experimental/cloth/sim.ts:57 | 369 | External ./experimental clients | High for spelling |
| ./experimental | RewindOptions | type | src/experimental/rewind/rewind.ts:17 | 369 | External ./experimental clients | High for spelling |
| . | EffectsTierSettings | type | src/vfx/effects.ts:60 | 367 | External . clients | High for spelling |
| . | SeeThroughUniforms | type | src/render/seeThrough.ts:90 | 367 | External . clients | High for spelling |
| ./experimental | projectAssetKinds | value | src/experimental/projectKinds.ts:154 | 366 | External ./experimental clients | High for spelling |
| ./urban | breachUniformSlots | value | src/world/breachScars.ts:72 | 366 | External ./urban clients | High for spelling |
| ./urban | SightConeConfig | type | src/ai/pedestrianAI.ts:110 | 364 | External ./urban clients | High for spelling |
| ./experimental | PieceHit | type | src/experimental/fracture/brokenPieces.ts:55 | 361 | External ./experimental clients | High for spelling |
| ./characters | GetUpEpisodeSpec | type | src/physics/dmsGetUpPolicy.ts:459 | 360 | External ./characters clients | High for spelling |
| ./urban | ShockEvent | type | src/ai/pedestrianAI.ts:86 | 359 | External ./urban clients | High for spelling |
| ./characters | BalancePolicyScratch | type | src/physics/dmsBalancePolicy.ts:70 | 359 | src/physics/dmsGetUpPolicy.ts | High for spelling |
| ./experimental | BurleySssPostHandle | type | src/experimental/subsurface/burleyPost.ts:26 | 358 | External ./experimental clients | High for spelling |
| ./experimental | ClothBody | type | src/experimental/cloth/sim.ts:35 | 357 | External ./experimental clients | High for spelling |
| ./vehicles | StuntResult | type | src/physics/stunts.ts:21 | 356 | External ./vehicles clients | High for spelling |
| . | BenchmarkScenario | type | src/ui/benchmark.ts:17 | 355 | External . clients | High for spelling |
| . | BlockImpostorBakeOptions | type | src/webgpu/core/meshLod.ts:461 | 355 | External . clients | High for spelling |
| ./experimental | WebRTCRoomOptions | type | src/experimental/net/rooms.ts:89 | 355 | External ./experimental clients | High for spelling |
| ./webgpu | BlockImpostorBakeOptions | type | src/webgpu/core/meshLod.ts:461 | 355 | External ./webgpu clients | High for spelling |
| . | BenchRun | type | src/core/benchRunner.ts:42 | 354 | src/webgpu/game/benchmark.ts | High for spelling |
| ./webgpu | BiomeStats | type | src/webgpu/foliage/hyperBiomes.ts:93 | 354 | External ./webgpu clients | High for spelling |
| ./experimental | ReferenceState | type | src/experimental/projectManifest.ts:158 | 353 | External ./experimental clients | High for spelling |
| . | BenchRunnerOptions | type | src/core/benchRunner.ts:75 | 352 | External . clients | High for spelling |
| ./experimental | WornCapsuleCollider | type | src/experimental/cloth/worn.ts:17 | 352 | External ./experimental clients | High for spelling |
| ./characters | DmsScenarioRun | type | src/physics/dmsBatch.ts:35 | 352 | External ./characters clients | High for spelling |
| . | BudgetSample | type | src/core/gpuGovernor.ts:17 | 351 | External . clients | High for spelling |
| ./experimental | StateTapeOptions | type | src/experimental/rewind/stateTape.ts:8 | 350 | src/experimental/rewind/rewind.ts | High for spelling |
| . | InstanceLodLevel | type | src/webgpu/core/meshLod.ts:29 | 349 | External . clients | High for spelling |
| ./experimental | ModelExtras | type | src/experimental/imports/buildModel.ts:38 | 349 | src/experimental/imports/loadedModel.ts | High for spelling |
| ./experimental | ClothSave | type | src/experimental/cloth/sim.ts:164 | 349 | External ./experimental clients | High for spelling |
| ./webgpu | InstanceLodLevel | type | src/webgpu/core/meshLod.ts:29 | 349 | External ./webgpu clients | High for spelling |
| ./urban | MAP_ROAD_WET | value | src/world/cityShading.ts:53 | 349 | src/world/cityMap.ts | High for spelling |
| ./characters | HumanoidRagdollSegment | type | src/assets/humanoid/rig.ts:240 | 349 | External ./characters clients | High for spelling |
| . | SettingsStoreOptions | type | src/ui/settingsSheet.ts:15 | 348 | External . clients | High for spelling |
| ./characters | DEFAULT_DMS_CONFIG | value | src/physics/dmsSupervisor.ts:227 | 347 | External ./characters clients | High for spelling |
| ./webgpu | HyperForest | type | src/webgpu/foliage/hyperTrees.ts:1237 | 346 | External ./webgpu clients | High for spelling |
| ./urban | GRID_ROAD_WET | value | src/world/cityShading.ts:72 | 346 | src/world/city.ts | High for spelling |
| ./urban | NetworkEdgeInput | type | src/ai/roadGraph.ts:58 | 345 | src/world/cityMap.ts | High for spelling |
| ./experimental | SensesState | type | src/ai/navigation/senses.ts:123 | 344 | External ./experimental clients | High for spelling |
| ./webgpu | SubRectViewport | type | src/webgpu/core/motionDetail.ts:158 | 344 | External ./webgpu clients | High for spelling |
| . | ParticleBurstOptions | type | src/vfx/particles.ts:55 | 343 | External . clients | High for spelling |
| . | ShadowBox | type | src/world/sunShadow.ts:33 | 343 | External . clients | High for spelling |
| ./experimental | ReplicationPlayer | type | src/experimental/net/server.ts:14 | 343 | External ./experimental clients | High for spelling |
| ./webgpu | LookAheadWorkItem | type | src/webgpu/core/motionDetail.ts:37 | 342 | External ./webgpu clients | High for spelling |
| ./webgpu | FoamFieldOptions | type | src/webgpu/water/foamField.ts:13 | 342 | External ./webgpu clients | High for spelling |
| . | HitchAggregate | type | src/core/frameStats.ts:285 | 341 | External . clients | High for spelling |
| ./urban | standingPosition | value | src/world/worldLift.ts:468 | 340 | src/world/worldLight.ts | High for spelling |
| ./experimental | BehaviorNodeView | type | src/ai/navigation/tree.ts:21 | 339 | External ./experimental clients | High for spelling |
| ./webgpu | StandaloneHyperTreeMaterialHandle | type | src/webgpu/foliage/hyperTrees.ts:1300 | 338 | External ./webgpu clients | High for spelling |
| ./characters | GrabMessage | type | src/physics/dmsSupervisor.ts:149 | 338 | External ./characters clients | High for spelling |
| ./characters | TinyMlpSpec | type | src/physics/dmsLearnedPolicy.ts:50 | 338 | src/physics/dmsBalancePolicy.ts + 2 | High for spelling |
| . | MeteorSpawnerOptions | type | src/world/meteors.ts:132 | 336 | External . clients | High for spelling |
| ./characters | DmsPresetDef | type | src/physics/dmsPresets.ts:88 | 335 | External ./characters clients | High for spelling |
| ./urban | InteriorRoomResult | type | src/world/interiorRoom.ts:66 | 334 | External ./urban clients | High for spelling |
| ./urban | RADAR_THEME | value | src/ui/radar.ts:39 | 334 | External ./urban clients | High for spelling |
| . | EventDirectorOptions | type | src/world/eventDirector.ts:52 | 333 | External . clients | High for spelling |
| ./experimental | SplatLamp | type | src/experimental/splats/splats.ts:36 | 332 | External ./experimental clients | High for spelling |
| ./urban | BreachSlotsOut | type | src/world/breachScars.ts:61 | 332 | External ./urban clients | High for spelling |
| ./experimental | AnimBone | type | src/animation/pose.ts:121 | 331 | External ./experimental clients | High for spelling |
| ./experimental | StrandSpot | type | src/experimental/fur/light.ts:9 | 331 | src/experimental/fur/materials.ts | High for spelling |
| . | FollowBand | type | src/audio/equalizer.ts:24 | 330 | External . clients | High for spelling |
| ./webgpu | EclipseOverride | type | src/webgpu/game/gameSky.ts:61 | 330 | External ./webgpu clients | High for spelling |
| ./urban | StreetWearInputs | type | src/world/streetWear.ts:82 | 329 | External ./urban clients | High for spelling |
| ./characters | HumanoidFootKey | type | src/assets/humanoid/moves.ts:60 | 329 | External ./characters clients | High for spelling |
| ./characters | HumanoidClipOptions | type | src/assets/humanoid/clips.ts:28 | 329 | External ./characters clients | High for spelling |
| . | FoliageOptions | type | src/world/foliage.ts:29 | 328 | External . clients | High for spelling |
| . | WaterDisturbersOptions | type | src/webgpu/water/disturbers.ts:53 | 327 | External . clients | High for spelling |
| ./webgpu | WaterDisturbersOptions | type | src/webgpu/water/disturbers.ts:53 | 327 | External ./webgpu clients | High for spelling |
| ./urban | PedLootTable | type | src/ai/sidewalks.ts:49 | 327 | External ./urban clients | High for spelling |
| ./characters | DmsTunableSpec | type | src/physics/dmsTune.ts:10 | 326 | src/physics/dmsSupervisor.ts | High for spelling |
| ./experimental | GroundOptions | type | src/experimental/splats/ground.ts:105 | 325 | src/experimental/splats/scan.ts | High for spelling |
| ./experimental | SolidOptions | type | src/experimental/splats/solid.ts:7 | 325 | External ./experimental clients | High for spelling |
| . | EventTrack | type | src/world/eventDirector.ts:42 | 324 | External . clients | High for spelling |
| ./experimental | RopeLook | type | src/experimental/ropes/view.ts:19 | 323 | External ./experimental clients | High for spelling |
| ./stylized | ReflectionPlane | type | src/webgpu/stylized/stylizedShaders.ts:285 | 323 | External ./stylized clients | High for spelling |
| ./offline | ScreenSize | type | src/offline/homeScreen.ts:33 | 320 | External ./offline clients | High for spelling |
| ./urban | DecisionRule | type | src/ai/pedestrianAI.ts:450 | 317 | External ./urban clients | High for spelling |
| ./characters | HybridTrackingTelemetry | type | src/physics/dmsHybridTracking.ts:262 | 316 | External ./characters clients | High for spelling |
| ./webgpu | WorldQueryOptions | type | src/webgpu/core/world.ts:179 | 315 | External ./webgpu clients | High for spelling |
| . | EndRunSummary | type | src/ui/hudScreens.ts:319 | 312 | External . clients | High for spelling |
| ./experimental | BuiltModel | type | src/experimental/imports/buildModel.ts:46 | 312 | src/experimental/imports/projectModels.ts | High for spelling |
| ./experimental | NavAgentsState | type | src/ai/navigation/agents.ts:169 | 311 | External ./experimental clients | High for spelling |
| ./webgpu | RainbowChanceOptions | type | src/webgpu/sky/rainbow.ts:28 | 311 | External ./webgpu clients | High for spelling |
| ./vehicles | RoadGround | type | src/physics/roadVehicle.ts:89 | 311 | External ./vehicles clients | High for spelling |
| ./characters | DmsRealismMetricId | type | src/physics/dmsRealism.ts:30 | 311 | External ./characters clients | High for spelling |
| ./webgpu | LookAheadCameraState | type | src/webgpu/core/motionDetail.ts:25 | 310 | External ./webgpu clients | High for spelling |
| . | LateLayerExtra | type | src/vfx/effects.ts:95 | 309 | src/experimental/fireVolume/fireVolume.ts + 1 | High for spelling |
| ./experimental | PartRecord | type | src/experimental/imports/modelSetup.ts:21 | 308 | src/experimental/imports/reimport.ts | High for spelling |
| ./characters | WalkEpisodeResult | type | src/physics/dmsWalkPolicy.ts:380 | 308 | External ./characters clients | High for spelling |
| ./characters | HandGuard | type | src/assets/humanoid/keepHandsOut.ts:42 | 308 | External ./characters clients | High for spelling |
| ./webgpu | StrikeOptions | type | src/webgpu/sky/lightning.ts:43 | 307 | External ./webgpu clients | High for spelling |
| . | DirectionalState | type | src/input/pointSteering.ts:30 | 305 | External . clients | High for spelling |
| ./characters | DEFAULT_ENVIRONMENT_REACTION_CONFIG | value | src/physics/environmentReaction.ts:56 | 305 | External ./characters clients | High for spelling |
| ./experimental | BehaviorTreeView | type | src/ai/navigation/tree.ts:33 | 302 | External ./experimental clients | High for spelling |
| ./experimental | playableBox | value | src/ui/hudLayout.ts:75 | 301 | External ./experimental clients | High for spelling |
| ./experimental | PhysicsFilter | type | src/physics/world/types.ts:152 | 300 | src/physics/world/base.ts + 1 | High for spelling |
| ./webgpu | PerfRecordingSummary | type | src/webgpu/core/perfRecording.ts:41 | 300 | External ./webgpu clients | High for spelling |
| ./experimental | GlbMaterialMetadata | type | src/experimental/assetMetadata.ts:15 | 297 | External ./experimental clients | High for spelling |
| ./urban | DestructionStats | type | src/vfx/destruction.ts:76 | 297 | External ./urban clients | High for spelling |
| . | SweepSettings | type | src/audio/effects.ts:580 | 295 | External . clients | High for spelling |
| ./experimental | TileEntry | type | src/experimental/worldTiles.ts:60 | 295 | External ./experimental clients | High for spelling |
| ./vehicles | RoadSoundOptions | type | src/audio/roadSound.ts:79 | 294 | External ./vehicles clients | High for spelling |
| ./characters | BvhDriverClipSpec | type | src/physics/dmsBvhDriver.ts:45 | 294 | External ./characters clients | High for spelling |
| . | EngineProfilerOptions | type | src/ui/profiler.ts:13 | 293 | External . clients | High for spelling |
| ./webgpu | BakedLightFile | type | src/webgpu/lighting/lightBaker.ts:100 | 293 | src/webgpu/lighting/bakedLight.ts | High for spelling |
| . | DEFAULT_NAV_KEYS | value | src/input/actions.ts:224 | 292 | External . clients | High for spelling |
| ./experimental | GlbDependencyMetadata | type | src/experimental/assetMetadata.ts:38 | 292 | External ./experimental clients | High for spelling |
| . | ShaderCacheHold | type | src/webgpu/game/worldSwap.ts:40 | 291 | External . clients | High for spelling |
| . | PuddlePatchyOptions | type | src/world/puddles.ts:97 | 291 | External . clients | High for spelling |
| ./experimental | SceneAckMessage | type | src/experimental/replication.ts:37 | 291 | External ./experimental clients | High for spelling |
| ./webgpu | ShaderCacheHold | type | src/webgpu/game/worldSwap.ts:40 | 291 | External ./webgpu clients | High for spelling |
| . | LeadTone | type | src/audio/musicTypes.ts:28 | 290 | src/audio/musicEngine.ts + 1 | High for spelling |
| ./characters | HelperBudgetOptions | type | src/assets/humanoid/helpers.ts:438 | 290 | External ./characters clients | High for spelling |
| ./characters | ShotRelaxMessage | type | src/physics/dmsSupervisor.ts:244 | 289 | External ./characters clients | High for spelling |
| . | HapticsOptions | type | src/input/haptics.ts:23 | 287 | External . clients | High for spelling |
| ./characters | LearnedStyleParams | type | src/physics/dmsLearnedPolicy.ts:401 | 287 | External ./characters clients | High for spelling |
| ./characters | DmsRegression | type | src/physics/dmsBatch.ts:482 | 284 | External ./characters clients | High for spelling |
| ./vehicles | CarPartDebrisOptions | type | src/vfx/carDebris.ts:44 | 283 | External ./vehicles clients | High for spelling |
| ./webgpu | FoliageTileTextures | type | src/webgpu/foliage/foliageTiles.ts:445 | 281 | src/webgpu/foliage/foliageField.ts | High for spelling |
| . | PointSpriteOptions | type | src/vfx/particles.ts:437 | 280 | External . clients | High for spelling |
| ./urban | BuildingBox | type | src/world/facadeRooms.ts:32 | 279 | src/experimental/buildings/layout.ts + 1 | High for spelling |
| . | TransientOptions | type | src/audio/dynamics.ts:270 | 278 | External . clients | High for spelling |
| ./urban | NetworkNodeInput | type | src/ai/roadGraph.ts:47 | 278 | src/world/cityMap.ts | High for spelling |
| ./characters | HumanoidHelperRig | type | src/assets/humanoid/helpers.ts:28 | 278 | src/assets/humanoid/rig.ts | High for spelling |
| . | DebrisBurstOptions | type | src/physics/debris.ts:20 | 274 | External . clients | High for spelling |
| ./webgpu | HyperTreeLodWeights | type | src/webgpu/foliage/hyperTrees.ts:51 | 274 | External ./webgpu clients | High for spelling |
| ./webgpu | HyperSpeciesGeometry | type | src/webgpu/foliage/hyperTrees.ts:397 | 274 | External ./webgpu clients | High for spelling |
| ./characters | TinyMlpLayerSpec | type | src/physics/dmsLearnedPolicy.ts:40 | 273 | External ./characters clients | High for spelling |
| . | RingSpot | type | src/world/natureBackdrop.ts:62 | 271 | External . clients | High for spelling |
| ./experimental | WornStrandHandle | type | src/experimental/cloth/worn.ts:119 | 271 | External ./experimental clients | High for spelling |
| ./experimental | BehaviorTreeState | type | src/ai/navigation/tree.ts:44 | 270 | External ./experimental clients | High for spelling |
| . | FxLighting | type | src/vfx/fxParticles.ts:98 | 268 | External . clients | High for spelling |
| ./experimental | BayPoseMessage | type | src/experimental/baySession.ts:34 | 268 | External ./experimental clients | High for spelling |
| ./characters | DEFAULT_ANTICIPATION_CONFIG | value | src/physics/dmsAnticipation.ts:79 | 268 | src/physics/dmsSupervisor.ts | High for spelling |
| ./experimental | KelvinBoatInput | type | src/webgpu/water/kelvinWake.ts:18 | 266 | src/experimental/openWaterPro.ts | High for spelling |
| . | ClusteredLightingFeatureOptions | type | src/webgpu/lighting/clusteredLights.ts:123 | 264 | External . clients | High for spelling |
| ./experimental | LocalWeatherSample | type | src/experimental/weatherZones.ts:33 | 264 | External ./experimental clients | High for spelling |
| ./experimental | ROPE_KINDS | value | src/experimental/ropes/sim.ts:41 | 264 | External ./experimental clients | High for spelling |
| ./webgpu | SlotTypes | type | src/webgpu/core/shaderfx.ts:52 | 264 | External ./webgpu clients | High for spelling |
| ./webgpu | ClusteredLightingFeatureOptions | type | src/webgpu/lighting/clusteredLights.ts:123 | 264 | External ./webgpu clients | High for spelling |
| ./urban | BreachSite | type | src/vfx/rubble.ts:137 | 264 | External ./urban clients | High for spelling |
| ./vehicles | RampRect | type | src/physics/ramps.ts:79 | 264 | External ./vehicles clients | High for spelling |
| ./experimental | ReplicaOptions | type | src/experimental/replication.ts:101 | 262 | External ./experimental clients | High for spelling |
| ./experimental | PROJECT_FOLDERS | value | src/experimental/projectManifest.ts:38 | 262 | src/experimental/projectArchive.ts | High for spelling |
| ./characters | DmsPresetResult | type | src/physics/dmsPresets.ts:165 | 262 | External ./characters clients | High for spelling |
| ./webgpu | BiomeTextureLibrary | type | src/webgpu/foliage/hyperBiomes.ts:37 | 261 | External ./webgpu clients | High for spelling |
| ./webgpu | MotionTileRates | type | src/webgpu/core/motionDetail.ts:255 | 260 | External ./webgpu clients | High for spelling |
| ./urban | MountainReliefData | type | src/world/mountainRelief.ts:29 | 260 | External ./urban clients | High for spelling |
| ./characters | DEFAULT_WALK_SCAFFOLD | value | src/physics/dmsWalkPolicy.ts:84 | 260 | External ./characters clients | High for spelling |
| ./experimental | ReceiveResult | type | src/experimental/replication.ts:91 | 259 | External ./experimental clients | High for spelling |
| ./experimental | MaterialLook | type | src/experimental/imports/modelSetup.ts:39 | 257 | src/experimental/imports/reimport.ts | High for spelling |
| . | SaveStoreOptions | type | src/core/storage.ts:36 | 256 | External . clients | High for spelling |
| . | StereoWidthSettings | type | src/audio/effects.ts:544 | 255 | External . clients | High for spelling |
| . | PauseButtonSpec | type | src/ui/screens.ts:94 | 255 | External . clients | High for spelling |
| . | PadButtonBinding | type | src/input/actions.ts:115 | 255 | External . clients | High for spelling |
| ./experimental | AnimCharacterOptions | type | src/animation/character.ts:53 | 255 | External ./experimental clients | High for spelling |
| ./characters | DmsRealismOptions | type | src/physics/dmsRealism.ts:140 | 255 | External ./characters clients | High for spelling |
| ./experimental | PhysicsStats | type | src/physics/world/types.ts:291 | 254 | src/physics/world/base.ts | High for spelling |
| ./experimental | ListeningMixOptions | type | src/audio/listening/listeningMix.ts:81 | 254 | External ./experimental clients | High for spelling |
| ./vehicles | VehicleReplayResult | type | src/kits/vehicles/vehicleReplay.ts:49 | 254 | External ./vehicles clients | High for spelling |
| ./experimental | RopeSave | type | src/experimental/ropes/sim.ts:83 | 253 | External ./experimental clients | High for spelling |
| ./webgpu | CloudTypeLook | type | src/webgpu/sky/clouds.ts:647 | 253 | External ./webgpu clients | High for spelling |
| ./urban | WallAhead | type | src/world/breaches.ts:521 | 253 | External ./urban clients | High for spelling |
| ./characters | PointArmMessage | type | src/physics/dmsExtendedBehaviors.ts:527 | 253 | src/physics/dmsSupervisor.ts | High for spelling |
| ./characters | LoftOptions | type | src/assets/humanoid/shapes.ts:24 | 252 | External ./characters clients | High for spelling |
| ./webgpu | bakeSceneHash | value | src/webgpu/lighting/lightBaker.ts:426 | 251 | External ./webgpu clients | High for spelling |
| ./characters | CharacterFaceOptions | type | src/assets/characterBatch.ts:604 | 251 | External ./characters clients | High for spelling |
| . | RingLayout | type | src/world/natureBackdrop.ts:75 | 250 | External . clients | High for spelling |
| . | TremoloSettings | type | src/audio/effects.ts:370 | 250 | External . clients | High for spelling |
| ./experimental | GlbStats | type | src/experimental/imports/assetPipeline.ts:30 | 250 | External ./experimental clients | High for spelling |
| ./webgpu | HyperForestStats | type | src/webgpu/foliage/hyperTrees.ts:1225 | 250 | External ./webgpu clients | High for spelling |
| . | SoundClip | type | src/audio/soundPack.ts:11 | 249 | External . clients | High for spelling |
| . | CometPosition | type | src/world/solarSystem.ts:200 | 249 | src/webgpu/game/gameSky.ts | High for spelling |
| ./urban | LiftedGroundOptions | type | src/world/worldLift.ts:579 | 249 | External ./urban clients | High for spelling |
| ./urban | SidewalkSegment | type | src/ai/sidewalks.ts:178 | 249 | External ./urban clients | High for spelling |
| ./combat | PlayerHealthHooks | type | src/combat/playerHealth.ts:68 | 249 | External ./combat clients | High for spelling |
| . | TerrainPalette | type | src/world/terrain.ts:37 | 248 | External . clients | High for spelling |
| ./experimental | CoverPlace | type | src/ai/navigation/cover.ts:17 | 248 | External ./experimental clients | High for spelling |
| ./experimental | DebrisShard | type | src/experimental/debris.ts:3 | 247 | External ./experimental clients | High for spelling |
| . | EdgeProjection | type | src/core/overheadCamera.ts:54 | 245 | External . clients | High for spelling |
| ./webgpu | HedgeSpot | type | src/webgpu/foliage/hyperUndergrowth.ts:42 | 245 | External ./webgpu clients | High for spelling |
| ./characters | DEFAULT_BVH_DRIVER_CONFIG | value | src/physics/dmsBvhDriver.ts:91 | 245 | External ./characters clients | High for spelling |
| ./experimental | NavAgentsOptions | type | src/ai/navigation/agents.ts:21 | 241 | External ./experimental clients | High for spelling |
| ./urban | DeferredHeadlightOptions | type | src/world/worldLight.ts:785 | 240 | External ./urban clients | High for spelling |
| ./experimental | ProjectWrite | type | src/experimental/projectStore.ts:50 | 238 | src/experimental/projectBrowser.ts | High for spelling |
| ./urban | RuralField | type | src/world/looseGround.ts:134 | 237 | External ./urban clients | High for spelling |
| . | ScoreBar | type | src/audio/musicEngine.ts:62 | 236 | External . clients | High for spelling |
| ./experimental | textureRefsEqual | value | src/experimental/materials.ts:128 | 236 | External ./experimental clients | High for spelling |
| ./webgpu | SilhouetteRim | type | src/webgpu/materials/surfaceFx.ts:39 | 236 | External ./webgpu clients | High for spelling |
| ./experimental | SoundRingOptions | type | src/audio/listening/soundRing.ts:8 | 235 | External ./experimental clients | High for spelling |
| ./experimental | ProjectFiles | type | src/experimental/projectFiles.ts:26 | 234 | External ./experimental clients | High for spelling |
| ./webgpu | FoliageAtlasSet | type | src/webgpu/foliage/hyperTextures.ts:28 | 234 | src/webgpu/foliage/hyperBiomes.ts | High for spelling |
| ./urban | LampStreakUniforms | type | src/world/lampStreaks.ts:225 | 234 | External ./urban clients | High for spelling |
| ./stylized | BroadcastUniforms | type | src/webgpu/stylized/broadcastPost.ts:57 | 234 | External ./stylized clients | High for spelling |
| ./experimental | NavAgentSpec | type | src/ai/navigation/agents.ts:12 | 233 | External ./experimental clients | High for spelling |
| ./experimental | WheelRoad | type | src/experimental/wheelDynamics.ts:12 | 232 | External ./experimental clients | High for spelling |
| ./webgpu | PerfFrameSample | type | src/webgpu/core/perfRecording.ts:12 | 232 | External ./webgpu clients | High for spelling |
| ./urban | WorldMapRenderInput | type | src/ui/worldMap.ts:54 | 232 | External ./urban clients | High for spelling |
| ./experimental | PhysicsHitEvent | type | src/physics/world/types.ts:195 | 231 | src/physics/world/base.ts | High for spelling |
| ./experimental | SpzOptions | type | src/experimental/splats/formats.ts:389 | 231 | External ./experimental clients | High for spelling |
| ./urban | PedPerceptionTarget | type | src/ai/pedestrianAI.ts:100 | 231 | External ./urban clients | High for spelling |
| ./experimental | HouseLayout | type | src/experimental/buildings/layout.ts:21 | 230 | src/experimental/buildings/cottage.ts + 2 | High for spelling |
| ./experimental | SoundSign | type | src/audio/listening/listeningMix.ts:70 | 230 | src/audio/listening/soundRing.ts | High for spelling |
| ./webgpu | StrikeInfo | type | src/webgpu/sky/lightning.ts:35 | 229 | External ./webgpu clients | High for spelling |
| ./webgpu | HyperUndergrowthStats | type | src/webgpu/foliage/hyperUndergrowth.ts:78 | 229 | External ./webgpu clients | High for spelling |
| . | DeterminismAuditResult | type | src/webgpu/core/shaderCache.ts:38 | 228 | External . clients | High for spelling |
| ./experimental | RoadPlaceNow | type | src/experimental/roads/places.ts:32 | 228 | External ./experimental clients | High for spelling |
| ./webgpu | DeterminismAuditResult | type | src/webgpu/core/shaderCache.ts:38 | 228 | External ./webgpu clients | High for spelling |
| ./experimental | AssetBudget | type | src/experimental/imports/assetPipeline.ts:12 | 227 | External ./experimental clients | High for spelling |
| ./webgpu | StormWeather | type | src/webgpu/sky/stormWeather.ts:5 | 227 | src/webgpu/game/gameSky.ts + 1 | High for spelling |
| ./webgpu | CloudFormationOptions | type | src/webgpu/sky/formation.ts:52 | 227 | src/webgpu/sky/stormFront.ts | High for spelling |
| ./characters | HelperDistanceCandidate | type | src/assets/humanoid/helpers.ts:431 | 227 | External ./characters clients | High for spelling |
| ./experimental | TileWaypointResult | type | src/experimental/panel.ts:197 | 225 | External ./experimental clients | High for spelling |
| ./experimental | SplatLimits | type | src/experimental/splats/splats.ts:20 | 225 | External ./experimental clients | High for spelling |
| . | TuningRegistryOptions | type | src/input/tuning.ts:46 | 224 | External . clients | High for spelling |
| ./urban | LampFieldGrid | type | src/world/lampStreaks.ts:40 | 223 | External ./urban clients | High for spelling |
| ./vehicles | AutopilotStepInput | type | src/ai/autopilot.ts:25 | 223 | External ./vehicles clients | High for spelling |
| . | GpuGovernorStats | type | src/core/gpuGovernor.ts:74 | 222 | External . clients | High for spelling |
| . | ColdOpenStepResult | type | src/core/storyState.ts:111 | 222 | External . clients | High for spelling |
| ./urban | Flyer | type | src/vfx/knockFx.ts:38 | 222 | External ./urban clients | High for spelling |
| ./characters | GetUpEpisodeResult | type | src/physics/dmsGetUpPolicy.ts:468 | 222 | External ./characters clients | High for spelling |
| . | DriveSettings | type | src/audio/effects.ts:407 | 220 | External . clients | High for spelling |
| ./experimental | SplatsOptions | type | src/experimental/splats/splats.ts:66 | 218 | External ./experimental clients | High for spelling |
| . | CloneModelOptions | type | src/assets/gltfLibrary.ts:26 | 217 | External . clients | High for spelling |
| ./experimental | PhysicsJointState | type | src/physics/world/types.ts:145 | 217 | src/physics/world/base.ts | High for spelling |
| . | STEAM_TINTS | value | src/world/worldEffects.ts:111 | 216 | External . clients | High for spelling |
| ./experimental | InstanceEntity | type | src/experimental/components/document.ts:49 | 216 | src/experimental/components/edit.ts + 1 | High for spelling |
| ./experimental | ReplicationConnection | type | src/experimental/net/server.ts:61 | 215 | External ./experimental clients | High for spelling |
| ./characters | BulletExtraConfig | type | src/physics/dmsSupervisor.ts:520 | 215 | External ./characters clients | High for spelling |
| ./characters | InjuredArmConfig | type | src/physics/dmsSupervisor.ts:555 | 215 | External ./characters clients | High for spelling |
| . | ChordSymbol | type | src/audio/chords.ts:29 | 214 | src/audio/songSheet.ts | High for spelling |
| ./experimental | PlainEntity | type | src/experimental/components/document.ts:41 | 213 | External ./experimental clients | High for spelling |
| ./experimental | RopeViewOptions | type | src/experimental/ropes/view.ts:27 | 213 | External ./experimental clients | High for spelling |
| ./urban | CrowdPlayerTarget | type | src/ai/sidewalks.ts:867 | 212 | External ./urban clients | High for spelling |
| ./experimental | SceneBaselineMessage | type | src/experimental/replication.ts:6 | 209 | External ./experimental clients | High for spelling |
| ./characters | DEFAULT_HYBRID_TRACKER_CONFIG | value | src/physics/dmsHybridTracking.ts:127 | 209 | External ./characters clients | High for spelling |
| . | SimplifyOptions | type | src/webgpu/core/meshLod.ts:21 | 208 | External . clients | High for spelling |
| ./webgpu | SimplifyOptions | type | src/webgpu/core/meshLod.ts:21 | 208 | External ./webgpu clients | High for spelling |
| . | AnimEventDef | type | src/animation/stateMachine.ts:12 | 207 | External . clients | High for spelling |
| . | BenchmarkRow | type | src/ui/benchmark.ts:28 | 207 | External . clients | High for spelling |
| . | ClusteredLightingStats | type | src/webgpu/lighting/clusteredLights.ts:114 | 206 | External . clients | High for spelling |
| ./experimental | ProjectBuild | type | src/experimental/projectManifest.ts:87 | 206 | src/experimental/projectStore.ts | High for spelling |
| ./webgpu | ClusteredLightingStats | type | src/webgpu/lighting/clusteredLights.ts:114 | 206 | External ./webgpu clients | High for spelling |
| ./urban | CrowdWalker | type | src/ai/crowdNavigation.ts:12 | 206 | External ./urban clients | High for spelling |
| . | TapeSettings | type | src/audio/effects.ts:457 | 205 | External . clients | High for spelling |
| ./experimental | ImportReport | type | src/experimental/worldArchive.ts:603 | 205 | External ./experimental clients | High for spelling |
| ./experimental | PartChange | type | src/experimental/imports/reimport.ts:14 | 205 | External ./experimental clients | High for spelling |
| . | AnimStateOptions | type | src/animation/stateMachine.ts:19 | 204 | External . clients | High for spelling |
| . | ThreeBandsOptions | type | src/audio/dynamics.ts:291 | 204 | External . clients | High for spelling |
| ./webgpu | BiomeTreeSpot | type | src/webgpu/foliage/hyperBiomes.ts:48 | 204 | External ./webgpu clients | High for spelling |
| ./characters | RagdollHingeLimit | type | src/physics/activeRagdoll.ts:123 | 204 | External ./characters clients | High for spelling |
| ./characters | EnvironmentReactionGeometry | type | src/physics/environmentReaction.ts:25 | 203 | External ./characters clients | High for spelling |
| . | RaycastHit3D | type | src/physics/collision.ts:170 | 202 | src/combat/weapons.ts | High for spelling |
| ./experimental | PhysicsDebugOptions | type | src/physics/world/debugView.ts:6 | 201 | External ./experimental clients | High for spelling |
| ./webgpu | LookAheadPriority | type | src/webgpu/core/motionDetail.ts:49 | 200 | External ./webgpu clients | High for spelling |
| ./characters | DmsRealismRegression | type | src/physics/dmsRealism.ts:600 | 200 | External ./characters clients | High for spelling |
| ./experimental | PhysicsHit | type | src/physics/world/types.ts:162 | 199 | src/physics/world/base.ts + 1 | High for spelling |
| ./experimental | StreamLimits | type | src/experimental/streaming.ts:14 | 199 | External ./experimental clients | High for spelling |
| ./characters | DmsActiveSpan | type | src/physics/dmsRecorder.ts:33 | 199 | External ./characters clients | High for spelling |
| ./experimental | PhysicsJointMotor | type | src/physics/world/types.ts:101 | 197 | src/physics/world/base.ts + 1 | High for spelling |
| ./experimental | PartQuestion | type | src/experimental/imports/reimport.ts:34 | 197 | External ./experimental clients | High for spelling |
| ./experimental | parseTileKey | value | src/experimental/worldTiles.ts:41 | 196 | External ./experimental clients | High for spelling |
| ./urban | HighwayPlayer | type | src/ai/highway.ts:98 | 196 | External ./urban clients | High for spelling |
| ./vehicles | EngineReadout | type | src/audio/carSound.ts:267 | 196 | External ./vehicles clients | High for spelling |
| ./experimental | PhysicsContact | type | src/physics/world/types.ts:179 | 194 | src/physics/world/base.ts | High for spelling |
| ./characters | CharacterTemplateInput | type | src/assets/characterBatch.ts:641 | 194 | External ./characters clients | High for spelling |
| . | ClassicPedalLayout | type | src/ui/touchControls.ts:96 | 192 | External . clients | High for spelling |
| ./experimental | newEntityId | value | src/experimental/components/document.ts:66 | 192 | src/experimental/components/edit.ts | High for spelling |
| ./webgpu | NightSkyComet | type | src/webgpu/sky/nightSky.ts:55 | 192 | src/webgpu/game/gameSky.ts | High for spelling |
| ./characters | WindmillMessage | type | src/physics/dmsExtendedBehaviors.ts:832 | 191 | src/physics/dmsSupervisor.ts | High for spelling |
| ./experimental | RoomSignalMessage | type | src/experimental/net/rooms.ts:27 | 190 | External ./experimental clients | High for spelling |
| ./experimental | directorText | value | src/experimental/director.ts:32 | 189 | External ./experimental clients | High for spelling |
| . | ClusteredTierBudget | type | src/webgpu/lighting/clusteredLights.ts:80 | 188 | External . clients | High for spelling |
| ./experimental | ContactMarker | type | src/experimental/locomotion.ts:11 | 188 | External ./experimental clients | High for spelling |
| ./webgpu | ClusteredTierBudget | type | src/webgpu/lighting/clusteredLights.ts:80 | 188 | External ./webgpu clients | High for spelling |
| ./urban | CityBuilderOptions | type | src/world/city.ts:16 | 188 | External ./urban clients | High for spelling |
| . | ReverbOptions | type | src/audio/effects.ts:114 | 187 | External . clients | High for spelling |
| . | Knob | type | src/audio/soundDesk.ts:40 | 187 | src/input/virtualController.ts | High for spelling |
| . | WantedEventKind | type | src/ui/hudScreens.ts:38 | 187 | External . clients | High for spelling |
| ./experimental | ProjectDependency | type | src/experimental/projectManifest.ts:180 | 186 | src/experimental/projectStore.ts | High for spelling |
| ./urban | WallLayout | type | src/world/facadeRooms.ts:71 | 186 | External ./urban clients | High for spelling |
| ./characters | DEFAULT_ARTICULATED_CONFIG | value | src/physics/articulatedBody.ts:295 | 186 | External ./characters clients | High for spelling |
| ./webgpu | BakeProbeGridSpec | type | src/webgpu/lighting/lightBaker.ts:55 | 184 | External ./webgpu clients | High for spelling |
| ./characters | ClimbStyle | type | src/assets/humanoid/climb.ts:40 | 184 | External ./characters clients | High for spelling |
| ./experimental | GlbAnimationMetadata | type | src/experimental/assetMetadata.ts:28 | 183 | External ./experimental clients | High for spelling |
| . | ChorusSettings | type | src/audio/effects.ts:288 | 181 | External . clients | High for spelling |
| . | CompileEvent | type | src/webgpu/core/perfProbe.ts:98 | 181 | src/webgpu/core/perfRecording.ts | High for spelling |
| ./experimental | RigidFragment | type | src/experimental/rigidFragments.ts:13 | 181 | External ./experimental clients | High for spelling |
| ./webgpu | MotionTileSummary | type | src/webgpu/core/motionDetail.ts:264 | 181 | External ./webgpu clients | High for spelling |
| ./webgpu | CompileEvent | type | src/webgpu/core/perfProbe.ts:98 | 181 | src/webgpu/core/perfRecording.ts | High for spelling |
| ./characters | PlayRecipeMessage | type | src/physics/dmsRecipe.ts:98 | 181 | src/physics/dmsSupervisor.ts | High for spelling |
| ./characters | FaceTarget | type | src/assets/humanoid/faceMotion.ts:33 | 180 | src/kits/characters/faceTake.ts | High for spelling |
| ./webgpu | CloudPresetConfig | type | src/webgpu/sky/clouds.ts:90 | 179 | External ./webgpu clients | High for spelling |
| . | BlockImpostorAtlas | type | src/webgpu/core/meshLod.ts:470 | 178 | External . clients | High for spelling |
| ./experimental | TownTraveller | type | src/experimental/townTraffic.ts:126 | 178 | External ./experimental clients | High for spelling |
| ./webgpu | BlockImpostorAtlas | type | src/webgpu/core/meshLod.ts:470 | 178 | External ./webgpu clients | High for spelling |
| ./characters | DEFAULT_CONDITION_CONFIG | value | src/physics/dmsCondition.ts:86 | 178 | External ./characters clients | High for spelling |
| . | ViewModelUpdateInput | type | src/ui/viewmodel.ts:24 | 177 | External . clients | High for spelling |
| ./experimental | ProjectMerge | type | src/experimental/projectManifest.ts:393 | 177 | src/experimental/projectStore.ts | High for spelling |
| ./vehicles | ReplaySample | type | src/kits/vehicles/vehicleReplay.ts:14 | 177 | External ./vehicles clients | High for spelling |
| . | SwarmOptions | type | src/vfx/swarmField.ts:8 | 176 | External . clients | High for spelling |
| ./urban | CityShadingUniforms | type | src/world/cityShading.ts:19 | 176 | External ./urban clients | High for spelling |
| ./experimental | WorldStash | type | src/experimental/worldTiles.ts:1180 | 175 | External ./experimental clients | High for spelling |
| ./experimental | PhysicsOverlap | type | src/physics/world/types.ts:171 | 174 | src/physics/world/base.ts | High for spelling |
| ./experimental | WheelLoads | type | src/experimental/roadConditions.ts:57 | 174 | External ./experimental clients | High for spelling |
| ./characters | LearnedTrackerTelemetry | type | src/physics/dmsLearnedPolicy.ts:587 | 174 | External ./characters clients | High for spelling |
| ./experimental | MotionMatcherStats | type | src/animation/motionMatcher.ts:63 | 173 | External ./experimental clients | High for spelling |
| ./characters | RagdollConeLimit | type | src/physics/activeRagdoll.ts:133 | 172 | External ./characters clients | High for spelling |
| ./characters | DmsPresetCategory | type | src/physics/dmsPresets.ts:72 | 172 | External ./characters clients | High for spelling |
| ./urban | AttentionCandidate | type | src/ai/pedestrianAI.ts:711 | 171 | External ./urban clients | High for spelling |
| ./experimental | BuiltPacket | type | src/experimental/replication.ts:80 | 170 | External ./experimental clients | High for spelling |
| ./experimental | PartCollision | type | src/experimental/imports/buildModel.ts:32 | 170 | External ./experimental clients | High for spelling |
| . | FrameHistogram | type | src/core/frameStats.ts:83 | 169 | src/webgpu/game/benchmark.ts | High for spelling |
| ./experimental | ConstrainedTwoBoneOptions | type | src/experimental/motion.ts:114 | 169 | External ./experimental clients | High for spelling |
| ./urban | DEFAULT_SIGHT_CONE | value | src/ai/pedestrianAI.ts:119 | 169 | External ./urban clients | High for spelling |
| ./vehicles | BodyRoot | type | src/vfx/carBody.ts:222 | 169 | External ./vehicles clients | High for spelling |
| ./webgpu | PerfMemorySample | type | src/webgpu/core/perfRecording.ts:25 | 168 | External ./webgpu clients | High for spelling |
| ./urban | ATTENTION_WEIGHTS | value | src/ai/pedestrianAI.ts:701 | 168 | External ./urban clients | High for spelling |
| ./characters | ClipData | type | src/assets/characterBatch.ts:117 | 168 | External ./characters clients | High for spelling |
| . | TitleButtonSpec | type | src/ui/screens.ts:12 | 167 | External . clients | High for spelling |
| ./experimental | hudProfile | value | src/ui/hudLayout.ts:155 | 167 | External ./experimental clients | High for spelling |
| ./webgpu | CloudLayerLook | type | src/webgpu/sky/clouds.ts:579 | 167 | src/webgpu/game/gameSky.ts | High for spelling |
| ./urban | PedBarkEvent | type | src/ai/pedestrianAI.ts:592 | 167 | External ./urban clients | High for spelling |
| ./experimental | ConstrainedTwoBoneResult | type | src/experimental/motion.ts:120 | 166 | src/experimental/locomotion.ts | High for spelling |
| ./experimental | RopeAnchor | type | src/experimental/ropes/sim.ts:9 | 166 | src/experimental/ropes/tow.ts | High for spelling |
| . | EclipticPosition | type | src/world/astronomy.ts:59 | 165 | External . clients | High for spelling |
| . | CrusherSettings | type | src/audio/effects.ts:503 | 165 | External . clients | High for spelling |
| ./experimental | TileWaypointOptions | type | src/experimental/panel.ts:189 | 165 | External ./experimental clients | High for spelling |
| ./experimental | FloaterSpec | type | src/experimental/liquids/types.ts:238 | 165 | External ./experimental clients | High for spelling |
| ./webgpu | BakeProbeRoom | type | src/webgpu/lighting/lightBaker.ts:50 | 165 | External ./webgpu clients | High for spelling |
| ./experimental | DebrisEmitOptions | type | src/experimental/debris.ts:14 | 164 | External ./experimental clients | High for spelling |
| ./experimental | TileWaypointBlockedReason | type | src/experimental/panel.ts:180 | 163 | External ./experimental clients | High for spelling |
| ./experimental | PhysicsRotation | type | src/physics/world/types.ts:12 | 163 | src/physics/world/base.ts + 1 | High for spelling |
| ./experimental | FireVolumeLayer | type | src/experimental/fireVolume/fireVolume.ts:102 | 163 | External ./experimental clients | High for spelling |
| . | SettingsSheetOptions | type | src/ui/settingsSheet.ts:163 | 162 | External . clients | High for spelling |
| . | TuningPanel | type | src/input/tuningPanel.ts:9 | 162 | External . clients | High for spelling |
| ./vehicles | ReplayComparison | type | src/kits/vehicles/vehicleReplay.ts:61 | 162 | External ./vehicles clients | High for spelling |
| ./stylized | BroadcastEffectContext | type | src/webgpu/stylized/broadcastPost.ts:329 | 162 | External ./stylized clients | High for spelling |
| . | LiveEvent | type | src/world/eventDirector.ts:67 | 161 | External . clients | High for spelling |
| . | TuneSpec | type | src/input/tuning.ts:12 | 160 | External . clients | High for spelling |
| ./webgpu | HyperUndergrowth | type | src/webgpu/foliage/hyperUndergrowth.ts:90 | 159 | External ./webgpu clients | High for spelling |
| ./urban | KNOCK_LIGHT_KINDS | value | src/vfx/knockFx.ts:32 | 159 | External ./urban clients | High for spelling |
| ./vehicles | AutopilotOptions | type | src/ai/autopilot.ts:17 | 159 | External ./vehicles clients | High for spelling |
| . | SessionPlace | type | src/core/sessionReport.ts:55 | 158 | src/ui/debugDiagnostics.ts | High for spelling |
| . | GpuUseLog | type | src/webgpu/game/worldSwap.ts:94 | 158 | External . clients | High for spelling |
| . | PauseOverlayShellOptions | type | src/ui/screens.ts:104 | 158 | External . clients | High for spelling |
| ./experimental | holdsProject | value | src/experimental/projectFolder.ts:43 | 158 | External ./experimental clients | High for spelling |
| ./webgpu | GpuUseLog | type | src/webgpu/game/worldSwap.ts:94 | 158 | External ./webgpu clients | High for spelling |
| . | ComponentType | type | src/core/ecs.ts:12 | 157 | src/experimental/components/play.ts + 4 | High for spelling |
| . | TitleScreenShellOptions | type | src/ui/screens.ts:22 | 157 | External . clients | High for spelling |
| ./experimental | FieldState | type | src/experimental/components/edit.ts:40 | 157 | External ./experimental clients | High for spelling |
| ./experimental | BurleyTarget | type | src/experimental/subsurface/burleyPost.ts:20 | 157 | External ./experimental clients | High for spelling |
| ./characters | WindmillState | type | src/physics/dmsExtendedBehaviors.ts:220 | 157 | src/physics/dmsSupervisor.ts | High for spelling |
| ./combat | HitscanOutcome | type | src/combat/weapons.ts:62 | 157 | External ./combat clients | High for spelling |
| ./experimental | AssetPipelineResult | type | src/experimental/imports/assetPipeline.ts:93 | 155 | External ./experimental clients | High for spelling |
| ./experimental | SignalingAdapter | type | src/experimental/net/rooms.ts:36 | 155 | External ./experimental clients | High for spelling |
| ./webgpu | TurnLodItem | type | src/webgpu/core/motionDetail.ts:371 | 155 | External ./webgpu clients | High for spelling |
| . | GerstnerWave | type | src/world/water.ts:23 | 154 | External . clients | High for spelling |
| ./experimental | SensesOptions | type | src/ai/navigation/senses.ts:118 | 154 | External ./experimental clients | High for spelling |
| ./characters | DEFAULT_FALL_OVER_WALL | value | src/physics/dmsExtendedBehaviors.ts:1054 | 154 | src/physics/dmsSupervisor.ts | High for spelling |
| . | PitchShiftSettings | type | src/audio/effects.ts:524 | 153 | External . clients | High for spelling |
| ./experimental | SplatFile | type | src/experimental/splats/formats.ts:8 | 151 | External ./experimental clients | High for spelling |
| ./urban | BREACH_FLOOR_HEIGHT | value | src/world/breachScars.ts:31 | 150 | External ./urban clients | High for spelling |
| ./characters | DEFAULT_CONSTRAINTS | value | src/physics/dmsSupervisor.ts:267 | 150 | External ./characters clients | High for spelling |
| ./experimental | VisualStep | type | src/experimental/visual.ts:5 | 148 | External ./experimental clients | High for spelling |
| ./experimental | LivingSoundOptions | type | src/audio/living/livingSound.ts:27 | 148 | External ./experimental clients | High for spelling |
| . | RaycastHit | type | src/physics/collision.ts:159 | 146 | External . clients | High for spelling |
| ./experimental | BuiltHouse | type | src/experimental/buildings/cottage.ts:41 | 146 | src/experimental/buildings/paint.ts | High for spelling |
| ./webgpu | FoliageLight | type | src/webgpu/foliage/foliageField.ts:113 | 146 | External ./webgpu clients | High for spelling |
| ./urban | MapSurfaceDef | type | src/world/cityMap.ts:53 | 146 | src/ui/worldMap.ts | High for spelling |
| ./urban | PerceptionResult | type | src/ai/pedestrianAI.ts:125 | 146 | External ./urban clients | High for spelling |
| ./stylized | NEUTRAL_BROADCAST_GRADE | value | src/webgpu/stylized/broadcastPost.ts:35 | 146 | External ./stylized clients | High for spelling |
| ./experimental | highlandSlope | value | src/experimental/highlands.ts:229 | 145 | External ./experimental clients | High for spelling |
| ./webgpu | PerfDownloadSample | type | src/webgpu/core/perfRecording.ts:33 | 145 | External ./webgpu clients | High for spelling |
| ./characters | BuildHumanoidRigOptions | type | src/assets/humanoid/rig.ts:175 | 145 | External ./characters clients | High for spelling |
| ./characters | ClimbPassage | type | src/assets/humanoid/climb.ts:93 | 143 | External ./characters clients | High for spelling |
| . | RadarBlipProjection | type | src/ui/mapProjection.ts:101 | 142 | External . clients | High for spelling |
| ./experimental | GlbBounds | type | src/experimental/assetMetadata.ts:6 | 142 | External ./experimental clients | High for spelling |
| ./experimental | BreakablePanelOptions | type | src/experimental/panel.ts:29 | 142 | External ./experimental clients | High for spelling |
| . | DeskStrip | type | src/audio/soundDesk.ts:25 | 141 | External . clients | High for spelling |
| ./urban | LawnLot | type | src/world/looseGround.ts:217 | 140 | External ./urban clients | High for spelling |
| ./characters | BakedTrack | type | src/animation/bakedTrack.ts:10 | 140 | src/animation/motion.ts + 1 | High for spelling |
| . | FlangerSettings | type | src/audio/effects.ts:320 | 139 | External . clients | High for spelling |
| ./experimental | RewindPart | type | src/experimental/rewind/rewind.ts:11 | 139 | External ./experimental clients | High for spelling |
| ./webgpu | MotionPinRect | type | src/webgpu/core/motionDetail.ts:247 | 139 | External ./webgpu clients | High for spelling |
| ./webgpu | UNDERGROWTH_ATLAS_QUAD | value | src/webgpu/foliage/hyperTextures.ts:66 | 139 | src/webgpu/foliage/hyperUndergrowth.ts | High for spelling |
| ./experimental | AssetCatalogEntry | type | src/experimental/assetMetadata.ts:67 | 138 | External ./experimental clients | High for spelling |
| ./webgpu | BiomePropSpot | type | src/webgpu/foliage/hyperBiomes.ts:59 | 138 | External ./webgpu clients | High for spelling |
| ./urban | CityBlockInfo | type | src/world/city.ts:44 | 138 | External ./urban clients | High for spelling |
| . | ExpanderOptions | type | src/audio/dynamics.ts:216 | 137 | External . clients | High for spelling |
| ./experimental | FoundReference | type | src/experimental/projectManifest.ts:125 | 137 | src/experimental/projectStore.ts | High for spelling |
| ./experimental | FireVolumeFireOptions | type | src/experimental/fireVolume/fireVolume.ts:161 | 137 | External ./experimental clients | High for spelling |
| ./characters | DmsTuneFile | type | src/physics/dmsTune.ts:470 | 137 | External ./characters clients | High for spelling |
| . | SoundMeterOptions | type | src/audio/soundMeter.ts:119 | 135 | External . clients | High for spelling |
| ./characters | DEFAULT_BULLET_CONFIG | value | src/physics/dmsSupervisor.ts:511 | 135 | External ./characters clients | High for spelling |
| . | OverheadTargetState | type | src/core/overheadCamera.ts:20 | 134 | External . clients | High for spelling |
| ./experimental | AnimEvent | type | src/animation/animator.ts:14 | 134 | External ./experimental clients | High for spelling |
| ./webgpu | BakedLightUniforms | type | src/webgpu/lighting/bakedLight.ts:29 | 134 | External ./webgpu clients | High for spelling |
| . | PLANET_COLOR_K | value | src/world/solarSystem.ts:46 | 133 | src/webgpu/game/gameSky.ts | High for spelling |
| ./urban | WalkPolyline | type | src/ai/sidewalks.ts:194 | 133 | External ./urban clients | High for spelling |
| . | ClassicPedalResult | type | src/ui/touchControls.ts:103 | 132 | External . clients | High for spelling |
| ./experimental | DEFAULT_BUILD | value | src/experimental/imports/modelSetup.ts:96 | 132 | src/experimental/imports/reimport.ts | High for spelling |
| ./urban | KNOCK_NO_SPARKS | value | src/vfx/knockFx.ts:34 | 132 | External ./urban clients | High for spelling |
| ./experimental | DebrisPoolStats | type | src/experimental/debris.ts:24 | 131 | External ./experimental clients | High for spelling |
| ./experimental | SenseTarget | type | src/ai/navigation/senses.ts:35 | 131 | External ./experimental clients | High for spelling |
| ./experimental | MaterialRecord | type | src/experimental/imports/modelSetup.ts:33 | 131 | src/experimental/imports/reimport.ts | High for spelling |
| ./webgpu | SPECIES_ATLAS_QUAD | value | src/webgpu/foliage/hyperTextures.ts:58 | 131 | src/webgpu/foliage/hyperTrees.ts | High for spelling |
| ./webgpu | BenchUrlRequest | type | src/webgpu/game/benchmark.ts:131 | 131 | External ./webgpu clients | High for spelling |
| ./urban | DistrictInfo | type | src/world/city.ts:28 | 131 | External ./urban clients | High for spelling |
| ./characters | DEFAULT_POINT_GUN_EXTRA | value | src/physics/dmsExtendedBehaviors.ts:628 | 131 | src/physics/dmsSupervisor.ts | High for spelling |
| ./characters | RelaxMessage | type | src/physics/dmsExtendedBehaviors.ts:1318 | 131 | src/physics/dmsSupervisor.ts | High for spelling |
| ./characters | MouthCue | type | src/kits/characters/faceTake.ts:58 | 131 | External ./characters clients | High for spelling |
| . | DebugLogEntry | type | src/ui/debugDiagnostics.ts:50 | 129 | External . clients | High for spelling |
| ./characters | HeadFrame | type | src/assets/humanoid/head.ts:7 | 129 | External ./characters clients | High for spelling |
| ./experimental | projectDocumentKinds | value | src/experimental/projectKinds.ts:150 | 128 | External ./experimental clients | High for spelling |
| ./experimental | ClothPins | type | src/experimental/cloth/sim.ts:12 | 128 | External ./experimental clients | High for spelling |
| ./characters | DEFAULT_BULLET_EXTRA | value | src/physics/dmsSupervisor.ts:528 | 128 | External ./characters clients | High for spelling |
| ./experimental | PhysicsVector | type | src/physics/world/types.ts:11 | 127 | src/physics/world/base.ts + 2 | High for spelling |
| ./experimental | NavWalk | type | src/ai/navigation/mesh.ts:84 | 126 | External ./experimental clients | High for spelling |
| ./experimental | baseState | value | src/experimental/worldTiles.ts:766 | 126 | External ./experimental clients | High for spelling |
| ./urban | AttentionActivity | type | src/ai/pedestrianAI.ts:692 | 126 | External ./urban clients | High for spelling |
| ./vehicles | CarWearTarget | type | src/assets/carWear.ts:162 | 126 | External ./vehicles clients | High for spelling |
| ./stylized | FlashUniformBlock | type | src/webgpu/stylized/flashLights.ts:30 | 126 | External ./stylized clients | High for spelling |
| . | PerkCardOption | type | src/ui/hudScreens.ts:382 | 125 | External . clients | High for spelling |
| ./experimental | AnimMark | type | src/animation/motion.ts:13 | 125 | External ./experimental clients | High for spelling |
| ./experimental | WheelChassis | type | src/experimental/wheelDynamics.ts:4 | 125 | External ./experimental clients | High for spelling |
| ./webgpu | BarkTextureSet | type | src/webgpu/foliage/hyperTextures.ts:22 | 125 | src/webgpu/foliage/hyperBiomes.ts | High for spelling |
| ./characters | TimedMessage | type | src/physics/dmsExtendedBehaviors.ts:1266 | 125 | src/physics/dmsSupervisor.ts | High for spelling |
| . | ControllerButton | type | src/input/virtualController.ts:124 | 124 | External . clients | High for spelling |
| ./experimental | ProjectAssetKind | type | src/experimental/projectKinds.ts:26 | 124 | External ./experimental clients | High for spelling |
| ./characters | DEFAULT_SHOT_ARMS | value | src/physics/dmsSupervisor.ts:547 | 124 | External ./characters clients | High for spelling |
| ./experimental | BoundedRouteResult | type | src/experimental/spatial.ts:127 | 123 | External ./experimental clients | High for spelling |
| ./experimental | BayGateSnapshot | type | src/experimental/baySession.ts:58 | 123 | External ./experimental clients | High for spelling |
| ./experimental | RoadCrossing | type | src/experimental/worldRoads.ts:32 | 123 | External ./experimental clients | High for spelling |
| . | FlowFieldOptions | type | src/ai/flowField.ts:10 | 122 | External . clients | High for spelling |
| ./experimental | BudgetCheckResult | type | src/experimental/imports/assetPipeline.ts:49 | 122 | External ./experimental clients | High for spelling |
| ./urban | WalkPlace | type | src/ai/sidewalks.ts:203 | 122 | src/ai/wildlifeAndDogs.ts | High for spelling |
| ./experimental | SceneDeltaMeta | type | src/experimental/replication.ts:15 | 121 | External ./experimental clients | High for spelling |
| ./stylized | PrintedConstructionOptions | type | src/webgpu/stylized/printedConstruction.ts:45 | 121 | External ./stylized clients | High for spelling |
| ./experimental | MotionMatchQuery | type | src/animation/motionMatcher.ts:44 | 120 | External ./experimental clients | High for spelling |
| ./webgpu | HdrState | type | src/webgpu/post/hdrOutput.ts:32 | 120 | src/webgpu/game/gamePipeline.ts | High for spelling |
| . | KeyValueStore | type | src/input/tuning.ts:23 | 118 | External . clients | High for spelling |
| ./characters | DistillOptions | type | src/physics/dmsLearnedPolicy.ts:256 | 118 | External ./characters clients | High for spelling |
| . | PadTone | type | src/audio/musicTypes.ts:23 | 117 | External . clients | High for spelling |
| . | MenuButtonOptions | type | src/ui/menuNav.ts:174 | 117 | External . clients | High for spelling |
| ./experimental | AnimShared | type | src/animation/animator.ts:666 | 117 | External ./experimental clients | High for spelling |
| ./experimental | BayLeaveMessage | type | src/experimental/baySession.ts:46 | 117 | External ./experimental clients | High for spelling |
| ./urban | BreachFace | type | src/world/breaches.ts:92 | 117 | External ./urban clients | High for spelling |
| ./characters | PoseResult | type | src/assets/humanoid/pose.ts:43 | 117 | External ./characters clients | High for spelling |
| ./experimental | ProjectConflict | type | src/experimental/projectManifest.ts:387 | 116 | src/experimental/projectStore.ts | High for spelling |
| . | RadarLegendEntry | type | src/ui/mapProjection.ts:145 | 115 | External . clients | High for spelling |
| . | BlockImpostorInstance | type | src/webgpu/core/meshLod.ts:562 | 115 | External . clients | High for spelling |
| ./webgpu | BakeLamp | type | src/webgpu/lighting/lightBaker.ts:32 | 115 | External ./webgpu clients | High for spelling |
| ./webgpu | StreamSample | type | src/webgpu/core/world.ts:85 | 115 | External ./webgpu clients | High for spelling |
| ./webgpu | BlockImpostorInstance | type | src/webgpu/core/meshLod.ts:562 | 115 | External ./webgpu clients | High for spelling |
| ./urban | WorldMapMarker | type | src/ui/worldMap.ts:10 | 115 | External ./urban clients | High for spelling |
| ./vehicles | StingerRoadHit | type | src/physics/stinger.ts:70 | 115 | External ./vehicles clients | High for spelling |
| . | BandOptions | type | src/audio/dynamics.ts:290 | 114 | src/audio/soundDesk.ts | High for spelling |
| . | SpeechBubbleItem | type | src/ui/screens.ts:224 | 114 | External . clients | High for spelling |
| . | PATCHY_DRY_THRESHOLD | value | src/world/puddles.ts:24 | 114 | External . clients | High for spelling |
| . | MaterialBuildTiming | type | src/webgpu/core/shaderCache.ts:18 | 114 | External . clients | High for spelling |
| ./webgpu | MaterialBuildTiming | type | src/webgpu/core/shaderCache.ts:18 | 114 | External ./webgpu clients | High for spelling |
| ./vehicles | CarLamps | type | src/vfx/carLights.ts:45 | 114 | External ./vehicles clients | High for spelling |
| ./characters | BALANCE_STATE_CODE | value | src/physics/dmsRecorder.ts:30 | 114 | External ./characters clients | High for spelling |
| ./experimental | SenseClearLine | type | src/ai/navigation/senses.ts:9 | 113 | src/ai/navigation/cover.ts | High for spelling |
| ./experimental | TownProp | type | src/experimental/town.ts:50 | 113 | External ./experimental clients | High for spelling |
| ./experimental | LandRule | type | src/experimental/townLand.ts:31 | 113 | External ./experimental clients | High for spelling |
| ./urban | CornerLinks | type | src/ai/sidewalks.ts:232 | 113 | External ./urban clients | High for spelling |
| . | BellTone | type | src/audio/musicTypes.ts:24 | 112 | External . clients | High for spelling |
| ./experimental | decodedSize | value | src/experimental/worldAssets.ts:135 | 112 | src/experimental/worldArchive.ts + 1 | High for spelling |
| . | Equatorial | type | src/world/astronomy.ts:192 | 111 | src/webgpu/sky/nightSky.ts | High for spelling |
| . | ToastOptions | type | src/ui/screens.ts:184 | 111 | External . clients | High for spelling |
| . | WantedFrameState | type | src/ui/hudScreens.ts:31 | 111 | External . clients | High for spelling |
| ./experimental | WheelPatchForce | type | src/experimental/roadConditions.ts:155 | 111 | External ./experimental clients | High for spelling |
| ./experimental | BuildModelOptions | type | src/experimental/imports/buildModel.ts:27 | 111 | src/experimental/imports/projectModels.ts | High for spelling |
| ./urban | SurfaceDeck | type | src/world/looseGround.ts:282 | 111 | External ./urban clients | High for spelling |
| . | FlipbookFrameSample | type | src/vfx/sfxFlipbook.ts:151 | 110 | External . clients | High for spelling |
| ./experimental | withExclusive | value | src/experimental/worldTiles.ts:837 | 110 | src/experimental/worldArchive.ts | High for spelling |
| ./urban | DirectorTimerConfig | type | src/ai/pedestrianAI.ts:842 | 110 | External ./urban clients | High for spelling |
| ./vehicles | BoatInput | type | src/physics/boat.ts:9 | 110 | External ./vehicles clients | High for spelling |
| ./experimental | PatternPixelOptions | type | src/experimental/materials.ts:266 | 109 | External ./experimental clients | High for spelling |
| ./experimental | RoomPeerHandle | type | src/experimental/net/rooms.ts:98 | 108 | External ./experimental clients | High for spelling |
| ./webgpu | RainbowStepInput | type | src/webgpu/sky/rainbow.ts:37 | 108 | External ./webgpu clients | High for spelling |
| ./urban | MapBoatDef | type | src/world/cityMap.ts:97 | 108 | External ./urban clients | High for spelling |
| ./experimental | PartPoint | type | src/experimental/imports/modelSetup.ts:52 | 107 | src/experimental/imports/buildModel.ts | High for spelling |
| ./urban | DirectorEventKind | type | src/ai/pedestrianAI.ts:840 | 107 | External ./urban clients | High for spelling |
| . | BasslineTone | type | src/audio/musicTypes.ts:33 | 105 | External . clients | High for spelling |
| . | MusicDrum | type | src/audio/musicTypes.ts:41 | 105 | src/audio/musicEngine.ts + 2 | High for spelling |
| ./experimental | RoadBarrier | type | src/experimental/worldRoads.ts:267 | 105 | External ./experimental clients | High for spelling |
| ./characters | ArticulatedBodyIndex | type | src/physics/articulatedBody.ts:49 | 105 | External ./characters clients | High for spelling |
| . | VisibleGroundBounds | type | src/core/overheadCamera.ts:47 | 104 | External . clients | High for spelling |
| ./experimental | PhysicsSensorEvent | type | src/physics/world/types.ts:189 | 104 | External ./experimental clients | High for spelling |
| ./experimental | ArchiveOptions | type | src/experimental/worldArchive.ts:83 | 104 | External ./experimental clients | High for spelling |
| ./webgpu | hyperTexturePainters | value | src/webgpu/foliage/hyperTextures.ts:1029 | 104 | src/experimental/trees/cluster.ts + 2 | High for spelling |
| ./vehicles | VehiclePaintMode | type | src/physics/vehicle.ts:29 | 104 | External ./vehicles clients | High for spelling |
| . | OverheadRoomBounds | type | src/core/overheadCamera.ts:13 | 103 | External . clients | High for spelling |
| ./experimental | ReceiveReason | type | src/experimental/replication.ts:89 | 103 | External ./experimental clients | High for spelling |
| . | BenchStep | type | src/core/benchRunner.ts:17 | 102 | src/webgpu/game/benchmark.ts | High for spelling |
| . | ArpTone | type | src/audio/musicTypes.ts:27 | 102 | External . clients | High for spelling |
| ./webgpu | ignDither | value | src/webgpu/foliage/hyperTrees.ts:48 | 102 | src/webgpu/foliage/foliageField.ts + 1 | High for spelling |
| . | MusicKey | type | src/audio/chords.ts:86 | 101 | External . clients | High for spelling |
| ./experimental | WeatherSnapshot | type | src/experimental/weatherZones.ts:6 | 101 | External ./experimental clients | High for spelling |
| ./vehicles | BodySim | type | src/vfx/carBody.ts:45 | 101 | External ./vehicles clients | High for spelling |
| . | BenchmarkReport | type | src/ui/benchmark.ts:41 | 100 | External . clients | High for spelling |
| ./experimental | BudgetViolation | type | src/experimental/imports/assetPipeline.ts:43 | 100 | External ./experimental clients | High for spelling |
| . | PedalDef | type | src/input/virtualController.ts:62 | 99 | External . clients | High for spelling |
| ./experimental | cloneTextureRef | value | src/experimental/materials.ts:86 | 99 | External ./experimental clients | High for spelling |
| ./urban | WorldMapBounds | type | src/ui/worldMap.ts:18 | 99 | External ./urban clients | High for spelling |
| ./characters | EnvironmentReactionState | type | src/physics/environmentReaction.ts:70 | 99 | External ./characters clients | High for spelling |
| ./urban | PedTemperOdds | type | src/ai/sidewalks.ts:43 | 98 | External ./urban clients | High for spelling |
| ./experimental | BayPlayer | type | src/experimental/baySession.ts:28 | 97 | External ./experimental clients | High for spelling |
| ./webgpu | BakeBounds | type | src/webgpu/lighting/lightBaker.ts:40 | 97 | External ./webgpu clients | High for spelling |
| ./characters | ConditionLocomotion | type | src/physics/dmsCondition.ts:103 | 97 | External ./characters clients | High for spelling |
| . | TensionLevel | type | src/audio/adaptiveScore.ts:16 | 96 | External . clients | High for spelling |
| ./vehicles | ReplayTolerances | type | src/kits/vehicles/vehicleReplay.ts:69 | 96 | External ./vehicles clients | High for spelling |
| . | GpuUse | type | src/webgpu/game/worldSwap.ts:88 | 95 | External . clients | High for spelling |
| ./webgpu | OceanWaveSample | type | src/webgpu/water/ocean.ts:35 | 95 | External ./webgpu clients | High for spelling |
| ./webgpu | GpuUse | type | src/webgpu/game/worldSwap.ts:88 | 95 | External ./webgpu clients | High for spelling |
| ./urban | BreachGrid | type | src/world/breaches.ts:231 | 95 | External ./urban clients | High for spelling |
| ./characters | DEFAULT_INJURED_ARM | value | src/physics/dmsSupervisor.ts:563 | 95 | External ./characters clients | High for spelling |
| ./characters | DEFAULT_LEARNED_STYLE | value | src/physics/dmsLearnedPolicy.ts:410 | 95 | External ./characters clients | High for spelling |
| ./characters | ClimbLine | type | src/assets/humanoid/climb.ts:55 | 95 | External ./characters clients | High for spelling |
| . | TapRect | type | src/ui/tap.ts:22 | 94 | External . clients | High for spelling |
| ./experimental | RoadLinePoint | type | src/experimental/roads/line.ts:5 | 94 | External ./experimental clients | High for spelling |
| ./webgpu | NightSkyPlanet | type | src/webgpu/sky/nightSky.ts:48 | 94 | src/webgpu/game/gameSky.ts | High for spelling |
| ./urban | CrowdRect | type | src/ai/crowdNavigation.ts:5 | 94 | External ./urban clients | High for spelling |
| . | MusicScoreSection | type | src/audio/musicTypes.ts:65 | 93 | src/audio/songSheet.ts | High for spelling |
| . | FullMapBlip | type | src/ui/hudScreens.ts:451 | 93 | External . clients | High for spelling |
| . | Insets | type | src/input/safeArea.ts:8 | 93 | External . clients | High for spelling |
| ./urban | NeonGlint | type | src/webgpu/grade/neonReflect.ts:16 | 93 | External ./urban clients | High for spelling |
| . | PLANETS | value | src/world/solarSystem.ts:43 | 92 | src/webgpu/game/gameSky.ts | High for spelling |
| ./experimental | DirectorChoice | type | src/experimental/directorStory.ts:1 | 92 | External ./experimental clients | High for spelling |
| ./experimental | FurGroom | type | src/experimental/fur/furCoat.ts:32 | 92 | External ./experimental clients | High for spelling |
| ./urban | MapAreaDef | type | src/world/cityMap.ts:47 | 92 | src/ui/worldMap.ts | High for spelling |
| ./urban | POLE_DRAG | value | src/world/poles.ts:49 | 92 | External ./urban clients | High for spelling |
| ./experimental | BayConnection | type | src/experimental/baySession.ts:55 | 91 | External ./experimental clients | High for spelling |
| ./webgpu | LocalToneMode | type | src/webgpu/post/cameraOptics.ts:25 | 91 | External ./webgpu clients | High for spelling |
| ./urban | PedTaskStep | type | src/ai/pedestrianAI.ts:445 | 91 | External ./urban clients | High for spelling |
| . | POINT_STEER_DEFAULTS | value | src/input/pointSteering.ts:49 | 90 | src/input/actions.ts | High for spelling |
| ./experimental | AnimRate | type | src/animation/graph.ts:32 | 90 | External ./experimental clients | High for spelling |
| ./experimental | ClothPoint | type | src/experimental/cloth/sim.ts:6 | 90 | External ./experimental clients | High for spelling |
| ./webgpu | UpscalerMode | type | src/webgpu/post/cameraOptics.ts:27 | 90 | External ./webgpu clients | High for spelling |
| ./stylized | DEFAULT_VOICE_PROFILE | value | src/audio/formantVoice.ts:22 | 90 | External ./stylized clients | High for spelling |
| . | HitchCounts | type | src/core/frameStats.ts:140 | 89 | src/webgpu/core/perfProbe.ts + 1 | High for spelling |
| . | HitchCauseTotal | type | src/core/frameStats.ts:279 | 89 | src/core/sessionReport.ts + 1 | High for spelling |
| . | DecalKind | type | src/vfx/decals.ts:21 | 89 | External . clients | High for spelling |
| ./experimental | NavObstacle | type | src/ai/navigation/agents.ts:29 | 89 | External ./experimental clients | High for spelling |
| ./experimental | FieldsData | type | src/experimental/components/fields.ts:43 | 89 | src/experimental/components/types.ts + 1 | High for spelling |
| ./experimental | LiquidInset | type | src/experimental/liquids/view.ts:10 | 89 | src/experimental/liquids/gpuLiquids.ts + 1 | High for spelling |
| ./urban | DogVehicleView | type | src/ai/wildlifeAndDogs.ts:152 | 89 | External ./urban clients | High for spelling |
| . | TapLoss | type | src/ui/tap.ts:85 | 88 | External . clients | High for spelling |
| . | PlanetName | type | src/world/solarSystem.ts:42 | 88 | src/webgpu/game/gameSky.ts | High for spelling |
| ./experimental | ComponentData | type | src/experimental/components/types.ts:79 | 88 | src/experimental/components/play.ts + 2 | High for spelling |
| ./experimental | BayWeatherInput | type | src/experimental/bayWeather.ts:17 | 88 | External ./experimental clients | High for spelling |
| ./webgpu | CaptureHandle | type | src/webgpu/tools/diagnostics.ts:29 | 88 | External ./webgpu clients | High for spelling |
| ./urban | DistrictId | type | src/world/city.ts:26 | 88 | src/world/cityMap.ts + 1 | High for spelling |
| ./urban | PoleGrid | type | src/world/poles.ts:31 | 88 | External ./urban clients | High for spelling |
| ./urban | BREACH_DISTRICTS | value | src/world/breaches.ts:26 | 88 | src/world/breachScars.ts + 1 | High for spelling |
| ./experimental | FlockThing | type | src/experimental/flocks/rules.ts:98 | 87 | src/experimental/flocks/flock.ts | High for spelling |
| ./experimental | ClothPattern | type | src/experimental/cloth/view.ts:16 | 87 | External ./experimental clients | High for spelling |
| ./urban | ArgumentState | type | src/ai/pedestrianAI.ts:590 | 87 | External ./urban clients | High for spelling |
| ./characters | DmsTunableChange | type | src/physics/dmsTune.ts:334 | 87 | External ./characters clients | High for spelling |
| ./characters | BalanceTrialStatus | type | src/kits/characters/balanceTrial.ts:6 | 87 | External ./characters clients | High for spelling |
| ./experimental | WorldCost | type | src/experimental/worldLod.ts:4 | 86 | External ./experimental clients | High for spelling |
| ./experimental | isAssetId | value | src/experimental/worldAssets.ts:35 | 86 | src/experimental/worldArchive.ts | High for spelling |
| ./experimental | ReplicationState | type | src/experimental/net/client.ts:31 | 86 | External ./experimental clients | High for spelling |
| ./webgpu | StreamInfo | type | src/webgpu/core/world.ts:87 | 86 | External ./webgpu clients | High for spelling |
| ./urban | SirenSource | type | src/ai/traffic.ts:193 | 86 | External ./urban clients | High for spelling |
| ./vehicles | StingerPose | type | src/physics/stinger.ts:79 | 86 | External ./vehicles clients | High for spelling |
| ./experimental | CollisionShape | type | src/experimental/imports/modelSetup.ts:57 | 85 | src/experimental/imports/buildModel.ts | High for spelling |
| ./webgpu | biomeBuilders | value | src/webgpu/foliage/hyperBiomes.ts:1316 | 85 | src/webgpu/foliage/foliageKinds.ts + 1 | High for spelling |
| . | TAP_STILL | value | src/ui/tap.ts:58 | 84 | External . clients | High for spelling |
| ./experimental | FurHit | type | src/experimental/fur/furCoat.ts:50 | 84 | External ./experimental clients | High for spelling |
| ./urban | SNOW_GRIP | value | src/world/looseGround.ts:48 | 84 | External ./urban clients | High for spelling |
| ./vehicles | PedBody | type | src/physics/vehicleContacts.ts:197 | 84 | External ./vehicles clients | High for spelling |
| . | MusicChord | type | src/audio/musicTypes.ts:35 | 83 | src/audio/musicEngine.ts | High for spelling |
| . | MapScaleLimits | type | src/ui/mapProjection.ts:21 | 83 | External . clients | High for spelling |
| ./experimental | isEntityPath | value | src/experimental/components/fields.ts:50 | 83 | src/experimental/components/document.ts + 1 | High for spelling |
| ./experimental | RefusedReason | type | src/experimental/net/protocol.ts:22 | 83 | src/experimental/net/client.ts + 1 | High for spelling |
| ./experimental | FurDetail | type | src/experimental/fur/coat.ts:116 | 83 | src/experimental/fur/furCoat.ts | High for spelling |
| ./urban | KnockPed | type | src/world/knockables.ts:35 | 83 | External ./urban clients | High for spelling |
| ./characters | RagdollJointIndex | type | src/physics/activeRagdoll.ts:32 | 83 | External ./characters clients | High for spelling |
| ./characters | ThreatKind | type | src/physics/dmsAnticipation.ts:32 | 83 | External ./characters clients | High for spelling |
| ./experimental | FieldInfo | type | src/experimental/components/fields.ts:17 | 82 | External ./experimental clients | High for spelling |
| ./urban | ProvocationKind | type | src/ai/pedestrianAI.ts:589 | 82 | External ./urban clients | High for spelling |
| ./characters | OutfitSlot | type | src/assets/characterBatch.ts:58 | 82 | External ./characters clients | High for spelling |
| . | SessionEvent | type | src/core/sessionReport.ts:83 | 81 | External . clients | High for spelling |
| ./experimental | NavStatus | type | src/ai/navigation/agents.ts:10 | 81 | External ./experimental clients | High for spelling |
| ./characters | DmsBehaviorRole | type | src/physics/dmsCore.ts:69 | 81 | External ./characters clients | High for spelling |
| . | ColdOpenPhase | type | src/core/storyState.ts:109 | 80 | External . clients | High for spelling |
| ./experimental | SplatFocus | type | src/experimental/splats/cloud.ts:68 | 80 | src/experimental/splats/scan.ts | High for spelling |
| ./experimental | FabricWeaveKind | type | src/experimental/cloth/fabricMaterial.ts:42 | 80 | External ./experimental clients | High for spelling |
| ./webgpu | CloudPostUniforms | type | src/webgpu/sky/clouds.ts:2022 | 80 | src/webgpu/sky/formation.ts | High for spelling |
| ./experimental | TileRequest | type | src/experimental/tileStream.ts:12 | 79 | External ./experimental clients | High for spelling |
| ./experimental | PartMatch | type | src/experimental/imports/reimport.ts:13 | 79 | External ./experimental clients | High for spelling |
| ./vehicles | CarSoundSim | type | src/audio/carSound.ts:46 | 79 | External ./vehicles clients | High for spelling |
| ./characters | BvhDriverState | type | src/physics/dmsBvhDriver.ts:43 | 79 | External ./characters clients | High for spelling |
| . | CameraRigMode | type | src/core/camera.ts:8 | 78 | External . clients | High for spelling |
| . | SkyBand | type | src/world/timeOfDay.ts:59 | 78 | External . clients | High for spelling |
| . | ClassicPedalCircle | type | src/ui/touchControls.ts:90 | 78 | External . clients | High for spelling |
| . | FRAME_HISTOGRAM_EDGES_MS | value | src/core/frameStats.ts:22 | 77 | External . clients | High for spelling |
| ./urban | MapPlaceBay | type | src/world/cityMap.ts:105 | 77 | External ./urban clients | High for spelling |
| ./urban | PoleContact | type | src/world/poles.ts:37 | 77 | External ./urban clients | High for spelling |
| ./characters | FallingReaction | type | src/physics/dmsSupervisor.ts:161 | 77 | External ./characters clients | High for spelling |
| . | GerstnerSample | type | src/world/water.ts:58 | 76 | External . clients | High for spelling |
| . | VrsReconstructionMode | type | src/webgpu/core/distantShading.ts:136 | 76 | External . clients | High for spelling |
| ./experimental | ProjectArchiveProgress | type | src/experimental/projectArchive.ts:18 | 76 | External ./experimental clients | High for spelling |
| ./webgpu | VrsReconstructionMode | type | src/webgpu/core/distantShading.ts:136 | 76 | External ./webgpu clients | High for spelling |
| ./webgpu | FoliageTileImage | type | src/webgpu/foliage/foliageTiles.ts:31 | 76 | External ./webgpu clients | High for spelling |
| ./characters | BalanceState | type | src/physics/balanceController.ts:31 | 76 | src/physics/dmsRecorder.ts + 1 | High for spelling |
| . | FreezeStaticStats | type | src/core/staticTransforms.ts:23 | 75 | External . clients | High for spelling |
| ./urban | PIXEL_FONT_CHARS | value | src/world/pixelFont.ts:42 | 75 | External ./urban clients | High for spelling |
| ./urban | DogMode | type | src/ai/wildlifeAndDogs.ts:121 | 75 | External ./urban clients | High for spelling |
| ./urban | PredatorState | type | src/ai/wildlifeAndDogs.ts:586 | 75 | External ./urban clients | High for spelling |
| . | KnobCurve | type | src/audio/soundDesk.ts:174 | 74 | External . clients | High for spelling |
| . | LunarEclipseType | type | src/world/eclipses.ts:24 | 74 | External . clients | High for spelling |
| ./experimental | GlbSourceManifest | type | src/experimental/glb.ts:39 | 74 | src/experimental/assetMetadata.ts | High for spelling |
| ./experimental | OpenWaterTier | type | src/experimental/openWaterPro.ts:61 | 74 | External ./experimental clients | High for spelling |
| ./webgpu | MudSpec | type | src/webgpu/core/world.ts:83 | 74 | External ./webgpu clients | High for spelling |
| ./experimental | ReplicationPacket | type | src/experimental/replication.ts:47 | 73 | External ./experimental clients | High for spelling |
| ./webgpu | FLUID_SIZE | value | src/webgpu/water/fluid3d.ts:32 | 73 | src/webgpu/sky/froxels.ts | High for spelling |
| ./characters | LoftCap | type | src/assets/humanoid/shapes.ts:22 | 73 | External ./characters clients | High for spelling |
| . | SolarEclipseType | type | src/world/eclipses.ts:23 | 72 | External . clients | High for spelling |
| ./experimental | RainOn | type | src/audio/living/weave.ts:7 | 72 | src/audio/living/livingSound.ts | High for spelling |
| ./experimental | ClothKind | type | src/experimental/cloth/sim.ts:10 | 72 | src/experimental/cloth/view.ts | High for spelling |
| ./experimental | WornSkirtBudget | type | src/experimental/cloth/worn.ts:145 | 72 | External ./experimental clients | High for spelling |
| ./characters | HumanoidHelperName | type | src/assets/humanoid/helpers.ts:26 | 72 | External ./characters clients | High for spelling |
| . | PedalCircle | type | src/input/pedalZones.ts:9 | 71 | src/input/virtualController.ts | High for spelling |
| ./experimental | GhostPose | type | src/experimental/ghostTrack.ts:2 | 71 | External ./experimental clients | High for spelling |
| ./experimental | HouseMesh | type | src/experimental/buildings/surface.ts:36 | 70 | src/experimental/buildings/cottage.ts | High for spelling |
| ./urban | STEAM_TINT_WARM | value | src/world/steamVents.ts:32 | 70 | External ./urban clients | High for spelling |
| . | TouchHapticsSink | type | src/ui/touchControls.ts:17 | 69 | External . clients | High for spelling |
| . | MusicSection | type | src/audio/musicTypes.ts:71 | 69 | External . clients | High for spelling |
| ./experimental | StampShape | type | src/webgpu/terrain/reactingGround.ts:77 | 69 | External ./experimental clients | High for spelling |
| ./webgpu | HexTileTap | type | src/webgpu/terrain/surface.ts:87 | 69 | src/webgpu/materials/surfaceFx.ts | High for spelling |
| ./urban | STEAM_TINT_PINK | value | src/world/steamVents.ts:30 | 69 | External ./urban clients | High for spelling |
| ./urban | STEAM_TINT_CYAN | value | src/world/steamVents.ts:31 | 69 | External ./urban clients | High for spelling |
| . | ArpMode | type | src/audio/musicTypes.ts:25 | 68 | External . clients | High for spelling |
| ./experimental | ClothTurn | type | src/experimental/cloth/sim.ts:7 | 68 | External ./experimental clients | High for spelling |
| ./characters | DmsPresetEngine | type | src/physics/dmsPresets.ts:86 | 68 | External ./characters clients | High for spelling |
| ./combat | SplashHit | type | src/combat/weapons.ts:154 | 68 | External ./combat clients | High for spelling |
| . | TouchSteeringInput | type | src/ui/touchControls.ts:15 | 67 | External . clients | High for spelling |
| ./experimental | WornGridBudget | type | src/experimental/cloth/worn.ts:140 | 67 | External ./experimental clients | High for spelling |
| ./webgpu | CaptureResult | type | src/webgpu/tools/diagnostics.ts:30 | 67 | External ./webgpu clients | High for spelling |
| ./urban | DestructionStyle | type | src/vfx/rubble.ts:21 | 67 | src/vfx/destruction.ts | High for spelling |
| ./urban | PedMode | type | src/ai/sidewalks.ts:749 | 67 | External ./urban clients | High for spelling |
| ./vehicles | DamageStage | type | src/physics/vehicleDamage.ts:31 | 67 | External ./vehicles clients | High for spelling |
| ./characters | DmsEventKind | type | src/physics/dmsEvents.ts:9 | 67 | External ./characters clients | High for spelling |
| . | MUSIC_USES | value | src/audio/musicTypes.ts:8 | 66 | src/experimental/sceneMusic.ts | High for spelling |
| ./experimental | AnimNode | type | src/animation/graph.ts:13 | 66 | External ./experimental clients | High for spelling |
| ./experimental | blobKey | value | src/experimental/worldTiles.ts:834 | 66 | src/experimental/worldArchive.ts | High for spelling |
| ./experimental | OpenProgress | type | src/experimental/splats/scan.ts:34 | 66 | External ./experimental clients | High for spelling |
| ./webgpu | GpuPowerPreference | type | src/webgpu/core/renderer.ts:85 | 66 | External ./webgpu clients | High for spelling |
| ./webgpu | ToneSpaceMode | type | src/webgpu/post/cameraOptics.ts:26 | 66 | External ./webgpu clients | High for spelling |
| ./webgpu | GiLeakMode | type | src/webgpu/lighting/gi.ts:44 | 66 | External ./webgpu clients | High for spelling |
| ./urban | POLE_KINDS | value | src/world/poles.ts:71 | 66 | External ./urban clients | High for spelling |
| ./characters | ControllerPerformance | type | src/physics/balanceController.ts:32 | 66 | src/physics/dmsAnticipation.ts + 5 | High for spelling |
| ./offline | OfflineState | type | src/offline/install.ts:4 | 66 | External ./offline clients | High for spelling |
| ./experimental | PhysicsBodyKind | type | src/physics/world/types.ts:55 | 65 | src/physics/world/base.ts | High for spelling |
| ./experimental | HudIssue | type | src/ui/hudLayout.ts:43 | 65 | External ./experimental clients | High for spelling |
| ./webgpu | HdrPeakRange | type | src/webgpu/post/hdrOutput.ts:27 | 65 | src/webgpu/game/gamePipeline.ts | High for spelling |
| ./webgpu | BvhHit | type | src/webgpu/compute/bvhRt.ts:341 | 65 | External ./webgpu clients | High for spelling |
| ./vehicles | Spinnable | type | src/physics/vehicleContacts.ts:394 | 65 | External ./vehicles clients | High for spelling |
| ./characters | HUMANOID_VARIANT | value | src/assets/humanoid/body.ts:26 | 65 | src/assets/characterBatch.ts | High for spelling |
| ./experimental | FieldData | type | src/experimental/components/fields.ts:42 | 64 | External ./experimental clients | High for spelling |
| ./experimental | TextValues | type | src/ui/localization.ts:7 | 64 | External ./experimental clients | High for spelling |
| ./urban | CarjackReaction | type | src/ai/pedestrianAI.ts:412 | 64 | External ./urban clients | High for spelling |
| ./experimental | hudProfiles | value | src/ui/hudLayout.ts:47 | 63 | External ./experimental clients | High for spelling |
| ./urban | BreachDistrict | type | src/world/breaches.ts:27 | 63 | src/world/breachScars.ts + 1 | High for spelling |
| ./characters | HybridTrackingMode | type | src/physics/dmsHybridTracking.ts:82 | 63 | External ./characters clients | High for spelling |
| . | StepRate | type | src/audio/musicTypes.ts:26 | 62 | External . clients | High for spelling |
| ./experimental | OpenStep | type | src/experimental/splats/scan.ts:33 | 62 | External ./experimental clients | High for spelling |
| ./experimental | RopeKind | type | src/experimental/ropes/sim.ts:12 | 62 | src/experimental/ropes/view.ts | High for spelling |
| ./webgpu | TilingMode | type | src/webgpu/terrain/surface.ts:23 | 62 | External ./webgpu clients | High for spelling |
| ./vehicles | RampEvent | type | src/physics/ramps.ts:160 | 62 | External ./vehicles clients | High for spelling |
| ./experimental | SplatFormat | type | src/experimental/splats/formats.ts:7 | 61 | src/experimental/splats/scan.ts | High for spelling |
| ./webgpu | LakeSpec | type | src/webgpu/core/world.ts:79 | 61 | External ./webgpu clients | High for spelling |
| ./webgpu | DofMode | type | src/webgpu/post/cameraOptics.ts:24 | 61 | External ./webgpu clients | High for spelling |
| ./vehicles | VehicleMaterial | type | src/assets/vehicleGlb.ts:22 | 61 | External ./vehicles clients | High for spelling |
| ./characters | DmsExpectedOutcome | type | src/physics/dmsBatch.ts:33 | 61 | External ./characters clients | High for spelling |
| . | MusicOverlay | type | src/audio/musicTypes.ts:21 | 59 | src/audio/adaptiveScore.ts + 1 | High for spelling |
| ./experimental | AnimBoneMap | type | src/animation/retarget.ts:19 | 59 | External ./experimental clients | High for spelling |
| ./urban | PedHurtResult | type | src/ai/sidewalks.ts:751 | 59 | External ./urban clients | High for spelling |
| ./experimental | BayMessage | type | src/experimental/baySession.ts:53 | 58 | External ./experimental clients | High for spelling |
| ./webgpu | AppInfo | type | src/webgpu/core/appInfo.ts:7 | 58 | External ./webgpu clients | High for spelling |
| ./webgpu | SpecOccModel | type | src/webgpu/lighting/gi.ts:46 | 58 | External ./webgpu clients | High for spelling |
| ./stylized | FlashFlicker | type | src/webgpu/stylized/flashLights.ts:28 | 58 | External ./stylized clients | High for spelling |
| . | GlowShape | type | src/vfx/glowSprites.ts:41 | 57 | External . clients | High for spelling |
| ./experimental | Vec4Tuple | type | src/experimental/assetMetadata.ts:4 | 57 | External ./experimental clients | High for spelling |
| ./webgpu | FoliageTile | type | src/webgpu/foliage/foliageTiles.ts:23 | 57 | src/webgpu/foliage/foliageField.ts + 1 | High for spelling |
| ./urban | PIXEL_FONT_ORDER | value | src/world/pixelFont.ts:41 | 57 | External ./urban clients | High for spelling |
| ./characters | ArmedPose | type | src/assets/characterBatch.ts:79 | 57 | External ./characters clients | High for spelling |
| ./experimental | BayWeatherMode | type | src/experimental/bayWeather.ts:15 | 56 | External ./experimental clients | High for spelling |
| ./webgpu | PlazaSpec | type | src/webgpu/core/world.ts:81 | 56 | External ./webgpu clients | High for spelling |
| ./webgpu | HdrStrengthPreset | type | src/webgpu/post/hdrOutput.ts:25 | 56 | External ./webgpu clients | High for spelling |
| ./webgpu | ClusterDebug | type | src/webgpu/foliage/clusters.ts:21 | 56 | External ./webgpu clients | High for spelling |
| . | MusicLayer | type | src/audio/musicTypes.ts:14 | 55 | src/audio/adaptiveScore.ts + 1 | High for spelling |
| ./experimental | PlaceState | type | src/experimental/roads/places.ts:30 | 55 | External ./experimental clients | High for spelling |
| ./webgpu | FxPanel | type | src/webgpu/tools/fxPanel.ts:5 | 55 | External ./webgpu clients | High for spelling |
| ./urban | FacadeKind | type | src/world/facadeRooms.ts:43 | 55 | External ./urban clients | High for spelling |
| . | DebugLogLevel | type | src/ui/debugDiagnostics.ts:48 | 54 | External . clients | High for spelling |
| . | StringBass | type | src/audio/bandKit.ts:30 | 54 | src/audio/musicEngine.ts + 1 | High for spelling |
| . | GameBenchStep | type | src/webgpu/game/benchmark.ts:39 | 54 | External . clients | High for spelling |
| . | LifePhase | type | src/core/storyState.ts:21 | 54 | External . clients | High for spelling |
| ./webgpu | GameBenchStep | type | src/webgpu/game/benchmark.ts:39 | 54 | External ./webgpu clients | High for spelling |
| ./urban | RageOutcome | type | src/ai/traffic.ts:71 | 54 | External ./urban clients | High for spelling |
| . | GlowFacing | type | src/vfx/glowSprites.ts:44 | 53 | External . clients | High for spelling |
| . | SoundQuality | type | src/audio/effects.ts:13 | 53 | src/audio/soundDesk.ts | High for spelling |
| ./experimental | FireVolumeTimeMode | type | src/experimental/fireVolume/fireVolume.ts:99 | 53 | External ./experimental clients | High for spelling |
| ./urban | SignalState | type | src/ai/roadGraph.ts:10 | 53 | External ./urban clients | High for spelling |
| ./urban | PedTemper | type | src/ai/sidewalks.ts:750 | 53 | External ./urban clients | High for spelling |
| ./vehicles | CarPartName | type | src/vfx/carDebris.ts:24 | 53 | External ./vehicles clients | High for spelling |
| . | TouchSteeringMode | type | src/ui/touchControls.ts:14 | 52 | External . clients | High for spelling |
| . | VrsRate | type | src/webgpu/core/distantShading.ts:135 | 52 | External . clients | High for spelling |
| ./webgpu | VrsRate | type | src/webgpu/core/distantShading.ts:135 | 52 | External ./webgpu clients | High for spelling |
| ./webgpu | AoModel | type | src/webgpu/lighting/gi.ts:45 | 52 | External ./webgpu clients | High for spelling |
| . | CompTone | type | src/audio/bandKit.ts:28 | 51 | src/audio/musicEngine.ts + 1 | High for spelling |
| . | ScoreLayer | type | src/audio/adaptiveScore.ts:14 | 51 | External . clients | High for spelling |
| . | MusicUse | type | src/audio/musicTypes.ts:9 | 51 | src/audio/musicDirector.ts | High for spelling |
| ./experimental | AnimParams | type | src/animation/graph.ts:10 | 51 | src/animation/animator.ts + 1 | High for spelling |
| ./experimental | SplatProgress | type | src/experimental/splats/formats.ts:15 | 51 | External ./experimental clients | High for spelling |
| ./webgpu | CloudSheetShading | type | src/webgpu/sky/cloudSheet.ts:14 | 51 | External ./webgpu clients | High for spelling |
| ./webgpu | FLUID_MIN_OFF | value | src/webgpu/water/fluid3d.ts:30 | 51 | src/webgpu/sky/froxels.ts | High for spelling |
| . | ClusteredLightKind | type | src/webgpu/lighting/clusteredLights.ts:36 | 50 | External . clients | High for spelling |
| ./webgpu | GiEncoding | type | src/webgpu/lighting/gi.ts:43 | 50 | External ./webgpu clients | High for spelling |
| ./webgpu | ClusteredLightKind | type | src/webgpu/lighting/clusteredLights.ts:36 | 50 | External ./webgpu clients | High for spelling |
| ./vehicles | PLOUGH_BAR | value | src/vfx/carLights.ts:450 | 50 | External ./vehicles clients | High for spelling |
| ./characters | LeanKind | type | src/physics/dmsExtendedBehaviors.ts:316 | 50 | External ./characters clients | High for spelling |
| . | DriveKind | type | src/audio/effects.ts:406 | 49 | External . clients | High for spelling |
| ./experimental | Vec3Tuple | type | src/experimental/assetMetadata.ts:3 | 49 | External ./experimental clients | High for spelling |
| ./webgpu | FLUID_MAX_OFF | value | src/webgpu/water/fluid3d.ts:31 | 49 | src/webgpu/sky/froxels.ts | High for spelling |
| ./characters | DmsMessageType | type | src/physics/dmsSupervisor.ts:338 | 49 | External ./characters clients | High for spelling |
| ./characters | DmsLyingPosture | type | src/physics/dmsRealism.ts:326 | 49 | External ./characters clients | High for spelling |
| ./characters | HumanoidBodyFrame | type | src/assets/humanoid/moves.ts:47 | 49 | External ./characters clients | High for spelling |
| ./experimental | BrokenHow | type | src/experimental/fracture/broken.ts:27 | 48 | External ./experimental clients | High for spelling |
| ./experimental | FabricStyle | type | src/experimental/cloth/fabricMaterial.ts:43 | 48 | External ./experimental clients | High for spelling |
| ./webgpu | SSRDebug | type | src/webgpu/post/ssr.ts:48 | 48 | src/webgpu/post/post.ts | High for spelling |
| . | HITCH_THRESHOLDS_MS | value | src/core/frameStats.ts:16 | 46 | src/experimental/mobileBudget.ts + 1 | High for spelling |
| ./characters | DmsTune | type | src/physics/dmsTune.ts:165 | 46 | src/physics/dmsCore.ts + 3 | High for spelling |
| ./experimental | NavRules | type | src/ai/navigation/build.ts:22 | 45 | src/ai/navigation/mesh.ts | High for spelling |
| ./vehicles | RimState | type | src/physics/stinger.ts:229 | 44 | External ./vehicles clients | High for spelling |
| ./characters | MlpActivation | type | src/physics/dmsLearnedPolicy.ts:38 | 44 | External ./characters clients | High for spelling |
| ./experimental | PROJECT_ARCHIVE_EXTENSION | value | src/experimental/projectArchive.ts:13 | 42 | External ./experimental clients | High for spelling |
| ./characters | WeaponHand | type | src/physics/dmsExtendedBehaviors.ts:603 | 42 | src/physics/dmsSupervisor.ts | High for spelling |
| . | StickRole | type | src/input/virtualController.ts:39 | 41 | External . clients | High for spelling |
| ./characters | DmsTuneGroup | type | src/physics/dmsTune.ts:166 | 41 | src/physics/dmsSupervisor.ts | High for spelling |
| ./experimental | TreeTier | type | src/experimental/trees/grow.ts:43 | 40 | External ./experimental clients | High for spelling |
| ./experimental | AnimSide | type | src/animation/character.ts:40 | 40 | External ./experimental clients | High for spelling |
| ./experimental | PhysicsCharacterId | type | src/physics/world/types.ts:23 | 40 | External ./experimental clients | High for spelling |
| ./experimental | ARCHIVE_FORMAT | value | src/experimental/worldArchive.ts:43 | 40 | External ./experimental clients | High for spelling |
| ./experimental | Point2D | type | src/experimental/panel.ts:178 | 39 | External ./experimental clients | High for spelling |
| ./webgpu | VT_WORLD_SPAN | value | src/webgpu/terrain/terrainVt.ts:34 | 39 | src/webgpu/terrain/surface.ts | High for spelling |
| ./urban | CrowdDistrictKind | type | src/ai/sidewalks.ts:28 | 39 | External ./urban clients | High for spelling |
| ./webgpu | SUN_DRAWN_RADIUS | value | src/webgpu/sky/nightSky.ts:45 | 38 | src/webgpu/game/gameSky.ts | High for spelling |
| ./urban | TrafficArchetype | type | src/ai/traffic.ts:68 | 38 | External ./urban clients | High for spelling |
| . | SESSION_FORMAT | value | src/core/sessionReport.ts:13 | 37 | External . clients | High for spelling |
| ./webgpu | FLUID_ATLAS_W | value | src/webgpu/water/fluid3d.ts:26 | 37 | External ./webgpu clients | High for spelling |
| ./webgpu | FLUID_ATLAS_H | value | src/webgpu/water/fluid3d.ts:27 | 37 | External ./webgpu clients | High for spelling |
| ./experimental | RopeEnd | type | src/experimental/ropes/sim.ts:10 | 36 | External ./experimental clients | High for spelling |
| ./vehicles | RAMP_LENGTH | value | src/physics/ramps.ts:45 | 36 | External ./vehicles clients | High for spelling |
| ./vehicles | RAMP_HEIGHT | value | src/physics/ramps.ts:47 | 36 | External ./vehicles clients | High for spelling |
| ./characters | HeldWeaponKind | type | src/assets/characterBatch.ts:77 | 36 | External ./characters clients | High for spelling |
| ./webgpu | VT_WORLD_HALF | value | src/webgpu/terrain/terrainVt.ts:35 | 35 | src/webgpu/terrain/surface.ts | High for spelling |
| ./webgpu | FoliageLod | type | src/webgpu/foliage/foliageKinds.ts:16 | 35 | src/webgpu/foliage/foliageField.ts | High for spelling |
| ./urban | DEFAULT_PREDATOR_SAFE_DISTANCE | value | src/ai/wildlifeAndDogs.ts:588 | 35 | External ./urban clients | High for spelling |
| ./urban | WildlifeKind | type | src/ai/wildlifeAndDogs.ts:752 | 34 | External ./urban clients | High for spelling |
| ./vehicles | RAMP_WIDTH | value | src/physics/ramps.ts:46 | 34 | External ./vehicles clients | High for spelling |
| ./experimental | PROJECT_CACHE_FOLDER | value | src/experimental/projectManifest.ts:23 | 33 | src/experimental/projectArchive.ts | High for spelling |
| ./urban | DriverTrait | type | src/ai/traffic.ts:70 | 33 | External ./urban clients | High for spelling |
| ./experimental | PROJECT_FILE | value | src/experimental/projectManifest.ts:21 | 32 | src/experimental/projectArchive.ts + 2 | High for spelling |
| ./experimental | ASSET_ID | value | src/experimental/worldAssets.ts:16 | 31 | External ./experimental clients | High for spelling |
| ./urban | BREACH_FEATURE | value | src/world/breachScars.ts:360 | 31 | External ./urban clients | High for spelling |
| . | CLASSIC_CHORD_INTO_HAND | value | src/ui/touchControls.ts:81 | 30 | External . clients | High for spelling |
| ./experimental | PROJECT_ENGINE | value | src/experimental/projectManifest.ts:25 | 30 | External ./experimental clients | High for spelling |
| ./experimental | ARCHIVE_EXTENSION | value | src/experimental/worldArchive.ts:45 | 29 | External ./experimental clients | High for spelling |
| ./characters | BALANCE_SENSE_MAX_DELAY | value | src/physics/balanceController.ts:206 | 29 | src/physics/dmsSupervisor.ts | High for spelling |
| . | CLASSIC_CHORD_INTO_GAS | value | src/ui/touchControls.ts:82 | 28 | External . clients | High for spelling |
| . | PATCHY_DRY_HALF_WIDTH | value | src/world/puddles.ts:32 | 28 | External . clients | High for spelling |
| ./urban | PED_KNOCKDOWN_SECONDS | value | src/ai/sidewalks.ts:755 | 27 | External ./urban clients | High for spelling |
| ./experimental | BAY_SEND_INTERVAL_MS | value | src/experimental/baySession.ts:17 | 26 | External ./experimental clients | High for spelling |
| ./experimental | BAY_STORM_THRESHOLD | value | src/experimental/bayWeather.ts:13 | 26 | External ./experimental clients | High for spelling |
| ./urban | STEAM_BLOCKS_PER_SIDE | value | src/world/steamVents.ts:23 | 26 | External ./urban clients | High for spelling |
| ./characters | CHARACTER_CULL_MARGIN | value | src/assets/characterBatch.ts:565 | 26 | External ./characters clients | High for spelling |
| ./webgpu | SKY_PROBE_SPACING | value | src/webgpu/sky/clouds.ts:82 | 25 | External ./webgpu clients | High for spelling |
| ./urban | DEFAULT_KNOCK_DRAG | value | src/world/knockables.ts:86 | 25 | External ./urban clients | High for spelling |
| ./urban | PED_STAGGER_SECONDS | value | src/ai/sidewalks.ts:754 | 25 | External ./urban clients | High for spelling |
| ./vehicles | STUNT_PER_HALF_TURN | value | src/physics/stunts.ts:16 | 25 | External ./vehicles clients | High for spelling |
| ./characters | HUMANOID_GRIP_L | value | src/assets/humanoid/rig.ts:83 | 25 | src/assets/humanoid/glb.ts | High for spelling |
| . | SHADOW_CASTER_REACH | value | src/world/sunShadow.ts:23 | 24 | External . clients | High for spelling |
| ./experimental | RESOLVED_LIMIT | value | src/experimental/components/resolve.ts:39 | 24 | External ./experimental clients | High for spelling |
| ./experimental | BAY_MOVEMENT_BURST_M | value | src/experimental/bayAuthority.ts:3 | 24 | External ./experimental clients | High for spelling |
| ./vehicles | NEAR_MISS_MIN_GAP | value | src/physics/stunts.ts:113 | 24 | External ./vehicles clients | High for spelling |
| ./vehicles | CHARRED_ROUGHNESS | value | src/assets/carWear.ts:159 | 24 | External ./vehicles clients | High for spelling |
| ./vehicles | TOP_GEAR_HEADROOM | value | src/audio/carSound.ts:105 | 24 | External ./vehicles clients | High for spelling |
| ./vehicles | DOWNSHIFT_DRIVING | value | src/audio/carSound.ts:109 | 24 | External ./vehicles clients | High for spelling |
| ./vehicles | DOWNSHIFT_COASTING | value | src/audio/carSound.ts:110 | 24 | External ./vehicles clients | High for spelling |
| ./vehicles | CARJACK_WINDOW_MS | value | src/audio/carSound.ts:346 | 24 | External ./vehicles clients | High for spelling |
| . | RAIN_SHADOW_KEEP | value | src/world/weatherCycle.ts:12 | 23 | External . clients | High for spelling |
| ./experimental | ENTITIES_LIMIT | value | src/experimental/components/document.ts:23 | 23 | External ./experimental clients | High for spelling |
| ./webgpu | HAZE_FALLOFF | value | src/webgpu/sky/froxels.ts:97 | 23 | src/webgpu/sky/farFog.ts | High for spelling |
| ./urban | STEAM_HALF_EXTENT | value | src/world/steamVents.ts:25 | 23 | External ./urban clients | High for spelling |
| ./vehicles | CHAIN_FUSE_SPREAD | value | src/physics/vehicleDamage.ts:176 | 23 | External ./vehicles clients | High for spelling |
| ./vehicles | STUNT_PER_SECOND | value | src/physics/stunts.ts:14 | 23 | External ./vehicles clients | High for spelling |
| ./vehicles | STINGER_ROAD_WIDTH | value | src/physics/stinger.ts:17 | 23 | External ./vehicles clients | High for spelling |
| ./vehicles | PARAM_INTERVAL | value | src/audio/carSound.ts:344 | 23 | External ./vehicles clients | High for spelling |
| ./vehicles | ROAD_SOUND_SPEED | value | src/audio/roadSound.ts:17 | 23 | External ./vehicles clients | High for spelling |
| . | SHADOW_VIEW_MARGIN | value | src/world/sunShadow.ts:19 | 22 | External . clients | High for spelling |
| ./urban | STEAM_VENT_ODDS | value | src/world/steamVents.ts:27 | 22 | External ./urban clients | High for spelling |
| ./urban | NEON_SOURCE_STRIDE | value | src/webgpu/grade/neonReflect.ts:12 | 22 | External ./urban clients | High for spelling |
| ./urban | NEON_REFLECT_PIECE | value | src/webgpu/grade/neonReflect.ts:14 | 22 | External ./urban clients | High for spelling |
| ./urban | POLE_BOUNCE_TIME | value | src/world/poles.ts:61 | 22 | External ./urban clients | High for spelling |
| ./urban | PED_PUNCH_REACH | value | src/ai/sidewalks.ts:762 | 22 | External ./urban clients | High for spelling |
| ./urban | PED_SHOOT_RANGE | value | src/ai/sidewalks.ts:765 | 22 | External ./urban clients | High for spelling |
| ./vehicles | CAR_RESTITUTION | value | src/physics/vehicleContacts.ts:25 | 22 | External ./vehicles clients | High for spelling |
| ./vehicles | NEAR_MISS_REPEAT | value | src/physics/stunts.ts:117 | 22 | External ./vehicles clients | High for spelling |
| ./vehicles | NITRO_DRIFT_SLIP | value | src/physics/nitro.ts:22 | 22 | External ./vehicles clients | High for spelling |
| ./experimental | BAY_MOVEMENT_MPS | value | src/experimental/bayAuthority.ts:2 | 21 | External ./experimental clients | High for spelling |
| ./experimental | PROJECT_BIN_DAYS | value | src/experimental/projectStore.ts:149 | 21 | External ./experimental clients | High for spelling |
| ./webgpu | GI_BOUNCE_GAIN | value | src/webgpu/lighting/gi.ts:317 | 21 | src/webgpu/post/post.ts | High for spelling |
| ./urban | STEAM_BLOCK_SIZE | value | src/world/steamVents.ts:24 | 21 | External ./urban clients | High for spelling |
| ./urban | STEAM_ROAD_WIDTH | value | src/world/steamVents.ts:26 | 21 | External ./urban clients | High for spelling |
| ./urban | RUBBLE_CAPACITY | value | src/vfx/rubble.ts:110 | 21 | src/vfx/destruction.ts | High for spelling |
| ./vehicles | PIT_MIN_OWN_SPEED | value | src/physics/vehicleContacts.ts:383 | 21 | External ./vehicles clients | High for spelling |
| ./vehicles | NITRO_DRIFT_SPEED | value | src/physics/nitro.ts:23 | 21 | External ./vehicles clients | High for spelling |
| . | RAIN_FILL_GAIN | value | src/world/weatherCycle.ts:11 | 20 | External . clients | High for spelling |
| ./urban | WALL_BLAST_OUT | value | src/world/breaches.ts:518 | 20 | External ./urban clients | High for spelling |
| ./urban | PED_KO_SECONDS | value | src/ai/sidewalks.ts:756 | 20 | External ./urban clients | High for spelling |
| ./vehicles | IMPACT_THRESHOLD | value | src/physics/vehicleDamage.ts:43 | 20 | External ./vehicles clients | High for spelling |
| ./vehicles | CHAIN_FUSE_MIN | value | src/physics/vehicleDamage.ts:175 | 20 | External ./vehicles clients | High for spelling |
| ./vehicles | STUNT_PER_METRE | value | src/physics/stunts.ts:15 | 20 | External ./vehicles clients | High for spelling |
| ./vehicles | NEAR_MISS_DIST | value | src/physics/stunts.ts:112 | 20 | External ./vehicles clients | High for spelling |
| ./vehicles | NEAR_MISS_SPEED | value | src/physics/stunts.ts:115 | 20 | External ./vehicles clients | High for spelling |
| ./vehicles | CAR_NOISE_SIZE | value | src/assets/carWear.ts:52 | 20 | External ./vehicles clients | High for spelling |
| ./vehicles | TINE_SPACING | value | src/audio/roadSound.ts:21 | 20 | External ./vehicles clients | High for spelling |
| . | PAUSE_GAP_MS | value | src/core/frameStats.ts:113 | 19 | External . clients | High for spelling |
| . | RAIN_SUN_CUT | value | src/world/weatherCycle.ts:10 | 19 | External . clients | High for spelling |
| ./webgpu | CLOUD_BASE | value | src/webgpu/sky/clouds.ts:54 | 19 | src/experimental/planet/clouds.ts + 1 | High for spelling |
| ./webgpu | FOG_FALLOFF | value | src/webgpu/sky/froxels.ts:95 | 19 | src/webgpu/sky/farFog.ts | High for spelling |
| ./urban | ALONG_TRAVEL | value | src/world/poles.ts:63 | 19 | External ./urban clients | High for spelling |
| ./urban | RUBBLE_GRAVITY | value | src/vfx/rubble.ts:477 | 19 | src/vfx/destruction.ts | High for spelling |
| ./vehicles | SPIN_FULL_SPEED | value | src/physics/vehicleContacts.ts:41 | 19 | External ./vehicles clients | High for spelling |
| ./vehicles | DAMAGE_PER_MS | value | src/physics/vehicleDamage.ts:44 | 19 | External ./vehicles clients | High for spelling |
| ./vehicles | STUNT_INSANE | value | src/physics/stunts.ts:19 | 19 | External ./vehicles clients | High for spelling |
| ./vehicles | RIM_SPARK_SPEED | value | src/physics/stinger.ts:44 | 19 | External ./vehicles clients | High for spelling |
| ./vehicles | DEBRIS_GRAVITY | value | src/vfx/carDebris.ts:27 | 19 | External ./vehicles clients | High for spelling |
| ./vehicles | DEBRIS_FLOOR | value | src/vfx/carDebris.ts:28 | 19 | External ./vehicles clients | High for spelling |
| ./vehicles | RIBBON_QUADS | value | src/vfx/groundRibbons.ts:27 | 19 | External ./vehicles clients | High for spelling |
| ./vehicles | ENGINE_LEVEL | value | src/audio/carSound.ts:342 | 19 | External ./vehicles clients | High for spelling |
| . | TAP_HUD_REACH | value | src/ui/tap.ts:73 | 18 | External . clients | High for spelling |
| . | AIM_FIRE_AT | value | src/input/aim.ts:17 | 18 | src/input/virtualController.ts | High for spelling |
| . | AIM_TURN_RATE | value | src/input/aim.ts:19 | 18 | External . clients | High for spelling |
| . | AIM_DEADZONE | value | src/input/actions.ts:193 | 18 | External . clients | High for spelling |
| . | SKY_RANGE | value | src/world/contrails.ts:54 | 18 | External . clients | High for spelling |
| ./experimental | BAY_LERP_RATE | value | src/experimental/baySession.ts:18 | 18 | External ./experimental clients | High for spelling |
| ./experimental | SPLAT_CONTACTS | value | src/experimental/splats/splats.ts:33 | 18 | External ./experimental clients | High for spelling |
| ./webgpu | SKY_PROBE_RES | value | src/webgpu/sky/clouds.ts:81 | 18 | External ./webgpu clients | High for spelling |
| ./webgpu | FROXEL_FAR | value | src/webgpu/sky/froxels.ts:36 | 18 | src/webgpu/sky/farFog.ts | High for spelling |
| ./webgpu | FAR_FOG_STEPS | value | src/webgpu/sky/farFog.ts:31 | 18 | External ./webgpu clients | High for spelling |
| ./webgpu | VT_PAGE_WORLD | value | src/webgpu/terrain/terrainVt.ts:33 | 18 | src/webgpu/terrain/surface.ts | High for spelling |
| ./urban | POLE_BOUNCE | value | src/world/poles.ts:60 | 18 | External ./urban clients | High for spelling |
| ./urban | RUBBLE_PROXIES | value | src/vfx/rubble.ts:493 | 18 | src/vfx/destruction.ts | High for spelling |
| ./vehicles | SPIN_FULL_DV | value | src/physics/vehicleContacts.ts:37 | 18 | External ./vehicles clients | High for spelling |
| ./vehicles | STUNT_GREAT | value | src/physics/stunts.ts:18 | 18 | External ./vehicles clients | High for spelling |
| ./vehicles | LANDING_PER_MS | value | src/physics/stunts.ts:104 | 18 | External ./vehicles clients | High for spelling |
| ./vehicles | PART_BOUNCE | value | src/vfx/carDebris.ts:32 | 18 | External ./vehicles clients | High for spelling |
| ./vehicles | DRIFT_GRACE | value | src/vfx/drivingFx.ts:214 | 18 | External ./vehicles clients | High for spelling |
| ./vehicles | SKID_SEGMENT | value | src/vfx/drivingFx.ts:16 | 18 | External ./vehicles clients | High for spelling |
| . | SPRINKLER_ON | value | src/world/worldEffects.ts:62 | 17 | External . clients | High for spelling |
| . | EMIT_INTERVAL | value | src/world/contrails.ts:50 | 17 | External . clients | High for spelling |
| ./webgpu | VT_ATLAS_W | value | src/webgpu/terrain/terrainVt.ts:24 | 17 | External ./webgpu clients | High for spelling |
| ./webgpu | VT_ATLAS_H | value | src/webgpu/terrain/terrainVt.ts:25 | 17 | External ./webgpu clients | High for spelling |
| ./webgpu | VT_MID_SPAN | value | src/webgpu/terrain/terrainVt.ts:43 | 17 | External ./webgpu clients | High for spelling |
| ./vehicles | SPIN_MIN_DV | value | src/physics/vehicleContacts.ts:38 | 17 | External ./vehicles clients | High for spelling |
| ./vehicles | PIT_MIN_SPEED | value | src/physics/vehicleContacts.ts:381 | 17 | External ./vehicles clients | High for spelling |
| ./vehicles | DUST_PER_CAR | value | src/vfx/drivingFx.ts:26 | 17 | External ./vehicles clients | High for spelling |
| ./characters | HUMANOID_FPS | value | src/assets/humanoid/clips.ts:26 | 17 | External ./characters clients | High for spelling |
| . | BEAM_LAMP | value | src/vfx/glowSprites.ts:20 | 16 | src/vfx/carLights.ts | High for spelling |
| . | MAX_POINTS | value | src/world/contrails.ts:49 | 16 | src/webgpu/sky/contrails.ts | High for spelling |
| ./webgpu | FOG_FLOOR | value | src/webgpu/sky/froxels.ts:96 | 16 | src/webgpu/sky/farFog.ts | High for spelling |
| ./webgpu | HAZE_FLOOR | value | src/webgpu/sky/froxels.ts:98 | 16 | src/webgpu/sky/farFog.ts | High for spelling |
| ./webgpu | MAX_METEORS | value | src/webgpu/sky/nightSky.ts:116 | 16 | External ./webgpu clients | High for spelling |
| ./urban | RAIN_THIN | value | src/ai/sidewalks.ts:75 | 16 | External ./urban clients | High for spelling |
| ./urban | RAIN_HURRY | value | src/ai/sidewalks.ts:76 | 16 | External ./urban clients | High for spelling |
| ./vehicles | PART_REST | value | src/vfx/carDebris.ts:30 | 16 | External ./vehicles clients | High for spelling |
| ./vehicles | TYRE_WIDTH | value | src/vfx/drivingFx.ts:12 | 16 | External ./vehicles clients | High for spelling |
| ./vehicles | SPRAY_WET | value | src/vfx/drivingFx.ts:32 | 16 | External ./vehicles clients | High for spelling |
| ./vehicles | UPSHIFT_AT | value | src/audio/carSound.ts:107 | 16 | External ./vehicles clients | High for spelling |
| ./vehicles | CLUTCH_SPEED | value | src/audio/carSound.ts:114 | 16 | External ./vehicles clients | High for spelling |
| ./vehicles | WARM_BLIP | value | src/audio/carSound.ts:120 | 16 | External ./vehicles clients | High for spelling |
| ./experimental | SPLAT_LAMPS | value | src/experimental/splats/splats.ts:31 | 15 | External ./experimental clients | High for spelling |
| ./urban | SIREN_SLOTS | value | src/world/worldLight.ts:34 | 15 | External ./urban clients | High for spelling |
| ./urban | BLAST_SLOTS | value | src/world/worldLight.ts:43 | 15 | External ./urban clients | High for spelling |
| ./urban | POLE_HURT | value | src/world/poles.ts:54 | 15 | External ./urban clients | High for spelling |
| ./urban | MAX_FLYERS | value | src/vfx/knockFx.ts:24 | 15 | External ./urban clients | High for spelling |
| ./vehicles | MAX_ROLL | value | src/vfx/carBody.ts:57 | 15 | External ./vehicles clients | High for spelling |
| ./vehicles | DRIFT_RATE | value | src/vfx/drivingFx.ts:212 | 15 | External ./vehicles clients | High for spelling |
| ./vehicles | FREE_REV | value | src/audio/carSound.ts:116 | 15 | External ./vehicles clients | High for spelling |
| ./webgpu | MAX_COMETS | value | src/webgpu/sky/nightSky.ts:114 | 14 | External ./webgpu clients | High for spelling |
| ./urban | MAX_SPRAYS | value | src/vfx/knockFx.ts:30 | 14 | External ./urban clients | High for spelling |
| ./vehicles | PIT_TURN | value | src/physics/vehicleContacts.ts:385 | 14 | External ./vehicles clients | High for spelling |
| ./vehicles | SKID_BREAK | value | src/vfx/drivingFx.ts:18 | 14 | External ./vehicles clients | High for spelling |
| ./webgpu | FLUID_NX | value | src/webgpu/water/fluid3d.ts:20 | 13 | External ./webgpu clients | High for spelling |
| ./webgpu | FLUID_NY | value | src/webgpu/water/fluid3d.ts:21 | 13 | External ./webgpu clients | High for spelling |
| ./webgpu | FLUID_NZ | value | src/webgpu/water/fluid3d.ts:22 | 13 | External ./webgpu clients | High for spelling |
| ./characters | BAKE_FPS | value | src/animation/bakedTrack.ts:7 | 13 | src/animation/retarget.ts + 1 | High for spelling |
| ./webgpu | HIZ_MIPS | value | src/webgpu/post/hiz.ts:20 | 12 | src/webgpu/post/ssr.ts | High for spelling |
| ./webgpu | VT_GRID | value | src/webgpu/terrain/terrainVt.ts:32 | 12 | src/webgpu/terrain/surface.ts | High for spelling |
| ./webgpu | TOPDOWN | value | src/webgpu/post/topdown.ts:20 | 11 | src/webgpu/foliage/trees.ts | High for spelling |
