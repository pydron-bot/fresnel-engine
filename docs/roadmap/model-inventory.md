# Model inventory

Each path starts under `examples/public/assets`. The first column names the consumer by asset folder. The opening group was observed in a fresh Curbside City chase start on rc.112 with the Phone preset and seed 17. The second Curbside group covers the seven non-rival town, fleet-fallback, foliage and rescue-boat models (story rivals `vex`, `tuna` and `pike` stay out pending carved replacements). Other rows identify asset ownership, including optional and legacy files. They do not imply a boot download.

Triangles count each mesh primitive once, before instancing. Texture share is the fraction of raw bytes in embedded pictures. Gzip columns use level 9. Rounded uses the delivery precision policy, keeping exact float positions for coachwork, street furniture, props, forest, vehicles and harbor (and keeping normalized integer positions and bounds untouched for park and resort). Packed estimates full rounding with meshopt coding. Neither estimate includes a decoder.

## City before play

| Asset | Bytes | Triangles | Texture bytes | Share | Gzip | Rounded gzip | Packed gzip |
|---|---:|---:|---:|---:|---:|---:|---:|
| curbside/coachwork.glb | 2124920 | 32156 | 0 | 0.0% | 330763 | 257147 | 245572 |
| curbside/cop.glb | 370644 | 3816 | 0 | 0.0% | 88465 | 69657 | 67760 |
| curbside/crow.glb | 10100 | 42 | 0 | 0.0% | 2533 | 2391 | 3033 |
| curbside/debris.glb | 28152 | 258 | 0 | 0.0% | 6645 | 5528 | 6785 |
| curbside/facades.glb | 65520 | 885 | 0 | 0.0% | 9738 | 8935 | 9473 |
| curbside/fracture.glb | 20524 | 236 | 0 | 0.0% | 6003 | 5167 | 6958 |
| curbside/heli.glb | 49960 | 476 | 0 | 0.0% | 7772 | 6852 | 8600 |
| curbside/island.glb | 86164 | 692 | 0 | 0.0% | 16462 | 13889 | 17073 |
| curbside/landmarks.glb | 214104 | 2970 | 0 | 0.0% | 34149 | 22985 | 22738 |
| curbside/ped_coat.glb | 472252 | 5973 | 0 | 0.0% | 121425 | 90931 | 88345 |
| curbside/ped_slim.glb | 480964 | 5995 | 0 | 0.0% | 122755 | 89733 | 88988 |
| curbside/ped_stocky.glb | 467060 | 5641 | 0 | 0.0% | 116894 | 89036 | 87036 |
| curbside/pickups.glb | 219632 | 1984 | 0 | 0.0% | 23310 | 17963 | 23183 |
| curbside/pigeon.glb | 8756 | 34 | 0 | 0.0% | 2270 | 2147 | 2779 |
| curbside/player_f.glb | 473416 | 5687 | 0 | 0.0% | 118506 | 90188 | 89306 |
| curbside/player.glb | 465788 | 5707 | 0 | 0.0% | 117962 | 89257 | 87466 |
| curbside/props.glb | 1011416 | 8155 | 0 | 0.0% | 118551 | 97603 | 117713 |
| curbside/street_furniture.glb | 320132 | 4591 | 0 | 0.0% | 170831 | 126347 | 83774 |
| curbside/weapons.glb | 107764 | 950 | 0 | 0.0% | 12692 | 11162 | 14318 |

## Curbside second group

| Asset | Bytes | Triangles | Texture bytes | Share | Gzip | Rounded gzip | Packed gzip |
|---|---:|---:|---:|---:|---:|---:|---:|
| curbside/park.glb | 702788 | 23790 | 0 | 0.0% | 281319 | 228665 | 186482 |
| curbside/forest.glb | 843216 | 9002 | 0 | 0.0% | 187632 | 152741 | 167774 |
| curbside/vehicles.glb | 1587164 | 16486 | 0 | 0.0% | 200758 | 157264 | 172244 |
| curbside/resort.glb | 666280 | 34032 | 0 | 0.0% | 292518 | 256891 | 158378 |
| curbside/canopy.glb | 300140 | 3154 | 0 | 0.0% | 92391 | 68159 | 87105 |
| curbside/harbor.glb | 514532 | 7236 | 0 | 0.0% | 69656 | 51074 | 58279 |
| curbside/rescue_seven.glb | 259604 | 5164 | 0 | 0.0% | 130571 | 117050 | 96807 |

## Other models

| Asset | Bytes | Triangles | Texture bytes | Share | Gzip | Rounded gzip | Packed gzip |
|---|---:|---:|---:|---:|---:|---:|---:|
| curbside/pike.glb | 367432 | 4108 | 0 | 0.0% | 91812 | 71732 | 67415 |
| curbside/tuna.glb | 370704 | 4126 | 0 | 0.0% | 91500 | 71728 | 68377 |
| curbside/vex.glb | 391008 | 4166 | 0 | 0.0% | 94451 | 73907 | 71665 |
| exogenesis/exo-battery.glb | 74564 | 1360 | 0 | 0.0% | 13679 | 12934 | 7324 |
| exogenesis/exo-bay.glb | 57944 | 960 | 0 | 0.0% | 11624 | 10546 | 6576 |
| exogenesis/exo-brute.glb | 34452 | 516 | 0 | 0.0% | 8692 | 7697 | 8644 |
| exogenesis/exo-civic.glb | 176300 | 3056 | 0 | 0.0% | 39400 | 32946 | 24975 |
| exogenesis/exo-depot.glb | 64380 | 1060 | 0 | 0.0% | 12721 | 11396 | 7351 |
| exogenesis/exo-drone.glb | 60708 | 1020 | 0 | 0.0% | 11249 | 10120 | 7765 |
| exogenesis/exo-flora-barrel.glb | 26308 | 364 | 0 | 0.0% | 6164 | 5439 | 5483 |
| exogenesis/exo-flora-canopy.glb | 27040 | 368 | 0 | 0.0% | 6681 | 5708 | 5870 |
| exogenesis/exo-flora-cap.glb | 28432 | 432 | 0 | 0.0% | 6385 | 5555 | 5167 |
| exogenesis/exo-flora-tendril.glb | 34976 | 572 | 0 | 0.0% | 10749 | 8817 | 8014 |
| exogenesis/exo-habitat.glb | 73272 | 1204 | 0 | 0.0% | 13425 | 12066 | 7560 |
| exogenesis/exo-nest.glb | 61540 | 900 | 0 | 0.0% | 16072 | 13693 | 13429 |
| exogenesis/exo-relay.glb | 57492 | 944 | 0 | 0.0% | 15437 | 12944 | 11527 |
| exogenesis/exo-rover.glb | 64324 | 1016 | 0 | 0.0% | 11025 | 10029 | 5664 |
| exogenesis/exo-shield.glb | 76172 | 1204 | 0 | 0.0% | 15602 | 14193 | 13176 |
| exogenesis/exo-solar.glb | 91248 | 1496 | 0 | 0.0% | 15742 | 14553 | 6169 |
| exogenesis/exo-spitter.glb | 31452 | 444 | 0 | 0.0% | 8434 | 7503 | 8604 |
| exogenesis/exo-swarmer.glb | 31756 | 476 | 0 | 0.0% | 8089 | 7149 | 8259 |
| exogenesis/exo-tank.glb | 60068 | 952 | 0 | 0.0% | 9999 | 8669 | 6913 |
| exogenesis/exo-turret.glb | 94144 | 1544 | 0 | 0.0% | 14896 | 12915 | 9617 |
| exogenesis/exo-wild-hopper.glb | 34816 | 496 | 0 | 0.0% | 8370 | 7579 | 8402 |
| exogenesis/exo-wild-stilt.glb | 48500 | 760 | 0 | 0.0% | 10882 | 9750 | 9779 |
| render-lab/models/LeePerrySmith.glb | 404976 | 17684 | 0 | 0.0% | 336103 | 237818 | 108516 |
| signoff/burn.glb | 1124820 | 2336 | 848224 | 75.4% | 864208 | 849903 | 840358 |
| signoff/dale.glb | 2805948 | 7522 | 459765 | 16.4% | 971676 | 922598 | 865553 |
| signoff/room.glb | 684588 | 890 | 584994 | 85.5% | 595795 | 589119 | 584423 |
| signoff/rox.glb | 2569168 | 5134 | 387591 | 15.1% | 842830 | 806918 | 768730 |
| signoff/weather.glb | 1273756 | 4052 | 794291 | 62.4% | 883566 | 847741 | 838621 |
| tethered/frame_company.glb | 371088 | 4346 | 51464 | 13.9% | 107082 | 88744 | 94382 |
| tethered/frame_union.glb | 397184 | 4572 | 64916 | 16.3% | 129469 | 109494 | 112830 |
| tethered/grenade_haze.glb | 53700 | 576 | 15506 | 28.9% | 25972 | 25145 | 24017 |
| tethered/grenade_overload.glb | 60016 | 480 | 29985 | 50.0% | 35288 | 34484 | 34557 |
| tethered/grenade_shard.glb | 41964 | 356 | 15506 | 37.0% | 22242 | 21892 | 21879 |
| tethered/kit.glb | 254188 | 2708 | 47506 | 18.7% | 81333 | 74544 | 73510 |
| tethered/pickup_ammo.glb | 55964 | 308 | 28733 | 51.3% | 31454 | 30470 | 30318 |
| tethered/pickup_armour.glb | 56044 | 312 | 28733 | 51.3% | 32310 | 31485 | 31427 |
| tethered/pickup_health.glb | 62576 | 760 | 14254 | 22.8% | 24076 | 23869 | 22948 |
| tethered/pickup_hydra.glb | 121176 | 1484 | 30803 | 25.4% | 49888 | 46322 | 41965 |
| tethered/pickup_mortar.glb | 104336 | 1020 | 30803 | 29.5% | 45752 | 43222 | 41726 |
| tethered/pickup_plating.glb | 48736 | 220 | 28733 | 59.0% | 30734 | 30145 | 30509 |
| tethered/pickup_rail.glb | 95692 | 996 | 16324 | 17.1% | 29619 | 27981 | 27202 |
| tethered/pickup_shield.glb | 22288 | 336 | 0 | 0.0% | 5261 | 4968 | 5014 |
| tethered/prop_banner_union.glb | 156280 | 176 | 140700 | 90.0% | 144610 | 144239 | 144327 |
| tethered/prop_barrel_rusty.glb | 69540 | 484 | 44533 | 64.0% | 48628 | 47145 | 45964 |
| tethered/prop_barrel.glb | 69548 | 484 | 44533 | 64.0% | 48638 | 47172 | 45989 |
| tethered/prop_floodlight.glb | 92300 | 584 | 44533 | 48.2% | 53190 | 50574 | 49734 |
| tethered/prop_jump_pad.glb | 118396 | 1232 | 44533 | 37.6% | 60478 | 56389 | 54122 |
| tethered/prop_ore_cart.glb | 119640 | 1012 | 44533 | 37.2% | 58569 | 55672 | 53124 |
| tethered/prop_pipe_run.glb | 89504 | 780 | 44533 | 49.8% | 52952 | 50726 | 48784 |
| tethered/prop_sign_company.glb | 54596 | 178 | 36777 | 67.4% | 35260 | 34626 | 34687 |
| tethered/prop_tether_pod_company.glb | 68812 | 556 | 30054 | 43.7% | 39496 | 38791 | 38391 |
| tethered/prop_tether_pod_union.glb | 68816 | 556 | 30054 | 43.7% | 39500 | 38801 | 38399 |
| tethered/tripmine.glb | 58636 | 328 | 29985 | 51.1% | 33129 | 32388 | 32978 |
| tethered/vm_arc_blade.glb | 54148 | 452 | 16324 | 30.1% | 25477 | 24280 | 24002 |
| tethered/vm_arc_mortar.glb | 104192 | 1020 | 30803 | 29.6% | 45701 | 43171 | 41673 |
| tethered/vm_coil_pistol.glb | 86180 | 800 | 30803 | 35.7% | 40908 | 38896 | 37447 |
| tethered/vm_flechette_smg.glb | 67696 | 640 | 16324 | 24.1% | 27552 | 26338 | 25819 |
| tethered/vm_hydra_launcher.glb | 121036 | 1484 | 30803 | 25.4% | 49835 | 46269 | 41908 |
| tethered/vm_pulse_carbine.glb | 98664 | 1012 | 30803 | 31.2% | 45744 | 42041 | 39949 |
| tethered/vm_rail_rifle.glb | 95564 | 996 | 16324 | 17.1% | 29567 | 27942 | 27166 |
| tethered/vm_scatter_cannon.glb | 111700 | 1180 | 30803 | 27.6% | 46471 | 43768 | 40814 |
| visitors/dock-worker.glb | 2173140 | 31075 | 681148 | 31.3% | 1539737 | 1312743 | 1115022 |
| visitors/harbor-cannon.glb | 1248120 | 28056 | 151258 | 12.1% | 365514 | 247016 | 204918 |
| visitors/harbor-dog.glb | 1815544 | 29280 | 549618 | 30.3% | 1427218 | 1209198 | 967317 |
