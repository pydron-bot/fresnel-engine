"""Roadside municipal art, cut timber, enamel and stone. Bake with npm run blender:curbside."""
from math import cos, sin, tau
from pathlib import Path
from random import Random
import bpy
from mathutils import Vector as V

bpy.ops.wm.read_factory_settings(use_empty=True)
target = Path(__file__).resolve().parents[2] / 'examples/public/assets/curbside/landmarks.glb'
verts, faces, paints = [], [], []
ink, gold, ivory, lamp = '192331', 'e79a47', 'ffdb98', 'fffcda'


def face(points, color, shade=1):
    faces.append(list(range(len(verts), len(verts)+len(points))))
    verts.extend((x, -z, y) for x, y, z in points)
    paints.append(tuple(int(color[i:i+2], 16)*shade/255 for i in (0,2,4))+(1,))


def finish(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    attr = mesh.color_attributes.new(name='Pigment', type='BYTE_COLOR', domain='CORNER')
    for poly, color in zip(mesh.polygons, paints, strict=True):
        for i in poly.loop_indices:
            attr.data[i].color_srgb = color
    bpy.context.scene.collection.objects.link(bpy.data.objects.new(name, mesh))
    print(name, 'triangles', sum(len(f)-2 for f in faces))
    verts.clear()
    faces.clear()
    paints.clear()


def beam(a, b, radius, color, n=4, end=None):
    a, b = V(a), V(b)
    axis = (b-a).normalized()
    u = V((0,0,1))
    v = axis.cross(u)
    def loop(base, size):
        return [base+(u*cos(tau*(i+.5)/n)+v*sin(tau*(i+.5)/n))*size for i in range(n)]
    lower, upper = loop(a,radius), loop(b,radius if end is None else end)
    face(lower[::-1], color, .6)
    face(upper, color)
    for j in range(n):
        face([lower[j-1], lower[j], upper[j], upper[j-1]], color, 1 if j%2 else .84)


def slat(x,y,z,w,h,d,paint):
    a,b=x-w/2,x+w/2
    l,r=z-d/2,z+d/2
    m,n=y-h/2,y+h/2
    face([(a,m,r),(b,m,r),(b,n,r),(a,n,r)],paint)
    face([(b,m,l),(a,m,l),(a,n,l),(b,n,l)],paint)
    face([(a,n,r),(b,n,r),(b,n,l),(a,n,l)],paint)
    face([(a,m,l),(b,m,l),(b,m,r),(a,m,r)],paint,.6)
    for p,s,t in [(a,l,r),(b,r,l)]:
        face([(p,m,s),(p,m,t),(p,n,t),(p,n,s)],paint,.77)


def crest(points,color):
    for s in (1,-1):
        tri = [(x,y,z*s) for x,y,z in points]
        face(tri if s==1 else tri[::-1],color)


# Each span fits an existing road. Ground support is outside even the outer lane.
for kind, half, trim, base in [('City',8.74,'57edff','273b52'), ('Lake',12.74,'ff6654','35686e'),
                              ('Ridge',8.74,'ee9534','77422f'), ('Key',12.74,'ff7295','0f7976')]:
    for s in (-1,1):
        x=s*half
        stone = '51454a' if kind in ('Ridge','Lake') else '395068'
        slat(x,.49,0,.84,.98,.84,stone)
        for h in (.12,.94):
            slat(x,h,0,.93,.15,.93,ink)
        slat(x,1.06,0,.79,.09,.79,trim)
        beam((x,1,0),(x,7.5,0),.36,base,8,.27)
        for h in (1.35,4.85,6.55,7.29):
            slat(x,h,0,.64,.14,.64,gold if kind=='City' else ink)
        # Lantern and weather cap.
        slat(x,7.76,0,.41,.6,.41,lamp)
        slat(x,8.1,0,.78,.12,.78,stone)
        beam((x,8.16,0),(x,8.48,0),.50,base,4,.014)
        if kind=='City':
            for side in (-1,1):
                slat(x,3.06,side*.338,.096,3.19,.057,trim)
            for j in range(3):
                width=2.55-j*.66
                slat(x-s*width/2,5.99-j*.26,0,width,.19,.39,trim if j!=1 else gold)
                slat(x-s*(.65+.59*j),7.38-.21*j,0,.15,1.06-.19*j,.24,gold)
        elif kind in ('Lake','Ridge'):
            beam((x,4.8,0),(x-s*2.25,6.53,0),.2,base)
            beam((x,5.42,0),(x-s*1.46,6.5,0),.076,trim)
        else:
            for j in range(5):
                a=x-s*(.55+j*.307)
                drop=1.16-.17*j
                beam((a,6.48,0),(a,6.48-drop,0),.038,ink)
                slat(a,6.46-drop,0,.19,.32,.19,(trim,lamp,'65e3d5')[j%3])
        if half > 10:
            # Suspension cords over the wide palm boulevards.
            beam((x,7.36,0),(4.36*s,6.62,0),.047,ink)
            for station in (.25,.5,.75):
                anchor = x*(1-station)+4.36*s*station
                beam((anchor,6.60,0),(anchor,7.36-.74*station,0),.04,ivory,3)
    slat(0,6.45,0,2*half+.94,.30,.44,base)
    slat(0,6.61,0,2*half+1.12,.069,.49,gold)
    slat(0,6.96,0,8.6,1.66,.51,ink)
    for h in (6.12,7.8):
        slat(0,h,0,8.76,.096,.57,trim)
    if kind=='Ridge':
        # Sawn peaks and snow lines under the ridge beam.
        for x,h,w in [(-2,8.87,1.93),(1.95,8.78,1.92),(0,9.76,2.33)]:
            crest([(x-w,7.8,.11),(x+w,7.8,.11),(x,h,.11)],'37596a')
            crest([(x-w*.46,7.8+(h-7.8)*.54,.12),(x,7.8+(h-7.8)*.68,.12),
                   (x+w*.46,7.8+(h-7.8)*.54,.12),(x,h,.12)],'f7efdd')
    elif kind=='Lake':
        # Leaping trout and spray.
        crest([(-1.62,8.26,.03),(-.38,7.86,.03),(.45,8.06,.03),(1.52,8.71,.03),
               (.32,8.97,.03),(-.61,8.81,.03)],'46c7a7')
        crest([(-2.35,7.86,.03),(-1.4,8.29,.03),(-2.27,8.98,.03)],trim)
        crest([(-.95,8.41,.07),(.24,8.19,.07),(1.27,8.57,.07)],ivory)
        slat(.82,8.71,0,.15,.14,.16,ink)
        for s in (-1,1):
            beam((2.59*s,7.82,0),(3.04*s,8.43,0),.10,trim)
            beam((3.09*s,7.82,0),(3.65*s,8.16,0),.067,ivory)
    elif kind=='City':
        for j in range(-4,5):
            h=(.5,.69,.91,.62,1.89,1.38,.73,.91,.52)[j+4]
            x=j*.59
            slat(x,7.84+h*.5,0,.49,h,.29,base)
            slat(x,7.86+h*.5,0,.085,h,.32,trim if j%2 else gold)
    else:
        for i in range(3):
            y=7.8+i*.27
            slat(0,y+.11,0,3.83-.29*i,.19,.22,trim)
        crest([(-1.54,8.61,.1),(1.54,8.61,.1),(1.11,9.14,.1),(.61,9.42,.1),
               (0,9.5,.1),(-.61,9.42,.1),(-1.11,9.14,.1)],gold)
        for s in (-1,1):
            for j in range(3):
                x=s*(2.73+.47*j)
                beam((x,7.83,0),(x+s*.53,8.52-.18*j,0),.091,trim)
    finish(kind)

# Hand-cut grasses, river stones and blooms. The footprint lies within a radius of 0.95 m.
rng=Random(341)
for kind,colors,bloom in [('Rushes',('639658','8aaa4d','849557'),'eac977'),
                           ('Yucca',('2e785a','418951','5ea755'),'ff7853'),
                           ('Heath',('2e5543','698e48','528260'),'dba3e9')]:
    for i in range(13):
        theta=i*2.4
        dx,dz=cos(theta),sin(theta)
        r=rng.uniform(.37,.88)
        h=(.92-r)*.8+rng.uniform(.15,.52)
        k=.042 if kind=='Rushes' else .124
        a=(r*dx*.18,0,r*dz*.18)
        l=(r*dx*.46+k*dz,h*.72,r*dz*.46-k*dx)
        w=(r*dx*.46-k*dz,h*.72,r*dz*.46+k*dx)
        b=(r*dx,h,r*dz)
        face([a,l,b],colors[i%3])
        face([a,b,w],colors[(i+1)%3])
    for j in range(3):
        x,z=.29*cos(j*2.1),.29*sin(j*2.1)
        h=rng.uniform(.53,.94)
        beam((x,0,z),(x,h,z),.017,colors[0],3)
        beam((x,h-.1,z),(x,h+.105,z),.041 if kind=='Rushes' else .094,bloom,4,.034)
    if kind!='Yucca':
        for x,z,r in [(.44,.27,.28),(.21,.43,.18),(-.38,-.49,.22)]:
            beam((x,-.026,z),(x,r*.78,z),r,'88827f',5,r*.58)
    finish(kind)

bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', export_yup=True,
    export_materials='NONE', export_normals=True, export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True)
