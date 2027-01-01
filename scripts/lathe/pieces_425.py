#!/usr/bin/env python3
"""
Job 425 · scripts/lathe/pieces_425.py — Exact-geometry builder for Port Sterling's 8 pieces.

Builds all 8 pieces as clean, WebP-compressed glTF 2.0 GLBs driven directly by the
orthographic elevation sheets in `docs/lathe/<name>/source/{body,body-normal,top}.png`:
  - container      (20 ft ISO red corrugated shipping container, real corrugation normal map)
  - parcel         (taped kraft cardboard shipping box, fits inside delivery-truck cargo bay)
  - barrier        (red/white striped work barrier on 2 galvanized posts & chamfered bases)
  - bus-stop       (weathered steel shelter + wooden bench + tinted see-through glass material)
  - doors          (riveted white/galvanized hinged steel door, pivot on hinge axis X=0)
  - brooms         (flared bristle street-sweeper disc brush + steel hub + spindle, pivot Y)
  - delivery-truck (cab + glass + mirrors + 4 wheel pivots + hollow open cargo bay + 2 door pivots)
  - sweeper        (compact yellow cab + glass + amber beacon + 4 wheel pivots + 2 mirror pivots + 2 rotary broom pivots)

Material policy:
  - 1 primary opaque PBR material (baseColor + metallicRoughness + OpenGL green-up normal).
  - Optional SINGLE second material: `glass` (`alphaMode: "BLEND"`, low roughness, doubleSided).
  - Vertex layout across every primitive: POSITION, NORMAL, TEXCOORD_0.

Usage:
    python3 scripts/lathe/pieces_425.py <refs_dir> <out_dir>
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
from scipy.ndimage import binary_dilation, distance_transform_edt, gaussian_filter, label

# ---------------------------------------------------------------------------
# Image, chroma-keying, despill & cropping helpers
# ---------------------------------------------------------------------------

def _load_rgb(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB"), dtype=np.uint8)


def _fg_mask(img: np.ndarray, bg_ref: np.ndarray | None = None, blue_thresh: float = 16.0, dist_thresh: float = 78.0, erode: int = 2) -> np.ndarray:
    """Compute a clean foreground mask with border-connected cobalt removal and edge erosion."""
    f = img.astype(np.float32)
    if bg_ref is None:
        border = np.concatenate([f[:8].reshape(-1, 3), f[-8:].reshape(-1, 3), f[:, :8].reshape(-1, 3), f[:, -8:].reshape(-1, 3)], axis=0)
        bg_ref = np.median(border, axis=0)
    is_blue_bg = bool(bg_ref[2] > bg_ref[0] + 50 and bg_ref[2] > bg_ref[1] + 50)
    dist = np.linalg.norm(f - bg_ref[None, None, :], axis=-1)
    if is_blue_bg:
        blue_dom = f[:, :, 2] - np.maximum(f[:, :, 0], f[:, :, 1])
        cand_bg = (dist < dist_thresh) | (blue_dom > blue_thresh)
    else:
        cand_bg = dist < 44.0
    lbl, _ = label(cand_bg)
    border_ids = set(lbl[0, :].tolist()) | set(lbl[-1, :].tolist()) | set(lbl[:, 0].tolist()) | set(lbl[:, -1].tolist())
    border_ids.discard(0)
    bg = np.isin(lbl, list(border_ids))
    # Also remove enclosed blue gaps (e.g. between barrier posts / under truck)
    if is_blue_bg:
        bg |= (dist < dist_thresh * 0.85) | ((f[:, :, 2] - np.maximum(f[:, :, 0], f[:, :, 1])) > blue_thresh + 10.0)
    if erode > 0:
        bg = binary_dilation(bg, iterations=erode)
    return ~bg


def _clean_bleed(img: np.ndarray, fg: np.ndarray, despill_blue: bool = True) -> np.ndarray:
    """Despill cobalt blue fringes near edges and bleed clean foreground RGB into empty pixels."""
    out = img.astype(np.float32).copy()
    if despill_blue:
        rim = fg & binary_dilation(~fg, iterations=4)
        mx = np.maximum(out[:, :, 0], out[:, :, 1])
        # Suppress blue spill strongly on rim, mildly everywhere on non-blue subjects
        out[:, :, 2] = np.where(rim, np.minimum(out[:, :, 2], mx + 3.0), np.minimum(out[:, :, 2], mx + 12.0))
    if (~fg).any() and fg.any():
        near = distance_transform_edt(~fg, return_distances=False, return_indices=True)
        out = out[tuple(near)]
    return np.clip(out, 0, 255).astype(np.uint8)


def _crop_quadrant(img: np.ndarray, row: int, col: int, bg_ref: np.ndarray | None = None, despill_blue: bool = True, erode: int = 2) -> np.ndarray:
    """Extract tightly cropped foreground from one 2x2 orthographic quadrant with clean edge bleed."""
    h, w = img.shape[:2]
    cell = img[row * h // 2:(row + 1) * h // 2, col * w // 2:(col + 1) * w // 2]
    fg_raw = _fg_mask(cell, bg_ref=bg_ref, erode=0)
    ys, xs = np.nonzero(fg_raw)
    if len(ys) < 16:
        return cell.copy()
    y0, y1, x0, x1 = int(ys.min()), int(ys.max()) + 1, int(xs.min()), int(xs.max()) + 1
    fg_tight = _fg_mask(cell, bg_ref=bg_ref, erode=erode)[y0:y1, x0:x1]
    if not fg_tight.any():
        fg_tight = fg_raw[y0:y1, x0:x1]
    return _clean_bleed(cell[y0:y1, x0:x1], fg_tight, despill_blue=despill_blue)


def _crop_top(img: np.ndarray, despill_blue: bool = True, erode: int = 2) -> np.ndarray:
    fg_raw = _fg_mask(img, erode=0)
    ys, xs = np.nonzero(fg_raw)
    if len(ys) < 16:
        return img.copy()
    y0, y1, x0, x1 = int(ys.min()), int(ys.max()) + 1, int(xs.min()), int(xs.max()) + 1
    fg_tight = _fg_mask(img, erode=erode)[y0:y1, x0:x1]
    if not fg_tight.any():
        fg_tight = fg_raw[y0:y1, x0:x1]
    return _clean_bleed(img[y0:y1, x0:x1], fg_tight, despill_blue=despill_blue)


def _unflare_band(cell: np.ndarray, y0_frac: float, y1_frac: float, out_w: int = 1024, out_h: int = 256) -> np.ndarray:
    """Stretch the foreground span of every horizontal row across a flared trapezoid (e.g. broom bristles)
    to a clean rectangle with zero backdrop pixels and straight vertical striations."""
    fg = _fg_mask(cell, erode=2)
    ys, xs = np.nonzero(fg)
    yb0, yb1 = int(ys.min()), int(ys.max()) + 1
    ry0 = yb0 + int((yb1 - yb0) * y0_frac)
    ry1 = yb0 + int((yb1 - yb0) * y1_frac)
    rows = []
    for y in range(ry0, max(ry0 + 1, ry1)):
        row_xs = np.nonzero(fg[y])[0]
        if len(row_xs) < 16:
            continue
        x0, x1 = int(row_xs[0]) + 4, int(row_xs[-1]) - 3
        if x1 <= x0 + 8:
            continue
        seg = cell[y, x0:x1].astype(np.float32)
        # Strict blue despill on bristles (bristles are neutral gray/black!)
        mx = np.maximum(seg[:, 0], seg[:, 1])
        seg[:, 2] = np.minimum(seg[:, 2], mx + 2.0)
        resampled = np.asarray(Image.fromarray(np.clip(seg, 0, 255).astype(np.uint8)[None, :, :]).resize((out_w, 1), Image.LANCZOS))
        rows.append(resampled[0])
    if not rows:
        return np.full((out_h, out_w, 3), 42, dtype=np.uint8)
    arr = np.stack(rows, axis=0)
    return np.asarray(Image.fromarray(arr).resize((out_w, out_h), Image.LANCZOS))


def _fit_tile(arr: np.ndarray, w: int, h: int) -> np.ndarray:
    return np.asarray(Image.fromarray(arr.astype(np.uint8)).resize((w, h), Image.LANCZOS))


def _sub(arr: np.ndarray, u0: float, v0: float, u1: float, v1: float) -> np.ndarray:
    h, w = arr.shape[:2]
    x0, x1 = max(0, int(round(u0 * w))), min(w, int(round(u1 * w)))
    y0, y1 = max(0, int(round(v0 * h))), min(h, int(round(v1 * h)))
    return arr[y0:max(y0 + 1, y1), x0:max(x0 + 1, x1)]


def _height_to_normal(height: np.ndarray, strength: float = 2.5) -> np.ndarray:
    hf = height.astype(np.float32)
    dx = np.roll(hf, -1, axis=1) - np.roll(hf, 1, axis=1)
    dy = np.roll(hf, 1, axis=0) - np.roll(hf, -1, axis=0)
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(hf)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    out = np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1)
    return np.clip(out * 255.0, 0, 255).astype(np.uint8)


def _make_tire_tread(w: int = 256, h: int = 128) -> tuple[np.ndarray, np.ndarray]:
    """Generate dark rubber radial tire tread albedo + normal map."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    ribs = np.sin(yy / h * 5.0 * 2.0 * math.pi) > -0.35
    lugs = np.sin(xx / w * 32.0 * 2.0 * math.pi + (yy / h > 0.5) * 0.8) > -0.25
    ht = (ribs & lugs).astype(np.float32)
    ht = gaussian_filter(ht, 0.9)
    val = (28.0 + ht * 16.0).astype(np.uint8)
    alb = np.stack([val, val, val + 1], axis=-1)
    return alb, _height_to_normal(ht, 2.8)


def _extract_wheel_cap(side_crop: np.ndarray, cx_f: float, cy_f: float, rad_f: float) -> np.ndarray:
    """Crop a square wheel/rim patch directly from the side elevation."""
    h, w = side_crop.shape[:2]
    r = int(round(rad_f * h))
    cx = int(round(cx_f * w))
    cy = int(round(cy_f * h))
    x0, x1 = max(0, cx - r), min(w, cx + r)
    y0, y1 = max(0, cy - r), min(h, cy + r)
    patch = side_crop[y0:y1, x0:x1].copy().astype(np.float32)
    # Despill any faint background reflection
    mx = np.maximum(patch[:, :, 0], patch[:, :, 1])
    patch[:, :, 2] = np.minimum(patch[:, :, 2], mx + 6.0)
    return _fit_tile(np.clip(patch, 0, 255).astype(np.uint8), 256, 256)


class PieceAtlas:
    def __init__(self, size: int = 1024):
        self.size = size
        self.alb = np.full((size, size, 3), 120, dtype=np.uint8)
        self.nrm = np.full((size, size, 3), [128, 128, 255], dtype=np.uint8)
        self.orm = np.full((size, size, 3), [255, 165, 0], dtype=np.uint8)

    def place(
        self,
        rect: tuple[int, int, int, int],
        alb: np.ndarray,
        rough: float = 0.62,
        metal: float = 0.15,
        nrm: np.ndarray | None = None,
        pad: int = 4,
    ) -> tuple[float, float, float, float]:
        x0, y0, x1, y1 = rect
        w, h = x1 - x0, y1 - y0
        if alb.ndim == 1:
            tile = np.broadcast_to(alb.astype(np.uint8), (h, w, 3)).copy()
        else:
            tile = _fit_tile(alb, w, h)
        self.alb[y0:y1, x0:x1] = tile
        self.orm[y0:y1, x0:x1, 0] = 255
        self.orm[y0:y1, x0:x1, 1] = int(round(max(0.05, min(1.0, rough)) * 255))
        self.orm[y0:y1, x0:x1, 2] = int(round(max(0.0, min(1.0, metal)) * 255))
        if nrm is not None:
            self.nrm[y0:y1, x0:x1] = _fit_tile(nrm, w, h)
        else:
            self.nrm[y0:y1, x0:x1] = [128, 128, 255]
        inv = 1.0 / self.size
        return ((x0 + pad) * inv, (y0 + pad) * inv, (x1 - pad) * inv, (y1 - pad) * inv)


# ---------------------------------------------------------------------------
# Mesh & GLB writer (supports named child nodes with real hinge pivots!)
# ---------------------------------------------------------------------------

class Geom:
    def __init__(self, material: int = 0):
        self.material = material
        self.pos: list[np.ndarray] = []
        self.nrm: list[np.ndarray] = []
        self.uv: list[np.ndarray] = []
        self.idx: list[np.ndarray] = []
        self.vc = 0

    def _add(self, p, n, u, t):
        b = self.vc
        p = np.asarray(p, dtype=np.float32)
        n = np.asarray(n, dtype=np.float32)
        u = np.asarray(u, dtype=np.float32)
        t = np.asarray(t, dtype=np.int32) + b
        self.pos.append(p); self.nrm.append(n); self.uv.append(u); self.idx.append(t)
        self.vc += len(p)

    def quad(self, p0, p1, p2, p3, uv_r: tuple[float, float, float, float], flip_u=False, flip_v=False, double=False):
        p0, p1, p2, p3 = map(lambda x: np.asarray(x, np.float32), (p0, p1, p2, p3))
        fn = np.cross(p1 - p0, p2 - p0)
        ln = float(np.linalg.norm(fn))
        n = fn / ln if ln > 1e-9 else np.array([0.0, 1.0, 0.0], np.float32)
        u0, v0, u1, v1 = uv_r
        ua, ub = (u1, u0) if flip_u else (u0, u1)
        va, vb = (v1, v0) if flip_v else (v0, v1)
        self._add([p0, p1, p2, p3], [n, n, n, n], [[ua, vb], [ub, vb], [ub, va], [ua, va]], [[0, 1, 2], [0, 2, 3]])
        if double:
            self._add([p0, p1, p2, p3], [-n, -n, -n, -n], [[ua, vb], [ub, vb], [ub, va], [ua, va]], [[0, 2, 1], [0, 3, 2]])

    def box(
        self,
        center: tuple[float, float, float],
        size: tuple[float, float, float],
        uvs: dict[str, tuple[float, float, float, float]] | tuple[float, float, float, float],
        inside: bool = False,
        flip_u_faces: tuple[str, ...] = (),
    ):
        cx, cy, cz = center
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        def g(face):
            return uvs[face] if isinstance(uvs, dict) else uvs
        corners = [
            (cx - hx, cy - hy, cz + hz), (cx + hx, cy - hy, cz + hz),
            (cx + hx, cy + hy, cz + hz), (cx - hx, cy + hy, cz + hz),
            (cx + hx, cy - hy, cz - hz), (cx - hx, cy - hy, cz - hz),
            (cx - hx, cy + hy, cz - hz), (cx + hx, cy + hy, cz - hz),
        ]
        faces = [
            ("front", 0, 1, 2, 3),  # +Z
            ("back",  4, 5, 6, 7),  # -Z
            ("right", 1, 4, 7, 2),  # +X
            ("left",  5, 0, 3, 6),  # -X
            ("top",   3, 2, 7, 6),  # +Y
            ("bot",   5, 4, 1, 0),  # -Y
        ]
        for fname, i0, i1, i2, i3 in faces:
            if not isinstance(uvs, dict) or fname in uvs:
                r = g(fname)
                fu = fname in flip_u_faces
                if inside:
                    self.quad(corners[i0], corners[i3], corners[i2], corners[i1], r, flip_u=fu)
                else:
                    self.quad(corners[i0], corners[i1], corners[i2], corners[i3], r, flip_u=fu)

    def frustum_box(
        self,
        center: tuple[float, float, float],
        size_bot: tuple[float, float],
        size_top: tuple[float, float],
        height: float,
        uv: tuple[float, float, float, float],
    ):
        """Chamfered trapezoidal block (e.g. concrete/rubber barrier base)."""
        cx, cy, cz = center
        bx, bz = size_bot[0] * 0.5, size_bot[1] * 0.5
        tx, tz = size_top[0] * 0.5, size_top[1] * 0.5
        y0, y1 = cy - height * 0.5, cy + height * 0.5
        c = [
            (cx - bx, y0, cz + bz), (cx + bx, y0, cz + bz),
            (cx + tx, y1, cz + tz), (cx - tx, y1, cz + tz),
            (cx + bx, y0, cz - bz), (cx - bx, y0, cz - bz),
            (cx - tx, y1, cz - tz), (cx + tx, y1, cz - tz),
        ]
        for i0, i1, i2, i3 in [(0,1,2,3),(4,5,6,7),(1,4,7,2),(5,0,3,6),(3,2,7,6),(5,4,1,0)]:
            self.quad(c[i0], c[i1], c[i2], c[i3], uv)

    def cylinder(
        self,
        center: tuple[float, float, float],
        radius: float,
        length: float,
        axis: str,
        segs: int,
        uv_side: tuple[float, float, float, float],
        uv_cap: tuple[float, float, float, float] | None = None,
        radius_top: float | None = None,
        open_caps: bool = False,
    ):
        r0 = radius
        r1 = radius if radius_top is None else radius_top
        cx, cy, cz = center
        hl = length * 0.5
        def ring(r, t):
            pts, nrms = [], []
            for i in range(segs + 1):
                a = 2.0 * math.pi * (i / segs)
                ca, sa = math.cos(a), math.sin(a)
                if axis == "y":
                    pts.append([cx + ca * r, cy + t, cz + sa * r]); nrms.append([ca, 0, sa])
                elif axis == "x":
                    pts.append([cx + t, cy + ca * r, cz + sa * r]); nrms.append([0, ca, sa])
                else:  # z
                    pts.append([cx + ca * r, cy + sa * r, cz + t]); nrms.append([ca, sa, 0])
            return np.asarray(pts, np.float32), np.asarray(nrms, np.float32)

        p0, n0 = ring(r0, -hl)
        p1, n1 = ring(r1, +hl)
        u0, v0, u1, v1 = uv_side
        us = np.linspace(u0, u1, segs + 1, dtype=np.float32)
        pos = np.vstack([p0, p1])
        nrm = np.vstack([n0, n1])
        uv = np.vstack([np.stack([us, np.full(segs + 1, v1, np.float32)], 1), np.stack([us, np.full(segs + 1, v0, np.float32)], 1)])
        tris = []
        s = segs + 1
        for i in range(segs):
            if axis == "y":
                tris.append([i, s + i, i + 1]); tris.append([i + 1, s + i, s + i + 1])
            else:
                tris.append([i, i + 1, s + i]); tris.append([i + 1, s + i + 1, s + i])
        self._add(pos, nrm, uv, tris)
        if not open_caps:
            uc = uv_cap or uv_side
            cu0, cv0, cu1, cv1 = uc
            cm_u, cm_v = 0.5 * (cu0 + cu1), 0.5 * (cv0 + cv1)
            ru, rv = 0.49 * (cu1 - cu0), 0.49 * (cv1 - cv0)
            for end, r, p_ring in [(-1, r0, p0), (1, r1, p1)]:
                if r < 1e-5:
                    continue
                if axis == "y":
                    cp = np.array([[cx, cy + end * hl, cz]], np.float32); cn = np.array([0, end, 0], np.float32)
                elif axis == "x":
                    cp = np.array([[cx + end * hl, cy, cz]], np.float32); cn = np.array([end, 0, 0], np.float32)
                else:
                    cp = np.array([[cx, cy, cz + end * hl]], np.float32); cn = np.array([0, 0, end], np.float32)
                ang = np.linspace(0, 2 * math.pi, segs + 1)
                cuv = np.vstack([[[cm_u, cm_v]], np.stack([cm_u + np.cos(ang) * ru, cm_v + np.sin(ang) * rv], 1)])
                cpos = np.vstack([cp, p_ring])
                cnrm = np.tile(cn, (len(cpos), 1))
                ctris = []
                for i in range(segs):
                    if (end > 0) ^ (axis == "y"):
                        ctris.append([0, 1 + i, 1 + i + 1])
                    else:
                        ctris.append([0, 1 + i + 1, 1 + i])
                self._add(cpos, cnrm, cuv, ctris)

    def build_dict(self):
        return (
            np.vstack(self.pos),
            np.vstack(self.nrm),
            np.vstack(self.uv),
            np.vstack(self.idx).astype(np.int32).reshape(-1),
        )


def _write_glb(
    out_path: Path,
    atlas: PieceAtlas,
    nodes_spec: list[dict],
    has_glass: bool = False,
    glass_rgba: tuple[int, int, int, int] = (92, 118, 132, 128),
    extras_root: dict | None = None,
) -> int:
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

    def enc_webp(arr: np.ndarray, mode: str, q: int = 90) -> int:
        bio = io.BytesIO()
        Image.fromarray(arr.astype(np.uint8), mode).save(bio, "WEBP", quality=q)
        return add_bytes(bio.getvalue())

    images = [
        {"bufferView": enc_webp(atlas.alb, "RGB", 90), "mimeType": "image/webp"},
        {"bufferView": enc_webp(atlas.orm, "RGB", 90), "mimeType": "image/webp"},
        {"bufferView": enc_webp(atlas.nrm, "RGB", 88), "mimeType": "image/webp"},
    ]
    textures = [
        {"sampler": 0, "extensions": {"EXT_texture_webp": {"source": 0}}},
        {"sampler": 0, "extensions": {"EXT_texture_webp": {"source": 1}}},
        {"sampler": 0, "extensions": {"EXT_texture_webp": {"source": 2}}},
    ]
    materials = [{
        "name": "piece_mat",
        "doubleSided": True,
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": 0},
            "metallicRoughnessTexture": {"index": 1},
            "metallicFactor": 1.0,
            "roughnessFactor": 1.0,
        },
        "normalTexture": {"index": 2},
    }]
    if has_glass:
        materials.append({
            "name": "glass",
            "alphaMode": "BLEND",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [glass_rgba[0] / 255.0, glass_rgba[1] / 255.0, glass_rgba[2] / 255.0, glass_rgba[3] / 255.0],
                "metallicFactor": 0.14,
                "roughnessFactor": 0.08,
            },
        })

    meshes = []
    nodes = []
    total_tris = 0
    for ni, sp in enumerate(nodes_spec):
        nd: dict = {"name": sp["name"]}
        if sp.get("translation"):
            nd["translation"] = [float(x) for x in sp["translation"]]
        if sp.get("rotation"):
            nd["rotation"] = [float(x) for x in sp["rotation"]]
        if sp.get("children"):
            nd["children"] = list(sp["children"])
        if sp.get("extras"):
            nd["extras"] = sp["extras"]
        geoms = [gm for gm in sp.get("geoms", []) if gm.vc > 0]
        if geoms:
            prims = []
            for gm in geoms:
                p, n, u, ix = gm.build_dict()
                total_tris += len(ix) // 3
                prims.append({
                    "attributes": {
                        "POSITION": add_acc(p, 5126, "VEC3", 34962, minmax=True),
                        "NORMAL": add_acc(n, 5126, "VEC3", 34962),
                        "TEXCOORD_0": add_acc(u, 5126, "VEC2", 34962),
                    },
                    "indices": add_acc(ix.astype("<u2") if len(p) < 65535 else ix.astype("<u4"),
                                       5123 if len(p) < 65535 else 5125, "SCALAR", 34963),
                    "material": gm.material,
                })
            nd["mesh"] = len(meshes)
            meshes.append({"name": sp["name"], "primitives": prims})
        nodes.append(nd)

    if extras_root:
        nodes[0].setdefault("extras", {}).update(extras_root)

    g = {
        "asset": {"version": "2.0", "generator": "scripts/lathe/pieces_425.py"},
        "extensionsUsed": ["EXT_texture_webp"],
        "extensionsRequired": ["EXT_texture_webp"],
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "textures": textures,
        "images": images,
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
    print(f"Wrote {out_path.name:20s}  {out_path.stat().st_size/1e3:6.1f} KB  {total_tris:5d} tris  mats={len(materials)}  nodes={len(nodes)}")
    return total_tris


# ---------------------------------------------------------------------------
# Eight Port Sterling piece builders
# ---------------------------------------------------------------------------

def build_container(refs: Path, out: Path):
    body = _load_rgb(refs / "container/body.png")
    top = _crop_top(_load_rgb(refs / "container/top.png"))
    q_front = _crop_quadrant(body, 0, 0)  # doors end
    q_back = _crop_quadrant(body, 0, 1)   # corrugated rear end
    q_left = _crop_quadrant(body, 1, 0)   # side
    q_right = _crop_quadrant(body, 1, 1)  # side
    xx_s = np.linspace(0, 26 * 2 * math.pi, 512, dtype=np.float32)[None, :]
    nrm_side = _height_to_normal(np.tile(np.sin(xx_s) * 0.5 + 0.5, (256, 1)), 4.5)
    xx_e = np.linspace(0, 10 * 2 * math.pi, 256, dtype=np.float32)[None, :]
    nrm_end = _height_to_normal(np.tile(np.sin(xx_e) * 0.5 + 0.5, (256, 1)), 4.2)
    xx_t = np.linspace(0, 26 * 2 * math.pi, 512, dtype=np.float32)[None, :]
    nrm_top = _height_to_normal(np.tile(np.sin(xx_t) * 0.5 + 0.5, (256, 1)), 3.2)

    atlas = PieceAtlas(1024)
    uv_s1 = atlas.place((0, 0, 1024, 340), q_left, 0.72, 0.35, nrm_side)
    uv_s2 = atlas.place((0, 340, 1024, 680), q_right, 0.72, 0.35, nrm_side)
    uv_f = atlas.place((0, 680, 320, 1024), q_front, 0.65, 0.45, nrm_end)
    uv_b = atlas.place((320, 680, 640, 1024), q_back, 0.72, 0.35, nrm_end)
    uv_t = atlas.place((640, 680, 1024, 1024), top, 0.74, 0.35, nrm_top)

    L, H, W = 6.06, 2.84, 2.44
    gm = Geom(0)
    gm.box((0, H * 0.5, 0), (W, H, L), {
        "front": uv_f, "back": uv_b, "right": uv_s1, "left": uv_s2, "top": uv_t, "bot": uv_b,
    })
    for lx in (-0.82, -0.28, 0.28, 0.82):
        gm.cylinder((lx, H * 0.5, L * 0.5 + 0.025), 0.026, H - 0.28, "y", 8, uv_f)
    _write_glb(out / "container.glb", atlas, [{"name": "container", "geoms": [gm]}], extras_root={"size": [W, H, L]})


def build_parcel(refs: Path, out: Path):
    body = _load_rgb(refs / "parcel/body.png")
    top = _crop_top(_load_rgb(refs / "parcel/top.png"))
    q_f = _crop_quadrant(body, 0, 0)
    q_b = _crop_quadrant(body, 0, 1)
    q_l = _crop_quadrant(body, 1, 0)
    # Gentle kraft fiber micro-grain instead of pebbly stucco
    nrm_cb = _height_to_normal(gaussian_filter(np.random.default_rng(3).normal(0, 1, (256, 256)).astype(np.float32), 1.6), 0.28)
    atlas = PieceAtlas(1024)
    uv_f = atlas.place((0, 0, 512, 512), q_f, 0.90, 0.0, nrm_cb)
    uv_b = atlas.place((512, 0, 1024, 512), q_b, 0.90, 0.0, nrm_cb)
    uv_l = atlas.place((0, 512, 512, 1024), q_l, 0.90, 0.0, nrm_cb)
    uv_t = atlas.place((512, 512, 1024, 1024), top, 0.88, 0.0, nrm_cb)

    W, H, D = 0.54, 0.37, 0.43
    gm = Geom(0)
    gm.box((0, H * 0.5, 0), (W, H, D), {"front": uv_f, "back": uv_b, "left": uv_l, "right": uv_l, "top": uv_t, "bot": uv_t})
    _write_glb(out / "parcel.glb", atlas, [{"name": "parcel", "geoms": [gm]}], extras_root={"size": [W, H, D]})


def build_barrier(refs: Path, out: Path):
    body = _load_rgb(refs / "barrier/body.png")
    q_f = _crop_quadrant(body, 0, 0, erode=2)
    q_b = _crop_quadrant(body, 0, 1, erode=2)
    # Exact red/white reflective board bounds (excluding blue edges & galvanized end posts)
    board_f = _sub(q_f, 0.056, 0.132, 0.942, 0.398)
    board_b = _sub(q_b, 0.056, 0.132, 0.942, 0.398)
    base_tex = _sub(q_f, 0.015, 0.84, 0.165, 0.985)
    post_tex = _sub(q_f, 0.056, 0.44, 0.088, 0.80)
    # Ensure zero blue spill on all three swatches
    for sw in (board_f, board_b, base_tex, post_tex):
        mx = np.maximum(sw[:, :, 0].astype(np.int16), sw[:, :, 1].astype(np.int16))
        sw[:, :, 2] = np.minimum(sw[:, :, 2], np.clip(mx + 4, 0, 255).astype(np.uint8))

    atlas = PieceAtlas(1024)
    uv_bf = atlas.place((0, 0, 1024, 300), board_f, 0.46, 0.10)
    uv_bb = atlas.place((0, 300, 1024, 600), board_b, 0.46, 0.10)
    uv_post = atlas.place((0, 600, 512, 1024), post_tex, 0.42, 0.82)
    uv_base = atlas.place((512, 600, 1024, 1024), base_tex, 0.88, 0.05)

    W, H = 2.00, 1.00
    gm = Geom(0)
    # 2 chamfered concrete/rubber feet + 2 galvanized steel posts with caps
    for sx in (-0.82, 0.82):
        gm.frustum_box((sx, 0.10, 0.0), (0.36, 0.62), (0.24, 0.46), 0.20, uv_base)
        gm.cylinder((sx, 0.59, 0.0), 0.036, 0.82, "y", 14, uv_post)
        gm.cylinder((sx, 1.005, 0.0), 0.044, 0.024, "y", 14, uv_post)
    # Striped reflective board mounted cleanly on front of posts + 4 hex bolts
    gm.box((0.0, 0.72, 0.055), (W, 0.34, 0.040), {"front": uv_bf, "back": uv_bb, "left": uv_post, "right": uv_post, "top": uv_post, "bot": uv_post})
    for bx in (-0.82, 0.82):
        for by in (0.62, 0.82):
            gm.cylinder((bx, by, 0.082), 0.018, 0.022, "z", 8, uv_post)
    _write_glb(out / "barrier.glb", atlas, [{"name": "barrier", "geoms": [gm]}], extras_root={"size": [W, H, 0.62]})


def build_bus_stop(refs: Path, out: Path):
    atlas = PieceAtlas(1024)
    uv_steel = atlas.place((0, 0, 512, 512), np.array([70, 84, 96], np.uint8), 0.54, 0.72)
    uv_wood = atlas.place((512, 0, 1024, 512), np.array([172, 114, 58], np.uint8), 0.66, 0.0)
    uv_bolt = atlas.place((0, 512, 512, 1024), np.array([128, 122, 112], np.uint8), 0.45, 0.80)
    uv_trim = atlas.place((512, 512, 1024, 1024), np.array([56, 66, 76], np.uint8), 0.58, 0.68)

    W, D, H = 3.74, 1.74, 2.70
    gm = Geom(0)
    for sx in (-W * 0.48, W * 0.48):
        for sz in (-D * 0.46, D * 0.46):
            gm.box((sx, H * 0.5, sz), (0.11, H - 0.14, 0.11), uv_steel)
            gm.box((sx, 0.02, sz), (0.28, 0.04, 0.28), uv_bolt)
    for sx in (-W * 0.16, W * 0.16):
        gm.box((sx, H * 0.49, -D * 0.46), (0.06, H - 0.22, 0.06), uv_trim)
    gm.box((0, H - 0.09, 0), (W + 0.22, 0.18, D + 0.18), uv_steel)
    gm.box((0, 0.16, -D * 0.46), (W * 0.96, 0.08, 0.08), uv_trim)
    for sx in (-W * 0.48, W * 0.48):
        gm.box((sx, 0.16, 0), (0.08, 0.08, D * 0.92), uv_trim)
    for sx in (-1.05, 1.05):
        gm.box((sx, 0.23, -0.35), (0.08, 0.46, 0.46), uv_steel)
        gm.box((sx, 0.72, -0.57), (0.08, 0.52, 0.08), uv_steel)
    for sz in (-0.50, -0.35, -0.20):
        gm.box((0, 0.48, sz), (2.42, 0.055, 0.12), uv_wood)
    for sy, sz in [(0.68, -0.58), (0.85, -0.60), (1.02, -0.62)]:
        gm.box((0, sy, sz), (2.42, 0.12, 0.055), uv_wood)

    gl = Geom(1)
    gl.quad((-W * 0.48, 0.20, -D * 0.46), (W * 0.48, 0.20, -D * 0.46), (W * 0.48, H - 0.18, -D * 0.46), (-W * 0.48, H - 0.18, -D * 0.46), (0, 0, 1, 1), double=True)
    for sx in (-W * 0.48, W * 0.48):
        gl.quad((sx, 0.20, -D * 0.46), (sx, 0.20, D * 0.46), (sx, H - 0.18, D * 0.46), (sx, H - 0.18, -D * 0.46), (0, 0, 1, 1), double=True)

    _write_glb(out / "bus-stop.glb", atlas, [{"name": "bus-stop", "geoms": [gm, gl]}], has_glass=True, glass_rgba=(84, 98, 112, 118), extras_root={"size": [W + 0.22, H, D + 0.18]})


def build_doors(refs: Path, out: Path):
    body = _load_rgb(refs / "doors/body.png")
    q_f = _crop_quadrant(body, 0, 0, erode=2)
    q_b = _crop_quadrant(body, 0, 1, erode=2)
    atlas = PieceAtlas(1024)
    uv_f = atlas.place((0, 0, 512, 1024), q_f, 0.56, 0.25)
    uv_b = atlas.place((512, 0, 1024, 1024), q_b, 0.46, 0.72)

    W, H, T = 0.88, 2.12, 0.055
    gm = Geom(0)
    gm.box((W * 0.5, H * 0.5, 0), (W, H, T), {"front": uv_f, "back": uv_b, "left": uv_b, "right": uv_b, "top": uv_b, "bot": uv_b})
    for hy in (0.34, 1.06, 1.78):
        gm.cylinder((0.0, hy, T * 0.5 + 0.015), 0.022, 0.16, "y", 10, uv_b)
    gm.box((W - 0.12, 1.06, T * 0.5 + 0.04), (0.16, 0.04, 0.05), uv_b)
    _write_glb(out / "doors.glb", atlas, [{"name": "door", "geoms": [gm]}], extras_root={"size": [W, H, T], "hingeAxis": "Y", "hingeAt": [0, 0, 0]})


def build_brooms(refs: Path, out: Path):
    body = _load_rgb(refs / "brooms/body.png")
    h, w = body.shape[:2]
    cell = body[:h // 2, :w // 2]
    # Un-flare trapezoid bristles per scanline so zero cobalt pixels can ever leak in!
    bristle = _unflare_band(cell, 0.42, 0.96, out_w=1024, out_h=256)
    top = _crop_top(_load_rgb(refs / "brooms/top.png"), despill_blue=True, erode=2)
    nrm_br = _height_to_normal(np.tile(np.sin(np.linspace(0, 72 * math.pi, 512, dtype=np.float32))[None, :] * 0.5 + 0.5, (256, 1)), 4.2)

    atlas = PieceAtlas(1024)
    uv_br = atlas.place((0, 0, 1024, 512), bristle, 0.92, 0.05, nrm_br, pad=8)
    uv_hub = atlas.place((0, 512, 512, 1024), top, 0.44, 0.80, pad=8)
    uv_st = atlas.place((512, 512, 1024, 1024), np.array([138, 140, 144], np.uint8), 0.36, 0.86)

    gm = Geom(0)
    gm.cylinder((0, 0.14, 0), 0.41, 0.28, "y", 32, uv_br, uv_cap=uv_hub, radius_top=0.25)
    gm.cylinder((0, 0.31, 0), 0.26, 0.065, "y", 26, uv_st, uv_cap=uv_hub)
    gm.cylinder((0, 0.42, 0), 0.042, 0.16, "y", 14, uv_st)
    _write_glb(out / "brooms.glb", atlas, [{"name": "broom", "geoms": [gm]}], extras_root={"size": [0.82, 0.50, 0.82], "spinAxis": "Y"})


def build_delivery_truck(refs: Path, out: Path):
    body = _load_rgb(refs / "delivery-truck/body.png")
    top = _crop_top(_load_rgb(refs / "delivery-truck/top.png"), despill_blue=True, erode=2)
    q_f = _crop_quadrant(body, 0, 0, erode=2)  # front cab
    q_b = _crop_quadrant(body, 0, 1, erode=2)  # rear open bay + taillights
    q_l = _crop_quadrant(body, 1, 0, erode=2)  # left side (cab on left)
    q_r = _crop_quadrant(body, 1, 1, erode=2)  # right side (cab on right)

    # Extract rich painted elevation sub-panels (strictly zero cobalt!)
    cargo_side_l = _sub(q_l, 0.222, 0.015, 0.992, 0.680)
    cargo_side_r = _sub(q_r, 0.008, 0.015, 0.778, 0.680)
    cab_front_nose = _sub(q_f, 0.105, 0.505, 0.895, 0.770)  # grille, headlights, turn signals, nose!
    cab_bumper_f = _sub(q_f, 0.100, 0.760, 0.900, 0.880)
    cab_side_l = _sub(q_l, 0.015, 0.505, 0.218, 0.755)
    cab_side_r = _sub(q_r, 0.782, 0.505, 0.985, 0.755)
    rear_bumper = _sub(q_b, 0.015, 0.715, 0.985, 0.905)  # red/amber/white taillights + step!
    bay_back = _sub(q_b, 0.16, 0.16, 0.84, 0.64)
    bay_floor = _sub(q_b, 0.10, 0.60, 0.90, 0.71)
    roof_cargo = _sub(top, 0.04, 0.02, 0.96, 0.67)
    roof_cab = _sub(top, 0.08, 0.68, 0.92, 0.86)
    tire_alb, tire_nrm = _make_tire_tread()
    # Front wheel rim centered at x=0.176 in q_l (side cab left), rear dual rim at x=0.683? Wait check exact rim center
    rim_cap = _extract_wheel_cap(q_l, 0.176, 0.815, 0.145)

    # Subtle riveted cargo panel normal map
    nrm_cargo = _height_to_normal(gaussian_filter(np.tile(np.sin(np.linspace(0, 8 * 2 * math.pi, 256, dtype=np.float32))[None, :] > 0.96, (128, 1)).astype(np.float32), 0.7), 1.0)

    atlas = PieceAtlas(1024)
    uv_white = atlas.place((0, 0, 128, 128), np.array([224, 222, 218], np.uint8), 0.42, 0.16)
    uv_dark = atlas.place((128, 0, 256, 128), np.array([46, 46, 50], np.uint8), 0.78, 0.18)
    uv_tire = atlas.place((256, 0, 512, 128), tire_alb, 0.90, 0.02, tire_nrm)
    uv_rim = atlas.place((512, 0, 768, 256), rim_cap, 0.42, 0.70)
    uv_rear = atlas.place((768, 0, 1024, 128), rear_bumper, 0.48, 0.25)
    uv_front_nose = atlas.place((0, 128, 512, 280), cab_front_nose, 0.36, 0.22)
    uv_bump = atlas.place((0, 280, 512, 360), cab_bumper_f, 0.68, 0.18)
    uv_cab_l = atlas.place((512, 256, 768, 512), cab_side_l, 0.40, 0.20)
    uv_cab_r = atlas.place((768, 256, 1024, 512), cab_side_r, 0.40, 0.20)
    uv_cargo_l = atlas.place((0, 360, 512, 680), cargo_side_l, 0.46, 0.18, nrm_cargo)
    uv_cargo_r = atlas.place((512, 512, 1024, 832), cargo_side_r, 0.46, 0.18, nrm_cargo)
    uv_bay_in = atlas.place((0, 680, 256, 1024), bay_back, 0.80, 0.12)
    uv_bay_fl = atlas.place((256, 680, 512, 832), bay_floor, 0.82, 0.08)
    uv_roof_c = atlas.place((256, 832, 512, 1024), roof_cargo, 0.56, 0.20)
    uv_roof_f = atlas.place((512, 832, 768, 1024), roof_cab, 0.42, 0.20)
    uv_door_in = atlas.place((768, 832, 1024, 1024), np.array([150, 152, 150], np.uint8), 0.50, 0.65)

    chassis = Geom(0)
    # Frame rails, fuel tank, side toolbox & front bumper
    chassis.box((0, 0.56, -0.05), (1.72, 0.22, 5.55), uv_dark)
    chassis.box((0, 0.60, 2.86), (2.06, 0.34, 0.22), {"front": uv_bump, "back": uv_dark, "left": uv_dark, "right": uv_dark, "top": uv_dark, "bot": uv_dark})
    chassis.box((-0.78, 0.52, -0.18), (0.48, 0.40, 0.96), uv_dark)  # fuel tank
    chassis.box((0.78, 0.52, -0.18), (0.48, 0.40, 0.96), uv_dark)   # battery/toolbox

    # Cab lower nose & roof (+Z)
    chassis.box((0, 1.12, 2.02), (2.04, 0.78, 1.66), {
        "front": uv_front_nose, "back": uv_white, "left": uv_cab_l, "right": uv_cab_r, "top": uv_white, "bot": uv_dark,
    })
    chassis.box((0, 2.12, 1.98), (2.00, 0.14, 1.56), {
        "top": uv_roof_f, "bot": uv_dark, "front": uv_white, "back": uv_white, "left": uv_white, "right": uv_white,
    })
    # Cab pillars, interior seats, steering wheel & windshield wipers
    for sx in (-0.94, 0.94):
        chassis.box((sx, 1.78, 2.76), (0.12, 0.62, 0.12), uv_white)
        chassis.box((sx, 1.78, 1.24), (0.16, 0.62, 0.16), uv_white)
        chassis.box((sx * 0.52, 1.38, 1.78), (0.48, 0.58, 0.48), uv_dark)
    chassis.cylinder((-0.44, 1.52, 2.28), 0.19, 0.04, "z", 12, uv_dark)
    for wx in (-0.42, 0.28):
        chassis.box((wx, 1.55, 2.80), (0.52, 0.035, 0.03), uv_dark)
    # Mirrors on steel arms
    for sx in (-1.0, 1.0):
        chassis.box((sx * 1.16, 1.74, 2.52), (0.24, 0.04, 0.04), uv_dark)
        chassis.box((sx * 1.26, 1.66, 2.52), (0.10, 0.42, 0.20), uv_dark)

    glass = Geom(1)
    glass.quad((-0.90, 1.48, 2.78), (0.90, 1.48, 2.78), (0.90, 2.06, 2.72), (-0.90, 2.06, 2.72), (0, 0, 1, 1), double=True)
    for sx in (-0.98, 0.98):
        glass.quad((sx, 1.48, 1.34), (sx, 1.48, 2.66), (sx, 2.05, 2.62), (sx, 2.05, 1.34), (0, 0, 1, 1), double=True)

    # OPEN HOLLOW CARGO BAY (real riveted exterior sides, dark plank interior, roof panel)
    t = 0.08
    chassis.box((0, 0.72, -0.89), (2.14, t, 3.98), {"top": uv_bay_fl, "bot": uv_dark, "left": uv_white, "right": uv_white, "front": uv_white, "back": uv_dark})
    chassis.box((0, 2.66, -0.89), (2.14, t, 3.98), {"top": uv_roof_c, "bot": uv_bay_in, "left": uv_white, "right": uv_white, "front": uv_white, "back": uv_white})
    chassis.box((0, 1.69, 1.06), (2.14, 1.94, t), {"front": uv_white, "back": uv_bay_in, "left": uv_white, "right": uv_white, "top": uv_white, "bot": uv_dark})
    # Left wall (-X exterior = cargo_side_l) & Right wall (+X exterior = cargo_side_r)
    chassis.box((-1.03, 1.69, -0.89), (t, 1.94, 3.98), {"left": uv_cargo_l, "right": uv_bay_in, "front": uv_white, "back": uv_white, "top": uv_white, "bot": uv_dark})
    chassis.box(( 1.03, 1.69, -0.89), (t, 1.94, 3.98), {"right": uv_cargo_r, "left": uv_bay_in, "front": uv_white, "back": uv_white, "top": uv_white, "bot": uv_dark})
    # Rear bumper + dual taillights + license recess
    chassis.box((0, 0.50, -2.88), (2.10, 0.36, 0.14), {"back": uv_rear, "front": uv_dark, "left": uv_dark, "right": uv_dark, "top": uv_dark, "bot": uv_dark})

    def make_wheel(name, x, z, dual=False):
        wg = Geom(0)
        if dual:
            for dx in (-0.13, 0.13):
                wg.cylinder((dx, 0, 0), 0.42, 0.21, "x", 24, uv_tire, uv_cap=uv_rim)
        else:
            wg.cylinder((0, 0, 0), 0.42, 0.25, "x", 24, uv_tire, uv_cap=uv_rim)
        return {"name": name, "translation": [x, 0.42, z], "geoms": [wg], "extras": {"pivotAxis": "X"}}

    dL_g = Geom(0); dL_g.box((0.49, 0.93, 0), (0.98, 1.86, 0.055), {"front": uv_door_in, "back": uv_cargo_l, "left": uv_white, "right": uv_white, "top": uv_white, "bot": uv_white})
    dR_g = Geom(0); dR_g.box((-0.49, 0.93, 0), (0.98, 1.86, 0.055), {"front": uv_door_in, "back": uv_cargo_r, "left": uv_white, "right": uv_white, "top": uv_white, "bot": uv_white})
    nodes = [
        {"name": "delivery-truck", "geoms": [chassis, glass], "children": [1, 2, 3, 4, 5, 6]},
        make_wheel("wheel_fl", -0.88, 1.98, False),
        make_wheel("wheel_fr",  0.88, 1.98, False),
        make_wheel("wheel_rl", -0.82, -1.62, True),
        make_wheel("wheel_rr",  0.82, -1.62, True),
        {"name": "door_l", "translation": [-0.99, 0.76, -2.88], "rotation": [0, -0.92, 0, 0.39], "geoms": [dL_g], "extras": {"pivotAxis": "Y", "openAngle": -1.8}},
        {"name": "door_r", "translation": [ 0.99, 0.76, -2.88], "rotation": [0,  0.92, 0, 0.39], "geoms": [dR_g], "extras": {"pivotAxis": "Y", "openAngle":  1.8}},
    ]
    _write_glb(out / "delivery-truck.glb", atlas, nodes, has_glass=True, glass_rgba=(74, 96, 112, 115), extras_root={"size": [2.52, 2.70, 5.90], "cargoBayInterior": [1.98, 1.86, 3.86]})


def build_sweeper(refs: Path, out: Path):
    body = _load_rgb(refs / "sweeper/body.png")
    top = _crop_top(_load_rgb(refs / "sweeper/top.png"), despill_blue=True, erode=2)
    q_f = _crop_quadrant(body, 0, 0, erode=2)
    q_b = _crop_quadrant(body, 0, 1, erode=2)
    q_l = _crop_quadrant(body, 1, 0, erode=2)
    q_r = _crop_quadrant(body, 1, 1, erode=2)

    # Painted sweeper elevation panels directly from the drawings!
    rear_hopper = _sub(q_b, 0.05, 0.21, 0.95, 0.65)   # big louvered radiator vent + latches
    rear_bumper = _sub(q_b, 0.02, 0.65, 0.98, 0.90)   # twin taillights + dark bumper + plate recess
    rear_top = _sub(q_b, 0.14, 0.11, 0.86, 0.21)      # molded dark cowling
    side_hopper_l = _sub(q_l, 0.48, 0.21, 0.98, 0.63) # yellow rear body w/ slatted vent & latch
    side_hopper_r = _sub(q_r, 0.02, 0.21, 0.52, 0.63)
    side_skirt_l = _sub(q_l, 0.02, 0.62, 0.98, 0.84)  # dark gray chassis skirt + wheel arches
    side_skirt_r = _sub(q_r, 0.02, 0.62, 0.98, 0.84)
    front_nose = _sub(q_f, 0.13, 0.64, 0.87, 0.74)    # yellow apron w/ twin headlights!
    front_bump = _sub(q_f, 0.14, 0.74, 0.86, 0.90)    # dark front bumper + broom mounts
    roof_vent = _sub(top, 0.12, 0.02, 0.88, 0.30)
    tire_alb, tire_nrm = _make_tire_tread()
    rim_cap = _extract_wheel_cap(q_l, 0.283, 0.790, 0.195)

    atlas = PieceAtlas(1024)
    uv_yel = atlas.place((0, 0, 128, 128), np.array([232, 178, 28], np.uint8), 0.42, 0.18)
    uv_dark = atlas.place((128, 0, 256, 128), np.array([50, 52, 56], np.uint8), 0.72, 0.24)
    uv_lamp = atlas.place((256, 0, 384, 128), np.array([240, 236, 224], np.uint8), 0.16, 0.12)
    uv_amb = atlas.place((384, 0, 512, 128), np.array([240, 128, 16], np.uint8), 0.18, 0.10)
    uv_tire = atlas.place((512, 0, 768, 128), tire_alb, 0.90, 0.02, tire_nrm)
    uv_rim = atlas.place((768, 0, 1024, 256), rim_cap, 0.40, 0.68)
    uv_br = atlas.place((0, 128, 256, 256), np.array([42, 42, 44], np.uint8), 0.92, 0.05)
    uv_rbump = atlas.place((256, 128, 768, 256), rear_bumper, 0.62, 0.24)
    uv_rhop = atlas.place((0, 256, 512, 640), rear_hopper, 0.44, 0.20)
    uv_shop_l = atlas.place((512, 256, 1024, 576), side_hopper_l, 0.44, 0.20)
    uv_shop_r = atlas.place((512, 576, 1024, 896), side_hopper_r, 0.44, 0.20)
    uv_skirt_l = atlas.place((0, 640, 512, 768), side_skirt_l, 0.70, 0.22)
    uv_skirt_r = atlas.place((0, 768, 512, 896), side_skirt_r, 0.70, 0.22)
    uv_fnose = atlas.place((0, 896, 384, 960), front_nose, 0.38, 0.20)
    uv_fbump = atlas.place((0, 960, 384, 1024), front_bump, 0.68, 0.22)
    uv_rtop = atlas.place((384, 896, 768, 1024), roof_vent, 0.46, 0.22)
    uv_rcowl = atlas.place((768, 896, 1024, 1024), rear_top, 0.68, 0.28)

    body_g = Geom(0)
    # Lower dark chassis skirt w/ painted side wheel-arch panels + front/rear bumpers
    body_g.box((0, 0.60, 0.0), (1.68, 0.56, 2.86), {
        "left": uv_skirt_l, "right": uv_skirt_r, "back": uv_rbump, "front": uv_fbump, "top": uv_dark, "bot": uv_dark,
    })
    # Rear yellow hopper body w/ louvered vent & side slatted vents!
    body_g.box((0, 1.44, -0.58), (1.66, 1.24, 1.56), {
        "back": uv_rhop, "left": uv_shop_l, "right": uv_shop_r, "front": uv_yel, "top": uv_rtop, "bot": uv_dark,
    })
    body_g.box((0, 2.12, -0.45), (1.26, 0.14, 1.20), {
        "back": uv_rcowl, "top": uv_rtop, "left": uv_dark, "right": uv_dark, "front": uv_dark, "bot": uv_dark,
    })
    # Cab roof, nose apron w/ twin headlights, & dark pillars
    body_g.box((0, 0.96, 1.28), (1.64, 0.30, 0.34), {
        "front": uv_fnose, "back": uv_dark, "left": uv_yel, "right": uv_yel, "top": uv_yel, "bot": uv_dark,
    })
    body_g.box((0, 2.08, 0.78), (1.62, 0.12, 1.28), uv_yel)
    # Twin roof work lamps above windshield
    for lx in (-0.54, 0.54):
        body_g.box((lx, 2.12, 1.38), (0.24, 0.11, 0.10), {"front": uv_lamp, "back": uv_dark, "left": uv_dark, "right": uv_dark, "top": uv_dark, "bot": uv_dark})
    for sx in (-0.75, 0.75):
        body_g.box((sx, 1.50, 1.32), (0.10, 1.12, 0.10), uv_dark)
        body_g.box((sx, 1.50, 0.22), (0.12, 1.12, 0.12), uv_dark)
    # Diagonal windshield wiper + seat + steering wheel
    body_g.box((-0.18, 1.48, 1.35), (0.04, 0.78, 0.03), uv_dark)
    body_g.box((0, 1.18, 0.56), (0.50, 0.62, 0.46), uv_dark)
    body_g.cylinder((0, 1.28, 1.05), 0.18, 0.05, "z", 12, uv_dark)
    # Amber beacon
    body_g.cylinder((0, 2.27, 0.80), 0.11, 0.26, "y", 14, uv_amb)
    for sx in (-0.54, 0.54):
        body_g.box((sx, 0.48, 1.60), (0.09, 0.09, 0.58), uv_dark)

    glass = Geom(1)
    glass.quad((-0.72, 1.08, 1.36), (0.72, 1.08, 1.36), (0.72, 2.02, 1.30), (-0.72, 2.02, 1.30), (0, 0, 1, 1), double=True)
    for sx in (-0.78, 0.78):
        glass.quad((sx, 1.08, 0.26), (sx, 1.08, 1.30), (sx, 2.02, 1.26), (sx, 2.02, 0.26), (0, 0, 1, 1), double=True)

    def make_wheel(name, x, z):
        wg = Geom(0); wg.cylinder((0, 0, 0), 0.34, 0.24, "x", 22, uv_tire, uv_cap=uv_rim)
        return {"name": name, "translation": [x, 0.34, z], "geoms": [wg], "extras": {"pivotAxis": "X"}}

    def make_broom(name, x):
        bg = Geom(0)
        bg.cylinder((0, -0.14, 0), 0.40, 0.28, "y", 24, uv_br, uv_cap=uv_rim, radius_top=0.24)
        bg.cylinder((0, 0.02, 0), 0.24, 0.06, "y", 18, uv_rim)
        return {"name": name, "translation": [x, 0.28, 1.88], "geoms": [bg], "extras": {"pivotAxis": "Y", "spin": True}}

    def make_mirror(name, sx):
        mg = Geom(0)
        mg.box((sx * 0.14, 0, 0), (0.28, 0.04, 0.04), uv_dark)
        mg.box((sx * 0.26, -0.12, 0), (0.10, 0.32, 0.16), uv_dark)
        return {"name": name, "translation": [sx * 0.78, 1.86, 1.26], "geoms": [mg], "extras": {"pivotAxis": "Y"}}

    nodes = [
        {"name": "sweeper", "geoms": [body_g, glass], "children": [1, 2, 3, 4, 5, 6, 7, 8]},
        make_wheel("wheel_fl", -0.78, 0.90),
        make_wheel("wheel_fr",  0.78, 0.90),
        make_wheel("wheel_rl", -0.78, -0.78),
        make_wheel("wheel_rr",  0.78, -0.78),
        make_broom("broom_l", -0.54),
        make_broom("broom_r",  0.54),
        make_mirror("mirror_l", -1.0),
        make_mirror("mirror_r",  1.0),
    ]
    _write_glb(out / "sweeper.glb", atlas, nodes, has_glass=True, glass_rgba=(76, 108, 128, 120), extras_root={"size": [2.10, 2.40, 3.60]})


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    refs, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    build_container(refs, out)
    build_parcel(refs, out)
    build_barrier(refs, out)
    build_bus_stop(refs, out)
    build_doors(refs, out)
    build_brooms(refs, out)
    build_delivery_truck(refs, out)
    build_sweeper(refs, out)


if __name__ == "__main__":
    main()
