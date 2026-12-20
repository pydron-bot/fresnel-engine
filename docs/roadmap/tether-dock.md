# Nightfall dry dock

[Deploy at Nightfall](https://deeek.org/fresnel-engine/tethered/index.html?map=nightfall) · [Watch the yard](https://deeek.org/fresnel-engine/tethered/index.html?map=nightfall&autoplay&seed=71)

Use Support with the Duplex Carbine. From the starting deck look along the yellow service lanes. Stencils identify nearby relay sectors. Look up to see the freighter pass the yard. Compare the moving sights while aiming with hip fire. The open sight is a physical model. Use the centre reticle for shot placement.

The dock uses three meshes for metalwork, sector signage and the ship. The metalwork uses directional vertex colours and HDR lights. The deck receives static contact shading sampled at one-metre intervals from the collision boxes when dressing the map. This keeps the phone path free of dynamic shadow maps. Detailed mode adds crane bracing. The ship follows a cosmetic 65-second orbit outside the combat space. The arena, cover dimensions and hitscan paths are unchanged.

The Pulse and Flechette families each add a single merged rail in first person. The renderer releases the rail with its viewmodel and keeps the shared GLB resources for later matches. The procedural stand-ins are still available with `?art=box`.

Run `npm test -- tests/tethered/dock.test.ts`, then `npm run build:tether` and `npm run test:tether:ui`. Set `TETHER_GPU=1` on a desktop with Vulkan. Set `TETHER_SHOTS` to an existing directory for screenshots.
