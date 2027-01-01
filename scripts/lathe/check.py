"""Does the finished model look like its drawings? Photographs it from the same eight sides, lays both over each other and marks what differs.

    python3 check.py MODEL.glb FOLDER [look.jpg]     FOLDER: the figure's, with source/head.png and source/body.png

Compares paint and fine detail. The head is always compared. The body only while the model still has its arms spread as in
the drawing, so before ours.py. The sheet has three rows for each drawing: drawing, model, and the model with the wrong spots in red.
WRONG is what spoils a model; then it ends with 1. "look at" is small or a matter of taste. The limits come from three people: one good, one with a
ghost of a hairline, one with a broken crown and sleeves cut short. The top of the head, which no side shows, is searched for black spots.
The drawings of a head may bend a little first, since no two agree; so a faint ghost of a hairline comes only as "look at": `match.py` is what removes it.
It does not judge how rough the skin is: the good one and the bad ones measured alike. A second end of a brow is often too small for it: look yourself."""
import io, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, distance_transform_edt, label, maximum_filter, minimum_filter, find_objects, map_coordinates
from glb import Glb
from drawings import NAMES, figures

def dots(m, step):
    """The skin as a cloud of dots, closer together than the dots of a picture: place, direction, paint, relief."""
    g = m.g; P, N, C, R, K = [], [], [], [], []; rng = np.random.default_rng(1); known = {}
    def image(t): i = g['textures'][t['index']]; i = i.get('source', i.get('extensions', {}).get('EXT_texture_webp', {}).get('source')); known.setdefault(i, None); known[i] = m.picture(i) if known[i] is None else known[i]; return known[i]
    for M in g['meshes']:
        if 'phone' in M['name'] or M['name'] in ('Card', 'middle') or 'middle' in M['name']: continue
        for p in M['primitives']:
            a = p['attributes']; v, n, uv, t = m.acc(a['POSITION']), m.acc(a['NORMAL']), m.acc(a['TEXCOORD_0']), m.acc(p['indices']).astype(int).reshape(-1, 3); mat = g['materials'][p['material']]
            # a dot for every half step in both directions, at least one
            e1, e2 = v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]; area = np.linalg.norm(np.cross(e1, e2), axis=1) / 2; many = np.ceil(area / (step * step) * 3.5).astype(int) + 1; k = np.repeat(np.arange(len(t)), many)
            r1, r2 = rng.random(len(k)), rng.random(len(k)); s = np.sqrt(r1); w = np.stack([1 - s, s * (1 - r2), s * r2], 1)[..., None]
            P.append((v[t[k]] * w).sum(1)); q = (n[t[k]] * w).sum(1); N.append(q / (np.linalg.norm(q, axis=1, keepdims=True) + 1e-9)); u = (uv[t[k]] * w).sum(1)
            def read(im): h, b = im.shape[:2]; return im[(u[:, 1] * h).astype(int).clip(0, h - 1), (u[:, 0] * b).astype(int).clip(0, b - 1)]
            C.append(read(image(mat['pbrMetallicRoughness']['baseColorTexture']))); r = read(image(mat['normalTexture'])) / 127.5 - 1 if 'normalTexture' in mat else np.tile([0, 0, 1.], (len(k), 1)); R.append(np.hypot(r[:, 0], r[:, 1])); K.append(np.full(len(k), 'eye' in M['name']))
    return [np.concatenate(x) for x in (P, N, C, R, K)]

def photo(D, side, scale, at, size):
    """One side, as the drawing has it: from so far away that nothing shrinks. Gives paint, where it is solid, how much the skin faces us, relief, eyes."""
    P, N, C, R, K = D; a = side * np.pi / 4; way = np.array([np.sin(a), 0, np.cos(a)]); right = np.array([np.cos(a), 0, -np.sin(a)]); h, w = size
    x, y, z = np.floor(at[0] + P @ right * scale).astype(int), np.floor(at[1] - P[:, 1] * scale).astype(int), P @ way; k = np.flatnonzero((x >= 0) & (x < w) & (y >= 0) & (y < h) & (N @ way > -0.1)); k = k[np.argsort(z[k], kind='stable')]
    c, r, f, e, s = np.zeros((h, w, 3), 'f4'), np.zeros((h, w), 'f4'), np.zeros((h, w), 'f4'), np.zeros((h, w), bool), np.zeros((h, w), bool); i = (y[k], x[k]); c[i], r[i], f[i], e[i], s[i] = C[k], R[k], (N @ way)[k], K[k], True
    # between the dots one sees what lies behind: the inside of the mouth, the far side. What lies farther behind its neighbors than a steep side does is such a gap
    d = np.full((h, w), -9.0, 'f4'); d[i] = z[k]; front = maximum_filter(d, 5); gap = (d < front - 0.008 - 4 / scale) & minimum_filter(maximum_filter(s, 5), 5); s = s & ~gap
    near = distance_transform_edt(~s, return_distances=False, return_indices=True); c, r, f, e = (q[tuple(near)] for q in (c, r, f, e)); return c, s | gap, f, r, e

def rim(s): ys, xs = np.where(s.any(1))[0], np.where(s.any(0))[0]; return ys[0], ys[-1] + 1, xs[0], xs[-1] + 1

def place(D, F, head):
    """One size for all eight drawings and one middle for each, so that the outlines cover each other best."""
    P = D[0]; h, w = F[0][0].shape; tops = [rim(s) for s, _ in F]; top = np.median([t[0] for t in tops]); ytop = P[:, 1].max()
    if not head: scales = [np.median([t[1] - t[0] for t in tops]) / np.ptp(P[:, 1])]
    else:
        # the drawn head is cut at the neck, nobody knows where: its width tells the size
        skull = P[P[:, 1] > ytop - 0.14]; wide = [np.ptp(skull @ np.array([np.cos(k * np.pi / 4), 0, -np.sin(k * np.pi / 4)])) for k in (0, 2)]; drawn = [np.ptp(np.where(F[k][0][int(top):int(top + 0.5 * h)].any(0))[0]) for k in (0, 2)]; scales = [np.mean([d / x for d, x in zip(drawn, wide)])]
    def fit(scale, side, near=None):
        s, _ = F[side]; a = side * np.pi / 4; u = P @ np.array([np.cos(a), 0, -np.sin(a)]); best = (-1, None); m = near or ((tops[side][2] + tops[side][3]) / 2 - (u[P[:, 1] > ytop - h / scale].min() + u[P[:, 1] > ytop - h / scale].max()) / 2 * scale, tops[side][0] + ytop * scale); reach = range(-6, 7, 3) if near is None else range(-2, 3)
        for dy in reach:
            for dx in reach:
                at = (m[0] + dx, m[1] + dy); q = shade(at, scale, side); low = tops[side][1] if head else h; o = q[:low]; d = s[:low]; v = (o & d).sum() / max((o | d).sum(), 1)
                if v > best[0]: best = (v, at)
        return best
    few = np.random.default_rng(2).permutation(len(P))[:45000]; Q = P[few]
    def shade(at, scale, side): a = side * np.pi / 4; x, y = ((at[0] + Q @ np.array([np.cos(a), 0, -np.sin(a)]) * scale) / 2).astype(int), ((at[1] - Q[:, 1] * scale) / 2).astype(int); o = np.zeros((h // 2 + 1, w // 2 + 1), bool); k = (x >= 0) & (y >= 0) & (x <= w // 2) & (y <= h // 2); o[y[k], x[k]] = True; o = minimum_filter(maximum_filter(o, 5), 5); return o.repeat(2, 0).repeat(2, 1)[:h, :w]
    tried = {s: [fit(s, k) for k in (0, 2, 6)] for s in scales[0] * np.array([0.9, 0.93, 0.96, 1, 1.04, 1.08, 1.12])}; s = max(tried, key=lambda q: sum(v for v, _ in tried[q])); tried = {q: [fit(q, k) for k in (0, 2, 6)] for q in s * np.array([0.98, 0.99, 1, 1.01, 1.02])}; s = max(tried, key=lambda q: sum(v for v, _ in tried[q]))
    return s, [fit(s, k, fit(s, k)[1]) for k in range(8)]

def compare(D, sheet, head, tall):
    F = figures(sheet); s, fits = place(D, F, head); rows, wrong, spots, bare = [], [], [], []; u = s * tall / 1.8 / 100 # dots for a centimeter on a person of 1.8 m
    for side, ((solid, drawn), (cover, at)) in enumerate(zip(F, fits)):
        c, o, f, r, eye = photo(D, side, s, at, solid.shape); y0, y1, x0, x1 = rim(solid); low = y1 - (5 * u if head else 0); ok = solid & o & (np.arange(len(o))[:, None] < low); q = np.arange(o.shape[1])
        if not head:
            ok &= np.arange(len(o))[:, None] > at[1] - (tall * 0.845) * s # the head has a sheet of its own
            ok &= np.abs(q - at[0]) < 0.37 * tall * s # hands are ready-made ones, not drawn
        pink = (drawn[..., 0] > 180) & (drawn[..., 1] < 90) & (drawn[..., 2] > 150); ok &= ~maximum_filter(pink | eye, int(2 * 0.8 * u) + 1)
        if head:
            # two drawings of one face differ by more than a centimeter here and there, and the model can follow only one. So the drawing may bend, smoothly.
            # A second brow, a hole or a missing sleeve can't be bent away
            from match import bend
            d = bend(c.mean(-1).astype('f4'), drawn.mean(-1).astype('f4'), ok, u, 1.6, 1); yy, xx = np.mgrid[:o.shape[0], :o.shape[1]]; at_ = (yy + d[0], xx + d[1]); ok &= map_coordinates((solid & ~maximum_filter(pink, 5)).astype('f4'), at_, order=1) > 0.95; drawn_, drawn = drawn, np.stack([map_coordinates(drawn[..., i], at_, order=1, mode='nearest') for i in range(3)], -1)
        else: drawn_ = drawn
        # brightness is a matter of light: both as bright as each other in a wide surrounding
        soft = lambda a, q: np.stack([gaussian_filter(np.where(ok, a[..., i], 0), q) for i in range(3)], -1) / (gaussian_filter(ok.astype('f4'), q)[..., None] + 1e-3)
        A, B = soft(drawn, 0.25 * u), soft(c, 0.25 * u); B = B * (soft(A, 4 * u).mean(-1, keepdims=True) + 8) / (soft(B, 4 * u).mean(-1, keepdims=True) + 8)
        # a little beside is no mistake: each dot may look for its like close by
        reach = max(1, round((0.6 if head else 2.2) * u)); gap = np.full(solid.shape, 1e9)
        for dy in range(-reach, reach + 1, max(1, reach // 3)):
            for dx in range(-reach, reach + 1, max(1, reach // 3)):
                if dx * dx + dy * dy <= reach * reach * 1.1: gap = np.minimum(gap, np.abs(np.roll(A, (dy, dx), (0, 1)) - B).mean(-1))
        # curls and knitting never lie dot on dot: where the drawing is lively, more may differ. But where it is lively and the model is flat, something is missing
        def lively(a, q): g = np.where(ok, a.mean(-1), 0); k = gaussian_filter(ok.astype('f4'), q) + 1e-3; m = gaussian_filter(g, q) / k; return np.sqrt(np.maximum(gaussian_filter(np.where(ok, (g - m) ** 2, 0), q) / k, 0))
        q = (0.8 if head else 2) * u; La, Lb = lively(drawn, q), lively(c, q); bad = ok & (gap > 24 + 0.55 * La) & (f > 0.25); flat = ok & (La > 7) & (Lb < 0.42 * La) & (f > 0.3); flat = minimum_filter(maximum_filter(flat, 3), 5)
        part, n = label(flat)
        for k, box in enumerate(find_objects(part)):
            size = (part[box] == k + 1).sum() / u / u
            if size >= (3 if head else 40): bare.append((size, (at[1] - (box[0].start + box[0].stop) / 2) / s * 100, ((box[1].start + box[1].stop) / 2 - at[0]) / s * 100, side))
            else: flat[box] &= part[box] != k + 1
        bad = maximum_filter(minimum_filter(bad, 2), 5); part, n = label(bad); mark = np.zeros(solid.shape, bool)
        for k, box in enumerate(find_objects(part)):
            size = (part[box] == k + 1).sum() / u / u
            if size < (1.2 if head else 20): continue
            mark[box] |= part[box] == k + 1; my, mx = (box[0].start + box[0].stop) / 2, (box[1].start + box[1].stop) / 2; spots.append((size, (at[1] - my) / s * 100, (mx - at[0]) / s * 100, side))
        mark |= flat; out = np.where(o[..., None], c, 120); seen = out.copy(); edge = mark & ~minimum_filter(mark, 3); seen[mark] = seen[mark] * 0.6 + np.array([255, 0, 0]) * 0.4; seen[edge] = (255, 0, 0); pad = int(1.5 * u); cut = (slice(max(0, y0 - pad), y1 + pad), slice(max(0, x0 - pad), x1 + pad)); rows.append([x[cut] for x in (drawn_, out, seen)])
    wrong += together(spots, head) + together(bare, head, 'without the detail of the drawing'); print(f"{'head' if head else 'body'}: covers its drawing by {min(v for v, _ in fits):.0%} to {max(v for v, _ in fits):.0%}"); return rows, wrong, min(v for v, _ in fits)

def together(spots, head, what='unlike the drawing'):
    """One fault is seen from two or three sides. Gives it once, with the side that shows it best."""
    spots = sorted(spots, reverse=True); out = []
    for z, high, across, side in spots:
        for o in out:
            if abs(o[1] - high) < (3 if head else 9) and min((o[3] - side) % 8, (side - o[3]) % 8) <= 1: o[4].add(side); break
        else: out.append([z, high, across, side, {side}])
    limit = (8 if 'without' in what else 7) if head else 100; return [(z / limit, f"{'head' if head else 'body'}, {NAMES[side]}: {z:.1f} square cm {what}, {high:.0f} cm above the ground, {abs(across):.0f} cm {'left' if across < 0 else 'right'} of the middle in the picture" + (f", seen from {len(all_)} sides" if len(all_) > 1 else '')) for z, high, across, side, all_ in out]

def crown(D, tall):
    """From straight above, which no side shows: black holes and hard shards."""
    P, N, C, R, K = D; k = (P[:, 1] > P[:, 1].max() - 0.06 * tall) & (N[:, 1] > 0.3) & ~K; s = 350; x, z = ((P[k, 0] - P[k, 0].min()) * s).astype(int), ((P[k, 2] - P[k, 2].min()) * s).astype(int); im, o = np.zeros((z.max() + 1, x.max() + 1, 3)), np.zeros((z.max() + 1, x.max() + 1), bool); i = np.argsort(P[k, 1], kind='stable'); im[z[i], x[i]] = C[k][i]; o[z[i], x[i]] = True
    g = im.mean(-1); mid = np.median(g[o]); near = gaussian_filter(np.where(o, g, mid), 6); hole = o & (near > 70) & (g < 0.3 * near); part, n = label(hole); rings = [maximum_filter(part == k + 1, 7) & (part == 0) & o for k in range(n)]; big = sum((part == k + 1).sum() / s / s * 1e4 > 0.15 and np.percentile(g[q], 25) > 60 for k, q in enumerate(rings) if q.any()); return im, [(9, f'top of the head: {big} black spots. Was above.py skipped?')] if big else []

def sheet(all_, top, path):
    bands = []
    for rows in all_:
        h = 300; line = [np.concatenate([np.asarray(Image.fromarray(r[k].clip(0, 255).astype('u1')).resize((max(1, round(r[k].shape[1] * h / r[k].shape[0])), h))) for r in rows], 1) for k in range(3)]; bands += line
    w = max(b.shape[1] for b in bands); im = Image.fromarray(np.concatenate([np.pad(b, ((0, 4), (0, w - b.shape[1]), (0, 0)), constant_values=255) for b in bands])); t = Image.fromarray(top.clip(0, 255).astype('u1')); t = t.resize((300, round(300 * t.height / t.width))); full = Image.new('RGB', (im.width + 310, im.height), 'white'); full.paste(im, (0, 0)); full.paste(t, (im.width + 5, 0)); full.save(path, quality=90)

def main(model, folder, look=None):
    m = Glb(model); D = dots(m, 0.0009); P = D[0]; lo, hi = P.min(0), P.max(0); tall = hi[1] - lo[1]; spread = (hi[0] - lo[0]) / tall > 0.75; wrong, rows = [], []
    src = lambda n: os.path.join(folder, 'source', n + '.png')
    if os.path.exists(src('head')): up = P[:, 1] > hi[1] - 0.26 * tall / 1.8 * 1.0; near = up & (np.abs(P[:, 0] - np.median(P[P[:, 1] > hi[1] - 0.05, 0])) < 0.13); r, w, _ = compare([x[near] for x in D], src('head'), True, tall); rows.append(r); wrong += w
    if spread: r, w, _ = compare([x[::5] for x in D], src('body'), False, tall); rows.append(r); wrong += w
    else: print('body: arms hang, so it is not compared. Check the file from before ours.py for that')
    im, w = crown(D, tall); wrong += w
    bad = [x for z, x in sorted(wrong, reverse=True) if z >= 1]; mind = [x for z, x in sorted(wrong, reverse=True) if z < 1]
    for x in bad: print('WRONG ', x)
    for x in mind[:6]: print('look at', x)
    if look: sheet(rows, im, look); print(look)
    print(('It looks like its drawings' if not bad else f'{len(bad)} places to mend') + (f', {len(mind)} small ones to look at.' if mind else '.')); return len(bad)

if __name__ == '__main__':
    if len(sys.argv) < 3: sys.exit(__doc__)
    sys.exit(1 if main(*sys.argv[1:4]) else 0)
