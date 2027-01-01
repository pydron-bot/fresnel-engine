# Game startup coverage

Each row belongs to the named game. Fresh Chromium context per launch, SwiftShader, 800 × 450, service workers blocked. From navigation through load (also waiting for Curbside and Night Drive loaders to hide and TETHER spectator controls to appear) plus 20 seconds, then a screenshot. Clicks start Storm Rescue and Night Round. The standalone paths use their own bundles. Ranges belong to this sample only. Loading screens, later levels, other graphics backends, worker threads and user actions can change the result.

## Sessions (11)

| Game | Launch | All local JS bytes | With a coverage record | Outside executed ranges | Whole recorded files with zero coverage | Chromium |
| --- | --- | --- | --- | --- | --- | --- |
| Curbside | curbside-city/index.html?detail=1&sport=1&vehicle=sports&hour=17.5 | 6223386 | 6165857 | 3234755 | 0 | 153.0.8010.12 |
| TETHER | tethered/index.html?watch&map=rift&seed=1 | 3594999 | 3594999 | 1967050 | 0 | 153.0.8010.12 |
| Storm Rescue | storm-rescue/index.html then Cast off | 2483234 | 2483234 | 1286866 | 0 | 153.0.8010.12 |
| Night Drive | night-drive/index.html | 2678589 | 2647818 | 1314003 | 0 | 153.0.8010.12 |
| Night Round | first-game/index.html then Start | 2806262 | 2806262 | 1518057 | 0 | 153.0.8010.12 |
| Exo Genesis | exogenesis/index.html?auto=1 | 2667174 | 2667174 | 1479617 | 0 | 153.0.8010.12 |
| Sign Off | signoff/index.html?auto=1 | 2418526 | 2418526 | 1523731 | 0 | 153.0.8010.12 |
| Tailings Basin | tether-arena/index.html?demo=auto | 2662071 | 2662071 | 1449835 | 0 | 153.0.8010.12 |
| Alpine Rally | alpine-sandbox/index.html?demo=auto | 2610229 | 2610229 | 1402033 | 0 | 153.0.8010.12 |
| Curbside standalone | curbside/index.html?detail=1&sport=1&vehicle=sports&hour=17.5 | 5537630 | 5480101 | 2849941 | 0 | 153.0.8010.12 |
| TETHER standalone | tether/index.html?watch&map=rift&seed=1 | 2999743 | 2999743 | 1638482 | 0 | 153.0.8010.12 |

Sizes are decoded UTF-8 source bytes, once per local .js path per session. An unrecorded response may be a preload or worker. It contributes no bytes to the outside-executed-ranges column. High confidence in the observed ranges, low in any inference about later play. A gap may contain punctuation or declarations. These counts do not measure transfer savings, parse time, GPU work or memory.

## Curbside (182)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| assets/curbside-BdvJ7NGS.js | 1454136 | 765366 | 21566 @ 726921 | V8 sample |
| assets/three-webgpu-DUZw6w9z.js | 783277 | 393610 | 26890 @ 589785 | V8 sample |
| assets/three-core-BydWgMk4.js | 393841 | 264375 | 17877 @ 166176 | V8 sample |
| assets/three-vendor-Va3Ae-G1.js | 366665 | 197308 | 52915 @ 255370 | V8 sample |
| assets/dmsSupervisor-DnDtpaXt.js | 215951 | 180997 | 36617 @ 2227 | V8 sample |
| assets/occlusion-B77o-Fs_.js | 337218 | 177907 | 13509 @ 212056 | V8 sample |
| assets/index-1WrZu7fV.js | 278194 | 139126 | 11142 @ 231729 | V8 sample |
| assets/islandClutter-CRxeqo0V.js | 209512 | 94769 | 5870 @ 50325 | V8 sample |
| assets/gamePipeline-C2E_ENQY.js | 128521 | 49609 | 2432 @ 82617 | V8 sample |
| assets/musicEngine-BLan8HB7.js | 49637 | 44137 | 35539 @ 14066 | V8 sample |
| assets/hyperTrees-Cmz2CN43.js | 34191 | 32809 | 12822 @ 21312 | V8 sample |
| assets/cityMap-CxDihPzl.js | 95437 | 32184 | 3789 @ 43527 | V8 sample |
| assets/faceMotion-BIh8TwPA.js | 35599 | 31319 | 6554 @ 22545 | V8 sample |
| assets/character-zzM40JZL.js | 44500 | 30457 | 10530 @ 2723 | V8 sample |
| assets/hyperBiomes-DVXe5Ywv.js | 34495 | 30292 | 10055 @ 24300 | V8 sample |
| assets/clouds-D_bFTuW7.js | 61954 | 26978 | 11370 @ 50361 | V8 sample |
| assets/body-zFhciTZ1.js | 28046 | 25576 | 19092 @ 8844 | V8 sample |
| assets/gameSky-C4P4CFDc.js | 51709 | 24330 | 2475 @ 19490 | V8 sample |
| assets/GLTFLoader-Cy6_3n9c.js | 46209 | 23053 | 2445 @ 31335 | V8 sample |
| assets/roads-DUXB-KcB.js | 27770 | 23018 | 12089 @ 14282 | V8 sample |
| assets/islandBuildings-DodGlOMg.js | 26915 | 22453 | 16998 @ 7000 | V8 sample |
| assets/surface-DSDkz6Gt.js | 23395 | 21924 | 10475 @ 12783 | V8 sample |
| assets/frontDoor-Cvrz38B1.js | 50220 | 20436 | 3097 @ 46993 | V8 sample |
| assets/waterWakes-5SP-5hmu.js | 21971 | 20161 | 5724 @ 16172 | V8 sample |
| assets/animator-NixDyXwC.js | 30646 | 17877 | 3579 @ 26885 | V8 sample |
| assets/stations-nWkx-Gur.js | 88816 | 17380 | 3109 @ 19540 | V8 sample |
| assets/mountainLand-D5lQvm4h.js | 21090 | 16597 | 5360 @ 11057 | V8 sample |
| assets/debugDiagnostics-DGvXPQ07.js | 29256 | 14987 | 6414 @ 21299 | V8 sample |
| assets/checkedEnvironment-BJv8PlYe.js | 56068 | 14532 | 2868 @ 19246 | V8 sample |
| assets/cameraOptics-f-ScgJsK.js | 15260 | 13719 | 3085 @ 11660 | V8 sample |
| assets/characterBatch-B36bzwSY.js | 40335 | 13210 | 1480 @ 28559 | V8 sample |
| assets/character-CHL5R4_z.js | 25154 | 12600 | 2267 @ 22732 | V8 sample |
| assets/dynamics-DzDEasny.js | 13047 | 12421 | 3383 @ 4546 | V8 sample |
| assets/effects-DUlJ02RP.js | 12737 | 12205 | 2443 @ 109 | V8 sample |
| assets/hyperUndergrowth-BIQznMlb.js | 13011 | 12110 | 7239 @ 5699 | V8 sample |
| assets/soundSpace-BwIAVKC2.js | 11863 | 11683 | 9237 @ 2574 | V8 sample |
| assets/KTX2Loader-w272D57S.js | 101514 | 11457 | 5192 @ 93496 | V8 sample |
| assets/hyperTextures-eg_Kpzf-.js | 17353 | 10561 | 7081 @ 10121 | V8 sample |
| assets/tap-RiufZ2fV.js | 12922 | 10307 | 2611 @ 2408 | V8 sample |
| assets/worldLift-CHDbvlEr.js | 10936 | 10101 | 6804 @ 967 | V8 sample |
| assets/profile-Bo-bHPNA.js | 15143 | 9931 | 2214 @ 3257 | V8 sample |
| assets/bvhRetarget-DVFCbD0G.js | 11927 | 9890 | 3909 @ 7192 | V8 sample |
| assets/stormFront-FzvOCp2y.js | 10153 | 9800 | 3087 @ 7028 | V8 sample |
| assets/renderer-u1yLwhnd.js | 19863 | 9760 | 4981 @ 10176 | V8 sample |
| assets/hudScreens-CHXVrGAB.js | 13406 | 9441 | 1329 @ 10874 | V8 sample |
| assets/stormSea-Gm6RGDLM.js | 29709 | 9011 | 1453 @ 5943 | V8 sample |
| assets/effects-DvmbhnWV.js | 16974 | 8634 | 3281 @ 848 | V8 sample |
| assets/meshArrays-Cjv-huVJ.js | 29632 | 8480 | 1592 @ 21901 | V8 sample |
| assets/bandKit-Dd3i6xpO.js | 9839 | 8373 | 3144 @ 2123 | V8 sample |
| assets/carDamage-BDSnHHGv.js | 13212 | 8273 | 2120 @ 9210 | V8 sample |
| assets/reactingGround-Duh6XToX.js | 18983 | 7634 | 3251 @ 8983 | V8 sample |
| assets/soundDesk-oEx0696v.js | 11682 | 7587 | 5066 @ 6584 | V8 sample |
| assets/ConvexHull-FhShzXHK.js | 7808 | 7583 | 5591 @ 165 | V8 sample |
| assets/BufferGeometryUtils-Du5wQuHV.js | 9000 | 7534 | 4476 @ 4483 | V8 sample |
| assets/wideSound-BWXhYO7x.js | 8270 | 7268 | 5282 @ 1078 | V8 sample |
| assets/disturbers-DEyQuZIQ.js | 9771 | 6941 | 3413 @ 837 | V8 sample |
| assets/perfRecording-CejVEf-J.js | 6829 | 6720 | 3393 @ 1964 | V8 sample |
| assets/fire-Be17q1tV.js | 17132 | 6422 | 2304 @ 14691 | V8 sample |
| assets/terrainLod-BAuv1X2s.js | 6761 | 6212 | 6139 @ 575 | V8 sample |
| assets/impostor-C01vG_MC.js | 6697 | 6181 | 5352 @ 1304 | V8 sample |
| assets/cloudSheet-Cbi2eoyC.js | 6422 | 6014 | 5230 @ 1167 | V8 sample |
| assets/pedestrianAI-LTFteOW0.js | 11812 | 5827 | 1132 @ 7795 | V8 sample |
| assets/coastGround-B_0od9_W.js | 7234 | 5241 | 3362 @ 3807 | V8 sample |
| assets/collision-DgW3TWZ2.js | 9131 | 5129 | 2707 @ 6379 | V8 sample |
| assets/weather-BdHMqWx5.js | 8802 | 4877 | 2364 @ 4703 | V8 sample |
| assets/mixer-uBluK91k.js | 4882 | 4766 | 3799 @ 1066 | V8 sample |
| assets/material-BV7gSkm8.js | 9770 | 4635 | 3736 @ 1695 | V8 sample |
| assets/lensFlares-LygLaSKE.js | 13970 | 4619 | 1563 @ 9945 | V8 sample |
| assets/curbsideSettings-clA5rfw-.js | 10814 | 4579 | 1351 @ 391 | V8 sample |
| assets/islandMap-Djyme5oJ.js | 10541 | 4496 | 2479 @ 6291 | V8 sample |
| assets/audio-C6iDLSis.js | 5026 | 4374 | 2607 @ 2402 | V8 sample |
| assets/foliageKinds-D_Uydht1.js | 20632 | 4304 | 2529 @ 347 | V8 sample |
| assets/framePacer-C2S6B8Mz.js | 4154 | 4128 | 4035 @ 8 | V8 sample |
| assets/weatherSound-BnJoHilu.js | 4067 | 3985 | 2944 @ 1106 | V8 sample |
| assets/worldLight-gKk-IGvK.js | 25416 | 3845 | 828 @ 4061 | V8 sample |
| assets/vehicleDamage-CZ0kZEk4.js | 6943 | 3733 | 718 @ 2246 | V8 sample |
| assets/mobileBudget-DhphvkQR.js | 5989 | 3664 | 2316 @ 3621 | V8 sample |
| assets/foliageField-CbDpmYlR.js | 31960 | 3554 | 1183 @ 2773 | V8 sample |
| assets/animatedPerson-CZiq0bpV.js | 3862 | 3316 | 2076 @ 1753 | V8 sample |
| assets/musicTypes-CeomiF9x.js | 3812 | 3309 | 970 @ 166 | V8 sample |
| assets/carLights-CEA3IRm9.js | 6912 | 3258 | 579 @ 3277 | V8 sample |
| assets/vehicle-BpdRaey0.js | 11417 | 3225 | 2250 @ 6542 | V8 sample |
| assets/roadGraph-C6WC8Tkh.js | 9264 | 3072 | 966 @ 100 | V8 sample |
| assets/input-C6fjXe62.js | 6067 | 3064 | 836 @ 260 | V8 sample |
| assets/rendererRecovery-CHit98-1.js | 3543 | 3052 | 1633 @ 1852 | V8 sample |
| assets/autopilot-v8ozt8NW.js | 3395 | 2887 | 2478 @ 900 | V8 sample |
| assets/rack-C21CWHli.js | 2896 | 2794 | 2380 @ 392 | V8 sample |
| assets/roadConditions-BtUmPO8D.js | 3428 | 2646 | 2512 @ 61 | V8 sample |
| assets/frameStats-DrEj4jVk.js | 4482 | 2604 | 823 @ 206 | V8 sample |
| assets/brokenPieces-C64KgfBH.js | 8504 | 2588 | 1273 @ 5151 | V8 sample |
| assets/camera-3RZZOE1g.js | 5616 | 2445 | 954 @ 786 | V8 sample |
| assets/supportGraph-B1Ho5Btb.js | 2396 | 2370 | 2311 @ 68 | V8 sample |
| assets/debris-CoVRWesu.js | 3831 | 2273 | 1389 @ 1152 | V8 sample |
| assets/storage-BRdmHSW7.js | 2952 | 2269 | 1082 @ 1846 | V8 sample |
| assets/tex-CpZ6sMMw.js | 3797 | 2251 | 1930 @ 1808 | V8 sample |
| assets/flashLights-B5F7IWy-.js | 3405 | 2231 | 816 @ 2572 | V8 sample |
| assets/lampStreaks-BhSMm6fx.js | 3610 | 2216 | 2085 @ 1491 | V8 sample |
| assets/workletEffect-DLXvcktY.js | 2298 | 2213 | 673 @ 1197 | V8 sample |
| assets/particles-CPFN5tTv.js | 7886 | 2202 | 1507 @ 5180 | V8 sample |
| assets/cachedSkyClouds-SwV__ia6.js | 25828 | 2133 | 378 @ 20133 | V8 sample |
| assets/menuNav-DyJ6cBIX.js | 3133 | 2099 | 1199 @ 969 | V8 sample |
| assets/stormFront-Dk40wF8J.js | 3791 | 2073 | 705 @ 3010 | V8 sample |
| assets/foamField-ChZRDhzx.js | 4443 | 1880 | 932 @ 1327 | V8 sample |
| assets/neonReflect-BM9kLUwI.js | 3663 | 1861 | 838 @ 2650 | V8 sample |
| assets/arcadeVehicle-Cy7pfbdB.js | 4581 | 1847 | 545 @ 3645 | V8 sample |
| assets/gltfLibrary-fUqaR3Ye.js | 4549 | 1771 | 367 @ 654 | V8 sample |
| assets/decals-DMSnerom.js | 6038 | 1531 | 1069 @ 4450 | V8 sample |
| assets/ghostTrack-TgXzEPfb.js | 1496 | 1463 | 1454 @ 25 | V8 sample |
| assets/curbsideProgression-D6aPLu-x.js | 3196 | 1438 | 560 @ 1389 | V8 sample |
| assets/timing-C49RDGtF.js | 1954 | 1408 | 563 @ 589 | V8 sample |
| assets/bloom-D_GGdEiU.js | 6092 | 1398 | 387 @ 4132 | V8 sample |
| assets/puddles-D0_WkY53.js | 4609 | 1261 | 699 @ 2318 | V8 sample |
| assets/profiler-BfhGAyWJ.js | 5369 | 1243 | 212 @ 3731 | V8 sample |
| assets/shareText-C_cWEM5n.js | 1275 | 1238 | 1238 @ 0 | V8 sample |
| assets/bayWeather-CmfJZtsB.js | 1529 | 1233 | 841 @ 76 | V8 sample |
| assets/lifecycle-roZ3CMQ3.js | 1300 | 1220 | 1220 @ 57 | V8 sample |
| assets/gestures-CbOkSl7x.js | 2073 | 1199 | 668 @ 1367 | V8 sample |
| assets/snowSparkle-Bi3apoX5.js | 1372 | 1185 | 1185 @ 171 | V8 sample |
| assets/weatherCycle-D-rXs_B_.js | 2203 | 1173 | 550 @ 1608 | V8 sample |
| assets/world-VE4vBZz6.js | 2360 | 1144 | 989 @ 907 | V8 sample |
| assets/pose-JX3W9DMC.js | 3644 | 1134 | 438 @ 2773 | V8 sample |
| assets/steamVents-DGItj2dS.js | 3848 | 1134 | 425 @ 2686 | V8 sample |
| assets/songSheet-Bc730_wF.js | 5072 | 1060 | 256 @ 4791 | V8 sample |
| assets/lut-BF-677Cj.js | 1032 | 936 | 936 @ 80 | V8 sample |
| assets/worldEffects-Byz1CFht.js | 3211 | 837 | 456 @ 1904 | V8 sample |
| assets/rigidFragments-AKAFgPiu.js | 6368 | 794 | 282 @ 2125 | V8 sample |
| assets/ownPieces-CYea3kW-.js | 2783 | 787 | 762 @ 1969 | V8 sample |
| assets/glowSprites-C3pu1lfw.js | 5759 | 784 | 169 @ 3378 | V8 sample |
| assets/shaderfx-BSBMfnrW.js | 2614 | 769 | 182 @ 2360 | V8 sample |
| assets/timeOfDay-DMhKdMxP.js | 4826 | 691 | 287 @ 4211 | V8 sample |
| assets/modulepreload-polyfill-B5Qt9EMX.js | 711 | 593 | 593 @ 112 | V8 sample |
| assets/lightingHealth-DeaPicjW.js | 940 | 577 | 220 @ 167 | V8 sample |
| assets/stick-DpCgWgYF.js | 641 | 545 | 449 @ 41 | V8 sample |
| assets/json-CqLS_hoR.js | 552 | 536 | 536 @ 0 | V8 sample |
| assets/preload-helper-Ct5FWWRu.js | 1234 | 489 | 136 @ 845 | V8 sample |
| assets/rainbow-j3Geq4ev.js | 1735 | 469 | 169 @ 870 | V8 sample |
| assets/events-88xollUi.js | 597 | 462 | 445 @ 135 | V8 sample |
| assets/shadowCut-BEfQbRxl.js | 2085 | 462 | 144 @ 1371 | V8 sample |
| assets/spatialHash-D7bzC8jE.js | 1438 | 404 | 210 @ 0 | V8 sample |
| assets/loadProgress-D5i2w7WX.js | 2565 | 379 | 118 @ 837 | V8 sample |
| assets/buoyantHull-Di5KhHXH.js | 4983 | 369 | 201 @ 4212 | V8 sample |
| assets/velocity-CVDZv30C.js | 3000 | 345 | 109 @ 253 | V8 sample |
| assets/quality-llZbfUue.js | 1185 | 343 | 165 @ 989 | V8 sample |
| assets/ubTsl-BvigxGdX.js | 4676 | 323 | 161 @ 4170 | V8 sample |
| assets/loop-BJ3f-Wwe.js | 1740 | 317 | 97 @ 775 | V8 sample |
| assets/saves-BPcP7noX.js | 407 | 317 | 278 @ 99 | V8 sample |
| assets/indexBatch-DCNu0g2h.js | 1710 | 315 | 100 @ 559 | V8 sample |
| assets/environmentBake-C4jyJVF2.js | 2259 | 314 | 115 @ 968 | V8 sample |
| assets/math2d-BI_t7bhX.js | 595 | 288 | 231 @ 199 | V8 sample |
| assets/noise-DCIH1gWm.js | 311 | 268 | 268 @ 20 | V8 sample |
| assets/agxGrade-xclpIGGB.js | 3777 | 257 | 154 @ 2797 | V8 sample |
| assets/gpuIdle-DL78CulO.js | 399 | 247 | 183 @ 182 | V8 sample |
| assets/surfaceFx-CB1wxOrU.js | 838 | 247 | 208 @ 291 | V8 sample |
| assets/random-Dpi83Me5.js | 535 | 244 | 215 @ 303 | V8 sample |
| assets/SkyMesh-Cjr2Kxmc.js | 10372 | 233 | 97 @ 10257 | V8 sample |
| assets/avatar-BTg4OTVC.js | 2373 | 206 | 63 @ 1838 | V8 sample |
| assets/wind-Dc6Uc-lu.js | 3273 | 168 | 70 @ 3070 | V8 sample |
| assets/twinShape-B6d3NGlS.js | 3954 | 153 | 62 @ 2296 | V8 sample |
| assets/interiorRoom-ChQxXhY2.js | 2532 | 78 | 11 @ 345 | V8 sample |
| assets/browserClick-CMXj6MxQ.js | 148 | 75 | 75 @ 50 | V8 sample |
| assets/compileAhead-BshXMVP8.js | 825 | 74 | 25 @ 156 | V8 sample |
| assets/districtPlanting-D9uUhCJb.js | 412 | 51 | 28 @ 325 | V8 sample |
| assets/chords-CovgMOTa.js | 1984 | 41 | 12 @ 850 | V8 sample |
| assets/curbsideRelease-DJhF5F2V.js | 310 | 41 | 19 @ 153 | V8 sample |
| assets/curbsideLook-CXO9zt61.js | 2252 | 36 | 21 @ 1980 | V8 sample |
| assets/interpolation-Cp8ly6CF.js | 952 | 29 | 16 @ 143 | V8 sample |
| assets/prewarmTextures-oJH3o3Jr.js | 184 | 20 | 13 @ 102 | V8 sample |
| assets/ripples-gUKbXlaP.js | 1074 | 19 | 19 @ 937 | V8 sample |
| assets/bakedTrack-miMHQSAo.js | 891 | 9 | 9 @ 328 | V8 sample |
| assets/fxNoise-C5RA5qpU.js | 1409 | 9 | 9 @ 1199 | V8 sample |
| assets/opticalEffects-CXuxszIp.js | 1703 | 8 | 4 @ 358 | V8 sample |
| assets/carShading-dGS_VFrF.js | 2237 | 0 | — | V8 sample |
| assets/openHeap-Bl2DBisq.js | 784 | 0 | — | V8 sample |
| assets/peopleSpec-BzxrF2jz.js | 2088 | 0 | — | V8 sample |
| assets/quickTaps-DauiUfMc.js | 48 | 0 | — | V8 sample |
| assets/release-TbeqsHKK.js | 43 | 0 | — | V8 sample |
| assets/render-lab/basis/basis_transcoder.js | 57529 | — | — | No page coverage record |
| assets/rig-AqnVA9yH.js | 2972 | 0 | — | V8 sample |
| assets/starCatalog-BmXG4UWH.js | 73395 | 0 | — | V8 sample |
| assets/steps-08r0PnU-.js | 275 | 0 | — | V8 sample |
| assets/vehicles-CsgfctGu.js | 7309 | 0 | — | V8 sample |
| assets/version-sWi7vAeB.js | 34 | 0 | — | V8 sample |

## TETHER (88)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| assets/three-webgpu-DUZw6w9z.js | 783277 | 412750 | 26890 @ 589785 | V8 sample |
| assets/three-core-BydWgMk4.js | 393841 | 293184 | 17877 @ 166176 | V8 sample |
| assets/three-vendor-Va3Ae-G1.js | 366665 | 197308 | 52915 @ 255370 | V8 sample |
| assets/occlusion-B77o-Fs_.js | 337218 | 180859 | 13509 @ 212056 | V8 sample |
| assets/dmsSupervisor-DnDtpaXt.js | 215951 | 152921 | 21426 @ 194311 | V8 sample |
| assets/tethered-yYbcpr6x.js | 157853 | 103668 | 6985 @ 49645 | V8 sample |
| assets/render-CKUNeBVb.js | 149071 | 75394 | 10662 @ 109585 | V8 sample |
| assets/gamePipeline-C2E_ENQY.js | 128521 | 72337 | 6021 @ 50570 | V8 sample |
| assets/world-DbPbHvri.js | 90115 | 66239 | 9151 @ 73866 | V8 sample |
| assets/clouds-D_bFTuW7.js | 61954 | 50500 | 27570 @ 19617 | V8 sample |
| assets/bot-Cnp53nHW.js | 49646 | 30687 | 3107 @ 24914 | V8 sample |
| assets/gameSky-C4P4CFDc.js | 51709 | 26105 | 2475 @ 19490 | V8 sample |
| assets/musicEngine-BLan8HB7.js | 49637 | 25928 | 5304 @ 42157 | V8 sample |
| assets/hud-DM8kHExi.js | 38248 | 25850 | 4204 @ 10090 | V8 sample |
| assets/GLTFLoader-Cy6_3n9c.js | 46209 | 22962 | 1828 @ 38833 | V8 sample |
| assets/surface-DSDkz6Gt.js | 23395 | 21652 | 10475 @ 12783 | V8 sample |
| assets/checkedEnvironment-BJv8PlYe.js | 56068 | 19714 | 7480 @ 37203 | V8 sample |
| assets/models-BsFSk0fL.js | 47722 | 17797 | 3272 @ 40340 | V8 sample |
| assets/cameraOptics-f-ScgJsK.js | 15260 | 13719 | 3085 @ 11660 | V8 sample |
| assets/tap-RiufZ2fV.js | 12922 | 10708 | 2611 @ 2408 | V8 sample |
| assets/worldLift-CHDbvlEr.js | 10936 | 10267 | 6804 @ 967 | V8 sample |
| assets/renderer-u1yLwhnd.js | 19863 | 9734 | 4981 @ 10176 | V8 sample |
| assets/weather-BdHMqWx5.js | 8802 | 8346 | 7577 @ 1139 | V8 sample |
| assets/bandKit-Dd3i6xpO.js | 9839 | 8219 | 3144 @ 2123 | V8 sample |
| assets/BufferGeometryUtils-Du5wQuHV.js | 9000 | 7483 | 4476 @ 4483 | V8 sample |
| assets/particles-CPFN5tTv.js | 7886 | 7393 | 3082 @ 1749 | V8 sample |
| assets/perfRecording-CejVEf-J.js | 6829 | 6720 | 3393 @ 1964 | V8 sample |
| assets/terrainLod-BAuv1X2s.js | 6761 | 6212 | 6139 @ 575 | V8 sample |
| assets/map-DPibIAwq.js | 184573 | 5658 | 5649 @ 178433 | V8 sample |
| assets/soundSpace-BwIAVKC2.js | 11863 | 4650 | 1077 @ 7689 | V8 sample |
| assets/frameStats-DrEj4jVk.js | 4482 | 3881 | 2010 @ 1844 | V8 sample |
| assets/tex-CpZ6sMMw.js | 3797 | 3616 | 3500 @ 238 | V8 sample |
| assets/physics-DDi_Jzpm.js | 13141 | 3561 | 733 @ 536 | V8 sample |
| assets/match-YRpLfat8.js | 13979 | 3520 | 1746 @ 8593 | V8 sample |
| assets/roadConditions-BtUmPO8D.js | 3428 | 3205 | 2512 @ 61 | V8 sample |
| assets/formantVoice-CqiIOFRn.js | 3954 | 3017 | 3017 @ 920 | V8 sample |
| assets/rendererRecovery-CHit98-1.js | 3543 | 2947 | 1633 @ 1852 | V8 sample |
| assets/storage-BRdmHSW7.js | 2952 | 2900 | 1904 @ 1024 | V8 sample |
| assets/velocity-CVDZv30C.js | 3000 | 2656 | 1031 @ 1938 | V8 sample |
| assets/loadProgress-D5i2w7WX.js | 2565 | 2525 | 1324 @ 53 | V8 sample |
| assets/timeOfDay-DMhKdMxP.js | 4826 | 2330 | 1023 @ 2822 | V8 sample |
| assets/musicDirector-TBtMIqoo.js | 4092 | 2275 | 841 @ 2056 | V8 sample |
| assets/musicTypes-CeomiF9x.js | 3812 | 2116 | 518 @ 3059 | V8 sample |
| assets/stormFront-Dk40wF8J.js | 3791 | 2076 | 705 @ 3010 | V8 sample |
| assets/weatherCycle-D-rXs_B_.js | 2203 | 1982 | 1571 @ 587 | V8 sample |
| assets/clusteredLights-BaPUIqzq.js | 12494 | 1645 | 469 @ 5749 | V8 sample |
| assets/decals-DMSnerom.js | 6038 | 1539 | 1069 @ 4450 | V8 sample |
| assets/gestures-CbOkSl7x.js | 2073 | 1527 | 731 @ 47 | V8 sample |
| assets/ghostTrack-TgXzEPfb.js | 1496 | 1463 | 1454 @ 25 | V8 sample |
| assets/agxGrade-xclpIGGB.js | 3777 | 1457 | 1239 @ 1358 | V8 sample |
| assets/timing-C49RDGtF.js | 1954 | 1408 | 563 @ 589 | V8 sample |
| assets/timestep-C7j8XDex.js | 2086 | 1251 | 763 @ 953 | V8 sample |
| assets/bayWeather-CmfJZtsB.js | 1529 | 1233 | 841 @ 76 | V8 sample |
| assets/bloom-D_GGdEiU.js | 6092 | 1226 | 386 @ 3746 | V8 sample |
| assets/shieldDome-DcHvmMpO.js | 2073 | 1205 | 1144 @ 905 | V8 sample |
| assets/preload-helper-Ct5FWWRu.js | 1234 | 1183 | 1144 @ 73 | V8 sample |
| assets/world-VE4vBZz6.js | 2360 | 1144 | 989 @ 907 | V8 sample |
| assets/rules-CLisGMRV.js | 1862 | 1106 | 860 @ 601 | V8 sample |
| assets/shaderfx-BSBMfnrW.js | 2614 | 1067 | 190 @ 1067 | V8 sample |
| assets/nav-CnGB6E0A.js | 8448 | 940 | 182 @ 2337 | V8 sample |
| assets/rainbow-j3Geq4ev.js | 1735 | 915 | 699 @ 341 | V8 sample |
| assets/shadowCut-BEfQbRxl.js | 2085 | 872 | 201 @ 1534 | V8 sample |
| assets/lifecycle-roZ3CMQ3.js | 1300 | 825 | 201 @ 295 | V8 sample |
| assets/readable-CYi_i5ou.js | 927 | 714 | 338 @ 170 | V8 sample |
| assets/twinShape-B6d3NGlS.js | 3954 | 638 | 120 @ 3024 | V8 sample |
| assets/lightingHealth-DeaPicjW.js | 940 | 634 | 243 @ 401 | V8 sample |
| assets/modulepreload-polyfill-B5Qt9EMX.js | 711 | 593 | 593 @ 112 | V8 sample |
| assets/capture-yURzX1rH.js | 650 | 579 | 428 @ 205 | V8 sample |
| assets/rig-AqnVA9yH.js | 2972 | 577 | 577 @ 1424 | V8 sample |
| assets/math2d-BI_t7bhX.js | 595 | 551 | 551 @ 0 | V8 sample |
| assets/random-Dpi83Me5.js | 535 | 509 | 504 @ 14 | V8 sample |
| assets/surfaceFx-CB1wxOrU.js | 838 | 482 | 274 @ 527 | V8 sample |
| assets/math-82K5HLxY.js | 2271 | 410 | 140 @ 780 | V8 sample |
| assets/tuning-BlF41JGO.js | 1572 | 365 | 359 @ 1162 | V8 sample |
| assets/quality-llZbfUue.js | 1185 | 343 | 165 @ 989 | V8 sample |
| assets/gpuIdle-DL78CulO.js | 399 | 247 | 183 @ 182 | V8 sample |
| assets/steps-08r0PnU-.js | 275 | 245 | 245 @ 0 | V8 sample |
| assets/SkyMesh-Cjr2Kxmc.js | 10372 | 233 | 97 @ 10257 | V8 sample |
| assets/environmentBake-C4jyJVF2.js | 2259 | 206 | 115 @ 968 | V8 sample |
| assets/browserClick-CMXj6MxQ.js | 148 | 75 | 75 @ 50 | V8 sample |
| assets/toNodeMaterial-B4TXckcl.js | 556 | 52 | 35 @ 408 | V8 sample |
| assets/prewarmTextures-oJH3o3Jr.js | 184 | 20 | 13 @ 102 | V8 sample |
| assets/noise-DCIH1gWm.js | 311 | 0 | — | V8 sample |
| assets/quickTaps-DauiUfMc.js | 48 | 0 | — | V8 sample |
| assets/release-DgWzFK14.js | 47 | 0 | — | V8 sample |
| assets/starCatalog-BmXG4UWH.js | 73395 | 0 | — | V8 sample |
| assets/version-sWi7vAeB.js | 34 | 0 | — | V8 sample |
| assets/weapons-CvxWb9Wc.js | 3372 | 0 | — | V8 sample |

## Storm Rescue (1)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| storm-rescue/assets/index-DsV7v7Rz.js | 2483234 | 1286866 | 26855 @ 978544 | V8 sample |

## Night Drive (55)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| assets/three-webgpu-DUZw6w9z.js | 783277 | 444957 | 26890 @ 589785 | V8 sample |
| assets/three-core-BydWgMk4.js | 393841 | 306424 | 18214 @ 119993 | V8 sample |
| assets/three-vendor-Va3Ae-G1.js | 366665 | 197308 | 52915 @ 255370 | V8 sample |
| assets/nightDrive-bHI9qloj.js | 355723 | 119371 | 22650 @ 261030 | V8 sample |
| assets/musicEngine-BLan8HB7.js | 49637 | 35093 | 22270 @ 27335 | V8 sample |
| assets/sculptors-CIsMP0Wb.js | 170771 | 33263 | 9774 @ 91267 | V8 sample |
| assets/fronts-BzNpdJfd.js | 30869 | 30203 | 19500 @ 5023 | V8 sample |
| assets/hyperTrees-Cmz2CN43.js | 34191 | 23041 | 12822 @ 21312 | V8 sample |
| assets/coats-N5Z_WLCZ.js | 45569 | 9989 | 2771 @ 6641 | V8 sample |
| assets/hyperUndergrowth-BIQznMlb.js | 13011 | 9204 | 7239 @ 5699 | V8 sample |
| assets/renderer-Rjv_7HPS.js | 9606 | 9152 | 6976 @ 2613 | V8 sample |
| assets/district-CkwvxjnZ.js | 11585 | 8883 | 6477 @ 514 | V8 sample |
| assets/stations-nWkx-Gur.js | 88816 | 8624 | 1723 @ 4227 | V8 sample |
| assets/BufferGeometryUtils-Du5wQuHV.js | 9000 | 7695 | 4476 @ 4483 | V8 sample |
| assets/gpuCascades-tGl-yZiC.js | 7216 | 6774 | 6774 @ 409 | V8 sample |
| assets/impostor-C01vG_MC.js | 6697 | 5832 | 5352 @ 1304 | V8 sample |
| assets/parcel-DSUsqctv.js | 7658 | 5135 | 1484 @ 6076 | V8 sample |
| assets/bandKit-Dd3i6xpO.js | 9839 | 4485 | 1886 @ 3379 | V8 sample |
| assets/highway-DT1-caEp.js | 17092 | 4246 | 626 @ 16384 | V8 sample |
| assets/surface-BCoIjfzS.js | 5282 | 4246 | 1140 @ 3432 | V8 sample |
| assets/uses-D37Zt8Fq.js | 5026 | 3594 | 3594 @ 1395 | V8 sample |
| assets/musicTypes-CeomiF9x.js | 3812 | 3309 | 970 @ 166 | V8 sample |
| assets/garage-C8W42fNy.js | 3296 | 3141 | 3128 @ 138 | V8 sample |
| assets/mixer-uBluK91k.js | 4882 | 2967 | 995 @ 1759 | V8 sample |
| assets/history-BFNq9Vve.js | 3131 | 2908 | 2251 @ 829 | V8 sample |
| assets/rack-C21CWHli.js | 2896 | 2688 | 2380 @ 392 | V8 sample |
| assets/tex-CpZ6sMMw.js | 3797 | 2669 | 1930 @ 1808 | V8 sample |
| assets/weatherSound-BnJoHilu.js | 4067 | 2297 | 2120 @ 1930 | V8 sample |
| assets/loadProgress-D5i2w7WX.js | 2565 | 2290 | 1324 @ 53 | V8 sample |
| assets/world-VE4vBZz6.js | 2360 | 2231 | 1388 @ 907 | V8 sample |
| assets/rigs-5o5BKKHl.js | 3356 | 2148 | 2143 @ 1169 | V8 sample |
| assets/shaderfx-BSBMfnrW.js | 2614 | 1824 | 937 @ 1605 | V8 sample |
| assets/townPlan-ZhDvDonx.js | 1970 | 1544 | 1544 @ 396 | V8 sample |
| assets/gestures-CbOkSl7x.js | 2073 | 1534 | 731 @ 47 | V8 sample |
| assets/songSheet-Bc730_wF.js | 5072 | 866 | 77 @ 2296 | V8 sample |
| assets/lifecycle-roZ3CMQ3.js | 1300 | 825 | 201 @ 295 | V8 sample |
| assets/exits-DhVos6sB.js | 48595 | 724 | 150 @ 3825 | V8 sample |
| assets/modulepreload-polyfill-B5Qt9EMX.js | 711 | 593 | 593 @ 112 | V8 sample |
| assets/environmentBake-C4jyJVF2.js | 2259 | 348 | 115 @ 968 | V8 sample |
| assets/trafficFleet-DIj_mr1q.js | 3844 | 254 | 245 @ 3553 | V8 sample |
| assets/gpuIdle-DL78CulO.js | 399 | 247 | 183 @ 182 | V8 sample |
| assets/random-Dpi83Me5.js | 535 | 217 | 157 @ 361 | V8 sample |
| assets/hyperTextures-eg_Kpzf-.js | 17353 | 202 | 164 @ 17036 | V8 sample |
| assets/steps-08r0PnU-.js | 275 | 180 | 180 @ 65 | V8 sample |
| assets/survey-DjqV8Vo1.js | 96329 | 127 | 79 @ 96159 | V8 sample |
| assets/townBlocks-C3ydcrGH.js | 2178 | 86 | 44 @ 628 | V8 sample |
| assets/RoundedBoxGeometry-Duvr_WEN.js | 1755 | 78 | 71 @ 1667 | V8 sample |
| assets/browserClick-CMXj6MxQ.js | 148 | 75 | 75 @ 50 | V8 sample |
| assets/interiorRoom-ChQxXhY2.js | 2532 | 71 | 23 @ 1383 | V8 sample |
| assets/chords-CovgMOTa.js | 1984 | 41 | 12 @ 850 | V8 sample |
| assets/noise-DCIH1gWm.js | 311 | 0 | — | V8 sample |
| assets/quickTaps-DauiUfMc.js | 48 | 0 | — | V8 sample |
| assets/roadWorker-DrkT0b7u.js | 5764 | — | — | No page coverage record |
| assets/worker-BHU5fYK-.js | 19355 | — | — | No page coverage record |
| assets/worker-CKhdp9YZ.js | 5652 | — | — | No page coverage record |

## Night Round (77)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| assets/three-webgpu-DUZw6w9z.js | 783277 | 406410 | 26890 @ 589785 | V8 sample |
| assets/three-core-BydWgMk4.js | 393841 | 282774 | 17877 @ 166176 | V8 sample |
| assets/three-vendor-Va3Ae-G1.js | 366665 | 197308 | 52915 @ 255370 | V8 sample |
| assets/occlusion-B77o-Fs_.js | 337218 | 171572 | 13509 @ 212056 | V8 sample |
| assets/gamePipeline-C2E_ENQY.js | 128521 | 74470 | 6021 @ 50570 | V8 sample |
| assets/hyperBiomes-DVXe5Ywv.js | 34495 | 33080 | 16298 @ 1226 | V8 sample |
| assets/hyperTrees-Cmz2CN43.js | 34191 | 32809 | 12822 @ 21312 | V8 sample |
| assets/character-zzM40JZL.js | 44500 | 28843 | 10530 @ 2723 | V8 sample |
| assets/body-zFhciTZ1.js | 28046 | 26940 | 19092 @ 8844 | V8 sample |
| assets/gameSky-C4P4CFDc.js | 51709 | 25684 | 2475 @ 19490 | V8 sample |
| assets/GLTFLoader-Cy6_3n9c.js | 46209 | 23946 | 2445 @ 31335 | V8 sample |
| assets/surface-DSDkz6Gt.js | 23395 | 20193 | 10475 @ 12783 | V8 sample |
| assets/checkedEnvironment-BJv8PlYe.js | 56068 | 12525 | 1630 @ 8767 | V8 sample |
| assets/hyperUndergrowth-BIQznMlb.js | 13011 | 12110 | 7239 @ 5699 | V8 sample |
| assets/tap-RiufZ2fV.js | 12922 | 11639 | 4375 @ 6520 | V8 sample |
| assets/cameraOptics-f-ScgJsK.js | 15260 | 11080 | 3085 @ 11660 | V8 sample |
| assets/hyperTextures-eg_Kpzf-.js | 17353 | 10818 | 7081 @ 10121 | V8 sample |
| assets/worldLift-CHDbvlEr.js | 10936 | 10267 | 6804 @ 967 | V8 sample |
| assets/renderer-u1yLwhnd.js | 19863 | 9760 | 4981 @ 10176 | V8 sample |
| assets/clouds-D_bFTuW7.js | 61954 | 8895 | 1607 @ 20889 | V8 sample |
| assets/BufferGeometryUtils-Du5wQuHV.js | 9000 | 7534 | 4476 @ 4483 | V8 sample |
| assets/touchControls-bMIeWXzA.js | 21293 | 7399 | 1960 @ 17746 | V8 sample |
| assets/perfRecording-CejVEf-J.js | 6829 | 6720 | 3393 @ 1964 | V8 sample |
| assets/collision-DgW3TWZ2.js | 9131 | 6496 | 2140 @ 6946 | V8 sample |
| assets/foliageKinds-D_Uydht1.js | 20632 | 6302 | 2529 @ 347 | V8 sample |
| assets/terrainLod-BAuv1X2s.js | 6761 | 6212 | 6139 @ 575 | V8 sample |
| assets/impostor-C01vG_MC.js | 6697 | 6181 | 5352 @ 1304 | V8 sample |
| assets/foliageField-CbDpmYlR.js | 31960 | 5855 | 1183 @ 2773 | V8 sample |
| assets/particles-CPFN5tTv.js | 7886 | 4425 | 1562 @ 5125 | V8 sample |
| assets/frameStats-DrEj4jVk.js | 4482 | 3881 | 2010 @ 1844 | V8 sample |
| assets/pose-JX3W9DMC.js | 3644 | 3128 | 1141 @ 2099 | V8 sample |
| assets/rendererRecovery-CHit98-1.js | 3543 | 3061 | 1633 @ 1852 | V8 sample |
| assets/audio-C6iDLSis.js | 5026 | 2956 | 1791 @ 3218 | V8 sample |
| assets/vehicle-BpdRaey0.js | 11417 | 2826 | 1312 @ 8792 | V8 sample |
| assets/firstGame-DITtWnRF.js | 7045 | 2726 | 417 @ 6504 | V8 sample |
| assets/velocity-CVDZv30C.js | 3000 | 2656 | 1031 @ 1938 | V8 sample |
| assets/input-C6fjXe62.js | 6067 | 2635 | 401 @ 376 | V8 sample |
| assets/camera-3RZZOE1g.js | 5616 | 2488 | 954 @ 786 | V8 sample |
| assets/tex-CpZ6sMMw.js | 3797 | 2251 | 1930 @ 1808 | V8 sample |
| assets/gestures-CbOkSl7x.js | 2073 | 1527 | 731 @ 47 | V8 sample |
| assets/timing-C49RDGtF.js | 1954 | 1408 | 563 @ 589 | V8 sample |
| assets/rig-AqnVA9yH.js | 2972 | 1263 | 1263 @ 626 | V8 sample |
| assets/terrain-azdcSzQ8.js | 4205 | 1227 | 465 @ 3722 | V8 sample |
| assets/qualityManager-BjmGq47s.js | 2286 | 1221 | 554 @ 1402 | V8 sample |
| assets/10-phone-D6OwKrWs.js | 9576 | 1184 | 277 @ 5325 | V8 sample |
| assets/bloom-D_GGdEiU.js | 6092 | 1177 | 386 @ 3746 | V8 sample |
| assets/world-VE4vBZz6.js | 2360 | 1144 | 989 @ 907 | V8 sample |
| assets/shaderfx-BSBMfnrW.js | 2614 | 975 | 182 @ 2360 | V8 sample |
| assets/rainbow-j3Geq4ev.js | 1735 | 915 | 699 @ 341 | V8 sample |
| assets/timeOfDay-DMhKdMxP.js | 4826 | 882 | 587 @ 3911 | V8 sample |
| assets/lifecycle-roZ3CMQ3.js | 1300 | 825 | 201 @ 295 | V8 sample |
| assets/compileAhead-BshXMVP8.js | 825 | 762 | 762 @ 47 | V8 sample |
| assets/lightingHealth-DeaPicjW.js | 940 | 634 | 243 @ 401 | V8 sample |
| assets/modulepreload-polyfill-B5Qt9EMX.js | 711 | 593 | 593 @ 112 | V8 sample |
| assets/math2d-BI_t7bhX.js | 595 | 551 | 551 @ 0 | V8 sample |
| assets/stick-DpCgWgYF.js | 641 | 545 | 449 @ 41 | V8 sample |
| assets/shadowCut-BEfQbRxl.js | 2085 | 508 | 144 @ 1371 | V8 sample |
| assets/preload-helper-Ct5FWWRu.js | 1234 | 496 | 136 @ 845 | V8 sample |
| assets/surfaceFx-CB1wxOrU.js | 838 | 482 | 274 @ 527 | V8 sample |
| assets/avatar-BTg4OTVC.js | 2373 | 360 | 174 @ 215 | V8 sample |
| assets/loop-BJ3f-Wwe.js | 1740 | 350 | 97 @ 775 | V8 sample |
| assets/quality-llZbfUue.js | 1185 | 343 | 165 @ 989 | V8 sample |
| assets/wind-Dc6Uc-lu.js | 3273 | 335 | 100 @ 2503 | V8 sample |
| assets/noise-DCIH1gWm.js | 311 | 268 | 268 @ 20 | V8 sample |
| assets/gpuIdle-DL78CulO.js | 399 | 247 | 183 @ 182 | V8 sample |
| assets/SkyMesh-Cjr2Kxmc.js | 10372 | 233 | 97 @ 10257 | V8 sample |
| assets/random-Dpi83Me5.js | 535 | 217 | 157 @ 361 | V8 sample |
| assets/twinShape-B6d3NGlS.js | 3954 | 202 | 62 @ 2296 | V8 sample |
| assets/steps-08r0PnU-.js | 275 | 105 | 105 @ 65 | V8 sample |
| assets/environmentBake-C4jyJVF2.js | 2259 | 91 | 84 @ 2158 | V8 sample |
| assets/browserClick-CMXj6MxQ.js | 148 | 75 | 75 @ 50 | V8 sample |
| assets/interpolation-Cp8ly6CF.js | 952 | 29 | 16 @ 143 | V8 sample |
| assets/prewarmTextures-oJH3o3Jr.js | 184 | 20 | 13 @ 102 | V8 sample |
| assets/opticalEffects-CXuxszIp.js | 1703 | 8 | 4 @ 358 | V8 sample |
| assets/quickTaps-DauiUfMc.js | 48 | 0 | — | V8 sample |
| assets/starCatalog-BmXG4UWH.js | 73395 | 0 | — | V8 sample |
| assets/version-sWi7vAeB.js | 34 | 0 | — | V8 sample |

## Exo Genesis (68)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| assets/three-webgpu-DUZw6w9z.js | 783277 | 412422 | 26890 @ 589785 | V8 sample |
| assets/three-core-BydWgMk4.js | 393841 | 305260 | 17877 @ 166176 | V8 sample |
| assets/three-vendor-Va3Ae-G1.js | 366665 | 197308 | 52915 @ 255370 | V8 sample |
| assets/occlusion-B77o-Fs_.js | 337218 | 169869 | 13509 @ 212056 | V8 sample |
| assets/gamePipeline-C2E_ENQY.js | 128521 | 84976 | 6021 @ 50570 | V8 sample |
| assets/musicEngine-BLan8HB7.js | 49637 | 44137 | 35539 @ 14066 | V8 sample |
| assets/gameSky-C4P4CFDc.js | 51709 | 26386 | 2475 @ 19490 | V8 sample |
| assets/GLTFLoader-Cy6_3n9c.js | 46209 | 25124 | 2445 @ 31335 | V8 sample |
| assets/clouds-D_bFTuW7.js | 61954 | 23681 | 7195 @ 52759 | V8 sample |
| assets/surface-DSDkz6Gt.js | 23395 | 21924 | 10475 @ 12783 | V8 sample |
| assets/checkedEnvironment-BJv8PlYe.js | 56068 | 15057 | 1630 @ 8767 | V8 sample |
| assets/tap-RiufZ2fV.js | 12922 | 11639 | 4375 @ 6520 | V8 sample |
| assets/cameraOptics-f-ScgJsK.js | 15260 | 11080 | 3085 @ 11660 | V8 sample |
| assets/worldLift-CHDbvlEr.js | 10936 | 10267 | 6804 @ 967 | V8 sample |
| assets/renderer-u1yLwhnd.js | 19863 | 9760 | 4981 @ 10176 | V8 sample |
| assets/exogenesis-OXWkup9h.js | 44532 | 9694 | 2371 @ 39834 | V8 sample |
| assets/BufferGeometryUtils-Du5wQuHV.js | 9000 | 8769 | 4476 @ 4483 | V8 sample |
| assets/bandKit-Dd3i6xpO.js | 9839 | 8567 | 3144 @ 2123 | V8 sample |
| assets/touchControls-bMIeWXzA.js | 21293 | 7321 | 1960 @ 17746 | V8 sample |
| assets/perfRecording-CejVEf-J.js | 6829 | 6720 | 3393 @ 1964 | V8 sample |
| assets/terrainLod-BAuv1X2s.js | 6761 | 6212 | 6139 @ 575 | V8 sample |
| assets/flowField-C_SQjQHC.js | 9910 | 6131 | 3155 @ 436 | V8 sample |
| assets/weather-BdHMqWx5.js | 8802 | 5384 | 1923 @ 4703 | V8 sample |
| assets/frameStats-DrEj4jVk.js | 4482 | 3881 | 2010 @ 1844 | V8 sample |
| assets/particles-CPFN5tTv.js | 7886 | 3654 | 1562 @ 5125 | V8 sample |
| assets/musicTypes-CeomiF9x.js | 3812 | 3309 | 970 @ 166 | V8 sample |
| assets/gltfLibrary-fUqaR3Ye.js | 4549 | 3193 | 1144 @ 3380 | V8 sample |
| assets/input-C6fjXe62.js | 6067 | 3064 | 836 @ 260 | V8 sample |
| assets/rendererRecovery-CHit98-1.js | 3543 | 3061 | 1633 @ 1852 | V8 sample |
| assets/musicDirector-TBtMIqoo.js | 4092 | 2912 | 2118 @ 779 | V8 sample |
| assets/tex-CpZ6sMMw.js | 3797 | 2888 | 2712 @ 1026 | V8 sample |
| assets/velocity-CVDZv30C.js | 3000 | 2656 | 1031 @ 1938 | V8 sample |
| assets/timeOfDay-DMhKdMxP.js | 4826 | 2330 | 1023 @ 2822 | V8 sample |
| assets/debris-CoVRWesu.js | 3831 | 2273 | 1389 @ 1152 | V8 sample |
| assets/decals-DMSnerom.js | 6038 | 1539 | 1069 @ 4450 | V8 sample |
| assets/gestures-CbOkSl7x.js | 2073 | 1527 | 731 @ 47 | V8 sample |
| assets/timing-C49RDGtF.js | 1954 | 1408 | 563 @ 589 | V8 sample |
| assets/profiler-BfhGAyWJ.js | 5369 | 1243 | 212 @ 3731 | V8 sample |
| assets/lifecycle-roZ3CMQ3.js | 1300 | 1220 | 1220 @ 57 | V8 sample |
| assets/bloom-D_GGdEiU.js | 6092 | 1177 | 386 @ 3746 | V8 sample |
| assets/world-VE4vBZz6.js | 2360 | 1169 | 989 @ 907 | V8 sample |
| assets/rainbow-j3Geq4ev.js | 1735 | 915 | 699 @ 341 | V8 sample |
| assets/flashLights-B5F7IWy-.js | 3405 | 882 | 255 @ 1041 | V8 sample |
| assets/shaderfx-BSBMfnrW.js | 2614 | 748 | 163 @ 878 | V8 sample |
| assets/lightingHealth-DeaPicjW.js | 940 | 634 | 243 @ 401 | V8 sample |
| assets/modulepreload-polyfill-B5Qt9EMX.js | 711 | 593 | 593 @ 112 | V8 sample |
| assets/math2d-BI_t7bhX.js | 595 | 551 | 551 @ 0 | V8 sample |
| assets/stick-DpCgWgYF.js | 641 | 545 | 449 @ 41 | V8 sample |
| assets/surfaceFx-CB1wxOrU.js | 838 | 521 | 274 @ 527 | V8 sample |
| assets/shadowCut-BEfQbRxl.js | 2085 | 489 | 144 @ 1371 | V8 sample |
| assets/water-DgnNkNqa.js | 5556 | 422 | 155 @ 5368 | V8 sample |
| assets/shieldDome-DcHvmMpO.js | 2073 | 413 | 183 @ 1019 | V8 sample |
| assets/gpuIdle-DL78CulO.js | 399 | 383 | 383 @ 0 | V8 sample |
| assets/loop-BJ3f-Wwe.js | 1740 | 356 | 97 @ 775 | V8 sample |
| assets/quality-llZbfUue.js | 1185 | 343 | 165 @ 989 | V8 sample |
| assets/random-Dpi83Me5.js | 535 | 311 | 253 @ 265 | V8 sample |
| assets/noise-DCIH1gWm.js | 311 | 268 | 268 @ 20 | V8 sample |
| assets/steps-08r0PnU-.js | 275 | 245 | 245 @ 0 | V8 sample |
| assets/SkyMesh-Cjr2Kxmc.js | 10372 | 233 | 97 @ 10257 | V8 sample |
| assets/environmentBake-C4jyJVF2.js | 2259 | 206 | 115 @ 968 | V8 sample |
| assets/twinShape-B6d3NGlS.js | 3954 | 202 | 62 @ 2296 | V8 sample |
| assets/browserClick-CMXj6MxQ.js | 148 | 75 | 75 @ 50 | V8 sample |
| assets/prewarmTextures-oJH3o3Jr.js | 184 | 54 | 34 @ 127 | V8 sample |
| assets/ripples-gUKbXlaP.js | 1074 | 19 | 19 @ 937 | V8 sample |
| assets/toNodeMaterial-B4TXckcl.js | 556 | 17 | 17 @ 467 | V8 sample |
| assets/quickTaps-DauiUfMc.js | 48 | 0 | — | V8 sample |
| assets/starCatalog-BmXG4UWH.js | 73395 | 0 | — | V8 sample |
| assets/version-sWi7vAeB.js | 34 | 0 | — | V8 sample |

## Sign Off (51)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| assets/three-webgpu-DUZw6w9z.js | 783277 | 458464 | 26890 @ 589785 | V8 sample |
| assets/three-core-BydWgMk4.js | 393841 | 301917 | 17877 @ 166176 | V8 sample |
| assets/three-vendor-Va3Ae-G1.js | 366665 | 197308 | 52915 @ 255370 | V8 sample |
| assets/occlusion-B77o-Fs_.js | 337218 | 193871 | 13509 @ 212056 | V8 sample |
| assets/gamePipeline-C2E_ENQY.js | 128521 | 88124 | 6597 @ 22678 | V8 sample |
| assets/clouds-D_bFTuW7.js | 61954 | 50622 | 27570 @ 19617 | V8 sample |
| assets/musicEngine-BLan8HB7.js | 49637 | 44137 | 35539 @ 14066 | V8 sample |
| assets/animator-NixDyXwC.js | 30646 | 29877 | 6417 @ 18244 | V8 sample |
| assets/GLTFLoader-Cy6_3n9c.js | 46209 | 18310 | 1707 @ 16705 | V8 sample |
| assets/cameraOptics-f-ScgJsK.js | 15260 | 13719 | 3085 @ 11660 | V8 sample |
| assets/renderer-u1yLwhnd.js | 19863 | 12861 | 4981 @ 10176 | V8 sample |
| assets/tap-RiufZ2fV.js | 12922 | 11639 | 4375 @ 6520 | V8 sample |
| assets/worldLift-CHDbvlEr.js | 10936 | 10267 | 6804 @ 967 | V8 sample |
| assets/signoff-CjkapP4B.js | 44616 | 9768 | 1298 @ 42126 | V8 sample |
| assets/BufferGeometryUtils-Du5wQuHV.js | 9000 | 8769 | 4476 @ 4483 | V8 sample |
| assets/bandKit-Dd3i6xpO.js | 9839 | 8567 | 3144 @ 2123 | V8 sample |
| assets/touchControls-bMIeWXzA.js | 21293 | 7292 | 1960 @ 17746 | V8 sample |
| assets/perfRecording-CejVEf-J.js | 6829 | 6720 | 3393 @ 1964 | V8 sample |
| assets/terrainLod-BAuv1X2s.js | 6761 | 6212 | 6139 @ 575 | V8 sample |
| assets/bloom-D_GGdEiU.js | 6092 | 5719 | 4564 @ 1510 | V8 sample |
| assets/frameStats-DrEj4jVk.js | 4482 | 3881 | 2010 @ 1844 | V8 sample |
| assets/tex-CpZ6sMMw.js | 3797 | 3616 | 3500 @ 238 | V8 sample |
| assets/musicDirector-TBtMIqoo.js | 4092 | 3511 | 3418 @ 657 | V8 sample |
| assets/musicTypes-CeomiF9x.js | 3812 | 3309 | 970 @ 166 | V8 sample |
| assets/formantVoice-CqiIOFRn.js | 3954 | 3155 | 3017 @ 920 | V8 sample |
| assets/rendererRecovery-CHit98-1.js | 3543 | 3061 | 1633 @ 1852 | V8 sample |
| assets/velocity-CVDZv30C.js | 3000 | 2702 | 1031 @ 1938 | V8 sample |
| assets/world-VE4vBZz6.js | 2360 | 1933 | 989 @ 907 | V8 sample |
| assets/gestures-CbOkSl7x.js | 2073 | 1534 | 731 @ 47 | V8 sample |
| assets/timing-C49RDGtF.js | 1954 | 1408 | 563 @ 589 | V8 sample |
| assets/shadowCut-BEfQbRxl.js | 2085 | 1314 | 630 @ 1114 | V8 sample |
| assets/lifecycle-roZ3CMQ3.js | 1300 | 1220 | 1220 @ 57 | V8 sample |
| assets/shaderfx-BSBMfnrW.js | 2614 | 1035 | 190 @ 1067 | V8 sample |
| assets/twinShape-B6d3NGlS.js | 3954 | 954 | 379 @ 2134 | V8 sample |
| assets/flashLights-B5F7IWy-.js | 3405 | 882 | 255 @ 1041 | V8 sample |
| assets/bakedTrack-miMHQSAo.js | 891 | 794 | 794 @ 74 | V8 sample |
| assets/lightingHealth-DeaPicjW.js | 940 | 634 | 243 @ 401 | V8 sample |
| assets/stateMachine-BAo1MY-D.js | 2085 | 616 | 163 @ 691 | V8 sample |
| assets/modulepreload-polyfill-B5Qt9EMX.js | 711 | 593 | 593 @ 112 | V8 sample |
| assets/math2d-BI_t7bhX.js | 595 | 551 | 551 @ 0 | V8 sample |
| assets/stick-DpCgWgYF.js | 641 | 545 | 449 @ 41 | V8 sample |
| assets/random-Dpi83Me5.js | 535 | 509 | 504 @ 14 | V8 sample |
| assets/gpuIdle-DL78CulO.js | 399 | 383 | 383 @ 0 | V8 sample |
| assets/loop-BJ3f-Wwe.js | 1740 | 356 | 97 @ 775 | V8 sample |
| assets/quality-llZbfUue.js | 1185 | 343 | 165 @ 989 | V8 sample |
| assets/noise-DCIH1gWm.js | 311 | 268 | 268 @ 20 | V8 sample |
| assets/steps-08r0PnU-.js | 275 | 245 | 245 @ 0 | V8 sample |
| assets/prewarmTextures-oJH3o3Jr.js | 184 | 141 | 141 @ 20 | V8 sample |
| assets/browserClick-CMXj6MxQ.js | 148 | 75 | 75 @ 50 | V8 sample |
| assets/quickTaps-DauiUfMc.js | 48 | 0 | — | V8 sample |
| assets/version-sWi7vAeB.js | 34 | 0 | — | V8 sample |

## Tailings Basin (69)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| assets/three-webgpu-DUZw6w9z.js | 783277 | 415131 | 26890 @ 589785 | V8 sample |
| assets/three-core-BydWgMk4.js | 393841 | 301354 | 17877 @ 166176 | V8 sample |
| assets/three-vendor-Va3Ae-G1.js | 366665 | 197308 | 52915 @ 255370 | V8 sample |
| assets/occlusion-B77o-Fs_.js | 337218 | 169340 | 13509 @ 212056 | V8 sample |
| assets/gamePipeline-C2E_ENQY.js | 128521 | 82740 | 6021 @ 50570 | V8 sample |
| assets/gameSky-C4P4CFDc.js | 51709 | 26390 | 2475 @ 19490 | V8 sample |
| assets/checkedEnvironment-BJv8PlYe.js | 56068 | 23140 | 7480 @ 37203 | V8 sample |
| assets/GLTFLoader-Cy6_3n9c.js | 46209 | 22962 | 1828 @ 38833 | V8 sample |
| assets/surface-DSDkz6Gt.js | 23395 | 20193 | 10475 @ 12783 | V8 sample |
| assets/debugDiagnostics-DGvXPQ07.js | 29256 | 19916 | 6414 @ 21299 | V8 sample |
| assets/tether-DSsFL0fY.js | 53977 | 19322 | 4384 @ 36677 | V8 sample |
| assets/tap-RiufZ2fV.js | 12922 | 11639 | 4375 @ 6520 | V8 sample |
| assets/cameraOptics-f-ScgJsK.js | 15260 | 11080 | 3085 @ 11660 | V8 sample |
| assets/worldLift-CHDbvlEr.js | 10936 | 10267 | 6804 @ 967 | V8 sample |
| assets/renderer-u1yLwhnd.js | 19863 | 9760 | 4981 @ 10176 | V8 sample |
| assets/BufferGeometryUtils-Du5wQuHV.js | 9000 | 8769 | 4476 @ 4483 | V8 sample |
| assets/clouds-D_bFTuW7.js | 61954 | 8378 | 1607 @ 20889 | V8 sample |
| assets/perfRecording-CejVEf-J.js | 6829 | 6720 | 3393 @ 1964 | V8 sample |
| assets/touchControls-bMIeWXzA.js | 21293 | 6467 | 1393 @ 172 | V8 sample |
| assets/terrainLod-BAuv1X2s.js | 6761 | 6212 | 6139 @ 575 | V8 sample |
| assets/collision-DgW3TWZ2.js | 9131 | 5472 | 2140 @ 6946 | V8 sample |
| assets/weather-BdHMqWx5.js | 8802 | 5384 | 1923 @ 4703 | V8 sample |
| assets/camera-3RZZOE1g.js | 5616 | 5071 | 4840 @ 759 | V8 sample |
| assets/audio-C6iDLSis.js | 5026 | 4765 | 4765 @ 244 | V8 sample |
| assets/frameStats-DrEj4jVk.js | 4482 | 3881 | 2010 @ 1844 | V8 sample |
| assets/particles-CPFN5tTv.js | 7886 | 3782 | 1562 @ 5125 | V8 sample |
| assets/input-C6fjXe62.js | 6067 | 3064 | 836 @ 260 | V8 sample |
| assets/rendererRecovery-CHit98-1.js | 3543 | 3061 | 1633 @ 1852 | V8 sample |
| assets/tex-CpZ6sMMw.js | 3797 | 2888 | 2712 @ 1026 | V8 sample |
| assets/flowField-C_SQjQHC.js | 9910 | 2804 | 1078 @ 3591 | V8 sample |
| assets/velocity-CVDZv30C.js | 3000 | 2656 | 1031 @ 1938 | V8 sample |
| assets/gltfLibrary-fUqaR3Ye.js | 4549 | 2451 | 1144 @ 3380 | V8 sample |
| assets/timeOfDay-DMhKdMxP.js | 4826 | 2330 | 1023 @ 2822 | V8 sample |
| assets/debris-CoVRWesu.js | 3831 | 2276 | 1389 @ 1152 | V8 sample |
| assets/flashLights-B5F7IWy-.js | 3405 | 1723 | 482 @ 814 | V8 sample |
| assets/decals-DMSnerom.js | 6038 | 1539 | 1069 @ 4450 | V8 sample |
| assets/gestures-CbOkSl7x.js | 2073 | 1527 | 731 @ 47 | V8 sample |
| assets/timing-C49RDGtF.js | 1954 | 1408 | 563 @ 589 | V8 sample |
| assets/profiler-BfhGAyWJ.js | 5369 | 1243 | 212 @ 3731 | V8 sample |
| assets/shareText-C_cWEM5n.js | 1275 | 1238 | 1238 @ 0 | V8 sample |
| assets/lifecycle-roZ3CMQ3.js | 1300 | 1220 | 1220 @ 57 | V8 sample |
| assets/bloom-D_GGdEiU.js | 6092 | 1177 | 386 @ 3746 | V8 sample |
| assets/world-VE4vBZz6.js | 2360 | 1152 | 989 @ 907 | V8 sample |
| assets/terrain-azdcSzQ8.js | 4205 | 1094 | 416 @ 3771 | V8 sample |
| assets/shaderfx-BSBMfnrW.js | 2614 | 947 | 182 @ 2360 | V8 sample |
| assets/rainbow-j3Geq4ev.js | 1735 | 915 | 699 @ 341 | V8 sample |
| assets/shadowCut-BEfQbRxl.js | 2085 | 872 | 201 @ 1534 | V8 sample |
| assets/interpolation-Cp8ly6CF.js | 952 | 782 | 654 @ 274 | V8 sample |
| assets/water-DgnNkNqa.js | 5556 | 757 | 303 @ 4734 | V8 sample |
| assets/modulepreload-polyfill-B5Qt9EMX.js | 711 | 593 | 593 @ 112 | V8 sample |
| assets/lightingHealth-DeaPicjW.js | 940 | 577 | 220 @ 167 | V8 sample |
| assets/math2d-BI_t7bhX.js | 595 | 551 | 551 @ 0 | V8 sample |
| assets/stick-DpCgWgYF.js | 641 | 545 | 449 @ 41 | V8 sample |
| assets/surfaceFx-CB1wxOrU.js | 838 | 482 | 274 @ 527 | V8 sample |
| assets/gpuIdle-DL78CulO.js | 399 | 383 | 383 @ 0 | V8 sample |
| assets/loop-BJ3f-Wwe.js | 1740 | 350 | 97 @ 775 | V8 sample |
| assets/quality-llZbfUue.js | 1185 | 343 | 165 @ 989 | V8 sample |
| assets/noise-DCIH1gWm.js | 311 | 268 | 268 @ 20 | V8 sample |
| assets/steps-08r0PnU-.js | 275 | 245 | 245 @ 0 | V8 sample |
| assets/SkyMesh-Cjr2Kxmc.js | 10372 | 233 | 97 @ 10257 | V8 sample |
| assets/environmentBake-C4jyJVF2.js | 2259 | 206 | 115 @ 968 | V8 sample |
| assets/twinShape-B6d3NGlS.js | 3954 | 190 | 62 @ 2296 | V8 sample |
| assets/random-Dpi83Me5.js | 535 | 154 | 96 @ 265 | V8 sample |
| assets/browserClick-CMXj6MxQ.js | 148 | 75 | 75 @ 50 | V8 sample |
| assets/prewarmTextures-oJH3o3Jr.js | 184 | 54 | 34 @ 127 | V8 sample |
| assets/ripples-gUKbXlaP.js | 1074 | 19 | 19 @ 937 | V8 sample |
| assets/quickTaps-DauiUfMc.js | 48 | 0 | — | V8 sample |
| assets/starCatalog-BmXG4UWH.js | 73395 | 0 | — | V8 sample |
| assets/version-sWi7vAeB.js | 34 | 0 | — | V8 sample |

## Alpine Rally (70)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| assets/three-webgpu-DUZw6w9z.js | 783277 | 409241 | 26890 @ 589785 | V8 sample |
| assets/three-core-BydWgMk4.js | 393841 | 296599 | 18214 @ 119993 | V8 sample |
| assets/three-vendor-Va3Ae-G1.js | 366665 | 197308 | 52915 @ 255370 | V8 sample |
| assets/occlusion-B77o-Fs_.js | 337218 | 169263 | 13509 @ 212056 | V8 sample |
| assets/gamePipeline-C2E_ENQY.js | 128521 | 82459 | 6021 @ 50570 | V8 sample |
| assets/character-zzM40JZL.js | 44500 | 32221 | 10530 @ 2723 | V8 sample |
| assets/gameSky-C4P4CFDc.js | 51709 | 25946 | 2475 @ 19490 | V8 sample |
| assets/surface-DSDkz6Gt.js | 23395 | 20193 | 10475 @ 12783 | V8 sample |
| assets/checkedEnvironment-BJv8PlYe.js | 56068 | 14672 | 1630 @ 8767 | V8 sample |
| assets/tap-RiufZ2fV.js | 12922 | 11639 | 4375 @ 6520 | V8 sample |
| assets/cameraOptics-f-ScgJsK.js | 15260 | 11080 | 3085 @ 11660 | V8 sample |
| assets/worldLift-CHDbvlEr.js | 10936 | 10267 | 6804 @ 967 | V8 sample |
| assets/renderer-u1yLwhnd.js | 19863 | 9760 | 4981 @ 10176 | V8 sample |
| assets/clouds-D_bFTuW7.js | 61954 | 9045 | 1607 @ 20889 | V8 sample |
| assets/BufferGeometryUtils-Du5wQuHV.js | 9000 | 7695 | 4476 @ 4483 | V8 sample |
| assets/perfRecording-CejVEf-J.js | 6829 | 6720 | 3393 @ 1964 | V8 sample |
| assets/collision-DgW3TWZ2.js | 9131 | 6496 | 1565 @ 7521 | V8 sample |
| assets/touchControls-bMIeWXzA.js | 21293 | 6467 | 1393 @ 172 | V8 sample |
| assets/terrainLod-BAuv1X2s.js | 6761 | 6212 | 6139 @ 575 | V8 sample |
| assets/alpine-Cncw_0y6.js | 23509 | 6116 | 661 @ 11809 | V8 sample |
| assets/weather-BdHMqWx5.js | 8802 | 5384 | 1923 @ 4703 | V8 sample |
| assets/audio-C6iDLSis.js | 5026 | 4558 | 2607 @ 2402 | V8 sample |
| assets/frameStats-DrEj4jVk.js | 4482 | 3893 | 2010 @ 1844 | V8 sample |
| assets/pose-JX3W9DMC.js | 3644 | 3128 | 1141 @ 2099 | V8 sample |
| assets/camera-3RZZOE1g.js | 5616 | 3084 | 981 @ 759 | V8 sample |
| assets/input-C6fjXe62.js | 6067 | 3064 | 836 @ 260 | V8 sample |
| assets/rendererRecovery-CHit98-1.js | 3543 | 3061 | 1633 @ 1852 | V8 sample |
| assets/vehicle-BpdRaey0.js | 11417 | 2960 | 1312 @ 8792 | V8 sample |
| assets/tex-CpZ6sMMw.js | 3797 | 2888 | 2712 @ 1026 | V8 sample |
| assets/velocity-CVDZv30C.js | 3000 | 2656 | 1031 @ 1938 | V8 sample |
| assets/timeOfDay-DMhKdMxP.js | 4826 | 2330 | 1023 @ 2822 | V8 sample |
| assets/ecs-BjTqDuRL.js | 2579 | 1897 | 756 @ 638 | V8 sample |
| assets/particles-CPFN5tTv.js | 7886 | 1674 | 579 @ 5125 | V8 sample |
| assets/decals-DMSnerom.js | 6038 | 1539 | 1069 @ 4450 | V8 sample |
| assets/gestures-CbOkSl7x.js | 2073 | 1527 | 731 @ 47 | V8 sample |
| assets/timing-C49RDGtF.js | 1954 | 1408 | 563 @ 589 | V8 sample |
| assets/autopilot-v8ozt8NW.js | 3395 | 1381 | 343 @ 2022 | V8 sample |
| assets/rig-AqnVA9yH.js | 2972 | 1375 | 1375 @ 626 | V8 sample |
| assets/profiler-BfhGAyWJ.js | 5369 | 1243 | 212 @ 3731 | V8 sample |
| assets/lifecycle-roZ3CMQ3.js | 1300 | 1220 | 1220 @ 57 | V8 sample |
| assets/bloom-D_GGdEiU.js | 6092 | 1177 | 386 @ 3746 | V8 sample |
| assets/world-VE4vBZz6.js | 2360 | 1169 | 989 @ 907 | V8 sample |
| assets/terrain-azdcSzQ8.js | 4205 | 1046 | 368 @ 3819 | V8 sample |
| assets/shadowCut-BEfQbRxl.js | 2085 | 1003 | 303 @ 1745 | V8 sample |
| assets/shaderfx-BSBMfnrW.js | 2614 | 945 | 182 @ 2360 | V8 sample |
| assets/rainbow-j3Geq4ev.js | 1735 | 915 | 699 @ 341 | V8 sample |
| assets/lightingHealth-DeaPicjW.js | 940 | 634 | 243 @ 401 | V8 sample |
| assets/foliage-C9HlDvoJ.js | 6851 | 623 | 248 @ 6577 | V8 sample |
| assets/modulepreload-polyfill-B5Qt9EMX.js | 711 | 593 | 593 @ 112 | V8 sample |
| assets/math2d-BI_t7bhX.js | 595 | 551 | 551 @ 0 | V8 sample |
| assets/stick-DpCgWgYF.js | 641 | 545 | 449 @ 41 | V8 sample |
| assets/surfaceFx-CB1wxOrU.js | 838 | 482 | 274 @ 527 | V8 sample |
| assets/loop-BJ3f-Wwe.js | 1740 | 356 | 97 @ 775 | V8 sample |
| assets/quality-llZbfUue.js | 1185 | 343 | 165 @ 989 | V8 sample |
| assets/random-Dpi83Me5.js | 535 | 311 | 253 @ 265 | V8 sample |
| assets/noise-DCIH1gWm.js | 311 | 268 | 268 @ 20 | V8 sample |
| assets/gpuIdle-DL78CulO.js | 399 | 247 | 183 @ 182 | V8 sample |
| assets/steps-08r0PnU-.js | 275 | 245 | 245 @ 0 | V8 sample |
| assets/SkyMesh-Cjr2Kxmc.js | 10372 | 233 | 97 @ 10257 | V8 sample |
| assets/twinShape-B6d3NGlS.js | 3954 | 202 | 62 @ 2296 | V8 sample |
| assets/water-DgnNkNqa.js | 5556 | 200 | 155 @ 5368 | V8 sample |
| assets/environmentBake-C4jyJVF2.js | 2259 | 91 | 84 @ 2158 | V8 sample |
| assets/browserClick-CMXj6MxQ.js | 148 | 75 | 75 @ 50 | V8 sample |
| assets/prewarmTextures-oJH3o3Jr.js | 184 | 54 | 34 @ 127 | V8 sample |
| assets/interpolation-Cp8ly6CF.js | 952 | 29 | 16 @ 143 | V8 sample |
| assets/ripples-gUKbXlaP.js | 1074 | 19 | 19 @ 937 | V8 sample |
| assets/opticalEffects-CXuxszIp.js | 1703 | 8 | 4 @ 358 | V8 sample |
| assets/quickTaps-DauiUfMc.js | 48 | 0 | — | V8 sample |
| assets/starCatalog-BmXG4UWH.js | 73395 | 0 | — | V8 sample |
| assets/version-sWi7vAeB.js | 34 | 0 | — | V8 sample |

## Curbside standalone (4)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| curbside/assets/index-BDBXxSPW.js | 5401440 | 2828839 | 36736 @ 4027883 | V8 sample |
| curbside/assets/ownPieces-DVBD42lJ.js | 53108 | 19108 | 5615 @ 367 | V8 sample |
| curbside/assets/cachedSkyClouds-D7pREVaQ.js | 25553 | 1994 | 378 @ 19911 | V8 sample |
| curbside/assets/render-lab/basis/basis_transcoder.js | 57529 | — | — | No page coverage record |

## TETHER standalone (19)

| File under dist-demo | JS bytes | Outside executed ranges | Largest gap in bytes @ UTF-16 offset | Evidence |
| --- | --- | --- | --- | --- |
| tether/assets/three.webgpu-D3LonIlM.js | 1158314 | 707073 | 26850 @ 976098 | V8 sample |
| tether/assets/render-kOsudlDC.js | 1041029 | 569963 | 26635 @ 230005 | V8 sample |
| tether/assets/index-B29Z7pbB.js | 249146 | 154961 | 6564 @ 137915 | V8 sample |
| tether/assets/nav-CSV9F919.js | 98535 | 67200 | 9146 @ 73895 | V8 sample |
| tether/assets/models-CN_io2nU.js | 115388 | 47648 | 3272 @ 107931 | V8 sample |
| tether/assets/bot-D0wFPj8X.js | 49608 | 30646 | 3107 @ 24876 | V8 sample |
| tether/assets/hud-a-6XHmZ2.js | 38246 | 25468 | 2768 @ 492 | V8 sample |
| tether/assets/frameStats-8X3MQnWh.js | 17501 | 14464 | 2613 @ 3386 | V8 sample |
| tether/assets/register-CNHo_RNb.js | 7560 | 4495 | 593 @ 157 | V8 sample |
| tether/assets/map-DNxdqqF3.js | 183004 | 4121 | 4112 @ 178431 | V8 sample |
| tether/assets/physics-AEAcpKAl.js | 13141 | 3561 | 733 @ 536 | V8 sample |
| tether/assets/match-DvuMVcPI.js | 13946 | 3005 | 1746 @ 8560 | V8 sample |
| tether/assets/homeScreen-DqhgXlqo.js | 2993 | 2588 | 1426 @ 1393 | V8 sample |
| tether/assets/timestep-D3qCbx7E.js | 2084 | 1251 | 763 @ 951 | V8 sample |
| tether/assets/rules-BUSoYEkn.js | 1862 | 1106 | 860 @ 601 | V8 sample |
| tether/assets/math-BY8NxU0V.js | 2271 | 410 | 140 @ 780 | V8 sample |
| tether/assets/tuning-BkzGWCrE.js | 1570 | 365 | 359 @ 1160 | V8 sample |
| tether/assets/storage-ChbMef1i.js | 173 | 157 | 157 @ 0 | V8 sample |
| tether/assets/weapons-Bv7tg0fF.js | 3372 | 0 | — | V8 sample |
