# Turns Meta's Momentum Human Rig (Apache 2.0) into the one small file `BodyModel` reads.
# Only NumPy. Neither the engine nor any build runs this: it is run by hand when the model or the choice changes.
#
#   python -I scripts/mhr/convert.py <mhr-data> <out.body> [--exact]
#
# <mhr-data> holds common/rig.npz and lod4/lod4.npz of release v1.2.2. --exact keeps every number as it is (a bigger
# file, only to check the reader against MHR). MHR's corrections for bent joints are left out: at three meters nobody
# could tell them from the plain blend (Job 28 in docs/roadmap/engine-status.md; `feat/dms-body` still has them).
import argparse
import json

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("data")
ap.add_argument("out")
ap.add_argument("--exact", action="store_true")
args = ap.parse_args()

rig = np.load(f"{args.data}/common/rig.npz", allow_pickle=False)
lod = np.load(f"{args.data}/lod4/lod4.npz", allow_pickle=False)

header = {"format": "fresnel-body", "version": 1, "source": "Momentum Human Rig v1.2.2, LOD 4, (c) Meta Platforms, Inc. and affiliates, Apache License 2.0, changed", "arrays": {}}
blobs = []
offset = 0


def put(name, a, scale=None):
    """Add one array; `scale` (a number, or one per first index) turns the stored integers back into numbers."""
    global offset
    a = np.ascontiguousarray(a)
    kind = {"int8": "i8", "uint8": "u8", "int16": "i16", "uint16": "u16", "float32": "f32"}[str(a.dtype)]
    pad = (-offset) % 4
    blobs.append(b"\0" * pad)
    offset += pad
    e = {"type": kind, "at": offset, "shape": list(a.shape)}
    if scale is not None:
        e["scale"] = [float(f"{s:.7g}") for s in np.atleast_1d(scale)]
    header["arrays"][name] = e
    blobs.append(a.tobytes())
    offset += a.nbytes


def pack(name, a, bits, each=False):
    """Store floats as integers of `bits`, with one scale for all or one per first index."""
    if args.exact:
        return put(name, a.astype(np.float32))
    top = 2 ** (bits - 1) - 1
    s = (np.abs(a).reshape(len(a), -1).max(1) if each else np.array([np.abs(a).max()])) / top
    s = np.where(s == 0, 1.0, s)
    shaped = s.reshape(-1, *([1] * (a.ndim - 1))) if each else s
    put(name, np.round(a / shaped).astype(f"int{bits}"), s)


nj = len(rig["joint_names"])
header["joints"] = [str(n) for n in rig["joint_names"]]
header["parameters"] = [str(n) for n in rig["parameter_names"][:204]]
put("parents", rig["joint_parents"].astype(np.int16))
put("offsets", rig["joint_offsets"].astype(np.float32))
put("prerotations", rig["joint_prerotations"].astype(np.float32))
put("inverseBind", rig["inverse_bind_pose"].astype(np.float32))
A = rig["parameter_transform"][:, :204]
row, col = np.nonzero(A)
put("transformRow", row.astype(np.uint16))
put("transformColumn", col.astype(np.uint8))
put("transformValue", A[row, col].astype(np.float32))
put("limitParameter", rig["limit_parameter_index"].astype(np.uint16))
put("limitMin", rig["limit_min"].astype(np.float32))
put("limitMax", rig["limit_max"].astype(np.float32))

put("faces", lod["faces"].astype(np.uint16))
pack("surface", lod["base_shape"], 16)
pack("shapes", lod["shape_vectors"][:45], 8, each=True)

w = lod["skin_weights"]
order = np.argsort(-w, axis=1, kind="stable")[:, :4]
w4 = np.take_along_axis(w, order, 1)
assert np.abs(w4.sum(1) - w.sum(1)).max() < 1e-6, "this level needs more than four weights"
put("skinJoint", np.take_along_axis(lod["skin_indices"], order, 1).astype(np.uint8))
if args.exact:
    put("skinWeight", w4.astype(np.float32))
else:
    # Whole steps of 1/255 that add up to 255: what is missing goes where rounding took most.
    t = w4 / w4.sum(1, keepdims=True) * 255
    q = np.floor(t).astype(int)
    for v in range(len(q)):
        for k in np.argsort(-(t[v] - q[v]))[: 255 - q[v].sum()]:
            q[v, k] += 1
    put("skinWeight", q.astype(np.uint8), 1 / 255)

head = json.dumps(header, separators=(",", ":")).encode()
head += b" " * ((-len(head) - 8) % 4)
with open(args.out, "wb") as out:
    out.write(b"FBDY" + len(head).to_bytes(4, "little") + head + b"".join(blobs))
import gzip

raw = open(args.out, "rb").read()
print(f"{args.out}: {len(raw) / 1e3:.0f} kB, {len(gzip.compress(raw, 9)) / 1e3:.0f} kB gzipped")
