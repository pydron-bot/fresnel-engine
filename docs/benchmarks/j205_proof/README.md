# Job 205 Proof — Vietnamese Lacquer (*sơn mài*) Water Puppet Pond (Study A)

Branch: `feat/mo` (`examples/mo/lacquer.ts`, wired into `examples/mo/render.ts`, `main.ts`, `index.html`). Default `?look=lacquer` (`?look=gray` preserves pure gray-box toggle).

## Hardware Measurements (NVIDIA Quadro P1000, Vulkan WebGPU + WebGL 2)

| Scenario | Backend | Draws | Triangles | Materials | Compiled During Play | Frame Time | Console Errors / Warnings |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Desktop `1280×720` (Room 1 fight) | WebGPU | 53 | 5,883 | 28 | 0 | 18.08 ms (initial settle) | 0 / 0 |
| Desktop `1280×720` (10-enemy max swarm) | WebGPU | **84** | **7,987** | **28** | **0** | 16.92 ms | 0 / 0 |
| Sideways phone `844×390` (`?touch=1`) | WebGPU | **49** | **5,619** | **28** | **0** | **16.66 ms** | 0 / 0 |
| Sideways phone `844×390` (`?webgl&touch=1`) | WebGL 2 | **53** | **5,883** | **28** | **0** | **16.92 ms** | 0 / 0 |

**Budget limits:** ≤ 40 materials (`28`), ≤ 120 draws (`49–84` incl. 10-enemy swarm via `InstancedMesh` curbs, trees, canopies, lily pads, side windows, floating fires), ≤ 180,000 triangles (`5,619–7,987`), `0` pipelines compiled during play.

## What Was Built

- **Procedural *sơn mài* surface craft (`examples/mo/lacquer.ts`):** zero external assets; procedural `CanvasTexture` warm-umber rubbed sky with fine gold dust (*nhũ vàng*), crushed eggshell craquelure (*cẩn trứng*), organic mottled beaten gold leaf (*dát vàng*), tapered eggshell cloud ribbons, and clay roof tiles.
- **Glossy olive-jade lacquer pond:** broken horizontal gold-leaf moon path catching light with camera parallax (`uCamX`), subtle rippled reflections of the pavilion block and far-shore church/bell tower, and a noise-warped rubbed-in arrival front (`uReveal`: **gold leaf emerges first, jade-olive pond follows**).
- **Floating water fires:** 4 calm decorative shore fires with flickering amber-gold flames and pulsing concentric gold water ripples (`InstancedMesh`), plus flickering gold-rimmed hazard fire rigs replacing flat squares in combat (`render.ts`). Danger uses gold edge only — never vermilion.
- **Playable clarity:** Mơ's capsule stays warm vermilion (*son*); enemies stay gray shapes; beaten enemies flake into flat gold-leaf and eggshell chips.
- **Pavilion placeholder:** intentionally a **plain dark lacquer block with NO roof** pending the Studio agent's redrawn pavilion sheet.
- **Far-shore stone church & bell tower:** small, quiet scenery on the far right shore (*Phát Diệm*-inspired gabled limestone nave, terracotta roof tiles, arched doorway/oculus/side windows, square bell tower, bronze bell, simple cross). Never an enemy, weapon, power, price, or joke.
- **Organic dark trees & corner lily pads:** multi-lobe flattened canopies dappled with high-frequency eggshell/gold crackle; plain dark pond leaves clear of combat (no white flowers).

## Vietnamese Motifs & Sources

| Motif | Source |
| --- | --- |
| *Sơn mài* (layered rubbed Vietnamese lacquer art), *cẩn trứng* (crushed eggshell inlay), *dát vàng* (gold leaf), *son* (vermilion lacquer) | [Vietnam News — Vietnamese lacquer art takes on the world](https://vietnamnews.vn/sunday/295266/vietnamese-lacquer-art-takes-on-the-world.html) |
| *Thủy đình* water puppet pond & floating fires (Đào Thục style; pavilion roof intentionally plain block pending redraw) | [Vietnam Pictorial — Đào Thục water puppetry](https://vietnam.vnanet.vn/english/english/english/tin-tuc/dao-thuc-water-puppetry-74527.html) |
| Small stone church & bell tower (*Phát Diệm* inspiration, visual comparison only; quiet scenery) | [Wikipedia — Phát Diệm Cathedral](https://en.wikipedia.org/wiki/Ph%C3%A1t_Di%E1%BB%87m_Cathedral) |
| *Nón lá* (conical palm-leaf hat) | [Vietnam Tourism — 12 traditional Vietnamese souvenirs](https://vietnam.travel/things-to-do/12-traditional-vietnamese-souvenirs/) |
| *Tre* (plain bamboo staff, after *Thánh Gióng*) | [Vietnam News Agency — Worshipping the Four Immortals](https://en.vietnamplus.vn/worshipping-the-four-immortals-vietnams-unique-belief-post39927.vnp) |

**Faith check:** zero Buddhist motifs (no Buddha, pagoda, temple pavilion, monk, lotus throne, or prayer beads).

## Proof Media

- `j205-lacquer-reveal.png` — mid-arrival (`uReveal = 0.45`): gold leaf first, jade-olive pond rubbing in.
- `j205-lacquer-full.png` — Room 1 active fight on desktop WebGPU (`1280×720`).
- `j205-lacquer-parallax.png` — camera shifted left; gold-leaf moon path tracks across the pond.
- `j205-lacquer-boss.png` — Mirror Girl (*Con Nhà Người Ta*) fight on the lacquer pond.
- `j205-lacquer-phone-webgpu.png` — sideways phone (`844×390`, WebGPU, `?touch=1`), mid-kill gold/eggshell flakes.
- `j205-lacquer-phone-webgl.png` — sideways phone (`844×390`, WebGL 2, `?webgl&touch=1`) parity.
- `j205-lacquer-gameplay.webm` — short real-time Playwright gameplay clip on P1000 WebGPU.
