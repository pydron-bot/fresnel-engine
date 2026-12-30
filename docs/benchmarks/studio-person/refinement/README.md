# Refining the portrait

Same lens, distance and poses as the [original comparison](../README.md). The light now acts on a diffuse texture with a local illumination estimate removed in linear light. Run `node scripts/studio-skin.mjs` to bake it from the small study kept in the docs. Some residual light remains in fine features. The shader adds normal and roughness detail and a thin warm scattering term. The bust keeps the earlier face shape and expression controls.

I compared two further hair passes. The first left a flat spot at the part and thin specks at the ends. I raised the crossing lock, moved samples to the front curves and grouped the cuts along the strands. Hair is still a replaceable mesh. The jersey now opens at the armholes with the same edge positions on the sleeve caps. The neck narrows below the jaw. Brow and lash strands follow the eyelid and brow.

| View | Earlier | Revised |
| --- | --- | --- |
| high front | ![Before](../gpu-high-front.png) | ![After](gpu-high-front.jpg) |
| high three | ![Before](../gpu-high-three.png) | ![After](gpu-high-three.jpg) |
| high profile | ![Before](../gpu-high-profile.png) | ![After](gpu-high-profile.jpg) |
| high front smile | ![Before](../gpu-high-front-smile.png) | ![After](gpu-high-front-smile.jpg) |
| high three smile | ![Before](../gpu-high-three-smile.png) | ![After](gpu-high-three-smile.jpg) |
| high profile smile | ![Before](../gpu-high-profile-smile.png) | ![After](gpu-high-profile-smile.jpg) |
| phone front | ![Before](../gpu-phone-front.png) | ![After](gpu-phone-front.jpg) |
| phone three | ![Before](../gpu-phone-three.png) | ![After](gpu-phone-three.jpg) |
| phone profile | ![Before](../gpu-phone-profile.png) | ![After](gpu-phone-profile.jpg) |
| phone front smile | ![Before](../gpu-phone-front-smile.png) | ![After](gpu-phone-front-smile.jpg) |
| phone three smile | ![Before](../gpu-phone-three-smile.png) | ![After](gpu-phone-three-smile.jpg) |
| phone profile smile | ![Before](../gpu-phone-profile-smile.png) | ![After](gpu-phone-profile-smile.jpg) |
| Waist | ![Before](../gpu-phone-waist.png) | ![After](gpu-phone-waist.jpg) |

## Lighting

| Side sun | Overhead lamp |
| --- | --- |
| ![Sun](gpu-high-sun.jpg) | ![Lamp](gpu-high-street-lamp.jpg) |
| Blue evening | Low headlights |
| ![Evening](gpu-high-evening.jpg) | ![Headlights](gpu-high-headlights.jpg) |

At 50 cm, the eyes use a curved patch. You can still see the limits in profile. Fine hairs can shimmer as they cross a pixel.

![Eyes at 50 cm](gpu-high-close.jpg)
