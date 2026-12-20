"""Rebuild the Curbside street cars with Blender's bundled glTF exporter.

blender --background --factory-startup --threads 2 --python scripts/blender/curbside_vehicles.py

Coordinates below are game metres (+Y up, +Z bonnet). The shell is built as
successive cross sections over open wheel arches. Each wheel's origin is its hub.
All surface names are part of VehicleGlbLibrary's paint / lamp / steering ABI.
"""

import math
from pathlib import Path

import bpy
from mathutils import Vector

OUT = Path(__file__).resolve().parents[2] / 'examples/public/assets/curbside/coachwork.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
palette = {
    'paint': '16ADAC', 'trim': '161A25', 'tyre': '12131A', 'glass': '142439',
    'headlight': 'DAF8FF', 'taillight': 'FB1432', 'steel': '8894A5', 'rim': 'D0DAE4',
    'grille': '060916', 'slate': '2D3648', 'red': '9E0927', 'amber': 'F9902B',
    'plate': 'FFCD68', 'siren_blue': '1481FF', 'siren_red': 'FF1638',
}
mats = {}
for name, color in palette.items():
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*[pow(int(color[i:i + 2], 16) / 255, 2.2) for i in (0, 2, 4)], 1)
    mat.metallic = .6 if name in ('steel', 'glass', 'rim') else .2
    mat.roughness = .25 if name != 'tyre' else .9
    mat.use_backface_culling = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = mat.diffuse_color
    bsdf.inputs['Metallic'].default_value = mat.metallic
    bsdf.inputs['Roughness'].default_value = mat.roughness
    mats[name] = mat


# Side views in the existing vehicle_decals.png atlas. Each tuple is
# (left centre U, right centre U, road-level V), in the original GLB's UV space.
DECALS = {
    'sports': (.516914, .659492, .168958),
    'sedan': (.138008, .280586, .278880),
    'muscle': (.077852, .232637, .170625),
    'police': (.073164, .218672, .224193),
}


def blender(v):
    return v[0], -v[2], v[1]


class Form:
    """Keep coincident panel edges welded and give thin details consistent winding."""

    def __init__(self):
        self.points = {}
        self.faces = []
        self.colors = []

    def face(self, material, points, outward):
        points = [tuple(round(x, 6) for x in p) for p in points]
        if len(set(points)) < 3:
            return
        normal = sum((Vector(a).cross(Vector(b)) for a, b in
                      zip(points, points[1:] + points[:1])), Vector())
        if normal.dot(Vector(outward)) < 0:
            points.reverse()
        self.faces.append([self.points.setdefault(p, len(self.points)) for p in points])
        self.colors.append(material)

    def strip(self, mat, a, b, outward):
        for i in range(len(a) - 1):
            self.face(mat, [a[i], a[i + 1], b[i + 1], b[i]], outward)

    def box(self, mat, x, y, z, w, h, d):
        center = Vector((x, y, z))
        axes = [Vector((w / 2, 0, 0)), Vector((0, h / 2, 0)), Vector((0, 0, d / 2))]
        for k, axis in enumerate(axes):
            u, v = axes[(k + 1) % 3], axes[(k + 2) % 3]
            for s in (-1, 1):
                c = center + axis * s
                self.face(mat, [c - u - v, c + u - v, c + u + v, c - u + v], axis * s)

    def panel(self, mat, z, xy, side=1):
        self.face(mat, [(side * x, y, z) for x, y in xy], (0, 0, z))

    def mesh(self, name, parent, pivot=(0, 0, 0)):
        data = bpy.data.meshes.new(name)
        data.from_pydata([blender(v) for v in self.points], [], self.faces)
        names = list(dict.fromkeys(self.colors))
        for n in names:
            data.materials.append(mats[n])
        for polygon, color in zip(data.polygons, self.colors):
            polygon.material_index = names.index(color)
        if data.validate():
            raise ValueError('Invalid geometry in ' + name)
        data.update()
        if name.endswith('_shell'):
            parent['decals'] = 1
            left, right, floor = DECALS[parent.name]
            uv = data.uv_layers.new().data
            for face, color in zip(data.polygons, self.colors):
                # Restrict livery to the side panels. Other paint retains the
                # negative U sentinel used by carShading.ts.
                door = color == 'paint' and abs(face.normal.x) > .8 and face.center.z < .86
                for idx in face.loop_indices:
                    x, neg_z, y = data.vertices[data.loops[idx].vertex_index].co
                    if door:
                        u = left + neg_z / 32 if x > 0 else right - neg_z / 32
                        uv[idx].uv = u, 1 - floor + y / 24
                    else:
                        uv[idx].uv = -1, 1
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.parent = parent
        obj.location = blender(pivot)
        return obj


def ring(radius, n):
    return [(radius * math.cos(i * math.tau / n), radius * math.sin(i * math.tau / n))
            for i in range(n)]


def wheel(side, radius, gt):
    wheel = Form()
    n = 16 if gt else 12

    def band(r, x):
        return [(side * x, y, z) for y, z in ring(r * radius, n)]

    def tube(mat, a, b, radial=True):
        for i in range(n):
            j = (i + 1) % n
            wheel.face(mat, [a[i], a[j], b[j], b[i]], (0, *a[i][1:]) if radial else (side, 0, 0))

    # Square tread with chamfered outer shoulder, then a polished machined rim.
    tube('tyre', band(1, -.115), band(1, .092))
    tube('tyre', band(1, .092), band(.93, .124))
    tube('tyre', band(.93, .124), band(.70, .126), False)
    tube('rim', band(.70, .126), band(.62, .127), False)
    wheel.face('slate', band(.62, .124), (side, 0, 0))
    spokes = 7 if gt else 5
    for i in range(spokes):
        phi = i * math.tau / spokes
        spoke = [(side * .129, r * radius * math.sin(phi + a), r * radius * math.cos(phi + a))
                 for r, a in ((.09, -.39), (.63, .04), (.63, .25), (.09, .48))]
        wheel.face('steel' if gt else 'rim', spoke, (side, 0, 0))
    wheel.face('trim', band(.20, .130), (side, 0, 0))
    wheel.face('rim', band(.10, .131), (side, 0, 0))
    wheel.face('tyre', band(1, -.115), (-side, 0, 0))
    return wheel


def make_car(model, width, length, axle, tyre, belt, roof, canopy):
    group = bpy.data.objects.new(model, None)
    scene.collection.objects.link(group)
    gt, muscle = model == 'sports', model == 'muscle'
    shell = Form()
    low = .205 if gt else .25
    flare = tyre + .056
    # Taper the nose and tail, bow the wings and let the waist draw in at the doors.
    def width_at(z):
        taper = max(0, abs(z) - length + .35) / .35
        return width - .043 * (1 - min(1, abs(z) / axle)) - .11 * taper ** 1.8

    def crown(z):
        end = max(0, z - axle + .17) / (length - axle + .17)
        return belt - end * end * (.152 if gt else .085)

    for s in (-1, 1):
        side = (s, 0, 0)
        outline = [(-length, low + .10), (-length + .14, low + .02)]
        for hub in (-axle, axle):
            arch = [(hub - flare * math.cos(i * math.pi / 8), tyre + flare * math.sin(i * math.pi / 8))
                    for i in range(9)]
            outline += [(hub - flare - .02, low)] + arch + [(hub + flare + .02, low)]
            # A recessed black wheelhouse hides the inner tread under steering lock.
            opening = [(s * (width_at(z) - .013), y, z) for z, y in arch]
            inner = [(s * (width - .32), y, z) for z, y in arch]
            shell.strip('tyre', opening, inner, (0, -1, 0))
            shell.face('grille', inner, side)
        outline += [(length - .14, low + .02), (length, low + .065)]
        last = None
        for z, y in outline:
            w, h = width_at(z), crown(z)
            shoulder = h - (.074 if gt else .085)
            # A crisp secondary shoulder produces a long specular line on turns.
            section = [(s * (w - .013), y, z), (s * w, shoulder, z),
                       (s * (w - .052), h - .027, z), (s * w * .8, h, z), (0, h + .018, z)]
            if last:
                for k in range(4):
                    shell.face('paint', [last[k], last[k+1], section[k+1], section[k]],
                               side if k == 0 else (s, 1, 0))
            last = section
            if abs(z) == length:
                shell.face('paint', section + [(0, y, z)], (0, 0, z))
        # Low sill and door shut-lines.
        shell.box('trim', s * (width - .069), low + .014, 0, .088, .072, 2 * (axle - flare))
        for z in ([-.76, .04, .79] if model in ('sedan', 'police') else [-.78, .65]):
            edge = [(s * (width_at(z) - off), y, z) for off, y in
                    ((.006, low + .055), (-.006, belt - .08), (.045, belt - .02))]
            shell.strip('trim', edge, [(x, y, z + .012) for x, y, z in edge], side)
            if z < .3:
                shell.box('trim', s * width_at(z), belt - .115, z + .16, .024, .03, .16)
        # Sculpted cooling intake ahead of the sports car's rear wheel.
        if gt:
            for material, inset in [('slate', 0), ('grille', .035)]:
                shell.face(material, [(s * (width_at(z) + .008 + inset * .2), y, z)
                                      for z, y in ((-.91 + inset,.31 + inset),(-.8 + inset,.663 - inset),
                                                   (-.43 - inset,.62 - inset),(-.705,.46))], side)
        # Mirrors in a narrow black cradle with a paint cap.
        mirror_z = canopy[2] + .24
        shell.box('trim', s * (width - .09), belt + .079, mirror_z, .23, .041, .068)
        shell.box('paint', s * (width + .021), belt + .137, mirror_z, .148, .092, .114)
        shell.box('glass', s * (width + .021), belt + .136, mirror_z - .059, .12, .064, .006)
    shell.box('trim', 0, low, 0, (width - .31) * 2, .052, length * 1.82)
    # Framed greenhouse, divided side glass and C-pillars.
    back, rear, front, hood = canopy
    for s in (-1, 1):
        line = (s, 0, 0)
        def sidepoint(z, t, pad=0):
            return (s * (width * .834 - t * .152 + pad), belt + t * (roof - belt), z)
        corners = [sidepoint(back, 0), sidepoint(rear, 1), sidepoint(front, 1), sidepoint(hood, 0)]
        shell.face('paint', corners, line)
        inner = [(back + (.41 if gt else .22), .093), (rear + .088,.92),
                 (front - .025, .92), (hood - .125, .093)]
        shell.face('trim', [sidepoint(z,t,.006) for z,t in inner], line)
        post = -.41 if gt else -.19
        for a,b,c,d in ((inner[0][0]+.054, inner[1][0]+.027, post-.07, post-.12),
                        (post-.037,post+.0,inner[2][0]-.022,inner[3][0]-.056)):
            shell.face('glass', [sidepoint(z,t,.011) for z,t in ((a,.159),(b,.862),(c,.862),(d,.159))], line)
        shell.strip('paint', [corners[1],corners[2]], [(0,roof+.03,rear),(0,roof+.03,front)], (0,1,0))
        for z0,z1,direction,frame in ((back,rear,-1,.13),(hood,front,1,.056)):
            def canopyline(t):
                z=z0+(z1-z0)*t
                x,y,_=sidepoint(z,t)
                return [(x,y,z),(x-frame*s,y+.008,z),(0,y+.018+.012*t,z)]
            for t0,t1,mat in [(0,.075,'trim'),(.075,.94,'glass'),(.94,1,'trim')]:
                a,b=canopyline(t0),canopyline(t1)
                shell.strip('paint', a[:2], b[:2], (0,1,direction))
                shell.strip(mat, a[1:], b[1:], (0,1,direction))
    # Projector lenses and a black lower splitter.
    z = length
    y = crown(z) - .112
    shell.panel('grille',z+.007,[(-.63,low+.08),(.63,low+.08),(.48,y-.083),(-.48,y-.083)])
    shell.box('trim',0,low+.052,z-.035,1.78,.055,.146)
    for s in (-1,1):
        shell.panel('trim',z+.011,[(.246,y-.043),(.765,y-.078),(.845,y+.046),(.309,y+.044)],s)
        shell.panel('headlight',z+.018,[(.333,y-.001),(.773,y-.031),(.791,y+.026),(.302,y+.028)],s)
        shell.box('amber',s*.816,y+.008,z+.016,.032,.047,.011)
        shell.panel('trim',z+.016,[(.608,low+.091),(.811,low+.099),(.798,y-.089),(.551,y-.079)],s)
        shell.box('slate',s*.296,low+.133,z+.013,.32,.024,.02)
        if gt or muscle:
            shell.face('trim',[(s*x,crown(a)+.025,a) for x,a in
                               ((.15,hood+.10),(.48,hood+.15),(.39,axle+.18),(.22,axle+.18))],(0,1,0))
    # A recessed tail panel, inset signature lights, plate recess and split diffuser.
    z = -length
    y = belt - .143
    shell.panel('trim',z-.006,[(-.852,y+.078),(.852,y+.078),(.779,y-.105),(-.779,y-.105)])
    shell.panel('grille',z-.009,[(-.812,y+.052),(.812,y+.052),(.75,y-.084),(-.75,y-.084)])
    shell.panel('trim',z-.013,[(-.858,low+.09),(-.474,y-.164),(.474,y-.164),(.858,low+.09),
                                    (.825,low-.007),(-.825,low-.007)])
    shell.box('slate',0,low+.02,z-.015,1.71,.041,.115)
    shell.box('grille',0,y-.157,z-.019,.394,.152,.05)
    shell.box('plate',0,y-.154,z-.047,.315,.087,.011)
    for i in (-2,-1,0,1,2):
        shell.box('trim',i*.043,y-.152,z-.054,.022,.04,.005)
    for s in (-1,1):
        # Two facets form a polished arrow in the centre of the rear light band.
        shell.panel('rim',z-.018,[(0,y-.04),(.01,y+.004),(.094,y+.027),(.052,y-.02)],s)
        if gt:
            shell.panel('red',z-.016,[(.19,y+.046),(.804,y+.046),(.748,y-.069),(.271,y-.067)],s)
            shell.panel('taillight',z-.022,[(.232,y+.008),(.721,y+.01),(.679,y-.035),
                    (.531,y-.035),(.55,y-.059),(.713,y-.058),(.779,y+.033),(.217,y+.033)],s)
            shell.panel('taillight',z-.022,[(.262,y-.057),(.501,y-.057),(.48,y-.034),(.284,y-.034)],s)
        elif muscle:
            for x in (.395,.532,.669):
                shell.panel('taillight',z-.018,[(x-.04,y-.075),(x+.039,y-.075),(x+.071,y+.037),(x-.013,y+.037)],s)
        else:
            shell.panel('taillight',z-.018,[(.373,y+.026),(.782,y+.026),(.733,y-.065),(.474,y-.065)],s)
            shell.box('rim',s*.435,y-.014,z-.021,.064,.053,.009)
        shell.box('red',s*.778,low+.146,z-.019,.112,.032,.021)
        exhaust_x=.622*s
        pipe=[(exhaust_x+dx,low+.106+dy,z-.074) for dx,dy in ring(.073,12)]
        bore=[(exhaust_x+dx,low+.106+dy,z-.075) for dx,dy in ring(.052,12)]
        shell.face('grille',bore,(0,0,-1))
        shell.strip('steel',pipe+[pipe[0]],bore+[bore[0]],(0,0,-1))
        for i,p in enumerate(pipe):
            q=pipe[(i+1)%len(pipe)]
            shell.face('slate',[p,q,(q[0],q[1],z+.03),(p[0],p[1],z+.03)],
                       (p[0]-exhaust_x,p[1]-low-.106,0))
        if gt:
            for x in (.105,.218,.335):
                shell.box('grille',s*x,low+.035,z-.032,.026,.121,.20)
    if gt:
        # Floating aerofoil, sculpted endplates and twin swan-neck supports.
        for s in (-1,1):
            shell.box('trim',s*.555,belt+.074,z+.215,.06,.174,.103)
            shell.box('paint',s*.897,belt+.177,z+.185,.027,.113,.263)
        shell.box('trim',0,belt+.163,z+.188,1.794,.048,.217)
        shell.box('paint',0,belt+.183,z+.087,1.794,.03,.026)
        for i in range(4):
            shell.box('trim',0,belt+.089+.055*i,back+.131+.104*i,1.123,.018,.065)
    elif muscle:
        shell.box('trim',0,belt+.041,z+.085,1.67,.066,.15)
        for s in (-1,1):
            shell.face('trim',[(s*x,crown(a)+.026,a) for x,a in
                               ((.05,hood),(.225,hood),(.225,length-.10),(.05,length-.10))],(0,1,0))
    if model == 'police':
        # Low-profile LED light bar with a white core and a push bumper.
        shell.box('trim', 0, roof + .055, .06, 1.22, .047, .206)
        shell.box('rim', 0, roof + .115, .06, .136, .079, .177)
        for s, lamp in [(-1, 'siren_red'), (1, 'siren_blue')]:
            shell.box(lamp, s * .331, roof + .115, .06, .508, .079, .184)
            shell.box('trim', s * .406, roof + .026, .06, .12, .04, .138)
            shell.box('trim', s * .4, .615, length + .054, .061, .514, .147)
        shell.box('trim', 0, .623, length + .109, 1.027, .058, .073)
    shell.mesh(model+'_shell',group)
    for s,lr in ((1,'L'),(-1,'R')):
        tyre_mesh = wheel(s, tyre, gt)
        # Front and rear share mesh data, retaining independent steering pivots.
        front = tyre_mesh.mesh(model + '_wheel_F' + lr, group, (s*(width-.118), tyre, axle))
        rear = front.copy()
        rear.name = model + '_wheel_R' + lr
        rear.location = blender((s*(width-.118), tyre, -axle))
        scene.collection.objects.link(rear)


make_car('sports',.975,2.20,1.30,.31,.826,1.213,(-1.64,-.79,.165,1.016))
make_car('sedan',.95,2.25,1.35,.34,.938,1.415,(-1.36,-.85,.341,1.035))
make_car('muscle',.975,2.40,1.42,.35,.917,1.34,(-1.63,-.861,.138,.847))
make_car('police',.95,2.25,1.375,.34,.938,1.415,(-1.36,-.85,.341,1.035))
bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', export_yup=True,
                          export_animations=False, export_texcoords=True, export_extras=True, export_normals=True,
                          export_materials='EXPORT', export_cameras=False, export_lights=False)
