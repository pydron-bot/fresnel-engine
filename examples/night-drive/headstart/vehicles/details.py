"""Lamps, grilles, wheels, mirrors, handles, plates, underside."""
from geo import *
import body
from body import L, G, FX, RX, HUB, TR, TW, TRACK, ARCH

def loops(F):
    e = {a: b for a, b in boundary(F)}; out = []
    while e:
        a, b = next(iter(e.items())); q = [a]; e.pop(a)
        while b in e: q.append(b); b = e.pop(b)
        out.append(q+([b] if b != a else []))
    return out

def bucket(M, reg, d, wall, floor, part='body', lens=None, lensoff=-.002, shrink=.9, edge=.012, inset=.004, floors=True):
    """A recess behind an opening of the lower body: walls run back along d (metres vector), shrinking, to a floor."""
    pr, lb = body.LL['pr'], body.LL['lb']; T = body.LL['reg'][reg]
    ids = np.unique(T); m = {int(a): i for i, a in enumerate(ids)}; F = np.vectorize(lambda a: m[a])(T); P, N = L.pn(pr[ids, 0], pr[ids, 1]); d = A(*d)
    if lens: panel(M, part, lens, L, pr, T, lb, off=lensoff, strips=False, gap=.001, r=.0005)
    b = [e for e in boundary(F) if lb.get((min(int(ids[e[0]]), int(ids[e[1]])), max(int(ids[e[0]]), int(ids[e[1]]))), 'edge') != 'edge']
    vs = sorted({x for e in b for x in e}); k = {a: i for i, a in enumerate(vs)}; c = P.mean(0)
    n = len(vs); R0 = P[vs]-N[vs]*inset; R1 = R0+d*.25-N[vs]*edge*.2; back = lambda Q: c+(Q-c)*A(1, shrink, shrink)+d; R2 = back(P[vs])
    V = np.concatenate([R0, R1, R2]); FF = []
    for a, q in b:
        a, q = k[a], k[q]
        for o in (0, n): FF += [(a+o, q+o, q+o+n), (a+o, q+o+n, a+o+n)]
    M.add(part, wall, *flat(V, FF), mirror=True)
    if floors: M.add(part, floor, back(P), F, N, mirror=True)
    return P, F, N, ids

def inside(poly, q):
    x, y = q[..., 0], q[..., 1]; r = np.zeros(x.shape, bool); p = np.asarray(poly)
    for (a, b), (c, d) in zip(p, np.roll(p, -1, 0)):
        h = (b > y) != (d > y); r ^= h & (x < (c-a)*(y-b)/np.where(d == b, 1e-9, d-b)+a)
    return r

def outline(reg):
    F = body.LL['reg'][reg]; q = max(loops(F), key=len); return body.LL['pr'][q]

def blades(M, reg, vs, off, h, t, mat, part='body', ds=.12, vert=None):
    """Horizontal blades across an opening following the body; optional uprights at s in `vert`."""
    o = outline(reg); lo, hi = o[:, 0].min(), o[:, 0].max(); vo = (o[:, 1].min(), o[:, 1].max())
    def rib(s, v, up):
        ok = inside(o, np.stack([np.maximum(s, lo+1e-3), v], -1)); 
        if ok.sum() < 2: return
        i = np.where(ok)[0]; i = np.arange(i[0], i[-1]+1); P, N = L.pn(s[i], v[i], off); a = unit(np.gradient(P, axis=0)); u = np.cross(N, a)
        q = rrect(1, 1, .3, 3); S = P[:, None]+u[:, None]*(q[None, :, :1]*h)+N[:, None]*(q[None, :, 1:]*t); M.add(part, mat, *loft(S), mirror=True)
    for v in vs: s = np.arange(lo, hi, ds*.5); rib(s, np.full_like(s, v), 0)
    for s0 in (vert if vert is not None else []): v = np.linspace(vo[0], vo[1], 14); rib(np.full_like(v, s0), v, 1)

def along(sv, off): return L.pn(sv[:, 0], sv[:, 1], off)

def strip(M, sv, off, w, t, mat, part='body', mirror=True, dome=True):
    """A light guide or moulding following the lower body surface."""
    P, N = along(sv, off); a = unit(np.gradient(P, axis=0)); u = np.cross(N, a); q = rrect(1, 1, .45 if dome else .2, 3)
    M.add(part, mat, *loft(P[:, None]+u[:, None]*q[None, :, :1]*w+N[:, None]*q[None, :, 1:]*t), mirror=mirror)

def headlamp(M, hi=True):
    d = (-.085, -.035, .002); bucket(M, 'hlamp', d, 'black', 'dark', lens='lens', shrink=.86)
    dn = lambda pts, k=10: spline(pts, k)
    # running light: a guide along the foot and up the inner end
    strip(M, dn([(2.0, 6.12), (1.78, 5.98), (1.85, 5.78), (2.2, 5.60), (2.9, 5.47), (3.8, 5.46), (4.55, 5.70), (5.1, 6.08)], 6), -.020, .0085, .008, 'led')
    strip(M, dn([(2.35, 6.27), (3.0, 6.37), (3.8, 6.46), (4.6, 6.58), (5.2, 6.62)], 6), -.026, .012, .010, 'chrome')
    strip(M, dn([(4.75, 5.98), (5.0, 6.14), (5.3, 6.40)], 6), -.022, .013, .006, 'amber')
    for i, (s, v) in enumerate([(2.45, 5.98), (3.05, 5.94), (3.65, 5.95)]):
        P, N = L.pn(A(s), A(v)); c = P[0]+A(-.036, -.006, 0); fr = (np.stack([A(0, 1, 0), A(0, 0, 1), A(1, 0, 0)]), c)
        def put(m, mat): V, N_ = place(m[0], m[2], fr); M.add('body', mat, V, m[1], N_, mirror=True)
        put(box(.056, .040, .030, .008, 4), 'black'); put(shift(plate(rrect(.050, .034, .007, 4), .004, .002), (0, 0, .014)), 'chrome')
        u = lathe([(1e-5, .006), (.006, .0055), (.011, .003), (.0135, 0)], 18, 'z'); put(shift(scale(u, (1.35, .95, 1.2)), (0, 0, .018)), 'lowbeam' if i else 'lens')
    # small finned bezel floor
    blades(M, 'hlamp', [5.7, 5.85, 6.0, 6.15, 6.3], -.070, .003, .010, 'trim')

def taillamp(M):
    d = (.05, -.02, 0); bucket(M, 'tlamp', d, 'black', 'dark', lens='lensred', shrink=.92)
    strip(M, spline([(19, 5.77), (18.2, 5.77), (17.3, 5.74), (16.4, 5.66), (15.6, 5.66), (14.9, 5.83)], 8), -.013, .010, .006, 'tail')
    strip(M, spline([(16.9, 5.55), (16.3, 5.38), (15.7, 5.36), (15.1, 5.60)], 8), -.016, .006, .006, 'tail'); strip(M, spline([(16.9, 5.98), (16.3, 6.05), (15.7, 6.06), (15.1, 5.98)], 8), -.016, .006, .006, 'tail')
    strip(M, spline([(17.9, 5.88), (17.5, 5.88), (17.1, 5.88)], 4), -.012, .016, .004, 'reflector')

def openings(M, hi=True):
    bucket(M, 'grille', (-.055, 0, 0), 'black', 'dark', shrink=.96)
    blades(M, 'grille', np.arange(4.42, 5.9, .185), -.016, .0055, .018, 'black', vert=np.arange(0, 1.45, .115) if hi else None)
    o = outline('grille'); o = o[(o[:, 0] > .001)]; o = o[np.argsort(np.arctan2(o[:, 1]-5.1, o[:, 0]-.3))]; strip(M, np.concatenate([[(0, o[0, 1])], o, [(0, o[-1, 1])]]), -.001, .010, .012, 'satin')
    bucket(M, 'intake', (-.10, 0, 0), 'trim', 'dark', shrink=.95); blades(M, 'intake', [2.05, 2.35, 2.65, 2.95], -.022, .007, .020, 'trim', vert=np.arange(0, 2.2, .20) if hi else None)
    bucket(M, 'vent', (-.06, -.02, 0), 'trim', 'dark', shrink=.8); blades(M, 'vent', [2.3, 2.7, 3.1], -.018, .010, .012, 'trim')
    bucket(M, 'plate', (.022, 0, 0), 'trim', 'trim', shrink=.97)
    bucket(M, 'diff', (.05, 0, .01), 'trim', 'dark', shrink=.97); blades(M, 'diff', [], -.004, .008, .03, 'trim', vert=[18.8, 18.2, 17.4])
    # plates
    for sx, x, z, tilt in ((1, 2.452, .435, 3), (-1, -2.405, .70, 6)):
        fr = (np.stack([A(0, sx, 0), A(0, 0, 1), A(sx, 0, 0)]), A(x, 0, z))
        for q, m in ((plate(rrect(.318, .165, .012, 4), .008, .002), 'trim'), (shift(plate(rrect(.305, .152, .010, 4), .003, .001), (0, 0, .008)), 'plate')): V, N = place(q[0], q[2], fr); M.add('body', m, V, q[1], N)
    for y in (.045, -.045): v = box(.03, .012, .010, .003); M.add('body', 'lens', *shift(v, (-2.43, y, .795)))
    # exhaust tips
    for z in (0,):
        t = lathe([(.030, -.10), (.031, 0), (.034, .002), (.036, 0), (.036, -.10)], 24, 'x'); t = scale(t, (-1, 1.45, .9)); M.add('body', 'chrome', t[0]+A(-2.36, .56, .262), t[1][:, ::-1], t[2], mirror=True)

def wheel(M, part, detail=3):
    """Left wheel at the origin, face towards +y."""
    n = 64 if detail == 3 else 28 if detail == 2 else 14; w = TW/2; rr = .2355
    # tyre: bead, sidewall with a rim guard and a raised ring, shoulder, tread with grooves
    pr = [(rr-.004, .092), (rr+.006, .104), (.262, .1125), (.285, .1135), (.2865, .1145), (.2885, .1145), (.290, .1135), (.309, .110), (.322, .101), (.3305, .088)]
    tr = [(.3335, .074)]
    if detail == 3:
        for g in (.052, .018): tr += [(TR-.0006, g+.0055), (TR-.0085, g+.0035), (TR-.0085, g-.0035), (TR, g-.0055)]
    p = pr+tr; p = p+[(r, -y) for r, y in p[::-1]]
    if detail < 3: p = [(rr-.004, .092), (.262, .1125), (.309, .110), (.3305, .088), (TR, .06), (TR, -.06), (.3305, -.088), (.262, -.1125), (rr, -.09)]
    M.add(part, 'tire', *lathe(p, n, sharp=48))
    if detail == 3:                                               # shoulder blocks
        S = []
        for i in range(72):
            for s in (1, -1): b = box(.011, .010, .034, .002, 2, 1); b = rot(shift(rot(b, 'x', 0), (0, 0, 0)), 'x', 0); V = np.c_[b[0][:, 0], b[0][:, 2], b[0][:, 1]]; N = np.c_[b[2][:, 0], b[2][:, 2], b[2][:, 1]]; q = (V+A(0, s*.090, .3275), b[1][:, ::-1], N); q = rot(q, 'x', 0); q = rot(rot(q, 'x', -s*17, (0, s*.090, .3275)), 'y', 5*i+(2.5 if s < 0 else 0)); S.append(q)
        M.add(part, 'tire', *merge(S))
    # rim barrel
    M.add(part, 'alloy' if detail == 3 else 'alloy', *lathe([(rr-.003, .090), (rr+.004, .0985), (rr+.002, .1015), (rr-.004, .1005), (rr-.010, .094), (rr-.013, .080), (rr-.020, .066), (rr-.024, .02), (rr-.030, -.06), (rr-.008, -.092), (rr+.004, -.097)] if detail > 1 else [(rr, .098), (rr-.012, .09), (rr-.02, .05), (rr-.02, .0)], n, sharp=60))
    if detail == 1:
        M.add(part, 'alloy', *lathe([(1e-4, .062), (.06, .066), (.12, .060), (rr-.015, .078)], n)); return
    # five split spokes
    S, B = [], []
    for i in range(5):
        for s in (-1, 1):
            sec = []
            for t in np.linspace(0, 1, 9 if detail == 3 else 3):
                r = .050+(rr-.0145-.050)*t; a = s*(.030+.155*t**1.15)*(1-.02*t); y = .058+.012*math.sin(t*2.2)+.016*t**2; wd = .0165-.0045*math.sin(math.pi*t)+.006*max(0, t-.85)/.15; dp = .020-.007*t
                pr2 = A((-wd, -dp), (-wd*.92, -.002), (-wd*.62, 0), (wd*.62, 0), (wd*.92, -.002), (wd, -dp)); c, q = math.cos(a), math.sin(a)
                sec.append([(r*q+u*c, y+v, r*c-u*q) for u, v in pr2])
            q = rot(loft(sec, (False, False)), 'y', 72*i); (S).append(q)
    v = merge(S); M.add(part, 'alloy', *v)
    M.add(part, 'alloy', *lathe([(.031, .070), (.036, .069), (.060, .061), (.068, .050), (.070, .030)], 40 if detail == 3 else 14, sharp=60)); M.add(part, 'black', *lathe([(1e-4, .0705), (.020, .070), (.029, .068), (.031, .063)], 30 if detail == 3 else 10))
    if detail == 3:
        for i in range(5): u = lathe([(1e-4, .066), (.0075, .066), (.0095, .064), (.0098, .050)], 6, sharp=20); M.add(part, 'chrome', *rot(shift(u, (0, 0, .0515)), 'y', 72*i+36))
        u = lathe([(1e-4, .098), (.003, .098), (.0035, .080)], 8); M.add(part, 'rubber', *shift(u, (0, 0, -.2125)))
def brake(M, part, detail=3, rear=False):
    n = 48 if detail == 3 else 18
    M.add(part, 'disc', *lathe([(.082, .030), (.160, .030), (.162, .028), (.162, .006), (.160, .004), (.082, .004)], n)); M.add(part, 'alloydark', *lathe([(1e-4, .046), (.076, .046), (.082, .042), (.082, .020)], 24))
    if detail < 3: return
    a = np.radians(np.linspace(-34, 34, 9)); sec = []
    for r, y in ((.100, .040), (.104, .050), (.150, .052), (.171, .044), (.173, .0), (.105, -.004), (.100, .0)): sec.append([(r*math.cos(t)*1., y, r*math.sin(t)) for t in a])
    S = np.array(sec).transpose(1, 0, 2); v = loft(S); v = rot(v, 'y', 200 if not rear else -20); M.add(part, 'caliper', *v)

def mirrors(M, detail=3):
    k = 14 if detail == 3 else 7; n = 24 if detail == 3 else 12
    # housing: sections across y from the stalk outwards, open at the back for the glass
    c = A(.585, .985, 1.035); sec = []
    for t in np.linspace(0, 1, k):
        y = -.115+.235*t; w = (1-abs(2*t-1)**3.2)**.45*.5+.02 if 0 < t < 1 else .02; hh = .074*w*2*(1-.16*t); dd = .070*w*2
        a = np.linspace(0, 2*math.pi, n, endpoint=False); X = np.cos(a); Z = np.sin(a); X = np.where(X > 0, X*dd*(1-.25*Z**2), X*.016*w*2); sec.append(np.c_[X-.10*(y+.115)*.55, np.full(n, y), Z*hh-.012*t])
    V, F, N = loft(sec); up = (V[F].mean(1)[:, 2] > -.028); 
    M.add('body', 'paint', V+c, F[up], N, mirror=True); M.add('body', 'black', V+c, F[~up], N, mirror=True)
    o = rrect(.180, .112, .042, 6 if detail == 3 else 3); m = plate(o, .004, .0015, 1); fr = frame((0, 0, 0)); R = np.stack([unit(A(.09, 1, 0)), A(0, 0, 1), unit(A(-1, .09, 0))]); V, N = place(m[0], m[2], (R, c+A(-.036, .004, -.004))); V2, F2, N2 = V, m[1], N
    if np.cross(V[m[1][0][1]]-V[m[1][0][0]], V[m[1][0][2]]-V[m[1][0][0]])@N[m[1][0][0]] < 0: F2 = F2[:, ::-1]
    M.add('body', 'black', V2+A(.0015, 0, 0), F2, N2, mirror=True)
    m = plate(rrect(.166, .098, .036, 6 if detail == 3 else 3), .003, .001, 1); V, N = place(m[0], m[2], (R, c+A(-.0385, .004, -.004))); M.add('mirror_L', 'mirror', V, F2 if False else (m[1] if np.cross(V[m[1][0][1]]-V[m[1][0][0]], V[m[1][0][2]]-V[m[1][0][0]])@N[m[1][0][0]] > 0 else m[1][:, ::-1]), N, mirror=True)
    s = [[(c[0]+.012+.030*math.cos(a)*w, y, c[2]-.052+dz+.012*math.sin(a)*w) for a in np.linspace(0, 2*math.pi, 12, endpoint=False)] for y, dz, w in ((.75, -.040, 1.5), (.80, -.034, 1.3), (.85, -.018, 1.1), (.92, .004, 1.0))]; M.add('body', 'black', *loft(s), mirror=True)
    if detail == 3: q = spline([(c[0]+.052, .90, c[2]-.004), (c[0]+.050, 1.0, c[2]-.006), (c[0]+.018, 1.085, c[2]-.010)], 8); M.add('body', 'amber', *tube(q, .0045, 8), mirror=True)

def handles(M, detail=3):
    for x in (.035, -.795):
        z = .838+(.8-x)*.012; q = body.VL([(x, z)])[0]; P, N = L.pn(A(q[0]), A(q[1])); P, N = P[0], N[0]; sec = []
        for t in np.linspace(-1, 1, 15 if detail == 3 else 7):
            h = .0125*(1-abs(t)**6*.45)-.002*t; lift = .034*(1-abs(t)**5)+.004; th = .006*(1-abs(t)**6*.3); a = np.linspace(0, 2*math.pi, 12 if detail == 3 else 6, endpoint=False)
            sec.append(P+N*lift+np.outer(np.cos(a)*th, N)+np.outer(np.sin(a)*h, A(0, 0, 1))+A(.112*t, -.0, .002*t))
        M.add('body', 'paint', *loft(sec), mirror=True)
        if detail == 3:
            sc = scale(lathe([(1e-4, .0012), (.030, .0012), (.036, .0004)], 24, 'y'), (1.6, 1, .8)); M.add('body', 'black', sc[0]+P+A(.02, .0005, -.002), sc[1], sc[2], mirror=True)
    # fuel door, right side
    a = np.linspace(0, 2*math.pi, 40, endpoint=False); q = body.VL(np.c_[-1.66+.078*np.sign(np.cos(a))*np.abs(np.cos(a))**.7, .800+.070*np.sign(np.sin(a))*np.abs(np.sin(a))**.7]); P, N = L.pn(q[:, 0], q[:, 1], .0004); m = A(1, -1, 1); 
    V, F, NN = tube(P*m, .0016, 5, True, up=(0, 1, 0)); M.add('body', 'dark', V, F, NN)

def trims(M, detail=3):
    """Mouldings round the glass, wipers, aerial."""
    D = body.GG['dlo']; q = resample(D, .06 if detail == 3 else .14, True); P, N = G.pn(q[:, 0], q[:, 1], .001); a = unit(np.roll(P, -1, 0)-np.roll(P, 1, 0)); u = np.cross(N, a); sec = rrect(1, 1, .35, 3)
    S = P[:, None]+u[:, None]*sec[None, :, :1]*.012+N[:, None]*sec[None, :, 1:]*.007; V = S.reshape(-1, 3); F = gridF(len(P), len(sec), True, True); NN = vnorm(V, F)
    if ((V-np.repeat(P, len(sec), 0))*NN).sum() < 0: F = F[:, ::-1]; NN = -NN
    M.add('body', 'satin', V, F, NN, mirror=True)
    # belt weatherstrip under the side glass
    x = np.linspace(.60, -1.32, 24); s = body.VG(np.c_[x, np.interp(x, [-1.33, -1.1, -.3, .625], [1.006, .981, .949, .941])]); P, N = G.pn(s[:, 0], s[:, 1], .004); M.add('body', 'black', *tube(P, .009, 6), mirror=True)
    # wipers
    for base, tip, mid in (((1.015, .42, .990), (.80, -.10, 1.105), .55), ((1.03, -.18, .990), (.72, -.52, 1.085), .5)):
        def on(y, a): p, n = G.pn(A(a), np.interp(abs(y), [0, .19, .40, .57], [8, 7, 6, 5])*np.ones(1), .016); return p[0]*A(1, np.sign(y) or 1, 1)
        s0, s1 = (.32, .62) if base[1] > 0 else (.34, .60); ya, yb = (.36, -.24) if base[1] > 0 else (-.20, -.60); arm = [A(*base), on(ya, .25)+A(0, 0, .012), on((ya+yb)/2, s0+.10)+A(0, 0, .012)]
        M.add('body', 'trim', *tube(spline(arm, 6), np.linspace(.008, .004, 13), 6)); bl = [on(ya-(ya-yb)*t, .30+.22*t) for t in np.linspace(-.05, 1, 10)]; M.add('body', 'rubber', *tube(np.array(bl), .006, 5))

def underside(M, detail=3):
    s = np.linspace(0, 19, 60 if detail == 3 else 20); P = L.raw(s, np.zeros_like(s)); P = P[P[:, 0].argsort()[::-1]]; V, F = [], []
    for x, y, z in P: V += [(x, y, z+.012), (x, -y, z+.012)]
    F = [(2*i, 2*i+1, 2*i+3) for i in range(len(P)-1)]+[(2*i, 2*i+3, 2*i+2) for i in range(len(P)-1)]; v = np.array(V)
    keep = [f for f in F if not any(abs(v[list(f)].mean(0)[0]-ax) < ARCH+.02 for ax in (FX, RX))]; F = np.array(keep); 
    if np.cross(v[F[0][1]]-v[F[0][0]], v[F[0][2]]-v[F[0][0]])[2] > 0: F = F[:, ::-1]
    M.add('body', 'under', *flat(v, F))
    for ax in (FX, RX):
        a = np.radians(np.linspace(-28, 208, 26 if detail == 3 else 12)); R = ARCH-.002; S = []
        for y in (.885, .60, .52): S.append([(ax+R*math.cos(t), y-(.03 if y > .8 else 0), HUB+R*math.sin(t)) for t in a])
        S = np.array(S); V = S.reshape(-1, 3); F = gridF(3, len(a)); n = np.array([(ax, 0, HUB)])-V; n[:, 1] = 0; n = unit(n)
        if np.cross(V[F[0][1]]-V[F[0][0]], V[F[0][2]]-V[F[0][0]])@n[0] < 0: F = F[:, ::-1]
        M.add('body', 'under', V, F, n, mirror=True)
        V = np.concatenate([S[2], [(ax, .52, HUB)]]); F = np.array([(i, i+1, len(a)) for i in range(len(a)-1)]); 
        if np.cross(V[F[0][1]]-V[F[0][0]], V[F[0][2]]-V[F[0][0]])[1] < 0: F = F[:, ::-1]
        M.add('body', 'under', *flat(V, F), mirror=True); M.add('body', 'under', *box(.12, 2*.55, .10, .02, 3, 1, frame((ax, 0, HUB-.02))))
