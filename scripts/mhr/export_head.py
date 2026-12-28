"""Exports Meta's Momentum Human Rig v1.2.2 LOD 1 head-and-shoulders close-up mesh
to `src/experimental/faceClose/mhr-head.body` (format FHED v1).

Run manually (never part of any build):
  python -I scripts/mhr/export_head.py /home/dmw/dev/mhr-data src/experimental/faceClose/mhr-head.body
"""
import argparse
import gzip
import json
import sys
from collections import Counter

import numpy as np


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("data", help="Folder with common/rig.npz, lod1/lod1.npz, and src/MHR")
    ap.add_argument("out", help="Output .body path")
    ap.add_argument("--thr-id", type=float, default=0.008, help="Sparse threshold (cm) for identity shapes")
    ap.add_argument("--thr-ex", type=float, default=0.008, help="Sparse threshold (cm) for expression shapes")
    args = ap.parse_args()

    sys.path.insert(0, f"{args.data}/src/MHR")
    from mhr.face_expression import FACE_EXPRESSION_NAMES  # type: ignore

    rig = np.load(f"{args.data}/common/rig.npz", allow_pickle=False)
    lod = np.load(f"{args.data}/lod1/lod1.npz", allow_pickle=False)

    base = lod["base_shape"].astype(np.float32)  # (18439, 3), cm
    faces = lod["faces"].astype(np.int32)
    sv = lod["shape_vectors"].astype(np.float32)  # (117, 18439, 3)

    # 1. Eye centers directly from rig inverse_bind_pose of r_eye / l_eye (in cm, rest pose).
    jnames = [str(n) for n in rig["joint_names"]]
    ibp = rig["inverse_bind_pose"].astype(np.float64)

    def joint_world_pos(name: str) -> np.ndarray:
        idx = jnames.index(name)
        t = ibp[idx, :3]
        qx, qy, qz, qw = ibp[idx, 3:7]
        # Inverse rotation of -t: q^-1 = (-qx,-qy,-qz,qw)
        vx, vy, vz = -t[0], -t[1], -t[2]
        ix, iy, iz, iw = -qx, -qy, -qz, qw
        # rotate v by q_inv
        tx = 2.0 * (iy * vz - iz * vy)
        ty = 2.0 * (iz * vx - ix * vz)
        tz = 2.0 * (ix * vy - iy * vx)
        return np.array([
            vx + iw * tx + (iy * tz - iz * ty),
            vy + iw * ty + (iz * tx - ix * tz),
            vz + iw * tz + (ix * ty - iy * tx),
        ], dtype=np.float32)

    eye_l = joint_world_pos("l_eye")
    eye_r = joint_world_pos("r_eye")
    print(f"Rest eye centers (cm): L={eye_l.round(3).tolist()} R={eye_r.round(3).tolist()}")

    # 2. Identify and remove palpebral fissure bridging strips (26 tris per eye, exact closed 28-vert oval).
    fp = base[faces]
    yspan = fp[:, :, 1].max(axis=1) - fp[:, :, 1].min(axis=1)
    remove_face = np.zeros(len(faces), dtype=bool)
    lid_loops: dict[str, dict[str, list[int]]] = {}

    for side, ec in [("L", eye_l), ("R", eye_r)]:
        s = 1.0 if side == "L" else -1.0
        x_lo, x_hi = (ec[0] - 1.5, ec[0] + 1.5)
        in_eye = np.all(
            (fp[:, :, 0] > x_lo)
            & (fp[:, :, 0] < x_hi)
            & (fp[:, :, 1] > ec[1] - 0.85)
            & (fp[:, :, 1] < ec[1] + 0.45)
            & (fp[:, :, 2] > ec[2] + 0.15),
            axis=1,
        )
        cand = in_eye & (yspan > 0.25)
        cf = faces[cand]
        edges: Counter[tuple[int, int]] = Counter()
        for t in cf:
            for i in range(3):
                u, v = int(t[i]), int(t[(i + 1) % 3])
                edges[(min(u, v), max(u, v))] += 1
        b_edges = [e for e, c in edges.items() if c == 1]
        adj: dict[int, list[int]] = {}
        for u, v in b_edges:
            adj.setdefault(u, []).append(v)
            adj.setdefault(v, []).append(u)
        assert all(len(nb) == 2 for nb in adj.values()), f"Eye {side} bridge boundary is not a clean loop!"

        # Trace loop in order starting at inner corner (smallest |x|).
        inner = min(adj.keys(), key=lambda vi: abs(base[vi, 0]))
        outer = max(adj.keys(), key=lambda vi: abs(base[vi, 0]))
        n0, n1 = adj[inner]

        def walk(first: int) -> list[int]:
            path = [inner, first]
            while path[-1] != outer:
                prev, cur = path[-2], path[-1]
                nxt = [x for x in adj[cur] if x != prev][0]
                path.append(nxt)
            return path

        p0 = walk(n0)
        p1 = walk(n1)
        y0 = float(np.mean([base[v, 1] for v in p0[1:-1]]))
        y1 = float(np.mean([base[v, 1] for v in p1[1:-1]]))
        upper, lower = (p0, p1) if y0 > y1 else (p1, p0)
        lid_loops[side] = {"upper": upper, "lower": lower}
        remove_face |= cand
        print(f"Eye {side}: removed {cand.sum()} bridge tris, upper={len(upper)} verts, lower={len(lower)} verts, side={s}")

    # 3. Clean bust mask: full head, neck, collarbones, and upper shoulders without stubby arms.
    keep_vert = (base[:, 1] >= 133.5) & (np.abs(base[:, 0]) <= 24.0)
    # Trim any stray low arm vertices near outer edges
    keep_face = (~remove_face) & np.all(keep_vert[faces], axis=1)
    kept_faces_orig = faces[keep_face]

    # Keep only vertices referenced by at least one kept face, preserve deterministic index order.
    used_old = np.unique(kept_faces_orig)
    # Re-index old -> new
    old_to_new = np.full(len(base), -1, dtype=np.int32)
    old_to_new[used_old] = np.arange(len(used_old), dtype=np.int32)

    bust_base = base[used_old].copy()
    bust_faces = old_to_new[kept_faces_orig].astype(np.uint16)

    # Frame origin at rest head pivot: center X=0, Y=eye midpoint, Z=0 (convert cm -> meters on load).
    head_y = float(0.5 * (eye_l[1] + eye_r[1]))
    origin_cm = np.array([0.0, head_y, 0.0], dtype=np.float32)
    bust_base_local = bust_base - origin_cm  # cm, Y=0 at eyes

    # Verify all lid loop vertices survived bust cut.
    lid_json = {}
    for side in ["L", "R"]:
        up = [int(old_to_new[v]) for v in lid_loops[side]["upper"]]
        lo = [int(old_to_new[v]) for v in lid_loops[side]["lower"]]
        assert all(i >= 0 for i in up + lo), f"Lid vertex lost for eye {side}"
        lid_json[f"upperLid{side}"] = up
        lid_json[f"lowerLid{side}"] = lo

    # Compute neck base height & chin Y for framing helpers.
    y_min = float(bust_base_local[:, 1].min())
    y_max = float(bust_base_local[:, 1].max())
    print(f"Bust mesh: V={len(bust_base_local)}, F={len(bust_faces)}, y=[{y_min:.2f}, {y_max:.2f}] cm")

    # 4. Anatomical region masks (uint8 x 4: R=lip, G=ear, B=nostril/noseTip, A=lid/brow).
    expr_map = {n: i for i, n in enumerate(FACE_EXPRESSION_NAMES)}

    def expr_mag(names: list[str]) -> np.ndarray:
        out = np.zeros(len(used_old), dtype=np.float32)
        for nm in names:
            out += np.linalg.norm(sv[45 + expr_map[nm], used_old], axis=1)
        mx = float(out.max())
        return out / mx if mx > 1e-6 else out

    lip_move = expr_mag(["lipFunneler_LT", "lipFunneler_RT", "lipFunneler_LB", "lipFunneler_RB", "lipPucker_L", "lipPucker_R"])
    # Restrict lip mask to the actual vermilion zone near center mouth so cheeks stay skin-toned.
    lx = bust_base_local[:, 0]
    ly = bust_base_local[:, 1]  # eyes at 0, mouth around -6.0 cm, nose tip around -3.8 cm
    lz = bust_base_local[:, 2]
    mouth_box = np.exp(-0.5 * ((lx / 2.95) ** 2 + ((ly + 6.05) / 1.15) ** 2)) * (lz > 11.5)
    # Sharpen gently onto the plump lip pads driven by lipFunneler/Pucker
    lip_mask = np.clip((lip_move * 1.45 - 0.15) * mouth_box * 1.35, 0.0, 1.0)
    # Pure anatomical fallback belt for thin outer corners:
    # Find lip crease roughly at ly ~ -6.05.. -6.10 cm
    lid_move = expr_mag(["eyesClosed_L", "eyesClosed_R"])
    lid_mask = np.clip(lid_move * 1.6, 0.0, 1.0)

    nostril_move = expr_mag(["nostrilDilator_L", "nostrilDilator_R", "nostrilCompressor_L", "nostrilCompressor_R"])
    nose_tip = np.exp(-0.5 * ((lx / 1.65) ** 2 + ((ly + 3.85) / 1.25) ** 2)) * np.clip((lz - 12.2) / 2.2, 0.0, 1.0)
    nostril_mask = np.clip(np.maximum(nostril_move * 1.2, nose_tip * 0.9), 0.0, 1.0)

    # Ear mask: laterally protruding auricles (|x| > 6.6 cm, y around eye-to-mouth, z in [-5, 3]).
    ear_x = np.clip((np.abs(lx) - 6.6) / 1.4, 0.0, 1.0)
    ear_y = np.exp(-0.5 * (((ly + 1.5) / 3.8) ** 2))
    ear_z = np.clip((lz + 5.5) / 2.0, 0.0, 1.0) * np.clip((2.8 - lz) / 2.0, 0.0, 1.0)
    ear_mask = np.clip(ear_x * ear_y * ear_z * 1.35, 0.0, 1.0)

    # Also compute exact rest anatomical lip line and eye corner landmarks in local cm for shader blush/gloss/crease!
    def landmark_info() -> dict[str, list[float]]:
        mid_mouth = bust_base_local[(np.abs(lx) < 0.25) & (ly > -6.6) & (ly < -5.4) & (lz > 12.5)]
        mouth_y = float(np.median(mid_mouth[:, 1])) if len(mid_mouth) else -6.05
        # Cheek/nose center
        return {
            "eyeCenterL": (eye_l - origin_cm).tolist(),
            "eyeCenterR": (eye_r - origin_cm).tolist(),
            "mouthCenter": [0.0, mouth_y, 14.1],
            "noseTip": [0.0, -3.75, 15.45],
        }

    # Check if we also want head/jaw skin weights (for subtle pose/head turn? Keep simple for close-up portrait, or include head/neck/jaw).
    # Pack sparse shape/expression vectors using uint16 vertex index + int8 xyz delta!
    blobs: list[bytes] = []
    offset = 0
    arrays: dict[str, dict] = {}

    def put(name: str, arr: np.ndarray, scale: float | list[float] | None = None) -> None:
        nonlocal offset
        arr = np.ascontiguousarray(arr)
        kind = {"int8": "i8", "uint8": "u8", "int16": "i16", "uint16": "u16", "float32": "f32"}[str(arr.dtype)]
        pad = (-offset) % 4
        if pad:
            blobs.append(b"\0" * pad)
            offset += pad
        entry: dict = {"type": kind, "at": offset, "shape": list(arr.shape)}
        if scale is not None:
            entry["scale"] = float(f"{scale:.7g}") if np.isscalar(scale) else [float(f"{s:.7g}") for s in scale]
        arrays[name] = entry
        raw = arr.tobytes()
        blobs.append(raw)
        offset += len(raw)

    # Quantize base positions to int16 (precision ~0.008 mm!)
    base_max = float(np.abs(bust_base_local).max())
    base_scale = base_max / 32767.0
    put("base", np.round(bust_base_local / base_scale).astype(np.int16), base_scale)
    put("faces", bust_faces)

    regions = np.stack([
        np.round(lip_mask * 255).astype(np.uint8),
        np.round(ear_mask * 255).astype(np.uint8),
        np.round(nostril_mask * 255).astype(np.uint8),
        np.round(lid_mask * 255).astype(np.uint8),
    ], axis=1)
    put("regions", regions)

    # Pack sparse shape vectors (0..39) and expression vectors (45..116).
    def pack_sparse_bank(prefix: str, vectors: np.ndarray, thr: float) -> list[dict]:
        meta = []
        total_nz = 0
        for i in range(len(vectors)):
            v = vectors[i, used_old, :]  # (V, 3)
            mag = np.abs(v).max(axis=1)
            nz = np.where(mag > thr)[0]
            if len(nz) == 0:
                meta.append({"count": 0, "scale": 1.0, "idx": None, "val": None})
                continue
            vals = v[nz]
            mx = float(np.abs(vals).max())
            s = mx / 127.0
            q = np.clip(np.round(vals / s), -127, 127).astype(np.int8)
            k_idx = f"{prefix}_{i}_i"
            k_val = f"{prefix}_{i}_d"
            put(k_idx, nz.astype(np.uint16))
            put(k_val, q)
            meta.append({"count": int(len(nz)), "scale": float(f"{s:.7g}"), "idx": k_idx, "val": k_val})
            total_nz += len(nz)
        print(f"Packed {prefix}: {len(vectors)} shapes, {total_nz} sparse entries")
        return meta

    id_meta = pack_sparse_bank("id", sv[:40], args.thr_id)
    ex_meta = pack_sparse_bank("ex", sv[45:], args.thr_ex)

    header = {
        "format": "fresnel-head",
        "version": 1,
        "source": "Momentum Human Rig v1.2.2, LOD 1 head-and-shoulders bust, (c) Meta Platforms, Inc. and affiliates, Apache License 2.0, changed (palpebral fissures opened, sparse packed)",
        "vertexCount": int(len(bust_base_local)),
        "faceCount": int(len(bust_faces)),
        "originCm": [float(x) for x in origin_cm],
        "eyeGapCm": float(eye_l[0] - eye_r[0]),
        **landmark_info(),
        **lid_json,
        "expressionNames": list(FACE_EXPRESSION_NAMES),
        "identityShapes": id_meta,
        "expressionShapes": ex_meta,
        "arrays": arrays,
    }
    head_bytes = json.dumps(header, separators=(",", ":")).encode("utf-8")
    pad = (-len(head_bytes) - 8) % 4
    head_bytes += b" " * pad
    payload = b"FHED" + len(head_bytes).to_bytes(4, "little") + head_bytes + b"".join(blobs)

    with open(args.out, "wb") as f:
        f.write(payload)
    gz = gzip.compress(payload, compresslevel=9)
    print(f"Wrote {args.out}: {len(payload)/1024:.1f} KB raw, {len(gz)/1024:.1f} KB gzipped (header {len(head_bytes)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
