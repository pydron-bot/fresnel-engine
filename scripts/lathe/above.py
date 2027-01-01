"""Lays a drawing from straight above on a finished body: shoulders, sleeves, crown, an animal's back. The ninth drawing.

    python3 above.py MODEL.glb top.png OUT.glb [size of the color picture]

top.png: the same figure in the same stance, seen from straight above, one plain backdrop color. Its front points DOWN, so its own left is on
the right of the picture, as in the front drawing. What lies under something else (a shoulder under the head) keeps its paint."""
import sys
import numpy as np
from PIL import Image
from glb import Glb
from drawings import solid_of

def lay(glb, top, size=4096):
    ci, ni = glb.sources(); col = glb.picture(ci); S = col.shape[0]; P, N = glb.places(S); on = ~np.isnan(P[..., 0]); p, n, c = P[on], N[on], col[on]
    img = np.asarray(Image.open(top).convert('RGB')).astype('f4'); s = solid_of(img) > 0; ys, xs = np.where(s)
    lo, hi = p.min(0), p.max(0); wide, deep = np.ptp(xs) + 1, np.ptp(ys) + 1
    a, b = wide / deep, (hi[0] - lo[0]) / (hi[2] - lo[2])
    if not 0.75 < a / b < 1.33: sys.exit(f'top.png is {a:.2f} times as wide as deep, the body {b:.2f} times. It is another stance, or its front does not point down')
    # where the highest skin lies, seen from above, and its near and far rim in each column
    R = 512; k = (R - 1) / (hi[0] - lo[0]); gx = ((p[:, 0] - lo[0]) * k).astype(int); gz = ((p[:, 2] - lo[2]) * k).astype(int); H = np.full((gz.max() + 2, R + 1), -9.0); np.maximum.at(H, (gz, gx), p[:, 1])
    for ax in (0, 1): H = np.maximum.reduce([np.roll(H, i, ax) for i in (-1, 0, 1)])
    free = p[:, 1] > H[gz, gx] - 0.02 * (hi[1] - lo[1])
    z0, z1 = np.full(R + 1, np.inf), np.full(R + 1, -np.inf); np.minimum.at(z0, gx, p[:, 2]); np.maximum.at(z1, gx, p[:, 2])
    # each column of the drawing is stretched onto the same column of the body, softly from one column to the next
    u = xs.min() + (p[:, 0] - lo[0]) / (hi[0] - lo[0]) * (wide - 1); cols = np.arange(R + 1) / (R - 1) * (wide - 1) + xs.min(); ci_ = cols.round().astype(int).clip(0, s.shape[1] - 1)
    t0 = np.where(s.any(0), s.argmax(0), ys.min())[ci_].astype('f4'); t1 = np.where(s.any(0), s.shape[0] - 1 - s[::-1].argmax(0), ys.max())[ci_].astype('f4')
    bell = np.exp(-0.5 * (np.arange(-12, 13) / 5) ** 2); bell /= bell.sum(); soft = lambda v: np.convolve(np.pad(np.where(np.isfinite(v), v, np.nanmedian(v[np.isfinite(v)])), 12, 'edge'), bell, 'valid')
    z0, z1, t0, t1 = map(soft, (z0, z1, t0, t1)); v = t0[gx] + (p[:, 2] - z0[gx]) / np.maximum(z1[gx] - z0[gx], 1e-4) * (t1[gx] - t0[gx])
    ui, vi = u.round().astype(int).clip(0, s.shape[1] - 1), v.round().astype(int).clip(0, s.shape[0] - 1); hit = s[vi, ui] & free
    # what the front drawing sees well stays as it is: brow, nose, toes
    W = np.clip((n[:, 1] - 0.45) / 0.25, 0, 1) * np.clip((0.6 - n[:, 2]) / 0.2, 0, 1) * hit; new = img[vi, ui]
    # as bright as the paint it meets: compared where both are seen, in the ring between
    ring = (W > 0.05) & (W < 0.6)
    if ring.sum() > 500: new = new * (np.median(c[ring], 0) / np.maximum(np.median(new[ring], 0), 8)).clip(0.75, 1.33)
    col[on] = c * (1 - W[:, None]) + new * W[:, None]; glb.put(ci, col, size); print(f'{(W > 0.5).mean():.0%} of the skin painted from above, {((n[:, 1] > 0.7) & ~hit).mean():.0%} looks up and lies under something')
    return W

if __name__ == '__main__':
    if len(sys.argv) < 4: sys.exit(__doc__)
    g = Glb(sys.argv[1]); lay(g, sys.argv[2], int(sys.argv[4]) if len(sys.argv) > 4 else 4096); g.save(sys.argv[3])
