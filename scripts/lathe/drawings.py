"""Do the eight drawings of one thing agree? Before a build, in seconds.

    python3 drawings.py FOLDER            a figure's folder with brief.json and source/*.png
    python3 drawings.py SHEET.png [worn]  one sheet; worn: a hat or another thing whose rim has to lie level

The sheet: four sides across and two down, each turned 45 degrees further: front, front left, left, back left, back, back right, right,
front right. Seen from far away, two opposite sides have the same outline, mirrored. A carver keeps only what every side shows, so what
one side leaves out is cut off. Ends with 1 if something is wrong enough to spoil the model."""
import json, os, sys
import numpy as np
from PIL import Image

NAMES = ['front', 'front left', 'left', 'back left', 'back', 'back right', 'right', 'front right']

def solid_of(c):
    """What is no backdrop. Shade on the backdrop is still backdrop: compare colors without their brightness, and brightness only roughly."""
    back = np.median(np.concatenate([c[:6].reshape(-1, 3), c[-6:].reshape(-1, 3)]), axis=0); n = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-3)
    s = ((np.abs(n(c) - n(back)).sum(-1) > 0.22) | (np.abs(c - back).sum(-1) > 190)).astype('f4')
    return sum(np.roll(s, (a, b), (0, 1)) for a in (-1, 0, 1) for b in (-1, 0, 1)) > 4.5 # no specks

def figures(path):
    """The eight outlines, and the picture of each. The backdrop is the one color that fills the corners."""
    p = np.asarray(Image.open(path).convert('RGB')).astype('f4')
    h, w = p.shape[0] // 2, p.shape[1] // 4
    out = []
    for k in range(8):
        c = p[(k // 4) * h:(k // 4 + 1) * h, (k % 4) * w:(k % 4 + 1) * w]
        out.append((solid_of(c), c))
    return out

def box(s):
    ys, xs = np.where(s.any(1))[0], np.where(s.any(0))[0]
    return ys[0], ys[-1] + 1, xs[0], xs[-1] + 1

def row_ends(s):
    """Left and right end of each row, -1 where there is none."""
    has = s.any(1); l = np.where(has, s.argmax(1), -1); r = np.where(has, s.shape[1] - 1 - s[:, ::-1].argmax(1), -1)
    return l, r

def check(path, worn=False, jaws=None, who=None):
    who = who or os.path.basename(path); bad, mind = [], []
    figs = figures(path)
    if any(not s.any() for s, _ in figs): return [f'{who}: one of the eight sides is empty'], []
    boxes = [box(s) for s, _ in figs]; tall = float(np.median([b[1] - b[0] for b in boxes])); size = max(tall, float(np.median([b[3] - b[2] for b in boxes])))
    for k, (s, _) in enumerate(figs):
        b = boxes[k]
        if min(b[0], b[2], s.shape[0] - b[1], s.shape[1] - b[3]) < 2 and not (k and who.startswith('head') and s.shape[0] - b[1] < 2): mind.append(f'{who}, {NAMES[k]}: touches the edge of its cell')
    # 1. as high and as low in every side
    for name, at in (('top', 0), ('foot', 1)):
        v = np.array([b[at] for b in boxes], 'f4'); off = v - np.median(v)
        for k in np.where(np.abs(off) > 0.04 * size)[0]: (bad if abs(off[k]) > 0.1 * size else mind).append(f'{who}, {NAMES[k]}: its {name} lies {abs(off[k]) / size:.0%} too {"low" if off[k] > 0 else "high"}')
    # 2. front and back, left and right are mirrored. Not asked of the slanted sides: no image maker turns a thing by exactly 45 degrees,
    # the carver trusts them least, and figures that came out well differ there by up to a third.
    for k in (0, 2):
        a, b = figs[k][0], figs[k + 4][0][:, ::-1]; ba, bb = box(a), box(b)
        best = None
        for dy in range(-6, 7, 2):
            for dx in range(-12, 13, 2):
                y, x = ba[0] - bb[0] + dy, (ba[2] + ba[3]) // 2 - (bb[2] + bb[3]) // 2 + dx
                m = np.roll(b, (y, x), (0, 1)); u = (a ^ m).sum() / max((a | m).sum(), 1)
                if best is None or u < best[0]: best = (u, m)
        u, m = best
        # a thin rim is only an unsteady hand; what stays after taking it off is a part that one side doesn't show
        r = max(2, int(0.012 * size)); d = (a ^ m).astype('f4')
        if who.startswith('head'): d[int(ba[1] - .15 * tall):] = 0 # where the neck was cut, each side is cut a little differently
        for ax in (0, 1): d = np.minimum.reduce([np.roll(d, i, ax) for i in range(-r, r + 1)])
        lost = [(NAMES[k], NAMES[k + 4], (d > 0) & a), (NAMES[k + 4], NAMES[k], (d > 0) & m)]
        for shown, hidden, part in lost:
            if part.sum() < 4: continue
            ys, xs = np.where(part); cy = (ys.mean() - ba[0]) / (ba[1] - ba[0]); cx = (xs.mean() - ba[2]) / (ba[3] - ba[2])
            reach = max(np.ptp(xs), np.ptp(ys)) / size
            where = ('upper' if cy < .33 else 'middle' if cy < .67 else 'lower') + ' ' + ('left' if cx < .33 else 'centre' if cx < .67 else 'right')
            (bad if u > 0.08 or reach > 0.12 else mind).append(f'{who}: the {shown} shows something at its {where} that the {hidden} doesn\'t. A carver cuts it off')
        if u > 0.12: bad.append(f'{who}: {NAMES[k]} and {NAMES[k + 4]} are not each other\'s mirror picture, {u:.0%} of them differs')
    # 3. a slanted side can't be wider than front and profile allow
    ends = [row_ends(np.roll(s, boxes[0][0] - boxes[k][0], 0)) for k, (s, _) in enumerate(figs)]
    wide = [np.where(l >= 0, r - l + 1, 0) for l, r in ends]
    for k in (1, 3, 5, 7):
        most = (wide[0] + wide[2]) / np.sqrt(2); over = (wide[k] - most) / size; n = int((over > 0.06).sum())
        if n > 0.15 * tall: mind.append(f'{who}, {NAMES[k]}: longer than front and profile allow. It is turned by less than 45 degrees')
    # 4. a worn thing lies level: the line under it, without the rounded ends
    if worn:
        for k, (s, _) in enumerate(figs):
            b = boxes[k]; low = s.shape[0] - 1 - s[::-1].argmax(0); w = b[3] - b[2]
            x = np.arange(b[2] + int(.12 * w), b[3] - int(.12 * w)); slope = np.degrees(np.arctan(np.polyfit(x, low[x], 1)[0]))
            if abs(slope) > 2: (bad if abs(slope) > 4 else mind).append(f'{who}, {NAMES[k]}: its rim is tilted by {abs(slope):.0f} degrees')
    # 5. eye openings, flat magenta
    eyes = [float(((np.minimum(c[..., 0], c[..., 2]) - c[..., 1] > 102) & (np.abs(c[..., 0] - c[..., 2]) < 90)).sum() / s.sum()) for s, c in figs]
    if max(eyes) > 0:
        if who.startswith('head') and eyes[0] > 0.035: mind.append(f'{who}: the eye openings fill {eyes[0]:.1%} of the front. It will stare')
        if eyes[4] > 0.0005: bad.append(f'{who}: there is an eye at the back')
        if max(eyes[2], eyes[6]) == 0 < eyes[0]: mind.append(f'{who}: no eye in profile')
    # 6. a mouth that bites is drawn open, one that doesn't is shut
    if jaws is not None and who.startswith('head'):
        gap = 0
        for k, flip in ((2, False), (6, True)):
            s = figs[k][0][:, ::-1] if flip else figs[k][0]; b = boxes[k]; part = s[b[0]:b[0] + int(.8 * (b[1] - b[0]))]
            for row in part:
                e = np.flatnonzero(np.diff(row.astype('i1')) == -1); g = np.flatnonzero(np.diff(row.astype('i1')) == 1)
                if len(g) > 1 and len(e) and 0.04 * size < g[1] - e[0] and g[0] < b[2] + .5 * size and figs[k][0].any(): gap += 1
        open_ = gap > 0.04 * tall
        if jaws and not open_: bad.append(f'{who}: brief.json says "jaws", but the mouth is drawn shut. Draw it open and without teeth, or take "jaws" out')
        if not jaws and open_: bad.append(f'{who}: the mouth is open, but brief.json has no "jaws". Draw it shut, or add them')
    return bad, mind

def above(folder):
    """Is top.png drawn from straight above? Its outline is as wide and as deep as the front and the side of the body say.
    A camera that leans forward shows the legs, and the drawing is far too deep: then it can't be laid on."""
    top, body = (os.path.join(folder, 'source', n + '.png') for n in ('top', 'body'))
    if not (os.path.exists(top) and os.path.exists(body)): return []
    size = lambda b: (b[3] - b[2], b[1] - b[0])
    f = figures(body); want = size(box(f[0][0]))[0] / max(size(box(f[2][0]))[0], 1); wide, deep = size(box(solid_of(np.asarray(Image.open(top).convert('RGB')).astype('f4')))); got = wide / max(deep, 1)
    return [] if 0.6 < got / want < 1.5 else [f'top.png: {got:.1f} times as wide as deep, but front and side say {want:.1f}. It was not drawn from straight above: the legs have to vanish under the body']

def main(args):
    if not args: sys.exit(__doc__)
    bad, mind = [], []
    if os.path.isdir(args[0]):
        d = args[0]; brief = json.load(open(os.path.join(d, 'brief.json'))) if os.path.exists(os.path.join(d, 'brief.json')) else {}
        gear = json.load(open(os.path.join(d, 'gear.json'))) if os.path.exists(os.path.join(d, 'gear.json')) else {}
        hats = {'hat', 'cap', 'helmet'} | {os.path.splitext(os.path.basename(p.get('paint', {}).get('picture', '')))[0] for p in gear.get('pieces', []) if p.get('kind') == 'hat'}
        for f in sorted(os.listdir(os.path.join(d, 'source'))):
            n = f[:-4]
            if not f.endswith('.png') or n in ('master', 'hand', 'surface', 'prop', 'top', 'skin', 'cover', 'flukes') or n.endswith('-normal'): continue
            jaws = bool(brief.get('jaws')) if 'animal' in brief else None
            b, m = check(os.path.join(d, 'source', f), worn=n in hats, jaws=jaws); bad += b; mind += m
        bad += above(d)
    else: bad, mind = check(args[0], worn='worn' in args[1:])
    for x in bad: print('WRONG ', x)
    for x in mind: print('look at', x)
    print('The drawings agree.' if not bad and not mind else f'{len(bad)} wrong, {len(mind)} to look at.')
    sys.exit(1 if bad else 0)

if __name__ == '__main__': main(sys.argv[1:])
