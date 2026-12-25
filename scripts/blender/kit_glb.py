"""What a Curbside kit script shapes with: flat faces, bars, tubes, turned and lofted forms, baked occlusion, a small GLB.

The game's own axes (Y up, metres, fronts face +z). `Kit(paints, finishes)` keeps the faces made since the last `keep`.
A corner is twelve bytes: a quantized place and a colour whose alpha is the finish. Normals are left for the game to
work out: corners that share one are smooth.
"""
from math import cos, pi, sin
import json
import struct
from mathutils import Vector
from mathutils.bvhtree import BVHTree


class Kit:
    def __init__(self, paints, finishes, generator, unshaded=()):
        self.paints, self.finishes, self.generator, self.unshaded = paints, finishes, generator, {finishes[f] for f in unshaded}
        self.models = []
        self.clear()

    def clear(self):
        self.verts, self.faces, self.colors, self.smooth = [], [], [], []

    def tint(self, paint, by=0.0):
        if isinstance(paint, tuple):
            return paint
        hexed, finish = self.paints[paint]
        return tuple(min(1, int(hexed[i:i+2], 16)/255*(1+by)) for i in (0, 2, 4)) + (self.finishes[finish]/255,)

    def face(self, points, paint, soft=False):
        """One flat polygon, counter-clockwise from outside."""
        start = len(self.verts)
        self.verts.extend(tuple(p) for p in points)
        self.faces.append(list(range(start, start+len(points))))
        self.colors.append(self.tint(paint))
        self.smooth.append(soft)

    def bar(self, a, b, w, d, paint, ends=True, up=(0, 1, 0)):
        """A squared bar from a to b, w across and d deep."""
        a, b = Vector(a), Vector(b)
        t = (b-a).normalized()
        ref = Vector(up)
        if abs(t.dot(ref)) > .98:
            ref = Vector((0, 0, 1)) if abs(t.z) < .9 else Vector((1, 0, 0))
        u = ref.cross(t).normalized()
        v = t.cross(u)
        p = [q + u*(i*w/2) + v*(j*d/2) for q in (a, b) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for k in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)) + (((3, 2, 1, 0), (4, 5, 6, 7)) if ends else ()):
            self.face([p[i] for i in k], paint)

    def box(self, x, y, z, w, h, d, paint, turn=0.0, tilt=0.0):
        """A block with its middle at (x, y, z), turned about y and leant about its own x."""
        c, s, ct, st = cos(turn), sin(turn), cos(tilt), sin(tilt)

        def at(i, j, k):
            lx, ly, lz = i*w/2, j*h/2*ct - k*d/2*st, j*h/2*st + k*d/2*ct
            return Vector((x+lx*c+lz*s, y+ly, z-lx*s+lz*c))
        p = [at(i, j, k) for j in (-1, 1) for i, k in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for k in ((0, 1, 2, 3), (7, 6, 5, 4), (1, 0, 4, 5), (2, 1, 5, 6), (3, 2, 6, 7), (0, 3, 7, 4)):
            self.face([p[i] for i in k], paint)

    def tube(self, a, b, r, paint, sides=6, r2=None, ends=False):
        a, b = Vector(a), Vector(b)
        t = (b-a).normalized()
        u = t.orthogonal().normalized()
        v = t.cross(u)
        r2 = r if r2 is None else r2
        ring = [[q + (u*cos(2*pi*i/sides) + v*sin(2*pi*i/sides))*k for i in range(sides)] for q, k in ((a, r), (b, r2))]
        for i in range(sides):
            j = (i+1) % sides
            self.face([ring[0][i], ring[0][j], ring[1][j], ring[1][i]], paint, True)
        if ends:
            self.face(ring[1], paint)
            self.face(ring[0][::-1], paint)

    def ring(self, centre, r, t, paint, n=32, axis='z', sides=4, turn=2*pi, start=0.0):
        """A hoop of radius r and thickness t about an axis."""
        cx, cy, cz = centre

        def at(i, j):
            a, b = start+turn*i/n, 2*pi*(j+.5)/sides
            k, off = r+t/2*cos(b), t/2*sin(b)
            return {'z': (cx+k*cos(a), cy+k*sin(a), cz+off), 'y': (cx+k*cos(a), cy+off, cz-k*sin(a)), 'x': (cx+off, cy+k*sin(a), cz-k*cos(a))}[axis]
        for i in range(n):
            for j in range(sides):
                self.face([at(i, j), at(i+1, j), at(i+1, j+1), at(i, j+1)], paint, True)

    def lathe(self, x, z, profile, paint, n=16, soft=True, turn=2*pi, start=0.0):
        """A shape turned about the upright through (x, z): profile of (radius, y[, paint]) from the bottom up, outside."""
        for i in range(n):
            a, b = start+turn*i/n, start+turn*(i+1)/n
            for (r0, y0, *_), (r1, y1, *own) in zip(profile, profile[1:]):
                pts = [(x+r0*sin(a), y0, z+r0*cos(a)), (x+r0*sin(b), y0, z+r0*cos(b)), (x+r1*sin(b), y1, z+r1*cos(b)), (x+r1*sin(a), y1, z+r1*cos(a))]
                pts = [p for k, p in enumerate(pts) if not (r0 < 1e-4 and k == 1) and not (r1 < 1e-4 and k == 3)]
                col = own[0] if own else paint
                self.face(pts, col[i % len(col)] if isinstance(col, list) else col, soft)

    def loft(self, sections, paint, soft=True, caps=(True, True), closed=True):
        """Skin over sections of as many points each, every one counter-clockwise seen from the end it leads to."""
        n = len(sections[0])
        for a, b in zip(sections, sections[1:]):
            for i in range(n if closed else n-1):
                j = (i+1) % n
                pts = [a[i], a[j], b[j], b[i]]
                col = paint[i % len(paint)] if isinstance(paint, list) else paint
                flat = [p for k, p in enumerate(pts) if all((Vector(p)-Vector(q)).length > 1e-4 for q in pts[:k])]
                if len(flat) > 2:
                    self.face(flat, col, soft)
        first = paint[0] if isinstance(paint, list) else paint
        if caps[0]:
            self.face(sections[0][::-1], first)
        if caps[1]:
            self.face(sections[-1], first)

    def keep(self, name, reach=3.0, floor=True, strength=.056):
        """Shade each corner by what stands over it, and keep the model."""
        points = [Vector(v) for v in self.verts]
        polys = [list(f) for f in self.faces]
        if floor:
            lo = min(p.y for p in points)
            span = max(max(abs(p.x), abs(p.z)) for p in points)+4
            base = len(points)
            points += [Vector((-span, lo-.01, -span)), Vector((-span, lo-.01, span)), Vector((span, lo-.01, span)), Vector((span, lo-.01, -span))]
            polys.append([base, base+1, base+2, base+3])
        tree = BVHTree.FromPolygons(points, polys)
        normals, round_, shaded, out, index = [], {}, {}, {}, []
        spot = [tuple(round(c, 3) for c in p) for p in points]
        for f in self.faces:
            n = Vector((0, 0, 0))
            for i in range(1, len(f)-1):
                n += (points[f[i]]-points[f[0]]).cross(points[f[i+1]]-points[f[0]])
            normals.append(n.normalized())
        for f, n, s, col in zip(self.faces, normals, self.smooth, self.colors):
            if s:
                for i in f:
                    round_[(spot[i], col)] = round_.get((spot[i], col), Vector((0, 0, 0)))+n
        for f, n, s, col in zip(self.faces, normals, self.smooth, self.colors):
            centre = sum((points[i] for i in f), Vector((0, 0, 0)))/len(f)
            u = n.orthogonal().normalized()
            v = n.cross(u)
            corner = []
            for i in f:
                shade = 1.0
                if round(col[3]*255) not in self.unshaded:
                    p = points[i].lerp(centre, .05)+n*.012
                    for j in range(12):
                        a, k = j*2.39996, (j+.5)/12
                        hit = tree.ray_cast(p, n*(1-k)**.5+(u*cos(a)+v*sin(a))*k**.5, reach)[3]
                        if hit is not None:
                            shade -= strength*(1-hit/reach)
                m = round_[(spot[i], col)].normalized() if s else n
                if s:
                    shade = shaded.setdefault((spot[i], col), shade)
                key = (spot[i], tuple(round(c*127) for c in m), tuple(round(c*shade*255) for c in col[:3])+(round(col[3]*255),))
                corner.append(out.setdefault(key, len(out)))
            for i in range(1, len(corner)-1):
                index += [corner[0], corner[i], corner[i+1]]
        self.models.append((name, list(out), index))
        print(f'{name}: {len(out)} corners, {len(index)//3} triangles')
        self.clear()

    def write(self, path):
        body, views, access, meshes, nodes = bytearray(), [], [], [], []

        def view(data, kind, stride=None):
            while len(body) % 4:
                body.append(0)
            views.append({'buffer': 0, 'byteOffset': len(body), 'byteLength': len(data), 'target': kind, **({'byteStride': stride} if stride else {})})
            body.extend(data)
            return len(views)-1
        for name, corners, index in self.models:
            lo, hi = ([f(c[0][i] for c in corners) for i in range(3)] for f in (min, max))
            mid = [(a+b)/2 for a, b in zip(lo, hi)]
            scale = max(max(1e-3, (b-a)/2) for a, b in zip(lo, hi))
            q = [[round((c[0][i]-mid[i])/scale*32767) for i in range(3)] for c in corners]
            at = len(access)
            access.extend([
                {'bufferView': view(b''.join(struct.pack('<4h', *p, 0) for p in q), 34962, 8), 'componentType': 5122, 'normalized': True, 'count': len(corners), 'type': 'VEC3', 'min': [max(-1, min(p[i] for p in q)/32767) for i in range(3)], 'max': [max(p[i] for p in q)/32767 for i in range(3)]},
                {'bufferView': view(b''.join(struct.pack('<4B', *c[2]) for c in corners), 34962, 4), 'componentType': 5121, 'normalized': True, 'count': len(corners), 'type': 'VEC4'},
                {'bufferView': view(struct.pack(f'<{len(index)}H', *index), 34963), 'componentType': 5123, 'count': len(index), 'type': 'SCALAR'},
            ])
            meshes.append({'name': name, 'primitives': [{'attributes': {'POSITION': at, 'COLOR_0': at+1}, 'indices': at+2}]})
            nodes.append({'name': name, 'mesh': len(meshes)-1, 'translation': [round(m, 5) for m in mid], 'scale': [scale]*3})
        while len(body) % 4:
            body.append(0)
        doc = {
            'asset': {'version': '2.0', 'generator': self.generator}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
            'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes, 'accessors': access, 'bufferViews': views, 'buffers': [{'byteLength': len(body)}],
        }
        text = json.dumps(doc, separators=(',', ':')).encode()
        text += b' '*(-len(text) % 4)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(struct.pack('<4sII', b'glTF', 2, 12+8+len(text)+8+len(body))+struct.pack('<I4s', len(text), b'JSON')+text+struct.pack('<I4s', len(body), b'BIN\0')+bytes(body))
        print(f'{path.name}: {path.stat().st_size/1024:.0f} KB, {sum(len(m[1]) for m in self.models)} corners, {sum(len(m[2]) for m in self.models)//3} triangles')

