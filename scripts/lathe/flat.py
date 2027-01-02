"""Gives a whale or dolphin its tail fin. A fin that lies flat is a thin line in all eight views from the side, and a
carver makes a stump of it. So the body is drawn without it, and the fin alone on a sheet of its own: left from above,
right from below, the stem up.

    python3 scripts/lathe/flat.py IN.glb flukes.png OUT.glb [span=0.3] [droop=0.05] [thick=0.13] [root=0.05]
    python3 scripts/lathe/flat.py IN.glb tail-fin.png OUT.glb upright=1 [height=0.34] [thick=0.14] [embed=0.055]

span is how wide the fin is, as a share of the body's length (a humpback 0.33, a dolphin 0.24); droop how far its tips
hang, as a share of its width; thick how thick it is, as a share of its depth; root how far before the tail's tip it begins at least, as a
share of the body's length. With upright=1 (or --upright), builds a vertical YZ-plane caudal fin (e.g. a shark) from a
mirrored side-view sheet (left side with stump pointing right, right side with stump pointing left) using height, thick, and embed.
The fin is built as a real one is: round in front, thin behind. It grows out of the tail where the tail is as wide as the fin's stem, moves with the tail's
bones, and its paint goes into a strip below the body's own picture: no more materials and no more draw calls than before.
"""
import io, os, sys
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


def _upright_halves(path):
    """Left/right mirrored side-view fin sheets (stump pointing inward toward the sheet center)."""
    a = np.asarray(Image.open(path).convert('RGB'))
    mid = a.shape[1] // 2
    out = []
    for h in (a[:, :mid], a[:, mid:]):
        paint, part = moved(h, [20, 20, 20])
        on, n = label(part < 0.5)
        if not n:
            sys.exit(f'{path}: one half is empty. It needs the left side on the left and the right side on the right')
        on = binary_fill_holes(on == 1 + np.argmax(np.bincount(on.ravel())[1:]))
        inner = distance_transform_edt(on) > 2.5
        near = distance_transform_edt(~inner, return_distances=False, return_indices=True)
        out.append((paint[near[0], near[1]].astype('f4'), on))
    return out


def _outline_vertical(on, rows_y=48):
    """Upright fin rows from the left half (stump on right, trailing edge on left)."""
    ys = np.flatnonzero(on.any(1))
    x_min = np.array([np.flatnonzero(on[r])[0] for r in ys], dtype='f8')
    x_max = np.array([np.flatnonzero(on[r])[-1] for r in ys], dtype='f8')
    root_x = x_max.max()
    stem_mask = x_max >= root_x - max(4, 0.08 * (root_x - x_min.min()))
    cy_stem = float(np.median(ys[stem_mask]))
    x_min = gaussian_filter1d(x_min, 1.5, mode='nearest')
    x_max = gaussian_filter1d(x_max, 1.5, mode='nearest')
    y_samp = ys[0] + np.linspace(0.0, 1.0, rows_y + 1) * (ys[-1] - ys[0])
    return y_samp, np.interp(y_samp, ys, x_max), np.interp(y_samp, ys, x_min), cy_stem, float(root_x)


def apply_upright(src, sheet, dst, height_frac=0.34, thick_frac=0.14, embed_frac=0.055):
    """Attach a vertical YZ-plane caudal fin (e.g. shark) with airfoil thickness and tail-bone skinning."""
    rows_y, cols_z = 48, 10
    g = Glb(src); J = g.g
    mesh = next(m for m in J['meshes'] if m['name'] == 'body'); prim = mesh['primitives'][0]; attr = prim['attributes']
    pos, nor, uv = (g.acc(attr[k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0'))
    joints, weights = g.acc(attr['JOINTS_0']), g.acc(attr['WEIGHTS_0'])
    (left_img, on_l), (right_img, on_r) = _upright_halves(sheet)
    ys_l, xf, xr, cy_stem, root_x = _outline_vertical(on_l, rows_y)
    fin_px_h = ys_l[-1] - ys_l[0]
    body_len = float(np.ptp(pos[:, 2])); z_tip = float(pos[:, 2].min())
    cuts = np.linspace(z_tip, z_tip + 0.16 * body_len, 24)
    cx_list, cy_list, ok_z = [], [], []
    for zc in cuts:
        slab = pos[np.abs(pos[:, 2] - zc) < 0.012 * body_len]
        if len(slab) >= 4:
            cx_list.append(0.5 * (slab[:, 0].min() + slab[:, 0].max()))
            cy_list.append(0.5 * (slab[:, 1].min() + slab[:, 1].max()))
            ok_z.append(zc)
    px_fit, py_fit = np.polyfit(ok_z, cx_list, 1), np.polyfit(ok_z, cy_list, 1)
    H = height_frac * body_len; k = H / max(1.0, fin_px_h)
    z_attach = z_tip + embed_frac * body_len; y_attach = float(np.polyval(py_fit, z_attach))
    print(f'upright tail fin H={H:.3f}m, body_len={body_len:.3f}m, z_tip={z_tip:.3f}, z_attach={z_attach:.3f}, y_attach={y_attach:.3f}')

    s = (np.linspace(0.0, 1.0, cols_z + 1) ** 1.45)[None]
    x_grid = xf[:, None] * (1.0 - s) + xr[:, None] * s
    y_grid = np.repeat(ys_l[:, None], cols_z + 1, 1)
    chord = np.maximum(0.0, (xf - xr)[:, None])
    mid_chord = float(np.median(chord[(np.arange(rows_y + 1) > rows_y * 0.15) & (np.arange(rows_y + 1) < rows_y * 0.85)]))
    half_x = foil(s) * thick_frac * np.minimum(chord, 1.15 * mid_chord) * k * 0.5
    y_norm = (ys_l - ys_l[0]) / max(1.0, fin_px_h)
    tip_taper = np.clip(np.sin(np.pi * y_norm) ** 0.45, 0.0, 1.0)[:, None]
    half_x = half_x * (0.15 + 0.85 * tip_taper)
    y_span_col = np.array([np.ptp(np.flatnonzero(on_l[:, c])) if on_l[:, c].any() else 0 for c in range(int(root_x) + 1)])
    flare_cols = np.flatnonzero(y_span_col >= 0.28 * fin_px_h)
    z_base_x = float(flare_cols[-1]) if len(flare_cols) else root_x
    z_pos = z_attach - (z_base_x - x_grid) * k
    y_pos = y_attach + (cy_stem - y_grid) * k
    c_x = np.polyval(px_fit, np.clip(z_pos, z_tip, z_attach))

    bl = [np.flatnonzero(on_l.any(ax)) for ax in (0, 1)]
    P_list, U_list, F_list = [], [], []
    for side_sign, shift in ((-1.0, 0.0), (1.0, 0.5)):
        p = np.stack([c_x + side_sign * half_x, y_pos, z_pos], axis=-1)
        u_img = (x_grid - bl[0][0]) / max(1.0, bl[0][-1] - bl[0][0])
        if side_sign > 0:
            u_img = 1.0 - u_img
        v_img = (y_grid - bl[1][0]) / max(1.0, bl[1][-1] - bl[1][0])
        uv_h = np.stack([shift + 0.5 * (0.02 + 0.96 * u_img), 0.04 + 0.92 * v_img], axis=-1)
        base_i = len(P_list) * (rows_y + 1) * (cols_z + 1)
        P_list.append(p.reshape(-1, 3)); U_list.append(uv_h.reshape(-1, 2))
        i = (base_i + np.arange(rows_y)[:, None] * (cols_z + 1) + np.arange(cols_z)).ravel()
        r = cols_z + 1
        tris = np.concatenate([np.stack([i, i + 1, i + r], 1), np.stack([i + 1, i + r + 1, i + r], 1)])
        F_list.append(tris if side_sign > 0 else tris[:, ::-1])

    P, U, F = np.concatenate(P_list), np.concatenate(U_list), np.concatenate(F_list)
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    n_half = len(F) // 2
    if n[:n_half, 0].sum() > 0:
        F[:n_half] = F[:n_half, ::-1]
    if n[n_half:, 0].sum() < 0:
        F[n_half:] = F[n_half:, ::-1]
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    keep = np.linalg.norm(n, axis=1) > 1e-10 * H * H
    F, n = F[keep], n[keep]
    N = np.zeros_like(P)
    for c in range(3):
        np.add.at(N, F[:, c], n)
    same = np.unique(np.round(P / (1e-5 * H)).astype(int), axis=0, return_inverse=True)[1].ravel()
    S = np.zeros((same.max() + 1, 3)); np.add.at(S, same, N); N = S[same]
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12

    cl_pts = np.stack([np.polyval(px_fit, np.clip(P[:, 2], z_tip, z_attach)), np.polyval(py_fit, np.clip(P[:, 2], z_tip, z_attach)), np.clip(P[:, 2], z_tip, z_attach)], axis=1)
    who = cKDTree(pos).query(cl_pts)[1]
    mat = J['materials'][prim['material']]; ci, ni = g.sources(prim['material']); col = g.picture(ci); C = col.shape[0]
    near = (pos[:, 2] < z_attach + 0.08 * body_len) & (pos[:, 2] > z_tip)
    ref_px = col[(uv[near, 1] * C).astype(int).clip(0, C - 1), (uv[near, 0] * C).astype(int).clip(0, C - 1)]
    own_mask = on_l[:, int(root_x - 0.25 * (root_x - xr.min())):int(root_x)]
    gain = np.ones(3, dtype='f4')
    if len(ref_px) and own_mask.any():
        own_px = left_img[:, int(root_x - 0.25 * (root_x - xr.min())):int(root_x)][own_mask]
        if len(own_px):
            gain = np.clip(np.median(ref_px, 0) / np.maximum(np.median(own_px, 0), 8.0), 0.72, 1.35)

    def _strip(w, h):
        out = np.zeros((h, w, 3), 'f4')
        for j, (img, mask) in enumerate(((left_img, on_l), (right_img, on_r))):
            b = [np.flatnonzero(mask.any(ax)) for ax in (0, 1)]
            lo, hi = (b[0][0], b[1][0]), (b[0][-1], b[1][-1])
            mx, my = (hi[0] - lo[0]) * 0.02 / 0.96, (hi[1] - lo[1]) * 0.04 / 0.92
            part = Image.fromarray(np.clip(img * gain, 0, 255).astype('u1')).resize(
                (w // 2, h), Image.LANCZOS,
                box=(max(0, lo[0] - mx), max(0, lo[1] - my), min(img.shape[1], hi[0] + mx), min(img.shape[0], hi[1] + my)),
            )
            out[:, j * (w // 2):(j + 1) * (w // 2)] = np.asarray(part)
        return out

    others = {t['index'] for m in J['materials'] if m['pbrMetallicRoughness']['baseColorTexture'] != mat['pbrMetallicRoughness']['baseColorTexture'] for t in [*m['pbrMetallicRoughness'].values(), *m.values()] if isinstance(t, dict) and 'index' in t}
    taken = {J['textures'][t]['source'] for t in others}; ours = [i for i in range(len(J['images'])) if i not in taken]
    for i in ours:
        a = g.picture(i); h, w = a.shape[:2]; e = w // 4
        if i == ci: new = _strip(w, e)
        elif i == ni: new = np.broadcast_to(np.float32([128, 128, 255]), (e, w, 3))
        else: mm = np.round(uv[near] * (w - 1)).astype(int).clip(0, w - 1); new = np.broadcast_to(np.median(a[mm[:, 1], mm[:, 0]], 0), (e, w, 3))
        o = io.BytesIO(); Image.fromarray(np.concatenate([a, new]).clip(0, 255).astype('u1')).save(o, 'JPEG', quality=92, subsampling=0); J['images'][i]['mimeType'] = 'image/jpeg'; g.new[J['images'][i]['bufferView']] = o.getvalue()
    share = 0.8
    for m in J['meshes']:
        for q in m['primitives']:
            if J['materials'][q['material']]['pbrMetallicRoughness']['baseColorTexture'] == mat['pbrMetallicRoughness']['baseColorTexture'] and q is not prim:
                put_back(g, q, TEXCOORD_0=g.acc(q['attributes']['TEXCOORD_0']) * (1, share))
    U[:, 1] = share + (1.0 - share) * U[:, 1]
    old = g.acc(prim['indices']).astype('u4').ravel()
    put_back(g, prim, POSITION=np.concatenate([pos, P]), NORMAL=np.concatenate([nor, N]), TEXCOORD_0=np.concatenate([uv * (1, share), U]), JOINTS_0=np.concatenate([joints, joints[who]]), WEIGHTS_0=np.concatenate([weights, weights[who]]))
    idx = np.concatenate([old, (F + len(pos)).ravel()]).astype('u4'); prim['indices'] = add(g, idx, 'u4', 'SCALAR', 5125, target=34963)
    print(f'added {len(F)} upright tail fin triangles'); g.save(dst)


def main():
    raw = [a for a in sys.argv[1:] if a != '--upright']
    upright_flag = '--upright' in sys.argv[1:]
    if len(raw) < 3: sys.exit(__doc__)
    src, sheet, dst = raw[0:3]; said = dict(a.split('=') for a in raw[3:])
    if not os.path.exists(src): sys.exit(f'Input model not found: {src}')
    if not os.path.exists(sheet): sys.exit(f'Fin drawing not found: {sheet}')
    if upright_flag or said.get('upright', '0') in ('1', 'true', 'yes'):
        apply_upright(src, sheet, dst, float(said.get('height', 0.34)), float(said.get('thick', 0.14)), float(said.get('embed', 0.055)))
        return
    span, droop, thick = (float(said.get(k, v)) for k, v in (('span', 0.3), ('droop', 0.05), ('thick', 0.13)))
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
