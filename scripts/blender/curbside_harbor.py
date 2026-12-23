"""Port Sterling modular dock kit. Blender Y-up export, metres, baked occlusion."""
from pathlib import Path
from math import pi, sin, cos
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

bpy.ops.wm.read_factory_settings(use_empty=True)
target = Path(__file__).resolve().parents[2] / 'examples/public/assets/curbside/harbor.glb'
verts, faces, colors = [], [], []
steel, rust, gold, foam, ink, glass = '255068', 'bc432b', 'ffa329', 'ffeac4', '192535', '5196aa'


def spar(a, b, w, d, paint):
    a, b = Vector(a), Vector(b)
    t = (b-a).normalized()
    u = t.cross(Vector((0, 0, 1))).normalized()
    v = t.cross(u)
    start = len(verts)
    for p in [a, b]:
        for i, j in [(-1,-1), (1,-1), (1,1), (-1,1)]:
            x,y,z = p + u*(i*w/2) + v*(j*d/2)
            verts.append((x,-z,y))
    for indices in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
        faces.append([start+i for i in indices])
        colors.append(tuple(int(paint[i:i+2], 16)/255 for i in (0,2,4)))


def box(x,y,z,w,h,d,c):
    spar((x,y-h/2,z),(x,y+h/2,z),w,d,c)


def bake(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    tree = BVHTree.FromPolygons(verts, faces)
    attr = mesh.color_attributes.new(name='Paint', type='BYTE_COLOR', domain='CORNER')
    for f, rgb in zip(mesh.polygons, colors, strict=True):
        n = f.normal
        u = n.orthogonal().normalized()
        v = n.cross(u)
        for i in f.loop_indices:
            p = mesh.vertices[mesh.loops[i].vertex_index].co.lerp(f.center, .03) + n*.009
            shade = 1
            for j in range(10):
                a = j*2.39996
                ray = n*(.18+j*.1) + u*cos(a) + v*sin(a)
                distance = tree.ray_cast(p, ray, 3)[3]
                if distance is not None:
                    shade -= .052*(1-distance/3)
            attr.data[i].color_srgb = tuple(c*shade for c in rgb)+(1,)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new(name, mesh))
    verts.clear()
    faces.clear()
    colors.clear()


# Ship-to-shore gantry. The trolley travels out over positive z.
for s in (-1, 1):
    for j in (-1, 1):
        box(s*5,1,j*5,2,2,3,ink)
        spar((s*5,1,j*5),(s*3,21,j*3),1.35,1.35,rust)
        spar((s*3,21,j*3),(s*2,33,0),.68,.68,gold)
    box(s*3,21,9,1,1.45,49,rust)
    for z in [-15,17,32]:
        spar((s*2,33,0),(s*3,21,z),.15,.15,ink)
box(0,33,0,5,1,1,foam)
box(0,22,-12,7,4,6,steel)
box(0,21,5,6,1,34,gold)
box(3.5,19,7,2.6,3,4,foam)
box(3.5,19.4,7,2.66,1.6,4.05,glass)
bake('Gantry')
for s in (-1,1):
    box(s*4,5,0,.09,10,.09,ink)
box(0,0,0,10,.6,2.7,gold)
box(0,-1.55,0,10,2.5,2.55,steel)
bake('Spreader')

# Corrugation, shipping line, end door locking bars and the lower sill.
for idx, color in enumerate([rust,steel,'24887b','dc8431','b4bdb5']):
    box(0,1.39,0,12,2.65,2.55,color)
    box(0,.16,0,12.1,.26,2.61,ink)
    for s in [-1,1]:
        for x in range(-5,6):
            box(x,1.51,s*1.3,.13,2.34,.09,color)
        box(-3,1.87,s*1.36,2.9,.54,.04,foam if idx!=4 else steel)
        for z in [-.83,.83]:
            box(s*6.04,1.42,z,.1,2.54,.1,'adb4ae')
    bake('Box'+str(idx))

box(0,0,0,94,5,16,rust)
box(0,3,0,94,4.2,16.2,ink)
box(0,5,0,94,.4,16.3,foam)
for s in [-1,1]:
    spar((s*46,2,0),(s*54,4,0),4,15,ink)
box(-36,10,0,12,10,12,foam)
box(-36,15,0,14,2,14,glass)
box(-36,16,0,15,.6,15,steel)
box(-36,19,0,.3,7,.3,ink)
box(-37,21,0,6,.2,.4,foam)
box(-45,12,0,4,14,4,rust)
box(-45,19,0,4.1,1.2,4.1,ink)
for i in range(5):
    for j in range(4):
        for k in range(2+(i+j)%2):
            box(i*13-20,6.6+2.8*k,j*3.1-4.65,12.4,2.67,3,[steel,rust,foam,gold][(i+j+k)%4])
bake('Freighter')

# Steel lift towers flank the fixed West Span deck. No obstacle on the road.
for s in [-1,1]:
    box(9*s,14,0,2.2,31,3.4,steel)
    box(9*s,27,0,2.4,1.4,3.5,gold)
    for j in range(1,6):
        spar((9*s,29,0),(9*s,.17,6*s*j),.14,.14,foam)
        spar((9*s,29,0),(9*s,.17,-6*s*j),.14,.14,foam)
box(0,25,0,19,2,3,steel)
box(0,24,0,16,.3,3,gold)
bake('Tower')
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', export_yup=True,
    export_materials='NONE', export_normals=True, export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True)
