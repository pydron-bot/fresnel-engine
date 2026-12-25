"""Builds public/models/coast.glb and sea.glb: every model in Storm Rescue except the people.

    blender -b --python blender/build.py            # from the game's folder
    blender -b --python blender/build.py -- boat    # only public/models/boat.glb

Deterministic: the same source gives the same models. Axes and shading: see kit.py.
"""
import math
import os
import random
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kit import GLASS, GLOW, Model, reset, write_glb  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
only = [a for a in args if not a.startswith("-")]
OUT = os.path.join(HERE, "..", "public", "models")

ORANGE, NAVY, WHITE, STEEL = 0xE2541B, 0x14233A, 0xE6E4DC, 0x8E979C
RUBBER, WOOD, WOOD_DARK, SLATE = 0x22262A, 0x7D6549, 0x4E4032, 0x3B4148
LAMP, RED_LAMP, GREEN_LAMP = 0xFFD9A0, 0xFF2A18, 0x23FF5A


def rail(m, pts, h, color=0xC9CED0, r=0.022, posts=True, mid=True, closed=False, seg=5):
    top = [(x, y + h, z) for x, y, z in pts]
    m.tube(top, r, color, seg, 0.35, closed)
    if mid:
        m.tube([(x, y + h * 0.5, z) for x, y, z in pts], r * 0.75, color, 4, 0.35, closed)
    if posts:
        for p in pts:
            m.cyl(r, r, h, p, color, seg=5, rough=0.35, caps=(False, False))


# ------------------------------------------------------------------ the rescue boat
def boat():
    """9.4 m rigid inflatable lifeboat, y = 0 at the waterline, bow to +z. Seats and lamps: src/boat.ts."""
    m = Model("boat", 34)
    # Hull: keel, chine and tube line for each station (z, keel y, chine half-width, chine y, deck half-width, deck y).
    st = [
        (-4.35, -0.55, 1.1, -0.2, 1.28, 0.46), (-3.2, -0.6, 1.14, -0.2, 1.32, 0.46), (-1.2, -0.62, 1.16, -0.16, 1.34, 0.48),
        (0.8, -0.6, 1.12, -0.06, 1.3, 0.54), (2.3, -0.48, 0.92, 0.12, 1.12, 0.66), (3.5, -0.2, 0.55, 0.36, 0.78, 0.8), (4.35, 0.25, 0.2, 0.62, 0.36, 0.92),
        (4.62, 0.6, 0.04, 0.8, 0.12, 0.97),
    ]
    rings = []
    for z, ky, cw, cy, dw, dy in st:
        rings.append([(dw, dy, z), (cw, cy, z), (cw * 0.5, (cy + ky) * 0.5 - 0.02, z), (0, ky, z), (-cw * 0.5, (cy + ky) * 0.5 - 0.02, z), (-cw, cy, z), (-dw, dy, z)])
    m.loft(rings, [ORANGE, NAVY, NAVY, NAVY, NAVY, ORANGE], 0.35, smooth=True)
    m.faces(rings[0], [(0, 1, 2, 3, 4, 5, 6)], NAVY, 0.4, smooth=False)
    m.faces(rings[-1], [(6, 5, 4, 3, 2, 1, 0)], ORANGE, 0.4, smooth=False)
    # Spray rails
    for s in (1, -1):
        m.tube([(s * (cw * 0.98 + 0.02), cy - 0.03, z) for z, ky, cw, cy, dw, dy in st[:7]], 0.045, 0x0D1726, 4, 0.4)
    # Deck
    deck = [[(dw * 0.96, dy - 0.05, z), (0, dy - 0.02, z), (-dw * 0.96, dy - 0.05, z)] for z, ky, cw, cy, dw, dy in st]
    m.loft([list(reversed(r)) for r in deck], 0x4A5258, 0.95, smooth=False)
    # Collar: a fat tube round the gunwale with darker bands where it is laced on
    path = []
    for z, ky, cw, cy, dw, dy in st:
        path.append((dw + 0.08, dy + 0.05, z))
    port = [(1.3, 0.47, -4.75)] + path[:-1] + [(0.16, 1.02, 4.72)]
    full = port + [(0, 1.03, 4.8)] + [(-x, y, z) for x, y, z in reversed(port)]
    rad = [0.12, 0.27, 0.28, 0.28, 0.28, 0.27, 0.25, 0.22, 0.2]
    m.tube(full, rad + [0.2] + list(reversed(rad)), 0xF0641E, 10, 0.62)

    def collar(z):
        """The tube's middle and radius at z."""
        i = max(1, min(len(port) - 2, next((k for k, p in enumerate(port) if p[2] >= z), len(port) - 2)))
        a, b = port[i - 1], port[i]
        t = (z - a[2]) / (b[2] - a[2])
        return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, rad[i - 1] + (rad[i] - rad[i - 1]) * t
    for z0, w, y in ((-3.6, 1.38, 0.51), (-2.2, 1.4, 0.52), (-0.6, 1.42, 0.54), (0.9, 1.37, 0.59), (2.2, 1.21, 0.7)):
        for s in (1, -1):
            m.push((s * w, y, z0), (0, 0, 0))
            m.tube([(math.cos(a) * 0.292, math.sin(a) * 0.292, 0) for a in [i / 10 * math.tau for i in range(10)]], 0.022, 0x1D232B, 4, 0.7, closed=True)
            m.pop()
            # Grab line, hanging in a loop to the next band
            loop = []
            for i in range(7):
                t = i / 6
                x, y1, r = collar(z0 + 0.03 + t * (1.3 if z0 < 2 else 1.0))
                a = 0.55 - 1.05 * math.sin(t * math.pi)
                loop.append((s * (x + math.cos(a) * (r + 0.02)), y1 + math.sin(a) * (r + 0.02), z0 + 0.03 + t * (1.3 if z0 < 2 else 1.0)))
            m.tube(loop, 0.016, 0xE8E3D0, 4, 0.9)
    # Wheelhouse
    y0 = 0.46
    roof = 2.42
    house = [(-0.95, y0, -0.55), (0.95, y0, -0.55), (0.95, y0, 1.5), (0.55, y0 + 0.02, 2.2), (-0.55, y0 + 0.02, 2.2), (-0.95, y0, 1.5)]
    waist = [(-0.95, 1.4, -0.55), (0.95, 1.4, -0.55), (0.93, 1.42, 1.32), (0.52, 1.44, 1.95), (-0.52, 1.44, 1.95), (-0.93, 1.42, 1.32)]
    top = [(-0.84, roof, -0.5), (0.84, roof, -0.5), (0.8, roof, 0.78), (0.42, roof, 1.18), (-0.42, roof, 1.18), (-0.8, roof, 0.78)]
    m.loft([house, waist], ORANGE, 0.4, closed=True, smooth=False)
    m.loft([waist, top], 0x1B2A3F, 0.4, closed=True, smooth=False)
    # Windows, set just proud of the dark band
    def pane(a, b, c, d, inset=0.07):
        from mathutils import Vector
        q = [Vector(p) for p in (a, b, c, d)]
        ce = sum(q, Vector()) / 4
        n = (q[3] - q[0]).cross(q[1] - q[0]).normalized()
        v = [tuple(p + (ce - p).normalized() * inset * 1.6 + n * 0.014) for p in q]
        m.faces(v, [(3, 2, 1, 0)], 0x0A1720, 0.06, GLASS, False)
        fr = [tuple(p + (ce - p).normalized() * inset * 1.35 + n * 0.012) for p in q]
        m.tube(fr, 0.018, 0x0B1119, 3, 0.6, closed=True)
    for i in range(1, 6):
        j = (i + 1) % 6
        a, b, c, d = waist[i], waist[j], top[j], top[i]
        if i in (1, 5):  # Sides: two panes with a pillar
            mid0 = tuple((a[k] + b[k]) / 2 for k in range(3))
            mid1 = tuple((c[k] + d[k]) / 2 for k in range(3))
            pane(a, mid0, mid1, d)
            pane(mid0, b, c, mid1)
        else:
            pane(a, b, c, d)
    # Aft door, half open to the warm cabin
    m.box((0.74, 1.72, 0.04), (0, y0 + 0.9, -0.575), 0x24374F, rough=0.4, bevel=0.02)
    m.box((0.5, 0.62, 0.02), (0, 1.86, -0.602), 0xFFC98A, mat=GLOW)
    # Roof with overhang, rail and gear
    m.box((1.84, 0.09, 2.02), (0, roof + 0.04, 0.3), WHITE, bevel=0.035, rough=0.45)
    m.box((1.2, 0.08, 0.5), (0, roof + 0.04, 1.28), WHITE, bevel=0.035, rough=0.45)
    rail(m, [(-0.82, roof + 0.07, -0.6), (-0.82, roof + 0.07, 0.3), (-0.82, roof + 0.07, 0.95)], 0.16, ORANGE, 0.02, mid=False)
    rail(m, [(0.82, roof + 0.07, -0.6), (0.82, roof + 0.07, 0.3), (0.82, roof + 0.07, 0.95)], 0.16, ORANGE, 0.02, mid=False)
    # Blue light, horns, liferaft canister
    m.cyl(0.075, 0.065, 0.15, (0.5, roof + 0.08, 0.7), 0x2F6BFF, seg=8, mat=GLOW)
    m.cyl(0.04, 0.09, 0.26, (-0.45, roof + 0.16, 1.1), 0xB9BEC2, (math.pi / 2, 0, 0), 8, 0.3)
    m.cyl(0.19, 0.19, 0.78, (-0.39, roof + 0.29, -0.35), WHITE, (0, 0, -math.pi / 2), 10, 0.5, bands=[(0, WHITE), (0.3, 0xB9BDBE), (0.36, WHITE), (0.64, 0xB9BDBE), (0.7, WHITE)])
    # Names and stripes
    for s in (1, -1):
        m.text("RESCUE", 0.33, (s * 0.962, 0.99, 0.66), (0, s * math.pi / 2, 0), WHITE)
        m.box((0.012, 0.05, 1.85), (s * 0.958, 1.27, 0.42), WHITE, rough=0.5)
        m.text("SR 07", 0.24, (s * 1.255, 0.16, -2.6), (0.0, s * math.pi / 2, s * 0.0), WHITE)
    # A-frame over the aft deck: radar platform, aerials, deck lamps, towing post
    for s in (1, -1):
        m.tube([(s * 1.16, 0.55, -3.1), (s * 1.02, 1.6, -2.72), (s * 0.78, 2.62, -2.4), (s * 0.3, 2.86, -2.32), (0, 2.88, -2.31)], 0.055, WHITE, 7, 0.4)
        m.tube([(s * 1.14, 0.55, -2.2), (s * 1.02, 1.62, -2.7)], 0.04, WHITE, 6, 0.4)
        m.box((0.16, 0.12, 0.12), (s * 0.5, 2.72, -2.48), 0x31383E, bevel=0.02)
        m.box((0.13, 0.09, 0.02), (s * 0.5, 2.72, -2.545), 0xFFF0D0, mat=GLOW)
        m.cyl(0.012, 0.004, 1.5, (s * 0.7, 2.66, -2.38), 0xD8DADA, (-0.12, 0, -s * 0.09), 4, 0.5)
        m.box((0.1, 0.12, 0.14), (s * 0.9, roof - 0.06, 1.06), RED_LAMP if s > 0 else GREEN_LAMP, mat=GLOW)
    m.cyl(0.05, 0.05, 0.3, (0, 2.88, -2.31), WHITE, seg=6)
    m.cyl(0.035, 0.03, 0.9, (0, 3.2, -2.5), WHITE, seg=6)
    m.cyl(0.05, 0.05, 0.09, (0, 4.08, -2.5), 0xFFF6E4, seg=8, mat=GLOW)
    m.tube([(0, 2.88, -2.31), (0, 3.2, -2.5)], 0.035, WHITE, 5)
    m.cyl(0.09, 0.09, 0.62, (0, 0.42, -2.75), STEEL, seg=8, rough=0.35)
    m.cyl(0.13, 0.13, 0.05, (0, 0.95, -2.75), STEEL, seg=8, rough=0.35)
    # Aft benches (survivors sit here) and engine box. The gap ahead of each bench is the way in over the tube, with a
    # handrail on the corner of the wheelhouse to pull up on: GATE and HANDRAIL in src/boat.ts.
    for s in (1, -1):
        m.box((0.42, 0.42, 1.5), (s * 0.86, 0.66, -1.85), 0x2B3947, bevel=0.03, rough=0.7)
        m.box((0.44, 0.09, 1.46), (s * 0.86, 0.91, -1.85), 0xC74A18, bevel=0.03, rough=0.85)
        m.tube([(s * 0.9, 0.98, -0.54), (s * 0.9, 1.0, -0.63), (s * 0.9, 1.72, -0.63), (s * 0.88, 1.74, -0.54)], 0.02, 0xE6E4DC, 5, 0.4)
    m.box((1.5, 0.5, 0.72), (0, 0.7, -3.72), 0xD9DAD5, bevel=0.05, rough=0.5)
    for x in (-0.45, -0.15, 0.15, 0.45):
        m.box((0.2, 0.012, 0.42), (x, 0.956, -3.72), 0x2A3036, rough=0.7)
    # Outboards
    for s in (1, -1):
        m.push((s * 0.5, 0.35, -4.62))
        m.box((0.44, 0.52, 0.62), (0, 0.72, -0.08), 0x1B1F24, bevel=0.08, rough=0.3, taper=0.86)
        m.box((0.45, 0.07, 0.6), (0, 0.55, -0.08), ORANGE, rough=0.4)
        m.box((0.2, 1.0, 0.3), (0, 0.02, -0.06), 0x2B3036, bevel=0.03, rough=0.45, taper=1.2)
        m.box((0.1, 0.36, 0.4), (0, -0.66, -0.06), 0x2B3036, rough=0.45)
        m.cyl(0.08, 0.05, 0.5, (0, -0.72, 0.16), 0x2B3036, (-math.pi / 2, 0, 0), 7, 0.45)
        for k in range(3):
            m.box((0.05, 0.26, 0.02), (math.sin(k * 2.094) * 0.13, -0.72 + math.cos(k * 2.094) * 0.13, -0.33), 0x969CA0, (0, 0.4, -k * 2.094), 0.3)
        m.pop()
    # Rescue step at the stern quarter, fenders, bow post, cleats, coiled rope, lifebuoys
    m.box((0.9, 0.05, 0.5), (0, 0.06, -4.68), STEEL, rough=0.5)
    m.cyl(0.05, 0.05, 0.36, (0, 0.92, 3.95), STEEL, seg=7, rough=0.35)
    rail(m, [(-0.62, 0.86, 3.2), (-0.36, 0.95, 4.05), (0, 0.98, 4.42), (0.36, 0.95, 4.05), (0.62, 0.86, 3.2)], 0.5, 0xD5D8D8, 0.022)
    m.tube([(math.sin(a * 0.9) * (0.2 + a * 0.002), 0.74 + a * 0.006, 2.85 + math.cos(a * 0.9) * (0.2 + a * 0.002)) for a in range(0, 24)], 0.028, 0xC9B98E, 4, 0.95)
    for s in (1, -1):
        m.push((s * 0.965, 0.98, -0.3), (0, s * math.pi / 2, 0))
        ring = [(math.cos(a / 14 * math.tau) * 0.24, math.sin(a / 14 * math.tau) * 0.24, 0.07) for a in range(14)]
        m.tube(ring, 0.062, 0xF0F0EA, 6, 0.7, closed=True)
        for q in range(4):
            a = q * math.pi / 2 + 0.6
            m.tube([(math.cos(a + d) * 0.24, math.sin(a + d) * 0.24, 0.07) for d in (-0.2, 0, 0.2)], 0.067, 0xD93A1C, 6, 0.7, caps=False)
        m.pop()
    m.finish(ao=0.72, reach=1.1, rays=40)

    r = Model("boat_radar")
    r.box((1.15, 0.1, 0.16), (0, 0.1, 0), WHITE, bevel=0.03, rough=0.4)
    r.box((1.1, 0.05, 0.01), (0, 0.1, 0.082), 0x27303A)
    r.cyl(0.07, 0.06, 0.08, (0, 0, 0), STEEL, seg=8)
    r.finish(ao=0.4, reach=0.4)
    s = Model("boat_light")
    s.cyl(0.15, 0.19, 0.26, (0, 0.16, -0.13), 0x2A3138, (math.pi / 2, 0, 0), 12, 0.35)
    s.cyl(0.165, 0.165, 0.02, (0, 0.16, 0.125), 0xFFFBEF, (math.pi / 2, 0, 0), 12, mat=GLOW)
    for x in (-0.19, 0.19):
        s.box((0.025, 0.24, 0.07), (x, 0.08, 0), 0x565E64, rough=0.4)
    s.cyl(0.07, 0.07, 0.06, (0, -0.05, 0), 0x565E64, seg=8)
    s.finish(ao=0.4, reach=0.4)


# ------------------------------------------------------------------ buildings
def window(m, at, w, h, yaw, frame=WHITE, bars=True, lit=True):
    m.push(at, (0, yaw, 0))
    m.box((w + 0.16, h + 0.16, 0.08), (0, 0, 0.0), frame, rough=0.6)
    m.box((w, h, 0.02), (0, 0, 0.045), LAMP if lit else 0x0C151C, mat=GLOW if lit else GLASS)
    if bars:
        m.box((0.05, h, 0.03), (0, 0, 0.06), frame)
        m.box((w, 0.05, 0.03), (0, 0, 0.06), frame)
    m.box((w + 0.3, 0.07, 0.2), (0, -h / 2 - 0.1, 0.06), frame)
    m.pop()


def gable(m, w, d, y0, eave, ridge, wall, roof, boards=0.0, over=0.35, trim=WHITE):
    """Gable house along z: walls with horizontal boarding, roof with thickness, corner boards."""
    x, z = w / 2, d / 2
    m.faces([(-x, y0, z), (x, y0, z), (x, eave, z), (0, ridge, z), (-x, eave, z)], [(0, 1, 2, 3, 4)], wall, 0.85, smooth=False)
    m.faces([(-x, y0, -z), (x, y0, -z), (x, eave, -z), (0, ridge, -z), (-x, eave, -z)], [(4, 3, 2, 1, 0)], wall, 0.85, smooth=False)
    m.faces([(x, y0, z), (x, y0, -z), (x, eave, -z), (x, eave, z)], [(0, 1, 2, 3)], wall, 0.85, smooth=False)
    m.faces([(-x, y0, -z), (-x, y0, z), (-x, eave, z), (-x, eave, -z)], [(0, 1, 2, 3)], wall, 0.85, smooth=False)
    if boards:
        y = y0 + boards
        while y < eave - 0.05:
            for s in (1, -1):
                m.box((0.03, 0.025, d), (s * (x + 0.01), y, 0), tuple(c * 0.86 for c in __import__("kit").hexc(wall)), rough=0.85)
                m.box((w, 0.025, 0.03), (0, y, s * (z + 0.01)), tuple(c * 0.86 for c in __import__("kit").hexc(wall)), rough=0.85)
            y += boards
    for sx in (1, -1):
        for sz in (1, -1):
            m.box((0.16, eave - y0, 0.16), (sx * x, (y0 + eave) / 2, sz * z), trim, rough=0.7)
    slope = math.atan2(ridge - eave, x)
    length = math.hypot(x, ridge - eave) + over
    for s in (1, -1):
        cx = s * (x + math.cos(slope) * over) / 2
        cy = ridge - math.sin(slope) * length / 2 + 0.07
        rows = max(3, int(length / 0.62))
        for r in range(rows):  # Lapped courses, so the roof catches light in lines
            t = (r + 0.5) / rows
            rx = s * math.cos(slope) * length * t
            ry = ridge - math.sin(slope) * length * t + 0.07 + 0.012
            m.box((length / rows + 0.05, 0.09, d + over * 2), (rx, ry, 0), roof, (0, 0, -s * (slope - 0.035)), 0.78, jitter=0.12)
        for sz in (1, -1):
            m.box((length, 0.2, 0.06), (cx, cy - 0.06, sz * (z + over)), trim, (0, 0, -s * slope), 0.7)
    m.box((0.3, 0.12, d + over * 2), (0, ridge + 0.13, 0), roof, rough=0.7)


def chimney(m, at, h, color=0x7D4B3C):
    m.box((0.7, h, 0.7), (at[0], at[1] + h / 2, at[2]), color, rough=0.95)
    m.box((0.86, 0.14, 0.86), (at[0], at[1] + h, at[2]), 0x5F5850, rough=0.95)
    m.cyl(0.14, 0.12, 0.34, (at[0], at[1] + h + 0.05, at[2]), 0x8F4A34, seg=8)


def door(m, at, yaw, color):
    m.push(at, (0, yaw, 0))
    m.box((1.2, 2.25, 0.1), (0, 1.12, 0), WHITE, rough=0.7)
    m.box((0.96, 2.05, 0.06), (0, 1.03, 0.05), color, rough=0.5)
    m.box((0.5, 0.5, 0.02), (0, 1.55, 0.085), LAMP, mat=GLOW)
    m.box((1.5, 0.18, 0.9), (0, 0.0, 0.5), 0x77736B, rough=0.95)
    m.box((1.5, 0.08, 0.8), (0, 2.45, 0.36), SLATE, (0.25, 0, 0))
    m.sphere(0.09, (0.86, 1.95, 0.14), LAMP, 6, 4, mat=GLOW)
    m.pop()


def cottages():
    for name, wall, roof, w, d, eave, ridge in (("cottage_a", 0xA83226, SLATE, 6.2, 8.4, 3.1, 5.9), ("cottage_b", 0xD9A93C, 0x4A3A34, 5.4, 7.2, 4.6, 7.2), ("cottage_c", 0xDFE2DD, 0x39434C, 6.8, 9.6, 3.0, 6.1)):
        m = Model(name)
        m.box((w + 0.3, 1.8, d + 0.3), (0, -0.62, 0), 0x6D6A63, rough=0.96)
        gable(m, w, d, 0.28, eave, ridge, wall, roof, 0.42)
        chimney(m, (w * 0.18, ridge - 1.0, -d * 0.24), 2.0)
        two = eave > 4
        for z in ((-d * 0.28, d * 0.28) if d < 9 else (-d * 0.34, 0, d * 0.34)):
            for s in (1, -1):
                window(m, (s * w / 2, 1.72, z), 0.95, 1.15, s * math.pi / 2, lit=(z > 0) == (s > 0))
                if two:
                    window(m, (s * w / 2, 3.75, z), 0.85, 0.8, s * math.pi / 2, lit=z < 0)
        door(m, (-w * 0.2, 0.3, d / 2 + 0.02), 0, 0x24506B if name != "cottage_b" else 0x7A2A22)
        window(m, (w * 0.24, 1.75, d / 2), 0.95, 1.15, 0)
        window(m, (0, ridge - 1.75, d / 2), 0.7, 0.75, 0, lit=name != "cottage_a")
        window(m, (0, 1.75, -d / 2), 1.1, 1.1, math.pi, lit=False)
        if name == "cottage_c":  # Glass porch and a dormer
            m.box((2.6, 2.3, 1.7), (w * 0.24, 1.35, d / 2 + 0.85), WHITE, rough=0.7)
            m.box((2.2, 1.0, 0.02), (w * 0.24, 1.8, d / 2 + 1.71), LAMP, mat=GLOW)
            m.box((2.9, 0.12, 2.0), (w * 0.24, 2.6, d / 2 + 0.92), roof, (0.12, 0, 0))
        if name == "cottage_a":  # Woodpile and a bench by the wall
            for i in range(18):
                m.cyl(0.11, 0.11, 0.9, (w / 2 + 0.12, 0.35 + (i // 6) * 0.2, -d * 0.02 + (i % 6) * 0.23), 0x8C6B47 if i % 3 else 0xA88860, (0, 0, -math.pi / 2), 6)
            m.box((0.45, 0.06, 1.8), (-w / 2 - 0.4, 0.55, 0), WOOD, rough=0.9)
            for z in (-0.7, 0.7):
                m.box((0.4, 0.5, 0.08), (-w / 2 - 0.4, 0.28, z), WOOD_DARK)
        m.finish(ao=0.7, reach=2.2, ground=0.0, rays=32)


def station():
    """The lifeboat station: a tall boathouse on piles, doors and slipway toward +z, crew room to port."""
    m = Model("station")
    gable(m, 9.0, 15.0, 0.4, 5.2, 9.0, 0xE4E1D8, 0x9C2F22, 0.6, 0.6)
    m.box((9.4, 0.6, 15.4), (0, 0.1, 0), 0x6E6B66, rough=0.95)
    for x in (-4, 0, 4):
        for z in (-6.5, -2, 2.5, 7):
            m.cyl(0.28, 0.28, 5.0, (x, -5.0, z), WOOD_DARK, seg=8, rough=0.95, caps=(False, False))
    # Big doors, open; a warm lit hall behind
    m.box((5.6, 4.3, 0.1), (0, 2.6, 7.53), 0xFFC27A, mat=GLOW)
    for i in range(5):
        m.box((0.16, 4.3, 0.1), (-2.2 + i * 1.1, 2.6, 7.6), 0x3A2D23)
    m.box((5.9, 0.35, 0.24), (0, 4.9, 7.62), 0x9C2F22)
    for s in (1, -1):
        m.box((2.8, 4.2, 0.14), (s * 4.25, 2.55, 8.45), 0x9C2F22, (0, s * -1.05, 0), 0.6)
        m.box((2.9, 0.18, 0.18), (s * 4.25, 3.9, 8.5), WHITE, (0, s * -1.05, 0), 0.6)
        m.box((2.9, 0.18, 0.18), (s * 4.25, 1.2, 8.5), WHITE, (0, s * -1.05, 0), 0.6)
    m.box((6.6, 1.05, 0.12), (0, 6.15, 7.62), 0x1D2D44, bevel=0.03)
    m.text("SKARV RESCUE", 0.78, (0, 6.13, 7.7), color=0xF3EFE2)
    window(m, (0, 7.6, 7.52), 0.9, 0.8, 0)
    for z in (-5, -1.6, 1.8, 5.2):
        window(m, (-4.5, 2.6, z), 1.2, 1.4, -math.pi / 2)
    # Crew room
    m.push((7.0, 0, -2.4))
    gable(m, 5.2, 8.0, 0.4, 3.3, 5.0, 0xDCD8CC, 0x9C2F22, 0.6, 0.4)
    m.box((5.4, 0.6, 8.2), (0, 0.1, 0), 0x6E6B66, rough=0.95)
    for z in (-2.4, 0.2):
        window(m, (2.6, 1.95, z), 1.2, 1.3, math.pi / 2)
    door(m, (-0.8, 0.4, 4.02), 0, 0x1D2D44)
    window(m, (1.4, 1.95, 4.0), 1.1, 1.3, 0)
    for x in (-2, 2):
        for z in (-3.4, 0, 3.4):
            m.cyl(0.25, 0.25, 4.6, (x, -4.8, z), WOOD_DARK, seg=7, rough=0.95, caps=(False, False))
    m.pop()
    # Lookout mast with a lantern and a storm cone
    m.cyl(0.12, 0.07, 9.5, (4.0, 5.0, -5.6), 0xE8E8E2, seg=8)
    m.box((2.6, 0.09, 0.09), (4.0, 11.9, -5.6), 0xE8E8E2)
    m.cyl(0.34, 0.02, 0.9, (5.0, 10.7, -5.6), 0x15181C, seg=8)
    m.sphere(0.2, (4.0, 14.6, -5.6), RED_LAMP, 8, 6, mat=GLOW)
    # Slipway with keel rails, running down into the water
    m.push((0, 0.35, 7.5), (0.21, 0, 0))
    m.box((6.6, 0.35, 21), (0, -0.2, 10.5), 0x7E7A72, rough=0.95)
    for s in (1, -1):
        m.box((0.16, 0.18, 21), (s * 0.9, 0.05, 10.5), 0x5A4A3C, rough=0.8)
        rail(m, [(s * 3.1, 0, z) for z in (0.5, 4, 7.5, 11)], 1.05, WHITE, 0.04)
        for z in (3, 8, 13):
            m.cyl(0.22, 0.22, 5, (s * 2.6, -5.2, z), WOOD_DARK, seg=7, caps=(False, False))
    for i in range(20):
        m.box((6.6, 0.04, 0.12), (0, -0.01, 0.6 + i * 1.02), 0x6A665E, rough=0.95)
    m.pop()
    for s in (1, -1):
        m.box((0.3, 0.34, 0.3), (s * 3.3, 4.7, 7.75), 0x2A3036)
        m.sphere(0.15, (s * 3.3, 4.55, 7.85), 0xFFF0D2, 8, 5, mat=GLOW)
    m.finish(ao=0.68, reach=3.0, rays=32, split=5.5)


def lighthouse():
    """26 m tower on its rock, y = 0 at its foot. The lens turns on its own (`lighthouse_lens`, at y = LENS_Y in src/world.ts)."""
    m = Model("lighthouse", 42)
    seg = 20
    prof = [(0, 3.7), (0.7, 3.62), (0.75, 3.35), (6, 2.92), (12, 2.58), (18, 2.32), (20.2, 2.26), (20.7, 2.7), (21.0, 3.1), (21.25, 3.1)]
    for i in range(len(prof) - 1):
        (y0, r0), (y1, r1) = prof[i], prof[i + 1]
        red = i in (3, 5)
        m.cyl(r0, r1, y1 - y0, (0, y0, 0), 0xB5281D if red else (0x7F7A71 if i == 0 else 0xECE9E0), seg=seg, rough=0.7, caps=(False, i == len(prof) - 2))
    rail(m, [(math.sin(a / 14 * math.tau) * 2.96, 21.25, math.cos(a / 14 * math.tau) * 2.96) for a in range(14)], 1.05, 0x20262C, 0.035, closed=True)
    # Lantern room: a low wall, glazing bars, cupola, vane
    m.cyl(1.75, 1.75, 0.9, (0, 21.25, 0), 0xECE9E0, seg=12)
    for a in range(12):
        an = a / 12 * math.tau
        x, z = math.sin(an) * 1.72, math.cos(an) * 1.72
        m.cyl(0.04, 0.04, 2.3, (x, 22.1, z), 0x22282E, seg=4, caps=(False, False))
        m.tube([(x, 22.2, z), (math.sin(an + math.tau / 12) * 1.72, 24.3, math.cos(an + math.tau / 12) * 1.72)], 0.022, 0x22282E, 3)
    m.cyl(1.68, 1.68, 0.06, (0, 23.2, 0), 0x22282E, seg=12, caps=(False, False))
    m.cyl(2.0, 1.9, 0.22, (0, 24.35, 0), 0xB5281D, seg=16)
    m.sphere((1.86, 1.35, 1.86), (0, 24.55, 0), 0xB5281D, 16, 6, 0.45, half=True)
    m.sphere(0.26, (0, 25.95, 0), 0x22282E, 8, 5)
    m.cyl(0.035, 0.02, 1.7, (0, 26.0, 0), 0x22282E, seg=5)
    m.box((0.9, 0.05, 0.03), (0.1, 27.1, 0), 0x22282E)
    door(m, (0, 0.72, 3.32), 0, 0x1E4A35)
    for y, yaw in ((5.0, 0.5), (9.6, 1.7), (14.2, 2.9), (17.6, 4.4)):
        r = 3.35 - (y - 0.75) * 0.062
        window(m, (math.sin(yaw) * (r - 0.03), y, math.cos(yaw) * (r - 0.03)), 0.6, 0.95, yaw, bars=True)
    # Keeper's house against the tower, wall and steps
    m.push((-7.0, 0, -0.5), (0, 0, 0))
    gable(m, 7.6, 6.2, 0.2, 3.0, 5.4, 0xECE9E0, 0x9C2F22, 0.0, 0.4)
    m.box((8.0, 1.8, 6.6), (0, -0.7, 0), 0x6E6B66, rough=0.95)
    door(m, (0.4, 0.25, 3.12), 0, 0x1E4A35)
    window(m, (-2.2, 1.7, 3.1), 1.0, 1.15, 0)
    window(m, (-3.8, 1.7, 0.6), 1.0, 1.15, -math.pi / 2)
    window(m, (2.6, 1.7, 3.1), 0.8, 1.15, 0, lit=False)
    chimney(m, (-1.8, 4.2, -1.2), 2.0)
    m.pop()
    m.cyl(5.6, 6.6, 3.0, (0, -3.0, 0), 0x77736A, seg=20, rough=0.96, caps=(False, True))
    rail(m, [(math.sin(a) * 5.2, 0, math.cos(a) * 5.2) for a in [0.7 + i * 0.35 for i in range(9)]], 1.0, WHITE, 0.035)
    m.finish(ao=0.62, reach=2.6, ground=0.0, rays=32, split=5.0, fade=(0, 5, 0.86))
    l = Model("lighthouse_lens")
    l.cyl(0.55, 0.55, 0.3, (0, -1.1, 0), 0x3B352C, seg=12, rough=0.4)
    l.cyl(0.62, 0.84, 0.45, (0, -0.8, 0), 0xFFE9B8, seg=12, mat=GLOW, caps=(False, False))
    l.cyl(0.84, 0.84, 0.7, (0, -0.35, 0), 0xFFF6DC, seg=12, mat=GLOW, caps=(False, False))
    l.cyl(0.84, 0.6, 0.45, (0, 0.35, 0), 0xFFE9B8, seg=12, mat=GLOW, caps=(False, True))
    for y in (-0.8, -0.35, 0.0, 0.35, 0.8):
        r = 0.88 if abs(y) < 0.4 else 0.66
        l.tube([(math.sin(a / 12 * math.tau) * r, y, math.cos(a / 12 * math.tau) * r) for a in range(12)], 0.035, 0xA98544, 4, 0.3, closed=True)
    l.finish(ao=0.2, reach=0.3)


def harbour():
    rnd = random.Random(4)
    # Jetty bay, 6 m long along z, deck at y = 0; piles reach 6 m down.
    m = Model("jetty")
    for i in range(12):
        m.box((3.5 + rnd.uniform(-0.08, 0.08), 0.09, 0.44), (rnd.uniform(-0.03, 0.03), rnd.uniform(-0.012, 0.012), -2.75 + i * 0.5), 0x8C7A62, (0, rnd.uniform(-0.012, 0.012), 0), 0.92, jitter=0.18)
    for x in (-1.4, 0, 1.4):
        m.box((0.2, 0.26, 6.0), (x, -0.18, 0), WOOD_DARK, rough=0.95)
    for x in (-1.6, 1.6):
        m.cyl(0.17, 0.2, 7.4, (x, -6.4, 0.0), 0x57493A, seg=8, rough=0.95, bands=[(0, 0x2B3324), (0.82, 0x3E3A2C), (0.88, 0x665641)])
        m.cyl(0.2, 0.2, 0.06, (x, 1.0, 0), 0x3C4246, seg=8)
        m.tube([(x * 1.12, -0.15, -1.6), (x * 1.12, -0.6, -1.6)], 0.0, RUBBER, 3)
        for z in (-2.0, 2.0):  # Tyres on chains
            m.push((math.copysign(1.86, x), -0.55, z), (0, 0, math.pi / 2 * 0))
            m.tube([(0, math.cos(a / 10 * math.tau) * 0.3, math.sin(a / 10 * math.tau) * 0.3) for a in range(10)], 0.1, RUBBER, 6, 0.95, closed=True)
            m.pop()
    m.finish(ao=0.65, reach=1.6, rays=32)

    # Where people climb up from a boat, hung on the jetty's edge between two tyres: +z leads onto the deck, y = 0 is the
    # deck. A tread below the edge and a hoop each side to pull on: LANDINGS and STEP in src/layout.ts.
    m = Model("landing")
    m.box((0.86, 0.05, 0.24), (0, -0.395, -0.13), 0x7A6A54, bevel=0.01, rough=0.9)
    for x in (-0.36, 0.36):
        m.tube([(x, -0.39, -0.24), (x, -0.2, -0.06), (x, -0.06, -0.03)], 0.02, 0x3C4246, 5, 0.6)
        m.tube([(x, 0.02, 0.05), (x, 0.8, 0.05), (x, 0.88, 0.12), (x, 0.88, 0.5), (x, 0.8, 0.57), (x, 0.02, 0.57)], 0.022, 0xD9A52A, 6, 0.5)
    m.finish(ao=0.4, reach=0.6)

    # Quay wall, 6 m along x: its face at z = 0 looks at +z, y = 0 is the top.
    q = Model("quay", 38)
    q.box((6.0, 5.4, 0.7), (0, -2.92, -0.42), 0x5E5C56, rough=0.95)
    for row in range(5):  # Courses of granite, darker and weedy toward the water
        y = -0.53 - row * 0.66
        x = -3.0 - (0.42 if row % 2 else 0.0)
        while x < 3.0:
            w = rnd.uniform(1.0, 1.6)
            a, b = max(x + 0.02, -3.0), min(x + w - 0.02, 3.0)
            if b - a > 0.15:
                col = rnd.choice((0x7A776E, 0x6E6B64, 0x827E74, 0x757068)) if y > -1.9 else (0x4A4F3C if y > -2.7 else 0x2B3322)
                q.box((b - a, 0.62, 0.14 + rnd.uniform(0, 0.05)), ((a + b) / 2, y, -0.03), col, rough=0.95)
            x += w
    for i in range(4):  # Coping stones
        q.box((1.47, 0.24, 1.15), (-2.25 + i * 1.5, -0.1 + rnd.uniform(-0.012, 0.012), -0.4), rnd.choice((0x8B887E, 0x938F84, 0x86827A)), rough=0.9, bevel=0.035)
    for row in range(3):  # Flagstones behind it
        for i in range(3):
            q.box((1.94, 0.16, 1.24), (-2.0 + i * 2.0 + (0.12 if row % 2 else -0.12), -0.1 + rnd.uniform(-0.014, 0.014), -1.64 - row * 1.28), rnd.choice((0x7D7A70, 0x86827A, 0x726F68)), rough=0.95)
    q.push((1.6, -1.1, 0.16))  # A tyre, a ring and a ladder down
    q.tube([(math.cos(a / 9 * math.tau) * 0.36, math.sin(a / 9 * math.tau) * 0.36, 0) for a in range(9)], 0.12, RUBBER, 5, 0.95, closed=True)
    q.pop()
    q.tube([(1.6, -0.02, -0.1), (1.6, -0.3, 0.2), (1.6, -0.74, 0.18)], 0.02, 0x3C4246, 4)
    for x in (-1.75, -1.3):
        q.tube([(x, 0.35, -0.2), (x, 0.42, 0.1), (x, 0.0, 0.24), (x, -3.6, 0.22)], 0.028, 0x6A4A38, 5)
    for i in range(9):
        q.box((0.45, 0.035, 0.035), (-1.525, -0.2 - i * 0.38, 0.225), 0x6A4A38, rough=0.7)
    q.cyl(0.13, 0.11, 0.34, (0.1, 0.0, -0.55), 0x2B3034, seg=8, rough=0.5)
    q.cyl(0.18, 0.18, 0.07, (0.1, 0.32, -0.55), 0x2B3034, seg=8, rough=0.5)
    q.finish(ao=0.7, reach=1.0, rays=32)

    # The top of a breakwater, 6 m along z: a paved walk with a parapet on its +x (sea) side. y = 0 is the paving.
    b = Model("pier", 38)
    for i in range(4):
        for k in range(3):
            b.box((1.62, 0.3, 1.47), (-1.75 + k * 1.66, -0.13 + rnd.uniform(-0.012, 0.012), -2.25 + i * 1.5), rnd.choice((0x7C7970, 0x858177, 0x74716A)), rough=0.95)
    for i in range(3):
        b.box((0.62, 0.92, 1.97), (2.62, 0.4, -2.0 + i * 2.0), rnd.choice((0x6E6B64, 0x77736A)), rough=0.95, bevel=0.05)
    b.box((0.74, 0.14, 6.0), (2.62, 0.9, 0), 0x8B877D, rough=0.9, bevel=0.03)
    b.finish(ao=0.6, reach=1.0, rays=32)
    # Where two stretches meet, and the end that carries the harbour light.
    b = Model("pier_turn", 38)
    b.cyl(3.1, 3.05, 0.3, (0, -0.29, 0), 0x7C7970, seg=14, rough=0.95)
    b.finish(ao=0.4, reach=0.8)
    b = Model("pier_head", 38)
    b.cyl(4.4, 4.2, 1.2, (0, -1.0, 0), 0x74716A, seg=16, rough=0.95)
    b.cyl(1.05, 0.95, 0.7, (0, 0.2, 0), 0x8B877D, seg=12, rough=0.9)
    b.cyl(0.42, 0.3, 2.7, (0, 0.9, 0), 0xE6E2D6, seg=12, rough=0.5)
    b.cyl(0.62, 0.62, 0.1, (0, 3.55, 0), 0x2B3034, seg=12, rough=0.5)
    rail(b, [(math.sin(a / 8 * math.tau) * 0.56, 3.62, math.cos(a / 8 * math.tau) * 0.56) for a in range(8)], 0.34, 0x2B3034, 0.018, mid=False, closed=True)
    b.cyl(0.2, 0.2, 0.42, (0, 3.65, 0), 0xFFE9C4, seg=8, mat=GLOW)
    b.cyl(0.3, 0.05, 0.26, (0, 4.07, 0), 0x2B3034, seg=10, rough=0.5)
    b.finish(ao=0.6, reach=1.2, ground=0.2, rays=32)

    # From the quay down to the jetty: 6.6 m along z, falling 0.95 m toward +z. y = 0 is the top.
    g = Model("gangway", 38)
    g.push((0, -0.475, 0), (0.1429, 0, 0))
    for i in range(14):
        g.box((2.5, 0.07, 0.42), (0, 0, -3.1 + i * 0.477), 0x8C7A62, rough=0.92, jitter=0.15)
    for x in (-1.1, 1.1):
        g.box((0.14, 0.24, 6.7), (x, -0.14, 0), WOOD_DARK, rough=0.95)
        rail(g, [(x * 1.12, 0.03, z) for z in (-3.1, -1.0, 1.0, 3.1)], 0.95, 0xC9CED0, 0.026)
    g.pop()
    g.finish(ao=0.55, reach=1.0, rays=32)

    # A stretch of garden fence, 3.6 m along x, for sloping ground
    f = Model("fence")
    for i in range(13):
        h = 0.92 + rnd.uniform(-0.03, 0.03)
        f.box((0.11, h, 0.035), (-1.68 + i * 0.28, h / 2 + 0.06, 0.05), 0xE4E1D6, rough=0.85, jitter=0.08)
    for y in (0.32, 0.74):
        f.box((3.6, 0.09, 0.05), (0, y, 0), 0xD9D5C8, rough=0.85)
    for x in (-1.76, 0, 1.76):
        f.box((0.12, 1.9, 0.12), (x, 0.15, -0.04), 0xD2CEC0, rough=0.9)
    f.finish(ao=0.35, reach=0.8)

    p = Model("lamp_post")
    p.cyl(0.1, 0.07, 3.6, (0, 0, 0), 0x23292E, seg=8, rough=0.5)
    p.cyl(0.17, 0.12, 0.3, (0, 0, 0), 0x23292E, seg=8, rough=0.5)
    p.tube([(0, 3.4, 0), (0, 3.75, 0.18), (0, 3.78, 0.5)], 0.04, 0x23292E, 6, 0.5)
    p.cyl(0.07, 0.24, 0.16, (0, 3.6, 0.5), 0x23292E, seg=10, rough=0.4)
    p.sphere((0.15, 0.17, 0.15), (0, 3.56, 0.5), 0xFFE0A8, 8, 6, mat=GLOW)
    p.finish(ao=0.4, reach=0.6)

    c = Model("harbour_clutter")
    for x, z, s in ((0, 0, 1), (0.95, 0.1, 0.9), (0.35, 0.05, 0.85)):
        y = 0.0 if s > 0.86 else 0.62
        c.push((x, y, z), (0, x * 0.4, 0), s)
        c.box((0.8, 0.6, 0.62), (0, 0.31, 0), 0x2C5F8A if x == 0 else 0xC9732A, bevel=0.02, rough=0.7)
        c.box((0.7, 0.04, 0.52), (0, 0.6, 0), 0x222A30)
        c.pop()
    for i in range(6):  # Creels: hooped lobster pots
        c.push((2.3 + (i % 3) * 0.78, (i // 3) * 0.5, -0.2 + (i // 3) * 0.12), (0, 0.06 * i, 0))
        c.box((0.68, 0.05, 0.5), (0, 0.04, 0), WOOD_DARK)
        for x in (-0.3, 0, 0.3):
            c.tube([(x, 0.05 + math.sin(a) * 0.4, math.cos(a) * 0.24) for a in [k / 6 * math.pi for k in range(7)]], 0.018, 0x9A8461, 4, 0.9)
        for a in (0.5, 1.2, 1.94, 2.64):
            c.tube([(-0.32, 0.05 + math.sin(a) * 0.4, math.cos(a) * 0.24), (0.32, 0.05 + math.sin(a) * 0.4, math.cos(a) * 0.24)], 0.011, 0x2F6B5B, 3, 0.95)
        c.pop()
    for i, col in enumerate((0x1F4F7C, 0xB0432A, 0x57606A)):
        c.cyl(0.29, 0.29, 0.86, (-1.2 - (i % 2) * 0.66, 0, 0.1 + i * 0.42), col, seg=12, rough=0.55, bands=[(0, col), (0.33, 0x20262B), (0.36, col), (0.66, 0x20262B), (0.69, col)])
    c.tube([(math.sin(a * 0.8) * (0.34 - a * 0.002), 0.05 + a * 0.008, 1.5 + math.cos(a * 0.8) * (0.34 - a * 0.002)) for a in range(34)], 0.035, 0xC2B07F, 5, 0.95)
    for x, y, z, col in ((4.9, 0.18, 0.3, 0xE2541B), (5.25, 0.18, 0.05, 0xE9E3D2), (5.05, 0.18, -0.35, 0xE2541B), (5.08, 0.5, 0.0, 0xD8B62E)):
        c.sphere(0.19, (x, y, z), col, 8, 6, 0.5)
    c.finish(ao=0.65, reach=0.9, ground=0.0, rays=32)

    f = Model("fishing_boat", 36)
    small_boat(f, 0x1F5C6E, 0xE7E1D2, 6.4, 2.3)
    f.finish(ao=0.65, reach=1.2, rays=32)
    f = Model("rowing_boat", 36)
    skiff(f, 0xE7E1D2, 0x8A2F22)
    f.finish(ao=0.6, reach=0.9, rays=32)


def hull(m, stations, colors, rough=0.55):
    """`stations`: (z, half beam, gunwale y, bilge factor, keel y) bow to stern order irrelevant, stern first."""
    rings = []
    for z, b, g, k, ky in stations:
        rings.append([(b, g, z), (b * 0.98, g * 0.45 + ky * 0.1, z), (b * k, ky * 0.62, z), (0, ky, z), (-b * k, ky * 0.62, z), (-b * 0.98, g * 0.45 + ky * 0.1, z), (-b, g, z)])
    m.loft(rings, colors, rough)
    m.faces(rings[0], [(0, 1, 2, 3, 4, 5, 6)], colors[0], rough, smooth=False)
    m.faces(rings[-1], [(6, 5, 4, 3, 2, 1, 0)], colors[1], rough, smooth=False)
    return rings


def small_boat(m, paint, white, length, beam):
    l, b = length, beam / 2
    st = [(-l * 0.48, b * 0.86, 0.62, 0.7, -0.32), (-l * 0.25, b, 0.6, 0.75, -0.42), (l * 0.05, b * 1.02, 0.66, 0.72, -0.45), (l * 0.3, b * 0.78, 0.84, 0.55, -0.4), (l * 0.45, b * 0.34, 1.04, 0.35, -0.2), (l * 0.52, b * 0.05, 1.16, 0.3, 0.2)]
    hull(m, st, [white, paint, 0x6B241C, 0x6B241C, paint, white])
    m.loft([[(-b_ * 0.9, g - 0.22, z), (b_ * 0.9, g - 0.22, z)] for z, b_, g, k, ky in st], 0x8C7A62, 0.9, smooth=False)
    m.tube([(b_, g, z) for z, b_, g, k, ky in st] + [(-b_, g, z) for z, b_, g, k, ky in reversed(st)], 0.05, WOOD, 5, 0.8)
    m.box((1.15, 1.45, 1.5), (0, 1.15, l * 0.14), white, bevel=0.05, rough=0.6, taper=0.92)
    m.box((1.35, 0.08, 1.8), (0, 1.92, l * 0.13), paint, bevel=0.03)
    m.box((0.85, 0.5, 0.02), (0, 1.5, l * 0.14 + 0.74), 0x0A141B, (-0.05, 0, 0), 0.06, mat=GLASS)
    for s in (1, -1):
        m.box((0.02, 0.5, 0.9), (s * 0.565, 1.5, l * 0.14), 0x0A141B, rough=0.06, mat=GLASS)
    m.cyl(0.05, 0.035, 2.4, (0, 1.9, -l * 0.02), 0xD9D4C4, seg=6)
    m.tube([(0, 2.4, -l * 0.02), (0, 3.0, -l * 0.36)], 0.035, 0xD9D4C4, 5)
    m.tube([(0, 4.2, -l * 0.02), (0, 3.0, -l * 0.36)], 0.012, 0x2A2F33, 3)
    m.sphere(0.07, (0, 4.35, -l * 0.02), 0xFFF2D6, 6, 5, mat=GLOW)
    m.box((0.7, 0.4, 0.6), (0.2, 0.62, -l * 0.28), 0xC9732A, bevel=0.02)


def skiff(m, white, trim):
    st = [(-1.7, 0.56, 0.42, 0.72, -0.16), (-0.6, 0.72, 0.4, 0.72, -0.2), (0.6, 0.68, 0.46, 0.65, -0.2), (1.5, 0.36, 0.58, 0.45, -0.1), (1.95, 0.04, 0.7, 0.3, 0.16)]
    hull(m, st, [trim, white, white, white, white, trim])
    m.loft([[(-b * 0.93, g - 0.03, z), (-b * 0.7, -0.06, z), (b * 0.7, -0.06, z), (b * 0.93, g - 0.03, z)] for z, b, g, k, ky in st], 0x9A8260, 0.9, smooth=False)
    m.tube([(b, g, z) for z, b, g, k, ky in st] + [(-b, g, z) for z, b, g, k, ky in reversed(st)], 0.04, trim, 5, 0.7)
    for z in (-1.1, 0.0, 0.9):
        m.box((1.25 if z < 0.5 else 1.0, 0.05, 0.24), (0, 0.26, z), WOOD, rough=0.9)


# ------------------------------------------------------------------ at sea
def trawler():
    """18 m stern trawler. y = 0 at its own waterline; the game lists it on the rock."""
    m = Model("trawler", 36)
    G, W, R = 0x2C5A4C, 0xE4E1D6, 0x7B2A1E
    st = [(-8.6, 2.3, 1.9, 0.82, -0.9), (-7.0, 2.65, 1.75, 0.84, -1.5), (-2.5, 2.85, 1.65, 0.86, -1.9), (2.5, 2.8, 1.9, 0.8, -1.9), (6.0, 2.1, 2.6, 0.6, -1.7), (8.2, 1.0, 3.3, 0.4, -1.0), (9.3, 0.12, 3.8, 0.3, 0.4)]
    hull(m, st, [W, G, R, R, G, W], 0.7)
    m.loft([[(-b * 0.96, g - 0.75, z), (b * 0.96, g - 0.75, z)] for z, b, g, k, ky in st], 0x6F6455, 0.92, smooth=False)
    m.loft([[(b * 0.94, g - 0.75, z), (b * 0.94, g, z)] for z, b, g, k, ky in st], W, 0.8)
    m.loft([[(-b * 0.94, g, z), (-b * 0.94, g - 0.75, z)] for z, b, g, k, ky in st], W, 0.8)
    m.tube([(b, g, z) for z, b, g, k, ky in st] + [(-b, g, z) for z, b, g, k, ky in reversed(st)], 0.09, 0x3B332A, 6, 0.8)
    for s in (1, -1):
        m.tube([(s * (b + 0.02), g * 0.42, z) for z, b, g, k, ky in st[:-1]], 0.06, 0x20382F, 4, 0.8)
        m.text("SOLVEIG", 0.62, (s * 2.49, 1.62, 4.25), (0, s * (math.pi / 2 - 0.2), 0), W)
        for i in range(5):  # Rust running from the scuppers
            m.box((0.012, 0.8, 0.12), (s * 2.86, 0.75, -4 + i * 1.7), 0x7A4526, rough=0.95)
    m.text("SOLVEIG", 0.5, (0, 1.2, -8.63), (0, math.pi, 0), W)
    # Deckhouse, bridge, funnel
    m.box((3.6, 2.4, 4.8), (0, 2.3, 1.6), W, bevel=0.08, rough=0.7)
    m.box((3.2, 2.2, 3.0), (0, 4.6, 2.0), W, bevel=0.08, rough=0.7, taper=0.94)
    m.box((3.9, 0.14, 3.7), (0, 5.78, 2.0), G, bevel=0.04)
    for x in (-1.0, 0, 1.0):
        m.box((0.82, 0.8, 0.03), (x, 4.95, 3.46), 0x0A141B, (-0.03, 0, 0), 0.06, mat=GLASS)
    for s in (1, -1):
        for z in (1.1, 2.1, 3.0):
            m.box((0.03, 0.8, 0.75), (s * 1.57, 4.95, z), 0x0A141B, rough=0.06, mat=GLASS)
        for z in (0.2, 1.7, 3.1):
            m.push((s * 1.81, 2.6, z), (0, s * math.pi / 2, 0))
            m.cyl(0.24, 0.24, 0.04, (0, 0, -0.02), 0x9A9C96, (math.pi / 2, 0, 0), 10, 0.4)
            m.cyl(0.17, 0.17, 0.05, (0, 0, -0.01), LAMP, (math.pi / 2, 0, 0), 10, mat=GLOW)
            m.pop()
        rail(m, [(s * 1.75, 3.5, -0.7), (s * 1.75, 3.5, 0.6), (s * 1.75, 3.5, 1.9), (s * 1.75, 3.5, 3.4)], 0.9, 0xC5C8C4, 0.03)
    m.cyl(0.5, 0.42, 1.7, (0, 3.5, 0.0), G, seg=10, bands=[(0, G), (0.55, W), (0.75, G)])
    # Foremast, gallows, winch, net drum, trawl boards
    m.cyl(0.13, 0.07, 7.2, (0, 2.0, 5.4), 0xC9A24A, seg=8)
    m.tube([(0, 3.0, 5.4), (0, 6.0, 8.6)], 0.07, 0xC9A24A, 6)
    for x, z in ((-2.0, 3.8), (2.0, 3.8), (0, 9.2)):
        m.tube([(0, 9.1, 5.4), (x, 3.2, z)], 0.02, 0x24282B, 3)
    m.sphere(0.12, (0, 9.25, 5.4), 0xFFF2D6, 6, 5, mat=GLOW)
    for s in (1, -1):
        m.tube([(s * 2.1, 1.0, -6.9), (s * 2.0, 5.0, -6.9), (s * 1.6, 5.4, -6.9), (0, 5.5, -6.9)], 0.13, 0xC9A24A, 7, 0.7)
        m.box((0.12, 1.5, 1.1), (s * 2.3, 2.0, -7.6), 0x5C4A3A, rough=0.95)
    m.cyl(0.62, 0.62, 2.3, (-1.15, 1.65, -5.2), 0x2D7264, (0, 0, -math.pi / 2), 12, 0.95)
    for x in (-1.2, 1.2):
        m.cyl(0.8, 0.8, 0.07, (x - 0.035, 1.65, -5.2), 0x53402F, (0, 0, -math.pi / 2), 12, 0.7)
    rnd = random.Random(9)
    for i in range(9):  # Spilled net and fish boxes slid to the low side
        m.sphere((0.6, 0.2, 0.5), (1.5 + rnd.uniform(-0.6, 0.5), 1.05, -3.4 + rnd.uniform(-1.2, 1.4)), 0x2D7264 if i % 3 else 0xC8662A, 6, 4, 0.95)
    for i in range(4):
        m.box((0.8, 0.3, 0.55), (1.7, 1.15 + (i // 2) * 0.32, -1.6 - (i % 2) * 0.7), 0xD8B62E, (0, rnd.uniform(-0.3, 0.3), 0), 0.7, bevel=0.02)
    m.finish(ao=0.68, reach=2.0, rays=32, split=4.0, grime=0.18)


def sea():
    d = Model("dinghy", 36)  # Ida's sailing dinghy, turned over: y = 0 at the waterline, keel up
    d.push((0, 0.28, 0), (0, 0, math.pi))
    st = [(-1.95, 0.62, 0.4, 0.74, -0.18), (-0.7, 0.82, 0.38, 0.74, -0.24), (0.7, 0.76, 0.44, 0.66, -0.24), (1.7, 0.4, 0.56, 0.45, -0.12), (2.2, 0.04, 0.66, 0.3, 0.16)]
    hull(d, st, [0xE9C22F, 0xF1EEE4, 0xF1EEE4, 0xF1EEE4, 0xF1EEE4, 0xE9C22F], 0.4)
    d.box((0.05, 0.75, 0.5), (0, -0.55, -0.1), 0x8A5A32, rough=0.6)
    d.box((0.05, 0.5, 0.3), (0, -0.2, -2.05), 0x8A5A32, rough=0.6)
    d.tube([(b, g, z) for z, b, g, k, ky in st] + [(-b, g, z) for z, b, g, k, ky in reversed(st)], 0.045, 0xE9C22F, 5, 0.6)
    d.pop()
    d.faces([(0.7, 0.03, 0.4), (3.0, -0.04, 1.4), (3.7, -0.03, -0.4), (2.4, 0.02, -1.6), (1.0, 0.04, -1.2)], [(0, 1, 2, 3, 4)], 0xD8D9D2, 0.6, smooth=False)
    d.finish(ao=0.5, reach=0.9)

    r = Model("liferaft", 50)
    ring = [(math.cos(a / 10 * math.tau) * 1.35, 0.12, math.sin(a / 10 * math.tau) * 1.35) for a in range(10)]
    r.tube(ring, 0.24, 0x1C2024, 8, 0.8, closed=True)
    r.tube([(x, 0.5, z) for x, y, z in ring], 0.23, 0xEB5A1C, 8, 0.7, closed=True)
    r.cyl(1.3, 1.3, 0.05, (0, 0.1, 0), 0x2A2F33, seg=10)
    for a in (0, math.pi / 2):  # Arches and a canopy open on one side
        r.tube([(math.cos(t) * 1.3 * math.cos(a), 0.6 + math.sin(t) * 1.05, math.cos(t) * 1.3 * math.sin(a)) for t in [k / 8 * math.pi for k in range(9)]], 0.09, 0xEB5A1C, 6, 0.7)
    rows = []
    for t in (0.0, 0.35, 0.7, 1.05, 1.4, math.pi / 2):
        rows.append([(math.cos(a) * 1.4 * math.cos(t), 0.62 + math.sin(t) * 1.1, math.sin(a) * 1.4 * math.cos(t)) for a in [math.pi * 0.72 + k / 8 * math.pi * 1.56 for k in range(9)]])
    r.loft(rows, [0xF06A24, 0xF06A24, 0xF4F0E4, 0xF06A24, 0xF06A24, 0xF4F0E4, 0xF06A24, 0xF06A24], 0.75)
    r.loft([list(reversed(x)) for x in rows], 0x9C3C14, 0.85)
    r.sphere(0.07, (0, 1.82, 0), 0xFFF4DC, 6, 5, mat=GLOW)
    r.finish(ao=0.6, reach=0.9)

    for name, col, lamp in (("buoy_port", 0xC42A1E, RED_LAMP), ("buoy_starboard", 0x1F7A46, GREEN_LAMP)):
        b = Model(name)
        b.cyl(0.35, 1.0, 0.5, (0, -0.9, 0), 0x2B2F2C, seg=12)
        b.cyl(1.0, 1.0, 0.62, (0, -0.4, 0), col, seg=12, bands=[(0, 0x2A3326), (0.45, col)])
        for a in range(4):
            an = a * math.pi / 2 + 0.4
            b.tube([(math.sin(an) * 0.78, 0.2, math.cos(an) * 0.78), (math.sin(an) * 0.24, 2.5, math.cos(an) * 0.24)], 0.05, col, 5, 0.6)
        for y, q in ((0.95, 0.6), (1.7, 0.42)):
            b.tube([(math.sin(a / 8 * math.tau) * q, y, math.cos(a / 8 * math.tau) * q) for a in range(8)], 0.035, col, 4, 0.6, closed=True)
        if "port" in name and "star" not in name:
            b.cyl(0.36, 0.36, 0.62, (0, 1.35, 0), col, seg=10)
        else:
            b.cyl(0.5, 0.03, 0.8, (0, 1.3, 0), col, seg=10)
        b.cyl(0.3, 0.3, 0.06, (0, 2.5, 0), 0x2B2F2C, seg=8)
        b.cyl(0.13, 0.11, 0.3, (0, 2.56, 0), lamp, seg=8, mat=GLOW)
        b.box((0.4, 0.3, 0.03), (0, 2.1, 0.32), 0x15202E, (-0.3, 0, 0), 0.2)
        b.finish(ao=0.55, reach=0.8)

    j = Model("lifejacket")  # Drifting gear near a wreck
    j.box((0.44, 0.12, 0.5), (0, 0.02, 0), 0xEB5A1C, bevel=0.05, rough=0.8)
    j.box((0.1, 0.13, 0.42), (0, 0.03, 0.04), 0x1C2024, rough=0.8)
    j.box((0.4, 0.02, 0.05), (0, 0.085, -0.08), 0xE9ECE8, rough=0.3)
    j.finish(ao=0.3, reach=0.3)

    s = Model("coaster", 36)  # A small cargo ship on the horizon
    st = [(-30, 5.6, 4.4, 0.85, -2), (-20, 6, 3.6, 0.88, -2.4), (10, 6, 3.6, 0.88, -2.4), (24, 4.2, 5.2, 0.6, -2.2), (31, 0.4, 7, 0.3, 0)]
    hull(s, st, [0x18324A, 0x18324A, 0x6B241C, 0x6B241C, 0x18324A, 0x18324A], 0.7)
    s.loft([[(-b * 0.97, g - 0.5, z), (b * 0.97, g - 0.5, z)] for z, b, g, k, ky in st], 0x5A4438, 0.9, smooth=False)
    s.box((9, 5, 7), (0, 6.0, -23), WHITE, bevel=0.1)
    s.box((8, 3, 5), (0, 10.0, -22.6), WHITE, bevel=0.1)
    s.box((7.2, 1.1, 0.1), (0, 10.4, -20.05), 0xFFD9A0, mat=GLOW)
    for i in range(5):
        s.box((0.8, 0.8, 0.1), (-3.2 + i * 1.6, 6.8, -19.45), 0xFFD9A0, mat=GLOW)
    s.cyl(1.0, 0.9, 4, (0, 9, -27), 0xB5281D, seg=10)
    for z in (-10, 0, 10):
        s.box((9.6, 1.4, 8.4), (0, 4.0, z), 0x7A4A38, bevel=0.1)
    s.cyl(0.25, 0.15, 11, (0, 4, 18), 0xC9A24A, seg=6)
    s.sphere(0.35, (0, 15.4, 18), 0xFFF2D6, 6, 5, mat=GLOW)
    s.sphere(0.35, (0, 13.6, -22), 0xFFF2D6, 6, 5, mat=GLOW)
    s.finish(ao=0.5, reach=4, rays=24)


def rocks():
    for i, (size, seed) in enumerate((((1.0, 0.72, 1.15), 3), ((0.85, 1.25, 0.9), 8), ((1.25, 0.6, 0.95), 14))):
        for name, sub in (("rock", 3), ("stone", 2)):  # Boulders about 2 m across, for breakwaters and shores; stones for phones
            m = Model(f"{name}_{'abc'[i]}", 28)
            m.rock(size, seed=seed, sub=sub, color=0x686560, weed=None)
            m.finish(ao=0.5, reach=1.0, rays=24, fade=(-0.8, 0.5, 0.55))
    # Skerries and stacks, y = 0 at the waterline: weed at the foot, gull white on the ledges
    m = Model("stack_a", 26)
    m.rock((5.2, 15, 4.6), (0, 0, 0), 21, 0x55534E, 4, weed=1.4, white=9)
    m.rock((3.4, 7.5, 3.6), (4.2, -0.5, 2.4), 5, 0x5B5953, 3, weed=1.4, white=5)
    m.rock((4.4, 3.2, 4.0), (-4.5, -0.4, -2), 11, 0x504E49, 3, weed=1.6)
    m.finish(ao=0.6, reach=5, rays=24)
    m = Model("stack_b", 26)
    m.rock((8.5, 5.2, 6.0), (0, -0.4, 0), 31, 0x57554F, 4, weed=1.4, white=3.4)
    m.rock((4.0, 7.2, 3.4), (-3.6, 0, 1.4), 17, 0x5B5953, 3, weed=1.3, white=5)
    m.finish(ao=0.6, reach=4, rays=24)
    m = Model("stack_c", 26)
    m.rock((3.4, 2.4, 6.4), (0, -0.4, 0), 44, 0x4E4C47, 4, weed=1.5)
    m.rock((2.2, 3.4, 2.6), (1.6, -0.3, 3.4), 23, 0x55534E, 3, weed=1.5, white=2.4)
    m.finish(ao=0.55, reach=3, rays=24)


def animals():
    d = Model("dolphin", 60)
    # Body rings along z: (z, half width, top, bottom)
    body = [(1.28, 0.03, 0.03, -0.04), (1.05, 0.055, 0.045, -0.055), (0.93, 0.1, 0.12, -0.09), (0.7, 0.17, 0.2, -0.15), (0.3, 0.23, 0.27, -0.22), (-0.15, 0.22, 0.26, -0.21), (-0.6, 0.14, 0.17, -0.13), (-0.95, 0.07, 0.09, -0.07), (-1.2, 0.03, 0.04, -0.03)]
    seg = 10
    rings = []
    for z, w, t, b in body:
        rings.append([(math.cos(a / seg * math.tau) * w, (t if math.sin(a / seg * math.tau) > 0 else -b) * math.sin(a / seg * math.tau), z) for a in range(seg)])
    cols = [0x5C6B78 if k < 5 else 0xC4CCD0 for k in range(seg)]
    d.loft(rings, cols, 0.25, closed=True, close_ends=True)
    d.loft([[(0, 0.22, -0.22), (0.025, 0.22, 0.02), (0, 0.22, 0.2)], [(0, 0.47, -0.34), (0.004, 0.485, -0.32), (0, 0.49, -0.3)]], 0x4A5764, 0.3, closed=True)
    for s in (1, -1):
        d.faces([(s * 0.16, -0.08, 0.52), (s * 0.17, -0.1, 0.26), (s * 0.46, -0.22, 0.12)], [(0, 1, 2), (2, 1, 0)], 0x4A5764, 0.3)
        d.faces([(0, 0.02, -1.1), (s * 0.36, 0.02, -1.42), (0, 0.0, -1.28)], [(0, 1, 2), (2, 1, 0)], 0x4A5764, 0.3)
        d.sphere(0.018, (s * 0.115, 0.05, 0.86), 0x101418, 5, 4, 0.1)
    d.split(0.35)
    d.finish(ao=0.2, reach=0.4)
    gull()


def gull():
    """In three models, wings spread flat: the game beats and folds the wings and tucks up the legs in the vertex shader
    (src/life.ts). It relies on the root of a wing at x = 0.06 and its wrist at x = 0.38."""
    white, mantle, under, black = 0xF4F3EE, 0x8F9CA8, 0xE9EAE8, 0x1E2226
    g = Model("gull_body", 60)
    # Rings along z: (z, half width, height of the middle)
    body = [(0.325, 0.016, 0.044), (0.29, 0.04, 0.05), (0.235, 0.047, 0.05), (0.165, 0.052, 0.024), (0.05, 0.077, 0.0), (-0.09, 0.072, 0.0), (-0.21, 0.042, 0.012), (-0.27, 0.022, 0.018)]
    seg = 8
    rings = [[(math.cos((a + 0.5) / seg * math.tau) * r, y + math.sin((a + 0.5) / seg * math.tau) * r, z) for a in range(seg)] for z, r, y in body]
    # Back of the head to the shoulders white, then the grey mantle over the top half.
    g.loft(rings[:5], white, 0.8, closed=True, close_ends=True)
    g.loft(rings[4:], [mantle if k < 3 else white for k in range(seg)], 0.8, closed=True, close_ends=True)
    g.faces([(0.013, 0.042, 0.318), (0, 0.056, 0.318), (-0.013, 0.042, 0.318), (0, 0.03, 0.318), (0, 0.034, 0.392)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], 0xE8B02E, 0.5)
    tail = [(0.022, 0.018, -0.22), (-0.022, 0.018, -0.22), (-0.075, 0.012, -0.4), (0.0, 0.02, -0.425), (0.075, 0.012, -0.4)]
    g.faces(tail, [(0, 1, 2, 3), (0, 3, 4)], white)
    g.faces(tail, [(3, 2, 1, 0), (4, 3, 0)], white)
    for s in (1, -1):
        eye = [(s * 0.0375, 0.069, 0.292), (s * 0.0445, 0.06, 0.279), (s * 0.0385, 0.055, 0.293), (s * 0.0335, 0.063, 0.304)]
        g.faces(eye, [(0, 1, 2, 3) if s < 0 else (3, 2, 1, 0)], 0x14161A, 0.3)
    g.finish(ao=0.0, reach=0.2, rays=4)

    w = Model("gull_wings", 60)
    # Out along the wing: (x, front edge, where the white hem begins, back edge, height)
    ribs = [(0.06, 0.125, -0.07, -0.115, 0.034), (0.2, 0.155, -0.045, -0.095, 0.05), (0.38, 0.2, 0.01, -0.04, 0.052), (0.54, 0.17, 0.005, -0.04, 0.046), (0.68, 0.075, -0.045, -0.08, 0.034), (0.8, -0.03, -0.1, -0.12, 0.022), (0.91, -0.155, -0.165, -0.17, 0.008)]
    for s in (1, -1):
        v = [(s * x, y - (0.012 if k else 0), z) for x, front, hem, back, y in ribs for k, z in enumerate((front, hem, back))]
        top, tops, bottoms = [], [], []
        for i in range(len(ribs) - 1):
            for k in (0, 1):
                a = i * 3 + k
                top.append((a + 3, a + 4, a + 1, a) if s > 0 else (a, a + 1, a + 4, a + 3))
                tops.append(black if i >= 4 else white if k else mantle)
                bottoms.append(0x3A4046 if i >= 4 else white if k else under)
        w.faces(v, top, tops, 0.8)
        w.faces(v, [tuple(reversed(f)) for f in top], bottoms, 0.8)
    w.finish(ao=0.0, reach=0.2, rays=4)

    f = Model("gull_legs", 60)
    for s in (1, -1):
        f.tube([(s * 0.03, -0.05, -0.02), (s * 0.034, -0.17, -0.02)], 0.007, 0xD99A8C, 3, 0.7, caps=False)
        foot = [(s * 0.034, -0.166, -0.03), (s * 0.034 + 0.024, -0.172, 0.035), (s * 0.034 - 0.024, -0.172, 0.035)]
        f.faces(foot, [(0, 2, 1)], 0xD99A8C, 0.7)
    f.finish(ao=0.0, reach=0.2, rays=4)


SETS = {"boat": [boat], "coast": [cottages, station, lighthouse, harbour, rocks], "sea": [trawler, sea, animals]}

os.makedirs(OUT, exist_ok=True)
for name, builders in SETS.items():
    if only and name not in only:
        continue
    reset()
    random.seed(11)
    for b in builders:
        b()
    path = os.path.join(OUT, f"{name}.glb")
    write_glb(path, list(bpy.context.collection.objects))
    print(f"{path}  {os.path.getsize(path) / 1024:.0f} KB")
