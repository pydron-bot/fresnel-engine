#!/usr/bin/env python3
"""
Job 424 · scripts/lathe/antlers.py — Clean tube-antler replacement for carved deer (`buck`, `elk`, `moose`).

Per `1d09baffd`: when Bloodlathe carving clumps antlers, merges diagonal tines, or leaves a central
crown fin, strip ONLY the carved antler triangles above the skull/ear envelope and attach symmetric
tapering Catmull-Rom bent tubes (and palmated blades for `moose`) directly to the `Head` bone.

Preserves:
  - Single material, existing WebP/JPEG atlas (samples real antler bone-ivory UV from the carved rack!),
    zero extra draw calls, zero new shaders.
  - Exact vertex layout: POSITION, NORMAL, TEXCOORD_0, JOINTS_0, WEIGHTS_0.
  - All skeleton joints & animations (including `animal-face.py`'s `Face_*` clips!).

Usage:
    python3 scripts/lathe/antlers.py <species: buck|elk|moose> <in.glb> <out.glb> [--from-pedicles]

Without --from-pedicles: strips carved antler triangles above the skull/ear envelope and attaches symmetric tubes.
With --from-pedicles: attaches clean symmetric tubes straight into measured pedicle stumps on antlerless heads
(zero skull stripping, no dome/plate/burr ring; supports moose palmated blades).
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


def _load_glb(path: Path) -> tuple[dict, bytes]:
    b = path.read_bytes()
    jlen = struct.unpack_from("<I", b, 12)[0]
    g = json.loads(b[20:20 + jlen].decode("utf-8"))
    blen = struct.unpack_from("<I", b, 28 + jlen)[0]
    return g, b[28 + jlen:28 + jlen + blen]


def _save_glb(path: Path, g: dict, buf: bytes) -> None:
    js = json.dumps(g, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    buf = buf + b"\x00" * (-len(buf) % 4)
    g["buffers"][0]["byteLength"] = len(buf)
    # Re-encode in case byteLength string length changed
    js = json.dumps(g, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(buf)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(
        struct.pack("<III", 0x46546C67, 2, total)
        + struct.pack("<II", len(js), 0x4E4F534A) + js
        + struct.pack("<II", len(buf), 0x004E4942) + buf
    )


def _acc_read(g: dict, buf: bytes, idx: int) -> tuple[np.ndarray, dict]:
    a = g["accessors"][idx]
    v = g["bufferViews"][a["bufferView"]]
    dt_map = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8, 5120: np.int8, 5122: np.int16}
    nc_map = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
    dt = np.dtype(dt_map[a["componentType"]])
    nc = nc_map[a["type"]]
    off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = v.get("byteStride") or dt.itemsize * nc
    cnt = a["count"]
    raw = np.frombuffer(buf, dtype=dt, count=(cnt - 1) * stride // dt.itemsize + nc, offset=off)
    arr = np.lib.stride_tricks.as_strided(raw, shape=(cnt, nc), strides=(stride, dt.itemsize)).copy()
    return arr, a


def _sample_antler_uv(g: dict, buf: bytes, pos: np.ndarray, uv: np.ndarray) -> np.ndarray:
    """Find a clean bright ivory-tan antler UV pixel directly inside the existing atlas."""
    mat = g["materials"][0]
    ti = mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    tex = g["textures"][ti]
    si = tex.get("source")
    if si is None:
        si = tex["extensions"]["EXT_texture_webp"]["source"]
    bv = g["bufferViews"][g["images"][si]["bufferView"]]
    o = bv.get("byteOffset", 0)
    im = np.asarray(Image.open(io.BytesIO(buf[o:o + bv["byteLength"]])).convert("RGB"), dtype=np.float32)
    h, w = im.shape[:2]
    m = pos[:, 1] > pos[:, 1].max() - 0.16
    if not m.any():
        return np.array([0.5, 0.5], dtype=np.float32)
    us = np.clip((uv[m, 0] * w).astype(int), 0, w - 1)
    vs = np.clip((uv[m, 1] * h).astype(int), 0, h - 1)
    cols = im[vs, us]
    lum = cols.mean(axis=1)
    # Pick near the 52nd percentile (warm tan-brown antler shaft matching drawings, not pale highlight)
    target = np.percentile(lum, 52)
    pick = int(np.argmin(np.abs(lum - target)))
    return uv[m][pick].astype(np.float32)


def _catmull_rom(pts: np.ndarray, samples_per_seg: int = 5) -> np.ndarray:
    pts = np.asarray(pts, dtype=np.float64)
    n = len(pts)
    if n < 2:
        return pts
    pad = np.vstack([2 * pts[0] - pts[1], pts, 2 * pts[-1] - pts[-2]])
    out = []
    for i in range(n - 1):
        p0, p1, p2, p3 = pad[i], pad[i + 1], pad[i + 2], pad[i + 3]
        steps = samples_per_seg if i < n - 2 else samples_per_seg + 1
        for k in range(steps):
            t = k / samples_per_seg
            t2, t3 = t * t, t * t * t
            out.append(0.5 * (
                (2 * p1)
                + (-p0 + p2) * t
                + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
            ))
    return np.asarray(out, dtype=np.float64)


def _add_tube(
    pos_l: list, nrm_l: list, uv_l: list, idx_l: list, vbase: int,
    ctrl_pts: list[tuple[float, float, float]],
    r_start: float, r_end: float, uv_pt: np.ndarray,
    segs: int = 8, sps: int = 5, flatten_x: float = 1.0,
) -> int:
    c = _catmull_rom(np.asarray(ctrl_pts, dtype=np.float64), samples_per_seg=sps)
    m = len(c)
    tans = np.zeros_like(c)
    tans[0] = c[1] - c[0]
    tans[-1] = c[-1] - c[-2]
    if m > 2:
        tans[1:-1] = c[2:] - c[:-2]
    tans /= np.maximum(np.linalg.norm(tans, axis=1, keepdims=True), 1e-9)

    ref = np.array([0.0, 0.0, 1.0])
    if abs(np.dot(tans[0], ref)) > 0.9:
        ref = np.array([1.0, 0.0, 0.0])
    n_vec = np.cross(tans[0], ref)
    n_vec /= np.linalg.norm(n_vec)

    pos = []
    nrm = []
    uvs = []
    tris = []
    for i in range(m):
        if i > 0:
            # Parallel transport frame (no twist glitches!)
            axis = np.cross(tans[i - 1], tans[i])
            sa = np.linalg.norm(axis)
            if sa > 1e-7:
                axis /= sa
                ang = math.acos(float(np.clip(np.dot(tans[i - 1], tans[i]), -1.0, 1.0)))
                K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
                R = np.eye(3) + math.sin(ang) * K + (1.0 - math.cos(ang)) * (K @ K)
                n_vec = R @ n_vec
                n_vec -= tans[i] * np.dot(n_vec, tans[i])
                n_vec /= max(np.linalg.norm(n_vec), 1e-9)
        b_vec = np.cross(tans[i], n_vec)
        f = i / max(1, m - 1)
        # Smooth organic taper with slight pedicle burr flare right at root
        burr = 1.0 + 0.16 * max(0.0, 1.0 - f / 0.10) if r_start > 0.012 else 1.0
        r = (r_start * (1.0 - f) + r_end * f) * burr
        for j in range(segs):
            a = 2.0 * math.pi * (j / segs)
            d = math.cos(a) * n_vec + math.sin(a) * b_vec
            d_scaled = d * np.array([flatten_x, 1.0, 1.0])
            pos.append(c[i] + d_scaled * r)
            dn = d / max(np.linalg.norm(d), 1e-9)
            nrm.append(dn)
            uvs.append(uv_pt)
    for i in range(m - 1):
        for j in range(segs):
            jn = (j + 1) % segs
            a = vbase + i * segs + j
            b = vbase + i * segs + jn
            cc = vbase + (i + 1) * segs + j
            dd = vbase + (i + 1) * segs + jn
            tris.append([a, b, dd])
            tris.append([a, dd, cc])
    # Pointed tip cap
    tip_i = vbase + m * segs
    pos.append(c[-1] + tans[-1] * max(0.004, r_end * 1.4))
    nrm.append(tans[-1])
    uvs.append(uv_pt)
    last_ring = vbase + (m - 1) * segs
    for j in range(segs):
        jn = (j + 1) % segs
        tris.append([last_ring + j, last_ring + jn, tip_i])

    pos_l.append(np.asarray(pos, dtype=np.float32))
    nrm_l.append(np.asarray(nrm, dtype=np.float32))
    uv_l.append(np.asarray(uvs, dtype=np.float32))
    idx_l.append(np.asarray(tris, dtype=np.int32))
    return tip_i + 1


def _mirror_x(pts: list[tuple[float, float, float]]) -> list[tuple[float, float, float]]:
    return [(-x, y, z) for (x, y, z) in pts]


def _spec_antlers(species: str) -> tuple[callable, list[tuple[list, float, float, float]]]:
    """Return (strip_vertex_mask_fn, [(ctrl_pts_right_side, r0, r1, flatten_x), ...]).
    Mirroring X automatically generates the exact symmetric left antler!
    """
    if species == "buck":
        # Strip central crown fin (|x|<0.088, y>1.31) + outer carved antler branches (y>1.36)
        # Ears sit safely below y=1.35 & |x|>0.09, z<0.66
        def strip(p):
            x, y, z = p[:, 0], p[:, 1], p[:, 2]
            return (y > 1.375) | ((y > 1.305) & (np.abs(x) < 0.092) & (z > 0.56)) | ((y > 1.335) & (z > 0.64))

        # Classic white-tailed buck: sweeps outward, back, then curls forward in a crisp basket!
        # Pedicles sit right on skull top (~ +-0.042, 1.295, 0.655)
        branches = [
            # Main beam
            ([(0.042, 1.292, 0.655), (0.095, 1.375, 0.610), (0.195, 1.445, 0.565),
              (0.268, 1.475, 0.600), (0.260, 1.460, 0.705), (0.205, 1.445, 0.785)], 0.022, 0.005, 1.0),
            # Brow tine (G1, near base curving forward/up)
            ([(0.085, 1.365, 0.618), (0.088, 1.422, 0.642), (0.080, 1.475, 0.665)], 0.012, 0.0035, 1.0),
            # G2 tine (tallest middle upright curving slightly forward)
            ([(0.185, 1.438, 0.568), (0.182, 1.525, 0.580), (0.165, 1.595, 0.605)], 0.014, 0.0035, 1.0),
            # G3 tine (outer curve upright)
            ([(0.264, 1.472, 0.625), (0.268, 1.545, 0.642), (0.245, 1.600, 0.672)], 0.013, 0.0035, 1.0),
            # G4 tine (smaller forward point)
            ([(0.248, 1.458, 0.720), (0.246, 1.512, 0.735), (0.228, 1.548, 0.758)], 0.010, 0.003, 1.0),
        ]
        return strip, branches

    if species == "elk":
        # Strip ALL carved elk antler stubs above skull/ears while leaving mane & ears intact
        # (ears sit below y=1.81 & z<0.90; remnant forward antler base sat at y=1.79..1.84, z>0.90)
        def strip(p):
            x, y, z = p[:, 0], p[:, 1], p[:, 2]
            return (y > 1.830) | ((y > 1.745) & (np.abs(x) < 0.130) & (z > 0.84)) | ((y > 1.760) & (z > 0.89))

        # Majestic 6-point Rocky Mountain bull elk: stout sweeping backward beams!
        # Pedicles sit right on skull top (~ +-0.055, 1.735, 0.94)
        branches = [
            # Main beam sweeping wide, high, and dramatically backward over shoulders!
            ([(0.055, 1.730, 0.940), (0.115, 1.835, 0.910), (0.235, 1.945, 0.805),
              (0.355, 2.020, 0.635), (0.415, 2.085, 0.455), (0.400, 2.150, 0.305)], 0.034, 0.007, 1.0),
            # Brow tine (G1, shooting far forward over forehead)
            ([(0.100, 1.810, 0.922), (0.145, 1.895, 1.020), (0.165, 2.015, 1.090)], 0.019, 0.005, 1.0),
            # Bez tine (G2, rising closely behind G1)
            ([(0.145, 1.868, 0.878), (0.205, 1.975, 0.955), (0.220, 2.100, 0.985)], 0.020, 0.005, 1.0),
            # Trez tine (G3, strong sweeping middle tine)
            ([(0.245, 1.950, 0.788), (0.310, 2.075, 0.820), (0.318, 2.210, 0.805)], 0.021, 0.005, 1.0),
            # Royal tine (G4, tall dagger rising high)
            ([(0.348, 2.018, 0.648), (0.390, 2.185, 0.665), (0.380, 2.345, 0.635)], 0.022, 0.005, 1.0),
            # Rear fork tine (G5)
            ([(0.402, 2.075, 0.485), (0.435, 2.210, 0.470), (0.420, 2.310, 0.425)], 0.017, 0.004, 1.0),
        ]
        return strip, branches

    if species == "moose":
        raise ValueError("moose requires --from-pedicles (for antlerless carved heads)")
    raise ValueError(f"Unknown species: {species}. Expected buck, elk, or moose.")


def _find_pedicle_root(pos: np.ndarray, head_mask: np.ndarray, species: str) -> tuple[float, float, float]:
    """Measure the right-side (+X) pedicle stump root on an antlerless head, shifted 3.0 cm inside the skull."""
    hp = pos[head_mask]
    z_max = float(hp[:, 2].max())
    y_max = float(hp[:, 1].max())
    z_lo = z_max - (0.48 if species == "moose" else 0.42 if species == "elk" else 0.34)
    z_hi = z_max - (0.20 if species == "moose" else 0.16 if species == "elk" else 0.13)
    x_hi = 0.115 if species != "buck" else 0.088
    cand = hp[(hp[:, 2] >= z_lo) & (hp[:, 2] <= z_hi) & (hp[:, 0] >= 0.020) & (hp[:, 0] <= x_hi)]
    if len(cand) < 12:
        cand = hp[(hp[:, 2] >= z_lo) & (hp[:, 2] <= z_hi) & (hp[:, 0] >= 0.01)]
    if len(cand) == 0:
        raise ValueError(f"Could not find pedicle stump on {species} head mesh")
    top_y = float(np.percentile(cand[:, 1], 95))
    top = cand[cand[:, 1] >= top_y - 0.035]
    rx = float(np.median(top[:, 0]))
    ry = float(np.median(top[:, 1])) - 0.030
    rz = float(np.median(top[:, 2]))
    print(f"[{species}] head z_max={z_max:.3f} y_max={y_max:.3f} -> right pedicle root=({rx:.3f}, {ry:.3f}, {rz:.3f}) (raw top_y={top_y:.3f})")
    return rx, ry, rz


def _pedicle_branches(species: str, rx: float, ry: float, rz: float):
    """Symmetric branching antler tubes rooted at (rx, ry, rz) without burr rings or dome."""
    def sh(pts):
        return [(rx + dx, ry + dy, rz + dz) for (dx, dy, dz) in pts]

    if species == "buck":
        return [
            (sh([(0, 0, 0), (0.045, 0.095, -0.028), (0.140, 0.175, -0.068),
                 (0.215, 0.215, -0.025), (0.205, 0.205, 0.082), (0.150, 0.195, 0.158)]), 0.020, 0.005, 1.0),
            (sh([(0.040, 0.085, -0.022), (0.044, 0.145, 0.012), (0.035, 0.200, 0.042)]), 0.011, 0.0035, 1.0),
            (sh([(0.132, 0.168, -0.062), (0.130, 0.258, -0.045), (0.112, 0.332, -0.015)]), 0.013, 0.0035, 1.0),
            (sh([(0.212, 0.210, -0.005), (0.215, 0.285, 0.015), (0.192, 0.340, 0.045)]), 0.012, 0.0035, 1.0),
            (sh([(0.195, 0.204, 0.095), (0.190, 0.258, 0.112), (0.170, 0.295, 0.132)]), 0.009, 0.003, 1.0),
        ]
    if species == "elk":
        return [
            (sh([(0, 0, 0), (0.060, 0.115, -0.030), (0.175, 0.230, -0.140),
                 (0.290, 0.310, -0.310), (0.345, 0.375, -0.490), (0.330, 0.435, -0.635)]), 0.031, 0.007, 1.0),
            (sh([(0.046, 0.092, -0.020), (0.092, 0.180, 0.085), (0.112, 0.295, 0.155)]), 0.017, 0.005, 1.0),
            (sh([(0.090, 0.150, -0.065), (0.148, 0.260, 0.015), (0.165, 0.382, 0.045)]), 0.018, 0.005, 1.0),
            (sh([(0.188, 0.238, -0.160), (0.250, 0.365, -0.128), (0.260, 0.495, -0.142)]), 0.019, 0.005, 1.0),
            (sh([(0.285, 0.305, -0.295), (0.325, 0.470, -0.278), (0.315, 0.625, -0.305)]), 0.020, 0.005, 1.0),
            (sh([(0.338, 0.365, -0.460), (0.370, 0.495, -0.475), (0.355, 0.595, -0.515)]), 0.015, 0.004, 1.0),
        ]
    if species == "moose":
        return [
            (sh([(0, 0, 0), (0.115, 0.055, -0.015), (0.285, 0.140, -0.045),
                 (0.455, 0.245, -0.075), (0.565, 0.335, -0.040)]), 0.042, 0.065, 0.38),
            (sh([(0.155, 0.075, -0.020), (0.240, 0.130, 0.095), (0.285, 0.210, 0.165)]), 0.024, 0.008, 0.55),
            (sh([(0.230, 0.115, -0.032), (0.315, 0.205, 0.075), (0.355, 0.310, 0.125)]), 0.026, 0.007, 0.65),
            (sh([(0.305, 0.152, -0.045), (0.385, 0.280, 0.025), (0.415, 0.405, 0.055)]), 0.026, 0.007, 0.7),
            (sh([(0.385, 0.202, -0.060), (0.465, 0.345, -0.015), (0.495, 0.465, 0.005)]), 0.026, 0.007, 0.7),
            (sh([(0.460, 0.252, -0.072), (0.545, 0.385, -0.075), (0.580, 0.490, -0.090)]), 0.024, 0.006, 0.7),
            (sh([(0.525, 0.300, -0.062), (0.610, 0.410, -0.145), (0.635, 0.485, -0.200)]), 0.021, 0.006, 0.75),
        ]
    raise ValueError(f"Unknown species: {species}. Expected buck, elk, or moose.")


def _sample_ivory_uv(g: dict, buf_ba: bytearray) -> np.ndarray:
    """Sample the closest weathered bone-ivory pixel in the existing atlas (+0 materials)."""
    mat = g["materials"][0]
    ti = mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    tex = g["textures"][ti]
    si = tex.get("source")
    if si is None:
        si = tex["extensions"]["EXT_texture_webp"]["source"]
    bv = g["bufferViews"][g["images"][si]["bufferView"]]
    o = bv.get("byteOffset", 0)
    im = np.asarray(Image.open(io.BytesIO(bytes(buf_ba[o:o + bv["byteLength"]]))).convert("RGB"))
    r, gg, b = im[..., 0].astype(np.float32), im[..., 1].astype(np.float32), im[..., 2].astype(np.float32)
    dist = np.abs(r - 188.0) + np.abs(gg - 168.0) + np.abs(b - 138.0)
    iy, ix = np.unravel_index(int(np.argmin(dist)), dist.shape)
    h, w = im.shape[:2]
    print(f"  sampled antler tone RGB={im[iy, ix].tolist()} at UV=({(ix+0.5)/w:.3f}, {(iy+0.5)/h:.3f})")
    return np.array([(ix + 0.5) / w, (iy + 0.5) / h], dtype=np.float32)


def _append_acc(g: dict, buf_ba: bytearray, arr: np.ndarray, comp_type: int, acc_type: str, target: int, minmax: bool = False, normalized: bool = False) -> int:
    while len(buf_ba) % 4:
        buf_ba.append(0)
    off = len(buf_ba)
    raw = arr.tobytes()
    buf_ba.extend(raw)
    bvi = len(g["bufferViews"])
    g["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": len(raw), "target": target})
    acc = {"bufferView": bvi, "componentType": comp_type, "count": int(arr.shape[0]), "type": acc_type}
    if normalized:
        acc["normalized"] = True
    if minmax:
        acc["min"] = [float(x) for x in arr.min(axis=0)]
        acc["max"] = [float(x) for x in arr.max(axis=0)]
    ai = len(g["accessors"])
    g["accessors"].append(acc)
    return ai


def apply_from_pedicles(species: str, in_path: Path, out_path: Path) -> None:
    """Attach symmetric tube antlers directly into measured pedicle stumps without stripping skull tris."""
    if not in_path.exists():
        raise FileNotFoundError(f"Input model not found: {in_path}")
    if species not in ("buck", "elk", "moose"):
        raise ValueError(f"Unknown species: {species}. Expected buck, elk, or moose.")
    g, buf = _load_glb(in_path)
    pr = g["meshes"][0]["primitives"][0]
    attrs = pr["attributes"]
    pos, _ = _acc_read(g, buf, attrs["POSITION"])
    nrm, _ = _acc_read(g, buf, attrs["NORMAL"])
    uv, _ = _acc_read(g, buf, attrs["TEXCOORD_0"])
    jts, _ = _acc_read(g, buf, attrs["JOINTS_0"])
    wts, _ = _acc_read(g, buf, attrs["WEIGHTS_0"])
    idx_raw, _ = _acc_read(g, buf, pr["indices"])
    tris = idx_raw.reshape(-1, 3).astype(np.int32)

    sk = g["skins"][0]
    head_joint = next(i for i, ni in enumerate(sk["joints"]) if g["nodes"][ni]["name"].lower() == "head")
    head_w = np.zeros(len(pos), dtype=np.float32)
    w_scale = 1.0 / 255.0 if wts.dtype == np.uint8 else (1.0 / 65535.0 if wts.dtype == np.uint16 else 1.0)
    for k in range(4):
        m = jts[:, k] == head_joint
        head_w[m] += wts[m, k].astype(np.float32) * w_scale
    head_mask = head_w > 0.45
    if head_mask.sum() < 40:
        head_mask = pos[:, 2] > np.percentile(pos[:, 2], 70)

    rx, ry, rz = _find_pedicle_root(pos, head_mask, species)
    branches = _pedicle_branches(species, rx, ry, rz)
    buf_ba = bytearray(buf)
    uv_antler = _sample_ivory_uv(g, buf_ba)

    pos_l, nrm_l, uv_l, idx_l = [pos.astype(np.float32)], [nrm.astype(np.float32)], [uv.astype(np.float32)], [tris]
    vbase = len(pos)
    for side_sign in (1.0, -1.0):
        for pts, r0, r1, fx in branches:
            sp = pts if side_sign > 0 else _mirror_x(pts)
            vbase = _add_tube(pos_l, nrm_l, uv_l, idx_l, vbase, sp, r0, r1, uv_antler, segs=10, sps=6, flatten_x=fx)

    n_new = vbase - len(pos)
    j_new = np.zeros((n_new, 4), dtype=jts.dtype)
    j_new[:, 0] = head_joint
    w_new = np.zeros((n_new, 4), dtype=wts.dtype)
    w_new[:, 0] = 255 if wts.dtype == np.uint8 else (65535 if wts.dtype == np.uint16 else 1.0)

    pos_out = np.vstack(pos_l).astype(np.float32)
    nrm_out = np.vstack(nrm_l).astype(np.float32)
    uv_out = np.vstack(uv_l).astype(np.float32)
    jts_out = np.vstack([jts, j_new])
    wts_out = np.vstack([wts, w_new])
    idx_out = np.vstack(idx_l).reshape(-1)
    idx_comp = 5123 if len(pos_out) < 65535 else 5125
    idx_out = idx_out.astype("<u2" if idx_comp == 5123 else "<u4")

    j_comp = 5121 if jts_out.dtype == np.uint8 else 5123
    w_comp = 5121 if wts_out.dtype == np.uint8 else (5123 if wts_out.dtype == np.uint16 else 5126)
    pr["attributes"]["POSITION"] = _append_acc(g, buf_ba, pos_out, 5126, "VEC3", 34962, minmax=True)
    pr["attributes"]["NORMAL"] = _append_acc(g, buf_ba, nrm_out, 5126, "VEC3", 34962)
    pr["attributes"]["TEXCOORD_0"] = _append_acc(g, buf_ba, uv_out, 5126, "VEC2", 34962)
    pr["attributes"]["JOINTS_0"] = _append_acc(g, buf_ba, jts_out, j_comp, "VEC4", 34962)
    pr["attributes"]["WEIGHTS_0"] = _append_acc(g, buf_ba, wts_out, w_comp, "VEC4", 34962, normalized=(w_comp != 5126))
    pr["indices"] = _append_acc(g, buf_ba, idx_out, idx_comp, "SCALAR", 34963)
    _save_glb(out_path, g, bytes(buf_ba))
    print(f"[{species}] attached {n_new} clean antler verts -> {len(idx_out)//3} total tris, saved {out_path}")


def apply(species: str, in_path: Path, out_path: Path, custom_spec=None, from_pedicles: bool = False) -> None:
    if not in_path.exists():
        raise FileNotFoundError(f"Input model not found: {in_path}")
    if from_pedicles:
        apply_from_pedicles(species, in_path, out_path)
        return
    if species not in ("buck", "elk") and custom_spec is None:
        if species == "moose":
            raise ValueError("moose requires --from-pedicles (for antlerless carved heads)")
        raise ValueError(f"Unknown species: {species}. Expected buck, elk, or moose.")
    g, buf = _load_glb(in_path)
    pr = g["meshes"][0]["primitives"][0]
    attrs = pr["attributes"]
    pos, a_pos = _acc_read(g, buf, attrs["POSITION"])
    nrm, a_nrm = _acc_read(g, buf, attrs["NORMAL"])
    uv, a_uv = _acc_read(g, buf, attrs["TEXCOORD_0"])
    jts, a_jts = _acc_read(g, buf, attrs["JOINTS_0"])
    wts, a_wts = _acc_read(g, buf, attrs["WEIGHTS_0"])
    idx_raw, a_idx = _acc_read(g, buf, pr["indices"])
    tris = idx_raw.reshape(-1, 3).astype(np.int32)

    uv_antler = _sample_antler_uv(g, buf, pos, uv)
    sk = g["skins"][0]
    head_joint = next(i for i, ni in enumerate(sk["joints"]) if g["nodes"][ni]["name"].lower() == "head")

    strip_fn, branches = custom_spec if custom_spec is not None else _spec_antlers(species)
    bad_v = strip_fn(pos)
    keep_t = ~bad_v[tris].any(axis=1)
    kept_tris = tris[keep_t]
    removed = int((~keep_t).sum())

    # Compact only kept vertices
    used = np.zeros(len(pos), dtype=bool)
    used[kept_tris.reshape(-1)] = True
    remap = np.full(len(pos), -1, dtype=np.int32)
    remap[used] = np.arange(int(used.sum()), dtype=np.int32)
    pos_k = pos[used].astype(np.float32)
    nrm_k = nrm[used].astype(np.float32)
    uv_k = uv[used].astype(np.float32)
    jts_k = jts[used]
    wts_k = wts[used]
    tri_k = remap[kept_tris]

    # Build clean symmetric tubes directly on the Head joint
    pos_l, nrm_l, uv_l, idx_l = [pos_k], [nrm_k], [uv_k], [tri_k]
    vbase = len(pos_k)
    for side_sign in (1.0, -1.0):
        for pts, r0, r1, fx in branches:
            sp = pts if side_sign > 0 else _mirror_x(pts)
            vbase = _add_tube(pos_l, nrm_l, uv_l, idx_l, vbase, sp, r0, r1, uv_antler, segs=8, sps=5, flatten_x=fx)

    n_new = vbase - len(pos_k)
    j_new = np.zeros((n_new, 4), dtype=jts_k.dtype)
    j_new[:, 0] = head_joint
    w_new = np.zeros((n_new, 4), dtype=wts_k.dtype)
    w_new[:, 0] = 255 if wts_k.dtype == np.uint8 else (65535 if wts_k.dtype == np.uint16 else 1.0)

    pos_out = np.vstack(pos_l).astype(np.float32)
    nrm_out = np.vstack(nrm_l).astype(np.float32)
    uv_out = np.vstack(uv_l).astype(np.float32)
    jts_out = np.vstack([jts_k, j_new])
    wts_out = np.vstack([wts_k, w_new])
    idx_out = np.vstack(idx_l).reshape(-1)
    idx_comp = 5123 if len(pos_out) < 65535 else 5125
    idx_out = idx_out.astype("<u2" if idx_comp == 5123 else "<u4")

    # Append updated buffers to GLB buffer (keeps all images/animations/IBMs untouched!)
    buf_ba = bytearray(buf)

    def append_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int, minmax: bool = False, normalized: bool = False) -> int:
        while len(buf_ba) % 4:
            buf_ba.append(0)
        off = len(buf_ba)
        raw = arr.tobytes()
        buf_ba.extend(raw)
        bvi = len(g["bufferViews"])
        g["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": len(raw), "target": target})
        acc = {"bufferView": bvi, "componentType": comp_type, "count": int(arr.shape[0]), "type": acc_type}
        if normalized:
            acc["normalized"] = True
        if minmax:
            acc["min"] = [float(x) for x in arr.min(axis=0)]
            acc["max"] = [float(x) for x in arr.max(axis=0)]
        ai = len(g["accessors"])
        g["accessors"].append(acc)
        return ai

    j_comp = 5121 if jts_out.dtype == np.uint8 else 5123
    w_comp = 5121 if wts_out.dtype == np.uint8 else (5123 if wts_out.dtype == np.uint16 else 5126)
    pr["attributes"]["POSITION"] = append_acc(pos_out, 5126, "VEC3", 34962, minmax=True)
    pr["attributes"]["NORMAL"] = append_acc(nrm_out, 5126, "VEC3", 34962)
    pr["attributes"]["TEXCOORD_0"] = append_acc(uv_out, 5126, "VEC2", 34962)
    pr["attributes"]["JOINTS_0"] = append_acc(jts_out, j_comp, "VEC4", 34962)
    pr["attributes"]["WEIGHTS_0"] = append_acc(wts_out, w_comp, "VEC4", 34962, normalized=(w_comp != 5126))
    pr["indices"] = append_acc(idx_out, idx_comp, "SCALAR", 34963)

    _save_glb(out_path, g, bytes(buf_ba))
    print(f"[{species}] stripped {removed} antler tris, added {n_new} tube verts -> {len(idx_out)//3} total tris, uv={uv_antler.round(3)}, head_joint={head_joint}")


if __name__ == "__main__":
    raw = sys.argv[1:]
    from_pedicles = "--from-pedicles" in raw
    args = [a for a in raw if a != "--from-pedicles"]
    if len(args) != 3:
        sys.exit(__doc__)
    try:
        apply(args[0], Path(args[1]), Path(args[2]), from_pedicles=from_pedicles)
    except (FileNotFoundError, ValueError) as exc:
        sys.exit(str(exc))
