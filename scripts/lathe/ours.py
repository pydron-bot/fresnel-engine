"""Puts the engine's own skeleton (src/assets/humanoid/rig.ts) into a carved person, so that it can do everything the engine's people do: every move, feet on kerbs, hands on a wheel.
The 65 bones of Bloodlathe become our 18, all of them unturned with the arms hanging. Toes and collar bones go along with the bone they hang on. The bones of the face stay, with their moves.
Each hand gets five small bones: index and indextip, fingers and fingertips for the other three, thumb. They rest half open, between the flat hand of the drawing and the fist of Bloodlathe's idle. How far they are bent there, and about which axis, stands in the extras of the node `person` under `hands`.
  python3 ours.py IN.glb OUT.glb [drop=7] [keep=Idle_Talking_Loop]
drop: how far the shoulders come down from the spread arms of the drawing, in degrees. keep: moves of Bloodlathe's to bring along, turned for our bones.
Then: npx vite-node scripts/lathe/moves.ts OUT.glb GAME.glb"""
import sys, math
import numpy as np
from glb import Glb

OURS = {'root': None, 'hips': 'root', 'spine': 'hips', 'chest': 'spine', 'neck': 'chest', 'head': 'neck', **{f'{a}{s}': b + (s if b != 'chest' and b != 'hips' else '') for s in 'LR' for a, b in (('upperArm', 'chest'), ('lowerArm', 'upperArm'), ('hand', 'lowerArm'), ('thigh', 'hips'), ('shin', 'thigh'), ('foot', 'shin'))}}
AT = {'root': 'root', 'hips': 'pelvis', 'spine': 'spine_01', 'chest': 'spine_03', 'neck': 'neck_01', 'head': 'Head', **{f'{a}{s.upper()}': f'{b}_{s}' for s in 'lr' for a, b in (('upperArm', 'upperarm'), ('lowerArm', 'lowerarm'), ('hand', 'hand'), ('thigh', 'thigh'), ('shin', 'calf'), ('foot', 'foot'))}}
BACK = {v: k for k, v in AT.items()}
HAND = {f'{a}{s}': (f'{b}{s}', [f'{f}_{k}_{s.lower()}' for f in of for k in which]) for s in 'LR' for a, b, of, which in (('index', 'hand', ['index'], ['01']), ('indextip', 'index', ['index'], ['02', '03', '04_leaf']), ('fingers', 'hand', ['middle', 'ring', 'pinky'], ['01']), ('fingertips', 'fingers', ['middle', 'ring', 'pinky'], ['02', '03', '04_leaf']), ('thumb', 'hand', ['thumb'], ['01', '02', '03', '04_leaf']))}
DIGIT = {n: k for k, (_, all_) in HAND.items() for n in all_}

def to(a, b):
    """The shortest turn from one way to another."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); v = np.cross(a, b); c = a @ b; K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)
def turned(R, at, now):
    """Turned about a point that comes to lie elsewhere."""
    M = np.eye(4); M[:3, :3] = R; M[:3, 3] = now - R @ at; return M
def mat(q):
    x, y, z, w = q; return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
def quat(R):
    w = math.sqrt(max(0, 1 + R[0, 0] + R[1, 1] + R[2, 2])) / 2
    if w > 1e-4: return np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1], 4 * w * w]) / (4 * w)
    d = np.sqrt(np.maximum(0, 1 + 2 * np.diag(R) - np.trace(R))) / 2; i = int(d.argmax()); q = (R[i] + R[:, i]) / (4 * d[i]); q[i] = d[i]; return np.append(q, 0)

CURL = {'01': .3, '02': .3, '03': .4, 'af': .4}  # how far each joint of a finger goes from flat to fist at rest
def half(a, b, f):
    """A turn on the way from one to another."""
    a = a / np.linalg.norm(a); b = b if a @ b >= 0 else -b; c = a * (1 - f) + b * f; return c / np.linalg.norm(c)

def main(src, dst, drop, keep):
    m = Glb(src); g = m.g; N = g['nodes']; up = {c: i for i, n in enumerate(N) for c in n.get('children', [])}; J = g['skins'][0]['joints']; name = [N[i]['name'] for i in J]; at = {n: k for k, n in enumerate(name)}; parent = [at.get(N[up[i]]['name']) if i in up else None for i in J]
    missing = [v for v in AT.values() if v not in at]
    if missing: sys.exit(f"This isn't one of Bloodlathe's people: no {', '.join(missing)}")
    I = m.acc(g['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1); B = np.linalg.inv(I); P = B[:, :3, 3]
    # how each bone carries the drawing's spread arms to ours hanging down: D[j]
    D = [None] * len(J); q = {}
    idle = next((a for a in g.get('animations', []) if a['name'].startswith('Idle')), None)
    for c in idle['channels'] if idle else []:
        if c['target']['path'] == 'rotation': q[N[c['target']['node']]['name']] = m.acc(idle['samplers'][c['sampler']]['output'])[0]
    way = {}
    for s, x in (('l', 1), ('r', -1)):
        way |= {f'upperarm_{s}': (f'lowerarm_{s}', (.063 * x, -1, 0)), f'lowerarm_{s}': (f'hand_{s}', (.024 * x, -1, .016)), f'hand_{s}': (f'middle_01_{s}', (0, -1, 0)), f'thigh_{s}': (f'calf_{s}', (0, -1, .01)), f'calf_{s}': (f'foot_{s}', (0, -1, -.015))}
    for j, n in enumerate(name):
        p = parent[j]
        if p is None: D[j] = np.eye(4); continue
        now = (D[p] @ np.append(P[j], 1))[:3]
        if n in way: w, v = way[n]; D[j] = turned(to(P[at[w]] - P[j], np.array(v, float)), P[j], now)
        elif n.startswith('clavicle'): a = math.radians(-drop if n.endswith('_l') else drop); D[j] = turned(np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]]), P[j], now)
        elif n.startswith('foot'): b = P[at['ball' + n[4:]]] - P[j]; b[1] = 0; D[j] = turned(to(b, np.array([0, 0, 1.])), P[j], now)
        elif any(n.startswith(f) for f in ('thumb', 'index', 'middle', 'ring', 'pinky')) and n in q: R = D[p][:3, :3] @ B[p][:3, :3] @ mat(half(quat(B[p][:3, :3].T @ B[j][:3, :3]), q[n], CURL[n[-4:-2]])) @ B[j][:3, :3].T; D[j] = turned(R, P[j], now)
        else: D[j] = D[p].copy()
    D = np.array(D)
    # soles on the ground
    prims = [p for M in g['meshes'] for p in M['primitives']]; feet = [k for k, n in enumerate(name) if n.startswith(('foot', 'ball'))]; low = 9
    def read(p): a = p['attributes']; return m.acc(a['POSITION']), m.acc(a['NORMAL']), m.acc(a['JOINTS_0']).astype(int) if g['accessors'][a['JOINTS_0']].get('normalized') is None else None, m.acc(a['WEIGHTS_0'])
    for p in prims:
        v, _, j, w = read(p); k = (np.isin(j, feet) * w).sum(1) > .6
        if k.any(): low = min(low, np.einsum('ni,nij,nj->n', w[k], D[j[k]][:, :, 1], np.c_[v[k], np.ones(k.sum())]).min())
    D[:, 1, 3] -= low; D[at['root']] = np.eye(4)
    W = D @ B; faces = [n for n in name if n.startswith('face_')]; new = [*OURS, *HAND, *faces]; spot = {n: k for k, n in enumerate(new)}
    place = {k: (np.zeros(3) if k == 'root' else W[at[AT[k]]][:3, 3]) for k in OURS}
    place |= {k: np.mean([W[at[n]][:3, 3] for n in all_ if n[-4:-2] == all_[0][-4:-2]], 0) for k, (_, all_) in HAND.items()}
    E = np.array([D[at[AT[k]]] if k in AT else D[at['hand_' + k[-1].lower()]] if k in HAND else D[at[k]] for k in new]); rest = []
    for k in new:
        R = np.eye(4)
        if k in place: R[:3, 3] = place[k]
        else: R = W[at[k]]
        rest.append(R)
    bind = np.linalg.inv(np.array(rest)) @ E
    # whose skin is whose
    share = np.zeros((len(name), len(new)))
    for j, n in enumerate(name):
        if n in spot and n.startswith('face_'): share[j, spot[n]] = 1; continue
        if n in DIGIT: share[j, spot[DIGIT[n]]] = 1; continue
        if n == 'spine_02': share[j, [spot['spine'], spot['chest']]] = .5; continue
        k = j
        while name[k] not in BACK: k = parent[k]
        share[j, spot[BACK[name[k]]]] = 1
    share[at['root']] = share[at['pelvis']]
    def add(a, kind, **more):
        a = np.ascontiguousarray(a); g['bufferViews'].append({'buffer': 0, 'byteOffset': 0, 'byteLength': a.nbytes}); m.new[len(g['bufferViews']) - 1] = a.tobytes()
        g['accessors'].append({'bufferView': len(g['bufferViews']) - 1, 'componentType': {'f': 5126, 'B': 5121}[a.dtype.char], 'count': len(a), 'type': kind, **more}); return len(g['accessors']) - 1
    for p in prims:
        v, nor, j, w = read(p); S = np.einsum('ni,nijk->njk', w, D[j]); x = np.einsum('njk,nk->nj', S, np.c_[v, np.ones(len(v))]); y = np.einsum('njk,nk->nj', S[:, :3, :3], nor)
        H = np.einsum('ni,nik->nk', w, share[j]); o = np.argsort(-H, 1, kind='stable')[:, :4]; h = np.take_along_axis(H, o, 1); h /= h.sum(1, keepdims=True); u = np.floor(h * 255 + .5).astype(int); u[:, 0] += 255 - u.sum(1)
        T = np.linalg.inv(np.einsum('ni,nijk->njk', u / 255, E[o])); v2 = np.einsum('njk,nk->nj', T, x)[:, :3].astype('f4'); n2 = np.einsum('njk,nk->nj', T[:, :3, :3], y); n2 = (n2 / (np.linalg.norm(n2, axis=1, keepdims=True) + 1e-12)).astype('f4')
        o[u == 0] = 0; p['attributes'] |= {'POSITION': add(v2, 'VEC3', min=v2.min(0).tolist(), max=v2.max(0).tolist()), 'NORMAL': add(n2, 'VEC3'), 'JOINTS_0': add(o.astype('u1'), 'VEC4'), 'WEIGHTS_0': add(u.astype('u1'), 'VEC4', normalized=True)}
    # the tree of bones, and the moves of the face in it
    hands = {}
    for s in 'LR':
        joint = lambda f, k: W[at[f'{f}_{k}_{s.lower()}']][:3, 3]; unit = lambda v: v / np.linalg.norm(v); hands[s] = {}
        for k, f in (('index', 'index'), ('fingers', 'middle'), ('thumb', 'thumb')):
            a, b, c, d = [joint(f, x) for x in ('01', '02', '03', '04_leaf')]; u = unit(a - W[at[f'hand_{s.lower()}']][:3, 3]); axis = unit(np.cross(b - a, d - c)); bent = lambda v, w: round(math.degrees(math.acos(np.clip(unit(v) @ unit(w), -1, 1)))); hands[s][k] = {'axis': [round(float(x), 4) for x in axis], 'bent': [bent(u, b - a), bent(b - a, d - c)]}
    OURS_ = {**OURS, **{k: p for k, (p, _) in HAND.items()}}
    nodes = [{'name': k, 'translation': (place[k] - (place[OURS_[k]] if OURS_[k] else 0)).tolist()} for k in OURS_]; OURS.update(OURS_); head = W[at['Head']][:3, :3]
    for k in faces:
        o = N[J[at[k]]]; first = name[parent[at[k]]] not in spot; t, r = np.array(o.get('translation', [0, 0, 0])), mat(o.get('rotation', [0, 0, 0, 1]))
        nodes.append({'name': k, 'translation': (head @ t if first else t).tolist(), 'rotation': quat(head @ r if first else r).tolist()}); OURS[k] = 'head' if first else name[parent[at[k]]]
    hand = {s: np.linalg.norm(P[at[f'middle_01_{s}']] - P[at[f'hand_{s}']]) for s in 'lr'}
    for s, x in (('R', 1), ('L', -1)): nodes.append({'name': 'grip' + s, 'translation': [.026 * x, -.8 * hand[s.lower()], .004], 'rotation': [math.sin(math.pi / 4), 0, 0, math.cos(math.pi / 4)]}); OURS['grip' + s] = 'hand' + s
    where = {n['name']: k for k, n in enumerate(nodes)}
    for k, n in enumerate(nodes):
        if OURS[n['name']]: nodes[where[OURS[n['name']]]].setdefault('children', []).append(k)
    meshes = [{k: v for k, v in n.items() if k in ('name', 'mesh', 'skin')} for n in N if 'mesh' in n]; stands = {n: round(float(place[n][1]), 4) for n in ('hips', 'head', 'footL')}
    moves = []; gone = [k for k in keep if k not in [a['name'] for a in g.get('animations', [])]]
    if gone: sys.exit(f"no such move: {', '.join(gone)}")
    for a in g.get('animations', []):
        if a['name'] in keep:
            # the skin has to lie as it does on their bones: theirs in this frame, seen from ours at rest
            key = {(N[c['target']['node']]['name'], c['target']['path']): (m.acc(a['samplers'][c['sampler']]['input'])[:, 0], m.acc(a['samplers'][c['sampler']]['output'])) for c in a['channels']}
            end = max(t[-1] for t, _ in key.values()); T = np.linspace(0, end, max(2, round(end * 24) + 1)); held = [k for k in new if k in AT and k != 'root']; turn = {k: [] for k in held}; path = []
            def then(n, what, rest, t):
                if (n, what) not in key: return rest
                x, y = key[n, what]; i = min(max(np.searchsorted(x, t) - 1, 0), len(x) - 2); f = min(max((t - x[i]) / max(x[i + 1] - x[i], 1e-9), 0), 1); b = y[i + 1] * (-1 if what == 'rotation' and y[i] @ y[i + 1] < 0 else 1); r = y[i] * (1 - f) + b * f
                return r / np.linalg.norm(r) if what == 'rotation' else r
            for t in T:
                X = []
                for j, n in enumerate(name):
                    o = N[J[j]]; L = np.eye(4); L[:3, :3] = mat(then(n, 'rotation', o.get('rotation', [0, 0, 0, 1]), t)); L[:3, 3] = then(n, 'translation', o.get('translation', [0, 0, 0]), t); X.append(L if parent[j] is None else X[parent[j]] @ L)
                now = {k: X[at[AT[k]]] @ I[at[AT[k]]] @ np.linalg.inv(E[spot[k]]) @ rest[spot[k]] for k in held}
                for k in held: turn[k].append(quat((now[OURS[k]][:3, :3].T if OURS[k] != 'root' else np.eye(3)) @ now[k][:3, :3]))
                path.append(now['hips'][:3, 3])
            time = add(T.astype('f4')[:, None], 'SCALAR', min=[0], max=[float(T[-1])]); S = [{'input': time, 'output': add(np.array(path, 'f4'), 'VEC3')}]; C = [{'sampler': 0, 'target': {'node': where['hips'], 'path': 'translation'}}]
            for k in held:
                out = np.array(turn[k])
                for i in range(1, len(out)): out[i] *= 1 if out[i] @ out[i - 1] >= 0 else -1
                S.append({'input': time, 'output': add(out.astype('f4'), 'VEC4')}); C.append({'sampler': len(S) - 1, 'target': {'node': where[k], 'path': 'rotation'}})
            moves.append({'name': a['name'], 'samplers': S, 'channels': C}); continue
        if not a['name'].startswith('Face_'): continue
        C = []
        for c in a['channels']:
            n = N[c['target']['node']]['name']
            if n not in where: continue
            s = a['samplers'][c['sampler']]; out = m.acc(s['output']); path = c['target']['path']
            if name[parent[at[n]]] not in spot: out = out @ head.T if path == 'translation' else np.array([quat(head @ mat(r)) for r in out]) if path == 'rotation' else out
            if path == 'rotation':
                for k in range(1, len(out)): out[k] *= 1 if out[k] @ out[k - 1] >= 0 else -1
            s['output'] = add(out.astype('f4'), 'VEC4' if path == 'rotation' else 'VEC3'); C.append({'sampler': c['sampler'], 'target': {'node': where[n], 'path': path}})
        moves.append({'name': a['name'], 'samplers': a['samplers'], 'channels': C})
    size = len(nodes); g['nodes'] = [*nodes, *meshes, {'name': 'person', 'children': [0, *range(size, size + len(meshes))], 'extras': {'humanoid': 1, 'stands': stands, 'hands': hands}}]; g['scenes'] = [{'nodes': [size + len(meshes)]}]; g['scene'] = 0
    g['skins'] = [{'joints': [where[k] for k in new], 'inverseBindMatrices': add(bind.transpose(0, 2, 1).reshape(-1, 16).astype('f4'), 'MAT4'), 'skeleton': 0}]; g['animations'] = moves
    if not moves: del g['animations']
    m.save(dst); print('hips', round(place['hips'][1], 3), 'head', round(place['head'][1], 3), 'ankle', round(place['footL'][1], 3), 'shoulders', round(place['upperArmL'][0] - place['upperArmR'][0], 3), '·', len(new), 'bones')
if __name__ == '__main__': main(sys.argv[1], sys.argv[2], next((float(a[5:]) for a in sys.argv[3:] if a.startswith('drop=')), 7.), next((a[5:].split(',') for a in sys.argv[3:] if a.startswith('keep=')), []))
