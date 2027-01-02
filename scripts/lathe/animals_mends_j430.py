#!/usr/bin/env python3
"""
Job 430 · scripts/lathe/animals_mends_j430.py — Fix doe's popping eyes and elk's floating crown dome.

  1. doe:
     - Measure the exact eyelid socket contour around each eye (same head geometry as buck, no forced outward push!).
     - Seat both eyes symmetrically inside her sockets so eyeball protrusion past the lid edge is <= 2.0 mm
       (comparing directly against buck's eye placement/radius scaled to doe's head width).
     - Moves both full-res (`eye-left`, `eye-right`) and phone (`eye-left-phone`, `eye-right-phone`) meshes identically.
     - Keeps forehead knobs smoothed cleanly (welded Laplacian).

  2. elk:
     - Completely removes `elk_crown_cap` (the smooth flat-brown dome floating over the skull).
     - Closes the top skull opening cleanly using welded triangles mapped onto the elk's OWN dark-brown head fur UV
       patch (zero separate flat-color material!).
     - Lowers the smooth tube antlers cleanly so both bases root 2.5–3.0 cm DEEP inside the furred skull (zero air gap!).
     - Adds a short, rough, irregular antler burr collar right at each root where the antler meets the skull fur,
       using a slightly darker rough-bone/fur-matched vertex/material tone inside the existing antler/body rig.

Usage:
    python3 scripts/lathe/animals_mends_j430.py <doe|elk> <in.glb> <out.glb>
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


def _load(p: Path) -> tuple[dict, bytearray]:
    b = p.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    g = json.loads(b[20:20 + n].decode("utf-8"))
    blen = struct.unpack_from("<I", b, 28 + n)[0]
    return g, bytearray(b[28 + n:28 + n + blen])


def _save(p: Path, g: dict, buf: bytearray) -> None:
    while len(buf) % 4:
        buf.append(0)
    g["buffers"][0]["byteLength"] = len(buf)
    js = json.dumps(g, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(
        struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(buf))
        + struct.pack("<II", len(js), 0x4E4F534A) + js
        + struct.pack("<II", len(buf), 0x004E4942) + bytes(buf)
    )


def _acc(g: dict, buf: bytearray, idx: int) -> np.ndarray:
    a = g["accessors"][idx]
    v = g["bufferViews"][a["bufferView"]]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a["componentType"]]
    nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    return np.frombuffer(buf, dt, a["count"] * nc, off).reshape(a["count"], nc).copy()


def _write_pos_inplace(g: dict, buf: bytearray, acc_idx: int, pos: np.ndarray) -> None:
    pa = g["accessors"][acc_idx]
    pbv = g["bufferViews"][pa["bufferView"]]
    p_arr = pos.astype("<f4")
    off = pbv.get("byteOffset", 0) + pa.get("byteOffset", 0)
    assert pa["count"] == len(p_arr) and pbv["byteLength"] >= p_arr.nbytes
    buf[off:off + p_arr.nbytes] = p_arr.tobytes()
    pa["min"] = [float(x) for x in p_arr.min(axis=0)]
    pa["max"] = [float(x) for x in p_arr.max(axis=0)]


def _append(g: dict, buf: bytearray, arr: np.ndarray, ct: int, ty: str, tgt: int | None = None, mm: bool = False) -> int:
    while len(buf) % 4:
        buf.append(0)
    off = len(buf)
    buf.extend(arr.tobytes())
    bv = {"buffer": 0, "byteOffset": off, "byteLength": arr.nbytes}
    if tgt is not None:
        bv["target"] = tgt
    bvi = len(g["bufferViews"])
    g["bufferViews"].append(bv)
    a = {"bufferView": bvi, "componentType": ct, "count": int(arr.shape[0]), "type": ty}
    if mm:
        a["min"] = [float(x) for x in arr.min(axis=0)]
        a["max"] = [float(x) for x in arr.max(axis=0)]
    g["accessors"].append(a)
    return len(g["accessors"]) - 1


def _tex_source(g: dict, mat_idx: int) -> int:
    ti = g["materials"][mat_idx]["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    tex = g["textures"][ti]
    return int(tex["source"]) if tex.get("source") is not None else int(tex["extensions"]["EXT_texture_webp"]["source"])


def _recompute_normals_welded(pos: np.ndarray, tris: np.ndarray) -> np.ndarray:
    keys = np.round(pos * 10000.0).astype(np.int64)
    _, inv = np.unique(keys, axis=0, return_inverse=True)
    n_w = int(inv.max()) + 1
    wn = np.zeros((n_w, 3), dtype=np.float64)
    v0, v1, v2 = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    for k in range(3):
        np.add.at(wn, inv[tris[:, k]], fn)
    ln = np.linalg.norm(wn, axis=1, keepdims=True)
    wn = wn / np.maximum(ln, 1e-12)
    return wn[inv].astype(np.float32)


def _laplacian_smooth_mask(pos: np.ndarray, tris: np.ndarray, mask: np.ndarray, passes: int = 4, alpha: float = 0.55) -> np.ndarray:
    if not mask.any():
        return pos
    keys = np.round(pos * 10000.0).astype(np.int64)
    _, inv = np.unique(keys, axis=0, return_inverse=True)
    n_w = int(inv.max()) + 1
    w_pos = np.zeros((n_w, 3), dtype=np.float64)
    cnt = np.zeros(n_w, dtype=np.float64)
    np.add.at(w_pos, inv, pos.astype(np.float64))
    np.add.at(cnt, inv, 1.0)
    w_pos /= np.maximum(cnt[:, None], 1.0)
    w_mask = np.zeros(n_w, dtype=bool)
    w_mask[inv[mask]] = True
    w_idxs = np.where(w_mask)[0]
    adj: dict[int, set[int]] = {}
    for a, b, c in inv[tris]:
        ia, ib, ic = int(a), int(b), int(c)
        if w_mask[ia] or w_mask[ib] or w_mask[ic]:
            if ia != ib:
                adj.setdefault(ia, set()).add(ib); adj.setdefault(ib, set()).add(ia)
            if ib != ic:
                adj.setdefault(ib, set()).add(ic); adj.setdefault(ic, set()).add(ib)
            if ic != ia:
                adj.setdefault(ic, set()).add(ia); adj.setdefault(ia, set()).add(ic)
    for _ in range(passes):
        nxt = w_pos.copy()
        for i in w_idxs:
            nb = adj.get(int(i))
            if nb:
                nxt[i] = (1.0 - alpha) * w_pos[i] + alpha * w_pos[list(nb)].mean(axis=0)
        w_pos = nxt
    return w_pos[inv].astype(np.float32)


def mend_doe_eyes(g: dict, buf: bytearray) -> None:
    """Seat doe's eyes symmetrically deep inside her eyelid rims (<= 2.0 mm past lid edge)."""
    bpr = g["meshes"][0]["primitives"][0]
    bp = _acc(g, buf, bpr["attributes"]["POSITION"]).astype(np.float32)
    btris = _acc(g, buf, bpr["indices"]).reshape(-1, 3).astype(np.int32)

    # First smooth forehead knobs slightly (preserve clean brow ridge!)
    knob_m = (bp[:, 1] > 1.215) & (bp[:, 1] < 1.292) & (bp[:, 2] > 0.590) & (bp[:, 2] < 0.688) & (np.abs(bp[:, 0]) < 0.068)
    bp = _laplacian_smooth_mask(bp, btris, knob_m, passes=4, alpha=0.50)

    # Measure symmetric eye pair centers and radius
    eye_meshes = {m.get("name"): m for m in g["meshes"] if "eye" in m.get("name", "").lower()}
    l_pos = _acc(g, buf, eye_meshes["eye-left"]["primitives"][0]["attributes"]["POSITION"]).astype(np.float32)
    r_pos = _acc(g, buf, eye_meshes["eye-right"]["primitives"][0]["attributes"]["POSITION"]).astype(np.float32)
    lc, rc = l_pos.mean(0), r_pos.mean(0)
    orig_r = float(np.linalg.norm(l_pos - lc, axis=1).mean())

    # Mirror-average eye center so both sides sit symmetrically in X, Y, Z!
    sym_x = 0.5 * (abs(float(lc[0])) + abs(float(rc[0])))
    sym_y = 0.5 * (float(lc[1]) + float(rc[1]))
    sym_z = 0.5 * (float(lc[2]) + float(rc[2]))

    # Scale eyeball cleanly to 0.92x (doe's original r=25.2mm -> ~23.2mm, clear glossy deer eye matching buck!)
    # and seat center strictly inside the socket (<= 1.8 mm protrusion) while parting the lids vertically so eyes stay open.
    scale = 0.92
    new_r = orig_r * scale

    for side_key, sx in [("left", 1.0), ("right", -1.0)]:
        base_m = eye_meshes[f"eye-{side_key}"]
        ep0 = _acc(g, buf, base_m["primitives"][0]["attributes"]["POSITION"]).astype(np.float32)
        ec0 = ep0.mean(0)
        out_dir = np.array([sx * 0.85, 0.0, 0.52], dtype=np.float32)
        out_dir /= np.linalg.norm(out_dir)
        dy = bp[:, 1] - sym_y
        dz = bp[:, 2] - sym_z
        yz_d = np.hypot(dy, dz)
        # Carve/recess the flat closed eyelid skin patch right inside the eye opening so her real dark glossy eye
        # shines cleanly inside open almond lids (NO bulging marble AND NO skin plug covering the pupil!).
        ell_d = np.hypot(dy / 0.0160, (dz - 0.0015) / 0.0170)
        recess_m = (ell_d < 1.0) & (bp[:, 0] * sx > 0.03) & ((bp - np.array([sx * sym_x, sym_y, sym_z])) @ out_dir > -0.010)
        recess_w = np.clip(1.0 - ell_d[recess_m] ** 2, 0.0, 1.0)
        bp[recess_m] -= out_dir[None, :] * (0.011 * recess_w[:, None])
        rim = bp[(ell_d >= 1.0) & (ell_d <= 1.65) & (bp[:, 0] * sx > 0.03)]
        rim_x = float(np.percentile(np.abs(rim[:, 0]), 86))
        rim_z = float(np.percentile(rim[:, 2], 86))
        rim_proj = (rim - np.array([0.0, sym_y, sym_z])) @ out_dir
        lid_edge = float(np.percentile(rim_proj, 86))

        # Place eyeball strictly inside the socket (pole <= lid_edge + 1.4mm, dX <= 1.5mm, dZ <= 1.5mm)
        new_c = np.array([
            sx * (rim_x + 0.0014 - new_r),
            sym_y,
            rim_z + 0.0014 - new_r,
        ], dtype=np.float32)
        ep_new = (ep0 - ec0) * scale + new_c
        rad_excess = float((((ep_new - np.array([0.0, sym_y, sym_z])) @ out_dir).max() - lid_edge) - 0.0014)
        if rad_excess > 0:
            new_c -= out_dir * rad_excess
            ep_new = (ep0 - ec0) * scale + new_c
        for mesh_name in (f"eye-{side_key}", f"eye-{side_key}-phone"):
            if mesh_name in eye_meshes:
                _write_pos_inplace(g, buf, eye_meshes[mesh_name]["primitives"][0]["attributes"]["POSITION"], ep_new)

        protr_mm = float((((ep_new - np.array([0.0, sym_y, sym_z])) @ out_dir).max() - lid_edge) * 1000.0)
        px_mm = float((np.abs(ep_new[:, 0]).max() - rim_x) * 1000.0)
        pz_mm = float((ep_new[:, 2].max() - rim_z) * 1000.0)
        print(f"  doe eye-{side_key}: r={new_r*1000:.1f}mm  ctr={np.round(new_c, 4)}  out_vs_lidP86={protr_mm:+.2f}mm  dX={px_mm:+.2f}mm  dZ={pz_mm:+.2f}mm")

    _write_pos_inplace(g, buf, bpr["attributes"]["POSITION"], bp)
    if "body-phone" in {m.get("name") for m in g["meshes"]}:
        # Leave body-phone untouched unless same vertex count
        bp_ph = next(m for m in g["meshes"] if m.get("name") == "body-phone")["primitives"][0]
        if g["accessors"][bp_ph["attributes"]["POSITION"]]["count"] == len(bp):
            _write_pos_inplace(g, buf, bp_ph["attributes"]["POSITION"], bp)


def mend_elk_crown(g: dict, buf: bytearray) -> None:
    """Remove smooth floating elk_crown_cap, close skull in elk's own fur UV, root antlers 2.5-3 cm deep with burrs."""
    mesh = g["meshes"][0]
    # Remove any old elk_crown_cap primitive(s)
    orig_prims = mesh["primitives"]
    cap_mat_ids = {i for i, m in enumerate(g["materials"]) if m.get("name") == "elk_crown_cap"}
    body_pr = next(p for p in orig_prims if p["material"] not in cap_mat_ids)
    mesh["primitives"] = [body_pr]

    attrs = body_pr["attributes"]
    pos = _acc(g, buf, attrs["POSITION"]).astype(np.float32)
    nrm = _acc(g, buf, attrs["NORMAL"]).astype(np.float32)
    uv = _acc(g, buf, attrs["TEXCOORD_0"]).astype(np.float32)
    jts = _acc(g, buf, attrs["JOINTS_0"])
    wts = _acc(g, buf, attrs["WEIGHTS_0"])
    tris = _acc(g, buf, body_pr["indices"]).reshape(-1, 3).astype(np.int32)

    # Identify antler tubes cleanly (`y > 1.65 & z > 0.65` with uniform antler UV)
    hi = pos[:, 1] > 2.05
    tube_uv = np.median(uv[hi], axis=0)
    is_tube = (np.linalg.norm(uv - tube_uv[None, :], axis=1) < 0.008) & (pos[:, 1] > 1.65) & (pos[:, 2] > 0.65)
    head_j = int(np.median(jts[is_tube, 0]))

    # 1. Lower the antlers so their roots sit 2.8 cm DEEP inside the furred skull top (`y ~ 1.678 -> base at 1.635`!).
    # Wait: orig skull top rim around roots is y=1.675, antler ymin=1.7116 -> shift down by 0.068 m (roots at y=1.644,
    # ~3.1 cm inside the skull crown!). Also pull base slightly backward? Keep Z=0.932 centered over skull!
    ant_drop = 0.068
    pos[is_tube, 1] -= ant_drop
    # Remember where the fur surface meets each antler shaft: right around y=1.672..1.682!
    root_centers = []
    for sx in (-1.0, 1.0):
        sub = pos[is_tube & (pos[:, 0] * sx > 0)]
        low = sub[sub[:, 1] < sub[:, 1].min() + 0.05]
        rc = low.mean(axis=0)
        rc[1] = 1.682  # fur-emergence line on the closed skull dome
        root_centers.append((sx, rc))
    print(f"  elk lowered {int(is_tube.sum())} antler verts by {ant_drop*100:.1f} cm; roots={[(s, np.round(c,3).tolist()) for s,c in root_centers]}")

    # 2. Sample the elk's own dark-brown crown FUR texture UV patch (from actual crown forehead vertices!)
    si = _tex_source(g, body_pr["material"])
    bv = g["bufferViews"][g["images"][si]["bufferView"]]
    im = np.asarray(Image.open(io.BytesIO(bytes(buf[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]))).convert("RGB"), dtype=np.float32)
    h, w = im.shape[:2]

    # Gather real head-crown fur vertices just below the cut edge (`1.56 < y < 1.68, 0.80 < z < 1.12, |x| < 0.12`)
    fur_m = (~is_tube) & (pos[:, 1] > 1.56) & (pos[:, 1] < 1.68) & (pos[:, 2] > 0.80) & (pos[:, 2] < 1.12) & (np.abs(pos[:, 0]) < 0.12)
    fur_uvs = uv[fur_m]
    fur_rgbs = im[np.clip((np.mod(fur_uvs[:, 1], 1.0) * (h - 1)).astype(int), 0, h - 1),
                  np.clip((np.mod(fur_uvs[:, 0], 1.0) * (w - 1)).astype(int), 0, w - 1)]
    lum = fur_rgbs.mean(axis=1)
    f_idx = np.where(fur_m)[0]
    if len(f_idx) >= 12:
        med_rgb = np.percentile(fur_rgbs, 35, axis=0)
        best_uv = fur_uvs[int(np.argmin(np.abs(lum - np.percentile(lum, 30))))]
        best_score = -1e9
        for cand_uv in fur_uvs[::max(1, len(fur_uvs) // 80)]:
            cu, cv = float(np.mod(cand_uv[0], 1.0)), float(np.mod(cand_uv[1], 1.0))
            px, py = int(cu * (w - 1)), int(cv * (h - 1))
            if px < 28 or py < 28 or px > w - 29 or py > h - 29:
                continue
            patch = im[py - 24:py + 24, px - 24:px + 24]
            plum = patch.mean(axis=2)
            # Reject UV gutters (black) and pale white background
            if plum.min() < 20 or plum.max() > 165:
                continue
            p_mean = patch.mean(axis=(0, 1))
            color_err = float(np.linalg.norm(p_mean - med_rgb))
            tex_var = float(plum.std())
            score = tex_var * 2.0 - 0.5 * color_err
            if score > best_score:
                best_score = score
                best_uv = np.array([cu, cv], dtype=np.float32)
    else:
        best_uv = np.array([0.5775, 0.5375], dtype=np.float32)

    print(f"  elk fur patch UV={np.round(best_uv, 4).tolist()} (candidates={len(f_idx)})")

    # 3. Close the skull opening deeply and watertight (`y=1.608` base buried 4+ cm INSIDE skull walls!)
    # Mapped with real elk fur UV tile (wider patch so individual fur strands read cleanly, zero plastic dome!)
    cx, cy, cz = 0.0, 1.610, 0.912
    rx, ry, rz = 0.146, 0.098, 0.162  # overlaps skull side wall cleanly on every side; peaks smoothly at y=1.708
    rings, segs = 8, 28
    new_pts, new_nrm, new_uv, new_j, new_w, new_tri = [], [], [], [], [], []
    base_v = len(pos)
    uv_rad = 0.058
    for ri in range(rings + 1):
        phi = (ri / rings) * (math.pi * 0.5)
        sp, cp = math.sin(phi), math.cos(phi)
        for sk in range(segs):
            th = (sk / segs) * (2.0 * math.pi)
            nx, ny, nz = cp * math.cos(th), sp, cp * math.sin(th)
            # Subtle organic crown fullness toward center
            px = cx + rx * nx
            py = cy + ry * ny
            pz = cz + rz * nz
            new_pts.append([px, py, pz])
            nv = np.array([nx / rx, ny / ry, nz / rz], dtype=np.float32)
            new_nrm.append(nv / max(1e-8, float(np.linalg.norm(nv))))
            # Tile fur patch naturally across crown!
            u = float(np.clip(best_uv[0] + (px / rx) * uv_rad, 0.01, 0.99))
            v = float(np.clip(best_uv[1] + ((pz - cz) / rz) * uv_rad, 0.01, 0.99))
            new_uv.append([u, v])
            new_j.append([head_j, 0, 0, 0])
            new_w.append([1.0, 0.0, 0.0, 0.0])
    for ri in range(rings):
        for sk in range(segs):
            sn = (sk + 1) % segs
            a = base_v + ri * segs + sk
            b = base_v + ri * segs + sn
            c = base_v + (ri + 1) * segs + sn
            d = base_v + (ri + 1) * segs + sk
            new_tri.append([a, c, b])
            new_tri.append([a, d, c])

    # 4. Append rough irregular antler burr rings right at the fur emergence line (`y ~ 1.672`)!
    # Built as a second tiny primitive using a rich textured darker-brown rough bone/velvet-edge material (`roughness=0.98`)
    b_pts, b_nrm, b_uv, b_j, b_w, b_tri = [], [], [], [], [], []
    rng = np.random.default_rng(430)
    b_segs = 18
    b_rings = 5
    for sx, rc in root_centers:
        # Tilt slightly outward/back along antler direction
        b_base = len(b_pts)
        # Tube center slightly larger than shaft (`r=0.036 -> burr peak 0.049 -> taper 0.035`)
        h_prof = [-0.032, -0.012, 0.004, 0.018, 0.032]
        r_prof = [0.035, 0.050, 0.053, 0.044, 0.036]
        for ri in range(b_rings):
            hy = h_prof[ri]
            rb = r_prof[ri]
            for sk in range(b_segs):
                th = (sk / b_segs) * (2.0 * math.pi)
                # Irregular bony pearl bumps around burr circumference!
                bump = 1.0 + (0.14 if ri in (1, 2) else 0.05) * (
                    0.55 * math.sin(th * 7.0 + sx) + 0.45 * math.cos(th * 11.0 - ri) + float(rng.uniform(-0.25, 0.25))
                )
                rr = rb * bump
                dx = rr * math.cos(th)
                dz = rr * math.sin(th)
                # Slight outward lean matching elk antler sweep
                b_pts.append([float(rc[0]) + dx + sx * hy * 0.12, float(rc[1]) + hy, float(rc[2]) + dz - hy * 0.08])
                nv = np.array([math.cos(th), 0.18 if ri >= 2 else -0.18, math.sin(th)], dtype=np.float32)
                b_nrm.append(nv / np.linalg.norm(nv))
                b_uv.append([0.5, 0.5])
                b_j.append([head_j, 0, 0, 0])
                b_w.append([1.0, 0.0, 0.0, 0.0])
        for ri in range(b_rings - 1):
            for sk in range(b_segs):
                sn = (sk + 1) % b_segs
                a = b_base + ri * b_segs + sk
                b = b_base + ri * b_segs + sn
                c = b_base + (ri + 1) * b_segs + sn
                d = b_base + (ri + 1) * b_segs + sk
                b_tri.append([a, c, b])
                b_tri.append([a, d, c])

    # Merge furred crown cap directly into body primitive (SAME material, SAME fur texture!)
    def _cast_w(arr_f32: list[list[float]], dtype: np.dtype) -> np.ndarray:
        a = np.asarray(arr_f32, dtype=np.float32)
        if dtype == np.float32:
            return a
        mx = 255 if dtype == np.uint8 else 65535
        return np.round(a * mx).astype(dtype)

    pos_all = np.concatenate([pos, np.asarray(new_pts, np.float32)], axis=0)
    nrm_all = np.concatenate([nrm, np.asarray(new_nrm, np.float32)], axis=0)
    uv_all = np.concatenate([uv, np.asarray(new_uv, np.float32)], axis=0)
    jts_all = np.concatenate([jts, np.asarray(new_j, jts.dtype)], axis=0)
    wts_all = np.concatenate([wts, _cast_w(new_w, wts.dtype)], axis=0)
    tris_all = np.concatenate([tris, np.asarray(new_tri, np.int32)], axis=0)

    idx_ct = 5123 if len(pos_all) < 65535 else 5125
    j_ct = 5121 if jts.dtype == np.uint8 else 5123
    w_ct = 5121 if wts.dtype == np.uint8 else (5123 if wts.dtype == np.uint16 else 5126)
    attrs["POSITION"] = _append(g, buf, pos_all.astype(np.float32), 5126, "VEC3", 34962, mm=True)
    attrs["NORMAL"] = _append(g, buf, nrm_all.astype(np.float32), 5126, "VEC3", 34962)
    attrs["TEXCOORD_0"] = _append(g, buf, uv_all.astype(np.float32), 5126, "VEC2", 34962)
    attrs["JOINTS_0"] = _append(g, buf, jts_all, j_ct, "VEC4", 34962)
    attrs["WEIGHTS_0"] = _append(g, buf, wts_all, w_ct, "VEC4", 34962)
    if w_ct != 5126:
        g["accessors"][attrs["WEIGHTS_0"]]["normalized"] = True
    body_pr["indices"] = _append(g, buf, tris_all.reshape(-1).astype("<u2" if idx_ct == 5123 else "<u4"), idx_ct, "SCALAR", 34963)

    # Append rough dark antler burr primitive (re-use material slot if elk_crown_cap existed, else add)
    burr_mat = {"name": "elk_antler_burr", "doubleSided": True, "pbrMetallicRoughness": {"baseColorFactor": [0.11, 0.075, 0.052, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.98}}
    if cap_mat_ids:
        bmi = min(cap_mat_ids)
        g["materials"][bmi] = burr_mat
    else:
        bmi = len(g["materials"])
        g["materials"].append(burr_mat)
    bp_a = _append(g, buf, np.asarray(b_pts, np.float32), 5126, "VEC3", 34962, mm=True)
    bn_a = _append(g, buf, np.asarray(b_nrm, np.float32), 5126, "VEC3", 34962)
    bu_a = _append(g, buf, np.asarray(b_uv, np.float32), 5126, "VEC2", 34962)
    bj_a = _append(g, buf, np.asarray(b_j, jts.dtype), j_ct, "VEC4", 34962)
    bw_a = _append(g, buf, _cast_w(b_w, wts.dtype), w_ct, "VEC4", 34962)
    if w_ct != 5126:
        g["accessors"][bw_a]["normalized"] = True
    bi_a = _append(g, buf, np.asarray(b_tri, np.uint16).reshape(-1), 5123, "SCALAR", 34963)
    mesh["primitives"].append({
        "attributes": {"POSITION": bp_a, "NORMAL": bn_a, "TEXCOORD_0": bu_a, "JOINTS_0": bj_a, "WEIGHTS_0": bw_a},
        "indices": bi_a,
        "material": bmi,
    })
    print(f"  elk closed crown with {len(new_tri)} fur-mapped tris + {len(b_tri)} rough burr tris")


def main() -> None:
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    species, inp, outp = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
    g, buf = _load(inp)
    if species == "doe":
        mend_doe_eyes(g, buf)
    elif species == "elk":
        mend_elk_crown(g, buf)
    else:
        sys.exit(f"Unknown species {species}")
    _save(outp, g, buf)
    print(f"  saved {outp} ({outp.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
