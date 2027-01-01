"""Add seven independent facial clips to a carved quadruped with eyes and jaws.

    python3 scripts/lathe/animal-face.py animal.glb out.glb

Works on the packed WebP model as well as the uncompressed carving. Does not rebake
its atlas or modify the existing body clips. Coordinates are in the bind mesh frame.
"""
import sys
import numpy as np
from face import Skin, smooth
from glb import Glb


def quaternion(r):
    """Quaternion for a rotation matrix. The head can be almost a half turn."""
    x, y, z = np.diag(r)
    xy, xz, yz = (r + r.T)[(0, 0, 1), (1, 2, 2)]
    a, b, c = (r - r.T)[(2, 0, 1), (1, 2, 0)]
    q = np.array([[1+x-y-z, xy, xz, a], [xy, 1-x+y-z, yz, b],
                  [xz, yz, 1-x-y+z, c], [a, b, c, 1+x+y+z]])
    v = q[np.argmax(np.diag(q))]
    return v / np.linalg.norm(v)


def rotate(axis, degrees):
    a = np.radians(degrees)
    x, y, z = np.asarray(axis) / np.linalg.norm(axis)
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(a)*k + (1-np.cos(a))*(k @ k)


class Rig:
    def __init__(self, g):
        self.g = g
        self.doc = g.g
        self.nodes = g.g['nodes']
        if len(g.g['skins']) != 1 or any(len(m['primitives']) != 1 for m in g.g['meshes']):
            raise ValueError('Run on the single-stage carving before making LODs')
        self.skin = g.g['skins'][0]
        self.joints = self.skin['joints']
        self.ids = {self.nodes[n]['name'].lower(): i for i, n in enumerate(self.joints)}
        self.bind = list(g.acc(self.skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1))
        self.new = {}
        if len(self.joints) + 9 > 128 or any(n.startswith('face_') for n in self.ids):
            raise ValueError('Expected an unmodified carving with room for nine joints')
        if any(a['name'].startswith('Face_') for a in self.doc.get('animations', [])):
            raise ValueError('This model already has face clips')

    def put(self, data, kind, dtype='f4', target=None, limits=False, normalized=False):
        a = np.asarray(data, dtype=dtype)
        view = {'buffer': 0, 'byteLength': a.nbytes}
        if target:
            view['target'] = target
        i = len(self.doc['bufferViews'])
        self.doc['bufferViews'].append(view)
        self.g.new[i] = a.tobytes()
        code = {'f4': 5126, 'u1': 5121, 'u2': 5123, 'u4': 5125}[dtype]
        acc = {'bufferView': i, 'componentType': code, 'count': len(a), 'type': kind}
        if limits:
            acc.update(min=a.min(0).reshape(-1).tolist(), max=a.max(0).reshape(-1).tolist())
        if normalized:
            acc['normalized'] = True
        self.doc['accessors'].append(acc)
        return len(self.doc['accessors']) - 1

    def replace(self, old, *args, **kwargs):
        # A packed animal has a dedicated view for each stream. Reuse it so
        # the old geometry does not ship alongside the edited geometry.
        accs = self.doc['accessors']
        view = accs[old]['bufferView']
        if sum(a.get('bufferView') == view for a in accs) != 1:
            return self.put(*args, **kwargs)
        self.put(*args, **kwargs)
        accs[old] = accs.pop()
        accs[old]['bufferView'] = view
        views = self.doc['bufferViews']
        self.g.new[view] = self.g.new.pop(len(views)-1)
        views[view] = views.pop()
        return old

    def bone(self, name, parent, pivot):
        # Orient the child along mesh axes at bind, even for the rotated source jaw.
        mat = self.bind[parent]
        r = mat[:3, :3]
        t = (mat @ np.r_[pivot, 1])[:3]
        i = len(self.joints)
        node = len(self.nodes)
        self.nodes[self.joints[parent]].setdefault('children', []).append(node)
        self.nodes.append(dict(name='face_'+name, translation=t.tolist(), rotation=quaternion(r).tolist()))
        self.joints.append(node)
        inv = np.eye(4)
        inv[:3, 3] = -pivot
        self.bind.append(inv)
        self.new[name] = (node, r, t)
        return i

    def clip(self, name, keys):
        samplers, channels = [], []
        times = self.put(np.array([k[0] for k in keys])[:, None], 'SCALAR', limits=True)
        for key, (node, r, t) in self.new.items():
            rot, pos = [], []
            for _, pose in keys:
                turn, shift = pose.get(key, (np.eye(3), np.zeros(3)))
                q = quaternion(r @ turn)
                if rot and np.dot(rot[-1], q) < 0:
                    q = -q
                rot.append(q)
                pos.append(t + r @ shift)
            for path, series, kind in [('rotation', rot, 'VEC4'), ('translation', pos, 'VEC3')]:
                channels.append(dict(sampler=len(samplers), target=dict(node=node, path=path)))
                samplers.append(dict(input=times, output=self.put(series, kind), interpolation='LINEAR'))
        self.doc.setdefault('animations', []).append(dict(name='Face_'+name, channels=channels, samplers=samplers))

    def write_mesh(self, m, geometry=False):
        # Keep four influences and exact byte sums, also at UV seams.
        idx = np.argsort(-m.W, axis=1, kind='stable')[:, :4]
        w = np.take_along_axis(m.W, idx, axis=1)
        q = np.floor(255*w/w.sum(1, keepdims=True))
        q[:, 0] += 255-q.sum(1)
        a = m.p['attributes']
        a['JOINTS_0'] = self.replace(a['JOINTS_0'], np.where(q, idx, 0), 'VEC4', 'u1', 34962)
        a['WEIGHTS_0'] = self.replace(a['WEIGHTS_0'], q, 'VEC4', 'u1', 34962, normalized=True)
        a['POSITION'] = self.replace(a['POSITION'], m.P, 'VEC3', 'f4', 34962, limits=True)
        if geometry:
            a['NORMAL'] = self.replace(a['NORMAL'], m.N, 'VEC3', 'f4', 34962)
            a['TEXCOORD_0'] = self.replace(a['TEXCOORD_0'], m.T, 'VEC2', 'f4', 34962)
            m.p['indices'] = self.replace(m.p['indices'], m.I.reshape(-1, 1), 'SCALAR', 'u2' if len(m.P) < 65536 else 'u4', 34963)


def patch(mesh, p, normals, uv, joint):
    """Append a curved strip in the skin's existing primitive and atlas."""
    rows, cols, _ = p.shape
    weights = np.zeros((rows*cols, 128))
    weights[:, joint] = 1
    base = mesh.add(p.reshape(-1, 3), normals.reshape(-1, 3), np.tile(uv, (rows*cols, 1)), weights)
    faces = []
    for row in range(rows-1):
        for col in range(cols-1):
            j = base+row*cols+col
            for a, b, c in [(j, j+1, j+cols), (j+cols, j+1, j+cols+1)]:
                cross = np.cross(mesh.P[b]-mesh.P[a], mesh.P[c]-mesh.P[a])
                faces.append((a, b, c) if cross @ mesh.N[a] > 0 else (a, c, b))
    mesh.I = np.vstack((mesh.I, faces))


def build(src, dst):
    g = Glb(src)
    rig = Rig(g)
    meshes = {m['name'].lower(): Skin(g, i) for i, m in enumerate(g.g['meshes'])}
    body = meshes['body']
    head = rig.ids['head']
    if 'jaw' not in rig.ids or 'teeth' not in meshes:
        raise ValueError('Carve with jaws enabled to include the mouth lining and teeth')
    jaw = rig.ids['jaw']
    before = len(body.I)
    p = body.P
    eyes = [meshes['eye-left'], meshes['eye-right']]
    centers = [(m.P.max(0)+m.P.min(0))/2 for m in eyes]
    gap = abs(centers[0][0]-centers[1][0])
    center = np.mean(centers, axis=0)
    x, y, z = ((p-center)/gap).T
    hinge = np.linalg.inv(rig.bind[jaw])[:3, 3]
    # Layer jaw motion on the animal's existing hinge. Preserve the original
    # mouth lining and upper/lower teeth, including their individual weights.
    lower = rig.bone('jaw', jaw, hinge)
    for m in meshes.values():
        m.W[:, lower] = m.W[:, jaw]
        m.W[:, jaw] = 0
    nose = p[(body.W[:, head] > .45) & (abs(x) < .35)]
    if not len(nose) or gap < 1e-5:
        raise ValueError('Could not measure the snout or the eye spacing')
    tip = nose[nose[:, 2] > nose[:, 2].max()-.08*gap].mean(0)
    snout = rig.bone('nose', head, tip)
    def transfer(joint, fraction):
        take = body.W[:, head]*fraction
        body.W[:, head] -= take
        body.W[:, joint] += take
    transfer(snout, smooth(.92, .22, np.linalg.norm(p-tip, axis=1)/gap))
    for side, sign in [('l', 1), ('r', -1)]:
        pivot = center + gap*np.array([.76*sign,.28,-.5])
        ear = rig.bone('ear_'+side, head, pivot)
        outside = smooth(.67,1.02,x*sign) * smooth(-.68,.02,y)
        behind = smooth(.06,-.46,z)*smooth(-2.1,-1.32,z)
        influence = behind*np.maximum(outside, smooth(.32,.79,y)*smooth(.22,.62,x*sign))
        influence *= smooth(-.58,-.11,y)
        body.W *= 1-influence[:,None]
        body.W[:,ear] += influence
    # The eye spheres in the packed dog sit partly behind the painted skin.
    # Seat each at the local front surface, then close an upper lid over it.
    axes = {}
    # Both eyes recede very slightly during a blink. Otherwise irregular
    # highlights poke through the moving lid near the outside corner.
    for m, c in zip(eyes, centers):
        sign = 1 if c[0] > center[0] else -1
        side = 'l' if sign > 0 else 'r'
        radius = np.ptp(m.P, axis=0).max()/2
        near = np.linalg.norm((p-c)[:, :2], axis=1) < radius*.55
        depth = np.percentile(p[near, 2], 95) if near.any() else c[2]+radius*.75
        shift = np.clip(depth-c[2]-radius*.60, 0, .26*radius)
        m.P[:, 2] += shift
        c[2] += shift
        lid = rig.bone('lid_'+side, head, c)
        frame = rotate([0,1,0], sign*35)
        retract = rig.bone('retract_'+side, head, c)
        m.W[:,retract] = m.W[:,head]
        m.W[:,head] = 0
        axes[side] = frame
        u, v = np.meshgrid(np.linspace(-1.54,1.54,17), np.linspace(1.02,3.3,11))
        n = np.stack((np.sin(u), np.sin(v)*np.cos(u), np.cos(v)*np.cos(u)), -1) @ frame.T
        uv = body.T[np.argmin(np.linalg.norm(p-(c+radius*np.array([0,1.15,.6])), axis=1))]
        patch(body, c+n*radius*1.08, n, uv, lid)
        # The edge of the lid curves downward at the centre. Tuck this narrow
        # strip behind the brow with the lid open. Sample dark fur at the nose.
        arc = np.linspace(-1.43,1.43,19)[None, :]
        angle = 2.05 - .20*np.cos(arc) + np.array([[0],[.105]])
        n = np.stack([np.broadcast_to(np.sin(arc), angle.shape),
                      np.sin(angle)*np.cos(arc), np.cos(angle)*np.cos(arc)], -1) @ frame.T
        rim = body.T[np.argmin(np.linalg.norm(p-tip, axis=1))]
        patch(body, c+n*radius*1.102, n, rim, lid)
    tongue = rig.bone('tongue', lower, hinge)
    # Keep the continuous painted tongue attached to the floor of the mouth.
    # Use positions, not atlas colors, so coincident UV seam vertices agree.
    teeth = meshes['teeth']
    low = teeth.P[teeth.W[:,lower] > .5]
    reach = low[:,2].max() - hinge[2]
    if reach <= 0:
        raise ValueError('Expected the lower teeth in front of the jaw hinge')
    front = smooth(.4,1.05,(p[:,2]-hinge[2])/reach)
    base = smooth(low[:,1].min()-.21*gap, low[:,1].min()-.05*gap, p[:,1])
    take = body.W[:len(p),lower]*front*base*smooth(.30,.13,abs(x))
    body.W[:len(p),lower] -= take
    body.W[:len(p),tongue] += take
    clips(rig, gap, axes)
    rig.skin['inverseBindMatrices'] = rig.replace(rig.skin['inverseBindMatrices'], np.array(rig.bind).transpose(0,2,1).reshape(-1,16), 'MAT4')
    for m in meshes.values():
        rig.write_mesh(m, m is body)
    extra = len(body.I)-before
    assert extra <= 1000
    print(f'{extra} extra triangles, {len(rig.new)} new joints')
    g.save(dst)


def clips(rig, gap, axes):
    def pose(blink=0, ears=0, jaw=0, sniff=0, tongue=0, bias=0):
        zero = np.zeros(3)
        result = {
            'jaw': (rotate([1,0,0], jaw-7), zero),
            'nose': (rotate([1,0,0], -sniff*5), gap*np.array([0,.062,.044])*sniff),
            'tongue': (rotate([1,0,0], tongue*5), gap*np.array([0,-.04,.17])*tongue),
        }
        for side, sign in [('l',1), ('r',-1)]:
            frame = axes[side]
            result['lid_'+side] = (rotate(frame[:, 0], 122*blink), zero)
            result['retract_'+side] = (np.eye(3), -frame[:, 2]*gap*.058*blink**2)
            flick = ears + bias*sign
            result['ear_'+side] = (rotate([0,1,0], -sign*flick*12) @ rotate([0,0,1], sign*flick*29),
                                    gap*np.array([sign*.035,.13,.035])*flick)
        return result

    idle = [(0, pose()), (.85,pose(ears=.16,bias=.14))]
    for t in [1.45,4.3,4.72,8.6]:
        idle.extend([(t,pose()), (t+.09,pose(1)), (t+.14,pose(1)), (t+.29,pose())])
        if t in (1.45,4.72):
            idle.extend([(t+.85,pose(ears=.22,bias=-.18)),(t+1.3,pose())])
    rig.clip('Idle', idle + [(10,pose())])
    rig.clip('Blink', [(t,pose(b)) for t,b in [(0,0),(.055,.51),(.09,1),(.14,1),(.22,.42),(.32,0)]])
    rig.clip('Listen', [(0,pose()),(.18,pose(ears=.6,bias=.38)),(.52,pose(ears=.88,bias=-.2)),
                        (.9,pose(ears=.83,bias=.12)),(1.3,pose())])
    rig.clip('Pant', [(0,pose()),(.16,pose(jaw=5,tongue=.65)),(.33,pose(jaw=22,tongue=1)),
                      (.49,pose(jaw=4,tongue=.61)),(.67,pose(jaw=21,tongue=.98)),(.9,pose())])
    rig.clip('Yawn', [(0,pose()),(.35,pose(.3,-.12,10)),(.88,pose(.92,-.4,30,tongue=.26)),
                      (1.12,pose(1,-.52,36,tongue=.38)),(1.55,pose(.7,-.32,25)),(2.1,pose())])
    rig.clip('Sniff', [(t,pose(sniff=v,ears=v*.19)) for t,v in
                       [(0,0),(.1,.9),(.18,-.25),(.3,1),(.39,-.25),(.53,.8),(.7,0)]])
    rig.clip('Growl', [(0,pose()),(.28,pose(.29,-.56,3,1.1)),(.58,pose(.42,-.85,11,2.35)),
                       (.77,pose(.33,-.81,5,1.25)),(.98,pose(.4,-.75,6,1.65)),(1.35,pose())])


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    build(*sys.argv[1:])
