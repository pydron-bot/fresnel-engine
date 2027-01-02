"""Blends a carved quadruped's head-to-neck join into one smooth surface, coat, and rig.

    python3 scripts/lathe/neck.py IN.glb OUT.glb [--band 0.08] [--report report.json] [--force]

Works on built GLBs (uncompressed JPEG/PNG or packed WebP, with or without animal-face.py
or LOD -phone meshes). Adds zero extra materials or draw calls, and keeps triangle growth
well under 5%. Clean models without a neck fault pass through byte-for-byte unchanged.

Stages:
  1. Locate Neck2/Neck3/Head spine, eye plane, and ear/antler exclusions.
  2. Detect the head-to-neck seam band (6-10 cm default, scaled down for small animals)
     and measure baseline fault metrics strictly inside the band.
  3. Close any open boundary loop in the nape with a minimal fan (inheriting UVs/weights).
  4. Fair the band (and any folded nape slit / back-skull shelf) onto a smooth surface
     using welded-graph biharmonic/Laplacian membrane smoothing, keeping eyes/face/ears fixed.
  5. Cross-blend baseColorTexture across the band in 3D surface space using azimuth-binned
     color matching (low-frequency match + high-frequency grain cross-fade, match.py style),
     calm tangent-space normalTexture bumps inside the band, and dilate UV gutters.
  6. Ease Neck2/Neck3/Head skin weights smoothly across the band so turning the head 40 deg
     left, right, up, and down avoids sharp creases, holes, or extreme stretching.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import shutil
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, gaussian_filter1d, minimum_filter
from scipy.sparse import csr_matrix, diags, eye as speye
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import spsolve

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
from glb import Glb

# glTF accessor metadata
COMP_TYPE_MAP = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
COMP_CODE_BY_DTYPE = {v: k for k, v in COMP_TYPE_MAP.items()}


def quat_to_mat(q) -> np.ndarray:
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float64)


def rot_axis(axis, deg: float) -> np.ndarray:
    a = np.radians(deg)
    k = np.asarray(axis, dtype=np.float64)
    k = k / (np.linalg.norm(k) + 1e-12)
    K = np.array([[0.0, -k[2], k[1]], [k[2], 0.0, -k[0]], [-k[1], k[0], 0.0]])
    return np.eye(3) + np.sin(a) * K + (1.0 - np.cos(a)) * (K @ K)


def node_world_mats(doc: dict) -> list[np.ndarray]:
    nodes = doc.get("nodes", [])
    parent: dict[int, int] = {}
    for i, nd in enumerate(nodes):
        for c in nd.get("children", []):
            parent[c] = i
    cache: dict[int, np.ndarray] = {}

    def world(i: int) -> np.ndarray:
        if i in cache:
            return cache[i]
        nd = nodes[i]
        if "matrix" in nd:
            M = np.array(nd["matrix"], dtype=np.float64).reshape(4, 4, order="F")
        else:
            M = np.eye(4, dtype=np.float64)
            s = np.asarray(nd.get("scale", [1.0, 1.0, 1.0]), dtype=np.float64)
            M[:3, :3] = quat_to_mat(nd.get("rotation", [0.0, 0.0, 0.0, 1.0])) * s[None, :]
            M[:3, 3] = np.asarray(nd.get("translation", [0.0, 0.0, 0.0]), dtype=np.float64)
        if i in parent:
            M = world(parent[i]) @ M
        cache[i] = M
        return M

    return [world(i) for i in range(len(nodes))]


def descendants(nodes: list[dict], root: int) -> set[int]:
    seen = {root}
    stack = [root]
    while stack:
        u = stack.pop()
        for c in nodes[u].get("children", []):
            if c not in seen:
                seen.add(c)
                stack.append(c)
    return seen


def tex_source(doc: dict, tex_info: dict | None) -> int | None:
    if not tex_info:
        return None
    t = doc["textures"][tex_info["index"]]
    if "source" in t:
        return int(t["source"])
    ext = t.get("extensions", {}).get("EXT_texture_webp", {})
    if "source" in ext:
        return int(ext["source"])
    return None


def decode_image(g: Glb, src_idx: int) -> np.ndarray:
    im = g.g["images"][src_idx]
    return np.asarray(Image.open(io.BytesIO(g.view(im["bufferView"]))).convert("RGB"), dtype=np.float32)


def encode_image_into_glb(g: Glb, src_idx: int, arr: np.ndarray, quality: int = 92) -> None:
    im = g.g["images"][src_idx]
    pil = Image.fromarray(np.clip(arr, 0, 255).round().astype(np.uint8))
    buf = io.BytesIO()
    mime = im.get("mimeType", "image/jpeg")
    if mime == "image/webp":
        pil.save(buf, "WEBP", quality=min(quality, 90), method=4)
    elif mime == "image/png":
        pil.save(buf, "PNG")
    else:
        pil.save(buf, "JPEG", quality=quality, subsampling=0)
        im["mimeType"] = "image/jpeg"
    g.new[im["bufferView"]] = buf.getvalue()


def write_accessor_data(g: Glb, old_acc_idx: int, arr: np.ndarray, normalized: bool | None = None,
                        update_minmax: bool = False) -> int:
    """Replaces an accessor's bufferView data in place when exclusive (keeps LOD meshes synced)."""
    doc = g.g
    acc = doc["accessors"][old_acc_idx]
    dtype = COMP_TYPE_MAP[acc["componentType"]]
    out = np.ascontiguousarray(arr)
    if acc.get("normalized", False) and np.issubdtype(dtype, np.integer):
        scale = float(np.iinfo(dtype).max)
        out = np.clip(np.round(out * scale), 0, scale).astype(dtype)
    else:
        out = out.astype(dtype)
    bv_idx = acc["bufferView"]
    shared_bv = sum(1 for a in doc["accessors"] if a.get("bufferView") == bv_idx) > 1
    if not shared_bv and acc.get("byteOffset", 0) == 0 and doc["bufferViews"][bv_idx].get("byteStride", 0) in (0, out.nbytes // max(len(out), 1)):
        raw = out.tobytes()
        g.new[bv_idx] = raw
        doc["bufferViews"][bv_idx]["byteLength"] = len(raw)
        acc["count"] = int(len(out))
        if normalized is not None:
            if normalized:
                acc["normalized"] = True
            else:
                acc.pop("normalized", None)
        if update_minmax:
            acc["min"] = out.min(axis=0).reshape(-1).astype(float).tolist()
            acc["max"] = out.max(axis=0).reshape(-1).astype(float).tolist()
        return old_acc_idx
    raw = out.tobytes()
    new_bv = {"buffer": 0, "byteOffset": 0, "byteLength": len(raw)}
    if "target" in doc["bufferViews"][bv_idx]:
        new_bv["target"] = doc["bufferViews"][bv_idx]["target"]
    new_bv_idx = len(doc["bufferViews"])
    doc["bufferViews"].append(new_bv)
    g.new[new_bv_idx] = raw
    new_acc = {
        "bufferView": new_bv_idx,
        "componentType": acc["componentType"],
        "count": int(len(out)),
        "type": acc["type"],
    }
    if normalized if normalized is not None else acc.get("normalized", False):
        new_acc["normalized"] = True
    if update_minmax:
        new_acc["min"] = out.min(axis=0).reshape(-1).astype(float).tolist()
        new_acc["max"] = out.max(axis=0).reshape(-1).astype(float).tolist()
    doc["accessors"].append(new_acc)
    return len(doc["accessors"]) - 1


def write_new_indices(g: Glb, prim: dict, indices: np.ndarray) -> None:
    doc = g.g
    old_idx = prim["indices"]
    max_v = int(indices.max()) if len(indices) else 0
    if max_v <= 65535 and doc["accessors"][old_idx]["componentType"] == 5123:
        arr = indices.astype(np.uint16).ravel()
        code = 5123
    else:
        arr = indices.astype(np.uint32).ravel()
        code = 5125
    raw = arr.tobytes()
    bv_idx = doc["accessors"][old_idx]["bufferView"]
    shared = sum(1 for a in doc["accessors"] if a.get("bufferView") == bv_idx) > 1
    if not shared and doc["accessors"][old_idx]["componentType"] == code and doc["accessors"][old_idx].get("byteOffset", 0) == 0:
        g.new[bv_idx] = raw
        doc["bufferViews"][bv_idx]["byteLength"] = len(raw)
        doc["accessors"][old_idx]["count"] = int(len(arr))
        return
    new_bv = {"buffer": 0, "byteOffset": 0, "byteLength": len(raw), "target": 34963}
    new_bv_idx = len(doc["bufferViews"])
    doc["bufferViews"].append(new_bv)
    g.new[new_bv_idx] = raw
    doc["accessors"].append({
        "bufferView": new_bv_idx,
        "componentType": code,
        "count": int(len(arr)),
        "type": "SCALAR",
    })
    prim["indices"] = len(doc["accessors"]) - 1


def weld_mesh(pos: np.ndarray, tris: np.ndarray, tall: float):
    tol = max(tall * 1e-5, 1e-6)
    q = np.round(pos / tol).astype(np.int64)
    uniq_q, inv = np.unique(q, axis=0, return_inverse=True)
    n_u = len(uniq_q)
    upos = np.zeros((n_u, 3), dtype=np.float64)
    cnt = np.zeros(n_u, dtype=np.float64)
    np.add.at(upos, inv, pos)
    np.add.at(cnt, inv, 1.0)
    upos /= np.maximum(cnt[:, None], 1.0)
    wtris = inv[tris]
    valid = (wtris[:, 0] != wtris[:, 1]) & (wtris[:, 1] != wtris[:, 2]) & (wtris[:, 0] != wtris[:, 2])
    wt = wtris[valid]
    e_all = np.vstack([wt[:, [0, 1]], wt[:, [1, 2]], wt[:, [2, 0]]])
    ue, ucnt = np.unique(np.sort(e_all, axis=1), axis=0, return_counts=True)
    adj = csr_matrix(
        (np.ones(len(ue) * 2), (np.concatenate([ue[:, 0], ue[:, 1]]), np.concatenate([ue[:, 1], ue[:, 0]]))),
        shape=(n_u, n_u),
    )
    _, comp = connected_components(adj, directed=False)
    main_comp = int(np.argmax(np.bincount(comp)))
    return upos, inv, wt, ue, ucnt, adj, comp, main_comp, valid


def face_normals(pos: np.ndarray, tris: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    fn = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
    fl = np.linalg.norm(fn, axis=1)
    unit = fn / np.maximum(fl[:, None], 1e-12)
    return unit, fl


def welded_vertex_normals(pos: np.ndarray, tris: np.ndarray, inv: np.ndarray, n_u: int) -> np.ndarray:
    fn = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
    un = np.zeros((n_u, 3), dtype=np.float64)
    for c in range(3):
        np.add.at(un, inv[tris[:, c]], fn)
    un /= np.maximum(np.linalg.norm(un, axis=1, keepdims=True), 1e-12)
    return un[inv]


def edge_face_map(wtris: np.ndarray, fl: np.ndarray, valid_mask: np.ndarray, area_eps: float = 1e-12):
    ef: dict[tuple[int, int], list[int]] = {}
    orig_idxs = np.flatnonzero(valid_mask)
    for k_i, t in enumerate(wtris):
        fi = int(orig_idxs[k_i])
        if fl[fi] <= area_eps:
            continue
        for a, b in ((int(t[0]), int(t[1])), (int(t[1]), int(t[2])), (int(t[2]), int(t[0]))):
            if a == b:
                continue
            key = (a, b) if a < b else (b, a)
            ef.setdefault(key, []).append(fi)
    return ef


def build_rig_info(g: Glb):
    doc = g.g
    wm = node_world_mats(doc)
    skins = doc.get("skins", [])
    if not skins:
        return None
    s0 = skins[0]
    nodes = doc["nodes"]
    jnodes = s0["joints"]
    jnames = [nodes[ni].get("name", "") for ni in jnodes]
    jidx = {nm: ji for ji, nm in enumerate(jnames)}
    jpos = {nm: wm[jnodes[ji]][:3, 3] for ji, nm in enumerate(jnames)}
    return {
        "wm": wm,
        "jnodes": jnodes,
        "jnames": jnames,
        "jidx": jidx,
        "jpos": jpos,
        "nodes": nodes,
    }


def compute_neck_frame(pos: np.ndarray, rig: dict | None, eye_centers: list[np.ndarray], requested_band: float):
    """Builds the neck spine coordinate frame, band width, and face/ear exclusion boundaries."""
    lo, hi = pos.min(axis=0), pos.max(axis=0)
    tall = float(hi[1] - lo[1])
    if rig and all(k in rig["jpos"] for k in ("Neck2", "Head")):
        n2 = rig["jpos"]["Neck2"].copy()
        hd = rig["jpos"]["Head"].copy()
        n3 = rig["jpos"].get("Neck3", 0.5 * (n2 + hd)).copy()
    else:
        # Fallback for unrigged synthetic test meshes: vertical Y axis through upper neck
        cx = 0.5 * (lo[0] + hi[0])
        cz = 0.5 * (lo[2] + hi[2])
        n2 = np.array([cx, lo[1] + 0.35 * tall, cz])
        n3 = np.array([cx, lo[1] + 0.50 * tall, cz])
        hd = np.array([cx, lo[1] + 0.72 * tall, cz])

    ax = hd - n2
    L = float(np.linalg.norm(ax))
    if L < 1e-5:
        ax = np.array([0.0, 1.0, 0.0])
        L = max(tall * 0.25, 0.05)
    else:
        ax = ax / L

    # Ensure band stays within 6-10 cm for deer-sized models, proportionally clamped on small animals
    if L >= 0.16:
        band = float(np.clip(requested_band, 0.06, 0.10))
    else:
        band = float(np.clip(0.42 * L, 0.015, requested_band))

    # Build a clean back direction perpendicular to ax (pointing roughly toward -Z)
    back = np.array([0.0, 0.0, -1.0])
    back = back - (back @ ax) * ax
    if np.linalg.norm(back) < 1e-4:
        back = np.array([0.0, 0.0, -1.0])
    else:
        back /= np.linalg.norm(back)
    side = np.cross(ax, back)
    side /= np.linalg.norm(side) + 1e-12

    # Face/eye guard: never modify eyes, eyelids, snout, muzzle, or front mask
    if eye_centers:
        eye_z = float(np.mean([c[2] for c in eye_centers]))
        eye_y = float(np.mean([c[1] for c in eye_centers]))
        face_z_limit = eye_z - 0.025 * tall
    else:
        eye_z = float(hd[2] + 0.04 * tall)
        eye_y = float(hd[1])
        face_z_limit = float(hd[2] + 0.03 * tall)

    # Rough centerline point at each s along axis using Neck2->Neck3->Head piecewise linear spine
    s_n2 = float((n2 - n3) @ ax)
    s_hd = float((hd - n3) @ ax)

    def spine_center(s_vals: np.ndarray) -> np.ndarray:
        t1 = np.clip((s_vals - s_n2) / max(-s_n2, 1e-6), 0.0, 1.0)
        t2 = np.clip(s_vals / max(s_hd, 1e-6), 0.0, 1.5)
        p_low = n2[None, :] + t1[:, None] * (n3 - n2)[None, :]
        p_hi = n3[None, :] + t2[:, None] * (hd - n3)[None, :]
        return np.where((s_vals < 0.0)[:, None], p_low, p_hi)

    return {
        "n2": n2,
        "n3": n3,
        "hd": hd,
        "ax": ax,
        "back": back,
        "side": side,
        "L": L,
        "s_n2": s_n2,
        "s_hd": s_hd,
        "tall": tall,
        "band": band,
        "eye_z": eye_z,
        "eye_y": eye_y,
        "face_z_limit": face_z_limit,
        "has_eyes": bool(eye_centers),
        "spine_center": spine_center,
    }


def vertex_weights_for_joint(jnt: np.ndarray, wgt: np.ndarray, ji: int | None) -> np.ndarray:
    if ji is None:
        return np.zeros(len(jnt), dtype=np.float64)
    return np.where(jnt == ji, wgt, 0.0).sum(axis=1)


def detect_seam(
    pos: np.ndarray,
    nor: np.ndarray,
    uv: np.ndarray,
    tris: np.ndarray,
    tex: np.ndarray | None,
    jnt: np.ndarray | None,
    wgt: np.ndarray | None,
    rig: dict | None,
    frame: dict,
    upos: np.ndarray,
    inv: np.ndarray,
    wtris: np.ndarray,
    ue: np.ndarray,
    ucnt: np.ndarray,
    comp: np.ndarray,
    main_comp: int,
    valid_tris: np.ndarray,
) -> dict:
    """Finds the seam position s_seam along the neck axis and measures baseline/post metrics."""
    n3, ax, hd, L, tall, band = frame["n3"], frame["ax"], frame["hd"], frame["L"], frame["tall"], frame["band"]
    back = frame["back"]
    in_main_u = comp == main_comp
    us = (upos - n3) @ ax
    ucenter = frame["spine_center"](us)
    uperp = upos - ucenter
    uback = uperp @ back
    unor = np.zeros_like(upos)
    np.add.at(unor, inv, nor)
    unor /= np.maximum(np.linalg.norm(unor, axis=1, keepdims=True), 1e-12)

    # Guard against face/muzzle/eye and high ear/antler tips
    if frame["has_eyes"]:
        not_face_u = (upos[:, 2] < frame["face_z_limit"]) | (upos[:, 1] < frame["eye_y"] - 0.055 * tall)
    else:
        not_face_u = np.ones(len(upos), dtype=bool)
    # Also exclude torso far below Neck2 and ear/antler tips high above Head
    y_neck_lo = min(frame["n2"][1], frame["n3"][1]) - 0.04 * tall
    y_head_hi = frame["hd"][1] + (0.095 * tall if frame["has_eyes"] else 0.35 * tall)
    in_neck_box_u = in_main_u & not_face_u & (upos[:, 1] >= y_neck_lo) & (upos[:, 1] <= y_head_hi)

    # Radial extent around neck spine (excludes broad shoulders or far ears)
    ur = np.linalg.norm(uperp, axis=1)
    neck_r_ref = float(np.median(ur[in_neck_box_u & (us >= -0.25 * L) & (us <= 0.45 * L)])) if np.any(in_neck_box_u & (us >= -0.25 * L) & (us <= 0.45 * L)) else 0.1 * tall
    in_cyl_u = in_neck_box_u & (ur <= max(neck_r_ref * 2.1, 0.08 * tall))

    # Welded colors
    ucol = None
    if tex is not None:
        th, tw = tex.shape[:2]
        tx = np.clip((uv[:, 0] * (tw - 1)).round().astype(int), 0, tw - 1)
        ty = np.clip((uv[:, 1] * (th - 1)).round().astype(int), 0, th - 1)
        vcol = tex[ty, tx]
        ucol = np.zeros((len(upos), 3), dtype=np.float64)
        uc = np.zeros(len(upos), dtype=np.float64)
        np.add.at(ucol, inv, vcol)
        np.add.at(uc, inv, 1.0)
        ucol /= np.maximum(uc[:, None], 1.0)

    # Face normals and interior edge map
    fn, fl = face_normals(pos, tris)
    ef = edge_face_map(wtris, fl, valid_tris)

    # Precompute welded edges with dihedral angles and tangent-plane steps
    int_edges = []
    int_dihed = []
    int_step = []
    for (a, b), fis in ef.items():
        if len(fis) != 2:
            continue
        dp = float(np.clip(np.dot(fn[fis[0]], fn[fis[1]]), -1.0, 1.0))
        ang = float(np.degrees(np.arccos(dp)))
        navg = unor[a] + unor[b]
        nl = float(np.linalg.norm(navg))
        step_mm = abs(float(np.dot(upos[b] - upos[a], navg / nl))) * 1000.0 if nl > 1e-6 else 0.0
        int_edges.append((a, b))
        int_dihed.append(ang)
        int_step.append(step_mm)
    int_edges_arr = np.array(int_edges, dtype=np.int64) if int_edges else np.zeros((0, 2), dtype=np.int64)
    int_dihed_arr = np.array(int_dihed, dtype=np.float64)
    int_step_arr = np.array(int_step, dtype=np.float64)

    # Exclude upper-skull ear/antler bases when scoring the neck seam:
    # focus scan on [-0.30*L, +0.42*L] behind Head (back & sides, uback > -0.25*neck_r_ref)
    scan_centers = np.linspace(-0.22 * L, min(frame["s_hd"] - 0.12 * band, 0.36 * L), 25)
    if len(scan_centers) < 3:
        scan_centers = np.linspace(-0.15 * L, 0.25 * L, 9)
    half_b = 0.5 * band

    # Joint weight cliff check (Head vs Neck2 / Torso3 skipping Neck3)
    skip_cliff_edges = 0
    max_dw_head = 0.0
    if rig and jnt is not None and wgt is not None and "Head" in rig["jidx"]:
        hi = rig["jidx"]["Head"]
        n2i = rig["jidx"].get("Neck2")
        t3i = rig["jidx"].get("Torso3")
        wh = vertex_weights_for_joint(jnt, wgt, hi)
        wn2 = vertex_weights_for_joint(jnt, wgt, n2i) + vertex_weights_for_joint(jnt, wgt, t3i)
        uwh = np.zeros(len(upos)); uwn2 = np.zeros(len(upos)); uc_w = np.zeros(len(upos))
        np.add.at(uwh, inv, wh); np.add.at(uwn2, inv, wn2); np.add.at(uc_w, inv, 1.0)
        uwh /= np.maximum(uc_w, 1.0); uwn2 /= np.maximum(uc_w, 1.0)
        neck_e = in_cyl_u[ue[:, 0]] & in_cyl_u[ue[:, 1]] & (us[ue[:, 0]] > -0.5 * L) & (us[ue[:, 0]] < frame["s_hd"] + 0.35 * L)
        if np.any(neck_e):
            dw_h = np.abs(uwh[ue[neck_e, 0]] - uwh[ue[neck_e, 1]])
            max_dw_head = float(dw_h.max())
            # Direct Head<->Neck2/Torso3 jump across an edge
            e0 = ue[neck_e, 0]; e1 = ue[neck_e, 1]
            skip = ((uwh[e0] > 0.35) & (uwn2[e1] > 0.35)) | ((uwh[e1] > 0.35) & (uwn2[e0] > 0.35))
            skip_cliff_edges = int(skip.sum())

    # Score candidate seam positions along s (on the back & side of the neck)
    best_score = -1.0
    s_seam = float(0.45 * frame["s_hd"])
    best_details = {}
    for sc in scan_centers:
        em = (
            in_cyl_u[int_edges_arr[:, 0]]
            & in_cyl_u[int_edges_arr[:, 1]]
            & (uback[int_edges_arr[:, 0]] > -0.35 * neck_r_ref)
            & (np.abs(0.5 * (us[int_edges_arr[:, 0]] + us[int_edges_arr[:, 1]]) - sc) <= half_b)
        ) if len(int_edges_arr) else np.zeros(0, dtype=bool)
        if em.sum() < 12:
            continue
        ang_p95 = float(np.percentile(int_dihed_arr[em], 95))
        step_p95 = float(np.percentile(int_step_arr[em], 95))
        # Shelf-normal score: vertices pointing sharply along +axis on back/sides
        vm = in_cyl_u & (uback > -0.15 * neck_r_ref) & (np.abs(us - sc) <= 0.6 * half_b)
        shelf = float((unor[vm] @ ax > 0.55).mean()) if vm.sum() >= 10 else 0.0
        # Color jump across sc
        cdiff = 0.0
        if ucol is not None:
            m_lo = in_cyl_u & (uback > -0.35 * neck_r_ref) & (us >= sc - half_b) & (us < sc)
            m_hi = in_cyl_u & (uback > -0.35 * neck_r_ref) & (us >= sc) & (us <= sc + half_b)
            if m_lo.sum() >= 8 and m_hi.sum() >= 8:
                c1, c2 = ucol[m_lo].mean(0), ucol[m_hi].mean(0)
                cdiff = float(np.linalg.norm(c1 - c2) / max(np.linalg.norm(0.5 * (c1 + c2)), 8.0) * 100.0)
        # Weight toward true shelf/crease peaks over natural coat color transitions
        score = ang_p95 * 1.2 + shelf * 85.0 + step_p95 * 8.0 + cdiff * 1.1
        if score > best_score:
            best_score = score
            s_seam = float(sc)
            best_details = {"ang_p95": ang_p95, "step_p95": step_p95, "shelf": shelf, "cdiff": cdiff}

    return {
        "s_seam": s_seam,
        "band": band,
        "neck_r_ref": neck_r_ref,
        "in_cyl_u": in_cyl_u,
        "not_face_u": not_face_u,
        "us": us,
        "uback": uback,
        "ur": ur,
        "ucol": ucol,
        "skip_cliff_edges": skip_cliff_edges,
        "max_dw_head": max_dw_head,
        "score_details": best_details,
    }


def measure_band(
    pos: np.ndarray,
    nor: np.ndarray,
    uv: np.ndarray,
    tris: np.ndarray,
    tex: np.ndarray | None,
    jnt: np.ndarray | None,
    wgt: np.ndarray | None,
    rig: dict | None,
    frame: dict,
    s_seam: float,
    band: float,
    tall: float,
) -> dict:
    """Computes objective metrics strictly inside the detected neck-head band."""
    upos, inv, wtris, ue, ucnt, _, comp, main_comp, valid_tris = weld_mesh(pos, tris, tall)
    n3, ax, back, L = frame["n3"], frame["ax"], frame["back"], frame["L"]
    us = (upos - n3) @ ax
    ucenter = frame["spine_center"](us)
    uperp = upos - ucenter
    uback = uperp @ back
    ur = np.linalg.norm(uperp, axis=1)
    unor = np.zeros_like(upos)
    np.add.at(unor, inv, nor)
    unor /= np.maximum(np.linalg.norm(unor, axis=1, keepdims=True), 1e-12)

    if frame["has_eyes"]:
        not_face_u = (upos[:, 2] < frame["face_z_limit"]) | (upos[:, 1] < frame["eye_y"] - 0.055 * tall)
    else:
        not_face_u = np.ones(len(upos), dtype=bool)
    y_neck_lo = min(frame["n2"][1], frame["n3"][1]) - 0.04 * tall
    y_head_hi = frame["hd"][1] + (0.095 * tall if frame["has_eyes"] else 0.35 * tall)
    in_box_u = (comp == main_comp) & not_face_u & (upos[:, 1] >= y_neck_lo) & (upos[:, 1] <= y_head_hi)
    neck_r_ref = float(np.median(ur[in_box_u & (np.abs(us - s_seam) <= band)])) if np.any(in_box_u & (np.abs(us - s_seam) <= band)) else 0.1 * tall
    in_cyl_u = in_box_u & (ur <= max(neck_r_ref * 2.1, 0.08 * tall))

    half_b = 0.5 * band
    in_band_u = in_cyl_u & (np.abs(us - s_seam) <= half_b)

    # Open edges inside the band (with slight margin for nape holes right below the shelf)
    open_mask = ucnt == 1
    open_e = ue[open_mask]
    band_open_edges = 0
    if len(open_e):
        mp_u = 0.5 * (us[open_e[:, 0]] + us[open_e[:, 1]])
        in_open_band = in_cyl_u[open_e[:, 0]] & in_cyl_u[open_e[:, 1]] & (np.abs(mp_u - s_seam) <= 0.75 * band)
        band_open_edges = int(in_open_band.sum())

    # Interior edges strictly in the join band: dihedral angle & tangent-plane step
    fn, fl = face_normals(pos, tris)
    ef = edge_face_map(wtris, fl, valid_tris)
    diheds = []
    steps = []
    for (a, b), fis in ef.items():
        if len(fis) != 2:
            continue
        if not (in_band_u[a] and in_band_u[b]):
            continue
        dp = float(np.clip(np.dot(fn[fis[0]], fn[fis[1]]), -1.0, 1.0))
        diheds.append(float(np.degrees(np.arccos(dp))))
        navg = unor[a] + unor[b]
        nl = float(np.linalg.norm(navg))
        if nl > 1e-6:
            steps.append(abs(float(np.dot(upos[b] - upos[a], navg / nl))) * 1000.0)
    max_normal_jump_deg = float(max(diheds)) if diheds else 0.0
    p95_normal_jump_deg = float(np.percentile(diheds, 95)) if diheds else 0.0
    max_step_mm = float(max(steps)) if steps else 0.0

    # Mean color diff either side of the join (back + sides, |dot(dir, back)| > -0.35*R)
    mean_color_diff_pct = 0.0
    if tex is not None:
        th, tw = tex.shape[:2]
        tx = np.clip((uv[:, 0] * (tw - 1)).round().astype(int), 0, tw - 1)
        ty = np.clip((uv[:, 1] * (th - 1)).round().astype(int), 0, th - 1)
        vcol = tex[ty, tx]
        ucol = np.zeros((len(upos), 3), dtype=np.float64)
        uc = np.zeros(len(upos), dtype=np.float64)
        np.add.at(ucol, inv, vcol)
        np.add.at(uc, inv, 1.0)
        ucol /= np.maximum(uc[:, None], 1.0)
        m_lo = in_cyl_u & (uback > -0.35 * neck_r_ref) & (us >= s_seam - half_b) & (us < s_seam)
        m_hi = in_cyl_u & (uback > -0.35 * neck_r_ref) & (us >= s_seam) & (us <= s_seam + half_b)
        if m_lo.sum() >= 5 and m_hi.sum() >= 5:
            c_lo, c_hi = ucol[m_lo].mean(0), ucol[m_hi].mean(0)
            mean_color_diff_pct = float(np.linalg.norm(c_lo - c_hi) / max(np.linalg.norm(0.5 * (c_lo + c_hi)), 8.0) * 100.0)

    # Skin weight smoothness & Head/Neck2 skip check
    max_dw_head = 0.0
    skip_edges = 0
    if rig and jnt is not None and wgt is not None and "Head" in rig["jidx"]:
        hi = rig["jidx"]["Head"]
        n2i = rig["jidx"].get("Neck2")
        t3i = rig["jidx"].get("Torso3")
        wh = vertex_weights_for_joint(jnt, wgt, hi)
        wn2 = vertex_weights_for_joint(jnt, wgt, n2i) + vertex_weights_for_joint(jnt, wgt, t3i)
        uwh = np.zeros(len(upos)); uwn2 = np.zeros(len(upos)); uc_w = np.zeros(len(upos))
        np.add.at(uwh, inv, wh); np.add.at(uwn2, inv, wn2); np.add.at(uc_w, inv, 1.0)
        uwh /= np.maximum(uc_w, 1.0); uwn2 /= np.maximum(uc_w, 1.0)
        neck_e = in_cyl_u[ue[:, 0]] & in_cyl_u[ue[:, 1]] & (us[ue[:, 0]] > -0.5 * L) & (us[ue[:, 0]] < frame["s_hd"] + 0.35 * L)
        if np.any(neck_e):
            max_dw_head = float(np.abs(uwh[ue[neck_e, 0]] - uwh[ue[neck_e, 1]]).max())
            e0, e1 = ue[neck_e, 0], ue[neck_e, 1]
            skip_edges = int((((uwh[e0] > 0.35) & (uwn2[e1] > 0.35)) | ((uwh[e1] > 0.35) & (uwn2[e0] > 0.35))).sum())

    # Nape pocket metric: vertices inside band whose normal dot(radial_out) < 0.1
    nape_pocket_verts = 0
    if np.any(in_band_u & (uback > 0.0)):
        rdir = uperp / np.maximum(ur[:, None], 1e-9)
        pm = in_band_u & (uback > 0.0)
        nape_pocket_verts = int(((unor[pm] * rdir[pm]).sum(axis=1) < 0.15).sum())

    return {
        "band_cm": round(band * 100.0, 2),
        "s_seam_cm": round(s_seam * 100.0, 2),
        "open_edges": band_open_edges,
        "max_step_mm": round(max_step_mm, 3),
        "mean_color_diff_pct": round(mean_color_diff_pct, 2),
        "max_normal_jump_deg": round(max_normal_jump_deg, 2),
        "p95_normal_jump_deg": round(p95_normal_jump_deg, 2),
        "max_dw_head": round(max_dw_head, 3),
        "skip_cliff_edges": skip_edges,
        "nape_pocket_verts": nape_pocket_verts,
        "band_edges": len(diheds),
        "tris": int(len(tris)),
    }


def close_nape_holes(
    pos: np.ndarray,
    nor: np.ndarray,
    uv: np.ndarray,
    jnt: np.ndarray | None,
    wgt: np.ndarray | None,
    tris: np.ndarray,
    frame: dict,
    s_seam: float,
    band: float,
):
    """Finds open boundary loops inside the nape/neck band and closes each with a minimal fan."""
    tall = frame["tall"]
    upos, inv, wtris, ue, ucnt, _, comp, main_comp, _ = weld_mesh(pos, tris, tall)
    open_e = ue[ucnt == 1]
    if len(open_e) == 0:
        return pos, nor, uv, jnt, wgt, tris, 0

    n3, ax = frame["n3"], frame["ax"]
    us = (upos - n3) @ ax
    ucenter = frame["spine_center"](us)
    ur = np.linalg.norm(upos - ucenter, axis=1)
    if frame["has_eyes"]:
        not_face_u = (upos[:, 2] < frame["face_z_limit"]) | (upos[:, 1] < frame["eye_y"] - 0.055 * tall)
    else:
        not_face_u = np.ones(len(upos), dtype=bool)
    y_neck_lo = min(frame["n2"][1], frame["n3"][1]) - 0.04 * tall
    y_head_hi = frame["hd"][1] + (0.095 * tall if frame["has_eyes"] else 0.35 * tall)
    in_box_u = (comp == main_comp) & not_face_u & (upos[:, 1] >= y_neck_lo) & (upos[:, 1] <= y_head_hi)
    neck_r_ref = float(np.median(ur[in_box_u & (np.abs(us - s_seam) <= band)])) if np.any(in_box_u & (np.abs(us - s_seam) <= band)) else 0.1 * tall
    in_open_band = in_box_u & (ur <= max(neck_r_ref * 2.1, 0.08 * tall)) & (np.abs(us - s_seam) <= 0.75 * band)

    # Filter open edges strictly in the nape/neck band
    cand = open_e[in_open_band[open_e[:, 0]] & in_open_band[open_e[:, 1]]]
    if len(cand) == 0:
        return pos, nor, uv, jnt, wgt, tris, 0

    # Map welded vertex -> representative original vertex index
    u2o = np.zeros(len(upos), dtype=np.int64)
    u2o[inv] = np.arange(len(pos))

    # Build directed winding of existing triangles on welded vertices to orient cap outward
    dir_edges: set[tuple[int, int]] = set()
    for t in wtris:
        for a, b in ((int(t[0]), int(t[1])), (int(t[1]), int(t[2])), (int(t[2]), int(t[0]))):
            dir_edges.add((a, b))

    # Build adjacency over boundary vertices to extract loops
    b_adj: dict[int, list[int]] = {}
    for a, b in cand:
        a_i, b_i = int(a), int(b)
        b_adj.setdefault(a_i, []).append(b_i)
        b_adj.setdefault(b_i, []).append(a_i)

    visited_edges: set[tuple[int, int]] = set()
    new_pos_list = [pos]
    new_nor_list = [nor]
    new_uv_list = [uv]
    new_jnt_list = [jnt] if jnt is not None else None
    new_wgt_list = [wgt] if wgt is not None else None
    new_tris: list[list[int]] = []
    cur_v = len(pos)

    for a0, b0 in cand:
        a0_i, b0_i = int(a0), int(b0)
        ek = (a0_i, b0_i) if a0_i < b0_i else (b0_i, a0_i)
        if ek in visited_edges:
            continue
        # Walk loop
        loop = [a0_i, b0_i]
        visited_edges.add(ek)
        while True:
            cur = loop[-1]
            prev = loop[-2]
            nxt_cands = [nb for nb in b_adj.get(cur, []) if nb != prev]
            picked = None
            for nb in nxt_cands:
                key = (cur, nb) if cur < nb else (nb, cur)
                if key not in visited_edges:
                    picked = nb
                    visited_edges.add(key)
                    break
            if picked is None:
                break
            if picked == loop[0]:
                break
            loop.append(picked)
        if len(loop) < 3:
            continue
        # Ensure consistent outward winding: opposite of existing adjacent directed edge
        if (loop[0], loop[1]) in dir_edges:
            loop = loop[::-1]

        orig_ids = [int(u2o[u]) for u in loop]
        c_pos = upos[loop].mean(axis=0)
        # Slightly push centroid toward average outward normal to keep manifold rounded
        s_c = float((c_pos - n3) @ ax)
        rad = c_pos - frame["spine_center"](np.array([s_c]))[0]
        rad_n = rad / (np.linalg.norm(rad) + 1e-12)
        c_uv = uv[orig_ids].mean(axis=0)
        c_idx = cur_v
        cur_v += 1
        new_pos_list.append(c_pos[None, :])
        new_nor_list.append(rad_n[None, :])
        new_uv_list.append(c_uv[None, :])
        if jnt is not None and wgt is not None:
            # Copy dominant vertex weights cleanly normalized
            c_jnt = jnt[orig_ids[0]][None, :].copy()
            c_wgt = wgt[orig_ids[0]][None, :].copy()
            c_wgt /= max(float(c_wgt.sum()), 1e-12)
            new_jnt_list.append(c_jnt)
            new_wgt_list.append(c_wgt)
        for i in range(len(orig_ids)):
            o0 = orig_ids[i]
            o1 = orig_ids[(i + 1) % len(orig_ids)]
            # Avoid duplicate-uv edge seams by inserting loop verts if triangle flips? No, reuse orig_ids directly.
            new_tris.append([o0, o1, c_idx])

    if not new_tris:
        return pos, nor, uv, jnt, wgt, tris, 0

    pos_out = np.vstack(new_pos_list)
    nor_out = np.vstack(new_nor_list)
    uv_out = np.vstack(new_uv_list)
    jnt_out = np.vstack(new_jnt_list) if new_jnt_list is not None else None
    wgt_out = np.vstack(new_wgt_list) if new_wgt_list is not None else None
    tris_out = np.vstack([tris, np.array(new_tris, dtype=tris.dtype)])
    return pos_out, nor_out, uv_out, jnt_out, wgt_out, tris_out, len(new_tris)


def smooth_neck_geometry(
    pos: np.ndarray,
    nor: np.ndarray,
    tris: np.ndarray,
    frame: dict,
    s_seam: float,
    band: float,
    extra_skull_top: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Smooths the head-neck band (and any folded nape pocket/back-skull staircase ridges)
    onto one continuous C1 surface using a screened biharmonic/Laplacian membrane on welded
    vertices, keeping eyes, muzzle, ears, antlers, and lower shoulders pinned."""
    tall = frame["tall"]
    n3, ax, back, L = frame["n3"], frame["ax"], frame["back"], frame["L"]
    upos, inv, wtris, ue, ucnt, adj, comp, main_comp, valid_tris = weld_mesh(pos, tris, tall)
    n_u = len(upos)
    us = (upos - n3) @ ax
    ucenter = frame["spine_center"](us)
    uperp = upos - ucenter
    uback = uperp @ back
    ur = np.linalg.norm(uperp, axis=1)
    unor = np.zeros_like(upos)
    np.add.at(unor, inv, nor)
    unor /= np.maximum(np.linalg.norm(unor, axis=1, keepdims=True), 1e-12)

    if frame["has_eyes"]:
        not_face_u = (upos[:, 2] < frame["face_z_limit"]) | (upos[:, 1] < frame["eye_y"] - 0.055 * tall)
    else:
        not_face_u = np.ones(n_u, dtype=bool)
    y_neck_lo = min(frame["n2"][1], frame["n3"][1]) - 0.04 * tall
    y_head_hi = frame["hd"][1] + (0.095 * tall if frame["has_eyes"] else 0.35 * tall)
    in_box_u = (comp == main_comp) & not_face_u & (upos[:, 1] >= y_neck_lo) & (upos[:, 1] <= y_head_hi)
    neck_r_ref = float(np.median(ur[in_box_u & (np.abs(us - s_seam) <= band)])) if np.any(in_box_u & (np.abs(us - s_seam) <= band)) else 0.1 * tall
    in_cyl_u = in_box_u & (ur <= max(neck_r_ref * 2.1, 0.08 * tall))

    # Smooth fairing region mask m_u in [0, 1]
    half_b = 0.65 * band
    feather = 0.45 * band
    dist_band = np.maximum(0.0, np.abs(us - s_seam) - half_b)
    m_band = np.clip(1.0 - dist_band / max(feather, 1e-4), 0.0, 1.0)
    m_band = m_band * m_band * (3.0 - 2.0 * m_band)

    if extra_skull_top > s_seam + half_b:
        in_back = np.clip((uback - 0.02 * neck_r_ref) / max(0.35 * neck_r_ref, 1e-4), 0.0, 1.0)
        in_back = in_back * in_back * (3.0 - 2.0 * in_back)
        lo_sk = s_seam - half_b
        d_lo = np.maximum(0.0, lo_sk - us)
        d_hi = np.maximum(0.0, us - extra_skull_top)
        m_sk = np.clip(1.0 - np.maximum(d_lo, d_hi) / max(feather, 1e-4), 0.0, 1.0)
        m_sk = m_sk * m_sk * (3.0 - 2.0 * m_sk) * in_back
        m_u = np.maximum(m_band, m_sk)
    else:
        m_u = m_band

    if frame["has_eyes"]:
        d_face = np.clip((frame["face_z_limit"] - upos[:, 2]) / max(0.03 * tall, 1e-4), 0.0, 1.0)
        throat_allow = np.clip(((frame["eye_y"] - 0.055 * tall) - upos[:, 1]) / max(0.025 * tall, 1e-4), 0.0, 1.0)
        face_fade = np.maximum(d_face, throat_allow)
        face_fade = face_fade * face_fade * (3.0 - 2.0 * face_fade)
        m_u *= face_fade
    m_u *= in_cyl_u.astype(np.float64)

    active = np.flatnonzero(m_u > 1e-3)
    if len(active) < 8:
        return pos, nor, m_u[inv]

    deg = np.asarray(adj.sum(axis=1)).ravel()
    inv_deg = np.divide(1.0, deg, out=np.zeros_like(deg), where=deg > 0)

    fn, fl = face_normals(pos, tris)
    ef = edge_face_map(wtris, fl, valid_tris)
    sharp_u = np.zeros(n_u, dtype=bool)
    for (a, b), fis in ef.items():
        if len(fis) != 2:
            continue
        if not (m_u[a] > 0.2 and m_u[b] > 0.2):
            continue
        dp = float(np.clip(np.dot(fn[fis[0]], fn[fis[1]]), -1.0, 1.0))
        if dp < np.cos(np.radians(14.0)):
            sharp_u[a] = True
            sharp_u[b] = True
    rdir = uperp / np.maximum(ur[:, None], 1e-9)
    pocket_u = (m_u > 0.2) & (uback > 0.0) & ((unor * rdir).sum(axis=1) < 0.20)
    shelf_u = (m_u > 0.2) & (unor @ ax > 0.45)

    pin = np.where(m_u < 1e-3, 1.0, 0.015 * (1.0 - 0.9 * m_u))
    pin[sharp_u | pocket_u | shelf_u] = 0.0
    sub_mask = m_u > 1e-3
    for _ in range(3):
        nbr = np.asarray(adj @ sub_mask.astype(np.float64)).ravel() > 0
        sub_mask = sub_mask | nbr
    sub_idx = np.flatnonzero(sub_mask)
    sub_adj = adj[sub_idx][:, sub_idx]
    s_deg = np.asarray(sub_adj.sum(axis=1)).ravel()
    boundary = s_deg < deg[sub_idx]
    s_pin = pin[sub_idx].copy()
    s_pin[boundary] = 100.0
    s_inv_deg = np.where(s_deg > 0, 1.0 / s_deg, 0.0)
    Ls = speye(len(sub_idx), format="csr") - diags(s_inv_deg) @ sub_adj

    L2 = Ls @ Ls
    W_pin = diags(s_pin)
    A = (W_pin + 0.18 * (Ls.T @ Ls) + 1.6 * (L2.T @ L2)).tocsc()
    p0_sub = upos[sub_idx]
    p_solved = np.column_stack([spsolve(A, s_pin * p0_sub[:, c]) for c in range(3)])

    new_upos = upos.copy()
    blend = m_u[sub_idx][:, None]
    cand_sub = p0_sub * (1.0 - blend) + p_solved * blend
    disp = cand_sub - p0_sub
    dlen = np.linalg.norm(disp, axis=1)
    max_d = 0.55 * band
    over = dlen > max_d
    if np.any(over):
        disp[over] *= (max_d / dlen[over])[:, None]
        cand_sub = p0_sub + disp
    new_upos[sub_idx] = cand_sub

    # Pass 2: targeted crease fairing on any remaining band edges > 13.5 deg
    in_band_u = in_cyl_u & (np.abs(us - s_seam) <= 0.5 * band)
    for _it in range(28):
        pos_tmp = new_upos[inv]
        fn_t, _ = face_normals(pos_tmp, tris)
        bad_u = np.zeros(n_u, dtype=bool)
        for (a, b), fis in ef.items():
            if len(fis) != 2:
                continue
            if not ((in_band_u[a] and in_band_u[b]) or (m_u[a] > 0.15 and m_u[b] > 0.15)):
                continue
            dp = float(np.clip(np.dot(fn_t[fis[0]], fn_t[fis[1]]), -1.0, 1.0))
            if dp < np.cos(np.radians(13.5)):
                bad_u[a] = True
                bad_u[b] = True
        if not bad_u.any():
            break
        nbr_bad = (np.asarray(adj @ bad_u.astype(np.float64)).ravel() > 0) & ((m_u > 0.05) | in_band_u)
        avg_nbr = (adj @ new_upos) * inv_deg[:, None]
        w_core = np.maximum(m_u, in_band_u.astype(np.float64) * 0.85)
        w_s = np.where(bad_u, 0.55 * w_core, np.where(nbr_bad, 0.25 * w_core, 0.0))
        new_upos = new_upos * (1.0 - w_s[:, None]) + avg_nbr * w_s[:, None]

    # Map welded positions back to all UV copies
    new_pos = pos.copy()
    moved_u = m_u > 1e-3
    new_pos[moved_u[inv]] = new_upos[inv][moved_u[inv]]

    # Sanity guard: keep non-main components (e.g. attached ears) untouched
    new_pos[comp[inv] != main_comp] = pos[comp[inv] != main_comp]

    # Recompute welded smooth normals for moved vertices (and blend smoothly across band edge)
    re_nor = welded_vertex_normals(new_pos, tris, inv, n_u)
    new_nor = nor.copy()
    n_blend = np.clip(m_u[inv] * 1.3, 0.0, 1.0)[:, None]
    n_blend[comp[inv] != main_comp] = 0.0
    blended = new_nor * (1.0 - n_blend) + re_nor * n_blend
    new_nor = blended / np.maximum(np.linalg.norm(blended, axis=1, keepdims=True), 1e-12)
    return new_pos, new_nor, m_u[inv]


def rasterize_uv_surface(pos: np.ndarray, nor: np.ndarray, uv: np.ndarray, tris: np.ndarray,
                         comp_v: np.ndarray, main_comp: int, w: int, h: int):
    """Rasterizes mesh triangles into a (h, w) texture grid storing 3D position and normal."""
    P = np.full((h, w, 3), np.nan, dtype=np.float32)
    N = np.zeros((h, w, 3), dtype=np.float32)
    uv_px = uv * np.array([w, h], dtype=np.float64) - 0.5
    # Restrict to main component triangles
    tri_main = (comp_v[tris[:, 0]] == main_comp) & (comp_v[tris[:, 1]] == main_comp) & (comp_v[tris[:, 2]] == main_comp)
    for t in tris[tri_main]:
        u = uv_px[t]
        x0 = int(max(0, np.floor(u[:, 0].min() - 2)))
        y0 = int(max(0, np.floor(u[:, 1].min() - 2)))
        x1 = int(min(w, np.ceil(u[:, 0].max() + 3)))
        y1 = int(min(h, np.ceil(u[:, 1].max() + 3)))
        if x1 <= x0 or y1 <= y0:
            continue
        d = (u[1, 1] - u[2, 1]) * (u[0, 0] - u[2, 0]) + (u[2, 0] - u[1, 0]) * (u[0, 1] - u[2, 1])
        if abs(d) < 1e-9:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        e = 1.5 * max(float(np.ptp(u[:, 0])), float(np.ptp(u[:, 1]))) / abs(d)
        w0 = ((u[1, 1] - u[2, 1]) * (X - u[2, 0]) + (u[2, 0] - u[1, 0]) * (Y - u[2, 1])) / d
        w1 = ((u[2, 1] - u[0, 1]) * (X - u[2, 0]) + (u[0, 0] - u[2, 0]) * (Y - u[2, 1])) / d
        W = np.stack([w0, w1, 1.0 - w0 - w1], axis=-1)
        low = W.min(axis=-1)
        k = (low >= -1e-4) | ((low >= -e) & np.isnan(P[y0:y1, x0:x1, 0]))
        if not np.any(k):
            continue
        P[y0:y1, x0:x1][k] = W[k] @ pos[t]
        N[y0:y1, x0:x1][k] = W[k] @ nor[t]
    N /= np.linalg.norm(N, axis=-1, keepdims=True) + 1e-9
    return P, N


def dilate_gutters(arr: np.ndarray, valid: np.ndarray, max_dist: float = 8.0) -> np.ndarray:
    """Extends valid texels into adjacent UV gutter pixels (prevents dark seam bleed)."""
    d, idx = distance_transform_edt(~valid, return_indices=True)
    m = (d > 0) & (d <= max_dist)
    out = arr.copy()
    out[m] = arr[idx[0][m], idx[1][m]]
    return out


def blend_neck_textures(
    pos: np.ndarray,
    nor: np.ndarray,
    orig_nor: np.ndarray,
    uv: np.ndarray,
    tris: np.ndarray,
    col: np.ndarray,
    nrm_tex: np.ndarray | None,
    frame: dict,
    s_seam: float,
    band: float,
    extra_skull_top: float,
    has_severe_seam: bool = False,
) -> tuple[np.ndarray, np.ndarray | None]:
    """Blends paint across the neck-head band using match.py-style low-frequency azimuth tint
    matching so clean animals keep 100% crisp fur detail while damaged shelves/streaks get real
    fur high-pass detail transferred from just below the seam. Calms harsh normalTexture bumps."""
    tall = frame["tall"]
    n3, ax, back, side = frame["n3"], frame["ax"], frame["back"], frame["side"]
    _, inv, _, _, _, _, comp, main_comp, _ = weld_mesh(pos, tris, tall)
    comp_v = comp[inv]
    h, w = col.shape[:2]
    P, N_orig = rasterize_uv_surface(pos, orig_nor, uv, tris, comp_v, main_comp, w, h)
    on = ~np.isnan(P[..., 0])
    if not np.any(on):
        return col, nrm_tex

    idx = np.flatnonzero(on.ravel())
    p = P.reshape(-1, 3)[idx].astype(np.float64)
    n_o = N_orig.reshape(-1, 3)[idx].astype(np.float64)
    s = (p - n3) @ ax
    center = frame["spine_center"](s)
    perp = p - center
    b_comp = perp @ back
    s_comp = perp @ side
    r = np.linalg.norm(perp, axis=1)
    theta = np.arctan2(s_comp, b_comp)  # 0 = back, +-pi/2 = sides, +-pi = throat

    near_band = np.abs(s - s_seam) <= band
    if frame["has_eyes"]:
        not_face = (p[:, 2] < frame["face_z_limit"]) | (p[:, 1] < frame["eye_y"] - 0.055 * tall)
    else:
        not_face = np.ones(len(p), dtype=bool)
    y_neck_lo = min(frame["n2"][1], frame["n3"][1]) - 0.04 * tall
    y_head_hi = frame["hd"][1] + (0.095 * tall if frame["has_eyes"] else 0.35 * tall)
    in_box = not_face & (p[:, 1] >= y_neck_lo) & (p[:, 1] <= y_head_hi)
    neck_r_ref = float(np.median(r[in_box & near_band])) if np.any(in_box & near_band) else 0.1 * tall
    in_cyl = in_box & (r <= max(neck_r_ref * 2.1, 0.08 * tall))

    # Band limits strictly centered on the seam ring
    half_b = 0.60 * band
    ring_w = max(0.40 * band, 0.012)
    s_lo = s_seam - half_b
    s_hi = s_seam + half_b
    hi_limit = np.full(len(p), s_hi, dtype=np.float64)
    if has_severe_seam and extra_skull_top > s_hi:
        in_back_w = np.clip((b_comp - 0.02 * neck_r_ref) / max(0.35 * neck_r_ref, 1e-4), 0.0, 1.0)
        in_back_w = in_back_w * in_back_w * (3.0 - 2.0 * in_back_w)
        hi_limit = s_hi + in_back_w * (extra_skull_top - s_hi)

    in_zone = in_cyl & (s >= s_lo - 0.45 * band) & (s <= hi_limit + 0.45 * band)
    if not np.any(in_zone):
        return col, nrm_tex

    col_clean = dilate_gutters(col.astype(np.float32), minimum_filter(on, 3), max_dist=10.0)
    sigma_low = max(4.0, w / 160.0)
    col_low_img = np.stack([gaussian_filter(col_clean[..., c_i], sigma_low) for c_i in range(3)], axis=-1)
    old_c = col_clean.reshape(-1, 3)[idx].astype(np.float64)
    old_low = col_low_img.reshape(-1, 3)[idx].astype(np.float64)
    old_high = old_c - old_low

    # Sample clean anchor rings IMMEDIATELY below s_lo and immediately above s_hi
    # (never far up behind ears/crown shadows!)
    n_bins = 36

    def sample_ring_profile(s_a: float, s_b: float):
        rm = in_cyl & (s >= s_a) & (s <= s_b)
        if rm.sum() < 40:
            rm = in_cyl & (np.abs(s - 0.5 * (s_a + s_b)) <= ring_w * 1.6)
        if rm.sum() == 0:
            return None
        th_r = theta[rm]
        cc_r = old_low[rm]
        good = cc_r.mean(axis=1) > 4.0
        if good.sum() < 10:
            good = np.ones(len(cc_r), dtype=bool)
        th_r, cc_r = th_r[good], cc_r[good]
        bins = np.clip(((th_r + np.pi) / (2.0 * np.pi) * n_bins).astype(int), 0, n_bins - 1)
        g_med = np.median(cc_r, axis=0)
        prof = np.zeros((n_bins, 3), dtype=np.float64)
        valid_b = np.zeros(n_bins, dtype=bool)
        for bi in range(n_bins):
            bm = bins == bi
            if bm.sum() >= 6:
                prof[bi] = np.median(cc_r[bm], axis=0)
                valid_b[bi] = True
        if not valid_b.any():
            prof[:] = g_med
        elif not valid_b.all():
            xs = np.arange(n_bins)
            vx = xs[valid_b]
            for c_i in range(3):
                prof[:, c_i] = np.interp(xs, vx, prof[valid_b, c_i], period=n_bins)
        return np.stack([gaussian_filter1d(prof[:, c_i], 2.2, mode="wrap") for c_i in range(3)], axis=-1)

    prof_lo = sample_ring_profile(s_lo - ring_w, s_lo)
    prof_hi = sample_ring_profile(s_hi, s_hi + ring_w)
    if prof_lo is None or prof_hi is None:
        return col, nrm_tex

    # Smoothly bring the lower and upper band edges to their midpoint tint per azimuth sector
    # (match.py multiplicative ratio gain, clipped gently to preserve natural coat & white throat)
    mid_prof = 0.5 * (prof_lo + prof_hi)

    fbin = ((theta + np.pi) / (2.0 * np.pi) * n_bins) % n_bins
    b0 = np.floor(fbin).astype(int) % n_bins
    b1 = (b0 + 1) % n_bins
    fb = (fbin - np.floor(fbin))[:, None]
    mid_px = mid_prof[b0] * (1.0 - fb) + mid_prof[b1] * fb
    lo_px = prof_lo[b0] * (1.0 - fb) + prof_lo[b1] * fb
    hi_px = prof_hi[b0] * (1.0 - fb) + prof_hi[b1] * fb

    # Axial mask: 1.0 across core join band [s_lo, hi_limit], tapering smoothly over feather
    d_in = np.maximum(s_lo - s, s - hi_limit)
    d_in = np.maximum(d_in, 0.0)
    edge_w = max(0.45 * band, 0.012)
    mask = np.clip(1.0 - d_in / edge_w, 0.0, 1.0)
    mask = mask * mask * (3.0 - 2.0 * mask)
    mask *= in_cyl.astype(np.float64)
    if frame["has_eyes"]:
        d_face = np.clip((frame["face_z_limit"] - p[:, 2]) / max(0.03 * tall, 1e-4), 0.0, 1.0)
        throat_allow = np.clip(((frame["eye_y"] - 0.055 * tall) - p[:, 1]) / max(0.025 * tall, 1e-4), 0.0, 1.0)
        face_fade = np.maximum(d_face, throat_allow)
        face_fade = face_fade * face_fade * (3.0 - 2.0 * face_fade)
        mask *= face_fade

    # Compute clean multiplicative gain smoothly across s_seam (no hard switch at s_seam!)
    gain_lo_px = np.clip(mid_px / np.maximum(lo_px, 8.0), 0.72, 1.38)
    gain_hi_px = np.clip(mid_px / np.maximum(hi_px, 8.0), 0.72, 1.38)
    t_side = np.clip((s - s_lo) / max(s_hi - s_lo, 1e-4), 0.0, 1.0)
    t_side = t_side * t_side * (3.0 - 2.0 * t_side)
    gain_px = gain_lo_px * (1.0 - t_side[:, None]) + gain_hi_px * t_side[:, None]
    low_target = old_low * gain_px
    band_step_rgb = float(np.linalg.norm(prof_hi.mean(axis=0) - prof_lo.mean(axis=0)))
    is_hard_step = has_severe_seam or band_step_rgb > 55.0
    pull = 0.98 if is_hard_step else 0.80
    low_out = old_low * (1.0 - mask[:, None]) + (low_target * (1.0 - pull) + mid_px * pull) * mask[:, None]

    # High-frequency fur grain:
    # Preserve 100% real fur grain on natural coats (buck, rabbit, black-bear, doe edges).
    # Suppress step-ringing halos ONLY on stark flat color jumps (>55 RGB across the ring).
    if band_step_rgb > 55.0:
        h_norm = np.linalg.norm(old_high, axis=1, keepdims=True)
        halo_fade = 1.0 - np.clip((h_norm - 3.5) / 6.5, 0.0, 1.0)
        high_out = old_high * (1.0 - mask[:, None]) + (old_high * halo_fade) * mask[:, None]
    else:
        high_out = old_high
    dmg = np.zeros(len(p), dtype=np.float64)
    if has_severe_seam:
        shelf_d = np.clip(((n_o @ ax) - 0.32) / 0.25, 0.0, 1.0)
        back_streak = np.clip((b_comp - 0.05 * neck_r_ref) / max(0.30 * neck_r_ref, 1e-4), 0.0, 1.0)
        halo_d = np.clip((np.linalg.norm(old_high, axis=1) - 18.0) / 18.0, 0.0, 1.0)
        in_core_sk = (s >= s_lo) & (s <= hi_limit)
        dmg = np.maximum(np.maximum(shelf_d, halo_d * in_core_sk.astype(np.float64)), back_streak * in_core_sk.astype(np.float64) * 0.92) * mask
        # Harvest real fur high-pass strip from the clean lower neck ring [s_lo - 1.2*ring_w, s_lo]
        src_rm = in_cyl & (s >= s_lo - 1.3 * ring_w) & (s <= s_lo) & (b_comp > -0.1 * neck_r_ref)
        if src_rm.sum() >= 200:
            # Build a periodic (ny_f x nx_f) real fur-grain tile by binning clean ring high-pass samples
            ny_f, nx_f = 64, 192
            tile_sum = np.zeros((ny_f, nx_f, 3), dtype=np.float64)
            tile_cnt = np.zeros((ny_f, nx_f), dtype=np.float64)
            s_rel = (s[src_rm] - (s_lo - 1.3 * ring_w)) / max(1.3 * ring_w, 1e-4)
            ty_s = np.clip((s_rel * (ny_f - 1)).astype(int), 0, ny_f - 1)
            tx_s = (((theta[src_rm] + np.pi) / (2.0 * np.pi)) * nx_f).astype(int) % nx_f
            np.add.at(tile_sum, (ty_s, tx_s), np.clip(old_high[src_rm], -28.0, 28.0))
            np.add.at(tile_cnt, (ty_s, tx_s), 1.0)
            tile_ok = tile_cnt > 0
            tile = np.where(tile_ok[..., None], tile_sum / np.maximum(tile_cnt[..., None], 1.0), 0.0)
            if not tile_ok.all() and tile_ok.any():
                _, near_i = distance_transform_edt(~tile_ok, return_indices=True)
                tile = tile[near_i[0], near_i[1]]
            # Mild seam wrap smoothing & gentle taper toward top of skull (smooth head coat!)
            tile = np.stack([gaussian_filter(tile[..., c_i], 0.6, mode="wrap") for c_i in range(3)], axis=-1)
            # Sample real fur tile mirrored vertically across band for zero tile edge
            gx = (((theta + np.pi) / (2.0 * np.pi)) * nx_f).astype(int) % nx_f
            gy_raw = np.abs(((s - s_lo) / max(band, 1e-4)) * (ny_f - 1)) % (2 * (ny_f - 1))
            gy = np.where(gy_raw >= ny_f, 2 * (ny_f - 1) - gy_raw, gy_raw).astype(int)
            fur_real = tile[gy, gx]
            # Taper grain amplitude gently from neck (1.0x) toward smooth upper head (0.45x)
            grain_fade = (1.0 - 0.55 * t_side)[:, None]
            high_out = high_out * (1.0 - dmg[:, None]) + (fur_real * grain_fade) * dmg[:, None]
        else:
            high_out = high_out * (1.0 - 0.75 * dmg[:, None])

    col_new_flat = col_clean.reshape(-1, 3).astype(np.float64)
    col_new_flat[idx] = np.clip(low_out + high_out, 0.0, 255.0)
    col_out = col_new_flat.reshape(col.shape)
    col_out = dilate_gutters(col_out.astype(np.float32), minimum_filter(on, 3), max_dist=10.0)

    # Normal map calming: strong only on damaged shelf/pocket/streak pixels, gentle elsewhere
    m_img = np.zeros(on.size, dtype=np.float32)
    m_img[idx] = (np.maximum(dmg, 0.35 * mask) if has_severe_seam else (0.35 * mask)).astype(np.float32)
    m_img = m_img.reshape(on.shape)
    m_img = gaussian_filter(m_img, sigma=1.5)

    nrm_out = None
    if nrm_tex is not None:
        rh, rw = nrm_tex.shape[:2]
        ys = np.clip(((np.arange(rh) + 0.5) * h / rh).astype(int), 0, h - 1)
        xs = np.clip(((np.arange(rw) + 0.5) * w / rw).astype(int), 0, w - 1)
        m_n = m_img[np.ix_(ys, xs)][..., None]
        on_n = on[np.ix_(ys, xs)]
        flat = np.array([127.5, 127.5, 255.0], dtype=np.float32)
        broad = np.stack([gaussian_filter(nrm_tex[..., c_i], 2.5 * rw / 1024.0) for c_i in range(3)], axis=-1)
        calm = flat + (broad - flat) * (0.35 if has_severe_seam else 0.72)
        nrm_out = nrm_tex * (1.0 - m_n) + calm * m_n
        nrm_out = dilate_gutters(nrm_out.astype(np.float32), minimum_filter(on_n, 3), max_dist=8.0)

    return col_out, nrm_out


def ease_neck_skin_weights(
    pos: np.ndarray,
    tris: np.ndarray,
    jnt: np.ndarray,
    wgt: np.ndarray,
    rig: dict,
    frame: dict,
    s_seam: float,
    band: float,
) -> tuple[np.ndarray, np.ndarray]:
    """Smoothly eases Neck2/Neck3/Head weights across the neck-head band so rotating Head
    40 deg left, right, up, and down avoids creases, holes, or extreme stretching.
    Leaves legs, torso, tail, and facial/ear sub-rig weights untouched."""
    tall = frame["tall"]
    n3, ax, L, s_n2, s_hd = frame["n3"], frame["ax"], frame["L"], frame["s_n2"], frame["s_hd"]
    jidx = rig["jidx"]
    jnames = rig["jnames"]
    chain_names = [nm for nm in ("Neck2", "Neck3", "Head") if nm in jidx]
    if "Head" not in chain_names or len(chain_names) < 2:
        return jnt, wgt

    chain_ids = [jidx[nm] for nm in chain_names]
    upos, inv, _, _, _, adj, comp, main_comp, _ = weld_mesh(pos, tris, tall)
    n_u = len(upos)
    n_j = len(jnames)
    us = (upos - n3) @ ax
    ucenter = frame["spine_center"](us)
    ur = np.linalg.norm(upos - ucenter, axis=1)

    if frame["has_eyes"]:
        not_face_u = (upos[:, 2] < frame["face_z_limit"]) | (upos[:, 1] < frame["eye_y"] - 0.055 * tall)
    else:
        not_face_u = np.ones(n_u, dtype=bool)
    y_neck_lo = min(frame["n2"][1], frame["n3"][1]) - 0.04 * tall
    y_head_hi = frame["hd"][1] + (0.28 * tall if frame["has_eyes"] else 0.35 * tall)
    in_box_u = (comp == main_comp) & (upos[:, 1] >= y_neck_lo) & (upos[:, 1] <= y_head_hi)
    neck_r_ref = float(np.median(ur[in_box_u & (np.abs(us - s_seam) <= band)])) if np.any(in_box_u & (np.abs(us - s_seam) <= band)) else 0.1 * tall
    in_neck_u = in_box_u & (ur <= max(neck_r_ref * 2.6, 0.14 * tall))

    # Build full dense weight matrix only for original vertices (or chain joints)
    W_full = np.zeros((len(pos), n_j), dtype=np.float64)
    for k in range(wgt.shape[1]):
        np.add.at(W_full, (np.arange(len(pos)), jnt[:, k]), wgt[:, k])

    # Identify non-chain joints to preserve (legs, torso, tail, face_*, Ear*)
    chain_set = set(chain_ids)
    # Wait: include Neck1 if vertex is in the neck-head transition and Neck1 dominates zero? Keep Neck1/Torso3 untouched.
    other_cols = [ji for ji in range(n_j) if ji not in chain_set]
    W_other = W_full[:, other_cols].sum(axis=1)
    B_chain = np.clip(1.0 - W_other, 0.0, 1.0)

    # Target smooth progression along s spanning [s_n2, s_hd + 0.15*L] for Neck2 -> Neck3 -> Head
    # Restrict edits strictly to vertices where B_chain > 0.05 and inside the neck/head region
    # (never alter legs, torso, shoulders, or vertices weighted strictly to face_* / Ear*!)
    def smoothstep(x):
        xc = np.clip(x, 0.0, 1.0)
        return xc * xc * (3.0 - 2.0 * xc)

    # Compute smooth arc-based target weights for (Neck2, Neck3, Head) on main body vertices
    # Keep Neck2 anchored below s_n2 and ensure a generous Neck3 transition so Head never touches Neck2!
    s_v = (pos - n3) @ ax
    span_n = max(s_hd - s_n2, 1e-4)
    t_lo = s_n2 + 0.08 * span_n
    t_hi = max(s_hd + 0.04 * L, s_seam + 0.55 * band)
    if len(chain_names) == 3:
        # Smooth overlapping 3-way partition: Neck2 -> Neck3 -> Head
        # Neck2 fades out across [t_lo, s_n2 + 0.52*span_n]
        # Head fades in across [s_n2 + 0.58*span_n, t_hi]
        # Neck3 holds the smooth middle ridge so Neck2 and Head never meet directly!
        w_n2_keep = 1.0 - smoothstep((s_v - t_lo) / max(0.44 * span_n, 1e-4))
        w_hd_in = smoothstep((s_v - (s_n2 + 0.56 * span_n)) / max(t_hi - (s_n2 + 0.56 * span_n), 1e-4))
        w_n3 = np.clip(1.0 - w_n2_keep - w_hd_in, 0.0, 1.0)
        T_chain = np.stack([w_n2_keep, w_n3, w_hd_in], axis=1)
        T_chain /= np.maximum(T_chain.sum(axis=1, keepdims=True), 1e-9)
    else:
        w_to_hd = smoothstep((s_v - t_lo) / max(t_hi - t_lo, 1e-4))
        T_chain = np.stack([1.0 - w_to_hd, w_to_hd], axis=1)

    # Smoothly fade chain replacement by B_chain so Torso/Back shoulders never get a hard boundary cliff!
    b_fade = smoothstep((B_chain - 0.50) / 0.35)
    in_v = in_neck_u[inv] & (b_fade > 1e-3) & (s_v >= s_n2)
    bot_fade = smoothstep((s_v - s_n2) / max(0.30 * span_n, 1e-4))
    blend = in_v.astype(np.float64) * bot_fade * b_fade
    cur_chain = W_full[:, chain_ids]
    new_chain = cur_chain * (1.0 - 0.94 * blend[:, None]) + (T_chain * B_chain[:, None]) * (0.94 * blend[:, None])

    deg = np.asarray(adj.sum(axis=1)).ravel()
    inv_deg = np.divide(1.0, deg, out=np.zeros_like(deg), where=deg > 0)

    def _pack_weights(W_mat: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        top_idx = np.argsort(-W_mat, axis=1, kind="stable")[:, :4]
        top_w = np.maximum(np.take_along_axis(W_mat, top_idx, axis=1), 0.0)
        sums = top_w.sum(axis=1, keepdims=True)
        zero = sums[:, 0] <= 1e-9
        if np.any(zero):
            top_idx[zero] = jnt[zero]
            top_w[zero] = wgt[zero]
            sums = top_w.sum(axis=1, keepdims=True)
        return top_idx.astype(jnt.dtype), top_w / sums

    def _laplacian_smooth(W_start: np.ndarray, iters: int, allow_mask_u: np.ndarray) -> np.ndarray:
        u_sum = np.zeros((n_u, len(chain_ids)), dtype=np.float64)
        u_b = np.zeros(n_u, dtype=np.float64)
        u_cnt = np.zeros(n_u, dtype=np.float64)
        np.add.at(u_sum, inv, W_start[:, chain_ids])
        np.add.at(u_b, inv, B_chain)
        np.add.at(u_cnt, inv, 1.0)
        u_share = np.divide(u_sum, u_b[:, None], out=np.zeros_like(u_sum), where=u_b[:, None] > 1e-9)
        sm_w = (allow_mask_u.astype(np.float64) * 0.45)[:, None]
        for _ in range(iters):
            nbr = (adj @ u_share) * inv_deg[:, None]
            u_share = u_share * (1.0 - sm_w) + nbr * sm_w
            rs = u_share.sum(axis=1, keepdims=True)
            np.divide(u_share, rs, out=u_share, where=rs > 1e-9)
        W_out = W_start.copy()
        v_upd = allow_mask_u[inv] & (B_chain > 0.05)
        for ci, ji in enumerate(chain_ids):
            W_out[v_upd, ji] = u_share[inv[v_upd], ci] * B_chain[v_upd]
        return W_out

    def _keep_ears_head(W_mat: np.ndarray) -> np.ndarray:
        for c_id in range(int(comp.max()) + 1):
            if c_id == main_comp:
                continue
            cm = comp[inv] == c_id
            if cm.sum() < 10:
                continue
            if pos[cm, 1].mean() > frame["hd"][1] - 0.05 * tall and W_mat[cm, jidx["Head"]].mean() > 0.5:
                for ji in chain_ids:
                    W_mat[cm, ji] = B_chain[cm] if ji == jidx["Head"] else 0.0
        return W_mat

    # Candidate A: arc-based smooth progression (fixes Head<->Neck2 cliffs & skull crown on long necks)
    W_arc = W_full.copy()
    W_arc[:, chain_ids] = new_chain
    u_b_mean = np.bincount(inv, weights=B_chain, minlength=n_u) / np.maximum(np.bincount(inv, minlength=n_u), 1)
    sm_arc = in_neck_u & (u_b_mean > 0.50) & (us >= s_n2 + 0.05 * span_n)
    W_arc = _keep_ears_head(_laplacian_smooth(W_arc, 6, sm_arc))
    j_arc, w_arc = _pack_weights(W_arc)

    # Candidate B: gentle welded-graph Laplacian smoothing only (never introduces boundary cliffs on squat necks)
    sm_lap = in_neck_u & (u_b_mean > 0.15) & (us >= s_n2)
    W_lap = _keep_ears_head(_laplacian_smooth(W_full, 12, sm_lap))
    j_lap, w_lap = _pack_weights(W_lap)

    hi = jidx["Head"]
    n2i = jidx.get("Neck2")
    t3i = jidx.get("Torso3")

    def _skip_count(jj, ww):
        wh = vertex_weights_for_joint(jj, ww, hi)
        wn2 = vertex_weights_for_joint(jj, ww, n2i) + vertex_weights_for_joint(jj, ww, t3i)
        u_cnt_w = np.maximum(np.bincount(inv, minlength=n_u), 1)
        uwh = np.bincount(inv, weights=wh, minlength=n_u) / u_cnt_w
        uwn2 = np.bincount(inv, weights=wn2, minlength=n_u) / u_cnt_w
        ne = in_neck_u[inv[tris[:, 0]]]
        e0 = inv[tris[ne, 0]]
        e1 = inv[tris[ne, 1]]
        return int((((uwh[e0] > 0.35) & (uwn2[e1] > 0.35)) | ((uwh[e1] > 0.35) & (uwn2[e0] > 0.35))).sum())

    if _skip_count(j_arc, w_arc) <= _skip_count(j_lap, w_lap):
        return j_arc, w_arc
    return j_lap, w_lap


def test_head_turns(g: Glb, pos: np.ndarray, nor: np.ndarray, jnt: np.ndarray, wgt: np.ndarray, tris: np.ndarray, frame: dict, s_seam: float, band: float) -> dict:
    """Tests LBS rotating Head (and its descendants) by 40 deg left, right, up, and down."""
    doc = g.g
    rig = build_rig_info(g)
    if not rig or "Head" not in rig["jidx"]:
        return {}
    wm = rig["wm"]
    nodes = rig["nodes"]
    jnodes = rig["jnodes"]
    hi = rig["jidx"]["Head"]
    hnode = jnodes[hi]
    pivot = wm[hnode][:3, 3]
    head_desc = descendants(nodes, hnode)

    tall = frame["tall"]
    upos, inv, wtris, _, _, _, comp, main_comp, valid_tris = weld_mesh(pos, tris, tall)
    n3, ax = frame["n3"], frame["ax"]
    us = (upos - n3) @ ax
    ucenter = frame["spine_center"](us)
    ur = np.linalg.norm(upos - ucenter, axis=1)
    if frame["has_eyes"]:
        not_face_u = (upos[:, 2] < frame["face_z_limit"]) | (upos[:, 1] < frame["eye_y"] - 0.055 * tall)
    else:
        not_face_u = np.ones(len(upos), dtype=bool)
    y_neck_lo = min(frame["n2"][1], frame["n3"][1]) - 0.04 * tall
    y_head_hi = frame["hd"][1] + (0.095 * tall if frame["has_eyes"] else 0.35 * tall)
    in_box_u = (comp == main_comp) & not_face_u & (upos[:, 1] >= y_neck_lo) & (upos[:, 1] <= y_head_hi)
    neck_r_ref = float(np.median(ur[in_box_u & (np.abs(us - s_seam) <= band)])) if np.any(in_box_u & (np.abs(us - s_seam) <= band)) else 0.1 * tall
    in_band_v = (in_box_u & (ur <= max(neck_r_ref * 2.1, 0.08 * tall)) & (np.abs(us - s_seam) <= 0.75 * band))[inv]

    band_tris = in_band_v[tris[:, 0]] & in_band_v[tris[:, 1]] & in_band_v[tris[:, 2]]
    fn0, fl0 = face_normals(pos, tris)
    e0 = np.vstack([tris[band_tris][:, [0, 1]], tris[band_tris][:, [1, 2]], tris[band_tris][:, [2, 0]]]) if np.any(band_tris) else np.zeros((0, 2), dtype=int)
    l0 = np.linalg.norm(pos[e0[:, 0]] - pos[e0[:, 1]], axis=1) if len(e0) else np.zeros(0)

    # Interior band face pairs for dihedral increase
    ef = edge_face_map(wtris, fl0, valid_tris)
    pairs = []
    for fis in ef.values():
        if len(fis) == 2 and band_tris[fis[0]] and band_tris[fis[1]]:
            pairs.append((fis[0], fis[1]))
    pairs_arr = np.array(pairs, dtype=int) if pairs else np.zeros((0, 2), dtype=int)
    ang0 = np.degrees(np.arccos(np.clip((fn0[pairs_arr[:, 0]] * fn0[pairs_arr[:, 1]]).sum(1), -1, 1))) if len(pairs_arr) else np.zeros(0)

    results = {}
    for label, yaw, pitch in (("left40", 40.0, 0.0), ("right40", -40.0, 0.0), ("up40", 0.0, -40.0), ("down40", 0.0, 40.0)):
        R = rot_axis([0.0, 1.0, 0.0], yaw) @ rot_axis([1.0, 0.0, 0.0], pitch)
        T = np.eye(4, dtype=np.float64)
        T[:3, :3] = R
        T[:3, 3] = pivot - R @ pivot
        JM = np.tile(np.eye(4, dtype=np.float64), (len(jnodes), 1, 1))
        for ji, ni in enumerate(jnodes):
            if ni in head_desc:
                JM[ji] = T
        M = (JM[jnt] * wgt[..., None, None]).sum(axis=1)
        p1 = (M[:, :3, :3] @ pos[..., None])[..., 0] + M[:, :3, 3]
        fn1, _ = face_normals(p1, tris)
        flips = int(((fn0[band_tris] * fn1[band_tris]).sum(1) < 0.0).sum()) if np.any(band_tris) else 0
        if len(e0):
            l1 = np.linalg.norm(p1[e0[:, 0]] - p1[e0[:, 1]], axis=1)
            ok = l0 > 1e-4
            ratio = np.where(ok, l1 / np.maximum(l0, 1e-9), 1.0)
            max_st, min_c = float(ratio.max()), float(ratio.min())
        else:
            max_st, min_c = 1.0, 1.0
        if len(pairs_arr):
            ang1 = np.degrees(np.arccos(np.clip((fn1[pairs_arr[:, 0]] * fn1[pairs_arr[:, 1]]).sum(1), -1, 1)))
            max_di = float((ang1 - ang0).max())
        else:
            max_di = 0.0
        results[label] = {
            "max_stretch": round(max_st, 2),
            "min_comp": round(min_c, 2),
            "max_dihed_inc_deg": round(max_di, 1),
            "flipped_faces": flips,
        }
    return results


def process_glb(in_path: str, out_path: str, band_m: float = 0.08, force: bool = False) -> dict:
    """Processes one GLB file and returns a structured before/after report."""
    g = Glb(in_path)
    doc = g.g
    body_mesh = next((m for m in doc.get("meshes", []) if m.get("name") == "body"), None)
    if body_mesh is None:
        raise ValueError(f"No 'body' mesh found in {in_path}")
    prim = body_mesh["primitives"][0]
    attr = prim["attributes"]
    pos = g.acc(attr["POSITION"]).astype(np.float64)
    nor = g.acc(attr["NORMAL"]).astype(np.float64)
    uv = g.acc(attr["TEXCOORD_0"]).astype(np.float64)
    tris = g.acc(prim["indices"]).astype(np.int64).reshape(-1, 3)
    jnt = g.acc(attr["JOINTS_0"]).astype(np.int64) if "JOINTS_0" in attr else None
    wgt = g.acc(attr["WEIGHTS_0"]).astype(np.float64) if "WEIGHTS_0" in attr else None

    mat = doc["materials"][prim["material"]]
    col_src = tex_source(doc, mat.get("pbrMetallicRoughness", {}).get("baseColorTexture"))
    nrm_src = tex_source(doc, mat.get("normalTexture"))
    col = decode_image(g, col_src) if col_src is not None else None
    nrm_tex = decode_image(g, nrm_src) if nrm_src is not None else None

    # Locate eye centers so face/eyes/muzzle are never altered
    eye_centers = []
    for m in doc.get("meshes", []):
        if m.get("name", "").startswith("eye") and not m.get("name", "").endswith("-phone"):
            ep = g.acc(m["primitives"][0]["attributes"]["POSITION"])
            eye_centers.append(ep.mean(axis=0))

    rig = build_rig_info(g)
    frame = compute_neck_frame(pos, rig, eye_centers, band_m)
    tall = frame["tall"]
    upos, inv, wtris, ue, ucnt, _, comp, main_comp, valid_tris = weld_mesh(pos, tris, tall)

    det = detect_seam(pos, nor, uv, tris, col, jnt, wgt, rig, frame, upos, inv, wtris, ue, ucnt, comp, main_comp, valid_tris)
    s_seam = det["s_seam"]
    band = det["band"]

    before = measure_band(pos, nor, uv, tris, col, jnt, wgt, rig, frame, s_seam, band, tall)
    turn_before = test_head_turns(g, pos, nor, jnt, wgt, tris, frame, s_seam, band) if (rig and jnt is not None and wgt is not None) else {}

    # Pass-through gate: trigger only on genuine geometric, topological, or rig neck faults
    # (never trigger on natural coat markings like a raccoon's black mask on smooth geometry).
    has_fault = (
        before["open_edges"] > 0
        or before["max_step_mm"] > 2.0
        or before["p95_normal_jump_deg"] > 15.0
        or before["max_normal_jump_deg"] > 25.0
        or before["skip_cliff_edges"] > 0
        or before["nape_pocket_verts"] > 0
    )
    has_severe_seam = (
        before["max_step_mm"] > 8.0
        or before["nape_pocket_verts"] > 0
        or before["p95_normal_jump_deg"] > 35.0
    )
    if not has_fault and not force:
        if os.path.abspath(in_path) != os.path.abspath(out_path):
            os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
            shutil.copyfile(in_path, out_path)
        return {
            "input": os.path.basename(in_path),
            "output": os.path.basename(out_path),
            "passed_through": True,
            "before": before,
            "after": before,
            "turn40_before": turn_before,
            "turn40_after": turn_before,
            "tri_delta_pct": 0.0,
            "materials": len(doc.get("materials", [])),
        }

    # Stage 3: Close any open hole in the nape
    pos_h, nor_h, uv_h, jnt_h, wgt_h, tris_h, added_tris = close_nape_holes(pos, nor, uv, jnt, wgt, tris, frame, s_seam, band)
    tri_delta_pct = (len(tris_h) - len(tris)) / max(len(tris), 1) * 100.0
    if tri_delta_pct > 5.0:
        raise RuntimeError(f"Hole cap exceeded +5% triangle budget ({tri_delta_pct:.2f}%)")

    # Decide if back-of-skull staircase/streaks exist above the band
    extra_skull_top = s_seam + 0.65 * band
    us_u = (upos - frame["n3"]) @ frame["ax"]
    back_u = (upos - frame["spine_center"](us_u)) @ frame["back"]
    if frame["has_eyes"]:
        skull_cands = (
            det["in_cyl_u"]
            & (back_u > 0.15 * det["neck_r_ref"])
            & (us_u > s_seam + 0.45 * band)
            & (us_u <= frame["s_hd"] + 0.45 * band)
            & (upos[:, 1] <= frame["hd"][1] + 0.08 * tall)
        )
        if np.any(skull_cands):
            unor_u = np.zeros_like(upos)
            np.add.at(unor_u, inv, nor)
            unor_u /= np.maximum(np.linalg.norm(unor_u, axis=1, keepdims=True), 1e-12)
            # Only extend up the back of the skull if sharp horizontal shelf/ridge steps exist there!
            ridge_hits = skull_cands & ((unor_u @ frame["ax"]) > 0.55)
            if int(ridge_hits.sum()) >= 12:
                extra_skull_top = float(min(np.percentile(us_u[ridge_hits], 95) + 0.25 * band, frame["s_hd"] + 0.45 * band))

    # Stage 4: Smooth geometry onto one continuous surface
    pos_s, nor_s, _ = smooth_neck_geometry(pos_h, nor_h, tris_h, frame, s_seam, band, extra_skull_top)

    # Stage 5: Blend paint and calm normal map across the same band
    col_s, nrm_s = (col, nrm_tex)
    if col is not None:
        col_s, nrm_s = blend_neck_textures(
            pos_s, nor_s, nor_h, uv_h, tris_h, col, nrm_tex, frame, s_seam, band, extra_skull_top,
            has_severe_seam=has_severe_seam,
        )

    # Stage 6: Ease skin weights across the band
    jnt_s, wgt_s = jnt_h, wgt_h
    if rig and jnt_h is not None and wgt_h is not None:
        jnt_s, wgt_s = ease_neck_skin_weights(pos_s, tris_h, jnt_h, wgt_h, rig, frame, s_seam, band)

    # Verify NaN safety and weight normalization
    if not (np.isfinite(pos_s).all() and np.isfinite(nor_s).all() and np.isfinite(uv_h).all()):
        raise RuntimeError("NaN/Inf detected in output geometry")
    if wgt_s is not None and not np.isfinite(wgt_s).all():
        raise RuntimeError("NaN/Inf detected in output weights")

    after = measure_band(pos_s, nor_s, uv_h, tris_h, col_s, jnt_s, wgt_s, rig, frame, s_seam, band, tall)
    turn_after = test_head_turns(g, pos_s, nor_s, jnt_s, wgt_s, tris_h, frame, s_seam, band) if (rig and jnt_s is not None and wgt_s is not None) else {}

    # Write modified streams back into GLB (keeping exact material/texture count and LOD sharing)
    attr["POSITION"] = write_accessor_data(g, attr["POSITION"], pos_s.astype(np.float32), update_minmax=True)
    attr["NORMAL"] = write_accessor_data(g, attr["NORMAL"], nor_s.astype(np.float32))
    if added_tris > 0:
        attr["TEXCOORD_0"] = write_accessor_data(g, attr["TEXCOORD_0"], uv_h.astype(np.float32))
        write_new_indices(g, prim, tris_h)
    if jnt_s is not None and wgt_s is not None:
        attr["JOINTS_0"] = write_accessor_data(g, attr["JOINTS_0"], jnt_s)
        # Keep exact sum=255 for uint8 normalized weights
        if doc["accessors"][attr["WEIGHTS_0"]]["componentType"] == 5121:
            q = np.floor(wgt_s * 255.0).astype(np.int32)
            diff = 255 - q.sum(axis=1)
            q[:, 0] += diff
            q = np.clip(q, 0, 255)
            # Re-check exact sum after clipping
            diff2 = 255 - q.sum(axis=1)
            for ri in np.flatnonzero(diff2 != 0):
                q[ri, int(np.argmax(q[ri]))] += int(diff2[ri])
            w_write = q.astype(np.float64) / 255.0
        else:
            w_write = wgt_s
        attr["WEIGHTS_0"] = write_accessor_data(g, attr["WEIGHTS_0"], w_write, normalized=doc["accessors"][attr["WEIGHTS_0"]].get("normalized", False))

    if col_src is not None and col_s is not None:
        encode_image_into_glb(g, col_src, col_s, quality=92)
    if nrm_src is not None and nrm_s is not None:
        encode_image_into_glb(g, nrm_src, nrm_s, quality=90)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    g.save(out_path)

    return {
        "input": os.path.basename(in_path),
        "output": os.path.basename(out_path),
        "passed_through": False,
        "added_tris": added_tris,
        "tri_delta_pct": round(tri_delta_pct, 3),
        "extra_skull_top_cm": round(extra_skull_top * 100.0, 2),
        "materials": len(doc.get("materials", [])),
        "before": before,
        "after": after,
        "turn40_before": turn_before,
        "turn40_after": turn_after,
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Blend a carved animal's head-to-neck join.")
    ap.add_argument("input", help="Input GLB path")
    ap.add_argument("output", help="Output GLB path")
    ap.add_argument("--band", type=float, default=0.08, help="Target blend band width in meters (0.06-0.10 for deer size)")
    ap.add_argument("--report", help="Optional JSON report path")
    ap.add_argument("--force", action="store_true", help="Run smoothing even if fault gate passes")
    args = ap.parse_args(argv)

    rep = process_glb(args.input, args.output, band_m=args.band, force=args.force)
    if args.report:
        os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
        with open(args.report, "w") as f:
            json.dump(rep, f, indent=2)
    if rep["passed_through"]:
        print(f"{args.input}: pass-through (clean neck, no fault above thresholds)")
    else:
        b, a = rep["before"], rep["after"]
        print(
            f"{rep['input']} (band={b['band_cm']} cm, s={b['s_seam_cm']} cm): "
            f"open {b['open_edges']}->{a['open_edges']}, "
            f"step {b['max_step_mm']:.2f}->{a['max_step_mm']:.2f} mm, "
            f"color {b['mean_color_diff_pct']:.2f}->{a['mean_color_diff_pct']:.2f}%, "
            f"normal {b['max_normal_jump_deg']:.1f}->{a['max_normal_jump_deg']:.1f} deg, "
            f"dw_head {b['max_dw_head']:.3f}->{a['max_dw_head']:.3f}, "
            f"skip {b['skip_cliff_edges']}->{a['skip_cliff_edges']}, "
            f"tris +{rep['tri_delta_pct']:.2f}%"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
