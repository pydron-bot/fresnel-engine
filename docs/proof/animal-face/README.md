# A face over a moving body

[animal-face.py](../../../scripts/lathe/animal-face.py) adds seven clips. Play one body clip and one face clip with the same Three.js AnimationMixer. Keep the body action running. Cross-fade between facial actions if the expression changes. The face keys target only new joints. Idle blinks four times in ten seconds, once in quick succession, with small independent ear turns between blinks.

## Harbor dog

Each column samples the named clip at the same body time from the front and the side. The camera follows the head. These are still frames rendered from the GLB in Chromium with software WebGL 2.

![Seven facial actions over Idle](dog.jpg)

![Seven facial actions over Gallop](gallop.jpg)

Listen raises one floppy ear more than the other. The eyelid crease reads at game distance, though the lids look smooth and round close up and a dark corner remains in profile. Sniff is easier to see in motion. The dog already pants in the source. Its tongue stays visible when idle, the lower jaw gets quite narrow at the widest point of the yawn, and Growl reads more through the ears than through the small teeth.

The four original body clips, their samples, texture bytes, materials and attribute layouts are unchanged. Existing mouth lining and teeth follow a new child of the original jaw. The tongue follows the same hinge, with a separate control on its front. Each eye has an upper lid and a small backward motion to prevent highlights showing through the closed lid. Two ear joints and one nose joint bring the total to nine new joints. The two lids and their edges add 712 triangles. The packed dog grows from 1,815,544 to 1,884,824 bytes. No morph targets.

## Reproduce

Use Python 3 with NumPy and Pillow, the project dependencies and Playwright Chromium. Start with a single-stage carving, before generating lower levels of detail.

```sh
src=examples/public/assets/visitors/harbor-dog.glb
out=/tmp/harbor-dog-face.glb
python3 scripts/lathe/animal-face.py "$src" "$out"
python3 scripts/lathe/check-animal-face.py "$src" "$out"
for move in Idle Walk Idle_2 Gallop
do
  node scripts/lathe/show-animal-face.mjs "$out" "/tmp/dog-$move.jpg" "$move"
done
```

The check verifies joint bind transforms, skin weights, index bounds, key times, rotations, loop endpoints, the triangle budget and separation from the body tracks. The pictures check appearance. The game asset itself stays untouched.

## Closed mouths

For a short muzzle with no teeth mesh, the script estimates the lip height from the eye spacing and the tip of the nose. It splits edges on that line and duplicates the moving lip, tapers the jaw motion toward the corners, then adds a recessed lining, four small canines and a tongue. These use colors already in the model's texture. Inspect the cut on every new species. The estimate can miss an unusually short or long muzzle, and a gray atlas may have no pink for the tongue.

Run `python3 scripts/lathe/test-animal-face.py` for both paths. It uses the real dog and a synthetic closed ellipsoid with a UV seam through the mouth. The latter checks the geometry and animation data only.

## Harbor cat

The cat has a closed muzzle. Its two whisker pads meet above the lip, so the cut follows a shallow double curve. The ears swivel from their bases with less travel than the dog's ears. The rig adds 766 triangles and nine joints. The cat's 12 original clips remain unchanged. All seven expressions rendered over each of them. On both animals a fresh run of the stage builder gave 6,100 triangles at medium detail and a two-triangle card, with no new open boundary edges on the medium mesh.

![Cat over Idle, front and side](cat.jpg)

![Cat over Gallop, front and side](cat-gallop.jpg)

The eyes close cleanly from the front. The lids are visibly smoother than the fur. The dark mouth lining and tongue look flat close up, especially from the side during the yawn. Sniff is a small movement and easy to miss in a single frame. This pass leaves the original paw geometry alone.

To reproduce the checks on the archived cat, fetch the graphics branch and use its first stage. The optional second argument to the test script saves a scratch GLB for rendering. For shipping, run animal-face.py on the original carving before staging. The test file retains unused data from the older levels.

```sh
git fetch origin feat/lathe-people-1
git show d831fb4ac:docs/proof/j412/harbor-cat/harbor-cat.glb > /tmp/harbor-cat.glb
python3 scripts/lathe/test-animal-face.py /tmp/harbor-cat.glb /tmp/cat-face.glb
node scripts/lathe/show-animal-face.mjs /tmp/cat-face.glb /tmp/cat.jpg Idle
node scripts/lathe/stages.mjs /tmp/cat-face.glb /tmp/cat-stages.glb
node scripts/lathe/check-stages.mjs /tmp/cat-stages.glb
```
