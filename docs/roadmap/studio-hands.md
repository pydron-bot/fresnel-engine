# Hands in Studio Person

Open `studio-person/index.html?view=11` to hold a cup. Change the view
to **Wheel** or **Rail**. Switch to **Cuff and hand**, choose **Walk**
and press **Animate** to follow a free hand. **Rest** steadies the view.
Change the person and tier to compare the same grip.

[Drawing](../proof/j344/study.jpg) · [High](../proof/j349/hands-high.jpg) · [Phone](../proof/j349/hands-phone.jpg)

Each rendered sheet shows Chestnut, Sienna, Petrol and Cornflower down
the page. Read across from the resting hand to the cup, wheel, rail
to the three thumb views and the walk. Select **Thumb · cup**, **Thumb · wheel** or **Thumb · rail** for a closer look from the side. The drawings informed the length of the middle finger, the
curve across the knuckles, the turn of the thumb and the nail beds.

## What moves

The palms blend from forearm to wrist on the existing rig. The fingers
bend in the mesh around the contact axis of each prop. Each finger has
its own length and joint positions. The thumb crosses on the other side.
The three grips use a fixed arm pose for inspection. The objects attach
to the left hand and follow the skeleton. There are no extra finger
bones or live grasp solver. At five metres and beyond the existing
distant silhouette remains.

Phone uses five sides around each finger. A small octagon follows a flat nail bed with skin visible on every edge. Two extra loops let the thumb turn over the first finger. High fits a curved nail plate. Phone gives up two
hidden waistband loops and one shoe loop. The three close grip views
also simplify the trouser legs outside the framing. A close camera makes
a poor triangle counter, so the smoke test repeats each view with
frustum culling disabled and reads the renderer again.

## Whole figure on Phone

The counts include the object, when present, and the final colour pass.

| Person | Rest or walk | Cup | Wheel | Rail |
| --- | ---: | ---: | ---: | ---: |
| Chestnut | 11,971 | 11,927 | 11,899 | 11,791 |
| Sienna | 11,947 | 11,903 | 11,875 | 11,767 |
| Petrol | 11,971 | 11,927 | 11,899 | 11,791 |
| Cornflower | 11,975 | 11,931 | 11,903 | 11,795 |

Run from the repository root. Set `ROADMAP_SHOTS` to keep the frames.
For one person set `HAND_MODEL` to `chestnut`, `sienna`, `petrol` or
`cornflower`.

```sh
npm test -- tests/studioHands.test.ts tests/studioCast.test.ts
node scripts/studio-person-hands.mjs
node scripts/studio-person-hands.mjs --webgl
```

The checks cover geometry and software rendering. A real phone is still
needed to measure motion and battery cost.
