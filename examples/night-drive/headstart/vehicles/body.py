"""Exterior of a midsize sedan of no make. All numbers metres. See geo.py for the frame."""
from geo import *
FX, RX, HUB, TR, TW, TRACK = 1.52, -1.31, .335, .335, .225, .795
ARCH = .372

def lower_net():
    xs = A(1.85, 1.52, 1.10, .70, .25, -.20, -.65, -1.00, -1.31, -1.68, -2.02)
    #        xf    z@front  z side(front..rear)  z rear   y max  xr    
    L = [(2.330, .180, .175, .200, .255, .815, -2.300),
         (2.395, .215, .205, .225, .295, .868, -2.375),
         (2.440, .330, .325, .335, .400, .894, -2.420),
         (2.450, .460, .470, .480, .530, .904, -2.440),
         (2.435, .585, .600, .620, .665, .912, -2.440),
         (2.390, .690, .715, .760, .800, .915, -2.425),
         (2.315, .758, .815, .868, .925, .905, -2.415)]
    net = np.zeros((20, 11, 3))
    fx, fy = A(0, .018, .075, .205, .400), A(0, .33, .635, .865, .965)
    ry, rx = A(.975, .885, .65, .33, 0), A(.40, .175, .055, .012, 0)
    for k, (xf, zf, zs0, zs1, zr, Y, xr) in enumerate(L):
        u = np.linspace(0, 1, 11); zs = zs0+(zs1-zs0)*u
        yy = Y-.012*np.abs(xs/2)**3-.02*sm(-1.3, -2.1, xs)-.012*sm(1.5, 1.9, xs)
        net[0:5, k] = np.c_[xf-fx, fy*Y, zf+(zs0-zf)*sm(0, 1, A(0, .1, .35, .7, .95))]
        net[5:16, k] = np.c_[xs, yy, zs]
        net[15:20, k] = np.c_[xr+rx, ry*Y*A(.985, .985, 1, 1, 1), zs1+(zr-zs1)*sm(0, 1, A(.1, .4, .75, 1, 1))]
    k7 = A((2.235, 0, .800), (2.225, .28, .800), (2.18, .54, .801), (2.075, .725, .812), (1.93, .815, .832), (1.76, .862, .862), (1.50, .880, .892), (1.10, .882, .902), (.70, .880, .903), (.25, .878, .903),
           (-.20, .876, .907), (-.65, .873, .915), (-1.00, .870, .925), (-1.31, .862, .940), (-1.68, .838, .962), (-1.99, .790, .984), (-2.21, .690, 1.000), (-2.325, .50, 1.012), (-2.365, .26, 1.018), (-2.372, 0, 1.020))
    k10 = A((1.00, 0, .985), (.99, .15, .984), (.965, .30, .981), (.92, .44, .975), (.86, .56, .966), (.79, .655, .955), (.70, .715, .945), (.58, .745, .938), (.42, .755, .935), (.15, .76, .938),
            (-.20, .76, .945), (-.60, .755, .955), (-1.00, .735, .968), (-1.30, .69, .985), (-1.50, .61, 1.005), (-1.62, .50, 1.020), (-1.69, .37, 1.032), (-1.73, .24, 1.040), (-1.745, .12, 1.043), (-1.75, 0, 1.044))
    hood = np.interp(np.arange(20), [0, 4, 7, 9, 13, 16, 19], [.034, .032, .016, .010, .010, .012, .012])[:, None]*A(0, 0, 1)
    net[:, 7] = k7; net[:, 10] = k10
    net[:, 8] = k7+(k10-k7)*.34+hood*.95; net[:, 9] = k7+(k10-k7)*.68+hood*.9
    return net

def sculpt(P, s, v):
    P = P.copy(); x, y, z = P[..., 0], P[..., 1], P[..., 2]; side = sm(.62, .80, y)
    for ax in (FX, RX):
        r = np.hypot(x-ax, z-HUB); P[..., 1] += side*.013*np.exp(-((r-ARCH-.01)/.055)**2)*sm(.95, .8, z)
    doors = sm(1.15, .75, x)*sm(-1.05, -.75, x)*side
    P[..., 1] -= doors*.016*np.exp(-((z-.47)/.10)**2)          # hollow above the sill
    zc = .772+.030*(.8-x)*.6                                    # character line, rising to the tail lamp
    run = side*sm(1.75, 1.2, x)*sm(-2.15, -1.7, x)
    P[..., 1] += run*(.0075*np.exp(-np.abs(z-zc)/.030)*np.where(z < zc, 1, .55)-.004*np.exp(-((z-zc-.055)/.03)**2))
    # hood: a raised middle with soft shoulders
    top = sm(6.9, 7.6, v)*sm(8.5, 6.5, s); w = .34+.10*sm(1.0, 2.2, x)*-1+.10
    P[..., 2] += top*.010*sm(w+.05, w-.035, np.abs(y))
    # nose: grille recess lip and a shallow chin shelf
    nose = sm(1.95, 2.25, x)
    P[..., 0] -= nose*.016*np.exp(-((z-.405)/.030)**2)*sm(.85, .55, y)
    tail = sm(-1.95, -2.2, x); P[..., 0] += tail*.030*np.exp(-((z-.60)/.10)**2)*sm(.80, .55, np.abs(y))
    P[..., 0] -= tail*.018*np.exp(-((z-1.0)/.022)**2)          # lip on the deck
    return P

def green_net():
    # a: x at centre, z centre, sweep back at the pillar, pillar (y, z), belt y, belt z
    st = [(1.030, .972, .300, .700, .948, .752, .925), (.830, 1.085, .275, .676, 1.045, .760, .925), (.560, 1.218, .235, .642, 1.168, .766, .926), (.300, 1.322, .190, .610, 1.268, .770, .928),
          (.080, 1.388, .140, .585, 1.336, .772, .930), (-.140, 1.424, .080, .570, 1.374, .772, .933), (-.400, 1.440, .020, .565, 1.392, .771, .940), (-.660, 1.432, 0, .562, 1.384, .768, .948),
          (-.920, 1.400, -.030, .556, 1.350, .760, .957), (-1.180, 1.338, -.080, .552, 1.284, .744, .970), (-1.420, 1.240, -.120, .552, 1.190, .724, .985), (-1.640, 1.128, -.130, .560, 1.088, .700, 1.00), (-1.800, 1.036, -.120, .580, 1.010, .680, .998)]
    net = np.zeros((len(st), 9, 3))
    for a, (xc, zc, sw, yp, zp, yb, zb) in enumerate(st):
        X = lambda y: xc-sw*(y/max(yp, .1))**2.2
        d = A(yp-yb, zp-zb); h = max(zp-zb, 0); n = A(.010, 0)*min(h/.3, 1)*1.6
        row = [(yb+.012, zb-.05), (yb, zb), (yb+d[0]*.40+n[0], zb+d[1]*.42), (yb+d[0]*.80+n[0]*.8, zb+d[1]*.82), (yp+.006, zp+.002), (yp-.045, zp+(zc-zp)*.36), (yp-.18, zp+(zc-zp)*.72), (.19, zp+(zc-zp)*.955), (0, zc)]
        for b, (y, z) in enumerate(row): net[a, b] = (X(min(y, yp+.02)), y, z)
        net[a, 0, 0] = net[a, 1, 0] = X(yp)
    return net

L = Surf(lower_net(), sym0=True, sym1=True, post=sculpt)
G = Surf(green_net(), vsym1=True)
sideL = lambda P: (P[:, 1] > .6)
VL = lambda pts: L.inv(pts, [0, 2], sideL)          # from the side view (x, z)
VG = lambda pts: G.inv(pts, [0, 2], lambda P: P[:, 1] > .5)

def arclen(surf, ks, kv):
    t = np.linspace(0, surf.ns-1, 20*(surf.ns-1)+1); p = surf.raw(t, np.full_like(t, kv)); l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])[::20]
    t = np.linspace(0, surf.nv-1, 20*(surf.nv-1)+1); p = surf.raw(np.full_like(t, ks), t); m = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])[::20]
    return l+np.arange(len(l))*1e-3, m+np.arange(len(m))*1e-3

def arch_curve(ax, n):
    a = np.linspace(math.radians(-27), math.radians(207), n); return np.c_[ax+ARCH*np.cos(a), HUB+ARCH*np.sin(a)]

def lod_grid(n, q):
    """Index-unit samples: q samples per unit, by station."""
    o = []
    for i in range(n-1): o += list(i+np.arange(q[i])/q[i])
    return o+[n-1]

def exterior(M, D=1.0, gaps=True, detail=3):
    """D scales the sampling distance; detail 3 driven, 2 near traffic, 1 far."""
    c = .024*D; su, sv = arclen(L, 9, 5); sv = sv+np.interp(np.arange(11), [0, 6, 10], [0, 0, .25])
    R = lambda q: resample(np.c_[np.interp(q[:, 0], np.arange(20), su), np.interp(q[:, 1], np.arange(11), sv)], c)
    def P(q, closed=False):
        m = resample(np.c_[np.interp(q[:, 0], np.arange(20), su), np.interp(q[:, 1], np.arange(11), sv)], c, closed); return np.c_[np.interp(m[:, 0], su, np.arange(20)), np.interp(m[:, 1], sv, np.arange(11))]
    na = max(7, int(40/D)); af, ar = VL(arch_curve(FX, na)), VL(arch_curve(RX, na)); af[0, 1] = af[-1, 1] = ar[0, 1] = ar[-1, 1] = 0
    sd = lambda pts: P(VL(spline(pts, 10)))
    prm = lambda pts: P(spline(pts, 10))
    HL = prm([(1.62, 5.72), (2.1, 5.50), (2.9, 5.36), (3.8, 5.34), (4.6, 5.60), (5.2, 6.05), (5.62, 6.52)])       # lamp lower edge
    HU = prm([(1.62, 6.24), (2.1, 6.33), (2.9, 6.42), (3.8, 6.52), (4.6, 6.66), (5.2, 6.70), (5.62, 6.52)])
    HC = prm([(1.62, 5.72), (1.52, 5.98), (1.62, 6.24)])
    TL = prm([(19, 5.55), (18, 5.54), (17.2, 5.42), (16.2, 5.16), (15.3, 5.26), (14.5, 5.87)])
    TU = prm([(19, 5.98), (18, 6.0), (17.2, 6.08), (16.2, 6.18), (15.3, 6.20), (14.5, 5.87)])
    front_door = sd([(.80, .925), (.835, .82), (.855, .66), (.845, .50), (.79, .30)])
    bline = sd([(-.262, .945), (-.262, .80), (-.255, .60), (-.238, .30)])
    rear_door = sd([(-1.075, .975), (-1.10, .88), (-1.075, .80), (-.985, .690), (-.900, .56), (-.858, .43), (-.842, .30)])
    up = lambda q, v: np.concatenate([[(q[0, 0], v)], q])       # carry a door line up to the belt edge
    sill = sd([(1.175, .310), (.80, .318), (0, .322), (-.845, .325), (-.97, .318)])
    hood = prm([(0, 6.50), (1.6, 6.56), (3.0, 6.66), (4.1, 6.93), (4.9, 7.30), (5.5, 7.85), (5.92, 8.65), (6.08, 9.4), (6.12, 10)])
    hoodL = prm([(5.62, 6.52), (5.50, 6.95), (5.05, 7.50)])
    fbump = np.concatenate([HL[-1:], P(VL(spline([(1.885, .60), (1.870, .53), (1.850, .480)], 8)))])
    rbump = np.concatenate([TL[-1:], P(VL(spline([(-1.83, .70), (-1.70, .60), (-1.640, .480)], 8)))])
    deck = prm([(19, 4.62), (18, 4.62), (17.25, 4.72), (17.0, 5.0), (16.96, 5.7), (16.75, 6.4), (16.2, 6.95), (15.35, 7.6), (14.7, 8.5), (14.35, 9.4), (14.25, 10)])
    grille = P(rounded([(-.001, 4.95), (1.05, 4.98), (1.55, 5.62), (1.45, 5.86), (-.001, 5.86)], .001, 2), False)
    cl = [('arch', af, 0), ('arch', ar, 0), ('gap', np.concatenate([front_door[:1]*[1, 0]+[0, 10], front_door]), 0), ('gap', np.concatenate([bline[:1]*[1, 0]+[0, 10], bline]), 0), ('gap', np.concatenate([rear_door[:1]*[1, 0]+[0, 10], rear_door]), 0),
          ('gap', sill, 0), ('gap', hood, 0), ('gap', hoodL, 0), ('lamp', HC, 0), ('lamp', HL, 0), ('lamp', HU, 0), ('lamp', TL, 0), ('lamp', TU, 0), ('gap', fbump, 0), ('gap', rbump, 0), ('gap', deck, 0)]
    g1 = P(spline([(0, 5.93), (.9, 5.93), (1.3, 5.91), (1.41, 5.84), (1.39, 5.70), (1.2, 4.85), (1.05, 4.42), (.92, 4.31), (.6, 4.28), (0, 4.28)], 6)); cl.append(('hole', g1, 0))
    g2 = P(spline([(0, 3.25), (1.2, 3.24), (1.95, 3.12), (2.25, 2.75), (2.15, 2.15), (1.7, 1.85), (.8, 1.76), (0, 1.75)], 8)); cl.append(('hole', g2, 0))
    g3 = P(rounded([(2.75, 1.95), (3.55, 1.85), (3.95, 2.35), (3.85, 3.35), (3.55, 3.55), (3.05, 3.2)], .35, 4), True); cl.append(('hole', g3, 1))
    r1 = P(spline([(19, 4.25), (18.2, 4.25), (17.75, 4.12), (17.65, 3.75), (17.8, 3.40), (18.3, 3.28), (19, 3.28)], 8)); cl.append(('hole', r1, 0))
    r2 = P(spline([(19, 2.35), (18, 2.35), (17, 2.42), (16.2, 2.5), (15.6, 2.35), (15.5, 1.9), (16.1, 1.55), (17.3, 1.45), (19, 1.45)], 8)); cl.append(('hole', r2, 0))
    cl.append(('gap', P(np.array([(0, 9.42), (5.0, 9.36), (6.3, 9.1)])), 0))
    seeds = [('cowl', 1, 9.7), ('hood', .3, 8), ('fender', 6.5, 7.2), ('fender', 7.3, 3), ('fdoor', 9, 5), ('rdoor', 11, 5), ('quarter', 14, 7), ('quarter', 12.95, 7), ('sill', 8.6, .8), ('fender', 7.0, 9), ('fbumper', 0.2, 4.2), ('fbumper', 4.6, 4), ('fbumper', .3, 6.2), ('rbumper', 15.8, 4), ('rbumper', 18.8, 2.8), ('trunk', 18.5, 8), ('trunk', 18.5, 4.8),
             ('hlamp', 3.2, 6.1), ('tlamp', 17.8, 5.7), ('tlamp', 15.6, 5.8), ('grille', .3, 5.4), ('intake', .3, 2.6), ('vent', 3.5, 2.6), ('plate', 18.8, 3.8), ('diff', 18.6, 1.9), ('wellF', 6, 3), ('wellR', 13, 3), ('sill', 7.2, .5)]
    q = np.array([5, 5, 6, 7, 6, 4, 4, 3, 2, 2, 2, 2, 3, 4, 4, 5, 7, 6, 5]); qv = np.array([4, 4, 3, 3, 3, 4, 5, 6, 5, 5])
    if D > 1: q = np.maximum(1, np.round(q/D**.8)).astype(int); qv = np.maximum(1, np.round(qv/D**.8)).astype(int)
    an = np.diff(su)*np.interp(np.arange(19), [0, 4, 6, 14, 15.5, 18], [1, 1, .4, .4, 1, 1]); sa = np.concatenate([[0], np.cumsum(an)])
    pr, reg, lb = trimmed(L, cl, seeds, lod_grid(20, q), lod_grid(11, qv), sa, sv)
    LL.clear(); LL.update(pr=pr, reg=reg, lb=lb, su=su, sv=sv)
    st = dict(strips=detail >= 2, gap=.0022 if gaps else 0, r=.0018 if gaps else 0)
    for n in ('hood', 'fender', 'fdoor', 'rdoor', 'quarter', 'fbumper', 'rbumper', 'trunk'):
        if n in reg: panel(M, 'body', 'paint', L, pr, reg[n], lb, **st)
    if 'cowl' in reg: panel(M, 'body', 'trim', L, pr, reg['cowl'], lb, **st)
    if 'sill' in reg: panel(M, 'body', 'paint', L, pr, reg['sill'], lb, **st)
    if detail >= 2: gapfloor(M, 'body', 'dark', L, pr, lb, ('gap',))
    return pr, reg, lb
LL = {}

def greenhouse(M, D=1.0, detail=3):
    c = .022*D; su, sv = arclen(G, 6, 4); t = np.linspace(0, 12, 241)
    p = G.raw(t, np.full_like(t, 8.)); su = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])[::20]
    p = G.raw(np.full(161, 6.), np.linspace(0, 8, 161)); sv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])[::20]
    def P(q, closed=False):
        m = resample(np.c_[np.interp(q[:, 0], np.arange(13), su), np.interp(q[:, 1], np.arange(9), sv)], c, closed); return np.c_[np.interp(m[:, 0], su, np.arange(13)), np.interp(m[:, 1], sv, np.arange(9))]
    sg = lambda pts, r: P(VG(rounded(pts, r, 6)), True)
    prm = lambda pts: P(spline(pts, 10))
    # daylight openings, side view
    dlo = sg([(.625, .945), (.36, 1.090), (.10, 1.240), (-.10, 1.322), (-.40, 1.355), (-.70, 1.343), (-.95, 1.295), (-1.18, 1.195), (-1.345, 1.085), (-1.335, 1.010), (-1.10, .985), (-.3, .953)], [.03, .2, .3, .3, .5, .4, .35, .3, .05, .04, .1, .3])
    wsp = [(.10, 8), (.12, 6.6), (.18, 5.4), (.30, 4.80), (.7, 4.68), (1.5, 4.66), (2.5, 4.68), (3.3, 4.74), (3.72, 4.95), (3.86, 5.5), (3.92, 6.6), (3.94, 8)]
    blp = [(8.42, 8), (8.44, 6.6), (8.52, 5.5), (8.7, 4.95), (9.2, 4.72), (10.2, 4.68), (11.1, 4.72), (11.5, 4.95), (11.62, 5.6), (11.66, 6.8), (11.67, 8)]
    ws, bl = prm(wsp), prm(blp)
    wi = prm([(.36, 8), (.38, 6.6), (.44, 5.5), (.62, 5.02), (1.0, 4.88), (1.6, 4.86), (2.5, 4.88), (3.15, 4.96), (3.50, 5.25), (3.62, 6.0), (3.55, 7.0), (3.36, 7.35), (3.33, 8)])
    bi = prm([(8.62, 8), (8.64, 6.6), (8.72, 5.6), (8.95, 5.12), (9.4, 4.94), (10.2, 4.90), (10.9, 4.95), (11.2, 5.2), (11.32, 5.8), (11.36, 6.8), (11.37, 8)])
    ln = lambda pts: P(VG(np.array(pts, float)))
    b1, b2, q1, q2 = ln([(-.205, .93), (-.235, 1.36)]), ln([(-.300, .93), (-.330, 1.37)]), ln([(-1.065, .96), (-1.020, 1.29)]), ln([(-1.090, .96), (-1.045, 1.285)])
    cl = [('dlo', dlo, 1), ('glass', ws, 0), ('glass', bl, 0), ('frit', wi, 0), ('frit', bi, 0), ('bar', b1, 0), ('bar', b2, 0), ('bar', q1, 0), ('bar', q2, 0)]
    seeds = [('wsf', .22, 7.5), ('ws', 2, 7), ('backf', 8.52, 7.5), ('back', 10, 7), *[(n, *VG(np.array([p], float))[0]) for n, p in (('gf', (.1, 1.1)), ('bp', (-.265, 1.1)), ('gr', (-.7, 1.1)), ('bar', (-1.063, 1.1)), ('gq', (-1.18, 1.1)))], ('roof', 6, 7), ('roof', 1.5, 4.3), ('roof', .02, 7.5), ('roof', 11.9, 7)]
    q = np.array([5, 4, 4, 4, 5, 4, 3, 3, 4, 4, 4, 4]); qv = np.array([1, 3, 3, 4, 8, 6, 4, 3])
    if D > 1: q = np.maximum(1, np.round(q/D**.8)).astype(int); qv = np.maximum(1, np.round(qv/D**.8)).astype(int)
    pr, reg, lb = trimmed(G, cl, seeds, lod_grid(13, q), lod_grid(9, qv), su, sv)
    GG.clear(); GG.update(pr=pr, reg=reg, lb=lb, su=su, sv=sv, dlo=dlo, ws=ws, bl=bl)
    panel(M, 'body', 'paint', G, pr, reg['roof'], lb, gap=.002, r=.002, depth=.012, strips=detail >= 2)
    glass(M, pr, reg, lb, detail)
    return pr, reg, lb
def glass(M, pr, reg, lb, detail):
    a = dict(strips=False, gap=0, r=0)
    for n, m in (('ws', 'glass'), ('back', 'glassdark'), ('gf', 'glass'), ('gr', 'glassdark'), ('gq', 'glassdark'), ('wsf', 'black'), ('backf', 'black'), ('bp', 'black'), ('bar', 'black')):
        if n in reg: panel(M, 'glass' if m[0] == 'g' else 'body', m, G, pr, reg[n], lb, off=-.004, **a)
GG = {}
