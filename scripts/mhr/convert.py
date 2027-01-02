# Turns Meta's Momentum Human Rig (Apache 2.0) into one small file the measured-body page reads.
# Only NumPy. Neither the engine nor any build runs this: it is run by hand when the model or the choice changes.
#
#   python -I scripts/mhr/convert.py <mhr-data> <out.body> [--modes 32 --poses features.bin] [--exact]
#
# <mhr-data> holds common/rig.npz and lod4/lod4.npz of release v1.2.2. --exact keeps every number as it is and all
# 3,000 corrections (a big file, only to check the reader against MHR). --poses is what scripts/mhr/poses.ts wrote.
#
# The corrections: MHR adds B · relu(W · f) to the resting surface, f being the turns of the joints. All 24 units of a
# joint look at the same few neighbors, so the sum falls apart exactly by joint. For each joint the units are
# folded into their strongest directions over the poses that count (a singular value decomposition), and the strongest
# of all joints together are kept.
import argparse
import json
import sys

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("data")
ap.add_argument("out")
ap.add_argument("--modes", type=int, default=0)
ap.add_argument("--poses")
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

# ---- Corrections
W = np.zeros((3000, 750), np.float32)
W[rig["0.sparse_indices"][0], rig["0.sparse_indices"][1]] = rig["0.sparse_weight"]
B = lod["corrective_blendshapes"].reshape(3000, -1)
nv = lod["base_shape"].shape[0]
chosen = []  # (energy, joint, column of the joint's basis)
groups, means = {}, {}
before, common = 0.0, np.zeros(B.shape[1])
if args.exact or args.modes:
    f = np.fromfile(args.poses, np.float32).reshape(-1, 750) if args.poses else None
    if not args.exact and f is None:
        sys.exit("--modes needs --poses: which corrections matter depends on the poses")
    total = 0.0
    for g in range(125):
        Wg, Bg = W[g * 24 : g * 24 + 24], B[g * 24 : g * 24 + 24]
        inputs = np.nonzero(np.abs(Wg).sum(0))[0]
        if not len(inputs) or not np.abs(Bg).any():
            continue
        if args.exact:
            groups[g] = (Wg[:, inputs], inputs, np.eye(24, dtype=np.float32), Bg)
            chosen += [(1.0, g, k) for k in range(24)]
            continue
        a = np.maximum(0, f[:, inputs] @ Wg[:, inputs].T)
        # Weighed by how the units fire together over the poses, the SVD gives the best few directions.
        whole = a.T.astype(np.float64) @ a / len(a)
        before += np.trace(whole @ (Bg @ Bg.T))
        # What these poses have in common is one shape that always applies; only the rest has to be worked out.
        mean = a.mean(0)
        common += mean @ Bg
        e, Q = np.linalg.eigh(np.cov(a.T.astype(np.float64), bias=True))
        _, S, Vt = np.linalg.svd(np.sqrt(np.maximum(e, 0))[:, None] * (Q.T @ Bg), full_matrices=False)
        total += (S**2).sum()
        # c_k = a · (Bg Vt_k): what the mode is asked to do in centimeters along Vt_k
        groups[g] = (Wg[:, inputs], inputs, (Bg @ Vt.T).astype(np.float32), Vt)
        means[g] = mean @ Bg @ Vt.T
        chosen += [(S[k] ** 2, g, k) for k in range(24)]
    if not args.exact:
        chosen = sorted(chosen, reverse=True)[: args.modes]
        kept = sum(c[0] for c in chosen)
        rms = np.sqrt(np.array([before, total, total - kept]) / nv) * 10
        print(f"corrections over the poses: {rms[0]:.2f} mm rms, {rms[1]:.2f} without what all have in common, left out {rms[2]:.2f} ({1 - (total - kept) / before:.1%} of the energy kept)")
    by = {}
    for _, g, k in chosen:
        by.setdefault(g, []).append(k)
    joint, inputs_at, inputs_all, unit, amount, modes_at, vert_at, verts, delta = [], [0], [], [], [], [0], [0], [], []
    for g in sorted(by):
        Wi, inputs, P, V = groups[g]
        ks = sorted(by[g])
        V = V[ks].reshape(len(ks), nv, 3)
        touched = np.nonzero(np.abs(V).max((0, 2)) > (0 if args.exact else 2e-4))[0]
        joint.append(g + 2)
        inputs_all += list(inputs)
        inputs_at.append(len(inputs_all))
        unit.append(Wi.ravel())
        amount.append(P[:, ks].T.ravel())
        modes_at.append(modes_at[-1] + len(ks))
        verts += list(touched)
        for m in range(len(ks)):
            vert_at.append(vert_at[-1] + len(touched))
            delta.append(V[m][touched])
        if not args.exact:
            print(f"  {header['joints'][g + 2]:24s} {len(ks)} of 24, {len(touched)} points")
        header.setdefault("correctionPoints", []).append(len(touched))
    if not args.exact:
        pack("correctionCommon", common.reshape(nv, 3), 8)
        put("correctionLess", np.concatenate([means[g][sorted(by[g])] for g in sorted(by)]).astype(np.float32))
    put("correctionJoint", np.array(joint, np.uint8))
    put("correctionInputsAt", np.array(inputs_at, np.uint16))
    put("correctionInputs", np.array(inputs_all, np.uint16))
    put("correctionUnits", np.concatenate(unit).astype(np.float32))
    put("correctionAmounts", np.concatenate(amount).astype(np.float32))
    put("correctionModesAt", np.array(modes_at, np.uint16))
    put("correctionPoints", np.array(verts, np.uint16))
    if args.exact:
        put("correctionShapes", np.concatenate(delta).astype(np.float32))
    else:
        scales = [max(np.abs(d).max(), 1e-9) / 127 for d in delta]
        put("correctionShapes", np.concatenate([np.round(d / s) for d, s in zip(delta, scales)]).astype(np.int8))
        header["correctionScales"] = [float(f"{s:.7g}") for s in scales]

head = json.dumps(header, separators=(",", ":")).encode()
head += b" " * ((-len(head) - 8) % 4)
with open(args.out, "wb") as out:
    out.write(b"FBDY" + len(head).to_bytes(4, "little") + head + b"".join(blobs))
import gzip

raw = open(args.out, "rb").read()
print(f"{args.out}: {len(raw) / 1e3:.0f} kB, {len(gzip.compress(raw, 9)) / 1e3:.0f} kB gzipped")
