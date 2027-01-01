# Release 118 · texture trials

## Same pixels in a smaller file

The four build candidates keep their PNG format and all non-image chunks.
The packer recompresses the same filtered scanlines with deflate level 9.
The originals remain in the repository. Only a matching source and output
digest can select the smaller build asset. A different zlib result, changed
artist file or new filename falls back to the original bytes.

| File | Original B | Packed B | Gzip before B | Gzip after B | RGBA8 B either | Before ms | After ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| `curbside/vehicle_decals.png` | 87917 | 33324 | 44264 | 22660 | 16777212 | 133 | 100.5 |
| `signoff/room-light.png` | 586772 | 442838 | 585751 | 442389 | 5592404 | 586.5 | 450 |
| `signoff/weather-light.png` | 498447 | 354362 | 496446 | 353695 | 5592404 | 502 | 368.5 |
| `signoff/burn-light.png` | 325696 | 217478 | 324302 | 216872 | 5592404 | 352.5 | 254 |
| Total | 1498832 | 1048002 | 1450763 | 1035616 | 33554424 | — | — |

The browser alternated six pairs per image, timed from setting the source
through native image decode, including download. Both the full decoded
RGBA arrays from Sharp and every browser canvas channel agreed. The tests
also compare every scanline before unfiltering and all other PNG chunks.
This covers dark areas, transparent decals and flat colours. There is no
new sampler or loader. The four median load times and transfers improve.
Texture memory is unchanged.

## KTX2 screening

181 image slots on Three r188. 99 shrink in transit.
181 change decoded pixels. The approved list takes no KTX2 replacements.
The previous [texture review](texture-inventory.md) explains the street
grain and lightmap issues. Inspect the eight paired crops written by
the proof command, including a face, skin normals, furniture, grating,
grass and a room lightmap. A crop alone can miss a changed window or a
flat patch elsewhere. This pass uses the entire top level as the
automatic acceptance check. Existing KTX2 files remain in use.

Both trials used local Chromium with a touch viewport, fourfold CPU
slowdown, 10 Mbit/s down and 45 ms latency on shared hardware. These
measurements do not predict physical phone performance. Transfer is
gzip level 9 in bytes. Memory is mip payload in bytes before driver
alignment. Native is RGBA8 with a complete mip chain. KTX2 uses the
actual transcode result from Three's loader on software WebGPU. Other
devices can select different block formats. KTX2 timings use three
passes per format alternating order, with a new worker every twelve
slots. The first row of each group includes startup. Times cover load
through texture creation, excluding GPU upload. A GLB slot was timed
as a separate image to isolate it, so it cannot establish whole-scene
loading speed. The changed count compares RGBA texels after Basis decode,
before device blocks. Max is the largest absolute channel change out of 255.

| Slot | Native gzip | KTX2 gzip | Native memory | KTX2 memory | Native ms | KTX2 ms | Changed | Max |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `curbside/materials/asphalt-1024.webp` | 307847 | 222382 | 5592404 | 699064 | 330 | 948 | 1037048 | 49 |
| `curbside/materials/asphalt-512.webp` | 69177 | 71535 | 1398100 | 174776 | 131 | 149 | 258004 | 34 |
| `curbside/materials/brick-1024.webp` | 232297 | 229190 | 5592404 | 699064 | 314 | 279 | 1047936 | 60 |
| `curbside/materials/brick-512.webp` | 49914 | 73412 | 1398100 | 174776 | 103 | 151 | 261967 | 36 |
| `curbside/materials/concrete-1024.webp` | 194508 | 204581 | 5592404 | 699064 | 247 | 266 | 1047483 | 38 |
| `curbside/materials/concrete-512.webp` | 32857 | 65349 | 1398100 | 174776 | 106 | 171 | 261945 | 21 |
| `curbside/materials/freight.webp` | 115725 | 208550 | 6990500 | 873840 | 176 | 311 | 1295978 | 101 |
| `curbside/materials/grass-1024.webp` | 315230 | 245264 | 5592404 | 699064 | 348 | 311 | 1048204 | 79 |
| `curbside/materials/grass-512.webp` | 73451 | 77711 | 1398100 | 174776 | 138 | 143 | 262054 | 42 |
| `curbside/materials/metal-1024.webp` | 96712 | 166565 | 5592404 | 699064 | 160 | 236 | 862574 | 17 |
| `curbside/materials/metal-512.webp` | 20010 | 48929 | 1398100 | 174776 | 94 | 127 | 193058 | 13 |
| `curbside/materials/shops-1024.webp` | 359096 | 712820 | 22369620 | 2796216 | 365 | 758 | 4176994 | 110 |
| `curbside/materials/shops-512.webp` | 129126 | 228842 | 5592404 | 699064 | 178 | 770 | 1045631 | 74 |
| `curbside/materials/soil-1024.webp` | 260844 | 232323 | 5592404 | 699064 | 291 | 284 | 1048285 | 72 |
| `curbside/materials/soil-512.webp` | 60512 | 74568 | 1398100 | 174776 | 105 | 141 | 262124 | 42 |
| `curbside/street_furniture_albedo_1024.jpg` | 130156 | 154442 | 5592404 | 699064 | 173 | 228 | 816804 | 135 |
| `curbside/street_furniture_albedo_2048.jpg` | 383355 | 444101 | 22369620 | 2796216 | 383 | 489 | 3053155 | 141 |
| `curbside/street_furniture_emissive_1024.jpg` | 19729 | 23890 | 5592404 | 699064 | 73 | 94 | 112946 | 101 |
| `curbside/street_furniture_emissive_2048.jpg` | 38357 | 50117 | 22369620 | 2796216 | 90 | 156 | 439462 | 77 |
| `curbside/street_furniture_normal_1024.webp` | 144528 | 769080 | 5592404 | 1398128 | 181 | 1008 | 493145 | 77 |
| `curbside/street_furniture_normal_2048.webp` | 370644 | 2695828 | 22369620 | 5592432 | 388 | 2552 | 1562627 | 55 |
| `curbside/street_furniture_orm_1024.jpg` | 177568 | 167287 | 5592404 | 699064 | 205 | 269 | 867063 | 126 |
| `curbside/street_furniture_orm_2048.jpg` | 494737 | 477630 | 22369620 | 2796216 | 485 | 494 | 3123812 | 143 |
| `curbside/vehicle_decals.png` | 44264 | 112887 | 16777212 | 4194352 | 104 | 216 | 251969 | 184 |
| `render-lab/models/LeePerrySmith-col.jpg` | 147795 | 1168914 | 5592404 | 1398128 | 176 | 1813 | 344529 | 6 |
| `render-lab/models/LeePerrySmith-norm.jpg` | 146215 | 1099738 | 5592404 | 1398128 | 172 | 1123 | 579381 | 19 |
| `render-lab/textures/decal-moss.webp` | 64565 | 68092 | 1398100 | 349552 | 108 | 155 | 100167 | 128 |
| `render-lab/textures/grass-blade.webp` | 58759 | 75539 | 1398100 | 174776 | 106 | 161 | 261609 | 37 |
| `render-lab/textures/interior-tavern.webp` | 195031 | 231965 | 5592404 | 699064 | 230 | 310 | 1046456 | 54 |
| `render-lab/textures/leaf-broadleaf.webp` | 45852 | 64656 | 1398100 | 349552 | 100 | 137 | 136367 | 61 |
| `render-lab/textures/leaf-conifer.webp` | 93186 | 80872 | 1398100 | 174776 | 131 | 153 | 261915 | 49 |
| `render-lab/textures/plaza-cobble.webp` | 322198 | 235108 | 5592404 | 699064 | 332 | 286 | 1047097 | 60 |
| `render-lab/textures/stone-travertine.webp` | 41620 | 65919 | 1398100 | 174776 | 93 | 144 | 261285 | 23 |
| `render-lab/textures/terrain-alpine.webp` | 111324 | 80227 | 1398100 | 174776 | 156 | 145 | 261988 | 53 |
| `render-lab/textures/terrain-grass.webp` | 118859 | 84660 | 1398100 | 174776 | 154 | 144 | 262075 | 65 |
| `render-lab/textures/terrain-rock.webp` | 94205 | 79418 | 1398100 | 174776 | 146 | 148 | 261830 | 46 |
| `render-lab/textures/terrain-sand.webp` | 106048 | 80980 | 1398100 | 174776 | 167 | 711 | 262026 | 49 |
| `render-lab/textures/tree-bark.webp` | 96812 | 80521 | 1398100 | 174776 | 141 | 136 | 261807 | 52 |
| `signoff/burn-light.png` | 324302 | 104969 | 5592404 | 699064 | 325 | 160 | 518211 | 97 |
| `signoff/room-light.png` | 585751 | 130254 | 5592404 | 699064 | 555 | 179 | 598613 | 125 |
| `signoff/weather-light.png` | 496446 | 113209 | 5592404 | 699064 | 461 | 212 | 683829 | 58 |
| `tethered/icons/apple-touch-icon.png` | 15968 | 2933 | 172640 | 21992 | 71 | 83 | 32307 | 107 |
| `tethered/icons/icon-192.png` | 21028 | 4207 | 196600 | 49200 | 106 | 78 | 35549 | 108 |
| `tethered/icons/icon-512.png` | 117311 | 11194 | 1398100 | 349552 | 162 | 85 | 252075 | 88 |
| `tethered/icons/maskable-512.png` | 105047 | 7871 | 1398100 | 174776 | 147 | 77 | 261403 | 88 |
| `tethered/screenshots/hangar.jpg` | 105096 | 168005 | 4915052 | 614760 | 151 | 228 | 917703 | 98 |
| `tethered/screenshots/match.jpg` | 91691 | 156362 | 4915052 | 614760 | 139 | 224 | 916905 | 86 |
| `tethered/screenshots/phone-hangar.jpg` | 87579 | 141568 | 4026212 | 505376 | 132 | 213 | 753375 | 96 |
| `tethered/screenshots/phone-match.jpg` | 75622 | 138461 | 4026212 | 505376 | 123 | 697 | 749694 | 84 |
| `tethered/tex/cladding_albedo.jpg` | 71093 | 97403 | 5592404 | 699064 | 113 | 173 | 1048443 | 20 |
| `tethered/tex/cladding_normal.jpg` | 55599 | 208064 | 5592404 | 1398128 | 103 | 344 | 435110 | 32 |
| `tethered/tex/cladding_orm.jpg` | 70937 | 80440 | 5592404 | 699064 | 119 | 145 | 1044475 | 73 |
| `tethered/tex/concrete_albedo.jpg` | 32811 | 32503 | 5592404 | 699064 | 93 | 102 | 1048430 | 13 |
| `tethered/tex/concrete_normal.jpg` | 9773 | 35230 | 5592404 | 1398128 | 76 | 118 | 45287 | 17 |
| `tethered/tex/concrete_orm.jpg` | 28254 | 21892 | 5592404 | 699064 | 84 | 85 | 1046637 | 12 |
| `tethered/tex/corrugated_albedo.jpg` | 77228 | 90237 | 5592404 | 699064 | 123 | 147 | 532310 | 18 |
| `tethered/tex/corrugated_normal.jpg` | 53376 | 204343 | 5592404 | 1398128 | 107 | 283 | 374684 | 24 |
| `tethered/tex/corrugated_orm.jpg` | 84021 | 84013 | 5592404 | 699064 | 137 | 137 | 1036273 | 101 |
| `tethered/tex/grating_albedo.jpg` | 126694 | 80166 | 5592404 | 699064 | 169 | 130 | 498013 | 25 |
| `tethered/tex/grating_normal.jpg` | 157158 | 556158 | 5592404 | 1398128 | 194 | 609 | 546313 | 37 |
| `tethered/tex/grating_orm.jpg` | 154185 | 102034 | 5592404 | 699064 | 200 | 664 | 1047492 | 124 |
| `tethered/tex/half/cladding_albedo.jpg` | 28721 | 38592 | 1398100 | 174776 | 89 | 105 | 262144 | 20 |
| `tethered/tex/half/cladding_normal.jpg` | 14002 | 57089 | 1398100 | 349552 | 77 | 164 | 173054 | 16 |
| `tethered/tex/half/cladding_orm.jpg` | 29352 | 30902 | 1398100 | 174776 | 87 | 106 | 261052 | 54 |
| `tethered/tex/half/concrete_albedo.jpg` | 11911 | 11719 | 1398100 | 174776 | 83 | 81 | 262144 | 12 |
| `tethered/tex/half/concrete_normal.jpg` | 3378 | 14496 | 1398100 | 349552 | 68 | 88 | 16171 | 7 |
| `tethered/tex/half/concrete_orm.jpg` | 11139 | 10877 | 1398100 | 174776 | 73 | 86 | 260340 | 19 |
| `tethered/tex/half/corrugated_albedo.jpg` | 28856 | 35190 | 1398100 | 174776 | 87 | 104 | 166120 | 17 |
| `tethered/tex/half/corrugated_normal.jpg` | 15788 | 48373 | 1398100 | 349552 | 71 | 153 | 144169 | 19 |
| `tethered/tex/half/corrugated_orm.jpg` | 32856 | 34506 | 1398100 | 174776 | 90 | 99 | 259530 | 82 |
| `tethered/tex/half/grating_albedo.jpg` | 51866 | 27230 | 1398100 | 174776 | 105 | 98 | 162571 | 34 |
| `tethered/tex/half/grating_normal.jpg` | 42106 | 177626 | 1398100 | 349552 | 90 | 249 | 193041 | 25 |
| `tethered/tex/half/grating_orm.jpg` | 62197 | 40621 | 1398100 | 174776 | 122 | 635 | 261310 | 117 |
| `tethered/tex/half/plate_albedo.jpg` | 18881 | 18348 | 1398100 | 174776 | 80 | 88 | 262144 | 16 |
| `tethered/tex/half/plate_normal.jpg` | 7088 | 32275 | 1398100 | 349552 | 70 | 113 | 49842 | 12 |
| `tethered/tex/half/plate_orm.jpg` | 18005 | 14908 | 1398100 | 174776 | 86 | 78 | 261588 | 30 |
| `tethered/tex/half/tank_albedo.jpg` | 19210 | 22163 | 1398100 | 174776 | 84 | 79 | 256930 | 19 |
| `tethered/tex/half/tank_normal.jpg` | 7027 | 27390 | 1398100 | 349552 | 67 | 94 | 34616 | 25 |
| `tethered/tex/half/tank_orm.jpg` | 16390 | 17615 | 1398100 | 174776 | 85 | 84 | 252120 | 56 |
| `tethered/tex/half/tread_albedo.jpg` | 44771 | 54391 | 1398100 | 174776 | 99 | 116 | 262144 | 14 |
| `tethered/tex/half/tread_normal.jpg` | 90252 | 311355 | 1398100 | 349552 | 132 | 368 | 249958 | 22 |
| `tethered/tex/half/tread_orm.jpg` | 61078 | 60507 | 1398100 | 174776 | 110 | 113 | 260825 | 77 |
| `tethered/tex/plate_albedo.jpg` | 48419 | 49994 | 5592404 | 699064 | 108 | 109 | 1048576 | 21 |
| `tethered/tex/plate_normal.jpg` | 26621 | 97059 | 5592404 | 1398128 | 83 | 174 | 114064 | 22 |
| `tethered/tex/plate_orm.jpg` | 43558 | 44425 | 5592404 | 699064 | 99 | 551 | 1047340 | 66 |
| `tethered/tex/tank_albedo.jpg` | 48546 | 56985 | 5592404 | 699064 | 95 | 118 | 1042578 | 16 |
| `tethered/tex/tank_normal.jpg` | 21169 | 72846 | 5592404 | 1398128 | 78 | 157 | 80600 | 24 |
| `tethered/tex/tank_orm.jpg` | 38362 | 40301 | 5592404 | 699064 | 86 | 118 | 1012894 | 51 |
| `tethered/tex/tread_albedo.jpg` | 127629 | 130391 | 5592404 | 699064 | 165 | 190 | 1046347 | 17 |
| `tethered/tex/tread_normal.jpg` | 301271 | 1143898 | 5592404 | 1398128 | 307 | 1113 | 852136 | 31 |
| `tethered/tex/tread_orm.jpg` | 181192 | 162918 | 5592404 | 699064 | 206 | 216 | 1042103 | 57 |
| `vfx/sfxlab/burning-128.webp` | 477979 | 343511 | 5592404 | 1398128 | 460 | 383 | 852899 | 170 |
| `vfx/sfxlab/burning-256.webp` | 1356693 | 1071742 | 22369620 | 5592432 | 1197 | 1053 | 3033295 | 184 |
| `vfx/sfxlab/explosion-128.webp` | 497375 | 337019 | 5592404 | 1398128 | 474 | 391 | 803966 | 173 |
| `vfx/sfxlab/explosion-256.webp` | 1422684 | 1065319 | 22369620 | 5592432 | 1245 | 1081 | 2940020 | 162 |
| `vfx/sfxlab/muzzle-128.webp` | 449848 | 306276 | 5592404 | 1398128 | 437 | 350 | 795638 | 117 |
| `vfx/sfxlab/muzzle-256.webp` | 1301072 | 991327 | 22369620 | 5592432 | 1152 | 1407 | 2944002 | 142 |
| `vfx/sfxlab/shockwave-128.webp` | 380482 | 280097 | 5592404 | 1398128 | 369 | 384 | 608460 | 165 |
| `vfx/sfxlab/shockwave-256.webp` | 1137138 | 864262 | 22369620 | 5592432 | 1012 | 922 | 2180572 | 189 |
| `vfx/sfxlab/smoke-128.webp` | 542814 | 361000 | 5592404 | 1398128 | 499 | 393 | 825474 | 154 |
| `vfx/sfxlab/smoke-256.webp` | 1543673 | 1143342 | 22369620 | 5592432 | 1348 | 1181 | 2989991 | 168 |
| `vfx/sfxlab/sparks-128.webp` | 495194 | 324182 | 5592404 | 1398128 | 487 | 405 | 692048 | 195 |
| `vfx/sfxlab/sparks-256.webp` | 1488112 | 1000777 | 22369620 | 5592432 | 1280 | 974 | 2384150 | 165 |
| `signoff/burn.glb#0` | 1336 | 1459 | 1398100 | 174776 | 58 | 69 | 2440 | 87 |
| `signoff/burn.glb#1` | 18883 | 17261 | 1398100 | 174776 | 70 | 77 | 225766 | 141 |
| `signoff/burn.glb#2` | 30244 | 19580 | 5592404 | 699064 | 86 | 84 | 75527 | 105 |
| `signoff/burn.glb#3` | 422161 | 287405 | 22369620 | 2796216 | 415 | 334 | 2740603 | 150 |
| `signoff/burn.glb#4` | 80227 | 30014 | 1398100 | 174776 | 130 | 92 | 93680 | 28 |
| `signoff/burn.glb#5` | 248359 | 105389 | 5592404 | 699064 | 256 | 627 | 510520 | 40 |
| `signoff/dale.glb#0` | 274873 | 502240 | 5592404 | 1398128 | 297 | 566 | 83364 | 35 |
| `signoff/dale.glb#1` | 82608 | 129929 | 1398100 | 349552 | 137 | 187 | 33557 | 53 |
| `signoff/dale.glb#2` | 101513 | 165627 | 1398100 | 349552 | 144 | 218 | 45201 | 86 |
| `signoff/room.glb#0` | 6732 | 3129 | 5592404 | 699064 | 67 | 81 | 14510 | 53 |
| `signoff/room.glb#1` | 269971 | 90606 | 5592404 | 699064 | 291 | 167 | 776685 | 121 |
| `signoff/room.glb#2` | 290981 | 103929 | 5592404 | 699064 | 292 | 178 | 566099 | 47 |
| `signoff/rox.glb#0` | 21007 | 74608 | 1398100 | 349552 | 82 | 153 | 8067 | 18 |
| `signoff/rox.glb#1` | 365742 | 576656 | 5592404 | 1398128 | 372 | 630 | 125879 | 69 |
| `signoff/weather.glb#0` | 11385 | 12579 | 1398100 | 174776 | 58 | 73 | 33728 | 106 |
| `signoff/weather.glb#1` | 22531 | 24895 | 1398100 | 174776 | 70 | 77 | 212615 | 120 |
| `signoff/weather.glb#2` | 2765 | 2662 | 5592404 | 699064 | 58 | 72 | 2255 | 124 |
| `signoff/weather.glb#3` | 402023 | 256751 | 22369620 | 2796216 | 396 | 818 | 3286841 | 199 |
| `signoff/weather.glb#4` | 115359 | 44844 | 1398100 | 174776 | 164 | 117 | 126835 | 52 |
| `signoff/weather.glb#5` | 206679 | 80018 | 5592404 | 699064 | 229 | 158 | 285537 | 36 |
| `tethered/frame_company.glb#0` | 32072 | 33261 | 1398100 | 174776 | 92 | 93 | 262140 | 27 |
| `tethered/frame_company.glb#1` | 11986 | 11038 | 349524 | 43704 | 69 | 90 | 61778 | 106 |
| `tethered/frame_company.glb#2` | 935 | 2160 | 349524 | 87408 | 62 | 66 | 65536 | 3 |
| `tethered/frame_company.glb#3` | 898 | 2144 | 349524 | 87408 | 62 | 76 | 65536 | 2 |
| `tethered/frame_union.glb#0` | 32072 | 33261 | 1398100 | 174776 | 88 | 95 | 262140 | 27 |
| `tethered/frame_union.glb#1` | 11986 | 11038 | 349524 | 43704 | 66 | 88 | 61778 | 106 |
| `tethered/frame_union.glb#2` | 17345 | 7027 | 349524 | 87408 | 72 | 84 | 65536 | 36 |
| `tethered/grenade_haze.glb#0` | 15351 | 14864 | 349524 | 43704 | 77 | 78 | 65536 | 27 |
| `tethered/grenade_overload.glb#0` | 15351 | 14864 | 349524 | 43704 | 76 | 83 | 65536 | 27 |
| `tethered/grenade_overload.glb#1` | 11986 | 11038 | 349524 | 43704 | 65 | 696 | 61778 | 106 |
| `tethered/grenade_shard.glb#0` | 15351 | 14864 | 349524 | 43704 | 71 | 88 | 65536 | 27 |
| `tethered/kit.glb#0` | 32724 | 35503 | 1398100 | 174776 | 83 | 104 | 262144 | 31 |
| `tethered/kit.glb#1` | 11986 | 11038 | 349524 | 43704 | 67 | 72 | 61778 | 106 |
| `tethered/pickup_ammo.glb#0` | 14091 | 14017 | 349524 | 43704 | 70 | 76 | 65536 | 22 |
| `tethered/pickup_ammo.glb#1` | 11986 | 11038 | 349524 | 43704 | 68 | 73 | 61778 | 106 |
| `tethered/pickup_armour.glb#0` | 14091 | 14017 | 349524 | 43704 | 70 | 81 | 65536 | 22 |
| `tethered/pickup_armour.glb#1` | 11986 | 11038 | 349524 | 43704 | 64 | 77 | 61778 | 106 |
| `tethered/pickup_health.glb#0` | 14091 | 14017 | 349524 | 43704 | 75 | 86 | 65536 | 22 |
| `tethered/pickup_hydra.glb#0` | 16165 | 15008 | 349524 | 43704 | 72 | 72 | 65536 | 39 |
| `tethered/pickup_hydra.glb#1` | 11986 | 11038 | 349524 | 43704 | 66 | 68 | 61778 | 106 |
| `tethered/pickup_mortar.glb#0` | 16165 | 15008 | 349524 | 43704 | 70 | 103 | 65536 | 39 |
| `tethered/pickup_mortar.glb#1` | 11986 | 11038 | 349524 | 43704 | 78 | 615 | 61778 | 106 |
| `tethered/pickup_plating.glb#0` | 14091 | 14017 | 349524 | 43704 | 75 | 83 | 65536 | 22 |
| `tethered/pickup_plating.glb#1` | 11986 | 11038 | 349524 | 43704 | 73 | 88 | 61778 | 106 |
| `tethered/pickup_rail.glb#0` | 16165 | 15008 | 349524 | 43704 | 68 | 94 | 65536 | 39 |
| `tethered/prop_banner_union.glb#0` | 110692 | 19734 | 1398100 | 349552 | 159 | 87 | 261026 | 100 |
| `tethered/prop_banner_union.glb#1` | 29792 | 33121 | 1398100 | 174776 | 90 | 98 | 262144 | 28 |
| `tethered/prop_barrel_rusty.glb#0` | 29792 | 33121 | 1398100 | 174776 | 89 | 101 | 262144 | 28 |
| `tethered/prop_barrel_rusty.glb#1` | 11986 | 11038 | 349524 | 43704 | 67 | 80 | 61778 | 106 |
| `tethered/prop_barrel.glb#0` | 29792 | 33121 | 1398100 | 174776 | 85 | 105 | 262144 | 28 |
| `tethered/prop_barrel.glb#1` | 11986 | 11038 | 349524 | 43704 | 77 | 67 | 61778 | 106 |
| `tethered/prop_floodlight.glb#0` | 29792 | 33121 | 1398100 | 174776 | 88 | 97 | 262144 | 28 |
| `tethered/prop_floodlight.glb#1` | 11986 | 11038 | 349524 | 43704 | 73 | 76 | 61778 | 106 |
| `tethered/prop_jump_pad.glb#0` | 29792 | 33121 | 1398100 | 174776 | 92 | 586 | 262144 | 28 |
| `tethered/prop_jump_pad.glb#1` | 11986 | 11038 | 349524 | 43704 | 74 | 81 | 61778 | 106 |
| `tethered/prop_ore_cart.glb#0` | 29792 | 33121 | 1398100 | 174776 | 88 | 101 | 262144 | 28 |
| `tethered/prop_ore_cart.glb#1` | 11986 | 11038 | 349524 | 43704 | 86 | 78 | 61778 | 106 |
| `tethered/prop_pipe_run.glb#0` | 29792 | 33121 | 1398100 | 174776 | 82 | 103 | 262144 | 28 |
| `tethered/prop_pipe_run.glb#1` | 11986 | 11038 | 349524 | 43704 | 74 | 88 | 61778 | 106 |
| `tethered/prop_sign_company.glb#0` | 1362 | 3871 | 1398100 | 349552 | 58 | 75 | 262144 | 6 |
| `tethered/prop_sign_company.glb#1` | 29792 | 33121 | 1398100 | 174776 | 96 | 103 | 262144 | 28 |
| `tethered/prop_tether_pod_company.glb#0` | 29792 | 33121 | 1398100 | 174776 | 119 | 91 | 262144 | 28 |
| `tethered/prop_tether_pod_union.glb#0` | 29792 | 33121 | 1398100 | 174776 | 81 | 120 | 262144 | 28 |
| `tethered/tripmine.glb#0` | 15351 | 14864 | 349524 | 43704 | 70 | 86 | 65536 | 27 |
| `tethered/tripmine.glb#1` | 11986 | 11038 | 349524 | 43704 | 73 | 79 | 61778 | 106 |
| `tethered/vm_arc_blade.glb#0` | 16165 | 15008 | 349524 | 43704 | 70 | 555 | 65536 | 39 |
| `tethered/vm_arc_mortar.glb#0` | 16165 | 15008 | 349524 | 43704 | 72 | 80 | 65536 | 39 |
| `tethered/vm_arc_mortar.glb#1` | 11986 | 11038 | 349524 | 43704 | 66 | 77 | 61778 | 106 |
| `tethered/vm_coil_pistol.glb#0` | 16165 | 15008 | 349524 | 43704 | 79 | 77 | 65536 | 39 |
| `tethered/vm_coil_pistol.glb#1` | 11986 | 11038 | 349524 | 43704 | 77 | 77 | 61778 | 106 |
| `tethered/vm_flechette_smg.glb#0` | 16165 | 15008 | 349524 | 43704 | 77 | 76 | 65536 | 39 |
| `tethered/vm_hydra_launcher.glb#0` | 16165 | 15008 | 349524 | 43704 | 84 | 78 | 65536 | 39 |
| `tethered/vm_hydra_launcher.glb#1` | 11986 | 11038 | 349524 | 43704 | 76 | 82 | 61778 | 106 |
| `tethered/vm_pulse_carbine.glb#0` | 16165 | 15008 | 349524 | 43704 | 81 | 76 | 65536 | 39 |
| `tethered/vm_pulse_carbine.glb#1` | 11986 | 11038 | 349524 | 43704 | 76 | 83 | 61778 | 106 |
| `tethered/vm_rail_rifle.glb#0` | 16165 | 15008 | 349524 | 43704 | 82 | 89 | 65536 | 39 |
| `tethered/vm_scatter_cannon.glb#0` | 16165 | 15008 | 349524 | 43704 | 77 | 89 | 65536 | 39 |
| `tethered/vm_scatter_cannon.glb#1` | 11986 | 11038 | 349524 | 43704 | 93 | 606 | 61778 | 106 |

## Repeat

```sh
node scripts/assets/textures.mjs --proof
node scripts/assets/texture-cost.mjs --each
node scripts/assets/png-trial.mjs
node scripts/assets/texture-slots.mjs
npm test -- tests/smallTextures.test.ts tests/smallModels.test.ts
```

Use `--each --resume` only for an interrupted run with the same inputs,
loader, lockfile and measurement script. Repeating the experiment
updates the timing table. It never edits either approval list.
