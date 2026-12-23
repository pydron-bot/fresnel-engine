"""Shapes and finishing for the Storm Rescue models.

Everything is written in game space: x to port, y up, z to the bow (metres). A model is one mesh with up to three
materials: `paint` (vertex colour, roughness in vertex alpha), `glow` (vertex colour, lit by the game) and `glass`.
Ambient occlusion is ray cast into the vertex colours, so a phone gets it for free.
"""
import json
import math
import random
import struct

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

PAINT, GLOW, GLASS = 0, 1, 2
MATERIALS = ("paint", "glow", "glass")


def hexc(h):
    """sRGB hex to linear."""
    out = []
    for i in (16, 8, 0):
        c = ((h >> i) & 255) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name in MATERIALS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True


class Model:
    def __init__(self, name, smooth=38):
        self.name = name
        self.smooth = smooth
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new("Color")
        self.m = Matrix.Identity(4)
        self.stack = []

    # ---- transforms
    def push(self, at=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
        self.stack.append(self.m.copy())
        s = scale if isinstance(scale, (tuple, list)) else (scale,) * 3
        self.m = self.m @ Matrix.Translation(at) @ Euler(rot, "YXZ").to_matrix().to_4x4() @ Matrix.Diagonal((*s, 1))
        return self

    def pop(self):
        self.m = self.stack.pop()

    # ---- raw faces
    def faces(self, verts, faces, color, rough=0.8, mat=PAINT, smooth=True, jitter=0.0):
        vs = [self.bm.verts.new(self.m @ Vector(v)) for v in verts]
        flip = self.m.determinant() < 0
        out = []
        for i, f in enumerate(faces):
            idx = list(reversed(f)) if flip else f
            try:
                face = self.bm.faces.new([vs[k] for k in idx])
            except ValueError:
                continue
            face.material_index = mat
            face.smooth = smooth
            c = color[i] if isinstance(color, list) else color
            c = hexc(c) if isinstance(c, int) else c
            j = 1 + random.uniform(-jitter, jitter)
            for loop in face.loops:
                loop[self.col] = (c[0] * j, c[1] * j, c[2] * j, rough)
            out.append(face)
        return out

    # ---- shapes
    def box(self, size, at=(0, 0, 0), color=0xFFFFFF, rot=(0, 0, 0), rough=0.8, bevel=0.0, mat=PAINT, taper=1.0, jitter=0.0):
        """A box centred on `at`. `taper` scales the top; `bevel` cuts the edges by that many metres."""
        sx, sy, sz = (s / 2 for s in size)
        self.push(at, rot)
        if bevel <= 0:
            v = [(x * sx * (taper if y > 0 else 1), y * sy, z * sz * (taper if y > 0 else 1)) for y in (-1, 1) for z in (-1, 1) for x in (-1, 1)]
            f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
            self.faces(v, f, color, rough, mat, False, jitter)
        else:
            tmp = bmesh.new()
            bmesh.ops.create_cube(tmp, size=2)
            for w in tmp.verts:
                t = taper if w.co.y > 0 else 1
                w.co = Vector((w.co.x * sx * t, w.co.y * sy, w.co.z * sz * t))
            bmesh.ops.bevel(tmp, geom=tmp.edges[:], offset=min(bevel, sx * 0.9, sy * 0.9, sz * 0.9), segments=1, affect="EDGES", profile=0.5)
            tmp.verts.index_update()
            self.faces([tuple(w.co) for w in tmp.verts], [tuple(w.index for w in f.verts) for f in tmp.faces], color, rough, mat, False, jitter)
            tmp.free()
        self.pop()

    def cyl(self, r0, r1, h, at=(0, 0, 0), color=0xFFFFFF, rot=(0, 0, 0), seg=10, rough=0.8, mat=PAINT, caps=(True, True), smooth=True, bands=None):
        """A cylinder or cone standing on `at`. `bands`: [(fraction, colour)] rings of colour from the base up."""
        self.push(at, rot)
        rings = [0.0, 1.0]
        if bands:
            rings = sorted({0.0, 1.0, *[b[0] for b in bands]})
        v = []
        for t in rings:
            r = r0 + (r1 - r0) * t
            v += [(math.sin(a / seg * math.tau) * r, h * t, math.cos(a / seg * math.tau) * r) for a in range(seg)]
        f, c = [], []
        for k in range(len(rings) - 1):
            col = color
            if bands:
                for at_, bc in bands:
                    if rings[k] >= at_ - 1e-6:
                        col = bc
            for a in range(seg):
                b = (a + 1) % seg
                f.append((k * seg + a, k * seg + b, (k + 1) * seg + b, (k + 1) * seg + a))
                c.append(col)
        self.faces(v, f, c, rough, mat, smooth)
        n = len(rings) - 1
        if caps[0] and r0 > 0.001:
            self.faces([v[a] for a in range(seg)], [tuple(reversed(range(seg)))], c[0], rough, mat, False)
        if caps[1] and r1 > 0.001:
            self.faces([v[n * seg + a] for a in range(seg)], [tuple(range(seg))], c[-1], rough, mat, False)
        self.pop()

    def tube(self, path, r, color=0xFFFFFF, seg=6, rough=0.6, closed=False, mat=PAINT, caps=True):
        """A round tube along points; `r` one radius or one per point."""
        pts = [Vector(p) for p in path]
        n = len(pts)
        rad = r if isinstance(r, (list, tuple)) else [r] * n
        v, f = [], []
        prev = None
        for i, p in enumerate(pts):
            a = pts[(i - 1) % n] if closed or i > 0 else p
            b = pts[(i + 1) % n] if closed or i < n - 1 else p
            t = (b - a).normalized()
            if prev is None:
                up = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
                side = t.cross(up).normalized()
            else:
                side = (prev - t * prev.dot(t)).normalized()
            prev = side
            up = side.cross(t)
            for k in range(seg):
                an = k / seg * math.tau
                v.append(tuple(p + (side * math.cos(an) + up * math.sin(an)) * rad[i]))
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            for k in range(seg):
                l = (k + 1) % seg
                f.append((i * seg + k, i * seg + l, j * seg + l, j * seg + k))
        self.faces(v, [tuple(reversed(x)) for x in f], color, rough, mat, True)
        if caps and not closed:
            self.faces(v[:seg], [tuple(range(seg))], color, rough, mat, False)
            self.faces(v[-seg:], [tuple(reversed(range(seg)))], color, rough, mat, False)

    def loft(self, sections, color, rough=0.6, mat=PAINT, closed=False, smooth=True, close_ends=False):
        """Skin between rings of points; `color` one value, or one per strip along the ring. It faces outward when each
        ring runs counterclockwise, seen looking along the way the sections go."""
        n = len(sections[0])
        v = [p for s in sections for p in s]
        f, c = [], []
        strips = n if closed else n - 1
        for i in range(len(sections) - 1):
            for k in range(strips):
                l = (k + 1) % n
                f.append((i * n + k, (i + 1) * n + k, (i + 1) * n + l, i * n + l))
                c.append(color[k] if isinstance(color, list) else color)
        self.faces(v, f, c, rough, mat, smooth)
        if close_ends:
            self.faces(list(sections[0]), [tuple(range(n))], c[0], rough, mat, False)
            self.faces(list(sections[-1]), [tuple(reversed(range(n)))], c[0], rough, mat, False)

    def sphere(self, r, at=(0, 0, 0), color=0xFFFFFF, seg=10, rings=6, rough=0.7, mat=PAINT, half=False):
        s = r if isinstance(r, (tuple, list)) else (r, r, r)
        rows = []
        end = 0.5 if half else 1.0
        for i in range(rings + 1):
            p = math.pi * end * i / rings
            rows.append([(at[0] + math.sin(p) * math.sin(a / seg * math.tau) * s[0], at[1] + math.cos(p) * s[1], at[2] + math.sin(p) * math.cos(a / seg * math.tau) * s[2]) for a in range(seg)])
        v = [q for row in rows for q in row]
        f = []
        for i in range(rings):
            for a in range(seg):
                b = (a + 1) % seg
                f.append((i * seg + a, (i + 1) * seg + a, (i + 1) * seg + b, i * seg + b))
        self.faces(v, f, color, rough, mat, True)

    def rock(self, size, at=(0, 0, 0), seed=0, color=0x5C5A56, sub=3, rough=0.92, sharp=0.34, weed=None, white=None):
        """A weathered rock: a displaced ball with flat facets and strata; weed below `weed` m, droppings above `white`."""
        tmp = bmesh.new()
        bmesh.ops.create_icosphere(tmp, subdivisions=sub, radius=1)
        off = Vector((seed * 13.7, seed * 5.1, seed * 9.3))
        for w in tmp.verts:
            d = w.co.normalized()
            n = noise.noise(d * 1.4 + off) * 0.55 + noise.noise(d * 3.1 + off) * 0.28 + noise.noise(d * 7.0 + off) * 0.12
            cell = noise.cell(d * 2.3 + off) * sharp * 0.35
            ledge = math.sin(d.y * 9 + noise.noise(d * 2 + off) * 3) * 0.035
            w.co = d * (1 + n * sharp * 1.6 + cell * 0.4 + ledge)
            w.co = Vector((w.co.x * size[0], w.co.y * size[1], w.co.z * size[2]))
        tmp.verts.index_update()
        base = hexc(color)
        verts = [tuple(w.co) for w in tmp.verts]
        cols = []
        faces = []
        for f in tmp.faces:
            c = f.calc_center_median()
            faces.append(tuple(w.index for w in f.verts))
            j = 0.8 + 0.34 * (noise.noise(c * 0.55 + off) * 0.5 + 0.5) + random.uniform(-0.05, 0.05)
            y = c.y + at[1]
            col = tuple(b * j for b in base)
            up = f.normal.y
            if weed is not None and y < weed + noise.noise(c * 0.9) * 0.5:
                k = min(1, (weed - y) * 0.8 + 0.35)
                g = hexc(0x2A3320)
                col = tuple(a + (b - a) * k for a, b in zip(col, g))
            elif white is not None and y > white and up > 0.45:
                k = 0.55 * min(1, (y - white) * 0.4)
                col = tuple(a + (b - a) * k for a, b in zip(col, hexc(0xCFCBBE)))
            elif up > 0.6 and white is None:
                col = tuple(a + (b - a) * 0.3 for a, b in zip(col, hexc(0x6A6B4C)))
            cols.append(col)
        self.push(at)
        self.faces(verts, faces, cols, rough, PAINT, False)
        self.pop()
        tmp.free()

    def text(self, body, size, at, rot=(0, 0, 0), color=0xFFFFFF, rough=0.6, mat=PAINT):
        """Flat lettering in the xy plane, centred on `at`, facing +z before `rot`."""
        cu = bpy.data.curves.new("t", "FONT")
        cu.body = body
        cu.size = size
        cu.align_x = "CENTER"
        cu.align_y = "CENTER"
        cu.resolution_u = 2
        ob = bpy.data.objects.new("t", cu)
        bpy.context.collection.objects.link(ob)
        me = ob.to_mesh()
        self.push(at, rot)
        self.faces([(v.co.x, v.co.y, 0) for v in me.vertices], [tuple(p.vertices) for p in me.polygons], color, rough, mat, False)
        self.pop()
        ob.to_mesh_clear()
        bpy.data.objects.remove(ob)

    # ---- finishing
    def split(self, longest):
        """Cut long edges so baked shade has somewhere to live."""
        for _ in range(5):
            edges = [e for e in self.bm.edges if e.calc_length() > longest]
            if not edges:
                break
            bmesh.ops.subdivide_edges(self.bm, edges=edges, cuts=1, use_grid_fill=True)

    def finish(self, ao=0.75, reach=2.5, ground=None, rays=40, split=None, fade=None, grime=0.0):
        """AO, normals, materials → an object in Blender's axes. `ground`: y of the ground it stands on.
        `fade` = (y0, y1, factor): darken toward y0 (wet or dirty feet)."""
        bm = self.bm
        if split:
            self.split(split)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        bm.normal_update()
        rnd = random.Random(7)
        dirs = []
        for i in range(rays):
            # Fibonacci hemisphere, cosine weighted.
            u = (i + 0.5) / rays
            ph = i * 2.399963
            r = math.sqrt(u)
            dirs.append(Vector((r * math.cos(ph), r * math.sin(ph), math.sqrt(1 - u))))
        tree = BVHTree.FromBMesh(bm)
        cache = {}
        for f in bm.faces:
            if f.material_index == GLOW:
                continue
            for loop in f.loops:
                v = loop.vert
                n = f.normal
                key = (v.index if v.index >= 0 else id(v), round(n.x, 1), round(n.y, 1), round(n.z, 1), v.co.x, v.co.y, v.co.z)
                occ = cache.get(key)
                if occ is None:
                    c = f.calc_center_median()
                    o = v.co + (c - v.co) * 0.06 + n * 0.02
                    q = n.to_track_quat("Z", "Y").to_matrix()
                    hit = 0.0
                    for d in dirs:
                        w = q @ d
                        loc, _, _, dist = tree.ray_cast(o, w, reach)
                        if loc is not None:
                            hit += 1 - (dist / reach) ** 1.0 * 0.85
                        elif ground is not None and w.y < -0.02 and (o.y - ground) / -w.y < reach:
                            hit += 0.8
                    occ = 1 - ao * min(1, hit / rays * 1.25)
                    cache[key] = occ
                c = loop[self.col]
                k = occ
                if fade:
                    t = min(1, max(0, (v.co.y - fade[0]) / (fade[1] - fade[0])))
                    k *= fade[2] + (1 - fade[2]) * t
                if grime:
                    k *= 1 - grime * (noise.noise(v.co * 0.8) * 0.5 + 0.5)
                loop[self.col] = (c[0] * k, c[1] * k, c[2] * k, c[3])
        # Game axes → Blender axes (write_glb turns them back).
        bm.transform(Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me)
        bm.free()
        for name in MATERIALS:
            me.materials.append(bpy.data.materials[name])
        me.use_auto_smooth = True
        me.auto_smooth_angle = math.radians(self.smooth)
        me.color_attributes.active_color_index = 0
        me.color_attributes.render_color_index = 0
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(ob)
        print(f"{self.name:22s} {len(me.polygons):6d} tris")
        return ob


def write_glb(path, objects):
    """One node a model, one primitive a material. Its own writer: Blender's needs numpy, which not every build has, and
    this stores 24 bytes a vertex (float position, byte normal, 16-bit colour)."""
    blob = bytearray()
    views, accessors, meshes, nodes = [], [], [], []

    def view(data, target, stride=None):
        while len(blob) % 4:
            blob.append(0)
        v = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target}
        if stride:
            v["byteStride"] = stride
        blob.extend(data)
        views.append(v)
        return len(views) - 1

    def accessor(**a):
        accessors.append(a)
        return len(accessors) - 1

    for ob in objects:
        me = ob.data
        me.calc_normals_split()
        color = me.color_attributes[0].data
        prims = []
        for mat in range(len(MATERIALS)):
            seen, verts, index = {}, bytearray(), []
            lo, hi = [1e9] * 3, [-1e9] * 3
            for poly in me.polygons:
                if poly.material_index != mat:
                    continue
                for li in poly.loop_indices:
                    loop = me.loops[li]
                    co, n, c = me.vertices[loop.vertex_index].co, loop.normal, color[li].color
                    p = (co.x, co.z, -co.y)
                    row = struct.pack("<3f4b4H", *p, *(round(max(-1, min(1, k)) * 127) for k in (n.x, n.z, -n.y)), 0, *(round(max(0, min(1, k)) * 65535) for k in c))
                    at = seen.get(row)
                    if at is None:
                        at = seen[row] = len(seen)
                        verts += row
                        lo = [min(a, b) for a, b in zip(lo, p)]
                        hi = [max(a, b) for a, b in zip(hi, p)]
                    index.append(at)
            if not index:
                continue
            vb = view(verts, 34962, 24)
            big = len(seen) > 65535
            ib = view(struct.pack(f"<{len(index)}{'I' if big else 'H'}", *index), 34963)
            prims.append({
                "attributes": {
                    "POSITION": accessor(bufferView=vb, byteOffset=0, componentType=5126, count=len(seen), type="VEC3", min=lo, max=hi),
                    "NORMAL": accessor(bufferView=vb, byteOffset=12, componentType=5120, normalized=True, count=len(seen), type="VEC3"),
                    "COLOR_0": accessor(bufferView=vb, byteOffset=16, componentType=5123, normalized=True, count=len(seen), type="VEC4"),
                },
                "indices": accessor(bufferView=ib, componentType=5125 if big else 5123, count=len(index), type="SCALAR"),
                "material": mat,
            })
        nodes.append({"name": ob.name, "mesh": len(meshes)})
        meshes.append({"name": ob.name, "primitives": prims})
    while len(blob) % 4:
        blob.append(0)
    doc = {
        "asset": {"version": "2.0", "generator": "storm-rescue blender/build.py"},
        "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
        "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
        "materials": [{"name": n, "pbrMetallicRoughness": {"metallicFactor": 0}} for n in MATERIALS],
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
    }
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)))
        f.write(struct.pack("<I4s", len(text), b"JSON") + text)
        f.write(struct.pack("<I4s", len(blob), b"BIN\0") + blob)
