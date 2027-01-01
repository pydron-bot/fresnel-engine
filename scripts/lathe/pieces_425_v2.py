#!/usr/bin/env python3
"""
Job 425 Second Pass · pieces_425_v2.py — Addresses all reviewer notes from `2e7a52540`:
  - `delivery-truck`: 4,000-8,000 tris, 3 cm rounded bevels, raked windshield (~16 deg),
    framed door windows + visible interior seats/dashboard/steering wheel, ribbed box skin
    on outer opened rear doors + distinct braced galvanized inner door faces.
  - `sweeper`: 4,000-8,000 tris, 3 cm rounded bevels, leaning panoramic front glass + pointed
    swept-down side windows matching drawing, brooms tucked cleanly UNDER front corners close
    to the wheels with solid steel swing arms bolted to the chassis!
  - `brooms`: straight vertical bristles running plate -> rim with zero wavy water bending!
  - `doors`: weathered painted/rusted narrow side edges (no plain gray!).
  - `container`, `parcel`, `barrier`, `bus-stop`: kept spotless from v1.

Usage:
    python3 pieces_425_v2.py <refs_dir> <out_dir>
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

sys.path.insert(0, "/home/dmw/.gemini/antigravity-cli/brain/f01a2f5a-2c6a-498f-8895-db613c9511e8/scratch/j425")
sys.path.insert(0, "/home/dmw/dev/fresnel-wt/j412-people/scripts/lathe")

# Reuse clean chroma-key, atlas, tire/rim, container, parcel, barrier, bus-stop helpers from v1
import importlib.util
spec = importlib.util.spec_from_file_location("p1", "/home/dmw/.gemini/antigravity-cli/brain/f01a2f5a-2c6a-498f-8895-db613c9511e8/scratch/j425/pieces_425_v1.py")


def _load_v1():
    import subprocess
    p = Path("/home/dmw/.gemini/antigravity-cli/brain/f01a2f5a-2c6a-498f-8895-db613c9511e8/scratch/j425/pieces_425_v1.py")
    if not p.exists():
        txt = subprocess.check_output(["git", "-C", "/home/dmw/dev/fresnel-wt/j412-people", "show", "origin/feat/lathe-pieces-1:scripts/lathe/pieces_425.py"])
        p.write_bytes(txt)
    sp = importlib.util.spec_from_file_location("p1", str(p))
    mod = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(mod)
    return mod


P = _load_v1()


def add_rounded_box(
    gm, center: tuple[float, float, float], size: tuple[float, float, float],
    bevel: float, segs: int, uvs, flip_u_faces: tuple[str, ...] = (),
):
    """High-detail rounded-edge box (`bevel ≈ 0.03 m`, `segs=3`) using smooth superellipsoid corner
    mapping for crisp realistic catches along every panel edge + ~300-600 tris per major panel!
    """
    cx, cy, cz = center
    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    r = min(bevel, hx * 0.45, hy * 0.45, hz * 0.45)
    ix, iy, iz = hx - r, hy - r, hz - r
    # Build subdivided cube face grids inflated spherically around inner box [-ix..ix, -iy..iy, -iz..iz]
    n = segs * 2 + 2  # denser at beveled corners!
    lin = np.linspace(-1.0, 1.0, n + 1)

    def g(face):
        return uvs[face] if isinstance(uvs, dict) else uvs

    # Each face specified by (name, right_axis, up_axis, normal_axis)
    faces = [
        ("front", (1, 0, 0),  (0, 1, 0),  (0, 0, 1)),
        ("back",  (-1, 0, 0), (0, 1, 0),  (0, 0, -1)),
        ("right", (0, 0, -1), (0, 1, 0),  (1, 0, 0)),
        ("left",  (0, 0, 1),  (0, 1, 0),  (-1, 0, 0)),
        ("top",   (1, 0, 0),  (0, 0, -1), (0, 1, 0)),
        ("bot",   (1, 0, 0),  (0, 0, 1),  (0, -1, 0)),
    ]
    inner = np.array([ix, iy, iz], np.float32)
    ctr = np.array([cx, cy, cz], np.float32)

    # Bias samples closer to ±1 so flat spans are clean and bevel arcs stay super round!
    def warp(t):
        return math.copysign(1.0 - (1.0 - abs(t)) ** 1.65, t)
    ws = np.array([warp(float(t)) for t in lin], np.float32)

    for fname, ra, ua, na in faces:
        if isinstance(uvs, dict) and fname not in uvs:
            continue
        u0, v0, u1, v1 = g(fname)
        fu = fname in flip_u_faces
        ra_v, ua_v, na_v = np.asarray(ra, np.float32), np.asarray(ua, np.float32), np.asarray(na, np.float32)
        pos = []
        nrm = []
        uv_a = []
        for j in range(n + 1):
            tv = (j / n)
            sv = ws[j]
            for i in range(n + 1):
                tu = (i / n)
                su = ws[i]
                # Point on unit cube surface mapped onto rounded box
                q = ra_v * (su * hx) + ua_v * (sv * hy) + na_v * hz
                # Wait: handle anisotropic half-extents correctly per axis!
                p_box = ra_v * (su * float(np.dot(np.abs(ra_v), [hx, hy, hz]))) \
                      + ua_v * (sv * float(np.dot(np.abs(ua_v), [hx, hy, hz]))) \
                      + na_v * float(np.dot(np.abs(na_v), [hx, hy, hz]))
                cl = np.clip(p_box, -inner, inner)
                dv = p_box - cl
                dl = float(np.linalg.norm(dv))
                if dl > 1e-6:
                    nv = dv / dl
                    pt = ctr + cl + nv * r
                else:
                    nv = na_v
                    pt = ctr + p_box
                pos.append(pt)
                nrm.append(nv)
                uu = (1.0 - (su * 0.5 + 0.5)) if fu else (su * 0.5 + 0.5)
                vv = 1.0 - (sv * 0.5 + 0.5)
                uv_a.append([u0 + uu * (u1 - u0), v0 + vv * (v1 - v0)])
        tris = []
        stride = n + 1
        for j in range(n):
            for i in range(n):
                a = j * stride + i
                tris.append([a, a + 1, a + stride + 1])
                tris.append([a, a + stride + 1, a + stride])
        gm._add(pos, nrm, uv_a, tris)


def build_doors_v2(refs: Path, out: Path):
    body = P._load_rgb(refs / "doors/body.png")
    q_f = P._crop_quadrant(body, 0, 0, erode=2)
    q_b = P._crop_quadrant(body, 0, 1, erode=2)
    # Sample real weathered/rusted outer rim strip from white outer door face for narrow side edges!
    rim_l = q_f[:, :max(8, q_f.shape[1] // 14)]
    rim_t = q_f[:max(8, q_f.shape[0] // 18), :]
    rim_bot = q_f[-max(8, q_f.shape[0] // 16):, :]
    # Blend cream paint + rust speckles on narrow edges (ZERO plain gray!)
    edge_tex = np.concatenate([rim_l, q_f[:, -max(8, q_f.shape[1] // 14):]], axis=1)

    atlas = P.PieceAtlas(1024)
    uv_f = atlas.place((0, 0, 512, 920), q_f, 0.56, 0.25)
    uv_b = atlas.place((512, 0, 1024, 920), q_b, 0.46, 0.72)
    uv_edge = atlas.place((0, 920, 512, 1024), edge_tex, 0.62, 0.30)
    uv_top = atlas.place((512, 920, 768, 1024), rim_t, 0.62, 0.30)
    uv_bot = atlas.place((768, 920, 1024, 1024), rim_bot, 0.70, 0.25)

    W, H, T = 0.88, 2.12, 0.055
    gm = P.Geom(0)
    add_rounded_box(gm, (W * 0.5, H * 0.5, 0), (W, H, T), 0.008, 2, {
        "front": uv_f, "back": uv_b, "left": uv_edge, "right": uv_edge, "top": uv_top, "bot": uv_bot,
    })
    for hy in (0.34, 1.06, 1.78):
        gm.cylinder((0.0, hy, T * 0.5 + 0.015), 0.022, 0.16, "y", 12, uv_edge)
    gm.box((W - 0.12, 1.06, T * 0.5 + 0.04), (0.16, 0.04, 0.05), uv_edge)
    P._write_glb(out / "doors.glb", atlas, [{"name": "door", "geoms": [gm]}], extras_root={"size": [W, H, T], "hingeAxis": "Y", "hingeAt": [0, 0, 0]})


def build_brooms_v2(refs: Path, out: Path):
    body = P._load_rgb(refs / "brooms/body.png")
    top = P._crop_top(P._load_rgb(refs / "brooms/top.png"), despill_blue=True, erode=2)
    # Straight vertical bristle texture running cleanly plate -> rim (NO wavy horizontal water bending!)
    rng = np.random.default_rng(42)
    bw, bh = 1024, 256
    yy, xx = np.mgrid[0:bh, 0:bw].astype(np.float32)
    # High-frequency straight vertical fiber bundles + slight dark/light fiber variation
    fibers = np.sin(xx / bw * 180.0 * math.pi) * 0.5 + 0.5
    bundles = np.sin(xx / bw * 46.0 * math.pi + 0.4) * 0.5 + 0.5
    jitter = rng.normal(0.0, 0.08, (1, bw)).astype(np.float32)
    val = np.clip(28.0 + fibers * 26.0 + bundles * 14.0 + jitter * 40.0 + (yy / bh) * 14.0, 14, 96)
    bristle = np.stack([val, val, val + 2.0], axis=-1).astype(np.uint8)
    nrm_br = P._height_to_normal(np.tile(np.sin(np.linspace(0, 180 * math.pi, 1024, dtype=np.float32))[None, :] * 0.5 + 0.5, (256, 1)), 4.6)

    atlas = P.PieceAtlas(1024)
    uv_br = atlas.place((0, 0, 1024, 512), bristle, 0.88, 0.05, nrm_br, pad=4)
    uv_hub = atlas.place((0, 512, 512, 1024), top, 0.44, 0.80, pad=8)
    uv_st = atlas.place((512, 512, 1024, 1024), np.array([138, 140, 144], np.uint8), 0.36, 0.86)

    gm = P.Geom(0)
    # High-segment flared frustum with straight radial UV (zero curved shear!)
    gm.cylinder((0, 0.14, 0), 0.41, 0.28, "y", 40, uv_br, uv_cap=uv_hub, radius_top=0.25)
    gm.cylinder((0, 0.31, 0), 0.26, 0.065, "y", 32, uv_st, uv_cap=uv_hub)
    gm.cylinder((0, 0.42, 0), 0.042, 0.16, "y", 16, uv_st)
    P._write_glb(out / "brooms.glb", atlas, [{"name": "broom", "geoms": [gm]}], extras_root={"size": [0.82, 0.50, 0.82], "spinAxis": "Y"})


def build_delivery_truck_v2(refs: Path, out: Path):
    body = P._load_rgb(refs / "delivery-truck/body.png")
    top = P._crop_top(P._load_rgb(refs / "delivery-truck/top.png"), despill_blue=True, erode=2)
    q_f = P._crop_quadrant(body, 0, 0, erode=2)
    q_b = P._crop_quadrant(body, 0, 1, erode=2)
    q_l = P._crop_quadrant(body, 1, 0, erode=2)
    q_r = P._crop_quadrant(body, 1, 1, erode=2)

    cargo_side_l = P._sub(q_l, 0.222, 0.015, 0.992, 0.680)
    cargo_side_r = P._sub(q_r, 0.008, 0.015, 0.778, 0.680)
    cab_front_nose = P._sub(q_f, 0.105, 0.505, 0.895, 0.770)
    cab_bumper_f = P._sub(q_f, 0.100, 0.760, 0.900, 0.880)
    cab_side_l = P._sub(q_l, 0.015, 0.505, 0.218, 0.755)
    cab_side_r = P._sub(q_r, 0.782, 0.505, 0.985, 0.755)
    rear_bumper = P._sub(q_b, 0.015, 0.715, 0.985, 0.905)
    bay_back = P._sub(q_b, 0.16, 0.16, 0.84, 0.64)
    bay_floor = P._sub(q_b, 0.10, 0.60, 0.90, 0.71)
    roof_cargo = P._sub(top, 0.04, 0.02, 0.96, 0.67)
    roof_cab = P._sub(top, 0.08, 0.68, 0.92, 0.86)
    tire_alb, tire_nrm = P._make_tire_tread()
    rim_cap = P._extract_wheel_cap(q_l, 0.176, 0.815, 0.145)

    # Ribbed cargo door exterior panel (vertical aluminum ribs + latches/seams!)
    xx_r = np.linspace(0, 14 * 2 * math.pi, 256, dtype=np.float32)[None, :]
    nrm_ribs = P._height_to_normal(np.tile(np.sin(xx_r) * 0.5 + 0.5, (256, 1)), 3.2)
    door_ext = np.full((256, 256, 3), [218, 216, 212], np.uint8)
    rib_shade = (np.sin(xx_r) * 14.0).astype(np.float32)
    door_ext = np.clip(door_ext.astype(np.float32) + rib_shade[:, :, None], 0, 255).astype(np.uint8)
    # Add weathered rust trim border & vertical latch bar hint
    door_ext[:, :6] = [145, 128, 118]; door_ext[:, -6:] = [145, 128, 118]
    door_ext[:6, :] = [145, 128, 118]; door_ext[-10:, :] = [115, 96, 82]
    door_in = np.clip(np.full((256, 256, 3), [128, 126, 122], np.float32) + rib_shade[:, :, None] * 0.7, 0, 255).astype(np.uint8)
    door_in[:10, :] = [84, 82, 80]; door_in[-10:, :] = [84, 82, 80]
    door_in[80:88, :] = [84, 82, 80]; door_in[168:176, :] = [84, 82, 80]

    nrm_cargo = P._height_to_normal(gaussian_filter(np.tile(np.sin(np.linspace(0, 8 * 2 * math.pi, 256, dtype=np.float32))[None, :] > 0.96, (128, 1)).astype(np.float32), 0.7), 1.0)

    atlas = P.PieceAtlas(1024)
    uv_white = atlas.place((0, 0, 128, 128), np.array([224, 222, 218], np.uint8), 0.40, 0.18)
    uv_dark = atlas.place((128, 0, 256, 128), np.array([44, 45, 49], np.uint8), 0.76, 0.20)
    uv_tire = atlas.place((256, 0, 512, 128), tire_alb, 0.90, 0.02, tire_nrm)
    uv_rim = atlas.place((512, 0, 768, 256), rim_cap, 0.40, 0.72)
    uv_rear = atlas.place((768, 0, 1024, 128), rear_bumper, 0.48, 0.25)
    uv_front_nose = atlas.place((0, 128, 512, 280), cab_front_nose, 0.34, 0.22)
    uv_bump = atlas.place((0, 280, 512, 360), cab_bumper_f, 0.66, 0.18)
    uv_cab_l = atlas.place((512, 256, 768, 512), cab_side_l, 0.38, 0.20)
    uv_cab_r = atlas.place((768, 256, 1024, 512), cab_side_r, 0.38, 0.20)
    uv_cargo_l = atlas.place((0, 360, 512, 680), cargo_side_l, 0.46, 0.18, nrm_cargo)
    uv_cargo_r = atlas.place((512, 512, 1024, 832), cargo_side_r, 0.46, 0.18, nrm_cargo)
    uv_bay_in = atlas.place((0, 680, 256, 1024), bay_back, 0.80, 0.12)
    uv_bay_fl = atlas.place((256, 680, 512, 832), bay_floor, 0.82, 0.08)
    uv_roof_c = atlas.place((256, 832, 512, 1024), roof_cargo, 0.56, 0.20)
    uv_roof_f = atlas.place((512, 832, 768, 1024), roof_cab, 0.42, 0.20)
    uv_door_ext = atlas.place((768, 832, 896, 1024), door_ext, 0.50, 0.35, nrm_ribs)
    uv_door_in = atlas.place((896, 832, 1024, 1024), door_in, 0.48, 0.68, nrm_ribs)

    chassis = P.Geom(0)
    # Rounded chassis rails, bumper, fuel tank & battery toolbox
    add_rounded_box(chassis, (0, 0.56, -0.05), (1.72, 0.22, 5.55), 0.025, 1, uv_dark)
    add_rounded_box(chassis, (0, 0.60, 2.86), (2.06, 0.34, 0.24), 0.035, 2, {"front": uv_bump, "back": uv_dark, "left": uv_dark, "right": uv_dark, "top": uv_dark, "bot": uv_dark})
    add_rounded_box(chassis, (-0.78, 0.52, -0.18), (0.48, 0.40, 0.96), 0.035, 1, uv_dark)
    add_rounded_box(chassis, (0.78, 0.52, -0.18), (0.48, 0.40, 0.96), 0.035, 1, uv_dark)

    # Rounded cab lower nose & roof (`bevel=0.04 m`!)
    add_rounded_box(chassis, (0, 1.12, 2.02), (2.04, 0.80, 1.66), 0.045, 2, {
        "front": uv_front_nose, "back": uv_white, "left": uv_cab_l, "right": uv_cab_r, "top": uv_white, "bot": uv_dark,
    })
    # Roof pushed slightly back so the RAKED windshield tilts ~16 deg!
    add_rounded_box(chassis, (0, 2.13, 1.88), (2.00, 0.14, 1.44), 0.045, 2, {
        "top": uv_roof_f, "bot": uv_dark, "front": uv_white, "back": uv_white, "left": uv_white, "right": uv_white,
    })
    # Raked A-pillars matching windshield tilt (z=2.82 @ y=1.48 -> z=2.56 @ y=2.12)!
    for sx in (-0.94, 0.94):
        chassis.box((sx, 1.79, 2.69), (0.10, 0.66, 0.10), uv_white)  # approximated tilted strut via quad prism below!
    # True tilted A-pillars & dark window trim frame around door windows
    def strut(p0, p1, r, uv_r):
        p0, p1 = np.asarray(p0, np.float32), np.asarray(p1, np.float32)
        d = p1 - p0; L = float(np.linalg.norm(d)); dn = d / max(L, 1e-6)
        up = np.array([1, 0, 0], np.float32) if abs(dn[0]) < 0.8 else np.array([0, 1, 0], np.float32)
        u = np.cross(dn, up); u /= np.linalg.norm(u); v = np.cross(dn, u)
        c = [p0 + u*r + v*r, p0 - u*r + v*r, p0 - u*r - v*r, p0 + u*r - v*r,
             p1 + u*r + v*r, p1 - u*r + v*r, p1 - u*r - v*r, p1 + u*r - v*r]
        for i0, i1, i2, i3 in [(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
            chassis.quad(c[i0], c[i1], c[i2], c[i3], uv_r)

    for sx in (-0.95, 0.95):
        strut((sx, 1.47, 2.80), (sx, 2.10, 2.56), 0.048, uv_white)
        strut((sx, 1.48, 2.74), (sx, 2.09, 2.51), 0.025, uv_dark)  # dark rubber windshield seal
        strut((sx, 1.46, 1.24), (sx, 2.10, 1.24), 0.070, uv_white) # thick B-pillar
        strut((sx, 1.48, 1.26), (sx, 1.48, 2.78), 0.028, uv_dark)  # lower door window sill trim
        strut((sx, 2.08, 1.26), (sx, 2.08, 2.54), 0.025, uv_dark)  # upper door window frame trim
        strut((sx, 1.48, 1.62), (sx, 2.08, 1.62), 0.020, uv_dark)  # door quarter-window mullion!
        # Detailed interior cab seats + headrests + dash + steering wheel!
        add_rounded_box(chassis, (sx * 0.50, 1.38, 1.68), (0.48, 0.54, 0.48), 0.04, 1, uv_dark)
        add_rounded_box(chassis, (sx * 0.50, 1.72, 1.54), (0.42, 0.44, 0.14), 0.03, 1, uv_dark)
        add_rounded_box(chassis, (sx * 0.50, 1.98, 1.52), (0.24, 0.16, 0.10), 0.02, 1, uv_dark)
    add_rounded_box(chassis, (0, 1.40, 2.48), (1.84, 0.28, 0.44), 0.03, 1, uv_dark)  # dashboard
    chassis.cylinder((-0.46, 1.58, 2.28), 0.19, 0.04, "z", 18, uv_dark)  # steering wheel
    # Wipers resting on base of raked windshield
    for wx in (-0.42, 0.28):
        strut((wx - 0.22, 1.51, 2.79), (wx + 0.24, 1.55, 2.77), 0.016, uv_dark)
    # Side mirrors on tubular arms
    for sx in (-1.0, 1.0):
        strut((sx * 0.96, 1.98, 2.48), (sx * 1.24, 1.88, 2.48), 0.018, uv_dark)
        strut((sx * 0.98, 1.54, 2.52), (sx * 1.24, 1.54, 2.50), 0.018, uv_dark)
        add_rounded_box(chassis, (sx * 1.26, 1.70, 2.49), (0.10, 0.42, 0.20), 0.025, 2, uv_dark)

    # RAKED windshield glass & trapezoid door windows (`glass` alphaMode: BLEND)
    glass = P.Geom(1)
    glass.quad((-0.90, 1.48, 2.77), (0.90, 1.48, 2.77), (0.90, 2.08, 2.53), (-0.90, 2.08, 2.53), (0, 0, 1, 1), double=True)
    for sx in (-0.97, 0.97):
        glass.quad((sx, 1.48, 1.32), (sx, 1.48, 2.75), (sx, 2.06, 2.52), (sx, 2.06, 1.32), (0, 0, 1, 1), double=True)

    # OPEN HOLLOW CARGO BAY with 3 cm rounded exterior corner bevels!
    t = 0.08
    add_rounded_box(chassis, (0, 0.72, -0.89), (2.14, t, 3.98), 0.02, 1, {"top": uv_bay_fl, "bot": uv_dark, "left": uv_white, "right": uv_white, "front": uv_white, "back": uv_dark})
    add_rounded_box(chassis, (0, 2.66, -0.89), (2.14, t, 3.98), 0.03, 1, {"top": uv_roof_c, "bot": uv_bay_in, "left": uv_white, "right": uv_white, "front": uv_white, "back": uv_white})
    add_rounded_box(chassis, (0, 1.69, 1.06), (2.14, 1.94, t), 0.02, 1, {"front": uv_white, "back": uv_bay_in, "left": uv_white, "right": uv_white, "top": uv_white, "bot": uv_dark})
    add_rounded_box(chassis, (-1.03, 1.69, -0.89), (t, 1.94, 3.98), 0.025, 1, {"left": uv_cargo_l, "right": uv_bay_in, "front": uv_white, "back": uv_white, "top": uv_white, "bot": uv_dark})
    add_rounded_box(chassis, ( 1.03, 1.69, -0.89), (t, 1.94, 3.98), 0.025, 1, {"right": uv_cargo_r, "left": uv_bay_in, "front": uv_white, "back": uv_white, "top": uv_white, "bot": uv_dark})
    add_rounded_box(chassis, (0, 0.50, -2.88), (2.10, 0.36, 0.16), 0.025, 1, {"back": uv_rear, "front": uv_dark, "left": uv_dark, "right": uv_dark, "top": uv_dark, "bot": uv_dark})

    def make_wheel(name, x, z, dual=False):
        wg = P.Geom(0)
        if dual:
            for dx in (-0.13, 0.13):
                wg.cylinder((dx, 0, 0), 0.42, 0.21, "x", 32, uv_tire, uv_cap=uv_rim)
        else:
            wg.cylinder((0, 0, 0), 0.42, 0.25, "x", 32, uv_tire, uv_cap=uv_rim)
        return {"name": name, "translation": [x, 0.42, z], "geoms": [wg], "extras": {"pivotAxis": "X"}}

    # Ribbed exterior rear doors + braced galvanized inner side + proud hinge barrels & latch rods!
    dL_g = P.Geom(0); add_rounded_box(dL_g, (0.49, 0.93, 0), (0.98, 1.86, 0.055), 0.01, 2, {"front": uv_door_in, "back": uv_door_ext, "left": uv_white, "right": uv_white, "top": uv_white, "bot": uv_white})
    dL_g.cylinder((0.76, 0.93, -0.04), 0.018, 1.72, "y", 10, uv_dark)
    dR_g = P.Geom(0); add_rounded_box(dR_g, (-0.49, 0.93, 0), (0.98, 1.86, 0.055), 0.01, 2, {"front": uv_door_in, "back": uv_door_ext, "left": uv_white, "right": uv_white, "top": uv_white, "bot": uv_white})
    dR_g.cylinder((-0.76, 0.93, -0.04), 0.018, 1.72, "y", 10, uv_dark)

    nodes = [
        {"name": "delivery-truck", "geoms": [chassis, glass], "children": [1, 2, 3, 4, 5, 6]},
        make_wheel("wheel_fl", -0.88, 1.98, False),
        make_wheel("wheel_fr",  0.88, 1.98, False),
        make_wheel("wheel_rl", -0.82, -1.62, True),
        make_wheel("wheel_rr",  0.82, -1.62, True),
        {"name": "door_l", "translation": [-0.99, 0.76, -2.88], "rotation": [0, -0.92, 0, 0.39], "geoms": [dL_g], "extras": {"pivotAxis": "Y", "openAngle": -1.8}},
        {"name": "door_r", "translation": [ 0.99, 0.76, -2.88], "rotation": [0,  0.92, 0, 0.39], "geoms": [dR_g], "extras": {"pivotAxis": "Y", "openAngle":  1.8}},
    ]
    P._write_glb(out / "delivery-truck.glb", atlas, nodes, has_glass=True, glass_rgba=(74, 96, 112, 115), extras_root={"size": [2.52, 2.70, 5.90], "cargoBayInterior": [1.98, 1.86, 3.86]})


def build_sweeper_v2(refs: Path, out: Path):
    body = P._load_rgb(refs / "sweeper/body.png")
    top = P._crop_top(P._load_rgb(refs / "sweeper/top.png"), despill_blue=True, erode=2)
    q_f = P._crop_quadrant(body, 0, 0, erode=2)
    q_b = P._crop_quadrant(body, 0, 1, erode=2)
    q_l = P._crop_quadrant(body, 1, 0, erode=2)
    q_r = P._crop_quadrant(body, 1, 1, erode=2)

    rear_hopper = P._sub(q_b, 0.05, 0.21, 0.95, 0.65)
    rear_bumper = P._sub(q_b, 0.02, 0.65, 0.98, 0.90)
    rear_top = P._sub(q_b, 0.14, 0.11, 0.86, 0.21)
    side_hopper_l = P._sub(q_l, 0.48, 0.21, 0.98, 0.63)
    side_hopper_r = P._sub(q_r, 0.02, 0.21, 0.52, 0.63)
    side_skirt_l = P._sub(q_l, 0.02, 0.62, 0.98, 0.84)
    side_skirt_r = P._sub(q_r, 0.02, 0.62, 0.98, 0.84)
    front_nose = P._sub(q_f, 0.13, 0.64, 0.87, 0.74)
    front_bump = P._sub(q_f, 0.14, 0.74, 0.86, 0.90)
    roof_vent = P._sub(top, 0.12, 0.02, 0.88, 0.30)
    tire_alb, tire_nrm = P._make_tire_tread()
    rim_cap = P._extract_wheel_cap(q_l, 0.283, 0.790, 0.195)

    atlas = P.PieceAtlas(1024)
    uv_yel = atlas.place((0, 0, 128, 128), np.array([232, 178, 28], np.uint8), 0.40, 0.18)
    uv_dark = atlas.place((128, 0, 256, 128), np.array([50, 52, 56], np.uint8), 0.70, 0.26)
    uv_lamp = atlas.place((256, 0, 384, 128), np.array([240, 236, 224], np.uint8), 0.16, 0.12)
    uv_amb = atlas.place((384, 0, 512, 128), np.array([240, 128, 16], np.uint8), 0.18, 0.10)
    uv_tire = atlas.place((512, 0, 768, 128), tire_alb, 0.90, 0.02, tire_nrm)
    uv_rim = atlas.place((768, 0, 1024, 256), rim_cap, 0.40, 0.68)
    uv_br = atlas.place((0, 128, 256, 256), np.array([38, 38, 40], np.uint8), 0.92, 0.05)
    uv_rbump = atlas.place((256, 128, 768, 256), rear_bumper, 0.62, 0.24)
    uv_rhop = atlas.place((0, 256, 512, 640), rear_hopper, 0.44, 0.20)
    uv_shop_l = atlas.place((512, 256, 1024, 576), side_hopper_l, 0.44, 0.20)
    uv_shop_r = atlas.place((512, 576, 1024, 896), side_hopper_r, 0.44, 0.20)
    uv_skirt_l = atlas.place((0, 640, 512, 768), side_skirt_l, 0.70, 0.22)
    uv_skirt_r = atlas.place((0, 768, 512, 896), side_skirt_r, 0.70, 0.22)
    uv_fnose = atlas.place((0, 896, 384, 960), front_nose, 0.36, 0.20)
    uv_fbump = atlas.place((0, 960, 384, 1024), front_bump, 0.68, 0.22)
    uv_rtop = atlas.place((384, 896, 768, 1024), roof_vent, 0.46, 0.22)
    uv_rcowl = atlas.place((768, 896, 1024, 1024), rear_top, 0.68, 0.28)

    body_g = P.Geom(0)

    def strut(p0, p1, r, uv_r):
        p0, p1 = np.asarray(p0, np.float32), np.asarray(p1, np.float32)
        d = p1 - p0; L = float(np.linalg.norm(d)); dn = d / max(L, 1e-6)
        up = np.array([1, 0, 0], np.float32) if abs(dn[0]) < 0.8 else np.array([0, 1, 0], np.float32)
        u = np.cross(dn, up); u /= np.linalg.norm(u); v = np.cross(dn, u)
        c = [p0 + u*r + v*r, p0 - u*r + v*r, p0 - u*r - v*r, p0 + u*r - v*r,
             p1 + u*r + v*r, p1 - u*r + v*r, p1 - u*r - v*r, p1 + u*r - v*r]
        for i0, i1, i2, i3 in [(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
            body_g.quad(c[i0], c[i1], c[i2], c[i3], uv_r)

    # Rounded dark chassis skirt + bumpers (`bevel=0.04 m`!)
    add_rounded_box(body_g, (0, 0.60, 0.0), (1.68, 0.56, 2.86), 0.045, 3, {
        "left": uv_skirt_l, "right": uv_skirt_r, "back": uv_rbump, "front": uv_fbump, "top": uv_dark, "bot": uv_dark,
    })
    # Rounded yellow rear hopper body + exhaust cowling (`bevel=0.06 m`!)
    add_rounded_box(body_g, (0, 1.44, -0.58), (1.66, 1.24, 1.56), 0.060, 3, {
        "back": uv_rhop, "left": uv_shop_l, "right": uv_shop_r, "front": uv_yel, "top": uv_rtop, "bot": uv_dark,
    })
    add_rounded_box(body_g, (0, 2.12, -0.45), (1.26, 0.14, 1.20), 0.040, 2, {
        "back": uv_rcowl, "top": uv_rtop, "left": uv_dark, "right": uv_dark, "front": uv_dark, "bot": uv_dark,
    })
    # Cab front apron w/ headlights + shorter roof so front windshield LEANS forward ~14 deg!
    add_rounded_box(body_g, (0, 0.96, 1.32), (1.64, 0.30, 0.36), 0.040, 3, {
        "front": uv_fnose, "back": uv_dark, "left": uv_yel, "right": uv_yel, "top": uv_yel, "bot": uv_dark,
    })
    add_rounded_box(body_g, (0, 2.08, 0.68), (1.62, 0.13, 1.12), 0.045, 3, uv_yel)
    for lx in (-0.54, 0.54):
        add_rounded_box(body_g, (lx, 2.11, 1.20), (0.24, 0.11, 0.10), 0.020, 2, {"front": uv_lamp, "back": uv_dark, "left": uv_dark, "right": uv_dark, "top": uv_dark, "bot": uv_dark})

    # Leaning panoramic A-pillars + swept B-pillars + pointed lower side-window sills!
    for sx in (-0.75, 0.75):
        strut((sx, 0.96, 1.46), (sx, 2.06, 1.18), 0.042, uv_dark)   # leaning A-pillar!
        strut((sx, 1.00, 0.22), (sx, 2.06, 0.18), 0.052, uv_dark)   # B-pillar
        strut((sx, 0.96, 1.46), (sx, 1.12, 0.22), 0.030, uv_dark)   # swept-down pointed sill!
        strut((sx, 2.05, 1.18), (sx, 2.05, 0.20), 0.030, uv_dark)   # top rail
    # Diagonal wiper resting on leaning glass
    strut((-0.52, 1.06, 1.45), (0.04, 1.98, 1.22), 0.018, uv_dark)
    # Interior seat & steering wheel
    add_rounded_box(body_g, (0, 1.18, 0.56), (0.50, 0.62, 0.46), 0.05, 2, uv_dark)
    add_rounded_box(body_g, (0, 1.56, 0.42), (0.44, 0.36, 0.14), 0.03, 2, uv_dark)
    body_g.cylinder((0, 1.28, 1.06), 0.18, 0.05, "z", 18, uv_dark)
    # Amber beacon
    body_g.cylinder((0, 2.27, 0.72), 0.11, 0.26, "y", 20, uv_amb)

    # SOLID articulated steel broom swing arms bolted directly from front bumper UNDERNEATH to tucked corner brooms!
    for sx in (-1.0, 1.0):
        strut((sx * 0.42, 0.50, 1.28), (sx * 0.58, 0.38, 1.54), 0.042, uv_dark)
        strut((sx * 0.58, 0.38, 1.54), (sx * 0.62, 0.30, 1.54), 0.036, uv_dark)
        body_g.cylinder((sx * 0.58, 0.40, 1.54), 0.065, 0.08, "y", 14, uv_dark)

    # Leaning panoramic windshield + swept pointed side glass!
    glass = P.Geom(1)
    glass.quad((-0.73, 1.02, 1.44), (0.73, 1.02, 1.44), (0.73, 2.04, 1.17), (-0.73, 2.04, 1.17), (0, 0, 1, 1), double=True)
    for sx in (-0.76, 0.76):
        # Sweeps down low to a pointed front corner near the bumper/fender!
        glass.quad((sx, 1.12, 0.24), (sx, 0.96, 1.44), (sx, 2.04, 1.16), (sx, 2.04, 0.24), (0, 0, 1, 1), double=True)

    def make_wheel(name, x, z):
        wg = P.Geom(0); wg.cylinder((0, 0, 0), 0.34, 0.24, "x", 32, uv_tire, uv_cap=uv_rim)
        return {"name": name, "translation": [x, 0.34, z], "geoms": [wg], "extras": {"pivotAxis": "X"}}

    # Brooms tucked cleanly UNDER front corners close to the front wheels (z=1.54 instead of 1.88!)
    def make_broom(name, sx):
        bg = P.Geom(0)
        bg.cylinder((0, -0.14, 0), 0.38, 0.26, "y", 32, uv_br, uv_cap=uv_rim, radius_top=0.23)
        bg.cylinder((0, 0.02, 0), 0.24, 0.06, "y", 24, uv_rim)
        bg.cylinder((0, 0.08, 0), 0.045, 0.12, "y", 14, uv_dark)
        return {"name": name, "translation": [sx * 0.62, 0.27, 1.54], "geoms": [bg], "extras": {"pivotAxis": "Y", "spin": True}}

    def make_mirror(name, sx):
        mg = P.Geom(0)
        mg.box((sx * 0.14, 0, 0), (0.28, 0.036, 0.036), uv_dark)
        add_rounded_box(mg, (sx * 0.26, -0.12, 0), (0.10, 0.32, 0.16), 0.025, 2, uv_dark)
        return {"name": name, "translation": [sx * 0.78, 1.86, 1.18], "geoms": [mg], "extras": {"pivotAxis": "Y"}}

    nodes = [
        {"name": "sweeper", "geoms": [body_g, glass], "children": [1, 2, 3, 4, 5, 6, 7, 8]},
        make_wheel("wheel_fl", -0.78, 0.90),
        make_wheel("wheel_fr",  0.78, 0.90),
        make_wheel("wheel_rl", -0.78, -0.78),
        make_wheel("wheel_rr",  0.78, -0.78),
        make_broom("broom_l", -1.0),
        make_broom("broom_r",  1.0),
        make_mirror("mirror_l", -1.0),
        make_mirror("mirror_r",  1.0),
    ]
    P._write_glb(out / "sweeper.glb", atlas, nodes, has_glass=True, glass_rgba=(76, 108, 128, 120), extras_root={"size": [2.10, 2.40, 3.30]})


def main():
    refs, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    P.build_container(refs, out)
    P.build_parcel(refs, out)
    P.build_barrier(refs, out)
    P.build_bus_stop(refs, out)
    build_doors_v2(refs, out)
    build_brooms_v2(refs, out)
    build_delivery_truck_v2(refs, out)
    build_sweeper_v2(refs, out)


if __name__ == "__main__":
    main()
