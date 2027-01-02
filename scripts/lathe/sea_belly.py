#!/usr/bin/env python3
"""
Job 429 · scripts/lathe/sea_belly.py — Evenly brighten the dark downward-facing white belly
of carved whales, dolphins, and sharks without creating zebra stripes or touching flippers.

Rules from review (`6bf612238`):
  - Lift ONLY truly white / neutral-pale belly pixels (low chroma & neutral/bright relative to dark dorsal back),
    never dark slate flanks, throat-groove shadows, or eyes.
  - Lift evenly along the body's length (`z`), avoiding pectoral flippers (`|x|` near flipper span).
  - Keep original shading texture detail (throat pleats, mottling) intact!

Usage:
    python3 scripts/lathe/sea_belly.py <species> <in.glb> <out.glb> [gain=1.35] [max_lum=218]
"""
from __future__ import annotations

import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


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


def _tex_source(g: dict, mat_idx: int) -> int:
    ti = g["materials"][mat_idx]["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    tex = g["textures"][ti]
    return int(tex["source"]) if tex.get("source") is not None else int(tex["extensions"]["EXT_texture_webp"]["source"])


def lift_belly(species: str, in_path: Path, out_path: Path, gain: float = 1.38, max_lum: float = 222.0) -> None:
    g, buf = _load(in_path)
    body = next((m for m in g["meshes"] if m.get("name", "").startswith("body")), g["meshes"][0])
    pr = body["primitives"][0]
    pos = _acc(g, buf, pr["attributes"]["POSITION"]).astype(np.float32)
    nrm = _acc(g, buf, pr["attributes"]["NORMAL"]).astype(np.float32)
    uv = _acc(g, buf, pr["attributes"]["TEXCOORD_0"]).astype(np.float32)
    tris = _acc(g, buf, pr["indices"]).reshape(-1, 3).astype(np.int32)

    si = _tex_source(g, pr["material"])
    bv = g["bufferViews"][g["images"][si]["bufferView"]]
    o = bv.get("byteOffset", 0)
    mime = g["images"][si].get("mimeType", "image/jpeg")
    im = np.asarray(Image.open(io.BytesIO(bytes(buf[o:o + bv["byteLength"]]))).convert("RGB"), dtype=np.float32)
    h, w = im.shape[:2]

    # Measure core torso half-width strictly near spine (excludes protruding pectoral flippers!)
    y_min, y_max = float(pos[:, 1].min()), float(pos[:, 1].max())
    z_min, z_max = float(pos[:, 2].min()), float(pos[:, 2].max())
    core = (pos[:, 2] > z_min + 0.12 * (z_max - z_min)) & (pos[:, 2] < z_max - 0.12 * (z_max - z_min))
    # Median |x| of upper-body flank verts gives true torso width independent of flippers
    upper_flank = core & (nrm[:, 1] > -0.15) & (nrm[:, 1] < 0.35)
    torso_half_w = float(np.percentile(np.abs(pos[upper_flank, 0]), 82)) if upper_flank.any() else float(np.percentile(np.abs(pos[:, 0]), 60))
    flipper_excl_x = torso_half_w * 0.86

    # Keep ONLY downward-facing central belly triangles (away from pectoral flippers!)
    t_pos = pos[tris].mean(axis=1)
    t_nrm = nrm[tris].mean(axis=1)
    belly_tri = (
        (t_nrm[:, 1] < -0.32)
        & (np.abs(t_pos[:, 0]) < flipper_excl_x)
        & (t_pos[:, 2] > z_min + 0.08 * (z_max - z_min))
        & (t_pos[:, 2] < z_max - 0.04 * (z_max - z_min))
    )

    # Sample dorsal luminance reference so "truly white/pale" scales cleanly per species
    dorsal = (nrm[:, 1] > 0.45) & (np.abs(pos[:, 0]) < flipper_excl_x)
    duv = uv[dorsal]
    drgb = im[np.clip((np.mod(duv[:, 1], 1.0) * (h - 1)).round().astype(int), 0, h - 1),
              np.clip((np.mod(duv[:, 0], 1.0) * (w - 1)).round().astype(int), 0, w - 1)]
    dorsal_lum = float(np.median(drgb.mean(axis=1))) if len(drgb) else 90.0

    # Paint a smooth feather mask for the eligible central-belly UV triangles
    mask_im = Image.new("L", (w, h), 0)
    dr = ImageDraw.Draw(mask_im)
    for tri in tris[belly_tri]:
        pts = [(float(np.mod(uv[vi, 0], 1.0) * (w - 1)), float(np.mod(uv[vi, 1], 1.0) * (h - 1))) for vi in tri]
        dr.polygon(pts, fill=255)
    m_arr = np.asarray(mask_im) > 0

    # Apply smooth luminance/chroma gate so ONLY truly pale/white belly pixels lift (never dark pleats or dark flanks!)
    lum = im.mean(axis=2)
    chroma = im.max(axis=2) - im.min(axis=2)
    # Gate smoothly ramps in above (dorsal_lum + 14) and stays soft across neutral pale tones
    lo_gate = max(88.0, dorsal_lum + 12.0)
    hi_gate = lo_gate + 36.0
    if species == "humpback":
        # Humpback ventral throat pleats & neutral gray mid-belly (chroma <= ~15) lift smoothly together,
        # while dark slate flanks (high chroma or low lum < 88) and dark groove shadows stay crisp!
        lo_gate = max(88.0, dorsal_lum - 2.0)
        hi_gate = lo_gate + 28.0
    pale_w = np.clip((lum - lo_gate) / (hi_gate - lo_gate), 0.0, 1.0)
    chroma_max = 26.0 if species == "humpback" else 38.0
    chroma_w = np.clip((chroma_max - chroma) / 16.0, 0.0, 1.0)
    w_lift = m_arr.astype(np.float32) * pale_w * chroma_w

    # Gentle uniform multiplicative lift toward `max_lum` (keeps every pleat & speck crisp!)
    lifted = np.minimum(im * gain, max_lum)
    im_out = im * (1.0 - w_lift[..., None]) + lifted * w_lift[..., None]

    # Encode preserving original format
    bio = io.BytesIO()
    pil_out = Image.fromarray(np.clip(im_out, 0, 255).astype(np.uint8), "RGB")
    if "webp" in mime:
        pil_out.save(bio, "WEBP", quality=90)
    elif "png" in mime:
        pil_out.save(bio, "PNG")
    else:
        pil_out.save(bio, "JPEG", quality=92, subsampling=0)
    raw_out = bio.getvalue()
    while len(buf) % 4:
        buf.append(0)
    off = len(buf)
    buf.extend(raw_out)
    bv["byteOffset"] = off
    bv["byteLength"] = len(raw_out)
    _save(out_path, g, buf)
    n_px = int((w_lift > 0.05).sum())
    print(f"[{species}] sea_belly: dorsal_lum={dorsal_lum:.1f} torso_hw={torso_half_w:.3f} belly_tris={int(belly_tri.sum())} lifted_px={n_px} gain={gain}")


if __name__ == "__main__":
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    gain = float(sys.argv[4]) if len(sys.argv) > 4 else 1.38
    ml = float(sys.argv[5]) if len(sys.argv) > 5 else 222.0
    lift_belly(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]), gain=gain, max_lum=ml)
