#!/usr/bin/env python3
"""Put drawings on another backdrop, without drawing them again.

    python3 scripts/lathe/backdrop.py FOLDER [00b428]

Everything as blue as a blue backdrop is cut away with it: a teal jacket, a violet scarf. Bloodlathe
takes any backdrop, it reads the color from the picture's upper and lower edge. So this finds the
backdrop from the edges inwards, takes its light out of the soft outline, and puts green there
instead. Give a color that is nowhere on the drawing. The drawings are written to FOLDER/source-new,
the old ones stay as they are. Normal sheets keep their own backdrop and are copied.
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


def main():
    folder, tint = sys.argv[1].rstrip('/'), (sys.argv + ['00b428'])[2]
    new = [int(tint[k:k + 2], 16) for k in (0, 2, 4)]
    there, into = f'{folder}/source', f'{folder}/source-new'
    os.makedirs(into, exist_ok=True)
    for name in sorted(os.listdir(there)):
        if not name.endswith('.png') or 'normal' in name:
            shutil.copy(f'{there}/{name}', f'{into}/{name}')
            continue
        a = np.asarray(Image.open(f'{there}/{name}').convert('RGB'))
        out, part = moved(a, new)
        # the new color must be nowhere on the figure
        clash = (np.linalg.norm(out.astype(float) - new, axis=2) < 70) & (part < 0.02)
        Image.fromarray(out).save(f'{into}/{name}')
        print(f'{name}: {part.mean():.0%} backdrop' + (f', {clash.sum()} dots of the figure are close to the new color: take another one' if clash.sum() > 40 else ''))


if __name__ == '__main__':
    main()
