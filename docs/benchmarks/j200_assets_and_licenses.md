# Job 200 — Open-License Artist Hair & Clothes Search and Per-File License Audit

Target: **Studio agent's woman** (`origin/feat/studio-person`, `e6243b0d`) — **face, mesh, and animation left untouched**.
Rules applied: `CC0`, `CC-BY` / `CC BY 4.0`, `Apache-2.0`, or `MIT` only. No non-commercial (`NC`), no paid packs, no scans of named people, no `AGPL3`, and **every shipped asset's license verified inside its own `.mhclo` / repository license file** (pack-level website labels proved inaccurate on 8 files below).

## Sources Evaluated

| Source | Contents | License | Decision |
| --- | --- | --- | --- |
| **MakeHuman / MPFB2 `hair02_ccby.zip`** (`files2.makehumancommunity.org`) | Layered alpha hair cards with diffuse + tangent-space normal maps (mostly Elvaerwyn) | Per-file: 20 `CC-BY`, **1 `AGPL3` excluded** | **Selected** (`elvs_hazel_hair`, `elvs_ashley_may_hair` / `elvs_short_daisy_hair`) |
| **MakeHuman / MPFB2 `hair03_ccby.zip`** | Misc / alpha-7 hair adaptations | Per-file: 8 `CC-BY`/`CC BY 4.0`, **6 `AGPL3` excluded** | Audited; kept as catalog options (`o4saken_chinesebob01`) |
| **MakeHuman / MPFB2 `shirts01_cc0.zip`** | Crew T-shirts, open-collar polo, knit sweater | Per-file: 9 `CC0`, **1 `AGPL3` excluded** | Audited; top clothing candidates (`toigo_basic_tucked_t-shirt`, `namuhekam_male_polo_shirt`) |
| **MakeHuman / MPFB2 `hm08` base mesh** (`makehumancommunity/mpfb2`) | Reference skull landmarks for fitting `.mhclo` assets to Studio's head | `CC0 1.0 Universal` (`LICENSE.ASSETS.md`) | Used offline only for landmark alignment (not shipped) |
| **MakeHuman / MPFB2 `eyebrows01_cc0.zip`, `eyelashes01_cc0.zip`** | High-poly brow/lash card packs (14k–42k tris) | `CC0` | Too heavy for Phone budget; Studio woman already has her own face brows/lashes |
| **MakeHuman `skins01` / `skins02`** | Community skin textures | Mixed | **Skipped** (contains explicit adult textures; we use Studio's own face atlas + procedural micro-detail/SSS) |
| **MakeHuman `hair01`** | Legacy low-poly stylized hair (docs list CC0; direct mirror returned 404 HTML at check time) | `CC0` (per docs; not downloadable from `files1` during audit) | Not used |
| **Quaternius Universal Base Characters** | Stylized low-poly base characters & hair | `CC0` | **Skipped** (stylized silhouette, not photoreal portrait hair cards) |
| **Blender Studio open-project characters** | Film strand/particle grooms (`.blend` curves, not game cards; `download.blender.org/blender/demo/asset-bundles/` returned HTTP 404) | `CC-BY` | Requires local Blender curve-to-card baking (no Blender binary in environment); noted for future offline authoring |
| **Adobe Mixamo** | Rigged characters & animations | Proprietary royalty-free | **Excluded** (forbids redistributing raw assets in public repositories) |
| **HairDeck (`hyz317/hairdeck`)** | Image-to-hair-card ML generator | `Apache-2.0` (code) | Noted as future pipeline option; not needed when clean artist-made cards are ready |

## Verified Clean Assets (Header Matches Pack)

### Hair Cards (`hair02_ccby.zip` & `hair03_ccby.zip`)

| File (`.mhclo`) | Author (in header) | License (in header) | Tris | Textures | Notes |
| --- | --- | --- | ---: | --- | --- |
| **`elvs_hazel_hair.mhclo`** | `Elvaerwyn` | **`CC-BY`** | **4,181** | diffuse + normal (`1024×1024` RGBA, clean CRCs) | **Shipped (Cut 1: Long loose waves)** — middle part, framing shoulders, tapered alpha tips; re-tinted cleanly in shader/preprocess to warm chestnut matching Studio's reference. |
| **`elvs_ashley_may_hair.mhclo`** | `Elvaerwyn` | **`CC-BY`** | **8,467** | diffuse + normal (`1024×1024` RGBA; normal had bad `iCCP` CRC only — stripped losslessly) | **Shipped (Cut 2: Low messy bun / updo)** — swept-back nape bun with soft wispy face-framing tendrils; Phone LOD trims inner hidden cards or uses compact decimated subset to stay `<= 25,000` total tris. |
| `elvs_short_daisy_hair.mhclo` | `Elvaerwyn` | `CC-BY` | 3,571 | diffuse + normal (`iCCP` bad CRC) | Backup chin-length layered wavy bob; ultra-light for Phone. |
| `elvs_daisy_hair.mhclo` | `Elvaerwyn` | `CC-BY` | 6,639 | diffuse + normal | Shoulder-length layered waves. |
| `elvs_adrienne_hair.mhclo` | `Elvaerwyn` | `CC-BY` | 9,381 | diffuse + normal | Swept back behind ears. |
| `elvs_lady_hippy_hair.mhclo` | `Elvaerwyn` | `CC-BY` | 5,020 | diffuse + normal | Long straight/wavy, middle part. |
| `elvs_50s_updo.mhclo` | `Elvaerwyn` | `CC-BY` | 2,677 | diffuse + normal | Retro bouffant updo. |
| `elvs_braid_bun.mhclo` | `Elvaerwyn` | `CC-BY` | 21,016 | diffuse + normal + spec | Braided bun; texture reads knitted up close and tri count is near Phone cap. |
| `elvs_katherine_hair.mhclo` | `Elvaerwyn` | `CC-BY` | 5,041 | diffuse + normal | Straight with blunt bangs. |
| `elvs_keylth_hair.mhclo` | `Elvaerwyn` | `CC-BY` | 4,334 | diffuse + normal | Male medium hair. |
| `elvs_maxwell_hair.mhclo` | `Elvaerwyn` | `CC-BY` | 1,468 | diffuse | Male short hair. |
| `elvs_grump_hair.mhclo` | `Elvaerwyn` | `CC-BY` | 12,332 | diffuse | Male messy hair. |
| `o4saken_chinesebob01.mhclo` | `O4saken` | `CC BY 4.0` | 10,108 | diffuse + normal | Straight layered bob. |
| `o4saken_curly01.mhclo` | `04saken` | `CC BY 4.0` | 120,022 | diffuse + normal | Heavy curly cards (exceeds Phone budget). |
| `culturalibre_hair_11..14, 17, 18` | `culturalibre` | `CC-BY` | 7,992–45,584 | diffuse only | Stylized sculpted strands. |

### Clothes (`shirts01_cc0.zip`) — Audited for Follow-On Wardrobe

| File (`.mhclo`) | Author (in header) | License (in header) | Tris | Textures | Notes |
| --- | --- | --- | ---: | --- | --- |
| `toigo_basic_tucked_t-shirt.mhclo` | `MRT` (`MargaretToigo`) | `CC0` | 2,700 | diffuse + bump | Best natural-shoulder crew T-shirt with ribbed collar. |
| `namuhekam_male_polo_shirt.mhclo` | `Namuhekam` | `CC0` | 4,106 | baseColor + normal + roughness + height | Best open-collar shirt with buttons and natural shoulder slope. |
| `toigo_fisherman_sweater.mhclo` | `MRT` | `CC0` | 4,164 | diffuse + normal | Knit sweater. |
| `elvs_crude_t-shirt_male.mhclo` | `Makehuman edited by Elvaerwyn` | `CC0` | 2,068 | diffuse | Simple male T-shirt. |
| `joepal_crude_t-shirt_female.mhclo` | `Joel Palmius` | `CC0` | 2,068 | diffuse | Simple female T-shirt. |
| `toigo_bodice-style_top.mhclo`, `camisole`, `keyhole_tank`, `turtleneck_halter` | `MRT` | `CC0` | 1,352–8,232 | diffuse (± normal/spec) | Additional CC0 wardrobe options. |

## Excluded Files (Pack Label Disagreed With `.mhclo` Header — Do Not Ship)

Eight files inside packs labelled `CC-BY` or `CC0` declared **`AGPL3`** (and several declared `author Unknown`) inside their own `.mhclo` headers. All eight are excluded:

1. `hair02_ccby.zip` — `elvs_witchy_lil_bob.mhclo` (`author Unknown`, `license AGPL3`)
2. `hair03_ccby.zip` — `grinsegold_wig_bow_tie.mhclo` (`author grinsegold`, `license AGPL3`)
3. `hair03_ccby.zip` — `grinsegold_wig_bun_blonde_braids.mhclo` (`author grinsegold`, `license AGPL3`)
4. `hair03_ccby.zip` — `punkduck_alpha7_curly.mhclo` (`author Unknown, adaptation by punkduck`, `license AGPL3`)
5. `hair03_ccby.zip` — `punkduck_alpha7_curly2.mhclo` (`author Unknown, adaptation to MH1.1 by punkduck`, `license AGPL3`)
6. `hair03_ccby.zip` — `punkduck_alpha7_long.mhclo` (`author Unknown, adaptation by punkduck`, `license AGPL3`)
7. `hair03_ccby.zip` — `punkduck_alpha7_long2.mhclo` (`author Unknown, adaptation by punkduck`, `license AGPL3`)
8. `shirts01_cc0.zip` — `skalldyrssuppe_tube_top_funky_colors.mhclo` (`author OddoJ`, `license AGPL3`)

## Attribution Requirement

The two shipped hair assets (`elvs_hazel_hair`, `elvs_ashley_may_hair`) are redistributed under **CC-BY** (`Elvaerwyn`, via MakeHuman Community `hair02_ccby.zip`) with resized/re-encoded textures and coordinate conversion to Studio's head space, credited in `ASSETS_CREDITS.md`.
