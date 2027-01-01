# Softer brows and temple hair

Left is the previous fitting at 4383feac. Right is 16c2e767. The bare profile uses shared vertices across the join. Its slope now approaches a rounded edge. Both versions use the same diffuse portrait.

![Brow](brows.png)
![Center part](part.png)
![Temple](temple.png)
![Bare profile](seam.png)

A soft wash supports warm, tapered brow hairs. Both wash and hairs come off with the hairstyle. At the temple, fine hairs follow the curve of the skin ahead of the ear. A few fibres cross the part. The locks still show some sharp edges when the camera gets close.

In the WebGL 2 side view at 50 cm, I averaged the green channel down rows 77–236 for each column from 346 to 366. On high detail the previous 119.4–129.3 spread went to 119.5–120.4. Phone went from 119.3–127.5 to 119.4–120.2. This measures that line under the studio light only.

Run `ROADMAP_SHOTS=$(mktemp -d) node scripts/studio-hairline.mjs --lighting`. Each run checks 64 standard views and 48 under sun or evening light. The high portrait uses 110,829 triangles and the phone portrait 24,825. Both take eight draws in software Chromium. The root and brow mask is one 1536 × 512 generated texture, 3 MiB at RGBA8 before mipmaps.

## High · WebGPU

| Angle | Sun | Evening |
| --- | --- | --- |
| Front · 130 cm | ![Sun](gpu-high-front-130-sun.jpg) | ![Evening](gpu-high-front-130-evening.jpg) |
| Front · 50 cm | ![Sun](gpu-high-front-50-sun.jpg) | ![Evening](gpu-high-front-50-evening.jpg) |
| Three quarter · 130 cm | ![Sun](gpu-high-three-130-sun.jpg) | ![Evening](gpu-high-three-130-evening.jpg) |
| Three quarter · 50 cm | ![Sun](gpu-high-three-50-sun.jpg) | ![Evening](gpu-high-three-50-evening.jpg) |
| Profile · 130 cm | ![Sun](gpu-high-side-130-sun.jpg) | ![Evening](gpu-high-side-130-evening.jpg) |
| Profile · 50 cm | ![Sun](gpu-high-side-50-sun.jpg) | ![Evening](gpu-high-side-50-evening.jpg) |

## Phone · WebGL 2

| Angle | Sun | Evening |
| --- | --- | --- |
| Front · 130 cm | ![Sun](gl-phone-front-130-sun.jpg) | ![Evening](gl-phone-front-130-evening.jpg) |
| Front · 50 cm | ![Sun](gl-phone-front-50-sun.jpg) | ![Evening](gl-phone-front-50-evening.jpg) |
| Three quarter · 130 cm | ![Sun](gl-phone-three-130-sun.jpg) | ![Evening](gl-phone-three-130-evening.jpg) |
| Three quarter · 50 cm | ![Sun](gl-phone-three-50-sun.jpg) | ![Evening](gl-phone-three-50-evening.jpg) |
| Profile · 130 cm | ![Sun](gl-phone-side-130-sun.jpg) | ![Evening](gl-phone-side-130-evening.jpg) |
| Profile · 50 cm | ![Sun](gl-phone-side-50-sun.jpg) | ![Evening](gl-phone-side-50-evening.jpg) |
