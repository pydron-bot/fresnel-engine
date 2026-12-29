# Sable shepherd · second fitting

[The sheet](../study.jpg) gives a much better guide to the stance than the three-quarter view alone. I kept the same registration as the [first comparison](../overlay.png).

![Sheet, rest mesh with coat and overlay](overlay.png)

| View | First | Second |
| --- | --- | --- |
| Side | ![First side](gl-first-side.jpg) | ![Side](gl-side.jpg) |
| Phone | ![First phone](../gl-phone.jpg) | ![Phone](gl-phone.jpg) |
| Walk | ![First walk](../gl-action.jpg) | ![Walk](gl-action.jpg) |

The shoulders sit over the wrists. The elbow and hock bend above narrower lower legs. Each foot carries four toes through the walk. I fit the ears and tail before grooming the mesh so the roots follow it. The eye sits against the actual skull at each detail level. Its small warm catchlight stays visible up close.

The first phone coat had bright flecks along the legs. Shorter hair on the legs and shorter, finer guards on the phone brush keep the outline together. The dark saddle uses directional grain on the skin. The far view drops the toe caps and uses just the base coat.

The muzzle and chest are still rounder and the tip of the tail less feathery than the sheet. The far ear can still look narrow at an angle. The walk inherits the original foot timing. A standing sheet cannot settle the gait.

| Gallery view | Triangles | Draws | WebGL 2 | WebGPU |
| --- | ---: | ---: | --- | --- |
| Near | 121,829 | 5 | ![Near](gl-three.jpg) | ![Near](gpu-three.jpg) |
| Phone | 20,485 | 4 | ![Phone](gl-phone.jpg) | ![Phone](gpu-phone.jpg) |
| Middle | 10,285 | 4 | ![Middle](gl-middle.jpg) | ![Middle](gpu-middle.jpg) |
| Far | 5,853 | 3 | ![Far](gl-far.jpg) | ![Far](gpu-far.jpg) |

Both routes use software rendering. Counts include the output pass. The same 255,946-byte sheet stays in the guide. No new image data ships with the model. The second fit took about a quarter of an hour including trial captures.

Run `npm test -- tests/studioShepherd.test.ts` to check the rest mesh and joint weights. Use `ROADMAP_SHOTS=$(mktemp -d) node scripts/from-pictures.mjs --item=1` to capture both routes. In the gallery choose **Shepherd** and **Play** to check the paws in motion.
