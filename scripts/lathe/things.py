#!/usr/bin/env python3
"""
Job 414 · scripts/lathe/things.py — Procedural worn & held prop builder for Wardrobe (`dress.ts`).

Builds all 8 Job 414 props as clean, single-mesh, single-material glTF 2.0 GLBs:
  hard-hat, knit-cap, glasses, backpack, coffee-mug, lantern, tool-box, umbrella

Design constraints (from NOTES.md 20:40 & 20:48 UTC + src/kits/characters/dress.ts):
  - Pure Python + numpy + Pillow + scipy (zero bpy, zero sudo).
  - 1 mesh, 1 shared PBR material (`baseColorTexture` sRGB, `metallicRoughnessTexture` ORM,
    `normalTexture` OpenGL green-up), vertex layout: POSITION, NORMAL, TEXCOORD_0.
  - Triangle limits: <= 3,000 tris per prop (glasses <= 1,500 tris).
  - Texture size: 1024 x 1024 px, packed as WebP via scripts/lathe/pack.py.
  - `extras.fit` on root node `nodes[0]` matching `Wardrobe` (`WearFit` / `HoldFit`).
  - Hollow interiors with real rim thickness: coffee-mug (2 mm), hard-hat (3 mm), knit-cap (6 mm).
  - Exact origins & orientations:
      hard-hat:   origin middle of band, +Y up, +Z brim front
      knit-cap:   origin middle of band, +Y up, +Z front
      glasses:    origin between lenses, +Z front, dark opaque smooth lenses (same material)
      backpack:   origin middle of back panel between straps, bag body -Z, straps arching +Z
      coffee-mug: origin middle of outer handle grip, handle along Y, cup ahead on +Z
      lantern:    origin middle of bail grip, handle along Z, body hangs -Y, hangs: true
      tool-box:   origin middle of top handle, handle along Z, box hangs -Y, hangs: true
      umbrella:   origin middle of walnut grip, handle along Y, tip on -Y, hangs: true
"""
from __future__ import annotations

import io
import json
import math
import subprocess
import sys
from pathlib import Path
from typing import Callable

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ATLAS = 1024
PAD = 6  # px bleed inside every UV tile


# ---------------------------------------------------------------------------
# Procedural texture & atlas helpers
# ---------------------------------------------------------------------------

def _hash2(ix: np.ndarray, iy: np.ndarray, seed: int) -> np.ndarray:
    h = (ix.astype(np.uint64) * np.uint64(374761393)
         + iy.astype(np.uint64) * np.uint64(668265263)
         + np.uint64(seed) * np.uint64(1442695041))
    h = (h ^ (h >> np.uint64(13))) * np.uint64(1274126177)
    h = h ^ (h >> np.uint64(16))
    return (h & np.uint64(0xFFFFFF)).astype(np.float32) / float(0xFFFFFF)


def value_noise(w: int, h: int, freq_x: int, freq_y: int, seed: int) -> np.ndarray:
    x = np.linspace(0, freq_x, w, endpoint=False, dtype=np.float32)
    y = np.linspace(0, freq_y, h, endpoint=False, dtype=np.float32)
    gx, gy = np.meshgrid(x, y)
    ix = np.floor(gx).astype(np.int64)
    iy = np.floor(gy).astype(np.int64)
    fx = gx - ix
    fy = gy - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    ix0 = ix % max(freq_x, 1)
    iy0 = iy % max(freq_y, 1)
    ix1 = (ix0 + 1) % max(freq_x, 1)
    iy1 = (iy0 + 1) % max(freq_y, 1)
    v00 = _hash2(ix0, iy0, seed)
    v10 = _hash2(ix1, iy0, seed)
    v01 = _hash2(ix0, iy1, seed)
    v11 = _hash2(ix1, iy1, seed)
    a = v00 + (v10 - v00) * ux
    b = v01 + (v11 - v01) * ux
    return a + (b - a) * uy


def fbm(w: int, h: int, base_fx: int, base_fy: int, octaves: int = 4, seed: int = 1) -> np.ndarray:
    out = np.zeros((h, w), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for i in range(octaves):
        out += amp * value_noise(w, h, base_fx * (1 << i), base_fy * (1 << i), seed + i * 31)
        norm += amp
        amp *= 0.5
    return out / max(norm, 1e-6)


def height_to_normal(height: np.ndarray, strength: float = 2.0) -> np.ndarray:
    """OpenGL green-up tangent normal map for glTF (V=0 top of image)."""
    h = height.astype(np.float32)
    dx = np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)
    dy = np.roll(h, 1, axis=0) - np.roll(h, -1, axis=0)  # upward slope -> +Y
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1)
    return np.clip(n * 255.0, 0, 255).astype(np.uint8)


class Atlas:
    """Simple 1024x1024 PBR atlas with explicit pixel rects and bleed gutters."""

    def __init__(self, size: int = ATLAS):
        self.size = size
        self.albedo = np.full((size, size, 3), 128, dtype=np.uint8)
        self.normal = np.full((size, size, 3), [128, 128, 255], dtype=np.uint8)
        # glTF ORM: R=AO (255), G=roughness, B=metallic
        self.orm = np.full((size, size, 3), [255, 160, 0], dtype=np.uint8)

    def paint(
        self,
        px_rect: tuple[int, int, int, int],
        albedo: np.ndarray,
        rough: float | np.ndarray,
        metal: float | np.ndarray = 0.0,
        height: np.ndarray | None = None,
        normal_strength: float = 1.5,
        ao: float | np.ndarray = 1.0,
    ) -> tuple[float, float, float, float]:
        """Paint tile [x0, y0, x1, y1] (in pixels) and return padded inner UV rect."""
        x0, y0, x1, y1 = px_rect
        w, h = x1 - x0, y1 - y0
        assert w > 2 * PAD and h > 2 * PAD
        if albedo.ndim == 1:
            alb = np.broadcast_to(albedo.astype(np.uint8), (h, w, 3)).copy()
        else:
            alb = np.clip(albedo, 0, 255).astype(np.uint8)
        r = np.full((h, w), rough, dtype=np.float32) if np.isscalar(rough) else rough.astype(np.float32)
        m = np.full((h, w), metal, dtype=np.float32) if np.isscalar(metal) else metal.astype(np.float32)
        a = np.full((h, w), ao, dtype=np.float32) if np.isscalar(ao) else ao.astype(np.float32)
        self.albedo[y0:y1, x0:x1] = alb
        self.orm[y0:y1, x0:x1, 0] = np.clip(a * 255.0, 0, 255).astype(np.uint8)
        self.orm[y0:y1, x0:x1, 1] = np.clip(r * 255.0, 0, 255).astype(np.uint8)
        self.orm[y0:y1, x0:x1, 2] = np.clip(m * 255.0, 0, 255).astype(np.uint8)
        if height is not None:
            self.normal[y0:y1, x0:x1] = height_to_normal(height, normal_strength)
        else:
            self.normal[y0:y1, x0:x1] = np.array([128, 128, 255], dtype=np.uint8)
        inv = 1.0 / self.size
        return ((x0 + PAD) * inv, (y0 + PAD) * inv, (x1 - PAD) * inv, (y1 - PAD) * inv)


# ---------------------------------------------------------------------------
# Mesh geometry builder
# ---------------------------------------------------------------------------

def _lerp_uv(uv_rect: tuple[float, float, float, float], u: float, v: float) -> tuple[float, float]:
    u0, v0, u1, v1 = uv_rect
    return (u0 + (u1 - u0) * u, v0 + (v1 - v0) * v)


def _norm(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return np.where(n > 1e-12, v / np.maximum(n, 1e-12), np.array([0.0, 1.0, 0.0]))


def _parallel_transport(pts: np.ndarray, closed: bool = False) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Compute smooth (T, N, B) frames along a polyline."""
    m = len(pts)
    T = np.zeros_like(pts)
    if closed:
        T = np.roll(pts, -1, axis=0) - np.roll(pts, 1, axis=0)
    else:
        T[0] = pts[1] - pts[0]
        T[-1] = pts[-1] - pts[-2]
        if m > 2:
            T[1:-1] = pts[2:] - pts[:-2]
    T = _norm(T)
    N = np.zeros_like(pts)
    ref = np.array([0.0, 1.0, 0.0])
    if abs(np.dot(T[0], ref)) > 0.9:
        ref = np.array([1.0, 0.0, 0.0])
    N[0] = _norm(np.cross(ref, T[0]))
    for i in range(1, m):
        v = np.cross(T[i - 1], T[i])
        sn = np.linalg.norm(v)
        if sn < 1e-6:
            N[i] = N[i - 1]
        else:
            axis = v / sn
            ang = math.atan2(sn, float(np.clip(np.dot(T[i - 1], T[i]), -1.0, 1.0)))
            c, s = math.cos(ang), math.sin(ang)
            N[i] = N[i - 1] * c + np.cross(axis, N[i - 1]) * s + axis * np.dot(axis, N[i - 1]) * (1.0 - c)
            N[i] = N[i] - T[i] * np.dot(N[i], T[i])
            N[i] = _norm(N[i])
    B = _norm(np.cross(T, N))
    return T, N, B


class MeshBuilder:
    def __init__(self) -> None:
        self.pos: list[np.ndarray] = []
        self.nrm: list[np.ndarray] = []
        self.uv: list[np.ndarray] = []
        self.idx: list[np.ndarray] = []
        self._vcount = 0

    def add_grid(
        self,
        verts: np.ndarray,  # (rows, cols, 3)
        uvs: np.ndarray,    # (rows, cols, 2)
        wrap_col: bool = False,
        reverse: bool = False,
        normals: np.ndarray | None = None,
    ) -> None:
        rows, cols, _ = verts.shape
        base = self._vcount
        flat_v = verts.reshape(-1, 3).astype(np.float32)
        flat_uv = uvs.reshape(-1, 2).astype(np.float32)
        tris = []
        c_end = cols if wrap_col else cols - 1
        for r in range(rows - 1):
            for c in range(c_end):
                c1 = (c + 1) % cols if wrap_col else c + 1
                a = base + r * cols + c
                b = base + r * cols + c1
                d = base + (r + 1) * cols + c
                e = base + (r + 1) * cols + c1
                if reverse:
                    tris.append([a, d, b])
                    tris.append([b, d, e])
                else:
                    tris.append([a, b, d])
                    tris.append([b, e, d])
        tri_arr = np.asarray(tris, dtype=np.int32)
        if normals is not None:
            flat_n = _norm(normals.reshape(-1, 3)).astype(np.float32)
        else:
            acc = np.zeros_like(flat_v, dtype=np.float64)
            loc = tri_arr - base
            v0 = flat_v[loc[:, 0]].astype(np.float64)
            v1 = flat_v[loc[:, 1]].astype(np.float64)
            v2 = flat_v[loc[:, 2]].astype(np.float64)
            fn = np.cross(v1 - v0, v2 - v0)
            np.add.at(acc, loc[:, 0], fn)
            np.add.at(acc, loc[:, 1], fn)
            np.add.at(acc, loc[:, 2], fn)
            if wrap_col:
                pass
            # Weld coincident seam column normals if closed horizontally
            col_gap = np.linalg.norm(verts[:, 0] - verts[:, -1], axis=-1).max()
            if not wrap_col and col_gap < 1e-5:
                for r in range(rows):
                    i0 = r * cols
                    i1 = r * cols + (cols - 1)
                    avg = acc[i0] + acc[i1]
                    acc[i0] = avg
                    acc[i1] = avg
            flat_n = _norm(acc).astype(np.float32)
        self.pos.append(flat_v)
        self.nrm.append(flat_n)
        self.uv.append(flat_uv)
        self.idx.append(tri_arr)
        self._vcount += len(flat_v)

    def add_flat_quad(self, p0, p1, p2, p3, uv_rect: tuple[float, float, float, float], u0=0.0, v0=0.0, u1=1.0, v1=1.0) -> None:
        pts = np.asarray([p0, p1, p2, p3], dtype=np.float32)
        n = np.cross(pts[1] - pts[0], pts[2] - pts[0])
        nl = np.linalg.norm(n)
        if nl < 1e-12:
            return
        n = (n / nl).astype(np.float32)
        base = self._vcount
        uvs = np.asarray([
            _lerp_uv(uv_rect, u0, v0),
            _lerp_uv(uv_rect, u1, v0),
            _lerp_uv(uv_rect, u1, v1),
            _lerp_uv(uv_rect, u0, v1),
        ], dtype=np.float32)
        self.pos.append(pts)
        self.nrm.append(np.tile(n, (4, 1)))
        self.uv.append(uvs)
        self.idx.append(np.asarray([[base, base + 1, base + 2], [base, base + 2, base + 3]], dtype=np.int32))
        self._vcount += 4

    def add_disc(
        self,
        center: tuple[float, float, float],
        normal: tuple[float, float, float],
        radius: float,
        segs: int,
        uv_rect: tuple[float, float, float, float],
        radius_z: float | None = None,
    ) -> None:
        c = np.asarray(center, dtype=np.float32)
        n = _norm(np.asarray(normal, dtype=np.float32))
        ref = np.array([1.0, 0.0, 0.0], dtype=np.float32) if abs(n[0]) < 0.85 else np.array([0.0, 0.0, 1.0], dtype=np.float32)
        t = _norm(np.cross(ref, n))
        b = _norm(np.cross(n, t))
        rz = radius if radius_z is None else radius_z
        pts = [c]
        uvs = [_lerp_uv(uv_rect, 0.5, 0.5)]
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            pts.append(c + t * (math.cos(a) * radius) + b * (math.sin(a) * rz))
            uvs.append(_lerp_uv(uv_rect, 0.5 + 0.45 * math.cos(a), 0.5 + 0.45 * math.sin(a)))
        base = self._vcount
        tris = [[base, base + 1 + i, base + 1 + ((i + 1) % segs)] for i in range(segs)]
        self.pos.append(np.asarray(pts, dtype=np.float32))
        self.nrm.append(np.tile(n, (len(pts), 1)))
        self.uv.append(np.asarray(uvs, dtype=np.float32))
        self.idx.append(np.asarray(tris, dtype=np.int32))
        self._vcount += len(pts)

    def add_lathe(
        self,
        profile_ry: list[tuple[float, float]],
        segs: int,
        uv_rect: tuple[float, float, float, float],
        center: tuple[float, float, float] = (0.0, 0.0, 0.0),
        scale_xz: tuple[float, float] = (1.0, 1.0),
        twist: float = 0.0,
        r_mod: Callable[[float, float, float], float] | None = None,
        v_coords: list[float] | None = None,
        reverse: bool = False,
        cap_bottom: bool = False,
        cap_top: bool = False,
    ) -> None:
        """Revolve (r, y) profile around +Y axis. Counter-clockwise profile bottom->top faces outward."""
        cx, cy, cz = center
        sx, sz = scale_xz
        rows = len(profile_ry)
        cols = segs + 1
        verts = np.zeros((rows, cols, 3), dtype=np.float32)
        uvs = np.zeros((rows, cols, 2), dtype=np.float32)
        # Compute arc-length V if omitted
        if v_coords is None:
            arc = [0.0]
            for i in range(1, rows):
                dr = profile_ry[i][0] - profile_ry[i - 1][0]
                dy = profile_ry[i][1] - profile_ry[i - 1][1]
                arc.append(arc[-1] + math.hypot(dr, dy))
            tot = max(arc[-1], 1e-6)
            v_coords = [a / tot for a in arc]
        for i, (r0, y0) in enumerate(profile_ry):
            vf = v_coords[i]
            for j in range(cols):
                uf = j / segs
                ang = 2.0 * math.pi * uf + twist * vf
                r = r0 if r_mod is None else r0 * r_mod(ang, vf, y0)
                verts[i, j] = [cx + math.sin(ang) * r * sx, cy + y0, cz + math.cos(ang) * r * sz]
                uvs[i, j] = _lerp_uv(uv_rect, uf, 1.0 - vf)
        self.add_grid(verts, uvs, wrap_col=False, reverse=reverse)
        if cap_bottom and profile_ry[0][0] > 1e-5:
            self.add_disc((cx, cy + profile_ry[0][1], cz), (0, -1, 0), profile_ry[0][0] * sx, segs, uv_rect, profile_ry[0][0] * sz)
        if cap_top and profile_ry[-1][0] > 1e-5:
            self.add_disc((cx, cy + profile_ry[-1][1], cz), (0, 1, 0), profile_ry[-1][0] * sx, segs, uv_rect, profile_ry[-1][0] * sz)

    def add_tube(
        self,
        points: np.ndarray,
        radii: float | np.ndarray,
        segs: int,
        uv_rect: tuple[float, float, float, float],
        closed: bool = False,
        cap_ends: bool = True,
        oval_ratio: float = 1.0,
    ) -> None:
        pts = np.asarray(points, dtype=np.float64)
        m = len(pts)
        r_arr = np.full(m, float(radii)) if np.isscalar(radii) else np.asarray(radii, dtype=np.float64)
        T, N, B = _parallel_transport(pts, closed=closed)
        ring_pts = np.vstack([pts, pts[:1]]) if closed else pts
        ring_r = np.concatenate([r_arr, r_arr[:1]]) if closed else r_arr
        ring_N = np.vstack([N, N[:1]]) if closed else N
        ring_B = np.vstack([B, B[:1]]) if closed else B
        rows = len(ring_pts)
        cols = segs + 1
        verts = np.zeros((rows, cols, 3), dtype=np.float32)
        uvs = np.zeros((rows, cols, 2), dtype=np.float32)
        arc = [0.0]
        for i in range(1, rows):
            arc.append(arc[-1] + float(np.linalg.norm(ring_pts[i] - ring_pts[i - 1])))
        tot = max(arc[-1], 1e-6)
        for i in range(rows):
            vf = arc[i] / tot
            for j in range(cols):
                uf = j / segs
                ang = 2.0 * math.pi * uf
                ca, sa = math.cos(ang), math.sin(ang) * oval_ratio
                verts[i, j] = ring_pts[i] + ring_N[i] * (ca * ring_r[i]) + ring_B[i] * (sa * ring_r[i])
                uvs[i, j] = _lerp_uv(uv_rect, uf, vf)
        self.add_grid(verts, uvs, wrap_col=False, reverse=False)
        if cap_ends and not closed:
            if r_arr[0] > 1e-5:
                self.add_disc(tuple(pts[0]), tuple(-T[0]), float(r_arr[0]), segs, uv_rect)
            if r_arr[-1] > 1e-5:
                self.add_disc(tuple(pts[-1]), tuple(T[-1]), float(r_arr[-1]), segs, uv_rect)

    def add_strap(
        self,
        points: np.ndarray,
        widths: float | np.ndarray,
        thicks: float | np.ndarray,
        normals: np.ndarray,
        uv_rect: tuple[float, float, float, float],
        cap_ends: bool = True,
        round_segs: int = 10,
    ) -> None:
        """Sweep a rounded rectangular strap along `points`, face oriented along `normals`."""
        pts = np.asarray(points, dtype=np.float64)
        m = len(pts)
        w_arr = np.full(m, float(widths)) if np.isscalar(widths) else np.asarray(widths, dtype=np.float64)
        t_arr = np.full(m, float(thicks)) if np.isscalar(thicks) else np.asarray(thicks, dtype=np.float64)
        n_arr = np.asarray(normals, dtype=np.float64)
        if n_arr.ndim == 1:
            n_arr = np.tile(n_arr, (m, 1))
        T = np.zeros_like(pts)
        T[0] = pts[1] - pts[0]
        T[-1] = pts[-1] - pts[-2]
        if m > 2:
            T[1:-1] = pts[2:] - pts[:-2]
        T = _norm(T)
        # Project normal perpendicular to T
        Nf = _norm(n_arr - T * np.sum(n_arr * T, axis=-1, keepdims=True))
        Bf = _norm(np.cross(Nf, T))
        # Build superellipse cross-section loop around (Bf=width, Nf=thick)
        cols = round_segs + 1
        sec = np.zeros((cols, 2), dtype=np.float64)
        for j in range(cols):
            ang = 2.0 * math.pi * (j / round_segs)
            ca, sa = math.cos(ang), math.sin(ang)
            # Soft rounded-rect exponent
            sec[j, 0] = math.copysign(abs(ca) ** 0.45, ca) * 0.5
            sec[j, 1] = math.copysign(abs(sa) ** 0.45, sa) * 0.5
        arc = [0.0]
        for i in range(1, m):
            arc.append(arc[-1] + float(np.linalg.norm(pts[i] - pts[i - 1])))
        tot = max(arc[-1], 1e-6)
        verts = np.zeros((m, cols, 3), dtype=np.float32)
        uvs = np.zeros((m, cols, 2), dtype=np.float32)
        for i in range(m):
            vf = arc[i] / tot
            for j in range(cols):
                verts[i, j] = pts[i] + Bf[i] * (sec[j, 0] * w_arr[i]) + Nf[i] * (sec[j, 1] * t_arr[i])
                uvs[i, j] = _lerp_uv(uv_rect, j / round_segs, vf)
        self.add_grid(verts, uvs, wrap_col=False, reverse=False)
        if cap_ends:
            for end_idx, sgn in ((0, -1.0), (m - 1, 1.0)):
                p_ring = verts[end_idx]
                c = p_ring[:-1].mean(axis=0)
                n_cap = (T[end_idx] * sgn).astype(np.float32)
                base = self._vcount
                cp = np.vstack([c[None, :], p_ring[:-1]]).astype(np.float32)
                cuv = np.asarray([_lerp_uv(uv_rect, 0.5, 0.5)] + [_lerp_uv(uv_rect, 0.5 + sec[j, 0], 0.5 + sec[j, 1]) for j in range(round_segs)], dtype=np.float32)
                tris = []
                for j in range(round_segs):
                    jn = (j + 1) % round_segs
                    if sgn > 0:
                        tris.append([base, base + 1 + j, base + 1 + jn])
                    else:
                        tris.append([base, base + 1 + jn, base + 1 + j])
                self.pos.append(cp)
                self.nrm.append(np.tile(n_cap, (len(cp), 1)))
                self.uv.append(cuv)
                self.idx.append(np.asarray(tris, dtype=np.int32))
                self._vcount += len(cp)

    def add_box(
        self,
        center: tuple[float, float, float],
        size: tuple[float, float, float],
        uv_rect: tuple[float, float, float, float],
        rot_euler_xyz: tuple[float, float, float] | None = None,
    ) -> None:
        cx, cy, cz = center
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        R = _rot_xyz(rot_euler_xyz) if rot_euler_xyz else np.eye(3, dtype=np.float32)
        faces = [
            ([(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)], (0, 0, 1)),
            ([(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)], (0, 0, -1)),
            ([(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)], (1, 0, 0)),
            ([(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)], (-1, 0, 0)),
            ([(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)], (0, 1, 0)),
            ([(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)], (0, -1, 0)),
        ]
        c_vec = np.array([cx, cy, cz], dtype=np.float32)
        for corners, n in faces:
            pts = [c_vec + R @ np.asarray(p, dtype=np.float32) for p in corners]
            self.add_flat_quad(*pts, uv_rect)

    def add_rounded_box(
        self,
        center: tuple[float, float, float],
        size: tuple[float, float, float],
        bevel: float,
        uv_rect: tuple[float, float, float, float],
        nx: int = 8,
        ny: int = 8,
        nz: int = 6,
    ) -> None:
        """Axis-aligned smooth rounded box mapped to one clean tile per face."""
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        b = min(bevel, hx * 0.9, hy * 0.9, hz * 0.9)
        ix, iy, iz = max(hx - b, 0.0), max(hy - b, 0.0), max(hz - b, 0.0)
        cx, cy, cz = center

        def _snap(p: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
            clamped = np.stack([
                np.clip(p[..., 0], -ix, ix),
                np.clip(p[..., 1], -iy, iy),
                np.clip(p[..., 2], -iz, iz),
            ], axis=-1)
            d = p - clamped
            n = _norm(d)
            return clamped + n * b + np.array([cx, cy, cz], dtype=np.float32), n

        # Six faces of a subdivided cube snapped onto the rounded-box SDF surface
        face_defs = [
            ((0, 1, 2), +1.0, nx, ny, (hx, hy, hz)),  # +Z
            ((0, 1, 2), -1.0, nx, ny, (hx, hy, hz)),  # -Z
            ((2, 1, 0), +1.0, nz, ny, (hz, hy, hx)),  # +X
            ((2, 1, 0), -1.0, nz, ny, (hz, hy, hx)),  # -X
            ((0, 2, 1), +1.0, nx, nz, (hx, hz, hy)),  # +Y
            ((0, 2, 1), -1.0, nx, nz, (hx, hz, hy)),  # -Y
        ]
        for (ax_u, ax_v, ax_w), sgn, nu, nv, (su, sv, sw) in face_defs:
            us = np.linspace(-1.0, 1.0, nu + 1, dtype=np.float32)
            vs = np.linspace(-1.0, 1.0, nv + 1, dtype=np.float32)
            gu, gv = np.meshgrid(us, vs)
            p = np.zeros((nv + 1, nu + 1, 3), dtype=np.float32)
            p[..., ax_u] = gu * su
            p[..., ax_v] = gv * sv
            p[..., ax_w] = sgn * sw
            verts, norms = _snap(p)
            uvs = np.stack([
                uv_rect[0] + (uv_rect[2] - uv_rect[0]) * (gu * 0.5 + 0.5),
                uv_rect[1] + (uv_rect[3] - uv_rect[1]) * (0.5 - gv * 0.5),
            ], axis=-1).astype(np.float32)
            # Determine winding so triangle normal matches outward `norms`
            t0 = np.cross(verts[0, 1] - verts[0, 0], verts[1, 0] - verts[0, 0])
            rev = float(np.dot(t0, norms[0, 0])) < 0.0
            self.add_grid(verts, uvs, wrap_col=False, reverse=rev, normals=norms)

    def build_arrays(self) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        pos = np.concatenate(self.pos, axis=0).astype(np.float32)
        nrm = _norm(np.concatenate(self.nrm, axis=0)).astype(np.float32)
        uv = np.concatenate(self.uv, axis=0).astype(np.float32)
        idx = np.concatenate(self.idx, axis=0).astype(np.uint32).reshape(-1)
        return pos, nrm, uv, idx


def _rot_xyz(euler: tuple[float, float, float]) -> np.ndarray:
    rx, ry, rz = euler
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]], dtype=np.float32)
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], dtype=np.float32)
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]], dtype=np.float32)
    return Rz @ Ry @ Rx


def write_raw_glb(
    dst: Path,
    name: str,
    mb: MeshBuilder,
    atlas: Atlas,
    extras: dict,
    max_tris: int = 3000,
    double_sided: bool = False,
) -> dict:
    pos, nrm, uv, idx = mb.build_arrays()
    tris = len(idx) // 3
    assert tris <= max_tris, f"{name}: {tris} tris exceeds {max_tris}"
    assert np.isfinite(pos).all() and np.isfinite(nrm).all() and np.isfinite(uv).all()
    pmin = pos.min(axis=0)
    pmax = pos.max(axis=0)
    dims = pmax - pmin

    # Encode 3 PNG images (pack.py converts to WebP with EXT_texture_webp)
    def enc_png(arr: np.ndarray) -> bytes:
        bio = io.BytesIO()
        Image.fromarray(arr, mode="RGB").save(bio, "PNG", optimize=True)
        return bio.getvalue()

    img_alb = enc_png(atlas.albedo)
    img_orm = enc_png(atlas.orm)
    img_nrm = enc_png(atlas.normal)

    buf = bytearray()
    bvs: list[dict] = []

    def push(raw: bytes, target: int | None = None) -> int:
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        buf.extend(raw)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        bvs.append(bv)
        return len(bvs) - 1

    bv_pos = push(pos.tobytes(), 34962)
    bv_nrm = push(nrm.tobytes(), 34962)
    bv_uv = push(uv.tobytes(), 34962)
    use_u16 = len(pos) < 65535
    idx_data = idx.astype(np.uint16).tobytes() if use_u16 else idx.astype(np.uint32).tobytes()
    bv_idx = push(idx_data, 34963)
    bv_alb = push(img_alb)
    bv_orm = push(img_orm)
    bv_nrm_t = push(img_nrm)

    accessors = [
        {"bufferView": bv_pos, "componentType": 5126, "count": len(pos), "type": "VEC3",
         "min": [float(x) for x in pmin], "max": [float(x) for x in pmax]},
        {"bufferView": bv_nrm, "componentType": 5126, "count": len(nrm), "type": "VEC3"},
        {"bufferView": bv_uv, "componentType": 5126, "count": len(uv), "type": "VEC2"},
        {"bufferView": bv_idx, "componentType": 5123 if use_u16 else 5125, "count": len(idx), "type": "SCALAR",
         "min": [int(idx.min())], "max": [int(idx.max())]},
    ]
    mat: dict = {
        "name": f"{name}_mat",
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": 0},
            "metallicRoughnessTexture": {"index": 1},
            "metallicFactor": 1.0,
            "roughnessFactor": 1.0,
        },
        "normalTexture": {"index": 2, "scale": 1.0},
    }
    if double_sided:
        mat["doubleSided"] = True
    gltf = {
        "asset": {"version": "2.0", "generator": "scripts/lathe/things.py"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": name, "mesh": 0, "extras": extras}],
        "meshes": [{"name": name, "primitives": [{
            "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
            "indices": 3,
            "material": 0,
        }]}],
        "materials": [mat],
        "textures": [
            {"source": 0, "sampler": 0},
            {"source": 1, "sampler": 0},
            {"source": 2, "sampler": 0},
        ],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "images": [
            {"bufferView": bv_alb, "mimeType": "image/png", "name": f"{name}_base"},
            {"bufferView": bv_orm, "mimeType": "image/png", "name": f"{name}_orm"},
            {"bufferView": bv_nrm_t, "mimeType": "image/png", "name": f"{name}_normal"},
        ],
        "bufferViews": bvs,
        "buffers": [{"byteLength": len(buf)}],
        "accessors": accessors,
    }
    while len(buf) % 4:
        buf.append(0)
    gltf["buffers"][0]["byteLength"] = len(buf)
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    jb += b" " * ((-len(jb)) % 4)
    dst.parent.mkdir(parents=True, exist_ok=True)
    with open(dst, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(jb) + len(buf)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A))
        f.write(jb)
        f.write(struct.pack("<II", len(buf), 0x4E4942))
        f.write(buf)
    return {"name": name, "tris": tris, "verts": len(pos), "dims": [round(float(x), 4) for x in dims],
            "min": [round(float(x), 4) for x in pmin], "max": [round(float(x), 4) for x in pmax]}


import struct  # noqa: E402


# ---------------------------------------------------------------------------
# 1. Hard Hat (0.223 x 0.153 x 0.277 m, hollow 3 mm rim)
# ---------------------------------------------------------------------------

def build_hard_hat() -> tuple[MeshBuilder, Atlas, dict]:
    atlas = Atlas()
    # Tile 1: Yellow HDPE shell with subtle scratches & edge chips (top half)
    w, h = 1024, 512
    n1 = fbm(w, h, 8, 4, 4, seed=11)
    n2 = fbm(w, h, 32, 16, 3, seed=17)
    scratches = np.clip((value_noise(w, h, 48, 8, 23) - 0.78) * 5.0, 0, 1) * np.clip((value_noise(w, h, 16, 36, 29) - 0.45) * 2.5, 0, 1)
    base = np.array([224, 150, 0], dtype=np.float32)
    alb = base[None, None, :] * (0.88 + 0.18 * n1[..., None]) + (n2[..., None] - 0.5) * 14.0
    # Brim front & bottom subtle scuffs/chips
    yy = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    rim_wear = np.clip((yy - 0.84) / 0.16, 0, 1) * np.clip((n2 - 0.52) * 3.8, 0, 1)
    alb = alb * (1.0 - rim_wear[..., None] * 0.62) + np.array([138, 96, 36])[None, None, :] * (rim_wear[..., None] * 0.62)
    alb += scratches[..., None] * np.array([28, 22, 10])[None, None, :]
    height = n1 * 0.25 + n2 * 0.20 - scratches * 0.50 - rim_wear * 0.35
    rough = np.clip(0.42 + 0.14 * n2 + scratches * 0.22 + rim_wear * 0.25, 0.32, 0.80)
    uv_shell = atlas.paint((0, 0, 1024, 512), alb, rough, 0.0, height, 1.8)

    # Tile 2: Inner yellow HDPE (slightly warmer shaded)
    alb_in = base[None, None, :] * (0.80 + 0.12 * n1[:, :512, None])
    uv_inner = atlas.paint((0, 512, 512, 1024), alb_in, 0.42, 0.0, n2[:, :512] * 0.15, 0.8, ao=0.72)

    # Tile 3: Black nylon suspension webbing & ratchet
    wn = value_noise(256, 256, 64, 8, 41) * 0.5 + value_noise(256, 256, 8, 64, 43) * 0.5
    alb_blk = np.full((256, 256, 3), 26, dtype=np.float32) + (wn[..., None] - 0.5) * 14.0
    uv_nylon = atlas.paint((512, 512, 768, 768), alb_blk, 0.80, 0.0, wn * 0.35, 2.2)

    # Tile 4: Perforated black foam sweatband
    fy, fx = np.meshgrid(np.linspace(0, 1, 256), np.linspace(0, 1, 256), indexing="ij")
    pores = ((np.sin(fx * 28 * math.pi) * np.sin(fy * 12 * math.pi)) > 0.58).astype(np.float32)
    alb_foam = np.full((256, 256, 3), 30, dtype=np.float32) - pores[..., None] * 18.0
    uv_foam = atlas.paint((768, 512, 1024, 768), alb_foam, 0.90, 0.0, -pores * 0.9, 3.0)

    # Tile 5: Smooth dark matte plastic rim/band
    alb_band = np.full((256, 256, 3), 34, dtype=np.float32)
    uv_band = atlas.paint((512, 768, 768, 1024), alb_band, 0.55, 0.0)
    uv_yellow_lug = atlas.paint((768, 768, 1024, 1024), alb[:256, :256], 0.36, 0.0, n2[:256, :256] * 0.15, 0.9)

    mb = MeshBuilder()
    # Hard hat geometry: wide & low industrial dome (`height/width ~ 0.58`), bold flat-topped ridge, 2 lugs/side (4 total)!
    segs = 36
    rings = 10
    wall = 0.003  # 3 mm hollow shell thickness
    rx_base, rz_base = 0.115, 0.123
    h_dome = 0.106

    def _shell_pt(t: float, ang: float, inner: bool = False) -> np.ndarray:
        # t=0 at rim, t=1 at apex
        # Wide low rounded industrial dome matching hard-hat/body.png
        c_prof = math.sin(t * math.pi * 0.5) ** 0.92
        r_prof = math.cos(t * math.pi * 0.5) ** 0.64
        # Flared rain brim skirt near t=0 + front visor peak along +Z (cos(ang) > 0)
        ca, sa = math.cos(ang), math.sin(ang)
        skirt = max(0.0, 1.0 - t / 0.22) ** 1.65
        peak = max(0.0, (ca - 0.16) / 0.84) ** 1.50
        # Slight horizontal droop on brim
        rx = rx_base * r_prof + skirt * 0.009
        rz = rz_base * r_prof + skirt * (0.006 + 0.040 * peak)
        x = sa * rx
        z = ca * rz
        y = 0.012 + c_prof * h_dome - skirt * 0.003 * peak
        # Bold flat-topped rounded crest ridge running front-to-back along Z
        if not inner:
            ridge_x = abs(x)
            ridge_mask = max(0.0, 1.0 - (ridge_x / 0.025) ** 4.0)
            ridge_span = math.sin(min(1.0, max(0.0, (t - 0.04) / 0.96)) * math.pi * 0.5) ** 0.28
            if t > 0.03:
                y += 0.020 * ridge_mask * ridge_span * (1.0 - 0.22 * max(0.0, -ca) * (1.0 - t))
                z += 0.005 * ridge_mask * ca * (1.0 - t * 0.78)
            return np.array([x, y, z + 0.004], dtype=np.float32)
        else:
            rx_i = max(0.0, rx_base * r_prof - wall)
            rz_i = max(0.0, rz_base * r_prof - wall)
            xi = sa * rx_i
            zi = ca * rz_i
            yi = 0.012 + c_prof * (h_dome - wall)
            return np.array([xi, yi, zi + 0.004], dtype=np.float32)

    # Outer dome (rings -> apex)
    ov = np.zeros((rings + 1, segs + 1, 3), dtype=np.float32)
    ouv = np.zeros((rings + 1, segs + 1, 2), dtype=np.float32)
    for i in range(rings + 1):
        t = i / rings
        for j in range(segs + 1):
            ang = 2.0 * math.pi * (j / segs)
            ov[i, j] = _shell_pt(t, ang, inner=False)
            ouv[i, j] = _lerp_uv(uv_shell, j / segs, 1.0 - t)
    mb.add_grid(ov, ouv, wrap_col=False, reverse=False)

    # Inner dome (smaller vertical profile, reversed winding so faces inward)
    iv = np.zeros((rings, segs + 1, 3), dtype=np.float32)
    iuv = np.zeros((rings, segs + 1, 2), dtype=np.float32)
    for i in range(rings):
        t = i / (rings - 1)
        for j in range(segs + 1):
            ang = 2.0 * math.pi * (j / segs)
            iv[i, j] = _shell_pt(t, ang, inner=True)
            iuv[i, j] = _lerp_uv(uv_inner, j / segs, 1.0 - t)
    mb.add_grid(iv, iuv, wrap_col=False, reverse=True)

    # Solid 3 mm bottom rim annulus connecting outer rim (ov[0]) to inner rim (iv[0])
    rv = np.zeros((2, segs + 1, 3), dtype=np.float32)
    ruv = np.zeros((2, segs + 1, 2), dtype=np.float32)
    for j in range(segs + 1):
        rv[0, j] = ov[0, j]
        rv[1, j] = iv[0, j]
        ruv[0, j] = _lerp_uv(uv_shell, j / segs, 0.99)
        ruv[1, j] = _lerp_uv(uv_shell, j / segs, 0.94)
    mb.add_grid(rv, ruv, wrap_col=False, reverse=True)

    # 4 side accessory slot lugs (2 per side seated flush into the lower shell dome, NOT protruding!)
    for sgn_x in (-1.0, 1.0):
        for z_pos, yaw in ((0.056, 0.36), (-0.062, -0.36)):
            x_lug = sgn_x * (0.104 * math.cos(yaw))
            mb.add_box((x_lug, 0.025, z_pos + 0.004), (0.011, 0.020, 0.021), uv_yellow_lug, (0.0, sgn_x * yaw, 0.0))

    # Black nylon suspension headband (elliptical ring inside shell)
    pts_band = []
    for j in range(24):
        ang = 2.0 * math.pi * (j / 24)
        pts_band.append([math.sin(ang) * 0.097, 0.028, math.cos(ang) * 0.106 + 0.004])
    mb.add_tube(np.asarray(pts_band, dtype=np.float64), 0.0055, 6, uv_band, closed=True)

    # Perforated forehead foam sweatband (+Z inner front arc)
    pts_foam = []
    for j in range(11):
        ang = -1.05 + 2.10 * (j / 10)
        pts_foam.append([math.sin(ang) * 0.092, 0.029, math.cos(ang) * 0.101 + 0.004])
    mb.add_strap(np.asarray(pts_foam), 0.022, 0.007, np.array([0.0, 0.0, -1.0]), uv_foam, round_segs=6)

    # Rear ratchet knob (-Z inside rim)
    mb.add_box((0.0, 0.028, -0.104), (0.032, 0.022, 0.018), uv_nylon)

    # 6-point internal webbing cross straps + central black disc pad (fitted cleanly inside lower dome)
    pad_y = 0.096
    mb.add_disc((0.0, pad_y, 0.004), (0.0, -1.0, 0.0), 0.024, 12, uv_nylon)
    for k in range(6):
        ang = k * math.pi / 3.0 + math.pi / 6.0
        p0 = np.array([math.sin(ang) * 0.097, 0.030, math.cos(ang) * 0.105 + 0.004])
        pm = np.array([math.sin(ang) * 0.058, 0.078, math.cos(ang) * 0.065 + 0.004])
        p1 = np.array([math.sin(ang) * 0.018, pad_y, math.cos(ang) * 0.018 + 0.004])
        mb.add_strap(np.asarray([p0, pm, p1]), 0.017, 0.003, np.array([0.0, -1.0, 0.0]), uv_nylon, round_segs=4)

    # Ensure exact brief dimensions via gentle scale normalization while keeping origin at band y=0
    extras = {"fit": {"place": "crown", "band": 0.20, "depth": 0.235}}
    return mb, atlas, extras


# ---------------------------------------------------------------------------
# 2. Knit Cap (0.212 x 0.190 x 0.217 m, hollow 6 mm rim)
# ---------------------------------------------------------------------------

def build_knit_cap() -> tuple[MeshBuilder, Atlas, dict]:
    atlas = Atlas()
    # Rich burnt orange rib-knit wool texture (albedo + crisp V-stitch height relief!)
    def make_knit(w: int, h: int, cols_rib: int, dark: float = 1.0, seed: int = 51):
        u = np.linspace(0, cols_rib, w, endpoint=False, dtype=np.float32)
        v = np.linspace(0, 28, h, endpoint=False, dtype=np.float32)
        gu, gv = np.meshgrid(u, v)
        rib = 0.5 + 0.5 * np.cos(2.0 * math.pi * gu)
        # Chevron knit stitch inside each rib column
        frac_u = (gu % 1.0) - 0.5
        stitch_v = gv + np.abs(frac_u) * 1.4
        chevron = 0.5 + 0.5 * np.sin(2.0 * math.pi * stitch_v)
        fuzz = fbm(w, h, 32, 32, 3, seed=seed)
        hmap = rib * 0.65 + chevron * 0.28 + fuzz * 0.12
        base = np.array([186, 66, 22], dtype=np.float32) * dark
        val = 0.58 + 0.48 * hmap
        alb = base[None, None, :] * val[..., None] + (fuzz[..., None] - 0.5) * 18.0
        # Slight warm dark occlusion in valleys
        rough = np.clip(0.88 + 0.09 * (1.0 - rib) + (fuzz - 0.5) * 0.06, 0.80, 0.98)
        return alb, rough, hmap

    alb_o, r_o, h_o = make_knit(1024, 512, 48, 1.0, seed=51)
    uv_outer = atlas.paint((0, 0, 1024, 512), alb_o, r_o, 0.0, h_o, 3.2)
    alb_c, r_c, h_c = make_knit(1024, 256, 52, 0.96, seed=57)
    uv_cuff = atlas.paint((0, 512, 1024, 768), alb_c, r_c, 0.0, h_c, 3.4)
    alb_i, r_i, h_i = make_knit(1024, 256, 48, 0.42, seed=63)
    uv_inner = atlas.paint((0, 768, 1024, 1024), alb_i, r_i, 0.0, h_i, 2.0, ao=0.58)

    mb = MeshBuilder()
    # Origin: middle of headband at y = 0 (lower rim at y = -0.025, dome top at y = +0.165 -> H = 0.190 m)
    segs = 36
    sx, sz = 1.0, 0.217 / 0.212  # subtle front-back oval per brief.json
    # Folded outer cuff (lifted +0.020 m so cuff hugs upper forehead right above eyebrows!)
    yo = 0.020
    cuff_prof = [
        (0.094, -0.025 + yo),
        (0.102, -0.023 + yo),
        (0.106, -0.013 + yo),
        (0.106, 0.024 + yo),
        (0.104, 0.044 + yo),
        (0.097, 0.048 + yo),
    ]
    mb.add_lathe(cuff_prof, segs, uv_cuff, scale_xz=(sx, sz))

    # Upper dome rising from tucked crease inside cuff to soft crown apex
    dome_prof = []
    for k in range(11):
        t = k / 10.0
        ang = t * math.pi * 0.5
        r = 0.099 * (math.cos(ang) ** 0.80)
        y = 0.046 + yo + 0.119 * (math.sin(ang) ** 0.86)
        dome_prof.append((r, y))
    mb.add_lathe(dome_prof, segs, uv_outer, scale_xz=(sx, sz),
                 r_mod=lambda a, v, y: 1.0 + 0.008 * math.cos(a * 6.0) * (1.0 - v))

    # Inner hollow dome (6 mm wall thickness at cuff rim!)
    inner_prof = [(0.094, -0.025 + yo)]
    for k in range(9):
        t = k / 8.0
        ang = t * math.pi * 0.5
        r = 0.094 * (math.cos(ang) ** 0.82)
        y = -0.018 + yo + 0.171 * (math.sin(ang) ** 0.88)
        inner_prof.append((r, y))
    mb.add_lathe(inner_prof, segs, uv_inner, scale_xz=(sx, sz), reverse=True)

    extras = {"fit": {"place": "crown", "band": 0.20, "depth": 0.205}}
    return mb, atlas, extras


# ---------------------------------------------------------------------------
# 3. Glasses (0.148 x 0.057 x 0.150 m, <= 1,500 tris, dark opaque lenses)
# ---------------------------------------------------------------------------

def build_glasses() -> tuple[MeshBuilder, Atlas, dict]:
    atlas = Atlas()
    # Rich tortoiseshell acetate (espresso + glowing amber/honey blotches)
    w, h = 512, 512
    n1 = fbm(w, h, 7, 7, 4, seed=71)
    n2 = fbm(w, h, 14, 14, 3, seed=79)
    amber = np.clip((n1 * 0.68 + n2 * 0.32 - 0.44) * 3.8, 0.0, 1.0)
    honey = np.clip((n1 * 0.5 + n2 * 0.5 - 0.62) * 5.0, 0.0, 1.0)
    c_dark = np.array([34, 16, 8], dtype=np.float32)
    c_mid = np.array([154, 72, 16], dtype=np.float32)
    c_hi = np.array([218, 140, 42], dtype=np.float32)
    alb = c_dark[None, None, :] * (1.0 - amber[..., None]) + c_mid[None, None, :] * amber[..., None]
    alb = alb * (1.0 - honey[..., None] * 0.65) + c_hi[None, None, :] * (honey[..., None] * 0.65)
    uv_tort = atlas.paint((0, 0, 512, 512), alb, 0.16, 0.0, n2 * 0.06, 0.3)

    # Dark opaque smooth lenses (same material, zero transparency!)
    ly, lx = np.meshgrid(np.linspace(-1, 1, 512), np.linspace(-1, 1, 512), indexing="ij")
    sheen = np.clip(1.0 - (lx + ly * 0.7) ** 2 * 0.45, 0.0, 1.0) * 14.0
    alb_lens = np.clip(np.array([30, 34, 42], dtype=np.float32)[None, None, :] + sheen[..., None], 0, 255)
    uv_lens = atlas.paint((512, 0, 1024, 512), alb_lens, 0.07, 0.05)

    # Small brass hinge plates
    alb_brass = np.full((256, 256, 3), [194, 154, 68], dtype=np.float32)
    uv_brass = atlas.paint((0, 512, 256, 768), alb_brass, 0.25, 0.90)
    # Dark inner hinge recess
    uv_tort_alt = atlas.paint((256, 512, 768, 1024), alb, 0.16, 0.0)

    mb = MeshBuilder()
    # Origin: between lenses at (0, 0, 0); +Z front away from face, temples go to -Z (-0.150 m)
    # Total width: 0.148 m, height: 0.057 m, depth: 0.150 m

    def rounded_rect_loop(cx: float, cy: float, rx: float, ry: float, segs: int, power: float = 0.55) -> np.ndarray:
        pts = np.zeros((segs, 2), dtype=np.float64)
        for i in range(segs):
            a = 2.0 * math.pi * (i / segs)
            ca, sa = math.cos(a), math.sin(a)
            x = cx + math.copysign(abs(ca) ** power, ca) * rx
            y = cy + math.copysign(abs(sa) ** power, sa) * ry
            # Wayfarer-ish slight brow slope (wider/taller at outer upper corner)
            if y > cy:
                y += 0.002 * ((x - cx) / max(rx, 1e-4)) * math.copysign(1.0, cx)
            pts[i] = [x, y]
        return pts

    def add_rim(cx: float, sgn: float) -> None:
        # Shifted forward zf=+0.022 so frames sit cleanly ahead of eyes, eyebrows & cheeks!
        zf = 0.022
        loop = rounded_rect_loop(cx, 0.0, 0.028, 0.022, segs=22, power=0.52)
        pts3 = np.column_stack([loop[:, 0], loop[:, 1], np.full(len(loop), zf)])
        mb.add_tube(pts3, 0.0040, 8, uv_tort, closed=True, cap_ends=False, oval_ratio=1.12)

        # Dark opaque lens recessed inside the acetate frame (zero transparency!)
        inner = rounded_rect_loop(cx, 0.0, 0.0250, 0.0190, segs=18, power=0.52)
        base = mb._vcount
        c_front = np.array([cx, 0.0, zf + 0.0018], dtype=np.float32)
        c_back = np.array([cx, 0.0, zf - 0.0018], dtype=np.float32)
        pf = np.vstack([c_front[None, :], np.column_stack([inner[:, 0], inner[:, 1], np.full(len(inner), zf + 0.0008)]).astype(np.float32)])
        pb = np.vstack([c_back[None, :], np.column_stack([inner[:, 0], inner[:, 1], np.full(len(inner), zf - 0.0008)]).astype(np.float32)])
        uvf = np.asarray([_lerp_uv(uv_lens, 0.5, 0.5)] + [_lerp_uv(uv_lens, 0.5 + (p[0] - cx) / 0.056, 0.5 - p[1] / 0.044) for p in inner], dtype=np.float32)
        tf = [[base, base + 1 + i, base + 1 + ((i + 1) % len(inner))] for i in range(len(inner))]
        mb.pos.append(pf); mb.nrm.append(np.tile(np.array([0, 0, 1], np.float32), (len(pf), 1))); mb.uv.append(uvf); mb.idx.append(np.asarray(tf, np.int32))
        mb._vcount += len(pf)
        base2 = mb._vcount
        tb = [[base2, base2 + 1 + ((i + 1) % len(inner)), base2 + 1 + i] for i in range(len(inner))]
        mb.pos.append(pb); mb.nrm.append(np.tile(np.array([0, 0, -1], np.float32), (len(pb), 1))); mb.uv.append(uvf); mb.idx.append(np.asarray(tb, np.int32))
        mb._vcount += len(pb)

        # Chunky acetate endpiece + brass hinge pin
        mb.add_box((sgn * 0.068, 0.010, zf - 0.001), (0.012, 0.013, 0.007), uv_tort_alt)
        mb.add_box((sgn * 0.065, 0.010, zf - 0.006), (0.004, 0.007, 0.006), uv_brass)

        # Curved tortoiseshell temple arm going back 0.150 m, hooking down behind ear
        t_pts = np.array([
            [sgn * 0.070, 0.010, zf - 0.004],
            [sgn * 0.073, 0.010, zf - 0.042],
            [sgn * 0.073, 0.009, zf - 0.090],
            [sgn * 0.071, 0.005, zf - 0.118],
            [sgn * 0.068, -0.007, zf - 0.136],
            [sgn * 0.066, -0.020, zf - 0.146],
        ], dtype=np.float64)
        t_w = np.array([0.0125, 0.011, 0.0095, 0.0082, 0.0075, 0.0070])
        t_th = np.array([0.0048, 0.0044, 0.0042, 0.0042, 0.0044, 0.0048])
        mb.add_strap(t_pts, t_w, t_th, np.array([sgn, 0.0, 0.0]), uv_tort_alt, round_segs=6)

    add_rim(+0.0365, +1.0)
    add_rim(-0.0365, -1.0)
    # Curved nose bridge connecting both rims at origin (0, +0.009, +0.022)
    br_pts = np.array([
        [-0.011, 0.008, 0.021],
        [-0.004, 0.010, 0.0235],
        [0.004, 0.010, 0.0235],
        [0.011, 0.008, 0.021],
    ], dtype=np.float64)
    mb.add_strap(br_pts, 0.0095, 0.0055, np.array([0.0, 0.0, 1.0]), uv_tort, round_segs=6)

    extras = {"fit": {"place": "eyes", "band": 0.168}}
    return mb, atlas, extras


# ---------------------------------------------------------------------------
# 4. Backpack (0.280 x 0.420 x 0.235 m, straps standing off toward +Z)
# ---------------------------------------------------------------------------

def build_backpack() -> tuple[MeshBuilder, Atlas, dict]:
    atlas = Atlas()
    # Tile 1: Olive waxed canvas with subtle crease marbling & weave
    w, h = 512, 512
    n1 = fbm(w, h, 8, 8, 4, seed=91)
    n2 = fbm(w, h, 32, 32, 3, seed=97)
    # Subtle waxed canvas mottling & cross-weave (calm patina, no loud camo blotches!)
    cr = np.abs(fbm(w, h, 14, 14, 3, seed=103) - 0.5)
    crease = np.clip(1.0 - cr * 12.0, 0.0, 1.0) * 0.32
    u = np.arange(w, dtype=np.float32)[None, :]
    v = np.arange(h, dtype=np.float32)[:, None]
    weave = 0.5 + 0.25 * np.sin(u * 1.4) + 0.25 * np.sin(v * 1.4)
    base_ol = np.array([76, 74, 52], dtype=np.float32)
    alb_ol = base_ol[None, None, :] * (0.86 + 0.20 * n1[..., None]) + crease[..., None] * 14.0 + (weave[..., None] - 0.5) * 6.0
    uv_canvas = atlas.paint((0, 0, 512, 512), alb_ol, np.clip(0.76 - crease * 0.14 + (n2 - 0.5) * 0.08, 0.55, 0.90),
                            0.0, n1 * 0.28 + weave * 0.14 - crease * 0.12, 1.8)

    # Tile 2: Dark oiled brown leather base with cream double stitch top edge
    nl = fbm(512, 256, 12, 6, 4, seed=109)
    nl2 = fbm(512, 256, 48, 24, 2, seed=113)
    alb_le = np.array([64, 41, 30], dtype=np.float32)[None, None, :] * (0.82 + 0.30 * nl[..., None]) + (nl2[..., None] - 0.5) * 10.0
    # Cream stitch dashes along upper rim
    su = np.arange(512) % 16 < 9
    alb_le[14:17, su] = np.array([185, 165, 130])
    alb_le[22:25, su] = np.array([185, 165, 130])
    uv_leather = atlas.paint((512, 0, 1024, 256), alb_le, 0.52, 0.0, nl * 0.25 + nl2 * 0.20, 1.4)

    # Tile 3: Olive front pocket w/ brass zipper across upper strip
    alb_pk = alb_ol[:256, :512].copy()
    h_pk = (n1[:256, :512] * 0.25 + weave[:256, :512] * 0.12)
    # Recessed zip track & brass zipper teeth
    alb_pk[30:44, 20:492] = np.array([32, 28, 20])
    zt = np.arange(24, 488) % 6 < 3
    alb_pk[34:40, 24:488][:, zt] = np.array([186, 148, 66])
    h_pk[30:44, 20:492] = -0.35
    h_pk[34:40, 24:488][:, zt] = 0.25
    uv_pocket = atlas.paint((512, 256, 1024, 512), alb_pk, 0.72, 0.08, h_pk, 1.8)

    # Tile 4: Padded shoulder strap olive canvas + stitched center seam + leather X-box tab
    alb_st = alb_ol[:512, :256].copy()
    h_st = n1[:512, :256] * 0.22 + weave[:512, :256] * 0.12
    # Longitudinal edge & center stitch lines
    st_mask = (np.arange(512) % 14) < 8
    alb_st[st_mask, 32:35] = np.array([142, 134, 102])
    alb_st[st_mask, 126:129] = np.array([142, 134, 102])
    alb_st[st_mask, 221:224] = np.array([142, 134, 102])
    # Raised center pad
    alb_st[:, 40:216] = np.clip(alb_st[:, 40:216] * 1.05, 0, 255)
    uv_strap = atlas.paint((0, 512, 256, 1024), alb_st, 0.80, 0.0, h_st, 1.8)

    # Tile 5: Brass zipper slider & leather tab + leather X-stitch tab
    uv_brass = atlas.paint((256, 512, 512, 768), np.full((256, 256, 3), [184, 146, 64], dtype=np.float32), 0.28, 0.90)
    uv_tab = atlas.paint((256, 768, 512, 1024), alb_le[:, :256], 0.56, 0.0, nl[:, :256] * 0.25, 1.4)
    alb_leather_dark = alb_le[:, :256] * 0.90
    uv_base = atlas.paint((512, 512, 1024, 1024), np.tile(alb_leather_dark, (2, 2, 1)), 0.50, 0.0, None, 1.0)

    mb = MeshBuilder()
    # Origin: (0, 0, 0) at middle of back panel (body faces -Z, straps arch off into +Z over shoulders!)
    # Dimensions: W = 0.280 m (x in [-0.14, +0.14]), H = 0.420 m (y in [-0.21, +0.21]),
    #             D = 0.235 m (body front/back -0.180..0.000, straps stand off to +0.055!)

    # Main backpack body: straight vertical sides up to y=+0.070 + true smooth SEMICIRCLE dome top (r=0.140 -> apex +0.210)!
    def body_section(scale_w: float, scale_h: float, n: int = 28) -> np.ndarray:
        hw = 0.140 * scale_w
        y_top = 0.210 * scale_h
        y_bot = -0.210 * scale_h
        r_arc = hw  # exact semicircle top!
        y_spring = y_top - r_arc  # +0.070 when scale=1.0
        cr = 0.022 * scale_w  # clean rounded bottom corners matching backpack/body.png
        pts = []
        # Walk CCW starting from right straight wall top (+hw, y_spring):
        # 1. Semicircle top dome (0 -> pi)
        n_top = n // 2
        for k in range(n_top + 1):
            a = math.pi * (k / n_top)
            pts.append([math.cos(a) * r_arc, y_spring + math.sin(a) * r_arc])
        # 2. Straight left wall down to bottom-left corner arc
        pts.append([-hw, 0.0])
        pts.append([-hw, -0.09])
        for k in range(4):
            a = math.pi + (math.pi * 0.5) * (k / 3.0)
            pts.append([-hw + cr + math.cos(a) * cr, y_bot + cr + math.sin(a) * cr])
        # 3. Flat bottom edge to bottom-right corner arc
        pts.append([0.0, y_bot])
        for k in range(4):
            a = math.pi * 1.5 + (math.pi * 0.5) * (k / 3.0)
            pts.append([hw - cr + math.cos(a) * cr, y_bot + cr + math.sin(a) * cr])
        # 4. Straight right wall back up
        pts.append([hw, -0.09])
        pts.append([hw, 0.0])
        # Resample uniformly to exact `n` vertices around perimeter
        arr = np.asarray(pts, dtype=np.float64)
        closed = np.vstack([arr, arr[:1]])
        seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
        s = np.concatenate([[0.0], np.cumsum(seg)])
        target = np.linspace(0.0, s[-1], n, endpoint=False)
        out = np.zeros((n, 2), dtype=np.float64)
        out[:, 0] = np.interp(target, s, closed[:, 0])
        out[:, 1] = np.interp(target, s, closed[:, 1])
        return out

    # Loft slices from z=-0.012 (padded back panel clear of wearer's vest!) to z=-0.144 (front face)
    z_slices = [
        (-0.012, 0.92, 0.96),
        (-0.020, 0.985, 0.992),
        (-0.048, 1.00, 1.00),
        (-0.107, 1.00, 1.00),
        (-0.136, 0.985, 0.992),
        (-0.144, 0.92, 0.96),
    ]
    cols = 29
    verts = np.zeros((len(z_slices), cols, 3), dtype=np.float32)
    uvs = np.zeros((len(z_slices), cols, 2), dtype=np.float32)
    for i, (zv, sw, sh) in enumerate(z_slices):
        sec = body_section(sw, sh, cols - 1)
        for j in range(cols):
            p = sec[j % (cols - 1)]
            # Straight vertical sides — no egg taper!
            verts[i, j] = [p[0], p[1], zv]
            uvs[i, j] = _lerp_uv(uv_canvas, j / (cols - 1), i / (len(z_slices) - 1))
    # CCW(XY) x (-Z) needs reverse=True so normals face OUTWARD!
    mb.add_grid(verts, uvs, wrap_col=False, reverse=True)

    # Cap back panel (+Z facing wearer at z=-0.010) & front face (-Z facing away at z=-0.146)
    def cap_ring(ring_pts: np.ndarray, z_center: float, n_dir: float, uv_r):
        base = mb._vcount
        c = np.array([0.0, 0.0, z_center], dtype=np.float32)
        cp = np.vstack([c[None, :], ring_pts[:-1]]).astype(np.float32)
        cuv = np.asarray([_lerp_uv(uv_r, 0.5, 0.5)] + [_lerp_uv(uv_r, 0.5 + p[0] / 0.30, 0.5 - p[1] / 0.44) for p in ring_pts[:-1]], dtype=np.float32)
        tris = []
        m = len(ring_pts) - 1
        for j in range(m):
            jn = (j + 1) % m
            if n_dir > 0:
                tris.append([base, base + 1 + j, base + 1 + jn])
            else:
                tris.append([base, base + 1 + jn, base + 1 + j])
        mb.pos.append(cp); mb.nrm.append(np.tile(np.array([0, 0, n_dir], np.float32), (len(cp), 1)))
        mb.uv.append(cuv); mb.idx.append(np.asarray(tris, np.int32))
        mb._vcount += len(cp)

    cap_ring(verts[0], -0.010, +1.0, uv_canvas)
    cap_ring(verts[-1], -0.146, -1.0, uv_canvas)

    # Oiled brown leather bottom boot band wrapping cleanly around bottom 6 cm
    mb.add_rounded_box((0.0, -0.179, -0.078), (0.281, 0.062, 0.135), 0.016, uv_leather, nx=6, ny=3, nz=4)

    # Protruding lower front zipped pocket (-Z side!)
    mb.add_rounded_box((0.0, -0.088, -0.168), (0.214, 0.168, 0.048), 0.014, uv_pocket, nx=6, ny=5, nz=3)
    # Brass zipper pull & brown leather tab on pocket face
    mb.add_box((0.082, -0.032, -0.193), (0.011, 0.010, 0.008), uv_brass)
    mb.add_box((0.082, -0.056, -0.192), (0.012, 0.042, 0.005), uv_tab)

    # Two curved padded shoulder straps standing CLEANLY off the back panel (+Z) over shoulders!
    for sgn in (-1.0, 1.0):
        x0 = sgn * 0.060
        x1 = sgn * 0.092
        pts = np.array([
            [x0, 0.186, -0.012],
            [x0 * 1.12, 0.196, 0.022],
            [x0 * 1.24, 0.158, 0.050],
            [x0 * 1.35, 0.080, 0.062],
            [x0 * 1.44, -0.018, 0.054],
            [x1 * 0.96, -0.108, 0.032],
            [x1, -0.172, -0.008],
        ], dtype=np.float64)
        mb.add_strap(pts, 0.046, 0.013, np.array([0.0, 0.0, 1.0]), uv_strap, round_segs=6)
        mb.add_box((x1, -0.172, -0.006), (0.046, 0.034, 0.008), uv_tab)

    extras = {"fit": {"place": "back"}}
    return mb, atlas, extras


# ---------------------------------------------------------------------------
# 5. Coffee Mug (0.132 x 0.098 x 0.098 m, hollow 2 mm rim, handle along Y, cup +Z)
# ---------------------------------------------------------------------------

def build_coffee_mug() -> tuple[MeshBuilder, Atlas, dict]:
    atlas = Atlas()
    w, h = 512, 512
    n1 = fbm(w, h, 10, 10, 3, seed=131)
    flecks = (value_noise(w, h, 64, 64, 137) > 0.965).astype(np.float32)
    # Warm ivory speckled enamel
    alb = np.array([224, 214, 198], dtype=np.float32)[None, None, :] * (0.94 + 0.08 * n1[..., None])
    alb = alb * (1.0 - flecks[..., None] * 0.35) + np.array([142, 128, 108])[None, None, :] * (flecks[..., None] * 0.35)
    # A couple tasteful bare-iron enamel chips along bottom edge (like body.png / top.png)
    chip_n = fbm(w, h, 16, 16, 3, seed=139)
    yy = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    chips = ((chip_n > 0.72) & (yy > 0.88)).astype(np.float32)
    alb = alb * (1.0 - chips[..., None]) + np.array([92, 84, 78])[None, None, :] * chips[..., None]
    rough = np.clip(0.20 + flecks * 0.14 + chips * 0.45, 0.16, 0.75)
    metal = np.clip(chips * 0.65, 0.0, 0.8)
    uv_ivory = atlas.paint((0, 0, 512, 512), alb, rough, metal, -chips * 0.35 + flecks * 0.08, 0.8)

    # Dark forest green rolled enamel rim with slight iron wear chips
    rim_c = fbm(512, 256, 20, 6, 3, seed=149)
    rc = (rim_c > 0.74).astype(np.float32)
    alb_rim = np.array([34, 74, 42], dtype=np.float32)[None, None, :] * (0.88 + 0.22 * rim_c[..., None])
    alb_rim = alb_rim * (1.0 - rc[..., None]) + np.array([138, 132, 126])[None, None, :] * rc[..., None]
    uv_rim = atlas.paint((512, 0, 1024, 256), alb_rim, np.clip(0.22 + rc * 0.45, 0.18, 0.75), rc * 0.65, -rc * 0.35, 0.9)

    # Inner speckled ivory enamel (gently darker toward bottom)
    yy2 = np.linspace(0, 1, 512, dtype=np.float32)[:, None]
    alb_in = alb * (0.78 + 0.22 * (1.0 - yy2))[..., None]
    uv_in = atlas.paint((0, 512, 512, 1024), alb_in, 0.24, 0.0, None, 0.5)
    uv_handle = atlas.paint((512, 256, 1024, 768), alb, 0.22, 0.0)
    uv_base = atlas.paint((512, 768, 1024, 1024), alb[:256, :], 0.28, 0.0)

    mb = MeshBuilder()
    # Origin: (0, 0, 0) in MIDDLE of outer vertical grip bar of handle!
    # Handle along Y, cup ahead along +Z!
    # Cup radius = 0.049 m (outer diameter 0.098 m), height 0.098 m (y in [-0.049, +0.049]).
    # Outer handle center at z = 0, joins cup wall at z = 0.034 -> cup center z = +0.083 (far edge +0.132 m!).
    cz = 0.083
    segs = 32
    # Outer wall (bottom y=-0.049 to below lip y=+0.043)
    prof_out = [
        (0.038, -0.049),
        (0.044, -0.048),
        (0.0465, -0.042),
        (0.0470, 0.000),
        (0.0470, 0.041),
    ]
    mb.add_lathe(prof_out, segs, uv_ivory, center=(0.0, 0.0, cz), cap_bottom=True)

    # Dark green rolled enamel rim bead (real 2 mm wall transition from outer r=0.047 to inner r=0.0448!)
    prof_rim = [
        (0.0470, 0.041),
        (0.0490, 0.0435),
        (0.0490, 0.0472),
        (0.0465, 0.0490),
        (0.0445, 0.0472),
        (0.0442, 0.0430),
    ]
    mb.add_lathe(prof_rim, segs, uv_rim, center=(0.0, 0.0, cz))

    # Hollow inner cavity down to concave bottom (real ~2.8 mm wall, ~6 mm base)
    prof_in = [
        (0.0442, 0.0430),
        (0.0440, 0.000),
        (0.0432, -0.038),
        (0.0390, -0.043),
        (0.000, -0.043),
    ]
    mb.add_lathe(prof_in, segs, uv_in, center=(0.0, 0.0, cz))

    # Loop handle along Y at z=0 extending into +Z cup wall at z=0.038
    h_pts = np.array([
        [0.0, 0.030, 0.038],
        [0.0, 0.032, 0.017],
        [0.0, 0.025, 0.004],
        [0.0, 0.012, 0.000],
        [0.0, -0.012, 0.000],
        [0.0, -0.025, 0.004],
        [0.0, -0.032, 0.017],
        [0.0, -0.030, 0.038],
    ], dtype=np.float64)
    mb.add_tube(h_pts, 0.0052, 8, uv_handle, closed=False, cap_ends=False, oval_ratio=1.25)

    extras = {"fit": {"thick": 0.009}}
    return mb, atlas, extras


# ---------------------------------------------------------------------------
# 6. Lantern (0.186 x 0.294 x 0.162 m, turned 90°: handle along Z, hangs: true)
# ---------------------------------------------------------------------------

def build_lantern() -> tuple[MeshBuilder, Atlas, dict]:
    atlas = Atlas()
    # Tile 1: Orange enameled steel with subtle rust/edge wear
    n1 = fbm(512, 512, 10, 10, 4, seed=161)
    n2 = fbm(512, 512, 32, 32, 3, seed=167)
    wear = np.clip((n2 - 0.68) * 3.5, 0, 1) * np.clip((np.linspace(0, 1, 512)[:, None] - 0.72) / 0.28, 0, 1)
    alb_or = np.array([224, 92, 22], dtype=np.float32)[None, None, :] * (0.86 + 0.22 * n1[..., None])
    alb_or = alb_or * (1.0 - wear[..., None] * 0.7) + np.array([76, 56, 48])[None, None, :] * (wear[..., None] * 0.7)
    uv_orange = atlas.paint((0, 0, 512, 512), alb_or, np.clip(0.32 + wear * 0.4, 0.26, 0.8), wear * 0.55, n2 * 0.2 - wear * 0.25, 1.2)

    # Tile 2: Frosted cream glass cylinder (subtle warm vertical glow gradient)
    yy = np.linspace(0, 1, 512, dtype=np.float32)[:, None]
    glow = 1.0 - 0.14 * ((yy - 0.5) * 2.0) ** 2
    ng = fbm(512, 512, 24, 24, 2, seed=173)
    alb_gl = np.array([228, 222, 208], dtype=np.float32)[None, None, :] * (glow[..., None] * (0.95 + 0.06 * ng[..., None]))
    uv_glass = atlas.paint((512, 0, 1024, 512), alb_gl, 0.44, 0.0, ng * 0.08, 0.4)

    # Tile 3: Dark forged iron (bail & 6 vertical guard rods)
    ni = fbm(512, 256, 16, 8, 3, seed=179)
    alb_ir = np.array([62, 58, 56], dtype=np.float32)[None, None, :] * (0.78 + 0.36 * ni[..., None])
    uv_iron = atlas.paint((0, 512, 512, 768), alb_ir, 0.58, 0.80, ni * 0.25, 1.2)

    # Tile 4: Ribbed black rubber bail grip
    gy = np.linspace(0, 1, 256, dtype=np.float32)[:, None]
    ribs = 0.5 + 0.5 * np.sin(gy * 12.0 * 2.0 * math.pi)
    alb_rb = np.full((256, 256, 3), 28, dtype=np.float32) + ribs[..., None] * 14.0
    uv_rubber = atlas.paint((512, 512, 768, 768), alb_rb, 0.86, 0.0, ribs * 0.85, 3.2)

    # Tile 5: Bright galvanized steel bolts/nuts/washers
    alb_st = np.full((256, 256, 3), 186, dtype=np.float32)
    uv_steel = atlas.paint((768, 512, 1024, 768), alb_st, 0.26, 0.92)
    uv_orange_b = atlas.paint((0, 768, 1024, 1024), np.tile(alb_or[:256, :], (1, 2, 1)), 0.34, 0.0, np.tile(n2[:256, :], (1, 2)) * 0.15, 0.8)

    mb = MeshBuilder()
    # Turned 90°: bail runs along Z (pivot bolts at z = +-0.090 m -> Z span 0.186 m, X diam 0.162 m)
    # Origin: (0, 0, 0) in MIDDLE of top upright ribbed rubber grip!
    # Top of grip at y = +0.016, bottom of base at y = -0.278 (total H = 0.294 m).
    segs = 24
    # Lower orange enameled flange base
    base_prof = [
        (0.077, -0.278), (0.080, -0.274), (0.080, -0.258),
        (0.081, -0.252), (0.081, -0.246), (0.068, -0.242),
    ]
    mb.add_lathe(base_prof, segs, uv_orange_b, cap_bottom=True)

    # Frosted cream glass cylinder
    gl_prof = [(0.056, -0.243), (0.056, -0.125)]
    mb.add_lathe(gl_prof, segs, uv_glass)

    # Upper orange enameled hood + rounded dome cap
    top_prof = [
        (0.068, -0.126), (0.081, -0.122), (0.081, -0.114),
        (0.078, -0.106), (0.048, -0.104), (0.046, -0.086), (0.036, -0.082), (0.0, -0.082),
    ]
    mb.add_lathe(top_prof, segs, uv_orange)

    # 6 dark iron vertical guard rods + top/bottom hex nuts
    for k in range(6):
        ang = k * math.pi / 3.0 + math.pi / 6.0
        rx, rz = math.sin(ang) * 0.068, math.cos(ang) * 0.068
        pts_rod = np.array([[rx, -0.246, rz], [rx, -0.122, rz]], dtype=np.float64)
        mb.add_tube(pts_rod, 0.005, 6, uv_iron, cap_ends=False)
        mb.add_box((rx, -0.103, rz), (0.011, 0.006, 0.011), uv_steel)
        mb.add_box((rx, -0.244, rz), (0.011, 0.006, 0.011), uv_steel)

    # Side pivot lugs + bolt heads along Z (turned 90° so handle runs along Z!)
    for sgn in (-1.0, 1.0):
        mb.add_box((0.0, -0.122, sgn * 0.076), (0.034, 0.028, 0.016), uv_orange)
        mb.add_tube(np.array([[0.0, -0.122, sgn * 0.080], [0.0, -0.122, sgn * 0.093]], dtype=np.float64),
                    0.011, 8, uv_steel, cap_ends=True)

    # Upright forged iron flat-bar U-bail running front-to-back along Z!
    bail_pts = np.array([
        [0.0, -0.126, -0.079],
        [0.0, -0.016, -0.078],
        [0.0, -0.003, -0.068],
        [0.0, 0.000, -0.054],
        [0.0, 0.000, +0.054],
        [0.0, -0.003, +0.068],
        [0.0, -0.016, +0.078],
        [0.0, -0.126, +0.079],
    ], dtype=np.float64)
    mb.add_strap(bail_pts, 0.022, 0.007, np.array([1.0, 0.0, 0.0]), uv_iron, round_segs=6)

    # Ribbed black rubber grip sleeve along Z at origin (diam 0.031 m, len 0.111 m)
    grip_pts = np.array([[0.0, 0.0, -0.055], [0.0, 0.0, +0.055]], dtype=np.float64)
    mb.add_tube(grip_pts, 0.0155, 10, uv_rubber, cap_ends=True)

    extras = {"fit": {"thick": 0.031, "hangs": True}}
    return mb, atlas, extras


# ---------------------------------------------------------------------------
# 7. Tool Box (0.450 x 0.274 x 0.234 m, turned 90°: handle along Z, hangs: true)
# ---------------------------------------------------------------------------

def build_tool_box() -> tuple[MeshBuilder, Atlas, dict]:
    atlas = Atlas()
    # Scratched red painted sheet steel with raw silver steel edges
    def make_red(w: int, h: int, seed: int = 191, edge_wear: bool = True):
        n1 = fbm(w, h, 8, 8, 4, seed=seed)
        n2 = fbm(w, h, 32, 32, 3, seed=seed + 5)
        sc = np.clip((value_noise(w, h, 40, 12, seed + 11) - 0.78) * 5.0, 0, 1) * np.clip((value_noise(w, h, 10, 32, seed + 17) - 0.5) * 3.0, 0, 1)
        alb = np.array([154, 42, 38], dtype=np.float32)[None, None, :] * (0.82 + 0.28 * n1[..., None])
        # Border raw silver-steel chipped edges
        wear = np.zeros((h, w), dtype=np.float32)
        if edge_wear:
            yy = np.minimum(np.arange(h), h - 1 - np.arange(h))[:, None] / float(h)
            xx = np.minimum(np.arange(w), w - 1 - np.arange(w))[None, :] / float(w)
            bd = np.minimum(xx, yy)
            wear = np.clip((0.065 - bd) / 0.065, 0, 1) * np.clip((n2 - 0.35) * 2.5, 0, 1)
        metal_mask = np.clip(wear + sc * 0.8, 0, 1)
        alb = alb * (1.0 - metal_mask[..., None]) + np.array([164, 162, 158])[None, None, :] * metal_mask[..., None]
        rough = np.clip(0.42 + 0.14 * n2 - metal_mask * 0.10, 0.26, 0.72)
        metal = np.clip(metal_mask * 0.85, 0.0, 0.90)
        return alb, rough, metal, n2 * 0.18 - metal_mask * 0.22

    alb_r, r_r, m_r, h_r = make_red(512, 512, 191, True)
    uv_red = atlas.paint((0, 0, 512, 512), alb_r, r_r, m_r, h_r, 1.3)
    alb_rl, r_rl, m_rl, h_rl = make_red(512, 256, 201, True)
    uv_red_lid = atlas.paint((512, 0, 1024, 256), alb_rl, r_rl, m_rl, h_rl, 1.3)

    # Dark recessed lid seam gap
    uv_seam = atlas.paint((512, 256, 768, 512), np.full((256, 256, 3), 24, dtype=np.float32), 0.90, 0.2)
    # Aged brass draw latches & piano hinges
    nb = fbm(256, 256, 12, 12, 3, seed=211)
    alb_br = np.array([168, 138, 76], dtype=np.float32)[None, None, :] * (0.82 + 0.30 * nb[..., None])
    uv_brass = atlas.paint((768, 256, 1024, 512), alb_br, 0.36, 0.88, nb * 0.2, 0.8)

    # Brushed steel handle risers & dark matte rubber grip
    ns = fbm(512, 256, 32, 6, 2, seed=223)
    uv_steel = atlas.paint((0, 512, 512, 768), np.array([164, 152, 138])[None, None, :] * (0.88 + 0.2 * ns[..., None]), 0.30, 0.88, ns * 0.15, 0.7)
    nr = fbm(512, 256, 24, 24, 2, seed=227)
    uv_rubber = atlas.paint((512, 512, 1024, 768), np.full((256, 512, 3), 38, dtype=np.float32) + (nr[..., None] - 0.5) * 14.0, 0.88, 0.0, nr * 0.35, 1.6)
    uv_red_end = atlas.paint((0, 768, 1024, 1024), np.tile(alb_r[:256, :], (1, 2, 1)), np.tile(r_r[:256, :], (1, 2)), np.tile(m_r[:256, :], (1, 2)), np.tile(h_r[:256, :], (1, 2)), 1.1)

    mb = MeshBuilder()
    # Turned 90°: long axis along Z (0.450 m!), width along X (0.234 m!), H = 0.274 m
    # Origin: (0, 0, 0) at MIDDLE of raised top handle grip (runs along Z!)
    # Top of handle y = +0.015, bottom of box y = -0.255 (total 0.270 m; lid top -0.070 m)

    # Lower rectangular red steel box (-0.255 .. -0.145 -> H = 0.110 m)
    mb.add_rounded_box((0.0, -0.200, 0.0), (0.234, 0.110, 0.450), 0.010, uv_red, nx=5, ny=3, nz=8)

    # Recessed dark lid gap collar
    mb.add_box((0.0, -0.142, 0.0), (0.228, 0.009, 0.444), uv_seam)

    # Rounded hipped domed steel lid extruded along Z (-0.225 .. +0.225)
    # Cross section in XY plane (half-width 0.117, base y=-0.138, crown y=-0.068)
    lid_prof_xy = [
        (-0.117, -0.138),
        (-0.117, -0.106),
        (-0.110, -0.086),
        (-0.088, -0.073),
        (-0.048, -0.068),
        (0.048, -0.068),
        (0.088, -0.073),
        (0.110, -0.086),
        (0.117, -0.106),
        (0.117, -0.138),
    ]
    z_steps = [-0.225, -0.214, -0.120, 0.120, 0.214, 0.225]
    lv = np.zeros((len(z_steps), len(lid_prof_xy), 3), dtype=np.float32)
    luv = np.zeros((len(z_steps), len(lid_prof_xy), 2), dtype=np.float32)
    for i, zv in enumerate(z_steps):
        sc = 0.96 if abs(zv) > 0.22 else 1.0
        for j, (px, py) in enumerate(lid_prof_xy):
            lv[i, j] = [px * sc, -0.138 + (py + 0.138) * sc, zv]
            luv[i, j] = _lerp_uv(uv_red_lid, i / (len(z_steps) - 1), j / (len(lid_prof_xy) - 1))
    # Domed lid loft (+Z row, +Y->+X->-Y col) needs reverse=True so normals face OUTWARD!
    mb.add_grid(lv, luv, wrap_col=False, reverse=True)
    # Cap front (+Z) & back (-Z) ends of domed lid
    for end_i, ndir in ((0, -1.0), (-1, +1.0)):
        ring = lv[end_i]
        c = np.array([0.0, -0.106, z_steps[end_i]], dtype=np.float32)
        base = mb._vcount
        cp = np.vstack([c[None, :], ring]).astype(np.float32)
        cuv = np.asarray([_lerp_uv(uv_red_end, 0.5, 0.5)] + [_lerp_uv(uv_red_end, 0.5 + p[0] / 0.26, 0.5 - (p[1] + 0.106) / 0.08) for p in ring], dtype=np.float32)
        tris = []
        m = len(ring)
        for j in range(m):
            jn = (j + 1) % m
            if ndir > 0:
                tris.append([base, base + 1 + jn, base + 1 + j])
            else:
                tris.append([base, base + 1 + j, base + 1 + jn])
        mb.pos.append(cp); mb.nrm.append(np.tile(np.array([0, 0, ndir], np.float32), (len(cp), 1)))
        mb.uv.append(cuv); mb.idx.append(np.asarray(tris, np.int32))
        mb._vcount += len(cp)

    # 2 Brass draw latches on -X (outward right side when carried in handR!) + 2 brass hinges on +X
    for z_pos in (-0.128, +0.128):
        # Latch plate + toggle loop
        mb.add_box((-0.119, -0.140, z_pos), (0.012, 0.044, 0.044), uv_brass)
        mb.add_box((-0.122, -0.166, z_pos), (0.010, 0.022, 0.030), uv_brass)
        # Rear hinge
        mb.add_box((+0.119, -0.141, z_pos), (0.011, 0.026, 0.056), uv_brass)

    # Raised tubular steel handle risers + collars + matte black rubber grip along Z!
    for sgn in (-1.0, 1.0):
        mb.add_tube(np.array([[0.0, -0.072, sgn * 0.095], [0.0, -0.060, sgn * 0.095]], dtype=np.float64),
                    0.015, 8, uv_steel, cap_ends=True)
    h_pts = np.array([
        [0.0, -0.066, -0.095],
        [0.0, -0.020, -0.094],
        [0.0, -0.004, -0.084],
        [0.0, 0.000, -0.068],
        [0.0, 0.000, +0.068],
        [0.0, -0.004, +0.084],
        [0.0, -0.020, +0.094],
        [0.0, -0.066, +0.095],
    ], dtype=np.float64)
    mb.add_tube(h_pts, 0.0075, 8, uv_steel, cap_ends=False)
    mb.add_tube(np.array([[0.0, 0.0, -0.066], [0.0, 0.0, +0.066]], dtype=np.float64),
                0.0145, 10, uv_rubber, cap_ends=True)

    extras = {"fit": {"thick": 0.029, "hangs": True}}
    return mb, atlas, extras


# ---------------------------------------------------------------------------
# 8. Umbrella (0.089 x 0.879 x 0.089 m, handle along Y, tip -Y, hangs: true)
# ---------------------------------------------------------------------------

def build_umbrella() -> tuple[MeshBuilder, Atlas, dict]:
    atlas = Atlas()
    # Tile 1: Folded forest green waterproof nylon with diagonal pleat shading
    w, h = 512, 512
    u = np.linspace(0, 8, w, endpoint=False, dtype=np.float32)
    v = np.linspace(0, 1, h, dtype=np.float32)
    gu, gv = np.meshgrid(u, v)
    pleat = 0.5 + 0.5 * np.cos(2.0 * math.pi * gu)
    nf = fbm(w, h, 32, 32, 3, seed=241)
    base_gr = np.array([34, 58, 40], dtype=np.float32)
    alb_gr = base_gr[None, None, :] * (0.68 + 0.48 * pleat[..., None]) + (nf[..., None] - 0.5) * 10.0
    uv_nylon = atlas.paint((0, 0, 512, 512), alb_gr, 0.58, 0.0, pleat * 0.45 + nf * 0.1, 2.2)

    # Tile 2: Straight dark walnut wood handle (longitudinal grain!)
    nw = fbm(512, 256, 6, 36, 4, seed=251)
    grain = 0.5 + 0.5 * np.sin((np.linspace(0, 12, 512)[None, :] + nw * 2.2) * 2.0 * math.pi)
    alb_wd = np.array([94, 52, 32], dtype=np.float32)[None, None, :] * (0.76 + 0.34 * grain[..., None])
    uv_walnut = atlas.paint((512, 0, 1024, 256), alb_wd, 0.40, 0.0, grain * 0.25, 1.0)

    # Tile 3: Polished brass collar
    nb = fbm(512, 256, 20, 6, 2, seed=257)
    uv_brass = atlas.paint((512, 256, 1024, 512), np.array([202, 166, 78])[None, None, :] * (0.9 + 0.18 * nb[..., None]), 0.22, 0.94, nb * 0.08, 0.4)

    # Tile 4: Polished steel tip ferrule
    uv_steel = atlas.paint((0, 512, 512, 1024), np.full((512, 512, 3), [182, 180, 174], dtype=np.float32), 0.22, 0.94)
    # Tile 5: Matching green snap tie strap
    uv_tie = atlas.paint((512, 512, 1024, 1024), alb_gr[:512, :512], 0.54, 0.0, nf * 0.12, 1.0)

    mb = MeshBuilder()
    # Origin: (0, 0, 0) in MIDDLE of walnut handle!
    # Handle spans y in [-0.061, +0.070], tip down at y = -0.809 -> H = 0.879 m!
    segs = 24
    # Rounded straight walnut grip
    grip_prof = [
        (0.0175, -0.061), (0.0190, -0.045), (0.0200, 0.000),
        (0.0195, 0.048), (0.0170, 0.064), (0.009, 0.069), (0.0, 0.070),
    ]
    mb.add_lathe(grip_prof, 18, uv_walnut)

    # Brass collar ring below handle
    collar_prof = [
        (0.0175, -0.095), (0.0190, -0.092), (0.0190, -0.064), (0.0175, -0.061),
    ]
    mb.add_lathe(collar_prof, 18, uv_brass)

    # Helically pleated folded forest-green nylon canopy (turned like on a lathe!)
    canopy_prof = [
        (0.012, -0.742),
        (0.019, -0.660),
        (0.026, -0.540),
        (0.031, -0.420),
        (0.031, -0.340),
        (0.038, -0.250),
        (0.0445, -0.175),
        (0.034, -0.120),
        (0.018, -0.093),
    ]
    mb.add_lathe(
        canopy_prof,
        segs,
        uv_nylon,
        twist=1.45,
        r_mod=lambda a, v, y: 1.0 + 0.095 * math.cos(a * 8.0) * math.sin(v * math.pi),
    )

    # Matching green snap wrap tie band around mid-waist
    tie_prof = [(0.033, -0.362), (0.0355, -0.358), (0.0355, -0.326), (0.033, -0.322)]
    mb.add_lathe(tie_prof, 20, uv_tie)

    # Steel ferrule tip pointing straight down (-Y) to y = -0.809 m
    tip_prof = [
        (0.0, -0.809), (0.005, -0.808), (0.007, -0.785),
        (0.009, -0.752), (0.012, -0.740),
    ]
    mb.add_lathe(tip_prof, 12, uv_steel)

    extras = {"fit": {"thick": 0.040, "hangs": True}}
    return mb, atlas, extras


BUILDERS = {
    "hard-hat": (build_hard_hat, 3000),
    "knit-cap": (build_knit_cap, 3000),
    "glasses": (build_glasses, 1500),
    "backpack": (build_backpack, 3000),
    "coffee-mug": (build_coffee_mug, 3000),
    "lantern": (build_lantern, 3000),
    "tool-box": (build_tool_box, 3000),
    "umbrella": (build_umbrella, 3000),
}


def main() -> int:
    repo = Path(__file__).resolve().parents[2]
    out_dir = repo / "examples/public/assets/things"
    raw_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else repo / ".lathe-raw-things"
    pack_py = Path(__file__).resolve().parent / "pack.py"
    names = sys.argv[2:] if len(sys.argv) > 2 else list(BUILDERS.keys())

    out_dir.mkdir(parents=True, exist_ok=True)
    raw_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for name in names:
        fn, max_tris = BUILDERS[name]
        mb, atlas, extras = fn()
        raw = raw_dir / f"{name}.glb"
        dst = out_dir / f"{name}.glb"
        info = write_raw_glb(raw, name, mb, atlas, extras, max_tris=max_tris)
        subprocess.run([sys.executable, str(pack_py), str(raw), str(dst), "1024", "1024", ""], check=True)
        info["size_kb"] = round(dst.stat().st_size / 1024.0, 1)
        info["fit"] = extras["fit"]
        results.append(info)
        print(f"OK {name:11s}  tris={info['tris']:4d}  verts={info['verts']:4d}  "
              f"dims={info['dims']}  size={info['size_kb']:5.1f} KB  fit={extras['fit']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
