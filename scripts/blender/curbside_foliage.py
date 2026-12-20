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
LEAF = '133837 235045 3d7447 689947 9cbe59 cedd80'.split()
COOL = '112f3b 12494a 266c58 429557 73b952 b7d974'.split()
FLAME = '512333 912e31 bd3930 dc522b f57837 ffa646'.split()
BLOOM = '35284f 523779 7952bb a77cde d599f0 ffc7ed'.split()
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


def spray(m, anchor, a, reach, height, palette, tone):
    # Projecting shoots break up the outline of each leaf mass. The two
    # shorter lateral leaves fan away from the stem in different planes.
    root = m.vert(anchor)
    for k in (-1, 0, 1):
        ray = a + .76*k
        tip = m.vert(anchor + point(ray, reach*(1-.17*abs(k)), height*(1-.36*abs(k))))
        rim = m.vert(anchor + point(ray+.63, reach*.53, height*.18))
        leaf = (root,tip,rim)
        m.face(leaf, palette[tone+k])
        m.underside(leaf, palette[tone-2])


def shade(name, radius, crown, height, palette, plinth=False):
    m = Model(name)
    if plinth:
        box(m,[(.52,.27,.015,'443b42'),(.52,.27,.12,'514653'),(.60,.35,.47,'928584'),
               (.61,.36,.49,'b6aba0'),(.61,.36,.60,'cfc8b5'),(.54,.29,.60,'f9e9c8'),(.54,.29,.54,'564039')])
        for i in (-1,1):
            m.cloud(V((i*.33,0,.64)),(.31,.36,.29),LEAF,1,4)
            m.cloud(V((i*.41,-.15,.84)),(.16,.16,.14),PINK,1,3)
            for side in (-1,1):
                spray(m,V((i*.36,.26*side,.77)),side*pi/2,.35,-.28,LEAF,3)
    trunk = .133 if plinth else .217
    fork = crown - height*.84
    bottom = .54 if plinth else 0
    m.rings([(0,0,bottom,trunk*1.22),(.035,-.046,bottom+.45,trunk),
             (-.081,.03,fork,trunk*.79),(.065,.07,crown,trunk*.42)],6)
    # A darker, leafy interior peeks through the gaps in the flowering canopy.
    m.cloud(V((0,0,crown)),(radius*.74,radius*.69,height*.79),COOL,0,4)
    for i in range(7):
        a = i*2.39996
        r = radius*(.62 if i<4 else .42)
        z = crown+height*((-.22 if i<4 else .35)+m.rng.uniform(-.17,.17))
        if i<4:
            m.rings([(-.081,.03,fork,trunk*.64),(*point(a,r*.58,fork+.24),trunk*.4),
                     (*point(a,r,z),.036)],3)
        center = point(a,r,z)
        m.cloud(center,(radius*.54,radius*.58,height*.54),palette,i//4,5)
        # Smaller terminal clusters at uneven heights create light gaps
        # under the crown. Violet panicles hang below, sunlit sprays reach up.
        outer = point(a+.37,r*1.185,z+height*(.18 if i%2 else -.12))
        m.cloud(outer,(radius*.31,radius*.34,height*.33),palette,i//4,4)
        if plinth:
            # Bell-shaped flowers at the tips of the flowering sprays.
            base = outer + point(a+.37,.14*radius,-.08*height)
            for angle,drop in ((a+.03,.43),(a+.81,.32)):
                tip = base + point(angle,.17*radius,-drop*height)
                rim = [m.vert(tip + point(angle+j*tau/3,.118,.043*(j-1))) for j in range(3)]
                bud = m.vert(base)
                for j in range(3):
                    m.face((bud,rim[j-1],rim[j]),palette[5-j])
                m.face(rim[::-1],palette[1])
            for angle in (a,a+.84):
                rim = m.vert(outer+point(angle,.32*radius,.05*height))
                petal = (rim,m.vert(base),m.vert(base+point(angle-.29,.26,-.09)))
                m.face(petal,palette[4])
                m.underside(petal,palette[2])
        else:
            spray(m,center+point(a,.26*radius,.21*height),a,.29*radius,.28*height,palette,4)
            spray(m,outer+point(a+.37,.14*radius,-.08*height),a+.37,.19*radius,-.19*height,palette,3)
    m.cloud(point(2,radius*.06,crown+.67*height),(radius*.53,radius*.59,height*.42),palette,1,4)
    m.finish()


shade('tree_round',1.45,3.79,1.3,LEAF)
shade('tree_tall',1.24,3.67,1.83,COOL)
shade('flame_tree',2.72,3.5,1.13,FLAME)
shade('planter',1.18,3.17,.98,BLOOM,True)


def frond(m, i):
    # Low, mature fronds curl toward the pavement. Newer ones stand
    # upright in the centre, opening in successively brighter whorls.
    rng = m.rng
    a = i*2.39996
    young = i >= 6
    radial = point(a,1,0)
    side = point(a+pi/2,1,0)
    bend = rng.uniform(-.33,.33)
    span = rng.uniform(2.63,3.08)*(.75 if young else 1)
    rise = rng.uniform(1.32,1.81) if young else rng.uniform(.89,1.47)
    drop = rng.uniform(-.2,.14) if young else rng.uniform(.64,1.63)

    def stem(t):
        z = 6.11 + 4*t*(1-t)*rise - t*drop
        return V((.55,0,z)) + radial*span*t + side*bend*t*t

    # Opposite pinnae share a section of the central stem (rachis).
    # Each tip sweeps out and down, exposing slivers of sky between
    # the long leaflets. Separate underside paint keeps the crown readable
    # from both the overhead and street cameras.
    steps = [k/8 for k in range(9)]
    spine = [m.vert(stem(t)) for t in steps]
    for sign in (-1,1):
        twist = rng.uniform(.57,.95)
        for k,(start,end) in enumerate(zip(steps,steps[1:])):
            t = (start+end)*.5
            width = sin(t*pi)**.72 * rng.uniform(.54,.68)
            tip = stem(t) + side*sign*width + radial*width*.73 - V((0,0,width*twist))
            face = [spine[k],spine[k+1],m.vert(tip)]
            if 2 <= k <= 5:
                edge = stem(start+.011) + side*sign*width*.75 + radial*width*.51
                face.append(m.vert(edge - V((0,0,width*twist*.73))))
            if sign < 0:
                face.reverse()
            tone = 2 + int(young) + (sign>0) + (k in (2,3,6))
            m.face(face,LEAF[tone])
            m.underside(face,COOL[tone-1])


m = Model('palm')
m.rings([(0,0,0,.345),(.026,-.012,.39,.264),(.16,.06,2.3,.17),
         (.52,.07,4.7,.141),(.55,0,5.77,.19),(.55,0,5.87,.265),(.55,0,6.16,.322)],
        7,['614137','a77851','8c684c'])
for i in range(10):
    frond(m,i)
for i in range(10):
    a = tau*i/10
    base = V((.55,0,6.07))
    skirt = [m.vert(base+point(a+offset,.24,0)) for offset in (-.54,.54)]
    skirt.append(m.vert(base+point(a,.46,m.rng.uniform(-.64,-.33))))
    m.face(skirt,'a77851')
    m.underside(skirt,'614137')
m.finish()

m=Model('potted_plant')
m.rings([(0,0,0,.22),(0,0,.49,.306),(0,0,.54,.338),(0,0,.61,.338)],8,['994732','b45b40','d97952'])
m.blades(V((0,0,.60)),.44,.72,9,COOL)
m.blades(V((0,0,.60)),.43,.28,6,COOL)
m.finish()

m=Model('hedge')
for k in range(4):
    x = -.998+.662*k
    m.cloud(V((x,0,.51)),(.52,.43,.6),COOL,k%2,5)
    spray(m,V((x,.11*(-1)**k,.84)),k*2.4,.27,.31,COOL,4)
m.finish()
for name in ['shrub','shrub_flower']:
    m=Model(name)
    for i in range(4):
        a=i*2.39996
        m.cloud(point(a,.36,.46+i*.05),(.52,.43,.48),LEAF,i//2,5)
        spray(m,point(a,.48,.67+i*.05),a,.25,.24,LEAF,4)
        if name=='shrub_flower':
            m.cloud(point(a,.6,.73+i*.035),(.19,.17,.135),PINK,1,4)
    m.finish()

bpy.ops.export_scene.gltf(filepath=str(OUTPUT),export_format='GLB',export_texcoords=False,
                          export_animations=False,export_cameras=False,export_lights=False,
                          export_yup=True,export_normals=True,export_extras=False)
