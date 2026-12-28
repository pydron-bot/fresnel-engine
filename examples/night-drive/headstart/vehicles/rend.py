import bpy, os, math, time
from geo import *
def lin(h): return tuple(((int(h[i:i+2], 16)/255+.055)/1.055)**2.4 if int(h[i:i+2], 16) > 10 else int(h[i:i+2], 16)/255/12.92 for i in (0, 2, 4))+(1,)
#            colour, metal, rough, extra
MATS = {
 'paint': ('5a6672', .0, .34, dict(coat=1.)), 'dark': ('050506', 0, .9, {}), 'black': ('08090a', 0, .12, dict(coat=.6)), 'trim': ('17181a', 0, .62, dict(bump=(900, .10))),
 'chrome': ('c9ccd0', 1, .10, {}), 'alloy': ('9ea2a6', 1, .28, {}), 'alloydark': ('26282b', .8, .35, {}), 'rubber': ('101011', 0, .78, {}), 'tire': ('141415', 0, .82, {}), 'disc': ('86878a', 1, .32, {}), 'caliper': ('3a3c40', .6, .5, {}),
 'glass': ('1d2422', 0, .02, dict(glass=.82)), 'glassdark': ('0b0d0d', 0, .02, dict(glass=.35)), 'lens': ('ffffff', 0, .02, dict(glass=.97)), 'lensred': ('7a0406', 0, .06, dict(glass=.55)), 'reflector': ('d8dade', 1, .12, {}),
 'led': ('ffffff', 0, .4, dict(emit=('eef4ff', 14))), 'lowbeam': ('ffffff', 0, .2, dict(emit=('f2f6ff', 60))), 'tail': ('ff1a10', 0, .4, dict(emit=('ff0a06', 5))), 'amber': ('c05a08', 0, .3, dict(emit=('ff7a10', 0))),
 'plate': ('e8e9ea', 0, .4, {}), 'under': ('0c0d0e', .1, .8, {}), 'mirror': ('f2f4f6', 1, .015, {}),
 'soft': ('1b1c1e', 0, .70, dict(bump=(700, .16))), 'soft2': ('3a3632', 0, .70, dict(bump=(700, .14))), 'leather': ('2a2b2e', 0, .48, dict(bump=(420, .12))), 'leather2': ('4b443d', 0, .50, dict(bump=(420, .12))), 'stitch': ('8d8577', 0, .8, {}),
 'cloth': ('8b8984', 0, .95, dict(bump=(1800, .25))), 'carpet': ('121214', 0, 1, dict(bump=(1300, .7))), 'piano': ('060607', 0, .08, dict(coat=.5)), 'satin': ('8f9296', 1, .30, {}), 'gauge': ('020203', 0, .3, {}), 'belt': ('17181a', 0, .8, dict(bump=(2500, .3))),
 'button': ('1c1d1f', 0, .45, {}), 'icon': ('dfe6ea', 0, .5, dict(emit=('dbe6ee', .55))), 'ambient': ('ffb070', 0, .5, dict(emit=('ff9a50', .8))), 'wood': ('2e2119', 0, .35, dict(coat=.3)),
 'screen': ('000000', 0, .12, dict(img=('screen.png', 1.0))), 'cluster': ('000000', 0, .10, dict(img=('cluster.png', 1.0))),
}
def material(name, day=False):
    m = bpy.data.materials.get(name)
    if m: return m
    col, met, ro, ex = MATS[name]; m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree; b = n.nodes['Principled BSDF']; I = b.inputs
    I['Base Color'].default_value = lin(col); I['Metallic'].default_value = met; I['Roughness'].default_value = ro
    if 'coat' in ex: I['Coat Weight'].default_value = ex['coat']; I['Coat Roughness'].default_value = .02
    if 'emit' in ex: I['Emission Color'].default_value = lin(ex['emit'][0]); I['Emission Strength'].default_value = ex['emit'][1]
    if 'glass' in ex:
        # thin sheet: straight-through tint plus a reflection
        o = n.nodes['Material Output']; t = n.nodes.new('ShaderNodeBsdfTransparent'); t.inputs[0].default_value = (*[ex['glass']*(1 if name != 'lensred' else k) for k in ((1, 1, .98) if name != 'lensred' else (1.2, .05, .04))], 1)
        g = n.nodes.new('ShaderNodeBsdfGlossy'); g.inputs['Roughness'].default_value = ro; f = n.nodes.new('ShaderNodeFresnel'); f.inputs[0].default_value = 1.5; x = n.nodes.new('ShaderNodeMixShader')
        n.links.new(f.outputs[0], x.inputs[0]); n.links.new(t.outputs[0], x.inputs[1]); n.links.new(g.outputs[0], x.inputs[2]); n.links.new(x.outputs[0], o.inputs[0])
    if 'bump' in ex:
        t = n.nodes.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = ex['bump'][0]; t.inputs['Detail'].default_value = 1; c = n.nodes.new('ShaderNodeTexCoord'); u = n.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = ex['bump'][1]; u.inputs['Distance'].default_value = .001
        n.links.new(c.outputs['Object'], t.inputs['Vector']); n.links.new(t.outputs['Fac'], u.inputs['Height']); n.links.new(u.outputs[0], I['Normal'])
    if 'img' in ex:
        p = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'out', ex['img'][0]); t = n.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(p); n.links.new(t.outputs[0], I['Emission Color']); I['Emission Strength'].default_value = ex['img'][1]
    m['spec'] = name; return m
def build(M, coll=None, only=None):
    """One object per part, one slot per material, exact normals."""
    parts = {}
    for (p, m), fs in M.d.items(): parts.setdefault(p, []).append((m, merge([(v, f, n) for v, f, n, u in fs]), np.concatenate([u if u is not None else np.zeros((len(v), 2)) for v, f, n, u in fs])))
    obs = {}
    for p, ms in parts.items():
        V = np.concatenate([a[1][0] for a in ms]); N = np.concatenate([a[1][2] for a in ms]); UV = np.concatenate([a[2] for a in ms]); F, MI, b = [], [], 0
        for i, (m, (v, f, n), u) in enumerate(ms): F.append(f+b); MI += [i]*len(f); b += len(v)
        F = np.concatenate(F); o = PIV.get(p, A(0, 0, 0)); W = (V-o)[:, [1, 0, 2]]*A(1, -1, 1); NW = N[:, [1, 0, 2]]*A(1, -1, 1)
        me = bpy.data.meshes.new(p); me.vertices.add(len(W)); me.vertices.foreach_set('co', W.astype('f').ravel()); me.loops.add(len(F)*3); me.loops.foreach_set('vertex_index', F.ravel().astype('i')); me.polygons.add(len(F))
        me.polygons.foreach_set('loop_start', np.arange(0, len(F)*3, 3).astype('i')); me.polygons.foreach_set('loop_total', np.full(len(F), 3, 'i')); me.polygons.foreach_set('material_index', np.array(MI, 'i')); me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
        uvl = me.uv_layers.new(name='UVMap'); uvl.data.foreach_set('uv', UV[F.ravel()].astype('f').ravel())
        me.update(); me.validate(clean_customdata=False); 
        for m, _, _ in ms: me.materials.append(material(m))
        me.use_auto_smooth = True
        if len(me.loops) == F.size: me.normals_split_custom_set_from_vertices(unit(NW).tolist())
        else: print('  mesh changed by validate', p, len(me.loops), F.size)
        for nm, o in INST.get(p, [(p, o)]):
            ob = bpy.data.objects.new(nm, me); ob.location = (o[1], -o[0], o[2]); (coll or bpy.context.scene.collection).objects.link(ob); obs[nm] = ob
    return obs
PIV = {}
INST = {k+s: [(k+'_'+a+s, (x, y*TK, .335)) for a, x in (('F', 1.52), ('R', -1.31))] for TK in (.795,) for k in ('wheel', 'brake') for s, y in (('_L', 1), ('_R', -1))}
def wpos(p): return Vector((p[1], -p[0], p[2]))
def camera(eye, at, fov, ortho=None):
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('cam', c); bpy.context.scene.collection.objects.link(o); o.location = wpos(eye); d = wpos(at)-wpos(eye); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); c.angle = math.radians(fov); c.clip_start = .02; c.sensor_fit = 'HORIZONTAL'
    bpy.context.scene.camera = o; return o
def area(p, at, size, power, col=(1, 1, 1)):
    l = bpy.data.lights.new('a', 'AREA'); l.size = size[0]; l.shape = 'RECTANGLE'; l.size_y = size[1]; l.energy = power; l.color = col; o = bpy.data.objects.new('a', l); bpy.context.scene.collection.objects.link(o); o.location = wpos(p); o.rotation_euler = (wpos(at)-wpos(p)).to_track_quat('-Z', 'Y').to_euler(); return o
def setup(w, h, spp, threads=2):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = spp; s.render.resolution_x = w; s.render.resolution_y = h; s.render.threads_mode = 'FIXED'; s.render.threads = threads; s.cycles.max_bounces = 8; s.cycles.transparent_max_bounces = 16; s.cycles.caustics_reflective = False; s.cycles.caustics_refractive = False; s.cycles.sample_clamp_indirect = 4
    s.cycles.use_adaptive_sampling = True; s.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in s.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
    try: s.cycles.use_denoising = True; s.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception as e: print('no denoiser', e); s.cycles.use_denoising = False
def world_day(strength=.35, sun=35, rot_=140):
    w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True; n = w.node_tree; t = n.nodes.new('ShaderNodeTexSky'); t.sky_type = 'NISHITA'; t.sun_elevation = math.radians(sun); t.sun_rotation = math.radians(rot_); t.sun_size = math.radians(1.2); n.links.new(t.outputs[0], n.nodes['Background'].inputs[0]); n.nodes['Background'].inputs[1].default_value = strength
def world_flat(col, k):
    w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = col; w.node_tree.nodes['Background'].inputs[1].default_value = k
def ground(col='55565a', rough=.9, size=60, z=0):
    me = bpy.data.meshes.new('g'); me.from_pydata([(-size, -size, z), (size, -size, z), (size, size, z), (-size, size, z)], [], [(0, 1, 2, 3)]); o = bpy.data.objects.new('ground', me); m = bpy.data.materials.new('ground'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = lin(col); b.inputs['Roughness'].default_value = rough; me.materials.append(m); bpy.context.scene.collection.objects.link(o); return o
def shot(path):
    t = time.time(); bpy.context.scene.render.filepath = path; bpy.context.scene.render.image_settings.file_format = 'PNG'; bpy.ops.render.render(write_still=True); print('shot', path, round(time.time()-t, 1), 's')
