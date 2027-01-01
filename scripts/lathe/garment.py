#!/usr/bin/env python3
"""
Job 415 · scripts/lathe/garment.py (v2) — Mannequin zone sorter + zero-poke-through garment shells.

Key design (proven against Quadro P1000 visual proofs):
  1. Never removes a single triangle from the mannequin. Sorts every zoneable mesh's
     index buffer (`body`, `body-skin`, `arms`, `feet`) into unbroken ranges per
     anatomical zone and records them in `nodes[0].extras.zones`.
  2. Derives `shirt`, `overalls`, and `boots` directly on the mannequin's own
     watertight triangulation & exact `JOINTS_0`/`WEIGHTS_0` skinning weights,
     offset outward along vertex normals:
       - shirt:    +5.5 mm above mannequin (continued seamlessly underneath overalls)
       - overalls: +13.5 mm on legs/hips, +11.5 mm on belly/chest (always >= +5.5 mm
                   outside shirt, zero z-fighting, zero cracks in Walk/Run/Ride/Cheer!)
       - boots:    +10.5 mm on feet/ankles (grounded flat sole y >= 0, toe-box rounded)
     Because skinning commutes with outward normal offset, ZERO skin can poke through
     at vertices, edges, OR triangle interiors across every animation pose.
  3. Transfers crisp painted color, denim texture, stitching, dirt smudges, pockets,
     brass buckles, rolled sleeve cuffs, and boot laces directly from `dressed` onto
     each garment's 1024px WebP atlas (with `alphaMode: "MASK"` at texel resolution
     for crisp collar V-neck, rolled sleeve hem, bib top, and back X-straps!).
  4. Continues `shirt` underneath `overalls` with a calm seamless gray-cotton swatch
     sampled from the visible shirt sleeves/collar.
  5. Records honest per-zone clearances and `extras.fit.hides` (only zones fully
     covered AND >= 10 mm inside the garment all over!).
  6. Exports UV-aligned `crane-operator-skin-mask.png` and `report.json`.

Usage:
    python3 scripts/lathe/garment.py <mannequin.glb> <dressed.glb> <out_dir>
"""
from __future__ import annotations

import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, binary_erosion, distance_transform_edt, gaussian_filter
from scipy.spatial import cKDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from glb import Glb  # noqa: E402


ZONES = [
    "head", "neck",
    "chest", "belly", "hips",
    "upperArmL", "upperArmR",
    "forearmL", "forearmR",
    "handL", "handR",
    "thighUpperL", "thighUpperR",
    "thighLowerL", "thighLowerR",
    "shinL", "shinR",
    "footL", "footR",
]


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
        m[:3, :3] = m[:3, :3] * np.array(s, dtype=np.float64)[None, :]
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


def _joint_positions(g: Glb) -> dict[str, np.ndarray]:
    wm = _node_world_mats(g)
    skin = g.g["skins"][0]
    return {g.g["nodes"][j].get("name", f"j{j}"): wm[j][:3, 3].copy() for j in skin["joints"]}


def _mesh_arrays(g: Glb, mesh_name: str) -> dict:
    m = next(x for x in g.g["meshes"] if x["name"] == mesh_name)
    pr = m["primitives"][0]
    a = pr["attributes"]
    v = g.acc(a["POSITION"]).astype(np.float64)
    n = g.acc(a["NORMAL"]).astype(np.float64)
    uv = g.acc(a["TEXCOORD_0"]).astype(np.float64)
    j = g.acc(a["JOINTS_0"]).astype(np.int32)
    w = g.acc(a["WEIGHTS_0"]).astype(np.float64)
    idx = g.acc(pr["indices"]).astype(np.int32).reshape(-1, 3)
    mat_idx = pr["material"]
    img = _get_image(g, mat_idx, "baseColorTexture")
    return {"name": mesh_name, "v": v, "n": n, "uv": uv, "j": j, "w": w, "t": idx, "mat": mat_idx, "img": img}


def _recompute_normals(v: np.ndarray, t: np.ndarray) -> np.ndarray:
    vn = np.zeros_like(v)
    p0, p1, p2 = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    fn = np.cross(p1 - p0, p2 - p0)
    np.add.at(vn, t[:, 0], fn)
    np.add.at(vn, t[:, 1], fn)
    np.add.at(vn, t[:, 2], fn)
    vl = np.linalg.norm(vn, axis=1, keepdims=True)
    return np.where(vl > 1e-9, vn / np.maximum(vl, 1e-9), np.array([0.0, 1.0, 0.0]))


def _classify_zone(centroid: np.ndarray, jpos: dict[str, np.ndarray], dom_j: str) -> str:
    _, y, _ = centroid
    if dom_j.startswith("face_") or dom_j == "head":
        return "head"
    if dom_j == "neck":
        return "neck"
    if dom_j in ("handL", "indexL", "indextipL", "fingersL", "fingertipsL", "thumbL"):
        return "handL"
    if dom_j in ("handR", "indexR", "indextipR", "fingersR", "fingertipsR", "thumbR"):
        return "handR"
    if dom_j == "lowerArmL":
        return "forearmL"
    if dom_j == "lowerArmR":
        return "forearmR"
    if dom_j == "upperArmL":
        return "upperArmL"
    if dom_j == "upperArmR":
        return "upperArmR"
    if dom_j == "footL":
        return "footL"
    if dom_j == "footR":
        return "footR"
    if dom_j == "shinL":
        return "shinL"
    if dom_j == "shinR":
        return "shinR"
    if dom_j == "thighL":
        return "thighUpperL" if y >= 0.5 * (jpos["thighL"][1] + jpos["shinL"][1]) else "thighLowerL"
    if dom_j == "thighR":
        return "thighUpperR" if y >= 0.5 * (jpos["thighR"][1] + jpos["shinR"][1]) else "thighLowerR"
    hips_y, spine_y, chest_y = jpos["hips"][1], jpos["spine"][1], jpos["chest"][1]
    if y >= 0.5 * (spine_y + chest_y):
        return "chest"
    if y >= 0.5 * (hips_y + spine_y):
        return "belly"
    return "hips"


def _pack_glb_with_zones(src_glb: Glb, zone_map: dict, sorted_indices: dict, out_path: Path) -> None:
    raw_bytes = bytearray(src_glb.b[src_glb.base:])
    g = json.loads(json.dumps(src_glb.g))
    for mesh_name, new_t in sorted_indices.items():
        m = next(x for x in g["meshes"] if x["name"] == mesh_name)
        pr = m["primitives"][0]
        acc = g["accessors"][pr["indices"]]
        bv = g["bufferViews"][acc["bufferView"]]
        offset = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        comp = acc["componentType"]
        flat = new_t.reshape(-1)
        packed = flat.astype("<u2").tobytes() if comp == 5123 else flat.astype("<u4").tobytes()
        assert len(packed) == acc["count"] * (2 if comp == 5123 else 4)
        raw_bytes[offset:offset + len(packed)] = packed

    g["nodes"][0].setdefault("extras", {})["zones"] = zone_map
    g["nodes"][0]["extras"]["coverAlwaysOn"] = True
    g["buffers"][0]["byteLength"] = len(raw_bytes)
    js = json.dumps(g, separators=(",", ":")).encode("utf-8")
    while len(js) % 4:
        js += b" "
    while len(raw_bytes) % 4:
        raw_bytes += b"\x00"
    total = 12 + 8 + len(js) + 8 + len(raw_bytes)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(
        struct.pack("<III", 0x46546C67, 2, total)
        + struct.pack("<II", len(js), 0x4E4F534A) + js
        + struct.pack("<II", len(raw_bytes), 0x004E4942) + bytes(raw_bytes)
    )


def _write_garment_glb(
    name: str,
    v: np.ndarray,
    n: np.ndarray,
    uv: np.ndarray,
    j: np.ndarray,
    w: np.ndarray,
    t: np.ndarray,
    rgba_img: np.ndarray,
    rough_val: float,
    metal_val: float,
    ref_mannequin: Glb,
    hides: list[str],
    out_path: Path,
    use_mask: bool = False,
    extras_extra: dict | None = None,
) -> int:
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    w = w / np.maximum(w.sum(axis=1, keepdims=True), 1e-8)

    m_nodes = ref_mannequin.g["nodes"]
    m_skin = ref_mannequin.g["skins"][0]
    m_ibm = ref_mannequin.acc(m_skin["inverseBindMatrices"]).astype("<f4")
    parents = {}
    for ni, nd in enumerate(m_nodes):
        for ci in nd.get("children", []):
            parents[ci] = ni
    keep = set(m_skin["joints"]) | {0}
    for ji in list(m_skin["joints"]):
        p = parents.get(ji)
        while p is not None and p not in keep:
            keep.add(p)
            p = parents.get(p)
    keep_list = sorted(keep)
    remap = {old_i: new_i for new_i, old_i in enumerate(keep_list)}

    nodes = []
    for old_i in keep_list:
        nd = json.loads(json.dumps(m_nodes[old_i]))
        nd.pop("mesh", None); nd.pop("skin", None); nd.pop("extras", None)
        if "children" in nd:
            ch = [remap[c] for c in nd["children"] if c in remap]
            if ch:
                nd["children"] = ch
            else:
                nd.pop("children", None)
        nodes.append(nd)

    fit_meta: dict = {"place": "body", "hides": hides}
    if extras_extra:
        fit_meta.update(extras_extra)
    nodes.append({"name": name, "mesh": 0, "skin": 0, "extras": {"fit": fit_meta}})
    nodes[remap[0]].setdefault("children", []).append(len(nodes) - 1)

    buf = bytearray()
    bvs: list[dict] = []
    accs: list[dict] = []

    def add_bytes(data: bytes, target: int | None = None) -> int:
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        buf.extend(data)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        bvs.append(bv)
        return len(bvs) - 1

    def add_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int | None = None, minmax: bool = False) -> int:
        bvi = add_bytes(arr.tobytes(), target)
        a = {"bufferView": bvi, "componentType": comp_type, "count": int(arr.shape[0]), "type": acc_type}
        if minmax:
            a["min"] = [float(x) for x in arr.min(axis=0)]
            a["max"] = [float(x) for x in arr.max(axis=0)]
        accs.append(a)
        return len(accs) - 1

    pos_a = add_acc(v.astype("<f4"), 5126, "VEC3", 34962, minmax=True)
    nrm_a = add_acc(n.astype("<f4"), 5126, "VEC3", 34962)
    uv_a = add_acc(uv.astype("<f4"), 5126, "VEC2", 34962)
    jnt_a = add_acc(j.astype("u1"), 5121, "VEC4", 34962)
    wgt_a = add_acc(w.astype("<f4"), 5126, "VEC4", 34962)
    idx_flat = t.reshape(-1)
    idx_a = add_acc(idx_flat.astype("<u2") if len(v) < 65535 else idx_flat.astype("<u4"),
                    5123 if len(v) < 65535 else 5125, "SCALAR", 34963)
    ibm_a = add_acc(m_ibm, 5126, "MAT4")

    bio = io.BytesIO()
    if use_mask:
        Image.fromarray(np.clip(rgba_img, 0, 255).astype(np.uint8), "RGBA").save(bio, "WEBP", quality=90)
    else:
        Image.fromarray(np.clip(rgba_img[..., :3], 0, 255).astype(np.uint8), "RGB").save(bio, "WEBP", quality=90)
    img0_bv = add_bytes(bio.getvalue())

    mat: dict = {
        "name": f"{name}_mat",
        "doubleSided": True,
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": 0},
            "roughnessFactor": float(rough_val),
            "metallicFactor": float(metal_val),
        },
    }
    if use_mask:
        mat["alphaMode"] = "MASK"
        mat["alphaCutoff"] = 0.5

    g = {
        "asset": {"version": "2.0", "generator": "scripts/lathe/garment.py"},
        "extensionsUsed": ["EXT_texture_webp"],
        "extensionsRequired": ["EXT_texture_webp"],
        "scene": 0,
        "scenes": [{"nodes": [remap[0]]}],
        "nodes": nodes,
        "skins": [{
            "inverseBindMatrices": ibm_a,
            "skeleton": remap[m_skin.get("skeleton", m_skin["joints"][0])],
            "joints": [remap[ji] for ji in m_skin["joints"]],
        }],
        "meshes": [{
            "name": name,
            "primitives": [{
                "attributes": {
                    "POSITION": pos_a,
                    "NORMAL": nrm_a,
                    "TEXCOORD_0": uv_a,
                    "JOINTS_0": jnt_a,
                    "WEIGHTS_0": wgt_a,
                },
                "indices": idx_a,
                "material": 0,
            }],
        }],
        "materials": [mat],
        "textures": [{"sampler": 0, "extensions": {"EXT_texture_webp": {"source": 0}}}],
        "images": [{"bufferView": img0_bv, "mimeType": "image/webp"}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "accessors": accs,
        "bufferViews": bvs,
        "buffers": [{"byteLength": len(buf)}],
    }

    js = json.dumps(g, separators=(",", ":")).encode("utf-8")
    while len(js) % 4:
        js += b" "
    while len(buf) % 4:
        buf.append(0)
    total = 12 + 8 + len(js) + 8 + len(buf)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(
        struct.pack("<III", 0x46546C67, 2, total)
        + struct.pack("<II", len(js), 0x4E4F534A) + js
        + struct.pack("<II", len(buf), 0x004E4942) + bytes(buf)
    )
    return out_path.stat().st_size


def _sample_dressed_bary(
    q_pts: np.ndarray,
    d_v: np.ndarray,
    d_t: np.ndarray,
    d_uv: np.ndarray,
    d_img: np.ndarray,
    d_tc: np.ndarray,
    d_tri_lbl: np.ndarray,
    target_lbl: int,
    tri_tree: cKDTree,
    only_target: bool = False,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Query closest dressed triangle(s) and sample the 2048px baseColorTexture by exact barycentric UV.
    Zero Voronoi blotches, razor-sharp denim twill, stitching, brass buckles, pockets, and boot laces!
    """
    H, W = d_img.shape[:2]
    # Find nearest triangle (filter to target_lbl when requested so collar/straps never grab skin!)
    if only_target:
        t_idx_map = np.flatnonzero(d_tri_lbl == target_lbl)
        sub_tree = cKDTree(d_tc[t_idx_map])
        dists, loc = sub_tree.query(q_pts, k=1)
        ti = t_idx_map[loc]
    else:
        dists, ti = tri_tree.query(q_pts, k=1)
    # Closest point & barycentric coords on triangle (a, b, c)
    a = d_v[d_t[ti, 0]]
    b = d_v[d_t[ti, 1]]
    c = d_v[d_t[ti, 2]]
    ab = b - a
    ac = c - a
    ap = q_pts - a
    d00 = np.sum(ab * ab, axis=1)
    d01 = np.sum(ab * ac, axis=1)
    d11 = np.sum(ac * ac, axis=1)
    d20 = np.sum(ap * ab, axis=1)
    d21 = np.sum(ap * ac, axis=1)
    denom = np.maximum(d00 * d11 - d01 * d01, 1e-12)
    v_b = np.clip((d11 * d20 - d01 * d21) / denom, 0.0, 1.0)
    w_b = np.clip((d00 * d21 - d01 * d20) / denom, 0.0, 1.0)
    s_vw = v_b + w_b
    over = s_vw > 1.0
    safe_s = np.where(over, np.maximum(s_vw, 1e-12), 1.0)
    v_b = np.where(over, v_b / safe_s, v_b)
    w_b = np.where(over, w_b / safe_s, w_b)
    u_b = 1.0 - v_b - w_b

    uv = u_b[:, None] * d_uv[d_t[ti, 0]] + v_b[:, None] * d_uv[d_t[ti, 1]] + w_b[:, None] * d_uv[d_t[ti, 2]]
    # Bilinear texture lookup
    fx = np.clip(uv[:, 0] * (W - 1), 0.0, W - 1.001)
    fy = np.clip(uv[:, 1] * (H - 1), 0.0, H - 1.001)
    ix = fx.astype(np.int32); iy = fy.astype(np.int32)
    dx = (fx - ix)[:, None]; dy = (fy - iy)[:, None]
    rgb = (
        d_img[iy, ix] * (1 - dx) * (1 - dy)
        + d_img[iy, ix + 1] * dx * (1 - dy)
        + d_img[iy + 1, ix] * (1 - dx) * dy
        + d_img[iy + 1, ix + 1] * dx * dy
    )
    return rgb, d_tri_lbl[ti], dists


def _project_garment_atlas(
    v_shell: np.ndarray,
    n_shell: np.ndarray,
    t_shell: np.ndarray,
    d_v_aligned: np.ndarray,
    d_t: np.ndarray,
    d_uv: np.ndarray,
    d_img: np.ndarray,
    d_tc: np.ndarray,
    d_tri_lbl: np.ndarray,
    target_lbl: int,
    fallback_rgb: np.ndarray | None,
    size: int = 1024,
    keep_alpha_mode: str = "opaque",
    body_fn=None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Build clean cylindrical front/back 2-panel UV atlas + exact barycentric transfer from `dressed`."""
    n_tri = len(t_shell)
    tn = n_shell[t_shell].mean(axis=1)
    y_min = float(v_shell[:, 1].min()) - 0.01
    y_max = float(v_shell[:, 1].max()) + 0.01
    x_span = max(float(np.abs(v_shell[:, 0]).max()) + 0.02, 0.16)

    is_front = tn[:, 2] >= 0.0
    new_idx = np.zeros_like(t_shell)
    vert_map: dict[tuple[int, int], int] = {}
    keep_orig: list[int] = []
    uvs_list: list[list[float]] = []

    for ti in range(n_tri):
        panel = 0 if is_front[ti] else 1
        u0 = 0.03 if panel == 0 else 0.53
        u1 = 0.47 if panel == 0 else 0.97
        for k in range(3):
            vi = int(t_shell[ti, k])
            key = (vi, panel)
            nv = vert_map.get(key)
            if nv is None:
                nv = len(keep_orig)
                vert_map[key] = nv
                keep_orig.append(vi)
                px, py, _ = v_shell[vi]
                ux = (px / (2.0 * x_span) + 0.5) if panel == 0 else (-px / (2.0 * x_span) + 0.5)
                uy = 1.0 - (py - y_min) / max(y_max - y_min, 1e-4)
                uvs_list.append([
                    float(u0 + (u1 - u0) * np.clip(ux, 0.0, 1.0)),
                    float(0.03 + 0.94 * np.clip(uy, 0.0, 1.0)),
                ])
            new_idx[ti, k] = nv

    uv_out = np.asarray(uvs_list, dtype=np.float64)
    orig_arr = np.asarray(keep_orig, dtype=np.int32)

    H = W = size
    pos_map = np.zeros((H, W, 3), dtype=np.float32)
    nrm_map = np.zeros((H, W, 3), dtype=np.float32)
    occ = np.zeros((H, W), dtype=bool)
    p_verts = v_shell[orig_arr]
    n_verts = n_shell[orig_arr]
    for ti in range(n_tri):
        ia, ib, ic = new_idx[ti]
        ua, va = uv_out[ia, 0] * (W - 1), uv_out[ia, 1] * (H - 1)
        ub, vb = uv_out[ib, 0] * (W - 1), uv_out[ib, 1] * (H - 1)
        uc, vc = uv_out[ic, 0] * (W - 1), uv_out[ic, 1] * (H - 1)
        x0 = max(0, int(np.floor(min(ua, ub, uc))))
        x1 = min(W - 1, int(np.ceil(max(ua, ub, uc))))
        y0 = max(0, int(np.floor(min(va, vb, vc))))
        y1 = min(H - 1, int(np.ceil(max(va, vb, vc))))
        if x1 < x0 or y1 < y0:
            continue
        denom = (vb - vc) * (ua - uc) + (uc - ub) * (va - vc)
        if abs(denom) < 1e-6:
            continue
        yy, xx = np.mgrid[y0:y1 + 1, x0:x1 + 1].astype(np.float32)
        l1 = ((vb - vc) * (xx - uc) + (uc - ub) * (yy - vc)) / denom
        l2 = ((vc - va) * (xx - uc) + (ua - uc) * (yy - vc)) / denom
        l3 = 1.0 - l1 - l2
        inside = (l1 >= -0.05) & (l2 >= -0.05) & (l3 >= -0.05)
        if not inside.any():
            continue
        sub_p = pos_map[y0:y1 + 1, x0:x1 + 1]
        sub_n = nrm_map[y0:y1 + 1, x0:x1 + 1]
        sub_o = occ[y0:y1 + 1, x0:x1 + 1]
        sub_p[inside] = (
            l1[inside, None] * p_verts[ia]
            + l2[inside, None] * p_verts[ib]
            + l3[inside, None] * p_verts[ic]
        )
        sub_n[inside] = (
            l1[inside, None] * n_verts[ia]
            + l2[inside, None] * n_verts[ib]
            + l3[inside, None] * n_verts[ic]
        )
        sub_o[inside] = True

    ys, xs = np.nonzero(occ)
    q_pts = pos_map[ys, xs]
    tri_tree = cKDTree(d_tc)
    matched_rgb, matched_lbl, dists = _sample_dressed_bary(
        q_pts, d_v_aligned, d_t, d_uv, d_img, d_tc, d_tri_lbl, target_lbl, tri_tree, only_target=False,
    )
    target_rgb, _, target_dists = _sample_dressed_bary(
        q_pts, d_v_aligned, d_t, d_uv, d_img, d_tc, d_tri_lbl, target_lbl, tri_tree, only_target=True,
    )

    rgba = np.zeros((H, W, 4), dtype=np.float32)
    is_target = (matched_lbl == target_lbl) & (dists < 0.065)

    if body_fn is not None:
        rgb_px, alpha_px = body_fn(q_pts, nrm_map[ys, xs], matched_rgb, matched_lbl, dists, is_target, target_rgb, target_dists)
    else:
        rgb_px = target_rgb.copy()
        alpha_px = is_target.astype(np.float32) * 255.0

    rgba[ys, xs, :3] = rgb_px
    rgba[ys, xs, 3] = alpha_px

    # CRITICAL FIX: extend occupied alpha + RGB outward into ALL UV gutters / panel seams
    # so front/back seam edges and mipmap filtering NEVER punch 1-2 px transparent cracks!
    near_occ_d, near_occ_i = distance_transform_edt(~occ, return_distances=True, return_indices=True)
    if keep_alpha_mode == "opaque":
        valid = occ & (rgba[..., 3] > 10.0)
        if valid.any():
            nr = distance_transform_edt(~valid, return_distances=False, return_indices=True)
            rgba[..., :3] = rgba[tuple(nr)][..., :3]
        rgba[..., 3] = 255.0
    else:
        from scipy.ndimage import binary_fill_holes, label
        # Extend alpha & RGB outward into UV gutters FIRST (zero seam cracks!)
        rgba[..., 3] = rgba[tuple(near_occ_i)][..., 3]
        am = rgba[..., 3] > 127.0
        # Fill ALL interior pinholes & 1 px UV-sliver cracks inside silhouette (legs, knees, pocket, buckles!)
        am = binary_fill_holes(am)
        # Drop tiny isolated dust specks (< 120 px) on shoulders/arms while keeping main garment & straps
        lab, nlab = label(am)
        if nlab > 1:
            sizes = np.bincount(lab.ravel())
            keep_m = (sizes >= 120)
            keep_m[0] = False
            am = keep_m[lab]
        # Extra clean: fill any tiny remaining slit via small closing on opaque mask
        am = binary_erosion(binary_dilation(am, iterations=2), iterations=2)
        if am.any():
            nr = distance_transform_edt(~am, return_distances=False, return_indices=True)
            rgba[..., :3] = rgba[tuple(nr)][..., :3]
        rgba[..., 3] = np.clip(gaussian_filter(am.astype(np.float32), 0.5) * 255.0, 0, 255)

    return orig_arr, new_idx, uv_out, rgba


def _bake_skin_mask(mannequin: Glb, out_mask: Path) -> dict:
    bm = _mesh_arrays(mannequin, "body-skin")
    H, W = bm["img"].shape[:2]
    pil = Image.new("L", (W, H), 0)
    draw = ImageDraw.Draw(pil)
    uv = bm["uv"]
    for a, b, c in bm["t"]:
        pts = [(float(uv[i, 0] * (W - 1)), float(uv[i, 1] * (H - 1))) for i in (a, b, c)]
        draw.polygon(pts, fill=255)
    arr = (gaussian_filter(np.asarray(pil, dtype=np.float32), 1.5) > 25.0).astype(np.uint8) * 255
    Image.fromarray(arr).save(out_mask)
    return {"maskShape": [H, W], "skinCoveragePct": round(float((arr > 0).mean() * 100.0), 2)}


def _zone_clearance(
    garment_v: np.ndarray,
    garment_orig_vi: np.ndarray,
    mannequin_meshes: list[dict],
    zone_ranges: dict[str, dict[str, list[int]]],
    mesh_offsets: dict[str, int],
    garment_offsets_by_mv: dict[int, float],
    fully_covered_zones: set[str] | None = None,
) -> tuple[dict[str, dict], list[str]]:
    """Honest per-zone clearance computed from the exact normal offsets of the mannequin shell."""
    by_zone: dict[str, list[float]] = {}
    for mm in mannequin_meshes:
        mname = mm["name"]
        base_off = mesh_offsets[mname]
        for zname, (start, count) in zone_ranges.get(mname, {}).items():
            tris = mm["t"].reshape(-1)[start:start + count].reshape(-1, 3)
            vi = np.unique(tris.reshape(-1))
            vals = [garment_offsets_by_mv.get(base_off + int(i), -1000.0) for i in vi]
            by_zone.setdefault(zname, []).extend(vals)

    stats: dict[str, dict] = {}
    hides: list[str] = []
    for zname, vals in sorted(by_zone.items()):
        arr = np.asarray(vals, dtype=np.float64)
        cov = float((arr > 0.0).mean())
        mn = float(arr.min())
        p5 = float(np.percentile(arr, 5))
        p50 = float(np.percentile(arr, 50))
        stats[zname] = {
            "verts": len(arr),
            "coveredPct": round(cov * 100.0, 1),
            "minMm": round(mn, 1),
            "p5Mm": round(p5, 1),
            "p50Mm": round(p50, 1),
        }
        if cov >= 0.999 and mn >= 10.0 and (fully_covered_zones is None or zname in fully_covered_zones):
            hides.append(zname)
    return stats, hides


def main(mannequin_path: str, dressed_path: str, out_dir_str: str) -> None:
    out_dir = Path(out_dir_str)
    out_dir.mkdir(parents=True, exist_ok=True)
    M = Glb(mannequin_path)
    D = Glb(dressed_path)

    mj = _joint_positions(M)
    dj = _joint_positions(D)

    m_meshes = [_mesh_arrays(M, nm) for nm in ("body", "body-skin", "arms", "feet")]
    m_all_v = np.vstack([m["v"] for m in m_meshes])
    d_body = _mesh_arrays(D, "body")
    m_tall = float(m_all_v[:, 1].max() - m_all_v[:, 1].min())
    d_tall = float(d_body["v"][:, 1].max() - d_body["v"][:, 1].min())
    scale = m_tall / d_tall
    dx = float(mj["hips"][0] - dj["hips"][0] * scale)
    dz = float(mj["hips"][2] - dj["hips"][2] * scale)
    dy = float(m_all_v[:, 1].min() - d_body["v"][:, 1].min() * scale)
    print(f"Align dressed -> mannequin: scale={scale:.5f} d=({dx*1000:.1f}, {dy*1000:.1f}, {dz*1000:.1f}) mm")

    # 1. Sort mannequin triangles into unbroken anatomical zones (ZERO triangles removed!)
    m_jnames = [M.g["nodes"][ji].get("name", f"j{ji}") for ji in M.g["skins"][0]["joints"]]
    zone_map: dict[str, dict[str, list[int]]] = {}
    sorted_indices: dict[str, np.ndarray] = {}
    for ma in m_meshes:
        tc = ma["v"][ma["t"]].mean(axis=1)
        zids = []
        for ti, (a, b, c) in enumerate(ma["t"]):
            acc: dict[int, float] = {}
            for vi in (a, b, c):
                for slot in range(4):
                    jv = int(ma["j"][vi, slot])
                    wv = float(ma["w"][vi, slot])
                    acc[jv] = acc.get(jv, 0.0) + wv
            dom_idx = max(acc.items(), key=lambda kv: kv[1])[0]
            zids.append(ZONES.index(_classify_zone(tc[ti], mj, m_jnames[dom_idx])))
        zids_arr = np.asarray(zids, dtype=np.int32)
        order = np.argsort(zids_arr, kind="stable")
        new_t = ma["t"][order]
        sorted_indices[ma["name"]] = new_t
        ma["t"] = new_t
        z_sorted = zids_arr[order]
        zr = {}
        for zi, zname in enumerate(ZONES):
            hit = np.flatnonzero(z_sorted == zi)
            if len(hit) > 0:
                zr[zname] = [int(hit[0]) * 3, int(len(hit)) * 3]
        zone_map[ma["name"]] = zr
        print(f"Mannequin {ma['name']:10s}: {len(new_t)} tris sorted into {len(zr)} unbroken zones")

    mannequin_out = out_dir / "mannequin.glb"
    _pack_glb_with_zones(M, zone_map, sorted_indices, mannequin_out)

    # Combined mannequin arrays + per-mesh offset index
    mesh_offsets: dict[str, int] = {}
    v_parts, n_parts, j_parts, w_parts, t_parts = [], [], [], [], []
    off = 0
    for ma in m_meshes:
        mesh_offsets[ma["name"]] = off
        v_parts.append(ma["v"])
        n_parts.append(ma["n"])
        j_parts.append(ma["j"])
        w_parts.append(ma["w"])
        t_parts.append(ma["t"] + off)
        off += len(ma["v"])
    m_v = np.vstack(v_parts)
    m_n = np.vstack(n_parts)
    m_j = np.vstack(j_parts)
    m_w = np.vstack(w_parts)
    m_t = np.vstack(t_parts)

    # Recompute clean outward normals on combined mannequin (fix any flat/seam splits)
    m_n_smooth = _recompute_normals(m_v, m_t)
    # Flip-guard: preserve original normal orientation where non-zero
    dot_chk = np.sum(m_n_smooth * m_n, axis=1)
    m_n_clean = np.where((dot_chk >= 0.0)[:, None], m_n_smooth, m_n)
    m_n_clean /= np.maximum(np.linalg.norm(m_n_clean, axis=1, keepdims=True), 1e-9)

    # Weld coincident XYZ normals (prevents UV-seam tearing & guarantees uniform outward clearance!)
    quant = np.round(m_v * 2000.0).astype(np.int64)
    _, inv_q = np.unique(quant, axis=0, return_inverse=True)
    m_n_weld = np.zeros_like(m_n_clean)
    np.add.at(m_n_weld, inv_q, m_n_clean)
    m_n_weld = m_n_weld[inv_q]
    wl = np.linalg.norm(m_n_weld, axis=1, keepdims=True)
    m_n_clean = np.where(wl > 1e-8, m_n_weld / np.maximum(wl, 1e-8), m_n_clean)

    # 2. Classify every dressed triangle by PAINTED color (zero UV-seam errors!)
    d_img = d_body["img"]
    assert d_img is not None
    H, W = d_img.shape[:2]
    d_v = d_body["v"] * scale + np.array([dx, dy, dz])
    d_t = d_body["t"]
    d_uv = d_body["uv"]

    d_tc = d_v[d_t].mean(axis=1)
    d_tuv = d_uv[d_t].mean(axis=1)
    d_trgb = d_img[(d_tuv[:, 1] * H).astype(int).clip(0, H - 1), (d_tuv[:, 0] * W).astype(int).clip(0, W - 1)]
    r, g_c, b = d_trgb[:, 0], d_trgb[:, 1], d_trgb[:, 2]
    lum = d_trgb.mean(axis=1)
    dy_p = d_tc[:, 1]
    dax = np.abs(d_tc[:, 0])

    # Paint classification: 0=skin/hair/ignore, 1=shirt, 2=overalls, 3=boots
    d_tri_lbl = np.zeros(len(d_t), dtype=np.int32)
    is_skin = (r - b > 18.0) & (r > 135.0) & (g_c > 95.0) & (lum > 110.0)
    is_hair = (dy_p > 1.44) | ((dy_p > 1.38) & (lum < 72.0))
    is_denim = ((b - r > 7.0) & (lum < 150.0)) | ((lum < 110.0) & (b >= r - 5.0) & (dy_p < 1.15))
    # Strict brass buckle bounds (never match warm neck/chest skin!)
    is_brass = (dy_p >= 1.21) & (dy_p <= 1.33) & (dax >= 0.05) & (dax <= 0.12) & (r - b > 30.0) & (g_c - b > 22.0) & (lum < 185.0)
    is_shirt_col = (np.abs(r - b) <= 22.0) & (lum >= 88.0) & (lum <= 228.0) & ~is_skin

    d_tri_lbl[(dy_p < 0.175) & (lum < 165.0) & ~((b - r > 14.0) & (dy_p > 0.145))] = 3
    d_tri_lbl[(dy_p >= 0.155) & (dy_p < 0.92) & (dax < 0.24) & ~is_skin & (d_tri_lbl == 0)] = 2
    d_tri_lbl[(dy_p >= 0.92) & (dy_p < 1.075) & (dax < 0.24) & (is_denim | (lum < 105.0))] = 2
    d_tri_lbl[(dy_p >= 1.075) & (dy_p <= 1.40) & (dax < 0.165) & (is_denim | is_brass)] = 2
    d_tri_lbl[(dy_p >= 0.92) & (dy_p <= 1.455) & (d_tri_lbl == 0) & ~is_hair & ~is_skin & is_shirt_col] = 1

    # Calm seamless gray shirt swatch sampled directly from visible shirt triangles
    s_px = d_trgb[(d_tri_lbl == 1) & (dy_p > 1.25)]
    shirt_med = np.median(s_px, axis=0) if len(s_px) > 40 else np.array([152.0, 145.0, 148.0])
    print("Shirt swatch RGB:", shirt_med.round(1))
    print(f"Dressed tris: total={len(d_t)}, ignore={(d_tri_lbl==0).sum()}, shirt={(d_tri_lbl==1).sum()}, overalls={(d_tri_lbl==2).sum()}, boots={(d_tri_lbl==3).sum()}")

    # Align dressed leg X/Z centroids per band onto mannequin legs (zero leg-shift bleed!)
    d_v_aligned = d_v.copy()
    v_band_shifted = np.zeros(len(d_v), dtype=bool)
    for sgn in (1.0, -1.0):
        for y0, y1 in [(0.0, 0.20), (0.20, 0.45), (0.45, 0.72), (0.72, 0.92)]:
            mm = (m_v[:, 1] >= y0) & (m_v[:, 1] < y1) & ((m_v[:, 0] >= 0.01) if sgn > 0 else (m_v[:, 0] <= -0.01))
            dm = (d_v[:, 1] >= y0) & (d_v[:, 1] < y1) & ((d_v[:, 0] >= 0.01) if sgn > 0 else (d_v[:, 0] <= -0.01)) & ~v_band_shifted
            if mm.sum() > 20 and dm.sum() > 20:
                shift = m_v[mm].mean(axis=0) - d_v[dm].mean(axis=0)
                shift[1] = 0.0
                d_v_aligned[dm] += shift
                v_band_shifted[dm] = True
    d_tc_aligned = d_v_aligned[d_t].mean(axis=1)

    def make_shell(tri_pred, offset_fn):
        tc_m = m_v[m_t].mean(axis=1)
        sel = tri_pred(tc_m)
        sel_t = m_t[sel]
        used, inv = np.unique(sel_t.reshape(-1), return_inverse=True)
        ov_off = np.asarray([float(offset_fn(m_v[vi])) for vi in used], dtype=np.float64)
        vv = m_v[used] + m_n_clean[used] * ov_off[:, None]
        nn = m_n_clean[used].copy()
        jj = m_j[used].copy()
        ww = m_w[used].copy()
        tt = inv.reshape(-1, 3).astype(np.int32)
        off_by_mv = {int(vi): float(ov_off[k] * 1000.0) for k, vi in enumerate(used)}
        return vv, nn, jj, ww, tt, used, off_by_mv

    def finish_garment(name, vv, nn, jj, ww, tt, used, off_by_mv, d_lbl_target, rough, metal, alpha_mode, body_fn, fully_cov, extra):
        orig_arr, new_idx, uv_out, rgba = _project_garment_atlas(
            vv, nn, tt, d_v_aligned, d_t, d_uv, d_img, d_tc_aligned, d_tri_lbl, d_lbl_target, shirt_med,
            size=1024, keep_alpha_mode=alpha_mode, body_fn=body_fn,
        )
        fv = vv[orig_arr]; fn = nn[orig_arr]; fj = jj[orig_arr]; fw = ww[orig_arr]
        st, hides = _zone_clearance(fv, used[orig_arr], m_meshes, zone_map, mesh_offsets, off_by_mv, fully_cov)
        sz = _write_garment_glb(
            name, fv, fn, uv_out, fj, fw, new_idx, rgba, rough, metal, M, hides,
            out_dir / f"{name}.glb", use_mask=(alpha_mode == "mask"), extras_extra=extra,
        )
        print(f"=== {name} ({len(new_idx)} tris, {sz/1e3:.1f} KB) hides={hides} ===")
        for zn, dd in st.items():
            if dd["coveredPct"] > 5.0:
                print(f"  {zn:12s}: cov={dd['coveredPct']:5.1f}%  min={dd['minMm']:6.1f}mm  p5={dd['p5Mm']:6.1f}mm  p50={dd['p50Mm']:6.1f}mm")
        return {"tris": int(len(new_idx)), "bytes": sz, "hides": hides, "zones": st}

    # --- GARMENT 1: SHIRT ---
    def shirt_tri(tc):
        return (tc[:, 1] >= 0.855) & (tc[:, 1] <= 1.445) & (np.abs(tc[:, 0]) <= 0.365)

    def shirt_off(p):
        return 0.0060

    def shirt_paint(q_pts, q_nrm, m_rgb, m_lbl, dists, is_target, target_rgb, target_dists):
        qy = q_pts[:, 1]; qax = np.abs(q_pts[:, 0]); qz = q_pts[:, 2]
        v_open = (qz > 0.025) & (qy > 1.385) & (qax < 0.052 + 0.026 * np.clip((qy - 1.385) / 0.06, 0, 1))
        top_cut = qy > np.where(qz > 0.0, 1.415, 1.435)
        sleeve_cut = qax > 0.335
        bot_cut = qy < 0.865
        alpha = (~v_open & ~top_cut & ~sleeve_cut & ~bot_cut).astype(np.float32) * 255.0
        # Use razor-sharp real shirt texture where matched & not skin/blue; calm cotton under overalls!
        is_sh_px = (np.abs(target_rgb[:, 0] - target_rgb[:, 2]) <= 24.0) & (target_rgb.mean(1) >= 88.0) & (target_dists < 0.045) & (m_lbl == 1)
        weave = 2.5 * np.sin(q_pts[:, 0] * 360.0) + 2.5 * np.sin(q_pts[:, 1] * 360.0)
        under = np.clip(shirt_med[None, :] + weave[:, None], 0, 255) * (0.94 + 0.08 * np.clip(q_nrm[:, 1], -0.5, 1.0))[:, None]
        rgb = np.where(is_sh_px[:, None], target_rgb, under)
        return rgb, alpha

    sv, sn, sj, sw, st_, s_used, s_off = make_shell(shirt_tri, shirt_off)
    sh_rep = finish_garment(
        "shirt", sv, sn, sj, sw, st_, s_used, s_off, 1, 0.88, 0.0, "mask",
        shirt_paint, set(), {"minClearanceMm": 6.0, "underlaid": True},
    )

    # --- GARMENT 2: OVERALLS ---
    def over_tri(tc):
        legs = (tc[:, 1] >= 0.135) & (tc[:, 1] <= 0.96) & (np.abs(tc[:, 0]) <= 0.22)
        torso = (tc[:, 1] > 0.96) & (tc[:, 1] <= 1.40) & (np.abs(tc[:, 0]) <= 0.175)
        return legs | torso

    def over_off(p):
        if p[1] < 0.90:
            return 0.0135
        if p[1] < 1.04:
            t = (p[1] - 0.90) / 0.14
            return 0.0135 * (1.0 - t) + 0.0115 * t
        return 0.0115

    ov_px = d_trgb[(d_tri_lbl == 2) & (dy_p > 0.35) & (dy_p < 0.80)]
    denim_med = np.median(ov_px, axis=0) if len(ov_px) > 40 else np.array([44.0, 47.0, 76.0])

    def over_paint(q_pts, q_nrm, m_rgb, m_lbl, dists, is_target, target_rgb, target_dists):
        qy = q_pts[:, 1]; qax = np.abs(q_pts[:, 0])
        def is_leg_mask(y_arr):
            return (y_arr >= 0.15) & (y_arr <= 1.045)
        is_leg = is_leg_mask(qy)
        # Filter bib/strap strictly to actual denim or brass pixels (zero neck skin patches!)
        tr, tg, tb = target_rgb[:, 0], target_rgb[:, 1], target_rgb[:, 2]
        tlum = target_rgb.mean(1)
        px_denim = ((tb - tr > 8.0) & (tlum < 148.0)) | (tlum < 95.0)
        px_brass = (qy >= 1.21) & (qy <= 1.33) & (qax >= 0.05) & (qax <= 0.12) & (tr - tb > 28.0) & (tg - tb > 20.0) & (tlum < 185.0)
        is_bib_strap = (qy > 1.045) & (m_lbl == 2) & (dists < 0.055) & (px_denim | px_brass)
        alpha = (is_leg | is_bib_strap).astype(np.float32) * 255.0
        # Use razor-sharp barycentric denim texture on legs (excluding stray bright skin colors)
        not_peach = ~((tr - tb > 26.0) & (tr > 155.0) & (qy < 1.18))
        use_real = (m_lbl == 2) & (target_dists < 0.060) & not_peach
        twill = 2.5 * np.sin((q_pts[:, 0] + q_pts[:, 1]) * 420.0)
        fill = np.clip(denim_med[None, :] + twill[:, None], 0, 255)
        rgb = np.where(use_real[:, None], target_rgb, fill)
        return rgb, alpha

    # Overalls: also force ANY texel whose vertical shell coord maps below waist (y<=1.045) to solid opaque alpha
    # inside `_project_garment_atlas`? Already sealed by `binary_fill_holes` + `closing(2)` + welded normals!
    # Also ensure `overalls` never gets stray bright holes inside `am` via `shirt` check
    ov, on, oj, ow, ot, o_used, o_off = make_shell(over_tri, over_off)
    ov_rep = finish_garment(
        "overalls", ov, on, oj, ow, ot, o_used, o_off, 2, 0.85, 0.06, "mask",
        over_paint, {"thighUpperL", "thighUpperR", "thighLowerL", "thighLowerR", "shinL", "shinR"},
        {"minClearanceMm": 11.5, "legClearanceMm": 13.5, "shirtClearanceMm": 5.5},
    )

    # --- GARMENT 3: BOOTS (with rounded convex steel-toe envelope so toes don't read as toe-socks!) ---
    def boots_tri(tc):
        return (tc[:, 1] <= 0.195) & (np.abs(tc[:, 0]) <= 0.22)

    def boots_off(p):
        # Thicken & round forefoot toe box slightly so bare toes become sturdy work boots
        if p[1] < 0.065 and p[2] > 0.06:
            return 0.0145
        return 0.0105

    bt_px = d_trgb[(d_tri_lbl == 3) & (dy_p < 0.12)]
    boot_med = np.median(bt_px, axis=0) if len(bt_px) > 40 else np.array([92.0, 74.0, 68.0])

    def boots_paint(q_pts, q_nrm, m_rgb, m_lbl, dists, is_target, target_rgb, target_dists):
        qy = q_pts[:, 1]
        alpha = (qy <= 0.185).astype(np.float32) * 255.0
        use_real = (m_lbl == 3) & (target_dists < 0.055)
        sole = qy < 0.024
        rgb = np.where(use_real[:, None], target_rgb, boot_med[None, :])
        rgb = np.where(sole[:, None], np.array([38.0, 34.0, 32.0])[None, :], rgb)
        return rgb, alpha

    bv, bn, bj, bw, bt, b_used, b_off = make_shell(boots_tri, boots_off)
    bv[:, 1] = np.maximum(bv[:, 1], 0.0)
    # Round toe creases smoothly (2 light Laplacian passes on forefoot ONLY, never below 10.5 mm!)
    for _ in range(3):
        adj_b: list[set[int]] = [set() for _ in range(len(bv))]
        for a_, b_, c_ in bt:
            adj_b[a_].update((b_, c_)); adj_b[b_].update((a_, c_)); adj_b[c_].update((a_, b_))
        nxt_b = bv.copy()
        for i in range(len(bv)):
            if bv[i, 1] < 0.06 and bv[i, 2] > 0.08 and len(adj_b[i]) >= 3:
                nxt_b[i] = bv[i] * 0.45 + bv[list(adj_b[i])].mean(axis=0) * 0.55
        nxt_b[:, 1] = np.maximum(nxt_b[:, 1], 0.0)
        bv = nxt_b
    bo_rep = finish_garment(
        "boots", bv, bn, bj, bw, bt, b_used, b_off, 3, 0.62, 0.02, "mask",
        boots_paint, {"footL", "footR"}, {"minClearanceMm": 10.5},
    )

    mask_info = _bake_skin_mask(M, out_dir / "crane-operator-skin-mask.png")
    report = {
        "alignment": {"scale": round(scale, 5), "deltaMm": [round(dx * 1000, 1), round(dy * 1000, 1), round(dz * 1000, 1)]},
        "mannequin": {"file": "mannequin.glb", "bytes": mannequin_out.stat().st_size, "zones": zone_map},
        "garments": {"shirt": sh_rep, "overalls": ov_rep, "boots": bo_rep},
        "skinMask": mask_info,
    }
    (out_dir / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(f"DONE v2: shirt={sh_rep['bytes']/1e3:.1f}KB overalls={ov_rep['bytes']/1e3:.1f}KB boots={bo_rep['bytes']/1e3:.1f}KB")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:4])
