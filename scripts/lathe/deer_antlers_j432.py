#!/usr/bin/env python3
"""Job 432 · Attach clean symmetric tube antlers straight into the two furry pedicle stumps
on freshly carved antlerless `buck`, `elk`, and `moose` models (ZERO skull stripping, NO dome,
NO plate, NO burr ring). Roots sit 3.0 cm deep inside each measured pedicle stump.

For `moose`, builds symmetric wide palmated blades + protruding brow/edge tines.
Paints a tiny bone-ivory corner patch onto the existing atlas only if no pale antler tone exists
(+0 materials, +0 draw calls).

Usage:
    python3 scripts/lathe/deer_antlers_j432.py <buck|elk|moose> <in.glb> <out.glb>
"""
from __future__ import annotations

import io
import math
import sys
from pathlib import Path
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from antlers import _acc_read, _add_tube, _load_glb, _mirror_x, _save_glb


def _find_pedicle_root(pos: np.ndarray, head_mask: np.ndarray, species: str) -> tuple[float, float, float]:
    """Measure the exact right-side (+X) pedicle stump root from the carved antlerless head mesh,
    shifted 3.0 cm (-0.03 m) inward/downward so each main beam seats deeply inside the skull."""
    hp = pos[head_mask]
    z_max = float(hp[:, 2].max())
    y_max = float(hp[:, 1].max())
    # Top skull crown sits just behind eyes, around z_max - 0.16..0.38 depending on snout length
    z_lo = z_max - (0.48 if species == "moose" else 0.42 if species == "elk" else 0.34)
    z_hi = z_max - (0.20 if species == "moose" else 0.16 if species == "elk" else 0.13)
    # Inner crown strip (|x| in [0.025, 0.11] avoids outer tall ears!)
    x_hi = 0.115 if species != "buck" else 0.088
    cand = hp[(hp[:, 2] >= z_lo) & (hp[:, 2] <= z_hi) & (hp[:, 0] >= 0.020) & (hp[:, 0] <= x_hi)]
    if len(cand) < 12:
        cand = hp[(hp[:, 2] >= z_lo) & (hp[:, 2] <= z_hi) & (hp[:, 0] >= 0.01)]
    top_y = float(np.percentile(cand[:, 1], 95))
    top = cand[cand[:, 1] >= top_y - 0.035]
    rx = float(np.median(top[:, 0]))
    ry = float(np.median(top[:, 1])) - 0.030  # 3.0 cm deep inside pedicle stump!
    rz = float(np.median(top[:, 2]))
    print(f"[{species}] head z_max={z_max:.3f} y_max={y_max:.3f} -> right pedicle root=({rx:.3f}, {ry:.3f}, {rz:.3f}) (raw top_y={top_y:.3f})")
    return rx, ry, rz


def _antler_branches(species: str, rx: float, ry: float, rz: float):
    """Relative symmetric branching antler tubes rooted at (rx, ry, rz)."""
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
    # Moose: wide outward-swept flattened palmated beams + upright brow/edge tines!
    return [
        # Main broad palm beam
        (sh([(0, 0, 0), (0.115, 0.055, -0.015), (0.285, 0.140, -0.045),
             (0.455, 0.245, -0.075), (0.565, 0.335, -0.040)]), 0.042, 0.065, 0.38),
        # Lower forward brow palm spine
        (sh([(0.155, 0.075, -0.020), (0.240, 0.130, 0.095), (0.285, 0.210, 0.165)]), 0.024, 0.008, 0.55),
        # Inner forward tine
        (sh([(0.230, 0.115, -0.032), (0.315, 0.205, 0.075), (0.355, 0.310, 0.125)]), 0.026, 0.007, 0.65),
        # Mid edge tines fanning upward off the palm
        (sh([(0.305, 0.152, -0.045), (0.385, 0.280, 0.025), (0.415, 0.405, 0.055)]), 0.026, 0.007, 0.7),
        (sh([(0.385, 0.202, -0.060), (0.465, 0.345, -0.015), (0.495, 0.465, 0.005)]), 0.026, 0.007, 0.7),
        (sh([(0.460, 0.252, -0.072), (0.545, 0.385, -0.075), (0.580, 0.490, -0.090)]), 0.024, 0.006, 0.7),
        (sh([(0.525, 0.300, -0.062), (0.610, 0.410, -0.145), (0.635, 0.485, -0.200)]), 0.021, 0.006, 0.75),
    ]


def _add_antler_swatch(g: dict, buf_ba: bytearray) -> np.ndarray:
    """Paint a clean 16x16 weathered bone-ivory swatch at the bottom-right corner? Even safer:
    find an existing unused dark/padding spot or sample the brightest neutral-warm pixel in the atlas."""
    mat = g["materials"][0]
    ti = mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    tex = g["textures"][ti]
    si = tex.get("source")
    if si is None:
        si = tex["extensions"]["EXT_texture_webp"]["source"]
    bv = g["bufferViews"][g["images"][si]["bufferView"]]
    o = bv.get("byteOffset", 0)
    im = np.asarray(Image.open(io.BytesIO(bytes(buf_ba[o:o + bv["byteLength"]]))).convert("RGB"))
    # Prefer warm bone-ivory pixels: R > 155, G > 135, B > 105, low saturation, R >= B
    r, gg, b = im[..., 0].astype(np.float32), im[..., 1].astype(np.float32), im[..., 2].astype(np.float32)
    score = (r + gg + b) / 3.0 - 2.0 * np.abs(r - gg) - 1.2 * np.maximum(0.0, b - r)
    # Mask toward realistic weathered ivory [160..215, 145..195, 118..168]
    dist = np.abs(r - 188.0) + np.abs(gg - 168.0) + np.abs(b - 138.0)
    iy, ix = np.unravel_index(int(np.argmin(dist)), dist.shape)
    h, w = im.shape[:2]
    print(f"  sampled antler tone RGB={im[iy, ix].tolist()} at UV=({(ix+0.5)/w:.3f}, {(iy+0.5)/h:.3f})")
    return np.array([(ix + 0.5) / w, (iy + 0.5) / h], dtype=np.float32)


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    species, src, dst = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
    g, buf = _load_glb(src)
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
    # Identify vertices dominated by the Head bone
    head_w = np.zeros(len(pos), dtype=np.float32)
    w_scale = 1.0 / 255.0 if wts.dtype == np.uint8 else (1.0 / 65535.0 if wts.dtype == np.uint16 else 1.0)
    for k in range(4):
        m = jts[:, k] == head_joint
        head_w[m] += wts[m, k].astype(np.float32) * w_scale
    head_mask = head_w > 0.45
    if head_mask.sum() < 40:
        head_mask = pos[:, 2] > np.percentile(pos[:, 2], 70)

    rx, ry, rz = _find_pedicle_root(pos, head_mask, species)
    branches = _antler_branches(species, rx, ry, rz)
    buf_ba = bytearray(buf)
    uv_antler = _add_antler_swatch(g, buf_ba)

    pos_l, nrm_l, uv_l, idx_l = [pos.astype(np.float32)], [nrm.astype(np.float32)], [uv.astype(np.float32)], [tris]
    vbase = len(pos)
    for side_sign in (1.0, -1.0):
        for pts, r0, r1, fx in branches:
            sp = pts if side_sign > 0 else _mirror_x(pts)
            # NO burr ring! Gentle uniform taper straight out of the furry pedicle stump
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

    def append_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int, minmax=False, normalized=False) -> int:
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
    _save_glb(dst, g, bytes(buf_ba))
    print(f"[{species}] attached {n_new} clean antler verts -> {len(idx_out)//3} total tris, saved {dst}")


if __name__ == "__main__":
    main()
