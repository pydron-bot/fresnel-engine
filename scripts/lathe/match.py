"""Paints a head again from its eight drawings, so that they agree: no second end of a brow, no ghost of a hairline.

    python3 match.py MODEL.glb head.png OUT.glb

Eight drawings of one face never fit each other to the dot. Bloodlathe lays them over each other, and what lies beside itself shows twice. Here
the front is painted first. Each next drawing is then bent, a few millimeters and smoothly, until it lies on what is already there, and each
spot gets its fine detail from one drawing only; just brightness and tint run over softly. Eyes, ears, back of the head, neck and clothes keep
their paint: there nothing was double. And skin gets smooth: every painted freckle and pore had become a real dent.
Run it after the build and before top.py, above.py and face.py. Afterwards look with check.py."""
import io, sys
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates, maximum_filter, minimum_filter, zoom
from glb import Glb
from drawings import figures
from check import dots, place

def bend(A, B, ok, u, far=1.6, steps=3):
    """How far each dot of drawing B has to look beside itself to show what A shows there. From coarse to fine, and smooth everywhere.
    The coarse steps work on pictures of a third and half the size: they are blurred anyway."""
    D = None
    for z, blur, window, turns in ((3, 0.35, 1.8, 12), (2, 0.18, 1.1, 10), (1, 0.08, 0.7, 6))[:steps]:
        v = u / z; small = lambda a: gaussian_filter(a, z / 2.5)[::z, ::z] if z > 1 else a; on = ok[::z, ::z]; w_ = on.astype('f4'); h, w = on.shape
        def still(a): k = gaussian_filter(w_, 2.5 * v, truncate=2) + 1e-3; m = gaussian_filter(np.where(on, a, 0), 2.5 * v, truncate=2) / k; return np.where(on, a - m, 0).astype('f4')
        a, b = (gaussian_filter(still(small(x)), blur * v) for x in (A, B)); gy, gx = np.gradient(b); yy, xx = np.mgrid[:h, :w].astype('f4'); D = np.zeros((2, h, w), 'f4') if D is None else np.stack([zoom(x, (h / x.shape[0], w / x.shape[1]), order=1) for x in D]) * was / z; was = z
        s = lambda x: gaussian_filter(x * w_, window * v, truncate=2); k = s(w_)
        for _ in range(turns):
            at = (yy + D[0], xx + D[1]); bb, by, bx = (map_coordinates(x, at, order=1, mode='nearest') for x in (b, gy, gx)); t = np.where(on, a - bb, 0)
            yyy, xxx, yx, ty, tx = s(by * by), s(bx * bx), s(by * bx), s(by * t), s(bx * t); e = 1.5 + 0.02 * (yyy + xxx); d = (yyy + e) * (xxx + e) - yx * yx
            D = D + np.stack([((xxx + e) * ty - yx * tx) / d, ((yyy + e) * tx - yx * ty) / d])
            # smooth, and where nothing overlaps it runs out to nothing
            D = np.stack([s(x) / (k + 0.02) for x in D]).clip(-far * v, far * v)
    return D if was == 1 else np.stack([zoom(x, (ok.shape[0] / x.shape[0], ok.shape[1] / x.shape[1]), order=1) for x in D]) * was

def paint(m, sheet):
    mat = next(x for M in m.g['meshes'] if M['name'].startswith('body') for x in [M['primitives'][0]['material']]); t = m.g['textures'][m.g['materials'][mat]['pbrMetallicRoughness']['baseColorTexture']['index']]; src = t.get('source', t.get('extensions', {}).get('EXT_texture_webp', {}).get('source')); col = m.picture(src)
    D = dots(m, 0.0009); lo, hi = D[0].min(0), D[0].max(0); tall = hi[1] - lo[1]; mid = np.median(D[0][D[0][:, 1] > hi[1] - 0.05, 0]); head = lambda p: (p[:, 1] > hi[1] - 0.26 * tall / 1.8) & (np.abs(p[:, 0] - mid) < 0.13); D = [x[head(D[0])] for x in D]
    F = figures(sheet); s, fits = place(D, F, True); u = s / 100; h, w = F[0][0].shape; low = min(np.where(f.any(1))[0][-1] for f, _ in F)
    P, N = m.places(col.shape[0]); on = ~np.isnan(P[..., 0]); idx = np.flatnonzero(on.ravel()); idx = idx[head(P.reshape(-1, 3)[idx])]; p, n = P.reshape(-1, 3)[idx], N.reshape(-1, 3)[idx]; old = col.reshape(-1, 3)[idx].copy()
    brow = (p[:, 1] > hi[1] - 0.10 * tall / 1.8) & (p[:, 1] < hi[1] - 0.07 * tall / 1.8) & (np.abs(p[:, 0] - mid) < 0.03); ear = np.percentile(p[brow, 2], 98) - 0.088 * tall / 1.8; ahead = np.clip((p[:, 2] - ear) / 0.022, 0, 1); ahead = ahead * ahead * (3 - 2 * ahead)
    views, set_ = [], []
    for side, ((solid, drawn), (_, at)) in enumerate(zip(F, fits)):
        a = side * np.pi / 4; way, right = np.array([np.sin(a), 0, np.cos(a)]), np.array([np.cos(a), 0, -np.sin(a)]); xy = lambda q: (at[1] - q[:, 1] * s - 0.5, at[0] + q @ right * s - 0.5)
        y, x = xy(D[0]); i = (y.round().astype(int).clip(0, h - 1), x.round().astype(int).clip(0, w - 1)); front = np.full((h, w), -9.0); np.maximum.at(front, i, D[0] @ way); front = maximum_filter(front, 3)
        Y, X = xy(p); j = (Y.round().astype(int).clip(0, h - 1), X.round().astype(int).clip(0, w - 1)); facing = n @ way; seen = (p @ way > front[j] - 0.007 - 3 / s) & (facing > 0.12) & (Y < low - 1.0 * u)
        pink = maximum_filter((drawn[..., 0] > 150) & (drawn[..., 1] < 110) & (drawn[..., 2] > 130) & (drawn[..., 0] - drawn[..., 1] > 70), int(0.5 * u) | 1); good = minimum_filter(solid, int(0.25 * u) | 1) & ~pink
        # beyond its rim a drawing goes on in its last color, so that no backdrop gets in
        near = distance_transform_edt(~good, return_distances=False, return_indices=True); views.append(dict(img=drawn[tuple(near)], good=good, Y=Y, X=X, seen=seen, f=facing, j=j, rim=distance_transform_edt(good) / u))
    def shown(v, have, c):
        """What the spots `have` with their colors `c` look like in the dots of this drawing."""
        i = (v['Y'][have].round().astype(int).clip(0, h - 1), v['X'][have].round().astype(int).clip(0, w - 1)); A, k = np.zeros((h, w, 3)), np.zeros((h, w)); np.add.at(A, i, c); np.add.at(k, i, 1); ok = minimum_filter(maximum_filter(k > 0, 3), 3); return (A / np.maximum(k, 1)[..., None])[tuple(distance_transform_edt(k == 0, return_distances=False, return_indices=True))], ok
    tinted = lambda A, img, ok: img * np.median(A[ok] / (img[ok] + 4), 0).clip(0.75, 1.33)
    # the outline alone tells size and place only roughly. What looks straight at a side was painted from it, and lies right: nose on nose, lips on lips
    for side, v in enumerate(views):
        core = np.flatnonzero(v['seen'] & (v['f'] > (0.88 if side == 0 else 0.94))); A, ok = shown(v, core, old[core]); ok &= v['good']
        if ok.sum() < 500: continue
        E = bend(A.mean(-1).astype('f4'), tinted(A, v['img'], ok).mean(-1).astype('f4'), ok, u, 3, 2); yy, xx = np.nonzero(ok); G = np.stack([yy - h / 2, xx - w / 2, np.ones(len(yy))], 1) / [h, w, 1]; q = np.stack([v['Y'] - h / 2, v['X'] - w / 2, np.ones(len(p))], 1) / [h, w, 1]; keep = np.ones(len(yy), bool)
        for _ in range(4): L = np.linalg.lstsq(G[keep], E[:, ok].T[keep], rcond=None)[0]; miss = np.abs(G @ L - E[:, ok].T).max(1); keep = miss <= np.percentile(miss, 75)
        d = q @ L; set_.append(np.abs(d[core]).max() / u * 10); v['Y'], v['X'] = v['Y'] + d[:, 0], v['X'] + d[:, 1]
        if side == 0: v['to'] = core
    print('drawings set by', ', '.join(f'{x:.1f}' for x in set_), 'mm'); best, high, lowc, sumw = np.full(len(p), -1.0), np.zeros((len(p), 3), 'f4'), np.zeros((len(p), 3), 'f4'), np.zeros(len(p)); owner = np.full(len(p), -1); fine, sumf = np.zeros((len(p), 3)), np.zeros(len(p)); moved = []
    for side in (0, 1, 7, 2, 6):
        v = views[side]; img = v['img']; have = np.flatnonzero((sumw > 0) & v['seen']); D_ = np.zeros((2, h, w), 'f4')
        now = high + lowc / np.maximum(sumw, 1e-6)[:, None]
        if side == 0: have, now = v['to'], old
        if len(have) > 2000: A, ok = shown(v, have, now[have]); ok &= v['good']; img = tinted(A, img, ok); g = [gaussian_filter(np.where(ok, x.mean(-1), 0), 2.2 * u) + 1e-2 for x in (A, img)]; img = img * np.where(gaussian_filter(ok.astype('f4'), 2.2 * u) > 1e-3, g[0] / g[1], 1).clip(0.85, 1.2)[..., None]; D_ = bend(A.mean(-1).astype('f4'), img.mean(-1).astype('f4'), ok, u, 0.8 if side == 0 else 1.6); moved.append(np.percentile(np.hypot(*D_)[ok], 90) / u * 10)
        q = np.flatnonzero(v['seen']); y, x = v['Y'][q], v['X'][q]; dy, dx = (map_coordinates(D_[i], (y, x), order=1, mode='nearest') for i in (0, 1)); at = (y + dy * ahead[q], x + dx * ahead[q]); soft = np.stack([gaussian_filter(img[..., i], 0.9 * u) for i in range(3)], -1)
        full, smooth = (np.stack([map_coordinates(a[..., i], at, order=o, mode='nearest') for i in range(3)], -1) for a, o in ((img, 1), (soft, 1))); rim = map_coordinates(v['rim'], at, order=1, mode='nearest'); good = map_coordinates(v['good'].astype('f4'), at, order=1, mode='nearest') > 0.5
        # the front is worth a little more: nobody looks at an ear as at a mouth
        worth = v['f'][q] * (1.25 if side == 0 else 1) * np.clip(rim / 0.6, 0.15, 1); k = worth ** 4 * good; lowc[q] += smooth * k[:, None]; sumw[q] += k; win = good & (worth > best[q]); best[q[win]] = worth[win]; owner[q[win]] = side; k = worth ** 40 * good; fine[q] += (full - smooth) * k[:, None]; sumf[q] += k; high = fine / np.maximum(sumf, 1e-30)[:, None]
    new = high + lowc / np.maximum(sumw, 1e-6)[:, None]; print('drawings bent by up to', ', '.join(f'{x:.1f}' for x in moved), 'mm')
    # soft into the paint that stays: neck, eyes, what no side sees well
    M = np.zeros(on.size, 'f4'); M[idx[best > 0.3]] = 1; M = M.reshape(on.shape); M = gaussian_filter(M, 2) / (gaussian_filter(on.astype('f4'), 2) + 1e-3); M = np.clip(2 * M - 1, 0, 1); bottom = np.clip((p[:, 1] - (hi[1] - 0.235 * tall / 1.8)) / 0.02, 0, 1); k = (M.ravel()[idx] * bottom * ahead * (owner >= 0))[:, None]; col.reshape(-1, 3)[idx] = old * (1 - k) + new * k
    # the gaps between the patches take their neighbors' new color, or the old one shows along every seam
    def rims(a, good): d, i = distance_transform_edt(~good, return_indices=True); j = (d > 0) & (d < 8); a[j] = a[tuple(i)][j]; return a
    col = rims(col, minimum_filter(on, 3)); print(f'{(k > 0.5).mean():.0%} of the head painted again')
    # the relief came from the old paint, and has its ghosts. Skin needs little of it, hair keeps its own
    if 'normalTexture' in m.g['materials'][mat]:
        tn = m.g['textures'][m.g['materials'][mat]['normalTexture']['index']]; rs = tn.get('source', tn.get('extensions', {}).get('EXT_texture_webp', {}).get('source')); r = m.picture(rs); z = np.ix_(*[((np.arange(n) + 0.5) * m_ / n).astype(int) for n, m_ in zip(r.shape[:2], col.shape[:2])]); cheek = np.median(new[(owner == 0) & (views[0]['f'] > 0.8)], 0); body = on.ravel()
        # skin has the tint of the cheek, darker or lighter. Hair, beard and brows have another, or are much darker
        c = np.stack([gaussian_filter(col[..., i], 2) for i in range(3)], -1).reshape(-1, 3); hue = lambda a: a / (a.sum(-1, keepdims=True) + 20); like = np.clip((0.055 - np.abs(hue(c) - hue(cheek)).sum(-1)) / 0.02, 0, 1) * np.clip((c.mean(-1) / cheek.mean() - 0.38) / 0.12, 0, 1); where = np.zeros(body.size, 'f4'); where[idx] = 1; like = gaussian_filter((like * where).reshape(on.shape), 2)[z][..., None]; flat = np.array([127.5, 127.5, 255])
        # wrinkles are broad and stay, dents are small and go
        broad = np.stack([gaussian_filter(r[..., i], 2.2 * r.shape[0] / 1024) for i in range(3)], -1); calm = flat + (broad - flat) * 0.6; return src, col, rs, rims(r + (calm - r) * like, minimum_filter(on[z], 3))
    return src, col, None, None

def main(path, sheet, out):
    m = Glb(path); src, col, rs, r = paint(m, sheet)
    for i, a in ((src, col), (rs, r)):
        if i is None: continue
        if m.g['images'][i]['mimeType'] != 'image/webp': m.put(i, a, a.shape[0], 93); continue
        o = io.BytesIO(); Image.fromarray(a.clip(0, 255).astype('u1')).save(o, 'WEBP', quality=90); m.new[m.g['images'][i]['bufferView']] = o.getvalue()
    m.save(out)

if __name__ == '__main__':
    if len(sys.argv) != 4: sys.exit(__doc__)
    main(*sys.argv[1:])
