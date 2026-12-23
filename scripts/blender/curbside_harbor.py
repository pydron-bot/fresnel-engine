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
    # Z is the reference axis; a spar running (almost) along Z would collapse the
    # cross product, so fall back to Y. (u, v, t) stays right-handed either way,
    # so the face winding is unchanged. Spars with |t.z| < .98 are unaffected.
    ref = Vector((0, 0, 1)) if abs(t.z) < .98 else Vector((0, 1, 0))
    u = t.cross(ref).normalized()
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


# Emissive paints: only real bulbs and light strips use these two.
warm, red, chrome = 'fff291', 'ff1946', 'adb4ae'


def bar(a, b, t, paint):
    spar(a, b, t, t, paint)


def handrail(a, b, h=1.05, gap=3, t=.07, paint=gold, mid=True):
    """Posts every ~gap metres plus a top (and optional mid) rail, standing on a->b."""
    a, b = Vector(a), Vector(b)
    lift = Vector((0, h, 0))
    n = max(1, round((b-a).length/gap))
    for i in range(n+1):
        p = a.lerp(b, i/n)
        box(p.x, p.y+h/2, p.z, t, h, t, paint)
    bar(a+lift, b+lift, t, paint)
    if mid:
        bar(a+lift*.5, b+lift*.5, t*.8, paint)


def ladder(foot, head, lat, width, rung, paint=gold):
    """Rails along foot->head, rungs spread along it; lat is the horizontal side axis."""
    foot, head, lat = Vector(foot), Vector(head), Vector(lat).normalized()*width/2
    for s in (-1, 1):
        bar(foot+lat*s, head+lat*s, .07, paint)
    n = max(1, round((head-foot).length/rung))
    for i in range(n):
        p = foot.lerp(head, (i+.5)/n)
        bar(p-lat, p+lat, .05, chrome)


def wheel(x, y, z, r, width, side, tyre, hub):
    """Octagonal tyre (axis along z, apothem r, resting at y-r) with a hub plate on the `side` face."""
    for k in range(4):
        c, s = cos(k*pi/4)*r, sin(k*pi/4)*r
        spar((x-c, y-s, z), (x+c, y+s, z), r*.8284, width, tyre)
    box(x, y, z+side*width/2, r*.7, r*.7, .05, hub)


def bake(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    tree = BVHTree.FromPolygons(verts, faces)
    attr = mesh.color_attributes.new(name='Paint', type='BYTE_COLOR', domain='CORNER')
    lamps = {tuple(int(c[i:i+2], 16)/255 for i in (0,2,4)) for c in (warm,red)}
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
            if rgb in lamps:
                shade = 1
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
# Cab frame: corner/centre mullions and a transom on every glazed face.
for z in (4.97,9.03):
    for x in (2.2,3.5,4.8):
        box(x,19.4,z,.08,1.6,.07,ink)
    box(3.5,19.4,z,2.7,.07,.07,ink)
for x in (2.17,4.83):
    for z in (6.3,7.7):
        box(x,19.4,z,.07,1.6,.1,ink)
    box(x,19.4,7,.07,.07,4.1,ink)
# Machinery house: vent louvres, door and work lamps on the trolley-side face.
for i in range(4):
    box(-1.4,22+.4*i,-8.97,2.2,.12,.07,ink)
box(1.6,22.6,-8.97,1.2,2.2,.07,ink)
for s in (-1,1):
    box(s*2.8,23.5,-8.9,.35,.3,.2,warm)
    # Walkway rail on top of each boom beam (runs exactly along z), clear of the load path below.
    handrail((s*3.4,21.72,-8.5),(s*3.4,21.72,32),1.05,8,.07,gold,False)
    # Access ladder on the outer face of the rear leg, landing and landing rail.
    foot, head = [(s*(5.78-.1*(y-1)),y,-5+.1*(y-1)) for y in (2,11)]
    ladder(foot,head,(0,0,1),.55,1.5)
    box(s*5.2,10.95,-4,1.6,.1,1.8,steel)
    handrail((s*5.95,11,-4.9),(s*5.95,11,-3.1),1,1.8,.06,gold)
    handrail((s*5.95,11,-3.1),(s*4.6,11,-3.1),1,1.4,.06,gold,False)
    # Aviation red on the apex crossbeam, boom tip and boom heel.
    for j in (-1,1):
        box(s*2.2,33,j*.54,.26,.26,.08,red)
    box(s*3,21.3,33.33,.3,.3,.3,red)
    box(s*3,21.3,-15.35,.3,.3,.3,red)
bake('Gantry')
for s in (-1,1):
    box(s*4,5,0,.09,10,.09,ink)
box(0,0,0,10,.6,2.7,gold)
box(0,-1.55,0,10,2.5,2.55,steel)
# Rope sheave blocks, deck rail, end guide flippers, beacons and side light strips.
for s in (-1,1):
    box(s*4,.7,0,.5,.8,.5,ink)
    for j in (-1,1):
        box(s*4.95,-2,j*.8,.08,1.6,.5,gold)
for j in (-1,1):
    box(0,-2.2,j*1.29,6,.1,.05,warm)
    handrail((-4.85,.3,j*1.2),(4.85,.3,j*1.2),.85,2.43,.05,gold)
box(-4.85,1.25,1.2,.14,.14,.14,red)
box(4.85,1.25,-1.2,.14,.14,.14,red)
bake('Spreader')

# Corrugation, shipping line, end door locking bars and the lower sill.
for idx, color in enumerate([rust,steel,'24887b','dc8431','b4bdb5']):
    box(0,1.39,0,12,2.65,2.55,color)
    box(0,.16,0,12.1,.26,2.61,ink)
    bake('Box'+str(idx))
    for s in [-1,1]:
        for x in range(-5,6):
            box(x,1.51,s*1.3,.13,2.34,.09,color)
        for z in [-.83,.83]:
            box(s*6.04,1.42,z,.1,2.54,.1,'adb4ae')
    bake('Ribs'+str(idx))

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
box(-45,16.5,0,4.1,1.2,4.1,gold)
# Wheelhouse glazing bars (front/rear/sides) and transoms.
for z in (-7,-3.5,0,3.5,7):
    box(-28.97,15,z,.12,1.8,.12,ink)
for z in (-7,0,7):
    box(-43.03,15,z,.12,1.8,.12,ink)
for x in (-39.5,-32.5):
    for z in (-7.03,7.03):
        box(x,15,z,.12,1.8,.12,ink)
box(-28.97,15,0,.08,.1,14,ink)
box(-43.03,15,0,.08,.1,14,ink)
for z in (-7.03,7.03):
    box(-36,15,z,14,.1,.08,ink)
# Bridge-deck windows (foam between panes acts as the mullion).
for z in (-4.5,-1.5,1.5,4.5):
    box(-29.96,12.4,z,.06,1.2,2.4,glass)
for z in (-3,3):
    box(-42.04,12.4,z,.06,1.2,2.6,glass)
for x in (-39.5,-36,-32.5):
    box(x,12.4,-6.04,2.4,1.2,.06,glass)
for x in (-39.5,-36):
    box(x,12.4,6.04,2.4,1.2,.06,glass)
# Side stair up to the bridge door: stringers, treads, handrail and landing.
for z in (6.1,7):
    bar((-41.6,5.2,z),(-31.6,11.2,z),.12,steel)
for i in range(8):
    box(-41+1.25*i,5.6+.75*i,6.55,1,.08,1,chrome)
for x in (-41.4,-37,-32.6):
    box(x,5.2+.6*(x+41.6)+.5,7,.06,1,.06,gold)
bar((-41.6,6.2,7),(-31.6,12.2,7),.07,gold)
box(-31,11.1,6.55,1.3,.1,1,steel)
box(-31,12.35,6.04,1.2,2.2,.06,ink)
box(-31,13.7,6.1,.3,.3,.25,warm)
# Navigation lamps: port red / starboard warm on the roof, masthead and funnel top.
box(-29.2,16.5,-7.1,.35,.35,.35,red)
box(-29.2,16.5,7.1,.35,.35,.35,warm)
box(-36,22.3,0,.4,.4,.4,warm)
box(-45,19.75,0,.3,.3,.3,red)
# Deck guard rails, port and starboard.
for s in (-1,1):
    handrail((-46,5.2,s*7.85),(46,5.2,s*7.85),1,12.3,.08,foam,False)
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
for s in [-1,1]:
    # Shaft belts, gold cap, full-height access ladder on the outer (-z) face.
    for y in (8,16):
        box(9*s,y,0,2.3,.25,3.5,ink)
    box(9*s,29.2,0,2.3,.6,3.5,gold)
    ladder((9*s,.2,-1.78),(9*s,26.2,-1.78),(1,0,0),.6,2.8)
    # Aviation red on the cap, a warm floodlight strip on the road-side collar.
    box(9*s,29.42,0,.3,.16,.3,red)
    box(7.74*s,27,0,.12,.3,.9,warm)
    # Under-girder bridge-lift warning lamps, well above the carriageway.
    for z in (-1.3,1.3):
        box(6.5*s,23.7,z,.22,.22,.22,red)
# Inspection walkway rails along both edges of the cross girder (runs along x).
for z in (-1.4,1.4):
    handrail((-7.7,26,z),(7.7,26,z),1.05,5.2,.07,gold)
bake('Tower')
# Street furniture in reusable modules. The front of each shop faces +Z.
timber = 'ae7650'
for s in (-1,1):
    box(2.6*s,1.3,0,.13,2.6,1.55,steel)
box(0,1.35,-.74,5.2,2.5,.12,glass)
box(0,2.65,0,5.8,.23,2.1,gold)
box(0,.48,-.32,4.9,.18,.55,timber)
box(-2.1,1.54,-.64,.74,1.1,.08,foam)
bake('BusStop')

# Waiting stevedore with reflective jacket, hard hat and boots.
for s in (-1,1):
    box(s*.12,.44,0,.17,.84,.22,steel)
    box(s*.12,.08,.04,.19,.16,.32,ink)
    spar((s*.23,1.38,0),(s*.32,.89,.1),.14,.14,rust)
box(0,1.11,0,.46,.6,.29,rust)
box(0,1.12,0,.475,.11,.31,foam)
box(0,1.56,0,.27,.31,.25,'ab6b4d')
box(0,1.74,.03,.36,.13,.37,gold)
bake('Dockhand')

# Parasol over a two-seat table.
box(0,1.2,0,.09,2.4,.09,steel)
box(0,.79,0,1.32,.11,.85,timber)
for s in (-1,1):
    box(1.1*s,.24,0,.37,.48,.41,steel)
    box(1.1*s,.51,0,.55,.09,.55,timber)
    for i in range(-2,3):
        spar((0,2.74,i*.51),(1.48*s,2.25,i*.51),.52,.1,rust if i%2 else foam)
bake('Terrace')

# A shop under repair, and a reusable traffic barrier.
for s in (-1,1):
    for z in (-.67,.67):
        box(4*s,3.4,z,.1,6.8,.1,steel)
    spar((-4*s,.1,.67),(4*s,6.6,.67),.11,.11,gold)
for y in (2.2,4.4,6.6):
    box(0,y,0,8.4,.16,1.52,timber)
    box(0,y+.55,.67,8,.08,.09,steel)
bake('Scaffold')
for s in (-1,1):
    box(1.1*s,.5,0,.1,1,.12,steel)
    box(1.1*s,.07,0,.32,.14,.75,ink)
for i in range(-3,4):
    box(i*.4,.76,0,.4,.38,.12,foam if i%2 else rust)
bake('Barrier')

# Refrigerated delivery van with an open rear, ramp and boxes.
box(0,.5,0,5.4,.38,2.1,ink)
box(.84,1.62,0,3.8,2.18,2.13,foam)
box(.86,1.32,0,3.8,.26,2.16,rust)
box(-2,1,0,1.9,.83,2.03,steel)
box(-1.87,1.8,0,1.6,.82,1.97,glass)
box(-1.87,2.26,0,1.65,.12,2.09,steel)
box(2.75,1.62,0,.04,1.88,1.86,ink)
for s in (-1,1):
    box(3.2,1.62,s*.98,.95,2,.08,foam)
    for x in (-1.92,1.92):
        wheel(x,.42,s*.98,.42,.3,s,ink,chrome)
    box(-1.87,1.8,s*.99,.08,.84,.06,ink)
    box(-2.45,1.72,s*1.06,.1,.26,.14,ink)
    box(-2.925,.98,s*.7,.07,.2,.32,warm)
    box(2.73,.58,s*.9,.06,.14,.2,red)
    for y in (1,2.2):
        box(2.74,y,s*1,.08,.2,.08,chrome)
    box(3.55,1.62,s*1.03,.05,1.6,.04,chrome)
# Windscreen mullions, bumpers, clearance lamps and the refrigeration unit.
for z in (-.97,0,.97):
    box(-2.69,1.8,z,.06,.84,.08,ink)
for z in (-.7,0,.7):
    box(-2.71,2.26,z,.06,.1,.14,warm)
box(-2.8,.42,0,.3,.18,2,chrome)
box(2.8,.38,0,.22,.16,2,chrome)
box(-1.3,2.52,0,.5,.4,1.5,steel)
box(-1.56,2.52,0,.04,.24,1.1,ink)
spar((2.74,.65,0),(5.3,.04,0),.09,1.4,timber)
for x,y in [(5.65,.35),(5.65,1.05)]:
    box(x,y,0,.7,.7,.7,timber)
    box(x,y,0,.16,.71,.71,gold)
bake('Delivery')

# Gravity roller and a strapped parcel at the unloading bay.
box(0,0,0,.63,.63,.63,timber)
box(0,0,0,.12,.64,.64,gold)
bake('Parcel')

# Compact municipal sweeper with two powered brooms.
box(0,.75,0,2.7,.78,1.49,gold)
box(-.72,1.6,0,1.13,1.04,1.46,glass)
box(-.72,2.15,0,1.35,.14,1.58,ink)
box(-.72,2.31,0,.42,.2,.31,gold)
box(.66,1.42,0,1.38,.84,1.43,steel)
for s in (-1,1):
    for x in (-.89,.89):
        box(x,.32,s*.68,.6,.64,.28,ink)
    box(-1.36,.41,s*.66,1,.11,.14,steel)
bake('Sweeper')
for i in range(5):
    a = i*pi/5
    spar((-.39*cos(a),0,-.39*sin(a)),(.39*cos(a),0,.39*sin(a)),.17,.21,ink if i else gold)
box(0,.17,0,.26,.27,.26,steel)
bake('Broom')

bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', export_yup=True,
    export_materials='NONE', export_normals=True, export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True)
