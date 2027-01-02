"""Unit tests for scripts/lathe/neck.py.

Run with:
    python3 scripts/lathe/test-neck.py

Tests:
  1. Clean rigged neck cylinder passes through byte-for-byte unchanged.
  2. Faulty rigged neck (open nape hole, sharp 12 mm radial step, color discontinuity,
     and hard Head<->Neck2 skin-weight cliff) is repaired cleanly:
       - zero open edges in the band
       - max step <= 2.0 mm
       - mean color diff <= 4.0%
       - max normal jump <= 15.0 deg
       - triangles delta <= +5.0%
       - zero extra materials
       - no NaN/Inf in positions, normals, UVs, weights
       - skin weights sum to exactly 1.0 on every vertex
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import struct
import sys
import tempfile
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
from glb import Glb
import neck


def _make_neck_glb(
    path: str,
    *,
    step_m: float = 0.0,
    hole: bool = False,
    color_jump: bool = False,
    weight_cliff: bool = False,
    rings: int = 36,
    segs: int = 36,
) -> None:
    """Builds a minimal self-contained rigged GLB shaped like a vertical neck cylinder."""
    ys = np.linspace(0.60, 1.30, rings)
    r_base = 0.065
    pos_list = []
    nor_list = []
    uv_list = []
    jnt_list = []
    wgt_list = []

    seam_y = 0.98
    for ir, y in enumerate(ys):
        # Smooth upward taper, optional hard radial step at seam_y
        r = r_base * (1.0 - 0.08 * ((y - 0.60) / 0.70))
        if step_m > 0.0 and y >= seam_y:
            r -= step_m
        for iseg in range(segs + 1):
            u = iseg / segs
            ang = u * 2.0 * np.pi
            # ang=0 -> back (-z), pi -> front (+z)
            x = np.sin(ang) * r
            z = -np.cos(ang) * r
            pos_list.append([x, y, z])
            nor_list.append([np.sin(ang), 0.0, -np.cos(ang)])
            uv_list.append([u, ir / (rings - 1)])

            if weight_cliff:
                # Hard cliff skipping Neck3 straight from Neck2 (1) to Head (3)
                if y < seam_y:
                    jnt_list.append([1, 2, 0, 0])
                    wgt_list.append([1.0, 0.0, 0.0, 0.0])
                else:
                    jnt_list.append([3, 2, 0, 0])
                    wgt_list.append([1.0, 0.0, 0.0, 0.0])
            else:
                # Smooth overlapping Neck1 -> Neck2 -> Neck3 -> Head blend
                t = (y - 0.60) / 0.70
                w1 = float(np.clip(1.0 - t * 3.0, 0.0, 1.0))
                w2 = float(np.clip(1.0 - abs(t - 0.35) * 3.0, 0.0, 1.0))
                w3 = float(np.clip(1.0 - abs(t - 0.65) * 3.0, 0.0, 1.0))
                w4 = float(np.clip((t - 0.55) * 2.5, 0.0, 1.0))
                ws = np.array([w1, w2, w3, w4], dtype=np.float64)
                ws /= ws.sum()
                jnt_list.append([0, 1, 2, 3])
                wgt_list.append(ws.tolist())

    # Top and bottom caps so clean mesh is watertight
    bot_c = len(pos_list)
    pos_list.append([0.0, float(ys[0]), 0.0])
    nor_list.append([0.0, -1.0, 0.0])
    uv_list.append([0.5, 0.0])
    jnt_list.append([0, 1, 2, 3])
    wgt_list.append([1.0, 0.0, 0.0, 0.0])

    top_c = len(pos_list)
    pos_list.append([0.0, float(ys[-1]), 0.0])
    nor_list.append([0.0, 1.0, 0.0])
    uv_list.append([0.5, 1.0])
    jnt_list.append([3, 2, 1, 0])
    wgt_list.append([1.0, 0.0, 0.0, 0.0])

    row = segs + 1
    tris = []
    hole_ring = int(np.argmin(np.abs(ys - (seam_y - 0.025))))
    for ir in range(rings - 1):
        for iseg in range(segs):
            # Punch an open rectangular hole in the back nape
            if hole and ir in (hole_ring, hole_ring + 1) and (iseg <= 1 or iseg >= segs - 2):
                continue
            a = ir * row + iseg
            b = a + 1
            c = (ir + 1) * row + iseg
            d = c + 1
            tris.append([a, d, b])
            tris.append([a, c, d])
    for iseg in range(segs):
        tris.append([bot_c, iseg, iseg + 1])
        t0 = (rings - 1) * row + iseg
        tris.append([top_c, t0 + 1, t0])

    pos = np.array(pos_list, dtype=np.float32)
    uv = np.array(uv_list, dtype=np.float32)
    idx = np.array(tris, dtype=np.uint32).ravel()
    # Recompute clean vertex normals (so hard step shows true crease normal)
    nor = np.zeros_like(pos)
    t_arr = idx.reshape(-1, 3)
    fn = np.cross(pos[t_arr[:, 1]] - pos[t_arr[:, 0]], pos[t_arr[:, 2]] - pos[t_arr[:, 0]])
    for c_i in range(3):
        np.add.at(nor, t_arr[:, c_i], fn)
    nlen = np.linalg.norm(nor, axis=1, keepdims=True)
    nor = np.where(nlen > 1e-8, nor / np.maximum(nlen, 1e-8), np.array([0.0, 0.0, -1.0], dtype=np.float32))
    nor = nor.astype(np.float32)

    jnt = np.array(jnt_list, dtype=np.uint8)
    wgt_f = np.array(wgt_list, dtype=np.float64)
    q = np.floor(wgt_f * 255.0).astype(np.int32)
    q[:, 0] += 255 - q.sum(axis=1)
    wgt = np.clip(q, 0, 255).astype(np.uint8)

    # Color texture (256x256): uniform brown, or stark jump across seam_y
    tex = np.full((256, 256, 3), [128, 108, 96], dtype=np.uint8)
    if color_jump:
        split_row = int(((seam_y - 0.60) / 0.70) * 255)
        tex[:split_row] = [100, 78, 66]
        tex[split_row:] = [160, 140, 128]
    img_buf = io.BytesIO()
    Image.fromarray(tex).save(img_buf, "PNG")
    img_bytes = img_buf.getvalue()

    ibms = np.stack([np.eye(4, dtype=np.float32) for _ in range(4)], axis=0)
    joint_ys = [0.68, 0.82, 0.96, 1.12]
    for ji, jy in enumerate(joint_ys):
        ibms[ji, 3, 1] = -jy  # column-major translation

    chunks = [pos.tobytes(), nor.tobytes(), uv.tobytes(), jnt.tobytes(), wgt.tobytes(), idx.tobytes(), ibms.tobytes(), img_bytes]
    targets = [34962, 34962, 34962, 34962, 34962, 34963, None, None]
    buf = bytearray()
    bvs = []
    for raw, tgt in zip(chunks, targets):
        while len(buf) % 4:
            buf.append(0)
        bv = {"buffer": 0, "byteOffset": len(buf), "byteLength": len(raw)}
        if tgt is not None:
            bv["target"] = tgt
        bvs.append(bv)
        buf += raw
    while len(buf) % 4:
        buf.append(0)

    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0, 1]}],
        "nodes": [
            {"name": "Neck1", "translation": [0.0, 0.68, 0.0], "children": [2]},
            {"name": "body", "mesh": 0, "skin": 0},
            {"name": "Neck2", "translation": [0.0, 0.14, 0.0], "children": [3]},
            {"name": "Neck3", "translation": [0.0, 0.14, 0.0], "children": [4]},
            {"name": "Head", "translation": [0.0, 0.16, 0.0]},
        ],
        "skins": [{"joints": [0, 2, 3, 4], "inverseBindMatrices": 6}],
        "materials": [{
            "name": "body",
            "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "roughnessFactor": 0.9},
        }],
        "textures": [{"source": 0}],
        "images": [{"bufferView": 7, "mimeType": "image/png"}],
        "meshes": [{
            "name": "body",
            "primitives": [{
                "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2, "JOINTS_0": 3, "WEIGHTS_0": 4},
                "indices": 5,
                "material": 0,
            }],
        }],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(pos), "type": "VEC3",
             "min": pos.min(0).tolist(), "max": pos.max(0).tolist()},
            {"bufferView": 1, "componentType": 5126, "count": len(nor), "type": "VEC3"},
            {"bufferView": 2, "componentType": 5126, "count": len(uv), "type": "VEC2"},
            {"bufferView": 3, "componentType": 5121, "count": len(jnt), "type": "VEC4"},
            {"bufferView": 4, "componentType": 5121, "count": len(wgt), "type": "VEC4", "normalized": True},
            {"bufferView": 5, "componentType": 5125, "count": len(idx), "type": "SCALAR"},
            {"bufferView": 6, "componentType": 5126, "count": 4, "type": "MAT4"},
        ],
        "bufferViews": bvs,
        "buffers": [{"byteLength": len(buf)}],
    }
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    total = 28 + len(js) + len(buf)
    header = struct.pack("<III", 0x46546C67, 2, total)
    c_json = struct.pack("<II", len(js), 0x4E4F534A) + js
    c_bin = struct.pack("<II", len(buf), 0x4E4942) + bytes(buf)
    with open(path, "wb") as f:
        f.write(header + c_json + c_bin)


def _sha256(path: str) -> str:
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def _verify_glb_integrity(path: str) -> None:
    g = Glb(path)
    p = next(m for m in g.g["meshes"] if m["name"] == "body")["primitives"][0]
    a = p["attributes"]
    pos = g.acc(a["POSITION"])
    nor = g.acc(a["NORMAL"])
    uv = g.acc(a["TEXCOORD_0"])
    wgt = g.acc(a["WEIGHTS_0"])
    assert np.isfinite(pos).all(), "NaN/Inf in POSITION"
    assert np.isfinite(nor).all(), "NaN/Inf in NORMAL"
    assert np.isfinite(uv).all(), "NaN/Inf in TEXCOORD_0"
    assert np.isfinite(wgt).all(), "NaN/Inf in WEIGHTS_0"
    ws = wgt.sum(axis=1)
    assert np.allclose(ws, 1.0, atol=1e-3), f"WEIGHTS_0 sum out of range: [{ws.min():.6f}, {ws.max():.6f}]"
    nlen = np.linalg.norm(nor, axis=1)
    assert np.allclose(nlen, 1.0, atol=1e-2), f"NORMAL length out of range: [{nlen.min():.4f}, {nlen.max():.4f}]"


def test_clean_passthrough() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "clean.glb")
        dst = os.path.join(tmp, "clean_out.glb")
        _make_neck_glb(src, step_m=0.0, hole=False, color_jump=False, weight_cliff=False)
        rep = neck.process_glb(src, dst, band_m=0.08)
        assert rep["passed_through"] is True, f"Expected pass-through on clean mesh, got {rep}"
        assert _sha256(src) == _sha256(dst), "Clean mesh output was not byte-for-byte identical"
        _verify_glb_integrity(dst)
        print("PASS: test_clean_passthrough")


def test_faulty_neck_repair() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "faulty.glb")
        dst = os.path.join(tmp, "faulty_out.glb")
        _make_neck_glb(src, step_m=0.012, hole=True, color_jump=True, weight_cliff=True)
        rep = neck.process_glb(src, dst, band_m=0.08)
        assert rep["passed_through"] is False, "Faulty mesh should not pass through"
        b, a = rep["before"], rep["after"]
        assert b["open_edges"] > 0, f"Fixture should have open nape hole, got {b}"
        assert b["max_step_mm"] > 2.0, f"Fixture should have step > 2 mm, got {b}"
        assert b["mean_color_diff_pct"] > 4.0, f"Fixture should have color jump > 4%, got {b}"
        assert b["skip_cliff_edges"] > 0, f"Fixture should have Head<->Neck2 cliff, got {b}"

        assert a["open_edges"] == 0, f"Open nape hole remained: {a}"
        assert a["max_step_mm"] <= 2.0, f"Step remained > 2 mm: {a}"
        assert a["mean_color_diff_pct"] <= 4.0, f"Color diff remained > 4%: {a}"
        assert a["max_normal_jump_deg"] <= 15.0, f"Normal jump remained > 15 deg: {a}"
        assert a["skip_cliff_edges"] == 0, f"Head<->Neck2 cliff remained: {a}"
        assert rep["tri_delta_pct"] <= 5.0, f"Too many triangles added: {rep['tri_delta_pct']}"
        assert rep["materials"] == 1, f"Extra material added: {rep['materials']}"
        _verify_glb_integrity(dst)
        print(
            f"PASS: test_faulty_neck_repair "
            f"(open {b['open_edges']}->{a['open_edges']}, "
            f"step {b['max_step_mm']:.2f}->{a['max_step_mm']:.2f} mm, "
            f"color {b['mean_color_diff_pct']:.2f}->{a['mean_color_diff_pct']:.2f}%, "
            f"normal {b['max_normal_jump_deg']:.1f}->{a['max_normal_jump_deg']:.1f} deg, "
            f"tris +{rep['tri_delta_pct']:.2f}%)"
        )


def test_turn40_weights_no_extreme_stretch() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "cliff.glb")
        dst = os.path.join(tmp, "cliff_out.glb")
        _make_neck_glb(src, step_m=0.0, hole=False, color_jump=False, weight_cliff=True)
        rep = neck.process_glb(src, dst, band_m=0.08)
        assert rep["passed_through"] is False
        for k in ("left40", "right40", "up40", "down40"):
            tb = rep["turn40_before"][k]
            ta = rep["turn40_after"][k]
            assert ta["flipped_faces"] == 0, f"{k} flipped faces after easing: {ta}"
            assert ta["max_stretch"] <= max(tb["max_stretch"], 2.0), f"{k} stretch regressed: {tb} -> {ta}"
        _verify_glb_integrity(dst)
        print("PASS: test_turn40_weights_no_extreme_stretch")


def main() -> int:
    test_clean_passthrough()
    test_faulty_neck_repair()
    test_turn40_weights_no_extreme_stretch()
    print("3/3 tests passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
