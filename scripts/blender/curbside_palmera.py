"""Palmera's kit: the pier's rides, the beach's towers, the glasshouse, the boats and what stands about the Parade.

The buildings, quays and bridges follow the map and are built by the game (`resort/deco.ts`, `resort/shore.ts`); these
are the things one shapes by hand. Fronts face +z. A boat's waterline is y = 0. Colours' alpha: `resort/mesher.ts` FINISH.
"""
from math import cos, pi, sin, sqrt
from pathlib import Path
import random
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit_glb import Kit  # noqa: E402

FINISH = {'lamp': 0, 'neon': 18, 'glass': 36, 'wall': 54, 'pool': 72, 'plaster': 90, 'metal': 108, 'chrome': 126, 'stone': 144, 'terrazzo': 162, 'canvas': 180, 'tile': 198, 'plank': 216, 'leaf': 234, 'gloss': 252}
PAINT = {
    'white': ('fbf4e8', 'plaster'), 'coral': ('ef7f78', 'plaster'), 'pink': ('f7a8bd', 'plaster'), 'mint': ('8fd8c8', 'plaster'), 'aqua': ('3fb4b8', 'plaster'), 'butter': ('f8d98a', 'plaster'), 'lilac': ('c3a8e6', 'plaster'), 'sky': ('9ccaf0', 'plaster'), 'navy': ('24385c', 'plaster'),
    'steel': ('eef0ee', 'metal'), 'grey': ('9aa3a8', 'metal'), 'dark': ('2a2e36', 'metal'), 'gold': ('e6b04e', 'chrome'), 'chrome': ('c9d2d6', 'chrome'),
    'hull': ('fbfbf8', 'gloss'), 'hullnavy': ('1d2f52', 'gloss'), 'red': ('d8413c', 'gloss'), 'teal': ('1f9c9a', 'gloss'), 'yellow': ('f6bf3c', 'gloss'), 'rose': ('f18bb0', 'gloss'), 'black': ('15181e', 'gloss'), 'cream': ('f7ecd2', 'gloss'),
    'teak': ('b98652', 'plank'), 'mahogany': ('7c3a22', 'gloss'), 'board': ('a9825c', 'plank'), 'post': ('6d5642', 'plank'),
    'cloth': ('fff7ea', 'canvas'), 'clothred': ('ee6a5e', 'canvas'), 'clothteal': ('45b7b0', 'canvas'), 'clothyellow': ('f7c654', 'canvas'), 'clothpink': ('f48fb1', 'canvas'),
    'glass': ('8fb6bd', 'glass'), 'lamp': ('ffd696', 'lamp'), 'bulb': ('fff0c8', 'lamp'), 'nred': ('ff4a4a', 'neon'), 'npink': ('ff4fa8', 'neon'), 'ncyan': ('38e6f2', 'neon'), 'ngold': ('ffc23d', 'neon'), 'nviolet': ('9a5cff', 'neon'), 'ngreen': ('4dff9d', 'neon'),
    'stone': ('dccfb9', 'stone'), 'marble': ('f4efe6', 'terrazzo'), 'water': ('47c3cf', 'pool'), 'leaf': ('4c8a3e', 'leaf'), 'soil': ('5a4030', 'stone'), 'flamingo': ('ff8fb0', 'gloss'), 'flamingodark': ('e8638c', 'gloss'),
    'skin': ('f0c8a4', 'plaster'), 'shirt': ('ffffff', 'canvas'), 'short': ('b8bcc8', 'canvas'), 'shoe': ('f2f0ea', 'metal'), 'hair': ('3a271a', 'stone'), 'coat': ('ffffff', 'canvas'), 'coatdark': ('a08a78', 'canvas'),
}
kit = Kit(PAINT, FINISH, 'scripts/blender/curbside_palmera.py', unshaded=('lamp', 'neon'))
face, bar, box, tube, ring, lathe, loft, keep = kit.face, kit.bar, kit.box, kit.tube, kit.ring, kit.lathe, kit.loft, kit.keep
random.seed(1938)
NEONS = ['npink', 'ncyan', 'ngold', 'nviolet']
CLOTHS = ['clothred', 'cloth']


def pane(x, y, z, w, h, paint, turn=0.0):
    """A flat tile facing local +z."""
    c, s = cos(turn), sin(turn)
    face([(x+i*w/2*c, y+j*h/2, z-i*w/2*s) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))], paint)


def rail(points, h=1.05, every=2.4, paint='steel', shut=False):
    pts = points + ([points[0]] if shut else [])
    for a, b in zip(pts, pts[1:]):
        l = sqrt(sum((q-p)**2 for p, q in zip(a, b)))
        n = max(1, round(l/every))
        for i in range(n):
            p = [a[k]+(b[k]-a[k])*i/n for k in range(3)]
            tube(p, (p[0], p[1]+h, p[2]), .035, paint, 4)
        for k in (1, .55):
            tube((a[0], a[1]+h*k, a[2]), (b[0], b[1]+h*k, b[2]), .03, paint, 4)


# ---------------------------------------------------------------- The big wheel: 44 m across, its face to +z
WHEEL, HUB, CARS = 21.0, 25.5, 16


def ferris_frame():
    for z in (-2.6, 2.6):
        for x in (-10.5, 10.5):
            tube((x, 1.2, z*1.9), (0, HUB, z), .5, 'steel', 8, .3)
            for t in (.3, .55, .78):
                tube((x*(1-t), 1.2+(HUB-1.2)*t, z*(1.9-.9*t)), (-x*(1-t), 1.2+(HUB-1.2)*t, z*(1.9-.9*t)), .12, 'steel', 4)
            # A line of light up each leg.
            tube((x*1.0, 1.4, z*1.9+(.55 if z > 0 else -.55)), (0, HUB, z+(.36 if z > 0 else -.36)), .16, 'npink' if x < 0 else 'ncyan', 4)
        tube((0, HUB, z), (0, HUB, z*1.35), 1.3, 'gold', 14, 1.0, True)
        for k in range(3):
            ring((0, HUB, z*1.36), 1.7+k*.8, .22, NEONS[k], 20)
    tube((0, HUB, -2.8), (0, HUB, 2.8), .55, 'dark', 10)
    # The platform: two steps, the gates, a booth with a striped roof.
    lathe(0, 0, [(9, 0), (9, .3), (8.4, .3), (8.4, .6), (0, .6)], 'marble', 24, False)
    box(0, .9, 0, 24, .6, 11, 'white')
    for s in (-1, 1):
        rail([(s*11.8, 1.2, 5.2), (s*3, 1.2, 5.2)])
        rail([(s*11.8, 1.2, -5.2), (s*11.8, 1.2, 5.2)])
    rail([(-11.8, 1.2, -5.2), (11.8, 1.2, -5.2)])
    lathe(8.6, 7.6, [(1.5, 0), (1.5, 1.1, 'coral'), (1.4, 1.1, 'glass'), (1.4, 2.3, 'glass'), (1.6, 2.3, 'white'), (1.6, 2.6, 'white')], 'coral', 12)
    lathe(8.6, 7.6, [(1.95, 2.55), (.06, 3.9, CLOTHS)], 'cloth', 12, False)
    ring((8.6, 2.58, 7.6), 1.96, .08, 'ngold', 16, 'y')
    keep('FerrisFrame', 5)


def ferris_wheel():
    # About its axle at the origin: two rims, spokes crossed like a cycle's, light on everything.
    n = 40
    for z in (-1.5, 1.5):
        ring((0, 0, z), WHEEL, .34, 'steel', n)
        ring((0, 0, z), WHEEL-2.6, .2, 'steel', n)
        ring((0, 0, z*1.16), WHEEL, .34, 'npink', n)
        ring((0, 0, z*1.16), WHEEL-2.6, .26, 'ncyan', n)
        for i in range(CARS):
            a, b = 2*pi*i/CARS, 2*pi*(i+.5)/CARS
            tube((cos(a)*1.1, sin(a)*1.1, z*1.1), (cos(a)*WHEEL, sin(a)*WHEEL, z), .1, 'steel', 4)
            tube((cos(a)*(WHEEL-2.6), sin(a)*(WHEEL-2.6), z), (cos(b)*WHEEL, sin(b)*WHEEL, z), .07, 'steel', 4)
            tube((cos(b)*WHEEL, sin(b)*WHEEL, z), (cos(a+2*pi/CARS)*(WHEEL-2.6), sin(a+2*pi/CARS)*(WHEEL-2.6), z), .07, 'steel', 4)
            for k in range(6):
                r = 3.6+k*2.6
                pane(cos(a)*r, sin(a)*r, z*1.16, .6, .6, NEONS[(i+k) % 4], 0 if z > 0 else pi)
    for i in range(CARS):
        a = 2*pi*i/CARS
        tube((cos(a)*WHEEL, sin(a)*WHEEL, -1.7), (cos(a)*WHEEL, sin(a)*WHEEL, 1.7), .12, 'dark', 6)
    # A star at the heart of it.
    for z in (-1.9, 1.9):
        for i in range(10):
            a, b = pi/2+2*pi*i/10, pi/2+2*pi*(i+1)/10
            ra, rb = (5.2, 2.2) if i % 2 == 0 else (2.2, 5.2)
            tube((cos(a)*ra, sin(a)*ra, z), (cos(b)*rb, sin(b)*rb, z), .1, 'ngold', 4)
    keep('FerrisWheel', 2, False)


def ferris_car():
    # Hangs from its pivot at the origin: a tub under a scalloped roof.
    lathe(0, 0, [(0, -2.5), (.6, -2.45), (1.08, -2.2), (1.22, -1.6), (1.24, -1.42, 'white'), (1.12, -1.42, 'white'), (1.0, -2.0, 'dark'), (0, -2.0, 'dark')], 'coral', 12)
    lathe(0, 0, [(1.4, -.42, 'white'), (1.36, -.3, 'white'), (.12, .12, ['coral', 'white'])], 'white', 12, False)
    lathe(0, 0, [(.1, .1), (1.38, -.44)][::-1], 'cream', 12, False)
    for i in range(4):
        a = pi/4+pi/2*i
        tube((sin(a)*1.16, -1.45, cos(a)*1.16), (sin(a)*1.16, -.4, cos(a)*1.16), .04, 'steel', 4)
    ring((0, -.42, 0), 1.4, .07, 'ngold', 12, 'y')
    ring((0, -1.4, 0), 1.24, .07, 'steel', 12, 'y')
    keep('FerrisCar', 1.2, False)


# ---------------------------------------------------------------- Carousel, 13 m
def horse(x, z, y, turn, paint):
    c, s = cos(turn), sin(turn)

    def at(f, u, r=0):
        return (x+f*s+r*c, y+u, z+f*c-r*s)

    def oval(f, u, w, h, tip=0):
        return [at(f+tip*sin(a)*h, u+sin(a)*h, cos(a)*w) for a in [2*pi*i/6 for i in range(6)]]
    loft([oval(-.62, 1.0, .1, .12), oval(-.45, 1.02, .21, .25), oval(0, .98, .22, .23), oval(.42, 1.03, .2, .26), oval(.62, 1.16, .13, .2), oval(.78, 1.46, .09, .15, .3), oval(.95, 1.62, .09, .12), oval(1.18, 1.46, .06, .07)], paint)
    for f, r in ((-.48, .12), (-.48, -.12), (.46, .12), (.46, -.12)):
        knee = f+(.22 if f > 0 else -.16)
        tube(at(f, .9, r), at(knee, .56, r), .075, paint, 4, .05)
        tube(at(knee, .56, r), at(knee-(.12 if f > 0 else -.2), .24, r), .05, paint, 4, .045)
    box(*at(0, 1.2), .46, .09, .42, 'red', turn)
    box(*at(-.05, 1.27), .3, .1, .28, 'gold', turn)
    tube(at(-.62, 1.08), at(-.92, .7), .07, 'gold', 4, .02)
    tube(at(.6, 1.5), at(.86, 1.74), .06, 'gold', 4, .04)
    tube((x, y-1.0+.1, z), (x, 4.3, z), .035, 'gold', 5)


def carousel():
    lathe(0, 0, [(7, 0), (7, .32), (0, .32)], 'marble', 28, False)
    lathe(0, 0, [(1.5, .32), (1.5, 1.2, ['coral', 'butter']), (1.35, 1.25, 'gold'), (1.35, 3.7, ['chrome', 'white']), (1.6, 3.8, 'gold')], 'coral', 14, False)
    # The crown: striped canvas under a gilt rim of bulbs.
    lathe(0, 0, [(6.6, 4.05, 'white'), (6.9, 4.15, 'gold'), (6.9, 4.75, ['coral', 'white', 'mint', 'white']), (6.7, 4.95, 'gold'), (3.6, 6.6, ['clothred', 'cloth']), (1.1, 7.7, ['clothred', 'cloth']), (.9, 8.3, 'gold'), (.3, 8.5, 'gold'), (.08, 9.5, 'gold'), (0, 9.6, 'gold')], 'white', 28, False)
    lathe(0, 0, [(1.4, 4.4), (6.6, 4.05)][::-1], 'cream', 28, False)
    for i in range(28):
        a = 2*pi*i/28
        pane(sin(a)*6.98, 4.15, cos(a)*6.98, .16, .16, 'bulb', a)
        pane(sin(a)*6.98, 4.78, cos(a)*6.98, .16, .16, NEONS[i % 4], a)
    ring((0, 4.02, 0), 6.7, .09, 'ngold', 28, 'y')
    keep('Carousel', 4)


def carousel_turn():
    lathe(0, 0, [(6.2, .4), (6.2, .55), (1.5, .55)], 'board', 28, False)
    coats = ['white', 'butter', 'pink', 'mint', 'cream', 'sky']
    for i in range(10):
        a = 2*pi*i/10
        horse(sin(a)*5.1, cos(a)*5.1, .5+.28*(i % 2), a+pi/2, coats[i % 6])
    for i in range(6):
        a = 2*pi*(i+.5)/6
        horse(sin(a)*3.0, cos(a)*3.0, .72-.28*(i % 2), a+pi/2, coats[(i*2+1) % 6])
    keep('CarouselTurn', 1.6, False)


# ---------------------------------------------------------------- The chair swing
def swing():
    lathe(0, 0, [(3, 0), (3, .4), (1.5, .4), (1.1, 1.6), (.75, 2, 'gold'), (.62, 8.6, ['white', 'coral']), (1, 9, 'gold')], 'mint', 12, False)
    keep('SwingBase', 3)


def swing_turn():
    lathe(0, 0, [(6, 8.9, 'gold'), (6.1, 9.7, ['pink', 'white']), (2.4, 11.2, ['clothpink', 'cloth']), (.3, 12.4, ['clothpink', 'cloth']), (0, 13, 'gold')], 'pink', 20, False)
    lathe(0, 0, [(.9, 9.1), (6, 8.9)][::-1], 'cream', 20, False)
    ring((0, 8.86, 0), 6.05, .1, 'ncyan', 20, 'y')
    ring((0, 9.76, 0), 6.1, .1, 'npink', 20, 'y')
    for i in range(16):
        a = 2*pi*i/16
        x, z, lean = sin(a), cos(a), 2.6
        for o in (-.22, .22):
            tube((x*5.6+z*o, 8.9, z*5.6-x*o), (x*(5.6+lean)+z*o, 4.3, z*(5.6+lean)-x*o), .018, 'steel', 3)
        cx, cz = x*(5.6+lean), z*(5.6+lean)
        box(cx, 4.2, cz, .55, .08, .5, ['red', 'teal', 'yellow'][i % 3], a+pi/2)
        box(cx, 4.5, cz, .06, .5, .5, ['red', 'teal', 'yellow'][i % 3], a+pi/2)
    keep('SwingTurn', 1.2, False)


# ---------------------------------------------------------------- Stalls and halls on the pier
def stall(name, cloth, neon, wares):
    box(0, .55, .9, 4.2, 1.1, .5, 'white')
    for i in range(7):
        face([(-2.1+.6*i, .1, 1.16), (-2.1+.6*(i+1), .1, 1.16), (-2.1+.6*(i+1), 1.0, 1.16), (-2.1+.6*i, 1.0, 1.16)], cloth if i % 2 else 'cloth')
    box(0, 1.14, .9, 4.4, .08, .7, 'teak')
    box(0, 1.5, -1.3, 4.2, 3.0, .1, 'sky')
    for s in (-1, 1):
        box(s*2.1, 1.5, -.3, .1, 3.0, 2.1, 'white')
        tube((s*2.05, 0, 1.3), (s*2.05, 2.9, 1.3), .05, 'steel', 5)
    # A scalloped, striped roof.
    n = 7
    for i in range(n):
        a, b, col = -2.4+4.8*i/n, -2.4+4.8*(i+1)/n, cloth if i % 2 else 'cloth'
        face([(a, 2.75, 1.75), (b, 2.75, 1.75), (b, 3.6, 0), (a, 3.6, 0)], col)
        face([(b, 2.9, -1.5), (a, 2.9, -1.5), (a, 3.6, 0), (b, 3.6, 0)], col)
        face([(a, 2.42, 1.76), ((a+b)/2, 2.32, 1.76), (b, 2.42, 1.76), (b, 2.75, 1.75), (a, 2.75, 1.75)], col)
    bar((-2.4, 3.64, 0), (2.4, 3.64, 0), .1, .1, neon)
    for i in range(6):
        box(-1.75+.7*i, 2.55, .9, .13, .16, .13, 'bulb')
    for i in range(3):
        for j in range(8):
            x, y = -1.75+.5*j, 1.5+.55*i
            c = wares[(i*3+j) % len(wares)]
            lathe(x, -1.1, [(.1, y-.16), (.17, y), (.1, y+.2), (0, y+.26)], c, 5)
    keep(name, 2)


def gatehouse():
    # Twin towers and an arch of light where the pier leaves the sand.
    for s in (-1, 1):
        lathe(s*8.2, 0, [(2.6, 0, 'stone'), (2.6, .6, 'stone'), (2.3, .6), (2.3, 6.2), (2.7, 6.3, 'coral'), (2.7, 6.9, 'coral'), (2.1, 7), (2.1, 9.6, ['white', 'glass']), (2.6, 9.8, 'coral'), (2.5, 10.1, 'coral'), (1.7, 11.6, 'aqua'), (.5, 12.8, 'aqua'), (.2, 13.2, 'gold'), (.05, 15, 'gold'), (0, 15, 'gold')], 'white', 16)
        for y, c in ((6.6, 'npink'), (9.85, 'ncyan')):
            ring((s*8.2, y, 0), 2.76, .1, c, 18, 'y')
        for i in range(8):
            a = 2*pi*i/8+pi/8
            box(s*8.2+sin(a)*2.32, 3.4, cos(a)*2.32, .5, 1.9, .1, 'glass', a)
            box(s*8.2+sin(a)*2.34, 4.6, cos(a)*2.34, .7, .16, .24, 'coral', a)
    for z in (-.9, .9):
        ring((0, 5.6, z), 6.0, .5, 'white', 22, 'z', 4, pi)
        ring((0, 5.6, z*1.45), 6.0, .14, 'ngold', 22, 'z', 4, pi)
        ring((0, 5.6, z*1.45), 5.4, .1, 'npink', 22, 'z', 4, pi)
    for i in range(12):
        a = pi*(i+.5)/12
        tube((cos(a)*6, 5.6+sin(a)*6, -.9), (cos(a)*6, 5.6+sin(a)*6, .9), .09, 'steel', 4)
        if i % 2:
            tube((0, 5.6, 0), (cos(a)*5.6, 5.6+sin(a)*5.6, 0), .05, 'steel', 4)
    keep('Gatehouse', 3)


def bandstand():
    lathe(0, 0, [(9, 0), (9, .9, 'white'), (8.8, 1, 'gold'), (0, 1, 'board')], 'coral', 24, False)
    # A shell of ribs behind the stage.
    n, m = 12, 8
    shell = [[(sin(a)*8.2*cos(b), 1+8.6*sin(b), -cos(a)*8.2*cos(b)*.95) for b in [pi/2*j/m for j in range(m+1)]] for a in [-pi/2+pi*i/n for i in range(n+1)]]
    for i in range(n):
        for j in range(m):
            q = [shell[i][j], shell[i][j+1], shell[i+1][j+1], shell[i+1][j]]
            col = 'pink' if i % 2 else 'white'
            q = [p for k, p in enumerate(q) if all(sum((u-v)**2 for u, v in zip(p, r)) > 1e-6 for r in q[:k])]
            face(q, col, True)
            face([(x*1.03, 1+(y-1)*1.03, z*1.03) for x, y, z in q[::-1]], 'aqua', True)
    for i in range(0, n+1, 2):
        for j in range(m):
            a, b = shell[i][j], shell[i][j+1]
            tube([a[0]*.985, 1+(a[1]-1)*.985, a[2]*.985], [b[0]*.985, 1+(b[1]-1)*.985, b[2]*.985], .06, NEONS[(i//2) % 4], 4)
    ring((0, 1, .1), 8.4, .22, 'ngold', 26, 'z', 4, pi)
    for s in (-1, 1):
        box(s*7.4, 2.4, 2.6, 1.3, 2.8, 1.1, 'dark')
        for y in (1.7, 2.7):
            ring((s*7.4, y+.1, 3.16), .36, .1, 'grey', 10)
    box(2.6, 1.7, -2.6, 1.6, 1.2, 1.0, 'mahogany')
    for x, z in ((-2.8, -2.2), (-2.0, -2.6), (-3.4, -2.8)):
        lathe(x, z, [(.32, 1.1), (.36, 1.4), (.32, 1.7), (0, 1.72, 'white')], 'red', 9)
    for x in (-1.2, 0, 1.3):
        tube((x, 1, 1.6), (x, 2.45, 1.6), .025, 'chrome', 4)
    keep('Bandstand', 5)


# ---------------------------------------------------------------- The beach
def tower(name, wall, trim, roofed, neon):
    # A hut on legs, its deck 2.2 m up, a ramp down behind; it looks at the sea (+z).
    for x in (-1.5, 1.5):
        for z in (-1.4, 1.4):
            tube((x*1.25, 0, z*1.25), (x, 2.2, z), .1, 'white', 5)
        tube((x*1.2, .3, -1.7), (x*1.05, 1.9, 1.5), .06, 'white', 4)
    box(0, 2.26, .15, 4.4, .16, 4.7, 'board')
    if roofed == 'round':
        lathe(0, -.45, [(1.45, 2.34), (1.45, 3.1), (1.45, 3.15, 'glass'), (1.42, 4.1, 'glass'), (1.45, 4.12), (1.45, 4.4)], wall, 14)
        lathe(0, -.45, [(2.1, 4.4, trim), (2.15, 4.55, trim), (1.5, 5.0, 'white'), (1.2, 5.1, trim), (.5, 5.55, trim), (0, 5.6, trim)], trim, 14)
        ring((0, 4.5, -.45), 2.15, .07, neon, 16, 'y')
        tube((0, 5.5, -.45), (0, 7.2, -.45), .03, 'steel', 4)
        face([(0, 6.5, -.45), (.9, 6.75, -.45), (0, 7.1, -.45)], 'clothred')
        face([(0, 7.1, -.45), (.9, 6.75, -.45), (0, 6.5, -.45)], 'clothred')
    else:
        box(0, 3.3, -.5, 2.9, 2.0, 2.4, wall)
        for s in (-1, 1):
            box(s*1.47, 3.6, -.4, .06, .9, 1.4, 'glass')
            box(s*1.0, 3.3, .72, .14, 2.0, .08, trim)
        box(0, 3.65, .72, 1.5, 1.0, .06, 'glass')
        for i in range(5):
            box(0, 2.55+.18*i, .73, 2.7, .08, .05, trim if i % 2 else 'white')
        h = [(-2.0, 4.35, 1.6), (2.0, 4.35, 1.6), (2.0, 5.1, -2.1), (-2.0, 5.1, -2.1)] if roofed == 'lean' else [(-2.0, 4.95, 1.6), (2.0, 4.95, 1.6), (2.0, 4.4, -2.1), (-2.0, 4.4, -2.1)]
        face(h, trim)
        face([(x, y-.16, z) for x, y, z in h[::-1]], 'white')
        for a, b in zip(h, h[1:]+h[:1]):
            face([(a[0], a[1]-.16, a[2]), (b[0], b[1]-.16, b[2]), b, a], 'white')
        tube(h[0], h[1], .05, neon, 4)
    rail([(-2.1, 2.34, 2.4), (-2.1, 2.34, -2.1)], .95, 1.5, 'white')
    rail([(2.1, 2.34, -2.1), (2.1, 2.34, 2.4), (-2.1, 2.34, 2.4)], .95, 1.5, 'white')
    face([(-2.0, 2.34, -2.2), (-.7, 2.34, -2.2), (-.7, .02, -7.2), (-2.0, .02, -7.2)][::-1], 'board')
    face([(-2.0, 2.24, -2.2), (-.7, 2.24, -2.2), (-.7, -.06, -7.2), (-2.0, -.06, -7.2)], 'post')
    for x in (-2.0, -.7):
        tube((x, 3.2, -2.2), (x, .9, -7.0), .035, 'white', 4)
        for t in (0, .5, 1):
            tube((x, 2.3-2.2*t, -2.2-4.8*t), (x, 3.2-2.3*t, -2.2-4.8*t), .035, 'white', 4)
    # A buoy and a board on the wall.
    ring((1.9, 2.9, 2.48), .3, .13, 'red', 10)
    loft([[(2.55, .3, -.05), (2.62, .3, 0), (2.55, .3, .05), (2.48, .3, 0)], [(2.4, 1.2, -.27), (2.47, 1.2, 0), (2.4, 1.2, .27), (2.33, 1.2, 0)], [(2.25, 2.4, -.2), (2.31, 2.4, 0), (2.25, 2.4, .2), (2.19, 2.4, 0)], [(2.2, 2.9, -.03), (2.22, 2.9, 0), (2.2, 2.9, .03), (2.18, 2.9, 0)]], 'yellow')
    keep(name, 2.4)


def volleyball():
    for s in (-1, 1):
        tube((0, 0, s*4.75), (0, 2.6, s*4.75), .07, 'yellow', 6)
        for x in (-1.7, 1.7):
            tube((0, 2.3, s*4.75), (x, 0, s*5.6), .012, 'cloth', 3)
    for i in range(5):
        tube((0, 1.44+.245*i, -4.75), (0, 1.44+.245*i, 4.75), .016 if 0 < i < 4 else .045, 'cloth', 3)
    for i in range(39):
        tube((0, 1.44, -4.75+.25*i), (0, 2.42, -4.75+.25*i), .009, 'cloth', 3)
    for (ax, az), (bx, bz) in (((-8, -4.5), (8, -4.5)), ((8, -4.5), (8, 4.5)), ((8, 4.5), (-8, 4.5)), ((-8, 4.5), (-8, -4.5))):
        bar((ax, .02, az), (bx, .02, bz), .06, .02, 'navy')
    lathe(3.4, 1.2, [(0, 0), (.1, .03), (.15, .12), (.1, .24), (0, .27)], 'yellow', 8)
    keep('Volleyball', 1)


def cabana(name, cloth):
    for x in (-1.5, 1.5):
        for z in (-1.4, 1.4):
            tube((x, 0, z), (x, 2.3, z), .05, 'white', 5)
    for i in range(4):
        a = pi/2*i
        c, s = cos(a), sin(a)

        def at(u, y, r):
            return (u*c+r*s, y, -u*s+r*c)
        for k in range(4):
            u0, u1, col = -1.6+.8*k, -1.6+.8*(k+1), cloth if k % 2 else 'cloth'
            face([at(u0, 2.25, 1.55), at(u1, 2.25, 1.55), at(u1*.12, 3.3, .1), at(u0*.12, 3.3, .1)], col)
            face([at(u0, 1.98, 1.57), at(u1, 1.98, 1.57), at(u1, 2.25, 1.55), at(u0, 2.25, 1.55)], col)
    # Drawn-back curtains, a bed with cushions.
    for x in (-1.45, 1.45):
        for z in (-1.35, 1.35):
            lathe(x, z, [(.2, 0), (.1, 1.0), (.24, 2.25)], cloth if z < 0 else 'cloth', 6)
    box(0, .32, -.2, 2.2, .35, 2.1, 'cloth')
    box(0, .58, -1.0, 2.0, .22, .4, cloth)
    keep(name, 2)


def surf_rack():
    for x in (-1.9, 1.9):
        tube((x, 0, -.4), (x, 1.5, 0), .05, 'teak', 5)
        tube((x, 0, .4), (x, 1.5, 0), .05, 'teak', 5)
    tube((-2, 1.45, 0), (2, 1.45, 0), .05, 'teak', 5)
    for i, c in enumerate(['yellow', 'teal', 'rose', 'cream', 'red', 'hull']):
        x = -1.6+.64*i

        def cut(y, w, z):
            return [(x-w, y, z), (x, y, z-.045), (x+w, y, z), (x, y, z+.045)]
        loft([cut(.05, .05, .42), cut(.5, .2, .33), cut(1.2, .27, .19), cut(1.9, .22, .05), cut(2.4, .03, -.05)], c)
    keep('SurfRack', 1.4)


# ---------------------------------------------------------------- The botanical garden's glasshouse, 38 × 18 m
def glasshouse():
    # Low wings, each a barrel of glass between white ribs.
    for s in (-1, 1):
        xs = [s*(7.2+2.0*i) for i in range(7)]
        for a, b in zip(xs, xs[1:]):
            lo, hi = min(a, b), max(a, b)
            for i in range(8):
                p, q = pi*i/8, pi*(i+1)/8
                face([(lo, 3+sin(p)*4.6, cos(p)*5), (hi, 3+sin(p)*4.6, cos(p)*5), (hi, 3+sin(q)*4.6, cos(q)*5), (lo, 3+sin(q)*4.6, cos(q)*5)][::-1], 'glass')
            for z in (-5, 5):
                pts = [(lo, .8, z), (hi, .8, z), (hi, 3, z), (lo, 3, z)]
                face(pts if z > 0 else pts[::-1], 'glass')
        for x in xs:
            ring((x, 3, 0), 5.02, .16, 'white', 10, 'x', 4, pi, 0)
            for z in (-5, 5):
                bar((x, 0, z), (x, 3.05, z), .16, .16, 'white')
        end = xs[-1]
        fan = [(end, .8, -5), (end, 3, -5)] + [(end, 3+sin(pi*i/8)*4.6, -cos(pi*i/8)*5) for i in range(1, 8)] + [(end, 3, 5), (end, .8, 5)]
        face(fan if s < 0 else fan[::-1], 'glass')
        for z in (-3.2, 0, 3.2):
            bar((end+s*.05, .8, z), (end+s*.05, 3+4.6*sqrt(max(0, 1-(z/5)**2)), z), .12, .12, 'white')
        box(s*13.2, .4, 5, 12.2, .8, .4, 'coral')
        box(s*13.2, .4, -5, 12.2, .8, .4, 'coral')
        box(end, .4, 0, .4, .8, 10, 'coral')
        bar((xs[0], 7.65, 0), (end, 7.65, 0), .2, .3, 'white')
    # The great dome over the middle.
    n, R = 20, 7.6
    prof = [(R, .9), (R, 5), (R*.93, 7.6), (R*.74, 10.2), (R*.45, 12.1), (R*.28, 12.7)]
    lathe(0, 0, [(R+.15, 0), (R+.15, .9)], 'coral', n, False)
    lathe(0, 0, prof, 'glass', n, False)
    for i in range(n):
        a = 2*pi*i/n
        for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
            bar((sin(a)*(r0+.04), y0, cos(a)*(r0+.04)), (sin(a)*(r1+.04), y1, cos(a)*(r1+.04)), .14, .14, 'white', False)
    for r, y in ((R, 5), (R*.93, 7.6), (R*.74, 10.2)):
        ring((0, y, 0), r+.05, .18, 'white', n, 'y')
    lathe(0, 0, [(R*.28, 12.7, 'white'), (2.0, 13.1, 'glass'), (2.0, 14.6, 'glass'), (2.4, 14.7, 'white'), (1.2, 16.0, 'aqua'), (.15, 16.6, 'gold'), (.05, 18.4, 'gold'), (0, 18.4, 'gold')], 'white', 12)
    # The door, under a porch of its own.
    for s in (-1, 1):
        tube((s*1.9, 0, 9.6), (s*1.9, 3.3, 9.6), .16, 'white', 8)
    ring((0, 3.3, 9.6), 1.95, .22, 'white', 12, 'z', 4, pi)
    for i in range(6):
        p, q = pi*i/6, pi*(i+1)/6
        face([(cos(p)*2, 3.3+sin(p)*2, 9.7), (cos(p)*2, 3.3+sin(p)*2, 7), (cos(q)*2, 3.3+sin(q)*2, 7), (cos(q)*2, 3.3+sin(q)*2, 9.7)], 'aqua')
    box(0, 1.5, 7.66, 2.4, 3.0, .1, 'glass')
    box(0, .1, 9, 5, .2, 3.4, 'marble')
    keep('Glasshouse', 4)


# ---------------------------------------------------------------- Boats
def hull_at(z, w, deck, keel, flare=.72):
    """One frame of a hull, from port deck round the keel to starboard: seen from ahead."""
    return [(-w, deck, z), (-w*(flare+.16), deck*.4, z), (-w*flare*.8, keel*.35, z), (0, keel, z), (w*flare*.8, keel*.35, z), (w*(flare+.16), deck*.4, z), (w, deck, z)]


def hull(L, W, deck, keel, paint, band=None, bow=.42, rise=1.35):
    frames = []
    for t in (0, .12, .35, .6, .78, .9, .975, 1):
        k = t if t > 1-bow else 1-bow
        w = W/2*(1-((k-(1-bow))/bow)**2.3*.985)*(.9 if t == 0 else 1)
        frames.append(hull_at(-L/2+L*t, max(.03, w), deck*(1+(rise-1)*t*t), keel*(1-.75*max(0, (t-.7)/.3)**2)))
    loft(frames, paint, True, (True, False), False)
    if band:
        for a, b in zip(frames, frames[1:]):
            for i, j, o in ((0, 1, -.02), (6, 5, .02)):
                p, q = [tuple(m+(n-m)*.16 for m, n in zip(f[i], f[j])) for f in (a, b)], [tuple(m+(n-m)*.34 for m, n in zip(f[i], f[j])) for f in (a, b)]
                quad = [(x+o, y, z) for x, y, z in (p[0], q[0], q[1], p[1])]
                face(quad if i == 0 else quad[::-1], band)
    # The deck, bow to stern.
    for a, b in zip(frames, frames[1:]):
        face([a[0], a[6], b[6], b[0]], 'teak')
    return frames


def cabin(z0, z1, w0, w1, y0, y1, rake=(.4, 1.4), paint='hull', pane=(.35, .8)):
    """A deckhouse with a band of dark glass round it, leaning back at the front."""
    def ring_at(y, k):
        zf, zb = z1-rake[1]*k, z0+rake[0]*k
        w = w0+(w1-w0)*k
        return [(-w, y, zb), (w, y, zb), (w, y, zf-.8), (w*.72, y, zf), (-w*.72, y, zf), (-w, y, zf-.8)]
    levels = [0, pane[0], pane[1], 1]
    rings = [ring_at(y0+(y1-y0)*k, k) for k in levels]
    for lo, hi, col in ((0, 1, paint), (1, 2, 'glass'), (2, 3, paint)):
        for i in range(6):
            j = (i+1) % 6
            face([rings[lo][i], rings[lo][j], rings[hi][j], rings[hi][i]], col)
    face(rings[3], paint)
    return rings[3]


def yacht():
    hull(27, 6.4, 2.1, -1.2, 'hull', 'hullnavy')
    cabin(-9, 6.2, 2.5, 2.2, 2.2, 4.4)
    cabin(-6.4, 3.4, 2.1, 1.8, 4.5, 6.4, (.5, 1.6))
    box(0, 4.46, -2.4, 5.6, .14, 15, 'hull')
    box(0, 6.5, -2.2, 4.4, .14, 9.6, 'hull')
    # Aft deck: a table, sofas, a tender; the arch with its radar.
    box(0, 2.6, -11, 3.6, .5, 1.1, 'cloth')
    box(0, 2.85, -9.9, 1.4, .1, .8, 'teak')
    for s in (-1, 1):
        tube((s*2.0, 6.5, -5.4), (s*1.5, 8.0, -6.2), .12, 'hull', 5)
        rail([(s*2.9, 2.35, -4), (s*2.7, 2.6, 5), (s*1.3, 2.85, 11)], .8, 2.6, 'chrome')
        bar((s*3.0, 1.75, -12), (s*3.06, 1.9, 2), .05, .08, 'ncyan')
    box(0, 8.05, -6.2, 3.2, .2, .7, 'hull')
    lathe(0, -6.2, [(.5, 8.15), (.6, 8.5), (.35, 8.9), (0, 9)], 'hull', 10)
    tube((0, 8.9, -6.2), (0, 11, -6.2), .03, 'steel', 4)
    lathe(0, 7.6, [(1.1, 2.4), (1.1, 2.75), (0, 2.75, 'water')], 'hull', 12)
    for x in (-1.6, 1.6):
        box(x, 4.68, -8.4, .7, .3, 1.9, 'cloth')
    keep('Yacht', 2, False)


def cruiser():
    hull(14, 4.2, 1.5, -.8, 'hullnavy', 'gold')
    cabin(-3.4, 3.6, 1.55, 1.3, 1.6, 3.1, (.2, 1.4), 'cream')
    box(0, 3.2, -1.1, 3.2, .1, 4.6, 'cream')
    box(0, 1.95, -5, 2.6, .5, .9, 'cloth')
    for s in (-1, 1):
        rail([(s*1.8, 1.7, 0), (s*1.0, 1.95, 5.6)], .6, 2, 'chrome')
    tube((0, 3.2, -2.6), (0, 5, -2.8), .03, 'steel', 4)
    box(0, 4.3, -2.7, .9, .12, .2, 'hull')
    keep('Cruiser', 1.6, False)


def sloop():
    hull(10.5, 3.1, 1.05, -.9, 'teal', 'cream', .5)
    cabin(-1.4, 2.6, .95, .75, 1.1, 1.75, (.1, .9), 'cream', (.3, .75))
    tube((0, 1.1, 1.3), (0, 13.2, 1.0), .075, 'chrome', 6, .05)
    tube((0, 2.3, 1.2), (0, 2.45, -4.2), .06, 'chrome', 5)
    # Sails furled in their covers; stays with a string of lights.
    loft([[(sin(a)*r, 2.62+cos(a)*r, z) for a in [2*pi*i/6 for i in range(6)]] for z, r in ((-4.0, .07), (-2.6, .18), (.2, .24), (1.0, .1))][::-1], 'clothteal')
    for a, b in (((0, 13.1, 1), (0, 1.2, 5.1)), ((0, 13.1, 1), (0, 1.1, -5.1))):
        tube(a, b, .015, 'steel', 3)
        for i in range(1, 9):
            box(*[a[k]+(b[k]-a[k])*i/9 for k in range(3)], .1, .1, .1, 'bulb')
    for s in (-1, 1):
        tube((0, 9.4, 1.05), (s*1.5, 1.1, 1.0), .012, 'steel', 3)
        tube((0, 9.4, 1.05), (s*.9, 9.4, 1.05), .025, 'chrome', 4)
    keep('Sloop', 1.4, False)


def launch():
    hull(7.4, 2.2, .82, -.45, 'mahogany', 'cream', .55, 1.2)
    box(0, .95, -.2, 1.9, .1, 3.2, 'cream')
    for z in (-1.3, .2):
        box(0, 1.1, z, 1.6, .3, .5, 'red')
        box(0, 1.35, z-.25, 1.6, .45, .12, 'red')
    face([(-.9, .95, 1.5), (.9, .95, 1.5), (.75, 1.5, 1.2), (-.75, 1.5, 1.2)], 'glass')
    face([(-.75, 1.5, 1.2), (.75, 1.5, 1.2), (.9, .95, 1.5), (-.9, .95, 1.5)], 'glass')
    tube((-.75, 1.52, 1.2), (.75, 1.52, 1.2), .025, 'chrome', 4)
    tube((0, .95, 3.3), (0, 1.7, 3.3), .015, 'chrome', 3)
    box(0, 1.1, 3.35, .1, .1, .1, 'bulb')
    for z in (-2.6, -2.0):
        box(0, .99, z, 1.3, .04, .08, 'chrome')
    keep('Launch', 1.2, False)


def cruise_ship():
    # Seen from the shore, a mile of windows. 180 m.
    frames = []
    for t in (0, .06, .3, .7, .86, .95, 1):
        w = 13*(1 if t < .7 else 1-((t-.7)/.3)**1.9*.97)*(.93 if t == 0 else 1)
        frames.append([(-w, 13+(4 if t > .9 else 0), -90+180*t), (-w*.96, -1, -90+180*t), (w*.96, -1, -90+180*t), (w, 13+(4 if t > .9 else 0), -90+180*t)])
    loft(frames, 'hull', True, (True, False), False)
    for a, b in zip(frames, frames[1:]):
        face([a[0], a[3], b[3], b[0]], 'teak')
        for i, j, o in ((0, 1, -.1), (3, 2, .1)):
            p = [(f[i][0]*.99+o, 3.2, f[i][2]) for f in (a, b)] + [(f[i][0]*.985+o, 1.2, f[i][2]) for f in (a, b)]
            quad = [p[0], p[2], p[3], p[1]]
            face(quad if i == 0 else quad[::-1], 'hullnavy')
    decks = [(-82, 52, 12.4), (-80, 50, 12.4), (-80, 47, 12.4), (-78, 44, 11.8), (-74, 40, 11.8), (-60, 36, 9), (-30, 32, 8)]
    for k, (z0, z1, w) in enumerate(decks):
        y = 13+3.4*k
        box(0, y+1.5, (z0+z1)/2, w*2, 3.0, z1-z0, 'hull')
        box(0, y+3.2, (z0+z1)/2-.5, w*2+1.2, .3, z1-z0+3, 'white')
        for s in (-1, 1):
            n = int((z1-z0)/5.6)
            for i in range(n):
                pane(s*(w+.08), y+1.6, z0+3+5.6*i, 3.9, 1.5, 'lamp' if (i*7+k*3) % 5 else 'glass', s*pi/2)
        pane(0, y+1.7, z1+.08, w*1.7, 1.3, 'lamp')
    for z in (-44, -26):
        loft([[(-3, y, z-6-(y-36)*.5), (3, y, z-6-(y-36)*.5), (3, y, z+4-(y-36)*.35), (-3, y, z+4-(y-36)*.35)][::-1] for y in (36, 47)], 'red')
        box(0, 47.2, z-7.5, 6.6, .6, 10, 'hullnavy')
    lathe(0, 30, [(1.2, 36), (.5, 41), (.1, 48), (0, 48)], 'hull', 8)
    for s in (-1, 1):
        for a, b in (((s*2, 47, -26), (0, 48, 30)), ((0, 48, 30), (0, 18, 88)), ((s*2, 47, -44), (0, 32, -84))):
            for i in range(12):
                p = [a[k]+(b[k]-a[k])*i/11 for k in range(3)]
                pane(*p, .8, .8, 'bulb', pi/2)
                pane(*p, .8, .8, 'bulb', -pi/2)
    keep('CruiseShip', 6, False)


# ---------------------------------------------------------------- The street
def food_truck(name, paint, trim, neon):
    # A body with a round roof and round ends to it.
    def section(z, half, low, high, r):
        arc = [(half-r+r*cos(a), high-r+r*sin(a)) for a in (0, pi/6, pi/3, pi/2)]
        return [(half, low, z)]+[(x, y, z) for x, y in arc]+[(-x, y, z) for x, y in arc[::-1]]+[(-half, low, z)]
    loft([section(-3.2, 1.0, .62, 2.6, .3), section(-3.0, 1.15, .5, 2.8, .32), section(1.6, 1.15, .5, 2.8, .32), section(1.78, 1.06, .56, 2.7, .3)], paint, False)
    # The painted side: a sun coming up out of the waves.
    def disc(z, y, r, x, col, n=12, turn=2*pi):
        face([(x, y+r*sin(turn*i/n), z+r*cos(turn*i/n)) for i in range(n if turn > 6 else n+1)], col)
    disc(-.7, 1.55, .78, -1.156, 'cloth', 12, pi)
    disc(-.7, 1.55, .56, -1.162, trim, 12, pi)
    for i in range(7):
        a = pi*(i+.5)/7
        face([(-1.156, 1.55+sin(q)*k, -.7+cos(q)*k) for q, k in ((a-.09, .88), (a+.03, .88), (a, 1.16))], 'cloth')
    for i in range(7):
        disc(-2.7+.66*i, 1.05, .4, -1.166-.004*(i % 2), 'cloth' if i % 2 else trim, 6, pi)
    pane(-1.168, 1.02, -.72, 4.7, .07, 'cloth', -pi/2)
    # The back: a door with a round window, lamps, a step. By the hatch, the board.
    pane(0, 1.55, -3.215, .9, 1.7, 'cloth', pi)
    pane(0, 1.55, -3.222, .8, 1.6, paint, pi)
    face([(-.24*cos(2*pi*i/10), 1.95+.24*sin(2*pi*i/10), -3.23) for i in range(10)], 'glass')
    box(0, .5, -3.35, 1.7, .08, .34, 'chrome')
    for s in (-1, 1):
        box(s*.84, .95, -3.16, .16, .26, .1, 'red')
    pane(1.158, 1.9, 1.24, .62, .95, 'dark', pi/2)
    for i in range(5):
        pane(1.163, 2.2-.15*i, 1.24+(.05 if i % 2 else 0), .44 if i else .3, .05, 'cloth' if i else trim, pi/2)
    for i in range(8):
        box(2.4, 2.4, -2.3+3.2*i/7, .07, .07, .07, 'bulb')
    box(0, 1.2, 2.3, 2.1, 1.5, 1.2, paint)
    face([(-.98, 1.95, 2.9), (.98, 1.95, 2.9), (.98, 2.75, 1.78), (-.98, 2.75, 1.78)], 'glass')
    box(0, .75, 2.95, 2.2, .3, .14, 'chrome')
    for s in (-1, 1):
        for z in (-2.2, 2.0):
            tube((s*1.0, .42, z), (s*1.2, .42, z), .42, 'dark', 10, ends=True)
            tube((s*1.2, .42, z), (s*1.22, .42, z), .2, 'chrome', 8, ends=True)
        box(s*.75, 1.05, 2.94, .3, .3, .1, 'lamp')
        box(s*1.16, .9, -.7, .04, .3, 4.9, trim)
    # The hatch, its counter and its awning, on the right.
    box(1.17, 2.0, -.7, .06, 1.1, 3.1, 'lamp')
    box(1.35, 1.42, -.7, .5, .07, 3.3, 'chrome')
    for i in range(6):
        z0, z1 = -2.3+3.2*i/6, -2.3+3.2*(i+1)/6
        face([(1.16, 2.75, z1), (2.4, 2.45, z1), (2.4, 2.45, z0), (1.16, 2.75, z0)][::-1], trim if i % 2 else 'cloth')
        face([(1.16, 2.73, z1), (2.4, 2.43, z1), (2.4, 2.43, z0), (1.16, 2.73, z0)], 'cloth')
    box(-.2, 2.95, -1.8, .8, .4, .8, 'chrome')
    box(-.1, 2.86, .5, 1.2, .16, .9, 'white')
    for s in (-1, 1):
        bar((s*.98, 2.8, -2.8), (s*.98, 2.8, 1.4), .07, .07, neon)
    keep(name, 1.8)


def valet():
    box(0, .6, 0, 1.0, 1.2, .6, 'mahogany')
    box(0, 1.24, 0, 1.16, .08, .76, 'gold')
    tube((0, 1.2, 0), (0, 2.5, 0), .035, 'gold', 5)
    lathe(0, 0, [(1.5, 2.35, CLOTHS), (.1, 3.0, CLOTHS), (0, 3.02, CLOTHS)], 'cloth', 10, False)
    lathe(0, 0, [(.1, 2.98), (1.5, 2.33)][::-1], 'cloth', 10, False)
    for i in range(4):
        for j in range(2):
            box(-.3+.2*i, .75+.25*j, .31, .05, .1, .02, 'chrome')
    # Rope and posts, a brass trolley of cases.
    for x in (-3.4, -1.9, 1.9, 3.4):
        lathe(x, .4, [(.2, 0), (.05, .08), (.04, .95), (.08, 1.0), (0, 1.08)], 'gold', 7)
    for a, b in ((-3.4, -1.9), (1.9, 3.4)):
        pts = [(a+(b-a)*t, .92-.9*t*(1-t), .4) for t in (0, .25, .5, .75, 1)]
        for p, q in zip(pts, pts[1:]):
            tube(p, q, .035, 'red', 4)
    box(4.9, .3, -.2, 1.5, .1, .75, 'mahogany')
    for x in (4.2, 5.6):
        for z in (-.5, .1):
            tube((x, .3, z), (x, 1.8, z), .025, 'gold', 4)
        ring((x, 1.8, -.2), .3, .05, 'gold', 6, 'x', 4, pi)
    tube((4.2, 2.1, -.2), (5.6, 2.1, -.2), .03, 'gold', 4)
    for x, y, w, h, c in ((4.6, .56, .6, .42, 'mahogany'), (5.2, .6, .5, .5, 'teal'), (4.8, .97, .8, .36, 'cream')):
        box(x, y, -.2, w, h, .5, c)
    keep('Valet', 1.4)


def fountain():
    lathe(0, 0, [(6, 0), (6, .55), (5.5, .55), (5.4, .3), (5.4, .38, 'water'), (1.4, .38, 'water')], 'marble', 28, False)
    lathe(0, 0, [(1.4, .3), (1.0, .9), (.5, 1.2), (.45, 2.0), (2.5, 2.5), (2.6, 2.65), (2.4, 2.6, 'water'), (.4, 2.55, 'water'), (.32, 3.4), (1.2, 3.8), (1.25, 3.9), (1.1, 3.86, 'water'), (.2, 3.84, 'water'), (.12, 4.6), (0, 4.8, 'gold')], 'marble', 20)
    for i in range(8):
        a = 2*pi*i/8
        box(sin(a)*4.9, .42, cos(a)*4.9, .3, .1, .3, 'lamp', a)
    keep('Fountain', 2)


def flamingo():
    # Six metres of pink, on one leg, at the head of the street.
    lathe(0, 0, [(1.9, 0), (1.9, .5), (1.6, .6), (0, .6, 'water')], 'marble', 16, False)
    tube((0, .5, 0), (.05, 2.6, 0), .09, 'flamingodark', 6)
    tube((.35, 3.1, .1), (.5, 2.3, .5), .07, 'flamingodark', 5)
    tube((.5, 2.3, .5), (.1, 2.5, -.1), .06, 'flamingodark', 5)

    def oval(cx, y, z, w, h):
        return [(cx+cos(a)*w, y+sin(a)*h, z) for a in [2*pi*i/8 for i in range(8)]]
    loft([oval(0, 3.3, -1.5, .08, .1), oval(0, 3.25, -1.0, .4, .4), oval(0, 3.2, -.2, .62, .68), oval(0, 3.35, .5, .5, .55), oval(0, 3.6, .85, .25, .3)], 'flamingo')
    path = [(0, 3.6, .8, .24), (0, 4.0, 1.25, .2), (0, 4.6, 1.3, .17), (0, 5.1, .9, .16), (0, 5.6, .72, .15), (0, 6.0, 1.0, .16), (0, 6.05, 1.35, .2)]
    for p, q in zip(path, path[1:]):
        tube(p[:3], q[:3], p[3], 'flamingo', 8, q[3])
    lathe(0, 1.42, [(0, 5.78), (.2, 5.88), (.24, 6.03), (.16, 6.2), (0, 6.26)], 'flamingo', 8)
    loft([[(-.1, 6.1, 1.55), (-.1, 5.92, 1.55), (.1, 5.92, 1.55), (.1, 6.1, 1.55)][::-1], [(-.08, 5.98, 1.85), (-.08, 5.78, 1.8), (.08, 5.78, 1.8), (.08, 5.98, 1.85)][::-1], [(-.03, 5.6, 1.98), (-.03, 5.55, 1.9), (.03, 5.55, 1.9), (.03, 5.6, 1.98)][::-1]], 'black')
    for s in (-1, 1):
        loft([[(s*.55, 3.5, .5), (s*.72, 3.2, .3), (s*.6, 2.9, .3)], [(s*.6, 3.55, -.4), (s*.8, 3.2, -.5), (s*.62, 2.85, -.5)], [(s*.25, 3.4, -1.7), (s*.4, 3.2, -1.75), (s*.25, 3.1, -1.7)]] if s < 0 else [[(s*.6, 2.9, .3), (s*.72, 3.2, .3), (s*.55, 3.5, .5)], [(s*.62, 2.85, -.5), (s*.8, 3.2, -.5), (s*.6, 3.55, -.4)], [(s*.25, 3.1, -1.7), (s*.4, 3.2, -1.75), (s*.25, 3.4, -1.7)]], 'flamingodark')
        box(s*.2, 6.1, 1.5, .05, .08, .08, 'black')
    ring((0, .62, 0), 1.7, .09, 'npink', 18, 'y')
    keep('Flamingo', 1.8)


def searchlight():
    lathe(0, 0, [(1.0, 0), (1.0, .3), (.4, .5), (.3, 1.2)], 'dark', 10)
    for s in (-1, 1):
        bar((s*.75, 1.1, 0), (s*.75, 2.1, 0), .1, .3, 'dark')
    bar((-.75, 1.15, 0), (.75, 1.15, 0), .3, .1, 'dark')
    tube((0, 1.6, -.5), (0, 2.7, .35), .62, 'grey', 12, .7)
    tube((0, 2.7, .35), (0, 2.72, .365), .66, 'bulb', 12, .66, True)
    keep('Searchlight', 1.4)


def bikes():
    for i, c in enumerate(['teal', 'rose', 'yellow', 'red']):
        x = -1.5+i
        for z in (-.55, .55):
            ring((x, .34, z), .32, .05, 'dark', 12, 'x', 3)
        for a, b in (((x, .34, -.55), (x, .8, -.2)), ((x, .8, -.2), (x, .82, .4)), ((x, .82, .4), (x, .34, .55)), ((x, .3, 0), (x, .8, -.2)), ((x, .3, 0), (x, .75, .42)), ((x, .34, -.55), (x, .3, 0)), ((x, .82, .4), (x, 1.05, .36))):
            tube(a, b, .03, c, 4)
        tube((x-.28, 1.08, .3), (x+.28, 1.08, .3), .02, 'chrome', 4)
        box(x, .92, -.24, .14, .08, .28, 'mahogany')
        box(x, .95, .56, .3, .22, .24, 'teak')
        tube((x-.5, 0, -.8), (x-.5, .7, -.8), .03, 'chrome', 4)
    tube((-2, .7, -.8), (2, .7, -.8), .03, 'chrome', 4)
    keep('Bikes', .8)


# ---------------------------------------------------------------- People: `canvas` takes each one's own colours, `plaster` their skin
def limb(a, b, r, r2, paint, sides=5):
    tube(a, b, r, paint, sides, r2)


def head(x, y, z, hair):
    lathe(x, z, [(.045, y-.16, 'skin'), (.075, y-.09, 'skin'), (.098, y, 'skin'), (.06, y+.1, 'skin'), (0, y+.125, 'skin')], 'skin', 7)
    lathe(x, z-.018, [(.11, y+.0), (.108, y+.06), (.07, y+.13), (0, y+.15)], hair, 7)


def figure():
    # Standing, a stride's worth between the feet: the game swings the limbs by where they are (`resort/people.ts`).
    for s in (-1, 1):
        limb((s*.1, .9, 0), (s*.105, .48, .015), .085, .055, 'short')
        limb((s*.105, .5, .015), (s*.11, .09, -.01), .055, .036, 'skin')
        box(s*.11, .045, .05, .09, .09, .25, 'shoe')
        limb((s*.2, 1.42, 0), (s*.255, 1.14, -.02), .05, .038, 'shirt')
        limb((s*.255, 1.15, -.02), (s*.25, .92, .1), .036, .026, 'skin')

    def oval(y, w, d):
        return [(sin(a)*w, y, cos(a)*d) for a in [2*pi*i/8 for i in range(8)]]
    loft([oval(.84, .15, .1), oval(.98, .15, .1)], 'short', True, (True, False))
    loft([oval(.98, .15, .1), oval(1.08, .135, .09), oval(1.3, .185, .115), oval(1.45, .17, .09), oval(1.5, .06, .055)], 'shirt', True, (False, True))
    head(0, 1.64, .01, 'hair')
    keep('Figure', .5, False)


def sunbather():
    # On a lounger 0.42 m up, its back raised at the head end (-z).
    for s in (-1, 1):
        limb((s*.09, .5, .06), (s*.1, .6 if s > 0 else .5, .5), .082, .055, 'skin')
        limb((s*.1, .6 if s > 0 else .5, .5), (s*.1, .47, .9), .052, .034, 'skin')
        limb((s*.19, .74, -.38), (s*.28, .55, -.12), .045, .034, 'skin')
        limb((s*.28, .55, -.12), (s*.2, .56, .1), .032, .024, 'skin')

    def oval(y, z, w, d, k):
        return [(-sin(a)*w, y+cos(a)*d, z-cos(a)*d*k) for a in [2*pi*i/8 for i in range(8)]]
    loft([oval(.5, .12, .145, .085, 0), oval(.51, -.02, .15, .09, 0)], 'short', True, (True, False))
    loft([oval(.51, -.02, .15, .09, 0), oval(.56, -.16, .13, .08, .3)], 'skin', True, (False, False))
    loft([oval(.56, -.16, .13, .08, .3), oval(.74, -.36, .175, .095, .6), oval(.84, -.46, .15, .07, .6)], 'shirt', True, (False, True))
    head(0, .98, -.55, 'hair')
    box(0, 1.0, -.455, .15, .035, .02, 'black')
    keep('Sunbather', .5, False)


def dog():
    def oval(z, y, w, h):
        return [(cos(a)*w, y+sin(a)*h, z) for a in [2*pi*i/6 for i in range(6)]]
    loft([oval(-.34, .46, .07, .08), oval(-.2, .45, .11, .12), oval(.16, .45, .12, .14), oval(.3, .5, .08, .1), oval(.4, .64, .07, .08)], 'coat')
    loft([oval(.34, .68, .07, .075), oval(.48, .69, .075, .075), oval(.56, .66, .04, .04), oval(.68, .645, .032, .03)], 'coat')
    for x in (-.075, .075):
        for z in (-.25, .22):
            tube((x, .42, z), (x, .02, z+.02), .036, 'coat', 4, .022)
        tube((x*.8, .74, .42), (x*1.2, .62, .4), .035, 'coatdark', 3, .015)
    tube((0, .5, -.34), (0, .72, -.52), .022, 'coat', 4, .01)
    keep('Dog', .4, False)


def surfboard():
    def cut(z, w, y):
        return [(w*c, y+.03*k, z) for c, k in ((1, 0), (0, 1), (-1, 0), (0, -1))]
    loft([cut(-1.0, .04, .03), cut(-.7, .2, 0), cut(0, .27, 0), cut(.7, .19, .04), cut(1.08, .02, .16)], 'shirt')
    keep('Surfboard', .3, False)


ferris_frame(); ferris_wheel(); ferris_car(); carousel(); carousel_turn(); swing(); swing_turn()
stall('StallA', 'clothred', 'ngold', ['flamingo', 'yellow', 'teal']); stall('StallB', 'clothteal', 'npink', ['red', 'cream', 'rose']); stall('StallC', 'clothyellow', 'ncyan', ['teal', 'rose', 'hull'])
gatehouse(); bandstand()
tower('Tower0', 'pink', 'aqua', 'round', 'ncyan'); tower('Tower1', 'butter', 'coral', 'lean', 'npink'); tower('Tower2', 'mint', 'lilac', 'wing', 'ngold')
volleyball(); cabana('CabanaA', 'clothpink'); cabana('CabanaB', 'clothteal'); surf_rack(); glasshouse()
yacht(); cruiser(); sloop(); launch(); cruise_ship()
food_truck('TruckA', 'rose', 'clothteal', 'ncyan'); food_truck('TruckB', 'yellow', 'clothred', 'npink'); food_truck('TruckC', 'teal', 'clothyellow', 'ngold')
valet(); fountain(); flamingo(); searchlight(); bikes()
figure(); sunbather(); dog(); surfboard()
kit.write(Path(__file__).resolve().parents[2] / 'examples/public/assets/curbside/resort.glb')
