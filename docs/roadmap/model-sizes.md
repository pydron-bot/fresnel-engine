# What the games' models weigh

`node scripts/models-table.mjs` lists the GLB files of every game: their size, what is in them, and what [`EXT_meshopt_compression`](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Vendor/EXT_meshopt_compression/README.md) would save. Add `--files` for a line a file, or name a folder or a file. It writes nothing but the table.

All sizes are after gzip. The showcase site sends GLB files gzipped, and that already takes three quarters off most of them.

## Current Curbside decision

The [new first-load comparison](small-models.md) covers ten compact standard GLBs in the production builds. The street furniture, props and coachwork retain their full position data and bounds. All ten together save 317,417 gzip bytes. The table includes the check of 48 game views. The broader meshopt estimate below uses the earlier release and its old whole-game threshold.

## Was whole-game meshopt compression worth it in rc.77?

**No.** The rule was to do it only where it saves at least a fifth of what a game downloads. No game comes near.

| KB, gzipped | Downloaded in all | Of that, models | Rounded | Packed | Smallest | Smallest saves of all |
|---|---:|---:|---:|---:|---:|---:|
| Curbside, first drive in the City on `phone` | 5,994 | 1,227 | 931 | 964 | 803 | 7 % |
| Exo Genesis | 1,085 | 269 | 237 | 192 | 147 | 11 % |
| SIGN-OFF | 6,125 | 4,061 | 3,922 | 3,806 | 3,784 | 5 % |
| TETHER | 5,101 | 1,539 | 1,447 | 1,423 | 1,378 | 3 % |
| Storm Rescue | 1,859 | 1,108 | 882 | 863 | 837 | 15 % |
| Render Lab | 12,307 | 328 | 232 | 106 | 99 | 2 % |

*Downloaded in all* was counted in a browser on the public site on 25 December 2026 (9.0.0-rc.77): everything a page fetches in its first minute and a half, without a click. Curbside's first drive fetched six models twice then (see below); *of that, models* counts each once. The decoder, 8 KB, would come on top.

* **Rounded** needs no decoder: positions keep 16 bits, normals 10 and texture coordinates 14, counted from the largest number in each list. The file stays a plain GLB.
* **Packed** is the same numbers in meshopt's format.
* **Smallest** also turns floats into whole numbers: 16 bits a place, 8 a normal. It is the least a file could weigh, not something ready to use: positions would need a scale on their node, which moves the pivots games rely on.

Six models of every kind were packed and read back by three.js's own loader. Names, triangles, colours, skins and animation were the same. Positions were at most 0.12 mm out, normals 0.003 and texture coordinates 0.0002. Loading took as long as before, 45 ms at most.

## Where the bytes are

| KB, gzipped | Positions | Normals | Texture coordinates | Colours | Indices | Skins | Animation | Pictures | Names and structure |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Curbside, all 28 files | 718 | 463 | 96 | 182 | 362 | 8 | 195 | 0 | 377 |
| Exo Genesis (22) | 77 | 57 | 0 | 0 | 81 | 0 | 0 | 0 | 28 |
| SIGN-OFF (5) | 104 | 88 | 218 | 3 | 91 | 5 | 541 | 2,904 | 78 |
| TETHER (33) | 92 | 54 | 107 | 0 | 90 | 0 | 0 | 1,039 | 59 |
| Storm Rescue (6) | 268 | 131 | 0 | 293 | 141 | 2 | 65 | 0 | 44 |
| Render Lab (1) | 96 | 93 | 60 | 0 | 78 | 0 | 0 | 0 | 1 |

In SIGN-OFF and TETHER the pictures inside the files are most of it, and meshopt does nothing for those.

## What did save something

Curbside asked for its six people (`player`, `player_f`, `ped_slim`, `ped_stocky`, `ped_coat`, `cop`) twice, once with an old version number in the address, so a browser fetched them twice. Both ask for the same address now. That is **680 KB less on a first visit to the showcase page, 11 %**, more than compression would save there. The offline edition already fetched each file once.
