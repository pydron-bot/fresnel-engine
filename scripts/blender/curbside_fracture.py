"""Regenerate the Curbside fracture meshes.

blender --background --factory-startup --threads 2 --python-exit-code 1 --python scripts/blender/curbside_fracture.py
"""
from pathlib import Path
import bpy
import bmesh

target = Path(__file__).resolve().parents[2] / 'examples/public/assets/curbside/fracture.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)


def part(name, points, faces, colors):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    attr = mesh.color_attributes.new(name='Shade', type='BYTE_COLOR', domain='CORNER')
    for face, color in zip(mesh.polygons, colors, strict=True):
        for loop in face.loop_indices:
            attr.data[loop].color = (*color, 1)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new(name, mesh))


def strata(name, outline, rings, top_color):
    """Stone with a spalled outer lip or glass with a reflective cut edge."""
    verts, faces, palette = [], [], []
    n = len(outline)
    for k, (scale, z, offset, color) in enumerate(rings):
        for x, y, crack in outline:
            verts.append((x*scale + offset, y*scale, z + crack))
        if k == 0:
            continue
        for i in range(n):
            a = (k-1)*n + i
            b = (k-1)*n + (i+1) % n
            faces.extend([(a, b, b+n), (a, b+n, a+n)])
            for s in (0.72 + (i*3 % 7)/27, 0.87 + (i*5 % 6)/40):
                palette.append(tuple(v*s for v in color))
    for k, tint in ((0, (0.38, 0.39, 0.42)), (len(rings)-1, top_color)):
        faces.append([i + k*n for i in range(n)])
        palette.append(tint)
    part(name, verts, faces, palette)


strata('Spall', [
    (-.51, -.13, .01), (-.30, -.29, .025), (.14, -.32, -.01),
    (.46, -.11, .026), (.38, .15, -.012), (.18, .22, .038),
    (-.24, .34, -.017), (-.45, .15, .01)
], [
    (.76, -.17, .03, None), (1, -.08, 0, (.42, .39, .37)),
    (.93, .10, -.02, (.76, .72, .67)), (.78, .15, .015, (.99, .96, .88))
], (1, .98, .95))

strata('SafetyGlass', [
    (-.49, -.12, 0), (-.14, -.19, 0), (.50, .09, 0), (-.23, .15, 0)
], [
    (.93, -.016, 0, None), (1, 0, 0, (.80, .99, 1)), (.79, .018, 0, (.96, 1, 1))
], (.12, .42, .57))

# A buckled piece of a car door with a raised body crease, hem and exposed torn edge.
rows = [
    (-.25, -.054, .03), (-.22, -.018, 0), (-.08, 0, .065),
    (-.046, .05, .042), (-.008, .021, .02), (.17, .018, .10),
    (.22, -.011, 0), (.215, -.064, .018)
]
columns = [(-.48, .07), (-.23, -.011), (.10, -.06), (.32, .008), (.43, .132)]
verts, faces, palette = [], [], []
for layer in [0, 1]:
    base = len(verts)
    for j, (y, z, rip) in enumerate(rows):
        for i, (x, tilt) in enumerate(columns):
            dx = rip if i == len(columns)-1 else (.5*rip if i == 0 else 0)
            verts.append((x+dx, y, z+tilt+y*x*.44-layer*.018))
            if i and j:
                p = len(verts)-1
                faces.append((p-6, p-5, p, p-1))
                v = (.11, .72, 1, .47, .93, .84, .15)[j-1] if layer == 0 else .18
                palette.append((v, v, v))
loop = list(range(5))+[9,14,19,24,29,34]+list(range(39,34,-1))+[30,25,20,15,10,5]
for a, b in zip(loop, loop[1:]+loop[:1]):
    faces.append((a, b, 40+b, 40+a))
    palette.append((.94, .96, 1))
part('TornSkin', verts, faces, palette)

bpy.ops.export_scene.gltf(
    filepath=str(target), export_format='GLB', export_yup=True,
    export_materials='NONE', export_normals=True, export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True,
)
