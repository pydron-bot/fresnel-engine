# Release 115 picture review

The candidate is `68220b373` with three 0.188.0. The control is the published revision `6360a9ea6` built locally with 0.186.1. Both use the same unchanged visual tests, approved pictures, Chromium, SwiftShader and DejaVu Sans. This is a correctness check. It says nothing about hardware speed. No replacement pictures have been approved.

## Hold the foliage shadows

In the tropical scene, look along the bottom right. A solid wedge covers ground where light reached between the palm leaves. The palm itself still has gaps. The columns below show the approved view, the candidate and the difference.

![Palm shadows on sand with the newly solid areas marked in red](r188-review/tropical-fault.png)

**Where it goes wrong.** In [hyperTrees.ts](../../src/webgpu/foliage/hyperTrees.ts#L1471) the tree material discards the gaps between leaves and fading levels of detail in the colour calculation at line 1487. The hero meshes cast shadows at line 1580. In three 0.188.0, `src/renderers/common/Renderer.js` lines 3867 to 3871, `_getShadowNodes` takes `material.colorNode` only for transparent, alpha-tested or alpha-hashed materials. The opaque tree material falls outside that set. The shadow pass therefore draws the whole card. Check the similar discards at lines 859 and 1292 when repairing this. An explicit `maskShadowNode` using the same cutout is a route to test.

**Control.** In one isolated WebGPU browser I intercepted the built three module in memory. I removed only the `usesAlpha &&` condition in the `hasColorNode` assignment, restoring the old colour-node path. All other code and assets stayed at the candidate revision. On the tropical view the changed area against the approved picture fell from 9.66% to 0.0054% and the worst block from 100% to 2.08%. This diagnostic image is separate from both test runs. No fix to the renderer is in this branch.

![Light passing through palm leaves with only the colour-node guard removed](r188-review/tropical-control.png)
