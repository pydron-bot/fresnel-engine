"""Gives a finished person a face that moves: it blinks, speaks, smiles, frowns and wonders.

    python3 face.py MODEL.glb OUT.glb [look.png]      look.png: where it found eyes and mouth

Bones only, no blend shapes: the model keeps its vertex layout and its materials, so a game needs no new shaders. At rest the face is the
same as before. Eyes, lips and jaw are found on the model itself; nothing is typed in for one figure.
Moves it adds, each for itself and over any move of the body: Face_Blink, Face_Idle (blinking now and then), Face_Smile, Face_Laugh, Face_Worry, Face_Sad, Face_Scared, Face_Angry,
Face_Surprise, Face_Wink, and for speaking Face_A, Face_E, Face_O, Face_M, Face_F, and Face_Talk, which strings them together. They move to the look in the first third and stay in it."""
import json, sys
import numpy as np
from PIL import Image
from glb import Glb

smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

class Skin:
    """The points of one mesh, to cut and add to."""
    def __init__(s, g, mesh):
        s.p = g.g['meshes'][mesh]['primitives'][0]; a = s.p['attributes']
        s.P, s.N, s.T = g.acc(a['POSITION']), g.acc(a['NORMAL']), g.acc(a['TEXCOORD_0']); j, w = g.acc(a['JOINTS_0']).astype(int), g.acc(a['WEIGHTS_0'])
        s.W = np.zeros((len(s.P), 128)); np.add.at(s.W, (np.arange(len(j))[:, None], j), w); s.I = g.acc(s.p['indices']).astype(int).reshape(-1, 3)
    def add(s, P, N, T, W): n = len(s.P); s.P, s.N, s.T, s.W = (np.concatenate([a, b]) for a, b in ((s.P, P), (s.N, N), (s.T, T), (s.W, W))); return n
    def split(s, where):
        """Cuts edges in two. where(A, B): for edges from A to B the share at which to cut, or nan. It may look at places only, so that both sides of a seam are cut alike."""
        e = np.sort(np.concatenate([s.I[:, [0, 1]], s.I[:, [1, 2]], s.I[:, [2, 0]]]), 1); u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.reshape(3, -1).T
        # from the end that comes first by place
        A, B = s.P[u[:, 0]], s.P[u[:, 1]]; turn = np.array([tuple(a) > tuple(b) for a, b in zip(A.round(6), B.round(6))], bool); u[turn] = u[turn][:, ::-1]; t = where(s.P[u[:, 0]], s.P[u[:, 1]])
        k = np.flatnonzero(np.isfinite(t)); new = np.full(len(u), -1)
        if not len(k): return 0
        mix = lambda a: a[u[k, 0]] * (1 - t[k, None]) + a[u[k, 1]] * t[k, None]; N = mix(s.N); new[k] = s.add(mix(s.P), N / np.linalg.norm(N, axis=1, keepdims=True), mix(s.T), mix(s.W)) + np.arange(len(k))
        out = []
        for (a, b, c), (x, y, z) in zip(s.I.tolist(), new[inv].tolist()):
            n = (x >= 0) + (y >= 0) + (z >= 0)
            if n == 0: out.append((a, b, c)); continue
            while (n == 1 and x < 0) or (n == 2 and z >= 0): a, b, c, x, y, z = b, c, a, y, z, x
            if n == 1: out += [(a, x, c), (x, b, c)]
            elif n == 3: out += [(a, x, z), (x, b, y), (z, y, c), (x, y, z)]
            elif np.linalg.norm(s.P[a] - s.P[y]) < np.linalg.norm(s.P[x] - s.P[c]): out += [(x, b, y), (a, x, y), (a, y, c)]
            else: out += [(x, b, y), (a, x, c), (x, y, c)]
        s.I = np.array(out); return len(k)

def front(P, N, col, near, step=.0005):
    """The face as its front drawing shows it: depth and color on a grid."""
    k = (N[:, 2] > .1) & (np.abs(P[:, 0] - near[0]) < .075) & (P[:, 1] < near[1] + .11) & (P[:, 1] > near[1] - .18) & (P[:, 2] > near[2] - .06); p, c = P[k], col[k]; lo = np.array([near[0] - .075, near[1] - .18]); w, h = int(.15 / step) + 1, int(.29 / step) + 1
    x, y = ((p[:, 0] - lo[0]) / step).round().astype(int), ((p[:, 1] - lo[1]) / step).round().astype(int); Z = np.full((h, w), -9.); C = np.zeros((h, w, 3)); o = np.argsort(p[:, 2]); Z[y[o], x[o]] = p[o, 2]; C[y[o], x[o]] = c[o]
    from scipy.ndimage import distance_transform_edt, median_filter
    i = distance_transform_edt(Z < -8, return_indices=True)[1]; Z, C = Z[tuple(i)], C[tuple(i)]; Z = median_filter(Z, 5)
    return lambda x, y: (np.clip(((np.asarray(y) - lo[1]) / step).round().astype(int), 0, h - 1), np.clip(((np.asarray(x) - lo[0]) / step).round().astype(int), 0, w - 1)), Z, C

def lips(at, C, mid, eye, chin, gap):
    """The line between the lips, as the painting has it: dark, thin, red below it, and running on from one side to the other."""
    from scipy.ndimage import gaussian_filter1d
    half = gap * .60; xs = np.linspace(-half, half, 121); h = eye - chin; ys = np.arange(eye - 1.5 * gap, eye - .78 * gap, .0005); X, Y = np.meshgrid(mid + xs, ys); c = C[at(X, Y)]; c = gaussian_filter1d(gaussian_filter1d(c, 1, axis=0), 2, axis=1)
    light = c.mean(-1); red = (c[..., 0] - c[..., 1:].mean(-1)) / (light + 20); n = lambda d: int(round(d / .0005))
    dark = .5 * (np.roll(light, n(.0035), 0) + np.roll(light, -n(.0035), 0)) - light; below = gaussian_filter1d(red, 3, axis=0); r0 = np.median(red); score = dark / 40 + 3 * np.clip(np.roll(below, n(.005), 0) - r0, -.3, .3) - ((Y - (eye - gap)) / (.2 * gap)) ** 2 * .15; score[:n(.006)] = score[-n(.006):] = -9
    best, back = score[:, 0].copy(), []
    for k in range(1, len(xs)): m = np.stack([np.roll(best, d) - .10 * abs(d) for d in (-2, -1, 0, 1, 2)]); j = m.argmax(0); back.append(j - 2); best = m.max(0) + score[:, k]
    i = int(best.argmax()); path = [i]
    for b in back[::-1]: i = int(np.clip(i - b[i], 0, len(ys) - 1)); path.append(i)
    y = gaussian_filter1d(ys[path[::-1]], 4); under = red[np.clip(np.array(path[::-1]) - n(.005), 0, len(ys) - 1), np.arange(len(xs))]; base = np.median(red[:, :8]); k = np.abs(xs) < .2 * gap
    lip = under > base + .35 * (np.median(under[k]) - base); wide = np.abs(xs[lip & (np.abs(xs) < .56 * gap)]).max() if lip.any() else 0
    sure = float(np.median(dark[np.array(path[::-1])[k], np.flatnonzero(k)])), float(np.median(under[k]) - base)
    return xs, y, float(np.clip(wide + .002, .36 * gap, .56 * gap)), sure

def seams(ms):
    """How many edges have a triangle on one side only. Cutting must not add any: each would be a crack once the face moves."""
    import collections; P = np.concatenate([m.P for m in ms]); n = 0; T = []
    for m in ms: T.append(m.I + n); n += len(m.P)
    inv = np.unique((P * 1e6).round().astype(int), axis=0, return_inverse=True)[1].reshape(-1); T = inv[np.concatenate(T)]; return sum(v == 1 for v in collections.Counter(tuple(sorted(x)) for t in T.tolist() for x in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])) if x[0] != x[1]).values())

def main(src, dst, look=None):
    g = Glb(src); G = g.g; name = {m['name']: i for i, m in enumerate(G['meshes'])}; nodes = G['nodes']; skin = G['skins'][0]; ibm = g.acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    head = next(i for i, j in enumerate(skin['joints']) if nodes[j]['name'].lower() == 'head'); ci, ni = g.sources(); col = g.picture(ci); S = col.shape[0]; Pt, Nt = g.places(S); on = ~np.isnan(Pt[..., 0])
    if not {'eye-left', 'eye-right'} <= set(name): sys.exit('no eyes of its own here: this step is not for it')
    eyes = {}
    for side in ('left', 'right'): p = Skin(g, name['eye-' + side]).P; eyes[side] = ((p.min(0) + p.max(0)) / 2, float(np.ptp(p, 0).max()) / 2)
    ce = (eyes['left'][0] + eyes['right'][0]) / 2; gap = float(eyes['left'][0][0] - eyes['right'][0][0]); at, Z, C = front(Pt[on], Nt[on], col[on], ce)
    # the chin: below its foremost point the skin turns back to the neck
    ys = np.arange(ce[1] - 1.2 * gap, ce[1] - 2.3 * gap, -.0005); zs = np.array([np.median(Z[at(ce[0] + np.linspace(-.004, .004, 9), np.full(9, y))]) for y in ys]); top = int(zs[ys > ce[1] - 1.95 * gap].argmax()); gone = np.flatnonzero((zs[top] - zs > .009) & (np.arange(len(ys)) > top))
    chin = float(ys[gone[0]]) if len(gone) else ce[1] - 1.75 * gap; h = ce[1] - chin
    if not len(gone): print('the chin was not found: taken from the distance of the eyes')
    xs, line, half, sure = lips(at, C, ce[0], ce[1], chin, gap); mid = float(ce[0]); lip0 = float(np.interp(0, xs, line)); zlip = float(Z[at(mid, lip0)])
    hinge = np.array([mid, ce[1] - .27 * h, zlip - .78 * h]); print(f'eyes {gap * 1000:.0f} mm apart, mouth {2000 * half:.0f} mm wide and {1000 * (ce[1] - lip0):.0f} mm below them, chin {1000 * h:.0f} mm below them')
    print(f'the line between the lips is {sure[0]:.0f} darker than beside it, the lip below it {sure[1]:.2f} redder than the cheek')
    if not .40 * h < ce[1] - lip0 < .80 * h or sure[0] < 10: sys.exit('the mouth was not found')
    def lipline(x): # beyond its corners it runs on towards the jaw's joint
        u = np.abs(x - mid) / half; y = np.interp(np.clip(x - mid, -half, half), xs, line); return y + np.clip(u - 1, 0, 1.5) * half * .35
    opens = lambda x: np.sqrt(np.clip(1 - (np.abs(x - mid) / half) ** 2, 0, 1))
    def jaw(P, lower):
        """How far a point goes with the jaw. lower: for points on the cut itself, on which side they are; else None."""
        x, y, z = P.T; d = y - lipline(x); u = np.abs(x - mid) / half; wide = .007 + .016 * np.clip(u - .7, 0, 1.3); soft = 1 - smooth(-wide, wide, d); sharp = (d < 0).astype(float) if lower is None else lower.astype(float)
        s = opens(x) * (z > zlip - .03); j = soft * (1 - s) + sharp * s
        return j * smooth(hinge[2] + .004, hinge[2] + .045, z) * smooth(chin - .034, chin - .006, y)
    face = lambda P: (P[:, 2] > hinge[2] + .03) & (P[:, 1] > chin - .01) & (P[:, 1] < ce[1])
    meshes = {n: Skin(g, name[n]) for n in name if n.startswith('body')}; lidded = meshes.get('body-skin') or meshes['body']; W0 = len(skin['joints']); bones = []
    def bone(called, at_): bones.append((called, np.array(at_, float))); return W0 + len(bones) - 1
    JAW = bone('face_jaw', hinge); LID = {s_: bone('face_lid_' + s_[0], eyes[s_][0]) for s_ in eyes}
    sx = {'left': 1, 'right': -1}; zat = lambda x, y: float(Z[at(x, y)])
    spots = {}
    for s_ in eyes:
        k = sx[s_]; e = eyes[s_][0]
        for n, x, y, r in (('brow_in', mid + k * .24 * gap, ce[1] + .27 * gap, .012), ('brow_out', mid + k * .68 * gap, ce[1] + .30 * gap, .014), ('corner', mid + k * half, float(lipline(np.array([mid + k * half]))[0]), .0125), ('cheek', e[0] + k * .1 * gap, ce[1] - .33 * gap, .012)):
            spots[n + '_' + s_[0]] = (bone(f'face_{n}_{s_[0]}', (x, y, zat(x, y))), np.array([x, y]), r)
    spots['lip'] = (bone('face_lip', (mid, lip0 + .006, zlip)), np.array([mid, lip0 + .005]), .010); spots['lower'] = (bone('face_lower', (mid, lip0 - .006, zlip)), np.array([mid, lip0 - .006]), .010)
    before, open_ = sum(len(m.I) for m in meshes.values()), seams(meshes.values())
    cutline = []
    for m in meshes.values():
        # finer near the lips, so that they can bend
        for most in (.006, .0036):
            def fine(A, B):
                M = (A + B) / 2; d = np.hypot(np.clip(np.abs(M[:, 0] - mid) - half, 0, None), M[:, 1] - lipline(M[:, 0])); return np.where(face(A) & face(B) & (d < (.011 if most > .004 else .005)) & (np.linalg.norm(A - B, axis=1) > most), .5, np.nan)
            m.split(fine)
        # then cut exactly along the line, and the points on it exist twice: one for each lip
        def cross(A, B):
            f = lambda t: (lambda P: P[:, 1] - lipline(P[:, 0]))(A + (B - A) * t[:, None]); a, b = f(np.zeros(len(A))), f(np.ones(len(A))); l, u = np.zeros(len(A)), np.ones(len(A))
            for _ in range(30): t = (l + u) / 2; same = f(t) * a > 0; l, u = np.where(same, t, l), np.where(same, u, t) # the line bends, so the place is searched, not reckoned
            x = A[:, 0] + (B[:, 0] - A[:, 0]) * t; off = 2e-5; return np.where(face(A) & face(B) & (a * b < 0) & (np.abs(a) > off) & (np.abs(b) > off) & (np.abs(x - mid) < half), t, np.nan)
        m.split(cross); d = m.P[:, 1] - lipline(m.P[:, 0]); on_ = face(m.P) & (np.abs(d) < 2.1e-5) & (np.abs(m.P[:, 0] - mid) < half); low = np.zeros(len(m.P), bool)
        if on_.any():
            k = np.flatnonzero(on_); twin = np.full(len(m.P), -1); twin[k] = m.add(m.P[k], m.N[k], m.T[k], m.W[k]) + np.arange(len(k)); v = np.where(twin[m.I] >= 0, 0, d[m.I]); lead = np.take_along_axis(v, np.abs(v).argmax(1)[:, None], 1)[:, 0]; c = m.P[m.I].mean(1); under = np.where(lead == 0, c[:, 1] < lipline(c[:, 0]), lead < 0); I = m.I[under]; m.I[under] = np.where(twin[I] >= 0, twin[I], I); cutline.append(m.P[k])
            d = m.P[:, 1] - lipline(m.P[:, 0]); low = d < 0; low[k] = False; low[twin[k]] = True
        m.low = low if on_.any() else d < 0
    # the two lips lie on one another, so joined by place they close the cut again: nothing may be open that wasn't before
    if seams(meshes.values()) > open_: sys.exit('the cut left cracks')
    cut = np.concatenate(cutline); cut = cut[np.argsort(cut[:, 0])]
    # an empty corner of the picture for lids, teeth, tongue and the dark inside
    free = ~on; I_ = np.pad(free.astype(np.int64).cumsum(0).cumsum(1), ((1, 0), (1, 0))); full = None
    for base_u in (96, 64, 48, 32):
        U = max(16, base_u * S // 2048); w_, h_ = 4 * U, U
        cand = I_[h_:, w_:] - I_[:-h_, w_:] - I_[h_:, :-w_] + I_[:-h_, :-w_] == w_ * h_
        if cand.any(): full = cand; break
    if full is None: sys.exit('no free place left in the picture')
    oy, ox = np.argwhere(full)[0]; tile = lambda i, u, v: np.stack([(ox + (i + .06 + .88 * np.asarray(u)) * U) / S, (oy + (.06 + .88 * np.asarray(v)) * U) / S], -1); rng = np.random.default_rng(3); vv, uu = np.mgrid[0:U, 0:U] / (U - 1)
    def skin_at(x, y): i, j = at(x, y); return np.median(C[max(0, i - 3):i + 4, max(0, j - 3):j + 4].reshape(-1, 3), 0)
    t = np.array([146, 46, 46.]) * (1 - .72 * smooth(.04, .42, vv))[..., None]; col[oy:oy + U, ox + U:ox + 2 * U] = t # the inside, darker the deeper
    gum = smooth(.14, .02, vv)[..., None]; k = np.abs(((uu * 10) % 1) - .5); between = smooth(.5 - .05 - .10 * vv ** 6, .5, k)[..., None]; tooth = np.array([222, 208, 184.]) * (1 - .62 * between) * (.62 + .38 * np.cos((uu - .5) * 2.4))[..., None] * (1 - .12 * vv[..., None]); col[oy:oy + U, ox + 2 * U:ox + 3 * U] = tooth * (1 - gum) + np.array([164, 84, 80]) * gum
    col[oy:oy + U, ox + 3 * U:ox + 4 * U] = np.array([176, 84, 82.]) * (.55 + .45 * np.sin(np.pi * uu))[..., None] * (1 - .25 * np.exp(-((uu - .5) / .05) ** 2))[..., None]
    weights = lambda n, pairs: (lambda W: [W.__setitem__((slice(None), j), w) for j, w in pairs] and W)(np.zeros((n, 128)))
    def sheet(P, T, W, flip=False):
        """A net of points, rows by columns, as skin."""
        r, c = P.shape[:2]; du, dv = np.gradient(P, axis=1), np.gradient(P, axis=0); N = np.cross(du, dv); N = N / (np.linalg.norm(N, axis=-1, keepdims=True) + 1e-12); N = -N if flip else N; n = lidded.add(P.reshape(-1, 3), N.reshape(-1, 3), T.reshape(-1, 2), W.reshape(-1, 128)); i = np.arange(r * c).reshape(r, c) + n
        q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4); tri = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); lidded.I = np.concatenate([lidded.I, tri[:, ::-1] if flip else tri])
    # lids
    turn = {}
    for s_, (c, r) in eyes.items():
        al = np.radians(np.linspace(-62, 62, 63)); be = np.radians(np.linspace(-45, 60, 211)); A, B = np.meshgrid(al, be); q = c + r * np.stack([np.sin(A), np.cos(A) * np.sin(B), np.cos(A) * np.cos(B)], -1); seen = q[..., 2] > Z[at(q[..., 0], q[..., 1])] + .0003
        cols = seen.sum(0) > 2; run = np.flatnonzero(cols)
        if len(run) < 8: sys.exit(f'the {s_} eye has no opening')
        k0, k1 = run[0], run[-1]; a = np.linspace(al[k0] - .10, al[k1] + .10, 15); top = np.array([be[seen[:, k]].max() for k in run]); bot = np.array([be[seen[:, k]].min() for k in run]); bell = np.ones(5) / 5
        top, bot = (np.convolve(np.pad(v, 2, 'edge'), bell, 'valid') for v in (top, bot)); up, lo = np.interp(a, al[run], top), np.interp(a, al[run], bot); D = float((top - bot).max() + .10); turn[s_] = D + .05
        v = np.linspace(0, 1, 7)[:, None]; be_ = (lo - .05) * (1 - v) + (up + .16) * v + turn[s_]; R = r * 1.028; P = c + np.stack([np.broadcast_to(R * np.sin(a), be_.shape), R * np.cos(a) * np.sin(be_), R * np.cos(a) * np.cos(be_) - .0018], -1) # a little deeper at rest, so that it can't be seen
        out = P[..., 2] - Z[at(P[..., 0], P[..., 1])]; print(f'{s_} eye: opening {np.degrees((top - bot).max()):.0f} degrees, lid hidden at rest by at least {-1000 * out.max():.1f} mm')
        from scipy.ndimage import gaussian_filter
        half_ = 0 if s_ == 'left' else U // 2; a_ = np.interp(np.linspace(0, 1, U // 2), np.linspace(.03, .97, 15), a); up_ = np.interp(a_, al[run], top); fold = np.linspace(.50, .06, U)[:, None] + up_[None]; i, j = at(c[0] + r * np.sin(np.broadcast_to(a_, fold.shape)), c[1] + r * np.cos(a_) * np.sin(fold))
        lash = np.exp(-(np.linspace(0, 1, U) / .07) ** 2)[:, None, None]; t = C[i, j]; tone = np.median(t.reshape(-1, 3), 0); t = np.where(np.abs(t - tone).max(-1, keepdims=True) > 55, tone, t); t = gaussian_filter(t, (2, 1, 0)) * (.82 + .12 * np.sin(np.pi * np.linspace(0, 1, U)) ** 2)[:, None, None]; col[oy:oy + U, ox + half_:ox + half_ + U // 2] = t * (1 - .8 * lash) * np.array([1.06, .97, .88]) + np.array([30, 20, 18]) * .8 * lash
        u = np.linspace(0, 1, 15); T = np.stack([tile(0, u * .46 / .88 + (0 if s_ == 'left' else .5) / .88 - .045, np.full(15, k)) for k in v[:, 0]]); sheet(P, T, np.stack([weights(15, [(LID[s_], 1.)])] * 7))
    def dress(P, low, W):
        """The weights of points of the skin. low: whether they belong to the lower lip's side."""
        F = np.zeros((len(P), 128)); fr = smooth(hinge[2] + .03, hinge[2] + .055, P[:, 2]); o = opens(P[:, 0])
        for n_, (b, c, r) in spots.items():
            e = (P[:, :2] - c) / (r * np.array([1.6, .9]) if n_ in ('lip', 'lower') else r); q = np.exp(-.5 * (e ** 2).sum(1)) * fr
            if n_ == 'lip': q = q * ~low * o
            if n_ == 'lower': q = q * low * o
            if n_.startswith('brow'): q = q * smooth(ce[1] + .012, ce[1] + .019, P[:, 1])
            if n_.startswith('cheek'): q = q * smooth(ce[1] - .012, ce[1] - .018, P[:, 1])
            F[:, b] = np.where(q > .02, q, 0)
        F *= np.minimum(1, .9 / np.maximum(F.sum(1), 1e-9))[:, None]; j = jaw(P, low)
        F[:, JAW] = j * (1 - F.sum(1)); left = (1 - F.sum(1))[:, None]
        # the whole front of the face hangs on the head alone: if the neck pulled on one lip and not on the other, a slit would open at every nod
        firm = (smooth(hinge[2] + .004, hinge[2] + .045, P[:, 2]) * smooth(chin - .034, chin - .006, P[:, 1]))[:, None]; H = np.zeros(128); H[head] = 1
        return (W * (1 - firm) + H * firm) * left + F
    # the inside of the mouth: from the upper lip back, round and out to the lower one
    nx = 19; x = mid + half * np.sin(np.linspace(-np.pi / 2, np.pi / 2, nx)) * 1.02; o = opens(x); y0 = lipline(x); z0 = np.interp(x, cut[:, 0], cut[:, 2]); deep = np.array([0, .004, .009, .034, .046, .034, .009, .004, 0]); rise = np.array([0, .0022, .012, .013, 0, -.013, -.012, -.0022, 0]); share = np.array([0, 0, 0, 0, .5, 1, 1, 1, 1])
    tuck = np.where(share < .5, .0009, np.where(share > .5, -.0009, 0))[:, None]; Y = y0 + rise[:, None] * o + tuck; Zz = z0 - .0009 - deep[:, None] * np.maximum(o, .12); Xx = mid + (x - mid) * (1 - .25 * deep[:, None] / .046); P = np.stack([Xx, Y, Zz], -1); rim = np.stack([x, y0, z0], -1); lid_ = weights(nx, [(head, 1.)]); up_, lo_ = dress(rim, np.zeros(nx, bool), lid_), dress(rim, np.ones(nx, bool), lid_); T = np.stack([tile(1, np.linspace(0, 1, nx), np.full(nx, v)) for v in (0, .12, .3, .8, 1, .8, .3, .12, 0)])
    sheet(P, T, np.stack([up_ * (1 - k) + lo_ * k for k in share]), flip=True)
    u = np.linspace(-1, 1, 15); wide = half * TEETH_W
    for upper in (True, False):
        b = wide * (1 if upper else .93); zfront = zlip - ((.0060 if upper else .0082) + TEETH_BACK); edge = lip0 - (.0030 if upper else .0036); tall = .0105 if upper else .0080; rows = [1, .5, 0]; x = mid + b * np.sin(u * 1.45) / np.sin(1.45); z = zfront - b * .95 * (1 - np.cos(u * 1.45)); P = np.stack([np.stack([x, np.full(15, edge + (1 if upper else -1) * tall * k), z - .0006 * abs(k - .5)], -1) for k in rows])
        sheet(P, np.stack([tile(2, (u + 1) / 2, np.full(15, 1 - k)) for k in rows]), np.stack([weights(15, [(head if upper else JAW, 1.)])] * 3), flip=upper)
    a = np.linspace(0, np.pi, 9); v = np.linspace(0, 1, 6); tw = half * .70; P = np.stack([np.stack([mid - tw * np.cos(a) * np.sqrt(1 - (k * .92) ** 2 * .75), lip0 - .0085 + .0045 * np.sin(a) * np.sqrt(1 - (k * .95) ** 2), np.full(9, zlip - .034 + .021 * k)], -1) for k in v]); sheet(P, np.stack([tile(3, a / np.pi, np.full(9, k)) for k in v]), np.stack([weights(9, [(JAW, 1.)])] * 6), flip=True)
    # what goes with which bone
    for m in meshes.values():
        n = len(m.low); m.W[:n] = dress(m.P[:n], m.low, m.W[:n])
    # written back, with four weights a point
    def put(a, kind, t, target, norm=False, lim=False):
        raw = a.astype(t).tobytes(); raw += b'\0' * (-len(raw) % 4); G['bufferViews'].append({'buffer': 0, 'byteLength': len(raw), **({'target': target} if target else {})}); g.new[len(G['bufferViews']) - 1] = raw
        G['accessors'].append({'bufferView': len(G['bufferViews']) - 1, 'componentType': {'f4': 5126, 'u1': 5121, 'u2': 5123, 'u4': 5125}[t], 'count': len(a), 'type': kind, **({'normalized': True} if norm else {}), **({'min': a.min(0).reshape(-1).tolist(), 'max': a.max(0).reshape(-1).tolist()} if lim else {})}); return len(G['accessors']) - 1
    for m in meshes.values():
        j = np.argsort(-m.W, 1)[:, :4]; w = np.take_along_axis(m.W, j, 1); w = w / w.sum(1, keepdims=True); q = np.floor(w * 255); short = (255 - q.sum(1)).astype(int); q[:, 0] += short; j = np.where(q > 0, j, 0); m.p['attributes'].update(POSITION=put(m.P.astype('f4'), 'VEC3', 'f4', 34962, lim=True), NORMAL=put(m.N, 'VEC3', 'f4', 34962), TEXCOORD_0=put(m.T, 'VEC2', 'f4', 34962), JOINTS_0=put(j, 'VEC4', 'u1', 34962), WEIGHTS_0=put(q, 'VEC4', 'u1', 34962, norm=True)); m.p['indices'] = put(m.I.reshape(-1, 1), 'SCALAR', 'u4' if len(m.P) > 65535 else 'u2', 34963)
    hi = ibm[head]; R = hi[:3, :3]; quat = lambda R: (lambda w: np.array([(R[2, 1] - R[1, 2]) / (4 * w), (R[0, 2] - R[2, 0]) / (4 * w), (R[1, 0] - R[0, 1]) / (4 * w), w]))(np.sqrt(max(1e-9, 1 + np.trace(R))) / 2); q0 = quat(R); rest = []; hn = nodes[skin['joints'][head]]; M = []
    for called, p in bones:
        low_ = called == 'face_lower'; t = R @ (p - hinge) if low_ else (hi @ np.append(p, 1))[:3]; nodes.append({'name': called, 'translation': t.tolist(), 'rotation': [0., 0., 0., 1.] if low_ else q0.tolist()}); (nodes[skin['joints'][JAW]] if low_ else hn).setdefault('children', []).append(len(nodes) - 1); skin['joints'].append(len(nodes) - 1); rest.append(t); k = np.eye(4); k[:3, 3] = -p; M.append(k)
    skin['inverseBindMatrices'] = put(np.concatenate([ibm, M]).transpose(0, 2, 1).reshape(-1, 16), 'MAT4', 'f4', None)
    idx = {n: i for i, (n, _) in enumerate(bones)}; mul = lambda a, b: np.array([a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]])
    def clip(called, times, looks):
        """looks: for each time, {bone: (degrees about x, mm to its own outside, mm up, mm forward)}. Bones without a word rest."""
        ch, sa = [], []; ti = put(np.array(times, 'f4')[:, None], 'SCALAR', 'f4', None, lim=True)
        for n, i in idx.items():
            n = n[5:]; k = -1 if n.endswith('_r') else 1; v = np.array([l.get(n, l.get(n[:-2], (0, 0, 0, 0)) if n[-2:] in ('_l', '_r') else (0, 0, 0, 0)) for l in looks], float); a = np.radians(v[:, 0]) / 2
            rot = np.array([np.array([np.sin(x), 0, 0, np.cos(x)]) if n == 'lower' else mul(q0, np.array([np.sin(x), 0, 0, np.cos(x)])) for x in a]); tr = np.array([rest[i] + R @ (np.array([k * q[1], q[2], q[3]]) / 1000 * (h / .112)) for q in v])
            for path, a_, kind in (('rotation', rot, 'VEC4'), ('translation', tr, 'VEC3')): sa.append({'input': ti, 'output': put(a_, kind, 'f4', None), 'interpolation': 'LINEAR'}); ch.append({'sampler': len(sa) - 1, 'target': {'node': skin['joints'][W0 + i], 'path': path}})
        G.setdefault('animations', []).append({'name': called, 'channels': ch, 'samplers': sa})
    shut = {f'lid_{s_[0]}': (np.degrees(turn[s_]), 0, -1.8 * np.sin(turn[s_]), 1.8 * np.cos(turn[s_]) + .7) for s_ in eyes}; part = lambda f, **more: {**{k: (v[0] * f, 0, v[2] * f, v[3] * f) for k, v in shut.items()}, **more}; blink = [(0, 0), (.06, .75), (.09, 1), (.13, 1), (.24, .25), (.32, 0)]
    with_cheek = lambda f: part(f, cheek=(0, 0, .7 * f, 0), brow_out=(0, 0, -.5 * f, 0)); clip('Face_Blink', [t for t, _ in blink], [with_cheek(f) for _, f in blink])
    ts, ls = [0], [{}]
    for s_ in (1.4, 4.9, 5.35, 9.1): ts += [s_ + t for t, _ in blink]; ls += [with_cheek(f) for _, f in blink]
    clip('Face_Idle', ts + [12], ls + [{}])
    looks = {}
    hold = lambda called, look_: looks.update({called: look_}) or clip(called, [0, .1, .22, .3, 1], [{}, {k: tuple(.45 * x for x in v) for k, v in look_.items()}, {k: tuple(.95 * x for x in v) for k, v in look_.items()}, look_, look_])
    # many are drawn with a smile, and it would stay in every other look: how far the corners lie above the middle, in the moves' own millimeters. Taken back where there is nothing to smile about
    drawn = float(np.clip((lipline(np.array([mid - half, mid + half])).mean() - lip0) * 1000 * .112 / h, 0, 5)); print(f'drawn with a smile of {drawn:.1f} mm')
    hold('Face_Smile', part(.22, corner=(0, 4.0, 4.2, -1.4), cheek=(0, .8, 3.6, 1.4), jaw=(3.2, 0, 0, 0), lip=(0, 0, 1.4, -.6), brow_out=(0, 0, 1.2, 0)))
    hold('Face_Laugh', part(.2, corner=(0, 4.6, 4.8, -1.6), cheek=(0, 1.0, 4.6, 1.8), jaw=(11, 0, 0, 0), lip=(0, 0, 2.0, -.6), brow_in=(0, 0, 1.0, 0), brow_out=(0, 0, 2.0, 0)))
    hold('Face_Worry', part(.06, brow_in=(0, -2.2, 6.2, .4), brow_out=(0, 0, -2.6, 0), corner=(0, -2.6, -5.0 - drawn, 0), lower=(0, 0, 1.6, .6), jaw=(1.5, 0, 0, 0)))
    hold('Face_Sad', part(.2, brow_in=(0, -1.6, 6.0, .2), brow_out=(0, 0, -4.2, 0), corner=(0, -1.6, -8.0 - drawn, -.4), cheek=(0, 0, -2.4, -.6), lower=(0, 0, 2.6, 1.8)))
    hold('Face_Scared', {'brow_in': (0, -2.6, 7.0, .6), 'brow_out': (0, 0, 1.0, 0), 'jaw': (7.5, 0, 0, 0), 'corner': (0, 2.4, -5.4 - drawn, .6), 'lip': (0, 0, 1.6, -.4), 'lower': (0, 0, -.6, -.4), 'cheek': (0, 0, -1.8, -.4)})
    hold('Face_Angry', part(.2, brow_in=(0, -3.8, -6.6, 1.4), brow_out=(0, -.6, 2.8, 0), corner=(0, -3.4, -7.0 - drawn, .4), lip=(0, 0, .6, 1.0), lower=(0, 0, 2.0, 1.4), cheek=(0, 0, 1.6, .5)))
    hold('Face_Surprise', {'brow_in': (0, 0, 6.4, 0), 'brow_out': (0, 0, 6.8, 0), 'jaw': (11, 0, 0, 0), 'corner': (0, -8.0, -2.0 - drawn, 1.4), 'lip': (0, 0, 1.4, 1.2), 'lower': (0, 0, 0, 1.2)})
    one = {k: v if not k.endswith('_r') else (0, 0, 0, 0) for k, v in part(.95).items()}; hold('Face_Wink', {**one, 'cheek_l': (0, 0, 3.4, .8), 'brow_out_l': (0, 0, -1.6, 0), 'brow_in_l': (0, 0, -1.0, 0), 'corner_l': (0, 2.6, 3.4, -1.0), 'brow_out_r': (0, 0, 2.4, 0)})
    hold('Face_A', {'jaw': (13, 0, 0, 0), 'corner': (0, -1.6, -.4 * drawn, 0), 'lip': (0, 0, 1.2, 0)}); hold('Face_E', {'jaw': (5.5, 0, 0, 0), 'corner': (0, 2.6, .8, -.8), 'lip': (0, 0, 1.2, 0), 'lower': (0, 0, -1.0, 0)})
    hold('Face_O', {'jaw': (8.5, 0, 0, 0), 'corner': (0, -11.0, -1.0 - drawn, 3.4), 'lip': (0, 0, 1.6, 3.6), 'lower': (0, 0, -1.0, 3.6)}); hold('Face_M', {'corner': (0, -.8, 0, 0), 'lip': (0, 0, -.8, -.8), 'lower': (0, 0, .8, -.8)}); hold('Face_F', {'jaw': (2.5, 0, 0, 0), 'lower': (0, 0, 2.0, -2.2), 'lip': (0, 0, 1.0, .4)})
    # talking without words, 3 seconds that close into a loop: the shapes one after the other, none quite reached, with a breath and a blink
    say = [(0, 0), (.12, 'M'), (.24, 'A'), (.38, 'E'), (.5, 'F'), (.62, 'O'), (.78, 'M'), (.9, 'E'), (1.04, 'A'), (1.2, 'O'), (1.34, 'M'), (1.46, 0), (1.72, 0), (1.84, 'E'), (1.98, 'A'), (2.12, 'M'), (2.24, 'O'), (2.38, 'E'), (2.52, 'F'), (2.64, 'A'), (2.8, 'M'), (3, 0)]
    clip('Face_Talk', [t for t, _ in say], [{} if not k else {b: tuple(.72 * x for x in v) for b, v in looks['Face_' + k].items()} for _, k in say])
    g.put(ci, col, S, 92)
    for i, flat in ((ni, (128, 128, 255)), (G['textures'][G['materials'][0]['pbrMetallicRoughness']['metallicRoughnessTexture']['index']]['source'], (255, 130, 0))):
        a = g.picture(i); k = a.shape[0] / S; a = a.copy(); a[int(oy * k):int((oy + U) * k) + 1, int(ox * k):int((ox + 4 * U) * k) + 1] = flat
        if i != ni: a[int(oy * k):int((oy + U) * k) + 1, int((ox + U) * k):int((ox + 2 * U) * k)] = (255, 250, 0); a[int(oy * k):int((oy + U) * k) + 1, int((ox + 2 * U) * k):int((ox + 3 * U) * k)] = (255, 80, 0)
        g.put(i, a, a.shape[0], 92)
    after = sum(len(m.I) for m in meshes.values()); print(f'{after - before} triangles more, {len(bones)} bones'); g.save(dst)
    if look:
        im = C[::-1].clip(0, 255).astype('u1').copy(); H = im.shape[0]; i, j = at(mid + np.linspace(-half, half, 300), lipline(mid + np.linspace(-half, half, 300))); im[H - 1 - i, j] = (0, 255, 0)
        for n_, (_, c, _r) in spots.items(): a, b = at(*c); im[H - 1 - a - 2:H - 1 - a + 3, b - 2:b + 3] = (255, 0, 255)
        a, b = at(mid, chin); im[H - 1 - a, b - 20:b + 20] = (0, 200, 255); Image.fromarray(im).resize((im.shape[1] * 2, H * 2)).save(look)

TEETH_W = .70
TEETH_BACK = .0

if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--teeth-')]
    for a in sys.argv[1:]:
        if a.startswith('--teeth-width='): TEETH_W = float(a.split('=', 1)[1])
        elif a.startswith('--teeth-back='): TEETH_BACK = float(a.split('=', 1)[1])
    if len(args) < 2: sys.exit(__doc__)
    main(*args[:3])
