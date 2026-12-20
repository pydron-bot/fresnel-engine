"""Glass Heights kit. Run Blender in background with --python scripts/blender/curbside_facades.py."""
from pathlib import Path
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
target = Path(__file__).resolve().parents[2] / 'examples/public/assets/curbside/facades.glb'
points, faces, colors = [], [], []
ink, brass, ivory, teal = '162336', 'f6b669', 'fff1d5', '28767e'


def face(coords, paint, light=1):
    # Work in game coordinates, in metres. Map +Z out of the shop to -Y in Blender.
    faces.append(tuple(range(len(points), len(points) + len(coords))))
    points.extend((x, -z, y) for x, y, z in coords)
    colors.append(tuple(int(paint[i:i+2], 16) * light / 255 for i in (0, 2, 4)) + (1,))


def trim(x, y, w, h, depth, paint, base=0):
    """Extruded moulding open on the wall side. Bake the return and underside shades."""
    a, b = x-w/2, x+w/2
    c, d = y, y+h
    z = base + depth
    face([(a,c,z),(b,c,z),(b,d,z),(a,d,z)], paint)
    face([(a,d,z),(b,d,z),(b,d,base),(a,d,base)], paint)
    face([(a,c,base),(b,c,base),(b,c,z),(a,c,z)], paint, .49)
    face([(a,c,base),(a,c,z),(a,d,z),(a,d,base)], paint, .78)
    face([(b,c,z),(b,c,base),(b,d,base),(b,d,z)], paint, .78)


def finish(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    attr = mesh.color_attributes.new(name='Enamel', type='BYTE_COLOR', domain='CORNER')
    for poly, color in zip(mesh.polygons, colors, strict=True):
        for i in poly.loop_indices:
            attr.data[i].color_srgb = color
    bpy.context.scene.collection.objects.link(bpy.data.objects.new(name, mesh))
    points.clear()
    faces.clear()
    colors.clear()


# 5.5 m arcade bay. Deep glazed transoms, brass door pulls and a stepped stone plinth.
trim(0, .02, 5.5, 3.14, .09, ink)
for x in (-2.59, 2.59):
    trim(x, .02, .31, 3.04, .34, ivory)
    trim(x, .02, .38, .39, .39, teal)
    trim(x, 2.79, .42, .18, .41, brass)
for x in (-1.56, 1.56):
    trim(x, .33, 1.66, 1.89, .13, '20526b')
    trim(x, .08, 1.7, .36, .22, teal)
    trim(x, .4, 1.74, .07, .28, brass)
    trim(x, 2.32, 1.66, .34, .12, 'ffc475')
    face([(x-.82,1.45,.14),(x+.82,.94,.14),(x+.82,2.21,.14),(x-.82,2.21,.14)], '4a8ca4')
    face([(x-.78,.54,.15),(x-.50,.54,.15),(x+.36,2.2,.15),(x+.08,2.2,.15)], '94c4cd')
    trim(x, .44, .07, 1.8, .18, ink)
for s in (-1, 1):
    trim(s*.34, .09, .59, 2.10, .13, '294055')
    trim(s*.60, .06, .065, 2.59, .21, brass)
    trim(s*.11, .88, .047, .59, .1, brass, .13)
trim(0, .05, 1.36, .09, .42, ivory)
trim(0, 2.32, 1.13, .35, .13, 'ed7540')
trim(0, 2.71, 5.08, .36, .26, teal)
trim(0, 3.03, 5.5, .14, .39, ivory)
trim(0, 3.17, 5.5, .09, .49, brass)
finish('Arcade')

# Corner lunch counter with an offset door, bar stools and striped canvas.
trim(0, .02, 5.5, 3.19, .09, '703732')
trim(-.7, .87, 3.67, 1.85, .12, '582a32')
trim(-.7, 1.07, 3.48, 1.46, .14, 'e5854b')
for x in (-1.86, -.7, .46):
    trim(x, 1.14, .95, .73, .16, '70332d')
    trim(x, 2.29, .03, .28, .18, ink)
    trim(x, 2.14, .42, .17, .24, 'fff5c0')
    trim(x, .03, .12, .57, .15, ink, .56)
    trim(x, .61, .48, .12, .37, 'dc583d', .45)
trim(-.69, .94, 3.96, .12, .5, ivory)
trim(-.69, .07, 3.8, .18, .19, ink)
trim(1.82, .07, 1.26, 2.54, .15, ink)
trim(1.82, .83, 1.05, 1.62, .16, '347187')
trim(1.42, .9, .065, .54, .23, brass)
for x in (-2.63, 2.63):
    trim(x, .02, .23, 3.1, .35, brass)
trim(0, 3.09, 5.5, .14, .48, ivory)
for i in range(11):
    x = -2.75 + i*.5
    fabric = 'c63028' if i % 2 == 0 else ivory
    face([(x,2.56,.92),(x+.5,2.56,.92),(x+.5,3.08,.19),(x,3.08,.19)], fabric)
    face([(x,2.39,.92),(x+.5,2.39,.92),(x+.5,2.56,.92),(x,2.56,.92)], fabric, .85)
finish('Counter')

# Projecting balconies keep the game's lit windows visible behind the rails.
trim(0, 0, 5.34, .23, .82, ivory)
trim(0, .19, 5.36, .07, .86, ink)
for x in range(-4, 5):
    trim(x*.61, .26, .052, .87, .06, ink, .71)
trim(0, .66, 4.91, .04, .09, teal, .69)
trim(0, 1.1, 5.02, .082, .11, brass, .68)
for x in (-2.43, 2.43):
    trim(x, 1.1, .085, .08, .73, brass)
    trim(x, .27, .19, 2.39, .22, ivory)
finish('Loggia')

trim(0, 0, 5.5, .43, .23, ink)
trim(0, .11, 5.5, .065, .29, brass)
trim(0, .39, 5.5, .21, .43, ivory)
trim(0, .6, 5.5, .115, .62, teal)
finish('Cornice')

# Double-sided neon sign. Lettering added in the game, perpendicular to the wall.
for y in (.34, 3.13):
    trim(0, y, .13, .12, .54, brass)
trim(0, 0, .21, 3.57, 1.15, ink, .43)
for y in (.12, 3.27):
    trim(0, y, .23, .075, 1.18, brass, .41)
trim(0, .19, .082, 3.08, .045, 'ffe2af', 1.58)
finish('Blade')

bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', export_yup=True,
    export_materials='NONE', export_normals=True, export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True)
