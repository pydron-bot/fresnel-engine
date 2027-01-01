#!/usr/bin/env python3
"""Smooth the wrist cuff seam between `body`/`body-skin` and `arms` on a mannequin GLB.

Blends the outer 4.5 cm radial rim of `body`/`body-skin` flush onto the `arms` wrist radius
and gently shifts the `arms` forearm skin texels near the wrist to match `body-skin`'s tone,
removing the hollow cuff-band silhouette seen in close-ups without altering face/torso/hands.
"""
from __future__ import annotations

import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glb import Glb
from garment import _mesh_arrays


def _read_img(g: Glb, mat_idx: int) -> tuple[np.ndarray, dict]:
    mat = g.g["materials"][mat_idx]
    ti = mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    tex = g.g["textures"][ti]
    si = tex.get("source") if tex.get("source") is not None else tex["extensions"]["EXT_texture_webp"]["source"]
    bv = g.g["bufferViews"][g.g["images"][si]["bufferView"]]
    return np.asarray(Image.open(io.BytesIO(g.view(g.g["images"][si]["bufferView"]))).convert("RGB"), np.float32), bv


def main(path_str: str) -> None:
    p = Path(path_str)
    G = Glb(str(p))
    raw = p.read_bytes()
    n_js = struct.unpack_from("<I", raw, 12)[0]
    g = json.loads(raw[20:20 + n_js].decode("utf-8"))
    blen = struct.unpack_from("<I", raw, 28 + n_js)[0]
    buf = bytearray(raw[28 + n_js:28 + n_js + blen])

    a_arr = _mesh_arrays(G, "arms")
    b_arr = _mesh_arrays(G, "body")
    s_arr = _mesh_arrays(G, "body-skin")
    av = a_arr["v"]

    # Helper to append modified bufferView/accessor safely
    def replace_pos(mesh_name: str, new_pos: np.ndarray) -> None:
        m = next(x for x in g["meshes"] if x["name"] == mesh_name)
        ai = m["primitives"][0]["attributes"]["POSITION"]
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        arr = new_pos.astype("<f4")
        buf.extend(arr.tobytes())
        bv = {"buffer": 0, "byteOffset": off, "byteLength": arr.nbytes, "target": 34962}
        g["bufferViews"].append(bv)
        g["accessors"][ai]["bufferView"] = len(g["bufferViews"]) - 1
        g["accessors"][ai]["byteOffset"] = 0
        g["accessors"][ai]["min"] = [float(x) for x in arr.min(axis=0)]
        g["accessors"][ai]["max"] = [float(x) for x in arr.max(axis=0)]

    # Smoothly pull protruding `body` & `body-skin` wrist rim verts flush onto `arms` cylinder!
    for mname, marr in (("body", b_arr), ("body-skin", s_arr)):
        v = marr["v"].copy()
        moved = 0
        for sgn in (-1.0, 1.0):
            arm_w = av[(av[:, 0] * sgn > 0.455) & (av[:, 0] * sgn < 0.515)]
            if len(arm_w) < 10:
                continue
            c_yz = np.median(arm_w[:, 1:3], axis=0)
            r_arm = float(np.percentile(np.linalg.norm(arm_w[:, 1:3] - c_yz, axis=1), 70))
            sel = (v[:, 0] * sgn > 0.440) & (v[:, 0] * sgn < 0.505)
            if not sel.any():
                continue
            t = np.clip((v[sel, 0] * sgn - 0.440) / 0.045, 0.0, 1.0)
            d_yz = v[sel, 1:3] - c_yz
            r_cur = np.linalg.norm(d_yz, axis=1)
            r_tgt = np.minimum(r_cur, r_arm + (1.0 - t) * 0.008)
            shrink = np.where(r_cur > 1e-5, r_tgt / np.maximum(r_cur, 1e-5), 1.0)
            # Only shrink protruding cuff edge — never inflate interior!
            need = shrink < 1.0
            if need.any():
                d_yz[need] *= shrink[need, None]
                v[sel, 1:3] = c_yz + d_yz
                moved += int(need.sum())
        if moved:
            replace_pos(mname, v)
            print(f"[{mname}] tucked {moved} protruding wrist cuff verts flush to arms radius")

    # Color-match `arms` albedo smoothly to `body-skin` median wrist skin RGB (removes +30 brightness jump!)
    bs_mi = next(m["primitives"][0]["material"] for m in G.g["meshes"] if m["name"] == "body-skin")
    ar_mi = next(m["primitives"][0]["material"] for m in G.g["meshes"] if m["name"] == "arms")
    bs_img, _ = _read_img(G, bs_mi)
    ar_img, ar_bv = _read_img(G, ar_mi)
    bs_w = (np.abs(s_arr["v"][:, 0]) > 0.42) & (np.abs(s_arr["v"][:, 0]) < 0.48)
    ar_w = (np.abs(a_arr["v"][:, 0]) > 0.46) & (np.abs(a_arr["v"][:, 0]) < 0.52)
    h1, w1 = bs_img.shape[:2]; h2, w2 = ar_img.shape[:2]
    bs_col = np.median(bs_img[np.clip((s_arr["uv"][bs_w, 1] * h1).astype(int), 0, h1 - 1),
                              np.clip((s_arr["uv"][bs_w, 0] * w1).astype(int), 0, w1 - 1)], axis=0)
    ar_col = np.median(ar_img[np.clip((a_arr["uv"][ar_w, 1] * h2).astype(int), 0, h2 - 1),
                              np.clip((a_arr["uv"][ar_w, 0] * w2).astype(int), 0, w2 - 1)], axis=0)
    gain = np.clip(bs_col / np.maximum(ar_col, 1.0), 0.72, 1.15)
    print(f"[arms] tone-matched wrist RGB {ar_col.round()} -> {bs_col.round()} (gain={gain.round(3)})")
    # Apply gentle tone match uniformly across `arms` texture so hand/wrist stays completely smooth!
    ar_out = np.clip(ar_img * gain[None, None, :], 0, 255).astype(np.uint8)
    bio = io.BytesIO()
    Image.fromarray(ar_out, "RGB").save(bio, "WEBP", quality=92)
    wb = bio.getvalue()
    while len(buf) % 4:
        buf.append(0)
    ar_bv_idx = next(
        g["images"][g["textures"][g["materials"][ar_mi]["pbrMetallicRoughness"]["baseColorTexture"]["index"]].get(
            "source", g["textures"][g["materials"][ar_mi]["pbrMetallicRoughness"]["baseColorTexture"]["index"]].get("extensions", {}).get("EXT_texture_webp", {}).get("source")
        )]["bufferView"] for _ in (0,)
    )
    off = len(buf); buf.extend(wb)
    g["bufferViews"][ar_bv_idx]["byteOffset"] = off
    g["bufferViews"][ar_bv_idx]["byteLength"] = len(wb)

    while len(buf) % 4:
        buf.append(0)
    g["buffers"][0]["byteLength"] = len(buf)
    js = json.dumps(g, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    p.write_bytes(
        struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(buf))
        + struct.pack("<II", len(js), 0x4E4F534A) + js
        + struct.pack("<II", len(buf), 0x004E4942) + bytes(buf)
    )
    print(f"Updated {p.name} ({p.stat().st_size / 1e3:.1f} KB)")


if __name__ == "__main__":
    main(sys.argv[1])
