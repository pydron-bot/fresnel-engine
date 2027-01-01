"""Measure the two eight-view sheets and supply matched cross-sections for carving.

Run from the checkout with the dependencies of scripts/lathe/drawings.py.
Pass --json to print rows of half-open [left, right] spans for each view.
This only measures the carving domain. It never changes a source drawing.
"""
import json
from pathlib import Path
import sys
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / 'scripts/lathe'))
from drawings import NAMES, box, figures


def fit(dressed, plain, k):
    if dressed.shape != (443, 443) or plain.shape != dressed.shape:
        raise ValueError('Expected original 443 px cells')
    # The two carvings must share the exposed head and fingers. The wrists
    # appear end-on in profile and lie entirely inside the shoulder there.
    y, x = np.indices(dressed.shape)
    common = y < 75
    if k not in (2, 6):
        _, _, l, r = box(dressed)
        common |= (y > 84) & (y < 115) & ((x < l + 36) | (x >= r - 36))
    # The socks stop a little higher than the shoes. Take the last three
    # rows of sole contact as the common support plane, one foot at a time.
    seam = [221, 214, None, 221, 221, 228, None, 239][k]
    split = [0, seam, 443] if seam else [0, 443]
    for l, r in zip(split, split[1:]):
        foot = dressed[395:, l:r]
        support = 395 + box(foot)[1]
        common |= (x >= l) & (x < r) & (y >= support - 3)
    return dressed & (plain | common)


def spans(row):
    edges = np.flatnonzero(np.diff(row, prepend=False, append=False))
    return edges.reshape(-1, 2).tolist()


def measure():
    dressed = figures(HERE.parent / 'crane-operator/source/body.png')
    base = figures(HERE / 'source/body.png')
    result = []
    for k, ((a, _), (b, _)) in enumerate(zip(dressed, base)):
        profile = k in (2, 6)
        c = fit(a, b, k)
        outside = np.count_nonzero(c & ~a)
        delta = np.subtract(box(c), box(a))
        if outside or np.any(c[:75] != a[:75]) or max(abs(delta[:2] if profile else delta)) > 2:
            raise ValueError(NAMES[k])
        print(NAMES[k], 'raw bounds delta', np.subtract(box(b), box(a)), 'outside',
              np.count_nonzero(b & ~a), 'fitted', delta, 'outside', outside, file=sys.stderr)
        result.append([spans(row) for row in c])
    return result


if __name__ == '__main__':
    sections = measure()
    if '--json' in sys.argv:
        print(json.dumps(sections, separators=(',', ':')))
