#!/usr/bin/env python3
"""
Job 430 · scripts/lathe/flippers_j430.py — Attach flat-sheet pectoral flippers (and optional shark pelvic fins)
to a carved flipperless sea creature GLB, clean belly dark patches, and optionally replace shark rear-tail-stem
stripes (180° seam) with smooth flank colors from the side views.

Uses the exact same airfoil lofting approach as `flat.py`, placing each flipper:
  - at the exact root `(x, y, z)` measured from the original drawing,
  - angled downward (`droop_deg`) and swept back (`sweep_deg`),
  - mirrored cleanly for the opposite side,
  - rooted deeply inside the body (`embed_m`: 3–5 cm for dolphin/shark, 20 cm for humpback),
  - skinned strictly to the nearest flipper bones (`TopFlipper`/`MidFlipper`/`BottomFlipper` when present,
    or nearest torso/spine bones) so the `Swim` clip animates them smoothly,
  - painted into a bottom strip appended to the body's OWN texture (zero extra materials, zero extra draw calls!).

Usage:
    python3 scripts/lathe/flippers_j430.py <species> <in.glb> <flippers.png> <out.glb> [pelvic.png]
"""
from __future__ import annotations

import io
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter1d, label
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glb import Glb
from backdrop import moved

COLS, ROWS = 28, 8


def foil(s: np.ndarray) -> np.ndarray:
    """Airfoil half-thickness profile (round leading edge, sharp trailing edge)."""
    return 5.0 * (0.2969 * np.sqrt(np.clip(s, 0.0, 1.0)) - 0.1260 * s - 0.3516 * s ** 2 + 0.2843 * s ** 3 - 0.1036 * s ** 4)


def split_sheet(path: str, trim_top_frac: float = 0.0) -> tuple[tuple[np.ndarray, np.ndarray], tuple[np.ndarray, np.ndarray]]:
    """Split 2-view fin sheet (left = dorsal/above, right = ventral/below; root UP)."""
    a = np.asarray(Image.open(path).convert("RGB"))
    if trim_top_frac > 0:
        # Remove small unwanted collar tab at the very top of the fin sheet if requested
        # (performed per half relative to the mask top)
        pass
    mid = a.shape[1] // 2
    out = []
    for half in (a[:, :mid], a[:, mid:]):
        paint, part = moved(half, [20, 20, 20])
        on, n = label(part < 0.5)
        if not n:
            raise SystemExit(f"{path}: half is empty")
        on = binary_fill_holes(on == 1 + int(np.argmax(np.bincount(on.ravel())[1:])))
        if trim_top_frac > 0:
            ys = np.flatnonzero(on.any(1))
            y_cut = int(ys[0] + (ys[-1] - ys[0]) * trim_top_frac)
            on[:y_cut, :] = False
        inner = distance_transform_edt(on) > 2.5
        near = distance_transform_edt(~inner, return_distances=False, return_indices=True)
        out.append((paint[near[0], near[1]].astype(np.float32), on))
    return out[0], out[1]


def build_single_flipper(
    on: np.ndarray,
    length_m: float,
    thickness_ratio: float,
    side_sign: float,
    root_xyz: np.ndarray,
    droop_deg: float,
    sweep_deg: float,
    pitch_deg: float,
    curve_back: float,
    u0: float,
    u1: float,
    v0: float,
    v1: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    Build one closed two-sided airfoil fin (dorsal + ventral halves) extending from `root_xyz`
    outward (`side_sign * +X`), downward (`droop_deg`), and swept back (`-Z`, `sweep_deg`).

    Returns `(P, N, U, F, span_t)` where `span_t` in `[0, 1]` runs root -> tip for bone skinning.
    """
    ys = np.flatnonzero(on.any(1))
    xs = np.flatnonzero(on.any(0))
    y_min, y_max = int(ys[0]), int(ys[-1])
    span_px = float(max(1, y_max - y_min))
    # Sample rows along fin length from root (top, y_min) to tip (bottom, y_max)
    r_frac = np.linspace(0.0, 1.0, COLS + 1)
    ry = y_min + r_frac * span_px
    lead_x = np.empty(COLS + 1, np.float64)
    trail_x = np.empty(COLS + 1, np.float64)
    for i, yv in enumerate(ry):
        row = int(np.clip(round(yv), y_min, y_max))
        cols_on = np.flatnonzero(on[row])
        if len(cols_on) == 0:
            # Interpolate from neighbor
            lead_x[i] = lead_x[max(0, i - 1)]
            trail_x[i] = trail_x[max(0, i - 1)]
        else:
            lead_x[i] = float(cols_on[0])
            trail_x[i] = float(cols_on[-1])
    lead_x = gaussian_filter1d(lead_x, 1.0, mode="nearest")
    trail_x = gaussian_filter1d(trail_x, 1.0, mode="nearest")

    # Check natural dorsal orientation: measure x-center of lower half vs upper half (root)
    # In our dolphin/shark/humpback sheets, the convex leading edge points opposite the sweep!
    # Keep root chord center at 0 along local Z!
    cx_root = 0.5 * (lead_x[0] + trail_x[0])
    k = length_m / span_px
    s_span = r_frac * length_m  # (COLS+1,)
    t_chord = (np.linspace(0.0, 1.0, ROWS + 1) ** 1.35)[None, :]  # (1, ROWS+1), denser at leading edge
    px_lead = (lead_x - cx_root)[:, None] * k
    px_trail = (trail_x - cx_root)[:, None] * k
    chord = (trail_x - lead_x)[:, None] * k
    # Preserve natural falcate curvature: leading edge forward (+Z), trailing edge swept back (-Z)!
    local_z = -(px_lead * (1.0 - t_chord) + px_trail * t_chord)
    if float(local_z[-1].mean() - local_z[0].mean()) > 0:
        local_z = -local_z
    # Keep trailing edge clearly swept behind leading edge along the outer half (never convex backward!)
    local_z = local_z - curve_back * length_m * (r_frac[:, None] ** 1.6)
    local_x = np.repeat(s_span[:, None], ROWS + 1, axis=1)
    # Airfoil thickness tapers softly toward the tip (never paper-thin at root!)
    thick = foil(t_chord) * thickness_ratio * np.maximum(chord, 0.015 * length_m) * (1.0 - 0.35 * r_frac[:, None])

    # Orientation basis:
    #   fin_axis (outward along fin): +X rotated down by droop_deg, back by sweep_deg
    #   chord_fwd (+Z) rotated slightly to match nose-up/down pitch
    dr = math.radians(droop_deg)
    sw = math.radians(sweep_deg)
    pt = math.radians(pitch_deg)
    ax_s = np.array([
        side_sign * math.cos(dr) * math.cos(sw),
        -math.sin(dr),
        -math.cos(dr) * math.sin(sw),
    ], dtype=np.float64)
    ax_s /= np.linalg.norm(ax_s)
    # Forward chord vector orthogonalized against ax_s
    fwd_raw = np.array([side_sign * math.sin(sw) * 0.65, math.sin(pt), math.cos(sw)], dtype=np.float64)
    ax_c = fwd_raw - np.dot(fwd_raw, ax_s) * ax_s
    ax_c /= np.linalg.norm(ax_c)
    # Upward/dorsal normal pointing mostly +Y and slightly outward (+X*side_sign)
    ax_n = np.cross(ax_c, ax_s) if side_sign > 0 else np.cross(ax_s, ax_c)
    if ax_n[1] < 0:
        ax_n = -ax_n
    ax_n /= np.linalg.norm(ax_n)

    # Bounding box for UV mapping inside sheet crop
    bx0, bx1 = float(xs[0]), float(xs[-1])
    by0, by1 = float(y_min), float(y_max)
    bw = max(1.0, bx1 - bx0)
    bh = max(1.0, by1 - by0)

    P_list, U_list, F_list, T_list = [], [], [], []
    # Top (dorsal, left half of texture strip) and bottom (ventral, right half)
    for up, shift_u in ((1.0, u0), (-1.0, 0.5 * (u0 + u1))):
        pts = (
            root_xyz[None, None, :]
            + local_x[..., None] * ax_s[None, None, :]
            + local_z[..., None] * ax_c[None, None, :]
            + (up * thick)[..., None] * ax_n[None, None, :]
        )
        # Sheet X coordinate maps along chord (`lead_x -> trail_x`), sheet Y along span (`ry`)
        raw_x = lead_x[:, None] * (1.0 - t_chord) + trail_x[:, None] * t_chord
        raw_y = np.repeat(ry[:, None], ROWS + 1, axis=1)
        su = (raw_x - bx0) / bw
        if up < 0:
            su = 1.0 - su  # right half is horizontally mirrored
        sv = (raw_y - by0) / bh
        half_w = 0.5 * (u1 - u0)
        uv_arr = np.stack([shift_u + half_w * (0.02 + 0.96 * su), v0 + (v1 - v0) * (0.02 + 0.96 * sv)], axis=-1)

        base = sum(len(x) for x in P_list)
        P_list.append(pts.reshape(-1, 3))
        U_list.append(uv_arr.reshape(-1, 2))
        T_list.append(np.repeat(r_frac[:, None], ROWS + 1, axis=1).reshape(-1))

        r = ROWS + 1
        ii = (base + np.arange(COLS)[:, None] * r + np.arange(ROWS)).ravel()
        tris = np.concatenate([
            np.stack([ii, ii + 1, ii + r], axis=1),
            np.stack([ii + 1, ii + r + 1, ii + r], axis=1),
        ], axis=0)
        F_list.append(tris)

    P = np.concatenate(P_list, axis=0).astype(np.float32)
    U = np.concatenate(U_list, axis=0).astype(np.float32)
    F = np.concatenate(F_list, axis=0).astype(np.int32)
    span_t = np.concatenate(T_list, axis=0).astype(np.float32)

    # Ensure outward normals point away from mid-surface (`+ax_n` for dorsal half, `-ax_n` for ventral half)
    half_f = len(F) // 2
    n0 = np.cross(P[F[:half_f, 1]] - P[F[:half_f, 0]], P[F[:half_f, 2]] - P[F[:half_f, 0]])
    if float((n0 @ ax_n).sum()) < 0:
        F[:half_f] = F[:half_f, ::-1]
    n1 = np.cross(P[F[half_f:, 1]] - P[F[half_f:, 0]], P[F[half_f:, 2]] - P[F[half_f:, 0]])
    if float((n1 @ (-ax_n)).sum()) < 0:
        F[half_f:] = F[half_f:, ::-1]

    # Drop degenerate edge tris, compute smooth welded normals around leading/trailing seams
    fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    keep = np.linalg.norm(fn, axis=1) > 1e-10 * (length_m * length_m)
    F = F[keep]
    fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    N = np.zeros_like(P, dtype=np.float64)
    for c in range(3):
        np.add.at(N, F[:, c], fn)
    keys = np.round(P / max(1e-5, 1e-4 * length_m)).astype(np.int64)
    _, inv = np.unique(keys, axis=0, return_inverse=True)
    S = np.zeros((int(inv.max()) + 1, 3), dtype=np.float64)
    np.add.at(S, inv, N)
    N = S[inv]
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    return P, N.astype(np.float32), U, F, span_t


def append_strip_to_image(
    g: Glb,
    prim: dict,
    sheets: list[tuple[tuple[np.ndarray, np.ndarray], tuple[np.ndarray, np.ndarray]]],
    strip_share: float = 0.22,
) -> tuple[float, list[tuple[float, float]]]:
    """
    Append one horizontal strip containing 1 or 2 fin sheets (dorsal + ventral side by side each)
    at the bottom of the body texture. Returns `(old_v_scale, [(v0, v1), ...])`.
    """
    J = g.g
    mat = J["materials"][prim["material"]]
    ci, ni = g.sources(prim["material"])
    others = {
        t["index"]
        for m in J["materials"]
        if m["pbrMetallicRoughness"].get("baseColorTexture") != mat["pbrMetallicRoughness"].get("baseColorTexture")
        for t in [*m["pbrMetallicRoughness"].values(), *m.values()]
        if isinstance(t, dict) and "index" in t
    }
    taken = {J["textures"][t]["source"] for t in others if "source" in J["textures"][t]}
    ours = [i for i in range(len(J["images"])) if i not in taken]

    old_scale = 1.0 - strip_share
    n_sheets = len(sheets)
    for i in ours:
        a = g.picture(i)
        h, w = a.shape[:2]
        e = max(64, int(round(h * strip_share / old_scale)))
        if i == ci:
            strip = np.zeros((e, w, 3), np.float32)
            slot_w = w // n_sheets
            for si_k, ((top, on1), (below, on2)) in enumerate(sheets):
                for j, (img, mask) in enumerate(((top, on1), (below, on2))):
                    b = [np.flatnonzero(mask.any(ax)) for ax in (0, 1)]
                    lo, hi = (int(b[0][0]), int(b[1][0])), (int(b[0][-1]), int(b[1][-1]))
                    mx, my = (hi[0] - lo[0]) * 0.02 / 0.96, (hi[1] - lo[1]) * 0.02 / 0.96
                    pw = slot_w // 2
                    part = Image.fromarray(img.clip(0, 255).astype(np.uint8)).resize(
                        (pw, e),
                        Image.LANCZOS,
                        box=(max(0, lo[0] - mx), max(0, lo[1] - my), min(img.shape[1], hi[0] + mx), min(img.shape[0], hi[1] + my)),
                    )
                    x0 = si_k * slot_w + j * pw
                    strip[:, x0:x0 + pw] = np.asarray(part)
        elif i == ni:
            strip = np.broadcast_to(np.float32([128, 128, 255]), (e, w, 3)).copy()
        else:
            # Neutral rough matte ORM matching skin
            strip = np.broadcast_to(np.float32([255, 195, 0]), (e, w, 3)).copy()
        # Composite and save cleanly (preserve JPEG subsampling=0)
        out_img = np.concatenate([a, strip], axis=0).clip(0, 255).astype(np.uint8)
        o = io.BytesIO()
        Image.fromarray(out_img, "RGB").save(o, "JPEG", quality=92, subsampling=0)
        J["images"][i]["mimeType"] = "image/jpeg"
        g.new[J["images"][i]["bufferView"]] = o.getvalue()

    v_ranges = []
    for si_k in range(n_sheets):
        v_ranges.append((si_k / n_sheets, (si_k + 1) / n_sheets))
    return old_scale, v_ranges


def clean_shark_tail_stem_stripes(g: Glb, prim: dict, pos: np.ndarray, nrm: np.ndarray, uv: np.ndarray) -> None:
    """
    Job 430 item 5: On shark's rear tail stem (`Mod 180°`), Bloodlathe's back-view seam paints black-and-white
    vertical stripes down the peduncle/caudal stem. Replace rear-facing dark/white stripe contrast with smooth
    interpolated side-flank tone sampled directly from `|nrm.x| > 0.65` at the same height `y`!
    """
    ci, _ = g.sources(prim["material"])
    col = g.picture(ci).astype(np.float32)
    h, w = col.shape[:2]
    z_min, z_max = float(pos[:, 2].min()), float(pos[:, 2].max())
    # Rear stem band: rear-most 30% of shark length, facing strongly backward (-Z)
    rear_stem = (pos[:, 2] < z_min + 0.30 * (z_max - z_min)) & (nrm[:, 2] < -0.55)
    flank_ref = (pos[:, 2] < z_min + 0.36 * (z_max - z_min)) & (np.abs(nrm[:, 0]) > 0.65)
    if not rear_stem.any() or not flank_ref.any():
        return
    # Build height -> median flank RGB curve
    fy = pos[flank_ref, 1]
    fuv = uv[flank_ref]
    frgb = col[
        np.clip((np.mod(fuv[:, 1], 1.0) * (h - 1)).round().astype(int), 0, h - 1),
        np.clip((np.mod(fuv[:, 0], 1.0) * (w - 1)).round().astype(int), 0, w - 1),
    ]
    y_bins = np.linspace(float(fy.min()), float(fy.max()), 12)
    bin_y, bin_c = [], []
    for k in range(len(y_bins) - 1):
        m = (fy >= y_bins[k]) & (fy <= y_bins[k + 1])
        if m.sum() >= 3:
            bin_y.append(float(fy[m].median() if hasattr(fy[m], "median") else np.median(fy[m])))
            bin_c.append(np.median(frgb[m], axis=0))
    if len(bin_y) < 2:
        return
    bin_y_a = np.asarray(bin_y)
    bin_c_a = np.asarray(bin_c)
    # Paint rear-facing tail-stem triangles smoothly toward the side-view RGB at matching height `y`
    tris = g.acc(prim["indices"]).reshape(-1, 3).astype(np.int32)
    t_ok = rear_stem[tris].sum(axis=1) >= 2
    mask_im = Image.new("L", (w, h), 0)
    dr = ImageDraw.Draw(mask_im)
    y_im = np.zeros((h, w), np.float32)
    y_w = np.zeros((h, w), np.float32)
    for tri in tris[t_ok]:
        pts = [(float(np.mod(uv[vi, 0], 1.0) * (w - 1)), float(np.mod(uv[vi, 1], 1.0) * (h - 1))) for vi in tri]
        dr.polygon(pts, fill=255)
        ym = float(pos[tri, 1].mean())
        for px, py in pts:
            ix, iy = int(np.clip(round(px), 0, w - 1)), int(np.clip(round(py), 0, h - 1))
            y_im[iy, ix] += ym
            y_w[iy, ix] += 1.0
    m_arr = np.asarray(mask_im) > 0
    if not m_arr.any():
        return
    # Interpolate target side-view RGB from mean height of rear stem band (smooth upper->lower gray->pale gradient)
    # Use world-Y nearest vertex lookup inside mask bounding rows
    rr = pos[rear_stem]
    ruv = uv[rear_stem]
    # Fast pixel -> world-Y via KDTree on rear UV pixels
    r_px = np.stack([np.mod(ruv[:, 0], 1.0) * (w - 1), np.mod(ruv[:, 1], 1.0) * (h - 1)], axis=1)
    tree = cKDTree(r_px)
    yy, xx = np.where(m_arr)
    _, nn = tree.query(np.stack([xx, yy], axis=1))
    wy = rr[nn, 1]
    targ_rgb = np.stack([np.interp(wy, bin_y_a, bin_c_a[:, ch]) for ch in range(3)], axis=1)
    # Blend strongly (85%) to kill stark black/white vertical stripes while keeping slight organic shading
    col[yy, xx] = col[yy, xx] * 0.15 + targ_rgb * 0.85
    o = io.BytesIO()
    Image.fromarray(col.clip(0, 255).astype(np.uint8), "RGB").save(o, "JPEG", quality=92, subsampling=0)
    J = g.g
    J["images"][ci]["mimeType"] = "image/jpeg"
    g.new[J["images"][ci]["bufferView"]] = o.getvalue()
    print(f"  shark tail-stem stripes replaced across {len(yy)} rear-facing px from side flank colors")


def add_resource(g: Glb, a: np.ndarray, t: str, shape: str, code: int, target: int = 34962, **more) -> int:
    J = g.g
    arr = np.ascontiguousarray(a.astype(t))
    J["bufferViews"].append({"buffer": 0, "byteOffset": 0, "byteLength": arr.nbytes, "target": target})
    bvi = len(J["bufferViews"]) - 1
    g.new[bvi] = arr.tobytes()
    J["accessors"].append({"bufferView": bvi, "componentType": code, "count": len(arr), "type": shape, **more})
    return len(J["accessors"]) - 1


def find_bone_indices(g: Glb) -> dict[str, int]:
    """Return mapping `node_name -> skin_joint_slot` if skinned."""
    skins = g.g.get("skins") or []
    if not skins:
        return {}
    nodes = g.g["nodes"]
    return {nodes[ni].get("name", ""): slot for slot, ni in enumerate(skins[0]["joints"])}


def skin_flipper_verts(
    P: np.ndarray,
    span_t: np.ndarray,
    side: str,
    bone_map: dict[str, int],
    body_pos: np.ndarray,
    body_j: np.ndarray,
    body_w: np.ndarray,
    root_xyz: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """Skin flipper verts smoothly along Top/Mid/BottomFlipper.{L/R} if present; else nearest body spine vert."""
    j_out = np.zeros((len(P), 4), dtype=body_j.dtype)
    w_out = np.zeros((len(P), 4), dtype=np.float32)
    b_top = bone_map.get(f"TopFlipper.{side}")
    b_mid = bone_map.get(f"MidFlipper.{side}")
    b_bot = bone_map.get(f"BottomFlipper.{side}")
    if b_top is not None and b_mid is not None and b_bot is not None:
        for i, t in enumerate(span_t):
            if t < 0.45:
                f = t / 0.45
                j_out[i, 0], j_out[i, 1] = b_top, b_mid
                w_out[i, 0], w_out[i, 1] = 1.0 - f * 0.5, f * 0.5
            else:
                f = (t - 0.45) / 0.55
                j_out[i, 0], j_out[i, 1] = b_mid, b_bot
                w_out[i, 0], w_out[i, 1] = 0.5 * (1.0 - f), 0.5 + 0.5 * f
    else:
        # Attach rigidly to torso at the root point so pelvic/shark fins flex cleanly with the spine
        _, idx = cKDTree(body_pos).query(root_xyz[None, :])
        rj = body_j[int(idx[0])]
        rw = body_w[int(idx[0])].astype(np.float32)
        if body_w.dtype != np.float32:
            rw /= 255.0 if body_w.dtype == np.uint8 else 65535.0
        j_out[:] = rj
        w_out[:] = rw
    if body_w.dtype == np.uint8:
        w_final = np.round(w_out * 255.0).astype(np.uint8)
        w_final[:, 0] = np.clip(w_final[:, 0].astype(np.int32) + (255 - w_final.sum(axis=1)), 0, 255).astype(np.uint8)
        return j_out, w_final
    return j_out, w_out.astype(body_w.dtype)


def paint_remaining_belly_tone(g: Glb, prim: dict, pos: np.ndarray, nrm: np.ndarray, uv: np.ndarray, species: str) -> None:
    """
    Job 430 item 4: Paint over any dark shadow patches left on the underside/belly (dolphin tail stem,
    humpback between flipper roots, shark before tail) with the animal's own clean belly tone sampled
    from the brightest neutral-pale belly vertices — keeping dark slate flanks and throat pleats crisp!
    """
    ci, _ = g.sources(prim["material"])
    col = g.picture(ci).astype(np.float32)
    h, w = col.shape[:2]
    z_min, z_max = float(pos[:, 2].min()), float(pos[:, 2].max())
    length = z_max - z_min
    core = (pos[:, 2] > z_min + 0.15 * length) & (pos[:, 2] < z_max - 0.15 * length)
    flank = core & (nrm[:, 1] > -0.1) & (nrm[:, 1] < 0.3)
    hw = float(np.percentile(np.abs(pos[flank, 0]), 82)) if flank.any() else 0.1 * length

    # Sample clean pale belly target tone from mid-belly downward faces (`|x| < hw * 0.65`)
    sample_m = (nrm[:, 1] < -0.55) & (np.abs(pos[:, 0]) < hw * 0.65) & (pos[:, 2] > z_min + 0.38 * length) & (pos[:, 2] < z_max - 0.16 * length)
    if not sample_m.any():
        return
    suv = uv[sample_m]
    srgb = col[
        np.clip((np.mod(suv[:, 1], 1.0) * (h - 1)).round().astype(int), 0, h - 1),
        np.clip((np.mod(suv[:, 0], 1.0) * (w - 1)).round().astype(int), 0, w - 1),
    ]
    slum = srgb.mean(axis=1)
    # Use upper-middle pale belly percentile (p72) so we lift dark shadows smoothly to clean belly white-gray
    good = slum >= np.percentile(slum, 60)
    belly_rgb = np.median(srgb[good], axis=0) if good.any() else np.percentile(srgb, 75, axis=0)

    # Mask ALL central belly faces (extending onto lower tail-stem flanks for dolphin & shark!)
    z_lo = z_min + (0.02 if species in ("dolphin", "shark") else 0.24) * length
    z_hi = z_max - 0.06 * length
    tris = g.acc(prim["indices"]).reshape(-1, 3).astype(np.int32)
    tc = pos[tris].mean(axis=1)
    tn = nrm[tris].mean(axis=1)
    ny_lim = -0.14 if species == "dolphin" else -0.32
    x_lim = hw * (0.95 if species == "dolphin" else 0.80)
    b_tri = (tn[:, 1] < ny_lim) & (np.abs(tc[:, 0]) < x_lim) & (tc[:, 2] > z_lo) & (tc[:, 2] < z_hi)
    mask_im = Image.new("L", (w, h), 0)
    dr = ImageDraw.Draw(mask_im)
    for tri in tris[b_tri]:
        pts = [(float(np.mod(uv[vi, 0], 1.0) * (w - 1)), float(np.mod(uv[vi, 1], 1.0) * (h - 1))) for vi in tri]
        dr.polygon(pts, fill=255)
    m_arr = np.asarray(mask_im) > 0
    if not m_arr.any():
        return
    lum = col.mean(axis=2)
    # On humpback preserve crisp dark pleat lines (only lift large neutral dark blotches < 0.72 * belly_lum with low variance);
    # on dolphin & shark strongly replace dark charcoal shadow patches (< 0.88 * belly_lum) along the ventral centerline!
    b_lum = float(belly_rgb.mean())
    if species == "humpback":
        # Replace only the dark charcoal blotches right between/around the flipper roots (very dark < 75, neutral)
        chroma = col.max(axis=2) - col.min(axis=2)
        dark_w = np.clip((92.0 - lum) / 30.0, 0.0, 1.0) * np.clip((26.0 - chroma) / 14.0, 0.0, 1.0)
        w_paint = m_arr.astype(np.float32) * dark_w * 0.80
    else:
        dark_w = np.clip((b_lum * 0.96 - lum) / max(18.0, b_lum * 0.35), 0.0, 1.0)
        w_paint = m_arr.astype(np.float32) * dark_w * 0.90
    col = col * (1.0 - w_paint[..., None]) + belly_rgb[None, None, :] * w_paint[..., None]
    o = io.BytesIO()
    Image.fromarray(col.clip(0, 255).astype(np.uint8), "RGB").save(o, "JPEG", quality=92, subsampling=0)
    J = g.g
    J["images"][ci]["mimeType"] = "image/jpeg"
    g.new[J["images"][ci]["bufferView"]] = o.getvalue()
    print(f"  [{species}] painted dark belly patches -> {belly_rgb.round().astype(int).tolist()} ({int((w_paint > 0.1).sum())} px)")


def attach_sea_flippers(species: str, in_glb: str, flipper_sheet: str, out_glb: str, pelvic_sheet: str | None = None) -> None:
    g = Glb(in_glb)
    J = g.g
    mesh = next(m for m in J["meshes"] if m.get("name") == "body")
    prim = mesh["primitives"][0]
    attr = prim["attributes"]
    pos = g.acc(attr["POSITION"]).astype(np.float32)
    nrm = g.acc(attr["NORMAL"]).astype(np.float32)
    uv = g.acc(attr["TEXCOORD_0"]).astype(np.float32)
    jts = g.acc(attr["JOINTS_0"])
    wts = g.acc(attr["WEIGHTS_0"])
    old_idx = g.acc(prim["indices"]).astype(np.uint32).ravel()

    # Optional: clean shark rear tail-stem vertical black/white stripes + dark belly blotches BEFORE adding strip!
    if species == "shark":
        clean_shark_tail_stem_stripes(g, prim, pos, nrm, uv)
    paint_remaining_belly_tone(g, prim, pos, nrm, uv, species)

    # Measure core torso bounding box strictly in mid-body so roots embed reliably!
    z_min, z_max = float(pos[:, 2].min()), float(pos[:, 2].max())
    length = z_max - z_min
    y_min, y_max = float(pos[:, 1].min()), float(pos[:, 1].max())
    height = y_max - y_min

    bone_map = find_bone_indices(g)
    flip_slots = {slot for name, slot in bone_map.items() if "flip" in name.lower()}
    spine_slots = [slot for name, slot in bone_map.items() if "flip" not in name.lower() and name.lower() != "root"]
    # Smoothly redirect ONLY Flipper bone weights on the FLIPPERLESS torso vertices into the nearest spine/head bone,
    # keeping existing Spine1..4 / Tail / Head blending intact so `Swim` stays silky smooth with zero seam kink!
    if flip_slots and spine_slots:
        nodes = J["nodes"]
        skin_joints = J["skins"][0]["joints"]
        parents = {}
        for pi, nd in enumerate(nodes):
            for ch in nd.get("children", []):
                parents[ch] = pi
        def world_t(ni):
            t = np.array(nodes[ni].get("translation", [0, 0, 0]), dtype=np.float32)
            p = parents.get(ni)
            while p is not None:
                t = t + np.array(nodes[p].get("translation", [0, 0, 0]), dtype=np.float32)
                p = parents.get(p)
            return t
        s_pts = np.stack([world_t(skin_joints[sl]) for sl in spine_slots], axis=0)
        # Keep strictly chest/mid-spine bones (prefer Spine2/Spine3 over Tail!) for flipper-removed flank verts
        mid_spine = [sl for sl in spine_slots if any(k in nodes[skin_joints[sl]].get("name", "") for k in ("Spine1", "Spine2", "Spine3", "Spine4"))]
        use_slots = mid_spine if mid_spine else spine_slots
        u_pts = np.stack([world_t(skin_joints[sl]) for sl in use_slots], axis=0)
        jts = jts.copy()
        wts_f = wts.astype(np.float32).copy()
        if wts.dtype == np.uint8:
            wts_f /= 255.0
        elif wts.dtype == np.uint16:
            wts_f /= 65535.0
        n_fixed = 0
        for vi in range(len(pos)):
            changed = False
            for k in range(4):
                if int(jts[vi, k]) in flip_slots and wts_f[vi, k] > 1e-4:
                    changed = True
                    # Redirect to nearest chest/spine bone
                    dists = np.linalg.norm(u_pts - pos[vi][None, :], axis=1)
                    jts[vi, k] = use_slots[int(np.argmin(dists))]
            if changed:
                n_fixed += 1
        if n_fixed:
            if wts.dtype == np.uint8:
                wts = np.round(wts_f / np.maximum(wts_f.sum(1, keepdims=True), 1e-8) * 255.0).astype(np.uint8)
            elif wts.dtype == np.uint16:
                wts = np.round(wts_f / np.maximum(wts_f.sum(1, keepdims=True), 1e-8) * 65535.0).astype(np.uint16)
            else:
                wts = wts_f / np.maximum(wts_f.sum(1, keepdims=True), 1e-8)
            print(f"  [{species}] redirected Flipper bone slots on {n_fixed} torso verts -> smooth spine blend")

    # Helper: measure actual belly surface Y at (x, z) so pelvic/pectoral roots embed cleanly inside the hull!
    def belly_y_at(zc: float) -> float:
        sl = pos[(np.abs(pos[:, 2] - zc) < 0.045 * length) & (np.abs(pos[:, 0]) < 0.12 * length)]
        return float(np.percentile(sl[:, 1], 10)) if len(sl) > 5 else y_min + 0.30 * height

    # Helper: measure torso half-width at a given (z, y) slice
    def torso_half_w(zc: float, yc: float) -> float:
        sl = pos[(np.abs(pos[:, 2] - zc) < 0.045 * length) & (np.abs(pos[:, 1] - yc) < 0.12 * height)]
        return float(np.percentile(np.abs(sl[:, 0]), 90)) if len(sl) > 5 else 0.1 * length

    bone_map = find_bone_indices(g)
    print(f"[{species}] len={length:.3f}m h={height:.3f}m bones={sorted([k for k in bone_map if 'Flip' in k or 'Spine' in k])}")

    # Species-specific tuned flipper specs (matching original body.png placement + Notes embed depth!)
    sheets = []
    specs = []
    if species == "dolphin":
        sheets.append(split_sheet(flipper_sheet, trim_top_frac=0.04))
        zc, yc = z_min + 0.64 * length, y_min + 0.25 * height
        hw = torso_half_w(zc, yc)
        embed = 0.04  # 4 cm inside body (3-5 cm rule!)
        specs.append(dict(
            sheet_idx=0, length_m=0.22 * length + embed, thick=0.14,
            rx=max(0.02, hw - embed), ry=yc, rz=zc,
            droop_deg=42.0, sweep_deg=32.0, pitch_deg=12.0, curve_back=0.14, use_flip_bones=True,
        ))
    elif species == "humpback":
        sheets.append(split_sheet(flipper_sheet, trim_top_frac=0.08))
        zc, yc = z_min + 0.67 * length, y_min + 0.25 * height
        hw = torso_half_w(zc, yc)
        embed = 0.22  # 22 cm inside whale body (~20 cm rule!)
        specs.append(dict(
            sheet_idx=0, length_m=0.33 * length + embed, thick=0.13,
            rx=max(0.10, hw - embed), ry=yc, rz=zc,
            droop_deg=38.0, sweep_deg=24.0, pitch_deg=8.0, curve_back=0.06, use_flip_bones=True,
        ))
    elif species == "shark":
        sheets.append(split_sheet(flipper_sheet, trim_top_frac=0.05))
        zc, yc = z_min + 0.61 * length, y_min + 0.29 * height
        hw = torso_half_w(zc, yc)
        embed = 0.04  # 4 cm inside body
        specs.append(dict(
            sheet_idx=0, length_m=0.23 * length + embed, thick=0.12,
            rx=max(0.02, hw - embed), ry=yc, rz=zc,
            droop_deg=32.0, sweep_deg=30.0, pitch_deg=10.0, curve_back=0.06, use_flip_bones=True,
        ))
        if pelvic_sheet:
            sheets.append(split_sheet(pelvic_sheet, trim_top_frac=0.06))
            pz = z_min + 0.38 * length
            py = belly_y_at(pz) + 0.055  # 5.5 cm UP inside the actual rear belly surface (zero floating gap!)
            phw = torso_half_w(pz, py)
            p_emb = 0.035
            specs.append(dict(
                sheet_idx=1, length_m=0.085 * length + p_emb, thick=0.13,
                rx=max(0.015, phw * 0.65 - p_emb * 0.3), ry=py, rz=pz,
                droop_deg=44.0, sweep_deg=34.0, pitch_deg=8.0, curve_back=0.04, use_flip_bones=False,
            ))
    else:
        raise SystemExit(f"Unknown species {species}")

    strip_share = 0.22
    old_v_scale, u_ranges = append_strip_to_image(g, prim, sheets, strip_share=strip_share)
    # Rescale existing body UVs (and any other primitive sharing the baseColorTexture)
    mat_bc = J["materials"][prim["material"]]["pbrMetallicRoughness"]["baseColorTexture"]
    for m in J["meshes"]:
        for q in m["primitives"]:
            if q is not prim and J["materials"][q["material"]]["pbrMetallicRoughness"].get("baseColorTexture") == mat_bc:
                quv = g.acc(q["attributes"]["TEXCOORD_0"]).astype(np.float32) * np.array([1.0, old_v_scale], np.float32)
                q["attributes"]["TEXCOORD_0"] = add_resource(g, quv, "f4", "VEC2", 5126)

    new_P, new_N, new_U, new_J, new_W, new_F = [pos], [nrm], [uv * np.array([1.0, old_v_scale], np.float32)], [jts], [wts], [old_idx]
    v_cursor = len(pos)
    for sp in specs:
        u0, u1 = u_ranges[sp["sheet_idx"]]
        on_mask = sheets[sp["sheet_idx"]][0][1]
        for side_sign, side_lbl in ((1.0, "L"), (-1.0, "R")):
            root = np.array([side_sign * sp["rx"], sp["ry"], sp["rz"]], dtype=np.float32)
            P, N, U, F, span_t = build_single_flipper(
                on_mask,
                sp["length_m"],
                sp["thick"],
                side_sign,
                root,
                sp["droop_deg"],
                sp["sweep_deg"],
                sp["pitch_deg"],
                sp["curve_back"],
                u0,
                u1,
                old_v_scale,
                1.0,
            )
            fj, fw = skin_flipper_verts(
                P, span_t, side_lbl,
                bone_map if sp["use_flip_bones"] else {},
                pos, jts, wts, root,
            )
            new_P.append(P); new_N.append(N); new_U.append(U); new_J.append(fj); new_W.append(fw)
            new_F.append((F + v_cursor).astype(np.uint32).ravel())
            v_cursor += len(P)
            print(f"  + fin sheet={sp['sheet_idx']} side={side_lbl} root={np.round(root,3).tolist()} len={sp['length_m']:.3f}m tris={len(F)}")

    P_all = np.concatenate(new_P, axis=0)
    N_all = np.concatenate(new_N, axis=0)
    U_all = np.concatenate(new_U, axis=0)
    J_all = np.concatenate(new_J, axis=0)
    W_all = np.concatenate(new_W, axis=0)
    F_all = np.concatenate(new_F, axis=0)

    # Write JOINTS_0 as uint8 (5121) and WEIGHTS_0 as normalized uint8 (5121) matching flat.py/Bloodlathe WebGPU layout!
    J_u8 = np.clip(np.round(J_all), 0, 255).astype(np.uint8)
    W_f = W_all.astype(np.float32)
    W_sum = np.maximum(W_f.sum(axis=1, keepdims=True), 1e-8)
    W_u8 = np.round((W_f / W_sum) * 255.0).astype(np.uint8)
    attr["POSITION"] = add_resource(g, P_all, "f4", "VEC3", 5126, min=P_all.min(0).tolist(), max=P_all.max(0).tolist())
    attr["NORMAL"] = add_resource(g, N_all, "f4", "VEC3", 5126)
    attr["TEXCOORD_0"] = add_resource(g, U_all, "f4", "VEC2", 5126)
    attr["JOINTS_0"] = add_resource(g, J_u8, "u1", "VEC4", 5121)
    attr["WEIGHTS_0"] = add_resource(g, W_u8, "u1", "VEC4", 5121, normalized=True)
    prim["indices"] = add_resource(g, F_all, "u4", "SCALAR", 5125, target=34963)
    g.save(out_glb)
    print(f"[{species}] saved {out_glb} ({len(F_all)//3} total tris)")


if __name__ == "__main__":
    if len(sys.argv) < 5:
        sys.exit(__doc__)
    attach_sea_flippers(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5] if len(sys.argv) > 5 else None)
