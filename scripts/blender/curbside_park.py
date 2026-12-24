"""Northpass park kit: the lodge, the bridges, the mill, the lookout and what stands about the trails.

Built in the game's own axes (Y up, metres, fronts face +z). Written as a quantized GLB, twelve bytes a corner: normals
are left out for the game to work out (corners that share one are smooth), and a bridge is stored as the half with z > 0
(`half` in its node's extras; the rest is the same turned about). Each corner's colour has baked occlusion; its alpha says what the surface is
(FINISH below), for the game's shader to grain, course and light.
"""
from math import cos, pi, sin
from pathlib import Path
import json
import random
import struct
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

target = Path(__file__).resolve().parents[2] / 'examples/public/assets/curbside/park.glb'
models = []
verts, faces, colors, smooth = [], [], [], []
# What a surface is, in the colour's alpha. northpass.ts reads the same numbers.
FINISH = {'lamp': 0, 'glass': 36, 'water': 72, 'metal': 108, 'stone': 144, 'shingle': 180, 'plank': 216, 'bark': 234, 'log': 255}
PAINT = {
    'log': ('7d5233', 'log'), 'darklog': ('54371f', 'log'), 'bark': ('6a4a34', 'bark'), 'cut': ('c89a62', 'plank'),
    'plank': ('8a6440', 'plank'), 'grey': ('847a6d', 'plank'), 'greydark': ('5b544b', 'plank'), 'red': ('8c3426', 'plank'), 'cream': ('e2d2ae', 'plank'), 'green': ('33503f', 'plank'),
    'roof': ('3d5647', 'shingle'), 'roofbrown': ('5b4436', 'shingle'), 'cedar': ('8b5b3a', 'shingle'),
    'stone': ('8d867b', 'stone'), 'stonedark': ('625d56', 'stone'), 'rock': ('77736c', 'stone'), 'lime': ('d9cdb4', 'stone'),
    'steel': ('5f7466', 'metal'), 'rust': ('8a4b2c', 'metal'), 'rustdark': ('4f2f22', 'metal'), 'iron': ('2d2f31', 'metal'), 'chrome': ('b7bcb8', 'metal'), 'canvas': ('d9c9a2', 'metal'),
    'canoe': ('b3402a', 'metal'), 'canoe2': ('2f6b57', 'metal'), 'canoe3': ('d9a13a', 'metal'), 'camper': ('e7dcc0', 'metal'), 'camper2': ('d1743a', 'metal'),
    'glass': ('6f7f7c', 'glass'), 'lamp': ('ffc163', 'lamp'), 'ember': ('ff6a24', 'lamp'), 'pool': ('4fb3b0', 'water'), 'pooldeep': ('1f7f92', 'water'), 'rustpool': ('c47a35', 'stone'),
}


def tint(paint, by=0.0):
    hexed, finish = PAINT[paint]
    k = 1 + by
    return tuple(min(1, int(hexed[i:i+2], 16)/255*k) for i in (0, 2, 4)) + (FINISH[finish]/255,)


def face(points, paint, soft=False):
    """One flat polygon, counter-clockwise from outside."""
    start = len(verts)
    verts.extend(tuple(p) for p in points)
    faces.append(list(range(start, start+len(points))))
    colors.append(paint if isinstance(paint, tuple) else tint(paint))
    smooth.append(soft)


def spar(a, b, w, d, paint, up=(0, 1, 0), ends=True, hide=None):
    """A squared timber from a to b, w across and d deep. The side towards `hide` is against something: left out."""
    a, b = Vector(a), Vector(b)
    t = (b-a).normalized()
    ref = Vector(up)
    if abs(t.dot(ref)) > .98:
        ref = Vector((0, 0, 1)) if abs(t.z) < .9 else Vector((1, 0, 0))
    u = ref.cross(t).normalized()
    v = t.cross(u)
    c = paint if isinstance(paint, tuple) else tint(paint, random.uniform(-.09, .07))
    p = [q + u*(i*w/2) + v*(j*d/2) for q in (a, b) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for k in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)) + (((3, 2, 1, 0), (4, 5, 6, 7)) if ends else ()):
        if hide is None or (p[k[1]]-p[k[0]]).cross(p[k[2]]-p[k[0]]).normalized().dot(hide) < .9:
            face([p[i] for i in k], c)


def box(x, y, z, w, h, d, paint, turn=0.0):
    """A block standing with its middle at (x, y, z)."""
    c, s = cos(turn), sin(turn)
    col = paint if isinstance(paint, tuple) else tint(paint, random.uniform(-.05, .05))
    p = [Vector((x+i*w/2*c+k*d/2*s, y+j*h/2, z-i*w/2*s+k*d/2*c)) for j in (-1, 1) for i, k in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for k in ((0, 1, 2, 3), (7, 6, 5, 4), (1, 0, 4, 5), (2, 1, 5, 6), (3, 2, 6, 7), (0, 3, 7, 4)):
        face([p[i] for i in k], col)


def log(a, b, r, paint='log', sides=6, r2=None, ends=True, hide=None):
    """A round timber, sides smooth. Those towards `hide` are indoors: left out."""
    a, b = Vector(a), Vector(b)
    t = (b-a).normalized()
    u = t.orthogonal().normalized()
    v = t.cross(u)
    c = tint(paint, random.uniform(-.1, .08))
    r2 = r if r2 is None else r2
    ring = [[q + (u*cos(2*pi*i/sides) + v*sin(2*pi*i/sides))*rr for i in range(sides)] for q, rr in ((a, r), (b, r2))]
    for i in range(sides):
        j = (i+1) % sides
        way = 2*pi*(i+.5)/sides
        if hide is None or (u*cos(way)+v*sin(way)).dot(hide) < .35:
            face([ring[0][i], ring[0][j], ring[1][j], ring[1][i]], c, True)
    if ends:
        cut = tint('cut' if paint in ('log', 'darklog') else paint, -.15)
        face(ring[1], cut)
        face(ring[0][::-1], cut)


def gable(x, z, w, d, eave, rise, over, paint='roof', turn=0.0, thick=.28, ends='plank', y=0.0):
    """A pitched roof, its ridge along local z; w across, d along. `ends`: the paint of the triangles under it."""
    c, s = cos(turn), sin(turn)

    def at(lx, ly, lz):
        return Vector((x+lx*c+lz*s, y+ly, z-lx*s+lz*c))
    hw, hd = w/2+over, d/2+over
    low = eave-rise*over/(w/2)
    for side in (-1, 1):
        a, b = at(side*hw, low, -hd), at(side*hw, low, hd)
        r0, r1 = at(0, eave+rise, -hd), at(0, eave+rise, hd)
        up = Vector((0, thick, 0))
        quad = [a+up, r0+up, r1+up, b+up]
        under = [a, b, r1, r0]
        fascia = [a, a+up, b+up, b]
        front = [b, b+up, r1+up, r1]
        back = [r0, r0+up, a+up, a]
        for pts, col in ((quad, paint), (under, 'darklog'), (fascia, 'darklog'), (front, 'darklog'), (back, 'darklog')):
            face(pts if side > 0 else pts[::-1], col)
    if ends:
        for e in (-1, 1):
            tri = [at(-w/2, eave, e*d/2), at(w/2, eave, e*d/2), at(0, eave+rise, e*d/2)]
            face(tri if e > 0 else tri[::-1], ends)


def window(x, y, z, w, h, turn=0.0, paint='cream', bars=1):
    """A lit pane in its frame, facing local +z."""
    c, s = cos(turn), sin(turn)

    def at(lx, ly, lz):
        return Vector((x+lx*c+lz*s, y+ly, z-lx*s+lz*c))
    face([at(-w/2, -h/2, .04), at(w/2, -h/2, .04), at(w/2, h/2, .04), at(-w/2, h/2, .04)], 'glass')
    t = .13
    wall = Vector((-s, 0, -c))
    for a, b in (((-w/2, -h/2), (w/2, -h/2)), ((-w/2, h/2), (w/2, h/2)), ((-w/2, -h/2), (-w/2, h/2)), ((w/2, -h/2), (w/2, h/2))):
        spar(at(a[0], a[1], .06), at(b[0], b[1], .06), t, t, paint, ends=False, hide=wall)
    for i in range(1, bars+1):
        lx = -w/2 + w*i/(bars+1)
        spar(at(lx, -h/2, .06), at(lx, h/2, .06), .06, .06, paint, ends=False, hide=wall)


def rock(x, y, z, rx, ry, rz, seed, paint='rock', rings=4, sides=7, rough=.34):
    """A weathered boulder: a ball pushed about by noise, flat faced."""
    pts = []
    for r in range(rings+1):
        a = pi*r/rings
        row = []
        for i in range(sides):
            b = 2*pi*(i+.5*(r % 2))/sides
            n = Vector((sin(a)*cos(b), cos(a), sin(a)*sin(b)))
            k = 1+rough*noise.noise(n*1.9+Vector((seed*3.1, seed*1.7, seed)))*2
            row.append(Vector((x+n.x*rx*k, y+n.y*ry*k, z+n.z*rz*k)))
        pts.append(row)
    for r in range(rings):
        for i in range(sides):
            j = (i+1) % sides
            o = r % 2
            col = tint(paint, random.uniform(-.14, .1))
            a, b, c, d = pts[r][i], pts[r][j], pts[r+1][i], pts[r+1][j]
            tris = ((a, b, c), (b, d, c)) if not o else ((a, d, c), (a, b, d))
            for t in tris:
                if (t[1]-t[0]).cross(t[2]-t[0]).length > 1e-4:
                    face(t, col)


def rail(a, b, h=1.1, every=2.2, paint='log', rails=(1, .55), r=.07):
    """Log posts and rails, standing on a to b."""
    a, b = Vector(a), Vector(b)
    n = max(1, round((b-a).length/every))
    for i in range(n+1):
        p = a.lerp(b, i/n)
        spar(p, p+Vector((0, h, 0)), r*2.2, r*2.2, paint, ends=False)
    for k in rails:
        spar(a+Vector((0, h*k, 0)), b+Vector((0, h*k, 0)), r*1.8, r*1.8, paint, ends=False)


def bake(name, reach=3.0, floor=True, half=False):
    """Shade each corner by what stands over it, and keep the model. `half`: only its z > 0 end, the other being the same turned about."""
    points = [Vector(v) for v in verts]
    polys = [list(f) for f in faces]
    if floor:
        # The ground it stands on darkens its feet, and isn't kept.
        lo = min(p.y for p in points)
        span = max(max(abs(p.x), abs(p.z)) for p in points)+4
        base = len(points)
        points += [Vector((-span, lo-.01, -span)), Vector((-span, lo-.01, span)), Vector((span, lo-.01, span)), Vector((span, lo-.01, -span))]
        polys.append([base, base+1, base+2, base+3])
    tree = BVHTree.FromPolygons(points, polys)
    out, index = {}, []
    normals = []
    for f in faces:
        n = Vector((0, 0, 0))
        for i in range(1, len(f)-1):
            n += (points[f[i]]-points[f[0]]).cross(points[f[i+1]]-points[f[0]])
        normals.append(n.normalized())
    round_ = {}
    for f, n, s in zip(faces, normals, smooth):
        if s:
            for i in f:
                key = tuple(round(c, 3) for c in points[i])
                round_[key] = round_.get(key, Vector((0, 0, 0)))+n
    shaded = {}
    for f, n, s, col in zip(faces, normals, smooth, colors):
        centre = sum((points[i] for i in f), Vector((0, 0, 0)))/len(f)
        # What runs the whole length turns onto its other side: keep one.
        if half and (centre.z < -.01 or (centre.z < .01 and centre.x < -.01)):
            continue
        u = n.orthogonal().normalized()
        v = n.cross(u)
        corner = []
        for i in f:
            p = points[i].lerp(centre, .05)+n*.012
            shade = 1.0
            for j in range(12):
                a = j*2.39996
                k = (j+.5)/12
                ray = n*(1-k)**.5+(u*cos(a)+v*sin(a))*k**.5
                hit = tree.ray_cast(p, ray, reach)[3]
                if hit is not None:
                    shade -= .056*(1-hit/reach)
            if col[3] < .05:
                shade = 1
            m = round_[tuple(round(c, 3) for c in points[i])].normalized() if s else n
            place = tuple(round(c, 3) for c in points[i])
            if s:
                # One shade where smooth faces meet, or they would no longer share the corner.
                shade = shaded.setdefault((place, tuple(col)), shade)
            key = (place, tuple(round(c*127) for c in m), tuple(round(c*shade*255) for c in col[:3])+(round(col[3]*255),))
            corner.append(out.setdefault(key, len(out)))
        for i in range(1, len(corner)-1):
            index += [corner[0], corner[i], corner[i+1]]
    models.append((name, list(out), index, half))
    print(f'{name}: {len(out)} corners, {len(index)//3} triangles')
    for keep in (verts, faces, colors, smooth):
        keep.clear()


random.seed(1911)

# ---------------------------------------------------------------- Mirror Lake Lodge: 46 m across, facing the lake (-z)
def lodge():
    # Boulder footing, then log walls in courses.
    def walls(x, z, w, d, y0, y1, step=.62, paint='log'):
        n = round((y1-y0)/step)
        for i in range(n):
            y = y0+step*(i+.5)
            for sz in (-1, 1):
                log((x-w/2-.35, y, z+sz*d/2), (x+w/2+.35, y, z+sz*d/2), step*.53, paint, 5, ends=True, hide=Vector((0, 0, -sz)))
            for sx in (-1, 1):
                log((x+sx*w/2, y-step*.4, z-d/2-.35), (x+sx*w/2, y-step*.4, z+d/2+.35), step*.53, paint, 5, ends=True, hide=Vector((-sx, 0, 0)))
    def footing(x, z, w, d, h):
        box(x, h/2, z, w+.7, h, d+.7, 'stone')
    # The hall in the middle, tall and glazed to the water; a wing each side.
    footing(0, 0, 16, 17, 1)
    footing(-15.5, 1, 15, 12, 1)
    footing(15.5, 1, 15, 12, 1)
    walls(0, 0, 16, 17, 1, 8.4, .82)
    walls(-15.6, 1, 15, 12, 1, 6.7, .82)
    walls(15.6, 1, 15, 12, 1, 6.7, .82)
    gable(0, 0, 16, 17, 8.2, 7.4, 1.6, 'roof')
    for s in (-1, 1):
        gable(s*15.6, 1, 12, 15, 6.6, 5, 1.2, 'roof', pi/2)
        # Dormers on both slopes of the wings.
        for dx in (-3.8, 3.8):
            for f in (-1, 1):
                x, z = s*15.6+dx, 1+f*4.4
                box(x, 8.4, z, 2.6, 2.6, 2.4, 'plank')
                gable(x, z, 2.6, 2.6, 9.6, 1.3, .4, 'roof', 0, .18)
                window(x, 8.6, z+f*1.22, 1.5, 1.3, 0 if f > 0 else pi)
    # The prow: a wall of glass between great posts, on the lake side, and the doors on the drive side.
    for f in (-1, 1):
        z = f*8.95
        for i, x in enumerate((-5.4, -2.7, 0, 2.7, 5.4)):
            top = 8.4+(1-abs(x)/8)*7.2-.7
            log((x, 1, z), (x, top, z), .3, 'darklog', 6, ends=False)
        for i in range(4):
            x = -4.05+2.7*i
            for y0, y1 in ((1.3, 4.3), (4.7, 7.9)):
                if f > 0 and y0 < 2 and i in (1, 2):
                    continue
                window(x, (y0+y1)/2, z-f*.12, 2.2, y1-y0, 0 if f > 0 else pi, 'darklog', 1)
            y1 = 8.4+(1-max(abs(x-1.1), abs(x+1.1))/8)*7.2-1
            window(x, (8.3+y1)/2, z-f*.12, 2.2, max(.8, y1-8.3), 0 if f > 0 else pi, 'darklog', 1)
        spar((-7, 4.5, z), (7, 4.5, z), .4, .4, 'darklog')
        spar((-7.4, 8.15, z), (7.4, 8.15, z), .5, .5, 'darklog')
        # Trusses in the open gable.
        for s in (-1, 1):
            log((s*7.6, 8.4, z+f*.9), (0, 15, z+f*.9), .24, 'darklog', 5, ends=False)
            log((s*3.6, 8.4, z+f*.9), (0, 11.6, z+f*.9), .18, 'darklog', 5, ends=False)
        log((-8.4, 8.4, z+f*.9), (8.4, 8.4, z+f*.9), .26, 'darklog', 6)
        log((0, 8.4, z+f*.9), (0, 15, z+f*.9), .22, 'darklog', 5, ends=False)
    # Doors, their porch and steps.
    for x in (-1.36, 1.36):
        box(x, 2.6, 8.85, 2.2, 3.1, .3, 'red')
        window(x, 3.2, 8.98, 1.3, 1.1, 0, 'cream')
    for s in (-1, 1):
        rock(s*5.2, 1, 13.4, .95, 1.3, .95, 4+s, 'stone', 3, 6, .2)
        log((s*5.2, 1.4, 13.4), (s*5.2, 5.1, 13.4), .34, 'log', 7, ends=False)
        spar((s*5.2, 2.9, 13.4), (s*3.4, 4.9, 13.4), .22, .22, 'darklog')
    gable(0, 11.6, 11.4, 4.6, 5.1, 2.5, .7, 'roof', 0, .24, None)
    for i in range(3):
        box(0, .18+i*.3, 13.3-i*.55, 9, .36, 1.1, 'stone')
    box(0, .5, 11, 11, 1, 4.4, 'plank')
    # The terrace over the lake.
    box(0, .55, -12.4, 38, .26, 7, 'plank')
    for x in range(-18, 19, 6):
        for z in (-15.4, -10):
            box(x, .2, z, .5, .7, .5, 'stone')
    rail((-19, .68, -15.7), (-3, .68, -15.7))
    rail((3, .68, -15.7), (19, .68, -15.7))
    rail((-19, .68, -15.7), (-19, .68, -9))
    rail((19, .68, -15.7), (19, .68, -9))
    for i in range(3):
        box(0, .45-i*.2, -16.3-i*.5, 5.4, .24, .7, 'plank')
    # Wing windows, a balcony along each.
    for s in (-1, 1):
        for i in range(4):
            x = s*(9.6+i*3.7)
            for f in (-1, 1):
                window(x, 2.9, 1+f*6.42, 1.7, 1.9, 0 if f > 0 else pi)
                window(x, 5.6, 1+f*6.42, 1.5, 1.5, 0 if f > 0 else pi)
        for y in (3, 5.7):
            window(s*23.5, y, -1.6, 1.7, 1.7, s*pi/2)
            window(s*23.5, y, 3.6, 1.7, 1.7, s*pi/2)
        box(s*15.6, 4.35, -6.4, 15, .2, 2.4, 'plank')
        rail((s*8.4, 4.45, -7.5), (s*22.9, 4.45, -7.5), 1)
        for i in range(4):
            log((s*(8.6+i*4.7), .6, -7.4), (s*(8.6+i*4.7), 6.6, -7.4), .2, 'darklog', 5, ends=False)
        # Chimneys of river stone.
        for k in range(5):
            box(s*23.9, 1.3+k*2.6, 1, 2.6-k*.22, 2.7, 2.2-k*.16, 'stone')
        box(s*23.9, 14, 1, 2.3, .4, 2, 'stonedark')
    # Lamps by the doors and along the rail.
    for x, y, z in ((-3, 3.4, 9.3), (3, 3.4, 9.3), (-5.2, 4.2, 13.9), (5.2, 4.2, 13.9), (-19, 2, -15.7), (-9.5, 2, -15.7), (9.5, 2, -15.7), (19, 2, -15.7), (-3, 2, -15.7), (3, 2, -15.7)):
        box(x, y, z, .24, .38, .24, 'lamp')
        box(x, y+.26, z, .36, .1, .36, 'iron')


lodge()
bake('Lodge', 4)

# ---------------------------------------------------------------- By the water
for x in (-1.45, 1.45):
    for z in (0, -6, -12, -18):
        log((x, -2.2, z), (x, 1.15, z), .16, 'darklog', 6)
for i in range(38):
    box(0, .34, .4-i*.5, 3.2, .1, .44, 'grey')
for x in (-1.3, 1.3):
    spar((x, .2, .6), (x, .2, -18.6), .2, .24, 'greydark')
box(1.45, 1.35, -18, .22, .34, .22, 'lamp')
bake('Jetty', floor=False)


def canoe(paint):
    """5.2 m, open, thwarts and a paddle."""
    n, rows = 9, []
    for i in range(n):
        t = i/(n-1)*2-1
        half = .44*(1-t*t)**.62+.012
        lift = .34*abs(t)**3.2
        rows.append([Vector((k*half, y+lift*(.4 if j == 2 else 1), t*2.6)) for j, (k, y) in enumerate(((-1, .5), (-.82, .16), (0, .02), (.82, .16), (1, .5)))])
    for a, b in zip(rows, rows[1:]):
        for j in range(4):
            face([a[j], a[j+1], b[j+1], b[j]][::-1], paint, True)
            face([a[j]*1, b[j]*1, b[j+1]*1, a[j+1]*1][::-1], 'cut', False)
        for j in (0, 4):
            spar(a[j], b[j], .05, .05, 'cream', ends=False)
    for z in (-1.3, 0, 1.3):
        spar((-.36, .44, z), (.36, .44, z), .16, .04, 'cut')
    spar((-.2, .5, -.9), (.22, .56, .7), .05, .04, 'cream')
    box(.26, .57, .95, .18, .03, .5, 'cream', -.26)


for i, p in enumerate(('canoe', 'canoe2', 'canoe3')):
    canoe(p)
    bake(f'Canoe{i}', 1)
for z in (-1.7, 1.7):
    for x in (-.5, .5):
        spar((x*1.5, 0, z), (x*.7, 1.75, z), .12, .12, 'log')
    for y in (.5, 1.1, 1.7):
        spar((-.85, y, z), (.85, y, z), .1, .1, 'log')
bake('Rack', 1)

# ---------------------------------------------------------------- Bridges. Along z, the deck's top at 0.
def arch(length=140.0, half=5.9, drop=27.0):
    n = 16
    # The rise of the arch under the deck, crown a little below it.
    def curve(t):
        return -1.9-drop*(2*t-1)**2
    for s in (-1, 1):
        x = s*(half-1.1)
        pts = [Vector((x, curve(i/n), (i/n-.5)*length*.94)) for i in range(n+1)]
        for a, b in zip(pts, pts[1:]):
            spar(a, b, .85, 1.35, 'steel')
            spar(a+Vector((0, -2.1, 0)), b+Vector((0, -2.1, 0)), .7, .5, 'steel', ends=False)
            spar(a+Vector((0, -2.1, 0)), b, .3, .3, 'steel', ends=False)
        for i, p in enumerate(pts):
            spar(p, p+Vector((0, -2.1, 0)), .34, .34, 'steel', ends=False)
            # Spandrel columns up to the deck.
            if p.y < -3:
                spar((x, -1.2, p.z), p, .5, .5, 'steel', ends=False)
        spar((x, -.95, -length/2), (x, -.95, length/2), .6, 1.3, 'steel')
        # Its parapet.
        for i in range(int(length/2.8)+1):
            z = -length/2+i*2.8
            box(s*(half+.05), .5, z, .16, 1.1, .16, 'steel')
        for y in (.42, .74, 1.06):
            spar((s*(half+.05), y, -length/2), (s*(half+.05), y, length/2), .1, .1, 'steel', ends=False)
        rock(x, curve(0)-2, -length*.47, 3.2, 3.6, 3.6, 7+s, 'stone', 4, 7, .16)
        rock(x, curve(0)-2, length*.47, 3.2, 3.6, 3.6, 9+s, 'stone', 4, 7, .16)
    for i in range(n+1):
        y, z = curve(i/n), (i/n-.5)*length*.94
        spar((-half+1.1, y-1, z), (half-1.1, y-1, z), .34, .34, 'steel', ends=False)
        if i < n:
            y2, z2 = curve((i+1)/n), ((i+1)/n-.5)*length*.94
            spar((-half+1.1, y, z), (half-1.1, y2, z2), .2, .2, 'steel', ends=False)
            spar((half-1.1, y, z), (-half+1.1, y2, z2), .2, .2, 'steel', ends=False)
    for i in range(int(length/5)+1):
        z = -length/2+i*5
        spar((-half, -.42, z), (half, -.42, z), .36, .6, 'steel', ends=False)
    box(0, -.18, 0, half*2+.3, .26, length, 'stonedark')


arch()
bake('Arch', 5, False, True)


def covered(length=52.0, half=4.25, tall=5.4):
    deck = -.16
    for i in range(26):
        z = -length/2+(i+.5)*length/26
        box(0, deck-.05, z, half*2, .12, length/26-.06, 'greydark')
    for s in (-1, 1):
        spar((s*(half-.2), deck-.5, -length/2), (s*(half-.2), deck-.5, length/2), .5, .8, 'darklog')
        spar((s*half, tall, -length/2), (s*half, tall, length/2), .34, .34, 'darklog')
        n = 13
        for i in range(n+1):
            z = -length/2+i*length/n
            spar((s*(half-.12), deck, z), (s*(half-.12), tall, z), .28, .28, 'darklog', ends=False)
            if i < n:
                z2 = z+length/n
                spar((s*(half-.16), deck, z if i % 2 else z2), (s*(half-.16), tall, z2 if i % 2 else z), .22, .22, 'darklog', ends=False)
                spar((s*(half-.16), deck, z2 if i % 2 else z), (s*(half-.16), tall, z if i % 2 else z2), .16, .16, 'darklog', ends=False)
        # Boards outside, open along the top for the light.
        for i in range(52):
            z = -length/2+(i+.5)*length/52
            h = 3.7+(.08 if i % 3 else -.05)
            box(s*(half+.12), h/2-.35, z, .1, h+.7, length/52-.05, 'red')
    for i in range(9):
        z = -length/2+(i+.5)*length/9
        spar((-half, tall, z), (half, tall, z), .26, .3, 'darklog', ends=False)
        spar((-half, tall-1.3, z), (-half+1.5, tall, z), .18, .18, 'darklog', ends=False)
        spar((half, tall-1.3, z), (half-1.5, tall, z), .18, .18, 'darklog', ends=False)
    gable(0, 0, half*2+.5, length+1.2, tall+.1, 2.6, .7, 'roofbrown', 0, .2, None)
    for e in (-1, 1):
        z = e*(length/2+.5)
        # The portal: boarded over the way in, posts painted.
        for i in range(12):
            x = -half-.1+(i+.5)*(half*2+.2)/12
            top = tall+2.6*(1-abs(x)/(half+.2))
            low = 4.7 if abs(x) < half-.7 else -.4
            box(x, (top+low)/2, z, (half*2+.2)/12-.04, top-low, .12, 'red')
        spar((-half+.55, 4.66, z+e*.08), (half-.55, 4.66, z+e*.08), .22, .3, 'cream')
        for s in (-1, 1):
            spar((s*(half-.55), -.3, z+e*.08), (s*(half-.55), 4.8, z+e*.08), .22, .22, 'cream')
            rock(s*(half+.3), -1.4, z-e*1.2, 1.7, 1.6, 2, 11+e*2+s, 'stone', 3, 7, .16)
        box(0, 4.15, z+e*.3, .26, .4, .26, 'lamp')
    # Two piers of stone in the stream.
    for z in (-length*.2, length*.2):
        box(0, -4.2, z, half*2+.4, 7.4, 2, 'stone')


covered()
bake('Covered', 4, False, True)


def trestle(length=114.0, tall=19.0):
    """Bents every 6.3 m, narrow at the top; long derelict: braces hang and ties are gone."""
    bents = 18
    for i in range(bents+1):
        z = -length/2+i*length/bents
        k = i/bents
        h = 2.5+(tall-2.5)*sin(pi*k)**.7
        for x in (-1.5, -.6, .6, 1.5):
            if i in (6, 13) and x == 1.5:
                continue
            log((x, -.7, z), (x*(1+h*.12), -h, z), .2, 'greydark', 5, .24, False)
        for y in range(3, int(h), 4):
            w = 1.6*(1+y*.12)
            spar((-w, -y, z-.2), (w, -y, z-.2), .16, .24, 'grey')
            if (i+y) % 4:
                spar((-w, -y, z+.2), (w*1.2, -min(h, y+4), z+.2), .1, .22, 'grey', ends=False)
        spar((-2, -.6, z), (2, -.6, z), .34, .34, 'greydark')
        if i < bents and h > 6 and i % 2 == 0:
            for s in (-1, 1):
                spar((s*2, -3, z), (s*2.4, -min(h, 8), z+length/bents), .1, .22, 'grey', ends=False)
    for x in (-.75, .75):
        spar((x, -.3, -length/2), (x, -.3, length/2), .34, .4, 'greydark')
    for i in range(int(length/.82)):
        if i % 11 in (4, 7) or 60 < i < 64:
            continue
        box(random.uniform(-.06, .06), -.05, -length/2+.4+i*.82, 2.7, .16, .24, 'grey', random.uniform(-.05, .05))
    for s in (-1, 1):
        spar((s*.72, .09, 34-length/2), (s*.72, .09, length/2-34), .08, .14, 'rust')
        spar((s*.72, .09, length/2-33), (s*(.72+(.3 if s > 0 else 0)), .09, length/2), .08, .14, 'rust')


trestle()
bake('Trestle', 4, False, True)
for i in range(15):
    box(random.uniform(-.05, .05), .03, -6+.4+i*.8, 2.5, .13, .24, 'grey', random.uniform(-.06, .06))
for s in (-1, 1):
    spar((s*.72, .16, -6), (s*.72, .16, 6), .08, .14, 'rust')
bake('Track', 1)

# ---------------------------------------------------------------- The Eagle Creek mill, shut in 1961
def mill():
    W, D, eave = 38.0, 15.0, 6.2
    for x in range(-19, 20, 6):
        for z in (-7.5, 0, 7.5):
            if (x, z) == (17, 7.5):
                continue
            top = eave+(3.6 if z == 0 else 0)
            log((x, 0, z), (x, top, z), .24, 'greydark', 6, ends=False)
        spar((x, eave, -7.5), (x, eave, 7.5), .26, .34, 'greydark')
        for s in (-1, 1):
            spar((x, eave, s*7.5), (x, eave+3.7, 0), .22, .28, 'greydark', ends=False)
    # Walls with boards gone.
    for i in range(76):
        x = -W/2+(i+.5)*W/76
        for s in (-1, 1):
            r = random.random()
            if r < .16 or (s > 0 and -7 < x < 3):
                continue
            h = eave*(1 if r > .32 else random.uniform(.35, .8))
            box(x, h/2, s*7.62, W/76-.05, h, .07, 'grey')
    for i in range(30):
        z = -D/2+(i+.5)*D/30
        for s in (-1, 1):
            if random.random() < .2 or (s < 0 and abs(z) < 2.4):
                continue
            h = eave+3.5*(1-abs(z)/7.5)
            box(s*19.1, h/2, z, .07, h, D/30-.05, 'grey')
    # The roof, in sheets: a third of it is on the floor.
    gone = {(2, 1), (3, 1), (4, 1), (3, 0), (7, -1), (8, -1)}
    for i in range(11):
        x = -W/2-.5+(i+.5)*(W+1)/11
        for s in (-1, 1):
            for j in (0, 1):
                if (i, s) in gone and (j == 1 or i == 3) or (i, j) == (9, 0) and s > 0:
                    continue
                a, b = j*.5, (j+1)*.5
                lift = random.uniform(0, .1)
                p0, p1 = (eave+3.9-a*4.4+lift, s*a*8.6), (eave+3.9-b*4.4+lift, s*b*8.6)
                w = (W+1)/11/2-.02
                quad = [Vector((x-w, p0[0], p0[1])), Vector((x-w, p1[0], p1[1])), Vector((x+w, p1[0], p1[1])), Vector((x+w, p0[0], p0[1]))]
                col = tint('rust' if (i+j) % 3 else 'greydark', random.uniform(-.25, .15))
                face(quad if s > 0 else quad[::-1], col)
                face(quad[::-1] if s > 0 else quad, tint('rustdark'))
    for x, z, t in ((-7, 3, .4), (-3, 5.6, 1.1), (9, -4, 2)):
        box(x, .16, z, 3, .06, 2.2, 'rust', t)
    # The saw: a bed on rails, a blade taller than a man, a log on it that never got finished.
    spar((-15, .9, -1), (9, .9, -1), .3, .3, 'iron')
    spar((-15, .9, 1), (9, .9, 1), .3, .3, 'iron')
    for x in range(-14, 10, 4):
        box(x, .45, 0, .3, .9, 2.4, 'greydark')
    log((-11, 1.75, .1), (-2.2, 1.75, .1), .68, 'bark', 9)
    blade = [Vector((-1.4+cos(a)*1.5, 1.5+sin(a)*1.5, .75)) for a in (2*pi*i/18 for i in range(18))]
    face(blade, 'rust')
    face(blade[::-1], 'rust')
    # Its boiler house and stack.
    log((13, 1.7, -4.4), (18, 1.7, -4.4), 1.35, 'rustdark', 10)
    log((15.5, 3, -4.4), (15.5, 13.4, -4.4), .62, 'rust', 9, .52)
    box(15.5, .6, -4.4, 5.6, 1.2, 2.4, 'stonedark')
    # The chute the logs came up.
    for s in (-1, 1):
        spar((-19, 2.4, s*1.1), (-33, -.3, s*1.1), .3, .4, 'greydark')
    for i in range(12):
        spar((-19.6-i*1.15, 2.25-i*.22, -1.1), (-19.6-i*1.15, 2.25-i*.22, 1.1), .2, .12, 'grey')
    for x in (-23, -28):
        spar((x, -.3, -1.1), (x, 2.4+(x+19)*.19, -1.1), .24, .24, 'greydark')
        spar((x, -.3, 1.1), (x, 2.4+(x+19)*.19, 1.1), .24, .24, 'greydark')


mill()
bake('Mill', 4)


def engine():
    """A geared logging locomotive, left where it stopped."""
    box(0, 1.15, 0, 2.2, .5, 9, 'iron')
    log((0, 2.35, 4.2), (0, 2.35, -1.2), .82, 'rustdark', 10)
    log((0, 2.35, 4.35), (0, 2.35, 4.2), .9, 'iron', 10)
    log((0, 3, 3.4), (0, 4.3, 3.4), .26, 'iron', 8, .62)
    log((0, 3, 1.8), (0, 3.6, 1.8), .36, 'rust', 8)
    log((0, 3, .2), (0, 3.5, .2), .3, 'rust', 8)
    for x in (-1.05, 1.05):
        for z in (-3.05, -1.35):
            spar((x, 1.3, z), (x, 4, z), .12, .12, 'rustdark')
        box(x, 1.95, -2.2, .1, 1.2, 1.8, 'rustdark')
    box(0, 4.06, -2.2, 2.7, .12, 2.5, 'rust')
    box(0, 2, -3.9, 2, 1.6, 1.3, 'rustdark')
    for z in (3.2, 1.8, -2.4, -3.8):
        for s in (-1, 1):
            log((s*.62, .56, z), (s*.8, .56, z), .55, 'rust', 10)
    box(0, 2.9, 4.5, .4, .4, .3, 'chrome')
    spar((-1.1, .8, 4.75), (1.1, .8, 4.75), .3, .3, 'rust')


engine()
bake('Engine', 2)
for z in (-3, 3):
    box(0, .95, z, 2.3, .34, 1.7, 'iron')
    for dz in (-.6, .6):
        for s in (-1, 1):
            log((s*.62, .5, z+dz), (s*.8, .5, z+dz), .46, 'rust', 9)
spar((0, .95, -4), (0, .95, 4), .5, .3, 'greydark')
for x, y in ((-.85, 1.65), (0, 1.65), (.85, 1.65), (-.42, 2.35), (.42, 2.35)):
    log((x, y, -4.6+random.uniform(-.3, .3)), (x, y, 4.5+random.uniform(-.3, .3)), .4, 'bark', 7)
bake('LogCar', 2)

# ---------------------------------------------------------------- Lookout Ridge: Winifred's
def lookout():
    top = 11.0
    for x in (-1, 1):
        for z in (-1, 1):
            log((x*3.3, 0, z*3.3), (x*2.4, top, z*2.4), .24, 'darklog', 7, .2, False)
            box(x*3.3, .15, z*3.3, 1, .5, 1, 'stone')
    for i in range(3):
        y0, y1 = i*top/3+.2, (i+1)*top/3-.1
        r0, r1 = 3.3-.9*y0/top, 3.3-.9*y1/top
        for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            spar((a[0]*r0, y0, a[1]*r0), (b[0]*r1, y1, b[1]*r1), .16, .2, 'log', ends=False)
            spar((b[0]*r0, y0, b[1]*r0), (a[0]*r1, y1, a[1]*r1), .16, .2, 'log', ends=False)
            spar((a[0]*r1, y1, a[1]*r1), (b[0]*r1, y1, b[1]*r1), .2, .24, 'darklog', ends=False)
    # The catwalk, and the cab with glass all round.
    box(0, top+.1, 0, 8, .2, 8, 'plank')
    for a, b in (((-4, -4), (4, -4)), ((4, -4), (4, 4)), ((4, 4), (1.2, 4)), ((-1.2, 4), (-4, 4)), ((-4, 4), (-4, -4))):
        rail((a[0], top+.2, a[1]), (b[0], top+.2, b[1]), 1.05, 2)
    box(0, top+.75, 0, 5, 1.1, 5, 'green')
    for t in range(4):
        a = t*pi/2
        for k in (-1, 0, 1):
            x, z = k*1.62, 2.5
            window(x*cos(a)+z*sin(a), top+2.05, -x*sin(a)+z*cos(a), 1.5, 1.45, a, 'cream', 1)
        spar((2.5*cos(a)+2.5*sin(a), top+1.2, -2.5*sin(a)+2.5*cos(a)), (2.5*cos(a)+2.5*sin(a), top+2.9, -2.5*sin(a)+2.5*cos(a)), .2, .2, 'cream')
    peak = Vector((0, top+4.7, 0))
    e = 3.9
    c = [Vector((-e, top+2.8, -e)), Vector((-e, top+2.8, e)), Vector((e, top+2.8, e)), Vector((e, top+2.8, -e))]
    for i in range(4):
        face([c[i], c[(i+1) % 4], peak], 'roof')
    face(c[::-1], 'plank')
    spar((0, top+4.6, 0), (0, top+6.6, 0), .06, .06, 'chrome')
    box(0, top+2.45, 0, .5, .3, .5, 'lamp')
    log((1.3, top+3.4, -1.3), (1.3, top+4.9, -1.3), .16, 'iron', 7)
    # Stairs: four flights round the outside.
    for i in range(4):
        y0, y1 = i*top/4, (i+1)*top/4
        s = 1 if i % 2 == 0 else -1
        x = 4.5
        a, b = Vector((x, y0+.1, -s*2.6)), Vector((x, y1+.1, s*2.6))
        for dx in (-.55, .55):
            spar(a+Vector((dx, 0, 0)), b+Vector((dx, 0, 0)), .1, .26, 'log')
        for k in range(9):
            p = a.lerp(b, (k+.5)/9)
            box(x, p.y+.08, p.z, 1.1, .06, .34, 'plank')
        box(x, y1+.06, s*3.2, 1.3, .12, 1.2, 'plank')
        rail(a+Vector((.62, 0, 0)), b+Vector((.62, 0, 0)), 1, 2.8, rails=(1,))
        log((x+.5, 0, s*3.6), (x+.5, y1, s*3.6), .12, 'darklog', 5, ends=False)


lookout()
bake('Lookout', 4)


def cabin(w, d, paint, roof):
    n = 6
    box(0, .2, 0, w+.5, .4, d+.5, 'stone')
    for i in range(n):
        y = .6+i*.46
        for s in (-1, 1):
            log((-w/2-.3, y, s*d/2), (w/2+.3, y, s*d/2), .25, paint, 5)
            log((s*w/2, y-.2, -d/2-.3), (s*w/2, y-.2, d/2+.3), .25, paint, 5)
    gable(0, .7, w, d+1.8, 3.2, 2.1, .6, roof, 0, .2)
    box(.9, 1.6, d/2+.2, 1.1, 2.1, .16, 'green')
    window(-1.3, 1.8, d/2+.22, 1.2, 1)
    for s in (-1, 1):
        window(s*(w/2+.24), 1.8, 0, 1.3, 1, s*pi/2)
        log((s*(w/2-.2), .3, d/2+1.6), (s*(w/2-.2), 3.3, d/2+1.6), .15, 'darklog', 5, ends=False)
    box(0, .32, d/2+1, w+.4, .16, 1.8, 'plank')
    for k in range(4):
        box(-w/2-.55, .9+k*1.5, -.6, 1.1-k*.1, 1.6, 1.3-k*.1, 'stone')
    box(1.7, 2.6, d/2+.3, .2, .3, .2, 'lamp')


cabin(6.4, 5.4, 'log', 'roof')
bake('Cabin0')
cabin(5.6, 4.8, 'darklog', 'cedar')
bake('Cabin1')

# ---------------------------------------------------------------- The pass: a portal in dressed stone, and the bore
def portal(half=6.6, spring=2.6):
    n = 10
    ring = lambda r: [Vector((cos(pi*i/n)*r, spring+sin(pi*i/n)*r, 0)) for i in range(n+1)]
    inner, outer = ring(half), ring(half+1.1)
    f, b = Vector((0, 0, .9)), Vector((0, 0, -1.4))
    for i in range(n):
        col = tint('lime', random.uniform(-.16, .04))
        face([inner[i]+f, outer[i]+f, outer[i+1]+f, inner[i+1]+f], col)
        face([inner[i]+b, inner[i]+f, inner[i+1]+f, inner[i+1]+b], 'stonedark')
        face([outer[i]+f, outer[i]+f*.3, outer[i+1]+f*.3, outer[i+1]+f], col)
    for s in (-1, 1):
        box(s*(half+.55), spring/2-.3, .1, 1.1, spring+.6, 1.6, 'lime')
        # Wing walls, stepping down into the bank.
        for k in range(5):
            box(s*(half+2.6+k*3), 4.9-k*.95-.8, -.3-k*.25, 3.1, 9.8-k*1.9+1.6, 1.4, 'stone')
            box(s*(half+2.6+k*3), 9.9-k*1.9, -.3-k*.25, 3.3, .35, 1.7, 'lime')
    # Over the arch: courses cut to the curve.
    top = 11.4
    for i in range(12):
        x = -half-1.1+(i+.5)*(2*half+2.2)/12
        y = spring+max(0, (half+1.05)**2-x*x)**.5
        box(x, (y+top)/2, 0, (2*half+2.2)/12, top-y, 1.2, 'stone')
    box(0, top+.2, .1, 2*half+3, .5, 1.8, 'lime')
    box(0, spring+half+.9, .75, 1.5, 1.9, .7, 'lime')
    for s in (-1, 1):
        box(s*(half+.55), 4.4, 1.1, .3, .5, .3, 'lamp')


portal()
bake('Portal', 4)


def bore(length=8.0, half=6.6, spring=2.6):
    n = 8
    ring = [(half, -.5), (half, spring)]+[(cos(pi*i/n)*half, spring+sin(pi*i/n)*half) for i in range(1, n)]+[(-half, spring), (-half, -.5)]
    for z0, z1 in ((-length/2, 0), (0, length/2)):
        for (ax, ay), (bx, by) in zip(ring, ring[1:]):
            face([(ax, ay, z1), (ax, ay, z0), (bx, by, z0), (bx, by, z1)][::-1], tint('stonedark', random.uniform(-.2, .1)))
    for s in (-1, 1):
        box(s*(half-.7), .2, 0, 1.2, .4, length, 'stone')
    box(0, spring+half-.25, 0, .5, .16, 1.7, 'lamp')


bore()
bake('Bore', 4, False)

# ---------------------------------------------------------------- Grove, trails and camp
def giant():
    """The Tunnel Tree: 13 m through at the foot, with the road through it."""
    n, rows = 20, []
    gate, tall = 4.7, 6.4
    heights = [-1, 0, 1.2, 2.6, 4.2, 5.6, 6.6, 7.8, 10, 14, 19, 25, 31]

    def bark(a, y):
        r = 4.9+3.4*2.718**(-max(0, y)/3.4)-y*.055
        k = 1+(.11*sin(a*5+1)+.07*sin(a*8+2))*(2.718**(-max(0, y)/7)+.25)
        return Vector((cos(a)*r*k, y, sin(a)*r*k))

    def depth(x, y, side):
        """How far out the bark is on one side of the way through."""
        lo, hi = 0, pi
        for _ in range(24):
            mid = (lo+hi)/2
            lo, hi = (mid, hi) if bark(side*mid, y).x > x else (lo, mid)
        return abs(bark(side*lo, y).z)

    for y in heights:
        rows.append([bark(2*pi*i/n, y) for i in range(n)])
    # The way through runs along z.
    def width(y):
        return gate*max(0, 1-(max(0, y)/tall)**3)**.5

    def rim(p):
        """A corner that would hang in the way through, moved out to its edge."""
        lip = .955
        if p.y >= tall*lip or abs(p.x) >= width(p.y/lip)*lip:
            return p, False
        x, y = (gate if p.x > 0 else -gate)*lip, p.y
        if y > 0:
            lo, hi = 1, 60
            for _ in range(30):
                mid = (lo+hi)/2
                inside = p.y*mid < tall*lip and abs(p.x*mid) < width(p.y*mid/lip)*lip
                lo, hi = (mid, hi) if inside else (lo, mid)
            x, y = p.x*lo, p.y*lo
        side = 1 if p.z > 0 else -1
        return Vector((x, y, side*depth(x, y, side))), True
    for y0, a, b in zip(heights, rows, rows[1:]):
        for i in range(n):
            j = (i+1) % n
            q = [a[i], a[j], b[j], b[i]]
            within = [p.y < tall-.3 and abs(p.x) < width(p.y) for p in q]
            if all(within):
                continue
            # Cut finely where the way through meets the bark.
            f = 3 if any(within) else 1
            at = lambda u, v: (q[0]*(1-u)+q[1]*u)*(1-v)+(q[3]*(1-u)+q[2]*u)*v
            for g in range(f*f):
                u, v = (g % f)/f, (g//f)/f
                c = [rim(p) for p in (at(u, v), at(u+1/f, v), at(u+1/f, v+1/f), at(u, v+1/f))]
                if not all(moved for _, moved in c):
                    face([p for p, _ in c][::-1], 'bark', False)
    # Inside: charred, planed smooth by a century of door mirrors.
    m, cut = 9, []
    for k in range(m+1):
        y = tall*sin(k/m*pi/2)
        cut.append((width(y) if k < m else 0, y))
    prof = [(-w, y) for w, y in [(gate, -1)]+cut]+[(w, y) for w, y in ([(gate, -1)]+cut)[::-1]][1:]
    for (ax, ay), (bx, by) in zip(prof, prof[1:]):
        back, front = lambda x, y: -.1-depth(x, y, -1), lambda x, y: depth(x, y, 1)+.1
        face([(ax, ay, back(ax, ay)), (bx, by, back(bx, by)), (bx, by, front(bx, by)), (ax, ay, front(ax, ay))], 'darklog')
    # Broken off by lightning, a few limbs left.
    crown = rows[-1]
    tip = [v+Vector((0, 1.5+3*abs(noise.noise(v*.9))*2, 0)) for v in crown]
    for i in range(n):
        j = (i+1) % n
        face([crown[i], crown[j], tip[j], tip[i]][::-1], 'bark')
    face([Vector((v.x*.8, 31.4, v.z*.8)) for v in crown][::-1], 'darklog')
    for y, a, l in ((16, .6, 7), (20, 2.5, 8), (24, 4.4, 7), (27, 1.4, 6), (29, 3.5, 5)):
        d = Vector((cos(a), .28, sin(a)))
        p = Vector((cos(a)*4, y, sin(a)*4))
        log(p, p+d*l, .55, 'bark', 6, .2)
        log(p+d*l*.6, p+d*l*.6+Vector((d.z, .6, -d.x))*2.4, .22, 'bark', 5, .08)


giant()
bake('TunnelTree', 5)

for s in (-1, 1):
    rock(s*6.6, .8, 0, 1.3, 1.6, 1.3, 20+s, 'stone', 4, 7, .18)
    log((s*6.6, 1.2, 0), (s*6.6, 7.2, 0), .46, 'log', 8)
    spar((s*6.6, 4.8, 0), (s*4.9, 6.5, 0), .26, .26, 'darklog')
log((-8.4, 7, 0), (8.4, 7, 0), .44, 'log', 8)
for x in (-3.6, 3.6):
    spar((x, 7, 0), (x, 6.2, 0), .07, .07, 'iron')
box(0, 5.4, 0, 8.8, 1.7, .2, 'green')
for y in (4.5, 6.3):
    spar((-4.6, y, 0), (4.6, y, 0), .16, .28, 'cream')
bake('Gateway', 2)
for x in (-1.3, 1.3):
    log((x, 0, 0), (x, 2.7, 0), .13, 'log', 6)
box(0, 1.55, 0, 2.5, 1.35, .12, 'green')
box(0, 1.55, .08, 2.2, 1.1, .02, 'cream')
gable(0, 0, 1.5, 3.4, 2.6, .7, .2, 'cedar', pi/2, .12, None)
bake('Kiosk', 1)
log((-1.1, .46, 0), (1.1, .46, 0), .25, 'log', 8)
for x in (-.7, .7):
    rock(x, .16, 0, .3, .24, .36, 31+x, 'stone', 3, 6, .2)
bake('LogSeat', 1)
for i in range(9):
    a = 2*pi*i/9
    rock(cos(a)*.62, .1, sin(a)*.62, .2, .17, .2, 40+i, 'stone', 2, 5, .2)
for i in range(4):
    a = i*pi/2+.4
    spar((cos(a)*.42, .06, sin(a)*.42), (0, .52, 0), .11, .11, 'darklog')
rock(0, .1, 0, .34, .12, .34, 50, 'ember', 2, 6, .2)
bake('FireRing', 1)


def camper():
    """A van with its top up and its awning out."""
    for w, y0, y1, l0, l1, paint in ((1.9, .45, 1.15, -2.3, 2.3, 'camper2'), (1.86, 1.15, 1.95, -2.24, 1.7, 'camper')):
        box(0, (y0+y1)/2, (l0+l1)/2, w, y1-y0, l1-l0, paint)
    face([(-.93, 1.15, 2.3), (.93, 1.15, 2.3), (.86, 1.93, 1.7), (-.86, 1.93, 1.7)], 'glass')
    for s in (-1, 1):
        face([(s*.93, 1.15, 2.3), (s*.93, 1.15, 1.7), (s*.86, 1.93, 1.7)][::s], 'camper')
        for z in (-1.5, -.4, .8):
            window(s*.935, 1.55, z, .95, .5, s*pi/2, 'camper')
        for z in (-1.45, 1.45):
            log((s*.72, .36, z), (s*.98, .36, z), .36, 'iron', 10)
            log((s*.98, .36, z), (s*.99, .36, z), .2, 'chrome', 8)
        box(s*.7, .8, 2.33, .28, .28, .06, 'chrome')
    # The top, hinged at the back.
    face([(-.85, 1.97, -2), (.85, 1.97, -2), (.85, 2.85, 1.5), (-.85, 2.85, 1.5)][::-1], 'camper')
    face([(-.85, 1.97, -2), (.85, 1.97, -2), (.85, 2.85, 1.5), (-.85, 2.85, 1.5)], 'canvas')
    face([(-.85, 1.97, 1.5), (.85, 1.97, 1.5), (.85, 2.85, 1.5), (-.85, 2.85, 1.5)], 'canvas')
    for s in (-1, 1):
        face([(s*.85, 1.97, 1.5), (s*.85, 1.97, -2), (s*.85, 2.85, 1.5)][::s], 'canvas')
    a = [Vector((.95, 1.95, -1.4)), Vector((.95, 1.95, 1.3)), Vector((3.1, 1.75, 1.3)), Vector((3.1, 1.75, -1.4))]
    face(a, 'canvas')
    face([p-Vector((0, .02, 0)) for p in a[::-1]], 'camper2')
    for z in (-1.35, 1.25):
        spar((3.05, 0, z), (3.05, 1.75, z), .05, .05, 'chrome')
    box(0, .72, -2.33, .5, .16, .04, 'cream')


camper()
bake('Camper', 1.5)
box(0, .55, 0, 1.5, 1.1, .9, 'green')
box(0, 1.14, .02, 1.6, .1, 1, 'iron')
box(0, .6, .47, .9, .16, .04, 'cream')
bake('Locker', 1)

# ---------------------------------------------------------------- Stone and water
for k in range(3):
    random.seed(70+k)
    for i in range(5):
        a = i*2.4+k
        r = 1.7*(i > 0)
        rock(cos(a)*r*1.4, 1.6+(i == 0)*1.6, sin(a)*r, 2.6-.28*i, 3.6-.5*i, 2.4-.2*i, 80+k*9+i, 'rock', 5, 7, .3)
    bake(f'Crag{k}', 4)
# The hot springs: basins of sinter, each spilling into the next one down.
random.seed(1911)
for cx, cz, y, r, paint in ((0, 0, 1.9, 6.2, 'pooldeep'), (7.4, 3.2, 1.25, 4, 'pool'), (5, 9, .75, 4.4, 'pool'), (-3.6, 9.2, .85, 4.2, 'pool'), (.8, 14, .4, 4, 'pool'), (11.4, 8.8, .45, 3.2, 'pool')):
    n = 16
    rim = []
    for i in range(n):
        a = 2*pi*i/n
        k = 1+.12*sin(a*3+cx)+.08*sin(a*5+cz)
        rim.append(Vector((cx+cos(a)*r*k, 0, cz+sin(a)*r*k)))
    c = Vector((cx, 0, cz))
    for i in range(n):
        a, b = rim[i], rim[(i+1) % n]
        foot = [c+(p-c)*(1.16+.02*y) for p in (a, b)]
        lip = [p+Vector((0, y+.16, 0)) for p in (a, b)]
        inside = [c+(p-c)*.93+Vector((0, y+.1, 0)) for p in (a, b)]
        sheet = [c+(p-c)*.94+Vector((0, y, 0)) for p in (a, b)]
        mid = [(f+l)/2+(l-c)*.012 for f, l in zip(foot, lip)]
        face([foot[0]-Vector((0, .6, 0)), mid[0], mid[1], foot[1]-Vector((0, .6, 0))], tint('rustpool', random.uniform(-.1, .1)))
        face([mid[0], lip[0], lip[1], mid[1]], tint('lime', random.uniform(-.12, .05)))
        face([lip[0], inside[0], inside[1], lip[1]], tint('lime', random.uniform(-.02, .1)))
        face([sheet[0], Vector((cx, y, cz)), sheet[1]], paint)
bake('Springs', 3)

# ---------------------------------------------------------------- The motel's sign, waiting for its neon
for x in (-1.9, 1.9):
    spar((x, 0, 0), (x, 9.6, 0), .34, .34, 'cream')
box(0, 7.4, 0, 7.4, 2.5, .5, 'red')
box(0, 5.4, 0, 4.6, 1, .4, 'green')
spar((-3, 9.3, 0), (3.4, 9.3, 0), .5, .4, 'cream')
for s in (-1, 1):
    spar((3.2, 9.4+s*.1, 0), (4.6, 8.2+s*1.3, 0), .3, .3, 'cream')
box(0, .35, 0, 5.2, .7, 1.3, 'stone')
bake('MotelSign', 2)


# ---------------------------------------------------------------- Written out: int16 places, byte colours
def write(path):
    body, views, access, meshes, nodes = bytearray(), [], [], [], []

    def view(data, kind, stride=None):
        while len(body) % 4:
            body.append(0)
        views.append({'buffer': 0, 'byteOffset': len(body), 'byteLength': len(data), 'target': kind, **({'byteStride': stride} if stride else {})})
        body.extend(data)
        return len(views)-1
    for name, corners, index, half in models:
        lo = [min(c[0][i] for c in corners) for i in range(3)]
        hi = [max(c[0][i] for c in corners) for i in range(3)]
        mid = [(a+b)/2 for a, b in zip(lo, hi)]
        scale = max(max(1e-3, (b-a)/2) for a, b in zip(lo, hi))
        q = [[round((c[0][i]-mid[i])/scale*32767) for i in range(3)] for c in corners]
        place = b''.join(struct.pack('<4h', *p, 0) for p in q)
        col = b''.join(struct.pack('<4B', *c[2]) for c in corners)
        wide = len(corners) > 65535
        ind = struct.pack(f'<{len(index)}{"I" if wide else "H"}', *index)
        at = len(access)
        access.extend([
            {'bufferView': view(place, 34962, 8), 'componentType': 5122, 'normalized': True, 'count': len(corners), 'type': 'VEC3', 'min': [max(-1, min(p[i] for p in q)/32767) for i in range(3)], 'max': [max(p[i] for p in q)/32767 for i in range(3)]},
            {'bufferView': view(col, 34962, 4), 'componentType': 5121, 'normalized': True, 'count': len(corners), 'type': 'VEC4'},
            {'bufferView': view(ind, 34963), 'componentType': 5125 if wide else 5123, 'count': len(index), 'type': 'SCALAR'},
        ])
        meshes.append({'name': name, 'primitives': [{'attributes': {'POSITION': at, 'COLOR_0': at+1}, 'indices': at+2}]})
        nodes.append({'name': name, 'mesh': len(meshes)-1, 'translation': [round(m, 5) for m in mid], 'scale': [scale]*3, **({'extras': {'half': True}} if half else {})})
    while len(body) % 4:
        body.append(0)
    doc = {
        'asset': {'version': '2.0', 'generator': 'scripts/blender/curbside_park.py'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
        'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes, 'accessors': access, 'bufferViews': views, 'buffers': [{'byteLength': len(body)}],
    }
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' '*(-len(text) % 4)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack('<4sII', b'glTF', 2, 12+8+len(text)+8+len(body))+struct.pack('<I4s', len(text), b'JSON')+text+struct.pack('<I4s', len(body), b'BIN\0')+bytes(body))
    print(f'{path.name}: {path.stat().st_size/1024:.0f} KB, {sum(len(m[1]) for m in models)} corners, {sum(len(m[2]) for m in models)//3} triangles')


write(target)
