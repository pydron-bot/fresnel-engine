# Use a GLB for a patrol

1. In a plain Studio scene choose **Assets → Import**. Use a GLB with two looping animations. You can leave the model in Assets.
2. Choose **Add → Guard → Inspect**. Under **Guard figure** pick the file. Check **Stand clip** and **Walk clip**. Studio prefers names such as Idle and Walk, including Idle_Loop and Walk_Loop. When the names are unfamiliar, choose the clips by hand. Selecting the other motion swaps the two.
3. Set **Height (m)** between 1.5 and 2.1. Draw a patrol, press **Done**, then **Play**. Choose **Built-in uniform** to go back to the original guard without deleting your model.
4. Watch the boots from the side. At **Metres per loop** zero, Studio samples the lower foot over a full cycle to estimate heading, stride and timing. Without two identifiable foot or ankle nodes it assumes forward is +Z and stride is 75% of height. If a foot slides, enter the distance covered in one cycle in metres. Check the choices again if you replace a file and reorder its animations.

![Choosing a different stand clip](inspect.jpg)
![The route in Play](play0.jpg)
![The same patrol in the downloaded game](offline.jpg)

The patrol supplies forward travel. The mixer removes net travel from position tracks and changes phase with distance covered. This corrects pace on the straight sections. It does not pin feet through a sharp turn or correct a poorly authored walk. Each guard owns its animation and bone palette. Meshes with matching bindings share a palette within that guard. Materials, geometry and textures belong to the project catalog.

## Reproduce the check

Run from the repository root after installing dependencies. This keeps the sample model outside the template.

```sh
git show origin/wip/train-125:examples/public/assets/visitors/dock-worker.glb > /tmp/dock-worker.glb
xvfb-run -a node scripts/studio-figures-smoke.mjs /tmp/dock-worker.glb
```

A 390 × 844 software browser run published the same patrol at 1,881,893 bytes with the built-in guard and 5,225,911 bytes with the 2,507,904-byte GLB. The increase of 3,344,018 bytes includes base64 encoding and the guard settings. The browser test checks the embedded bytes, reloads the scene, plays twice and checks for the orange vest offline.
