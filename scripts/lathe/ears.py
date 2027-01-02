"""Gives a hoofed animal or rabbit its ears from a sheet of one ear alone.

Thin protruding ears tear or shred when carved inside the 8-view head turnaround (spin).
So the head is drawn bald/earless, and one ear is drawn alone on a 4-view sheet
(left-to-right: front inner dish, side profile, solid back, inner 3/4 view — flat base at bottom).

    python3 scripts/lathe/ears.py IN.glb ear.png OUT.glb [len=0.16] [splay=38] [tilt=16] [yaw=26] [embed=0.022] [back=0.03] [side=0.045] [lift=0.0] [gain=1.0] [share=0.82]

- len:    ear length from base to tip in metres (default 0.16 m for a white-tailed doe).
- splay:  outward roll angle from vertical, degrees (default 38).
- tilt:   backward pitch angle from vertical, degrees (default 16).
- yaw:    outward turn of the inner dish around vertical, degrees (default 26).
- embed:  how far the base sinks inside the skull surface, metres (default 0.022).
- back:   offset backward from the top-of-skull anchor, metres (default 0.03).
- side:   lateral half-spacing from midline X=0, metres (auto-clamped to skull width if <= 0).
- lift:   extra vertical shift relative to crown, metres (default 0.0).
- share:  portion of existing atlas height kept for the body/head (default 0.82; ear strip uses 1-share).

The mesh is a watertight cupped loft built from the front silhouette, side thickness/curve profile,
and back paint. Both ears are mirrored cleanly, weighted to the Head bone at the anchor, and packed
into a bottom strip of the body's existing texture — zero extra materials and zero extra draw calls.
"""
import io
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter1d, label
from scipy.spatial import cKDTree
from glb import Glb
from backdrop import moved

ROWS = 28
COLS = 20
KIND = {
    'POSITION': ('f4', 'VEC3', 5126),
    'NORMAL': ('f4', 'VEC3', 5126),
    'TEXCOORD_0': ('f4', 'VEC2', 5126),
    'JOINTS_0': ('u1', 'VEC4', 5121),
    'WEIGHTS_0': ('u1', 'VEC4', 5121),
}


def add(g, a, t, shape, code, target=34962, **more):
    J = g.g
    J['bufferViews'].append({'buffer': 0, 'byteOffset': 0, 'byteLength': a.nbytes, 'target': target})
    g.new[len(J['bufferViews']) - 1] = a.astype(t).tobytes()
    J['accessors'].append({
        'bufferView': len(J['bufferViews']) - 1,
        'componentType': code,
        'count': len(a),
        'type': shape,
        **more,
    })
    return len(J['accessors']) - 1


def put_back(g, prim, **lists):
    for name, a in lists.items():
        t, shape, code = KIND[name]
        arr = np.ascontiguousarray(a * 255 if name == 'WEIGHTS_0' else a)
        arr = (arr.round() if t == 'u1' else arr).astype(t)
        more = (
            {'normalized': True}
            if name == 'WEIGHTS_0'
            else {'min': arr.min(0).tolist(), 'max': arr.max(0).tolist()}
            if name == 'POSITION'
            else {}
        )
        prim['attributes'][name] = add(g, arr, t, shape, code, **more)


def segment_quarter(rgb_crop, name):
    """Return (dilated_paint, largest_component_mask) for one quarter of the ear sheet."""
    paint, part = moved(rgb_crop, [20, 20, 20])
    raw = part < 0.5
    on, n = label(raw)
    if not n:
        sys.exit(f'ear sheet quarter {name!r} is empty')
    counts = np.bincount(on.ravel())[1:]
    keep = 1 + int(np.argmax(counts))
    mask = binary_fill_holes(on == keep)
    # Bleed interior paint outward so Lanczos resizing & UV borders never grab backdrop blue.
    inner = distance_transform_edt(mask) > 2.5
    if not inner.any():
        inner = mask
    near = distance_transform_edt(~inner, return_distances=False, return_indices=True)
    return paint[near[0], near[1]].astype('f4'), mask


def profile_from_mask(mask, rows=ROWS):
    """Measure horizontal span (lo, hi) across rows from base (v=0) to tip (v=1)."""
    ys = np.flatnonzero(mask.any(1))
    y_bot, y_top = int(ys[-1]), int(ys[0])
    h = max(1, y_bot - y_top)
    # Denser spacing near the rounded tip so the apex never clips flat.
    t_lin = np.linspace(0.0, 1.0, rows)
    v = 1.0 - (1.0 - t_lin) ** 1.25
    lo = np.zeros(rows, 'f8')
    hi = np.zeros(rows, 'f8')
    for i, vi in enumerate(v):
        yy = int(np.clip(round(y_bot - vi * h), y_top, y_bot))
        xs = np.flatnonzero(mask[yy])
        if len(xs) == 0:
            lo[i] = lo[i - 1] if i > 0 else mask.shape[1] * 0.5
            hi[i] = hi[i - 1] if i > 0 else mask.shape[1] * 0.5
        else:
            lo[i] = float(xs[0])
            hi[i] = float(xs[-1])
    # Slightly round the very tip span to zero so both sides close cleanly.
    lo = gaussian_filter1d(lo, 1.1, mode='nearest')
    hi = gaussian_filter1d(hi, 1.1, mode='nearest')
    span = np.maximum(hi - lo, 0.0)
    mid = 0.5 * (lo + hi)
    span[-1] = max(0.0, min(span[-1], span[-2] * 0.15))
    return v, mid, span, (y_top, y_bot)


def find_head_skull(pos, joints, weights, joint_names):
    """Locate the earless skull crown center, forward direction (+Z expected), and width."""
    head_idx = [i for i, n in enumerate(joint_names) if 'head' in n.lower() and 'end' not in n.lower()]
    if head_idx:
        # Restrict to vertices significantly weighted to any Head joint.
        w_head = np.zeros(len(pos), 'f8')
        for hi in head_idx:
            w_head += np.where(joints == hi, weights, 0.0).sum(1)
        cand = pos[w_head > 0.35]
        cand_idx = np.flatnonzero(w_head > 0.35)
    else:
        cand = pos
        cand_idx = np.arange(len(pos))
    if len(cand) < 20:
        cand = pos[pos[:, 1] > np.percentile(pos[:, 1], 88)]
        cand_idx = np.flatnonzero(pos[:, 1] > np.percentile(pos[:, 1], 88))

    # Separate cranium (rear half of head along Z) from muzzle (front half).
    y_hi = cand[:, 1].max()
    y_lo = np.percentile(cand[:, 1], 5)
    head_h = max(0.05, y_hi - y_lo)
    # Upper-rear region = cranium dome.
    top_slice = cand[cand[:, 1] > y_hi - 0.38 * head_h]
    z_mid = np.median(top_slice[:, 2])
    cranium = top_slice[top_slice[:, 2] <= z_mid + 0.04]
    if len(cranium) < 12:
        cranium = top_slice
    crown_y = float(cranium[:, 1].max())
    skull_x_half = float(np.percentile(np.abs(cranium[:, 0]), 92))
    skull_z = float(np.median(cranium[:, 2]))
    return {
        'crown_y': crown_y,
        'skull_z': skull_z,
        'skull_x_half': skull_x_half,
        'head_h': head_h,
        'y_hi': float(y_hi),
        'z_min': float(cand[:, 2].min()),
        'z_max': float(cand[:, 2].max()),
        'cand_idx': cand_idx,
        'head_joint': head_idx[0] if head_idx else -1,
    }


def build_single_ear_local(v, w_norm, cx_norm, f_mid0_off, t_norm, cz_norm, ear_len, front_box, back_box):
    """Build one watertight cupped ear in local space: +Y base->tip, +X width, +Z inner dish facing forward."""
    # Ensure base thickness is sturdy and tip converges cleanly.
    u_lin = np.linspace(-1.0, 1.0, COLS)
    # Cos spacing packs extra columns around the rounded rim edges (-1 and +1).
    u = np.sin(u_lin * (np.pi * 0.5))

    def build_uv(x_norm, v_arr, box, shape):
        x0, y0, x1, y1 = box
        # Map x_norm in [-1..+1] across the slice box width and v in [0..1] bottom->top.
        # Note PIL/image v increases downward: v=0 is bottom (y1), v=1 is top (y0).
        u_px = x0 + 0.5 * (x_norm + 1.0) * (x1 - x0)
        v_px = y1 - v_arr * (y1 - y0)
        return np.stack([
            np.clip(u_px / max(1.0, shape[1]), 0.01, 0.99),
            np.clip(v_px / max(1.0, shape[0]), 0.01, 0.99),
        ], -1)

    P_inner = np.zeros((ROWS, COLS, 3), 'f8')
    P_back = np.zeros((ROWS, COLS, 3), 'f8')
    UV_inner = np.zeros((ROWS, COLS, 2), 'f8')
    UV_back = np.zeros((ROWS, COLS, 2), 'f8')

    # Cross-section shapes:
    # Back: plump rounded convex shell.
    # Inner: concave cupped dish inside the lip, leaving >= 0.28 * t wall thickness.
    edge_env = np.power(np.maximum(0.0, 1.0 - u * u), 0.45)
    # Lip curve meets cleanly at |u|=1.
    cup_r = np.abs(u)
    cup_depth = np.maximum(0.0, 1.0 - (cup_r / 0.86) ** 2)

    fx0, fy0, fx1, fy1 = front_box
    f_w_max = max(1.0, fx1 - fx0)
    bx0, by0, bx1, by1 = back_box
    b_w_max = max(1.0, bx1 - bx0)

    for i in range(ROWS):
        vi = float(v[i])
        y = vi * ear_len
        half_w = 0.5 * w_norm[i] * ear_len
        x_mid = cx_norm[i] * ear_len
        thick = t_norm[i] * ear_len
        z_mid = cz_norm[i] * ear_len

        # Cup deepens across the lower-mid two thirds of the ear, tapering off at base & apex.
        cup_v = float(np.sin(np.clip((vi - 0.05) / 0.90, 0.0, 1.0) * np.pi)) ** 0.75
        cup_v *= float(np.clip((vi - 0.02) / 0.14, 0.0, 1.0))

        # Half thickness of the shell wall so thin tips never self-intersect.
        half_t = 0.5 * max(thick, 0.008 * ear_len * (1.0 - 0.6 * vi))
        x = x_mid + u * half_w

        # Outer/back dome faces -Z; inner rim faces +Z.
        z_back = z_mid - half_t * edge_env
        z_lip = z_mid + half_t * 0.55 * edge_env
        # Inner cavity scoops backward toward the back wall (keeping min 0.30*thick wall!).
        scoop = (z_lip - z_back) * 0.68 * cup_depth * cup_v
        z_in = np.maximum(z_back + 0.004 * ear_len + 0.25 * (z_lip - z_back), z_lip - scoop)
        # Force rims (|u|=1) to meet smoothly at z_mid.
        z_in[0] = z_mid
        z_in[-1] = z_mid
        z_back[0] = z_mid
        z_back[-1] = z_mid

        # Make very tip meet at a smooth single apex point.
        if i == ROWS - 1:
            z_in[:] = z_mid
            z_back[:] = z_mid
            x[:] = x_mid

        P_inner[i] = np.stack([x, np.full(COLS, y), z_in], -1)
        P_back[i] = np.stack([x, np.full(COLS, y), z_back], -1)

        # Map x cleanly across the cropped bounding box [fx0..fx1] / [bx0..bx1].
        u_frac = np.clip(0.5 + (f_mid0_off + cx_norm[i] + u * 0.5 * w_norm[i]) * (fy1 - fy0) / f_w_max, 0.01, 0.99)
        v_frac = np.clip(1.0 - vi, 0.01, 0.99)
        # Inner uses front crop (left half of strip: [0.0..0.5])
        UV_inner[i, :, 0] = 0.01 + 0.48 * u_frac
        UV_inner[i, :, 1] = 0.03 + 0.94 * v_frac
        # Back uses back crop (right half of strip: [0.5..1.0], horizontal flipped since seen from rear!)
        u_b_frac = np.clip(0.5 - (f_mid0_off + cx_norm[i] + u * 0.5 * w_norm[i]) * (by1 - by0) / b_w_max, 0.01, 0.99)
        UV_back[i, :, 0] = 0.51 + 0.48 * u_b_frac
        UV_back[i, :, 1] = 0.03 + 0.94 * v_frac

    # Assemble vertices: inner grid [0 .. R*C-1], back grid [R*C .. 2*R*C-1]
    n_grid = ROWS * COLS
    P = np.concatenate([P_inner.reshape(-1, 3), P_back.reshape(-1, 3)], 0)
    U = np.concatenate([UV_inner.reshape(-1, 2), UV_back.reshape(-1, 2)], 0)

    tris = []
    # Inner face (+Z outward normal)
    for r in range(ROWS - 1):
        for c in range(COLS - 1):
            a = r * COLS + c
            b = a + 1
            d = a + COLS
            e = d + 1
            tris.append([a, b, e])
            tris.append([a, e, d])
    # Back face (-Z outward normal)
    for r in range(ROWS - 1):
        for c in range(COLS - 1):
            a = n_grid + r * COLS + c
            b = a + 1
            d = a + COLS
            e = d + 1
            tris.append([a, e, b])
            tris.append([a, d, e])
    # Base cap (closes buried bottom loop cleanly)
    for c in range(COLS - 1):
        a = c
        b = c + 1
        d = n_grid + c
        e = n_grid + c + 1
        tris.append([a, d, e])
        tris.append([a, e, b])
    F = np.asarray(tris, dtype='u4')

    # Drop degenerate tip triangles before averaging normals.
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    keep = np.linalg.norm(n, axis=1) > 1e-10 * ear_len * ear_len
    F = F[keep]
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])

    # Verify winding points outward on the inner dish (+Z average for inner face).
    inner_mask = F[:, 0] < n_grid
    if n[inner_mask, 2].sum() < 0:
        F = F[:, ::-1]
        n = -n

    N = np.zeros_like(P)
    for k in range(3):
        np.add.at(N, F[:, k], n)
    # Weld rim normals across inner/back seam so light wraps smoothly around the ear lip!
    same = np.unique(np.round(P / (1e-4 * ear_len)).astype(int), axis=0, return_inverse=True)[1].ravel()
    S = np.zeros((same.max() + 1, 3), 'f8')
    np.add.at(S, same, N)
    N = S[same]
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    return P, N, U, F


def rot_euler_xyz(rx_deg, ry_deg, rz_deg):
    rx, ry, rz = np.radians([rx_deg, ry_deg, rz_deg])
    cx, sx = np.cos(rx), np.sin(rx)
    cy, sy = np.cos(ry), np.sin(ry)
    cz, sz = np.cos(rz), np.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Ry @ Rx @ Rz


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    src, sheet_path, dst = sys.argv[1:4]
    if not os.path.exists(src):
        sys.exit(f'Input model not found: {src}')
    if not os.path.exists(sheet_path):
        sys.exit(f'Ear drawing not found: {sheet_path}. Provide a 4-view ear sheet PNG (front, side, back, inner 3/4).')
    opts = dict(a.split('=', 1) for a in sys.argv[4:])
    ear_len = float(opts.get('len', 0.165))
    splay = float(opts.get('splay', 34.0))
    tilt = float(opts.get('tilt', 12.0))
    yaw = float(opts.get('yaw', 24.0))
    embed = float(opts.get('embed', 0.048))
    back_off = float(opts.get('back', 0.012))
    side_off = float(opts.get('side', 0.0))
    lift = float(opts.get('lift', 0.0))
    share = float(opts.get('share', 0.82))

    # Load 4-view ear sheet (front, side, back, inner 3/4)
    sheet = np.asarray(Image.open(sheet_path).convert('RGB'))
    q_w = sheet.shape[1] // 4
    f_img, f_mask = segment_quarter(sheet[:, 0:q_w], 'front')
    s_img, s_mask = segment_quarter(sheet[:, q_w:2 * q_w], 'side')
    b_img, b_mask = segment_quarter(sheet[:, 2 * q_w:3 * q_w], 'back')

    v, f_mid, f_span, (fy0, fy1) = profile_from_mask(f_mask)
    _, s_mid, s_span, (sy0, sy1) = profile_from_mask(s_mask)
    f_h = max(1.0, fy1 - fy0)
    s_h = max(1.0, sy1 - sy0)
    f_x = np.flatnonzero(f_mask.any(0))
    b_x = np.flatnonzero(b_mask.any(0))
    b_y = np.flatnonzero(b_mask.any(1))
    front_box = (int(f_x[0]), fy0, int(f_x[-1]), fy1)
    back_box = (int(b_x[0]), int(b_y[0]), int(b_x[-1]), int(b_y[-1]))

    # Normalize width & thickness relative to ear height.
    w_norm = f_span / f_h
    cx_norm = (f_mid - f_mid[0]) / f_h
    t_norm = s_span / s_h
    # Side profile has front lip at right (+Z in local ear space when facing right).
    # Measure whether straighter edge is on left or right to align dish facing +Z.
    s_lo = np.array([np.flatnonzero(s_mask[int(np.clip(round(sy1 - vi * s_h), sy0, sy1))])[0] for vi in v], 'f8')
    s_hi = np.array([np.flatnonzero(s_mask[int(np.clip(round(sy1 - vi * s_h), sy0, sy1))])[-1] for vi in v], 'f8')
    # Whichever edge has smaller variance (straighter front margin of a deer ear) faces +Z.
    if np.var(s_hi) < np.var(s_lo):
        # Right edge in drawing is straighter front -> +Z points right (+x in image)
        cz_norm = (0.5 * (s_lo + s_hi) - 0.5 * (s_lo[0] + s_hi[0])) / s_h
    else:
        cz_norm = -(0.5 * (s_lo + s_hi) - 0.5 * (s_lo[0] + s_hi[0])) / s_h
    cz_norm = gaussian_filter1d(cz_norm, 1.0, mode='nearest')

    f_mid0_off = (f_mid[0] - 0.5 * (front_box[0] + front_box[2])) / f_h
    P_one, N_one, U_one, F_one = build_single_ear_local(
        v, w_norm, cx_norm, f_mid0_off, t_norm, cz_norm, ear_len, front_box, back_box,
    )

    # Open GLB and locate skull + Head joint
    g = Glb(src)
    J = g.g
    mesh = next(m for m in J['meshes'] if m['name'] == 'body')
    prim = mesh['primitives'][0]
    attr = prim['attributes']
    pos = g.acc(attr['POSITION'])
    nor = g.acc(attr['NORMAL'])
    uv = g.acc(attr['TEXCOORD_0'])
    joints = g.acc(attr['JOINTS_0']).astype(int)
    weights = g.acc(attr['WEIGHTS_0'])

    joint_names = []
    if J.get('skins'):
        nodes = J['nodes']
        joint_names = [nodes[j].get('name', f'j{j}') for j in J['skins'][0]['joints']]
    skull = find_head_skull(pos, joints, weights, joint_names)
    lat = side_off if side_off > 0.0 else max(0.026, skull['skull_x_half'] * 0.54)
    base_z = skull['skull_z'] - back_off
    # Snap base_y to the actual skull surface near (±lat, base_z) before sinking by `embed`,
    # so the flat ear base seats firmly inside curved cranium slopes with zero daylight gap.
    head_pts = pos[skull['cand_idx']]
    near_xz = head_pts[
        (np.abs(np.abs(head_pts[:, 0]) - lat) < 0.028)
        & (np.abs(head_pts[:, 2] - base_z) < 0.028)
    ]
    surface_y = float(np.percentile(near_xz[:, 1], 90)) if len(near_xz) >= 6 else skull['crown_y']
    base_y = surface_y - embed + lift

    print(
        f"skull crown_y={skull['crown_y']:.4f} skull_z={skull['skull_z']:.4f} "
        f"x_half={skull['skull_x_half']:.4f} head_h={skull['head_h']:.4f} "
        f"head_joint={skull['head_joint']} ({joint_names[skull['head_joint']] if 0 <= skull['head_joint'] < len(joint_names) else 'auto'})"
    )
    print(
        f"ear len={ear_len:.3f}m max_w={w_norm.max()*ear_len:.3f}m max_t={t_norm.max()*ear_len:.3f}m "
        f"base=(±{lat:.3f}, {base_y:.3f}, {base_z:.3f}) splay={splay}° tilt={tilt}° yaw={yaw}°"
    )

    # Build left (+X) ear and mirror across X=0 for right (-X) ear.
    R_left = rot_euler_xyz(-tilt, yaw, -splay)
    P_L = (P_one @ R_left.T) + np.array([lat, base_y, base_z])
    N_L = N_one @ R_left.T
    U_L = U_one.copy()
    F_L = F_one.copy()

    # Mirror across X=0 (flips handedness, so reverse triangle winding!).
    P_R = P_L.copy()
    P_R[:, 0] = -P_R[:, 0]
    N_R = N_L.copy()
    N_R[:, 0] = -N_R[:, 0]
    U_R = U_one.copy()
    F_R = F_one[:, ::-1] + len(P_L)

    P_ears = np.concatenate([P_L, P_R], 0)
    N_ears = np.concatenate([N_L, N_R], 0)
    U_ears = np.concatenate([U_L, U_R], 0)
    F_ears = np.concatenate([F_L, F_R], 0)

    # Copy Head bone skinning from nearest skull vertex at each ear base so ears ride the head rigidly.
    tree = cKDTree(pos[skull['cand_idx']])
    anchor_L = skull['cand_idx'][tree.query(np.array([lat, base_y, base_z]))[1]]
    anchor_R = skull['cand_idx'][tree.query(np.array([-lat, base_y, base_z]))[1]]
    J_ears = np.concatenate([
        np.repeat(joints[anchor_L:anchor_L + 1], len(P_L), axis=0),
        np.repeat(joints[anchor_R:anchor_R + 1], len(P_R), axis=0),
    ], 0)
    W_ears = np.concatenate([
        np.repeat(weights[anchor_L:anchor_L + 1], len(P_L), axis=0),
        np.repeat(weights[anchor_R:anchor_R + 1], len(P_R), axis=0),
    ], 0)

    # Match ear taupe tint gently to crown median colour (never blowing out cream inner fur).
    mat = J['materials'][prim['material']]
    ci, ni = g.sources(prim['material'])
    col = g.picture(ci)
    C_h, C_w = col.shape[:2]
    crown_mask = (pos[:, 1] > skull['crown_y'] - 0.14 * skull['head_h']) & (np.abs(pos[:, 2] - skull['skull_z']) < 0.09)
    if crown_mask.sum() < 10:
        crown_mask = np.zeros(len(pos), bool)
        crown_mask[skull['cand_idx']] = True
    c_u = (uv[crown_mask, 0] * (C_w - 1)).astype(int).clip(0, C_w - 1)
    c_v = (uv[crown_mask, 1] * (C_h - 1)).astype(int).clip(0, C_h - 1)
    crown_med = np.median(col[c_v, c_u], 0)

    b_outer = b_img[b_mask]
    ear_med = np.median(b_outer, 0)
    gain = (crown_med / np.maximum(ear_med, 8.0)).clip(0.65, 1.45)
    print(f"colour match: crown={crown_med.round()} ear_back={ear_med.round()} gain={gain.round(2)}")

    def build_strip(w, h):
        strip = np.zeros((h, w, 3), 'f4')
        for j, (img, box) in enumerate(((f_img, front_box), (b_img, back_box))):
            # Gentle gain on darker taupe fur while preserving bright cream inner hairs.
            luma = img.mean(-1, keepdims=True)
            t = np.clip(1.25 - luma / 170.0, 0.0, 1.0)
            adj = img * (1.0 + (gain - 1.0) * t)
            x0, y0, x1, y1 = box
            part = Image.fromarray(adj.clip(0, 255).astype('u1')).resize(
                (w // 2, h), Image.LANCZOS, box=(x0, y0, x1 + 1, y1 + 1),
            )
            strip[:, j * (w // 2):(j + 1) * (w // 2)] = np.asarray(part)
        return strip

    others = {
        t['index']
        for m in J['materials']
        if m['pbrMetallicRoughness']['baseColorTexture'] != mat['pbrMetallicRoughness']['baseColorTexture']
        for t in [*m['pbrMetallicRoughness'].values(), *m.values()]
        if isinstance(t, dict) and 'index' in t
    }
    taken = {J['textures'][t]['source'] for t in others}
    ours = [i for i in range(len(J['images'])) if i not in taken]
    for i in ours:
        a = g.picture(i)
        h, w = a.shape[:2]
        e = max(64, int(round(h * (1.0 - share) / share)))
        if i == ci:
            new = build_strip(w, e)
        elif i == ni:
            new = np.broadcast_to(np.float32([128, 128, 255]), (e, w, 3))
        else:
            vals = np.median(a[c_v % h, c_u % w], 0)
            new = np.broadcast_to(vals, (e, w, 3))
        o = io.BytesIO()
        Image.fromarray(np.concatenate([a, new], 0).clip(0, 255).astype('u1')).save(
            o, 'JPEG', quality=92, subsampling=0,
        )
        J['images'][i]['mimeType'] = 'image/jpeg'
        g.new[J['images'][i]['bufferView']] = o.getvalue()

    # Scale existing UVs cleanly into top `share` fraction of atlas, place ears in bottom `1-share`.
    for m in J['meshes']:
        for q in m['primitives']:
            if (
                J['materials'][q['material']]['pbrMetallicRoughness']['baseColorTexture']
                == mat['pbrMetallicRoughness']['baseColorTexture']
                and q is not prim
            ):
                put_back(g, q, TEXCOORD_0=g.acc(q['attributes']['TEXCOORD_0']) * (1.0, share))

    U_ears[:, 1] = share + (1.0 - share) * U_ears[:, 1]
    old_idx = g.acc(prim['indices']).astype('u4').ravel()
    put_back(
        g,
        prim,
        POSITION=np.concatenate([pos, P_ears]),
        NORMAL=np.concatenate([nor, N_ears]),
        TEXCOORD_0=np.concatenate([uv * (1.0, share), U_ears]),
        JOINTS_0=np.concatenate([joints, J_ears]),
        WEIGHTS_0=np.concatenate([weights, W_ears]),
    )
    new_idx = np.concatenate([old_idx, (F_ears + len(pos)).ravel()]).astype('u4')
    prim['indices'] = add(g, new_idx, 'u4', 'SCALAR', 5125, target=34963)
    print(f'{len(F_ears)} triangles for both ears (zero extra materials/draws)')
    g.save(dst)


if __name__ == '__main__':
    main()
