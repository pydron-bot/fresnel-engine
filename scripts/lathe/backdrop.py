#!/usr/bin/env python3
"""Put drawings on another backdrop, without drawing them again.

    python3 scripts/lathe/backdrop.py FOLDER [b01010]

Everything that leans to blue is cut away with a blue backdrop: a teal jacket, a violet scarf, a gray
whale. Bloodlathe takes any backdrop, it reads the color from the picture's upper and lower edge. So
this finds the backdrop from the edges inwards, takes its light out of the soft outline, and puts
another color there. Without a color it takes dark red, or dark green where the figure itself is red or
brown. Both are dark in green on purpose: round the eyes Bloodlathe reads the tone of the skin from every
dot that is as green as the skin, and a bright green backdrop gives green eyelids.
The drawings are written to FOLDER/source-new, the old ones stay as they are. Normal sheets keep their
own backdrop and are copied.
"""
import os, shutil, sys
import numpy as np
from PIL import Image
from scipy import ndimage


def moved(a, new, sure=26.0, soft=3):
    """`a` (h, w, 3) on the backdrop `new`, and the share of the backdrop in each dot."""
    a = a.astype(np.float32)
    edge = np.concatenate([a[:4].reshape(-1, 3), a[-4:].reshape(-1, 3)])
    off = np.linalg.norm(a - np.median(edge, axis=0), axis=2)
    # what hangs together with the edge, and what is shut in between an arm and the body but is just as blue
    like, n = ndimage.label(off < sure)
    size = np.bincount(like.ravel())
    size[0] = 0
    back = size[like] > 60
    # the backdrop is never one color: take the one beside each dot
    near = ndimage.distance_transform_edt(~back, return_indices=True)[1]
    hue = ndimage.uniform_filter(np.where(back[..., None], a, a[tuple(near)]), (9, 9, 1))
    inside = ndimage.binary_erosion(~back, iterations=soft)
    far = ndimage.distance_transform_edt(~inside, return_indices=True)[1]
    own = a[tuple(far)]
    # along the outline a dot is part backdrop, part the color a little further in
    d = own - hue
    part = np.clip(((a - hue) * d).sum(2) / np.maximum((d * d).sum(2), 1), 0, 1)
    part[inside] = 1
    part[back] = 0
    clean = np.where(inside[..., None], a, own)
    # and the backdrop's light between curls and on the rim of a sleeve: nothing near the outline is much stronger in its color than in the two others
    c = int(np.argmax(np.median(edge, axis=0)))
    most = 1.3 * np.delete(clean, c, 2).max(2) + 6
    rim = ndimage.distance_transform_edt(~back) < a.shape[0] / 50
    clean[..., c] = np.where(rim, np.minimum(clean[..., c], most), clean[..., c])
    out = clean * part[..., None] + np.array(new, np.float32) * (1 - part[..., None])
    return out.round().clip(0, 255).astype(np.uint8), 1 - part


def clash(a, new):
    """Which dots Bloodlathe takes for this backdrop, by its own rule (kit/backdrop.blood, Backdrop.at)."""
    a, new = a.astype(np.float32), np.array(new, np.float32)
    own, all_ = a - a.min(-1, keepdims=True), new - new.min()
    light, most, much, full = a.max(-1), new.max(), np.linalg.norm(own, axis=-1), np.linalg.norm(all_)
    return (light > 0.5 * most) & (much / np.maximum(light, 1) > 0.58 * full / most) & ((own * all_).sum(-1) > 0.95 * much * full)


def main():
    folder = sys.argv[1].rstrip('/')
    of = lambda t: [int(t[k:k + 2], 16) for k in (0, 2, 4)]
    there, into = f'{folder}/source', f'{folder}/source-new'
    os.makedirs(into, exist_ok=True)
    sheets = {}
    for name in sorted(os.listdir(there)):
        # a normal sheet has colors of its own, and white on black says where something is: no backdrop in either
        if name.endswith('.png') and 'normal' not in name and name not in ('skin.png', 'cover.png'):
            sheets[name] = np.asarray(Image.open(f'{there}/{name}').convert('RGB'))
        else:
            shutil.copy(f'{there}/{name}', f'{into}/{name}')
    tints = sys.argv[2:3] or ['b01010', '003c08']
    cost = {}
    for tint in tints:
        taken = [clash(a, of(tint)) & (moved(a, of(tint))[1] < 0.02) for n, a in sheets.items() if n in ('body.png', 'head.png', 'flukes.png')]
        cost[tint] = sum(int(t.sum()) for t in taken)
    tint = min(tints, key=cost.get)
    for name, a in sheets.items():
        out, part = moved(a, of(tint))
        Image.fromarray(out).save(f'{into}/{name}')
        print(f'{name}: {part.mean():.0%} backdrop')
    print(f'the new backdrop is #{tint}: {cost[tint]} dots of the figure are like it' + (f' ({", ".join(f"{cost[t]} with #{t}" for t in tints if t != tint)})' if len(tints) > 1 else ''))
    if cost[tint] > 400: print('That is a lot: give another color')


if __name__ == '__main__':
    main()
