import sys; sys.path.insert(0, __file__.rsplit('/', 1)[0])
from geo import *; import body, rend, time, details as d
t = time.time(); M = Mesh(); body.exterior(M); body.greenhouse(M)
for f in ('headlamp', 'taillamp', 'openings', 'mirrors', 'handles', 'trims', 'underside'): getattr(d, f)(M)
d.wheel(M, 'wheel_L'); d.brake(M, 'brake_L')
for k in list(M.d):
    if k[0] in ('wheel_L', 'brake_L'): M.d[(k[0][:-1]+'R', k[1])] = [(v*A(1, -1, 1), f[:, ::-1], n*A(1, -1, 1), u) for v, f, n, u in M.d[k]]
print({'%s/%s' % k: sum(len(f[1]) for f in v) for k, v in M.d.items()}, time.time()-t)
import bpy; bpy.ops.wm.read_factory_settings(use_empty=True)
rend.build(M); rend.setup(1200, 640, int(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else 24); rend.world_day(.12, 28, 150); rend.ground('3a3b3d'); 
bpy.context.scene.view_settings.exposure = 0
O = __file__.rsplit('/', 2)[0]+'/shots/'; pick = sys.argv[sys.argv.index('--')+2:] if '--' in sys.argv else []
for nm, e, a, f in (('t_f', (5.0, 3.0, 1.35), (0.15, 0, .62), 42), ('t_s', (0, 8, 1.0), (0, 0, .70), 36), ('t_r', (-5.0, 3.0, 1.5), (-.15, 0, .66), 42), ('t_n', (3.9, 1.6, .9), (1.8, .4, .62), 40), ('t_w', (1.9, 2.6, .55), (1.45, .8, .5), 40), ('t_b', (-4.1, 1.4, .95), (-2.1, .35, .72), 40)):
    if pick and nm not in pick: continue
    rend.camera(e, a, f); rend.shot(O+nm+'.png')
