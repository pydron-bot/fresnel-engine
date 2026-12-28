"""Core of the vehicle generator: smooth surfaces with exact normals, trimmed by curves into panels with real gaps.
Working frame: x forward, y left, z up, metres. Blender object frame: (y, -x, z), so glTF comes out +Y up, +Z forward."""
import sys, os, math
sys.path.insert(0, os.environ.get('NIGHT_PYLIB', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'pylib')))
import numpy as np
from mathutils.geometry import delaunay_2d_cdt
from mathutils import Vector
A = lambda *a: np.array(a, float)

def unit(v):
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-12)

def basis(t):
    return np.stack([(1-t)**3/6, (3*t**3-6*t**2+4)/6, (-3*t**3+3*t**2+3*t+1)/6, t**3/6], -1)

class Surf:
    """Bicubic B-spline over a control net [ns, nv, 3]; index units are the parameters. `post(P, s, v)` sculpts."""
    def __init__(self, net, sym0=False, sym1=False, vsym1=False, post=None):
        net = np.asarray(net, float); self.ns, self.nv = net.shape[:2]; self.post = post
        mir = A(1, -1, 1)
        lo = net[1:2]*mir if sym0 else 2*net[:1]-net[1:2]
        hi = net[-2:-1]*mir if sym1 else 2*net[-1:]-net[-2:-1]
        n = np.concatenate([lo, net, hi], 0)
        a = 2*n[:, :1]-n[:, 1:2]
        b = n[:, -2:-1]*mir if vsym1 else 2*n[:, -1:]-n[:, -2:-1]
        self.n = np.concatenate([a, n, b], 1); self.tab = None
    def raw(self, s, v):
        s = np.clip(np.asarray(s, float), 0, self.ns-1); v = np.clip(np.asarray(v, float), 0, self.nv-1)
        i = np.minimum(s.astype(int), self.ns-2); j = np.minimum(v.astype(int), self.nv-2)
        bs, bv = basis(s-i), basis(v-j); out = np.zeros(s.shape+(3,))
        for a in range(4):
            for b in range(4): out += (bs[..., a]*bv[..., b])[..., None]*self.n[i+a, j+b]
        return self.post(out, s, v) if self.post else out
    def p(self, s, v): return self.raw(s, v)
    def pn(self, s, v, off=0):
        s = np.asarray(s, float); v = np.asarray(v, float); e = 1e-3
        s0, s1 = np.maximum(s-e, 0), np.minimum(s+e, self.ns-1); v0, v1 = np.maximum(v-e, 0), np.minimum(v+e, self.nv-1)
        ds = (self.raw(s1, v)-self.raw(s0, v)); dv = (self.raw(s, v1)-self.raw(s, v0))
        P = self.raw(s, v); N = unit(np.cross(unit(ds), unit(dv)))*self.flip
        return P+N*off if off else P, N
    flip = 1
    def table(self, k=10):
        if self.tab is None:
            S, V = np.meshgrid(np.linspace(0, self.ns-1, (self.ns-1)*k+1), np.linspace(0, self.nv-1, (self.nv-1)*k+1), indexing='ij')
            self.tab = (S.ravel(), V.ravel(), self.raw(S, V).reshape(-1, 3))
        return self.tab
    def inv(self, pts, ax, ok=None):
        """Parameters of the surface points whose coordinates `ax` (two axes) equal pts; ok(P) picks the sheet."""
        S, V, P = self.table(); m = np.ones(len(S), bool) if ok is None else ok(P)
        S, V, Q = S[m], V[m], P[m][:, ax]; pts = np.asarray(pts, float)
        i = ((Q[None]-pts[:, None])**2).sum(-1).argmin(1); s, v = S[i].copy(), V[i].copy()
        for _ in range(12):
            p = self.raw(s, v)[:, ax]; e = 1e-4
            js = (self.raw(s+e, v)[:, ax]-self.raw(s-e, v)[:, ax])/(2*e); jv = (self.raw(s, v+e)[:, ax]-self.raw(s, v-e)[:, ax])/(2*e)
            r = pts-p; det = js[:, 0]*jv[:, 1]-js[:, 1]*jv[:, 0]; det = np.where(np.abs(det) < 1e-9, 1e-9, det)
            ds = (r[:, 0]*jv[:, 1]-r[:, 1]*jv[:, 0])/det; dv = (js[:, 0]*r[:, 1]-js[:, 1]*r[:, 0])/det
            s = np.clip(s+np.clip(ds, -.3, .3), 0, self.ns-1); v = np.clip(v+np.clip(dv, -.3, .3), 0, self.nv-1)
        return np.stack([s, v], -1)

def spline(pts, n=12, closed=False):
    """Centripetal-ish Catmull-Rom through pts."""
    p = np.asarray(pts, float); m = len(p)
    q = np.concatenate([p[-1:], p, p[:2]]) if closed else np.concatenate([2*p[:1]-p[1:2], p, 2*p[-1:]-p[-2:-1]])
    out = []
    for i in range(m if closed else m-1):
        t = np.linspace(0, 1, n, endpoint=False)[:, None]; a, b, c, d = q[i:i+4]
        out.append(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t**3))
    if not closed: out.append(p[-1:])
    return np.concatenate(out)

def rounded(pts, r, n=5):
    """Closed polygon with corners rounded by radius r (scalar or per corner), in the plane of pts."""
    p = np.asarray(pts, float); out = []; m = len(p); rr = np.broadcast_to(r, (m,))
    for i in range(m):
        a, b, c = p[i-1], p[i], p[(i+1) % m]; u, w = unit(a-b), unit(c-b)
        cosv = np.clip((u*w).sum(), -1, 1); h = math.acos(cosv)/2
        d = min(rr[i]/max(math.tan(h), 1e-3), .48*np.linalg.norm(a-b), .48*np.linalg.norm(c-b))
        for t in np.linspace(0, 1, n): out.append((1-t)**2*(b+u*d)+2*t*(1-t)*b+t*t*(b+w*d))
    return np.array(out)

def resample(p, d, closed=False):
    p = np.asarray(p, float); q = np.concatenate([p, p[:1]]) if closed else p
    l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]); n = max(3 if closed else 1, int(round(l[-1]/d)))
    t = np.linspace(0, l[-1], n+1); o = np.stack([np.interp(t, l, q[:, k]) for k in range(p.shape[1])], -1)
    return o[:-1] if closed else o

class Mesh:
    """Collects triangles per (part, material)."""
    def __init__(self): self.d = {}
    def add(self, part, mat, V, F, N=None, UV=None, mirror=False):
        V = np.asarray(V, float).reshape(-1, 3); F = np.asarray(F, int).reshape(-1, 3)
        if not len(F): return
        if N is None: N = vnorm(V, F)
        self.d.setdefault((part, mat), []).append((V, F, np.asarray(N, float), UV))
        if mirror:
            m = A(1, -1, 1); p2 = part[:-2]+'_R' if part.endswith('_L') else part
            self.d.setdefault((p2, mat), []).append((V*m, F[:, ::-1], np.asarray(N)*m, UV))
    def tris(self, part=None): return sum(len(f[1]) for k, v in self.d.items() for f in v if part is None or k[0] == part)

def vnorm(V, F):
    n = np.zeros_like(V); f = np.cross(V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]])
    for k in range(3): np.add.at(n, F[:, k], f)
    return unit(n)

def flat(V, F):
    V = np.asarray(V)[np.asarray(F).ravel()]; F = np.arange(len(V)).reshape(-1, 3); n = unit(np.cross(V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]]))
    return V, F, np.repeat(n, 3, 0)

def gridF(n, m, cu=False, cv=False, flip=False):
    F = []
    for i in range(n if cu else n-1):
        for j in range(m if cv else m-1):
            a, b, c, d = i*m+j, ((i+1) % n)*m+j, ((i+1) % n)*m+(j+1) % m, i*m+(j+1) % m
            F += [(a, b, c), (a, c, d)] if not flip else [(a, c, b), (a, d, c)]
    return np.array(F)

def trimmed(surf, curves, seeds, S, V, su, sv, holes=()):
    """Cut a surface's parameter plane by labelled curves; returns {region: triangles} on shared (s,v) points.
    curves: list of (label, params[n,2], closed). su/sv: arrays giving metres along s and v per index unit."""
    mx = lambda s: np.interp(s, np.arange(surf.ns), su); my = lambda v: np.interp(v, np.arange(surf.nv), sv)
    ux = lambda x: np.interp(x, su, np.arange(surf.ns)); uy = lambda y: np.interp(y, sv, np.arange(surf.nv))
    pts, E, lab = [], [], []
    def poly(q, l, closed):
        b = len(pts); n = len(q); pts.extend(q.tolist())
        for i in range(n if closed else n-1): E.append((b+i, b+(i+1) % n)); lab.append(l)
    x1, y1 = su[-1], sv[-1]; cp = []
    for l, q, c in curves:
        m = np.stack([mx(q[:, 0]), my(q[:, 1])], -1); poly(m, l, c); cp.append(np.concatenate([m, m[:1]]) if c else m)
    bx, by = [0]+[mx(s) for s in S if 0 < s < surf.ns-1]+[x1], [0]+[my(v) for v in V if 0 < v < surf.nv-1]+[y1]
    ring = [(x, 0) for x in bx]+[(x1, y) for y in by[1:]]+[(x, y1) for x in bx[-2::-1]]+[(0, y) for y in by[-2:0:-1]]
    poly(np.array(ring), 'edge', True)
    # interior grid, clear of the curves
    seg = np.concatenate([np.stack([c[:-1], c[1:]], 1) for c in cp]) if cp else np.zeros((0, 2, 2))
    X, Y = np.meshgrid(bx[1:-1], by[1:-1], indexing='ij'); g = np.stack([X.ravel(), Y.ravel()], -1)
    dx = np.gradient(np.array(bx))[1:-1]; dy = np.gradient(np.array(by))[1:-1]
    lim = (np.minimum(*np.meshgrid(dx, dy, indexing='ij')).ravel()*.32).clip(.0015, .02)
    if len(seg):
        a, b = seg[:, 0], seg[:, 1]; d = b-a; L = (d*d).sum(-1).clip(1e-12)
        keep = np.ones(len(g), bool)
        for i in range(0, len(g), 400):
            q = g[i:i+400, None]; t = (((q-a)*d).sum(-1)/L).clip(0, 1); r = np.sqrt(((q-a-d*t[..., None])**2).sum(-1)).min(1); keep[i:i+400] = r > lim[i:i+400]
        g = g[keep]
    pts.extend(g.tolist())
    v, e, f, ov, oe, of = delaunay_2d_cdt([Vector(p) for p in pts], E, [], 0, 1e-6)
    P = np.array([(q.x, q.y) for q in v]); T = np.array([t for t in f if len(t) == 3])
    ar = np.cross(P[T[:, 1]]-P[T[:, 0]], P[T[:, 2]]-P[T[:, 0]]); T = np.where((ar < 0)[:, None], T[:, ::-1], T); T = T[np.abs(ar) > 1e-12]
    lb = {}
    for (a, b), o in zip(e, oe):
        ls = [lab[k] for k in o if k < len(lab)]
        if ls: lb[(min(a, b), max(a, b))] = next((x for x in ls if x != 'edge'), 'edge')
    adj = {}
    for i, t in enumerate(T):
        for k in range(3): a, b = int(t[k]), int(t[(k+1) % 3]); adj.setdefault((min(a, b), max(a, b)), []).append(i)
    reg = -np.ones(len(T), int); n = 0
    for i in range(len(T)):
        if reg[i] >= 0: continue
        st = [i]; reg[i] = n
        while st:
            t = T[st.pop()]
            for k in range(3):
                a, b = int(t[k]), int(t[(k+1) % 3]); key = (min(a, b), max(a, b))
                if key in lb: continue
                for j in adj[key]:
                    if reg[j] < 0: reg[j] = n; st.append(j)
        n += 1
    names = {}
    Q0, Q1, Q2 = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
    for nm, s, w in seeds:
        q = np.array([mx(s), my(w)]); c = [np.cross(b-a, q-a) for a, b in ((Q0, Q1), (Q1, Q2), (Q2, Q0))]
        hit = np.where((c[0] >= -1e-9) & (c[1] >= -1e-9) & (c[2] >= -1e-9))[0]
        if len(hit):
            if reg[hit[0]] in names and names[reg[hit[0]]] != nm: print('  !! seeds share a region:', nm, names[reg[hit[0]]])
            names[reg[hit[0]]] = nm
    prm = np.stack([ux(P[:, 0]), uy(P[:, 1])], -1); out = {}
    for r in range(n):
        out.setdefault(names.get(r, '?'), []).append(T[reg == r])
    if '?' in out:
        for t in out['?']:
            c = prm[t].mean((0, 1)); 
            if len(t) > 3: print('  unnamed region at', c.round(2), len(t))
    return prm, {k: np.concatenate(x) for k, x in out.items()}, lb

def boundary(T):
    """Directed boundary edges of a triangle set."""
    s = {}
    for t in T:
        for k in range(3): s[(int(t[k]), int(t[(k+1) % 3]))] = 1
    return [e for e in s if (e[1], e[0]) not in s]

def panel(mesh, part, mat, surf, prm, T, lb, gap=.0022, r=.0016, depth=.016, off=0., flange=None, labels=None, mirror=True, strips=True, edgemat=None):
    """One trimmed region as sheet metal: edges drawn back by the gap, rolled over and turned in."""
    ids = np.unique(T); m = {int(a): i for i, a in enumerate(ids)}; F = np.vectorize(lambda a: m[a])(T)
    P, N = surf.pn(prm[ids, 0], prm[ids, 1], off)
    if surf.flip < 0: F = F[:, ::-1]
    E = [(a, b) for a, b in boundary(F) if lb.get((min(int(ids[a]), int(ids[b])), max(int(ids[a]), int(ids[b]))), 'edge') != 'edge']
    if not E: mesh.add(part, mat, P, F, N, mirror=mirror); return P, F, N
    inn = np.zeros_like(P); vs = sorted({x for e in E for x in e})
    for a, b in E:
        t = unit(P[b]-P[a]); q = np.cross(N[a], t); inn[a] += q; inn[b] += q
    inn[vs] = unit(inn[vs]-N[vs]*(inn[vs]*N[vs]).sum(-1, keepdims=True))
    base = P.copy(); P = P.copy(); P[vs] = base[vs]+inn[vs]*(gap+r)
    mesh.add(part, mat, P, F, N, mirror=mirror)
    if not strips: return P, F, N
    k = {a: i for i, a in enumerate(vs)}; n = len(vs); d = depth
    R0, R1, R2 = P[vs], base[vs]+inn[vs]*gap-N[vs]*r, base[vs]+inn[vs]*gap-N[vs]*d
    n1 = unit(N[vs]*.45-inn[vs]); VV = np.concatenate([R0, R1, R1, R2]); NN = np.concatenate([N[vs], n1, -inn[vs], -inn[vs]])
    FF = []
    for a, b in E:
        a, b = k[a], k[b]
        for o in (0, 2*n): FF += [(b+o, a+o, a+o+n), (b+o, a+o+n, b+o+n)]
    mesh.add(part, edgemat or mat, VV, FF, NN, mirror=mirror)
    return P, F, N

def gapfloor(mesh, part, mat, surf, prm, lb, labels, w=.012, depth=.0155, mirror=True):
    """A dark strip under each open gap so nothing shines through."""
    V, F = [], []
    ed = [e for e, l in lb.items() if l in labels]
    if not ed: return
    a = np.array([e[0] for e in ed]); b = np.array([e[1] for e in ed])
    Pa, Na = surf.pn(prm[a, 0], prm[a, 1], -depth); Pb, Nb = surf.pn(prm[b, 0], prm[b, 1], -depth)
    t = unit(Pb-Pa); q = np.cross(Na, t)*w; V = np.stack([Pa-q-t*.004, Pb-q+t*.004, Pb+q+t*.004, Pa+q-t*.004], 1).reshape(-1, 3)
    i = np.arange(len(ed))[:, None]*4; F = np.concatenate([i+A(0, 1, 2).astype(int), i+A(0, 2, 3).astype(int)])
    mesh.add(part, mat, V, F, np.repeat(Na, 4, 0), mirror=mirror)

# ---- solids ------------------------------------------------------------------------------------------------------
def frame(o=(0, 0, 0), x=(1, 0, 0), z=(0, 0, 1)):
    x = unit(A(*x)); z = A(*z); z = unit(z-x*(x@z)); y = np.cross(z, x); return np.stack([x, y, z], 0), A(*o)
def place(V, N, fr): R, o = fr; return V@R+o, N@R

def loft(secs, cap=(True, True), closed=True, crease=None):
    """Skin through sections [n, m, 3] with smooth normals; end caps flat."""
    S = np.asarray(secs, float); n, m = S.shape[:2]; F = gridF(n, m, cv=closed); V = S.reshape(-1, 3); c = V.mean(0)
    N = vnorm(V, F); parts = [(V, F, N)]
    mid = S[n//2]; cc = mid.mean(0); 
    s = np.sign(((mid-cc)*N[(n//2)*m:(n//2+1)*m]).sum()) or 1
    if s < 0: F = F[:, ::-1]; N = -N; parts = [(V, F, N)]
    for k, on in ((0, cap[0]), (n-1, cap[1])):
        if not on: continue
        ring = S[k]; c = ring.mean(0); d = c-S[1 if k == 0 else n-2].mean(0); v = np.concatenate([ring, c[None]]); f = np.array([(i, (i+1) % m, m) for i in range(m)])
        nn = np.cross(ring[1]-ring[0], c-ring[0]); 
        tot = sum(np.cross(ring[i]-c, ring[(i+1) % m]-c) for i in range(m))
        if tot@d < 0: f = f[:, ::-1]; tot = -tot
        parts.append((v, f, np.tile(unit(tot), (m+1, 1))))
    return merge(parts)

def merge(parts):
    V, F, N, b = [], [], [], 0
    for v, f, n in parts: V.append(v); F.append(np.asarray(f)+b); N.append(n); b += len(v)
    return np.concatenate(V), np.concatenate(F), np.concatenate(N)

def rrect(w, h, r, n=4):
    """Rounded rectangle outline, centred, counter-clockwise."""
    r = min(r, w/2-1e-5, h/2-1e-5); out = []
    for cx, cy, a in ((w/2-r, h/2-r, 0), (-w/2+r, h/2-r, 90), (-w/2+r, -h/2+r, 180), (w/2-r, -h/2+r, 270)):
        for t in np.linspace(0, 90, n): q = math.radians(a+t); out.append((cx+r*math.cos(q), cy+r*math.sin(q)))
    return np.array(out)

def plate(outline, t, bev=.002, nb=2, dome=0., back=False):
    """Flat piece from a 2D outline (u,v) with thickness along +w and a rounded front edge. Returns local V (u,v,w)."""
    o = np.asarray(outline, float); m = len(o); c = o.mean(0)
    nx = unit(np.roll(o, -1, 0)-np.roll(o, 1, 0)); nrm = np.stack([nx[:, 1], -nx[:, 0]], -1)
    ar = np.cross(o, np.roll(o, -1, 0)).sum(); nrm = nrm if ar > 0 else -nrm
    secs, ns = [], []
    secs.append(np.c_[o, np.zeros(m)]); ns.append(np.c_[nrm, np.zeros(m)])
    for k in range(nb+1):
        a = math.pi/2*k/nb; q = o-nrm*bev*(1-math.cos(a)); secs.append(np.c_[q, np.full(m, t-bev+bev*math.sin(a))]); ns.append(np.c_[nrm*math.cos(a), np.full(m, math.sin(a))])
    V = np.concatenate(secs); N = np.concatenate(ns); F = gridF(len(secs), m, cv=True, flip=ar < 0); parts = [(V, F[:, ::-1] if False else F, N)]
    # check winding
    f0 = np.cross(V[F[0][1]]-V[F[0][0]], V[F[0][2]]-V[F[0][0]])
    if f0@N[F[0][0]] < 0: parts = [(V, F[:, ::-1], N)]
    top = secs[-1]; v = [Vector(p[:2]) for p in top]; r = delaunay_2d_cdt(v, [], [list(range(m))], 1, 1e-7)
    tv = np.array([(p.x, p.y, t) for p in r[0]]); tf = np.array([f for f in r[2] if len(f) == 3])
    if len(tf):
        ar2 = np.cross(tv[tf[:, 1], :2]-tv[tf[:, 0], :2], tv[tf[:, 2], :2]-tv[tf[:, 0], :2]); tf = np.where((ar2 < 0)[:, None], tf[:, ::-1], tf)
        parts.append((tv, tf, np.tile(A(0, 0, 1), (len(tv), 1))))
        if back: parts.append((tv*A(1, 1, 0), tf[:, ::-1], np.tile(A(0, 0, -1), (len(tv), 1))))
    return merge(parts)

def box(w, h, d, r=.004, n=3, nb=2, fr=None):
    """Rounded box centred: sizes along local x,y,z."""
    o = rrect(w, h, max(r, .0005), n); V, F, N = plate(o, d/2, min(r, d/2-1e-5), nb)
    V2 = V*A(1, 1, -1); N2 = N*A(1, 1, -1); V, F, N = merge([(V, F, N), (V2, F[:, ::-1], N2)])
    return (*[a for a in place(V, N, fr)][:1], F, place(V, N, fr)[1]) if fr else (V, F, N)

def lathe(prof, n=32, axis='y', sharp=40):
    """Revolve [(radius, along)] about an axis; edges sharper than `sharp` degrees split."""
    p = np.asarray(prof, float); d = unit(np.diff(p, axis=0)); parts = []; run = [0]
    runs = []
    for i in range(1, len(p)-1):
        run.append(i)
        if math.degrees(math.acos(np.clip(d[i-1]@d[i], -1, 1))) > sharp: runs.append(run); run = [i]
    run.append(len(p)-1); runs.append(run)
    a = np.linspace(0, 2*math.pi, n, endpoint=False); ca, sa = np.cos(a), np.sin(a)
    for r in runs:
        q = p[r]; t = np.gradient(q, axis=0) if len(q) > 2 else np.repeat(q[1:]-q[:1], 2, 0); t = unit(t); nn = np.stack([t[:, 1], -t[:, 0]], -1)
        V = np.stack([q[:, 0:1]*ca, np.repeat(q[:, 1:2], n, 1), q[:, 0:1]*sa], -1); N = np.stack([nn[:, 0:1]*ca, np.repeat(nn[:, 1:2], n, 1), nn[:, 0:1]*sa], -1)
        F = gridF(len(q), n, cv=True); V = V.reshape(-1, 3); N = N.reshape(-1, 3)
        f = F[len(F)//2]; c = np.cross(V[f[1]]-V[f[0]], V[f[2]]-V[f[0]])
        if c@N[f].sum(0) < 0: F = F[:, ::-1]
        ok = np.linalg.norm(np.cross(V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]]), axis=1) > 1e-12
        parts.append((V, F[ok], N))
    V, F, N = merge(parts)
    if axis == 'x': V = V[:, [1, 0, 2]]; N = N[:, [1, 0, 2]]; F = F[:, ::-1]
    if axis == 'z': V = V[:, [0, 2, 1]]; N = N[:, [0, 2, 1]]; F = F[:, ::-1]
    return V, F, N

def tube(path, r, n=8, closed=False, sec=None, up=(0, 0, 1), cap=True):
    """Sweep a circle (or 2D section `sec`, scaled 1) along a path. r may vary."""
    p = np.asarray(path, float); m = len(p); r = np.broadcast_to(r, (m,)); 
    t = unit(np.roll(p, -1, 0)-np.roll(p, 1, 0)) if closed else unit(np.gradient(p, axis=0))
    up = A(*up); x = unit(np.cross(t, up)+1e-9); y = np.cross(x, t)
    a = np.linspace(0, 2*math.pi, n, endpoint=False); c = np.stack([np.cos(a), np.sin(a)], -1) if sec is None else np.asarray(sec, float)
    S = p[:, None]+(x[:, None]*c[None, :, :1]+y[:, None]*c[None, :, 1:])*r[:, None, None]
    if closed:
        F = gridF(m, len(c), cu=True, cv=True); V = S.reshape(-1, 3); N = vnorm(V, F)
        if ((V-np.repeat(p, len(c), 0))*N).sum() < 0: F = F[:, ::-1]; N = -N
        return V, F, N
    return loft(S, (cap, cap))

def shift(m, d): return m[0]+A(*d), m[1], m[2]
def scale(m, s): return m[0]*A(*s), m[1], unit(m[2]/A(*s))
def rot(m, axis, deg, o=(0, 0, 0)):
    a = math.radians(deg); c, s = math.cos(a), math.sin(a); R = {'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[axis]
    R = np.array(R).T; o = A(*o); return (m[0]-o)@R+o, m[1], m[2]@R
def sm(a, b, x): t = np.clip((np.asarray(x, float)-a)/(b-a), 0, 1); return t*t*(3-2*t)
