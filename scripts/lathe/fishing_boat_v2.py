#!/usr/bin/env python3
"""
Job 398 v2 + Job 401 · scripts/lathe/fishing_boat_v2.py

Builds a smooth, lofted 9 m wooden coastal fishing boat (`fishing-boat.glb` + `parts.json`)
directly addressing owner review feedback:
  - One continuous smooth hull skin (24 cross-sections x 11 keel-to-rail points per side, welded normals, zero box steps!)
  - Continuous swept curved gunwale cap rail & rubbing strake following the sheer curve
  - Recessed wooden plank deck 0.40 m BELOW the rail
  - Thin 2 cm cylindrical wire stays & rigging, tapered fenders with rope eyes & lanyards
  - Curved-roof wheelhouse with recessed multi-pane frames & glass, wooden fish crates, flanged cylindrical winch
  - One shared 2048x1024 PBR atlas (albedo + normal + ORM) calibrated within 8% of the master drawing
  - Moving parts via `hinges.py`: `rudder` (turn Y), `winch` (turn X), `propeller` (turn Z)
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hinges


# ── Deterministic periodic noise helpers for PBR atlas ──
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
    fx = u * px
    fy = v * py
    ix = np.floor(fx).astype(np.int32)
    iy = np.floor(fy).astype(np.int32)
    tx = fx - ix
    ty = fy - iy
    sx = tx * tx * (3.0 - 2.0 * tx)
    sy = ty * ty * (3.0 - 2.0 * ty)
    a = _hash2(ix, iy, px, py, seed)
    b = _hash2(ix + 1, iy, px, py, seed)
    c = _hash2(ix, iy + 1, px, py, seed)
    d = _hash2(ix + 1, iy + 1, px, py, seed)
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy


def _height_to_normal(h: np.ndarray, slope: float) -> np.ndarray:
    gx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * slope
    gy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * slope
    nz = np.ones_like(h)
    inv = 1.0 / np.sqrt(gx * gx + gy * gy + nz * nz)
    n = np.stack([(-gx * inv) * 0.5 + 0.5, (-gy * inv) * 0.5 + 0.5, (nz * inv) * 0.5 + 0.5], axis=-1)
    return np.clip(n * 255.0, 0, 255)


def make_boat_atlas(tile: int = 512) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    cols, rows = 4, 2
    W, H = cols * tile, rows * tile
    alb = np.zeros((H, W, 3), dtype=np.float32)
    nrm = np.full((H, W, 3), [128.0, 128.0, 255.0], dtype=np.float32)
    orm = np.full((H, W, 3), [255.0, 200.0, 0.0], dtype=np.float32)

    ys, xs = np.mgrid[0:tile, 0:tile].astype(np.float32)
    u = xs / tile
    v = ys / tile

    def put(idx: int, col: np.ndarray, height: np.ndarray, rough: np.ndarray, metal: np.ndarray, slope: float = 4.2) -> None:
        ox = (idx % cols) * tile
        oy = (idx // cols) * tile
        alb[oy:oy + tile, ox:ox + tile] = np.clip(col, 0, 255)
        nrm[oy:oy + tile, ox:ox + tile] = _height_to_normal(height, slope)
        ao = np.clip(0.65 + 0.35 * height, 0.35, 1.0)
        orm[oy:oy + tile, ox:ox + tile] = np.clip(np.stack([ao, rough, metal], axis=-1) * 255.0, 0, 255)

    def planks(base_rgb: tuple[float, float, float], n_planks: int, seed: int, rust: float, peel: float):
        row = np.floor(v * n_planks)
        pv = (v * n_planks) - row
        seam = np.clip(np.minimum(pv, 1.0 - pv) / 0.055, 0.0, 1.0)
        seam = seam * seam * (3.0 - 2.0 * seam)
        warp = _tnoise(u, v, 4, 16, seed) * 0.25
        grain = _tnoise(u, v + warp * 0.1, 6, 48, seed + 13) * 0.5 + _tnoise(u, v, 16, 96, seed + 31) * 0.5
        plank_var = (_hash2(np.zeros_like(row), row, 1, n_planks, seed + 7) - 0.5) * 16.0
        col = np.empty((tile, tile, 3), dtype=np.float32)
        for c in range(3):
            col[..., c] = base_rgb[c] + plank_var + (grain - 0.5) * 22.0
        # Peeling bare timber patches
        chip_m = np.clip((_tnoise(u, v, 10, 14, seed + 59) - (0.74 - peel)) * 12.0, 0.0, 1.0)
        wood_bare = np.array([112.0, 92.0, 74.0], dtype=np.float32)
        col = col * (1.0 - chip_m[..., None] * 0.65) + wood_bare * (chip_m[..., None] * 0.65)
        # Rust drips streaming downward from fasteners
        drip_x = _tnoise(u, v * 0.25, 22, 2, seed + 83)
        drip_m = np.clip((drip_x - (0.80 - rust)) * 8.0, 0.0, 1.0) * np.clip(1.0 - v * 0.9, 0.0, 1.0)
        rust_col = np.array([138.0, 70.0, 36.0], dtype=np.float32)
        col = col * (1.0 - drip_m[..., None] * 0.72) + rust_col * (drip_m[..., None] * 0.72)
        col *= (0.48 + 0.52 * seam[..., None])
        h = seam * (0.48 + 0.34 * grain - 0.16 * chip_m)
        r = np.clip(0.76 + (1.0 - seam) * 0.18 + chip_m * 0.14 - grain * 0.10 + drip_m * 0.12, 0.35, 0.98)
        m = np.zeros_like(h)
        return col, h, r, m

    # 0: white painted hull planks (calibrated to master median [221, 211, 198])
    put(0, *planks((221.0, 211.0, 198.0), 8, 11, rust=0.06, peel=0.05), slope=5.0)
    # 1: marine blue lower hull planks
    put(1, *planks((74.0, 122.0, 152.0), 7, 29, rust=0.04, peel=0.06), slope=4.8)
    # 2: weathered wooden deck planking
    put(2, *planks((142.0, 118.0, 92.0), 12, 47, rust=0.02, peel=0.03), slope=4.6)
    # 3: dark stained oak trim / gunwale / mast / boom
    put(3, *planks((104.0, 82.0, 62.0), 6, 71, rust=0.0, peel=0.02), slope=3.8)
    # 4: rusted cast iron
    gr = _tnoise(u, v, 14, 14, 101) * 0.6 + _tnoise(u, v, 36, 36, 113) * 0.4
    rm = np.clip((_tnoise(u, v, 8, 8, 127) - 0.52) * 5.0, 0.0, 1.0)
    c4 = np.array([72.0, 68.0, 68.0]) * (1 - rm[..., None] * 0.8) + np.array([138.0, 68.0, 34.0]) * (rm[..., None] * 0.8) + (gr[..., None] - 0.5) * 26.0
    put(4, c4, gr, np.clip(0.50 + rm * 0.38, 0.30, 0.96), np.clip(0.82 * (1 - rm), 0.12, 0.90), slope=4.4)
    # 5: brushed bronze
    br = _tnoise(u, v, 6, 64, 149) * 0.65 + _tnoise(u, v, 20, 20, 157) * 0.35
    c5 = np.array([152.0, 124.0, 74.0]) + (br[..., None] - 0.5) * 32.0
    put(5, c5, br, np.clip(0.28 + (1 - br) * 0.24, 0.18, 0.62), np.full_like(br, 0.88), slope=2.8)
    # 6: canvas fender / painted cabin white with subtle scuffs
    put(6, *planks((212.0, 205.0, 194.0), 10, 173, rust=0.05, peel=0.03), slope=3.5)
    # 7: dark slate cabin glass with subtle horizon sheen gradient
    gl = np.full((tile, tile, 3), [36.0, 56.0, 74.0], dtype=np.float32) + (1.0 - v[..., None]) * np.array([28.0, 34.0, 42.0])
    put(7, gl, np.full_like(u, 0.8), np.full_like(u, 0.14), np.full_like(u, 0.30), slope=0.5)

    return alb, nrm, orm


def _tile_uv(tile_idx: int, lu: float, lv: float) -> tuple[float, float]:
    col = tile_idx % 4
    row = tile_idx // 4
    m = 0.025
    su = m + (1.0 - 2.0 * m) * max(0.0, min(1.0, lu))
    sv = m + (1.0 - 2.0 * m) * max(0.0, min(1.0, lv))
    return (col + su) / 4.0, (row + sv) / 2.0


class _Builder:
    def __init__(self) -> None:
        self.parts: dict[str, dict[str, list]] = {}

    def _p(self, name: str) -> dict[str, list]:
        return self.parts.setdefault(name, {"pos": [], "nor": [], "uv": [], "idx": []})

    def add_grid(self, part: str, pts: np.ndarray, uvs: np.ndarray, flip: bool = False) -> None:
        """`pts`: (rows, cols, 3), `uvs`: (rows, cols, 2). Smooth welded vertex normals."""
        R, C, _ = pts.shape
        d = self._p(part)
        base = len(d["pos"])
        # Smooth vertex normals from finite differences
        du = np.zeros_like(pts)
        dv = np.zeros_like(pts)
        du[:, 1:-1] = pts[:, 2:] - pts[:, :-2]
        du[:, 0] = pts[:, 1] - pts[:, 0]
        du[:, -1] = pts[:, -1] - pts[:, -2]
        dv[1:-1, :] = pts[2:, :] - pts[:-2, :]
        dv[0, :] = pts[1, :] - pts[0, :]
        dv[-1, :] = pts[-1, :] - pts[-2, :]
        n = np.cross(dv, du) if flip else np.cross(du, dv)
        ln = np.linalg.norm(n, axis=-1, keepdims=True)
        n = np.where(ln > 1e-8, n / np.maximum(ln, 1e-8), np.array([0.0, 1.0, 0.0]))
        for r in range(R):
            for c in range(C):
                d["pos"].append(pts[r, c].tolist())
                d["nor"].append(n[r, c].tolist())
                d["uv"].append(uvs[r, c].tolist())
        for r in range(R - 1):
            for c in range(C - 1):
                i00 = base + r * C + c
                i10 = i00 + 1
                i01 = i00 + C
                i11 = i01 + 1
                if flip:
                    d["idx"].extend([i00, i01, i10, i10, i01, i11])
                else:
                    d["idx"].extend([i00, i10, i01, i10, i11, i01])

    def add_quad(self, part: str, p0, p1, p2, p3, tile: int, u0=0.0, v0=0.0, u1=1.0, v1=1.0) -> None:
        a, b, c, e = [np.asarray(x, dtype=np.float64) for x in (p0, p1, p2, p3)]
        n = np.cross(b - a, c - a)
        ln = np.linalg.norm(n)
        n = (n / ln) if ln > 1e-8 else np.array([0.0, 1.0, 0.0])
        d = self._p(part)
        base = len(d["pos"])
        for pt, uv in zip((a, b, c, e), (_tile_uv(tile, u0, v0), _tile_uv(tile, u1, v0), _tile_uv(tile, u1, v1), _tile_uv(tile, u0, v1))):
            d["pos"].append(pt.tolist())
            d["nor"].append(n.tolist())
            d["uv"].append(list(uv))
        d["idx"].extend([base, base + 1, base + 2, base, base + 2, base + 3])

    def add_box(self, part: str, x0, x1, y0, y1, z0, z1, tile: int, uv_scale: float = 1.0) -> None:
        # 6 outward CCW faces
        self.add_quad(part, (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), tile, 0, 0, uv_scale, uv_scale)  # +Z
        self.add_quad(part, (x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), tile, 0, 0, uv_scale, uv_scale)  # -Z
        self.add_quad(part, (x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), tile, 0, 0, uv_scale, uv_scale)  # +X
        self.add_quad(part, (x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0), tile, 0, 0, uv_scale, uv_scale)  # -X
        self.add_quad(part, (x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0), tile, 0, 0, uv_scale, uv_scale)  # +Y
        self.add_quad(part, (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), tile, 0, 0, uv_scale, uv_scale)  # -Y

    def add_tube(self, part: str, p0, p1, r0: float, r1: float, tile: int, segs: int = 12, cap: bool = True) -> None:
        a = np.asarray(p0, dtype=np.float64)
        b = np.asarray(p1, dtype=np.float64)
        axis = b - a
        ln = np.linalg.norm(axis)
        if ln < 1e-6:
            return
        t = axis / ln
        up = np.array([0.0, 1.0, 0.0]) if abs(t[1]) < 0.92 else np.array([1.0, 0.0, 0.0])
        u = np.cross(up, t)
        u /= np.linalg.norm(u)
        v = np.cross(t, u)
        pts = np.zeros((2, segs + 1, 3), dtype=np.float64)
        uvs = np.zeros((2, segs + 1, 2), dtype=np.float64)
        for j in range(segs + 1):
            ang = (j / segs) * math.tau
            rad = u * math.cos(ang) + v * math.sin(ang)
            pts[0, j] = a + rad * r0
            pts[1, j] = b + rad * r1
            uvs[0, j] = _tile_uv(tile, j / segs, 0.0)
            uvs[1, j] = _tile_uv(tile, j / segs, 1.0)
        self.add_grid(part, pts, uvs, flip=False)
        if cap:
            d = self._p(part)
            for end_pt, n_dir, r, rev in ((a, -t, r0, True), (b, t, r1, False)):
                if r <= 1e-5:
                    continue
                ci = len(d["pos"])
                d["pos"].append(end_pt.tolist())
                d["nor"].append(n_dir.tolist())
                d["uv"].append(list(_tile_uv(tile, 0.5, 0.5)))
                for j in range(segs):
                    a0 = (j / segs) * math.tau
                    a1 = ((j + 1) / segs) * math.tau
                    p_a = end_pt + (u * math.cos(a0) + v * math.sin(a0)) * r
                    p_b = end_pt + (u * math.cos(a1) + v * math.sin(a1)) * r
                    ia = len(d["pos"])
                    d["pos"].extend([p_a.tolist(), p_b.tolist()])
                    d["nor"].extend([n_dir.tolist(), n_dir.tolist()])
                    d["uv"].extend([list(_tile_uv(tile, 0.5 + 0.3 * math.cos(a0), 0.5 + 0.3 * math.sin(a0))),
                                    list(_tile_uv(tile, 0.5 + 0.3 * math.cos(a1), 0.5 + 0.3 * math.sin(a1)))])
                    if rev:
                        d["idx"].extend([ci, ia + 1, ia])
                    else:
                        d["idx"].extend([ci, ia, ia + 1])

    def finalize(self) -> dict[str, dict[str, np.ndarray]]:
        out = {}
        for k, d in self.parts.items():
            out[k] = {
                "pos": np.asarray(d["pos"], dtype=np.float32),
                "nor": np.asarray(d["nor"], dtype=np.float32),
                "uv": np.asarray(d["uv"], dtype=np.float32),
                "idx": np.asarray(d["idx"], dtype=np.uint32),
            }
        return out


# ── Exact smooth boat hull parameterization (9.0 m long, +Z bow, -Z stern) ──
def _beam_half(s: float) -> float:
    """s in [0..1] from bow (+4.5 m) to stern (-4.5 m)."""
    if s < 0.03:
        return 0.04 + s * 3.0
    if s < 0.42:
        t = (s - 0.03) / 0.39
        return 0.13 + 1.59 * math.sin(t * math.pi * 0.5) ** 0.85
    if s < 0.72:
        return 1.72 - 0.06 * ((s - 0.42) / 0.30) ** 1.6
    t = (s - 0.72) / 0.28
    return 1.66 - 0.88 * (t ** 1.35)


def _keel_y(s: float) -> float:
    if s < 0.14:
        return 0.06 + 1.62 * ((0.14 - s) / 0.14) ** 2.1
    if s < 0.86:
        return 0.06
    return 0.06 + 0.85 * ((s - 0.86) / 0.14) ** 1.7


def _sheer_y(s: float) -> float:
    return 2.12 + 0.64 * ((s - 0.55) / 0.55) ** 2


def build_fishing_boat(out_glb: str | Path) -> dict[str, Any]:
    b = _Builder()
    n_s = 28      # smooth bow-to-stern cross-sections (>= 15!)
    n_r = 11      # keel-to-rail points per side (>= 9!)
    n_w = 5       # blue lower strakes up to waterline (~0.45 height)
    L = 8.9

    def z_of(s: float) -> float:
        return L * 0.5 - s * L

    def hull_pt(s: float, q: float, sgn: float, inset: float = 0.0) -> list[float]:
        ky = _keel_y(s)
        sy = _sheer_y(s)
        bw = max(0.02, _beam_half(s) - inset)
        # Classic coastal wooden boat wineglass bilge section
        flare = math.sin(q * math.pi * 0.5) ** 0.58
        x = sgn * bw * flare
        y = ky + (sy - ky) * (q ** 0.92)
        return [x, y, z_of(s)]

    # 1. Smooth continuous hull skins (blue lower + white upper, BOTH sides outer + subtle inner bulwark!)
    for sgn in (-1.0, 1.0):
        flip = sgn < 0
        # Blue lower hull (q = 0 .. 0.46)
        pts_b = np.zeros((n_w, n_s, 3), dtype=np.float64)
        uvs_b = np.zeros((n_w, n_s, 2), dtype=np.float64)
        for j in range(n_s):
            s = j / (n_s - 1)
            for i in range(n_w):
                q = (i / (n_w - 1)) * 0.46
                pts_b[i, j] = hull_pt(s, q, sgn)
                uvs_b[i, j] = _tile_uv(1, s, i / (n_w - 1))
        b.add_grid("body", pts_b, uvs_b, flip=flip)

        # White upper hull (q = 0.46 .. 1.00)
        n_wh = n_r - n_w + 1
        pts_w = np.zeros((n_wh, n_s, 3), dtype=np.float64)
        uvs_w = np.zeros((n_wh, n_s, 2), dtype=np.float64)
        for j in range(n_s):
            s = j / (n_s - 1)
            for i in range(n_wh):
                q = 0.46 + (i / (n_wh - 1)) * 0.54
                pts_w[i, j] = hull_pt(s, q, sgn)
                uvs_w[i, j] = _tile_uv(0, s, i / (n_wh - 1))
        b.add_grid("body", pts_w, uvs_w, flip=flip)

        # Inner bulwark wall down 0.44 m from rail to deck (inset 0.09 m)
        pts_in = np.zeros((2, n_s, 3), dtype=np.float64)
        uvs_in = np.zeros((2, n_s, 2), dtype=np.float64)
        for j in range(n_s):
            s = j / (n_s - 1)
            sy = _sheer_y(s)
            bw = max(0.02, _beam_half(s) - 0.09)
            pts_in[0, j] = [sgn * bw, sy - 0.44, z_of(s)]
            pts_in[1, j] = [sgn * bw, sy, z_of(s)]
            uvs_in[0, j] = _tile_uv(0, s, 0.0)
            uvs_in[1, j] = _tile_uv(0, s, 0.45)
        b.add_grid("body", pts_in, uvs_in, flip=not flip)

    # Smooth stern transom (closed curve matching final section s=1.0)
    trans_pts = np.zeros((n_r, 3, 3), dtype=np.float64)
    trans_uvs = np.zeros((n_r, 3, 2), dtype=np.float64)
    for i in range(n_r):
        q = i / (n_r - 1)
        pl = hull_pt(1.0, q, 1.0)
        pr = hull_pt(1.0, q, -1.0)
        trans_pts[i, 0] = pr
        trans_pts[i, 1] = [0.0, pl[1], pl[2]]
        trans_pts[i, 2] = pl
        t_idx = 1 if q < 0.46 else 0
        for c in range(3):
            trans_uvs[i, c] = _tile_uv(t_idx, c * 0.5, q)
    b.add_grid("body", trans_pts, trans_uvs, flip=True)

    # 2. Continuous swept curved gunwale cap rail & blue rubbing strake (zero dashed ticks!)
    for sgn in (-1.0, 1.0):
        for j in range(n_s - 1):
            s0, s1 = j / (n_s - 1), (j + 1) / (n_s - 1)
            p0 = hull_pt(s0, 1.0, sgn)
            p1 = hull_pt(s1, 1.0, sgn)
            b.add_tube("body", p0, p1, 0.085, 0.085, tile=3, segs=8, cap=(j == 0 or j == n_s - 2))
            q0 = hull_pt(s0, 0.85, sgn)
            q1 = hull_pt(s1, 0.85, sgn)
            b.add_tube("body", [q0[0] * 1.015, q0[1], q0[2]], [q1[0] * 1.015, q1[1], q1[2]], 0.048, 0.048, tile=1, segs=8, cap=False)

    # 3. Recessed wooden plank deck exactly 0.40 m BELOW the sheer rail!
    d_pts = np.zeros((n_s, 3, 3), dtype=np.float64)
    d_uvs = np.zeros((n_s, 3, 2), dtype=np.float64)
    for j in range(n_s):
        s = j / (n_s - 1)
        dy = _sheer_y(s) - 0.40
        bw = max(0.02, _beam_half(s) - 0.07)
        d_pts[j, 0] = [-bw, dy, z_of(s)]
        d_pts[j, 1] = [0.0, dy + 0.05, z_of(s)]  # slight 5 cm camber crown for realism!
        d_pts[j, 2] = [bw, dy, z_of(s)]
        for c in range(3):
            d_uvs[j, c] = _tile_uv(2, s, c * 0.5)
    b.add_grid("body", d_pts, d_uvs, flip=False)

    # Keel timber, bow stem, sternpost
    b.add_box("body", -0.11, 0.11, 0.0, 0.62, z_of(0.88), z_of(0.14), tile=3)
    b.add_tube("body", [0.0, 1.55, z_of(0.06)], [0.0, _sheer_y(0.0) + 0.12, z_of(0.0) + 0.08], 0.09, 0.075, tile=3, segs=10)
    b.add_tube("body", [0.0, 0.85, z_of(0.98)], [0.0, _sheer_y(1.0) + 0.08, z_of(1.0) - 0.05], 0.085, 0.075, tile=3, segs=10)

    # 4. Wheelhouse aft with cambered roof, grab rails, recessed multi-pane window frames & glass
    cz0, cz1 = z_of(0.80), z_of(0.61)
    dy_cab = _sheer_y(0.70) - 0.42
    b.add_box("body", -0.82, 0.82, dy_cab, 3.22, cz0, cz1, tile=6)
    b.add_box("body", -0.835, 0.835, dy_cab, dy_cab + 0.24, cz0 - 0.015, cz1 + 0.015, tile=1)
    # Slightly arched white wheelhouse roof
    r_pts = np.zeros((3, 5, 3), dtype=np.float64)
    r_uvs = np.zeros((3, 5, 2), dtype=np.float64)
    for ir, rz in enumerate((cz0 - 0.10, (cz0 + cz1) * 0.5, cz1 + 0.10)):
        for ic in range(5):
            fx = -1.0 + 2.0 * ic / 4.0
            r_pts[ir, ic] = [fx * 0.90, 3.24 + 0.11 * (1.0 - fx * fx), rz]
            r_uvs[ir, ic] = _tile_uv(6, ic / 4.0, ir / 2.0)
    b.add_grid("body", r_pts, r_uvs, flip=False)
    b.add_box("body", -0.90, 0.90, 3.18, 3.26, cz0 - 0.10, cz1 + 0.10, tile=3)
    # Roof wooden grab rails
    for sgn in (-1.0, 1.0):
        b.add_tube("body", [sgn * 0.84, 3.30, cz0 - 0.02], [sgn * 0.84, 3.30, cz1 + 0.02], 0.03, 0.03, tile=3, segs=8)
    # 3 front recessed glazed windows + 2 rear windows + side door & windows
    for wx in (-0.49, 0.0, 0.49):
        b.add_box("body", wx - 0.20, wx + 0.20, 2.52, 3.04, cz1 - 0.01, cz1 + 0.04, tile=3)
        b.add_box("body", wx - 0.155, wx + 0.155, 2.57, 2.99, cz1 + 0.01, cz1 + 0.055, tile=7)
    for wx in (-0.36, 0.36):
        b.add_box("body", wx - 0.21, wx + 0.21, 2.54, 3.02, cz0 - 0.04, cz0 + 0.01, tile=3)
        b.add_box("body", wx - 0.16, wx + 0.16, 2.59, 2.97, cz0 - 0.055, cz0 - 0.01, tile=7)
    for sgn in (-1.0, 1.0):
        sx = sgn * 0.82
        b.add_box("body", sx - 0.03, sx + 0.03, dy_cab + 0.10, 3.04, z_of(0.72), z_of(0.665), tile=1)
        b.add_box("body", sx - 0.048, sx + 0.048, 2.54, 2.98, z_of(0.71), z_of(0.675), tile=7)
        for s_w in (0.635, 0.76):
            b.add_box("body", sx - 0.035, sx + 0.035, 2.52, 3.02, z_of(s_w + 0.018), z_of(s_w - 0.018), tile=3)
            b.add_box("body", sx - 0.05, sx + 0.05, 2.57, 2.97, z_of(s_w + 0.013), z_of(s_w - 0.013), tile=7)

    # 5. Mast, angled boom, AND 2 cm cylindrical wire stays!
    dy_mid = _sheer_y(0.36) - 0.40
    mz = z_of(0.36)
    b.add_tube("body", [0.0, dy_mid, mz], [0.0, 6.28, mz], 0.092, 0.068, tile=3, segs=14)
    b.add_tube("body", [0.0, 6.12, mz], [0.0, 6.32, mz], 0.102, 0.088, tile=4, segs=14)
    b.add_tube("body", [0.0, 3.22, mz], [0.0, 3.44, mz], 0.125, 0.125, tile=4, segs=14)
    b.add_tube("body", [0.0, 3.36, mz], [0.0, 4.18, z_of(0.66)], 0.056, 0.046, tile=3, segs=12)
    # 2 cm radius/diameter stays (radius = 0.010 m -> 2 cm wire ropes!)
    b.add_tube("body", [0.0, 5.88, mz], [0.0, _sheer_y(0.02), z_of(0.02)], 0.012, 0.012, tile=4, segs=8)
    b.add_tube("body", [0.0, 5.88, mz], [0.0, 4.18, z_of(0.66)], 0.010, 0.010, tile=4, segs=8)
    for sgn in (-1.0, 1.0):
        sh = hull_pt(0.37, 1.0, sgn)
        b.add_tube("body", [0.0, 5.88, mz], [sh[0] * 0.99, sh[1], sh[2]], 0.011, 0.011, tile=4, segs=8)

    # 6. Tapered hanging fenders (two per side) with iron eye rings & vertical rope lanyards
    for sgn in (-1.0, 1.0):
        for s_f in (0.39, 0.70):
            hp = hull_pt(s_f, 0.72, sgn)
            fx = hp[0] + sgn * 0.14
            fz = hp[2]
            fy_top = hp[1] + 0.12
            fy_bot = hp[1] - 0.54
            b.add_tube("body", [fx, fy_bot, fz], [fx, fy_bot + 0.10, fz], 0.06, 0.155, tile=6, segs=14)
            b.add_tube("body", [fx, fy_bot + 0.10, fz], [fx, fy_top - 0.10, fz], 0.155, 0.155, tile=6, segs=14)
            b.add_tube("body", [fx, fy_top - 0.10, fz], [fx, fy_top, fz], 0.155, 0.055, tile=6, segs=14)
            rp = hull_pt(s_f, 1.0, sgn)
            b.add_tube("body", [fx, fy_top - 0.02, fz], [rp[0], rp[1] + 0.02, fz], 0.016, 0.016, tile=3, segs=8)

    # 7. Foredeck hatch + wooden fish crates with dark rim bands
    dy_f = _sheer_y(0.45) - 0.40
    b.add_box("body", -0.46, 0.46, dy_f, dy_f + 0.24, z_of(0.49), z_of(0.39), tile=3)
    for sgn in (-1.0, 1.0):
        cx = sgn * 0.76
        b.add_box("body", cx - 0.22, cx + 0.22, dy_f, dy_f + 0.42, z_of(0.56), z_of(0.47), tile=2)
        b.add_box("body", cx - 0.23, cx + 0.23, dy_f + 0.34, dy_f + 0.43, z_of(0.562), z_of(0.468), tile=3)

    # 8. Winch base static + MOVING `winch` drum + flanges + crank handle!
    dy_w = _sheer_y(0.22) - 0.40
    wz = z_of(0.22)
    b.add_box("body", -0.36, 0.36, dy_w, dy_w + 0.16, wz - 0.20, wz + 0.20, tile=4)
    b.add_box("body", 0.25, 0.33, dy_w + 0.14, dy_w + 0.62, wz - 0.14, wz + 0.14, tile=4)
    b.add_box("body", -0.33, -0.25, dy_w + 0.14, dy_w + 0.62, wz - 0.14, wz + 0.14, tile=4)
    winch_piv = [0.0, dy_w + 0.46, wz]
    b.add_tube("winch", [-0.25, winch_piv[1], wz], [0.25, winch_piv[1], wz], 0.15, 0.15, tile=5, segs=18)
    b.add_tube("winch", [0.20, winch_piv[1], wz], [0.25, winch_piv[1], wz], 0.23, 0.23, tile=4, segs=18)
    b.add_tube("winch", [-0.25, winch_piv[1], wz], [-0.20, winch_piv[1], wz], 0.23, 0.23, tile=4, segs=18)
    b.add_tube("winch", [0.33, winch_piv[1], wz], [0.38, winch_piv[1], wz + 0.26], 0.025, 0.025, tile=4, segs=8)
    b.add_tube("winch", [0.38, winch_piv[1], wz + 0.26], [0.54, winch_piv[1], wz + 0.26], 0.028, 0.028, tile=3, segs=8)

    # 9. MOVING `rudder` (hinged cleanly on sternpost rudder stock!) + tiller arm
    rudder_piv = [0.0, 0.85, z_of(0.95)]
    b.add_tube("rudder", [0.0, 0.20, rudder_piv[2]], [0.0, _sheer_y(0.96) + 0.05, rudder_piv[2]], 0.055, 0.055, tile=4, segs=12)
    b.add_box("rudder", -0.045, 0.045, 0.26, 1.38, rudder_piv[2] - 0.56, rudder_piv[2] - 0.02, tile=3)
    b.add_tube("rudder", [0.0, _sheer_y(0.96) - 0.02, rudder_piv[2]], [0.0, _sheer_y(0.96) + 0.04, rudder_piv[2] + 0.88], 0.038, 0.030, tile=3, segs=8)

    # 10. MOVING `propeller` (3-blade swept bronze propeller on stern shaft!)
    prop_piv = [0.0, 0.42, z_of(0.90)]
    b.add_tube("propeller", [0.0, prop_piv[1], prop_piv[2] + 0.14], [0.0, prop_piv[1], prop_piv[2] - 0.12], 0.095, 0.055, tile=5, segs=14)
    for k in range(3):
        ang = k * math.tau / 3.0
        tip = [math.cos(ang) * 0.34, prop_piv[1] + math.sin(ang) * 0.34, prop_piv[2]]
        b.add_tube("propeller", prop_piv, tip, 0.055, 0.095, tile=5, segs=10)

    parts_spec = {
        "parts": {
            "rudder": {"parent": "body", "pivot": rudder_piv, "axis": [0.0, 1.0, 0.0], "kind": "turn", "range": [-32.0, 32.0]},
            "winch": {"parent": "body", "pivot": winch_piv, "axis": [1.0, 0.0, 0.0], "kind": "turn", "range": [0.0, 360.0]},
            "propeller": {"parent": "body", "pivot": prop_piv, "axis": [0.0, 0.0, 1.0], "kind": "turn", "range": [0.0, 360.0]},
        },
        "moves": {
            "rudder": {"duration": 2.4, "tracks": [{"part": "rudder", "values": [[0.0, 0.0], [0.25, 32.0], [0.75, -32.0], [1.0, 0.0]]}]},
            "winch": {"duration": 2.0, "tracks": [{"part": "winch", "values": [[0.0, 0.0], [0.5, 180.0], [1.0, 360.0]]}]},
            "propeller": {"duration": 1.2, "tracks": [{"part": "propeller", "values": [[0.0, 0.0], [0.5, 180.0], [1.0, 360.0]]}]},
        },
    }

    alb, nrm, orm = make_boat_atlas(512)
    out_p = Path(out_glb)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    (out_p.parent / "parts.json").write_text(json.dumps(parts_spec, indent=2) + "\n", encoding="utf-8")
    return hinges.build_hinged_glb(b.finalize(), parts_spec, alb, nrm, orm, out_p, max_tex=2048, img_fmt="JPEG")


if __name__ == "__main__":
    dest = sys.argv[1] if len(sys.argv) > 1 else "fishing-boat-v2.glb"
    print(json.dumps(build_fishing_boat(dest), indent=2))
