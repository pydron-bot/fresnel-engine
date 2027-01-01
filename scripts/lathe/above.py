"""Lays a drawing from straight above on a finished body: shoulders, sleeves, crown, an animal's back. The ninth drawing.

    python3 above.py MODEL.glb top.png OUT.glb [size of the color picture]

top.png: the same figure in the same stance, seen from straight above, one plain backdrop color. Its front points DOWN, so its own left is on
the right of the picture, as in the front drawing. What lies under something else (a shoulder under the head) keeps its paint."""
import sys
import numpy as np
from PIL import Image
from glb import Glb
from drawings import solid_of

def limbs(glb, p):
    """For each place how much it belongs to each joint that leads it."""
    from scipy.spatial import cKDTree
    V, W = [], []
    for m in glb.g['meshes']:
        a = m['primitives'][0]['attributes']
        if not m['name'].startswith('body') or 'JOINTS_0' not in a: continue
        j, w, v = glb.acc(a['JOINTS_0']).astype(int), glb.acc(a['WEIGHTS_0']), glb.acc(a['POSITION']); k = np.zeros((len(v), len(glb.g['skins'][0]['joints']))); np.add.at(k, (np.arange(len(v))[:, None], j), w); V.append(v); W.append(k)
    if not V: return np.ones((len(p), 1))
    V, W = np.concatenate(V), np.concatenate(W); W = W[:, W.max(0) > 0.5]; d, i = cKDTree(V).query(p, k=3, workers=2); d = 1 / (d + 1e-4); out = sum(W[i[:, k]] * d[:, k, None] for k in range(3)); return out / np.maximum(out.sum(1, keepdims=True), 1e-9)

def settle(p, n, c, free, L, look, tall):
    """Where each part of the body lies in the drawing, as a shift and a size of its own, until both agree at the rim with what the sides have painted there.
    The sides see the rim well, and so does the drawing. Gives back how far to look beside each place, and how far to trust it: a part that fits nowhere keeps its paint."""
    rim = free & (n[:, 1] > 0.22) & (n[:, 1] < 0.55); fit = {}; lame = []; m = tall / 1.8; xz = p[:, [0, 2]]
    for j in range(L.shape[1]):
        k = np.flatnonzero(rim & (L[:, j] > 0.5))
        if len(k) < 400: continue
        k = k[:: max(1, len(k) // 2500)]; q = c[k]; mid = (xz[k].min(0) + xz[k].max(0)) / 2
        def cost(d):
            a, ok = look(*(mid + (xz[k] - mid) * d[2] + d[:2]).T); e = np.abs(a - q).mean(1); return np.where(ok, np.minimum(e, 80), 80).mean() + 25 * np.hypot(d[0], d[1]) / m + 12 * abs(np.log(d[2]))
        best = (cost((0, 0, 1)), (0, 0, 1)); first = best[0]
        for g in (0.72, 0.8, 0.9, 1, 1.12, 1.25): best = min([best] + [(cost(d), d) for d in ((i * 0.015 * m, l * 0.015 * m, g) for i in range(-4, 5) for l in range(-8, 9))])
        for step in (0.006, 0.002): at = best[1]; best = min([best] + [(cost(d), d) for d in ((at[0] + i * step * m, at[1] + l * step * m, at[2] * g) for i in range(-2, 3) for l in range(-2, 3) for g in (0.96, 1, 1.04))])
        (lame.append(j) if best[0] > 60 else fit.update({j: (mid, best[1])})); print(f'  part at {(p[k].mean(0) * 100).round()} cm: moved {np.round(np.array(best[1][:2]) * 1000)} mm, size {best[1][2]:.2f}, unlike {first:.0f} -> {best[0]:.0f}{", left as it is" if best[0] > 60 else ""}')
    out = np.zeros_like(xz); w = sum(L[:, j] for j in fit) if fit else 1
    for j, (mid, d) in fit.items(): out += L[:, j, None] * ((xz - mid) * (d[2] - 1) + d[:2])
    lost = sum(L[:, j] for j in lame) if lame else np.zeros(len(p)); return (out / np.maximum(w, 1e-3)[:, None] if fit else out), np.clip(1 - 2 * lost, 0, 1)

def lay(glb, top, size=4096):
    ci, ni = glb.sources(); col = glb.picture(ci); S = col.shape[0]; P, N = glb.places(S); on = ~np.isnan(P[..., 0]); p, n, c = P[on], N[on], col[on]
    img = np.asarray(Image.open(top).convert('RGB')).astype('f4'); s = solid_of(img) > 0; ys, xs = np.where(s)
    # the drawing shows the whole figure, hands and boots too, which are pieces of their own
    lo, hi = p.min(0), p.max(0); wide, deep = np.ptp(xs) + 1, np.ptp(ys) + 1; whole = np.concatenate([glb.acc(q['attributes']['POSITION']) for m in glb.g['meshes'] for q in m['primitives']]); wlo, whi = whole.min(0), whole.max(0)
    a, b = wide / deep, (whi[0] - wlo[0]) / (whi[2] - wlo[2])
    if not 0.6 < a / b < 1.5: sys.exit(f'top.png is {a:.2f} times as wide as deep, the body {b:.2f} times. It is another stance, or its front does not point down')
    # where the highest skin lies, seen from above, and its near and far rim in each column
    R = 512; k = (R - 1) / (hi[0] - lo[0]); gx = ((p[:, 0] - lo[0]) * k).astype(int); gz = ((p[:, 2] - lo[2]) * k).astype(int); H = np.full((gz.max() + 2, R + 1), -9.0); np.maximum.at(H, (gz, gx), p[:, 1])
    for ax in (0, 1): H = np.maximum.reduce([np.roll(H, i, ax) for i in (-1, 0, 1)])
    free = p[:, 1] > H[gz, gx] - 0.02 * (hi[1] - lo[1])
    # one scale for the whole drawing, from its longer side, and middle on middle
    size_ = (wide - 1) / (whi[0] - wlo[0]) if wide > deep else (deep - 1) / (whi[2] - wlo[2]); mu, mv, mx, mz = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2, (wlo[0] + whi[0]) / 2, (wlo[2] + whi[2]) / 2
    def look(x, z): ui, vi = (mu + (x - mx) * size_).round().astype(int).clip(0, s.shape[1] - 1), (mv + (z - mz) * size_).round().astype(int).clip(0, s.shape[0] - 1); return img[vi, ui], s[vi, ui]
    # half a turn round it has the same outline: the paint at the rim tells which way the front points
    e = np.flatnonzero(free & (n[:, 1] > 0.22) & (n[:, 1] < 0.55)); e = e[:: max(1, len(e) // 20000)]
    def unlike(t): q, ok = look(mx + t * (p[e, 0] - mx), mz + t * (p[e, 2] - mz)); return np.where(ok, np.minimum(np.abs(q - c[e]).mean(1), 80), 80).mean()
    right, turned = unlike(1), unlike(-1); print(f'unlike the sides: {right:.0f} as it lies, {turned:.0f} turned round')
    if turned < 0.9 * right: sys.exit('top.png lies the wrong way round: its front has to point down')
    # then each part of the body is settled for itself: no drawing holds head and arms exactly where the sides have them
    d, trust = settle(p, n, c, free, limbs(glb, p), look, hi[1] - lo[1]); new, seen = look(p[:, 0] + d[:, 0], p[:, 2] + d[:, 1]); hit = seen & free
    # what the front drawing and the two slanted ones beside it see well stays as it is: brow, nose, toes, and the forehead up to its corners
    ahead = np.maximum(n[:, 2], (n[:, 2] + np.abs(n[:, 0])) * 0.7071 * (n[:, 2] > 0.2))
    W = np.clip((n[:, 1] - 0.45) / 0.25, 0, 1) * np.clip((0.6 - ahead) / 0.2, 0, 1) * hit * trust
    # right beside something that hangs over it (the head over the collar) the drawing shows that thing's edge and its shade: there the paint stays
    from scipy.ndimage import maximum_filter
    tall = hi[1] - lo[1]; beside = np.mean([maximum_filter(H, 2 * round(f * tall * k) + 1)[gz, gx] > p[:, 1] + 0.05 * tall for f in (0.012, 0.018, 0.024, 0.03, 0.036, 0.042)], 0); W *= 1 - beside
    # as bright as the paint it meets: compared where both are seen, in the ring between
    ring = (W > 0.05) & (W < 0.6)
    if ring.sum() > 500: new = new * (np.median(c[ring], 0) / np.maximum(np.median(new[ring], 0), 8)).clip(0.75, 1.33)
    # a color that occurs nowhere near on the sides is a mistake (a vest in the hair): there the nearest right one goes on
    from scipy.spatial import cKDTree
    rim = np.flatnonzero((n[:, 1] > 0.1) & (n[:, 1] < 0.45)); rim = rim[:: max(1, len(rim) // 60000)]; do = np.flatnonzero(W > 0.02); near = cKDTree(p[rim]).query(p[do], k=40, workers=2)[1]; far_ = np.zeros(len(do))
    for a in range(0, len(do), 50000): far_[a:a + 50000] = np.abs(c[rim[near[a:a + 50000]]] - new[do[a:a + 50000], None]).mean(2).min(1)
    bad = far_ > 30
    if bad.any() and not bad.all(): good = do[~bad]; new[do[bad]] = new[good[cKDTree(p[good]).query(p[do[bad]], workers=2)[1]]]
    print(f'{bad.mean():.0%} of it did not fit and was filled from beside')
    col[on] = c * (1 - W[:, None]) + new * W[:, None]; glb.put(ci, col, size); print(f'{(W > 0.5).mean():.0%} of the skin painted from above, {((n[:, 1] > 0.7) & ~hit).mean():.0%} looks up and lies under something')
    return W

if __name__ == '__main__':
    if len(sys.argv) < 4: sys.exit(__doc__)
    g = Glb(sys.argv[1]); lay(g, sys.argv[2], int(sys.argv[4]) if len(sys.argv) > 4 else 4096); g.save(sys.argv[3])
