"""Cut finished Bloodlathe figures into swappable parts (head, hands, top, trousers, shoes)
and assemble outfits on one shared skeleton with tucked 1-2 cm overlaps.

Usage:
    python3 scripts/lathe/wardrobe.py inspect <fig.glb>
    python3 scripts/lathe/wardrobe.py cut <fig.glb> <out_dir> [--cuts cuts.json]
    python3 scripts/lathe/wardrobe.py swap <figA.glb> <figB.glb> <out_dir> \
        [--head-from A|B] [--hands-from A|B] [--cutsA cutsA.json] [--cutsB cutsB.json] \
        [--nameA denim] [--nameB knit]

Each cut lies right at the garment boundary (neck/collar, wrists/cuffs, waist/hem, ankles/shoe rims).
Smooth marching-triangles iso-cuts keep zero staircase teeth. Every inner part extends 1.5-1.8 cm
under the outer neighbor (neck under collar, wrists under cuffs, trousers under jacket/sweater hem,
shoes under trouser cuffs) and is clamped radially inside the mated outer shell so zero gaps and
zero poke-through appear across matching or swapped outfits during walking animations.
All parts share a single skeleton (nodes, skin, inverseBindMatrices, and animations).
"""
from __future__ import annotations

import argparse
import io
import json
import struct
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glb import Glb

# ---------------------------------------------------------------------------
# Helpers: glTF reading, image/texture extraction, skinning & math
# ---------------------------------------------------------------------------

_FACIAL_PREFIXES = (
    "eye", "iris", "pupil", "cornea", "sclera",
    "mouth", "teeth", "tooth", "tongue", "gum", "lip",
    "lid", "lash", "brow", "hair", "head", "inside",
)


_HAND_PREFIXES = ("arms", "hand")


def _is_facial_mesh(name: str) -> bool:
    low = name.lower()
    return any(low.startswith(p) for p in _FACIAL_PREFIXES)


def _is_hand_mesh(name: str) -> bool:
    low = name.lower()
    return any(low.startswith(p) for p in _HAND_PREFIXES)


def _quat_to_mat3(q: np.ndarray) -> np.ndarray:
    x, y, z, w = q / max(np.linalg.norm(q), 1e-12)
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float64)


def _node_world_mats(g: dict) -> list[np.ndarray]:
    nodes = g["nodes"]
    parent: dict[int, int] = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parent[c] = i
    cache: dict[int, np.ndarray] = {}

    def world(i: int) -> np.ndarray:
        if i in cache:
            return cache[i]
        n = nodes[i]
        if "matrix" in n:
            L = np.array(n["matrix"], dtype=np.float64).reshape(4, 4).T
        else:
            L = np.eye(4, dtype=np.float64)
            s = np.array(n.get("scale", [1, 1, 1]), dtype=np.float64)
            r = np.array(n.get("rotation", [0, 0, 0, 1]), dtype=np.float64)
            t = np.array(n.get("translation", [0, 0, 0]), dtype=np.float64)
            L[:3, :3] = _quat_to_mat3(r) * s[None, :]
            L[:3, 3] = t
        M = world(parent[i]) @ L if i in parent else L
        cache[i] = M
        return M

    return [world(i) for i in range(len(nodes))]


def _joint_info(m: Glb) -> tuple[list[int], list[str], dict[str, int], np.ndarray, np.ndarray]:
    """Return (joint_nodes, joint_names, name_to_idx, inv_bind_mats, bind_world_mats)."""
    skin = m.g["skins"][0]
    jnodes = list(skin["joints"])
    names = [m.g["nodes"][i].get("name", f"joint_{k}") for k, i in enumerate(jnodes)]
    name_to_idx = {nm: k for k, nm in enumerate(names)}
    ibms = m.acc(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
    # Use inv(IBM) as authoritative bind-pose world matrices
    bind_world = np.array([np.linalg.inv(ibm) for ibm in ibms], dtype=np.float64)
    return jnodes, names, name_to_idx, ibms, bind_world


def _find_joint_pos(name_to_idx: dict[str, int], bind_world: np.ndarray, *candidates: str) -> np.ndarray | None:
    lower = {k.lower(): v for k, v in name_to_idx.items()}
    for c in candidates:
        cl = c.lower()
        if cl in lower:
            return bind_world[lower[cl], :3, 3].copy()
    for c in candidates:
        cl = c.lower()
        for k, v in lower.items():
            if cl in k:
                return bind_world[v, :3, 3].copy()
    return None


def _tex_source(g: dict, tex_idx: int) -> int:
    t = g["textures"][tex_idx]
    if "source" in t:
        return int(t["source"])
    ext = t.get("extensions", {})
    if "EXT_texture_webp" in ext:
        return int(ext["EXT_texture_webp"]["source"])
    raise KeyError(f"Texture {tex_idx} has no source or EXT_texture_webp source")


def _sample_rgb(img_arr: np.ndarray, uv: np.ndarray) -> np.ndarray:
    h, w, _ = img_arr.shape
    u = np.mod(uv[:, 0], 1.0)
    v = np.mod(uv[:, 1], 1.0)
    x = np.clip((u * (w - 1)).round().astype(int), 0, w - 1)
    y = np.clip((v * (h - 1)).round().astype(int), 0, h - 1)
    return img_arr[y, x]


# ---------------------------------------------------------------------------
# Topology, marching-triangles iso-cutter, hem folding, radial tucking
# ---------------------------------------------------------------------------

def _weld_map(v: np.ndarray, decimals: int = 4) -> tuple[np.ndarray, np.ndarray]:
    keys = np.round(v * (10 ** decimals)).astype(np.int64)
    uniq, inv = np.unique(keys, axis=0, return_inverse=True)
    return inv, uniq.astype(np.float32) / (10 ** decimals)


def _interp_skin(ja, wa, jb, wb, alpha: float) -> tuple[np.ndarray, np.ndarray]:
    acc: dict[int, float] = {}
    for s in range(4):
        if wa[s] > 1e-6:
            acc[int(ja[s])] = acc.get(int(ja[s]), 0.0) + float(wa[s]) * (1.0 - alpha)
        if wb[s] > 1e-6:
            acc[int(jb[s])] = acc.get(int(jb[s]), 0.0) + float(wb[s]) * alpha
    top = sorted(acc.items(), key=lambda kv: -kv[1])[:4]
    while len(top) < 4:
        top.append((0, 0.0))
    j_out = np.array([k for k, _ in top], dtype=np.int32)
    w_out = np.array([val for _, val in top], dtype=np.float32)
    sw = float(w_out.sum())
    if sw > 1e-8:
        w_out /= sw
    else:
        w_out[0] = 1.0
    return j_out, w_out


def _compact_prim(p: dict) -> dict:
    t = p["t"]
    if len(t) == 0:
        return {
            **p,
            "v": np.zeros((0, 3), np.float32),
            "n": np.zeros((0, 3), np.float32),
            "uv": np.zeros((0, 2), np.float32),
            "j": np.zeros((0, 4), np.int32),
            "w": np.zeros((0, 4), np.float32),
            "t": np.zeros((0, 3), np.int32),
        }
    n_v = len(p["v"])
    used = np.zeros(n_v, dtype=bool)
    used[t.reshape(-1)] = True
    remap = np.full(n_v, -1, dtype=np.int32)
    remap[used] = np.arange(int(used.sum()), dtype=np.int32)
    out = dict(p)
    out["v"] = p["v"][used].astype(np.float32)
    out["n"] = p["n"][used].astype(np.float32)
    out["uv"] = p["uv"][used].astype(np.float32)
    out["j"] = p["j"][used].astype(np.int32)
    out["w"] = p["w"][used].astype(np.float32)
    out["t"] = remap[t].astype(np.int32)
    return out


def _cut_iso_prim(p: dict, field: np.ndarray, thresh: float = 0.0, keep_ge: bool = True) -> dict:
    """Keep the sub-mesh where `field >= thresh` (if keep_ge) or `field <= thresh` (otherwise),
    splitting crossed triangles exactly on the contour line.
    """
    if len(p["t"]) == 0:
        return _compact_prim(p)
    f = field if keep_ge else -field
    th = thresh if keep_ge else -thresh
    v, n, uv, j, w, t = p["v"], p["n"], p["uv"], p["j"], p["w"], p["t"]
    pv = list(v.astype(np.float32))
    pn = list(n.astype(np.float32))
    pu = list(uv.astype(np.float32))
    pj = list(j.astype(np.int32))
    pw = list(w.astype(np.float32))
    edge_cache: dict[tuple[int, int], int] = {}

    def mid_v(a: int, b: int) -> int:
        key = (a, b) if a < b else (b, a)
        if key in edge_cache:
            return edge_cache[key]
        fa, fb = float(f[a]), float(f[b])
        denom = fb - fa
        al = 0.5 if abs(denom) < 1e-8 else float(np.clip((th - fa) / denom, 0.005, 0.995))
        p_new = (1.0 - al) * v[a] + al * v[b]
        n_new = (1.0 - al) * n[a] + al * n[b]
        nl = float(np.linalg.norm(n_new))
        n_new = n_new / nl if nl > 1e-8 else np.array([0, 1, 0], np.float32)
        u_new = (1.0 - al) * uv[a] + al * uv[b]
        j_new, w_new = _interp_skin(j[a], w[a], j[b], w[b], al)
        idx = len(pv)
        pv.append(p_new.astype(np.float32))
        pn.append(n_new.astype(np.float32))
        pu.append(u_new.astype(np.float32))
        pj.append(j_new)
        pw.append(w_new)
        edge_cache[key] = idx
        return idx

    out_t = []
    for a, b, c in t:
        ia, ib, ic = bool(f[a] >= th), bool(f[b] >= th), bool(f[c] >= th)
        cnt = int(ia) + int(ib) + int(ic)
        if cnt == 3:
            out_t.append([int(a), int(b), int(c)])
        elif cnt == 0:
            continue
        elif cnt == 1:
            if ia:
                v0, v1, v2 = int(a), int(b), int(c)
            elif ib:
                v0, v1, v2 = int(b), int(c), int(a)
            else:
                v0, v1, v2 = int(c), int(a), int(b)
            out_t.append([v0, mid_v(v0, v1), mid_v(v0, v2)])
        else:
            if not ic:
                v0, v1, v2 = int(a), int(b), int(c)
            elif not ia:
                v0, v1, v2 = int(b), int(c), int(a)
            else:
                v0, v1, v2 = int(c), int(a), int(b)
            e12 = mid_v(v1, v2)
            e02 = mid_v(v0, v2)
            out_t.append([v0, v1, e12])
            out_t.append([v0, e12, e02])

    res = dict(p)
    res["v"] = np.asarray(pv, np.float32)
    res["n"] = np.asarray(pn, np.float32)
    res["uv"] = np.asarray(pu, np.float32)
    res["j"] = np.asarray(pj, np.int32)
    res["w"] = np.asarray(pw, np.float32)
    res["t"] = np.asarray(out_t, np.int32) if out_t else np.zeros((0, 3), np.int32)
    return _compact_prim(res)


def _fold_open_edges(p: dict, depth: float = 0.0055, edge_filter=None) -> tuple[dict, int]:
    """Fold selected open boundary edges inward by `depth` for solid garment rim thickness."""
    v, n, uv, j, w, t = p["v"], p["n"], p["uv"], p["j"], p["w"], p["t"]
    if len(t) == 0:
        return p, 0
    w_id, _ = _weld_map(v)
    edge_count: dict[tuple[int, int], int] = defaultdict(int)
    directed: list[tuple[int, int, int, int]] = []
    for a, b, c in t:
        for u_i, v_i in ((a, b), (b, c), (c, a)):
            wu, wv = int(w_id[u_i]), int(w_id[v_i])
            if wu == wv:
                continue
            key = (wu, wv) if wu < wv else (wv, wu)
            edge_count[key] += 1
            directed.append((int(u_i), int(v_i), wu, wv))

    n_w = np.zeros((int(w_id.max()) + 1, 3), np.float32)
    np.add.at(n_w, w_id, n)
    n_w /= np.maximum(np.linalg.norm(n_w, axis=1, keepdims=True), 1e-8)

    open_edges = []
    for u_i, v_i, wu, wv in directed:
        key = (wu, wv) if wu < wv else (wv, wu)
        if edge_count[key] == 1:
            if edge_filter is None or edge_filter(0.5 * (v[u_i] + v[v_i])):
                open_edges.append((u_i, v_i))
    if not open_edges:
        return p, 0

    pv = list(v); pn = list(n); pu = list(uv); pj = list(j); pw = list(w)
    twins: dict[int, tuple[int, int]] = {}

    def get_twins(vi: int) -> tuple[int, int]:
        if vi in twins:
            return twins[vi]
        nw = n_w[w_id[vi]]
        p_mid = v[vi] - nw * (depth * 0.42)
        p_in = v[vi] - nw * depth
        i_mid = len(pv)
        pv.append(p_mid.astype(np.float32))
        pn.append((nw * 0.35).astype(np.float32))
        pu.append(uv[vi].astype(np.float32))
        pj.append(j[vi]); pw.append(w[vi])
        i_in = len(pv)
        pv.append(p_in.astype(np.float32))
        pn.append((-nw).astype(np.float32))
        pu.append(uv[vi].astype(np.float32))
        pj.append(j[vi]); pw.append(w[vi])
        twins[vi] = (i_mid, i_in)
        return i_mid, i_in

    new_t = []
    for u_i, v_i in open_edges:
        um, ui = get_twins(u_i)
        vm, vi = get_twins(v_i)
        new_t.append([v_i, u_i, um])
        new_t.append([v_i, um, vm])
        new_t.append([vm, um, ui])
        new_t.append([vm, ui, vi])

    out = dict(p)
    out["v"] = np.asarray(pv, np.float32)
    out["n"] = np.asarray(pn, np.float32)
    out["uv"] = np.asarray(pu, np.float32)
    out["j"] = np.asarray(pj, np.int32)
    out["w"] = np.asarray(pw, np.float32)
    out["t"] = np.vstack([t, np.asarray(new_t, np.int32)])
    return out, len(open_edges)


# ---------------------------------------------------------------------------
# Automatic cut-plane detection from skeleton + texture RGB transitions
# ---------------------------------------------------------------------------

def _load_figure(path: str) -> dict:
    m = Glb(path)
    g = m.g
    jnodes, jnames, jmap, ibms, bind_world = _joint_info(m)

    body_prims = []
    hand_prims = []  # dedicated bare-hands/forearms meshes (Bloodlathe `arms`)
    extra_prims = []  # facial / hair / eye meshes belonging to head
    for mi, mesh in enumerate(g["meshes"]):
        mname = mesh.get("name", f"mesh_{mi}")
        is_face = _is_facial_mesh(mname)
        is_hand = _is_hand_mesh(mname)
        for pi, prim in enumerate(mesh["primitives"]):
            at = prim["attributes"]
            if "JOINTS_0" not in at or "WEIGHTS_0" not in at:
                continue
            v = m.acc(at["POSITION"]).astype(np.float32)
            n = m.acc(at["NORMAL"]).astype(np.float32) if "NORMAL" in at else np.zeros_like(v)
            uv = m.acc(at["TEXCOORD_0"]).astype(np.float32) if "TEXCOORD_0" in at else np.zeros((len(v), 2), np.float32)
            j = np.rint(m.acc(at["JOINTS_0"])).astype(np.int32)
            w = m.acc(at["WEIGHTS_0"]).astype(np.float32)
            ws = np.maximum(w.sum(axis=1, keepdims=True), 1e-8)
            w = w / ws
            if "indices" in prim:
                t = np.rint(m.acc(prim["indices"])).astype(np.int32).reshape(-1, 3)
            else:
                t = np.arange(len(v), dtype=np.int32).reshape(-1, 3)
            rec = {
                "mesh_name": mname,
                "mat_idx": prim.get("material", 0),
                "v": v, "n": n, "uv": uv, "j": j, "w": w, "t": t,
            }
            if is_face:
                extra_prims.append(rec)
            elif is_hand:
                hand_prims.append(rec)
            else:
                body_prims.append(rec)

    # Pre-decode baseColor images for seam RGB jump detection
    mat_imgs: dict[int, np.ndarray] = {}
    for mi, mat in enumerate(g.get("materials", [])):
        bct = mat.get("pbrMetallicRoughness", {}).get("baseColorTexture")
        if bct:
            si = _tex_source(g, bct["index"])
            iv = g["images"][si]["bufferView"]
            mat_imgs[mi] = np.asarray(Image.open(io.BytesIO(m.view(iv))).convert("RGB"), dtype=np.float32)

    return {
        "path": path,
        "glb": m,
        "jnodes": jnodes,
        "jnames": jnames,
        "jmap": jmap,
        "ibms": ibms,
        "bind_world": bind_world,
        "body_prims": body_prims,
        "hand_prims": hand_prims,
        "extra_prims": extra_prims,
        "mat_imgs": mat_imgs,
    }


def _slice_color_jump(
    pts: np.ndarray, rgb: np.ndarray, axis_vals: np.ndarray,
    lo: float, hi: float, bins: int = 80,
) -> tuple[float, float]:
    """Find the coordinate in [lo, hi] with the strongest RGB transition between adjacent slices."""
    edges = np.linspace(lo, hi, bins + 1)
    centers = 0.5 * (edges[:-1] + edges[1:])
    means = np.zeros((bins, 3), dtype=np.float64)
    counts = np.zeros(bins, dtype=np.int64)
    idx = np.clip(np.searchsorted(edges, axis_vals, side="right") - 1, 0, bins - 1)
    in_range = (axis_vals >= lo) & (axis_vals <= hi)
    for k in np.where(in_range)[0]:
        b = idx[k]
        means[b] += rgb[k]
        counts[b] += 1
    valid = counts >= 3
    if valid.sum() < 4:
        return 0.5 * (lo + hi), 0.0
    # Interpolate empty bins from nearest valid
    v_idx = np.where(valid)[0]
    for b in range(bins):
        if valid[b]:
            means[b] /= counts[b]
    for b in range(bins):
        if not valid[b]:
            near = v_idx[np.argmin(np.abs(v_idx - b))]
            means[b] = means[near]
    # Use 2-bin window diff for noise resistance
    best_pos = 0.5 * (lo + hi)
    best_score = -1.0
    for b in range(2, bins - 2):
        lo_c = means[b - 2:b].mean(axis=0)
        hi_c = means[b:b + 2].mean(axis=0)
        score = float(np.linalg.norm(hi_c - lo_c))
        if score > best_score:
            best_score = score
            best_pos = float(edges[b])
    return best_pos, best_score


def detect_cuts(fig: dict) -> dict:
    """Detect neck, wrist, waist, and ankle cuts using skeleton bones + texture RGB jumps."""
    jm, bw = fig["jmap"], fig["bind_world"]
    hips = _find_joint_pos(jm, bw, "hips", "Hips", "pelvis")
    spine = _find_joint_pos(jm, bw, "spine", "Spine", "Spine1")
    spine2 = _find_joint_pos(jm, bw, "chest", "Spine2", "UpperChest", "Chest", "Spine1")
    neck = _find_joint_pos(jm, bw, "neck", "Neck")
    head = _find_joint_pos(jm, bw, "head", "Head")
    l_fore = _find_joint_pos(jm, bw, "lowerArmL", "LeftForeArm", "LeftElbow", "LowerArm.L")
    l_hand = _find_joint_pos(jm, bw, "handL", "LeftHand", "Wrist.L")
    r_fore = _find_joint_pos(jm, bw, "lowerArmR", "RightForeArm", "RightElbow", "LowerArm.R")
    r_hand = _find_joint_pos(jm, bw, "handR", "RightHand", "Wrist.R")
    l_foot = _find_joint_pos(jm, bw, "footL", "LeftFoot", "Ankle.L")
    r_foot = _find_joint_pos(jm, bw, "footR", "RightFoot", "Ankle.R")
    l_leg = _find_joint_pos(jm, bw, "shinL", "LeftLeg", "Knee.L")
    r_leg = _find_joint_pos(jm, bw, "shinR", "RightLeg", "Knee.R")
    l_sh = _find_joint_pos(jm, bw, "upperArmL", "LeftArm", "UpperArm.L", "LeftShoulder")
    r_sh = _find_joint_pos(jm, bw, "upperArmR", "RightArm", "UpperArm.R", "RightShoulder")

    # Concatenate all body vertices & sampled RGB
    vs = [p["v"] for p in fig["body_prims"] if len(p["v"]) > 0]
    rgbs = []
    for p in fig["body_prims"]:
        if len(p["v"]) == 0:
            continue
        im = fig["mat_imgs"].get(p["mat_idx"])
        if im is not None:
            rgbs.append(_sample_rgb(im, p["uv"]))
        else:
            rgbs.append(np.full((len(p["v"]), 3), 128.0, np.float32))
    V = np.vstack(vs)
    RGB = np.vstack(rgbs)
    y_min, y_max = float(V[:, 1].min()), float(V[:, 1].max())
    tall = y_max - y_min

    # --- NECK / COLLAR ---
    # Prefer the clothing-to-skin transition (warm skin R > B above, cool/garment below)
    # so an inner white T-shirt under a jacket collar never fools the detector.
    neck_y = float(neck[1]) if neck is not None else y_min + 0.835 * tall
    head_y = float(head[1]) if head is not None else y_min + 0.885 * tall
    neck_cx = float(neck[0]) if neck is not None else 0.0
    neck_cz = float(neck[2]) if neck is not None else 0.0
    neck_mask = (np.abs(V[:, 0] - neck_cx) < 0.085) & (V[:, 1] >= neck_y - 0.02) & (V[:, 1] <= head_y - 0.03)
    lo_n, hi_n = neck_y + 0.005, head_y - 0.035
    bins_n = 48
    edges_n = np.linspace(lo_n, hi_n, bins_n + 1)
    means_n = np.zeros((bins_n, 3), dtype=np.float64)
    cnts_n = np.zeros(bins_n, dtype=np.int64)
    Vn, RGBn = V[neck_mask, 1], RGB[neck_mask]
    idx_n = np.clip(np.searchsorted(edges_n, Vn, side="right") - 1, 0, bins_n - 1)
    for k in np.where((Vn >= lo_n) & (Vn <= hi_n))[0]:
        means_n[idx_n[k]] += RGBn[k]
        cnts_n[idx_n[k]] += 1
    valid_n = cnts_n >= 3
    for b in range(bins_n):
        if valid_n[b]:
            means_n[b] /= cnts_n[b]
    vidx_n = np.where(valid_n)[0]
    for b in range(bins_n):
        if not valid_n[b] and len(vidx_n):
            means_n[b] = means_n[vidx_n[np.argmin(np.abs(vidx_n - b))]]
    y_neck_cut, s_neck = 0.5 * (lo_n + hi_n), -1.0
    for b in range(2, bins_n - 2):
        lo_c = means_n[b - 2:b].mean(axis=0)
        hi_c = means_n[b:b + 2].mean(axis=0)
        # Reward rising warmth (skin R-B > 12 above, garment/cool below) plus RGB contrast
        lo_w = float(lo_c[0] - lo_c[2])
        hi_w = float(hi_c[0] - hi_c[2])
        if hi_w < 10.0:
            continue
        score = float(np.linalg.norm(hi_c - lo_c)) + max(hi_w - lo_w, 0.0) * 1.5
        if score > s_neck:
            s_neck = score
            y_neck_cut = float(edges_n[b])
    if s_neck < 0:
        y_neck_cut, s_neck = _slice_color_jump(
            V[neck_mask], RGB[neck_mask], V[neck_mask, 1], lo_n, hi_n, bins=40
        )

    # --- WAIST / HEM ---
    hips_y = float(hips[1]) if hips is not None else y_min + 0.53 * tall
    spine_y = float(spine[1]) if spine is not None else y_min + 0.58 * tall
    waist_mask = (np.abs(V[:, 0]) < 0.21) & (V[:, 1] >= hips_y + 0.06) & (V[:, 1] <= spine_y + 0.14)
    y_waist_cut, s_waist = _slice_color_jump(
        V[waist_mask], RGB[waist_mask], V[waist_mask, 1], hips_y + 0.08, spine_y + 0.12, bins=64
    )

    # --- WRISTS / CUFFS ---
    # If Bloodlathe separated ready-made `arms` mesh, body sleeves naturally end right at the drawn cuffs!
    if l_hand is None or r_hand is None:
        raise RuntimeError("Missing handL/handR (LeftHand/RightHand) joint")
    x_lh = float(l_hand[0])
    x_rh = float(r_hand[0])
    left_sign = 1.0 if x_lh >= 0 else -1.0
    has_sep_hands = len(fig["hand_prims"]) > 0
    arm_y_lo = min(float(l_hand[1]), float(r_hand[1])) - 0.09
    arm_y_hi = max(float(l_hand[1]), float(r_hand[1])) + 0.09
    x_l_abs = abs(x_lh)
    x_r_abs = abs(x_rh)
    lw_mask = (V[:, 0] * left_sign > 0.35) & (V[:, 1] >= arm_y_lo) & (V[:, 1] <= arm_y_hi)
    rw_mask = (V[:, 0] * (-left_sign) > 0.35) & (V[:, 1] >= arm_y_lo) & (V[:, 1] <= arm_y_hi)
    if has_sep_hands:
        x_wl = float(np.abs(V[lw_mask, 0]).max()) if lw_mask.any() else x_l_abs
        x_wr = float(np.abs(V[rw_mask, 0]).max()) if rw_mask.any() else x_r_abs
        s_wl = s_wr = 0.0
    else:
        x_wl, s_wl = _slice_color_jump(
            V[lw_mask], RGB[lw_mask], np.abs(V[lw_mask, 0]), x_l_abs - 0.09, x_l_abs + 0.03, bins=48
        )
        x_wr, s_wr = _slice_color_jump(
            V[rw_mask], RGB[rw_mask], np.abs(V[rw_mask, 0]), x_r_abs - 0.09, x_r_abs + 0.03, bins=48
        )
    wrist_y_l = float(l_hand[1])
    wrist_z_l = float(l_hand[2])
    wrist_y_r = float(r_hand[1])
    wrist_z_r = float(r_hand[2])

    # --- ANKLES / SHOE RIMS ---
    lf_y = float(l_foot[1]) if l_foot is not None else y_min + 0.07
    rf_y = float(r_foot[1]) if r_foot is not None else y_min + 0.07
    lf_x = float(l_foot[0]) if l_foot is not None else 0.09
    rf_x = float(r_foot[0]) if r_foot is not None else -0.09
    lf_z = float(l_foot[2]) if l_foot is not None else 0.0
    rf_z = float(r_foot[2]) if r_foot is not None else 0.0
    l_leg_mask = (V[:, 0] * (1.0 if lf_x >= 0 else -1.0) > 0.005) & (V[:, 1] >= lf_y - 0.02) & (V[:, 1] <= lf_y + 0.14)
    r_leg_mask = (V[:, 0] * (-1.0 if lf_x >= 0 else 1.0) > 0.005) & (V[:, 1] >= rf_y - 0.02) & (V[:, 1] <= rf_y + 0.14)
    y_al, s_al = _slice_color_jump(
        V[l_leg_mask], RGB[l_leg_mask], V[l_leg_mask, 1], lf_y + 0.005, lf_y + 0.095, bins=48
    )
    y_ar, s_ar = _slice_color_jump(
        V[r_leg_mask], RGB[r_leg_mask], V[r_leg_mask, 1], rf_y + 0.005, rf_y + 0.095, bins=48
    )

    sh_x = max(abs(float(l_sh[0])) if l_sh is not None else 0.18, abs(float(r_sh[0])) if r_sh is not None else 0.18)

    cuts = {
        "has_separate_hands": has_sep_hands,
        "tall": round(tall, 4),
        "y_min": round(y_min, 4),
        "y_neck": round(y_neck_cut, 4),
        "neck_center": [round(neck_cx, 4), round(neck_cz, 4)],
        "neck_radius": 0.18,
        "y_waist": round(y_waist_cut, 4),
        "waist_center": [round(float(hips[0]) if hips is not None else 0.0, 4), round(float(hips[2]) if hips is not None else 0.0, 4)],
        "left_sign": left_sign,
        "x_wrist_abs_L": round(x_wl, 4),
        "x_wrist_abs_R": round(x_wr, 4),
        "wrist_axis_L": [round(wrist_y_l, 4), round(wrist_z_l, 4)],
        "wrist_axis_R": [round(wrist_y_r, 4), round(wrist_z_r, 4)],
        "arm_min_abs_x": round(max(0.28, sh_x + 0.12), 4),
        "y_ankle_L": round(y_al, 4),
        "y_ankle_R": round(y_ar, 4),
        "ankle_center_L": [round(lf_x, 4), round(lf_z, 4)],
        "ankle_center_R": [round(rf_x, 4), round(rf_z, 4)],
        "overlap_neck": 0.016,
        "overlap_wrist": 0.016,
        "overlap_waist": 0.018,
        "overlap_ankle": 0.016,
        "scores": {
            "neck": round(s_neck, 1),
            "waist": round(s_waist, 1),
            "wrist_L": round(s_wl, 1),
            "wrist_R": round(s_wr, 1),
            "ankle_L": round(s_al, 1),
            "ankle_R": round(s_ar, 1),
        },
        "joint_ref": {
            "neck_y": round(neck_y, 4),
            "head_y": round(head_y, 4),
            "hips_y": round(hips_y, 4),
            "spine_y": round(spine_y, 4),
            "wrist_x_abs_L": round(x_l_abs, 4),
            "wrist_x_abs_R": round(x_r_abs, 4),
            "foot_y_L": round(lf_y, 4),
            "foot_y_R": round(rf_y, 4),
        },
    }
    return cuts


# ---------------------------------------------------------------------------
# Cutting one figure into 5 anatomical parts with tucked overlaps & hems
# ---------------------------------------------------------------------------

def _tuck_radial_y(p: dict, y_start: float, y_end: float, center_xz: tuple[float, float], max_tuck: float) -> dict:
    """Smoothly tuck vertices in y between y_start (0 tuck) and y_end (max_tuck) inward toward center_xz."""
    v = p["v"].copy()
    if len(v) == 0:
        return p
    denom = y_end - y_start
    if abs(denom) < 1e-6:
        return p
    u = np.clip((v[:, 1] - y_start) / denom, 0.0, 1.0)
    # Apply only strictly inside the flap range (with small feather right at seam)
    dx = v[:, 0] - center_xz[0]
    dz = v[:, 2] - center_xz[1]
    r = np.hypot(dx, dz)
    mask = (u > 0.0) & (r > 0.008)
    shrink = np.minimum(max_tuck * u[mask], r[mask] * 0.35)
    scale = (r[mask] - shrink) / r[mask]
    v[mask, 0] = center_xz[0] + dx[mask] * scale
    v[mask, 2] = center_xz[1] + dz[mask] * scale
    out = dict(p)
    out["v"] = v
    return out


def _tuck_radial_x(p: dict, x_abs_start: float, x_abs_end: float, axis_yz: tuple[float, float], max_tuck: float, sign: float) -> dict:
    """Smoothly tuck forearm/wrist vertices inward toward axis_yz along one arm."""
    v = p["v"].copy()
    if len(v) == 0:
        return p
    denom = x_abs_end - x_abs_start
    if abs(denom) < 1e-6:
        return p
    side = (v[:, 0] * sign) > 0.0
    u = np.clip((np.abs(v[:, 0]) - x_abs_start) / denom, 0.0, 1.0)
    dy = v[:, 1] - axis_yz[0]
    dz = v[:, 2] - axis_yz[1]
    r = np.hypot(dy, dz)
    mask = side & (u > 0.0) & (r > 0.005)
    shrink = np.minimum(max_tuck * u[mask], r[mask] * 0.35)
    scale = (r[mask] - shrink) / r[mask]
    v[mask, 1] = axis_yz[0] + dy[mask] * scale
    v[mask, 2] = axis_yz[1] + dz[mask] * scale
    out = dict(p)
    out["v"] = v
    return out


def cut_figure(fig: dict, cuts: dict, tag: str) -> dict[str, list[dict]]:
    """Return {'head': [...], 'hands': [...], 'top': [...], 'trousers': [...], 'shoes': [...]}."""
    y_neck = cuts["y_neck"]
    y_waist = cuts["y_waist"]
    neck_r = cuts["neck_radius"]
    neck_cx, neck_cz = cuts["neck_center"]
    left_sign = cuts["left_sign"]
    x_wl = cuts["x_wrist_abs_L"]
    x_wr = cuts["x_wrist_abs_R"]
    arm_min_x = cuts["arm_min_abs_x"]
    y_al = cuts["y_ankle_L"]
    y_ar = cuts["y_ankle_R"]
    ov_n = cuts["overlap_neck"]
    ov_w = cuts["overlap_wrist"]
    ov_wa = cuts["overlap_waist"]
    ov_a = cuts["overlap_ankle"]
    waist_cx, waist_cz = cuts["waist_center"]

    has_sep_hands = len(fig["hand_prims"]) > 0

    def keep_arm_or_body(p: dict, part: str) -> dict:
        v = p["v"]
        if len(v) == 0:
            return p
        if part == "head":
            q = _cut_iso_prim(p, v[:, 1] - (y_neck - ov_n), thresh=0.0, keep_ge=True)
            if len(q["t"]) > 0:
                vq = q["v"]
                tc = vq[q["t"]].mean(axis=1)
                rad = np.hypot(tc[:, 0] - neck_cx, tc[:, 2] - neck_cz)
                # Keep full face/chin (up to z = neck_cz + 0.18); drop only far shoulders below chin
                keep_t = ~((tc[:, 1] < y_neck + 0.04) & (rad > neck_r))
                keep_t &= ~((tc[:, 1] < y_neck + 0.06) & (np.abs(tc[:, 0] - neck_cx) > 0.125))
                keep_t &= np.abs(tc[:, 0]) < 0.24
                q["t"] = q["t"][keep_t]
                q = _compact_prim(q)
            q = _tuck_radial_y(q, y_neck + 0.002, y_neck - ov_n, (neck_cx, neck_cz), 0.0045)
            return q

        if part == "hands":
            sl = np.where((v[:, 0] * left_sign > arm_min_x) & (v[:, 1] > y_waist + 0.08), v[:, 0] * left_sign - (x_wl - ov_w), -1.0)
            ql = _cut_iso_prim(p, sl, thresh=0.0, keep_ge=True)
            ql = _tuck_radial_x(ql, x_wl + 0.002, x_wl - ov_w, tuple(cuts["wrist_axis_L"]), 0.0045, left_sign)

            sr = np.where((v[:, 0] * (-left_sign) > arm_min_x) & (v[:, 1] > y_waist + 0.08), v[:, 0] * (-left_sign) - (x_wr - ov_w), -1.0)
            qr = _cut_iso_prim(p, sr, thresh=0.0, keep_ge=True)
            qr = _tuck_radial_x(qr, x_wr + 0.002, x_wr - ov_w, tuple(cuts["wrist_axis_R"]), 0.0045, -left_sign)
            return _merge_prims([ql, qr])

        if part == "top":
            q = _cut_iso_prim(p, v[:, 1] - y_waist, thresh=0.0, keep_ge=True)
            if len(q["t"]) > 0:
                vq = q["v"]
                q = _cut_iso_prim(q, vq[:, 1] - y_neck, thresh=0.0, keep_ge=False)
            if not has_sep_hands:
                if len(q["t"]) > 0:
                    vq = q["v"]
                    q = _cut_iso_prim(q, np.where(vq[:, 0] * left_sign > arm_min_x, vq[:, 0] * left_sign - x_wl, -1.0), thresh=0.0, keep_ge=False)
                if len(q["t"]) > 0:
                    vq = q["v"]
                    q = _cut_iso_prim(q, np.where(vq[:, 0] * (-left_sign) > arm_min_x, vq[:, 0] * (-left_sign) - x_wr, -1.0), thresh=0.0, keep_ge=False)
            # Fold only cut rims (waist hem, collar rim, and cuff rims) inward by 5.5 mm
            def _top_rim(mid):
                if abs(mid[1] - y_waist) < 0.025:
                    return True
                if abs(mid[1] - y_neck) < 0.025 and abs(mid[0] - neck_cx) < neck_r + 0.02:
                    return True
                if abs(mid[0]) > min(x_wl, x_wr) - 0.025:
                    return True
                return False
            q, _ = _fold_open_edges(q, depth=0.0055, edge_filter=_top_rim)
            return q

        if part == "trousers":
            # Upper waist reaches 1.8 cm under top hem, tucked smoothly inward
            q = _cut_iso_prim(p, v[:, 1] - (y_waist + ov_wa), thresh=0.0, keep_ge=False)
            if len(q["t"]) > 0:
                # Exclude arm vertices that hang nowhere near waist in T-pose anyway
                vq = q["v"]
                tc = vq[q["t"]].mean(axis=1)
                q["t"] = q["t"][np.abs(tc[:, 0]) < 0.28]
                q = _compact_prim(q)
            if len(q["t"]) > 0:
                # Cut left and right ankle planes independently so legs never cross-cut
                vq = q["v"]
                is_l = (vq[:, 0] * left_sign) >= 0.0
                f_ank = np.where(is_l, vq[:, 1] - y_al, vq[:, 1] - y_ar)
                q = _cut_iso_prim(q, f_ank, thresh=0.0, keep_ge=True)
            # Fold trouser cuffs inward (only bottom hems, NOT the buried upper waist edge)
            q, _ = _fold_open_edges(q, depth=0.0050, edge_filter=lambda mid: mid[1] < max(y_al, y_ar) + 0.05)
            q = _tuck_radial_y(q, y_waist - 0.002, y_waist + ov_wa, (waist_cx, waist_cz), 0.0065)
            return q

        if part == "shoes":
            # Left & right feet reach 1.6 cm above trouser cuffs, tucked inside trouser legs
            is_l = (v[:, 0] * left_sign) >= 0.0
            f_shoe = np.where(is_l, v[:, 1] - (y_al + ov_a), v[:, 1] - (y_ar + ov_a))
            q = _cut_iso_prim(p, f_shoe, thresh=0.0, keep_ge=False)
            if len(q["t"]) > 0:
                vq = q["v"]
                tc = vq[q["t"]].mean(axis=1)
                q["t"] = q["t"][tc[:, 1] < max(y_al, y_ar) + 0.12]
                q = _compact_prim(q)
            # Tuck left/right ankle collars separately toward their respective foot axes
            ql_mask = q["v"][:, 0] * left_sign >= 0.0
            qr_mask = ~ql_mask
            ql_t = _tuck_radial_y(q, y_al - 0.002, y_al + ov_a, tuple(cuts["ankle_center_L"]), 0.0055)
            qr_t = _tuck_radial_y(q, y_ar - 0.002, y_ar + ov_a, tuple(cuts["ankle_center_R"]), 0.0055)
            v_out = q["v"].copy()
            v_out[ql_mask] = ql_t["v"][ql_mask]
            v_out[qr_mask] = qr_t["v"][qr_mask]
            q = dict(q)
            q["v"] = v_out
            return q

        raise ValueError(part)

    parts: dict[str, list[dict]] = {}
    for part in ("head", "hands", "top", "trousers", "shoes"):
        plist = []
        if part == "hands" and has_sep_hands:
            # Trim ready-made `arms` neatly so wrists reach 1.8 cm under the drawn cuffs (no excess inside elbow)
            for hp in fig["hand_prims"]:
                cp = keep_arm_or_body(hp, "hands")
                if len(cp["t"]) > 0:
                    cp["source_tag"] = tag
                    cp["part"] = "hands"
                    cp["orig_mat_idx"] = hp["mat_idx"]
                    plist.append(cp)
            parts[part] = plist
            continue
        for p in fig["body_prims"]:
            cp = keep_arm_or_body(p, part)
            if len(cp["t"]) > 0:
                cp["source_tag"] = tag
                cp["part"] = part
                cp["orig_mat_idx"] = p["mat_idx"]
                plist.append(cp)
        if part == "head":
            for ep in fig["extra_prims"]:
                ec = dict(ep)
                ec["source_tag"] = tag
                ec["part"] = "head"
                ec["orig_mat_idx"] = ep["mat_idx"]
                plist.append(ec)
        parts[part] = plist
    return parts


def _merge_prims(prims: list[dict]) -> dict:
    nonempty = [p for p in prims if len(p["t"]) > 0]
    if not nonempty:
        base = dict(prims[0])
        return _compact_prim({**base, "t": np.zeros((0, 3), np.int32)})
    if len(nonempty) == 1:
        return nonempty[0]
    vs, ns, uvs, js, ws, ts = [], [], [], [], [], []
    off = 0
    for p in nonempty:
        vs.append(p["v"]); ns.append(p["n"]); uvs.append(p["uv"])
        js.append(p["j"]); ws.append(p["w"]); ts.append(p["t"] + off)
        off += len(p["v"])
    out = dict(nonempty[0])
    out["v"] = np.vstack(vs).astype(np.float32)
    out["n"] = np.vstack(ns).astype(np.float32)
    out["uv"] = np.vstack(uvs).astype(np.float32)
    out["j"] = np.vstack(js).astype(np.int32)
    out["w"] = np.vstack(ws).astype(np.float32)
    out["t"] = np.vstack(ts).astype(np.int32)
    return out


# ---------------------------------------------------------------------------
# Donor-to-master skeleton mapping + mated inner-flap radial clamping
# ---------------------------------------------------------------------------

def _remap_part_to_master(
    prims: list[dict], src_fig: dict, master_fig: dict, preserve_floor_y: bool = False,
) -> list[dict]:
    """Remap JOINTS_0 indices by bone name and apply exact LBS bind-pose delta
    so donor parts sit at master's exact skeleton joints with zero seam drift.
    When `preserve_floor_y=True` (used for trousers/shoes), Y-translation deltas on
    leg/foot bones are zeroed so soles remain planted dead-flat at y = 0.000 m.
    """
    if src_fig is master_fig:
        return [dict(p) for p in prims]
    s_names = src_fig["jnames"]
    m_map = master_fig["jmap"]
    s_ibms = src_fig["ibms"]
    m_bw = master_fig["bind_world"]
    floor_bones = {"hips", "thighl", "thighr", "shinl", "shinr", "footl", "footr", "balll", "ballr"}

    idx_remap = np.zeros(len(s_names), dtype=np.int32)
    delta_mats = np.zeros((len(s_names), 4, 4), dtype=np.float64)
    for k, nm in enumerate(s_names):
        if nm in m_map:
            mk = m_map[nm]
            idx_remap[k] = mk
            dm = m_bw[mk] @ s_ibms[k]
            if preserve_floor_y and nm.lower() in floor_bones:
                dm = dm.copy()
                dm[1, 3] = 0.0
            delta_mats[k] = dm
        else:
            idx_remap[k] = 0
            delta_mats[k] = np.eye(4, dtype=np.float64)

    out = []
    for p in prims:
        q = dict(p)
        v_h = np.c_[p["v"].astype(np.float64), np.ones(len(p["v"]))]
        n_v = p["n"].astype(np.float64)
        j = np.clip(p["j"], 0, len(s_names) - 1)
        w = p["w"].astype(np.float64)
        v_new = np.zeros((len(v_h), 3), dtype=np.float64)
        n_new = np.zeros((len(n_v), 3), dtype=np.float64)
        for s in range(4):
            wk = w[:, s:s + 1]
            Dm = delta_mats[j[:, s]]
            v_new += wk * np.einsum("nij,nj->ni", Dm[:, :3, :], v_h)
            n_new += wk * np.einsum("nij,nj->ni", Dm[:, :3, :3], n_v)
        n_new /= np.maximum(np.linalg.norm(n_new, axis=1, keepdims=True), 1e-8)
        q["v"] = v_new.astype(np.float32)
        q["n"] = n_new.astype(np.float32)
        q["j"] = idx_remap[j].astype(np.int32)
        q["w"] = p["w"].astype(np.float32)
        out.append(q)
    return out


def _clamp_flap_inside_outer(
    inner_prims: list[dict], outer_prims: list[dict],
    axis: str, center_2d: tuple[float, float],
    lo: float, hi: float, min_gap: float = 0.004, sign: float = 1.0,
    side_x_sign: float = 0.0, max_push_cap: float = 0.022,
) -> dict:
    """Push any vertex in `inner_prims` within the overlap band [lo, hi] radially inward
    toward the outer rim's true centroid so it stays at least `min_gap` inside the local
    outer garment radius (never crossing to the opposite leg/arm!).
    """
    outer_v = np.vstack([p["v"] for p in outer_prims if len(p["v"]) > 0])
    if axis == "y":
        band = (outer_v[:, 1] >= min(lo, hi) - 0.012) & (outer_v[:, 1] <= max(lo, hi) + 0.018)
        if side_x_sign != 0.0:
            band &= (outer_v[:, 0] * side_x_sign) > 0.005
        if band.sum() < 12:
            return {"pushed": 0, "max_push_mm": 0.0}
        ov = outer_v[band]
        # Compute centroid strictly from the actual outer rim vertices (post-remap!)
        ocx = float(np.median(ov[:, 0]))
        ocz = float(np.median(ov[:, 2]))
        o_ang = np.arctan2(ov[:, 2] - ocz, ov[:, 0] - ocx)
        o_r = np.hypot(ov[:, 0] - ocx, ov[:, 2] - ocz)
        # Angular bins (20 slices) storing conservative 35th-percentile outer radius (skip inward fold lip)
        bins = 20
        b_edges = np.linspace(-np.pi, np.pi, bins + 1)
        b_idx = np.clip(np.searchsorted(b_edges, o_ang, side="right") - 1, 0, bins - 1)
        r_limit = np.full(bins, float(np.percentile(o_r, 35)), dtype=np.float64)
        for b in range(bins):
            vals = o_r[b_idx == b]
            if len(vals) >= 2:
                r_limit[b] = float(np.percentile(vals, 35))
        pushed = 0
        max_push = 0.0
        for p in inner_prims:
            if _is_facial_mesh(p.get("mesh_name", "")):
                continue
            v = p["v"].copy()
            in_band = (v[:, 1] >= min(lo, hi) - 0.002) & (v[:, 1] <= max(lo, hi) + 0.002)
            if side_x_sign != 0.0:
                in_band &= (v[:, 0] * side_x_sign) > 0.005
            dx = v[:, 0] - ocx
            dz = v[:, 2] - ocz
            ir = np.hypot(dx, dz)
            in_band &= ir < (float(r_limit.max()) + 0.025)
            for idx in np.where(in_band)[0]:
                ang = np.arctan2(dz[idx], dx[idx])
                bi = int(np.clip(np.searchsorted(b_edges, ang, side="right") - 1, 0, bins - 1))
                lim = r_limit[bi] - min_gap
                if ir[idx] > lim and lim > 0.010:
                    push = min(float(ir[idx] - lim), max_push_cap)
                    scale = (ir[idx] - push) / ir[idx]
                    v[idx, 0] = ocx + dx[idx] * scale
                    v[idx, 2] = ocz + dz[idx] * scale
                    pushed += 1
                    if push > max_push:
                        max_push = push
            p["v"] = v
        return {"pushed": int(pushed), "max_push_mm": round(float(max_push * 1000.0), 2)}

    # axis == "x" (wrists) — compute true cuff axis from post-remap outer sleeve vertices!
    band = (outer_v[:, 0] * sign >= min(lo, hi) - 0.020) & (outer_v[:, 0] * sign <= max(lo, hi) + 0.020)
    band &= (outer_v[:, 1] > 1.25)
    if band.sum() < 8:
        return {"pushed": 0, "max_push_mm": 0.0}
    ov = outer_v[band]
    cy = float(np.median(ov[:, 1]))
    cz = float(np.median(ov[:, 2]))
    o_r = np.hypot(ov[:, 1] - cy, ov[:, 2] - cz)
    lim = float(np.percentile(o_r, 35)) - min_gap
    pushed = 0
    max_push = 0.0
    for p in inner_prims:
        v = p["v"].copy()
        in_band = (v[:, 0] * sign >= min(lo, hi) - 0.004) & (v[:, 0] * sign <= max(lo, hi) + 0.004)
        in_band &= (v[:, 1] > 1.25)
        dy = v[:, 1] - cy
        dz = v[:, 2] - cz
        ir = np.hypot(dy, dz)
        for idx in np.where(in_band)[0]:
            if ir[idx] > lim and lim > 0.008:
                push = min(float(ir[idx] - lim), max_push_cap)
                scale = (ir[idx] - push) / ir[idx]
                v[idx, 1] = cy + dy[idx] * scale
                v[idx, 2] = cz + dz[idx] * scale
                pushed += 1
                if push > max_push:
                    max_push = push
        p["v"] = v
    return {"pushed": int(pushed), "max_push_mm": round(float(max_push * 1000.0), 2)}


# ---------------------------------------------------------------------------
# GLB writer: multi-material, multi-source textures, one shared skeleton
# ---------------------------------------------------------------------------

def _write_glb_with_skeleton(master_fig: dict, prim_groups: list[tuple[str, list[dict]]], src_figs: dict[str, dict], out_path: str) -> dict:
    """Write a complete animated GLB reusing master's exact nodes, skin, IBM, and animations,
    with separate mesh primitives per garment part and deduplicated source textures/materials.
    """
    mg = master_fig["glb"].g
    mg_glb = master_fig["glb"]

    buf = bytearray()
    bvs: list[dict] = []
    accs: list[dict] = []

    def add_bytes(data: bytes, target: int | None = None) -> int:
        while len(buf) % 4:
            buf.append(0)
        bv = {"buffer": 0, "byteOffset": len(buf), "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        buf.extend(data)
        bvs.append(bv)
        return len(bvs) - 1

    def add_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int | None = None, calc_minmax: bool = False) -> int:
        bv_idx = add_bytes(arr.tobytes(), target=target)
        a = {
            "bufferView": bv_idx,
            "componentType": comp_type,
            "count": int(arr.shape[0]),
            "type": acc_type,
        }
        if calc_minmax and len(arr) > 0:
            a["min"] = [float(x) for x in arr.min(axis=0)]
            a["max"] = [float(x) for x in arr.max(axis=0)]
        accs.append(a)
        return len(accs) - 1

    # Copy master skeleton nodes (strip old mesh nodes; we attach one node per part!)
    old_nodes = mg["nodes"]
    skin_node_idx = next((i for i, n in enumerate(old_nodes) if "skin" in n), None)
    # Keep all non-mesh nodes (keeping exact node indices so skins/animations need ZERO renumbering!)
    nodes = [dict(n) for n in old_nodes]
    for n in nodes:
        n.pop("mesh", None)
        n.pop("skin", None)
    root_children = mg["scenes"][mg.get("scene", 0)]["nodes"]
    # Find scene roots that aren't old stripped mesh-only leaf nodes
    joint_set = set(mg["skins"][0]["joints"])
    parent_map = {c: i for i, n in enumerate(old_nodes) for c in n.get("children", [])}
    keep_roots = []
    for r in root_children:
        if r in joint_set or old_nodes[r].get("children"):
            keep_roots.append(r)
        elif "mesh" not in old_nodes[r]:
            keep_roots.append(r)
    # Prune old mesh-only leaf nodes from parent children lists cleanly (keep indices stable)
    old_mesh_only = {i for i, n in enumerate(old_nodes) if "mesh" in n and not n.get("children") and i not in joint_set}
    for n in nodes:
        if "children" in n:
            n["children"] = [c for c in n["children"] if c not in old_mesh_only]

    # Copy master's inverseBindMatrices & animation sampler accessors verbatim (deduplicating bufferViews)
    copied_acc: dict[int, int] = {}
    copied_bv: dict[int, int] = {}

    def copy_master_bv(old_bv: int) -> int:
        if old_bv in copied_bv:
            return copied_bv[old_bv]
        raw = mg_glb.view(old_bv)
        ni = add_bytes(raw)
        copied_bv[old_bv] = ni
        return ni

    def copy_master_acc(old_idx: int) -> int:
        if old_idx in copied_acc:
            return copied_acc[old_idx]
        oa = dict(mg["accessors"][old_idx])
        oa["bufferView"] = copy_master_bv(oa["bufferView"])
        accs.append(oa)
        ni = len(accs) - 1
        copied_acc[old_idx] = ni
        return ni

    skin = dict(mg["skins"][0])
    skin["inverseBindMatrices"] = copy_master_acc(skin["inverseBindMatrices"])

    animations = []
    for anim in mg.get("animations", []):
        na = dict(anim)
        na["samplers"] = []
        for s in anim["samplers"]:
            ns = dict(s)
            ns["input"] = copy_master_acc(s["input"])
            ns["output"] = copy_master_acc(s["output"])
            na["samplers"].append(ns)
        animations.append(na)

    # Deduplicate materials, textures, samplers, images across source figures
    images: list[dict] = []
    textures: list[dict] = []
    samplers: list[dict] = []
    materials: list[dict] = []
    img_cache: dict[tuple[str, int], int] = {}
    tex_cache: dict[tuple[str, int], int] = {}
    smp_cache: dict[tuple[str, int], int] = {}
    mat_cache: dict[tuple[str, int], int] = {}
    uses_webp = False

    def copy_image(stag: str, old_i: int) -> int:
        key = (stag, old_i)
        if key in img_cache:
            return img_cache[key]
        sf = src_figs[stag]["glb"]
        oi = dict(sf.g["images"][old_i])
        raw = sf.view(oi["bufferView"])
        oi["bufferView"] = add_bytes(raw)
        images.append(oi)
        img_cache[key] = len(images) - 1
        return img_cache[key]

    def copy_sampler(stag: str, old_s: int) -> int:
        key = (stag, old_s)
        if key in smp_cache:
            return smp_cache[key]
        sf = src_figs[stag]["glb"]
        samplers.append(dict(sf.g["samplers"][old_s]))
        smp_cache[key] = len(samplers) - 1
        return smp_cache[key]

    def copy_texture(stag: str, old_t: int) -> int:
        nonlocal uses_webp
        key = (stag, old_t)
        if key in tex_cache:
            return tex_cache[key]
        sf = src_figs[stag]["glb"]
        ot = json.loads(json.dumps(sf.g["textures"][old_t]))
        if "sampler" in ot:
            ot["sampler"] = copy_sampler(stag, ot["sampler"])
        if "source" in ot:
            ot["source"] = copy_image(stag, ot["source"])
        elif "extensions" in ot and "EXT_texture_webp" in ot["extensions"]:
            uses_webp = True
            ot["extensions"]["EXT_texture_webp"]["source"] = copy_image(stag, ot["extensions"]["EXT_texture_webp"]["source"])
        textures.append(ot)
        tex_cache[key] = len(textures) - 1
        return tex_cache[key]

    def copy_material(stag: str, old_m: int, override_bc: tuple[bytes, str] | None = None) -> int:
        nonlocal uses_webp
        key = (stag, old_m, id(override_bc) if override_bc is not None else 0)
        if key in mat_cache:
            return mat_cache[key]
        sf = src_figs[stag]["glb"]
        om = json.loads(json.dumps(sf.g["materials"][old_m]))
        pbr = om.get("pbrMetallicRoughness", {})
        for tk in ("baseColorTexture", "metallicRoughnessTexture"):
            if tk in pbr and "index" in pbr[tk]:
                if tk == "baseColorTexture" and override_bc is not None:
                    raw_bc, mime_bc = override_bc
                    bv_bc = add_bytes(raw_bc)
                    images.append({"bufferView": bv_bc, "mimeType": mime_bc})
                    img_i = len(images) - 1
                    uses_webp = uses_webp or (mime_bc == "image/webp")
                    nt: dict = {"extensions": {"EXT_texture_webp": {"source": img_i}}} if mime_bc == "image/webp" else {"source": img_i}
                    ot_orig = sf.g["textures"][pbr[tk]["index"]]
                    if "sampler" in ot_orig:
                        nt["sampler"] = copy_sampler(stag, ot_orig["sampler"])
                    textures.append(nt)
                    pbr[tk]["index"] = len(textures) - 1
                else:
                    pbr[tk]["index"] = copy_texture(stag, pbr[tk]["index"])
        for tk in ("normalTexture", "occlusionTexture", "emissiveTexture"):
            if tk in om and "index" in om[tk]:
                om[tk]["index"] = copy_texture(stag, om[tk]["index"])
        om["name"] = f"{stag}_{om.get('name', f'mat_{old_m}')}" + ("_head" if override_bc is not None else "")
        materials.append(om)
        mat_cache[key] = len(materials) - 1
        return mat_cache[key]

    # Build one mesh node per part group (attached directly to scene root so skin works cleanly in three.js)
    meshes: list[dict] = []
    total_tris = 0
    for gname, plist in prim_groups:
        g_prims = []
        for p in plist:
            if len(p["t"]) == 0:
                continue
            pos = p["v"].astype(np.float32)
            nor = p["n"].astype(np.float32)
            uv = p["uv"].astype(np.float32)
            jmax = int(p["j"].max()) if len(p["j"]) else 0
            if jmax < 256:
                j_arr = p["j"].astype(np.uint8)
                j_ctype = 5121  # UNSIGNED_BYTE
            else:
                j_arr = p["j"].astype(np.uint16)
                j_ctype = 5123  # UNSIGNED_SHORT
            w_arr = p["w"].astype(np.float32)
            idx_arr = p["t"].reshape(-1).astype(np.uint32)

            attrs = {
                "POSITION": add_acc(pos, 5126, "VEC3", target=34962, calc_minmax=True),
                "NORMAL": add_acc(nor, 5126, "VEC3", target=34962),
                "TEXCOORD_0": add_acc(uv, 5126, "VEC2", target=34962),
                "JOINTS_0": add_acc(j_arr, j_ctype, "VEC4", target=34962),
                "WEIGHTS_0": add_acc(w_arr, 5126, "VEC4", target=34962),
            }
            ind = add_acc(idx_arr.reshape(-1, 1), 5125, "SCALAR", target=34963)
            accs[ind]["count"] = int(len(idx_arr))
            mi = copy_material(p["source_tag"], p["orig_mat_idx"], p.get("override_basecolor"))
            g_prims.append({
                "attributes": attrs,
                "indices": ind,
                "material": mi,
            })
            total_tris += len(p["t"])
        if g_prims:
            meshes.append({"name": gname, "primitives": g_prims})
            nodes.append({"name": gname, "mesh": len(meshes) - 1, "skin": 0})
            keep_roots.append(len(nodes) - 1)

    while len(buf) % 4:
        buf.append(0)

    out_g: dict = {
        "asset": {"version": "2.0", "generator": "fresnel-lathe-wardrobe"},
        "scene": 0,
        "scenes": [{"nodes": keep_roots}],
        "nodes": nodes,
        "meshes": meshes,
        "skins": [skin],
        "materials": materials,
        "textures": textures,
        "images": images,
        "samplers": samplers,
        "accessors": accs,
        "bufferViews": bvs,
        "buffers": [{"byteLength": len(buf)}],
        "animations": animations,
    }
    if not samplers:
        out_g.pop("samplers")
    if uses_webp:
        out_g["extensionsUsed"] = ["EXT_texture_webp"]
        out_g["extensionsRequired"] = ["EXT_texture_webp"]

    j_bytes = json.dumps(out_g, separators=(",", ":")).encode("utf-8")
    j_bytes += b" " * (-len(j_bytes) % 4)
    total = 12 + 8 + len(j_bytes) + 8 + len(buf)
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(j_bytes), 0x4E4F534A))
        f.write(j_bytes)
        f.write(struct.pack("<II", len(buf), 0x4E4942))
        f.write(buf)
    return {
        "path": str(out_path),
        "bytes": total,
        "mb": round(total / 1e6, 2),
        "tris": total_tris,
        "meshes": len(meshes),
        "materials": len(materials),
        "images": len(images),
        "joints": len(skin["joints"]),
        "anims": len(animations),
    }


def _level_top_hem(top_prims: list[dict], target_y: float, band: float = 0.055) -> list[dict]:
    """Measure the post-remap torso hem height directly from the mesh and gently ease
    it down to `target_y` across `band` so both swapped tops cleanly cover both trouser
    waistbands with zero gap or peeking color rim.
    """
    tv = np.vstack([p["v"] for p in top_prims if len(p["v"]) > 0])
    torso_all = tv[np.abs(tv[:, 0]) < 0.24]
    if len(torso_all) < 10:
        return top_prims
    cur_y = float(np.percentile(torso_all[:, 1], 1))
    dy = target_y - cur_y
    if abs(dy) < 0.0005:
        return top_prims
    out = []
    for p in top_prims:
        q = dict(p)
        v = p["v"].copy()
        w = np.clip((cur_y + band - v[:, 1]) / band, 0.0, 1.0)
        torso = np.abs(v[:, 0]) < 0.25
        v[torso, 1] += dy * (w[torso] ** 1.35)
        q["v"] = v
        out.append(q)
    return out


def _clean_head_collar_bleed(head_prims: list[dict], src_fig: dict, tag: str, y_top: float = 1.555) -> None:
    """When a shared base head is extracted from a collared outfit, replace cool garment
    pixels (e.g. blue collar bleed where B > R + 6) strictly inside the head's lower-neck
    UV triangles (y < y_top) with median neck skin color on a private copy of the head image
    so zero leftover collar fringe shows against another outfit's crew neck.
    """
    g = src_fig["glb"].g
    for p in head_prims:
        if _is_facial_mesh(p.get("mesh_name", "")):
            continue
        mi = p["orig_mat_idx"]
        if mi not in src_fig["mat_imgs"]:
            continue
        im_orig = src_fig["mat_imgs"][mi].copy()
        h, w, _ = im_orig.shape
        v, uv, t = p["v"], p["uv"], p["t"]
        # Estimate median warm neck skin RGB from pure skin vertices just above collar
        skin_mask = (v[:, 1] > y_top - 0.015) & (v[:, 1] < y_top + 0.045) & (np.abs(v[:, 0]) < 0.07)
        if skin_mask.sum() < 12:
            continue
        srgb = _sample_rgb(im_orig, uv[skin_mask])
        warm = srgb[(srgb[:, 0] - srgb[:, 2]) > 14.0]
        if len(warm) < 8:
            continue
        skin_rgb = np.median(warm, axis=0).astype(np.float32)

        # Find triangles in lower neck zone carrying any cool collar vertex
        vrgb = _sample_rgb(im_orig, uv)
        cool_v = (v[:, 1] < y_top) & ((vrgb[:, 2] - vrgb[:, 0]) > 6.0)
        tri_mask = cool_v[t].any(axis=1)
        if not tri_mask.any():
            continue
        # Paint cool pixels inside bounding boxes of those triangles using a triangle raster mask
        from PIL import ImageDraw
        mask_im = Image.new("L", (w, h), 0)
        draw = ImageDraw.Draw(mask_im)
        for tri in t[tri_mask]:
            pts = [(float(np.mod(uv[vi, 0], 1.0) * (w - 1)), float(np.mod(uv[vi, 1], 1.0) * (h - 1))) for vi in tri]
            # Slight pad handles mip bleed cleanly
            cx = sum(pt[0] for pt in pts) / 3.0
            cy = sum(pt[1] for pt in pts) / 3.0
            pts_pad = [(cx + (px - cx) * 1.18, cy + (py - cy) * 1.18) for px, py in pts]
            draw.polygon(pts_pad, fill=255)
        m_arr = np.asarray(mask_im) > 0
        # Only replace cool pixels (B > R + 2 or low warmth compared to skin) inside those tris
        cool_px = m_arr & ((im_orig[:, :, 2] - im_orig[:, :, 0]) > 2.0)
        if not cool_px.any():
            continue
        im_orig[cool_px] = skin_rgb
        buf = io.BytesIO()
        Image.fromarray(np.clip(im_orig, 0, 255).astype(np.uint8)).save(buf, "WEBP", quality=88)
        p["override_basecolor"] = (buf.getvalue(), "image/webp")
        print(f"    cleaned {int(cool_px.sum())} collar-bleed px on {tag} head -> skin {np.round(skin_rgb).astype(int).tolist()}")


def _apply_seam_clamps(assembled: dict[str, list[dict]], cuts_top: dict, cuts_bot: dict, y_hem_target: float | None = None) -> dict:
    """Clamp every tucked inner overlap flap inside its mated outer garment shell."""
    ls = cuts_top["left_sign"]
    # Dynamically measure cuff |x| from post-remap `top` so wrist clamp always aligns with the sleeve end
    top_v = np.vstack([p["v"] for p in assembled["top"] if len(p["v"]) > 0])
    l_arm = top_v[(top_v[:, 0] * ls > 0.35) & (top_v[:, 1] > 1.25)]
    r_arm = top_v[(top_v[:, 0] * (-ls) > 0.35) & (top_v[:, 1] > 1.25)]
    cuff_l = float(np.abs(l_arm[:, 0]).max()) if len(l_arm) else cuts_top["x_wrist_abs_L"]
    cuff_r = float(np.abs(r_arm[:, 0]).max()) if len(r_arm) else cuts_top["x_wrist_abs_R"]
    hem_lo = y_hem_target if y_hem_target is not None else cuts_top["y_waist"]
    # Use inner overlap limits matching actual mated top hem / bottom ankle cut
    stats = {}
    stats["neck"] = _clamp_flap_inside_outer(
        assembled["head"], assembled["top"],
        "y", tuple(cuts_top["neck_center"]),
        cuts_top["y_neck"] - cuts_top["overlap_neck"] - 0.002, cuts_top["y_neck"] + 0.002,
        min_gap=0.0038,
    )
    stats["wrist_L"] = _clamp_flap_inside_outer(
        assembled["hands"], assembled["top"],
        "x", tuple(cuts_top["wrist_axis_L"]),
        cuff_l - cuts_top["overlap_wrist"] - 0.006, cuff_l + 0.002,
        min_gap=0.0030, sign=ls, max_push_cap=0.015,
    )
    stats["wrist_R"] = _clamp_flap_inside_outer(
        assembled["hands"], assembled["top"],
        "x", tuple(cuts_top["wrist_axis_R"]),
        cuff_r - cuts_top["overlap_wrist"] - 0.006, cuff_r + 0.002,
        min_gap=0.0030, sign=-ls, max_push_cap=0.015,
    )
    stats["waist"] = _clamp_flap_inside_outer(
        assembled["trousers"], assembled["top"],
        "y", tuple(cuts_top["waist_center"]),
        hem_lo - 0.002, cuts_bot["y_waist"] + cuts_bot["overlap_waist"] + 0.002,
        min_gap=0.0045, max_push_cap=0.022,
    )
    stats["ankle_L"] = _clamp_flap_inside_outer(
        assembled["shoes"], assembled["trousers"],
        "y", tuple(cuts_bot["ankle_center_L"]),
        cuts_bot["y_ankle_L"] - 0.002, cuts_bot["y_ankle_L"] + cuts_bot["overlap_ankle"] + 0.002,
        min_gap=0.0040, side_x_sign=ls, max_push_cap=0.018,
    )
    stats["ankle_R"] = _clamp_flap_inside_outer(
        assembled["shoes"], assembled["trousers"],
        "y", tuple(cuts_bot["ankle_center_R"]),
        cuts_bot["y_ankle_R"] - 0.002, cuts_bot["y_ankle_R"] + cuts_bot["overlap_ankle"] + 0.002,
        min_gap=0.0040, side_x_sign=-ls, max_push_cap=0.018,
    )
    return stats


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def cmd_inspect(args):
    fig = _load_figure(args.glb)
    cuts = detect_cuts(fig)
    print("MESHES:")
    for p in fig["body_prims"]:
        print(f"  [body] {p['mesh_name']} mat={p['mat_idx']} verts={len(p['v'])} tris={len(p['t'])}")
    for p in fig["extra_prims"]:
        print(f"  [head] {p['mesh_name']} mat={p['mat_idx']} verts={len(p['v'])} tris={len(p['t'])}")
    print(f"JOINTS ({len(fig['jnames'])}):", fig["jnames"][:18], "...")
    print("ANIMS:", [a["name"] for a in fig["glb"].g.get("animations", [])])
    print("DETECTED CUTS:", json.dumps(cuts, indent=2))


def cmd_cut(args):
    fig = _load_figure(args.glb)
    cuts = json.loads(Path(args.cuts).read_text()) if args.cuts else detect_cuts(fig)
    parts = cut_figure(fig, cuts, args.tag)
    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    (out / "cuts.json").write_text(json.dumps(cuts, indent=2))
    report = {}
    for pname, plist in parts.items():
        if not plist:
            continue
        r = _write_glb_with_skeleton(fig, [(pname, plist)], {args.tag: fig}, str(out / f"{pname}.glb"))
        report[pname] = r
        print(f"  part {pname:9s}: {r['tris']:6d} tris  {r['mb']:.2f} MB")
    (out / "parts.json").write_text(json.dumps(report, indent=2))


def cmd_swap(args):
    figA = _load_figure(args.figA)
    figB = _load_figure(args.figB)
    cutsA = json.loads(Path(args.cutsA).read_text()) if args.cutsA else detect_cuts(figA)
    cutsB = json.loads(Path(args.cutsB).read_text()) if args.cutsB else detect_cuts(figB)
    # Apply optional shared cuts override cleanly if specified
    print(f"CUTS {args.nameA}:", json.dumps({k: cutsA[k] for k in ("y_neck", "y_waist", "x_wrist_abs_L", "x_wrist_abs_R", "y_ankle_L", "y_ankle_R", "scores")}))
    print(f"CUTS {args.nameB}:", json.dumps({k: cutsB[k] for k in ("y_neck", "y_waist", "x_wrist_abs_L", "x_wrist_abs_R", "y_ankle_L", "y_ankle_R", "scores")}))

    # Verify skeleton name overlap
    common_j = set(figA["jnames"]) & set(figB["jnames"])
    print(f"SHARED JOINTS: {len(common_j)} (A={len(figA['jnames'])}, B={len(figB['jnames'])})")
    j_diffs = []
    for nm in sorted(common_j):
        d = float(np.linalg.norm(figA["bind_world"][figA["jmap"][nm], :3, 3] - figB["bind_world"][figB["jmap"][nm], :3, 3]))
        j_diffs.append((d * 1000.0, nm))
    j_diffs.sort(reverse=True)
    print("MAX JOINT BIND DELTAS (mm):", [(round(d, 2), nm) for d, nm in j_diffs[:6]])

    partsA = cut_figure(figA, cutsA, args.nameA)
    partsB = cut_figure(figB, cutsB, args.nameB)

    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    src_figs = {args.nameA: figA, args.nameB: figB}

    # Save individual part GLBs for both outfits
    parts_report = {}
    for tag, fg, pts, cts in ((args.nameA, figA, partsA, cutsA), (args.nameB, figB, partsB, cutsB)):
        pdir = out / "parts" / tag
        pdir.mkdir(parents=True, exist_ok=True)
        (pdir / "cuts.json").write_text(json.dumps(cts, indent=2))
        pr = {}
        for pname, plist in pts.items():
            if plist:
                pr[pname] = _write_glb_with_skeleton(figA, [(pname, _remap_part_to_master(plist, fg, figA))], src_figs, str(pdir / f"{pname}.glb"))
        parts_report[tag] = pr

    # Shared base head & hands on master skeleton (figA)
    head_src = partsA if args.head_from == "A" else partsB
    head_fg = figA if args.head_from == "A" else figB
    hands_src = partsA if args.hands_from == "A" else partsB
    hands_fg = figA if args.hands_from == "A" else figB

    # Clean leftover collar-bleed pixels on the shared base head (keeps master bone layout intact!)
    head_tag = args.nameA if args.head_from == "A" else args.nameB
    _clean_head_collar_bleed(head_src["head"], head_fg, head_tag, y_top=1.555)

    combos = [
        (f"{args.nameA}_{args.nameA}", partsA, figA, cutsA, partsA, figA, cutsA),
        (f"{args.nameB}_{args.nameB}", partsB, figB, cutsB, partsB, figB, cutsB),
        (f"{args.nameA}_top_{args.nameB}_bottom", partsA, figA, cutsA, partsB, figB, cutsB),
        (f"{args.nameB}_top_{args.nameA}_bottom", partsB, figB, cutsB, partsA, figA, cutsA),
    ]
    y_common_hem = min(cutsA["y_waist"], cutsB["y_waist"]) - 0.001
    print(f"COMMON WAIST HEM: {y_common_hem:.4f} m")
    summary = {"cuts": {args.nameA: cutsA, args.nameB: cutsB}, "common_waist_hem": round(y_common_hem, 4), "parts": parts_report, "outfits": {}}
    for cname, t_pts, t_fg, t_cut, b_pts, b_fg, b_cut in combos:
        top_remapped = _level_top_hem(
            _remap_part_to_master(t_pts["top"], t_fg, figA),
            y_common_hem,
        )
        assembled = {
            "head": _remap_part_to_master(head_src["head"], head_fg, figA),
            "hands": _remap_part_to_master(hands_src["hands"], hands_fg, figA),
            "top": top_remapped,
            "trousers": _remap_part_to_master(b_pts["trousers"], b_fg, figA, preserve_floor_y=True),
            "shoes": _remap_part_to_master(b_pts["shoes"], b_fg, figA, preserve_floor_y=True),
        }
        # Clamp every tucked inner overlap flap inside its mated outer garment shell
        clamps = _apply_seam_clamps(assembled, t_cut, b_cut, y_hem_target=y_common_hem)
        groups = [(pn, assembled[pn]) for pn in ("head", "hands", "top", "trousers", "shoes")]
        res = _write_glb_with_skeleton(figA, groups, src_figs, str(out / f"{cname}.glb"))
        res["clamps"] = clamps
        summary["outfits"][cname] = res
        print(f"  OUTFIT {cname:28s}: {res['tris']:6d} tris  {res['mb']:.2f} MB  mats={res['materials']}  joints={res['joints']}  anims={res['anims']}")
        print(f"    clamps: {clamps}")
    (out / "wardrobe_report.json").write_text(json.dumps(summary, indent=2))


def main():
    ap = argparse.ArgumentParser(description="Cut & swap Bloodlathe figure outfits on one skeleton")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_i = sub.add_parser("inspect")
    p_i.add_argument("glb")
    p_i.set_defaults(func=cmd_inspect)

    p_c = sub.add_parser("cut")
    p_c.add_argument("glb")
    p_c.add_argument("out_dir")
    p_c.add_argument("--tag", default="fig")
    p_c.add_argument("--cuts")
    p_c.set_defaults(func=cmd_cut)

    p_s = sub.add_parser("swap")
    p_s.add_argument("figA")
    p_s.add_argument("figB")
    p_s.add_argument("out_dir")
    p_s.add_argument("--nameA", default="denim")
    p_s.add_argument("--nameB", default="knit")
    p_s.add_argument("--head-from", choices=["A", "B"], default="A")
    p_s.add_argument("--hands-from", choices=["A", "B"], default="A")
    p_s.add_argument("--cutsA")
    p_s.add_argument("--cutsB")
    p_s.set_defaults(func=cmd_swap)

    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
