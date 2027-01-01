# A face over a moving body

[animal-face.py](../../../scripts/lathe/animal-face.py) adds seven clips. Play one body clip and one face clip with the same Three.js AnimationMixer. Keep the body action running. Cross-fade between facial actions if the expression changes. The face keys target only new joints. Idle blinks four times in ten seconds, once in quick succession, with small independent ear turns between blinks.

## Harbor dog

Each column samples the named clip at the same body time from the front and the side. The camera follows the head. These are still frames rendered from the GLB in Chromium with software WebGL 2.

![Seven facial actions over Idle](dog.jpg)

[First pass over Gallop](gallop.jpg)

Listen raises one floppy ear more than the other. The flatter lid borrows fur from above and below the eye. A thin crease uses the darkest part of the nose. A dark outer corner remains in profile and the patch boundary still shows in close-up. Sniff is easier to see in motion. The dog already pants in the source. Its tongue stays visible when idle, the lower jaw gets quite narrow at the widest point of the yawn, and Growl reads more through the ears than through the small teeth.

The four original body clips, their samples, texture bytes, materials and attribute layouts are unchanged. Existing mouth lining and teeth follow a new child of the original jaw. The tongue follows the same hinge, with a separate control on its front. Each eye has an upper lid and a small backward motion to prevent highlights showing through the closed lid. Two ear joints and one nose joint bring the total to nine new joints. The two lids and their edges add 552 triangles. The packed dog grows from 1,815,544 to 1,907,304 bytes. No morph targets.

## Reproduce

Use Python 3 with NumPy and Pillow, the project dependencies and Playwright Chromium. Start with a single-stage carving, before generating lower levels of detail.

```sh
src=examples/public/assets/visitors/harbor-dog.glb
out=/tmp/harbor-dog-face.glb
python3 scripts/lathe/animal-face.py "$src" "$out"
python3 scripts/lathe/check-animal-face.py "$src" "$out"
node scripts/lathe/show-animal-face.mjs "$out" /tmp/dog.jpg Idle --detail
```

The check verifies joint bind transforms, skin weights, index bounds, key times, rotations, loop endpoints, the triangle budget and separation from the body tracks. The pictures check appearance. The game asset itself stays untouched.

## Closed mouths

For a short muzzle with no teeth mesh, the script estimates the lip height from the eye spacing and the tip of the nose. It splits edges on that line and duplicates the moving lip, tapers the jaw motion toward the corners, then adds a recessed lining, four small canines and a tongue. These use colors already in the model's texture. Inspect the cut on every new species. The estimate can miss an unusually short or long muzzle, and a gray atlas may have no pink for the tongue.

Run `python3 scripts/lathe/test-animal-face.py` for both paths. It uses the real dog and a synthetic closed ellipsoid with a UV seam through the mouth. The latter checks the geometry and animation data only.

## Harbor cat

The cat has a closed muzzle. Its two whisker pads meet above the lip, so the cut follows a shallow double curve. The ears swivel from their bases with less travel than the dog's ears. The rig adds 926 triangles and nine joints. The cat's 12 original clips remain unchanged. The second pass checks the seven expressions over Idle on both animals. In the first pass all seven expressions rendered over every clip and a run of the stage builder gave 6,100 triangles at medium detail and a two-triangle card, with no new open boundary edges on the medium mesh.

![Cat over Idle, front and side](cat.jpg)

[First pass of the cat over Gallop, front and side](cat-gallop.jpg)

The eyes close cleanly from the front. The brow stripes continue onto the lids, with some stretching at close range. The corners curve back into the cheeks as the chin moves down and back. The lining still looks thin in profile. Sniff is a small movement and easy to miss in a single frame. This pass leaves the original paw geometry alone.

To reproduce the checks on the archived cat, fetch the graphics branch and use its first stage. The optional second argument to the test script saves a scratch GLB for rendering. For shipping, run animal-face.py on the original carving before staging. The test file retains unused data from the older levels.

```sh
git fetch origin feat/lathe-people-1
git show d831fb4ac:docs/proof/j412/harbor-cat/harbor-cat.glb > /tmp/harbor-cat.glb
python3 scripts/lathe/test-animal-face.py /tmp/harbor-cat.glb /tmp/cat-face.glb
node scripts/lathe/show-animal-face.mjs /tmp/cat-face.glb /tmp/cat.jpg Idle --detail
node scripts/lathe/stages.mjs /tmp/cat-face.glb /tmp/cat-stages.glb
node scripts/lathe/check-stages.mjs /tmp/cat-stages.glb
```
