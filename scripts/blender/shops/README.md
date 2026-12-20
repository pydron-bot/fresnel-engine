# Curbside shop windows

Antigravity generated four original storefront interiors for Fresnel with Nano Banana on 2026-12-20. It saved the native 1024 × 1024 JPEGs as RGB PNGs without cropping or resizing. No third-party imagery or stock assets were used. The panels depict interiors with baked lighting. The game supplies glass and reflections.

From the repository root, rebuild both atlases using Blender 5.2.3 LTS.

```sh
blender --background --factory-startup --threads 2 --python-exit-code 1 --python scripts/blender/curbside_shops.py
```

The cooker writes opaque sRGB WebP files at quality 82 under `examples/public/assets/curbside/materials/`. The filename gives the side of one panel. The 1024 × 1024 phone atlas `shops-512.webp` must fit under 200 KiB. The 2048 × 2048 desktop atlas `shops-1024.webp` must fit under 600 KiB. The cooker verifies all decoded panels against their inputs.

| Panel index | Lower-left UV with Three.js flipY enabled | Source |
| --- | --- | --- |
| 0 | (0, 0) | cafe.png |
| 1 | (0.5, 0) | florist.png |
| 2 | (0, 0.5) | records.png |
| 3 | (0.5, 0.5) | workshop.png |

Each panel spans 0.5 in both UV axes. Inset the local UVs before scaling and adding the panel origin to limit texture filtering across the edges.
