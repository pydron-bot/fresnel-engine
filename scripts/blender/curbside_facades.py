"""Glass Heights kit. Run Blender in background with --python scripts/blender/curbside_facades.py."""
from pathlib import Path
import math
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


def trim(x, y, w, h, depth, paint, base=0, sides="ftblr"):
    """Extruded moulding open on the wall side. Bake the return and underside shades."""
    a, b = x-w/2, x+w/2
    c, d = y, y+h
    z = base + depth
    if 'f' in sides:
        face([(a,c,z),(b,c,z),(b,d,z),(a,d,z)], paint)
    if 't' in sides:
        face([(a,d,z),(b,d,z),(b,d,base),(a,d,base)], paint)
    if 'b' in sides:
        face([(a,c,base),(b,c,base),(b,c,z),(a,c,z)], paint, .49)
    if 'l' in sides:
        face([(a,c,base),(a,c,z),(a,d,z),(a,d,base)], paint, .78)
    if 'r' in sides:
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


def panel(x, y, w, h, z, paint, light=1):
    a, b = x - w/2, x + w/2
    face([(a,y,z), (b,y,z), (b,y+h,z), (a,y+h,z)], paint, light)


def reflection(x, y, w, h, z):
    """Sky, shadowed street and a diagonal streak for the untextured glass."""
    a, b = x - w/2, x + w/2
    panel(x, y, w, h, z, '174055')
    face([(a,y+h*.58,z+.003), (b,y+h*.31,z+.003),
          (b,y+h,z+.003), (a,y+h,z+.003)], '397587')
    face([(a+.06*w,y,z+.006), (a+.19*w,y,z+.006),
          (a+.77*w,y+h,z+.006), (a+.64*w,y+h,z+.006)], '81bbcb')


# The 16:9 image in facades.ts spans x=-2.36..1.00, y=.505..2.395,
# z=.145. These reflections remain visible if the atlas is unavailable.
panel(0, .02, 5.5, 3.14, .09, ink)
reflection(-.68, .49, 3.38, 1.92, .12)
for x in (-2.59, 2.59):
    trim(x, .02, .30, 3.04, .34, ivory, sides='flr')
    trim(x, .02, .32, .39, .39, teal, sides='flrt')
    trim(x, 2.79, .32, .18, .41, brass)
    panel(x, .41, .086, 2.38, .344, 'c79b6b')
    panel(x, .45, .036, 2.30, .347, 'ffda9f')

# Deep bronze shop reveal, stone sill and a panelled spandrel.
for x in (-2.405, 1.045):
    trim(x, .40, .085, 2.14, .215, brass, sides='flr')
trim(-.68, .02, 3.49, .385, .22, teal, sides='f')
for i in range(3):
    x = -1.82 + i*1.14
    panel(x, .09, 1.04, .264, .226, '145060')
    panel(x, .111, .995, .222, .23, '36878b')
trim(-.68, .39, 3.49, .105, .287, ivory)
panel(-.68, .42, 3.47, .027, .29, brass)
panel(-.68, 2.398, 3.37, .056, .177, brass)
panel(-.68, .476, 3.37, .025, .179, ink)

# Offset entrance, timber stiles and a projecting brass pull.
reflection(1.763, .56, 1.116, 1.73, .11)
for x in (1.141, 2.385):
    trim(x, .115, .115, 2.336, .195, teal, sides='flr')
    panel(x, .12, .028, 2.31, .20, brass)
trim(1.763, .10, 1.123, .466, .153, teal, sides='ft')
panel(1.763, .14, 1.108, .11, .159, brass)
panel(1.763, .312, .34, .098, .159, ink)
panel(1.763, .4, .388, .024, .165, brass)
trim(1.763, .02, 1.366, .103, .421, ivory, sides='ftlr')
trim(1.763, 2.284, 1.134, .129, .157, brass, sides='fb')
for y in (.892, 1.447):
    trim(1.282, y, .057, .069, .098, brass, .118)
trim(1.282, .89, .054, .632, .044, brass, .211)
for s in (-1, 1):
    x = 1.763 + .204*s
    face([(x-.012,1.60,.128), (x+.012,1.60,.128),
          (1.775,1.847,.128), (1.751,1.847,.128)], brass)
panel(1.763, 1.42, .486, .182, .129, 'c04936')
panel(1.763, 1.475, .351, .056, .133, ivory)

# Deco sunburst transom and folded, two-tone striped canvas with a gold hem.
trim(0, 2.408, 4.89, .65, .166, teal, sides='fb')
panel(1.763, 2.42, 1.315, .59, .173, ink)
for i in range(9):
    u, v = i*math.pi/9, (i+1)*math.pi/9
    def ray(t, r=1):
        return 1.763+.618*math.cos(t)*r, 2.431+.555*math.sin(t)*r, .184
    face([ray(u,0), ray(u), ray(v)], 'ed7540' if i%2 else 'ffcf74')

for i in range(10):
    a = -2.43 + .351*i
    b = a + .351
    paint = '15918c' if i%2 == 0 else '1e5d6c'
    face([(a,2.651,.478),(b,2.651,.478),(b,3.029,.182),(a,3.029,.182)], paint)
    panel((a+b)/2, 2.49, .351, .161, .478, paint, .77)
panel(-.675, 2.478, 3.51, .044, .482, brass)
face([(-2.43,3.024,.168), (1.08,3.024,.168), (1.08,2.647,.474), (-2.43,2.647,.474)], teal, .51)
for x in (-2.43, 1.08):
    pts = [(x,2.49,.478), (x,2.49,.166), (x,3.029,.166), (x,2.651,.478)]
    face(pts if x > 0 else pts[::-1], teal, .7)
trim(0, 3.03, 5.5, .14, .39, ivory, sides='fblr')
trim(0, 3.17, 5.5, .09, .49, brass)
finish('Arcade')

# Corner lunch counter with a curved valance, pendant lamps and ceramic cups.
panel(0, .02, 5.5, 3.19, .09, '703732')
panel(-.7, .87, 3.67, 1.85, .12, '582a32')
panel(-.7, 1.07, 3.48, 1.46, .14, 'e5854b')
for x in (-1.86, -.7, .46):
    panel(x, 1.14, .95, .73, .16, '70332d')
    # Menu title and two lines under each pendant.
    for i, w in enumerate((.39,.64,.53)):
        panel(x, 1.694-i*.156, w, .054 if i else .075, .166, 'e99554' if i else ivory)
    panel(x, 2.29, .03, .28, .18, ink)
    trim(x, 2.14, .42, .17, .24, 'fff5c0')
    panel(x, 2.245, .427, .067, .25, '913826')
    trim(x, .03, .12, .57, .15, ink, .56, 'flr')
    trim(x, .61, .48, .12, .37, 'dc583d', .45)
    panel(x, .61, .48, .027, .824, brass)
    panel(x, .20, .86, .61, .15, '913826')
    panel(x, .218, .81, .56, .154, 'b34d30')
    trim(x+.165, 1.06, .158, .18, .143, ivory, .29, 'ftlr')
    panel(x+.165, 1.16, .158, .032, .437, teal)
trim(-.69, .94, 3.96, .12, .5, ivory)
panel(-.69, .935, 3.96, .044, .51, brass)
trim(-.69, .07, 3.8, .18, .19, ink, sides='ft')
trim(1.82, .07, 1.26, 2.54, .15, ink, sides='flr')
reflection(1.82, .83, 1.05, 1.62, .16)
trim(1.42, .9, .065, .54, .23, brass)
panel(1.82, .184, 1.049, .481, .166, teal)
for x in (-2.63, 2.63):
    trim(x, .02, .23, 3.1, .35, brass, sides='flr')
trim(0, 3.09, 5.5, .14, .48, ivory)
for i in range(11):
    x = -2.75 + i*.5
    fabric = 'c63028' if i % 2 == 0 else ivory
    face([(x,2.56,.92),(x+.5,2.56,.92),(x+.5,3.08,.19),(x,3.08,.19)], fabric)
    face([(x,2.45,.92),(x+.10,2.345,.92),(x+.4,2.345,.92),
          (x+.5,2.45,.92),(x+.5,2.56,.92),(x,2.56,.92)], fabric, .85)
face([(-2.74,3.074,.19), (2.74,3.074,.19), (2.74,2.556,.917), (-2.74,2.556,.917)], '9e2e29', .61)
for x in (-2.74, 2.74):
    end = [(x, 2.449, .92), (x, 2.449, .19), (x, 3.08, .19), (x, 2.56, .92)]
    face(end if x > 0 else end[::-1], '983022')
finish('Counter')

# Projecting balconies keep the game's lit windows visible behind the rails.
trim(0, 0, 5.34, .23, .82, ivory)
trim(0, .19, 5.36, .07, .86, ink)
for x in range(-4, 5):
    trim(x*.61, .26, .052, .87, .06, ink, .71, 'flr')
trim(0, .66, 4.91, .04, .09, teal, .69, 'ftb')
trim(0, 1.1, 5.02, .082, .11, brass, .68)
for x in (-2.43, 2.43):
    trim(x, 1.1, .085, .08, .73, brass)
    trim(x, .27, .19, 2.39, .22, ivory, sides='ftlr')
    panel(x, .42, .105, 2.12, .224, 'd69c74')

# Two terracotta planters. Alternating, folded leaves catch light as the
# camera drives past. Roots sit inside the pots, behind the handrail.
for x in (-1.69, 1.69):
    trim(x, .26, .819, .395, .39, 'ba5033', .208, 'flr')
    trim(x, .595, .897, .116, .438, 'e8824c', .183, 'ftlr')
    for i in range(8):
        t = i/7-.5
        ax = x + t*.607
        ay = .696
        az = .437 + .064*math.cos(i*2.217)
        tip = (x + 1.31*t, 1.351-.79*abs(t)+.19*math.cos(i*3.294), az+.13*math.sin(i*2.12))
        mid = ((ax+tip[0])/2, (ay+tip[1])/2+.092, az+.127)
        green = ['18967d', '549959', '96c452', '1c765c'][i%4]
        for sign in (-1,1):
            ridge = (mid[0]+sign*.105, mid[1]-.044, mid[2]-.094)
            pts = [(ax,ay,az), ridge, tip, mid]
            face(pts if sign > 0 else pts[::-1], green, .74 if sign < 0 else 1)
finish('Loggia')

trim(0, 0, 5.5, .43, .23, ink)
trim(0, .11, 5.5, .065, .29, brass)
trim(0, .39, 5.5, .21, .43, ivory)
trim(0, .6, 5.5, .115, .62, teal)
finish('Cornice')

# Double-sided neon sign. Lettering added in the game, perpendicular to the wall.
for y in (.34, 3.13):
    trim(0, y, .13, .12, .54, brass, sides='tblr')
trim(0, 0, .21, 3.57, 1.15, ink, .43)
for y in (.12, 3.27):
    trim(0, y, .23, .075, 1.18, brass, .41)
trim(0, .19, .082, 3.08, .045, 'ffe2af', 1.58, 'flr')
finish('Blade')

bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', export_yup=True,
    export_materials='NONE', export_normals=True, export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True)
