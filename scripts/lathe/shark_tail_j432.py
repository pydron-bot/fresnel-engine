#!/usr/bin/env python3
"""Job 432 · Upright shark caudal fin sheet attachment (flat.py rotated 90 degrees into YZ plane).

Reads a 2-view mirrored side-view sheet (`tail-fin.png`: left side with stump pointing right,
right side with stump pointing left) on a flat blue backdrop, builds a smooth symmetric airfoil
caudal fin mesh in the YZ plane, embeds its peduncle root cleanly into the tailless shark body,
skins it strictly along the tail centerline bones so `Swim` bends it smoothly, and packs its paint
into a bottom strip of the existing body atlas (+0 materials, +0 draw calls).

Usage:
    python3 scripts/lathe/shark_tail_j432.py <in.glb> <tail-fin.png> <out.glb> [height=0.34] [thick=0.14] [embed=0.05]
"""
from __future__ import annotations

import io
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter1d, label
from scipy.spatial import cKDTree

from backdrop import moved
from flat import add, foil, put_back
from glb import Glb

ROWS_Y = 48
COLS_Z = 10


def _halves(path: str):
    a = np.asarray(Image.open(path).convert("RGB"))
    mid = a.shape[1] // 2
    out = []
    for h in (a[:, :mid], a[:, mid:]):
        paint, part = moved(h, [20, 20, 20])
        on, n = label(part < 0.5)
        if not n:
            sys.exit(f"{path}: empty half; needs left side on left and right side on right")
        on = binary_fill_holes(on == 1 + np.argmax(np.bincount(on.ravel())[1:]))
        inner = distance_transform_edt(on) > 2.5
        near = distance_transform_edt(~inner, return_distances=False, return_indices=True)
        out.append((paint[near[0], near[1]].astype("f4"), on))
    return out


def _outline_vertical(on: np.ndarray):
    """For an upright fin in the left half (stump on right, trailing edge on left):
    return sorted vertical rows `ys`, front/rootmost edge `z_front` (max x), rear edge `z_rear` (min x)."""
    ys = np.flatnonzero(on.any(1))
    # Left half: tip/trailing edge is at small x (left); peduncle root is at large x (right).
    x_min = np.array([np.flatnonzero(on[r])[0] for r in ys], dtype="f8")
    x_max = np.array([np.flatnonzero(on[r])[-1] for r in ys], dtype="f8")
    # Also find the stem vertical center where x is closest to the rightmost edge
    root_x = x_max.max()
    stem_mask = x_max >= root_x - max(4, 0.08 * (root_x - x_min.min()))
    cy_stem = float(np.median(ys[stem_mask]))
    x_min = gaussian_filter1d(x_min, 1.5, mode="nearest")
    x_max = gaussian_filter1d(x_max, 1.5, mode="nearest")
    # Parameterize uniformly along vertical span with finer density at tips
    u = np.linspace(0.0, 1.0, ROWS_Y + 1)
    y_samp = ys[0] + u * (ys[-1] - ys[0])
    xf = np.interp(y_samp, ys, x_max)  # front (toward nose, +Z)
    xr = np.interp(y_samp, ys, x_min)  # rear (toward tail tip, -Z)
    return y_samp, xf, xr, cy_stem, float(root_x), ys


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    src, sheet, dst = sys.argv[1:4]
    opts = dict(a.split("=") for a in sys.argv[4:])
    height_frac = float(opts.get("height", 0.34))
    thick_frac = float(opts.get("thick", 0.14))
    embed_frac = float(opts.get("embed", 0.055))

    g = Glb(src)
    J = g.g
    mesh = next(m for m in J["meshes"] if m["name"] == "body")
    prim = mesh["primitives"][0]
    attr = prim["attributes"]
    pos, nor, uv = (g.acc(attr[k]) for k in ("POSITION", "NORMAL", "TEXCOORD_0"))
    joints, weights = g.acc(attr["JOINTS_0"]), g.acc(attr["WEIGHTS_0"])

    (left_img, on_l), (right_img, on_r) = _halves(sheet)
    # Trim the cylindrical stump off? Actually keep the full silhouette and overlap root `embed_frac * long` inside body!
    ys_l, xf, xr, cy_stem, root_x, raw_ys = _outline_vertical(on_l)
    fin_px_h = ys_l[-1] - ys_l[0]
    body_len = float(np.ptp(pos[:, 2]))
    z_tip = float(pos[:, 2].min())

    # Fit rear peduncle centerline `(cx(z), cy(z))`
    cuts = np.linspace(z_tip, z_tip + 0.16 * body_len, 24)
    cx_list, cy_list, ok_z = [], [], []
    for zc in cuts:
        slab = pos[np.abs(pos[:, 2] - zc) < 0.012 * body_len]
        if len(slab) >= 4:
            cx_list.append(0.5 * (slab[:, 0].min() + slab[:, 0].max()))
            cy_list.append(0.5 * (slab[:, 1].min() + slab[:, 1].max()))
            ok_z.append(zc)
    px_fit = np.polyfit(ok_z, cx_list, 1)
    py_fit = np.polyfit(ok_z, cy_list, 1)

    H = height_frac * body_len
    k = H / max(1.0, fin_px_h)
    # Measure actual peduncle cross-section height/width at attach so tail embeds flush without a step
    z_attach = z_tip + embed_frac * body_len
    y_attach = float(np.polyval(py_fit, z_attach))
    print(f"shark tail fin H={H:.3f}m, body_len={body_len:.3f}m, z_tip={z_tip:.3f}, z_attach={z_attach:.3f}, y_attach={y_attach:.3f}")

    # Build grid in YZ plane: s=0 at front (root_x -> z_attach), s=1 at rear trailing edge
    s = (np.linspace(0.0, 1.0, COLS_Z + 1) ** 1.45)[None]
    x_grid = xf[:, None] * (1.0 - s) + xr[:, None] * s
    y_grid = np.repeat(ys_l[:, None], COLS_Z + 1, 1)
    chord = np.maximum(0.0, (xf - xr)[:, None])
    # Clamp local airfoil thickness smoothly at tips & stem
    mid_chord = float(np.median(chord[(np.arange(ROWS_Y + 1) > ROWS_Y * 0.15) & (np.arange(ROWS_Y + 1) < ROWS_Y * 0.85)]))
    # Taper thickness gently at very front stump edge so it blends into peduncle
    half_x = foil(s) * thick_frac * np.minimum(chord, 1.15 * mid_chord) * k * 0.5
    # Slight rounded tip taper to zero at top/bottom tips
    y_norm = (ys_l - ys_l[0]) / max(1.0, fin_px_h)
    tip_taper = np.clip(np.sin(np.pi * y_norm) ** 0.45, 0.0, 1.0)[:, None]
    half_x = half_x * (0.15 + 0.85 * tip_taper)

    # Ensure the fin base spans deeply inside the peduncle without narrowing into a pinched waist:
    # crop the rightmost cylindrical stump columns if the sheet includes a narrow handle before the fork.
    y_span_col = np.array([np.ptp(np.flatnonzero(on_l[:, c])) if on_l[:, c].any() else 0 for c in range(int(root_x) + 1)])
    flare_cols = np.flatnonzero(y_span_col >= 0.28 * fin_px_h)
    z_base_x = float(flare_cols[-1]) if len(flare_cols) else root_x
    z_pos = z_attach - (z_base_x - x_grid) * k
    y_pos = y_attach + (cy_stem - y_grid) * k  # image Y is down, world Y is up!
    # Clamp stump thickness smoothly slightly thicker where it enters the body
    c_x = np.polyval(px_fit, np.clip(z_pos, z_tip, z_attach))

    # Build left (-X) and right (+X) halves sharing edges
    bl = [np.flatnonzero(on_l.any(ax)) for ax in (0, 1)]
    P_list, U_list, F_list = [], [], []
    for side_sign, img, mask, shift in ((-1.0, left_img, on_l, 0.0), (1.0, right_img, on_r, 0.5)):
        # In left image (+Z right, +Y up): u goes 0..1 from x_min to x_max
        p = np.stack([c_x + side_sign * half_x, y_pos, z_pos], axis=-1)
        u_img = (x_grid - bl[0][0]) / max(1.0, bl[0][-1] - bl[0][0])
        if side_sign > 0:
            u_img = 1.0 - u_img  # right half is horizontally mirrored
        v_img = (y_grid - bl[1][0]) / max(1.0, bl[1][-1] - bl[1][0])
        uv_h = np.stack([shift + 0.5 * (0.02 + 0.96 * u_img), 0.04 + 0.92 * v_img], axis=-1)
        base_i = len(P_list) * (ROWS_Y + 1) * (COLS_Z + 1)
        P_list.append(p.reshape(-1, 3))
        U_list.append(uv_h.reshape(-1, 2))
        i = (base_i + np.arange(ROWS_Y)[:, None] * (COLS_Z + 1) + np.arange(COLS_Z)).ravel()
        r = COLS_Z + 1
        tris = np.concatenate([np.stack([i, i + 1, i + r], 1), np.stack([i + 1, i + r + 1, i + r], 1)])
        F_list.append(tris if side_sign > 0 else tris[:, ::-1])

    P = np.concatenate(P_list)
    U = np.concatenate(U_list)
    F = np.concatenate(F_list)
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    # Ensure left half faces -X and right half faces +X
    n_half = len(F) // 2
    if n[:n_half, 0].sum() > 0:
        F[:n_half] = F[:n_half, ::-1]
    if n[n_half:, 0].sum() < 0:
        F[n_half:] = F[n_half:, ::-1]
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    keep = np.linalg.norm(n, axis=1) > 1e-10 * H * H
    F = F[keep]
    n = n[keep]
    N = np.zeros_like(P)
    for c in range(3):
        np.add.at(N, F[:, c], n)
    same = np.unique(np.round(P / (1e-5 * H)).astype(int), axis=0, return_inverse=True)[1].ravel()
    S = np.zeros((same.max() + 1, 3))
    np.add.at(S, same, N)
    N = S[same]
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12

    # Skin strictly to the rear tail centerline so `Swim` swings it naturally
    cl_pts = np.stack([np.polyval(px_fit, np.clip(P[:, 2], z_tip, z_attach)), np.polyval(py_fit, np.clip(P[:, 2], z_tip, z_attach)), np.clip(P[:, 2], z_tip, z_attach)], axis=1)
    who = cKDTree(pos).query(cl_pts)[1]

    # Append paint strip to bottom 20% of the atlas (exact flat.py convention!)
    mat = J["materials"][prim["material"]]
    ci, ni = g.sources(prim["material"])
    col = g.picture(ci)
    C = col.shape[0]
    near = (pos[:, 2] < z_attach + 0.08 * body_len) & (pos[:, 2] > z_tip)
    ref_px = col[(uv[near, 1] * C).astype(int).clip(0, C - 1), (uv[near, 0] * C).astype(int).clip(0, C - 1)]
    own_mask = on_l[:, int(root_x - 0.25 * (root_x - xr.min())):int(root_x)]
    ys_m = np.flatnonzero(on_l.any(1))
    gain = np.ones(3, dtype="f4")
    if len(ref_px) and own_mask.any():
        own_px = left_img[:, int(root_x - 0.25 * (root_x - xr.min())):int(root_x)][own_mask]
        if len(own_px):
            gain = np.clip(np.median(ref_px, 0) / np.maximum(np.median(own_px, 0), 8.0), 0.72, 1.35)

    def _strip(w: int, h: int):
        out = np.zeros((h, w, 3), "f4")
        for j, (img, mask) in enumerate(((left_img, on_l), (right_img, on_r))):
            b = [np.flatnonzero(mask.any(ax)) for ax in (0, 1)]
            lo, hi = (b[0][0], b[1][0]), (b[0][-1], b[1][-1])
            mx, my = (hi[0] - lo[0]) * 0.02 / 0.96, (hi[1] - lo[1]) * 0.04 / 0.92
            c = np.clip(img * gain, 0, 255)
            part = Image.fromarray(c.astype("u1")).resize(
                (w // 2, h), Image.LANCZOS,
                box=(max(0, lo[0] - mx), max(0, lo[1] - my), min(img.shape[1], hi[0] + mx), min(img.shape[0], hi[1] + my)),
            )
            out[:, j * (w // 2):(j + 1) * (w // 2)] = np.asarray(part)
        return out

    others = {
        t["index"]
        for m in J["materials"]
        if m["pbrMetallicRoughness"]["baseColorTexture"] != mat["pbrMetallicRoughness"]["baseColorTexture"]
        for t in [*m["pbrMetallicRoughness"].values(), *m.values()]
        if isinstance(t, dict) and "index" in t
    }
    taken = {J["textures"][t]["source"] for t in others}
    ours = [i for i in range(len(J["images"])) if i not in taken]
    for i in ours:
        a = g.picture(i)
        h, w = a.shape[:2]
        e = w // 4
        if i == ci:
            new = _strip(w, e)
        elif i == ni:
            new = np.broadcast_to(np.float32([128, 128, 255]), (e, w, 3))
        else:
            mm = np.round(uv[near] * (w - 1)).astype(int).clip(0, w - 1)
            new = np.broadcast_to(np.median(a[mm[:, 1], mm[:, 0]], 0), (e, w, 3))
        o = io.BytesIO()
        Image.fromarray(np.concatenate([a, new]).clip(0, 255).astype("u1")).save(o, "JPEG", quality=92, subsampling=0)
        J["images"][i]["mimeType"] = "image/jpeg"
        g.new[J["images"][i]["bufferView"]] = o.getvalue()

    share = 0.8
    for m in J["meshes"]:
        for q in m["primitives"]:
            if J["materials"][q["material"]]["pbrMetallicRoughness"]["baseColorTexture"] == mat["pbrMetallicRoughness"]["baseColorTexture"] and q is not prim:
                put_back(g, q, TEXCOORD_0=g.acc(q["attributes"]["TEXCOORD_0"]) * (1, share))
    U[:, 1] = share + (1.0 - share) * U[:, 1]
    old = g.acc(prim["indices"]).astype("u4").ravel()
    put_back(
        g, prim,
        POSITION=np.concatenate([pos, P]),
        NORMAL=np.concatenate([nor, N]),
        TEXCOORD_0=np.concatenate([uv * (1, share), U]),
        JOINTS_0=np.concatenate([joints, joints[who]]),
        WEIGHTS_0=np.concatenate([weights, weights[who]]),
    )
    idx = np.concatenate([old, (F + len(pos)).ravel()]).astype("u4")
    prim["indices"] = add(g, idx, "u4", "SCALAR", 5125, target=34963)
    print(f"added {len(F)} shark tail fin triangles")
    g.save(dst)


if __name__ == "__main__":
    main()
