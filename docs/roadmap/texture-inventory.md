# Texture delivery review

Keep the current game texture paths. The standalone trial covers 103 PNG, WebP and JPEG files. The embedded trial counts each of the 78 picture slots independently, even where two models contain identical images. The encoder cache reuses identical bytes with the same role. No candidate in the table below is installed by this experiment. Existing SFX and Render Lab KTX2 files stay available.

We used the [MIT KTX2 encoder](https://github.com/gz65555/ktx2-encoder) 0.6.0 (3,435,553 bytes unpacked per the npm registry) and Sharp 0.35.6 as development dependencies. The underlying [Basis Universal](https://github.com/BinomialLLC/basis_universal) codec uses Apache 2.0. No new runtime decoder, worker or licence copy is shipped. The existing [credits](../../ASSETS_CREDITS.md) and original assets stay in place. Curbside shares a KTX2 loader per pipeline and disposes it when the map leaves. The installed app includes the Basis JS and WASM locally. The ten [smaller models](small-models.md) require no decoder.

## Totals in bytes

| Set | Original | KTX2 | Gzip original | Gzip KTX2 | RGBA8 | 4×4 blocks | Smaller gzip |
|---|---:|---:|---:|---:|---:|---:|---:|
| Standalone | 22,002,050 | 24,871,530 | 21,254,788 | 24,799,252 | 594,269,380 | 148,580,800 | 45 / 103 |
| Embedded | 4,215,886 | 3,545,478 | 4,048,688 | 3,510,162 | 143,654,808 | 35,915,808 | 54 / 78 |

The GPU columns estimate complete mip chains in RGBA8 and 16-byte 4×4 blocks such as BC7 or ASTC 4×4. They exclude padding and allocation overhead. ETC2 RGB can be smaller. Hardware lacking a compatible target can fall back to RGBA. These are alternative storage costs, not observed memory usage. Browser icons and screenshots are counted for coverage even though browsers need their ordinary image formats. Embedded gzip is per picture, before container and decoder costs.

## Three sampled groups

Chromium, software WebGPU, 4× CPU slowdown, 10 Mbit/s and 45 ms latency. Each row is the median of three sequential group loads in milliseconds with cache-busting URLs. Each compressed pass initializes one new KTX2Loader and reuses its single worker for the group. The timer covers downloads through texture creation, before GPU upload. The order alternates. These are lab probes, not phone timings.

| Group | Source ms | KTX2 ms |
|---|---:|---:|
| asphalt-1024.webp, grass-1024.webp, soil-1024.webp | 862 | 1081 |
| room-light.png, burn-light.png, weather-light.png | 1280 | 795 |
| grating_albedo.jpg, plate_albedo.jpg | 240 | 560 |

Every 512 px street tile increased in size. At 1024 px some became smaller, but the street trial took longer overall and the fine grass lost definition. SIGN-OFF’s lightmaps loaded faster as a group, but the decoded room texture showed block boundaries around the amber gradient. A warm worker is not guaranteed when loading a single room. The face scan and normal-map crops retained fine detail in UASTC at a high byte cost. Smaller embedded candidates lack a measured end-to-end win including their GLB and runtime loader. They stay embedded as authored.

## Reproduce

```sh
node scripts/assets/textures.mjs --proof
node scripts/assets/texture-cost.mjs
node scripts/assets/texture-report.mjs
```

The first command decodes every mip with the Three.js Basis transcoder. It writes source and decoded center crops side by side under `node_modules/.small-models/textures`. RMS compares the full top level in 8-bit RGBA before device-specific block encoding. A crop check cannot establish quality on every mobile decoder. Color textures use sRGB, normals and data textures use linear sampling. UASTC covers normals and face sets, with ETC1S for other pictures. The final column explains why each original path stays.

| Asset or GLB image index | Codec | Gzip bytes | KTX2 gzip | RGBA8 bytes | Block bytes | RMS | Keep reason |
|---|---|---:|---:|---:|---:|---:|---|
| curbside/materials/asphalt-1024.webp | ETC1S | 307847 | 222382 | 5592404 | 1398128 | 6.12 | Street cost |
| curbside/materials/asphalt-512.webp | ETC1S | 69177 | 71535 | 1398100 | 349552 | 4.49 | Larger |
| curbside/materials/brick-1024.webp | ETC1S | 232297 | 229190 | 5592404 | 1398128 | 5.07 | Street cost |
| curbside/materials/brick-512.webp | ETC1S | 49914 | 73412 | 1398100 | 349552 | 4.47 | Larger |
| curbside/materials/concrete-1024.webp | ETC1S | 194508 | 204581 | 5592404 | 1398128 | 3.93 | Larger |
| curbside/materials/concrete-512.webp | ETC1S | 32857 | 65349 | 1398100 | 349552 | 2.56 | Larger |
| curbside/materials/freight.webp | ETC1S | 115725 | 208550 | 6990500 | 1747680 | 4.47 | Larger |
| curbside/materials/grass-1024.webp | ETC1S | 315230 | 245264 | 5592404 | 1398128 | 9.25 | Street cost |
| curbside/materials/grass-512.webp | ETC1S | 73451 | 77711 | 1398100 | 349552 | 6.84 | Larger |
| curbside/materials/metal-1024.webp | ETC1S | 96712 | 166565 | 5592404 | 1398128 | 1.9 | Larger |
| curbside/materials/metal-512.webp | ETC1S | 20010 | 48929 | 1398100 | 349552 | 1.34 | Larger |
| curbside/materials/shops-1024.webp | ETC1S | 359096 | 712820 | 22369620 | 5592432 | 4.06 | Larger |
| curbside/materials/shops-512.webp | ETC1S | 129126 | 228842 | 5592404 | 1398128 | 4.61 | Larger |
| curbside/materials/soil-1024.webp | ETC1S | 260844 | 232323 | 5592404 | 1398128 | 7.35 | Street cost |
| curbside/materials/soil-512.webp | ETC1S | 60512 | 74568 | 1398100 | 349552 | 5.46 | Larger |
| curbside/street_furniture_albedo_1024.jpg | ETC1S | 130156 | 154442 | 5592404 | 1398128 | 3.34 | Larger |
| curbside/street_furniture_albedo_2048.jpg | ETC1S | 383355 | 444101 | 22369620 | 5592432 | 2.75 | Larger |
| curbside/street_furniture_emissive_1024.jpg | ETC1S | 19729 | 23890 | 5592404 | 1398128 | 1.9 | Larger |
| curbside/street_furniture_emissive_2048.jpg | ETC1S | 38357 | 50117 | 22369620 | 5592432 | 1.4 | Larger |
| curbside/street_furniture_normal_1024.webp | UASTC | 144528 | 769080 | 5592404 | 1398128 | 2.07 | Larger |
| curbside/street_furniture_normal_2048.webp | UASTC | 370644 | 2695828 | 22369620 | 5592432 | 1.26 | Larger |
| curbside/street_furniture_orm_1024.jpg | ETC1S | 177568 | 167287 | 5592404 | 1398128 | 6.58 | No measured gain |
| curbside/street_furniture_orm_2048.jpg | ETC1S | 494737 | 477630 | 22369620 | 5592432 | 5.3 | No measured gain |
| curbside/vehicle_decals.png | ETC1S | 44264 | 112887 | 16777212 | 4194352 | 2.06 | Larger |
| render-lab/models/LeePerrySmith-col.jpg | UASTC | 147795 | 1168914 | 5592404 | 1398128 | 0.38 | Larger |
| render-lab/models/LeePerrySmith-norm.jpg | UASTC | 146215 | 1099738 | 5592404 | 1398128 | 0.68 | Larger |
| render-lab/textures/decal-moss.webp | ETC1S | 64565 | 68092 | 1398100 | 349552 | 4.81 | Keep existing paths |
| render-lab/textures/grass-blade.webp | ETC1S | 58759 | 75539 | 1398100 | 349552 | 4.15 | Keep existing paths |
| render-lab/textures/interior-tavern.webp | ETC1S | 195031 | 231965 | 5592404 | 1398128 | 3.97 | Keep existing paths |
| render-lab/textures/leaf-broadleaf.webp | ETC1S | 45852 | 64656 | 1398100 | 349552 | 3.26 | Keep existing paths |
| render-lab/textures/leaf-conifer.webp | ETC1S | 93186 | 80872 | 1398100 | 349552 | 5.81 | Keep existing paths |
| render-lab/textures/plaza-cobble.webp | ETC1S | 322198 | 235108 | 5592404 | 1398128 | 6.11 | Keep existing paths |
| render-lab/textures/stone-travertine.webp | ETC1S | 41620 | 65919 | 1398100 | 349552 | 2.71 | Keep existing paths |
| render-lab/textures/terrain-alpine.webp | ETC1S | 111324 | 80227 | 1398100 | 349552 | 7.66 | Keep existing paths |
| render-lab/textures/terrain-grass.webp | ETC1S | 118859 | 84660 | 1398100 | 349552 | 8.31 | Keep existing paths |
| render-lab/textures/terrain-rock.webp | ETC1S | 94205 | 79418 | 1398100 | 349552 | 6.03 | Keep existing paths |
| render-lab/textures/terrain-sand.webp | ETC1S | 106048 | 80980 | 1398100 | 349552 | 7.12 | Keep existing paths |
| render-lab/textures/tree-bark.webp | ETC1S | 96812 | 80521 | 1398100 | 349552 | 6.62 | Keep existing paths |
| signoff/burn-light.png | ETC1S | 324302 | 104969 | 5592404 | 1398128 | 2.09 | Gradient blocks |
| signoff/room-light.png | ETC1S | 585751 | 130254 | 5592404 | 1398128 | 3.39 | Gradient blocks |
| signoff/weather-light.png | ETC1S | 496446 | 113209 | 5592404 | 1398128 | 1.54 | Gradient blocks |
| tethered/icons/apple-touch-icon.png | ETC1S | 15968 | 2933 | 172640 | 43984 | 5.34 | Browser UI |
| tethered/icons/icon-192.png | ETC1S | 21028 | 4207 | 196600 | 49200 | 5.78 | Browser UI |
| tethered/icons/icon-512.png | ETC1S | 117311 | 11194 | 1398100 | 349552 | 2.72 | Browser UI |
| tethered/icons/maskable-512.png | ETC1S | 105047 | 7871 | 1398100 | 349552 | 2.65 | Browser UI |
| tethered/screenshots/hangar.jpg | ETC1S | 105096 | 168005 | 4915052 | 1229520 | 4.04 | Browser UI |
| tethered/screenshots/match.jpg | ETC1S | 91691 | 156362 | 4915052 | 1229520 | 3.83 | Browser UI |
| tethered/screenshots/phone-hangar.jpg | ETC1S | 87579 | 141568 | 4026212 | 1010752 | 4.29 | Browser UI |
| tethered/screenshots/phone-match.jpg | ETC1S | 75622 | 138461 | 4026212 | 1010752 | 4.12 | Browser UI |
| tethered/tex/cladding_albedo.jpg | ETC1S | 71093 | 97403 | 5592404 | 1398128 | 1.43 | Larger |
| tethered/tex/cladding_normal.jpg | UASTC | 55599 | 208064 | 5592404 | 1398128 | 0.87 | Larger |
| tethered/tex/cladding_orm.jpg | ETC1S | 70937 | 80440 | 5592404 | 1398128 | 3.69 | Larger |
| tethered/tex/concrete_albedo.jpg | ETC1S | 32811 | 32503 | 5592404 | 1398128 | 1.54 | Decoder cost |
| tethered/tex/concrete_normal.jpg | UASTC | 9773 | 35230 | 5592404 | 1398128 | 0.31 | Larger |
| tethered/tex/concrete_orm.jpg | ETC1S | 28254 | 21892 | 5592404 | 1398128 | 1.21 | Decoder cost |
| tethered/tex/corrugated_albedo.jpg | ETC1S | 77228 | 90237 | 5592404 | 1398128 | 1 | Larger |
| tethered/tex/corrugated_normal.jpg | UASTC | 53376 | 204343 | 5592404 | 1398128 | 0.68 | Larger |
| tethered/tex/corrugated_orm.jpg | ETC1S | 84021 | 84013 | 5592404 | 1398128 | 4.78 | Decoder cost |
| tethered/tex/grating_albedo.jpg | ETC1S | 126694 | 80166 | 5592404 | 1398128 | 1.79 | Decoder cost |
| tethered/tex/grating_normal.jpg | UASTC | 157158 | 556158 | 5592404 | 1398128 | 1.47 | Larger |
| tethered/tex/grating_orm.jpg | ETC1S | 154185 | 102034 | 5592404 | 1398128 | 15.38 | Decoder cost |
| tethered/tex/half/cladding_albedo.jpg | ETC1S | 28721 | 38592 | 1398100 | 349552 | 1.62 | Larger |
| tethered/tex/half/cladding_normal.jpg | UASTC | 14002 | 57089 | 1398100 | 349552 | 0.84 | Larger |
| tethered/tex/half/cladding_orm.jpg | ETC1S | 29352 | 30902 | 1398100 | 349552 | 3.84 | Larger |
| tethered/tex/half/concrete_albedo.jpg | ETC1S | 11911 | 11719 | 1398100 | 349552 | 1.6 | Decoder cost |
| tethered/tex/half/concrete_normal.jpg | UASTC | 3378 | 14496 | 1398100 | 349552 | 0.23 | Larger |
| tethered/tex/half/concrete_orm.jpg | ETC1S | 11139 | 10877 | 1398100 | 349552 | 1.43 | Decoder cost |
| tethered/tex/half/corrugated_albedo.jpg | ETC1S | 28856 | 35190 | 1398100 | 349552 | 1.36 | Larger |
| tethered/tex/half/corrugated_normal.jpg | UASTC | 15788 | 48373 | 1398100 | 349552 | 0.84 | Larger |
| tethered/tex/half/corrugated_orm.jpg | ETC1S | 32856 | 34506 | 1398100 | 349552 | 6.54 | Larger |
| tethered/tex/half/grating_albedo.jpg | ETC1S | 51866 | 27230 | 1398100 | 349552 | 2.44 | Decoder cost |
| tethered/tex/half/grating_normal.jpg | UASTC | 42106 | 177626 | 1398100 | 349552 | 1.5 | Larger |
| tethered/tex/half/grating_orm.jpg | ETC1S | 62197 | 40621 | 1398100 | 349552 | 18.72 | Decoder cost |
| tethered/tex/half/plate_albedo.jpg | ETC1S | 18881 | 18348 | 1398100 | 349552 | 1.56 | Decoder cost |
| tethered/tex/half/plate_normal.jpg | UASTC | 7088 | 32275 | 1398100 | 349552 | 0.49 | Larger |
| tethered/tex/half/plate_orm.jpg | ETC1S | 18005 | 14908 | 1398100 | 349552 | 2.21 | Decoder cost |
| tethered/tex/half/tank_albedo.jpg | ETC1S | 19210 | 22163 | 1398100 | 349552 | 1.44 | Larger |
| tethered/tex/half/tank_normal.jpg | UASTC | 7027 | 27390 | 1398100 | 349552 | 0.49 | Larger |
| tethered/tex/half/tank_orm.jpg | ETC1S | 16390 | 17615 | 1398100 | 349552 | 2.82 | Larger |
| tethered/tex/half/tread_albedo.jpg | ETC1S | 44771 | 54391 | 1398100 | 349552 | 1.79 | Larger |
| tethered/tex/half/tread_normal.jpg | UASTC | 90252 | 311355 | 1398100 | 349552 | 2.14 | Larger |
| tethered/tex/half/tread_orm.jpg | ETC1S | 61078 | 60507 | 1398100 | 349552 | 6.98 | Decoder cost |
| tethered/tex/plate_albedo.jpg | ETC1S | 48419 | 49994 | 5592404 | 1398128 | 1.22 | Larger |
| tethered/tex/plate_normal.jpg | UASTC | 26621 | 97059 | 5592404 | 1398128 | 0.53 | Larger |
| tethered/tex/plate_orm.jpg | ETC1S | 43558 | 44425 | 5592404 | 1398128 | 2.61 | Larger |
| tethered/tex/tank_albedo.jpg | ETC1S | 48546 | 56985 | 5592404 | 1398128 | 1.21 | Larger |
| tethered/tex/tank_normal.jpg | UASTC | 21169 | 72846 | 5592404 | 1398128 | 0.43 | Larger |
| tethered/tex/tank_orm.jpg | ETC1S | 38362 | 40301 | 5592404 | 1398128 | 1.7 | Larger |
| tethered/tex/tread_albedo.jpg | ETC1S | 127629 | 130391 | 5592404 | 1398128 | 1.54 | Larger |
| tethered/tex/tread_normal.jpg | UASTC | 301271 | 1143898 | 5592404 | 1398128 | 2.19 | Larger |
| tethered/tex/tread_orm.jpg | ETC1S | 181192 | 162918 | 5592404 | 1398128 | 4.57 | Decoder cost |
| vfx/sfxlab/burning-128.webp | ETC1S | 477979 | 343511 | 5592404 | 1398128 | 8.51 | Keep existing pair |
| vfx/sfxlab/burning-256.webp | ETC1S | 1356693 | 1071742 | 22369620 | 5592432 | 6.39 | Keep existing pair |
| vfx/sfxlab/explosion-128.webp | ETC1S | 497375 | 337019 | 5592404 | 1398128 | 7.77 | Keep existing pair |
| vfx/sfxlab/explosion-256.webp | ETC1S | 1422684 | 1065319 | 22369620 | 5592432 | 5.84 | Keep existing pair |
| vfx/sfxlab/muzzle-128.webp | ETC1S | 449848 | 306276 | 5592404 | 1398128 | 6.62 | Keep existing pair |
| vfx/sfxlab/muzzle-256.webp | ETC1S | 1301072 | 991327 | 22369620 | 5592432 | 5.43 | Keep existing pair |
| vfx/sfxlab/shockwave-128.webp | ETC1S | 380482 | 280097 | 5592404 | 1398128 | 7.12 | Keep existing pair |
| vfx/sfxlab/shockwave-256.webp | ETC1S | 1137138 | 864262 | 22369620 | 5592432 | 5.62 | Keep existing pair |
| vfx/sfxlab/smoke-128.webp | ETC1S | 542814 | 361000 | 5592404 | 1398128 | 9.09 | Keep existing pair |
| vfx/sfxlab/smoke-256.webp | ETC1S | 1543673 | 1143342 | 22369620 | 5592432 | 6.54 | Keep existing pair |
| vfx/sfxlab/sparks-128.webp | ETC1S | 495194 | 324182 | 5592404 | 1398128 | 7.84 | Keep existing pair |
| vfx/sfxlab/sparks-256.webp | ETC1S | 1488112 | 1000777 | 22369620 | 5592432 | 5.9 | Keep existing pair |
| signoff/burn.glb#0 | ETC1S | 1336 | 1459 | 1398100 | 349552 | 0.95 | Larger |
| signoff/burn.glb#1 | ETC1S | 18883 | 17261 | 1398100 | 349552 | 2.95 | Embedded |
| signoff/burn.glb#2 | ETC1S | 30244 | 19580 | 5592404 | 1398128 | 1.42 | Embedded |
| signoff/burn.glb#3 | ETC1S | 422161 | 287405 | 22369620 | 5592432 | 2.9 | Embedded |
| signoff/burn.glb#4 | ETC1S | 80227 | 30014 | 1398100 | 349552 | 1.26 | Embedded |
| signoff/burn.glb#5 | ETC1S | 248359 | 105389 | 5592404 | 1398128 | 1.55 | Embedded |
| signoff/dale.glb#0 | UASTC | 274873 | 502240 | 5592404 | 1398128 | 0.3 | Larger |
| signoff/dale.glb#1 | UASTC | 82608 | 129929 | 1398100 | 349552 | 0.59 | Larger |
| signoff/dale.glb#2 | UASTC | 101513 | 165627 | 1398100 | 349552 | 0.73 | Larger |
| signoff/room.glb#0 | ETC1S | 6732 | 3129 | 5592404 | 1398128 | 0.33 | Embedded |
| signoff/room.glb#1 | ETC1S | 269971 | 90606 | 5592404 | 1398128 | 2.39 | Embedded |
| signoff/room.glb#2 | ETC1S | 290981 | 103929 | 5592404 | 1398128 | 1.56 | Embedded |
| signoff/rox.glb#0 | UASTC | 21007 | 74608 | 1398100 | 349552 | 0.18 | Larger |
| signoff/rox.glb#1 | UASTC | 365742 | 576656 | 5592404 | 1398128 | 0.4 | Larger |
| signoff/weather.glb#0 | ETC1S | 11385 | 12579 | 1398100 | 349552 | 2.45 | Larger |
| signoff/weather.glb#1 | ETC1S | 22531 | 24895 | 1398100 | 349552 | 2.94 | Larger |
| signoff/weather.glb#2 | ETC1S | 2765 | 2662 | 5592404 | 1398128 | 0.99 | Embedded |
| signoff/weather.glb#3 | ETC1S | 402023 | 256751 | 22369620 | 5592432 | 3.9 | Embedded |
| signoff/weather.glb#4 | ETC1S | 115359 | 44844 | 1398100 | 349552 | 1.97 | Embedded |
| signoff/weather.glb#5 | ETC1S | 206679 | 80018 | 5592404 | 1398128 | 1.28 | Embedded |
| tethered/frame_company.glb#0 | ETC1S | 32072 | 33261 | 1398100 | 349552 | 2.22 | Larger |
| tethered/frame_company.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/frame_company.glb#2 | ETC1S | 935 | 2160 | 349524 | 87408 | 1.66 | Larger |
| tethered/frame_company.glb#3 | ETC1S | 898 | 2144 | 349524 | 87408 | 1.73 | Larger |
| tethered/frame_union.glb#0 | ETC1S | 32072 | 33261 | 1398100 | 349552 | 2.22 | Larger |
| tethered/frame_union.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/frame_union.glb#2 | ETC1S | 17345 | 7027 | 349524 | 87408 | 1.6 | Embedded |
| tethered/grenade_haze.glb#0 | ETC1S | 15351 | 14864 | 349524 | 87408 | 2.76 | Embedded |
| tethered/grenade_overload.glb#0 | ETC1S | 15351 | 14864 | 349524 | 87408 | 2.76 | Embedded |
| tethered/grenade_overload.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/grenade_shard.glb#0 | ETC1S | 15351 | 14864 | 349524 | 87408 | 2.76 | Embedded |
| tethered/kit.glb#0 | ETC1S | 32724 | 35503 | 1398100 | 349552 | 2.22 | Larger |
| tethered/kit.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/pickup_ammo.glb#0 | ETC1S | 14091 | 14017 | 349524 | 87408 | 2.7 | Embedded |
| tethered/pickup_ammo.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/pickup_armour.glb#0 | ETC1S | 14091 | 14017 | 349524 | 87408 | 2.7 | Embedded |
| tethered/pickup_armour.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/pickup_health.glb#0 | ETC1S | 14091 | 14017 | 349524 | 87408 | 2.7 | Embedded |
| tethered/pickup_hydra.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/pickup_hydra.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/pickup_mortar.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/pickup_mortar.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/pickup_plating.glb#0 | ETC1S | 14091 | 14017 | 349524 | 87408 | 2.7 | Embedded |
| tethered/pickup_plating.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/pickup_rail.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/prop_banner_union.glb#0 | ETC1S | 110692 | 19734 | 1398100 | 349552 | 3.39 | Embedded |
| tethered/prop_banner_union.glb#1 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/prop_barrel_rusty.glb#0 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/prop_barrel_rusty.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/prop_barrel.glb#0 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/prop_barrel.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/prop_floodlight.glb#0 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/prop_floodlight.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/prop_jump_pad.glb#0 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/prop_jump_pad.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/prop_ore_cart.glb#0 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/prop_ore_cart.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/prop_pipe_run.glb#0 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/prop_pipe_run.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/prop_sign_company.glb#0 | ETC1S | 1362 | 3871 | 1398100 | 349552 | 1.66 | Larger |
| tethered/prop_sign_company.glb#1 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/prop_tether_pod_company.glb#0 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/prop_tether_pod_union.glb#0 | ETC1S | 29792 | 33121 | 1398100 | 349552 | 2.16 | Larger |
| tethered/tripmine.glb#0 | ETC1S | 15351 | 14864 | 349524 | 87408 | 2.76 | Embedded |
| tethered/tripmine.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/vm_arc_blade.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/vm_arc_mortar.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/vm_arc_mortar.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/vm_coil_pistol.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/vm_coil_pistol.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/vm_flechette_smg.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/vm_hydra_launcher.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/vm_hydra_launcher.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/vm_pulse_carbine.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/vm_pulse_carbine.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
| tethered/vm_rail_rifle.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/vm_scatter_cannon.glb#0 | ETC1S | 16165 | 15008 | 349524 | 87408 | 2.84 | Embedded |
| tethered/vm_scatter_cannon.glb#1 | ETC1S | 11986 | 11038 | 349524 | 87408 | 5.89 | Embedded |
