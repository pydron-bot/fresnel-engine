"""Reads a GLB, says where on the body each dot of its first picture lies, and writes the file again with other pictures."""
import io, json, struct
import numpy as np
from PIL import Image, ImageDraw

def filled(im, triangles):
    """The same picture with the gaps between its patches painted in their neighbors' colors. The gaps are black, and a smaller copy of the picture, as the graphics card uses for everything a step away, mixes that black into every seam."""
    w, h = im.size; cover = Image.new('L', im.size); d = ImageDraw.Draw(cover)
    for t in np.asarray(triangles) * (w, h) - .5: d.polygon([tuple(x) for x in t], fill=255)
    K = (np.asarray(cover) > 0).astype('f4')[..., None]; levels = [(np.asarray(im.convert('RGB')).astype('f4') * K, K)]
    while max(levels[-1][0].shape[:2]) > 1:
        a, k = levels[-1]; e = ((0, a.shape[0] % 2), (0, a.shape[1] % 2), (0, 0)); a, k = np.pad(a, e), np.pad(k, e)
        four = lambda x: x[::2, ::2] + x[1::2, ::2] + x[::2, 1::2] + x[1::2, 1::2]
        a, k = four(a), four(k); full = k > 0; levels.append((np.where(full, a / np.maximum(k, 1e-9), 0), full.astype('f4')))
    out = levels[-1][0]
    for a, k in levels[-2::-1]: out = np.where(k > 0, a, out.repeat(2, 0).repeat(2, 1)[:a.shape[0], :a.shape[1]])
    return Image.fromarray(out.round().clip(0, 255).astype('u1'))

class Glb:
    def __init__(s, path):
        s.b = open(path, 'rb').read(); n = struct.unpack('<I', s.b[12:16])[0]; s.g = json.loads(s.b[20:20 + n]); s.base = 28 + n; s.new = {}
    def view(s, i): v = s.g['bufferViews'][i]; o = s.base + v.get('byteOffset', 0); return s.b[o:o + v['byteLength']]
    def fresh(s):
        """Takes in what was changed so far, so that it can be read again."""
        s.b = s.whole(); n = struct.unpack('<I', s.b[12:16])[0]; s.g.clear(); s.g.update(json.loads(s.b[20:20 + n])); s.base = 28 + n; s.new = {}
    def acc(s, i):
        a = s.g['accessors'][i]; t = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1', 5120: 'i1', 5122: 'i2'}[a['componentType']]; c = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        v = s.g['bufferViews'][a['bufferView']]; z = np.dtype(t).itemsize; st = v.get('byteStride') or z * c; o = s.base + v.get('byteOffset', 0) + a.get('byteOffset', 0)
        r = np.lib.stride_tricks.as_strided(np.frombuffer(s.b, t, (a['count'] - 1) * st // z + c, o), (a['count'], c), (st, z)).astype('f8')
        return r / {'u2': 65535, 'u1': 255, 'i1': 127, 'i2': 32767}[t] if a.get('normalized') else r
    def picture(s, i): return np.asarray(Image.open(io.BytesIO(s.view(s.g['images'][i]['bufferView']))).convert('RGB')).astype('f4')
    def sources(s, mat=0): m = s.g['materials'][mat]; t = s.g['textures']; return t[m['pbrMetallicRoughness']['baseColorTexture']['index']]['source'], t[m['normalTexture']['index']]['source']
    def places(s, S, called='body'):
        """For each dot of a picture of S by S: its place on the body and the way the skin faces there."""
        P = np.full((S, S, 3), np.nan, 'f4'); N = np.zeros((S, S, 3), 'f4')
        for m in s.g['meshes']:
            if not m['name'].startswith(called): continue
            for p in m['primitives']:
                a = p['attributes']; pos, nor, uv = s.acc(a['POSITION']), s.acc(a['NORMAL']), s.acc(a['TEXCOORD_0']) * S - 0.5
                for t in s.acc(p['indices']).astype(int).reshape(-1, 3):
                    u = uv[t]; x0, y0 = np.floor(u.min(0) - 2).astype(int).clip(0); x1, y1 = np.ceil(u.max(0) + 3).astype(int).clip(0, S)
                    d = (u[1, 1] - u[2, 1]) * (u[0, 0] - u[2, 0]) + (u[2, 0] - u[1, 0]) * (u[0, 1] - u[2, 1])
                    if abs(d) < 1e-9 or x1 <= x0 or y1 <= y0: continue
                    X, Y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1)); e = 1.5 * max(np.ptp(u[:, 0]), np.ptp(u[:, 1])) / abs(d)
                    w0 = ((u[1, 1] - u[2, 1]) * (X - u[2, 0]) + (u[2, 0] - u[1, 0]) * (Y - u[2, 1])) / d; w1 = ((u[2, 1] - u[0, 1]) * (X - u[2, 0]) + (u[0, 0] - u[2, 0]) * (Y - u[2, 1])) / d
                    W = np.stack([w0, w1, 1 - w0 - w1], -1); low = W.min(-1); k = (low >= -1e-4) | ((low >= -e) & np.isnan(P[y0:y1, x0:x1, 0]))
                    P[y0:y1, x0:x1][k] = W[k] @ pos[t]; N[y0:y1, x0:x1][k] = W[k] @ nor[t]
        return P, N / (np.linalg.norm(N, axis=-1, keepdims=True) + 1e-9)
    def put(s, i, a, size=4096, quality=90):
        im = Image.fromarray(a.clip(0, 255).astype('u1')); k = min(1, size / im.width); o = io.BytesIO()
        im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS).save(o, 'JPEG', quality=quality, subsampling=0); s.g['images'][i]['mimeType'] = 'image/jpeg'; s.new[s.g['images'][i]['bufferView']] = o.getvalue()
    def whole(s):
        B = bytearray()
        olds = [s.new[i] if i in s.new else s.view(i) for i in range(len(s.g['bufferViews']))]
        for v, d in zip(s.g['bufferViews'], olds):
            B += b'\0' * (-len(B) % 4); v['byteOffset'] = len(B); v['byteLength'] = len(d); B += d
        B += b'\0' * (-len(B) % 4); s.g['buffers'][0]['byteLength'] = len(B); j = json.dumps(s.g, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
        return struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(B)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(B), 0x4E4942) + bytes(B)
    def save(s, path): b = s.whole(); open(path, 'wb').write(b); print(path, round(len(b) / 1e6, 2), 'MB')
