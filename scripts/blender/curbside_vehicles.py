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

# Preserve each specialist vehicle's bespoke equipment, seat anchors, flashing
# lights and the original campaign liveries. Rebuild their cabs and running
# gear below. A rebuild always starts with the unmodified reference GLB.
CABINS = {
    # Half width, belt, roof, back, front of the window frame.
    'ambulance': (1.08, 1.70, 2.41, 1.10, 2.90),
    'firetruck': (1.25, 1.85, 2.62, 2.00, 4.48),
    'garbage_truck': (1.25, 1.80, 2.54, 2.00, 4.18),
    'ice_cream_van': (1.05, 1.53, 2.16, 1.10, 2.58),
    'snowplough': (1.25, 1.80, 2.54, 1.60, 3.68),
    'tow_truck': (1.10, 1.75, 2.46, 1.05, 3.03),
    'swat': (1.10, 1.67, 2.36, 1.30, 2.88),
    'logging_truck': (1.25, 2.08, 3.10, 3.10, 5.00),
    'rv': (1.05, 1.30, 2.20, 2.10, 3.20),
    'bus': (1.27, 1.46, 3.00, -5.98, 6.00),
}
RIDES = ('atv', 'cop_bike', 'scooter', 'snowmobile')
bpy.ops.import_scene.gltf(filepath=str(OUT.with_name('vehicles.glb')))
for group in [obj for obj in scene.objects if obj.parent is None]:
    if group.name not in CABINS and group.name not in RIDES:
        for part in list(group.children):
            bpy.data.objects.remove(part, do_unlink=True)
        bpy.data.objects.remove(group, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')

palette = {
    'paint': '16ADAC', 'trim': '161A25', 'tyre': '12131A', 'glass': '192D47',
    'headlight': 'DAF8FF', 'taillight': 'FB1432', 'steel': '8894A5', 'rim': 'D0DAE4',
    'grille': '060916', 'slate': '2D3648', 'red': '9E0927', 'amber': 'F9902B',
    'tint': '304862', 'leather': '49607A', 'graphite': '6E7C91', 'stitch': 'C84346',
    'dial': '45D4E2', 'walnut': '7B432F', 'oak': 'DC9F60', 'plate': 'FFCD68', 'siren_blue': '1481FF', 'siren_red': 'FF1638',
}
mats = {}
for name, color in palette.items():
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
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
    'limo': (.532930, .750215, .224193),
    'van': (.796113, .077852, .830391),
    'compact': (.885957, .062227, .336641),
    'sports': (.516914, .659492, .168958),
    'sedan': (.138008, .280586, .278880),
    'muscle': (.077852, .232637, .170625),
    'police': (.073164, .218672, .224193),
    'pickup': (.079414, .237617, .533880),
    'police_suv': (.317207, .475410, .674505),
    'taxi': (.557539, .703047, .278880),
    'wagon': (.674238, .835371, .337474),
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

    def badge(self, color, x, y, z, w, h, direction):
        self.face(color, [(x + dx*w, y + dy*h, z) for dx, dy in
                          ((-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5))], (0,0,direction))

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
        if name.endswith('_livery'):
            # Only the flank panels need UVs. The importer uses its no-decal
            # sentinel for the rest, saving two floats on every other vertex.
            parent['decals'] = 1
            left, right, floor = DECALS[parent.name]
            uv = data.uv_layers.new().data
            for idx, loop in enumerate(data.loops):
                x, neg_z, y = data.vertices[loop.vertex_index].co
                u = left + neg_z / 32 if x > 0 else right - neg_z / 32
                uv[idx].uv = u, 1 - floor + y / 24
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



def build_cabin(group, width, belt, roof, canopy):
    """An opaque, one-draw window: only the far pane faces the viewer.

    Each inward-facing pane puts tinted glass behind the seats. The near
    pane is culled, except for a reflective band across its upper edge.
    This costs no alpha pass, sorting or shader change in the traffic batch.
    """
    model = group.name
    service = model in CABINS
    pickup = model in ('pickup', 'van') or service
    sport = model in ('sports', 'muscle')
    estate = model in ('police_suv', 'wagon')
    back, rear, front, hood = canopy
    h = roof - belt
    cabin = Form()

    for s in (-1, 1):
        normal = (s, 0, 0)

        def side(z, t):
            return s * (width * .834 - t * (.069 if service else .152)), belt + h * t, z

        def side_row(t, rear_pad, front_pad):
            a = back + t * (rear - back)
            b = hood + t * (front - hood)
            return [side(a, t), side(a + rear_pad, t), side(b - front_pad, t), side(b, t)]

        # Body-colour A and C pillars, window gaskets, dark B and D posts.
        for a, b, paint in ((0, .105, 'paint'), (.105, .15, 'trim'),
                            (.15, .815, 'glass'), (.815, .91, 'tint'), (.91, 1, 'paint')):
            def row(t):
                return side_row(t, (.27 if sport else .124) - .048 * t, .075)
            lo, hi = row(a), row(b)
            cabin.strip('paint', lo[:2], hi[:2], normal)
            cabin.strip('paint', lo[-2:], hi[-2:], normal)
            if paint != 'glass':
                cabin.strip(paint, lo[1:3], hi[1:3], normal)
        cabin.face('glass', [side(back,0), side(rear,1), side(front,1), side(hood,0)], (-s, 0, 0))
        if not pickup or model == 'bus':
            posts = [-1.155, -.135] if estate else [-.40 if sport else -.13]
            if model == 'limo':
                posts = [-1.23, -.68, .395, .91]
            if model == 'bus':
                posts = [i*1.35 for i in range(-4, 5)]
            for z in posts:
                pillar = [side(z - .095 + .057*t + offset, t)
                          for t, offset in ((.15, 0), (.91, 0), (.91, .071), (.15, .071))]
                cabin.face('trim', [(x + .005*s, y, a) for x, y, a in pillar], normal)
        edge = [side(rear, 1), side(front, 1)]
        top = [(0, roof+.03, rear), (0, roof+.03, front)]
        cabin.strip('paint', edge, top, (0, 1, 0))
        ceiling = [(x,y-.011,z) for x,y,z in edge+top]
        cabin.strip('trim', ceiling[:2], ceiling[2:], (0, -1, 0))

        for z0, z1, direction, frame in ((back, rear, -1, .123), (hood, front, 1, .056)):
            def pane(t):
                z = z0 + (z1 - z0)*t
                x, y, _ = side(z, t)
                return [(x, y, z), (x - frame*s, y + .008, z), (0, y + .018 + .012*t, z)]
            for a, b, mat in ((0, .08, 'trim'), (.08, .83, 'glass'), (.83, .94, 'tint'), (.94, 1, 'trim')):
                lo, hi = pane(a), pane(b)
                cabin.strip('paint', lo[:2], hi[:2], (0, 1, direction))
                if mat != 'glass':
                    cabin.strip(mat, lo[1:], hi[1:], (0, 1, direction))
            a, b = pane(0), pane(1)
            cabin.strip('glass', [a[0],a[2]], [b[0],b[2]], (0, -1, -direction))

    # Dark parcel shelf, two sculpted high-backed seats and floating headrests.
    # Keep everything above the existing beltline and clear of the windscreen.
    cabin.box('grille', 0, belt + .014, (back + hood)/2, width*1.56, .035, hood - back - .092)
    seat_z = .115 if pickup else (-.345 if sport else -.21)
    if service:
        seat_z = max(back+.19, hood-1.12)
    elif model == 'van':
        seat_z = .53
    elif model == 'limo':
        seat_z = .87
        cabin.box('leather', 0, belt+.13, -1.4, 1.22, .25, .18)
        for s in (-1,1):
            cabin.box('leather', .39*s, belt+.285, -1.4, .24, .115, .15)
    if model == 'bus':
        for z in range(-5, 5):
            for s in (-1,1):
                cabin.box('leather', .72*s, belt+.234, z, .645, .46, .145)
                cabin.box('plate', .41*s, belt+.61, z, .034, 1.22, .034)
    if estate:
        cabin.box('slate', 0, belt+.125, -1.22, 1.239, .239, .15)
        for s in (-1, 1):
            cabin.box('leather', .387*s, belt+.272, -1.24, .239, .124, .151)
    for s in (-1, 1):
        x = s * width * .393
        def seat_row(t, w):
            z = seat_z - .086*t
            y = belt + h*t
            return [(x-w, y, z), (x-w+.035, y, z-.05),
                    (x+w-.035, y, z-.05), (x+w, y, z), (x, y, z+.067)]
        lo, hi = seat_row(.035, .203), seat_row(.57, .162)
        for j in range(5):
            k = (j + 1) % 5
            cabin.face('graphite' if j == 1 else 'leather', [lo[j], lo[k], hi[k], hi[j]],
                       (lo[j][0] + lo[k][0] - x*2, 0, lo[j][2] + lo[k][2] - 2*seat_z))
        cabin.face('leather', hi, (0, 1, 0))
        cabin.box('steel', x, belt + h*.61, seat_z-.058, .084, h*.106, .04)
        cabin.box('leather', x, belt + h*.712, seat_z-.059, .219, h*.18, .103)
        cabin.badge('stitch' if sport else 'slate', x, belt+h*.55, seat_z-.102, .22, .014, -1)
    # Raised dash, cluster cowl, navigation screen, steering rim and instrument needles.
    dash = .697 if pickup else .483
    if service or model in ('van', 'limo'):
        dash = hood - .341
    cabin.box('slate', 0, belt+h*.117, dash+.076, 1.36, h*.197, .248)
    cabin.box('grille', .382, belt+h*.233, dash, .382, h*.172, .16)
    cabin.box('dial', 0, belt+h*.188, dash-.055, .193, h*.127, .017)
    for x in (.308, .446):
        dial = [(x+dx, belt+h*.225+dy, dash-.082) for dx, dy in ring(.041, 8)]
        cabin.face('dial', dial, (0, 0, -1))
        cabin.face('amber', [(x-.005,belt+h*.222,dash-.084),
                             (x+.01,belt+h*.222,dash-.084),
                             (x+.021,belt+h*.255,dash-.084)], (0, 0, -1))
    rim_y = belt + h*.208
    def steering(radius, d):
        return [(.383+x, rim_y+y, dash-.178-.31*y+.005*d) for x,y in ring(radius,12)]
    for d in (-1,1):
        outer = steering(min(.166, h*.35), d)
        inner = steering(min(.166, h*.35)-.026, d)
        cabin.strip('leather', outer+[outer[0]], inner+[inner[0]], (0, 0, d))
    cabin.box('graphite', .383, rim_y, dash-.178, .266, .04, .037)
    # Rear-view mirror, suspended just below the sun strip.
    cabin.box('trim', 0, belt+h*.809, front+.012, .247, .056, .041)
    cabin.badge('tint', 0, belt+h*.81, front-.011, .218, .036, -1)
    cabin.mesh(model + '_cabin', group)


def add_pickup_bed(shell, length, belt):
    # Raised sideboards and tailgate surround a recessed ribbed steel load bed.
    z = -(length + .17)/2
    depth = length - .17
    shell.box('trim', 0, belt+.015, z, 1.677, .054, depth)
    for i in range(-5, 6):
        shell.face('slate', [(i*.137 + dx, belt+.051, z + dz*(depth-.2))
                             for dx, dz in ((-.028,-.5),(.028,-.5),(.028,.5),(-.028,.5))],(0,1,0))
    shell.box('paint', 0, belt+.142, -length+.056, 1.746, .306, .114)
    shell.box('trim', 0, belt+.194, -length-.009, .27, .052, .02)
    for s in (-1, 1):
        shell.box('paint', s*.85, belt+.123, z, .142, .312, depth-.038)
        shell.box('trim', s*.85, belt+.276, z, .156, .035, depth)
        shell.box('trim', s*.72, belt+.091, -1.5, .203, .145, .74)
        shell.box('steel', s*.64, belt+.316, -.195, .062, .622, .087)
    shell.box('steel', 0, belt+.617, -.195, 1.343, .053, .086)


def roof_sign(shell, roof):
    # The taxi sign stays legible from either travel direction.
    shell.box('trim', 0, roof+.052, -.286, .746, .063, .269)
    shell.box('plate', 0, roof+.138, -.286, .683, .145, .227)
    for d in (-1, 1):
        for x in (-.286, -.222, .222, .286):
            for i in range(2):
                shell.badge('trim', d*(x+.031*i), roof+.11+.035*i, -.286+.118*d, .032, .035, d)
        # Stroke geometry avoids text / font dependencies in the source.
        for x, y, w, h in ((-.15,.039,.088,.018),(-.15,0,.018,.092),
                           (-.073,0,.018,.092),(-.015,0,.018,.092),(-.044,.039,.061,.018),
                           (-.044,0,.061,.015),(.149,0,.021,.092)):
            shell.badge('trim', d*x, roof+.14+y, -.286+.118*d, w, h, d)
        for s in (-1, 1):
            shell.face('trim', [(d*(.052+x*s),roof+.14+y,-.286+.117*d) for x,y in
                                ((-.04,-.046),(-.019,-.046),(.04,.046),(.019,.046))], (0,0,d))


wheel_meshes = {}


def make_car(model, width, length, axle, tyre, belt, roof, canopy):
    group = bpy.data.objects.new(model, None)
    scene.collection.objects.link(group)
    gt, muscle = model == 'sports', model == 'muscle'
    shell = Form()
    livery = Form()
    truck = model in ('police_suv', 'pickup', 'van')
    low = .342 if truck else (.205 if gt else .25)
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
            if hub > 0:
                outline.append((0, low))
            arch = [(hub - flare * math.cos(i * math.pi / 8), tyre + flare * math.sin(i * math.pi / 8))
                    for i in range(9)]
            outline += [(hub - flare - .02, low)] + arch + [(hub + flare + .02, low)]
            # A recessed black wheelhouse hides the inner tread under steering lock.
            opening = [(s * (width_at(z) - .013), y, z) for z, y in arch]
            inner = [(s * (width - .32), y, z) for z, y in arch]
            shell.strip('tyre', opening, inner, (0, -1, 0))
            shell.face('grille', inner, side)
            if truck:
                outer = [(s * (width_at(z)+.034), y, z) for z,y in arch]
                flare_edge = [(s * (width_at(z)+.021), y+.057, z) for z,y in arch]
                shell.strip('trim', opening, outer, (0,-1,0))
                shell.strip('trim', outer, flare_edge, side)
                shell.strip('trim', flare_edge, [(s*(width_at(z)-.005), y+.079, z)
                                                 for z,y in arch], (0,1,0))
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
                    body = livery if k == 0 else shell
                    body.face('paint', [last[k], last[k+1], section[k+1], section[k]],
                               side if k == 0 else (s, 1, 0))
            last = section
            if abs(z) == length:
                shell.face('paint', section + [(0, y, z)], (0, 0, z))
        # Low sill and door shut-lines.
        shell.box('trim', s * (width - .069), low + .014, 0, .088, .072, 2 * (axle - flare))
        if truck:
            shell.box('steel', s*.951, low+.025, 0, .134, .065, 1.824)
            shell.face('trim', [(s*x,low+.066,z) for x,z in
                                ((.914,-.826),(.914,.826),(1.011,.826),(1.011,-.826))], (0,1,0))
        if model == 'wagon':
            # Timber coach panels, split at the doors to keep the shut-lines.
            for za, zb in ((-.937, -.773), (-.728, -.015), (.014, .765), (.813, .936)):
                for y, h, mat in ((.463, .03, 'oak'), (.493, .222, 'walnut'), (.715, .026, 'oak')):
                    shell.face(mat, [(s*(width_at(z)+.006), v, z)
                                     for z,v in ((za,y),(zb,y),(zb,y+h),(za,y+h))], side)
        gaps = [-.78,.65] if gt or muscle else [-.76,.04,.79]
        for z in ([-.089,.896] if model == 'pickup' else gaps):
            edge = [(s * (width_at(z) - off), y, z) for off, y in
                    ((.004, low + .055), (-.006, belt - .08), (.045, belt - .02))]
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
        mirror_z = min(canopy[2]+.24, canopy[3]-.102)
        shell.box('trim', s * (width - .09), belt + .079, mirror_z, .23, .041, .068)
        shell.box('paint', s * (width + .021), belt + .137, mirror_z, .148, .092, .114)
        shell.box('glass', s * (width + .021), belt + .136, mirror_z - .059, .12, .064, .006)
    shell.box('trim', 0, low, 0, (width - .31) * 2, .052, length * 1.82)
    back, rear, front, hood = canopy
    build_cabin(group, width, belt, roof, canopy)
    if model == 'pickup':
        add_pickup_bed(shell, length, belt)
    if model == 'compact':
        shell.box('paint', 0, roof+.025, rear-.066, 1.17, .056, .214)
        shell.box('red', 0, roof+.023, rear-.176, .464, .029, .015)
    if model == 'limo':
        shell.box('glass', 0, roof+.021, -.22, 1.046, .042, 1.43)
        for s in (-1, 1):
            shell.box('steel', .944*s, belt-.098, 0, .019, .025, 3.942)
            shell.box('steel', .943*s, low+.113, 0, .026, .041, 3.625)
    if model == 'van':
        shell.box('paint', 0, belt+.38, -1.04, 1.96, .78, 2.718)
        shell.box('trim', 0, belt+.298, -2.403, .022, .908, .013)
        for s in (-1,1):
            shell.box('trim', s*.425, belt+.325, -2.408, .728, .53, .02)
            shell.badge('glass', s*.425, belt+.325, -2.42, .674, .481, -1)
            shell.box('steel', s*.984, belt+.15, -1.023, .033, .032, 2.545)
            for z in (-1.92, -.39):
                shell.box('trim', s*.886, roof+.054, z, .121, .135, .153)
                if s > 0: shell.box('steel', 0, roof+.126, z, 1.984, .042, .084)
    if model == 'taxi':
        roof_sign(shell, roof)
    if model in ('wagon', 'police_suv'):
        for s in (-1, 1):
            shell.box('trim', .604*s, roof+.036, -.85, .066, .073, 2.11)
        for a in (-1.74, -.344):
            shell.box('steel', 0, roof+.084, a, 1.34, .049, .068)
        shell.box('paint', 0, roof+.012, rear-.036, 1.34, .045, .129)
        shell.box('red', 0, roof-.004, rear-.105, .51, .026, .012)
    # Projector lenses and a black lower splitter.
    z = length
    y = crown(z) - .112
    shell.panel('grille',z+.007,[(-.63,low+.08),(.63,low+.08),(.48,y-.083),(-.48,y-.083)])
    shell.box('trim',0,low+.052,z-.035,1.78,.055,.146)
    if truck:
        shell.box('grille', 0, y-.139, z+.023, 1.294, .346, .053)
        for j in range(3):
            shell.badge('steel', 0, y-.034-j*.086, z+.056, 1.274, .027, 1)
        shell.box('trim', 0, low+.097, z+.016, 1.879, .157, .144)
        shell.box('steel', 0, low+.092, z+.077, .763, .133, .068)
        for s in (-1, 1):
            shell.box('rim', s*.735, y-.085, z+.023, .207, .311, .052)
            shell.box('trim', s*.735, y-.085, z+.052, .172, .271, .027)
            for i in range(2):
                shell.badge('headlight', s*.735, y-.026-.114*i, z+.073, .123, .082, 1)
            shell.box('amber', s*.854, y-.095, z+.023, .043, .157, .047)
    for s in (-1,1):
        if truck:
            continue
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
        shell.badge('trim',i*.043,y-.152,z-.055,.022,.04,-1)
    for s in (-1,1):
        # Two facets form a polished arrow in the centre of the rear light band.
        shell.panel('rim',z-.018,[(0,y-.04),(.01,y+.004),(.094,y+.027),(.052,y-.02)],s)
        if truck or model == 'wagon':
            # Vertical U lamps wrap the tailgate on the wagons and pickup.
            shell.box('trim', s*.755, y-.103, z-.024, .193, .395, .079)
            shell.box('red', s*.755, y-.098, z-.063, .146, .355, .021)
            shell.badge('taillight', s*.773, y-.085, z-.077, .064, .289, -1)
            shell.badge('taillight', s*.71, y+.024, z-.077, .069, .069, -1)
            shell.badge('rim', s*.71, y-.193, z-.077, .067, .073, -1)
        elif gt:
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
        shell.badge('red',s*.778,low+.146,z-.031,.112,.032,-1)
        if truck and s < 0:
            continue
        exhaust_x=.622*s
        pipe=[(exhaust_x+dx,low+.106+dy,z-.074) for dx,dy in ring(.073,12 if gt else 8)]
        bore=[(exhaust_x+dx,low+.106+dy,z-.075) for dx,dy in ring(.052,12 if gt else 8)]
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
    if model in ('police', 'police_suv'):
        # Low-profile LED light bar with a white core and a push bumper.
        shell.box('trim', 0, roof + .055, .06, 1.22, .047, .206)
        shell.box('rim', 0, roof + .115, .06, .136, .079, .177)
        for s, lamp in [(-1, 'siren_red'), (1, 'siren_blue')]:
            shell.box(lamp, s * .331, roof + .115, .06, .508, .079, .184)
            shell.box('trim', s * .406, roof + .026, .06, .12, .04, .138)
            shell.box('trim', s * .4, .746 if truck else .615, length + .054, .061, .514, .147)
        shell.box('trim', 0, .755 if truck else .623, length + .109, 1.027, .058, .073)
    shell.mesh(model+'_shell',group)
    livery.mesh(model+'_livery',group)
    for s,lr in ((1,'L'),(-1,'R')):
        key = (s, tyre, gt)
        if key not in wheel_meshes:
            tyre_mesh = wheel(s, tyre, gt)
            front = tyre_mesh.mesh(model + '_wheel_F' + lr, group)
            wheel_meshes[key] = front.data
        else:
            front = bpy.data.objects.new(model + '_wheel_F' + lr, wheel_meshes[key])
            scene.collection.objects.link(front)
            front.parent = group
        front.location = blender((s*(width-.12), tyre, axle))
        # Front and rear share mesh data, retaining independent steering pivots.
        rear = front.copy()
        rear.name = model + '_wheel_R' + lr
        rear.location = blender((s*(width-.12), tyre, -axle))
        scene.collection.objects.link(rear)


def rewheel(part, model):
    """Keep every authored axle and steering pivot, including tandem axles."""
    if model == 'snowmobile':
        return  # steered skis and continuous track
    radius = round(part.location.z, 3)
    side = 0 if abs(part.location.x) < .01 else (1 if part.location.x > 0 else -1)
    key = (side, radius, False)
    if key not in wheel_meshes:
        rim = wheel(side or 1, radius, False)
        if not side:
            # A centreline bike needs a hub on both sides. Mirror the shallow
            # machined face and narrow the tread, leaving the axle at zero.
            for k, f in enumerate(list(rim.faces)):
                pts = list(rim.points)
                if min(pts[j][0] for j in f) >= .124:
                    rim.face(rim.colors[k], [(-pts[j][0], *pts[j][1:]) for j in f], (-1,0,0))
        obj = rim.mesh('wheel_blank', part.parent)
        if not side:
            for vertex in obj.data.vertices:
                vertex.co.x *= .58
        wheel_meshes[key] = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
    part.data = wheel_meshes[key]


def limits(ob):
    points = [ob.matrix_local @ Vector(v) for v in ob.bound_box]
    return [(min(p[i] for p in points), max(p[i] for p in points)) for i in range(3)]


def instrument_ride(model, trim):
    x, y, z = {
        'atv': (.38, 1.06, .29), 'snowmobile': (.355, 1.02, .17),
        'cop_bike': (.36, 1.145, .35), 'scooter': (.287, 1.04, .42),
    }[model]
    trim.box('slate', 0, y, z, .24, .119, .123)
    trim.badge('dial', 0, y, z-.063, .126, .071, -1)
    for side in (-1, 1):
        trim.box('tyre', x*side, y, z, .128, .059, .059)
        trim.box('steel', x*side, y+.014, z+.054, .108, .015, .023)
        trim.badge('amber', .087*side, y, z-.063, .019, .018, -1)
        if model != 'atv':
            trim.box('trim', x*side, y+.104, z+.063, .016, .191, .022)
            trim.box('paint', x*side, y+.21, z+.063, .122, .082, .033)
            trim.badge('glass', x*side, y+.21, z+.045, .099, .057, -1)
    if model == 'scooter':
        # Small insulated delivery bag with twin clasps.
        trim.box('leather', 0, .85, -.718, .489, .38, .265)
        trim.box('trim', 0, 1.02, -.718, .505, .065, .29)
        trim.badge('plate', 0, .88, -.852, .369, .087, -1)
        for s in (-1,1):
            trim.box('slate', s*.143, .85, -.855, .033, .36, .022)
    if model == 'cop_bike':
        for s in (-1,1):
            trim.box('steel', s*.265, .634, -.76, .149, .043, .344)
            trim.badge('amber', s*.265, .63, -.938, .086, .028, -1)
    if model == 'snowmobile':
        for i in range(4):
            trim.box('trim', 0, .625-.047*i, 1.01+.061*i, .47, .025, .042)
    if model == 'atv':
        trim.box('slate', 0, .483, .91, .548, .13, .073)
        trim.badge('steel', 0, .485, .948, .33, .084, 1)
        for s in (-1,1):
            trim.box('trim', .23*s, .563, .93, .033, .259, .049)


def fire_engine(parts, trim):
    """Pump panel, roller-shutter lockers, hose bed, a stowed ladder and rear chevrons."""
    for name in list(parts):
        if name.startswith(('locker', 'ladder', 'bumper')):
            bpy.data.objects.remove(parts.pop(name), do_unlink=True)

    def flank(mat, s, x, y0, y1, z0, z1):
        trim.face(mat, [(s*x, y0, z0), (s*x, y1, z0), (s*x, y1, z1), (s*x, y0, z1)], (s, 0, 0))

    # The body is carried up to the cab's height round an open hose bed.
    for s in (-1, 1):
        trim.box('paint', s*1.03, 2.255, -1.36, .44, .45, 6.48)
        flank('plate', s, 1.254, 2.36, 2.43, -4.58, 1.86)
        trim.box('steel', s*1.03, 2.5, -1.36, .47, .04, 6.5)
    trim.box('paint', 0, 2.255, 1.78, 1.62, .45, .2)
    trim.face('grille', [(-.81, 2.05, -4.58), (.81, 2.05, -4.58), (.81, 2.05, 1.68), (-.81, 2.05, 1.68)], (0, 1, 0))
    # Flaked hose, folded in rows.
    for i, mat in enumerate(('plate', 'oak', 'plate')):
        trim.box(mat, (i-1)*.52, 2.16, -1.9, .4, .22, 4.6)

    # Lockers: a framed roller shutter each, its slats lapped, with a pull bar. The two over the axles stop short.
    bays = ((-.98, .62, .66), (-2.62, -1.1, 1.24), (-4.46, -2.74, 1.24))
    for s in (-1, 1):
        for z0, z1, low in bays:
            flank('trim', s, 1.254, low, 2.3, z0, z1)
            slats = 7 if low < 1 else 5
            h = (2.24-low-.06)/slats
            for i in range(slats):
                y = low+.06+i*h
                trim.face('steel', [(s*1.258, y+h, z0+.05), (s*1.258, y+h, z1-.05), (s*1.282, y+.02, z1-.05), (s*1.282, y+.02, z0+.05)], (s, .2, 0))
            trim.box('rim', s*1.29, low+.12, (z0+z1)/2, .03, .045, (z1-z0)*.5)
        # Pump panel behind the cab: gauges over capped outlets.
        flank('slate', s, 1.256, .66, 2.3, .7, 1.8)
        flank('rim', s, 1.26, 1.72, 2.2, .78, 1.72)
        for z, y, d in ((.98, 1.96, .13), (1.25, 1.96, .13), (1.52, 1.96, .13)):
            for mat, k, x in (('trim', d, 1.264), ('dial', d*.74, 1.268)):
                trim.face(mat, [(s*x, y+k*math.sin(a*math.pi/3), z+k*math.cos(a*math.pi/3)) for a in range(6)], (s, 0, 0))
        for z, y, mat in ((.98, 1.42, 'red'), (1.52, 1.42, 'siren_blue'), (1.25, .98, 'plate')):
            k = .13 if y > 1 else .19
            ring = [(y+k*math.sin(a*math.pi/3), z+k*math.cos(a*math.pi/3)) for a in range(6)]
            trim.face(mat, [(s*1.36, a, b) for a, b in ring], (s, 0, 0))
            for (a, b), (c, d) in zip(ring, ring[1:]+ring[:1]):
                trim.face('rim', [(s*1.256, a, b), (s*1.256, c, d), (s*1.36, c, d), (s*1.36, a, b)], (0, (a+c)/2-y, (b+d)/2-z))
        # Running board, and a grab rail up the back of the cab door.
        trim.box('steel', s*1.17, .47, .42, .26, .05, 2.8)
        trim.box('rim', s*1.3, 1.5, 2.1, .035, .95, .04)
        # Rear corner beacons.
        trim.box('siren_red' if s < 0 else 'siren_blue', s*1.06, 2.58, -4.4, .28, .13, .24)

    # Ladder on a turntable at the back, its head resting on a cradle behind the cab.
    trim.box('slate', 0, 2.37, -3.75, .74, .3, .8)
    trim.box('steel', 0, 2.5, 1.5, 1.2, .07, .1)
    for s in (-1, 1):
        trim.box('rim', s*.42, 2.56, -1.25, .07, .06, 6.3)
        trim.box('rim', s*.42, 2.84, -1.25, .05, .05, 6.3)
        for i in range(12):
            a, b = -4.3+i*.51, -4.3+(i+1)*.51
            lo, hi = (2.58, 2.83) if i % 2 else (2.83, 2.58)
            x = s*.43
            trim.face('steel', [(x, lo, a), (x, hi, b), (x, hi, b+.06), (x, lo, a+.06)], (s, 0, 0))
    for i in range(12):
        z = -4.2+i*.53
        trim.face('rim', [(-.4, 2.6, z), (.4, 2.6, z), (.4, 2.6, z+.07), (-.4, 2.6, z+.07)], (0, 1, 0))
    # Water cannon over the pump.
    trim.box('slate', .66, 2.62, 1.2, .16, .2, .16)
    trim.box('red', .66, 2.77, 1.38, .13, .13, .62)

    # A deep polished bumper with a winch slot, and a light bar's plinth.
    trim.box('rim', 0, .56, 4.66, 2.56, .3, .2)
    trim.badge('grille', 0, .56, 4.762, .72, .13, 1)
    for s in (-1, 1):
        trim.badge('siren_red' if s < 0 else 'siren_blue', s*.82, 1.2, 4.612, .2, .1, 1)
        trim.badge('plate', s*.96, .56, 4.762, .46, .09, 1)
    trim.box('trim', 0, 2.63, 3.3, 1.7, .05, .34)
    # Back: a shutter between the chevrons, and the step.
    trim.badge('trim', 0, 1.62, -4.61, .78, 1.02, -1)
    for i in range(6):
        y = 1.14+i*.16
        trim.face('steel', [(-.35, y+.16, -4.614), (.35, y+.16, -4.614), (.35, y+.015, -4.636), (-.35, y+.015, -4.636)], (0, .2, -1))
    trim.box('steel', 0, .5, -4.66, 2.3, .06, .16)


def coach_special(group):
    model = group.name
    group.location = (0, 0, 0)
    trim = Form()
    parts = {p.name[len(model)+1:]: p for p in group.children}
    for name, part in parts.items():
        if name.startswith('wheel_'):
            rewheel(part, model)
    if model in RIDES:
        instrument_ride(model, trim)
        trim.mesh(model+'_controls', group)
        return

    width, belt, roof, rear, front = CABINS[model]
    for part in ('cabtop', 'sidewin_L', 'sidewin_R', 'windscreen', 'windows_L', 'windows_R'):
        if part in parts:
            bpy.data.objects.remove(parts[part], do_unlink=True)
    # Some older bodies run all the way to the roof. Trim at the sill
    # before fitting the transparent cabin, while retaining the body UVs.
    base = parts['body' if model == 'bus' else 'cab']
    for v in base.data.vertices:
        v.co.z = min(v.co.z, belt-base.location.z)
    build_cabin(group, width/.834, belt, roof, (rear, rear+.04, front-.185, front))

    # Projector surrounds, shoulder markers and a steel radiator grille.
    (a,b), (neg_z,_), (y0,y1) = limits(parts['head_L'])
    for s in (-1,1):
        trim.box('trim', s*(a+b)*.5, (y0+y1)*.5, -neg_z-.024, b-a+.064, y1-y0+.084, .042)
        trim.badge('amber', s*(b+.046), (y0+y1)*.5, -neg_z, .05, y1-y0, 1)
        trim.box('trim', s*width, belt-.113, front-.968, .064, .052, .221)
        trim.box('steel', s*(width-.078), roof+.024, front-.215, .135, .054, .087)
        trim.badge('amber', s*(width-.078), roof+.024, front-.17, .092, .036, 1)
    if 'grille' in parts:
        (a,b), (neg_z,_), (y0,y1) = limits(parts['grille'])
        for i in range(5):
            trim.badge('steel', 0, y0+(i+.5)*(y1-y0)/5, -neg_z+.006, b-a-.02, .028, 1)
        trim.badge('trim', 0, (y1+y0)/2, -neg_z+.012, .222, .156, 1)
        trim.badge('rim', 0, (y1+y0)/2, -neg_z+.016, .159, .057, 1)
    # Rear service plate, work lights and reflectors.
    (a,b), (_,neg_z), (y0,y1) = limits(parts['tail_L'])
    tail = -neg_z
    trim.box('trim', 0, y0-.105, tail+.037, .443, .151, .105)
    trim.badge('plate', 0, y0-.105, tail-.019, .359, .098, -1)
    for i in range(-2,3):
        trim.badge('trim', i*.048, y0-.105, tail-.024, .024, .048, -1)
    for s in (-1,1):
        trim.box('trim', s*(a+b)*.5, (y0+y1)*.5, tail+.024, b-a+.065, y1-y0+.081, .042)
        trim.badge('amber', s*(a+b)*.5, y1+.066, tail, b-a, .055, -1)
        if model in ('bus','ambulance','swat','ice_cream_van','rv'):
            trim.box('trim', s*.138, 1.328, tail+.012, .063, .253, .064)
            trim.box('steel', s*.138, 1.337, tail-.022, .038, .214, .039)
        if model in ('ambulance','ice_cream_van','swat'):
            trim.box('steel', s*.715, 1.496, tail+.02, .038, 2.068, .076)
            for y in (.878,1.712,2.244):
                trim.box('slate', s*.737, y, tail-.019, .112, .08, .049)
        if model == 'firetruck':
            for i in range(4):
                trim.box('rim', s*.82, 1.24+i*.25, tail-.04, .4, .04, .06)
        if model == 'garbage_truck':
            for z in (-2.693,-1.62,-.545,.532,1.61):
                trim.box('trim', s*1.259, 2.113, z, .04, 2.097, .049)
        if model == 'bus':
            trim.box('trim', s*1.253, 1.446, 0, .058, .087, 11.972)
    if model == 'rv':
        for x in (.612,.907):
            trim.box('steel', x, 1.941, -4.367, .036, 2.72, .055)
        for i in range(9):
            trim.box('trim', .76, .713+i*.312, -4.368, .293, .043, .055)
    if model == 'bus':
        trim.box('slate', 0, 1.036, -6.025, 1.345, .404, .066)
        for j in range(5):
            trim.badge('grille', 0, .891+j*.073, -6.061, 1.233, .032, -1)
    if model == 'firetruck':
        fire_engine(parts, trim)
    trim.mesh(model+'_coach', group)


for model in (*CABINS, *RIDES):
    coach_special(bpy.data.objects[model])


make_car('compact',.875,1.9,1.20,.31,.908,1.52,(-1.79,-1.445,.26,.988))
make_car('limo',.975,3.4,2.30,.34,.938,1.40,(-2.47,-1.815,1.387,2.098))
make_car('van',1,2.40,1.50,.38,1.34,2.10,(.258,.338,1.163,1.836))
make_car('sports',.975,2.20,1.30,.31,.826,1.213,(-1.64,-.79,.165,1.016))
make_car('sedan',.95,2.25,1.35,.34,.938,1.415,(-1.36,-.85,.341,1.035))
make_car('muscle',.975,2.40,1.425,.35,.917,1.34,(-1.63,-.861,.138,.847))
make_car('police',.95,2.25,1.375,.34,.938,1.415,(-1.36,-.85,.341,1.035))
make_car('pickup',1,2.45,1.50,.40,1.131,1.84,(-.128,-.064,.707,1.15))
make_car('police_suv',1,2.45,1.45,.40,1.222,1.93,(-2.30,-2.022,.596,1.15))
make_car('taxi',.95,2.25,1.375,.34,.938,1.40,(-1.30,-.827,.32,.974))
make_car('wagon',.95,2.50,1.50,.34,.921,1.45,(-2.34,-2.046,.365,.934))
bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', export_yup=True,
                          export_animations=False, export_texcoords=True, export_extras=True, export_normals=True,
                          export_materials='EXPORT', export_cameras=False, export_lights=False)
