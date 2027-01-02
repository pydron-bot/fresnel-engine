# Job 440 — Birds, Drawings Only (`feat/lathe-birds-drawings`)

Eight reference sheets staged for owner review **before any carving** (branched off `origin/feat/train-129-mends` @ `c75bb736c`). No `.glb` built and no game assets touched.

Overview sheet: [birds_drawings_sheet.jpg](../proof/j440/birds_drawings_sheet.jpg)

## Delivered Sheets (All Exact `2048×1024`, `2:1`, Solid `#0000e6` `[0, 0, 230]`)

`generate_image` caps at `16:9` (no native `2:1` option). Rather than letterboxing or stretching, each individual bird (`4×2` cells) and each open-wing view (`2×1` halves) was segmented from the raw `1344×756` output and re-packed at uniform scale with zero aspect distortion into exact `512×512` (body) or `1024×1024` (wing) square cells on pure `#0000e6` (`RGB 0, 0, 230`, max channel `230 < 242`).

| Bird | Body Sheet (`4×2`, folded wings) | Open Wing Sheet (`2×1`, left dorsal / right ventral, leading edge up) | `drawings.py` (`mind` / `bad`) | Honest Notes Before Carving |
|---|---|---|---|---|
| **Brown pelican** | `docs/lathe/brown-pelican/source/body.png` (`2048×1024`) | `docs/lathe/brown-pelican/source/wing.png` (`2048×1024`) | `mind: []`, front/back `13%` (beak vs tail) | Slight natural neck curve at base; folded wings flush; wing sheet shows crisp slotted primary tips. |
| **Herring gull** | `docs/lathe/herring-gull/source/body.png` (`2048×1024`) | `docs/lathe/herring-gull/source/wing.png` (`2048×1024`) | `mind: []`, front/back `14%` (beak vs tail) | Rear-3/4 views (`4`, `6`) sit closer to `~115°/245°` than strict `135°/225°`; folded wingtips extend slightly past tail; wing sheet is very clean with matching white mirrors. |
| **Rock pigeon** | `docs/lathe/rock-pigeon/source/body.png` (`2048×1024`) | `docs/lathe/rock-pigeon/source/wing.png` (`2048×1024`) | `mind: []`, back lower-centre note (tail vs breast) | Rear-3/4 views (`4`, `6`) turn slightly too close to profile; neutral slate-gray plumage avoids `#0000e6` bleed; wing bars are crisp on dorsal and clean off-white ventral. |
| **Great blue heron** | `docs/lathe/great-blue-heron/source/body.png` (`2048×1024`) | `docs/lathe/great-blue-heron/source/wing.png` (`2048×1024`) | `mind: []`, front/back `16%` (beak vs back) | Retains a mild natural S-curve neck in profile/3/4 views and thin occipital plumes (may thin/shred if carved directly); neutral slate-gray avoids `#0000e6` bleed; wing sheet shows clean chestnut shoulder patch and separated primary tips. |

- All 8 PNG files verified at exact `2048×1024`, uniform corner RGB `[0, 0, 230]`, zero grid lines, zero text, zero ground shadows, and flat diffuse lighting.
- Minor generative contour variations remain between dorsal/ventral wing silhouettes on `brown-pelican` and `great-blue-heron` (leading-edge dip / feather spacing).
- Wait for owner approval before carving any bird.
