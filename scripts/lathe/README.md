# Beside Bloodlathe

What we add to [Bloodlathe](https://github.com/Sstobo/bloodlathe) (MIT, commit `d4133ac`). Python 3 with `numpy`, `Pillow` and `scipy`. In this order:

1. **Before the build:** `python3 drawings.py studio/creatures/NAME` measures whether the eight sides agree, and whether `brief.json` fits them. It takes a second or two. What it calls WRONG spoils the model: have that sheet drawn again. One sheet alone: `python3 drawings.py hat.png worn`.
2. **Build** with Bloodlathe as usual.
3. **The top:** with a ninth drawing from straight above, `python3 above.py NAME.glb top.png OUT.glb 2048`. In it the front points down, so the figure's own left is on the right. Each part of the body is fitted for itself; a part that fits nowhere keeps its paint. Compare before and after: an animal whose back the sides already show well seldom needs it. Without one, `python3 top.py NAME.glb OUT.glb 2048 0.215` carries shoulders, sleeves and crown of a person on from the sides that were drawn. The last number is where the sleeve begins, in meters from the middle.
4. **Gloves:** `python3 wrist.py OUT.glb` takes away the orange streak at the wrists.
5. **A face that moves** (people only): `python3 face.py OUT.glb FACE.glb [look.png]` finds eyes, lips and jaw on the model, cuts the mouth open, adds lids, teeth and tongue, and 13 bones: jaw, lower and upper lip, both lids, corners of the mouth, cheeks, and two for each brow. About 1,500 triangles more, no blend shapes, so a game needs no new shaders. New moves, each for itself and over any move of the body: `Face_Blink`, `Face_Idle`, `Face_Smile`, `Face_Worry`, `Face_Angry`, `Face_Surprise`, and `Face_A`, `Face_E`, `Face_O`, `Face_M`, `Face_F` for speaking, and `Face_Talk`, which strings them together without words. Look at `look.png`: the green line has to lie between the lips. The steps before this one have to be done first, because they paint by place.
6. **Small enough for a phone:** `python3 pack.py OUT.glb GAME.glb 2048 1024 Idle_Loop,Walk_Loop,Face_Idle [eyes]`. Pictures as WebP at two sizes, only the moves named. `eyes` turns an animal's eyes forward.

`cannon.py` is an example of a thing measured by a script: 126 pieces and their four materials. `glb.py` reads and writes the files.
