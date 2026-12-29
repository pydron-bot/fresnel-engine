# Teal sedan · second fitting

The original [design sheet](../study.jpg) sets the length, stance and color. The study now has dark leather, smoked windows and a chrome bead over rubber on each door. The wheel centers moved inboard by 25 mm. The painted arches leave 30 mm above the tyres. The front bumper returns to the liners. Two projectors sit behind each lens with a separate running light and a metallic lower lip.

| First pass | Second pass | Current car |
| --- | --- | --- |
| ![First](../gpu-three.jpg) | ![Second](gpu-three.jpg) | ![Current car](gpu-current.jpg) |
| ![First front](../gl-front.jpg) | ![Second front](gl-front.jpg) | ![Rear](gpu-back.jpg) |
| ![First phone](../gl-phone.jpg) | ![Second phone](gl-phone.jpg) | ![Doors](gpu-action.jpg) |

In the gallery, choose **Sedan** and turn on **Doors**. Each pane, seal and handle follows its own hinge. The gallery and Night Drive each supply an environment map. Clearcoat and glass reflect the supplied map, so a particular passing car or sign will not appear in the paint.

| Near | Phone | Middle | Far |
| --- | --- | --- | --- |
| ![Near](gpu-three.jpg) | ![Phone](gl-phone.jpg) | ![Middle](gpu-middle.jpg) | ![Far](gl-far.jpg) |
| 60,197 triangles | 23,181 | 9,287 | 1,165 |
| 15 draws | 15 | 15 | 10 |

The counters include the gallery output pass. Four axles, four doors and the shell each have one opaque draw. A second pair of vertex values carries clearcoat and lamp output through batching. A single pass draws each transparent group. Far omits the cabin and uses opaque windows. The numbers above matched on software WebGL 2 and WebGPU. They exclude the cost of the rest of the road scene.

Run `npm test -- tests/studioFromPictures.test.ts` for the four detail levels. Run `ROADMAP_SHOTS=$(mktemp -d) node scripts/from-pictures.mjs` for the gallery views.

| Light | WebGL 2 | WebGPU |
| --- | --- | --- |
| Gallery | ![Study](gl-three.jpg) | ![Study](gpu-three.jpg) |
| Sun | ![Sun](gl-sun.jpg) | ![Sun](gpu-sun.jpg) |
| Lamp | ![Lamp](gl-lamp.jpg) | ![Lamp](gpu-lamp.jpg) |
| Dusk | ![Dusk](gl-dusk.jpg) | ![Dusk](gpu-dusk.jpg) |
| Pair | ![Both](gl-compare.jpg) | ![Both](gpu-compare.jpg) |
