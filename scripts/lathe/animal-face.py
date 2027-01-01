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
        if ('MSFT_lod' in g.g.get('extensionsUsed', []) or len(g.g['skins']) != 1
                or any(len(m['primitives']) != 1 for m in g.g['meshes'])):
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


def fur_lid(body, faces, c, radius, frame, lid, rim):
    """Make a shallow cap in closed pose. Fold fur from either side of the
    crease onto it, sampling one atlas island per quad even on a UV seam."""
    back = rotate([1,0,0], -122).T @ frame.T
    # Some carvings retain a raised, painted eye beneath the eyeball mesh.
    # Clear that ridge too, including the chords between adjacent lid rows.
    local = (body.P[:faces.max()+1]-c) @ frame/radius
    x, y, z = local.T
    core = x*x+y*y < .72**2
    crown = np.clip(np.max((z+.43*x*x+.46*y*y)[core], initial=0)+.05, .86, .99)
    def cap(x, y, offset=0):
        z = crown-.43*x*x-.46*y*y
        normal = np.stack([.86*x, .92*y, np.ones_like(x)], -1)
        n = normal / np.linalg.norm(normal, axis=-1, keepdims=True)
        return c + radius*np.stack([x,y,z+offset], -1) @ back, n @ back

    triangles = local[faces]
    centers = triangles.mean(1)
    nearby = np.linalg.norm(centers-[0,0,.5], axis=1) < 2.2
    if nearby.any():
        faces, triangles, centers = faces[nearby], triangles[nearby], centers[nearby]
    # Work in the tangent plane. Prefer the triangle containing each cell
    # centre and keep its UV gradient across the complete cell. Clamping
    # individual vertices to triangle edges makes a visible checkerboard.
    xy = triangles[:,:,:2]
    inv = np.linalg.pinv(xy[:,1:]-xy[:,:1])
    unstable = np.linalg.norm(inv,axis=(1,2)) > 90
    # Each row starts at the meeting line and moves towards its brow or cheek.
    # Mirror a narrow band of the coat back into the socket, keeping its stripes.
    for sign in (-1,1):
        x, t = np.meshgrid(np.linspace(-1.2,1.2,13), np.linspace(0,1,6))
        crease = -.19+.14*x*x
        y = crease*(1-t)+sign*1.22*t
        pos, norm = cap(x,y)
        src = np.stack([x, sign*(1.43-.47*t)], -1)
        stride = x.shape[1]
        cells = np.arange(x.size).reshape(x.shape)[:-1,:-1].reshape(-1,1)+[0,1,stride,stride+1]
        target = src.reshape(-1,2)[cells]
        delta = target.mean(1)[:,None]-xy[:,0]
        uvw = np.einsum('cfi,fij->cfj', delta, inv)
        outside = np.maximum(-uvw,0).sum(2)+np.maximum(uvw.sum(2)-1,0)
        score = outside+unstable*3+abs(centers[:,2]-.45)*.06+np.linalg.norm(delta,axis=2)*.01
        pick = score.argmin(1)
        bary = (target-xy[pick,:1]) @ inv[pick]
        chart = body.T[faces[pick]]
        uv = chart[:,:1]+bary @ (chart[:,1:]-chart[:,:1])
        uv = np.clip(uv,0,1)
        ids = cells.ravel()
        weights = np.zeros((len(ids),128))
        weights[:,lid] = 1
        base = body.add(pos.reshape(-1,3)[ids], norm.reshape(-1,3)[ids], uv.reshape(-1,2), weights)
        order = [0,1,2,2,1,3] if sign > 0 else [0,2,1,2,3,1]
        body.I = np.vstack((body.I, (base+4*np.arange(len(cells))[:,None]+order).reshape(-1,3)))

    x, edge = np.meshgrid(np.linspace(-1.03,1.03,19), [-1,1])
    y = -.19+.14*x*x + edge*(.052-.032*x*x)
    patch(body, *cap(x,y,.019), rim, lid)


def cut_lips(body, mid, height, depth, gap):
    """Split the front of a closed muzzle at the lip line. Duplicate the line
    for the moving lip, including its UV seams. Keep the corners together."""
    def distance(p):
        u = (p[:,0]-mid)/gap
        # Two gently rounded whisker pads meet in a small notch.
        return p[:,1]-height + gap*.04*np.sin(u*8)**2

    def crossings(a, b):
        d = distance(a)
        lo, hi = np.zeros(len(a)), np.ones(len(a))
        for _ in range(22):
            t = (lo+hi)/2
            same = d*distance(a+t[:,None]*(b-a)) > 0
            lo, hi = np.where(same,t,lo), np.where(same,hi,t)
        x, _, z = (a+t[:,None]*(b-a)).T
        inside = (abs(x-mid) < .39*gap) & (z > depth-.41*gap)
        return np.where(inside & (t > .0001) & (t < .9999), t, np.nan)

    body.split(crossings)
    x, y, z = body.P.T
    edge = np.flatnonzero((abs(distance(body.P))<gap*.0001) & (abs(x-mid)<gap*.39) & (z>depth-gap*.41))
    if len(edge) < 4:
        raise ValueError('No continuous lip line below the nose')
    twin = np.full(len(x), -1)
    twin[edge] = body.add(body.P[edge], body.N[edge], body.T[edge], body.W[edge])+np.arange(len(edge))
    under = distance(body.P)[body.I].mean(1) < 0
    faces = body.I[under]
    body.I[under] = np.where(twin[faces]>=0, twin[faces], faces)
    low = distance(body.P) < 0
    low[edge] = False
    low[twin[edge]] = True
    return edge, twin[edge], low


def line_mouth(g, body, head, jaw, tongue, cut, hinge, gap):
    """Join upper lip to lower via a recessed strip, add canines and tongue.
    Use existing swatches. The atlas stays byte identical."""
    upper, lower, _ = cut
    base = body.P[upper]
    # Join in order along the arc. Never bridge separately across a UV split.
    _, unique = np.unique(np.round(base/gap,5), axis=0, return_index=True)
    order = unique[np.argsort(base[unique,0])]
    upper, lower = upper[order], lower[order]
    arc = body.P[upper]
    center = arc[len(arc)//2].copy()
    center[0] = hinge[0]
    center[2] = arc[:,2].max()
    tex = g.g['textures'][g.g['materials'][body.p['material']]['pbrMetallicRoughness']['baseColorTexture']['index']]
    source = tex['source'] if 'source' in tex else tex['extensions']['EXT_texture_webp']['source']
    image = g.picture(source)
    # Sample texel centres to avoid picking up unrelated neighbouring patches
    # when bilinear filtering the tiny teeth and tongue.
    stride = max(1, min(image.shape[:2])//512)
    colors = image[::stride,::stride]
    def color(r, green, b):
        d = np.sum((colors-[r,green,b])**2, axis=-1)
        y, x = np.unravel_index(np.argmin(d), d.shape)
        return (np.array([x,y])*stride+.5)/image.shape[1::-1]
    dark, ivory, rose = color(48,20,20), color(225,211,191), color(182,84,101)
    n = len(arc)
    recess = arc.copy()
    # Roll the lining into the cheeks instead of a flat slot across the muzzle.
    width = np.abs(arc[:,0]-hinge[0])
    corner = smooth(.46,1,width/width.max())
    recess[:,2] -= gap*(.32-.24*corner)
    recess[:,0] += np.sign(arc[:,0]-hinge[0])*gap*.045*corner
    norm = np.tile([0.,0.,1.],(n,1))
    indices = []
    for points, weights in [(arc,body.W[upper]), (recess,(body.W[upper]+body.W[lower])/2),
                            (arc,body.W[lower])]:
        indices.append(body.add(points, norm, np.tile(dark,(n,1)), weights)+np.arange(n))
    for top, bottom in zip(indices, indices[1:]):
        body.I = np.vstack((body.I, np.stack([top[:-1],bottom[:-1],top[1:]],1),
                            np.stack([top[1:],bottom[:-1],bottom[1:]],1)))
    for side in (-1,1):
        for bone, direction in [(head,-1),(jaw,1)]:
            t, f = np.meshgrid(np.linspace(0,2*np.pi,7),[0,1])
            radius = (.036-.031*f)*gap
            x = side*(.20 if direction < 0 else .14)*gap
            p = np.stack([x+radius*np.cos(t), direction*(f*.10-.025)*gap,
                          radius*np.sin(t)-.143*gap],-1)
            normals = np.stack([np.cos(t),direction*.3*np.ones_like(t),np.sin(t)],-1)
            patch(body, center+p, normals/np.linalg.norm(normals,axis=-1,keepdims=True), ivory, bone)
    u, v = np.meshgrid(np.linspace(-1,1,13),np.linspace(0,1,7))
    bend = v**4
    p = np.stack([u*(.18-.08*bend), .07+.045*(1-u*u)-.038*bend,
                  -.37+.31*v-.07*u*u], -1)*gap
    normals = np.stack([.46*u, np.ones_like(u), .6*v**3],-1)
    patch(body, center+p, normals/np.linalg.norm(normals,axis=-1,keepdims=True), rose, tongue)


def build(src, dst):
    g = Glb(src)
    rig = Rig(g)
    meshes = {m['name'].lower(): Skin(g, i) for i, m in enumerate(g.g['meshes'])}
    body = meshes['body']
    head = rig.ids['head']
    jaw = rig.ids.get('jaw') if 'teeth' in meshes else None
    closed = jaw is None
    before = len(body.I)
    p = body.P
    eyes = [meshes['eye-left'], meshes['eye-right']]
    centers = [(m.P.max(0)+m.P.min(0))/2 for m in eyes]
    gap = abs(centers[0][0]-centers[1][0])
    center = np.mean(centers, axis=0)
    if gap < 1e-5:
        raise ValueError('Could not measure eye spacing')
    nose = p[(body.W[:,head] > .45) & (abs(p[:,0]-center[0]) < .35*gap)]
    if not len(nose):
        raise ValueError('Could not measure the snout')
    tip = nose[nose[:,2] > nose[:,2].max()-.08*gap].mean(0)
    if closed:
        # A short muzzle with closed lips, as drawn on the harbor cat.
        height = min(tip[1]-.24*gap, center[1]-.44*gap)
        hinge = np.array([center[0], height+.08*gap, tip[2]-.85*gap])
        cut = cut_lips(body, center[0], height, tip[2], gap)
        p = body.P
        lower = rig.bone('jaw', head, hinge)
        width = abs(p[:,0]-center[0])/gap
        front = smooth(-.08,.44,(p[:,2]-hinge[2])/gap)
        throat = smooth(-.65,-.30,(p[:,1]-height)/gap)
        # Stop the opening before either end of the cut.
        extent = np.min([center[0]-p[cut[0],0].min(), p[cut[0],0].max()-center[0]])/gap
        if extent < .14:
            raise ValueError('The cut misses one side of the muzzle')
        # The chin below the split is wider than the parted lips.
        # Let the pad behind each corner stretch with the chin. The edge
        # itself stays pinned at the two ends so a yawn cannot split the cheek.
        chin = smooth(height-.04*gap,height-.21*gap,p[:,1])
        chin[cut[1]] = 0
        take = body.W[:,head]*front*throat*cut[2]*smooth(extent+.32*chin,.10+.13*chin,width)
        body.W[:,head] -= take
        body.W[:,lower] = take
    else:
        hinge = np.linalg.inv(rig.bind[jaw])[:3, 3]
        # Move the source lining and both rows of teeth with their own jaw weights.
        lower = rig.bone('jaw', jaw, hinge)
        for m in meshes.values():
            m.W[:, lower] = m.W[:, jaw]
            m.W[:, jaw] = 0
    x, y, z = ((p-center)/gap).T
    snout = rig.bone('nose', head, tip)
    def transfer(joint, fraction):
        take = body.W[:, head]*fraction
        body.W[:, head] -= take
        body.W[:, joint] += take
    muzzle = smooth(.92, .22, np.linalg.norm(p-tip, axis=1)/gap)
    if closed:
        muzzle *= smooth(height+.005*gap, height+.17*gap, p[:,1])
    transfer(snout, muzzle)
    for side, sign in [('l', 1), ('r', -1)]:
        pivot = center + gap*np.array([.76*sign,.28,-.5])
        ear = rig.bone('ear_'+side, head, pivot)
        outside = smooth(.67,1.02,x*sign) * smooth(-.68,.02,y)
        behind = smooth(.06,-.46,z)*smooth(-2.1,-1.32,z)
        influence = behind*np.maximum(outside, smooth(.32,.79,y)*smooth(.22,.62,x*sign))
        influence *= smooth(-.58,-.11,y)
        if closed:
            influence *= smooth(.36,.82,y)
        body.W *= 1-influence[:,None]
        body.W[:,ear] += influence
    # The eye spheres in the packed dog sit partly behind the painted skin.
    # Seat each at the local front surface, then close an upper lid over it.
    axes = {}
    coat = body.I
    # Use the dark nostril rather than the pink centre of a cat's nose.
    mat = g.g['materials'][body.p['material']]
    tex = g.g['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]
    image = g.picture(tex['source'] if 'source' in tex else tex['extensions']['EXT_texture_webp']['source'])
    lip = body.T[np.linalg.norm(p-tip,axis=1) < .23*gap]
    if not len(lip):
        lip = body.T[[np.argmin(np.linalg.norm(p-tip,axis=1))]]
    size = np.array(image.shape[1::-1])
    pixels = np.clip((lip*size).astype(int),0,size-1)
    dark = np.argmin(image[pixels[:,1],pixels[:,0]].sum(1))
    rim = (pixels[dark]+.5)/size
    # Both eyes recede during a blink. Otherwise irregular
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
        frame = rotate([0,1,0], sign*(16 if closed else 35))
        retract = rig.bone('retract_'+side, head, c)
        m.W[:,retract] = m.W[:,head]
        m.W[:,head] = 0
        axes[side] = frame
        fur_lid(body, coat, c, radius, frame, lid, rim)
    tongue = rig.bone('tongue', lower, hinge)
    if closed:
        line_mouth(g, body, head, lower, tongue, cut, hinge, gap)
    else:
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
    clips(rig, gap, axes, closed)
    rig.skin['inverseBindMatrices'] = rig.replace(rig.skin['inverseBindMatrices'], np.array(rig.bind).transpose(0,2,1).reshape(-1,16), 'MAT4')
    for m in meshes.values():
        rig.write_mesh(m, m is body)
    extra = len(body.I)-before
    if extra > 1000:
        raise ValueError(f'Over the triangle budget by {extra-1000}')
    print(f'{extra} extra triangles, {len(rig.new)} new joints')
    g.save(dst)


def clips(rig, gap, axes, closed):
    def pose(blink=0, ears=0, jaw=0, sniff=0, tongue=0, bias=0):
        zero = np.zeros(3)
        result = {
            'jaw': (rotate([1,0,0], jaw*.94 if closed else jaw-7),
                    gap*np.array([0,0,-.14])*(jaw/36)**2 if closed else zero),
            'nose': (rotate([1,0,0], -sniff*5), gap*np.array([0,.062,.044])*sniff*(.62 if closed else 1)),
            'tongue': (rotate([1,0,0], tongue*5),
                       gap*np.array([0,.022,.14] if closed else [0,-.04,.17])*tongue),
        }
        for side, sign in [('l',1), ('r',-1)]:
            frame = axes[side]
            result['lid_'+side] = (rotate(frame[:, 0], 122*blink), zero)
            result['retract_'+side] = (np.eye(3), -frame[:, 2]*gap*.132*blink)
            flick = (ears + bias*sign)*(.43 if closed else 1)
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
