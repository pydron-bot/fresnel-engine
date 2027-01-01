# Job 414 · Worn and held props (`feat/lathe-worn-1`)

All eight Job 414 props built procedurally from `scripts/lathe/things.py` (pure Python + `numpy` + `Pillow` + `scipy`, zero `bpy`, zero `sudo`), packed through `scripts/lathe/pack.py` at `1024×1024` WebP (`EXT_texture_webp`), and verified on the hardware NVIDIA Quadro P1000 (`WebGPURenderer`, `vendor: "nvidia", architecture: "pascal", isFallbackAdapter: false`, **0 page errors, 0 console errors**) using the real `Wardrobe` class from `src/kits/characters/dress.ts`.

## Assets (`examples/public/assets/things/`)

Every GLB has **1 mesh**, **1 shared PBR material** (`baseColorTexture`, `metallicRoughnessTexture`, OpenGL green-up `normalTexture`), vertex layout `POSITION / NORMAL / TEXCOORD_0`, and `extras.fit` on root node `nodes[0]`.

| Prop | File size | Tris | Dimensions (m) | Origin & orientation | `extras.fit` | Notes |
| --- | ---: | ---: | --- | --- | --- | --- |
| `hard-hat` | 119.9 KB | 1,956 | `0.223 × 0.1555 × 0.280` | Middle of band, `+Y` up, `+Z` brim front; brim lifted `+2.6 cm` above `y=0` | `{"place":"crown","band":0.2,"depth":0.235}` | Hollow `3 mm` rim wall, raised crest ridge, 6 flush lugs, 6-point black nylon suspension, perforated foam sweatband, rear ratchet knob. |
| `knit-cap` | 439.6 KB | 1,728 | `0.212 × 0.190 × 0.217` | Middle of band, `+Y` up, `+Z` front; rim lifted `+2.0 cm` above `y=0` | `{"place":"crown","band":0.2,"depth":0.205}` | Hollow `6 mm` folded cuff rim, chevron rib-knit wool albedo + normal relief, dark ribbed inner dome. |
| `glasses` | 57.6 KB | 1,016 | `0.1501 × 0.0534 × 0.1528` | Between lenses (`z=+0.022` clear of cheeks/brows), `+Z` front | `{"place":"eyes","band":0.168}` | Tortoiseshell acetate frames + curved temples + brass hinge pins; **opaque smooth dark charcoal lenses in the same material** (no transparency). Under `1,500` tris. |
| `backpack` | 90.7 KB | 972 | `0.281 × 0.420 × 0.2651` | Middle of back panel between straps, bag body `-Z`, straps arching `+Z` | `{"place":"back"}` | Olive waxed canvas, oiled brown leather base boot with cream double stitch, zipped lower pocket + brass pull & leather tab, two padded straps standing off back panel. |
| `coffee-mug` | 56.6 KB | 976 | `0.098 × 0.098 × 0.1385` | Middle of outer handle bar, handle along `Y`, cup ahead on `+Z` | `{"thick":0.009}` | Hollow `2 mm` rolled dark-green enamel rim, speckled ivory enamel with light iron chips along bottom & rim. |
| `lantern` | 66.0 KB | 1,088 | `0.162 × 0.2935 × 0.186` | Middle of ribbed bail grip, **turned 90° so handle runs along `Z`**, body `-Y` | `{"thick":0.031,"hangs":true}` | Orange enameled steel collars & dome, frosted glass cylinder, 6 forged-iron guard rods with steel nuts, flat steel U-bail & rubber grip. |
| `tool-box` | 93.7 KB | 726 | `0.2515 × 0.2695 × 0.450` | Middle of top rubber handle, **turned 90° so handle runs along `Z`**, box `-Y` | `{"thick":0.029,"hangs":true}` | Classic hipped domed red steel lid, dark recessed seam, edge wear, brass draw latches on outward `-X` side, brass piano hinges on `+X`, steel risers & rubber grip. |
| `umbrella` | 71.9 KB | 924 | `0.092 × 0.879 × 0.092` | Middle of walnut grip, handle along `Y`, ferrule tip on `-Y` | `{"thick":0.04,"hangs":true}` | Lathe-turned helically pleated forest green nylon canopy, snap tie band, brass ferrule collar, walnut wood grip, steel tip. |

Total across all 8 packed GLBs: **996 KB** (`0.97 MiB`).

## Measured `Wardrobe` fit spots

| Person | `crown` (W × D) | `eyes` (W × D) | `back` (W × D) |
| --- | --- | --- | --- |
| `dock-worker` | `0.1740 × 0.2126 m` | `0.1778 × 0.2215 m` | `0.3881 × 0.3183 m` |
| `crane-operator` | `0.1674 × 0.2029 m` | `0.1669 × 0.2184 m` | `0.2701 × 0.2297 m` |

## Proof sheets (`docs/proof/j414/`)

- `all-eight-vs-drawings.png` — All 8 props rendered from 4 angles (including hollow interiors for `hard-hat`, `knit-cap`, and `coffee-mug`, and side strap stand-off for `backpack`) beside their Studio drawings.
- `backpack-dock-worker.png` — Close-up of `dock-worker` wearing `backpack` from side, front, and rear 3/4.
- `both-people-all-eight.png` — Both `dock-worker` and `crane-operator` wearing and holding all 8 props through `Wardrobe`, standing and mid-stride walking (swapped outfits, verifying `hangs: true` stays vertical).
- `closeups-heads-hands.png` — Tight head and hand close-ups verifying hat/glasses clearance and finger grips around `coffee-mug`, `tool-box`, `lantern`, and `umbrella`.

## Honest visual observations

- **`hard-hat` color:** Under the bright studio key + hemisphere + `RoomEnvironment`, the yellow HDPE reads slightly lighter than the Studio drawing despite lowering the diffuse albedo to `[204, 130, 0]`; the crest ridge, lugs, and internal 6-point black suspension are sharp and clear.
- **`backpack` straps on broad `dock-worker`:** Back panel sits cleanly behind the orange vest with zero vest poke-through, and the standalone straps stand off `~7 cm` matching `backpack/source/body.png`. Because `dock-worker`'s torso is `0.318 m` deep and leans slightly backward in `Idle`, the rigid straps tuck into his shoulder/back seam rather than wrapping all the way over his front chest — wrapping straps across arbitrary torso depths requires per-body strap fitting in `Wardrobe` (not deforming the resting prop into a giant hoop).
- **`glasses` scale:** `band: 0.168` keeps the rendered frame near true `15 cm` width on both `dock-worker` (`1.06×`) and `crane-operator` (`0.99×`) because `spot('eyes').width` spans ear-to-ear.
- **Next step (Job 419):** Extract reusable parametric primitives from `things.py` into `scripts/lathe/parts.py` driven by `prop.json`, add optional second `alphaMode: BLEND` glass material, and prove it with a green glass bottle.
