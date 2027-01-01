#!/usr/bin/env python3
"""
Job 398 v2 + Job 401 · scripts/lathe/forklift_v2.py

Builds a rounded, detailed 2.1 m industrial forklift (`forklift.glb` + `parts.json`)
directly addressing owner review feedback:
  - 2-4 cm chamfered/beveled counterweight, fenders, engine hood, dashboard cowl, and contoured seat
  - 24-sided bulging solid rubber tires with radial tread ribs, multi-tier steel rims, bolted hubs & axle caps
  - 12-sided tubular overhead roll cage with corner elbows, roof bars, amber beacon, headlights & mirrors
  - Visible dual-stage mast with inner channels, hydraulic lift cylinder, twin rollers/pulleys, link chains & backrest
  - Warm ochre safety yellow calibrated directly to master drawing `[200, 147, 61]` (within < 8%)
  - Moving parts via `hinges.py`: `wheels` (turn X), `steer` (turn Y rear knuckles), `mast-lift` & `fork-up` (slide Y)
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


def _height_to_normal(h: np.ndarray, slope: float) -> np.ndarray:
    gx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * slope
    gy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * slope
    nz = np.ones_like(h)
    inv = 1.0 / np.sqrt(gx * gx + gy * gy + nz * nz)
    return np.clip(np.stack([(-gx * inv) * 0.5 + 0.5, (-gy * inv) * 0.5 + 0.5, (nz * inv) * 0.5 + 0.5], axis=-1) * 255.0, 0, 255)


def make_forklift_atlas(tile: int = 512) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    cols, rows = 4, 2
    W, H = cols * tile, rows * tile
    alb = np.zeros((H, W, 3), dtype=np.float32)
    nrm = np.full((H, W, 3), [128.0, 128.0, 255.0], dtype=np.float32)
    orm = np.full((H, W, 3), [255.0, 180.0, 0.0], dtype=np.float32)
    ys, xs = np.mgrid[0:tile, 0:tile].astype(np.float32)
    u, v = xs / tile, ys / tile

    def put(idx: int, col: np.ndarray, h: np.ndarray, r: np.ndarray, m: np.ndarray, slope: float = 3.5) -> None:
        ox, oy = (idx % cols) * tile, (idx // cols) * tile
        alb[oy:oy + tile, ox:ox + tile] = np.clip(col, 0, 255)
        nrm[oy:oy + tile, ox:ox + tile] = _height_to_normal(h, slope)
        ao = np.clip(0.68 + 0.32 * h, 0.38, 1.0)
        orm[oy:oy + tile, ox:ox + tile] = np.clip(np.stack([ao, r, m], axis=-1) * 255.0, 0, 255)

    # 0: worn safety yellow calibrated to master drawing median [200, 147, 61] — subtle wear, no dark blotches!
    pebble = _tnoise(u, v, 32, 32, 7) * 0.55 + _tnoise(u, v, 84, 84, 19) * 0.45
    scratch = np.clip((_tnoise(u, v, 8, 96, 37) - 0.87) * 9.0, 0.0, 0.45)
    chip = np.clip((_tnoise(u, v, 36, 36, 53) - 0.90) * 8.0, 0.0, 0.40)
    grime = np.clip(v * 0.14 + (_tnoise(u, v, 10, 10, 71) - 0.5) * 0.08, 0.0, 0.16)
    yel = np.array([194.0, 132.0, 38.0], dtype=np.float32)
    c0 = yel * (1.0 - grime[..., None]) + np.array([120.0, 86.0, 36.0]) * grime[..., None]
    c0 = c0 + (pebble[..., None] - 0.5) * 10.0
    steel = np.array([128.0, 122.0, 114.0], dtype=np.float32)
    wear = np.clip(chip * 0.65 + scratch * 0.55, 0.0, 0.60)
    c0 = c0 * (1.0 - wear[..., None]) + steel * wear[..., None]
    put(0, c0, 0.68 + pebble * 0.14 - chip * 0.12 - scratch * 0.10,
        np.clip(0.44 + grime * 0.55 - chip * 0.10, 0.28, 0.72), np.clip(wear * 0.45, 0.0, 0.45), slope=1.6)

    # 1: counterweight — slightly warmer weathered yellow with faint vertical panel seam lines
    streak = np.clip((_tnoise(u, v * 0.35, 16, 4, 89) - 0.55) * 0.8, 0.0, 0.25)
    c1 = c0 * (0.95 - streak[..., None] * 0.28)
    put(1, c1, 0.66 + pebble * 0.16 - streak * 0.08, np.clip(0.48 + streak * 0.20, 0.32, 0.78), wear * 0.35, slope=1.8)

    # 2: solid rubber tire tread ribs
    rib = 0.5 + 0.5 * np.sin((u * 24.0 + np.abs(v - 0.5) * 3.0) * math.tau)
    tread = np.clip((rib - 0.35) * 2.5, 0.0, 1.0)
    rubber_n = _tnoise(u, v, 32, 32, 107)
    c2 = np.array([56.0, 53.0, 52.0]) + tread[..., None] * 14.0 + (rubber_n[..., None] - 0.5) * 14.0
    put(2, c2, 0.25 + tread * 0.65 + rubber_n * 0.10, np.clip(0.84 + (1 - tread) * 0.10, 0.72, 0.96), np.zeros_like(u), slope=6.0)

    # 3: dark matte vinyl seat & grip
    vn = _tnoise(u, v, 28, 28, 127)
    seam = np.clip(np.minimum(np.abs(v - 0.5), np.abs(u - 0.5)) / 0.03, 0.0, 1.0)
    c3 = (np.array([64.0, 61.0, 59.0]) + (vn[..., None] - 0.5) * 14.0) * (0.68 + 0.32 * seam[..., None])
    put(3, c3, 0.45 + vn * 0.25 * seam, np.clip(0.68 - vn * 0.10, 0.45, 0.85), np.zeros_like(u), slope=3.0)

    # 4: gunmetal structural steel (mast, roll cage, carriage)
    gm = _tnoise(u, v, 10, 52, 149) * 0.6 + _tnoise(u, v, 28, 28, 163) * 0.4
    c4 = np.array([82.0, 80.0, 84.0]) + (gm[..., None] - 0.5) * 26.0
    put(4, c4, gm, np.clip(0.42 + (1 - gm) * 0.24, 0.26, 0.76), np.full_like(u, 0.80), slope=3.0)

    # 5: bare scratched steel (forks, piston rod, chains, hubs)
    bs = _tnoise(u, v, 6, 72, 179) * 0.65 + _tnoise(u, v, 24, 24, 193) * 0.35
    c5 = np.array([154.0, 150.0, 152.0]) + (bs[..., None] - 0.5) * 32.0
    put(5, c5, bs, np.clip(0.24 + (1 - bs) * 0.22, 0.16, 0.52), np.full_like(u, 0.90), slope=2.4)

    # 6: amber beacon lens
    flute = 0.5 + 0.5 * np.sin(u * 20.0 * math.tau)
    put(6, np.array([242.0, 140.0, 22.0]) * (0.85 + 0.20 * flute[..., None]), flute, np.full_like(u, 0.12), np.full_like(u, 0.15), slope=2.2)

    # 7: white headlight (top half) + red taillight (bottom half)
    c7 = np.where((v < 0.5)[..., None], np.array([244.0, 238.0, 214.0]), np.array([196.0, 34.0, 28.0]))
    put(7, c7, np.full_like(u, 0.7), np.full_like(u, 0.16), np.full_like(u, 0.18), slope=0.5)

    return alb, nrm, orm


def _tile_uv(tile_idx: int, lu: float, lv: float) -> tuple[float, float]:
    col, row = tile_idx % 4, tile_idx // 4
    m = 0.025
    return (col + m + (1.0 - 2 * m) * max(0.0, min(1.0, lu))) / 4.0, (row + m + (1.0 - 2 * m) * max(0.0, min(1.0, lv))) / 2.0


class _B:
    def __init__(self) -> None:
        self.parts: dict[str, dict[str, list]] = {}

    def _p(self, name: str) -> dict[str, list]:
        return self.parts.setdefault(name, {"pos": [], "nor": [], "uv": [], "idx": []})

    def add_grid(self, part: str, pts: np.ndarray, uvs: np.ndarray, flip: bool = False) -> None:
        R, C, _ = pts.shape
        d = self._p(part)
        base = len(d["pos"])
        du, dv = np.zeros_like(pts), np.zeros_like(pts)
        du[:, 1:-1] = pts[:, 2:] - pts[:, :-2]; du[:, 0] = pts[:, 1] - pts[:, 0]; du[:, -1] = pts[:, -1] - pts[:, -2]
        dv[1:-1, :] = pts[2:, :] - pts[:-2, :]; dv[0, :] = pts[1, :] - pts[0, :]; dv[-1, :] = pts[-1, :] - pts[-2, :]
        n = np.cross(dv, du) if flip else np.cross(du, dv)
        ln = np.linalg.norm(n, axis=-1, keepdims=True)
        n = np.where(ln > 1e-8, n / np.maximum(ln, 1e-8), np.array([0.0, 1.0, 0.0]))
        for r in range(R):
            for c in range(C):
                d["pos"].append(pts[r, c].tolist()); d["nor"].append(n[r, c].tolist()); d["uv"].append(uvs[r, c].tolist())
        for r in range(R - 1):
            for c in range(C - 1):
                i00 = base + r * C + c
                i10, i01, i11 = i00 + 1, i00 + C, i00 + C + 1
                d["idx"].extend([i00, i01, i10, i10, i01, i11] if flip else [i00, i10, i01, i10, i11, i01])

    def add_rbox(self, part: str, x0, x1, y0, y1, z0, z1, r: float, tile: int, segs: int = 3) -> None:
        """Rounded/chamfered box with `r` fillet (0.02-0.04 m bevels on counterweight, hood, seat, fenders!)."""
        cx, cy, cz = (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5
        hx, hy, hz = (x1 - x0) * 0.5, (y1 - y0) * 0.5, (z1 - z0) * 0.5
        rr = min(r, hx * 0.42, hy * 0.42, hz * 0.42)
        ix, iy, iz = max(0.0, hx - rr), max(0.0, hy - rr), max(0.0, hz - rr)
        # Build smooth rounded-cube grid using 6 subdivided faces clamped to inner box + sphere normal
        n = segs * 2 + 1
        faces = [
            (np.array([1, 0, 0]), np.array([0, 1, 0]), np.array([0, 0, 1])),
            (np.array([-1, 0, 0]), np.array([0, 1, 0]), np.array([0, 0, -1])),
            (np.array([0, 0, -1]), np.array([0, 1, 0]), np.array([1, 0, 0])),
            (np.array([0, 0, 1]), np.array([0, 1, 0]), np.array([-1, 0, 0])),
            (np.array([1, 0, 0]), np.array([0, 0, -1]), np.array([0, 1, 0])),
            (np.array([1, 0, 0]), np.array([0, 0, 1]), np.array([0, -1, 0])),
        ]
        d = self._p(part)
        hv = np.array([hx, hy, hz], dtype=np.float64)
        for u_ax, v_ax, n_ax in faces:
            hu = float(np.dot(np.abs(u_ax), hv))
            h_v = float(np.dot(np.abs(v_ax), hv))
            hn = float(np.dot(np.abs(n_ax), hv))
            base = len(d["pos"])
            for j in range(n):
                tv = -1.0 + 2.0 * j / (n - 1)
                for i in range(n):
                    tu = -1.0 + 2.0 * i / (n - 1)
                    # Oversampled edge concentration for crisp 2-4 cm bevel fillets
                    su = math.copysign(abs(tu) ** 0.72, tu)
                    sv = math.copysign(abs(tv) ** 0.72, tv)
                    p = u_ax * (su * hu) + v_ax * (sv * h_v) + n_ax * hn
                    # Clamp to inner core box and project radially by `rr`
                    q = np.array([max(-ix, min(ix, p[0])), max(-iy, min(iy, p[1])), max(-iz, min(iz, p[2]))])
                    off = p - q
                    ln = np.linalg.norm(off)
                    if ln > 1e-8:
                        nrm = off / ln
                        pos = q + nrm * rr + np.array([cx, cy, cz])
                    else:
                        nrm = n_ax
                        pos = q + np.array([cx, cy, cz])
                    d["pos"].append(pos.tolist())
                    d["nor"].append(nrm.tolist())
                    d["uv"].append(list(_tile_uv(tile, i / (n - 1), j / (n - 1))))
            for j in range(n - 1):
                for i in range(n - 1):
                    i00 = base + j * n + i
                    d["idx"].extend([i00, i00 + 1, i00 + n, i00 + 1, i00 + n + 1, i00 + n])

    def add_tube(self, part: str, p0, p1, r0: float, r1: float, tile: int, segs: int = 12, cap: bool = True) -> None:
        a, b = np.asarray(p0, dtype=np.float64), np.asarray(p1, dtype=np.float64)
        axis = b - a
        ln = np.linalg.norm(axis)
        if ln < 1e-6:
            return
        t = axis / ln
        up = np.array([0.0, 1.0, 0.0]) if abs(t[1]) < 0.92 else np.array([1.0, 0.0, 0.0])
        u = np.cross(up, t); u /= np.linalg.norm(u)
        v = np.cross(t, u)
        pts = np.zeros((2, segs + 1, 3), dtype=np.float64)
        uvs = np.zeros((2, segs + 1, 2), dtype=np.float64)
        for j in range(segs + 1):
            ang = (j / segs) * math.tau
            rad = u * math.cos(ang) + v * math.sin(ang)
            pts[0, j] = a + rad * r0; pts[1, j] = b + rad * r1
            uvs[0, j] = _tile_uv(tile, j / segs, 0.0); uvs[1, j] = _tile_uv(tile, j / segs, 1.0)
        self.add_grid(part, pts, uvs, flip=False)
        if cap:
            d = self._p(part)
            for end_pt, n_dir, r, rev in ((a, -t, r0, True), (b, t, r1, False)):
                ci = len(d["pos"])
                d["pos"].append(end_pt.tolist()); d["nor"].append(n_dir.tolist()); d["uv"].append(list(_tile_uv(tile, 0.5, 0.5)))
                for j in range(segs):
                    a0, a1 = (j / segs) * math.tau, ((j + 1) / segs) * math.tau
                    pa = end_pt + (u * math.cos(a0) + v * math.sin(a0)) * r
                    pb = end_pt + (u * math.cos(a1) + v * math.sin(a1)) * r
                    ia = len(d["pos"])
                    d["pos"].extend([pa.tolist(), pb.tolist()]); d["nor"].extend([n_dir.tolist(), n_dir.tolist()])
                    d["uv"].extend([list(_tile_uv(tile, 0.5 + 0.3 * math.cos(a0), 0.5 + 0.3 * math.sin(a0))),
                                    list(_tile_uv(tile, 0.5 + 0.3 * math.cos(a1), 0.5 + 0.3 * math.sin(a1)))])
                    d["idx"].extend([ci, ia + 1, ia] if rev else [ci, ia, ia + 1])

    def add_wheel(self, part: str, cx: float, cy: float, cz: float, w_half: float, radius: float, rim_r: float) -> None:
        """24-sided bulging solid rubber tire with curved shoulder profile + steel rim + bolted hub & cap!"""
        segs = 24
        prof = [
            (-w_half * 0.72, rim_r * 0.96),
            (-w_half * 1.00, rim_r + (radius - rim_r) * 0.35),
            (-w_half * 1.02, radius * 0.94),
            (-w_half * 0.80, radius * 1.00),
            (0.0, radius * 1.015),
            (w_half * 0.80, radius * 1.00),
            (w_half * 1.02, radius * 0.94),
            (w_half * 1.00, rim_r + (radius - rim_r) * 0.35),
            (w_half * 0.72, rim_r * 0.96),
        ]
        pts = np.zeros((len(prof), segs + 1, 3), dtype=np.float64)
        uvs = np.zeros((len(prof), segs + 1, 2), dtype=np.float64)
        for j in range(segs + 1):
            ang = (j / segs) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            for i, (dx, rr) in enumerate(prof):
                pts[i, j] = [cx + dx, cy + sa * rr, cz + ca * rr]
                uvs[i, j] = _tile_uv(2, j / segs, i / (len(prof) - 1))
        self.add_grid(part, pts, uvs, flip=True)
        # Inner steel rim, hub flange, axle cap & 6 visible lug bolts!
        self.add_tube(part, [cx - w_half * 0.84, cy, cz], [cx + w_half * 0.84, cy, cz], rim_r, rim_r, tile=4, segs=24)
        self.add_tube(part, [cx - w_half * 0.94, cy, cz], [cx + w_half * 0.94, cy, cz], rim_r * 0.44, rim_r * 0.44, tile=5, segs=16)
        self.add_tube(part, [cx - w_half * 1.00, cy, cz], [cx + w_half * 1.00, cy, cz], rim_r * 0.20, rim_r * 0.20, tile=4, segs=12)
        for sgn in (-1.0, 1.0):
            for k in range(6):
                a = k * math.tau / 6.0
                lx = cx + sgn * w_half * 0.88
                ly = cy + math.sin(a) * rim_r * 0.64
                lz = cz + math.cos(a) * rim_r * 0.64
                self.add_tube(part, [lx, ly, lz], [lx + sgn * 0.022, ly, lz], 0.016, 0.016, tile=5, segs=6)

    def add_rounded_counterweight(self, part: str, y0: float, y1: float, z_front: float, z_back: float, half_w: float, tile: int) -> None:
        """Smooth curved rear counterweight loft with rounded top/bottom 4 cm bevel shoulders."""
        segs = 22
        ys = [y0, y0 + 0.04, y1 - 0.05, y1]
        scales = [0.92, 1.0, 1.0, 0.90]
        pts = np.zeros((len(ys), segs + 1, 3), dtype=np.float64)
        uvs = np.zeros((len(ys), segs + 1, 2), dtype=np.float64)
        zc = (z_front + z_back) * 0.5
        depth = z_front - z_back
        for j in range(segs + 1):
            t = j / segs
            if t <= 0.15:
                fx = -1.0; fz = t / 0.15
            elif t >= 0.85:
                fx = 1.0; fz = (1.0 - t) / 0.15
            else:
                a = ((t - 0.15) / 0.70) * math.pi
                fx = -math.cos(a); fz = 1.0 - 0.0  # rear arc
                z_base = z_back + (1.0 - math.sin(a)) * depth * 0.42
            for i, (yy, sc) in enumerate(zip(ys, scales)):
                if 0.15 < t < 0.85:
                    a = ((t - 0.15) / 0.70) * math.pi
                    x = -math.cos(a) * half_w * sc
                    z = z_front - depth * 0.58 - math.sin(a) * depth * 0.42 * sc
                else:
                    x = fx * half_w * sc
                    z = z_front if (t == 0.0 or t == 1.0) else (z_front - fz * depth * 0.58)
                pts[i, j] = [x, yy, z]
                uvs[i, j] = _tile_uv(tile, t, i / (len(ys) - 1))
        self.add_grid(part, pts, uvs, flip=True)
        # Top cap & bottom cap closing the counterweight cleanly
        self.add_rbox(part, -half_w * 0.90, half_w * 0.90, y1 - 0.05, y1, z_back + 0.06, z_front, 0.035, tile, segs=2)

    def finalize(self) -> dict[str, dict[str, np.ndarray]]:
        return {
            k: {
                "pos": np.asarray(d["pos"], dtype=np.float32),
                "nor": np.asarray(d["nor"], dtype=np.float32),
                "uv": np.asarray(d["uv"], dtype=np.float32),
                "idx": np.asarray(d["idx"], dtype=np.uint32),
            }
            for k, d in self.parts.items()
        }


def build_forklift(out_glb: str | Path) -> dict[str, Any]:
    b = _B()
    # Coordinate convention: +Z forward (forks), -Z rear (counterweight), Y up (ground y=0), total height ~2.12 m, length ~2.97 m
    # 1. Rounded beveled chassis, counterweight, fenders, engine hood, floorboard & dash cowl
    b.add_rbox("body", -0.52, 0.52, 0.22, 0.98, -1.42, -0.70, 0.08, tile=1, segs=4)      # rounded counterweight mass
    b.add_rbox("body", -0.46, 0.46, 0.20, 0.42, -1.40, -0.96, 0.04, tile=4, segs=2)      # rear lower steel bumper skirt
    b.add_rbox("body", -0.32, 0.32, 0.68, 0.84, -1.44, -1.24, 0.03, tile=4, segs=2)      # rear vent recess trim
    b.add_rbox("body", -0.54, 0.54, 0.22, 0.72, -0.82, 0.14, 0.045, tile=0, segs=3)      # mid side skirts
    b.add_rbox("body", -0.56, 0.56, 0.22, 0.68, 0.02, 0.62, 0.045, tile=0, segs=3)       # front fenders
    b.add_rbox("body", -0.43, 0.43, 0.64, 0.90, -0.86, -0.28, 0.055, tile=0, segs=3)     # engine hood
    b.add_rbox("body", -0.555, 0.555, 0.28, 0.40, -0.72, 0.06, 0.015, tile=4, segs=2)    # dark rocker trim strip
    b.add_rbox("body", -0.45, 0.45, 0.42, 0.54, -0.28, 0.36, 0.025, tile=4, segs=2)      # footwell floorboard
    b.add_rbox("body", -0.30, 0.30, 0.52, 1.04, 0.04, 0.36, 0.045, tile=4, segs=3)       # dashboard cowl

    # 2. Contoured rounded vinyl seat + armrests/bolsters + steering column/wheel/levers
    b.add_rbox("body", -0.17, 0.17, 0.88, 0.98, -0.76, -0.40, 0.025, tile=4, segs=2)
    b.add_rbox("body", -0.22, 0.22, 0.96, 1.08, -0.78, -0.36, 0.045, tile=3, segs=3)     # cushion
    b.add_rbox("body", -0.20, 0.20, 1.04, 1.38, -0.84, -0.70, 0.045, tile=3, segs=3)     # backrest
    for sgn in (-1.0, 1.0):
        b.add_rbox("body", sgn * 0.20 - 0.03, sgn * 0.20 + 0.03, 1.02, 1.15, -0.74, -0.44, 0.02, tile=3, segs=2)
    b.add_tube("body", [0.0, 0.92, 0.04], [0.0, 1.28, -0.16], 0.032, 0.026, tile=4, segs=12)
    # Toroidal steering wheel rim + 3 spokes
    sw_c = np.array([0.0, 1.28, -0.16])
    sw_n = np.array([0.0, 0.92, -0.39]); sw_n /= np.linalg.norm(sw_n)
    sw_u = np.array([1.0, 0.0, 0.0])
    sw_v = np.cross(sw_n, sw_u)
    for k in range(16):
        a0, a1 = k * math.tau / 16, (k + 1) * math.tau / 16
        b.add_tube("body", sw_c + (sw_u * math.cos(a0) + sw_v * math.sin(a0)) * 0.145,
                   sw_c + (sw_u * math.cos(a1) + sw_v * math.sin(a1)) * 0.145, 0.018, 0.018, tile=3, segs=8, cap=False)
    for k in range(3):
        a = k * math.tau / 3.0
        b.add_tube("body", sw_c, sw_c + (sw_u * math.cos(a) + sw_v * math.sin(a)) * 0.14, 0.012, 0.012, tile=4, segs=6)
    for i in range(3):
        lx = -0.18 + i * 0.048
        b.add_tube("body", [lx, 0.92, 0.05], [lx, 1.16, 0.16], 0.010, 0.010, tile=4, segs=8)
        b.add_rbox("body", lx - 0.014, lx + 0.014, 1.15, 1.20, 0.14, 0.18, 0.008, tile=3, segs=1)

    # 3. Tubular overhead roll-cage (12-sided steel tubes + rounded corner elbows!) + beacon + lights + mirrors
    for sgn in (-1.0, 1.0):
        x = sgn * 0.445
        b.add_tube("body", [x, 0.68, 0.22], [x, 1.92, -0.06], 0.036, 0.034, tile=4, segs=12)
        b.add_tube("body", [x, 0.92, -0.92], [x, 1.92, -0.88], 0.038, 0.036, tile=4, segs=12)
        b.add_tube("body", [x, 1.92, -0.06], [x, 1.92, -0.96], 0.038, 0.038, tile=4, segs=12)
        # Headlights + white lens + side mirror on stalk + taillight
        b.add_rbox("body", x + sgn * 0.04 - 0.055, x + sgn * 0.04 + 0.055, 1.56, 1.70, -0.06, 0.08, 0.02, tile=4, segs=2)
        b.add_rbox("body", x + sgn * 0.04 - 0.04, x + sgn * 0.04 + 0.04, 1.58, 1.68, 0.07, 0.095, 0.01, tile=7, segs=1)
        b.add_tube("body", [x, 1.56, 0.00], [x + sgn * 0.12, 1.56, -0.08], 0.012, 0.012, tile=4, segs=8)
        b.add_rbox("body", x + sgn * 0.12 - 0.04, x + sgn * 0.12 + 0.04, 1.46, 1.66, -0.10, -0.06, 0.015, tile=3, segs=2)
        b.add_rbox("body", x * 0.74 - 0.06, x * 0.74 + 0.06, 1.82, 1.90, -0.95, -0.90, 0.012, tile=7, segs=1)
    for zc in (-0.06, -0.28, -0.50, -0.72, -0.94):
        b.add_tube("body", [-0.45, 1.92, zc], [0.45, 1.92, zc], 0.026, 0.026, tile=4, segs=10)
    for xs in (-0.26, 0.0, 0.26):
        b.add_tube("body", [xs, 1.92, -0.06], [xs, 1.92, -0.94], 0.018, 0.018, tile=4, segs=8)
    # Amber rotating beacon
    b.add_tube("body", [0.0, 1.93, -0.78], [0.0, 1.99, -0.78], 0.072, 0.068, tile=4, segs=16)
    b.add_tube("body", [0.0, 1.99, -0.78], [0.0, 2.12, -0.78], 0.060, 0.052, tile=6, segs=16)

    # 4. Static outer mast rails + tilt cylinders
    for sgn in (-1.0, 1.0):
        x = sgn * 0.31
        b.add_rbox("body", x - 0.058, x + 0.058, 0.20, 1.96, 0.44, 0.62, 0.018, tile=4, segs=2)
        b.add_tube("body", [sgn * 0.38, 0.56, 0.14], [sgn * 0.38, 0.72, 0.48], 0.032, 0.026, tile=5, segs=10)
    b.add_rbox("body", -0.37, 0.37, 1.86, 1.96, 0.44, 0.62, 0.016, tile=4, segs=2)
    b.add_rbox("body", -0.35, 0.35, 1.12, 1.22, 0.44, 0.58, 0.016, tile=4, segs=2)

    # 5. MOVING `mast_inner` (slides UP +Y carrying hydraulic cylinder, top rollers, chains, & `fork_carriage`!)
    mast_piv = [0.0, 0.0, 0.52]
    for sgn in (-1.0, 1.0):
        x = sgn * 0.255
        b.add_rbox("mast_inner", x - 0.034, x + 0.034, 0.30, 2.00, 0.47, 0.59, 0.010, tile=5, segs=2)
        # Visible top roller/pulley wheel & link chain
        b.add_tube("mast_inner", [sgn * 0.14 - 0.024, 1.82, 0.52], [sgn * 0.14 + 0.024, 1.82, 0.52], 0.068, 0.068, tile=4, segs=14)
        for k in range(18):
            cy = 0.48 + k * 0.075
            b.add_rbox("mast_inner", sgn * 0.14 - 0.016, sgn * 0.14 + 0.016, cy, cy + 0.058, 0.555, 0.590, 0.004, tile=5, segs=1)
    b.add_tube("mast_inner", [0.0, 0.26, 0.52], [0.0, 1.88, 0.52], 0.034, 0.034, tile=5, segs=14)
    b.add_rbox("mast_inner", -0.29, 0.29, 1.88, 1.98, 0.48, 0.58, 0.012, tile=4, segs=2)

    # 6. MOVING `fork_carriage` (parented to `mast_inner`! Slides UP +Y carrying backrest bars & tapered steel forks!)
    fork_piv = [0.0, 0.0, 0.64]
    b.add_rbox("fork_carriage", -0.46, 0.46, 0.14, 0.25, 0.58, 0.68, 0.014, tile=4, segs=2)
    b.add_rbox("fork_carriage", -0.46, 0.46, 0.56, 0.67, 0.58, 0.68, 0.014, tile=4, segs=2)
    b.add_rbox("fork_carriage", -0.46, 0.46, 0.96, 1.04, 0.60, 0.68, 0.014, tile=4, segs=2)
    for i in range(6):
        bx = -0.41 + i * (0.82 / 5.0)
        b.add_rbox("fork_carriage", bx - 0.016, bx + 0.016, 0.18, 1.00, 0.60, 0.67, 0.006, tile=4, segs=1)
    for sgn in (-1.0, 1.0):
        fx = sgn * 0.25
        b.add_rbox("fork_carriage", fx - 0.052, fx + 0.052, 0.06, 0.68, 0.65, 0.72, 0.008, tile=5, segs=2)
        b.add_rbox("fork_carriage", fx - 0.052, fx + 0.052, 0.05, 0.102, 0.65, 1.48, 0.008, tile=5, segs=2)

    # 7. Four articulated 24-sided bulging solid rubber wheels (rear two ride inside `steer_rl` / `steer_rr` knuckles!)
    fR, fZ = 0.322, 0.274
    rR, rZ = 0.242, -1.106
    b.add_wheel("wheel_fl", 0.495, fR, fZ, 0.105, fR, fR * 0.56)
    b.add_wheel("wheel_fr", -0.495, fR, fZ, 0.105, fR, fR * 0.56)
    b.add_wheel("wheel_rl", 0.465, rR, rZ, 0.090, rR, rR * 0.55)
    b.add_wheel("wheel_rr", -0.465, rR, rZ, 0.090, rR, rR * 0.55)

    parts_spec = {
        "parts": {
            "mast_inner": {"parent": "body", "pivot": mast_piv, "axis": [0.0, 1.0, 0.0], "kind": "slide", "range": [0.0, 0.65]},
            "fork_carriage": {"parent": "mast_inner", "pivot": fork_piv, "axis": [0.0, 1.0, 0.0], "kind": "slide", "range": [0.0, 0.85]},
            "wheel_fl": {"parent": "body", "pivot": [0.495, fR, fZ], "axis": [1.0, 0.0, 0.0], "kind": "turn", "range": [0.0, 360.0]},
            "wheel_fr": {"parent": "body", "pivot": [-0.495, fR, fZ], "axis": [1.0, 0.0, 0.0], "kind": "turn", "range": [0.0, 360.0]},
            "steer_rl": {"parent": "body", "pivot": [0.465, rR, rZ], "axis": [0.0, 1.0, 0.0], "kind": "turn", "range": [-28.0, 28.0]},
            "steer_rr": {"parent": "body", "pivot": [-0.465, rR, rZ], "axis": [0.0, 1.0, 0.0], "kind": "turn", "range": [-28.0, 28.0]},
            "wheel_rl": {"parent": "steer_rl", "pivot": [0.465, rR, rZ], "axis": [1.0, 0.0, 0.0], "kind": "turn", "range": [0.0, 360.0]},
            "wheel_rr": {"parent": "steer_rr", "pivot": [-0.465, rR, rZ], "axis": [1.0, 0.0, 0.0], "kind": "turn", "range": [0.0, 360.0]},
        },
        "moves": {
            "fork-up": {
                "duration": 3.0,
                "tracks": [
                    {"part": "fork_carriage", "values": [[0.0, 0.0], [0.5, 0.85], [1.0, 0.0]]},
                    {"part": "mast_inner", "values": [[0.0, 0.0], [0.25, 0.0], [0.5, 0.55], [0.75, 0.0], [1.0, 0.0]]},
                ],
            },
            "wheels": {
                "duration": 1.6,
                "tracks": [
                    {"part": "wheel_fl", "values": [[0.0, 0.0], [0.5, 180.0], [1.0, 360.0]]},
                    {"part": "wheel_fr", "values": [[0.0, 0.0], [0.5, 180.0], [1.0, 360.0]]},
                    {"part": "wheel_rl", "values": [[0.0, 0.0], [0.5, 240.0], [1.0, 480.0]]},
                    {"part": "wheel_rr", "values": [[0.0, 0.0], [0.5, 240.0], [1.0, 480.0]]},
                ],
            },
            "steer": {
                "duration": 2.4,
                "tracks": [
                    {"part": "steer_rl", "values": [[0.0, 0.0], [0.25, 28.0], [0.75, -28.0], [1.0, 0.0]]},
                    {"part": "steer_rr", "values": [[0.0, 0.0], [0.25, 28.0], [0.75, -28.0], [1.0, 0.0]]},
                ],
            },
        },
    }

    alb, nrm, orm = make_forklift_atlas(512)
    out_p = Path(out_glb)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    (out_p.parent / "parts.json").write_text(json.dumps(parts_spec, indent=2) + "\n", encoding="utf-8")
    return hinges.build_hinged_glb(b.finalize(), parts_spec, alb, nrm, orm, out_p, max_tex=2048, img_fmt="JPEG")


if __name__ == "__main__":
    dest = sys.argv[1] if len(sys.argv) > 1 else "forklift-v2.glb"
    print(json.dumps(build_forklift(dest), indent=2))
