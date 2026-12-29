# Teal sedan · second fitting

The original [design sheet](../study.jpg) sets the length, stance and color. The study now has dark leather, smoked windows and a chrome bead over rubber on each door. The wheel centers moved inboard by 25 mm. The painted arches leave 30 mm above the tyres. The front bumper returns to the liners. The rear now has a stepped trunk, a recessed plate and a full-width light bar. Two projectors sit behind each lens with a separate running light and a metallic lower lip.

| First pass | Second pass | Current car |
| --- | --- | --- |
| ![First](../gpu-three.jpg) | ![Second](gpu-three.jpg) | ![Current car](gpu-current.jpg) |
| ![First front](../gl-front.jpg) | ![Second front](gl-front.jpg) | ![Rear](gpu-back.jpg) |
| ![First phone](../gl-phone.jpg) | ![Second phone](gl-phone.jpg) | ![Doors](gpu-action.jpg) |

In the gallery, choose **Sedan** and turn on **Doors**. Each pane, seal and handle follows its own hinge. The gallery and Night Drive each supply an environment map. Clearcoat and glass reflect the supplied map, so a particular passing car or sign will not appear in the paint.

| Near | Phone | Middle | Far |
| --- | --- | --- | --- |
| ![Near](gpu-three.jpg) | ![Phone](gl-phone.jpg) | ![Middle](gpu-middle.jpg) | ![Far](gl-far.jpg) |
| 60,847 triangles | 23,561 | 9,481 | 1,165 |
| 15 draws | 15 | 15 | 10 |

The counters include the gallery output pass. Four wheels, four doors and the shell each have one opaque draw. A second pair of vertex values carries clearcoat and lamp output through batching. A single pass draws each transparent group. Far omits the cabin and uses opaque windows. The numbers above matched on software WebGL 2 and WebGPU. They exclude the cost of the rest of the road scene.

Run `npm test -- tests/studioFromPictures.test.ts` for the four detail levels. Run `ROADMAP_SHOTS=$(mktemp -d) node scripts/from-pictures.mjs` for the gallery views.

| Light | WebGL 2 | WebGPU |
| --- | --- | --- |
| Gallery | ![Study](gl-three.jpg) | ![Study](gpu-three.jpg) |
| Sun | ![Sun](gl-sun.jpg) | ![Sun](gpu-sun.jpg) |
| Lamp | ![Lamp](gl-lamp.jpg) | ![Lamp](gpu-lamp.jpg) |
| Dusk | ![Dusk](gl-dusk.jpg) | ![Dusk](gpu-dusk.jpg) |
| Pair | ![Both](gl-compare.jpg) | ![Both](gpu-compare.jpg) |

## Night Drive on the road and at the pumps

Each row uses the same camera and parked position. The first column has the current lighting. The second connects the existing silver sedan to the same two extra fixtures as the teal study. Compare the last two columns to judge the models under matched lighting. Passing traffic and exposure can vary between frames.

| Camera | Current | Current with fixtures | Study with fixtures |
| --- | --- | --- | --- |
| Phone · WebGL 2 · St. James · front | ![St. James front current](gl-phone-town-front-current.jpg) | ![St. James front matched](gl-phone-town-front-matched.jpg) | ![St. James front study](gl-phone-town-front-study.jpg) |
| Phone · WebGL 2 · St. James · back | ![St. James back current](gl-phone-town-back-current.jpg) | ![St. James back matched](gl-phone-town-back-matched.jpg) | ![St. James back study](gl-phone-town-back-study.jpg) |
| Phone · WebGL 2 · Exit 84 · front | ![Exit 84 front current](gl-phone-lot-front-current.jpg) | ![Exit 84 front matched](gl-phone-lot-front-matched.jpg) | ![Exit 84 front study](gl-phone-lot-front-study.jpg) |
| Phone · WebGL 2 · Exit 84 · back | ![Exit 84 back current](gl-phone-lot-back-current.jpg) | ![Exit 84 back matched](gl-phone-lot-back-matched.jpg) | ![Exit 84 back study](gl-phone-lot-back-study.jpg) |
| High · WebGPU · St. James · front | ![St. James front current](gpu-high-town-front-current.jpg) | ![St. James front matched](gpu-high-town-front-matched.jpg) | ![St. James front study](gpu-high-town-front-study.jpg) |
| High · WebGPU · St. James · back | ![St. James back current](gpu-high-town-back-current.jpg) | ![St. James back matched](gpu-high-town-back-matched.jpg) | ![St. James back study](gpu-high-town-back-study.jpg) |
| High · WebGPU · Exit 84 · front | ![Exit 84 front current](gpu-high-lot-front-current.jpg) | ![Exit 84 front matched](gpu-high-lot-front-matched.jpg) | ![Exit 84 front study](gpu-high-lot-front-study.jpg) |
| High · WebGPU · Exit 84 · back | ![Exit 84 back current](gpu-high-lot-back-current.jpg) | ![Exit 84 back matched](gpu-high-lot-back-matched.jpg) | ![Exit 84 back study](gpu-high-lot-back-study.jpg) |

Run `ROADMAP_SHOTS=$(mktemp -d) node scripts/studio-sedan-night.mjs` to reproduce. This starts a local Vite server. The comparison adds the study only to that session. At the town stop, the lights come from the nearest road poles. At the pump, the script uses the building coordinates and intensities of the nearest two canopy fixtures. The material receives two point lights, without adding another pass over the road. The experiment uses no extra runtime image files.

### Recommendation

Keep the current sedan in the game. Its cabin, headlight recesses and the shape of the nose read better up close. The teal study has a cleaner wheel opening, independently opening doors and a much lower draw count. At the pumps its side catches the canopy well, but the flat center of the nose and rear panel still falls into deep shadow. The silver sedan also gains highlights when connected to the fixtures. Evaluate the lamp hookup separately from any car change.

This is an exterior study. The game still needs its existing player instruments, wipers, mirrors and light controls. The added fixture pair has no shadow occlusion and can light the seats through the roof. No device frame times were measured. The fitting and comparisons took about half an hour including time in software rendering.
