"""Gives a whale or dolphin its tail fin. A fin that lies flat is a thin line in all eight views from the side, and a
carver makes a stump of it. So the body is drawn without it, and the fin alone on a sheet of its own: left from above,
right from below, the stem up.

    python3 scripts/lathe/flat.py IN.glb flukes.png OUT.glb [span=0.3] [droop=0.05] [thick=0.13] [root=0.05]

span is how wide the fin is, as a share of the body's length (a humpback 0.33, a dolphin 0.24); droop how far its tips
hang, as a share of its width; thick how thick it is, as a share of its depth; root how far before the tail's tip it begins at least, as a
share of the body's length. The fin is built as a real one is: round
in front, thin behind. It grows out of the tail where the tail is as wide as the fin's stem, moves with the tail's
bones, and its paint goes into a strip below the body's own picture: no more materials and no more draw calls than before.
"""
import io, sys
import numpy as np
from PIL import Image
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter1d, label
from scipy.spatial import cKDTree
from glb import Glb
from backdrop import moved

COLUMNS, ROWS = 44, 9


def halves(path):
    """The two fins of the sheet: paint carried a little past the outline, and where each is."""
    a = np.asarray(Image.open(path).convert('RGB')); mid = a.shape[1] // 2; out = []
    for h in (a[:, :mid], a[:, mid:]):
        paint, part = moved(h, [20, 20, 20]); on, n = label(part < 0.5)
        if not n: sys.exit(f'{path}: one half is empty. It needs the fin from above on the left and from below on the right')
        on = binary_fill_holes(on == 1 + np.argmax(np.bincount(on.ravel())[1:])); inner = distance_transform_edt(on) > 2.5
        near = distance_transform_edt(~inner, return_distances=False, return_indices=True)
        out.append((paint[near[0], near[1]].astype('f4'), on))
    return out


def outline(on):
    """Front and rear edge of the fin for columns that lie closer where the edge is steep, in dots of the picture."""
    xs = np.flatnonzero(on.any(0)); front = on[:, xs].argmax(0).astype('f8'); rear = on.shape[0] - 1.0 - on[::-1, xs].argmax(0)
    front, rear = gaussian_filter1d(front, 1.5, mode='nearest'), gaussian_filter1d(rear, 1.5, mode='nearest')
    way = np.concatenate([[0], np.cumsum(np.hypot(1, np.diff(front)))]); at = np.interp(np.linspace(0, way[-1], COLUMNS + 1), way, np.arange(len(xs)))
    return np.interp(at, np.arange(len(xs)), xs), np.interp(at, np.arange(len(xs)), front), np.interp(at, np.arange(len(xs)), rear)


def foil(s):
    """Half the thickness of a wing at s from its front (0) to its rear (1), 0.5 at the thickest."""
    return 5 * (0.2969 * np.sqrt(s) - 0.1260 * s - 0.3516 * s**2 + 0.2843 * s**3 - 0.1036 * s**4)


KIND = {'POSITION': ('f4', 'VEC3', 5126), 'NORMAL': ('f4', 'VEC3', 5126), 'TEXCOORD_0': ('f4', 'VEC2', 5126), 'JOINTS_0': ('u1', 'VEC4', 5121), 'WEIGHTS_0': ('u1', 'VEC4', 5121)}


def add(g, a, t, shape, code, target=34962, **more):
    """One more list of numbers in the file, and its number."""
    J = g.g; J['bufferViews'].append({'buffer': 0, 'byteOffset': 0, 'byteLength': a.nbytes, 'target': target}); g.new[len(J['bufferViews']) - 1] = a.astype(t).tobytes()
    J['accessors'].append({'bufferView': len(J['bufferViews']) - 1, 'componentType': code, 'count': len(a), 'type': shape, **more}); return len(J['accessors']) - 1


def put_back(g, prim, **lists):
    """Gives a mesh new places, normals, paint places or weights, in the same layout as before."""
    for name, a in lists.items():
        t, shape, code = KIND[name]; a = np.ascontiguousarray((a * 255 if name == 'WEIGHTS_0' else a)); a = (a.round() if t == 'u1' else a).astype(t)
        more = {'normalized': True} if name == 'WEIGHTS_0' else {'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if name == 'POSITION' else {}; prim['attributes'][name] = add(g, a, t, shape, code, **more)


def main():
    if len(sys.argv) < 4: sys.exit(__doc__)
    src, sheet, dst = sys.argv[1:4]; said = dict(a.split('=') for a in sys.argv[4:]); span, droop, thick = (float(said.get(k, v)) for k, v in (('span', 0.3), ('droop', 0.05), ('thick', 0.13)))
    g = Glb(src); J = g.g; mesh = next(m for m in J['meshes'] if m['name'] == 'body'); prim = mesh['primitives'][0]; attr = prim['attributes']
    pos, nor, uv = (g.acc(attr[k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0')); joints, weights = g.acc(attr['JOINTS_0']), g.acc(attr['WEIGHTS_0'])
    (top, on), (below, on2) = halves(sheet); x, front, rear = outline(on); wide = x[-1] - x[0]
    # the head looks along +z, so the tail's tip is the lowest z
    tip, long = pos[:, 2].min(), np.ptp(pos[:, 2]); W = span * long; k = W / wide
    stem_rows = np.flatnonzero(on.any(1))[:max(3, int(0.05 * wide))]; stem = np.median([np.ptp(np.flatnonzero(on[r])) for r in stem_rows[len(stem_rows) // 2:]]) * k; cx = np.median([np.flatnonzero(on[r]).mean() for r in stem_rows])
    cuts = np.linspace(tip, tip + 0.3 * long, 60); slab = [pos[np.abs(pos[:, 2] - z) < 0.008 * long] for z in cuts]
    half = np.array([np.ptp(s[:, 0]) / 2 if len(s) > 3 else 0 for s in slab]); mid = np.array([[(s[:, a].min() + s[:, a].max()) / 2 if len(s) else np.nan for a in (0, 1)] for s in slab])
    at = max(int(np.argmax(half >= 0.55 * stem)), int(np.argmax(cuts >= tip + float(said.get('root', 0.05)) * long))); z0 = cuts[at]; good = ~np.isnan(mid[:, 0]) & (cuts < tip + 0.12 * long); line = [np.polyfit(cuts[good], mid[good, a], 1) for a in (0, 1)]
    print(f'the fin is {W:.2f} m wide, its stem {stem:.2f} m. It grows out of the tail {z0 - tip:.2f} m before the tip')
    # a net of columns across and rows from front to rear, closer at the front where it is round
    s = (np.linspace(0, 1, ROWS + 1) ** 1.6)[None]; d = front[:, None] * (1 - s) + rear[:, None] * s; depth = (rear - front)[:, None]; X = np.repeat(x[:, None], ROWS + 1, 1)
    side = np.abs(x - cx)[:, None] / (wide / 2); body_depth = np.median(depth[(side[:, 0] > 0.25) & (side[:, 0] < 0.6)])
    # the middle is deep because of the stem, not because the fin is thicker there
    high = foil(s) * thick * np.minimum(depth, 1.15 * body_depth) * k; z = z0 - (d - front.min()) * k; px = (X - cx) * k
    flat = lambda a, v: np.polyval(line[a], v); centre = np.stack([flat(0, z), flat(1, z)], -1); hang = -droop * W * side ** 2
    faces, P, U = [], [], []
    for up, img, mask, shift in ((1, top, on, 0.0), (-1, below, on2, 0.5)):
        p = np.stack([centre[..., 0] + px, centre[..., 1] + hang + up * high, z], -1); b = [np.flatnonzero(mask.any(ax)) for ax in (0, 1)]; f = [np.flatnonzero(on.any(ax)) for ax in (0, 1)]
        # the drawing from below may lie a few dots elsewhere: both outlines are laid on each other. Seen from below left is right
        u = (X - f[0][0]) / np.ptp(f[0]); u = 1 - u if up < 0 else u; v = (d - f[1][0]) / np.ptp(f[1]); base = len(P) * p.shape[0] * p.shape[1]; P.append(p.reshape(-1, 3)); U.append(np.stack([shift + 0.5 * (0.02 + 0.96 * u), 0.04 + 0.92 * v], -1).reshape(-1, 2))
        i = base + np.arange(COLUMNS)[:, None] * (ROWS + 1) + np.arange(ROWS); i = i.ravel(); r = ROWS + 1; t = np.concatenate([np.stack([i, i + 1, i + r], 1), np.stack([i + 1, i + r + 1, i + r], 1)]); faces.append(t if up < 0 else t[:, ::-1])
    P, U, F = np.concatenate(P), np.concatenate(U), np.concatenate(faces)
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    if n[: len(F) // 2, 1].sum() < 0: F = F[:, ::-1]; n = -n
    F = F[np.linalg.norm(n, axis=1) > 1e-10 * W * W]; n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); N = np.zeros_like(P)
    for c in range(3): np.add.at(N, F[:, c], n)
    # both halves share one edge: there the light goes round it, without a crease
    same = np.unique(np.round(P / (1e-5 * W)).astype(int), axis=0, return_inverse=True)[1].ravel(); S = np.zeros((same.max() + 1, 3)); np.add.at(S, same, N); N = S[same]; N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    # it swings as the middle of the tail does at that place: across its width nothing bends
    line_ = np.stack([np.polyval(line[0], P[:, 2]), np.polyval(line[1], P[:, 2]), P[:, 2]], 1); who = cKDTree(pos).query(line_)[1]
    # its colors begin as the tail's end does
    pic = lambda i: g.picture(i); mat = J['materials'][prim['material']]; ci, ni = g.sources(prim['material']); col = pic(ci); C = col.shape[0]
    dots = lambda w: col[(uv[w, 1] * C).astype(int).clip(0, C - 1), (uv[w, 0] * C).astype(int).clip(0, C - 1)]
    near = (pos[:, 2] < z0 + 0.06 * long) & (pos[:, 2] > tip + 0.3 * (z0 - tip)) & (nor[:, 1] > 0.3); ys = np.flatnonzero(on.any(1)); own = top[ys[0]: ys[0] + int(0.3 * len(ys))][on[ys[0]: ys[0] + int(0.3 * len(ys))]]; gain = (np.median(dots(near), 0) / np.maximum(np.median(own, 0), 6)).clip(0.5, 2)
    print('tail', np.median(dots(near), 0).round(), 'fin', np.median(own, 0).round())
    def strip(w, h):
        a = np.zeros((h, w, 3), 'f4')
        for j, (img, mask) in enumerate(((top, on), (below, on2))):
            b = [np.flatnonzero(mask.any(ax)) for ax in (0, 1)]; lo, hi = (b[0][0], b[1][0]), (b[0][-1], b[1][-1]); mx, my = (hi[0] - lo[0]) * 0.02 / 0.96, (hi[1] - lo[1]) * 0.04 / 0.92
            light = img.mean(-1, keepdims=True); c = img * (1 + (gain - 1) * np.clip(1.25 - light / 180, 0, 1))
            part = Image.fromarray(c.clip(0, 255).astype('u1')).resize((w // 2, h), Image.LANCZOS, box=(max(0, lo[0] - mx), max(0, lo[1] - my), min(img.shape[1], hi[0] + mx), min(img.shape[0], hi[1] + my))); a[:, j * (w // 2): j * (w // 2) + w // 2] = np.asarray(part)
        return a
    others = {t['index'] for m in J['materials'] if m['pbrMetallicRoughness']['baseColorTexture'] != mat['pbrMetallicRoughness']['baseColorTexture'] for t in [*m['pbrMetallicRoughness'].values(), *m.values()] if isinstance(t, dict) and 'index' in t}
    taken = {J['textures'][t]['source'] for t in others}; ours = [i for i in range(len(J['images'])) if i not in taken]
    for i in ours:
        a = pic(i); h, w = a.shape[:2]; e = w // 4
        if i == ci: new = strip(w, e)
        elif i == ni: new = np.broadcast_to(np.float32([128, 128, 255]), (e, w, 3))
        else: m = np.round(uv[near] * (w - 1)).astype(int).clip(0, w - 1); new = np.broadcast_to(np.median(a[m[:, 1], m[:, 0]], 0), (e, w, 3))
        o = io.BytesIO(); Image.fromarray(np.concatenate([a, new]).clip(0, 255).astype('u1')).save(o, 'JPEG', quality=92, subsampling=0); J['images'][i]['mimeType'] = 'image/jpeg'; g.new[J['images'][i]['bufferView']] = o.getvalue()
    share = 0.8
    for m in J['meshes']:
        for q in m['primitives']:
            if J['materials'][q['material']]['pbrMetallicRoughness']['baseColorTexture'] == mat['pbrMetallicRoughness']['baseColorTexture'] and q is not prim: put_back(g, q, TEXCOORD_0=g.acc(q['attributes']['TEXCOORD_0']) * (1, share))
    U[:, 1] = share + (1 - share) * U[:, 1]
    old = g.acc(prim['indices']).astype('u4').ravel()
    put_back(g, prim, POSITION=np.concatenate([pos, P]), NORMAL=np.concatenate([nor, N]), TEXCOORD_0=np.concatenate([uv * (1, share), U]), JOINTS_0=np.concatenate([joints, joints[who]]), WEIGHTS_0=np.concatenate([weights, weights[who]]))
    idx = np.concatenate([old, (F + len(pos)).ravel()]).astype('u4'); prim['indices'] = add(g, idx, 'u4', 'SCALAR', 5125, target=34963)
    print(f'{len(F)} triangles for the fin'); g.save(dst)


if __name__ == '__main__':
    main()
