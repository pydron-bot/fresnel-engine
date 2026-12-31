# One place, six hundred years

The engine's demo for strong computers. Chosen by the owner on December 31, 2026: *one place through 600 years, and everything photorealistic.* Its line stands in [the list of everything asked for](requested-features.md).

You stand in a valley beside a river and move a slider from 1500 to 2100. A cottage becomes a village, a mill town, a city, and at last a quiet green future. The river, the hill, one oak and one stone wall stay, so the eye always knows where it is.

## What you see

| Year | The place | What carries the picture |
| --- | --- | --- |
| 1500 | A timber cottage, a ford, cattle, meadow and forest. Morning mist | Grass, trees, animals, thatch, mud, low sun through fog |
| 1700 | A village with a stone bridge and a water mill. Autumn afternoon | Water at the wheel, stone and moss, washing on the line, smoke |
| 1900 | A brick mill town, a railway, soot. Rain, then the big storm at night | Wet cobbles, gas lamps with real shadows, steam, lightning |
| 2000 | A city street over the old ford. Blue hour | Glass, traffic, neon, reflections, people |
| 2100 | Towers given back to trees, clear water. Sunrise | Ivy, solar glass, birds, the old oak, now huge |

**Between the years** nothing cuts or fades: walls rise stone by stone, paint peels, trees grow, the road turns from mud to cobbles to asphalt. A guided film of about three minutes does it by itself. At any moment you take over: walk about, drag the year, turn the hour and the weather, and switch each effect off to see what it adds.

## What photorealistic means here

A still picture beside a photograph of the same kind of place, at the same size, should make a stranger hesitate. That needs more than high settings:

1. **Real surfaces.** Scanned stone, bark, soil, brick and plaster with height, not patterns from formulas. Only sources whose licence allows it (CC0 or our own), listed with the credits. No picture found on the web goes in.
2. **True light.** Sun, sky and lamps in physical units, an exposure like a camera's, light that bounces, and shadows in every corner. Rays for reflections and contact, if the ray tracing trial says yes.
3. **Real density.** Stones, twigs, leaves and tiles as geometry. Today a house has at most 15,000 triangles, which is right for a phone and far too little here. The very dense scenery makes this possible, so it has to work first.
4. **Nothing clean, nothing twice.** Bent edges, dirt where water runs, worn steps, no two windows alike.
5. **A lens.** Focus, a little grain, soft highlights, motion as a film camera draws it. Never so much that it hides a weak picture.
6. **Life.** Wind in everything, insects in the sun, animals, and people who have something to do.

**The hardest part is people.** A face that fills the picture will be recognised as drawn, also in much larger engines. So people are seen from three meters and farther, always busy, and nobody looks into the camera. They come closer only when the new people have shown they can bear it.

## What stands in the way

- Buildings of different ages exist (`feat/building-ages`), but as stylised houses. They give the rules and the layout; surfaces and detail have to be made new.
- It needs r188, HDR, very dense scenery, the new people, layered materials and the ray tracing trial. All are on the list and come first.
- Five ages are five places. Only two may be in memory at a time: the one you see and the one you are moving toward.

## Measure

- 60 frames a second on an RTX 5070 Laptop GPU (8 GB), WebGPU, 1440p, drawn smaller and scaled up where it can't be seen. A picture mode without that limit for stills.
- Less than 6 GB of graphics memory. Everything is compiled behind the title; no frame over 50 ms in the film.
- First download below 250 MB, the later ages while you watch.
- Phones and weak computers get a recording, and a smaller version for those who want to try.
- The agent's P1000 checks that it is correct. The speed is judged on the owner's laptop.

## Steps

1. **Study sheet.** The five ages drawn from the same spot, so the owner can judge place, mood and what stays the same. Drawings only, before any code.
2. **One corner, one still.** Ten square meters of 1500: the cottage's door, wall, wet path, grass, the oak behind. Beside a photograph. **If this corner isn't convincing, we stop and find out why**, before building a valley.
3. **1500 whole**, by day and in mist, at 60 frames a second.
4. **The change** from 1500 to 1700, the riskiest part of the technique.
5. **1900 with the storm, then 2000, then 2100.** One release each, so there is something new to see each time.
6. **The film, sound and music.** No voices.

After each step the owner sees pictures and decides.
