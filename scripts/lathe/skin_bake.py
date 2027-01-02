#!/usr/bin/env python3
"""
Offline multi-material micro-detail baker for phone builds (`scripts/lathe/skin_bake.py`).

Runs AFTER `pack.py` so phones receive finished mipmap-ready normal & ORM textures with ZERO runtime
bake stall and ZERO extra shader instructions. Matches `src/materials/tileSheet.ts` GLB green-up
tangent-space convention (`nx = -dx/inv`, `ny = +dy/inv` for row-down arrays) and RNM blending.

Usage:
  python3 skin_bake.py input.glb output.glb <worker|animal|robot|forklift|boat> [size=2048]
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


PRESETS: dict[str, dict[str, float]] = {
    "knit": {"tile_m": 0.055, "strength": 0.85, "rough_delta": 0.12, "slope": 3.6},
    "canvas": {"tile_m": 0.040, "strength": 0.45, "rough_delta": 0.08, "slope": 1.8},
    "leather": {"tile_m": 0.085, "strength": 0.72, "rough_delta": -0.06, "slope": 3.1},
    "skin_pores": {"tile_m": 0.028, "strength": 0.48, "rough_delta": -0.04, "slope": 2.0},
    "short_fur": {"tile_m": 0.050, "strength": 0.82, "rough_delta": 0.10, "slope": 3.4},
    "worn_wood": {"tile_m": 0.280, "strength": 0.85, "rough_delta": 0.06, "slope": 4.0},
    "cast_iron": {"tile_m": 0.130, "strength": 0.80, "rough_delta": 0.05, "slope": 3.6},
    "brushed_metal": {"tile_m": 0.110, "strength": 0.42, "rough_delta": -0.10, "slope": 1.9},
    "painted_metal": {"tile_m": 0.060, "strength": 0.12, "rough_delta": -0.02, "slope": 0.36},
    "none": {"tile_m": 1.000, "strength": 0.00, "rough_delta": 0.00, "slope": 0.0},
}

SLOTS_BY_KIND: dict[str, tuple[str, str, str, str]] = {
    "worker": ("knit", "canvas", "skin_pores", "none"),
    "animal": ("short_fur", "leather", "skin_pores", "none"),
    "robot": ("painted_metal", "brushed_metal", "cast_iron", "none"),
    "forklift": ("painted_metal", "brushed_metal", "cast_iron", "leather"),
    "boat": ("worn_wood", "cast_iron", "brushed_metal", "canvas"),
}


def _hash2(ix: np.ndarray, iy: np.ndarray, px: int, py: int, seed: int) -> np.ndarray:
    x = np.mod(ix, px).astype(np.uint32)
    y = np.mod(iy, py).astype(np.uint32)
    s_u = np.uint32((seed * 1442695041) & 0xFFFFFFFF)
    with np.errstate(over="ignore"):
        h = (x * np.uint32(374761393) + y * np.uint32(668265263) + s_u)
        h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177)
        h = h ^ (h >> np.uint32(16))
    return h.astype(np.float32) / 4294967296.0


def _tnoise(u: np.ndarray, v: np.ndarray, px: int, py: int, seed: int) -> np.ndarray:
    fx, fy = u * px, v * py
    ix, iy = np.floor(fx).astype(np.int32), np.floor(fy).astype(np.int32)
    tx, ty = fx - ix, fy - iy
    sx, sy = tx * tx * (3.0 - 2.0 * tx), ty * ty * (3.0 - 2.0 * ty)
    a = _hash2(ix, iy, px, py, seed)
    b = _hash2(ix + 1, iy, px, py, seed)
    c = _hash2(ix, iy + 1, px, py, seed)
    d = _hash2(ix + 1, iy + 1, px, py, seed)
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy


def make_tile(kind: str, s: int = 256) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Returns `(nx, ny, d_rough)` in GLB green-up convention."""
    if kind == "none":
        z = np.zeros((s, s), dtype=np.float32)
        return z, z, z
    ys, xs = np.mgrid[0:s, 0:s].astype(np.float32)
    u, v = xs / s, ys / s
    if kind == "knit":
        cu = (u * 12.0) % 1.0
        half = np.where(cu < 0.5, cu * 2.0, (1.0 - cu) * 2.0)
        yarn = np.sin(((v * 14.0 + half * 0.45) % 1.0) * math.pi) * np.sin(half * math.pi)
        h = np.clip(0.18 + yarn * 0.72 + (_tnoise(u, v, 32, 32, 11) - 0.5) * 0.12, 0, 1)
        rd = 0.28 - h * 0.36
    elif kind == "canvas":
        fx, fy = u * 26.0, v * 26.0
        warp = ((np.floor(fx).astype(np.int32) + np.floor(fy).astype(np.int32)) % 2) == 0
        wp = np.sin((fx % 1.0) * math.pi) * np.where(warp, 0.85, 0.45)
        fp = np.sin((fy % 1.0) * math.pi) * np.where(warp, 0.45, 0.85)
        h = np.clip(np.maximum(wp, fp) * 0.68 + 0.16 + (_tnoise(u, v, 44, 44, 23) - 0.5) * 0.08, 0, 1)
        rd = 0.18 - h * 0.20
    elif kind == "painted_metal":
        h = np.clip(0.50 + (_tnoise(u, v, 24, 24, 277) - 0.5) * 0.22 + (_tnoise(u, v, 48, 48, 283) - 0.5) * 0.12, 0, 1)
        rd = (0.50 - h) * 0.16
    elif kind == "brushed_metal":
        h = np.clip(0.32 + _tnoise(u, v, 6, 96, 239) * 0.38 + _tnoise(u, v, 12, 192, 251) * 0.20, 0, 1)
        rd = -0.30 + (1.0 - h) * 0.46
    elif kind == "short_fur":
        tuft = _tnoise(u, v, 36, 8, 97)
        strand = 0.5 + 0.5 * np.sin((u * 48.0 + _tnoise(u, v, 16, 4, 101) * 1.4) * math.tau)
        h = np.clip(0.15 + tuft * 0.45 + strand * 0.30 + _tnoise(u, v, 64, 16, 113) * 0.10, 0, 1)
        rd = 0.30 - h * 0.32
    elif kind == "worn_wood":
        pv = (v * 2.0) % 1.0
        seam = np.clip(np.minimum(pv, 1.0 - pv) / 0.055, 0, 1)
        ring = 0.5 + 0.5 * np.sin((v * 26.0 + _tnoise(u, v, 4, 16, 131) * 4.2) * math.tau)
        h = np.clip(seam * (0.42 + ring * 0.34 + _tnoise(u, v, 16, 64, 149) * 0.20), 0, 1)
        rd = 0.38 - h * 0.42
    elif kind == "leather":
        h = np.clip(0.30 + _tnoise(u, v, 20, 20, 37) * 0.48 + _tnoise(u, v, 40, 40, 53) * 0.22, 0, 1)
        rd = 0.34 - h * 0.52
    elif kind == "skin_pores":
        h = np.clip(0.35 + _tnoise(u, v, 36, 36, 71) * 0.45 + _tnoise(u, v, 72, 72, 83) * 0.20, 0, 1)
        rd = 0.22 - h * 0.32
    else:  # cast_iron
        h = np.clip(0.22 + _tnoise(u, v, 18, 18, 179) * 0.44 + _tnoise(u, v, 56, 56, 193) * 0.26, 0, 1)
        rd = 0.42 - h * 0.48
    slope = PRESETS[kind]["slope"]
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * slope
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * slope
    inv = 1.0 / np.sqrt(dx * dx + dy * dy + 1.0)
    # GLB green-up convention: row y increases downward (-Y world), so +dy faces UP (+ny)!
    return -dx * inv, dy * inv, rd


def classify_weights(kind: str, alb: np.ndarray, orm: np.ndarray | None, part_name: str = "") -> np.ndarray:
    r, g, b = alb[..., 0] / 255.0, alb[..., 1] / 255.0, alb[..., 2] / 255.0
    rough = orm[..., 1] / 255.0 if orm is not None else np.full_like(r, 0.72)
    metal = orm[..., 2] / 255.0 if orm is not None else np.zeros_like(r)
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    w = np.zeros((*r.shape, 4), dtype=np.float32)

    if kind == "worker":
        is_band = (sat < 0.14) & (lum > 0.56)
        is_orange = (r > 0.62) & (g > 0.18) & (g < 0.64) & (b < 0.30) & ((r - b) > 0.42)
        is_brown = (r > 0.12) & (r < 0.52) & (g > 0.06) & (g < 0.35) & (b < 0.24) & (r > g) & (g > b) & ((r - b) > 0.06)
        is_knit = (lum < 0.36) & ((b >= r * 0.95) | (sat < 0.18)) & (rough >= 0.62)
        is_skin = (r > 0.46) & (g > 0.30) & (b > 0.20) & (r > g) & (g > b) & ((r - b) >= 0.10) & ((r - b) <= 0.40) & (lum >= 0.42) & (lum <= 0.82)
        w[..., 1] = 1.0  # canvas default
        w[is_skin] = [0, 0, 0.94, 0.06]
        w[is_knit] = [0.92, 0.08, 0, 0]
        w[is_brown] = [0, 0.10, 0, 0.90]
        w[is_orange] = [0, 0.96, 0, 0.04]
        w[is_band] = [0, 0, 0, 1.0]
    elif kind == "robot":
        if "lamp" in part_name.lower() or "lens" in part_name.lower():
            w[..., 3] = 1.0
        else:
            is_lamp = (r > 0.72) & (g > 0.50) & (b < 0.45) & (rough < 0.35)
            is_steel = (metal > 0.58) | ((rough < 0.48) & (sat < 0.10))
            w[..., 0] = 0.90
            w[..., 1] = 0.10
            w[is_steel] = [0.10, 0.90, 0, 0]
            w[is_lamp] = [0, 0, 0, 1.0]
    elif kind == "forklift":
        is_rubber = (lum < 0.28) & (rough > 0.55) & (metal < 0.30)
        is_steel = (metal > 0.72) | ((lum > 0.44) & (sat < 0.09) & (metal > 0.35))
        is_cast = (metal > 0.32) & (lum >= 0.22) & (lum <= 0.46) & (sat < 0.12)
        w[..., 0] = 0.95
        w[..., 2] = 0.05
        w[is_cast] = [0.10, 0.10, 0.80, 0]
        w[is_steel] = [0, 0.95, 0.05, 0]
        w[is_rubber] = [0, 0, 0, 1.0]
    elif kind == "animal":
        is_nose = (lum < 0.16) & (rough < 0.55)
        is_collar = (b > r + 0.10) | ((r > 0.55) & (g < 0.25) & (b < 0.25))
        w[..., 0] = 0.96
        w[..., 1] = 0.04
        w[is_collar] = [0.05, 0.95, 0, 0]
        w[is_nose] = [0, 0.10, 0.90, 0]
    else:  # boat
        is_bronze = (metal > 0.50) & ((r - b) > 0.08)
        is_iron = (metal > 0.45) & ~is_bronze
        is_canvas = (rough > 0.86) & (r > 0.72) & (g > 0.72) & (b > 0.68)
        w[..., 0] = 0.96
        w[..., 1] = 0.04
        w[is_canvas] = [0.20, 0, 0, 0.80]
        w[is_iron] = [0.10, 0.85, 0.05, 0]
        w[is_bronze] = [0.05, 0.15, 0.80, 0]
    s = np.maximum(w.sum(axis=-1, keepdims=True), 1e-6)
    return w / s


def rnm_blend(base: np.ndarray, detail: np.ndarray) -> np.ndarray:
    tx, ty, tz = base[..., 0], base[..., 1], np.maximum(0.01, base[..., 2] + 1.0)
    ux, uy, uz = -detail[..., 0], -detail[..., 1], detail[..., 2]
    dtu = (tx * ux + ty * uy + tz * uz) / tz
    rx, ry, rz = tx * dtu - ux, ty * dtu - uy, tz * dtu - uz
    inv = 1.0 / np.maximum(np.sqrt(rx * rx + ry * ry + rz * rz), 1e-6)
    return np.stack([rx * inv, ry * inv, rz * inv], axis=-1)


def bake_glb(src: Path, dst: Path, kind: str, out_size: int = 2048, m_per_uv: float = 2.0) -> None:
    raw = src.read_bytes()
    jn = struct.unpack_from("<I", raw, 12)[0]
    g = json.loads(raw[20:20 + jn].decode("utf-8"))
    base = 28 + jn
    views = [raw[base + v.get("byteOffset", 0):base + v.get("byteOffset", 0) + v["byteLength"]] for v in g["bufferViews"]]
    # Keep untouched source bytes so shared images are never baked or re-encoded twice.
    src_views = list(views)
    slots = SLOTS_BY_KIND[kind]
    tiles = [make_tile(sk, 256) for sk in slots]

    def _tex_source(ti: int | None) -> int | None:
        if ti is None:
            return None
        t = g["textures"][ti]
        return t.get("extensions", {}).get("EXT_texture_webp", {}).get("source", t.get("source"))

    def _set_tex_source(ti: int, new_src: int) -> None:
        t = g["textures"][ti]
        if "EXT_texture_webp" in t.get("extensions", {}):
            t["extensions"]["EXT_texture_webp"]["source"] = new_src
        else:
            t["source"] = new_src

    def _clone_tex(orig_ti: int, data: bytes, mime: str) -> int:
        bv_idx = len(views)
        views.append(data)
        g["bufferViews"].append({"buffer": 0, "byteOffset": 0, "byteLength": len(data)})
        img_idx = len(g["images"])
        g["images"].append({"bufferView": bv_idx, "mimeType": mime})
        new_tex = json.loads(json.dumps(g["textures"][orig_ti]))
        ti_new = len(g["textures"])
        g["textures"].append(new_tex)
        _set_tex_source(ti_new, img_idx)
        return ti_new

    ys, xs = np.mgrid[0:out_size, 0:out_size].astype(np.float32)
    u = (xs + 0.5) / out_size
    v = (ys + 0.5) / out_size

    baked_n: dict[tuple[int, str], int] = {}
    baked_o: dict[tuple[int, str], int] = {}
    owned_n_img: set[int] = set()
    owned_o_img: set[int] = set()

    for mat in g.get("materials", []):
        pbr = mat.get("pbrMetallicRoughness", {})
        c_ti = pbr.get("baseColorTexture", {}).get("index")
        n_ti = mat.get("normalTexture", {}).get("index")
        o_ti = pbr.get("metallicRoughnessTexture", {}).get("index")
        c_src = _tex_source(c_ti)
        n_src = _tex_source(n_ti)
        o_src = _tex_source(o_ti)
        if n_src is None or c_src is None or n_ti is None:
            continue
        mat_name = mat.get("name", "")
        is_lamp_cls = kind == "robot" and ("lamp" in mat_name.lower() or "lens" in mat_name.lower())
        w_cls = "lamp" if is_lamp_cls else "std"
        n_key = (n_src, w_cls)
        o_key = (o_src, w_cls) if o_src is not None else None
        need_n = n_key not in baked_n
        need_o = o_src is not None and o_key not in baked_o
        if not need_n and not need_o:
            mat["normalTexture"]["index"] = baked_n[n_key]
            if o_ti is not None and o_key is not None and o_key in baked_o:
                pbr["metallicRoughnessTexture"]["index"] = baked_o[o_key]
            continue

        alb = np.asarray(Image.open(io.BytesIO(src_views[g["images"][c_src]["bufferView"]])).convert("RGB").resize((out_size, out_size), Image.BILINEAR), dtype=np.float32)
        nrm_u8 = np.asarray(Image.open(io.BytesIO(src_views[g["images"][n_src]["bufferView"]])).convert("RGB").resize((out_size, out_size), Image.BILINEAR), dtype=np.float32)
        orm = np.asarray(Image.open(io.BytesIO(src_views[g["images"][o_src]["bufferView"]])).convert("RGB").resize((out_size, out_size), Image.BILINEAR), dtype=np.float32) if o_src is not None else None
        w = classify_weights(kind, alb, orm, mat_name)

        dx = np.zeros((out_size, out_size), dtype=np.float32)
        dy = np.zeros((out_size, out_size), dtype=np.float32)
        d_r = np.zeros((out_size, out_size), dtype=np.float32)
        for ci, sk in enumerate(slots):
            if sk == "none":
                continue
            pr = PRESETS[sk]
            rep = m_per_uv / pr["tile_m"]
            tx = np.floor(((u * rep) % 1.0) * 256).astype(np.int32) & 255
            ty = np.floor(((v * rep) % 1.0) * 256).astype(np.int32) & 255
            tnx, tny, trd = tiles[ci]
            dx += tnx[ty, tx] * pr["strength"] * w[..., ci]
            dy += tny[ty, tx] * pr["strength"] * w[..., ci]
            d_r += trd[ty, tx] * pr["rough_delta"] * w[..., ci]

        if need_n:
            bn = nrm_u8 / 255.0 * 2.0 - 1.0
            bn /= np.maximum(np.linalg.norm(bn, axis=-1, keepdims=True), 1e-6)
            dl = np.sqrt(dx * dx + dy * dy + 1.0)
            dn = np.stack([dx / dl, dy / dl, 1.0 / dl], axis=-1)
            out_n = np.clip((rnm_blend(bn, dn) * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
            buf = io.BytesIO()
            Image.fromarray(out_n, mode="RGB").save(buf, "WEBP", quality=88, method=6)
            if n_src not in owned_n_img:
                owned_n_img.add(n_src)
                views[g["images"][n_src]["bufferView"]] = buf.getvalue()
                g["images"][n_src]["mimeType"] = "image/webp"
                baked_n[n_key] = n_ti
            else:
                baked_n[n_key] = _clone_tex(n_ti, buf.getvalue(), "image/webp")
        mat["normalTexture"]["index"] = baked_n[n_key]

        if orm is not None and o_src is not None and o_ti is not None and o_key is not None:
            if need_o:
                orm_out = orm.copy()
                orm_out[..., 1] = np.clip(orm[..., 1] + d_r * 255.0, 10, 255)
                obuf = io.BytesIO()
                Image.fromarray(orm_out.astype(np.uint8), mode="RGB").save(obuf, "WEBP", quality=86, method=6)
                if o_src not in owned_o_img:
                    owned_o_img.add(o_src)
                    views[g["images"][o_src]["bufferView"]] = obuf.getvalue()
                    g["images"][o_src]["mimeType"] = "image/webp"
                    baked_o[o_key] = o_ti
                else:
                    baked_o[o_key] = _clone_tex(o_ti, obuf.getvalue(), "image/webp")
            pbr["metallicRoughnessTexture"]["index"] = baked_o[o_key]

    blob = bytearray()
    for gv, d in zip(g["bufferViews"], views):
        blob += b"\x00" * (-len(blob) % 4)
        gv["byteOffset"] = len(blob)
        gv["byteLength"] = len(d)
        blob += d
    blob += b"\x00" * (-len(blob) % 4)
    g["buffers"][0]["byteLength"] = len(blob)
    j = json.dumps(g, separators=(",", ":")).encode("utf-8")
    j += b" " * (-len(j) % 4)
    total = 28 + len(j) + len(blob)
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(struct.pack("<IIIII", 0x46546C67, 2, total, len(j), 0x4E4F534A) + j + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    print(f"BAKED {dst.name} ({round(total / 1e6, 2)} MB, kind={kind}, size={out_size})")


if __name__ == "__main__":
    if len(sys.argv) < 4:
        sys.exit("Usage: python3 skin_bake.py input.glb output.glb <worker|animal|robot|forklift|boat> [size=2048] [m_per_uv=2.0]")
    bake_glb(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 2048, float(sys.argv[5]) if len(sys.argv) > 5 else 2.0)
