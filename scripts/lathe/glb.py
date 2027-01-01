"""Reads a GLB, says where on the body each dot of its first picture lies, and writes the file again with other pictures."""
import io, json, struct
import numpy as np
from PIL import Image

class Glb:
    def __init__(s, path):
        s.b = open(path, 'rb').read(); n = struct.unpack('<I', s.b[12:16])[0]; s.g = json.loads(s.b[20:20 + n]); s.base = 28 + n; s.new = {}
    def view(s, i): v = s.g['bufferViews'][i]; o = s.base + v.get('byteOffset', 0); return s.b[o:o + v['byteLength']]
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
    def save(s, path):
        B = bytearray()
        olds = [s.new[i] if i in s.new else s.view(i) for i in range(len(s.g['bufferViews']))]
        for v, d in zip(s.g['bufferViews'], olds):
            B += b'\0' * (-len(B) % 4); v['byteOffset'] = len(B); v['byteLength'] = len(d); B += d
        B += b'\0' * (-len(B) % 4); s.g['buffers'][0]['byteLength'] = len(B); j = json.dumps(s.g, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
        open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(B)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(B), 0x4E4942) + bytes(B)); print(path, round((28 + len(j) + len(B)) / 1e6, 2), 'MB')
