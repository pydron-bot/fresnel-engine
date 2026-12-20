"""Original, deterministic streetscape kit for Curbside.

From the repository root:
blender --background --factory-startup --threads 2 --python-exit-code 1 --python scripts/blender/curbside_foliage.py

Each root sits at the existing prop pivot in metres. The runtime flattens
material colours into a single instanced vertex-coloured draw per kind.
"""
from math import cos, sin, pi, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector as V

bpy.ops.wm.read_factory_settings(use_empty=True)
OUTPUT = Path(__file__).resolve().parents[2] / 'examples/public/assets/curbside/canopy.glb'
BARK = '412c32 624037 835640 9c7254'.split()
LEAF = '103a3c 195340 277348 49924b 84b74e b6ce65'.split()
COOL = '123042 124342 196354 2e8759 4eac68 a8ca69'.split()
FLAME = '512333 912e31 bd3930 dc522b f57837 ffa646'.split()
BLOOM = '382d5b 604185 8b56b7 b575d7 dd9ceb ffcaee'.split()
PINK = '66253b 9f3850 ce3d61 ee6671 ff9277 ffd0a1'.split()
materials = {}


def material(paint):
    def linear(value):
        c = int(value, 16) / 255
        return c / 12.92 if c <= .04045 else ((c+.055)/1.055)**2.4

    if paint not in materials:
        mat = bpy.data.materials.new('canopy_' + paint)
        mat.diffuse_color = [linear(paint[i:i+2]) for i in (0, 2, 4)] + [1]
        mat.roughness = .91
        mat.use_backface_culling = True
        surface = mat.node_tree.nodes.get('Principled BSDF')
        surface.inputs['Base Color'].default_value = mat.diffuse_color
        surface.inputs['Roughness'].default_value = mat.roughness
        materials[paint] = mat
    return materials[paint]


def point(angle, radius, z):
    return V((cos(angle) * radius, sin(angle) * radius, z))


class Model:
    def __init__(self, name):
        self.name = name
        self.rng = Random('curbside:' + name)
        self.v = []
        self.f = []
        self.paints = []
        self.palette = []

    def vert(self, v):
        self.v.append(tuple(v))
        return len(self.v)-1

    def face(self, indices, paint):
        if paint not in self.palette:
            self.palette.append(paint)
        self.f.append(indices)
        self.paints.append(self.palette.index(paint))

    def underside(self, vertices, paint):
        # Fresh IDs preserve the reverse winding on export. PropInstancer
        # flattens all submeshes into one single-sided render material.
        self.face([self.vert(self.v[i]) for i in reversed(vertices)], paint)

    def join(self, a, b, paint):
        for i in range(len(a)):
            c = paint if isinstance(paint, str) else paint[i % len(paint)]
            self.face((a[i-1], a[i], b[i], b[i-1]), c)

    def rings(self, path, sides, colors=BARK):
        # Tangent-aligned, tapered cross sections for the branch forks.
        direction = V(path[-1][:3]) - V(path[0][:3])
        u = direction.normalized().orthogonal().normalized()
        v = direction.normalized().cross(u)
        stripes = [self.rng.choice(colors) for _ in range(sides)]
        last = None
        for x, y, z, radius in path:
            row = [self.vert(V((x,y,z))+(u*cos(i*tau/sides)+v*sin(i*tau/sides))*radius) for i in range(sides)]
            if last is not None:
                self.join(last, row, stripes)
            else:
                self.face(row[::-1], colors[0])
            last = row
        self.face(last, colors[-1])

    def cloud(self, c, radii, palette, shift=0, n=6):
        # Two staggered, irregular whorls instead of repeating ball primitives.
        rng = self.rng
        x,y,z = radii
        angle = rng.random()*tau
        bottom = self.vert(c + V((0,0,-z*.86)))
        top = self.vert(c + V((x*.1,y*.09,z)))
        low, high = [], []
        for i in range(n):
            a = angle + tau*i/n
            r = rng.uniform(.77,1.1)
            low.append(self.vert(c + V((cos(a)*x*r,sin(a)*y*r,-z*rng.uniform(.13,.52)))))
            a += pi/n
            high.append(self.vert(c + V((cos(a)*x*.82,sin(a)*y*.82,z*rng.uniform(.29,.76)))))
        for i in range(n):
            k = min(2, max(0, shift + rng.choice([0,0,1])))
            self.face((bottom,low[i],low[i-1]),palette[k])
            self.face((low[i-1],low[i],high[i-1]),palette[k+1])
            self.face((low[i],high[i],high[i-1]),palette[k+2])
            self.face((high[i-1],high[i],top),palette[k+3])

    def blades(self, c, radius, height, count, palette=LEAF):
        for i in range(count):
            a = tau*i/count
            size = self.rng.uniform(.65,1.1)
            axis = point(a,radius*size,0)
            side = point(a+pi/2, radius*.19,0)
            crease = c + axis*.48 + V((0,0,height*.77))
            start = self.vert(c)
            end = self.vert(c + axis + V((0,0,height*size)))
            left = self.vert(crease-side)
            right = self.vert(crease+side)
            middle = self.vert(crease + V((0,0,.1*height)))
            for k,tri in enumerate([(start,right,middle),(right,end,middle),(middle,end,left),(start,middle,left)]):
                self.face(tri,palette[(k+1+i%2)])
                self.underside(tri,palette[i%2])

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v, [], self.f)
        for col in self.palette:
            mesh.materials.append(material(col))
        for poly,paint in zip(mesh.polygons,self.paints):
            poly.material_index = paint
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        mesh.calc_loop_triangles()
        print(self.name, len(mesh.loop_triangles), 'triangles')


def box(m, dims):
    last = None
    for w,d,h,paint in dims:
        row = [m.vert((sx*w,sy*d,h)) for sx,sy in ((-1,-1),(1,-1),(1,1),(-1,1))]
        if last:
            m.join(last,row,paint)
        else:
            m.face(row[::-1],paint)
        last=row
    m.face(last,'45312b')


def shade(name, radius, crown, height, palette, plinth=False):
    m = Model(name)
    z0 = .59 if plinth else 0
    if plinth:
        box(m,[(.52,.27,.015,'443b42'),(.52,.27,.12,'514653'),(.60,.35,.47,'928584'),
               (.61,.36,.49,'b6aba0'),(.61,.36,.60,'cfc8b5'),(.54,.29,.60,'f9e9c8'),(.54,.29,.54,'564039')])
        for i in (-1,1):
            m.cloud(V((i*.33,0,.64)),(.31,.32,.25),LEAF,1,5)
            m.cloud(V((i*.41,-.15,.84)),(.16,.16,.14),PINK,1,4)
    trunk = .133 if plinth else .217
    fork = crown - height*.84
    m.rings([(0,0,z0,trunk*1.22),(.035,-.046,z0+.45,trunk),
             (-.081,.03,fork,trunk*.79),(.065,.07,crown,trunk*.42)],7)
    m.cloud(V((0,0,crown)),(radius*.77,radius*.69,height*.87),COOL,0,7)
    for i in range(7):
        a = i*2.39996
        r = radius*(.64 if i<4 else .42)
        z = crown+height*((-.22 if i<4 else .35)+m.rng.uniform(-.1,.1))
        if i<4:
            m.rings([(-.081,.03,fork,trunk*.5),(*point(a,r*.58,fork+.24),trunk*.4),
                     (*point(a,r,z),.036)],4)
        m.cloud(point(a,r,z),(radius*.54,radius*.58,height*.54),palette,i//4,6)
        m.cloud(point(a+.37,r*1.34,z+height*.12),(radius*.28,radius*.33,height*.34),palette,i//4,4)
    m.cloud(point(2,radius*.06,crown+.67*height),(radius*.53,radius*.59,height*.42),palette,1,6)
    m.finish()


shade('tree_round',1.45,3.79,1.3,LEAF)
shade('tree_tall',1.24,3.67,1.83,COOL)
shade('flame_tree',2.72,3.5,1.13,FLAME)
shade('planter',1.18,3.17,.98,BLOOM,True)

m=Model('palm')
m.rings([(0,0,0,.345),(.026,-.012,.39,.264),(.16,.06,2.3,.17),
         (.52,.07,4.7,.141),(.55,0,5.95,.21),(.55,0,6.16,.322)],7,['614137','a77851','8c684c'])
for i in range(10):
    a=i*2.39996
    length=m.rng.uniform(2.63,3.2)*(1 if i<6 else .76)
    rise=1.05 if i<6 else 1.92
    radial=point(a,1,0)
    width=point(a+pi/2,.43,0)
    def stem(t):
        return V((.55,0,6.18))+radial*t*length+V((0,0,4*t*rise*(1-t)-t*(1.05 if i<6 else .32)))
    # Folded tropical fronds with lobed edges. Keep both sides visible under the tree.
    mid=[m.vert(stem(k/6)) for k in range(7)]
    for s in [-1,1]:
        side=[mid[0]]
        for k in range(1,6):
            edge=sin(k*pi/6)*(1 if k%2 else .72)
            side.append(m.vert(stem(k/6)+width*(s*edge)+V((0,0,-.23*edge))+radial*.146))
        side.append(mid[-1])
        for k in range(6):
            face=[mid[k],mid[k+1],side[k+1],side[k]]
            if k==0: face.pop()
            if k==5: face.pop(2)
            if s<0: face.reverse()
            m.face(face,LEAF[(2 if i<6 else 3)+(s>0)+(k%2)])
            m.underside(face,COOL[(1 if i<6 else 2)+(s>0)+(k%2)])
m.finish()

m=Model('potted_plant')
m.rings([(0,0,0,.22),(0,0,.49,.306),(0,0,.54,.338),(0,0,.61,.338)],8,['994732','b45b40','d97952'])
m.blades(V((0,0,.60)),.44,.72,9,COOL)
m.finish()

m=Model('hedge')
for k in range(4):
    m.cloud(V((-.998+.662*k,0,.51)),(.52,.43,.6),COOL,k%2,5)
m.finish()
for name in ['shrub','shrub_flower']:
    m=Model(name)
    for i in range(4):
        a=i*2.39996
        m.cloud(point(a,.36,.46+i*.05),(.52,.43,.48),LEAF,i//2,5)
        if name=='shrub_flower':
            m.cloud(point(a,.6,.73+i*.035),(.19,.17,.135),PINK,1,4)
    m.finish()

bpy.ops.export_scene.gltf(filepath=str(OUTPUT),export_format='GLB',export_texcoords=False,
                          export_animations=False,export_cameras=False,export_lights=False,
                          export_yup=True,export_normals=True,export_extras=False)
