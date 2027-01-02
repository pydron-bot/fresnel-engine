#!/usr/bin/env python3
"""
Job 417 · scripts/lathe/hair.py — Procedural alpha-cutout hair & beard cards for carved people.

Written purely from first principles (zero external code, textures, or pictures):
  1. Estimates 2D strand-flow direction directly from the model's painted hair texture
     (plus normal map when present) using a luminance structure tensor, projected into
     3D along the skull tangent frame with gravity droop and smooth edge feathering
     at forehead, temples, ears, and nape.
  2. Generates ONE 512x512 RGBA WebP atlas containing 8 distinct tapered wavy hair
     strand clumps tinted from the character's own hair-mask luminance quantiles
     (root-darkened AO -> silky tip sheen), with RGB cleanly dilated into all alpha=0
     pixels so alphaTest (alphaMode: "MASK", alphaCutoff: 0.48, no blending!) produces
     ZERO halos against bright skies.
  3. Builds curved 3-segment ribbon strips (6 tris/card, strictly <= 6,000 tris total)
     sharing the exact vertex layout of `body` (`POSITION`, `NORMAL`, `TEXCOORD_0`,
     `JOINTS_0`, `WEIGHTS_0`) and smooth outward-blended spherical normals so highlights
     read cleanly from front, behind, and overhead.
  4. Tags the hair mesh with `extras.hideAtMeters = 8.0` and optionally adds 1-3 swing
     bones (`hair_back`, `hair_left`, `hair_right`) parented to `head` for longer hair.

Usage:
    python3 scripts/lathe/hair.py <in.glb> <out.glb> [--mode=auto|swept|braid|short] [--beard] [--cards=750] [--swing=0|1|3]
"""
from __future__ import annotations

import io
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from glb import Glb  # noqa: E402


def _get_image(g: Glb, mat_idx: int, key: str = "baseColorTexture") -> np.ndarray | None:
    mat = g.g["materials"][mat_idx]
    info = mat["pbrMetallicRoughness"].get(key) if key == "baseColorTexture" else mat.get(key)
    if not info:
        return None
    tex = g.g["textures"][info["index"]]
    src = tex.get("source", tex.get("extensions", {}).get("EXT_texture_webp", {}).get("source"))
    if src is None:
        return None
    return np.clip(g.picture(src), 0, 255).astype(np.float32)


def _structure_tensor_flow(rgb: np.ndarray, normal_rgb: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
    """Compute dominant strand tangent (tu, tv) per texel via luminance + normal structure tensor."""
    gray = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    gray = gaussian_filter(gray, 1.0)
    gy, gx = np.gradient(gray)
    if normal_rgb is not None and normal_rgb.shape[:2] == rgb.shape[:2]:
        nx = (normal_rgb[..., 0] / 127.5 - 1.0) * 18.0
        ny = (normal_rgb[..., 1] / 127.5 - 1.0) * 18.0
        gx = gx + nx
        gy = gy - ny
    jxx = gaussian_filter(gx * gx, 2.5)
    jyy = gaussian_filter(gy * gy, 2.5)
    jxy = gaussian_filter(gx * gy, 2.5)
    # Eigenvector of SMALLEST eigenvalue = direction along strands
    theta = 0.5 * np.arctan2(2.0 * jxy, jxx - jyy) + math.pi * 0.5
    return np.cos(theta).astype(np.float32), np.sin(theta).astype(np.float32)


def _build_strand_atlas(tones: np.ndarray, size: int = 512, n_cols: int = 8, seed: int = 7) -> np.ndarray:
    """Create 1 RGBA atlas with `n_cols` tapered wavy multi-strand hair cards.
    Dilates RGB into every alpha=0 texel to eliminate bright-sky halos under mipmapping!
    """
    rng = np.random.default_rng(seed)
    col_w = size // n_cols
    rgba = np.zeros((size, size, 4), dtype=np.float32)
    yy = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]

    for c in range(n_cols):
        x0 = c * col_w
        tone = tones[c % len(tones)].astype(np.float32)
        xx = np.linspace(0.0, 1.0, col_w, dtype=np.float32)[None, :]
        mask = np.zeros((size, col_w), dtype=np.float32)
        shade = np.zeros((size, col_w), dtype=np.float32)

        # Draw 10-14 silky fine tapered locks fading strictly to alpha=0 on ALL 4 edges (zero flat card corners!)
        n_strands = int(rng.integers(10, 15))
        for _ in range(n_strands):
            cx_root = float(rng.uniform(0.18, 0.82))
            amp = float(rng.uniform(0.014, 0.040))
            freq = float(rng.uniform(0.8, 1.6))
            phase = float(rng.uniform(0.0, math.tau))
            end_v = float(rng.uniform(0.62, 0.95))
            w_base = float(rng.uniform(0.022, 0.038))
            t_gain = float(rng.uniform(0.95, 1.05))

            drift = (cx_root - 0.5) * -0.62 * (yy ** 1.15)
            cx = cx_root + drift + amp * np.sin(yy * freq * math.pi + phase) * (0.15 + 0.85 * yy)
            # Zero-alpha margin on BOTH root (yy<=0.04) and tip (yy>=end_v) and sides (xx near 0/1)
            env_v = (np.clip((yy - 0.04) / 0.24, 0.0, 1.0) ** 0.9) * (np.clip((end_v - yy) / max(end_v * 0.58, 0.24), 0.0, 1.0) ** 1.15)
            env_u = np.clip(np.minimum(xx, 1.0 - xx) / 0.14, 0.0, 1.0)
            half_w = np.maximum(w_base * env_v, 1e-4)
            dist = np.abs(xx - cx) / half_w
            s_a = (np.clip(1.0 - dist * dist, 0.0, 1.0) ** 0.78) * env_u
            s_a *= ((yy >= 0.04) & (yy <= end_v)).astype(np.float32)
            higher = s_a > mask
            mask = np.maximum(mask, s_a)
            cyl = 0.94 + 0.09 * (1.0 - np.clip(dist, 0.0, 1.0) ** 2)
            shade = np.where(higher, t_gain * cyl, shade)

        # Match sculpted hair luminance closely (zero dark charcoal or chalky gray blotches!)
        ao = 0.93 + 0.07 * (yy ** 0.70)
        col = np.clip(tone[None, None, :] * shade[..., None] * ao[..., None], 0.0, 255.0)
        rgba[:, x0:x0 + col_w, :3] = col
        rgba[:, x0:x0 + col_w, 3] = np.clip(mask * 250.0, 0.0, 255.0)

    # CRITICAL FOR ZERO BRIGHT-SKY HALO: flood transparent texels with nearby strand RGB!
    opaque = rgba[..., 3] > 80.0
    if opaque.any():
        near = distance_transform_edt(~opaque, return_distances=False, return_indices=True)
        rgba[..., :3] = rgba[tuple(near)][..., :3]
    return np.clip(rgba, 0, 255).astype(np.uint8)


def _node_world_mats(g: Glb) -> list[np.ndarray]:
    nodes = g.g["nodes"]
    parents = [-1] * len(nodes)
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parents[c] = i
    cache: list[np.ndarray | None] = [None] * len(nodes)

    def local(i: int) -> np.ndarray:
        n = nodes[i]
        if "matrix" in n:
            return np.array(n["matrix"], dtype=np.float64).reshape(4, 4).T
        m = np.eye(4, dtype=np.float64)
        s = n.get("scale", [1, 1, 1])
        t = n.get("translation", [0, 0, 0])
        if "rotation" in n:
            x, y, z, w = n["rotation"]
            m[:3, :3] = np.array([
                [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
            ])
        m[:3, :3] *= np.array(s, dtype=np.float64)[None, :]
        m[:3, 3] = t
        return m

    def world(i: int) -> np.ndarray:
        if cache[i] is not None:
            return cache[i]  # type: ignore[return-value]
        m = local(i)
        if parents[i] >= 0:
            m = world(parents[i]) @ m
        cache[i] = m
        return m

    return [world(i) for i in range(len(nodes))]


def _detect_hair_and_beard(
    v: np.ndarray,
    n: np.ndarray,
    uv: np.ndarray,
    img: np.ndarray,
    head_pos: np.ndarray,
    y_top: float,
    want_beard: bool,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Identify hair vertices, optional beard vertices, and median cheek skin RGB."""
    H, W = img.shape[:2]
    rgb = img[(uv[:, 1] * H).astype(int).clip(0, H - 1), (uv[:, 0] * W).astype(int).clip(0, W - 1)]
    r, g_c, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    lum = rgb.mean(axis=1)
    sat = (rgb.max(axis=1) - rgb.min(axis=1)) / np.maximum(rgb.max(axis=1), 1.0)
    dx = v[:, 0] - head_pos[0]
    dy = v[:, 1] - y_top
    dz = v[:, 2] - head_pos[2]

    # Sample cheek skin color from upper-front center-ish zone
    cheek_m = (dy > -0.145) & (dy < -0.095) & (np.abs(dx) > 0.025) & (np.abs(dx) < 0.068) & (dz > 0.04) & (r - b > 18.0) & (lum > 110.0)
    skin_rgb = np.median(rgb[cheek_m], axis=0) if cheek_m.sum() > 8 else np.array([196.0, 146.0, 128.0])
    skin_sat = float((skin_rgb.max() - skin_rgb.min()) / max(skin_rgb.max(), 1.0))
    skin_dist = np.linalg.norm(rgb - skin_rgb[None, :], axis=1)

    in_head = (dy >= -0.255) & (np.abs(dx) <= 0.135) & (np.abs(dz) <= 0.165)

    # Dark hair (brown/black/auburn) OR silver/white hair (low saturation relative to skin!)
    is_dark_hair = (lum < 98.0) & (skin_dist > 34.0) & (dy >= -0.215)
    is_silver_hair = (sat < max(0.16, skin_sat * 0.58)) & (lum > 105.0) & (skin_dist > 30.0) & ((dy >= -0.10) | (dz < 0.03) | (np.abs(dx) > 0.065))

    # Determine dominant hair type on the upper crown (dy > -0.065)
    crown = in_head & (dy > -0.065)
    crown_lum = float(np.median(lum[crown])) if crown.sum() > 10 else 60.0
    is_silver_person = crown_lum > 120.0

    if is_silver_person:
        hair_m = in_head & ((is_silver_hair) | ((lum < 130.0) & (sat < 0.18) & (dy > -0.17) & (skin_dist > 35.0)))
    else:
        hair_m = in_head & is_dark_hair

    # Prevent forward stray cards over forehead/brows!
    hair_m &= ~((dz > 0.038) & (dy < -0.055) & (dy > -0.175) & (np.abs(dx) < 0.082))

    # Exclude lower neck collar below skull base
    hair_m &= ~((dy < -0.175) & (dz > -0.02))

    beard_m = np.zeros(len(v), dtype=bool)
    if want_beard:
        # Silver/white or dark beard around jaw, chin, upper lip (avoid mouth opening center!)
        jaw_zone = (dy < -0.140) & (dy > -0.265) & (dz > 0.005) & (np.abs(dx) < 0.088)
        mouth_hole = (dy > -0.182) & (dy < -0.155) & (dz > 0.065) & (np.abs(dx) < 0.030)
        if is_silver_person:
            beard_m = jaw_zone & ~mouth_hole & (sat < max(0.20, skin_sat * 0.65)) & (lum > 95.0) & (skin_dist > 26.0)
        else:
            beard_m = jaw_zone & ~mouth_hole & (lum < 90.0) & (skin_dist > 32.0)

    return hair_m, beard_m, rgb


def main() -> int:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    in_path = Path(sys.argv[1])
    out_path = Path(sys.argv[2])
    if not in_path.exists():
        sys.exit(f"Input model not found: {in_path}")
    opts = dict(a[2:].split("=", 1) for a in sys.argv[3:] if a.startswith("--") and "=" in a)
    flags = {a[2:] for a in sys.argv[3:] if a.startswith("--") and "=" not in a}

    mode = opts.get("mode", "auto")
    max_cards = min(int(opts.get("cards", "760")), 1000)  # 6 tris/card -> <= 6,000 tris!
    want_beard = "beard" in flags
    outline_only = "outline-only" in flags
    n_swing = int(opts.get("swing", "0"))

    src = Glb(str(in_path))
    g = json.loads(json.dumps(src.g))
    raw_bin = bytearray(src.b[src.base:])

    # Locate body mesh & head joint
    body_mesh = next(m for m in g["meshes"] if m["name"] == "body")
    pr = body_mesh["primitives"][0]
    a = pr["attributes"]
    v = src.acc(a["POSITION"]).astype(np.float64)
    n = src.acc(a["NORMAL"]).astype(np.float64)
    uv = src.acc(a["TEXCOORD_0"]).astype(np.float64)
    j = src.acc(a["JOINTS_0"]).astype(np.int32)
    w = src.acc(a["WEIGHTS_0"]).astype(np.float64)
    mat_idx = pr["material"]

    img = _get_image(src, mat_idx, "baseColorTexture")
    norm_img = _get_image(src, mat_idx, "normalTexture")
    assert img is not None, "body mesh has no baseColorTexture"
    H, W = img.shape[:2]

    wm = _node_world_mats(src)
    skin = g["skins"][0]
    j_names = [g["nodes"][ji].get("name", "") for ji in skin["joints"]]
    head_slot = j_names.index("head")
    head_node_i = skin["joints"][head_slot]
    head_pos = wm[head_node_i][:3, 3].copy()
    # Skull top & approximate sphere center for silky spherical normals
    y_top = float(v[:, 1].max())
    head_center = np.array([head_pos[0], y_top - 0.115, head_pos[2] - 0.005], dtype=np.float64)

    hair_m, beard_m, v_rgb = _detect_hair_and_beard(v, n, uv, img, head_pos, y_top, want_beard)
    hair_idxs = np.flatnonzero(hair_m)
    beard_idxs = np.flatnonzero(beard_m)
    print(f"Detected hair verts={len(hair_idxs)}, beard verts={len(beard_idxs)} (mode={mode})")
    if len(hair_idxs) < 20:
        sys.exit("Too few hair vertices detected on body mesh!")

    # Sample 8 tight cohesive tones around the character's true hair median
    # For silver/white outline-only hair, use crown-only upper quantiles so white hair never picks dark gray!
    tone_pool = v_rgb[np.concatenate([hair_idxs, beard_idxs]) if len(beard_idxs) else hair_idxs]
    lums = tone_pool.mean(axis=1)
    med_lum = float(np.median(lums))
    if med_lum > 120.0 and outline_only:
        clean_mask = (lums >= med_lum * 0.88) & (lums <= med_lum * 1.18)
        qs = np.linspace(40, 92, 8)
    else:
        clean_mask = (lums >= med_lum * 0.74) & (lums <= med_lum * 1.24)
        qs = np.linspace(30, 82, 8)
    if clean_mask.sum() >= 16:
        tone_pool = tone_pool[clean_mask]
        lums = tone_pool.mean(axis=1)
    tones = np.asarray([tone_pool[np.argmin(np.abs(lums - np.percentile(lums, q)))] for q in qs], dtype=np.float32)
    atlas_rgba = _build_strand_atlas(tones, size=512, n_cols=8, seed=11)

    # Compute 2D structure-tensor strand flow from the painted head sheet (+ normal map)
    flow_u, flow_v = _structure_tensor_flow(img, norm_img)
    # Build approximate vertex tangent frame (tu, tv) from UV triangle gradients
    idx = src.acc(pr["indices"]).astype(np.int32).reshape(-1, 3)
    tan_u = np.zeros_like(v)
    tan_v = np.zeros_like(v)
    p0, p1, p2 = v[idx[:, 0]], v[idx[:, 1]], v[idx[:, 2]]
    u0, u1, u2 = uv[idx[:, 0]], uv[idx[:, 1]], uv[idx[:, 2]]
    e1, e2 = p1 - p0, p2 - p0
    du1, dv1 = u1[:, 0] - u0[:, 0], u1[:, 1] - u0[:, 1]
    du2, dv2 = u2[:, 0] - u0[:, 0], u2[:, 1] - u0[:, 1]
    det = du1 * dv2 - du2 * dv1
    ok = np.abs(det) > 1e-8
    inv_d = np.where(ok, 1.0 / np.where(ok, det, 1.0), 0.0)
    tu_f = inv_d[:, None] * (dv2[:, None] * e1 - dv1[:, None] * e2)
    tv_f = inv_d[:, None] * (-du2[:, None] * e1 + du1[:, None] * e2)
    for k in range(3):
        np.add.at(tan_u, idx[:, k], tu_f)
        np.add.at(tan_v, idx[:, k], tv_f)

    # Choose card budget & dimensions by hair style
    if mode == "auto":
        if want_beard:
            mode = "swept"
        elif (y_top - v[hair_idxs, 1].min()) > 0.19:
            mode = "braid"
        else:
            mode = "short"

    # Optional 1-3 swing bones (`hair_back`, `hair_left`, `hair_right`) parented to `head`!
    ibm_arr = src.acc(skin["inverseBindMatrices"]).astype("<f4").copy()
    swing_slots: dict[str, int] = {}
    if n_swing > 0:
        swing_defs = [
            ("hair_back", np.array([head_pos[0], y_top - 0.175, head_pos[2] - 0.088])),
        ]
        if n_swing >= 3:
            swing_defs += [
                ("hair_left", np.array([head_pos[0] + 0.078, y_top - 0.165, head_pos[2] - 0.025])),
                ("hair_right", np.array([head_pos[0] - 0.078, y_top - 0.165, head_pos[2] - 0.025])),
            ]
        head_wm = wm[head_node_i]
        head_inv = np.linalg.inv(head_wm)
        new_ibms = []
        for sname, sworld in swing_defs[:n_swing]:
            local_t = (head_inv @ np.array([sworld[0], sworld[1], sworld[2], 1.0]))[:3]
            new_ni = len(g["nodes"])
            g["nodes"].append({"name": sname, "translation": [float(x) for x in local_t]})
            g["nodes"][head_node_i].setdefault("children", []).append(new_ni)
            slot = len(skin["joints"])
            skin["joints"].append(new_ni)
            swing_slots[sname] = slot
            # IBM = inverse(world matrix at rest) -> pure translation inverse in GLTF column-major flat!
            swm = head_wm.copy()
            swm[:3, 3] = sworld
            new_ibms.append(np.linalg.inv(swm).T.astype("<f4"))
        ibm_arr = np.vstack([ibm_arr.reshape(-1, 4, 4), np.stack(new_ibms, axis=0)]).reshape(-1, 16)

    # Subsample hair/beard roots evenly across skull + beard
    rng = np.random.default_rng(19)
    n_beard_cards = min(int(max_cards * 0.28), len(beard_idxs)) if want_beard and len(beard_idxs) > 0 else 0
    n_hair_cards = max_cards - n_beard_cards
    # Stratified sampling weighted lightly away from bare edges so coverage is lush everywhere
    def sample_roots(pool: np.ndarray, count: int) -> np.ndarray:
        if len(pool) <= count:
            return pool
        # Farthest-ish grid-hash spread using shuffled 4 mm voxels for even density across crown, back, and sides!
        p = v[pool]
        vox = np.floor(p / 0.011).astype(np.int64)
        order = rng.permutation(len(pool))
        picked, seen = [], set()
        for oi in order:
            key = (int(vox[oi, 0]), int(vox[oi, 1]), int(vox[oi, 2]))
            if key not in seen:
                seen.add(key)
                picked.append(int(pool[oi]))
                if len(picked) >= count:
                    break
        if len(picked) < count:
            rest = [int(pool[oi]) for oi in order if int(pool[oi]) not in set(picked)]
            picked.extend(rest[:count - len(picked)])
        return np.asarray(picked, dtype=np.int32)

    roots_h = sample_roots(hair_idxs, n_hair_cards)
    roots_b = sample_roots(beard_idxs, n_beard_cards) if n_beard_cards > 0 else np.zeros(0, dtype=np.int32)

    # Card boundary feathering: distance from each hair root to nearest non-hair vertex (forehead/temples/nape)
    from scipy.spatial import cKDTree
    non_hair_pts = v[~hair_m & (v[:, 1] > y_top - 0.27)]
    nh_tree = cKDTree(non_hair_pts) if len(non_hair_pts) > 0 else None

    if outline_only and nh_tree is not None:
        # Keep ONLY hairline/silhouette outline hair roots (no interior carpet, no glued-on tips!)
        dists_all, _ = nh_tree.query(v[hair_idxs], k=1)
        outline_pool = hair_idxs[(dists_all < 0.022) & (v[hair_idxs, 2] < head_pos[2] + 0.055)]
        if len(outline_pool) >= 24:
            roots_h = sample_roots(outline_pool, min(n_hair_cards, len(outline_pool)))
            print(f"Outline-only mode: {len(roots_h)} rim roots (from {len(outline_pool)} rim verts)")

    # Build 3-segment curved ribbon cards (4 rows x 2 cols = 8 verts, 6 tris per card!)
    pos_l, nrm_l, uv_l, jnt_l, wgt_l, idx_l = [], [], [], [], [], []
    v_off = 0

    def add_card(vi: int, is_beard: bool):
        nonlocal v_off
        p0 = v[vi]
        ns = n[vi] / max(float(np.linalg.norm(n[vi])), 1e-8)
        # Edge feather factor (0 near hairline/temples -> 1 deep inside crown/back)
        if not is_beard and nh_tree is not None:
            ed = float(nh_tree.query(p0, k=1)[0])
            edge_f = float(np.clip((ed - 0.004) / 0.024, 0.32, 1.0))
        else:
            edge_f = 0.78

        # Strand flow from structure tensor projected onto skull tangent plane
        iu = int(np.clip(uv[vi, 0] * W, 0, W - 1))
        iv = int(np.clip(uv[vi, 1] * H, 0, H - 1))
        d3 = tan_u[vi] * float(flow_u[iv, iu]) + tan_v[vi] * float(flow_v[iv, iu])
        # Project tangent perpendicular to normal
        d3 = d3 - ns * float(np.dot(d3, ns))
        dl = float(np.linalg.norm(d3))
        if dl < 1e-5:
            d3 = np.array([0.0, -1.0, 0.0]) - ns * (-ns[1])
            dl = max(float(np.linalg.norm(d3)), 1e-5)
        d3 /= dl

        # Enforce natural gravity/sweep flow so strands never flip upward off the nape or ears!
        grav = np.array([0.0, -1.0, 0.0])
        if is_beard:
            d3 = d3 * 0.15 + grav * 0.90 + np.array([0.0, 0.0, -0.10])
        elif mode == "swept":
            back_bias = np.array([0.0, -0.35, -0.92]) if p0[1] > y_top - 0.085 else np.array([0.0, -0.95, -0.25])
            if np.dot(d3, back_bias) < 0:
                d3 = -d3
            d3 = d3 * 0.25 + back_bias * 0.75
        elif mode == "braid":
            down = np.array([0.0, -0.82, -0.57])
            if np.dot(d3, down) < 0:
                d3 = -d3
            d3 = d3 * 0.22 + down * 0.78
        else:
            pref = np.array([0.0, -0.88, -0.28]) if p0[1] < y_top - 0.055 else np.array([0.0, -0.25, -0.95])
            if np.dot(d3, pref) < 0:
                d3 = -d3
            d3 = d3 * 0.20 + pref * 0.80
        d3 = d3 - ns * float(np.dot(d3, ns))
        d3 /= max(float(np.linalg.norm(d3)), 1e-6)

        side = np.cross(ns, d3)
        side /= max(float(np.linalg.norm(side)), 1e-6)

        # Tighter, silkier lengths & flatter loft against skull -> seamless layered hair, zero confetti flecks!
        if is_beard:
            length = float(rng.uniform(0.020, 0.032)) * edge_f
            half_w = float(rng.uniform(0.0095, 0.0145))
            loft = float(rng.uniform(0.0014, 0.0036))
        elif mode == "swept":
            length = float(rng.uniform(0.028, 0.048)) * edge_f
            half_w = float(rng.uniform(0.010, 0.0155)) * (0.76 + 0.24 * edge_f)
            loft = float(rng.uniform(0.0012, 0.0032)) * edge_f
        elif mode == "braid":
            # Keep temples & overhead strictly flush and half-length (zero spiky tufts!)
            is_temple_or_top = (abs(p0[0] - head_pos[0]) > 0.052) or (p0[1] > y_top - 0.082)
            t_scale = 0.50 if is_temple_or_top else 0.85
            length = float(rng.uniform(0.020, 0.032)) * edge_f * t_scale
            half_w = float(rng.uniform(0.0080, 0.0120)) * (0.74 + 0.26 * edge_f)
            loft = float(rng.uniform(0.0004, 0.0012 if is_temple_or_top else 0.0020)) * edge_f
        else:
            length = float(rng.uniform(0.015, 0.026)) * edge_f
            half_w = float(rng.uniform(0.0075, 0.0115)) * (0.74 + 0.26 * edge_f)
            loft = float(rng.uniform(0.0008, 0.0020)) * edge_f
        if outline_only:
            length *= 0.65
            loft = float(rng.uniform(0.0003, 0.0010))

        # Exact closest RGB column match (NO random jitter into charcoal/white patches!)
        col_i = int(np.argmin(np.linalg.norm(tones - v_rgb[vi], axis=1)))
        u0 = (col_i + 0.06) / 8.0
        u1 = (col_i + 0.94) / 8.0

        # Optional swing bone weighting near card tips on lower rear/side hair
        sw_slot = -1
        if swing_slots and not is_beard and p0[1] < y_top - 0.12:
            if p0[2] < head_pos[2] - 0.03 and "hair_back" in swing_slots:
                sw_slot = swing_slots["hair_back"]
            elif p0[0] > head_pos[0] + 0.05 and "hair_left" in swing_slots:
                sw_slot = swing_slots["hair_left"]
            elif p0[0] < head_pos[0] - 0.05 and "hair_right" in swing_slots:
                sw_slot = swing_slots["hair_right"]

        for row in range(4):
            t = row / 3.0
            # Root sits 2 mm INSIDE shell -> zero floating roots; arch peaks at t=0.45, tapers smoothly down
            arch = -0.002 + loft * math.sin(t * math.pi * 0.88)
            droop = -0.006 * (t * t) if not is_beard else -0.004 * (t * t)
            center = p0 + d3 * (length * t) + ns * arch + np.array([0.0, droop, 0.0])
            w_t = half_w * (1.0 - 0.45 * (t * t))
            # Smooth outward spherical normal blended 72% sphere + 28% surface normal (silky from ALL angles!)
            sph = center - head_center
            sph /= max(float(np.linalg.norm(sph)), 1e-6)
            vn = sph * 0.72 + ns * 0.28
            vn /= max(float(np.linalg.norm(vn)), 1e-6)
            sw_w = (0.35 * t) if sw_slot >= 0 else 0.0
            for sgn, u_c in ((-1.0, u0), (1.0, u1)):
                pos_l.append(center + side * (w_t * sgn))
                nrm_l.append(vn)
                uv_l.append([u_c, 0.02 + 0.96 * t])
                if sw_slot >= 0 and sw_w > 0.01:
                    jnt_l.append([head_slot, sw_slot, 0, 0])
                    wgt_l.append([1.0 - sw_w, sw_w, 0.0, 0.0])
                else:
                    jnt_l.append([head_slot, 0, 0, 0])
                    wgt_l.append([1.0, 0.0, 0.0, 0.0])
        for row in range(3):
            b0 = v_off + row * 2
            # Winding cross(e1, e2) must match +ns (outward from skull), NOT -ns!
            idx_l.append([b0, b0 + 2, b0 + 1])
            idx_l.append([b0 + 1, b0 + 2, b0 + 3])
        v_off += 8

    for vi in roots_h:
        add_card(int(vi), is_beard=False)
    for vi in roots_b:
        add_card(int(vi), is_beard=True)

    hp = np.asarray(pos_l, dtype="<f4")
    hn = np.asarray(nrm_l, dtype="<f4")
    hu = np.asarray(uv_l, dtype="<f4")
    hj = np.asarray(jnt_l, dtype="u1")
    hw = np.asarray(wgt_l, dtype="<f4")
    hi = np.asarray(idx_l, dtype="<u2").reshape(-1)
    n_tris = len(hi) // 3
    print(f"Generated {n_tris // 6} hair/beard cards ({n_tris} tris, swing_bones={list(swing_slots.keys())})")

    # Append geometry, IBM override, and 512x512 RGBA WebP atlas directly into GLB binary!
    def add_bytes(data: bytes, target: int | None = None) -> int:
        while len(raw_bin) % 4:
            raw_bin.append(0)
        off = len(raw_bin)
        raw_bin.extend(data)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        g["bufferViews"].append(bv)
        return len(g["bufferViews"]) - 1

    def add_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int | None = None, minmax: bool = False) -> int:
        bvi = add_bytes(arr.tobytes(), target)
        acc = {"bufferView": bvi, "componentType": comp_type, "count": int(arr.shape[0]), "type": acc_type}
        if minmax:
            acc["min"] = [float(x) for x in arr.min(axis=0)]
            acc["max"] = [float(x) for x in arr.max(axis=0)]
        g["accessors"].append(acc)
        return len(g["accessors"]) - 1

    if n_swing > 0:
        skin["inverseBindMatrices"] = add_acc(ibm_arr.astype("<f4"), 5126, "MAT4")

    pos_a = add_acc(hp, 5126, "VEC3", 34962, minmax=True)
    nrm_a = add_acc(hn, 5126, "VEC3", 34962)
    uv_a = add_acc(hu, 5126, "VEC2", 34962)
    jnt_a = add_acc(hj, 5121, "VEC4", 34962)
    wgt_a = add_acc(hw, 5126, "VEC4", 34962)
    idx_a = add_acc(hi, 5123, "SCALAR", 34963)

    bio = io.BytesIO()
    Image.fromarray(atlas_rgba, "RGBA").save(bio, "WEBP", quality=90)
    img_bv = add_bytes(bio.getvalue())
    img_i = len(g["images"])
    g["images"].append({"bufferView": img_bv, "mimeType": "image/webp"})
    tex_i = len(g["textures"])
    g["textures"].append({"sampler": 0, "extensions": {"EXT_texture_webp": {"source": img_i}}})
    mat_i = len(g["materials"])
    g["materials"].append({
        "name": "hair_cards_mat",
        "alphaMode": "MASK",
        "alphaCutoff": 0.48,
        "doubleSided": True,
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": tex_i},
            "roughnessFactor": 0.92,
            "metallicFactor": 0.0,
        },
    })
    mesh_i = len(g["meshes"])
    g["meshes"].append({
        "name": "hair-cards",
        "extras": {"hideAtMeters": 8.0, "mode": mode, "cards": int(n_tris // 6)},
        "primitives": [{
            "attributes": {
                "POSITION": pos_a,
                "NORMAL": nrm_a,
                "TEXCOORD_0": uv_a,
                "JOINTS_0": jnt_a,
                "WEIGHTS_0": wgt_a,
            },
            "indices": idx_a,
            "material": mat_i,
        }],
    })
    new_node_i = len(g["nodes"])
    g["nodes"].append({
        "name": "hair-cards",
        "mesh": mesh_i,
        "skin": 0,
        "extras": {"hideAtMeters": 8.0, "swingBones": list(swing_slots.keys())},
    })
    # Attach under exact same parent node as `body`!
    parent_i = next((i for i, nd in enumerate(g["nodes"]) if "children" in nd and any(g["nodes"][c].get("name") == "body" for c in nd["children"])), None)
    if parent_i is not None:
        g["nodes"][parent_i]["children"].append(new_node_i)
    else:
        g["scenes"][0]["nodes"].append(new_node_i)

    g["buffers"][0]["byteLength"] = len(raw_bin)
    js = json.dumps(g, separators=(",", ":")).encode("utf-8")
    while len(js) % 4:
        js += b" "
    while len(raw_bin) % 4:
        raw_bin.append(0)
    total = 12 + 8 + len(js) + 8 + len(raw_bin)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(
        struct.pack("<III", 0x46546C67, 2, total)
        + struct.pack("<II", len(js), 0x4E4F534A) + js
        + struct.pack("<II", len(raw_bin), 0x004E4942) + bytes(raw_bin)
    )
    print(f"Wrote {out_path} ({out_path.stat().st_size / 1e6:.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
