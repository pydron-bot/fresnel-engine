#!/usr/bin/env python3
"""Build a game-ready animated bird GLB (standing + flying forms, 3 LODs) from Bloodlathe hulls.

Inputs in a bird folder (e.g. docs/lathe/herring-gull/):
  source/body.png         8-view standing turnaround (folded wings)
  source/flying-body.png  8-view wingless flying turnaround (legs trailed)
  source/wing.png         2-panel open wing sheet (dorsal left, ventral right)
  bird.json               Species measurements, hull paths, atlas & LOD settings

Outputs:
  <out_dir>/<prefix>_near.glb  (<= 4,000 tris, 1 material, 1 x 512 RGBA WebP)
  <out_dir>/<prefix>_mid.glb   (~800 tris, same rig/material/atlas)
  <out_dir>/<prefix>_far.glb   (<= 120 tris, same rig/material/atlas)

Optional proof sheets (--proof DIR):
  <prefix>_standing_check.jpg  8-view drawing vs model vs red-diff overlay
  <prefix>_flying_check.jpg    8-view drawing vs model vs red-diff overlay
  <prefix>_details.jpg         Head/beak/eye/feet/wing-edge/LOD/anim inspection sheet
"""
import io
import json
import math
import os
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import (
    binary_dilation,
    binary_fill_holes,
    distance_transform_edt,
    gaussian_filter,
    gaussian_filter1d,
    label,
)
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from backdrop import clash, moved
from drawings import NAMES, box, figures
from glb import Glb


# ---------------------------------------------------------------------------
# Basic math & mesh helpers
# ---------------------------------------------------------------------------

def norm(v, eps=1e-9):
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, eps)


def catmull_rom(pts, n_samples):
    """Evaluate an open Catmull-Rom spline through pts (M, 3) at n_samples arc-spaced points."""
    pts = np.asarray(pts, dtype=np.float64)
    dense = []
    segs = len(pts) - 1
    per = 24
    for i in range(segs):
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(segs, i + 2)]
        ts = np.linspace(0.0, 1.0, per, endpoint=(i == segs - 1))
        for t in ts:
            t2, t3 = t * t, t * t * t
            c = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            dense.append(c)
    dense = np.asarray(dense)
    d = np.linalg.norm(np.diff(dense, axis=0), axis=1)
    arc = np.concatenate([[0.0], np.cumsum(d)])
    targets = np.linspace(0.0, arc[-1], n_samples)
    out = np.stack([np.interp(targets, arc, dense[:, k]) for k in range(3)], axis=-1)
    return out


def compute_vertex_normals(pos, faces):
    n = np.zeros_like(pos, dtype=np.float64)
    tri = pos[faces]
    fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    for k in range(3):
        np.add.at(n, faces[:, k], fn)
    return norm(n).astype(np.float32)


def ensure_outward_winding(pos, faces, center=None):
    """Flip triangle winding if signed volume (or radial dot) is negative."""
    if center is None:
        tri = pos[faces]
        vol = np.einsum('ij,ij->i', tri[:, 0], np.cross(tri[:, 1], tri[:, 2])).sum()
        return faces[:, ::-1].copy() if vol < 0 else faces.copy()
    tri = pos[faces]
    fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    fc = tri.mean(axis=1) - center[None, :]
    return faces[:, ::-1].copy() if np.einsum('ij,ij->i', fn, fc).sum() < 0 else faces.copy()


def quat_from_axis_angle(axis, angle_rad):
    axis = np.asarray(axis, dtype=np.float64)
    axis = axis / max(np.linalg.norm(axis), 1e-12)
    h = 0.5 * angle_rad
    s = math.sin(h)
    return np.array([axis[0] * s, axis[1] * s, axis[2] * s, math.cos(h)], dtype=np.float32)


def quat_mul(q1, q2):
    x1, y1, z1, w1 = q1
    x2, y2, z2, w2 = q2
    return np.array([
        w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
        w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
        w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2,
        w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2,
    ], dtype=np.float32)


def quat_euler_xyz(rx, ry, rz):
    qx = quat_from_axis_angle([1, 0, 0], rx)
    qy = quat_from_axis_angle([0, 1, 0], ry)
    qz = quat_from_axis_angle([0, 0, 1], rz)
    return quat_mul(qy, quat_mul(qx, qz))


def quat_to_mat(q):
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float64)


# ---------------------------------------------------------------------------
# Hull occupancy grid & parametric clean loft extraction
# ---------------------------------------------------------------------------

class HullVolume:
    """Fast 3D binary occupancy grid built from a dense Bloodlathe visual hull GLB."""

    def __init__(self, pts, grid_res=120, pad=0.015, filter_fn=None):
        if filter_fn is not None:
            pts = pts[filter_fn(pts)]
        # Symmetrize across X = 0 for a perfectly balanced bird silhouette.
        sym = pts.copy()
        sym[:, 0] = -sym[:, 0]
        pts = np.concatenate([pts, sym], axis=0)
        self.pts = pts
        lo = pts.min(axis=0) - pad
        hi = pts.max(axis=0) + pad
        span = (hi - lo).max()
        self.voxel = span / (grid_res - 1)
        self.lo = lo
        dims = np.ceil((hi - lo) / self.voxel).astype(int) + 1
        self.dims = dims
        # Rasterize surface points into binary grid, then fill interior per Z/Y/X slice.
        idx = np.clip(np.round((pts - lo) / self.voxel).astype(int), 0, dims - 1)
        occ = np.zeros(dims, dtype=bool)
        occ[idx[:, 0], idx[:, 1], idx[:, 2]] = True
        # Slight dilation closes tiny marching-cubes/point gaps before hole filling.
        occ = binary_dilation(occ, iterations=1)
        occ = binary_fill_holes(occ)
        self.occ = occ

    def inside(self, p):
        idx = np.floor((p - self.lo) / self.voxel + 0.5).astype(int)
        ok = np.all((idx >= 0) & (idx < self.dims), axis=-1)
        out = np.zeros(p.shape[:-1], dtype=bool)
        flat_idx = idx[ok]
        out[ok] = self.occ[flat_idx[:, 0], flat_idx[:, 1], flat_idx[:, 2]]
        return out

    def ray_exit_radius(self, origins, dirs, max_r=0.22, step=0.002):
        """Find the outermost occupied distance along each ray from inside a bird centerline."""
        ts = np.arange(0.0, max_r + step, step)
        # origins: (M, 3), dirs: (M, 3)
        samples = origins[:, None, :] + dirs[:, None, :] * ts[None, :, None]
        occ = self.inside(samples)  # (M, K)
        # Walk outward from center; stop after seeing >= 2 consecutive empty voxels past first solid hit.
        # This cleanly ignores detached floating specks while preserving the true body contour.
        radii = np.zeros(len(origins), dtype=np.float64)
        for i in range(len(origins)):
            row = occ[i]
            seen_solid = False
            gap = 0
            last_hit = 0
            for k in range(len(ts)):
                if row[k]:
                    seen_solid = True
                    gap = 0
                    last_hit = k
                elif seen_solid:
                    gap += 1
                    if gap >= 3:
                        break
            radii[i] = ts[last_hit] if seen_solid else 0.0
        return radii


def loft_body_from_hull(
    hull,
    spine_ctrl,
    n_slices,
    n_rings,
    uv_rect,
    joint_fn,
    max_r=0.14,
    smooth_sigma=(1.0, 1.1),
    tail_flatten=None,
    flip_v=False,
    half_uv=True,
    s_power=None,
    head_boost=0.0,
    cap_start_offset=0.0,
    cap_end_offset=0.0,
    head_cap_round=False,
):
    """Sample a closed watertight loft along spine_ctrl against HullVolume.

    UV layout when half_uv=True:
      u in [0, 1]: angle 0 (top/+Y dorsal) -> pi/2 (+X flank) -> pi (bottom/-Y ventral), mirrored on -X!
      v in [0, 1]: spine station 0 -> 1 (with optional head_boost allocating more texels to face/head).
    """
    # Sample densely first so smoothing & silhouette extraction match at ALL LOD tiers!
    D_S, D_R = 72, 64
    spine_dense = catmull_rom(spine_ctrl, D_S)
    # Parallel-transport frames with right vector anchored near +X for symmetry.
    tang = np.zeros_like(spine_dense)
    tang[1:-1] = spine_dense[2:] - spine_dense[:-2]
    tang[0] = spine_dense[1] - spine_dense[0]
    tang[-1] = spine_dense[-1] - spine_dense[-2]
    tang = norm(tang)
    right = np.broadcast_to(np.array([1.0, 0.0, 0.0]), tang.shape).copy()
    up = norm(np.cross(tang, right))  # points roughly +Y when tang points +Z

    thetas_d = np.linspace(0.0, 2.0 * math.pi, D_R, endpoint=False)
    radii = np.zeros((D_S, D_R), dtype=np.float64)
    for si in range(D_S):
        c = spine_dense[si]
        u_vec, r_vec = up[si], right[si]
        dirs = np.cos(thetas_d)[:, None] * u_vec[None, :] + np.sin(thetas_d)[:, None] * r_vec[None, :]
        origins = np.broadcast_to(c, dirs.shape)
        radii[si] = hull.ray_exit_radius(origins, dirs, max_r=max_r, step=0.0022)

    # Interpolate any zeroed cap station smoothly from neighbors, enforce exact L/R symmetry.
    for si in range(D_S):
        if radii[si].max() < 0.003:
            # Find nearest non-empty neighbor
            for off in range(1, D_S):
                if si - off >= 0 and radii[si - off].max() >= 0.003:
                    radii[si] = radii[si - off] * 0.5
                    break
                if si + off < D_S and radii[si + off].max() >= 0.003:
                    radii[si] = radii[si + off] * 0.5
                    break
    # Enforce exact left-right symmetry: theta and (2*pi - theta)
    mir = (D_R - np.arange(D_R)) % D_R
    radii = 0.5 * (radii + radii[:, mir])
    # Smooth gently to erase 4-view orthographic flat facets while keeping true gull contours.
    radii = gaussian_filter1d(radii, smooth_sigma[1], axis=1, mode='wrap')
    radii = gaussian_filter1d(radii, smooth_sigma[0], axis=0, mode='nearest')
    # Re-symmetrize after smoothing.
    radii = 0.5 * (radii + radii[:, mir])

    if tail_flatten is not None:
        s_end, flat_y = tail_flatten
        for si in range(D_S):
            frac = si / (D_S - 1)
            if frac < s_end:
                t = 1.0 - frac / s_end
                # Flatten top/bottom cosines while keeping lateral half-width.
                squeeze = 1.0 - (1.0 - flat_y) * (t ** 1.3)
                blend = np.abs(np.cos(thetas_d))
                radii[si] *= 1.0 - (1.0 - squeeze) * blend

    # Choose stations for the requested LOD (optionally clustering slightly near head/ends).
    u_lin = np.linspace(0.0, 1.0, n_slices)
    if s_power is not None:
        s_vals = 0.5 * (1.0 - np.cos(math.pi * u_lin))
    else:
        s_vals = u_lin
    # Keep station indices monotonic across [0..D_S-1]
    s_idx = s_vals * (D_S - 1)
    # Build interior stations (rounded dome end caps — zero pointy cone spikes!).
    ring_thetas = np.linspace(0.0, 2.0 * math.pi, n_rings + 1)  # duplicate seam at 2*pi for clean UVs

    def sample_frame_and_r(sf, th):
        i0 = int(np.clip(math.floor(sf), 0, D_S - 2))
        f = sf - i0
        c = spine_dense[i0] * (1 - f) + spine_dense[i0 + 1] * f
        uv_ = norm(up[i0] * (1 - f) + up[i0 + 1] * f)
        rv_ = right[i0] * (1 - f) + right[i0 + 1] * f
        tv_ = norm(tang[i0] * (1 - f) + tang[i0 + 1] * f)
        tf = (th % (2.0 * math.pi)) / (2.0 * math.pi) * D_R
        j0 = int(math.floor(tf)) % D_R
        j1 = (j0 + 1) % D_R
        g = tf - math.floor(tf)
        r0 = radii[i0, j0] * (1 - g) + radii[i0, j1] * g
        r1 = radii[i0 + 1, j0] * (1 - g) + radii[i0 + 1, j1] * g
        r = r0 * (1 - f) + r1 * f
        return c, tv_, uv_, rv_, r

    # Smooth rounded dome cap profile at ends (never pinch to a sharp cone!).
    u0, v0, u1, v1 = uv_rect
    pos_list = []
    uv_list = []

    def map_v(frac):
        if head_boost > 0.0:
            w = frac + head_boost * math.sin(math.pi * frac) * frac
            w = min(max(w, 0.0), 1.0)
        else:
            w = frac
        if flip_v:
            w = 1.0 - w
        return v0 + w * (v1 - v0)

    def map_u(th):
        a = (th % (2.0 * math.pi)) / math.pi  # 0..2
        if half_uv:
            uu = a if a <= 1.0 else (2.0 - a)
        else:
            uu = 0.5 * a
        return u0 + np.clip(uu, 0.0, 1.0) * (u1 - u0)

    # Ring vertices: n_slices x (n_rings + 1)
    for si, sf in enumerate(s_idx):
        frac = s_vals[si]
        end_taper = 1.0
        if si == 0:
            end_taper = 0.48
        elif si == 1 and n_slices >= 10:
            end_taper = 0.88
        elif si == n_slices - 1:
            end_taper = 0.46 if head_cap_round else 0.58
        elif si == n_slices - 2 and n_slices >= 10:
            end_taper = 0.82 if head_cap_round else 0.92
        elif si == n_slices - 3 and head_cap_round and n_slices >= 10:
            end_taper = 0.96
        for ti, th in enumerate(ring_thetas):
            c, tv_, uv_, rv_, r = sample_frame_and_r(sf, th)
            r = max(r * end_taper, 0.002)
            p = c + (math.cos(th) * uv_ + math.sin(th) * rv_) * r
            pos_list.append(p)
            uv_list.append([map_u(th), map_v(frac)])

    # Flush rounded end poles (cap offsets kept tiny/zero so skull crown is a plump gull dome!).
    start_c, start_t, _, _, _ = sample_frame_and_r(0.0, 0.0)
    end_c, end_t, _, _, _ = sample_frame_and_r(D_S - 1.0, 0.0)
    start_pole_idx = len(pos_list)
    pos_list.append(start_c - start_t * cap_start_offset)
    uv_list.append([map_u(0.0), map_v(0.0)])
    end_pole_idx = len(pos_list)
    pos_list.append(end_c + end_t * cap_end_offset)
    uv_list.append([map_u(0.0), map_v(1.0)])

    stride = n_rings + 1
    faces = []
    for si in range(n_slices - 1):
        for ti in range(n_rings):
            a = si * stride + ti
            b = a + 1
            c = a + stride
            d = c + 1
            faces.append([a, b, c])
            faces.append([b, d, c])
    # End caps
    for ti in range(n_rings):
        faces.append([start_pole_idx, ti + 1, ti])
        base = (n_slices - 1) * stride
        faces.append([end_pole_idx, base + ti, base + ti + 1])

    pos = np.asarray(pos_list, dtype=np.float32)
    uv = np.asarray(uv_list, dtype=np.float32)
    faces = np.asarray(faces, dtype=np.int32)
    faces = ensure_outward_winding(pos, faces)
    nor = compute_vertex_normals(pos, faces)
    # Smooth seam normals across theta=0 / theta=2*pi duplicate vertices!
    for si in range(n_slices):
        a = si * stride
        b = si * stride + n_rings
        avg = norm(nor[a] + nor[b])
        nor[a] = avg
        nor[b] = avg
    joints, weights = joint_fn(pos)
    return {'pos': pos, 'nor': nor, 'uv': uv, 'faces': faces, 'joints': joints, 'weights': weights}


# ---------------------------------------------------------------------------
# Custom clean anatomical parts: hooked beak, articulated legs/webbed feet, tail fan, airfoil wings
# ---------------------------------------------------------------------------

def build_beak(
    root_pos,
    tip_pos,
    base_w,
    base_h,
    droop,
    n_len,
    n_rad,
    uv_rect,
    joint_idx,
    root_flare=True,
    pouch_depth=0.0,
    hook_start=0.0,
    flare_amp=0.10,
    gonys_amp=0.0,
    top_arch=0.0,
    cere_bump=0.0,
    cere_pos=0.18,
    straight_shaft=False,
    pouch_neck_z=None,
):
    """Build a closed sculpted bill matching drawing culmen, base depth, gape line, and tip hook."""
    root = np.asarray(root_pos, dtype=np.float64)
    tip = np.asarray(tip_pos, dtype=np.float64)
    fwd = tip - root
    length = np.linalg.norm(fwd)
    fwd /= max(length, 1e-9)
    right = np.array([1.0, 0.0, 0.0], dtype=np.float64)
    up = norm(np.cross(fwd, right))

    u0, v0, u1, v1 = uv_rect
    pos_list = []
    uv_list = []
    thetas = np.linspace(0.0, 2.0 * math.pi, n_rad + 1)

    for i in range(n_len):
        t = i / max(1, n_len - 1)
        if hook_start > 0.0:
            # Keep the culmen & gape almost straight until the final quarter, then curve sharply!
            ht = max(0.0, (t - hook_start) / max(1.0 - hook_start, 1e-4))
            y_off = top_arch * math.sin(math.pi * min(t / max(hook_start, 0.1), 1.0)) - droop * (ht ** 1.85)
        else:
            y_off = top_arch * math.sin(math.pi * t) - droop * (t ** 2.2)

        flare = (flare_amp * math.exp(-((t / 0.14) ** 2))) if root_flare else 0.0
        if pouch_depth > 0.0:
            # Pelican: long flat straight upper bill + sleek tucked gular throat pouch
            hw = 0.5 * base_w * ((1.0 - 0.68 * t) + 0.08) * (1.0 + 0.8 * flare)
            h_top = 0.48 * base_h * (1.0 - 0.56 * (t ** 1.35))
            pouch = pouch_depth * (math.sin(math.pi * (t ** 0.72)) ** 1.6)
            h_bot = 0.34 * base_h * (1.0 - 0.70 * t) + pouch
        elif straight_shaft:
            # Gull-style parallel shaft keeping depth nearly constant until the hooked last quarter!
            hs = hook_start if hook_start > 0.0 else 0.74
            if t <= hs:
                st = t / max(hs, 1e-4)
                hw = 0.5 * base_w * (1.0 - 0.42 * st) * (1.0 + flare)
                h_top = 0.52 * base_h * (1.0 - 0.18 * st) * (1.0 + 0.6 * flare)
                gonys = gonys_amp * math.exp(-((t - 0.68) / 0.16) ** 2)
                h_bot = 0.48 * base_h * (1.0 - 0.24 * st + gonys) * (1.0 + 0.5 * flare)
            else:
                ht = (t - hs) / max(1.0 - hs, 1e-4)
                hw = 0.5 * base_w * 0.58 * (1.0 - 0.82 * ht)
                h_top = 0.52 * base_h * 0.82 * (1.0 - 0.86 * (ht ** 1.25))
                h_bot = 0.48 * base_h * 0.76 * (1.0 - 0.90 * (ht ** 1.10))
        else:
            # Pigeon / heron straight wedge tapering cleanly from base to fine tip
            hw = 0.5 * base_w * ((1.0 - 0.88 * t) + 0.03) * (1.0 + flare)
            cere = cere_bump * math.exp(-((t - cere_pos) / 0.16) ** 2)
            h_top = 0.52 * base_h * (1.0 - 0.88 * (t ** 1.15)) * (1.0 + 0.6 * flare) + cere
            gonys = gonys_amp * math.exp(-((t - 0.62) / 0.15) ** 2)
            h_bot = 0.48 * base_h * (1.0 - 0.90 * (t ** 1.12) + gonys) * (1.0 + 0.5 * flare)

        if i == n_len - 1:
            hw, h_top, h_bot = (0.0020, 0.0026, 0.0014) if pouch_depth > 0 else (0.0007, 0.0010, 0.0007)
        center = root + fwd * (t * length) + up * y_off
        for j, th in enumerate(thetas):
            ct = math.cos(th)
            st = math.sin(th)
            pinch = 1.0 - 0.34 * max(0.0, ct) - (0.42 if pouch_depth > 0 else 0.20) * max(0.0, -ct)
            rx = hw * st * pinch
            z_feather = -0.003 * flare * max(0.0, ct)
            ry = h_top * ct if ct >= 0 else h_bot * ct
            p = center + fwd * z_feather + right * rx + up * ry
            if pouch_neck_z is not None and pouch_depth > 0.0 and ct < -0.05 and t < 0.42:
                # Seat the proximal gular pouch cleanly into the neck/throat so s1 (3/4) shows zero hollow gap,
                # strictly leaving the measured bill silhouette ahead of z=0.205 untouched!
                z_lim = float(pouch_neck_z)
                if p[2] < 0.198:
                    w_nf = (min(1.0, (-ct - 0.05) / 0.80) ** 0.7) * (max(0.0, 1.0 - t / 0.42) ** 1.15)
                    z_pull = min(p[2], z_lim)
                    p[2] = p[2] * (1.0 - w_nf) + z_pull * w_nf
            pos_list.append(p)
            vv = 0.5 * (1.0 - ct)
            uv_list.append([u0 + t * (u1 - u0), v0 + vv * (v1 - v0)])

    # Closed tip cap (follows final hook tangent cleanly)
    tip_idx = len(pos_list)
    tip_drop = droop * (1.16 if hook_start > 0.0 else 1.04)
    pos_list.append(root + fwd * (length + (0.0014 if pouch_depth > 0 else 0.0008)) - up * tip_drop)
    uv_list.append([u1, v0 + 0.52 * (v1 - v0)])

    stride = n_rad + 1
    faces = []
    for i in range(n_len - 1):
        for j in range(n_rad):
            a = i * stride + j
            b = a + 1
            c = a + stride
            d = c + 1
            faces.append([a, b, c])
            faces.append([b, d, c])
    base = (n_len - 1) * stride
    for j in range(n_rad):
        faces.append([tip_idx, base + j, base + j + 1])

    pos = np.asarray(pos_list, dtype=np.float32)
    uv = np.asarray(uv_list, dtype=np.float32)
    faces = ensure_outward_winding(pos, np.asarray(faces, dtype=np.int32))
    nor = compute_vertex_normals(pos, faces)
    joints = np.zeros((len(pos), 4), dtype=np.uint8)
    weights = np.zeros((len(pos), 4), dtype=np.float32)
    joints[:, 0] = joint_idx
    weights[:, 0] = 1.0
    return {'pos': pos, 'nor': nor, 'uv': uv, 'faces': faces, 'joints': joints, 'weights': weights}


def build_standing_head(sheet_path, cfg, uv_rect, n_lat, n_lon, j_body, j_head):
    """Build a silky-round standing bird head/crown/neck directly from body.png cardinal silhouettes.

    Matches front, back, and left profile crown arcs smoothly to a rounded spherical apex
    (zero barrel bevel, zero flat top, zero cone spike) and overlaps cleanly into stand_body.
    """
    figs = figures(sheet_path)
    s0, _ = figs[0]
    s2, _ = figs[2]
    s4, _ = figs[4]
    b0 = box(s0)
    b2 = box(s2)
    b4 = box(s4)
    sc = float(cfg.get('stand_height', 0.42)) / (b0[1] - b0[0])
    cx0 = 0.5 * (b0[2] + b0[3])
    cx2 = 0.5 * (b2[2] + b2[3])
    cx4 = 0.5 * (b4[2] + b4[3])
    y_bot_cut = float(cfg['stand_head_y_range'][0])
    y_top = float(cfg['stand_head_y_range'][1])
    hc = cfg.get('stand_head_cfg', {})
    beak_clamp_z = float(hc.get('beak_clamp_z', 0.148))
    beak_clamp_y = float(hc.get('beak_clamp_y', 0.392))
    brow_peak_y = float(hc.get('brow_peak_y', 0.382))
    dome_y0 = float(hc.get('dome_y0', 0.388))
    nape_clamp = hc.get('nape_clamp')
    chin_clamp = hc.get('chin_clamp')  # [y_lo, y_hi, z_lo, z_hi]: taper throat smoothly up to bill root (no shelf!)

    M = 48
    ys = np.linspace(y_bot_cut, y_top - 0.002, M)
    fz_arr = np.zeros(M)
    bz_arr = np.zeros(M)
    hw_arr = np.zeros(M)
    for i, ym in enumerate(ys):
        yy2 = int(np.clip(round(b2[1] - ym / sc), b2[0], b2[1] - 1))
        xs2 = np.flatnonzero(s2[yy2])
        if len(xs2):
            f_z = (cx2 - xs2[0]) * sc
            b_z = (cx2 - xs2[-1]) * sc
            if ym < beak_clamp_y and f_z > beak_clamp_z:
                f_z = (beak_clamp_z - 0.001) + 0.003 * math.exp(-((ym - brow_peak_y) / max(0.008, (y_top - y_bot_cut) * 0.10)) ** 2)
            if chin_clamp is not None:
                cy0, cy1, cz0, cz1 = [float(v) for v in chin_clamp]
                if ym < cy1:
                    tc = np.clip((ym - cy0) / max(cy1 - cy0, 1e-4), 0.0, 1.0)
                    tc = tc * tc * (3.0 - 2.0 * tc)
                    f_z = min(f_z, cz0 + (cz1 - cz0) * tc)
            if nape_clamp is not None:
                # Taper occipital crest plume smoothly into nape (avoid flat underside shelf).
                ny_hi, nz_lo = float(nape_clamp[0]), float(nape_clamp[1])
                if ym < ny_hi and b_z < nz_lo:
                    t_np = np.clip((ym - y_bot_cut) / max(ny_hi - y_bot_cut, 1e-4), 0.0, 1.0)
                    b_z = nz_lo - (nz_lo - b_z) * (t_np ** 1.8)
            fz_arr[i], bz_arr[i] = f_z, b_z
        elif i > 0:
            fz_arr[i], bz_arr[i] = fz_arr[i - 1], bz_arr[i - 1]
        yy0 = int(np.clip(round(b0[1] - ym / sc), b0[0], b0[1] - 1))
        xs0 = np.flatnonzero(s0[yy0])
        yy4 = int(np.clip(round(b4[1] - ym / sc), b4[0], b4[1] - 1))
        xs4 = np.flatnonzero(s4[yy4])
        w0 = 0.5 * (xs0[-1] - xs0[0]) * sc if len(xs0) else 0.0
        w4 = 0.5 * (xs4[-1] - xs4[0]) * sc if len(xs4) else w0
        hw_arr[i] = 0.5 * (w0 + w4) if (w0 > 0 and w4 > 0) else max(w0, w4)

    fz_arr = gaussian_filter1d(fz_arr, 1.3, mode='nearest')
    bz_arr = gaussian_filter1d(bz_arr, 1.3, mode='nearest')
    hw_arr = gaussian_filter1d(hw_arr, 1.4, mode='nearest')
    cz_arr = 0.5 * (fz_arr + bz_arr)
    hz_arr = np.maximum(0.5 * (fz_arr - bz_arr), 0.008)
    dome_r_z = float(np.interp(dome_y0, ys, hz_arr))
    dome_r_x = float(np.interp(dome_y0, ys, hw_arr))
    dome_cz = float(np.interp(dome_y0, ys, cz_arr))
    dome_h = y_top - dome_y0

    u_lat = np.linspace(0.0, 1.0, n_lat)
    y_vals = np.empty(n_lat)
    split = max(3, int(n_lat * 0.42))
    y_vals[:split] = np.linspace(y_bot_cut, dome_y0, split, endpoint=False)
    angs = np.linspace(0.0, math.radians(85.0), n_lat - split)
    y_vals[split:] = dome_y0 + dome_h * np.sin(angs)

    u0, v0, u1, v1 = uv_rect
    pos_list, uv_list = [], []
    # theta=0 faces +Z (front face), theta=pi/2 faces +X (left cheek/eye), theta=pi faces -Z (nape/back)
    thetas = np.linspace(0.0, 2.0 * math.pi, n_lon + 1)
    dome_power = float(hc.get('dome_power', 2.0))
    dome_xw = hc.get('dome_x_weight', None)
    for i, ym in enumerate(y_vals):
        if ym < dome_y0:
            cz = float(np.interp(ym, ys, cz_arr))
            hz = float(np.interp(ym, ys, hz_arr))
            hx = float(np.interp(ym, ys, hw_arr))
        else:
            sin_p = np.clip((ym - dome_y0) / max(dome_h, 1e-5), 0.0, 0.996)
            cos_p = math.sqrt(max(0.0, 1.0 - sin_p * sin_p))
            cos_px = (max(0.0, 1.0 - (sin_p ** dome_power)) ** (1.0 / dome_power)) if dome_power != 2.0 else cos_p
            mz = float(np.interp(ym, ys, hz_arr))
            mx = float(np.interp(ym, ys, hw_arr))
            # Match drawing crown fullness smoothly (zero flat top, zero pentagon, zero cyan rim!)
            ew = 0.66 if sin_p > 0.35 else 0.58
            exw = float(dome_xw) if dome_xw is not None else ew
            hz = max(0.004, ew * (dome_r_z * cos_p) + (1.0 - ew) * mz)
            hx = max(0.004, exw * (dome_r_x * cos_px) + (1.0 - exw) * mx)
            cz = 0.55 * dome_cz + 0.45 * float(np.interp(ym, ys, cz_arr))
        # UV v: 0 at crown top, 1 at neck base (generous space on face/eye!)
        v_frac = 1.0 - (ym - y_bot_cut) / max(y_top - y_bot_cut, 1e-5)
        for th in thetas:
            ct = math.cos(th)
            st = math.sin(th)
            brow_t = np.clip((ym - (dome_y0 - 0.5 * dome_h)) / max(1.2 * dome_h, 1e-4), 0.0, 1.0)
            brow = 1.0 - 0.08 * max(0.0, ct) * brow_t
            x = hx * st * brow
            z = cz + hz * ct
            pos_list.append([x, ym, z])
            ang_u = (th % (2.0 * math.pi)) / math.pi
            uu = ang_u if ang_u <= 1.0 else (2.0 - ang_u)
            uv_list.append([u0 + np.clip(uu, 0.0, 1.0) * (u1 - u0), v0 + np.clip(v_frac, 0.0, 1.0) * (v1 - v0)])

    # Smooth rounded crown pole vertex at exact y_top!
    top_idx = len(pos_list)
    pos_list.append([0.0, y_top, float(0.50 * dome_cz + 0.50 * cz_arr[-1])])
    uv_list.append([u0 + 0.5 * (u1 - u0), v0])

    stride = n_lon + 1
    faces = []
    for i in range(n_lat - 1):
        for j in range(n_lon):
            a = i * stride + j
            b = a + 1
            c = a + stride
            d = c + 1
            faces.append([a, b, c])
            faces.append([b, d, c])
    base = (n_lat - 1) * stride
    for j in range(n_lon):
        faces.append([top_idx, base + j, base + j + 1])

    pos = np.asarray(pos_list, dtype=np.float32)
    uv = np.asarray(uv_list, dtype=np.float32)
    faces = ensure_outward_winding(pos, np.asarray(faces, dtype=np.int32), center=np.array([0.0, 0.5 * (y_bot_cut + y_top), dome_cz]))
    nor = compute_vertex_normals(pos, faces)
    # Smooth seam normals across theta=0 / theta=2*pi duplicate vertices!
    for i in range(n_lat):
        a = i * stride
        b = i * stride + n_lon
        avg = norm(nor[a] + nor[b])
        nor[a] = avg
        nor[b] = avg
    # Smooth neck weight transition into stand_body at bottom collar!
    w_h = np.clip((pos[:, 1] - cfg['stand_neck_y'][0]) / (cfg['stand_neck_y'][1] - cfg['stand_neck_y'][0]), 0.0, 1.0)
    w_h = w_h * w_h * (3.0 - 2.0 * w_h)
    joints = np.zeros((len(pos), 4), dtype=np.uint8)
    weights = np.zeros((len(pos), 4), dtype=np.float32)
    joints[:, 0], joints[:, 1] = j_body, j_head
    weights[:, 0], weights[:, 1] = 1.0 - w_h, w_h
    return {'pos': pos, 'nor': nor, 'uv': uv, 'faces': faces, 'joints': joints, 'weights': weights}


def build_flying_head_neck(cfg, uv_rect, n_lat, n_lon, j_body, j_head):
    """Build a smooth retracted S-neck + rounded spherical crown dome for flying birds (pelican, heron).

    Avoids parallel-transport pinching caused by Z-reversals inside a single torso loft.
    Right vector is fixed to +X; fwd = cross(right, tang) smoothly faces +Z/+Y along the neck.
    """
    fc = cfg['fly_head_neck']
    spine_ctrl = np.asarray(fc['spine'], dtype=np.float64)
    rad_ctrl = np.asarray(fc['radii_xzf'], dtype=np.float64)  # per-control-pt: [hx, hz_front, hz_back]
    t_ctrl = np.linspace(0.0, 1.0, len(spine_ctrl))
    # Dense spine for smooth curvature & arc-length sampling
    dense_n = 48
    sp_d = catmull_rom(spine_ctrl, dense_n)
    t_d = np.linspace(0.0, 1.0, dense_n)
    # Use n_lat - 1 rings below the pole cap, allocating extra rings near the crown dome!
    dome_s0 = float(fc.get('dome_s0', 0.80))
    split = max(3, int(n_lat * 0.58))
    s_vals = np.empty(n_lat)
    s_vals[:split] = np.linspace(0.0, dome_s0, split, endpoint=False)
    angs = np.linspace(0.0, math.radians(80.0), n_lat - split)
    s_vals[split:] = dome_s0 + (1.0 - dome_s0) * np.sin(angs)

    centers = np.column_stack([np.interp(s_vals, t_d, sp_d[:, k]) for k in range(3)])
    tang = np.zeros_like(centers)
    tang[1:-1] = centers[2:] - centers[:-2]
    tang[0] = centers[1] - centers[0]
    tang[-1] = centers[-1] - centers[-2]
    tang = norm(tang)
    right = np.array([1.0, 0.0, 0.0], dtype=np.float64)
    # cross([1,0,0], tang) = [0, -tang_z, tang_y]: points +Z when tang is +Y!
    fwd = norm(np.cross(right[None, :], tang))

    hx_arr = np.interp(s_vals, t_ctrl, rad_ctrl[:, 0])
    hf_arr = np.interp(s_vals, t_ctrl, rad_ctrl[:, 1])
    hb_arr = np.interp(s_vals, t_ctrl, rad_ctrl[:, 2])
    # Smoothly round the crown hemisphere above dome_s0!
    crown_cos = np.ones(n_lat)
    above = s_vals > dome_s0
    if above.any():
        sp_a = np.clip((s_vals[above] - dome_s0) / max(1.0 - dome_s0, 1e-5), 0.0, 0.995)
        cp_a = np.sqrt(np.maximum(0.0, 1.0 - sp_a * sp_a))
        hx_d = float(np.interp(dome_s0, t_ctrl, rad_ctrl[:, 0]))
        hf_d = float(np.interp(dome_s0, t_ctrl, rad_ctrl[:, 1]))
        hb_d = float(np.interp(dome_s0, t_ctrl, rad_ctrl[:, 2]))
        hx_arr[above] = np.maximum(0.004, 0.72 * hx_d * cp_a + 0.28 * hx_arr[above])
        hf_arr[above] = np.maximum(0.004, 0.72 * hf_d * cp_a + 0.28 * hf_arr[above])
        hb_arr[above] = np.maximum(0.004, 0.72 * hb_d * cp_a + 0.28 * hb_arr[above])

    u0, v0, u1, v1 = uv_rect
    pos_list, uv_list = [], []
    thetas = np.linspace(0.0, 2.0 * math.pi, n_lon + 1)
    # Give upper head/eye slightly more vertical UV share than lower neck!
    for i, s in enumerate(s_vals):
        c = centers[i]
        fv = fwd[i]
        hx = hx_arr[i] * (0.94 if i == 0 else 1.0)
        hf = hf_arr[i] * (0.94 if i == 0 else 1.0)
        hb = hb_arr[i] * (0.94 if i == 0 else 1.0)
        v_frac = 1.0 - (s ** 1.35)
        for th in thetas:
            ct = math.cos(th)
            st = math.sin(th)
            hz = hf if ct >= 0.0 else hb
            pos_list.append(c + right * (hx * st) + fv * (hz * ct))
            ang_u = (th % (2.0 * math.pi)) / math.pi
            uu = ang_u if ang_u <= 1.0 else (2.0 - ang_u)
            uv_list.append([u0 + np.clip(uu, 0.0, 1.0) * (u1 - u0), v0 + np.clip(v_frac, 0.0, 1.0) * (v1 - v0)])

    top_idx = len(pos_list)
    top_pt = spine_ctrl[-1].copy()
    if 'apex' in fc:
        top_pt = np.asarray(fc['apex'], dtype=np.float64)
    pos_list.append(top_pt)
    uv_list.append([u0 + 0.5 * (u1 - u0), v0])

    stride = n_lon + 1
    faces = []
    for i in range(n_lat - 1):
        for j in range(n_lon):
            a = i * stride + j
            b = a + 1
            c = a + stride
            d = c + 1
            faces.append([a, b, c])
            faces.append([b, d, c])
    base = (n_lat - 1) * stride
    for j in range(n_lon):
        faces.append([top_idx, base + j, base + j + 1])

    pos = np.asarray(pos_list, dtype=np.float32)
    uv = np.asarray(uv_list, dtype=np.float32)
    faces = ensure_outward_winding(pos, np.asarray(faces, dtype=np.int32), center=centers[n_lat // 2])
    nor = compute_vertex_normals(pos, faces)
    for i in range(n_lat):
        a = i * stride
        b = i * stride + n_lon
        avg = norm(nor[a] + nor[b])
        nor[a] = avg
        nor[b] = avg

    ws0, ws1 = fc.get('weight_s', [0.22, 0.72])
    v_s = np.append(s_vals, 1.0)
    w_ring = np.clip((v_s - ws0) / max(ws1 - ws0, 1e-5), 0.0, 1.0)
    w_ring = w_ring * w_ring * (3.0 - 2.0 * w_ring)
    w_h = np.empty(len(pos), dtype=np.float32)
    for i in range(n_lat):
        w_h[i * stride:(i + 1) * stride] = w_ring[i]
    w_h[top_idx] = 1.0
    joints = np.zeros((len(pos), 4), dtype=np.uint8)
    weights = np.zeros((len(pos), 4), dtype=np.float32)
    joints[:, 0], joints[:, 1] = j_body, j_head
    weights[:, 0], weights[:, 1] = 1.0 - w_h, w_h
    return {'pos': pos, 'nor': nor, 'uv': uv, 'faces': faces, 'joints': joints, 'weights': weights}


def build_standing_tail_plate(cfg, uv_rect, j_body):
    """Add crisp white square tail fan beneath the folded stacked black/white primary tips."""
    u0, v0, u1, v1 = uv_rect
    # Sample bottom-back edge of stand_body chart where white tail feathers sit cleanly!
    tail_u0, tail_u1 = u0 + 0.72 * (u1 - u0), u1
    tail_v0, tail_v1 = v0 + 0.02 * (v1 - v0), v0 + 0.22 * (v1 - v0)
    # Thin horizontal white tail protruding slightly past/under primary wedge (matching body.png back/profile).
    tc = cfg['stand_tail']
    n_w, n_l = 6, 3
    pos_list, uv_list, faces = [], [], []
    for is_top in (True, False):
        base = len(pos_list)
        for il in range(n_l + 1):
            t = il / n_l
            z = tc['root_z'] + (tc['tip_z'] - tc['root_z']) * t
            y = tc['root_y'] + (tc['tip_y'] - tc['root_y']) * t
            hw = 0.5 * (tc['width_root'] + (tc['width_tip'] - tc['width_root']) * t)
            th = 0.5 * (0.011 * (1.0 - t) + 0.003 * t)
            for iw in range(n_w + 1):
                sx = (iw / n_w) * 2.0 - 1.0
                x = sx * hw
                camber = 0.0025 * (1.0 - sx * sx)
                pos_list.append([x, y + camber + (th if is_top else -th), z])
                uv_list.append([tail_u0 + abs(sx) * (tail_u1 - tail_u0), tail_v0 + t * (tail_v1 - tail_v0)])
        stride = n_w + 1
        for il in range(n_l):
            for iw in range(n_w):
                a = base + il * stride + iw
                b, c, d = a + 1, a + stride, a + stride + 1
                faces.append([a, c, b] if is_top else [a, b, c])
                faces.append([b, c, d] if is_top else [b, d, c])
    pos = np.asarray(pos_list, dtype=np.float32)
    uv = np.asarray(uv_list, dtype=np.float32)
    faces = ensure_outward_winding(pos, np.asarray(faces, dtype=np.int32))
    nor = compute_vertex_normals(pos, faces)
    joints = np.zeros((len(pos), 4), dtype=np.uint8)
    weights = np.zeros((len(pos), 4), dtype=np.float32)
    joints[:, 0] = j_body
    weights[:, 0] = 1.0
    return {'pos': pos, 'nor': nor, 'uv': uv, 'faces': faces, 'joints': joints, 'weights': weights}


def build_tube(path_pts, radii, n_rad, uv_rect, joint_idx, cap_ends=True):
    """Loft a smooth closed tube along path_pts (M, 3) with radius array (M,)."""
    pts = np.asarray(path_pts, dtype=np.float64)
    rad = np.asarray(radii, dtype=np.float64)
    tang = np.zeros_like(pts)
    tang[1:-1] = pts[2:] - pts[:-2]
    tang[0] = pts[1] - pts[0]
    tang[-1] = pts[-1] - pts[-2]
    tang = norm(tang)
    ref = np.array([1.0, 0.0, 0.0]) if abs(tang[0, 0]) < 0.8 else np.array([0.0, 0.0, 1.0])
    u0, v0, u1, v1 = uv_rect
    pos_list, uv_list = [], []
    thetas = np.linspace(0.0, 2.0 * math.pi, n_rad + 1)
    for i in range(len(pts)):
        t = tang[i]
        b = norm(np.cross(t, ref))
        n = norm(np.cross(b, t))
        ref = n
        frac = i / max(1, len(pts) - 1)
        for th in thetas:
            p = pts[i] + (math.cos(th) * n + math.sin(th) * b) * rad[i]
            pos_list.append(p)
            uv_list.append([u0 + (th / (2.0 * math.pi)) * (u1 - u0), v0 + frac * (v1 - v0)])
    stride = n_rad + 1
    faces = []
    for i in range(len(pts) - 1):
        for j in range(n_rad):
            a = i * stride + j
            b = a + 1
            c = a + stride
            d = c + 1
            faces.append([a, b, c])
            faces.append([b, d, c])
    if cap_ends:
        s_idx = len(pos_list)
        pos_list.append(pts[0])
        uv_list.append([0.5 * (u0 + u1), v0])
        e_idx = len(pos_list)
        pos_list.append(pts[-1])
        uv_list.append([0.5 * (u0 + u1), v1])
        for j in range(n_rad):
            faces.append([s_idx, j + 1, j])
            base = (len(pts) - 1) * stride
            faces.append([e_idx, base + j, base + j + 1])
    pos = np.asarray(pos_list, dtype=np.float32)
    uv = np.asarray(uv_list, dtype=np.float32)
    faces = ensure_outward_winding(pos, np.asarray(faces, dtype=np.int32))
    nor = compute_vertex_normals(pos, faces)
    joints = np.zeros((len(pos), 4), dtype=np.uint8)
    weights = np.zeros((len(pos), 4), dtype=np.float32)
    joints[:, 0] = joint_idx
    weights[:, 0] = 1.0
    return {'pos': pos, 'nor': nor, 'uv': uv, 'faces': faces, 'joints': joints, 'weights': weights}


def merge_parts(parts):
    pos, nor, uv, faces, joints, weights = [], [], [], [], [], []
    offset = 0
    for p in parts:
        pos.append(p['pos'])
        nor.append(p['nor'])
        uv.append(p['uv'])
        faces.append(p['faces'] + offset)
        joints.append(p['joints'])
        weights.append(p['weights'])
        offset += len(p['pos'])
    return {
        'pos': np.concatenate(pos, axis=0),
        'nor': np.concatenate(nor, axis=0),
        'uv': np.concatenate(uv, axis=0),
        'faces': np.concatenate(faces, axis=0),
        'joints': np.concatenate(joints, axis=0),
        'weights': np.concatenate(weights, axis=0),
    }


def build_webbed_foot(ankle, fwd_dir, up_dir, toe_len, toe_spread_deg, thick, uv_rect, joint_idx, detail='near', arched=True, webbed=True):
    """Build a 3D sculpted 3-toe foot with arched phalanges, optional scalloped webs & tiny horn claws."""
    ankle = np.asarray(ankle, dtype=np.float64)
    fwd = norm(np.asarray(fwd_dir, dtype=np.float64))
    up = norm(np.asarray(up_dir, dtype=np.float64))
    side = norm(np.cross(fwd, up))
    up = norm(np.cross(side, fwd))
    parts = []
    u0, v0, u1, v1 = uv_rect
    # Atlas bands: [0..0.24] white feathered thigh cuff, [0.26..0.68] pink leg/toes, [0.70..0.90] darker web, [0.92..1.0] dark horn claw
    toe_uv = (u0, v0 + 0.28 * (v1 - v0), u1, v0 + 0.66 * (v1 - v0))
    web_uv = (u0, v0 + 0.70 * (v1 - v0), u1, v0 + 0.90 * (v1 - v0))
    claw_uv = (u0, v0 + 0.92 * (v1 - v0), u1, v1)

    angles = [-math.radians(toe_spread_deg), 0.0, math.radians(toe_spread_deg)]
    lengths = [toe_len * 0.86, toe_len, toe_len * 0.86]
    toe_curves = []
    n_rad = 7 if detail == 'near' else 4
    arch_amp = thick * (0.95 if arched else 0.15)
    for ang, ln in zip(angles, lengths):
        d = math.cos(ang) * fwd + math.sin(ang) * side
        # 4-station 3D arched phalanx profile starting directly inside the ankle pad (zero daylight gap!)
        p0 = ankle + up * (thick * 0.55)
        p1 = ankle + d * (0.36 * ln) + up * (thick * 0.52 + arch_amp)
        p2 = ankle + d * (0.74 * ln) + up * (thick * 0.40 + 0.35 * arch_amp)
        p3 = ankle + d * ln + up * (thick * 0.18)
        toe_curves.append([p0, p1, p2, p3])
        if detail != 'far':
            parts.append(build_tube(
                [p0, p1, p2, p3],
                [thick * 0.98, thick * 0.82, thick * 0.68, thick * 0.42],
                n_rad, toe_uv, joint_idx,
            ))
            if detail == 'near' and arched:
                # Tiny downward-curved dark horn claw at each toe tip!
                c0 = p3
                c1 = p3 + d * (thick * 1.15) - up * (thick * 0.18)
                parts.append(build_tube([c0, c1], [thick * 0.36, thick * 0.10], 5, claw_uv, joint_idx))

    # Build TWO sculpted 3D double-surface concave-scalloped arched webbing bays (skip for non-webbed birds like pigeon!).
    wu0, wv0, wu1, wv1 = web_uv
    nu, nv = (4, 4) if detail == 'near' else (2, 2)
    for bay in ((0, 1) if webbed else ()):
        cA, cB = toe_curves[bay], toe_curves[bay + 1]
        pos_list, uv_list, faces = [], [], []
        for is_top in (True, False):
            base = len(pos_list)
            for iv in range(nv + 1):
                sv = iv / nv  # 0 at ankle -> 1 at scalloped trailing edge
                # Interpolate along each bounding toe curve (4 pts)
                def eval_c(cv, s):
                    sf = s * 3.0
                    k0 = min(2, int(sf))
                    f = sf - k0
                    return cv[k0] * (1.0 - f) + cv[k0 + 1] * f
                # Scallop curves inward mid-bay near the edge (sv -> 1)!
                pA = eval_c(cA, sv)
                pB = eval_c(cB, sv)
                for iu in range(nu + 1):
                    su = iu / nu  # 0 on toe A -> 1 on toe B
                    sag_back = 1.0 - 0.18 * math.sin(math.pi * su) * (sv ** 1.4)
                    p = ankle + (pA * (1.0 - su) + pB * su - ankle) * sag_back
                    # Slight concave vertical web dish between the raised arched toes!
                    web_dip = -0.32 * thick * math.sin(math.pi * su) * (0.4 + 0.6 * sv) if arched else 0.0
                    half_th = thick * (0.28 * (1.0 - 0.45 * sv)) * (1.0 - 0.35 * math.sin(math.pi * su))
                    p_off = p + up * (web_dip + (half_th if is_top else -half_th))
                    # Keep underside strictly above ground y = 0!
                    if up[1] > 0.7 and p_off[1] < 0.0:
                        p_off[1] = 0.0
                    pos_list.append(p_off)
                    uv_list.append([wu0 + su * (wu1 - wu0), wv0 + sv * (wv1 - wv0)])
            stride = nu + 1
            for iv in range(nv):
                for iu in range(nu):
                    a = base + iv * stride + iu
                    b, c, d = a + 1, a + stride, a + stride + 1
                    faces.append([a, c, b] if is_top else [a, b, c])
                    faces.append([b, c, d] if is_top else [b, d, c])
        pos = np.asarray(pos_list, dtype=np.float32)
        uv = np.asarray(uv_list, dtype=np.float32)
        faces = ensure_outward_winding(pos, np.asarray(faces, dtype=np.int32))
        nor = compute_vertex_normals(pos, faces)
        joints = np.zeros((len(pos), 4), dtype=np.uint8)
        weights = np.zeros((len(pos), 4), dtype=np.float32)
        joints[:, 0] = joint_idx
        weights[:, 0] = 1.0
        parts.append({'pos': pos, 'nor': nor, 'uv': uv, 'faces': faces, 'joints': joints, 'weights': weights})

    # Articulated hind hallux toe on standing near/mid LODs
    if detail != 'far':
        h0 = ankle + up * (thick * 0.72)
        h1 = ankle - fwd * (toe_len * 0.14) + up * (thick * 0.55)
        h2 = ankle - fwd * (toe_len * 0.28) + up * (thick * 0.20)
        parts.append(build_tube([h0, h1, h2], [thick * 0.60, thick * 0.48, thick * 0.28], 5, toe_uv, joint_idx))

    return merge_parts(parts)


def build_standing_legs(cfg, uv_rect, j_leg_l, j_leg_r, detail='near'):
    """Build articulated bird legs: sculpted feathered thigh drumstick, heel bend, tapered tarsus & gap-free ankle into 3D toes."""
    lc = cfg['stand_legs']
    parts = []
    n_rad = 9 if detail == 'near' else (6 if detail == 'mid' else 4)
    u0, v0, u1, v1 = uv_rect
    # Feathered thigh cuff band [0..0.24], subtle scaled leg flesh [0.26..0.68]
    cuff_uv = (u0, v0, u1, v0 + 0.24 * (v1 - v0))
    leg_uv = (u0, v0 + 0.26 * (v1 - v0), u1, v0 + 0.68 * (v1 - v0))
    toe_t = float(lc['toe_thick'])
    leg_r = float(lc['leg_r'])
    for side, j_idx in ((1.0, j_leg_l), (-1.0, j_leg_r)):
        hip = np.array([side * lc['hip_x'], lc['hip_y'], lc['hip_z']], dtype=np.float64)
        cuff_bot = np.array([side * lc['hip_x'], lc['cuff_y'], lc['cuff_z']], dtype=np.float64)
        heel = np.array([side * lc['heel_x'], lc['heel_y'], lc['heel_z']], dtype=np.float64)
        mid_tars = np.array([
            side * (0.35 * lc['heel_x'] + 0.65 * lc['foot_x']),
            0.50 * (lc['heel_y'] + toe_t * 0.65),
            0.46 * lc['heel_z'] + 0.54 * lc['foot_z'] + 0.0015,
        ], dtype=np.float64)
        # Overlap ankle pad directly into the toe root (p0 = toe_t * 0.55) so zero gap can ever show!
        foot_pad = np.array([side * lc['foot_x'], toe_t * 0.48, lc['foot_z']], dtype=np.float64)
        ankle_top = np.array([side * lc['foot_x'], toe_t * 1.45, lc['foot_z'] - 0.0015], dtype=np.float64)
        fwd = np.array([side * math.sin(math.radians(8.0)), 0.0, math.cos(math.radians(8.0))])
        # Plump feathered tibiotarsus thigh emerging organically out of the belly plumage down to the heel cuff!
        if detail != 'far':
            cuff_mid = 0.52 * hip + 0.48 * cuff_bot + np.array([0.0, 0.0, 0.002])
            cuff_in = hip + np.array([0.0, max(0.014, 0.65 * (lc['hip_y'] - lc['cuff_y'])), 0.006])
            parts.append(build_tube(
                [cuff_in, hip, cuff_mid, cuff_bot],
                [leg_r * 3.6, leg_r * 3.0, leg_r * 2.15, leg_r * 1.24],
                n_rad, cuff_uv, j_idx,
            ))
        # Tapered curved tarsus with real intertarsal heel bulge & continuous ankle bulb into toes!
        if detail == 'far':
            parts.append(build_tube([hip, foot_pad], [leg_r * 1.15, leg_r * 0.85], n_rad, leg_uv, j_idx))
        else:
            thigh_overlap = 0.35 * hip + 0.65 * cuff_bot
            parts.append(build_tube(
                [thigh_overlap, heel, mid_tars, ankle_top, foot_pad],
                [leg_r * 1.22, leg_r * 1.28, leg_r * 0.82, leg_r * 1.04, max(leg_r * 1.16, toe_t * 1.12)],
                n_rad, leg_uv, j_idx,
            ))
        foot = build_webbed_foot(
            [side * lc['foot_x'], 0.0, lc['foot_z']],
            fwd, [0.0, 1.0, 0.0],
            lc['toe_len'], lc['toe_spread_deg'], lc['toe_thick'],
            uv_rect, j_idx, detail=detail, arched=True, webbed=bool(cfg.get('webbed', True)),
        )
        parts.append(foot)
    return merge_parts(parts)


def build_flying_legs(cfg, uv_rect, j_legs, detail='near'):
    """Build trailing gull legs tucked backward under the tail in flight."""
    lc = cfg['fly_legs']
    parts = []
    n_rad = 7 if detail == 'near' else 5
    u0, v0, u1, v1 = uv_rect
    leg_uv = (u0, v0, u1, v0 + 0.62 * (v1 - v0))
    for side in (1.0, -1.0):
        hip = np.array([side * lc['hip_x'], lc['hip_y'], lc['hip_z']], dtype=np.float64)
        ankle = np.array([side * lc['ankle_x'], lc['ankle_y'], lc['ankle_z']], dtype=np.float64)
        parts.append(build_tube([hip, ankle], [lc['leg_r'] * 1.15, lc['leg_r'] * 0.82], n_rad, leg_uv, j_legs))
        fwd = norm([side * 0.08, -0.08, -1.0])
        foot = build_webbed_foot(
            ankle, fwd, [0.0, 1.0, -0.08],
            lc['toe_len'], 22.0, lc['toe_thick'],
            uv_rect, j_legs, detail=detail if detail != 'near' else 'mid', webbed=bool(cfg.get('webbed', True)),
        )
        parts.append(foot)
    return merge_parts(parts)


def build_tail_fan(cfg, uv_rect, j_tail, n_w=8, n_l=4):
    """Build a crisp slightly-fanned horizontal airfoil tail blade (top + bottom painted separately)."""
    tc = cfg['fly_tail']
    root_z, tip_z = tc['root_z'], tc['tip_z']
    root_y, tip_y = tc['root_y'], tc['tip_y']
    hw_root, hw_tip = 0.5 * tc['width_root'], 0.5 * tc['width_tip']
    thick_root, thick_tip = tc['thick_root'], tc['thick_tip']
    u0, v0, u1, v1 = uv_rect
    vmid = 0.5 * (v0 + v1)

    pos_list, uv_list, faces = [], [], []
    # Top (dorsal) and bottom (ventral) sheets with rounded airfoil thickness tapering rearward.
    for is_top in (True, False):
        base = len(pos_list)
        va, vb = (v0, vmid - 0.01) if is_top else (vmid + 0.01, v1)
        for il in range(n_l + 1):
            t = il / n_l  # 0 at root -> 1 at tip
            z = root_z + (tip_z - root_z) * t
            y = root_y + (tip_y - root_y) * t
            hw = hw_root + (hw_tip - hw_root) * t
            # Foil thickness tapers cleanly to thin edge at trailing tip.
            th = (thick_root * (1.0 - t) + thick_tip * t) * 0.5
            # Slight fan curve along trailing edge.
            for iw in range(n_w + 1):
                s = iw / n_w  # 0 -> 1 across width
                sx = (s * 2.0 - 1.0)
                x = sx * hw
                # Slight feather tip arc backward at center.
                z_arc = z - 0.008 * (t ** 1.5) * (1.0 - sx * sx)
                camber = 0.003 * (1.0 - sx * sx)
                edge_taper = max(0.25, math.sqrt(max(0.0, 1.0 - 0.85 * sx * sx)))
                yy = y + camber + (th * edge_taper if is_top else -th * edge_taper)
                pos_list.append([x, yy, z_arc])
                uv_list.append([u0 + s * (u1 - u0), va + t * (vb - va)])
        stride = n_w + 1
        for il in range(n_l):
            for iw in range(n_w):
                a = base + il * stride + iw
                b = a + 1
                c = a + stride
                d = c + 1
                if is_top:
                    faces.append([a, c, b])
                    faces.append([b, c, d])
                else:
                    faces.append([a, b, c])
                    faces.append([b, d, c])
    pos = np.asarray(pos_list, dtype=np.float32)
    uv = np.asarray(uv_list, dtype=np.float32)
    faces = np.asarray(faces, dtype=np.int32)
    faces = ensure_outward_winding(pos, faces)
    nor = compute_vertex_normals(pos, faces)
    joints = np.zeros((len(pos), 4), dtype=np.uint8)
    weights = np.zeros((len(pos), 4), dtype=np.float32)
    joints[:, 0] = j_tail
    weights[:, 0] = 1.0
    return {'pos': pos, 'nor': nor, 'uv': uv, 'faces': faces, 'joints': joints, 'weights': weights}


def naca_half_thickness(s):
    """Smooth rounded-leading-edge airfoil half-thickness at chord fraction s in [0, 1]."""
    s = np.clip(s, 0.0, 1.0)
    return 5.0 * (0.2969 * np.sqrt(s) - 0.1260 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4)


def segment_wing_sheet(path):
    """Extract aligned dorsal (left half) and ventral (right half) RGBA wing crops."""
    img = np.asarray(Image.open(path).convert('RGB'))
    mid = img.shape[1] // 2
    halves = []
    for k, crop in enumerate((img[:, :mid], img[:, mid:])):
        # Right half (ventral) has root on the right, tip on the left -> flip horizontally to align!
        if k == 1:
            crop = crop[:, ::-1, :]
        rgb_clean, bg_share = moved(crop, [0, 0, 0], sure=36.0, soft=3)
        alpha = np.clip(1.0 - bg_share, 0.0, 1.0)
        alpha = np.clip((alpha - 0.14) / 0.86, 0.0, 1.0)
        raw_mask = alpha > 0.35
        # Also kill any trapped chroma-blue slivers inside deep slotted primary feather notches
        # without punching holes in cool slate-blue feathers (e.g., great blue heron).
        bg_c = np.median(np.concatenate([crop[:4].reshape(-1, 3), crop[-4:].reshape(-1, 3)]), axis=0)
        cf = crop.astype('f4')
        trapped_blue = clash(crop, bg_c) | (((cf[..., 2] - np.maximum(cf[..., 0], cf[..., 1])) > 60.0) & (cf[..., 2] > 120.0))
        raw_mask = raw_mask & ~trapped_blue
        alpha = np.where(trapped_blue, 0.0, alpha)
        lbl, n = label(raw_mask)
        if not n:
            raise RuntimeError(f'Wing panel {k} in {path} is empty')
        keep = 1 + int(np.argmax(np.bincount(lbl.ravel())[1:]))
        mask = binary_fill_holes(lbl == keep) & ~trapped_blue
        near_main = binary_dilation(mask, iterations=1) & ~trapped_blue
        alpha = np.where(near_main, alpha, 0.0)
        inner = (distance_transform_edt(mask) > 3.0) & ~binary_dilation(trapped_blue, iterations=1)
        if not inner.any():
            inner = mask
        idx = distance_transform_edt(~inner, return_distances=False, return_indices=True)
        rgb_dilated = rgb_clean[idx[0], idx[1]]
        r, g, b = rgb_dilated[..., 0].astype('f4'), rgb_dilated[..., 1].astype('f4'), rgb_dilated[..., 2].astype('f4')
        edge_zone = distance_transform_edt(mask) < 6.0
        b = np.where(edge_zone, np.minimum(b, np.maximum(r, g) + 4.0), b)
        rgb_dilated = np.stack([r, g, b], axis=-1).clip(0, 255).astype(np.uint8)
        halves.append((rgb_dilated, (alpha * 255.0).round().clip(0, 255).astype(np.uint8), mask))
    # Shared bounding box over the dorsal mask so top and bottom feather outlines register 1:1.
    ys, xs = np.where(halves[0][2])
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    # Trim the tiny sharp vertical root spike on wing.png if root chord is much shorter than 10% inward.
    col_h = halves[0][2][y0:y1, x0:x1].sum(axis=0)
    full_h = np.percentile(col_h, 90)
    trim = 0
    while trim < len(col_h) // 6 and col_h[trim] < 0.55 * full_h:
        trim += 1
    x0 += trim
    return halves, (x0, y0, x1, y1)


def build_wing(side, cfg, wing_masks, wing_bbox, uv_top, uv_bot, j_sh, j_el, j_wr, n_span, n_chord):
    """Build one closed airfoil-section cambered wing with alpha-cutout trailing feathers and 3 joints.

    side = +1 for left wing (+X in glTF when bird faces +Z), -1 for right wing (-X).
    """
    wc = cfg['wing']
    top_mask = wing_masks[0][2]
    x0, y0, x1, y1 = wing_bbox
    pw = max(1, x1 - x0)
    ph = max(1, y1 - y0)

    # Measure leading & trailing edge y per column from dorsal mask.
    cols = np.linspace(0, pw - 1, n_span + 1)
    lead_y = np.zeros(n_span + 1)
    trail_y = np.zeros(n_span + 1)
    for i, cf in enumerate(cols):
        xx = int(np.clip(round(x0 + cf), x0, x1 - 1))
        ys = np.flatnonzero(top_mask[y0:y1, xx])
        if len(ys) == 0:
            lead_y[i] = lead_y[i - 1] if i > 0 else 0.5 * ph
            trail_y[i] = trail_y[i - 1] if i > 0 else 0.5 * ph + 2
        else:
            # Pad mesh boundary slightly past feather tips so alpha-mask cutout draws crisp scallops!
            lead_y[i] = max(0.0, float(ys[0]) - 2.0)
            trail_y[i] = min(float(ph - 1), float(ys[-1]) + 3.0)
    # Smooth leading edge curve; keep trailing envelope wide enough to contain every scalloped tip.
    lead_y = gaussian_filter1d(lead_y, 0.9 if n_span > 10 else 0.5, mode='nearest')
    trail_y = np.maximum(trail_y, gaussian_filter1d(trail_y, 0.8 if n_span > 10 else 0.5, mode='nearest'))

    span_len = wc['span_each']
    root_x = wc['root_x']
    root_y = wc['root_y']
    root_z = wc['root_z']
    chord_scale = span_len / pw
    lead_ref = lead_y[0]

    # Joint X positions in span fraction (shoulder -> elbow -> wrist).
    el_f = wc['elbow_frac']
    wr_f = wc['wrist_frac']

    def rest_arch(sf):
        """Natural gentle seagull M-wing dihedral arch at rest/glide."""
        # Slight upward rise from shoulder to wrist, slight graceful droop out to primary tips.
        rise = wc['dihedral_rise'] * math.sin(min(sf / wr_f, 1.0) * math.pi * 0.5) if sf <= wr_f else (
            wc['dihedral_rise'] - wc['tip_droop'] * ((sf - wr_f) / max(1e-5, 1.0 - wr_f)) ** 1.35
        )
        return rise

    def wing_weights(sf):
        # Smoothly blend across shoulder (0..el_f), elbow (el_f..wr_f), wrist (wr_f..1).
        b_el = 0.08
        b_wr = 0.09
        w_el = np.clip((sf - (el_f - b_el)) / (2.0 * b_el), 0.0, 1.0)
        w_el = w_el * w_el * (3.0 - 2.0 * w_el)
        w_wr = np.clip((sf - (wr_f - b_wr)) / (2.0 * b_wr), 0.0, 1.0)
        w_wr = w_wr * w_wr * (3.0 - 2.0 * w_wr)
        if sf <= wr_f:
            return [j_sh, j_el, 0, 0], [1.0 - w_el, w_el, 0.0, 0.0]
        else:
            return [j_el, j_wr, 0, 0], [1.0 - w_wr, w_wr, 0.0, 0.0]

    pos_list, uv_list, j_list, w_list, faces = [], [], [], [], []
    # Chord spacing denser near leading edge (where airfoil curves steeply!).
    s_chord = np.linspace(0.0, 1.0, n_chord + 1) ** 1.35

    for is_top in (True, False):
        base = len(pos_list)
        u0, v0, u1, v1 = uv_top if is_top else uv_bot
        for i in range(n_span + 1):
            sf = i / n_span
            x = side * (root_x + sf * span_len)
            z_lead = root_z - (lead_y[i] - lead_ref) * chord_scale + wc['sweep_z'] * sf
            z_trail = root_z - (trail_y[i] - lead_ref) * chord_scale + wc['sweep_z'] * sf
            chord = max(0.008, abs(z_lead - z_trail))
            # Wing airfoil thickness: visibly rounded at the front (ZERO flat board!), tapers smoothly to tip!
            max_thick = chord * wc['thick_ratio'] * (1.0 - 0.55 * (sf ** 1.1))
            y_base = root_y + rest_arch(sf)
            jj, ww = wing_weights(sf)
            for j, sc in enumerate(s_chord):
                z = z_lead * (1.0 - sc) + z_trail * sc
                # Subtle positive aerodynamic camber (arched upper surface, gently concave underwing).
                camber = chord * wc['camber'] * math.sin(math.pi * sc) * (1.0 - 0.45 * sf)
                half_t = naca_half_thickness(sc) * max_thick
                # Keep minimal separation near trailing feather scallops so normals never flip.
                half_t = max(half_t, 0.0014 * (1.0 - 0.5 * sf))
                # Leading-edge vertices (sc==0) meet cleanly at the rounded front seam!
                if sc == 0.0:
                    half_t = 0.0
                y = y_base + camber + (half_t if is_top else -half_t)
                pos_list.append([x, y, z])
                # Map exact sheet UVs from image bbox!
                yy_px = lead_y[i] * (1.0 - sc) + trail_y[i] * sc
                u_norm = sf
                v_norm = np.clip(yy_px / max(1.0, ph - 1.0), 0.0, 1.0)
                uv_list.append([u0 + u_norm * (u1 - u0), v0 + v_norm * (v1 - v0)])
                j_list.append(jj)
                w_list.append(ww)
        stride = n_chord + 1
        for i in range(n_span):
            for j in range(n_chord):
                a = base + i * stride + j
                b = a + 1
                c = a + stride
                d = c + 1
                # Ensure dorsal faces +Y and ventral faces -Y regardless of side mirroring!
                if (is_top and side > 0) or (not is_top and side < 0):
                    faces.append([a, b, c])
                    faces.append([b, d, c])
                else:
                    faces.append([a, c, b])
                    faces.append([b, c, d])

    pos = np.asarray(pos_list, dtype=np.float32)
    uv = np.asarray(uv_list, dtype=np.float32)
    faces = np.asarray(faces, dtype=np.int32)
    nor = compute_vertex_normals(pos, faces)
    # Double check dorsal/ventral normal sign explicitly (leading edge sc==0 smoothed across both!).
    half_verts = (n_span + 1) * (n_chord + 1)
    if nor[:half_verts, 1].mean() < 0:
        faces = faces[:, ::-1].copy()
        nor = compute_vertex_normals(pos, faces)
    # Smooth leading-edge normal wrap between dorsal and ventral rows (sc == 0)!
    stride = n_chord + 1
    for i in range(n_span + 1):
        a = i * stride
        b = half_verts + i * stride
        # Leading edge faces forward (+Z)!
        avg = norm(nor[a] + nor[b] + np.array([0.0, 0.0, 0.85], dtype=np.float32))
        nor[a] = avg
        nor[b] = avg
    joints = np.asarray(j_list, dtype=np.uint8)
    weights = np.asarray(w_list, dtype=np.float32)
    return {'pos': pos, 'nor': nor, 'uv': uv, 'faces': faces, 'joints': joints, 'weights': weights}


# ---------------------------------------------------------------------------
# Atlas texture baking (1 x 512x512 RGBA WebP shared across both forms & all LODs!)
# ---------------------------------------------------------------------------

def render_zbuffer(pos, faces, way, right, up, scale, cx, cy, size):
    """Fast CPU orthographic z-buffer for view occlusion testing (returns depth HxW)."""
    h, w = size
    zbuf = np.full((h, w), -1e9, dtype=np.float32)
    sx = cx + pos @ right * scale
    sy = cy - pos @ up * scale
    sz = pos @ way
    # Rasterize triangle bboxes (vectorized per triangle, fast for ~1-2k tris!).
    for f in faces:
        x0, x1, x2 = sx[f[0]], sx[f[1]], sx[f[2]]
        y0, y1, y2 = sy[f[0]], sy[f[1]], sy[f[2]]
        z0, z1, z2 = sz[f[0]], sz[f[1]], sz[f[2]]
        denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(denom) < 1e-6:
            continue
        bx0 = max(0, int(math.floor(min(x0, x1, x2))))
        bx1 = min(w - 1, int(math.ceil(max(x0, x1, x2))))
        by0 = max(0, int(math.floor(min(y0, y1, y2))))
        by1 = min(h - 1, int(math.ceil(max(y0, y1, y2))))
        if bx1 < bx0 or by1 < by0:
            continue
        yy, xx = np.mgrid[by0:by1 + 1, bx0:bx1 + 1]
        w0 = ((y1 - y2) * (xx - x2) + (x2 - x1) * (yy - y2)) / denom
        w1 = ((y2 - y0) * (xx - x2) + (x0 - x2) * (yy - y2)) / denom
        w2 = 1.0 - w0 - w1
        inside = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
        if not inside.any():
            continue
        zz = w0 * z0 + w1 * z1 + w2 * z2
        sub = zbuf[by0:by1 + 1, bx0:bx1 + 1]
        hit = inside & (zz > sub)
        sub[hit] = zz[hit]
    return zbuf


def fit_orthographic_views(full_pos, full_faces, sheet_path, use_views=(0, 1, 2, 3, 4, 5, 6, 7)):
    """Align each of the 8 drawing views of sheet_path to the 3D mesh via bounding-box + IoU search."""
    figs = figures(sheet_path)
    out = []
    # Pre-clean each panel's RGB against blue backdrop, strictly stripping enclosed blue gaps (between legs/feet)!
    cleaned = []
    for s, raw in figs:
        raw_u8 = raw.clip(0, 255).astype(np.uint8)
        rgb_u8, bg = moved(raw_u8, [0, 0, 0], sure=32.0, soft=2)
        bg_color = np.median(np.concatenate([raw_u8[:4].reshape(-1, 3), raw_u8[-4:].reshape(-1, 3)]), axis=0)
        is_blue = clash(raw_u8, bg_color)
        mask = (bg < 0.5) & ~is_blue
        lbl, n = label(mask)
        if n > 0:
            sizes = np.bincount(lbl.ravel())
            sizes[0] = 0
            max_sz = sizes.max()
            mask = (sizes[lbl] >= max(20, int(0.01 * max_sz)))
        inner = distance_transform_edt(mask) > 1.8
        if not inner.any():
            inner = mask
        idx = distance_transform_edt(~inner, return_distances=False, return_indices=True)
        rgb_dil = rgb_u8[idx[0], idx[1]].astype(np.float32)
        rr, gg, bb = rgb_dil[..., 0], rgb_dil[..., 1], rgb_dil[..., 2]
        rim = ~inner
        bb = np.where(rim, np.minimum(bb, np.maximum(rr, gg) + 8.0), bb)
        rgb_dil = np.stack([rr, gg, bb], axis=-1)
        cleaned.append((mask, rgb_dil))

    # Measure one unified vertical scale from front/side/back/right views!
    heights = [box(cleaned[k][0])[1] - box(cleaned[k][0])[0] for k in (0, 2, 6)]
    p_h = max(1e-5, float(np.ptp(full_pos[:, 1])))
    base_scale = float(np.median(heights)) / p_h

    # Subsample mesh points for super-fast IoU fitting.
    rng = np.random.default_rng(7)
    # Sample points inside triangles too so legs/beak silhouette fill solidly!
    tri = full_pos[full_faces]
    pts = [full_pos]
    for _ in range(3):
        r1 = rng.random((len(tri), 1))
        r2 = rng.random((len(tri), 1))
        sq = np.sqrt(r1)
        pts.append((1 - sq) * tri[:, 0] + sq * (1 - r2) * tri[:, 1] + sq * r2 * tri[:, 2])
    cloud = np.concatenate(pts, axis=0)
    y_top = float(full_pos[:, 1].max())
    y_bot = float(full_pos[:, 1].min())

    # Refine global scale across cardinal views (0, 2, 6).
    best_s = base_scale
    def score_view(k, scale, cx, cy):
        mask, _ = cleaned[k]
        h, w = mask.shape
        a = k * math.pi / 4.0
        right = np.array([math.cos(a), 0.0, -math.sin(a)])
        up = np.array([0.0, 1.0, 0.0])
        x = np.floor((cx + cloud @ right * scale) / 2.0).astype(int)
        y = np.floor((cy - cloud @ up * scale) / 2.0).astype(int)
        ok = (x >= 0) & (x < w // 2) & (y >= 0) & (y < h // 2)
        occ = np.zeros((h // 2, w // 2), dtype=bool)
        occ[y[ok], x[ok]] = True
        dm = mask[::2, ::2]
        inter = (occ & dm).sum()
        union = (occ | dm).sum()
        return inter / max(union, 1)

    for k_try in np.linspace(0.92, 1.06, 8):
        sc = base_scale * k_try
        tot = 0.0
        for k in (0, 2, 6):
            mask, _ = cleaned[k]
            b = box(mask)
            a = k * math.pi / 4.0
            right = np.array([math.cos(a), 0.0, -math.sin(a)])
            u = cloud @ right
            cx = 0.5 * (b[2] + b[3]) - 0.5 * (u.min() + u.max()) * sc
            cy = b[0] + y_top * sc
            tot += score_view(k, sc, cx, cy)
        if k_try == 0.92 or tot > best_tot:
            best_tot = tot
            best_s = sc

    # Per-view center fit & z-buffer
    for k in range(8):
        mask, rgb_dil = cleaned[k]
        h, w = mask.shape
        a = k * math.pi / 4.0
        way = np.array([math.sin(a), 0.0, math.cos(a)])
        right = np.array([math.cos(a), 0.0, -math.sin(a)])
        up = np.array([0.0, 1.0, 0.0])
        b = box(mask)
        u = cloud @ right
        cx0 = 0.5 * (b[2] + b[3]) - 0.5 * (u.min() + u.max()) * best_s
        cy0 = b[0] + y_top * best_s
        best = (-1.0, cx0, cy0)
        for dy in range(-8, 9, 2):
            for dx in range(-8, 9, 2):
                v = score_view(k, best_s, cx0 + dx, cy0 + dy)
                if v > best[0]:
                    best = (v, cx0 + dx, cy0 + dy)
        _, cx, cy = best
        # Fine 1-px polish
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                v = score_view(k, best_s, cx + dx, cy + dy)
                if v > best[0]:
                    best = (v, cx + dx, cy + dy)
        iou, cx, cy = best
        zbuf = render_zbuffer(full_pos, full_faces, way, right, up, best_s, cx, cy, (h, w))
        out.append({
            'k': k, 'way': way, 'right': right, 'up': up,
            'scale': best_s, 'cx': cx, 'cy': cy, 'iou': iou,
            'mask': mask, 'rgb': rgb_dil, 'zbuf': zbuf,
        })
    return out


def bake_body_chart(atlas_rgb, atlas_alpha, body_part, views, uv_rect, atlas_size=512, side_only=True, white_balance=True, head_y_min=None, is_head_chart=False, is_stand_body=False, is_fly_body=False, cfg=None, hb_override=None):
    """Rasterize 3D positions & normals of body_part into uv_rect and paint from fitted 8 views.

    When side_only=True (half-symmetric unwrap), use only views 0,1,2,3,4 (front -> left -> back)
    so left and right profiles NEVER average slightly offset eyes into a ghost double eye!
    """
    x0 = int(round(uv_rect[0] * atlas_size))
    y0 = int(round(uv_rect[1] * atlas_size))
    x1 = int(round(uv_rect[2] * atlas_size))
    y1 = int(round(uv_rect[3] * atlas_size))
    cw, ch = x1 - x0, y1 - y0
    P = np.full((ch, cw, 3), np.nan, dtype=np.float32)
    N = np.zeros((ch, cw, 3), dtype=np.float32)

    uv = body_part['uv']
    pos = body_part['pos']
    nor = body_part['nor']
    faces = body_part['faces']
    for f in faces:
        u = uv[f] * atlas_size - 0.5
        ux = u[:, 0] - x0
        uy = u[:, 1] - y0
        denom = (uy[1] - uy[2]) * (ux[0] - ux[2]) + (ux[2] - ux[1]) * (uy[0] - uy[2])
        if abs(denom) < 1e-6:
            continue
        bx0 = max(0, int(math.floor(ux.min() - 1)))
        bx1 = min(cw - 1, int(math.ceil(ux.max() + 1)))
        by0 = max(0, int(math.floor(uy.min() - 1)))
        by1 = min(ch - 1, int(math.ceil(uy.max() + 1)))
        if bx1 < bx0 or by1 < by0:
            continue
        yy, xx = np.mgrid[by0:by1 + 1, bx0:bx1 + 1]
        w0 = ((uy[1] - uy[2]) * (xx - ux[2]) + (ux[2] - ux[1]) * (yy - uy[2])) / denom
        w1 = ((uy[2] - uy[0]) * (xx - ux[2]) + (ux[0] - ux[2]) * (yy - uy[2])) / denom
        w2 = 1.0 - w0 - w1
        hit = (w0 >= -0.05) & (w1 >= -0.05) & (w2 >= -0.05)
        if not hit.any():
            continue
        pp = w0[hit, None] * pos[f[0]] + w1[hit, None] * pos[f[1]] + w2[hit, None] * pos[f[2]]
        nn = w0[hit, None] * nor[f[0]] + w1[hit, None] * nor[f[1]] + w2[hit, None] * nor[f[2]]
        # Prefer +X half when half-symmetric!
        if side_only:
            neg = pp[:, 0] < -1e-4
            if neg.all():
                continue
            valid = ~neg
            if not valid.all():
                ys_h, xs_h = np.where(hit)
                ys_h, xs_h = ys_h[valid], xs_h[valid]
                P[by0 + ys_h, bx0 + xs_h] = pp[valid]
                N[by0 + ys_h, bx0 + xs_h] = nn[valid]
                continue
        P[by0:by1 + 1, bx0:bx1 + 1][hit] = pp
        N[by0:by1 + 1, bx0:bx1 + 1][hit] = nn

    # Normalize & fill tiny boundary UV slivers via nearest valid pixel.
    valid = ~np.isnan(P[..., 0])
    if not valid.any():
        return
    near = distance_transform_edt(~valid, return_distances=False, return_indices=True)
    P = P[near[0], near[1]]
    N = norm(N[near[0], near[1]])

    use = [views[k] for k in ((0, 1, 2, 3, 4) if side_only else range(8))]

    # Optional white-plumage luminance balance so views blend seamlessly without dark seams.
    gains = np.ones(len(use), dtype=np.float32)
    if white_balance:
        meds = []
        for v in use:
            lum = v['rgb'][v['mask']].mean(-1)
            bright = lum[lum > np.percentile(lum, 70)]
            meds.append(float(np.median(bright)) if len(bright) else 200.0)
        target = float(np.max(meds))
        for i, m in enumerate(meds):
            gains[i] = np.clip(target / max(m, 40.0), 0.90, 1.18)

    acc_col = np.zeros((ch, cw, 3), dtype=np.float64)
    acc_w = np.zeros((ch, cw, 1), dtype=np.float64)

    for vi, v in enumerate(use):
        ndv = np.einsum('hwc,c->hw', N, v['way'])
        # Project into view pixels
        px = v['cx'] + np.einsum('hwc,c->hw', P, v['right']) * v['scale']
        py = v['cy'] - np.einsum('hwc,c->hw', P, v['up']) * v['scale']
        pz = np.einsum('hwc,c->hw', P, v['way'])
        h, w = v['mask'].shape
        ix = np.clip(np.round(px).astype(int), 0, w - 1)
        iy = np.clip(np.round(py).astype(int), 0, h - 1)
        in_bounds = (px >= 0) & (px < w - 1) & (py >= 0) & (py < h - 1)
        in_mask = v['mask'][iy, ix]
        # Occlusion tolerance (0.018 m allows gentle smoothing offset without picking hidden side!).
        vis = pz >= (v['zbuf'][iy, ix] - 0.018)
        # Bilinear sample from cleaned view image.
        x_f = np.clip(px, 0.0, w - 1.001)
        y_f = np.clip(py, 0.0, h - 1.001)
        x_lo = x_f.astype(int)
        y_lo = y_f.astype(int)
        fx = (x_f - x_lo)[..., None]
        fy = (y_f - y_lo)[..., None]
        rgb = v['rgb']
        hb = hb_override if hb_override is not None else (cfg or {}).get('head_bake', {})
        # On the dedicated head chart, scrub ANY remnant of the drawn beak/mouth/cere & replace with clean face feathers!
        if is_head_chart:
            h_v, w_v = v['mask'].shape
            yy_v, xx_v = np.mgrid[0:h_v, 0:w_v]
            y_m_v = (v['cy'] - yy_v) / v['scale']
            by_lo, by_hi = hb.get('beak_y_range', [0.340, 0.402])
            if v['k'] == 2:
                z_m_v = (v['cx'] - xx_v) / v['scale']
                if 'beak_cut_line' in hb:
                    pts_l = np.asarray(hb['beak_cut_line'], dtype=np.float64)
                    bz_cut_arr = np.interp(y_m_v, pts_l[:, 0], pts_l[:, 1])
                    beak_zone = (z_m_v > bz_cut_arr) & (y_m_v > by_lo) & (y_m_v < by_hi) & v['mask']
                    beak_zone = binary_dilation(beak_zone, iterations=int(hb.get('beak_dilate_iter', 1))) & (z_m_v > bz_cut_arr - 0.004) & v['mask']
                else:
                    bz_cut = float(hb.get('beak_z_cut', 0.144))
                    beak_zone = (z_m_v > bz_cut) & (y_m_v > by_lo) & (y_m_v < by_hi) & v['mask']
                    beak_zone = binary_dilation(beak_zone, iterations=int(hb.get('beak_dilate_iter', 3))) & (z_m_v > bz_cut - 0.005) & v['mask']
                if 'gape_zone' in hb:
                    gz, gylo, gyhi = hb['gape_zone']
                    beak_zone |= (z_m_v > gz) & (y_m_v > gylo) & (y_m_v < gyhi) & (rgb.mean(-1) < 195) & v['mask']
                if 'eye_keep_box' in hb:
                    ey0, ey1, ez0, ez1 = hb['eye_keep_box']
                    beak_zone &= ~((y_m_v >= ey0) & (y_m_v <= ey1) & (z_m_v >= ez0) & (z_m_v <= ez1))
            elif v['k'] in (0, 1):
                if hb.get('beak_mode', 'yellow_bill') == 'z_front':
                    x_m_v = (xx_v - v['cx']) / v['scale']
                    bw = float(hb.get('front_beak_hw', 0.015))
                    beak_zone = (np.abs(x_m_v) < bw) & (y_m_v > by_lo) & (y_m_v < by_hi) & v['mask']
                    beak_zone = binary_dilation(beak_zone, iterations=2) & v['mask']
                else:
                    beak_col = (rgb[..., 0] > 145) & ((rgb[..., 0] - rgb[..., 2]) > 35.0) & (y_m_v > by_lo) & (y_m_v < by_hi)
                    beak_zone = binary_dilation(beak_col, iterations=4) & v['mask']
            else:
                beak_zone = np.zeros_like(v['mask'])
            if hb.get('beak_mode', 'yellow_bill') == 'z_front':
                good_face = v['mask'] & ~beak_zone & (y_m_v > by_lo - 0.015) & (y_m_v < by_hi + 0.025)
            else:
                good_face = v['mask'] & ~beak_zone & (rgb.mean(-1) > 155)
            if beak_zone.any() and good_face.any():
                rgb = rgb.copy()
                nn_f = distance_transform_edt(~good_face, return_distances=False, return_indices=True)
                rgb[beak_zone] = rgb[nn_f[0][beak_zone], nn_f[1][beak_zone]]
    # On fly_body, suppress any stray bright white cere / drawn beak painted right on front face around our custom beak!
        if is_fly_body and hb.get('beak_mode') == 'z_front':
            fz_b = float(hb.get('fly_beak_z_cut', 0.144))
            fy_b0, fy_b1 = hb.get('fly_beak_y_range', [0.175, 0.220])
            if v['k'] == 2:
                h_v, w_v = v['mask'].shape
                yy_v, xx_v = np.mgrid[0:h_v, 0:w_v]
                z_m_v = (v['cx'] - xx_v) / v['scale']
                y_m_v = (v['cy'] - yy_v) / v['scale']
                fbz = (z_m_v > fz_b) & (y_m_v > fy_b0) & (y_m_v < fy_b1) & v['mask']
                fgf = v['mask'] & ~fbz & (y_m_v > fy_b0) & (y_m_v < fy_b1 + 0.025)
                if fbz.any() and fgf.any():
                    rgb = rgb.copy()
                    nn_fb = distance_transform_edt(~fgf, return_distances=False, return_indices=True)
                    rgb[fbz] = rgb[nn_fb[0][fbz], nn_fb[1][fbz]]
            elif v['k'] == 0:
                h_v, w_v = v['mask'].shape
                yy_v, xx_v = np.mgrid[0:h_v, 0:w_v]
                x_m_v = (xx_v - v['cx']) / v['scale']
                y_m_v = (v['cy'] - yy_v) / v['scale']
                fbz = (np.abs(x_m_v) < 0.015) & (y_m_v > fy_b0) & (y_m_v < fy_b1) & v['mask']
                fgf = v['mask'] & ~fbz & (y_m_v > fy_b0 - 0.01) & (y_m_v < fy_b1 + 0.02)
                if fbz.any() and fgf.any():
                    rgb = rgb.copy()
                    nn_fb = distance_transform_edt(~fgf, return_distances=False, return_indices=True)
                    rgb[fbz] = rgb[nn_fb[0][fbz], nn_fb[1][fbz]]
        c = (
            rgb[y_lo, x_lo] * (1 - fx) * (1 - fy)
            + rgb[y_lo, x_lo + 1] * fx * (1 - fy)
            + rgb[y_lo + 1, x_lo] * (1 - fx) * fy
            + rgb[y_lo + 1, x_lo + 1] * fx * fy
        )
        c_max_rg = np.maximum(c[..., 0], c[..., 1])
        not_blue = (c[..., 2] - c_max_rg) < 22.0
        if hb.get('preserve_yellow_eye', False):
            not_beak = np.ones_like(not_blue)
        else:
            beak_px = (c[..., 0] > 150) & (c[..., 1] > 85) & ((c[..., 0] - c[..., 2]) > 42.0)
            eye_z = float(hb.get('eye_preserve_z', 0.136))
            not_beak = ~(beak_px & (P[..., 2] > eye_z)) if is_head_chart else ~beak_px
        if hb.get('skip_leg_reject', False):
            # Still block bright coral-pink tucked foot pixels on the rear ventral FLYING belly (never touches purple chest!).
            if is_fly_body and 'fly_pink_reject_z' in hb:
                fz = float(hb['fly_pink_reject_z'])
                fy_r = float(hb.get('fly_pink_reject_y', 0.11))
                not_pink_leg = ~((P[..., 2] < fz) & (P[..., 1] < fy_r) & (c[..., 0] > 140) & ((c[..., 0] - c[..., 1]) > 26.0))
            else:
                not_pink_leg = np.ones_like(not_blue)
        else:
            not_pink_leg = ~((P[..., 1] < 0.22) & (c[..., 0] > 125) & ((c[..., 0] - c[..., 1]) > 16.0) & (c[..., 2] > 75))
            if is_fly_body and not hb.get('skip_mauve_reject', False):
                mauve = (P[..., 2] < -0.02) & (P[..., 1] < 0.19) & ((c[..., 0] - c[..., 1]) > 7.0) & ((c[..., 2] - c[..., 1]) > 2.0) & (c.mean(-1) < 205)
                not_pink_leg = not_pink_leg & ~mauve
        wt = np.where((ndv > 0.14) & in_bounds & in_mask & vis & not_blue & not_beak & not_pink_leg, np.maximum(0.0, ndv) ** 5.0, 0.0)
        if is_head_chart:
            lat_z = float(hb.get('lat_face_z', 0.088))
            lat_y_max = float(hb.get('lat_face_y_max', 999.0))
            is_lat_face = (np.abs(N[..., 0]) > 0.20) & (P[..., 2] > lat_z) & (P[..., 1] < lat_y_max)
            if v['k'] == 2:
                wt = np.where(is_lat_face & in_bounds & in_mask & not_blue, np.maximum(wt, 1.0), wt)
            else:
                wt = np.where(is_lat_face, 0.0, wt)
            if v['k'] == 0:
                fz_cut = float(hb.get('front_face_z', 0.130))
                by_lo, by_hi = hb.get('beak_y_range', [0.348, 0.390])
                wt = np.where((P[..., 1] > by_lo) & (P[..., 1] < by_hi) & (P[..., 2] > fz_cut), wt * 0.05, wt)
        elif head_y_min is not None and v['k'] in (0, 1, 3, 4):
            in_head = P[..., 1] >= head_y_min
            is_side = np.abs(N[..., 0]) > 0.28
            wt = np.where(in_head & is_side, wt * 0.005, wt)
        if v['k'] == 4:
            if is_stand_body:
                wt = np.where((P[..., 2] < float(hb.get('back_view_z', -0.02))) & (ndv > 0.16), wt, 0.0)
            else:
                wt = np.where(ndv < 0.35, 0.0, wt)
        lum = c.mean(-1, keepdims=True)
        g_eff = 1.0 + (gains[vi] - 1.0) * np.clip((lum - 85.0) / 110.0, 0.0, 1.0)
        c = (c * g_eff).clip(0, 255)
        if is_head_chart and hb.get('bright_white_boost', True):
            bright_white = (lum > 165) & (np.ptp(c, axis=-1, keepdims=True) < 22)
            c = np.where(bright_white, np.clip(c * 1.06, 0, 255), c)
        if is_stand_body and hb.get('tail_contrast_boost', True):
            near_tail = (P[..., 2] < -0.08)[..., None]
            white_cr = near_tail & (lum > 175) & (np.ptp(c, axis=-1, keepdims=True) < 26)
            black_pr = near_tail & (lum < 95)
            c = np.where(white_cr, np.clip(c * 1.12, 0, 255), c)
            c = np.where(black_pr, np.clip(c * 0.72, 0, 255), c)
        acc_col += c * wt[..., None]
        acc_w += wt[..., None]

    # For any texel that saw no masked view (rare sliver under chin/belly), fall back to nearest unmasked dot!
    hit_any = acc_w[..., 0] > 1e-6
    col = np.zeros((ch, cw, 3), dtype=np.float32)
    col[hit_any] = (acc_col[hit_any] / acc_w[hit_any]).clip(0, 255)
    if not hit_any.all() and hit_any.any():
        nn_idx = distance_transform_edt(~hit_any, return_distances=False, return_indices=True)
        col[~hit_any] = col[nn_idx[0][~hit_any], nn_idx[1][~hit_any]]

    # Paint into atlas with optional flank wing-line neutralization + 3px border bleed!
    if is_fly_body and (cfg or {}).get('fly_neutralize_flank_lines', False):
        yy_f, xx_f = np.mgrid[0:ch, 0:cw]
        v_norm = yy_f / max(1, ch - 1)
        u_norm = xx_f / max(1, cw - 1)
        flank_zone = (v_norm > 0.20) & (v_norm < 0.72) & (u_norm > 0.14) & (u_norm < 0.86)
        blurred = np.stack([gaussian_filter(col[..., k], sigma=5.5) for k in range(3)], axis=-1)
        mask_f = gaussian_filter(flank_zone.astype(np.float32), sigma=4.0)[..., None] * 0.82
        col = col * (1.0 - mask_f) + blurred * mask_f
    pad = 3
    p_y0, p_y1 = max(0, y0 - pad), min(atlas_size, y1 + pad)
    p_x0, p_x1 = max(0, x0 - pad), min(atlas_size, x1 + pad)
    canvas = np.zeros((p_y1 - p_y0, p_x1 - p_x0, 3), dtype=np.float32)
    filled_m = np.zeros(canvas.shape[:2], dtype=bool)
    canvas[y0 - p_y0:y1 - p_y0, x0 - p_x0:x1 - p_x0] = col
    filled_m[y0 - p_y0:y1 - p_y0, x0 - p_x0:x1 - p_x0] = True
    ni = distance_transform_edt(~filled_m, return_distances=False, return_indices=True)
    atlas_rgb[p_y0:p_y1, p_x0:p_x1] = canvas[ni[0], ni[1]].clip(0, 255).astype(np.uint8)
    atlas_alpha[p_y0:p_y1, p_x0:p_x1] = 255


def paint_beak_chart(atlas_rgb, atlas_alpha, body_sheet_path, uv_rect, atlas_size=512, beak_style='gull'):
    """Paint a high-res species bill chart (gull yellow+red gonys, or pigeon slate-dark+puffy white cere)."""
    x0 = int(round(uv_rect[0] * atlas_size))
    y0 = int(round(uv_rect[1] * atlas_size))
    x1 = int(round(uv_rect[2] * atlas_size))
    y1 = int(round(uv_rect[3] * atlas_size))
    cw, ch = x1 - x0, y1 - y0
    yy, xx = np.mgrid[0:ch, 0:cw]
    u = xx / max(1, cw - 1)
    v = yy / max(1, ch - 1)

    if beak_style == 'pelican':
        # Brown pelican: warm dusty-slate/tan flat upper bill, salmon-pink margin & nail, dusty-rose pleated pouch!
        im = np.broadcast_to(np.array([150.0, 140.0, 138.0], dtype=np.float32), (ch, cw, 3)).copy()
        edge_pink = np.exp(-((v - 0.42) / 0.085) ** 2)
        im = im * (1.0 - 0.65 * edge_pink[..., None]) + np.array([214.0, 162.0, 144.0]) * (0.65 * edge_pink[..., None])
        pouch_m = np.clip((v - 0.47) / 0.08, 0.0, 1.0)
        pleat = 1.0 + 0.07 * np.sin((v * 20.0 - u * 7.0) * math.pi)
        rose_tip = np.clip((u - 0.52) / 0.48, 0.0, 1.0) * 0.45
        pouch_base = np.array([122.0, 102.0, 98.0], dtype=np.float32) * (1.0 - rose_tip[..., None]) + np.array([174.0, 114.0, 104.0]) * rose_tip[..., None]
        pouch_col = pouch_base * pleat[..., None]
        im = im * (1.0 - pouch_m[..., None]) + pouch_col * pouch_m[..., None]
        line = np.exp(-((v - 0.48) / 0.015) ** 2) * np.clip(u / 0.1, 0.0, 1.0)
        im *= (1.0 - 0.42 * line[..., None])
        nail = np.clip((u - 0.85) / 0.11, 0.0, 1.0) * np.clip((0.70 - v) / 0.20, 0.0, 1.0)
        im = im * (1.0 - 0.85 * nail[..., None]) + np.array([224.0, 134.0, 114.0]) * (0.85 * nail[..., None])
        fb = np.clip((0.065 - u) / 0.045, 0.0, 1.0)
        im = im * (1.0 - fb[..., None]) + np.array([218.0, 206.0, 178.0]) * fb[..., None]
    elif beak_style == 'heron':
        # Great blue heron: long sharp golden-yellow/amber dagger bill with dusky horn culmen!
        base = np.array([218.0, 170.0, 74.0], dtype=np.float32)
        im = np.broadcast_to(base, (ch, cw, 3)).astype(np.float32).copy()
        top_sh = np.clip((0.28 - v) / 0.28, 0.0, 1.0) * 0.48
        im = im * (1.0 - top_sh[..., None]) + np.array([108.0, 102.0, 82.0]) * top_sh[..., None]
        low_warm = np.clip((v - 0.56) / 0.35, 0.0, 1.0) * 0.45
        im = im * (1.0 - low_warm[..., None]) + np.array([212.0, 134.0, 56.0]) * low_warm[..., None]
        nost = np.exp(-((u - 0.19) / 0.055) ** 2 - ((v - 0.34) / 0.032) ** 2)
        im *= (1.0 - 0.58 * nost[..., None])
        line = np.exp(-((v - 0.52) / 0.012) ** 2) * np.clip((u - 0.06) / 0.06, 0.0, 1.0) * np.clip((0.98 - u) / 0.04, 0.0, 1.0)
        im *= (1.0 - 0.32 * line[..., None])
        tip_hi = np.clip((u - 0.88) / 0.12, 0.0, 1.0)
        im = im * (1.0 - 0.25 * tip_hi[..., None]) + np.array([235.0, 212.0, 148.0]) * (0.25 * tip_hi[..., None])
        fb = np.clip((0.065 - u) / 0.045, 0.0, 1.0)
        im = im * (1.0 - fb[..., None]) + np.array([224.0, 224.0, 222.0]) * fb[..., None]
    elif beak_style == 'pigeon':
        base = np.array([76.0, 80.0, 88.0], dtype=np.float32)
        im = np.broadcast_to(base, (ch, cw, 3)).astype(np.float32).copy()
        im *= (0.86 + 0.18 * (1.0 - np.abs(v - 0.55) * 1.4))[..., None]
        tip_dark = np.clip((u - 0.55) / 0.45, 0.0, 1.0)
        im = im * (1.0 - 0.25 * tip_dark[..., None]) + np.array([48.0, 50.0, 58.0]) * (0.25 * tip_dark[..., None])
        tip_hi = np.clip((u - 0.90) / 0.10, 0.0, 1.0)
        im = im * (1.0 - 0.22 * tip_hi[..., None]) + np.array([150.0, 146.0, 148.0]) * (0.22 * tip_hi[..., None])
        mouth_v = 0.56 + 0.06 * (u ** 2.0)
        line = np.exp(-((v - mouth_v) / 0.016) ** 2) * np.clip((u - 0.18) / 0.08, 0.0, 1.0)
        im *= (1.0 - 0.35 * line[..., None])
        # Iconic puffy white fleshy cere crowning upper mandible root!
        cere_dist = ((u - 0.20) / 0.16) ** 2 + ((v - 0.19) / 0.25) ** 2
        cere = np.clip((1.15 - cere_dist) / 0.28, 0.0, 1.0)
        cere = cere * cere * (3.0 - 2.0 * cere)
        im = im * (1.0 - cere[..., None]) + np.array([228.0, 224.0, 222.0]) * cere[..., None]
        nost = np.exp(-((u - 0.28) / 0.045) ** 2 - ((v - 0.34) / 0.032) ** 2)
        im *= (1.0 - 0.55 * nost[..., None])
        wisp = 0.014 * np.sin(v * 20.0) + 0.008 * np.cos(v * 38.0)
        fb = np.clip((0.09 + wisp - u) / 0.065, 0.0, 1.0)
        fb = fb * fb * (3.0 - 2.0 * fb)
        im = im * (1.0 - fb[..., None]) + np.array([124.0, 130.0, 140.0]) * fb[..., None]
    else:
        figs = figures(body_sheet_path)
        s, rgb = figs[2]
        beak = s & (rgb[..., 0] > 165) & (rgb[..., 1] > 75) & (rgb[..., 2] < 105) & (rgb[..., 0] - rgb[..., 2] > 85)
        by, bx = np.where(beak)
        if len(bx) > 20:
            crop = rgb[by.min():by.max() + 1, bx.min():bx.max() + 1][:, ::-1, :]
            bm = beak[by.min():by.max() + 1, bx.min():bx.max() + 1][:, ::-1]
            base_y = np.percentile(crop[bm][:, :3], 68, axis=0)
        else:
            base_y = np.array([238.0, 194.0, 48.0])
        base_y = np.clip(base_y, [222.0, 178.0, 40.0], [248.0, 214.0, 74.0])
        im = np.broadcast_to(base_y, (ch, cw, 3)).astype(np.float32).copy()
        im *= (0.93 + 0.11 * (1.0 - v))[..., None]
        im = im * (1.0 - 0.18 * (u ** 1.8)[..., None]) + np.array([238.0, 180.0, 34.0]) * (0.18 * (u ** 1.8)[..., None])
        nu = (u - 0.36) * math.cos(0.14) + (v - 0.33) * math.sin(0.14)
        nv = -(u - 0.36) * math.sin(0.14) + (v - 0.33) * math.cos(0.14)
        nostril = np.exp(-(nu / 0.072) ** 2 - (nv / 0.036) ** 2)
        im = im * (1.0 - 0.62 * nostril[..., None])
        mouth_v = 0.56 + 0.08 * (u ** 2.2) - 0.03 * math.sin(math.pi * 0.0)
        line = np.exp(-((v - mouth_v) / 0.014) ** 2) * np.clip((u - 0.12) / 0.08, 0.0, 1.0) * np.clip((0.97 - u) / 0.06, 0.0, 1.0)
        im = im * (1.0 - 0.24 * line[..., None])
        spot = np.exp(-((u - 0.65) / 0.13) ** 2 - ((v - 0.78) / 0.17) ** 2)
        spot = np.clip((spot - 0.18) / 0.60, 0.0, 1.0)
        im = im * (1.0 - 0.90 * spot[..., None]) + np.array([220.0, 42.0, 26.0]) * (0.90 * spot[..., None])
        tip_hi = np.clip((u - 0.87) / 0.13, 0.0, 1.0)
        im = im * (1.0 - 0.32 * tip_hi[..., None]) + np.array([244.0, 228.0, 182.0]) * (0.32 * tip_hi[..., None])
        wisp = 0.014 * np.sin(v * 20.0) + 0.008 * np.cos(v * 38.0)
        feather_blend = np.clip((0.105 + wisp - u) / 0.075, 0.0, 1.0)
        feather_blend = feather_blend * feather_blend * (3.0 - 2.0 * feather_blend)
        feather_col = np.array([232.0, 232.0, 234.0], dtype=np.float32)
        im = im * (1.0 - feather_blend[..., None]) + feather_col * feather_blend[..., None]

    pad = 3
    p_y0, p_y1 = max(0, y0 - pad), min(atlas_size, y1 + pad)
    p_x0, p_x1 = max(0, x0 - pad), min(atlas_size, x1 + pad)
    atlas_rgb[p_y0:p_y1, p_x0:p_x1] = np.clip(im.mean(axis=(0, 1)), 0, 255).astype(np.uint8)
    atlas_rgb[y0:y1, x0:x1] = im.clip(0, 255).astype(np.uint8)
    atlas_rgb[p_y0:y0, x0:x1] = atlas_rgb[y0:y0 + 1, x0:x1]
    atlas_rgb[y1:p_y1, x0:x1] = atlas_rgb[y1 - 1:y1, x0:x1]
    atlas_rgb[p_y0:p_y1, p_x0:x0] = atlas_rgb[p_y0:p_y1, x0:x0 + 1]
    atlas_rgb[p_y0:p_y1, x1:p_x1] = atlas_rgb[p_y0:p_y1, x1 - 1:x1]
    atlas_alpha[p_y0:p_y1, p_x0:p_x1] = 255


def paint_legs_chart(atlas_rgb, atlas_alpha, body_sheet_path, uv_rect, atlas_size=512, leg_style='gull_pink', cuff_col=None):
    """Paint 4-band legs chart: feathered thigh cuff, scaly tarsus, web shading & dark horn claws."""
    figs = figures(body_sheet_path)
    s, rgb = figs[0]
    b = box(s)
    leg_zone = np.zeros_like(s)
    leg_zone[int(b[0] + 0.78 * (b[1] - b[0])):int(b[0] + 0.96 * (b[1] - b[0])), :] = True
    pink = s & leg_zone & (rgb[..., 0] > 120) & (rgb[..., 0] - rgb[..., 1] > 18) & (rgb[..., 2] > 70)
    base_col = np.median(rgb[pink], axis=0) if pink.sum() > 20 else np.array([218.0, 152.0, 160.0])
    if leg_style == 'pigeon_coral':
        base_col = np.clip(base_col * 1.15, [190.0, 90.0, 100.0], [235.0, 130.0, 138.0])
        cuff_rgb = np.array(cuff_col or [112.0, 118.0, 128.0], dtype=np.float32)
    elif leg_style == 'pelican_slate':
        base_col = np.array([62.0, 65.0, 70.0], dtype=np.float32)
        cuff_rgb = np.array(cuff_col or [96.0, 88.0, 78.0], dtype=np.float32)
    elif leg_style == 'heron_olive':
        base_col = np.array([98.0, 94.0, 76.0], dtype=np.float32)
        cuff_rgb = np.array(cuff_col or [132.0, 104.0, 88.0], dtype=np.float32)
    else:
        base_col = np.clip(base_col * 1.12, 0.0, 245.0)
        cuff_rgb = np.array(cuff_col or [224.0, 224.0, 228.0], dtype=np.float32)

    x0 = int(round(uv_rect[0] * atlas_size))
    y0 = int(round(uv_rect[1] * atlas_size))
    x1 = int(round(uv_rect[2] * atlas_size))
    y1 = int(round(uv_rect[3] * atlas_size))
    cw, ch = x1 - x0, y1 - y0
    yy, xx = np.mgrid[0:ch, 0:cw]
    u = xx / max(1, cw - 1)
    v = yy / max(1, ch - 1)
    im = np.broadcast_to(base_col, (ch, cw, 3)).astype(np.float32).copy()
    # Subtle natural chevron tarsus scutes (no harsh zebra rings!)
    scale_tex = 1.0 + 0.018 * np.sin((v * 52.0 + 0.65 * np.abs(u - 0.5) * 6.0)) * ((v >= 0.24) & (v < 0.69))
    im *= scale_tex[..., None]
    cuff = np.clip((0.23 + 0.025 * np.sin(u * 28.0) - v) / 0.055, 0.0, 1.0)
    im = im * (1.0 - cuff[..., None]) + cuff_rgb * cuff[..., None]
    web = (v >= 0.69) & (v < 0.91)
    im[web] *= (0.86 + 0.04 * np.sin(u[web] * 18.0))[..., None]
    claw = v >= 0.91
    im[claw] = np.array([58.0, 52.0, 54.0])
    pad = 3
    p_y0, p_y1 = max(0, y0 - pad), min(atlas_size, y1 + pad)
    p_x0, p_x1 = max(0, x0 - pad), min(atlas_size, x1 + pad)
    atlas_rgb[p_y0:p_y1, p_x0:p_x1] = base_col.clip(0, 255).astype(np.uint8)
    atlas_rgb[y0:y1, x0:x1] = im.clip(0, 255).astype(np.uint8)
    atlas_alpha[p_y0:p_y1, p_x0:p_x1] = 255


def paint_tail_chart(atlas_rgb, atlas_alpha, fly_sheet_path, uv_rect, atlas_size=512, crop_y=None):
    """Paint dorsal (top half) & ventral (bottom half) flying tail fan directly from flying-body.png."""
    figs = figures(fly_sheet_path)
    s, rgb = figs[4]
    b = box(s)
    h_box = b[1] - b[0]
    w_box = b[3] - b[2]
    cx = 0.5 * (b[2] + b[3])
    cy0, cy1 = crop_y if crop_y is not None else (0.56, 0.81)
    ty0 = int(b[0] + cy0 * h_box)
    ty1 = int(b[0] + cy1 * h_box)
    tx0 = int(cx - 0.29 * w_box)
    tx1 = int(cx + 0.29 * w_box)
    crop = rgb[ty0:ty1, tx0:tx1].copy()
    cm = s[ty0:ty1, tx0:tx1] & ~clash(rgb[ty0:ty1, tx0:tx1], np.array([0, 0, 223]))
    cm = cm & ((crop[..., 2] - np.maximum(crop[..., 0], crop[..., 1])) < 18.0)
    ni = distance_transform_edt(~cm, return_distances=False, return_indices=True)
    crop = crop[ni[0], ni[1]]

    x0 = int(round(uv_rect[0] * atlas_size))
    y0 = int(round(uv_rect[1] * atlas_size))
    x1 = int(round(uv_rect[2] * atlas_size))
    y1 = int(round(uv_rect[3] * atlas_size))
    cw, ch = x1 - x0, y1 - y0
    half_h = ch // 2
    dorsal = np.asarray(Image.fromarray(crop.clip(0, 255).astype(np.uint8)).resize((cw, half_h), Image.LANCZOS))
    # Ventral tail is slightly softer clean white with subtler band shadow.
    ventral = (dorsal.astype(np.float32) * 0.96).clip(0, 255).astype(np.uint8)
    pad = 3
    p_y0, p_y1 = max(0, y0 - pad), min(atlas_size, y1 + pad)
    p_x0, p_x1 = max(0, x0 - pad), min(atlas_size, x1 + pad)
    atlas_rgb[p_y0:p_y1, p_x0:p_x1] = 225
    atlas_rgb[y0:y0 + half_h, x0:x1] = dorsal
    atlas_rgb[y0 + half_h:y1, x0:x1] = np.asarray(Image.fromarray(ventral).resize((cw, ch - half_h), Image.LANCZOS))
    atlas_alpha[p_y0:p_y1, p_x0:p_x1] = 255


def paste_wing_chart(atlas_rgb, atlas_alpha, wing_half, wing_bbox, uv_rect, atlas_size=512):
    rgb_dil, alpha, _ = wing_half
    bx0, by0, bx1, by1 = wing_bbox
    crop_rgb = rgb_dil[by0:by1, bx0:bx1]
    crop_a = alpha[by0:by1, bx0:bx1]
    x0 = int(round(uv_rect[0] * atlas_size))
    y0 = int(round(uv_rect[1] * atlas_size))
    x1 = int(round(uv_rect[2] * atlas_size))
    y1 = int(round(uv_rect[3] * atlas_size))
    cw, ch = x1 - x0, y1 - y0
    pad = 3
    p_y0, p_y1 = max(0, y0 - pad), min(atlas_size, y1 + pad)
    p_x0, p_x1 = max(0, x0 - pad), min(atlas_size, x1 + pad)
    r_im = np.asarray(Image.fromarray(crop_rgb).resize((cw, ch), Image.LANCZOS))
    a_im = np.asarray(Image.fromarray(crop_a).resize((cw, ch), Image.LANCZOS))
    # Gutter outside wing chart gets alpha=0 with dilated border RGB so masked trailing tips never clip dark!
    atlas_rgb[p_y0:p_y1, p_x0:p_x1] = 0
    atlas_rgb[y0:y1, x0:x1] = r_im
    atlas_rgb[p_y0:y0, x0:x1] = r_im[0:1]
    atlas_rgb[y1:p_y1, x0:x1] = r_im[-1:]
    atlas_rgb[p_y0:p_y1, p_x0:x0] = atlas_rgb[p_y0:p_y1, x0:x0 + 1]
    atlas_rgb[p_y0:p_y1, x1:p_x1] = atlas_rgb[p_y0:p_y1, x1 - 1:x1]
    atlas_alpha[p_y0:p_y1, p_x0:p_x1] = 0
    atlas_alpha[y0:y1, x0:x1] = a_im


# ---------------------------------------------------------------------------
# Skeleton, animations & glTF 2.0 WebP binary export
# ---------------------------------------------------------------------------

def build_rig_and_animations(cfg):
    """Build 17-joint bird skeleton (standing + flying swapped via STEP scale in 2 frames) and 7 clips."""
    sh_x = cfg['wing']['root_x']
    sh_y = cfg['wing']['root_y']
    sh_z = cfg['wing']['root_z']
    span = cfg['wing']['span_each']
    el_x = sh_x + cfg['wing']['elbow_frac'] * span
    wr_x = sh_x + cfg['wing']['wrist_frac'] * span
    leg_l = cfg['stand_legs']
    fl = cfg['fly_legs']
    ft = cfg['fly_tail']

    rname = cfg.get('root_name', f"{cfg['prefix']}_root")
    sb_y = float(cfg.get('stand_body_y', 0.20))
    sh_j = cfg.get('stand_head_joint', [0.0, 0.33, 0.095])
    fh_j = cfg.get('fly_head_joint', [0.0, cfg['fly_body_y_center'] + 0.04, 0.14])
    joints_def = [
        (rname, -1, [0.0, 0.0, 0.0]),                             # 0
        ('stand_root', 0, [0.0, 0.0, 0.0]),                       # 1
        ('stand_body', 1, [0.0, sb_y, 0.0]),                      # 2
        ('stand_head', 2, list(sh_j)),                            # 3
        ('stand_leg_l', 1, [leg_l['hip_x'], leg_l['hip_y'], leg_l['hip_z']]),   # 4
        ('stand_leg_r', 1, [-leg_l['hip_x'], leg_l['hip_y'], leg_l['hip_z']]),  # 5
        ('fly_root', 0, [0.0, 0.0, 0.0]),                         # 6
        ('fly_body', 6, [0.0, cfg['fly_body_y_center'], 0.0]),    # 7
        ('fly_head', 7, list(fh_j)),                              # 8
        ('fly_tail', 7, [0.0, ft['root_y'], ft['root_z']]),       # 9
        ('fly_legs', 7, [0.0, fl['hip_y'], fl['hip_z']]),         # 10
        ('wing_l_shoulder', 7, [sh_x, sh_y, sh_z]),               # 11
        ('wing_l_elbow', 11, [el_x, sh_y + 0.015, sh_z - 0.01]),  # 12
        ('wing_l_wrist', 12, [wr_x, sh_y + 0.028, sh_z + 0.01]),  # 13
        ('wing_r_shoulder', 7, [-sh_x, sh_y, sh_z]),              # 14
        ('wing_r_elbow', 14, [-el_x, sh_y + 0.015, sh_z - 0.01]), # 15
        ('wing_r_wrist', 15, [-wr_x, sh_y + 0.028, sh_z + 0.01]), # 16
    ]
    n_j = len(joints_def)
    world_pos = np.array([j[2] for j in joints_def], dtype=np.float32)
    local_pos = np.zeros_like(world_pos)
    ibm = np.zeros((n_j, 4, 4), dtype=np.float32)
    for i, (_, parent, wp) in enumerate(joints_def):
        local_pos[i] = world_pos[i] if parent < 0 else (world_pos[i] - world_pos[parent])
        m = np.eye(4, dtype=np.float32)
        m[:3, 3] = -world_pos[i]
        # Store column-major for glTF!
        ibm[i] = m.T

    TINY = np.array([1e-4, 1e-4, 1e-4], dtype=np.float32)
    ONE = np.array([1.0, 1.0, 1.0], dtype=np.float32)
    IDENT = np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float32)

    def make_clip(name, times, tracks):
        """tracks: list of (joint_idx, path, values_array, interp)."""
        return {'name': name, 'times': np.asarray(times, dtype=np.float32), 'tracks': tracks}

    def wing_pose(sh_z_rad, el_z_rad, wr_z_rad, sh_y_rad=0.0):
        # For left wing (+X): rotating +Z tilts tip UP (+Y)!
        # For right wing (-X): rotating -Z tilts tip UP (+Y)!
        return (
            quat_euler_xyz(0.0, sh_y_rad, sh_z_rad),
            quat_euler_xyz(0.0, 0.0, el_z_rad),
            quat_euler_xyz(0.0, 0.0, wr_z_rad),
            quat_euler_xyz(0.0, -sh_y_rad, -sh_z_rad),
            quat_euler_xyz(0.0, 0.0, -el_z_rad),
            quat_euler_xyz(0.0, 0.0, -wr_z_rad),
        )

    def add_wing_tracks(times, sh_a, el_a, wr_a, sweep_a=None):
        frames = [wing_pose(sh_a[i], el_a[i], wr_a[i], 0.0 if sweep_a is None else sweep_a[i]) for i in range(len(times))]
        j_ids = (11, 12, 13, 14, 15, 16)
        return [(j_ids[k], 'rotation', np.stack([f[k] for f in frames]), 'LINEAR') for k in range(6)]

    clips = []

    # 1. Idle_Look (standing, 3.0s loop)
    t_idle = np.linspace(0.0, 3.0, 13)
    bob = np.array([0.003 * math.sin(2 * math.pi * t / 1.5) for t in t_idle], dtype=np.float32)
    h_yaw = np.array([0.0, 0.25, 0.42, 0.35, 0.05, -0.30, -0.45, -0.30, 0.0, 0.12, 0.0, -0.05, 0.0])
    h_pit = np.array([0.0, -0.04, -0.02, 0.03, 0.0, 0.04, -0.03, -0.02, 0.0, 0.06, 0.02, -0.02, 0.0])
    clips.append(make_clip('Idle_Look', t_idle, [
        (1, 'scale', np.tile(ONE, (len(t_idle), 1)), 'STEP'),
        (6, 'scale', np.tile(TINY, (len(t_idle), 1)), 'STEP'),
        (2, 'translation', np.stack([local_pos[2] + np.array([0, b, 0]) for b in bob]), 'LINEAR'),
        (3, 'rotation', np.stack([quat_euler_xyz(p, y, 0.0) for p, y in zip(h_pit, h_yaw)]), 'LINEAR'),
    ]))

    # 2. Walk_Step (standing, 1.0s loop)
    t_walk = np.linspace(0.0, 1.0, 9)
    ph = 2.0 * math.pi * t_walk
    clips.append(make_clip('Walk_Step', t_walk, [
        (1, 'scale', np.tile(ONE, (len(t_walk), 1)), 'STEP'),
        (6, 'scale', np.tile(TINY, (len(t_walk), 1)), 'STEP'),
        (2, 'translation', np.stack([local_pos[2] + np.array([0, 0.008 * abs(math.sin(a)), 0]) for a in ph]), 'LINEAR'),
        (2, 'rotation', np.stack([quat_euler_xyz(0.04 + 0.03 * math.cos(2 * a), 0.0, 0.05 * math.sin(a)) for a in ph]), 'LINEAR'),
        (3, 'rotation', np.stack([quat_euler_xyz(-0.04 + 0.05 * math.sin(2 * a), 0.0, 0.0) for a in ph]), 'LINEAR'),
        (4, 'rotation', np.stack([quat_euler_xyz(0.42 * math.sin(a), 0.0, 0.0) for a in ph]), 'LINEAR'),
        (5, 'rotation', np.stack([quat_euler_xyz(-0.42 * math.sin(a), 0.0, 0.0) for a in ph]), 'LINEAR'),
    ]))

    if cfg.get('extra_stand_clip', 'Preen') == 'Peck':
        t_pk = np.array([0.0, 0.14, 0.24, 0.34, 0.48, 0.58, 0.72, 1.0, 1.25, 1.6], dtype=np.float32)
        b_pit = np.array([0.0, 0.45, 0.58, 0.32, 0.56, 0.38, 0.05, -0.02, 0.0, 0.0])
        h_pit = np.array([0.0, 0.52, 0.65, 0.22, 0.62, 0.28, -0.05, -0.06, 0.0, 0.0])
        h_yaw = np.array([0.0, 0.05, 0.06, -0.04, 0.08, 0.0, 0.18, -0.22, 0.08, 0.0])
        clips.append(make_clip('Peck', t_pk, [
            (1, 'scale', np.tile(ONE, (len(t_pk), 1)), 'STEP'),
            (6, 'scale', np.tile(TINY, (len(t_pk), 1)), 'STEP'),
            (2, 'rotation', np.stack([quat_euler_xyz(p, 0.0, 0.0) for p in b_pit]), 'LINEAR'),
            (3, 'rotation', np.stack([quat_euler_xyz(p, y, 0.0) for p, y in zip(h_pit, h_yaw)]), 'LINEAR'),
        ]))
    else:
        t_preen = np.linspace(0.0, 2.4, 13)
        p_yaw = np.array([0.0, 0.55, 1.15, 1.32, 1.25, 1.35, 1.22, 1.30, 0.90, 0.35, 0.0, -0.08, 0.0])
        p_pit = np.array([0.0, 0.15, 0.42, 0.52, 0.40, 0.55, 0.42, 0.48, 0.25, 0.08, 0.0, 0.0, 0.0])
        b_roll = np.array([0.0, 0.02, 0.05, 0.07, 0.02, 0.08, 0.03, 0.06, 0.02, 0.0, 0.06, -0.06, 0.0])
        clips.append(make_clip('Preen', t_preen, [
            (1, 'scale', np.tile(ONE, (len(t_preen), 1)), 'STEP'),
            (6, 'scale', np.tile(TINY, (len(t_preen), 1)), 'STEP'),
            (2, 'rotation', np.stack([quat_euler_xyz(0.06 * abs(y), 0.0, r) for y, r in zip(p_yaw, b_roll)]), 'LINEAR'),
            (3, 'rotation', np.stack([quat_euler_xyz(p, y, 0.0) for p, y in zip(p_pit, p_yaw)]), 'LINEAR'),
        ]))

    # 4. Flap (flying, 0.8s loop — graceful gull arched M-wing flap with lagging wrist snap!)
    t_flap = np.linspace(0.0, 0.8, 17)
    fa = 2.0 * math.pi * t_flap / 0.8
    sh_a = 0.52 * np.sin(fa) + 0.06
    el_a = 0.26 * np.sin(fa - 0.65) - 0.08
    wr_a = 0.34 * np.sin(fa - 1.25) - 0.08
    sw_a = 0.14 * np.cos(fa)
    clips.append(make_clip('Flap', t_flap, [
        (1, 'scale', np.tile(TINY, (len(t_flap), 1)), 'STEP'),
        (6, 'scale', np.tile(ONE, (len(t_flap), 1)), 'STEP'),
        (7, 'translation', np.stack([local_pos[7] + np.array([0, -0.032 * math.sin(a), 0]) for a in fa]), 'LINEAR'),
        (7, 'rotation', np.stack([quat_euler_xyz(-0.06 * math.cos(a), 0.0, 0.0) for a in fa]), 'LINEAR'),
        (8, 'rotation', np.stack([quat_euler_xyz(0.05 * math.cos(a), 0.0, 0.0) for a in fa]), 'LINEAR'),
        (9, 'rotation', np.stack([quat_euler_xyz(-0.06 * math.sin(a), 0.0, 0.0) for a in fa]), 'LINEAR'),
        *add_wing_tracks(t_flap, sh_a, el_a, wr_a, sw_a),
    ]))

    # 5. Glide (flying, 2.0s loop — gentle arched M-wing soar!)
    t_gl = np.linspace(0.0, 2.0, 9)
    ga = 2.0 * math.pi * t_gl / 2.0
    clips.append(make_clip('Glide', t_gl, [
        (1, 'scale', np.tile(TINY, (len(t_gl), 1)), 'STEP'),
        (6, 'scale', np.tile(ONE, (len(t_gl), 1)), 'STEP'),
        (7, 'translation', np.stack([local_pos[7] + np.array([0, 0.012 * math.sin(a), 0]) for a in ga]), 'LINEAR'),
        (7, 'rotation', np.stack([quat_euler_xyz(0.02 * math.sin(a), 0.0, 0.05 * math.sin(a)) for a in ga]), 'LINEAR'),
        *add_wing_tracks(
            t_gl,
            0.14 + 0.03 * np.sin(ga),
            -0.10 + 0.02 * np.sin(ga - 0.5),
            -0.18 + 0.03 * np.sin(ga - 0.8),
        ),
    ]))

    # 6. TakeOff (1.0s @ 30fps, swaps standing -> flying at frame 2..3 = 0.067s -> 0.100s with STEP, NO cross-fade!)
    t_to = np.array([0.0, 0.067, 0.100, 0.20, 0.35, 0.50, 0.65, 0.80, 1.0], dtype=np.float32)
    s_stand = np.stack([ONE, ONE, TINY, TINY, TINY, TINY, TINY, TINY, TINY])
    s_fly = np.stack([TINY, TINY, ONE, ONE, ONE, ONE, ONE, ONE, ONE])
    clips.append(make_clip('TakeOff', t_to, [
        (1, 'scale', s_stand, 'STEP'),
        (6, 'scale', s_fly, 'STEP'),
        (2, 'translation', np.stack([local_pos[2] + np.array([0, y, 0]) for y in [0.0, -0.04, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06]]), 'LINEAR'),
        (7, 'translation', np.stack([local_pos[7] + np.array([0, y, z]) for y, z in [(0.0, 0.0), (0.0, 0.0), (0.02, 0.0), (0.10, 0.04), (0.20, 0.08), (0.26, 0.10), (0.34, 0.12), (0.40, 0.14), (0.46, 0.16)]]), 'LINEAR'),
        (7, 'rotation', np.stack([quat_euler_xyz(p, 0.0, 0.0) for p in [0.0, 0.0, -0.32, -0.24, -0.18, -0.12, -0.10, -0.06, 0.0]]), 'LINEAR'),
        (10, 'rotation', np.stack([quat_euler_xyz(p, 0.0, 0.0) for p in [0.95, 0.95, 0.85, 0.55, 0.25, 0.08, 0.0, 0.0, 0.0]]), 'LINEAR'),
        *add_wing_tracks(
            t_to,
            [0.85, 0.85, 0.72, -0.38, 0.55, -0.35, 0.52, -0.28, 0.14],
            [0.25, 0.25, 0.20, -0.25, 0.15, -0.22, 0.18, -0.15, -0.10],
            [0.20, 0.20, 0.15, -0.35, 0.10, -0.32, 0.12, -0.22, -0.18],
        ),
    ]))

    # 7. Land (1.0s @ 30fps, flares wings & drops legs, swaps flying -> standing at 0.80 -> 0.867s with STEP!)
    t_la = np.array([0.0, 0.20, 0.40, 0.60, 0.78, 0.833, 0.867, 0.93, 1.0], dtype=np.float32)
    l_fly = np.stack([ONE, ONE, ONE, ONE, ONE, ONE, TINY, TINY, TINY])
    l_stand = np.stack([TINY, TINY, TINY, TINY, TINY, TINY, ONE, ONE, ONE])
    clips.append(make_clip('Land', t_la, [
        (1, 'scale', l_stand, 'STEP'),
        (6, 'scale', l_fly, 'STEP'),
        (7, 'translation', np.stack([local_pos[7] + np.array([0, y, 0]) for y in [0.32, 0.22, 0.12, 0.05, 0.01, 0.0, 0.0, 0.0, 0.0]]), 'LINEAR'),
        (7, 'rotation', np.stack([quat_euler_xyz(p, 0.0, 0.0) for p in [-0.08, -0.22, -0.38, -0.45, -0.30, -0.18, 0.0, 0.0, 0.0]]), 'LINEAR'),
        (9, 'rotation', np.stack([quat_euler_xyz(p, 0.0, 0.0) for p in [0.0, 0.25, 0.48, 0.55, 0.35, 0.20, 0.0, 0.0, 0.0]]), 'LINEAR'),
        (10, 'rotation', np.stack([quat_euler_xyz(p, 0.0, 0.0) for p in [0.0, 0.35, 0.72, 0.95, 1.05, 1.05, 0.0, 0.0, 0.0]]), 'LINEAR'),
        (2, 'translation', np.stack([local_pos[2] + np.array([0, y, 0]) for y in [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -0.02, -0.04, 0.0]]), 'LINEAR'),
        *add_wing_tracks(
            t_la,
            [0.14, 0.48, 0.78, 0.42, 0.88, 0.75, 0.10, 0.0, 0.0],
            [-0.10, 0.15, 0.28, -0.18, 0.22, 0.18, 0.0, 0.0, 0.0],
            [-0.18, 0.10, 0.20, -0.25, 0.18, 0.14, 0.0, 0.0, 0.0],
        ),
    ]))

    return joints_def, local_pos, ibm, clips


def export_glb(path, mesh, atlas_webp_bytes, joints_def, local_pos, ibm, clips, name='bird', alpha_cutoff=0.45):
    """Write a single-material, single-texture, single-mesh, single-skin glTF 2.0 binary GLB."""
    buf = bytearray()
    bviews = []
    accs = []

    def add_bv(raw_bytes, target=None):
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        buf.extend(raw_bytes)
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(raw_bytes)}
        if target is not None:
            bv['target'] = target
        bviews.append(bv)
        return len(bviews) - 1

    def add_acc(arr, comp_type, acc_type, target=None, normalized=False, minmax=False):
        bv = add_bv(np.ascontiguousarray(arr).tobytes(), target=target)
        a = {
            'bufferView': bv,
            'componentType': comp_type,
            'count': int(len(arr)),
            'type': acc_type,
        }
        if normalized:
            a['normalized'] = True
        if minmax:
            a['min'] = np.asarray(arr).min(axis=0).tolist()
            a['max'] = np.asarray(arr).max(axis=0).tolist()
        accs.append(a)
        return len(accs) - 1

    pos = mesh['pos'].astype(np.float32)
    nor = mesh['nor'].astype(np.float32)
    uv = mesh['uv'].astype(np.float32)
    joints = mesh['joints'].astype(np.uint8)
    # Normalize uint8 weights so every vertex sums strictly to 255!
    w_f = np.clip(mesh['weights'], 0.0, 1.0)
    w_sum = np.maximum(w_f.sum(axis=1, keepdims=True), 1e-9)
    w_u8 = np.round((w_f / w_sum) * 255.0).astype(np.int32)
    w_u8[:, 0] += 255 - w_u8.sum(axis=1)
    w_u8 = np.clip(w_u8, 0, 255).astype(np.uint8)

    use_u16 = len(pos) < 65535
    idx_arr = mesh['faces'].ravel().astype(np.uint16 if use_u16 else np.uint32)
    idx_code = 5123 if use_u16 else 5125

    a_pos = add_acc(pos, 5126, 'VEC3', target=34962, minmax=True)
    a_nor = add_acc(nor, 5126, 'VEC3', target=34962)
    a_uv = add_acc(uv, 5126, 'VEC2', target=34962)
    a_jnt = add_acc(joints, 5121, 'VEC4', target=34962)
    a_wgt = add_acc(w_u8, 5121, 'VEC4', target=34962, normalized=True)
    a_idx = add_acc(idx_arr, idx_code, 'SCALAR', target=34963)
    a_ibm = add_acc(ibm.reshape(len(ibm), 16).astype(np.float32), 5126, 'MAT4')
    bv_img = add_bv(atlas_webp_bytes)

    nodes = []
    children = {i: [] for i in range(len(joints_def))}
    for i, (_, parent, _) in enumerate(joints_def):
        if parent >= 0:
            children[parent].append(i)
    for i, (jname, parent, _) in enumerate(joints_def):
        nd = {'name': jname, 'translation': local_pos[i].tolist()}
        if children[i]:
            nd['children'] = children[i]
        nodes.append(nd)
    mesh_node_idx = len(nodes)
    nodes.append({'name': f'{name}_mesh', 'mesh': 0, 'skin': 0})

    anims = []
    for clip in clips:
        a_t = add_acc(clip['times'], 5126, 'SCALAR', minmax=True)
        samplers, channels = [], []
        for j_idx, tr_path, vals, interp in clip['tracks']:
            acc_type = 'VEC4' if tr_path == 'rotation' else 'VEC3'
            a_v = add_acc(vals.astype(np.float32), 5126, acc_type)
            s_idx = len(samplers)
            samplers.append({'input': a_t, 'output': a_v, 'interpolation': interp})
            channels.append({'sampler': s_idx, 'target': {'node': j_idx, 'path': tr_path}})
        anims.append({'name': clip['name'], 'samplers': samplers, 'channels': channels})

    gltf = {
        'asset': {'version': '2.0', 'generator': 'fresnel scripts/lathe/bird.py'},
        'scene': 0,
        'scenes': [{'name': name, 'nodes': [0, mesh_node_idx]}],
        'nodes': nodes,
        'skins': [{'name': f'{name}_skin', 'skeleton': 0, 'joints': list(range(len(joints_def))), 'inverseBindMatrices': a_ibm}],
        'images': [{'bufferView': bv_img, 'mimeType': 'image/webp', 'name': f'{name}_atlas'}],
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
        'textures': [{'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': 0}}}],
        'materials': [{
            'name': f'{name}_mat',
            'alphaMode': 'MASK',
            'alphaCutoff': alpha_cutoff,
            'doubleSided': False,
            'pbrMetallicRoughness': {
                'baseColorTexture': {'index': 0},
                'metallicFactor': 0.0,
                'roughnessFactor': 0.78,
            },
        }],
        'meshes': [{
            'name': name,
            'primitives': [{
                'attributes': {
                    'POSITION': a_pos,
                    'NORMAL': a_nor,
                    'TEXCOORD_0': a_uv,
                    'JOINTS_0': a_jnt,
                    'WEIGHTS_0': a_wgt,
                },
                'indices': a_idx,
                'material': 0,
            }],
        }],
        'animations': anims,
        'extensionsUsed': ['EXT_texture_webp'],
        'extensionsRequired': ['EXT_texture_webp'],
        'bufferViews': bviews,
        'accessors': accs,
        'buffers': [{'byteLength': len(buf)}],
    }

    while len(buf) % 4:
        buf.append(0)
    gltf['buffers'][0]['byteLength'] = len(buf)
    jbytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(jbytes) % 4:
        jbytes += b' '
    total = 12 + 8 + len(jbytes) + 8 + len(buf)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(jbytes), 0x4E4F534A))
        f.write(jbytes)
        f.write(struct.pack('<II', len(buf), 0x4E4942))
        f.write(buf)
    return total


# ---------------------------------------------------------------------------
# Fast CPU software renderer for check sheets, close-ups & pose verification
# ---------------------------------------------------------------------------

def skin_pose(mesh, joints_def, local_pos, ibm, clip=None, t=0.0):
    """Evaluate a simple CPU linear-blend skin pose for inspection rendering."""
    n_j = len(joints_def)
    t_loc = local_pos.copy()
    r_loc = np.tile(np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float32), (n_j, 1))
    s_loc = np.ones((n_j, 3), dtype=np.float32)

    if clip is not None:
        ts = clip['times']
        t_c = float(np.clip(t, ts[0], ts[-1]))
        idx = int(np.clip(np.searchsorted(ts, t_c, side='right') - 1, 0, len(ts) - 2))
        f = 0.0 if ts[idx + 1] <= ts[idx] else (t_c - ts[idx]) / (ts[idx + 1] - ts[idx])
        for j_i, tr_path, vals, interp in clip['tracks']:
            v = vals[idx] if interp == 'STEP' else (vals[idx] * (1.0 - f) + vals[idx + 1] * f)
            if tr_path == 'translation':
                t_loc[j_i] = v
            elif tr_path == 'rotation':
                nv = v / max(np.linalg.norm(v), 1e-9)
                r_loc[j_i] = nv
            elif tr_path == 'scale':
                s_loc[j_i] = v

    world = np.zeros((n_j, 4, 4), dtype=np.float64)
    for i, (_, parent, _) in enumerate(joints_def):
        m = np.eye(4, dtype=np.float64)
        m[:3, :3] = quat_to_mat(r_loc[i]) @ np.diag(s_loc[i])
        m[:3, 3] = t_loc[i]
        world[i] = m if parent < 0 else world[parent] @ m

    skin_m = np.array([world[i] @ ibm[i].T for i in range(n_j)], dtype=np.float64)
    pos = mesh['pos'].astype(np.float64)
    nor = mesh['nor'].astype(np.float64)
    jj = mesh['joints']
    ww = mesh['weights']
    out_p = np.zeros_like(pos)
    out_n = np.zeros_like(nor)
    for k in range(4):
        wk = ww[:, k:k + 1]
        mk = skin_m[jj[:, k]]
        out_p += wk * (np.einsum('nij,nj->ni', mk[:, :3, :3], pos) + mk[:, :3, 3])
        out_n += wk * np.einsum('nij,nj->ni', mk[:, :3, :3], nor)
    return out_p.astype(np.float32), norm(out_n).astype(np.float32), s_loc


def rasterize_mesh(pos, nor, uv, faces, atlas_rgba, way, right, up, scale, cx, cy, size, bg=(54, 66, 82), light_dir=(0.35, 0.72, 0.58), alpha_cutoff=0.45, contrast=1.0):
    """Exact CPU z-buffered textured rasterizer with alpha cutout & backface culling."""
    h, w = size
    img = np.empty((h, w, 3), dtype=np.float32)
    img[:] = bg
    zbuf = np.full((h, w), -1e9, dtype=np.float32)
    mask = np.zeros((h, w), dtype=bool)
    ah, aw = atlas_rgba.shape[:2]
    ld = np.asarray(light_dir, dtype=np.float32)
    ld /= np.linalg.norm(ld)
    way = np.asarray(way, dtype=np.float32)
    right = np.asarray(right, dtype=np.float32)
    up = np.asarray(up, dtype=np.float32)
    sx = cx + pos @ right * scale
    sy = cy - pos @ up * scale
    sz = pos @ way

    for f in faces:
        i0, i1, i2 = f[0], f[1], f[2]
        x0, x1, x2 = sx[i0], sx[i1], sx[i2]
        y0, y1, y2 = sy[i0], sy[i1], sy[i2]
        # Backface cull in screen space (glTF CCW front-facing -> screen signed area check).
        denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(denom) < 1e-6:
            continue
        # Check face normal vs view ray.
        fn = np.cross(pos[i1] - pos[i0], pos[i2] - pos[i0])
        if np.dot(fn, way) <= -1e-7:
            continue
        bx0 = max(0, int(math.floor(min(x0, x1, x2))))
        bx1 = min(w - 1, int(math.ceil(max(x0, x1, x2))))
        by0 = max(0, int(math.floor(min(y0, y1, y2))))
        by1 = min(h - 1, int(math.ceil(max(y0, y1, y2))))
        if bx1 < bx0 or by1 < by0:
            continue
        yy, xx = np.mgrid[by0:by1 + 1, bx0:bx1 + 1]
        w0 = ((y1 - y2) * (xx - x2) + (x2 - x1) * (yy - y2)) / denom
        w1 = ((y2 - y0) * (xx - x2) + (x0 - x2) * (yy - y2)) / denom
        w2 = 1.0 - w0 - w1
        inside = (w0 >= -0.002) & (w1 >= -0.002) & (w2 >= -0.002)
        if not inside.any():
            continue
        zz = w0 * sz[i0] + w1 * sz[i1] + w2 * sz[i2]
        sub_z = zbuf[by0:by1 + 1, bx0:bx1 + 1]
        cand = inside & (zz > sub_z)
        if not cand.any():
            continue
        u = w0[cand] * uv[i0, 0] + w1[cand] * uv[i1, 0] + w2[cand] * uv[i2, 0]
        v = w0[cand] * uv[i0, 1] + w1[cand] * uv[i1, 1] + w2[cand] * uv[i2, 1]
        tx = np.clip((u * (aw - 1)).round().astype(int), 0, aw - 1)
        ty = np.clip((v * (ah - 1)).round().astype(int), 0, ah - 1)
        tex = atlas_rgba[ty, tx]
        pass_a = (tex[:, 3] / 255.0) >= alpha_cutoff
        if not pass_a.any():
            continue
        ys_c, xs_c = np.where(cand)
        ys_c, xs_c = ys_c[pass_a], xs_c[pass_a]
        nn = w0[ys_c, xs_c, None] * nor[i0] + w1[ys_c, xs_c, None] * nor[i1] + w2[ys_c, xs_c, None] * nor[i2]
        nn = norm(nn)
        shade = 0.72 + 0.34 * np.clip(nn @ ld, 0.0, 1.0)
        col = tex[pass_a, :3].astype(np.float32) * shade[:, None]
        if contrast != 1.0:
            col = 128.0 + (col - 128.0) * contrast
        sub_z[ys_c, xs_c] = zz[ys_c, xs_c]
        img[by0 + ys_c, bx0 + xs_c] = col.clip(0, 255)
        mask[by0 + ys_c, bx0 + xs_c] = True
    return img.astype(np.uint8), mask


def make_check_sheet(mesh_part, atlas_rgba, sheet_path, views, out_jpg, title):
    """Build 8-view check sheet: Row 1 drawing, Row 2 textured model, Row 3 red-diff overlay."""
    figs = figures(sheet_path)
    cells = []
    matches = []
    for k in range(8):
        v = views[k]
        s_raw, drawn = figs[k]
        h, w = s_raw.shape
        ren, mask = rasterize_mesh(
            mesh_part['pos'], mesh_part['nor'], mesh_part['uv'], mesh_part['faces'],
            atlas_rgba, v['way'], v['right'], v['up'], v['scale'], v['cx'], v['cy'], (h, w),
            bg=(48, 56, 68),
        )
        # Match against the drawing silhouette!
        dm = v['mask']
        iou = float((mask & dm).sum() / max((mask | dm).sum(), 1))
        matches.append(iou)
        # Paint red diff overlay (red = model outside drawing, cyan = drawing missing from model).
        diff = ren.astype(np.float32).copy()
        extra = mask & ~dm
        missing = dm & ~mask
        diff[extra] = diff[extra] * 0.35 + np.array([255.0, 30.0, 30.0]) * 0.65
        diff[missing] = np.array([40.0, 210.0, 255.0])
        # Crop tightly around union bbox!
        u_mask = dm | mask
        b = box(u_mask)
        pad = 14
        cut = (slice(max(0, b[0] - pad), min(h, b[1] + pad)), slice(max(0, b[2] - pad), min(w, b[3] + pad)))
        d_clean = np.where(dm[..., None], drawn, np.array([48.0, 56, 68])).clip(0, 255).astype(np.uint8)
        cells.append((d_clean[cut], ren[cut], diff.clip(0, 255).astype(np.uint8)[cut], NAMES[k], iou))

    cell_h = 260
    rows_img = []
    for row_idx in range(3):
        parts = []
        for c in cells:
            im = Image.fromarray(c[row_idx])
            nw = max(1, round(im.width * cell_h / im.height))
            tile = im.resize((nw, cell_h), Image.LANCZOS)
            if row_idx == 0:
                dr = ImageDraw.Draw(tile)
                dr.text((4, 4), f'{c[3]} ({c[4]:.0%})', fill=(255, 232, 120))
            parts.append(np.asarray(tile))
        # Pad cell widths evenly across rows
        rows_img.append(parts)
    col_ws = [max(rows_img[r][c].shape[1] for r in range(3)) for c in range(8)]
    row_ws = sum(col_ws)
    canvas = Image.new('RGB', (row_ws, cell_h * 3 + 32), (24, 28, 34))
    dr = ImageDraw.Draw(canvas)
    dr.text((10, 8), f'{title}  |  mean IoU: {np.mean(matches):.1%}  min: {np.min(matches):.1%}  max: {np.max(matches):.1%}  |  red = extra, cyan = missing', fill=(240, 240, 240))
    for r in range(3):
        x = 0
        for c in range(8):
            arr = rows_img[r][c]
            canvas.paste(Image.fromarray(arr), (x + (col_ws[c] - arr.shape[1]) // 2, 32 + r * cell_h))
            x += col_ws[c]
    os.makedirs(os.path.dirname(out_jpg), exist_ok=True)
    canvas.save(out_jpg, 'JPEG', quality=92)
    return matches


def render_tile(mesh, atlas_rgba, way, right, up, size=(320, 320), pad=0.14, focus_box=None, label_txt='', contrast=1.0, bg=(42, 50, 62)):
    pos = mesh['pos']
    if focus_box is not None:
        lo, hi = np.asarray(focus_box[0]), np.asarray(focus_box[1])
        center = 0.5 * (lo + hi)
        span = float(np.ptp(np.stack([lo, hi]), axis=0).max())
    else:
        center = 0.5 * (pos.min(0) + pos.max(0))
        # Compute projected extents along right & up.
        p_r = pos @ right
        p_u = pos @ up
        span = max(float(np.ptp(p_r)), float(np.ptp(p_u)), 1e-3)
        center = center  # re-center cleanly in screen space below
    scale = (min(size) * (1.0 - 2.0 * pad)) / max(span, 1e-4)
    cx = size[0] * 0.5 - float(center @ right) * scale
    cy = size[1] * 0.5 + float(center @ up) * scale
    img, _ = rasterize_mesh(
        pos, mesh['nor'], mesh['uv'], mesh['faces'],
        atlas_rgba, way, right, up, scale, cx, cy, (size[1], size[0]),
        bg=bg, contrast=contrast,
    )
    tile = Image.fromarray(img)
    if label_txt:
        ImageDraw.Draw(tile).text((6, 6), label_txt, fill=(255, 228, 128))
    return tile


def make_details_sheet(cfg, stand_mesh, fly_mesh, mid_fly, far_fly, atlas_rgba, joints_def, local_pos, ibm, clips, out_jpg):
    """Render close-ups of head/beak/eye/feet, wing front-edge/top/bottom, double-contrast, Flap strip & LODs."""
    tile_sz = (320, 260)
    # Cardinal bases
    def view_basis(az_deg, el_deg=0.0):
        az = math.radians(az_deg)
        el = math.radians(el_deg)
        way = np.array([math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)])
        right = np.array([math.cos(az), 0.0, -math.sin(az)])
        up = norm(np.cross(way, right))
        return way, right, up

    rows = []
    db = cfg.get('details_boxes', {})
    fy = float(cfg['fly_body_y_offset'])
    s_head = tuple(db.get('stand_head', [[-0.06, 0.33, 0.05], [0.06, 0.43, 0.22]]))
    s_feet = tuple(db.get('stand_feet', [[-0.09, -0.005, -0.02], [0.09, 0.12, 0.11]]))
    f_wing = tuple(db.get('fly_wing', [[0.28, fy, -0.22], [0.72, fy + 0.22, 0.18]]))
    f_body = tuple(db.get('fly_body', [[-0.08, fy, -0.28], [0.08, fy + 0.24, 0.28]]))
    to_box = tuple(db.get('takeoff', [[-0.55, 0.0, -0.35], [0.55, 0.85, 0.40]]))
    wr_box = tuple(db.get('wing_root', [[-0.08, fy + 0.04, -0.05], [0.42, fy + 0.24, 0.18]]))
    rows.append([
        render_tile(stand_mesh, atlas_rgba, *view_basis(90), tile_sz, pad=0.08, focus_box=s_head, label_txt='Stand head (L)'),
        render_tile(stand_mesh, atlas_rgba, *view_basis(0), tile_sz, pad=0.08, focus_box=s_head, label_txt='Stand beak (F)'),
        render_tile(stand_mesh, atlas_rgba, *view_basis(270), tile_sz, pad=0.08, focus_box=s_head, label_txt='Stand head (R)'),
        render_tile(stand_mesh, atlas_rgba, *view_basis(90, 0), tile_sz, pad=0.08, focus_box=s_head, label_txt='2x contrast eye', contrast=2.0),
        render_tile(stand_mesh, atlas_rgba, *view_basis(35, 18), tile_sz, pad=0.06, focus_box=s_feet, label_txt='Stand feet'),
    ])
    rows.append([
        render_tile(fly_mesh, atlas_rgba, *view_basis(0, 2), tile_sz, pad=0.08, label_txt='Fly front (airfoil!)'),
        render_tile(fly_mesh, atlas_rgba, *view_basis(0, 88), tile_sz, pad=0.08, label_txt='Fly dorsal (top)'),
        render_tile(fly_mesh, atlas_rgba, *view_basis(0, -88), tile_sz, pad=0.08, label_txt='Fly ventral (bot)'),
        render_tile(fly_mesh, atlas_rgba, *view_basis(20, 85), tile_sz, pad=0.08, focus_box=f_wing, label_txt='Wingtip cutouts'),
        render_tile(fly_mesh, atlas_rgba, *view_basis(90, 4), tile_sz, pad=0.08, focus_box=f_body, label_txt='Fly body (L)'),
    ])
    flap_clip = next(c for c in clips if c['name'] == 'Flap')
    flap_tiles = []
    for lbl, t in [('Flap 0.0s', 0.0), ('Flap 0.2s (up)', 0.2), ('Flap 0.4s', 0.4), ('Flap 0.6s (dn)', 0.6)]:
        p, n, _ = skin_pose(fly_mesh, joints_def, local_pos, ibm, flap_clip, t)
        posed = {**fly_mesh, 'pos': p, 'nor': n}
        flap_tiles.append(render_tile(posed, atlas_rgba, *view_basis(35, 16), tile_sz, pad=0.14, label_txt=lbl))
    rows.append(flap_tiles + [render_tile(fly_mesh, atlas_rgba, *view_basis(0, -82), tile_sz, pad=0.10, label_txt='Wing under 2x', contrast=2.0)])
    to_clip = next(c for c in clips if c['name'] == 'TakeOff')
    both_mesh = merge_parts([stand_mesh, fly_mesh])
    to_tiles = []
    for lbl, t in [('TO 0.00s (stand)', 0.00), ('TO 0.067s (f2 st)', 0.067), ('TO 0.101s (f3 fly)', 0.101), ('TO 0.25s (climb)', 0.25), ('TO 0.55s (wing up)', 0.55)]:
        p, n, _ = skin_pose(both_mesh, joints_def, local_pos, ibm, to_clip, t)
        posed = {**both_mesh, 'pos': p, 'nor': n}
        to_tiles.append(render_tile(posed, atlas_rgba, *view_basis(50, 12), tile_sz, pad=0.14, focus_box=to_box, label_txt=lbl))
    rows.append(to_tiles)
    # Row 5: LOD comparison (Near / Mid / Far / Far top / Wing root seam)
    rows.append([
        render_tile(fly_mesh, atlas_rgba, *view_basis(35, 18), tile_sz, pad=0.10, label_txt='Near flying'),
        render_tile(mid_fly, atlas_rgba, *view_basis(35, 18), tile_sz, pad=0.10, label_txt='Mid flying'),
        render_tile(far_fly, atlas_rgba, *view_basis(35, 18), tile_sz, pad=0.10, label_txt='Far flying'),
        render_tile(far_fly, atlas_rgba, *view_basis(0, 88), tile_sz, pad=0.10, label_txt='Far top'),
        render_tile(fly_mesh, atlas_rgba, *view_basis(0, 2), tile_sz, pad=0.06, focus_box=wr_box, label_txt='Wing root seam'),
    ])
    w = tile_sz[0] * 5
    h = tile_sz[1] * len(rows)
    sheet = Image.new('RGB', (w, h), (20, 24, 30))
    for ri, row in enumerate(rows):
        for ci, tile in enumerate(row):
            sheet.paste(tile, (ci * tile_sz[0], ri * tile_sz[1]))
    os.makedirs(os.path.dirname(out_jpg), exist_ok=True)
    sheet.save(out_jpg, 'JPEG', quality=92)


# ---------------------------------------------------------------------------
# Main build pipeline
# ---------------------------------------------------------------------------

def _beak_kwargs(bcfg, is_far=False):
    return dict(
        root_flare=(not is_far and bool(bcfg.get('root_flare', True))),
        pouch_depth=float(bcfg.get('pouch_depth', 0.0)),
        hook_start=float(bcfg.get('hook_start', 0.0)),
        flare_amp=float(bcfg.get('flare_amp', 0.10)),
        gonys_amp=float(bcfg.get('gonys_amp', 0.0)),
        top_arch=float(bcfg.get('top_arch', 0.0)),
        cere_bump=float(bcfg.get('cere_bump', 0.0)),
        cere_pos=float(bcfg.get('cere_pos', 0.18)),
        straight_shaft=bool(bcfg.get('straight_shaft', False)),
        pouch_neck_z=bcfg.get('pouch_neck_z', None),
    )


def join_stand_body_and_head(s_body, s_head, n_slices, n_rings, n_lat, n_lon, stitch_neck=False):
    """Eliminate the collar step between stand_body and stand_head.

    When stitch_neck=True, remove stand_body's top end-cap disc and pinched final ring,
    and stitch stand_head's bottom ring 1:1 (position, normal, and skin weights!) directly
    onto stand_body's open upper neck ring so turning the head in Idle_Look never exposes
    a flat cap disc, horizontal cut, or spike."""
    b_pos = s_body['pos'].astype(np.float64)
    b_nor = s_body['nor'].astype(np.float64)
    b_faces = s_body['faces'].astype(np.int32)
    h_pos = s_head['pos'].astype(np.float64)
    h_nor = s_head['nor'].astype(np.float64)
    h_faces = s_head['faces'].astype(np.int32)

    b_stride = n_rings + 1
    h_stride = n_lon + 1

    if stitch_neck and n_slices >= 4:
        open_si = n_slices - 2
        end_ring_start = (n_slices - 1) * b_stride
        end_ring_end = n_slices * b_stride
        end_pole_idx = n_slices * b_stride + 1
        is_drop = ((b_faces >= end_ring_start) & (b_faces < end_ring_end)) | (b_faces == end_pole_idx)
        b_faces_open = b_faces[~is_drop.any(axis=1)]

        open_row = b_pos[open_si * b_stride : open_si * b_stride + n_rings].copy()
        open_cx = float(open_row[:, 0].mean())
        open_cy = float(open_row[:, 1].mean())
        open_cz = float(open_row[:, 2].mean())

        # Move unused pinched top ring & pole vertices safely to the open ring centroid (keeps bounds clean).
        b_pos[end_ring_start:end_ring_end] = np.array([open_cx, open_cy, open_cz])
        if end_pole_idx < len(b_pos):
            b_pos[end_pole_idx] = np.array([open_cx, open_cy, open_cz])

        def make_periodic_interp(th_src, val_src):
            order = np.argsort(th_src)
            ts = th_src[order]
            vs = val_src[order]
            ts_pad = np.concatenate([[ts[-1] - 2.0 * math.pi], ts, [ts[0] + 2.0 * math.pi]])
            vs_pad = np.concatenate([vs[-1:], vs, vs[:1]], axis=0)
            def query(th_q):
                if vs.ndim == 1:
                    return np.interp(th_q, ts_pad, vs_pad)
                return np.stack([np.interp(th_q, ts_pad, vs_pad[:, c]) for c in range(vs.shape[1])], axis=-1)
            return query

        th_b = np.arctan2(open_row[:, 0] - open_cx, open_row[:, 2] - open_cz)
        pos_b_fn = make_periodic_interp(th_b, open_row)

        # Stitch s_head ring 0 EXACTLY onto stand_body's open neck ring polyline!
        h_r0_orig = h_pos[:h_stride].copy()
        th_h = np.arctan2(h_r0_orig[:, 0] - open_cx, h_r0_orig[:, 2] - open_cz)
        r0_snapped = pos_b_fn(th_h)
        r0_snapped[-1] = r0_snapped[0]
        h_pos[:h_stride] = r0_snapped

        # Smoothly remap any lower head rings below y_lock monotonically between ring 0's tilted edge & y_lock!
        y_bot_orig = float(h_r0_orig[:, 1].min())
        h_y_top = float(h_pos[:, 1].max())
        y_lock = max(float(r0_snapped[:, 1].max()) + 0.012, y_bot_orig + 0.42 * (h_y_top - y_bot_orig))
        # Ensure we never move beak/eye zone (cap y_lock well below mid-head!)
        y_lock = min(y_lock, y_bot_orig + 0.46 * (h_y_top - y_bot_orig))
        orig_ys = np.array([float(h_pos[i * h_stride : (i + 1) * h_stride, 1].mean()) for i in range(n_lat)])
        below_idx = [i for i in range(1, n_lat - 1) if orig_ys[i] < y_lock]
        if below_idx:
            # Fraction of vertical travel between ring 0's exact rim and y_lock
            denom = max(y_lock - float(orig_ys[0]), 1e-4)
            for i in below_idx:
                s = np.clip((orig_ys[i] - float(orig_ys[0])) / denom, 0.0, 1.0)
                # Ensure strictly monotonic spacing above ring 0 even if orig_ys[i] <= open_cy
                s_min = i / float(len(below_idx) + 1)
                s_eff = max(s_min, s)
                y_target = r0_snapped[:, 1] * (1.0 - s_eff) + y_lock * s_eff
                h_pos[i * h_stride : (i + 1) * h_stride, 1] = y_target
                # Ease (x, z) softly from snapped ring 0 -> original head profile!
                w_xz = 1.0 - (s_eff ** 0.85)
                h_pos[i * h_stride : (i + 1) * h_stride, 0] = (
                    h_pos[i * h_stride : (i + 1) * h_stride, 0] * (1.0 - w_xz) + r0_snapped[:, 0] * w_xz
                )
                h_pos[i * h_stride : (i + 1) * h_stride, 2] = (
                    h_pos[i * h_stride : (i + 1) * h_stride, 2] * (1.0 - w_xz) + r0_snapped[:, 2] * w_xz
                )

        # Gentle vertical ring smoothing over rings i=1..min(4, n_lat-2) while ring 0 stays pinned to s_body!
        n_sm = min(4, n_lat - 2)
        for _ in range(3):
            tmp = h_pos.copy()
            for i in range(1, n_sm):
                sm = 0.22 * tmp[(i - 1) * h_stride : i * h_stride] + 0.56 * tmp[i * h_stride : (i + 1) * h_stride] + 0.22 * tmp[(i + 1) * h_stride : (i + 2) * h_stride]
                h_pos[i * h_stride : (i + 1) * h_stride, 0] = sm[:, 0]
                h_pos[i * h_stride : (i + 1) * h_stride, 2] = sm[:, 2]
            for i in range(n_sm + 1):
                a = i * h_stride
                b = a + n_lon
                mid = 0.5 * (h_pos[a] + h_pos[b])
                h_pos[a] = mid
                h_pos[b] = mid

        # Recompute clean outward normals on the open body tube & stitched head, then share ring-0 normals!
        b_nor_clean = compute_vertex_normals(b_pos, b_faces_open).astype(np.float64)
        h_nor_clean = compute_vertex_normals(h_pos, h_faces).astype(np.float64)
        for si in range(open_si + 1):
            r0, r1 = si * b_stride, (si + 1) * b_stride
            cz = float(b_pos[r0:r1, 2].mean())
            rad = np.column_stack([b_pos[r0:r1, 0], np.zeros(b_stride), b_pos[r0:r1, 2] - cz])
            flip = np.einsum('ij,ij->i', b_nor_clean[r0:r1], rad) < -0.05
            b_nor_clean[r0:r1][flip] *= -1.0
        for i in range(n_lat):
            r0, r1 = i * h_stride, (i + 1) * h_stride
            cz = float(h_pos[r0:r1, 2].mean())
            rad = np.column_stack([h_pos[r0:r1, 0], np.zeros(h_stride), h_pos[r0:r1, 2] - cz])
            flip = np.einsum('ij,ij->i', h_nor_clean[r0:r1], rad) < -0.05
            h_nor_clean[r0:r1][flip] *= -1.0

        b_nor_open = b_nor_clean[open_si * b_stride : open_si * b_stride + n_rings].copy()
        h_nor_r0 = h_nor_clean[:n_lon].copy()
        th_h_u = np.arctan2(h_pos[:n_lon, 0] - open_cx, h_pos[:n_lon, 2] - open_cz)
        n_b_on_h = make_periodic_interp(th_b, b_nor_open)(th_h)
        n_h_on_b = make_periodic_interp(th_h_u, h_nor_r0)(th_b)
        shared_h0 = norm(0.5 * h_nor_clean[:h_stride] + 0.5 * n_b_on_h)
        shared_h0[-1] = shared_h0[0]
        shared_b0 = norm(0.5 * b_nor_open + 0.5 * n_h_on_b)
        h_nor_clean[:h_stride] = shared_h0
        b_nor_clean[open_si * b_stride : open_si * b_stride + n_rings] = shared_b0
        b_nor_clean[open_si * b_stride + n_rings] = shared_b0[0]

        for si in range(open_si + 1):
            a = si * b_stride
            b = a + n_rings
            avg = norm(b_nor_clean[a] + b_nor_clean[b])
            b_nor_clean[a] = avg
            b_nor_clean[b] = avg
        for i in range(n_lat):
            a = i * h_stride
            b = a + n_lon
            avg = norm(h_nor_clean[a] + h_nor_clean[b])
            h_nor_clean[a] = avg
            h_nor_clean[b] = avg

        # Match EXACT skin weights at the stitched ring so Idle_Look rotation NEVER separates head & body!
        h_j_out = s_head['joints'].copy()
        h_w_out = s_head['weights'].astype(np.float64).copy()
        if 'weights' in s_body and 'joints' in s_body:
            b_w_open = s_body['weights'][open_si * b_stride : open_si * b_stride + n_rings].astype(np.float64)
            b_j_open = s_body['joints'][open_si * b_stride : open_si * b_stride + n_rings]
            # Extract real head-joint weight (joint 3) along open_si (handles dummy zero_w during atlas bake too)
            if (b_j_open[:, 1] == 3).any() or (b_j_open[:, 0] == 3).any():
                b_wh = np.where(b_j_open[:, 1] == 3, b_w_open[:, 1], np.where(b_j_open[:, 0] == 3, b_w_open[:, 0], 0.0))
                wh_on_h = np.clip(make_periodic_interp(th_b, b_wh)(th_h), 0.0, 1.0)
                wh_on_h[-1] = wh_on_h[0]
                n_ease = min(4, n_lat - 2)
                for i in range(n_ease + 1):
                    alpha = i / float(max(1, n_ease + 1))
                    # Smooth ease from exact body weight at ring 0 -> head's own weight at ring n_ease+1
                    r0, r1 = i * h_stride, (i + 1) * h_stride
                    w_orig = h_w_out[r0:r1, 1]
                    w_new = np.clip(wh_on_h * (1.0 - alpha) + np.maximum(w_orig, wh_on_h) * alpha, 0.0, 1.0)
                    if i == 0:
                        w_new = wh_on_h
                    w_new[-1] = w_new[0]
                    h_j_out[r0:r1, 0] = 2
                    h_j_out[r0:r1, 1] = 3
                    h_w_out[r0:r1, 0] = 1.0 - w_new
                    h_w_out[r0:r1, 1] = w_new
                    h_w_out[r0:r1, 2:] = 0.0

        s_body_out = {**s_body, 'pos': b_pos.astype(np.float32), 'nor': b_nor_clean.astype(np.float32), 'faces': b_faces_open.astype(np.int32)}
        s_head_out = {**s_head, 'pos': h_pos.astype(np.float32), 'nor': h_nor_clean.astype(np.float32), 'joints': h_j_out, 'weights': h_w_out.astype(np.float32)}
        return s_body_out, s_head_out

    b_ring_pts = b_pos[:n_slices * b_stride]
    b_y_top = float(b_ring_pts[:, 1].max())
    # Estimate body neck centerline (x=0, z=mean z of top 3 slices below cap)
    top_slice = max(0, n_slices - 4)
    upper_b = b_pos[top_slice * b_stride:(n_slices - 1) * b_stride]
    neck_z0 = float(upper_b[:, 2].mean())

    # Fit smooth cylindrical lookup r_body(y, theta) from upper slices of s_body (excluding pole)
    y_bot = float(h_pos[:h_stride, 1].min())
    y_hi_blend = float(h_pos[min(3, n_lat - 1) * h_stride, 1])
    y_span_b = max(b_y_top - y_bot, 0.008)
    # Build body upper surface KDTree (excluding the pinched very top cap slice if tapered)
    body_end = max(1, n_slices - 1) * b_stride
    tree_pts = b_pos[:body_end]
    # Also compute exact radial profile of upper body rings near y_bot..b_y_top
    b_slice_ys = b_pos[:n_slices * b_stride:b_stride, 1]
    b_slice_cz = np.array([b_pos[si * b_stride:(si + 1) * b_stride, 2].mean() for si in range(n_slices)])

    # For rings i=0..3 of stand_head, blend position & normal smoothly onto s_body's outer surface!
    # Also ensure ring 0 sits flush (tiny +0.4% outward so z-buffer never shows body collar peeking out!).
    valid_b_slices = np.arange(max(0, n_slices - 6), max(1, n_slices - 1))
    b_sample_pts = np.concatenate([b_pos[si * b_stride:(si + 1) * b_stride] for si in valid_b_slices], axis=0)
    b_sample_nrs = np.concatenate([b_nor[si * b_stride:(si + 1) * b_stride] for si in valid_b_slices], axis=0)
    # Nearest neighbor in (y, theta) space normalized cleanly
    b_cz_s = np.interp(b_sample_pts[:, 1], b_slice_ys, b_slice_cz)
    b_th = np.arctan2(b_sample_pts[:, 0], b_sample_pts[:, 2] - b_cz_s)
    # Query using a cylindrical 3D embedding so theta wraps seamlessly at +-pi!
    h_span_all = max(float(h_pos[:, 1].max() - y_bot), 0.01)
    y_scale = 2.4 / max(y_span_b + 0.015, 0.02)
    b_emb = np.column_stack([np.sin(b_th), np.cos(b_th), (b_sample_pts[:, 1] - y_bot) * y_scale])
    kdt = cKDTree(b_emb)

    # First ensure s_body's upper dome rim (si = n_slices - 1 and pole) doesn't flare outward like a collar:
    # Tuck the very top ring of s_body cleanly inside stand_head (keeping silhouette slices below intact!).
    if n_slices >= 4:
        ref_si = n_slices - 2
        ref_pts = b_pos[ref_si * b_stride:(ref_si + 1) * b_stride]
        ref_cz = float(ref_pts[:, 2].mean())
        ref_cy = float(ref_pts[:, 1].mean())
        last_si = n_slices - 1
        l_pts = b_pos[last_si * b_stride:(last_si + 1) * b_stride]
        l_pts[:, 0] = ref_pts[:, 0] * 0.86
        l_pts[:, 2] = ref_cz + (ref_pts[:, 2] - ref_cz) * 0.86
        l_pts[:, 1] = ref_pts[:, 1] + 0.25 * max(b_y_top - ref_cy, 0.002)
        b_pos[last_si * b_stride:(last_si + 1) * b_stride] = l_pts
        # Pole vertex sits cleanly centered inside the neck
        b_pos[n_slices * b_stride + 1] = [0.0, float(l_pts[:, 1].mean()), ref_cz]

    # Blend the bottom 4 rings of stand_head smoothly onto s_body's real contour!
    n_blend = min(4, n_lat - 2)
    blend_ws = [1.0, 0.72, 0.40, 0.14][:n_blend]
    for i in range(n_blend):
        bw = blend_ws[i]
        row = h_pos[i * h_stride:(i + 1) * h_stride]
        y_q = row[:, 1]
        cz_q = np.interp(y_q, b_slice_ys, b_slice_cz)
        th_q = np.arctan2(row[:, 0], row[:, 2] - cz_q)
        q_emb = np.column_stack([np.sin(th_q), np.cos(th_q), (y_q - y_bot) * y_scale])
        dists, idxs = kdt.query(q_emb, k=4)
        iw = 1.0 / np.maximum(dists, 1e-4)
        iw /= iw.sum(axis=1, keepdims=True)
        tgt_r = np.sum(iw * np.hypot(b_sample_pts[idxs, 0], b_sample_pts[idxs, 2] - b_cz_s[idxs]), axis=1)
        cur_r = np.hypot(row[:, 0], row[:, 2] - cz_q)
        # Keep tiny overlap (+0.3% at ring 0) so stand_head skin wraps seamlessly around stand_body!
        new_r = cur_r * (1.0 - bw) + (tgt_r * (1.003 if i == 0 else 1.0)) * bw
        row[:, 0] = np.sin(th_q) * new_r
        row[:, 2] = cz_q + np.cos(th_q) * new_r
        h_pos[i * h_stride:(i + 1) * h_stride] = row

    # Gentle vertical ring smoothing over rings i=1..min(5, n_lat-2) removes any throat pinch or collar ripple!
    n_sm = min(5, n_lat - 2)
    for _ in range(3):
        tmp = h_pos.copy()
        for i in range(1, n_sm):
            prev_row = tmp[(i - 1) * h_stride:(i) * h_stride]
            cur_row = tmp[i * h_stride:(i + 1) * h_stride]
            next_row = tmp[(i + 1) * h_stride:(i + 2) * h_stride]
            # Smooth x and z while keeping exact ring y heights intact
            sm = 0.22 * prev_row + 0.56 * cur_row + 0.22 * next_row
            h_pos[i * h_stride:(i + 1) * h_stride, 0] = sm[:, 0]
            h_pos[i * h_stride:(i + 1) * h_stride, 2] = sm[:, 2]
        # Keep exact duplicate seam vertex equality across theta=0 / theta=2*pi
        for i in range(n_sm + 1):
            a = i * h_stride
            b = a + n_lon
            mid = 0.5 * (h_pos[a] + h_pos[b])
            h_pos[a] = mid
            h_pos[b] = mid

    # Recompute exact outward vertex normals directly from final triangle faces (never inherit inverted cap normals!).
    b_nor_clean = compute_vertex_normals(b_pos, s_body['faces']).astype(np.float64)
    h_nor_clean = compute_vertex_normals(h_pos, s_head['faces']).astype(np.float64)

    # Guarantee strictly outward radial orientation on both neck rings before blending.
    for si in range(n_slices):
        r0, r1 = si * b_stride, (si + 1) * b_stride
        cz = float(b_pos[r0:r1, 2].mean())
        rad = np.column_stack([b_pos[r0:r1, 0], np.zeros(b_stride), b_pos[r0:r1, 2] - cz])
        flip = np.einsum('ij,ij->i', b_nor_clean[r0:r1], rad) < -0.05
        b_nor_clean[r0:r1][flip] *= -1.0
    for i in range(n_lat):
        r0, r1 = i * h_stride, (i + 1) * h_stride
        cz = float(h_pos[r0:r1, 2].mean())
        rad = np.column_stack([h_pos[r0:r1, 0], np.zeros(h_stride), h_pos[r0:r1, 2] - cz])
        flip = np.einsum('ij,ij->i', h_nor_clean[r0:r1], rad) < -0.05
        h_nor_clean[r0:r1][flip] *= -1.0

    # Rebuild clean body normals lookup at upper neck slices and gently ease stand_head bottom 3 rings into them.
    b_sample_nrs_clean = np.concatenate([b_nor_clean[si * b_stride:(si + 1) * b_stride] for si in valid_b_slices], axis=0)
    for i in range(min(3, n_blend)):
        bw = [0.85, 0.50, 0.20][i]
        row = h_pos[i * h_stride:(i + 1) * h_stride]
        y_q = row[:, 1]
        cz_q = np.interp(y_q, b_slice_ys, b_slice_cz)
        th_q = np.arctan2(row[:, 0], row[:, 2] - cz_q)
        q_emb = np.column_stack([np.sin(th_q), np.cos(th_q), (y_q - y_bot) * y_scale])
        dists, idxs = kdt.query(q_emb, k=4)
        iw = 1.0 / np.maximum(dists, 1e-4)
        iw /= iw.sum(axis=1, keepdims=True)
        tgt_n = norm(np.sum(iw[..., None] * b_sample_nrs_clean[idxs], axis=1))
        rad = np.column_stack([row[:, 0], np.zeros(h_stride), row[:, 2] - cz_q])
        ok = np.einsum('ij,ij->i', tgt_n, rad) > 0.0
        eff_bw = np.where(ok, bw, 0.0)[:, None]
        h_nor_clean[i * h_stride:(i + 1) * h_stride] = norm(
            h_nor_clean[i * h_stride:(i + 1) * h_stride] * (1.0 - eff_bw) + tgt_n * eff_bw
        )

    # Enforce exact seam normal continuity across theta=0 / theta=2*pi on both s_body and s_head!
    for si in range(n_slices):
        a = si * b_stride
        b = a + n_rings
        avg = norm(b_nor_clean[a] + b_nor_clean[b])
        b_nor_clean[a] = avg
        b_nor_clean[b] = avg
    for i in range(n_lat):
        a = i * h_stride
        b = a + n_lon
        avg = norm(h_nor_clean[a] + h_nor_clean[b])
        h_nor_clean[a] = avg
        h_nor_clean[b] = avg

    s_body_out = {**s_body, 'pos': b_pos.astype(np.float32), 'nor': b_nor_clean.astype(np.float32)}
    s_head_out = {**s_head, 'pos': h_pos.astype(np.float32), 'nor': h_nor_clean.astype(np.float32)}
    return s_body_out, s_head_out


def blend_neck_atlas_seam(atlas_rgb, s_body_ref, s_head_ref, uv_body, uv_head, atlas_size=512, stitch_neck=False, n_slices=0, n_rings=0):
    """Run stand_body's neck color continuously into the bottom rings of stand_head
    so zero color/luminance step shows across the joined neck collar."""
    bx0 = int(round(uv_body[0] * atlas_size))
    by0 = int(round(uv_body[1] * atlas_size))
    bx1 = int(round(uv_body[2] * atlas_size))
    by1 = int(round(uv_body[3] * atlas_size))
    hx0 = int(round(uv_head[0] * atlas_size))
    hy0 = int(round(uv_head[1] * atlas_size))
    hx1 = int(round(uv_head[2] * atlas_size))
    hy1 = int(round(uv_head[3] * atlas_size))

    b_pos = s_body_ref['pos'].astype(np.float64)
    b_uv = s_body_ref['uv'].astype(np.float64)
    h_pos = s_head_ref['pos'].astype(np.float64)
    h_uv = s_head_ref['uv'].astype(np.float64)

    y_bot = float(h_pos[:, 1].min())
    y_top = float(h_pos[:, 1].max())
    y_band = y_bot + 0.24 * (y_top - y_bot)

    if stitch_neck and n_slices >= 4 and n_rings >= 4:
        # Sample body colors EXACTLY from the stitched open neck ring (zero bleed from lower chest/back!).
        open_si = n_slices - 2
        b_stride = n_rings + 1
        b_pts = b_pos[open_si * b_stride : (open_si + 1) * b_stride]
        b_uvs = b_uv[open_si * b_stride : (open_si + 1) * b_stride]
        b_px = np.clip((b_uvs[:, 0] * (atlas_size - 1)).round().astype(int), bx0, bx1 - 1)
        b_py = np.clip((b_uvs[:, 1] * (atlas_size - 1)).round().astype(int), by0, by1 - 1)
        b_col = atlas_rgb[b_py, b_px].astype(np.float32)
        kdt = cKDTree(b_pts)
    else:
        # Sample body vertices in upper neck overlap band
        b_near = b_pos[:, 1] >= (y_bot - 0.04 * (y_top - y_bot))
        if b_near.sum() < 12:
            return
        b_px = np.clip((b_uv[b_near, 0] * (atlas_size - 1)).round().astype(int), bx0, bx1 - 1)
        b_py = np.clip((b_uv[b_near, 1] * (atlas_size - 1)).round().astype(int), by0, by1 - 1)
        b_col = atlas_rgb[b_py, b_px].astype(np.float32)
        b_pts = b_pos[b_near]
        kdt = cKDTree(b_pts)

    # Build per-u body color along the bottom edge of stand_head chart using stand_head's bottom-ring UVs!
    cw = hx1 - hx0
    ch = hy1 - hy0
    # Sample target neck color across u in [0, 1] from body at y = y_bot + 0.05*(y_top-y_bot)
    h_low = (h_pos[:, 1] >= y_bot) & (h_pos[:, 1] <= y_band)
    if h_low.sum() < 8:
        return
    # Compute normalized horizontal column colors matching body neck at matching (x>=0, y, z)
    u_prof = np.zeros((cw, 3), dtype=np.float32)
    u_cnt = np.zeros(cw, dtype=np.float32)
    h_low_pts = h_pos[h_low]
    h_low_uv = h_uv[h_low]
    # Keep +X half (half-symmetric unwrap)
    pos_x = h_low_pts[:, 0] >= -1e-4
    if not pos_x.any():
        return
    dists, idxs = kdt.query(h_low_pts[pos_x], k=4)
    iw = 1.0 / np.maximum(dists, 1e-4)
    iw /= iw.sum(axis=1, keepdims=True)
    match_col = np.sum(iw[..., None] * b_col[idxs], axis=1)
    cols = np.clip(np.round(h_low_uv[pos_x, 0] * (atlas_size - 1)).astype(int) - hx0, 0, cw - 1)
    np.add.at(u_prof, cols, match_col)
    np.add.at(u_cnt, cols, 1.0)
    ok = u_cnt > 0
    if not ok.any():
        return
    xs = np.arange(cw)
    for c_i in range(3):
        u_prof[:, c_i] = np.interp(xs, xs[ok], u_prof[ok, c_i] / u_cnt[ok])
    u_prof = np.stack([gaussian_filter1d(u_prof[:, c_i], 1.8 if stitch_neck else 3.0, mode='nearest') for c_i in range(3)], axis=-1)

    # Smoothly cross-fade bottom of stand_head chart (v near hy1) from body's color -> head's color!
    blend_rows = max(8, int(round(ch * (0.40 if stitch_neck else 0.26))))
    y_start = hy1 - blend_rows
    patch = atlas_rgb[y_start:hy1, hx0:hx1].astype(np.float32)
    # Match overall brightness of upper neck edge smoothly too (prevents subtle white-balance band)
    head_ref_rows = atlas_rgb[max(hy0, y_start - 8):max(hy0 + 1, y_start), hx0:hx1].astype(np.float32)
    head_ref_col = np.median(head_ref_rows.reshape(-1, 3), axis=0)
    body_ref_col = np.median(u_prof, axis=0)
    # Gently tint head patch ONLY at the bottom band so upper eye/crown stays crisp & authentic!
    t = np.linspace(0.0, 1.0, blend_rows, dtype=np.float32)  # 0 at top of blend zone -> 1 at bottom collar
    w_b = (t * t * (3.0 - 2.0 * t))[:, None, None]
    out = patch * (1.0 - w_b) + u_prof[None, :, :] * w_b
    atlas_rgb[y_start:hy1, hx0:hx1] = out.clip(0, 255).astype(np.uint8)
    # Extend bottom padded gutter cleanly too
    p_y1 = min(atlas_size, hy1 + 3)
    if p_y1 > hy1:
        atlas_rgb[hy1:p_y1, hx0:hx1] = atlas_rgb[hy1 - 1:hy1, hx0:hx1]


def build_lod_geometry(cfg, stand_hull, fly_hull, wing_masks, wing_bbox, lod_name, src_stand, fly_hull_far=None):
    L = cfg['lods'][lod_name]
    uv = cfg['atlas_rects']
    dy_fly = cfg['fly_body_y_offset']

    # Joint weight helpers
    def stand_body_weights(pos):
        w_h = np.clip((pos[:, 1] - cfg['stand_neck_y'][0]) / (cfg['stand_neck_y'][1] - cfg['stand_neck_y'][0]), 0.0, 1.0)
        w_h = w_h * w_h * (3.0 - 2.0 * w_h)
        j = np.zeros((len(pos), 4), dtype=np.uint8)
        w = np.zeros((len(pos), 4), dtype=np.float32)
        j[:, 0], j[:, 1] = 2, 3
        w[:, 0], w[:, 1] = 1.0 - w_h, w_h
        return j, w

    def fly_body_weights(pos):
        w_h = np.clip((pos[:, 2] - cfg['fly_neck_z'][0]) / (cfg['fly_neck_z'][1] - cfg['fly_neck_z'][0]), 0.0, 1.0)
        w_h = w_h * w_h * (3.0 - 2.0 * w_h)
        j = np.zeros((len(pos), 4), dtype=np.uint8)
        w = np.zeros((len(pos), 4), dtype=np.float32)
        j[:, 0], j[:, 1] = 7, 8
        w[:, 0], w[:, 1] = 1.0 - w_h, w_h
        return j, w

    # Standing parts: separate high-res silky round head/crown dome + folded-wing torso + white square tail + feathered tall beak + articulated 3D legs/feet!
    s_max_r = float(cfg.get('stand_max_r', 0.14))
    f_max_r = float(cfg.get('fly_max_r', 0.14))
    if lod_name == 'far':
        s_body = loft_body_from_hull(
            stand_hull, cfg['stand_spine_full'], L['stand_slices'], L['stand_rings'],
            uv['stand_body'], stand_body_weights,
            max_r=s_max_r, smooth_sigma=(1.1, 1.3),
            tail_flatten=(0.24, 0.56),
            half_uv=True, head_boost=0.0,
            cap_start_offset=0.0, cap_end_offset=0.003,
        )
        sb = cfg['stand_beak']
        s_beak = build_beak(sb['root'], sb['tip'], sb['base_w'], sb['base_h'], sb['droop'], 2, 3, uv['beak'], 3, **_beak_kwargs(sb, is_far=True))
        lc = cfg['stand_legs']
        leg_uv = (uv['legs'][0], uv['legs'][1] + 0.28 * (uv['legs'][3] - uv['legs'][1]), uv['legs'][2], uv['legs'][1] + 0.66 * (uv['legs'][3] - uv['legs'][1]))
        leg_l = build_tube([[lc['hip_x'], lc['hip_y'], lc['hip_z']], [lc['foot_x'], 0.0, lc['foot_z']]], [lc['leg_r'], lc['leg_r'] * 0.9], 3, leg_uv, 4, cap_ends=False)
        leg_r = build_tube([[-lc['hip_x'], lc['hip_y'], lc['hip_z']], [-lc['foot_x'], 0.0, lc['foot_z']]], [lc['leg_r'], lc['leg_r'] * 0.9], 3, leg_uv, 5, cap_ends=False)
        stand_mesh = merge_parts([s_body, s_beak, leg_l, leg_r])
    else:
        s_body = loft_body_from_hull(
            stand_hull, cfg['stand_spine'], L['stand_slices'], L['stand_rings'],
            uv['stand_body'], stand_body_weights,
            max_r=s_max_r, smooth_sigma=(0.95, 1.15),
            tail_flatten=(0.24, 0.60),
            half_uv=True, head_boost=0.0,
            cap_start_offset=0.0, cap_end_offset=0.0,
        )
        s_head = build_standing_head(src_stand, cfg, uv['stand_head'], L['head_lat'], L['head_lon'], 2, 3)
        s_body, s_head = join_stand_body_and_head(
            s_body, s_head, L['stand_slices'], L['stand_rings'], L['head_lat'], L['head_lon'],
            stitch_neck=bool(cfg.get('stitch_neck', False)),
        )
        sb = cfg['stand_beak']
        s_beak = build_beak(sb['root'], sb['tip'], sb['base_w'], sb['base_h'], sb['droop'], L['beak_len'], L['beak_rad'], uv['beak'], 3, **_beak_kwargs(sb))
        s_legs = build_standing_legs(cfg, uv['legs'], 4, 5, detail=lod_name)
        s_parts = [s_body, s_head, s_beak, s_legs]
        if lod_name == 'near':
            s_parts.append(build_standing_tail_plate(cfg, uv['stand_body'], 2))
        stand_mesh = merge_parts(s_parts)

    # Flying parts (torso already shifted vertically by dy_fly inside hull!)
    use_fhn = 'fly_head_neck' in cfg
    f_spine_src = cfg['fly_spine_far'] if (lod_name == 'far' and 'fly_spine_far' in cfg) else cfg['fly_spine']
    f_hull_use = fly_hull_far if (lod_name == 'far' and fly_hull_far is not None) else fly_hull
    fly_spine = [[p[0], p[1] + dy_fly, p[2]] for p in f_spine_src]
    f_body = loft_body_from_hull(
        f_hull_use, fly_spine, L['fly_slices'], L['fly_rings'],
        uv['fly_body'], fly_body_weights,
        max_r=f_max_r, smooth_sigma=(1.1, 1.3),
        half_uv=True, head_boost=(0.0 if (use_fhn and lod_name != 'far') else float(cfg.get('fly_head_boost', 0.08))),
        cap_start_offset=0.0, cap_end_offset=(0.0 if (use_fhn and lod_name != 'far') else float(cfg.get('fly_cap_end_offset', 0.0))),
        head_cap_round=(False if (use_fhn and lod_name != 'far') else bool(cfg.get('fly_head_cap_round', False))),
    )
    fb = cfg['fly_beak']
    f_beak = build_beak(
        [fb['root'][0], fb['root'][1], fb['root'][2]],
        [fb['tip'][0], fb['tip'][1], fb['tip'][2]],
        fb['base_w'], fb['base_h'], fb['droop'],
        max(3, L['beak_len'] - 3), max(4, L['beak_rad'] - 3), uv['beak'], 8,
        **_beak_kwargs(fb, is_far=(lod_name == 'far')),
    )
    f_tail = build_tail_fan(cfg, uv['fly_tail'], 9, n_w=L['tail_w'], n_l=L['tail_l'])
    fly_parts = [f_body]
    if use_fhn and lod_name != 'far':
        fhn_uv = uv.get('fly_head', uv['fly_body'])
        fhn_lat = L.get('fly_head_lat', 10 if lod_name == 'near' else 6)
        fhn_lon = L.get('fly_head_lon', 16 if lod_name == 'near' else 10)
        fly_parts.append(build_flying_head_neck(cfg, fhn_uv, fhn_lat, fhn_lon, 7, 8))
    fly_parts.extend([f_beak, f_tail])
    if lod_name != 'far':
        fly_parts.append(build_flying_legs(cfg, uv['legs'], 10, detail=lod_name))
    w_l = build_wing(+1.0, cfg, wing_masks, wing_bbox, uv['wing_top'], uv['wing_bot'], 11, 12, 13, L['wing_span'], L['wing_chord'])
    w_r = build_wing(-1.0, cfg, wing_masks, wing_bbox, uv['wing_top'], uv['wing_bot'], 14, 15, 16, L['wing_span'], L['wing_chord'])
    fly_parts.extend([w_l, w_r])
    fly_mesh = merge_parts(fly_parts)

    return stand_mesh, fly_mesh


def build_bird(bird_dir, proof_dir=None, stand_hull_path=None, fly_hull_path=None):
    cfg_path = os.path.join(bird_dir, 'bird.json')
    cfg = json.load(open(cfg_path))
    prefix = cfg['prefix']
    src_stand = os.path.join(bird_dir, 'source', 'body.png')
    src_fly = os.path.join(bird_dir, 'source', 'flying-body.png')
    src_wing = os.path.join(bird_dir, 'source', 'wing.png')

    # Load raw Bloodlathe carved hulls (passed via CLI so committed bird.json stays path-clean!)
    stand_glb = Glb(stand_hull_path or cfg['stand_hull_glb'])
    s_pts = stand_glb.acc(stand_glb.g['meshes'][0]['primitives'][0]['attributes']['POSITION']).astype(np.float64)
    if 'stand_scale' in cfg:
        s_pts *= float(cfg['stand_scale'])

    fly_glb = Glb(fly_hull_path or cfg['fly_hull_glb'])
    f_pts = fly_glb.acc(fly_glb.g['meshes'][0]['primitives'][0]['attributes']['POSITION']).astype(np.float64)
    if 'fly_scale' in cfg:
        f_pts *= float(cfg['fly_scale'])
    if cfg.get('auto_center_x', False):
        f_pts[:, 0] -= 0.5 * (f_pts[:, 0].min() + f_pts[:, 0].max())
    f_pts[:, 1] += float(cfg['fly_body_y_offset'])

    sc = cfg['stand_hull_filter']
    stand_hull = HullVolume(
        s_pts, grid_res=120,
        filter_fn=lambda p: (p[:, 1] >= sc['min_body_y']) & ~((p[:, 2] > sc['beak_cut_z']) & (p[:, 1] > sc['beak_cut_y'])) & ~((p[:, 2] < sc['tail_icicle_z']) & (p[:, 1] < sc['tail_icicle_y'])),
    )
    fc = cfg['fly_hull_filter']
    def fly_filt(p):
        m = (p[:, 2] <= fc['beak_cut_z']) & ~((p[:, 2] < fc['leg_cut_z']) & (p[:, 1] < fc['leg_cut_y']))
        if 'head_cut_y' in fc and 'head_cut_z' in fc:
            m = m & ~((p[:, 1] > fc['head_cut_y']) & (p[:, 2] > fc['head_cut_z']))
        return m
    fly_hull = HullVolume(f_pts, grid_res=120, filter_fn=fly_filt)
    fly_hull_far = None
    if 'fly_spine_far' in cfg:
        fly_hull_far = HullVolume(
            f_pts, grid_res=96,
            filter_fn=lambda p: (p[:, 2] <= fc['beak_cut_z']) & ~((p[:, 2] < fc['leg_cut_z']) & (p[:, 1] < fc['leg_cut_y'])),
        )

    wing_masks, wing_bbox = segment_wing_sheet(src_wing)

    stand_near, fly_near = build_lod_geometry(cfg, stand_hull, fly_hull, wing_masks, wing_bbox, 'near', src_stand)

    # Bake single shared 512 x 512 RGBA atlas!
    S = int(cfg.get('atlas_size', 512))
    atlas_rgb = np.full((S, S, 3), 220, dtype=np.uint8)
    atlas_alpha = np.full((S, S), 255, dtype=np.uint8)
    uv = cfg['atlas_rects']

    dy_fly = float(cfg['fly_body_y_offset'])
    fly_spine = [[p[0], p[1] + dy_fly, p[2]] for p in cfg['fly_spine']]
    L_n = cfg['lods']['near']
    zero_w = lambda p: (np.zeros((len(p), 4), dtype=np.uint8), np.tile([1, 0, 0, 0], (len(p), 1)).astype(np.float32))
    s_body_ref = loft_body_from_hull(
        stand_hull, cfg['stand_spine'], L_n['stand_slices'], L_n['stand_rings'],
        uv['stand_body'], zero_w,
        max_r=float(cfg.get('stand_max_r', 0.14)), smooth_sigma=(0.95, 1.15), tail_flatten=(0.24, 0.60),
        half_uv=True, head_boost=0.0, cap_start_offset=0.0, cap_end_offset=0.0,
    )
    s_head_ref = build_standing_head(src_stand, cfg, uv['stand_head'], L_n['head_lat'], L_n['head_lon'], 2, 3)
    s_body_ref, s_head_ref = join_stand_body_and_head(
        s_body_ref, s_head_ref, L_n['stand_slices'], L_n['stand_rings'], L_n['head_lat'], L_n['head_lon'],
        stitch_neck=bool(cfg.get('stitch_neck', False)),
    )
    use_fhn = 'fly_head_neck' in cfg
    f_body_ref = loft_body_from_hull(
        fly_hull, fly_spine, L_n['fly_slices'], L_n['fly_rings'],
        uv['fly_body'], zero_w,
        max_r=float(cfg.get('fly_max_r', 0.14)), smooth_sigma=(1.1, 1.3),
        half_uv=True, head_boost=(0.0 if use_fhn else float(cfg.get('fly_head_boost', 0.08))),
        cap_start_offset=0.0, cap_end_offset=(0.0 if use_fhn else float(cfg.get('fly_cap_end_offset', 0.0))),
        head_cap_round=(False if use_fhn else bool(cfg.get('fly_head_cap_round', False))),
    )
    f_head_ref = None
    f_parts_ref = [f_body_ref]
    if use_fhn:
        f_head_ref = build_flying_head_neck(
            cfg, uv.get('fly_head', uv['fly_body']),
            L_n.get('fly_head_lat', 10), L_n.get('fly_head_lon', 16), 7, 8,
        )
        f_parts_ref.append(f_head_ref)
    f_parts_ref.extend([
        build_beak(cfg['fly_beak']['root'], cfg['fly_beak']['tip'], cfg['fly_beak']['base_w'], cfg['fly_beak']['base_h'], cfg['fly_beak']['droop'], max(3, L_n['beak_len'] - 3), max(4, L_n['beak_rad'] - 3), uv['beak'], 8, **_beak_kwargs(cfg['fly_beak'])),
        build_tail_fan(cfg, uv['fly_tail'], 9, n_w=L_n['tail_w'], n_l=L_n['tail_l']),
        build_flying_legs(cfg, uv['legs'], 10, detail='near'),
    ])
    fly_body_only_mesh = merge_parts(f_parts_ref)

    print('Fitting orthographic views for standing & flying check + texture bake...')
    stand_views = fit_orthographic_views(stand_near['pos'], stand_near['faces'], src_stand)
    fly_views = fit_orthographic_views(fly_body_only_mesh['pos'], fly_body_only_mesh['faces'], src_fly)

    bake_body_chart(atlas_rgb, atlas_alpha, s_body_ref, stand_views, uv['stand_body'], S, side_only=True, is_stand_body=True, cfg=cfg)
    bake_body_chart(atlas_rgb, atlas_alpha, s_head_ref, stand_views, uv['stand_head'], S, side_only=True, is_head_chart=True, white_balance=False, cfg=cfg)
    blend_neck_atlas_seam(
        atlas_rgb, s_body_ref, s_head_ref, uv['stand_body'], uv['stand_head'], S,
        stitch_neck=bool(cfg.get('stitch_neck', False)),
        n_slices=L_n['stand_slices'], n_rings=L_n['stand_rings'],
    )
    bake_body_chart(atlas_rgb, atlas_alpha, f_body_ref, fly_views, uv['fly_body'], S, side_only=True, head_y_min=(None if use_fhn else dy_fly + float(cfg.get('fly_head_y_rel', 0.12))), is_fly_body=True, cfg=cfg)
    if f_head_ref is not None and 'fly_head' in uv:
        bake_body_chart(atlas_rgb, atlas_alpha, f_head_ref, fly_views, uv['fly_head'], S, side_only=True, is_head_chart=True, white_balance=False, cfg=cfg, hb_override=cfg.get('fly_head_bake'))
    paste_wing_chart(atlas_rgb, atlas_alpha, wing_masks[0], wing_bbox, uv['wing_top'], S)
    paste_wing_chart(atlas_rgb, atlas_alpha, wing_masks[1], wing_bbox, uv['wing_bot'], S)
    paint_beak_chart(atlas_rgb, atlas_alpha, src_stand, uv['beak'], S, beak_style=cfg.get('beak_style', 'gull'))
    paint_legs_chart(atlas_rgb, atlas_alpha, src_stand, uv['legs'], S, leg_style=cfg.get('leg_style', 'gull_pink'), cuff_col=cfg.get('leg_cuff_rgb'))
    paint_tail_chart(atlas_rgb, atlas_alpha, src_fly, uv['fly_tail'], S, crop_y=cfg.get('fly_tail_crop_y'))

    atlas_rgba = np.dstack([atlas_rgb, atlas_alpha])
    buf = io.BytesIO()
    Image.fromarray(atlas_rgba, mode='RGBA').save(buf, format='WEBP', quality=90, method=6, alpha_quality=92)
    atlas_webp = buf.getvalue()
    print(f'Atlas {S}x{S} RGBA WebP: {len(atlas_webp):,} bytes')

    joints_def, local_pos, ibm, clips = build_rig_and_animations(cfg)

    stats = {}
    built = {}
    for lod in ('near', 'mid', 'far'):
        sm, fm = (stand_near, fly_near) if lod == 'near' else build_lod_geometry(cfg, stand_hull, fly_hull, wing_masks, wing_bbox, lod, src_stand, fly_hull_far=fly_hull_far)
        full = merge_parts([sm, fm])
        out_path = os.path.join(bird_dir, f'{prefix}_{lod}.glb')
        nbytes = export_glb(out_path, full, atlas_webp, joints_def, local_pos, ibm, clips, name=f'{prefix}_{lod}')
        s_tris, f_tris = len(sm['faces']), len(fm['faces'])
        tot_tris = s_tris + f_tris
        stats[lod] = {'stand_tris': s_tris, 'fly_tris': f_tris, 'total_tris': tot_tris, 'verts': len(full['pos']), 'bytes': nbytes, 'path': out_path}
        built[lod] = (sm, fm)
        print(f'  {lod:4s}: stand={s_tris:4d}  fly={f_tris:4d}  total={tot_tris:4d} tris  verts={len(full["pos"]):4d}  size={nbytes:,} bytes -> {out_path}')

    if proof_dir:
        os.makedirs(proof_dir, exist_ok=True)
        Image.fromarray(atlas_rgba, mode='RGBA').save(os.path.join(proof_dir, f'{prefix}_atlas_512.png'))
        sm_matches = make_check_sheet(stand_near, atlas_rgba, src_stand, stand_views, os.path.join(proof_dir, f'{prefix}_standing_check.jpg'), f'{prefix} standing (near {len(stand_near["faces"])} tris)')
        fm_matches = make_check_sheet(fly_body_only_mesh, atlas_rgba, src_fly, fly_views, os.path.join(proof_dir, f'{prefix}_flying_check.jpg'), f'{prefix} flying body (no wings, near {len(fly_body_only_mesh["faces"])} tris)')
        make_details_sheet(
            cfg, stand_near, fly_near, built['mid'][1], built['far'][1],
            atlas_rgba, joints_def, local_pos, ibm, clips,
            os.path.join(proof_dir, f'{prefix}_details.jpg'),
        )
        print(f'Standing check IoU: {[round(x*100,1) for x in sm_matches]}  mean={np.mean(sm_matches)*100:.1f}%')
        print(f'Flying   check IoU: {[round(x*100,1) for x in fm_matches]}  mean={np.mean(fm_matches)*100:.1f}%')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    bdir = sys.argv[1]
    pdir = sys.argv[sys.argv.index('--proof') + 1] if '--proof' in sys.argv else None
    sh = sys.argv[sys.argv.index('--stand-hull') + 1] if '--stand-hull' in sys.argv else None
    fh = sys.argv[sys.argv.index('--fly-hull') + 1] if '--fly-hull' in sys.argv else None
    build_bird(bdir, pdir, sh, fh)
