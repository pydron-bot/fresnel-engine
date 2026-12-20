# Curbside base color maps

Antigravity generated these six original tiles for Fresnel using Nano Banana. No external stock imagery or third-party textures were used. It prepared the first four sRGB PNG masters in Blender 5.2.3 LTS with NumPy 2.3.4, and checked repetition in 2 × 2 tile previews.

| Master | Subject | Seam treatment during source preparation |
| --- | --- | --- |
| asphalt.png | Cool charcoal pavement with crushed stone aggregate | 128 px half-offset cosine blend on both axes |
| concrete.png | Warm poured concrete with air pores | 160 px variance-preserving half-offset cosine blend |
| brick.png | 12 courses of terracotta running bond and lime mortar | 3 px cosine edge blend to retain mortar alignment |
| metal.png | Horizontal grain on brushed aluminum | Variance-preserving cosine blend over 256 px horizontally and 64 px vertically |

The two park maps were generated on 2026-12-20 and decoded from the original JPEG images into RGB PNGs. The grass represents a 4 m square and the soil represents a 2 m square. Antigravity checked both using a half-tile wrap preview.

The prepared PNG files are the masters for the build. To rebuild both sizes from the repository root with Blender 5, run

```sh
blender --background --factory-startup --threads 2 --python-exit-code 1 --python scripts/blender/curbside_materials.py
```

The cooker writes opaque sRGB WebP maps and `manifest.json` to `examples/public/assets/curbside/materials/`. Each source must be a 1024 × 1024 RGB PNG. Blender scales the phone set to 512 × 512 and encodes streets at quality 82 and parks at 72. The four street tiles stay under 300 KiB for phones and 1 MiB for desktop. The park pair has separate limits of 150 KiB and 640 KiB. These budgets measure transfer sizes. Six RGBA8 textures with mipmaps occupy about 8 MiB and 32 MiB respectively on the GPU.

Use sRGB decoding and repeating UVs for the base color. The manifest reports byte counts and average color of the decoded WebP files, with each channel in [0, 1]. `meanSrgb` averages encoded channel values. `meanLinear` averages each channel after per-pixel linearization. `luminance` weights the latter by 0.2126, 0.7152 and 0.0722 for red, green and blue. Recheck these values and the in-game material multipliers after replacing a master. Different Blender or codec versions can change output bytes slightly.
