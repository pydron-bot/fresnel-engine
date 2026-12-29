# Sable shepherd · head study

![Side sheet, study and registered outlines](overlay.png)

| View | Second fit | Head revision |
| --- | --- | --- |
| Profile | ![Old profile](../fit/gl-side.jpg) | ![New profile](gl-side.jpg) |
| Three-quarter | ![Old skull](../fit/gl-three.jpg) | ![New skull](gl-three.jpg) |
| Front | ![Old neck](../fit/gpu-front.jpg) | ![New neck](gpu-front.jpg) |
| Walk | ![Old walk](../fit/gpu-action.jpg) | ![New walk](gpu-action.jpg) |
| Phone | ![Old phone](../fit/gl-phone.jpg) | ![New phone](gl-phone.jpg) |

The first trial left a shelf across the forehead. The ear adjustment caught the top of the skull. The ear cups alone have a single rigid head weight, so they can move forward independently of the brow. A longer skull carries the eyes forward, a fuller jaw meets a shorter snout and the neck tapers below the cheek. The black mask and lip use the existing coat material. The ear seen edge-on can still look thin. The cheek and bib have less contrast than the sheet.

| Detail | Triangles | Draws | WebGL 2 | WebGPU |
| --- | ---: | ---: | --- | --- |
| Near | 121,605 | 5 | [Near](gl-three.jpg) | [Near](gpu-three.jpg) |
| Phone | 20,417 | 4 | [Phone](gl-phone.jpg) | [Phone](gpu-phone.jpg) |
| Middle | 10,217 | 4 | [Middle](gl-middle.jpg) | [Middle](gpu-middle.jpg) |
| Far | 5,785 | 3 | [Far](gl-far.jpg) | [Far](gpu-far.jpg) |

[Sun](gpu-sun.jpg) · [Lamp](gpu-lamp.jpg) · [Dusk](gpu-dusk.jpg) · [Current animal](gpu-current.jpg)

The head pass took about six minutes with four trial runs. Both routes use software rendering. No added texture, draw call or change to the live animals. The [second fitting](../fit/README.md) gives the capture commands and previous counts. The unit test now also checks that lifting the brow leaves the skull in place as the ears move.

## Eyes and shin fur

| View | Head revision | Finish |
| --- | --- | --- |
| Front | ![Before](gl-front.jpg) | ![WebGL 2](../finish/gl-front.jpg) |
| Walking | ![Before](gpu-action.jpg) | ![WebGPU](../finish/gpu-action.jpg) |
| Phone | ![Before](gl-phone.jpg) | ![WebGL 2](../finish/gl-phone.jpg) |

The larger, darker eyes turn slightly toward the front. On the lower legs the first pass shortened the strands, but the sampler packed extra roots onto the short coat. Reducing density and brushing the hair down the shin cleaned up the outline. The tail retains its long guards. This took two full capture passes, with no change to the triangle or draw counts above.

[WebGPU front](../finish/gpu-front.jpg) · [WebGL 2 walk](../finish/gl-action.jpg) · [WebGPU phone detail](../finish/gpu-phone.jpg)
