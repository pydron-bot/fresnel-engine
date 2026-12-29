# Job 205 b Proof — Lacquer Pond vs `stage-a.jpg` + Studio Girl (`examples/mo-person/`)

Branch: `feat/mo` (matches `docs/roadmap/mo/stage-a.jpg` and imports `examples/mo-person/` unchanged from `feat/mo-art` @ `ca3958ee`).

## Hardware Measurements (NVIDIA Quadro P1000, Vulkan WebGPU + WebGL 2)

| Scenario | Backend | Draws | Triangles | Materials | Compiled During Play | Frame Time | Errors / Warnings |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Desktop `1280×720` pond (`water_puppet_stage`) | WebGPU | **55** | 7,049 | **37** | **0** | 16.91 ms | 0 / 0 |
| Desktop `1280×720` non-pond (`classroom`) | WebGPU | **13** | 5,793 | **37** | **0** | 16.68 ms | 0 / 0 |
| Desktop `1280×720` (10-enemy max swarm, `mirror_stage`) | WebGPU | **86** | **9,157** | **37** | **0** | **16.66 ms** | 0 / 0 |
| Sideways phone `844×390` (`?touch=1`) | WebGPU | **55** | 7,049 | **37** | **0** | 17.86 ms | 0 / 0 |
| Sideways phone `844×390` (`?webgl&touch=1`) | WebGL 2 | **55** | 7,049 | **37** | **0** | **16.90 ms** | 0 / 0 |

**Budgets:** ≤ 40 materials (`37`), ≤ 120 draws (`13–86`), ≤ 180,000 tris (`5,793–9,157`), `0` pipelines compiled during play.

## All 8 Sheet-Parity Items + Studio Girl Integration

1. **Ground:** smooth obsidian-black lacquer sky with a breath of warm brown (`#070403`–`#120906`) — zero planks, zero rows of dots.
2. **Trees:** branching dark trunks (`InstancedMesh`) + flat foliage cards painted with 240 muted silver, pale sage, olive, and umber leaves outlined in dark ink over dark interior silhouettes, overhanging the pond corners, plus broad banana fronds flanking the pavilion.
3. **Moon path:** 1,150 thin, short, broken silver-white horizontal strokes — dense & bright tightly at the far shore beneath the moon, scattering delicately toward the camera, drifting slowly across two layers with camera parallax (`uCamX`), never forming a zebra pattern.
4. **Pond edge:** slim dark charcoal stone curb inlaid with crushed eggshell (*cẩn trứng*) craquelure and subtle dust — no orange picture frame.
5. **Fires:** 4 calm ambient shore fires (small flame + delicate pinpoint amber reflection, **zero ring**) vs 2 combat hazard fires (larger flame + crisp concentric gold danger rings marking exact collision radius).
6. **Church (*Phát Diệm*-inspired):** strictly upright, pale weathered eggshell limestone, set further back on a dark islet bank behind the continuous shore hedge, reflecting onto the pond through broken horizontal shimmer scanlines. Quiet scenery only.
7. **Pavilion (*thủy đình*):** built from `stage-a.jpg` — straight pitched terracotta tiled roof, 4 vermilion pillars, 3 olive split-bamboo screens, flanked by banana fronds, reflected on the pond through broken horizontal shimmer scanlines. Front stage dock box lowered (`0.34 m`) so all three bays remain visible (combat hitbox unchanged).
8. **Other rooms:** `classroom`, `giant_kitchen`, `lantern_street`, `motorbike_river`, `morning_market`, `chapel`, and `laughing_pavilion` render a clean plain black lacquer floor with thin inlaid gold lines — **no pond, no church, no pavilion, no moon, no trees** (`13` draws, `compiledAfterStart: 0`).
9. **Heroine (`examples/mo-person/model.ts`):** `createMoGirl(false)` in her dream tunic holding bamboo staff (*tre*) and leaf hat (*nón lá*) replaces the red capsule in lacquer mode (`?look=gray` retains pure gray-box capsule).
10. **Arrival:** exact gold-first noise-warped rubbed-in reveal preserved unchanged.

## Vietnamese Motifs & Sources

| Motif | Source |
| --- | --- |
| *Sơn mài*, *cẩn trứng*, *dát vàng*, *son* | [Vietnam News — Vietnamese lacquer art takes on the world](https://vietnamnews.vn/sunday/295266/vietnamese-lacquer-art-takes-on-the-world.html) |
| *Thủy đình* pavilion, split-bamboo screens, pond & floating fires (Đào Thục) | [Vietnam Pictorial — Đào Thục water puppetry](https://vietnam.vnanet.vn/english/english/english/tin-tuc/dao-thuc-water-puppetry-74527.html) |
| Small stone church & bell tower (*Phát Diệm*, visual comparison only) | [Wikipedia — Phát Diệm Cathedral](https://en.wikipedia.org/wiki/Ph%C3%A1t_Di%E1%BB%87m_Cathedral) |
| *Nón lá* (leaf hat) & *tre* (bamboo staff, *Thánh Gióng*) | [Vietnam Tourism](https://vietnam.travel/things-to-do/12-traditional-vietnamese-souvenirs/) · [Vietnam News Agency](https://en.vietnamplus.vn/worshipping-the-four-immortals-vietnams-unique-belief-post39927.vnp) |

**Faith check:** zero Buddhist motifs (no Buddha, pagoda, upturned temple eaves, monk, lotus throne, or prayer beads).

## Proof Media

- `j205b-side-by-side.png` — top: `stage-a.jpg` (`feat/mo-art`); bottom: live WebGPU render with Studio girl B.
- `j205b-reveal.png` — gold-first rubbed-in room arrival preserved unchanged.
- `j205b-pond.png` / `j205b-parallax.png` — active fight & camera parallax moon-path drift.
- `j205b-boss.png` — Mirror Girl (*Con Nhà Người Ta*) on the moonlit pond.
- `j205b-classroom.png` — non-pond room on plain black lacquer floor with thin gold lines.
- `j205b-phone-webgpu.png` / `j205b-phone-webgl.png` — sideways phone (`844×390`) WebGPU & WebGL 2 parity.
- `j205b-gameplay.webm` — short P1000 WebGPU gameplay clip.
