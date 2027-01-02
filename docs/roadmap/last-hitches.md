# The last stops in Curbside (Job 450)

What stood still in the reports from an iPhone and a desktop with an RTX 5070, what ran at that moment, and what it takes now. Measured on a Linux desktop with a Quadro P1000 in Chromium, on real graphics hardware, on a machine other work ran on at the same time. Before → after, three runs each, in ms. Neither the iPhone nor the RTX 5070 was there to try.

| Report | What ran | What changed | Before → after |
|---|---|---|---|
| iPhone, the first touch, 130 to 147 | The audio context, the wind's noise, the mixer, the cars' noise, all in the touch | Made behind the title (`soundAhead`). The touch resumes the context | The touch, processor slowed 4 times: 77, 87, 100 → 2, 5, 2. The longest task after it: 228, 227, 194 → 183, 183, 175 |
| iPhone, entering Palmera and Low Key | Getting the next town ready, and the hand-over | Below | Hand-over, phone tier: Sterling to Palmera 41, 46, 49 → 31, 36, 37; City to Low Key 40, 42, 54 → 29, 29, 30 |
| RTX 5070, Sterling to Palmera, 389 in "palmera: signs" | Every sign painted in one step on canvases the browser keeps on the GPU, whose process was busy compiling | Four names a step; canvases that become textures stay in the page's memory (`core/paper.ts`); pictures unpacked beside the page (`pictureLoader`: one of 2048, 113 to 137 → 3) | Longest step, Ultra: 64, 53, 59 → 43, 53, 46. Hand-over: 37, 38, 41 → 27, 24, 24 |
| RTX 5070, Low Key, 148, a pipeline made in play | One of two: the next town's sky for the reflections, or the first spike strip | `EnvironmentBake.ahead`; one set of materials for all strips | Pipelines made at once in play: 1 → 0 |
| RTX 5070, Palmera, up to 63 of script | A fanfare's drums and chords (17), two cells of ground cover (12), a car put down again | Drums made behind the title, one full cell a frame, a shorter search for a place | Not shown to be gone: worst frame 43, 49, 51 → 41, 44, 61 |
| Found on the way | The player's animations in one piece of 60 whenever a town was got ready | A clip at a time | |

## Memory

An unpacked picture takes 4 bytes a pixel until it is closed. On High, City to Port Sterling and back: 122, 247, 369 MB held at the end of each leg when nothing closed them, 25, 17, 25 MB now. A picture is closed with its texture, and with `once` as soon as it is on the GPU. The street's tiles are sent again when the picture quality changes, and keep theirs.

## Still long

- After the first touch, 175 to 183 at 4 times slowed down; ordinary frames there take 75 to 110. The largest piece is the echo of the first music's hall, 96 in one call to the browser.
- The longest steps on the road are single shaders, which can't be made in parts.
- City to Low Key on the phone tier is no better on the way: longest step 23, 26, 31 → 31, 31, 47.
