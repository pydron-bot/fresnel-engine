#!/usr/bin/env python3
"""
Job 418 · scripts/lathe/bodies.py — Parametric adult body variations for Bloodlathe / Fresnel GLBs.

Works cleanly on BOTH pre-`ours.py` (65-joint Bloodlathe rig) AND post-`ours.py` (41-joint Fresnel rig),
plus paired garments (`mannequin.glb`, `shirt.glb`, `overalls.glb`, `boots.glb`) via identical world-space
deformation `F(p) -> p'`.

Guarantees:
  - Strictly refuses `tall < 0.88` so nobody ever becomes a child.
  - Keeps hands, feet, head, eyes, and face bones rigidly translated (1:1 proportions, zero squashing!).
  - Updates every skeleton joint's local `translation` AND `inverseBindMatrices` analytically.
  - Keeps soles grounded cleanly at `y = 0.0`.
  - Preserves all materials, WebP/JPEG textures, vertex layouts, and animations.

Usage:
    python3 scripts/lathe/bodies.py <in.glb> <out.glb> [tall=1.0] [heavy=0.0] [broad=0.0] [age=0.0]
"""
from __future__ import annotations

import json
import math
import struct
import sys
from pathlib import Path

import numpy as np


def _load_glb(path: Path) -> tuple[dict, bytes]:
    b = path.read_bytes()
    jlen = struct.unpack_from("<I", b, 12)[0]
    g = json.loads(b[20:20 + jlen].decode("utf-8"))
    blen = struct.unpack_from("<I", b, 28 + jlen)[0]
    return g, b[28 + jlen:28 + jlen + blen]


def _save_glb(path: Path, g: dict, buf: bytearray) -> None:
    while len(buf) % 4:
        buf.append(0)
    g["buffers"][0]["byteLength"] = len(buf)
    js = json.dumps(g, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(buf)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(
        struct.pack("<III", 0x46546C67, 2, total)
        + struct.pack("<II", len(js), 0x4E4F534A) + js
        + struct.pack("<II", len(buf), 0x004E4942) + bytes(buf)
    )


def _node_mats(nodes: list[dict]) -> tuple[list[np.ndarray], list[np.ndarray], list[int]]:
    parents = [-1] * len(nodes)
    for i, nd in enumerate(nodes):
        for c in nd.get("children", []):
            parents[c] = i
    locals_: list[np.ndarray] = []
    for nd in nodes:
        if "matrix" in nd:
            m = np.asarray(nd["matrix"], np.float64).reshape(4, 4).T
        else:
            m = np.eye(4, dtype=np.float64)
            s = nd.get("scale", [1.0, 1.0, 1.0])
            t = nd.get("translation", [0.0, 0.0, 0.0])
            if "rotation" in nd:
                x, y, z, w = nd["rotation"]
                m[:3, :3] = np.array([
                    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
                ])
            m[:3, :3] *= np.asarray(s, np.float64)[None, :]
            m[:3, 3] = t
        locals_.append(m)
    worlds: list[np.ndarray | None] = [None] * len(nodes)

    def get_w(i: int) -> np.ndarray:
        if worlds[i] is not None:
            return worlds[i]  # type: ignore[return-value]
        m = locals_[i].copy()
        if parents[i] >= 0:
            m = get_w(parents[i]) @ m
        worlds[i] = m
        return m

    return locals_, [get_w(i) for i in range(len(nodes))], parents


def _bump(y: np.ndarray, y0: float, y1: float, y2: float, y3: float) -> np.ndarray:
    """Smooth C1 plateau equal to 1 on [y1, y2] and 0 outside [y0, y3]."""
    up = np.clip((y - y0) / max(1e-5, y1 - y0), 0.0, 1.0)
    up = up * up * (3.0 - 2.0 * up)
    dn = np.clip((y3 - y) / max(1e-5, y3 - y2), 0.0, 1.0)
    dn = dn * dn * (3.0 - 2.0 * dn)
    return up * dn


def _find_joint_pos(nodes: list[dict], worlds: list[np.ndarray], skin_joints: list[int], candidates: list[str]) -> np.ndarray | None:
    low_map = {nodes[ji].get("name", "").lower(): worlds[ji][:3, 3].copy() for ji in skin_joints}
    for cand in candidates:
        if cand.lower() in low_map:
            return low_map[cand.lower()]
    return None


def _make_deformer(landmarks: dict[str, np.ndarray], y_min: float, y_max: float, tall: float, heavy: float, broad: float, age: float):
    """Build a smooth world-space deformation `F(pts)` keeping head, hands, and feet 1:1 rigid."""
    y_hips = float(landmarks["hips"][1])
    y_chest = float(landmarks["chest"][1])
    y_neck = float(landmarks["neck"][1])
    y_ankle = float(landmarks["ankle"][1])
    p_head = landmarks["head"]
    p_handL = landmarks.get("handL")
    p_handR = landmarks.get("handR")
    p_footL = landmarks.get("footL")
    p_footR = landmarks.get("footR")

    def deform_body(p: np.ndarray) -> np.ndarray:
        p = np.asarray(p, dtype=np.float64)
        out = p.copy()
        x, y, z = p[:, 0], p[:, 1], p[:, 2]

        # 1. Vertical scaling ONLY along legs & torso (between ankle and neck); feet & head stay 1:1!
        # Leg stretch covers [y_ankle, y_hips], torso stretch covers [y_hips, y_neck]
        h_stretch = y_neck - y_ankle
        extra_h = (y_max - y_min) * (tall - 1.0)
        dy_scale = np.zeros_like(y)
        in_mid = (y > y_ankle) & (y < y_neck)
        s_t = np.clip((y - y_ankle) / max(1e-5, h_stretch), 0.0, 1.0)
        dy_scale = np.where(in_mid, s_t * extra_h, np.where(y >= y_neck, extra_h, 0.0))

        # 2. Age posture: subtle upper-spine forward stoop + gentle shoulder/head droop (adult realism!)
        stoop_t = np.clip((y - y_hips) / max(1e-5, y_neck - y_hips), 0.0, 1.0)
        stoop_w = stoop_t * stoop_t * (3.0 - 2.0 * stoop_t)
        dz_age = age * 0.055 * stoop_w
        dy_age = -age * 0.032 * stoop_w

        # 3. Heavy girth: smooth belly/hips/thighs/upper-torso expansion (never affects hands/feet/face!)
        w_belly = _bump(y, y_hips - 0.12, y_hips + 0.02, y_chest - 0.04, y_neck - 0.02)
        w_thigh = _bump(y, y_ankle + 0.08, y_hips - 0.30, y_hips - 0.04, y_hips + 0.10)
        w_waist_drop = age * 0.018 * _bump(y, y_hips - 0.06, y_hips + 0.06, y_hips + 0.16, y_chest + 0.04)
        # Keep torso vs hanging arms separated cleanly by |x| < 0.19
        in_torso_x = np.clip(1.0 - np.maximum(0.0, np.abs(x) - 0.16) / 0.09, 0.0, 1.0)
        sx_heavy = heavy * (0.20 * w_belly * in_torso_x + 0.14 * w_thigh * in_torso_x)
        sz_heavy = heavy * (0.28 * w_belly * in_torso_x + 0.15 * w_thigh * in_torso_x)
        # Slight forward belly protrusion when heavy > 0 or aged
        belly_fwd = np.maximum(0.0, heavy) * 0.038 * _bump(y, y_hips - 0.06, y_hips + 0.06, y_hips + 0.20, y_chest) * in_torso_x * (z > -0.02)
        belly_fwd += age * 0.018 * _bump(y, y_hips - 0.04, y_hips + 0.08, y_hips + 0.20, y_chest) * in_torso_x * (z > -0.02)

        # 4. Broad shoulders: widens chest/shoulders/deltoids smoothly, tapering cleanly at hips & neck
        w_broad = _bump(y, y_hips + 0.06, y_chest - 0.04, y_chest + 0.10, y_neck + 0.03)
        sx_broad = broad * 0.18 * w_broad
        # Keep hanging arms shifted outward slightly with shoulder breadth (no torso-arm collision!)
        arm_shift = np.sign(x) * broad * 0.028 * np.clip((np.abs(x) - 0.16) / 0.08, 0.0, 1.0) * _bump(y, y_hips - 0.25, y_hips + 0.10, y_chest + 0.16, y_neck + 0.04)

        out[:, 0] = x * (1.0 + sx_heavy + sx_broad) + arm_shift
        out[:, 1] = y + dy_scale + dy_age - w_waist_drop
        out[:, 2] = z * (1.0 + sz_heavy) + dz_age + belly_fwd
        return out

    # Precompute exact rigid deltas for Head, Hands, and Feet anchors!
    head_delta = deform_body(p_head[None, :])[0] - p_head
    handL_delta = (deform_body(p_handL[None, :])[0] - p_handL) if p_handL is not None else None
    handR_delta = (deform_body(p_handR[None, :])[0] - p_handR) if p_handR is not None else None
    footL_delta = (deform_body(p_footL[None, :])[0] - p_footL) if p_footL is not None else None
    footR_delta = (deform_body(p_footR[None, :])[0] - p_footR) if p_footR is not None else None

    def apply(pts: np.ndarray, rigid_zone: np.ndarray | None = None) -> np.ndarray:
        """`rigid_zone`: optional int array (0=deform, 1=head, 2=handL, 3=handR, 4=footL, 5=footR)."""
        res = deform_body(pts)
        if rigid_zone is not None:
            for code, delta in ((1, head_delta), (2, handL_delta), (3, handR_delta), (4, footL_delta), (5, footR_delta)):
                if delta is not None:
                    m = rigid_zone == code
                    if m.any():
                        res[m] = pts[m] + delta
        return res

    return apply, {"head": head_delta, "handL": handL_delta, "handR": handR_delta, "footL": footL_delta, "footR": footR_delta}


def _rigid_zone_for_joints(jnames: list[str], j_idx: np.ndarray, w_val: np.ndarray) -> np.ndarray:
    """Assign each skinned vertex a rigid code when dominated by Head/Face, Hand, or Foot joints."""
    code_by_j = np.zeros(len(jnames), dtype=np.int32)
    for i, nm in enumerate(jnames):
        lo = nm.lower()
        if lo.startswith("head") or lo.startswith("face_"):
            code_by_j[i] = 1
        elif ("hand" in lo or "index" in lo or "middle" in lo or "ring" in lo or "pinky" in lo or "thumb" in lo or "finger" in lo):
            if lo.endswith("_l") or lo.endswith("l"):
                code_by_j[i] = 2
            elif lo.endswith("_r") or lo.endswith("r"):
                code_by_j[i] = 3
        elif "foot" in lo or "ball" in lo or "toe" in lo:
            if lo.endswith("_l") or lo.endswith("l"):
                code_by_j[i] = 4
            elif lo.endswith("_r") or lo.endswith("r"):
                code_by_j[i] = 5
    # Dominant joint weight determines rigid lock
    dom_slot = np.argmax(w_val, axis=1)
    dom_j = j_idx[np.arange(len(j_idx)), dom_slot]
    return code_by_j[dom_j]


def morph(
    in_path: Path, out_path: Path,
    tall: float = 1.0, heavy: float = 0.0, broad: float = 0.0, age: float = 0.0,
    ref_glb: Path | None = None,
) -> dict:
    if tall < 0.88 or tall > 1.20:
        raise ValueError(f"tall={tall} refused: adult clamp is [0.88, 1.20] (nobody becomes a child!)")
    heavy = float(np.clip(heavy, -0.60, 1.20))
    broad = float(np.clip(broad, -0.50, 0.80))
    age = float(np.clip(age, 0.0, 1.0))

    g, raw_b = _load_glb(in_path)
    buf = bytearray(raw_b)
    nodes = g["nodes"]
    skin = g["skins"][0]
    skin_joints = skin["joints"]
    jnames = [nodes[ji].get("name", f"j{ji}") for ji in skin_joints]
    locals_, worlds, parents = _node_mats(nodes)

    # Read reference landmarks (from `ref_glb` if morphing a standalone garment onto a morphed mannequin!)
    if ref_glb is not None:
        rg, rraw = _load_glb(ref_glb)
        rnodes = rg["nodes"]
        rskin = rg["skins"][0]
        _, rworlds, _ = _node_mats(rnodes)
        lm_src = (rnodes, rworlds, rskin["joints"], rg, rraw)
    else:
        lm_src = (nodes, worlds, skin_joints, g, raw_b)

    ln, lw, lsj, lg, lb = lm_src
    landmarks = {
        "hips": _find_joint_pos(ln, lw, lsj, ["hips", "pelvis"]),
        "chest": _find_joint_pos(ln, lw, lsj, ["chest", "spine_03", "spine_02", "spine"]),
        "neck": _find_joint_pos(ln, lw, lsj, ["neck", "neck_01"]),
        "head": _find_joint_pos(ln, lw, lsj, ["head", "Head"]),
        "ankle": _find_joint_pos(ln, lw, lsj, ["footL", "foot_l", "footR", "foot_r"]),
        "handL": _find_joint_pos(ln, lw, lsj, ["handL", "hand_l"]),
        "handR": _find_joint_pos(ln, lw, lsj, ["handR", "hand_r"]),
        "footL": _find_joint_pos(ln, lw, lsj, ["footL", "foot_l"]),
        "footR": _find_joint_pos(ln, lw, lsj, ["footR", "foot_r"]),
    }
    assert landmarks["hips"] is not None and landmarks["head"] is not None and landmarks["neck"] is not None and landmarks["ankle"] is not None
    if landmarks["chest"] is None:
        landmarks["chest"] = 0.5 * (landmarks["hips"] + landmarks["neck"])

    # Global Y span from reference/source POSITION accessors
    y_min, y_max = 1e9, -1e9
    for m in lg["meshes"]:
        if "phone" in m["name"].lower() or m["name"] == "Card":
            continue
        for pr in m["primitives"]:
            a = lg["accessors"][pr["attributes"]["POSITION"]]
            if "min" in a and "max" in a:
                y_min = min(y_min, float(a["min"][1]))
                y_max = max(y_max, float(a["max"][1]))

    deform, _ = _make_deformer(landmarks, y_min, y_max, tall, heavy, broad, age)

    # Helper to read/write accessor arrays directly (preserving exact layout/bytes!)
    def read_acc(idx: int) -> np.ndarray:
        a = g["accessors"][idx]
        v = g["bufferViews"][a["bufferView"]]
        dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a["componentType"]]
        nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
        off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(buf, dtype=dt, count=a["count"] * nc, offset=off).reshape(a["count"], nc).copy()

    def append_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int | None = None, minmax: bool = False) -> int:
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        raw = arr.tobytes()
        buf.extend(raw)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        bvi = len(g["bufferViews"])
        g["bufferViews"].append(bv)
        acc = {"bufferView": bvi, "componentType": comp_type, "count": int(arr.shape[0]), "type": acc_type}
        if minmax:
            acc["min"] = [float(x) for x in arr.min(axis=0)]
            acc["max"] = [float(x) for x in arr.max(axis=0)]
        ai = len(g["accessors"])
        g["accessors"].append(acc)
        return ai

    # Deform every skinned mesh primitive's POSITIONs (unskinned nodes parented to `Head`, like `hat`,
    # move automatically with the parent joint's updated translation — NEVER double-shift them!)
    new_y_min = 1e9
    unskinned_meshes = {nd["mesh"] for nd in nodes if "mesh" in nd and "skin" not in nd}
    for mi, m in enumerate(g["meshes"]):
        if m["name"] == "Card" or mi in unskinned_meshes:
            continue
        is_eye = m["name"].startswith("eye-")
        is_hat = m["name"].lower() in ("hat", "hair-cards")
        for pr in m["primitives"]:
            attrs = pr["attributes"]
            if "POSITION" not in attrs:
                continue
            pos = read_acc(attrs["POSITION"]).astype(np.float64)
            if is_eye or is_hat:
                rz = np.ones(len(pos), dtype=np.int32)
            elif "JOINTS_0" in attrs and "WEIGHTS_0" in attrs:
                j_arr = read_acc(attrs["JOINTS_0"]).astype(np.int32)
                w_arr = read_acc(attrs["WEIGHTS_0"]).astype(np.float64)
                if g["accessors"][attrs["WEIGHTS_0"]]["componentType"] == 5121:
                    w_arr /= 255.0
                rz = _rigid_zone_for_joints(jnames, j_arr, w_arr)
            else:
                rz = None
            pos_new = deform(pos, rz).astype(np.float32)
            if not is_eye and "phone" not in m["name"].lower():
                new_y_min = min(new_y_min, float(pos_new[:, 1].min()))
            attrs["POSITION"] = append_acc(pos_new, 5126, "VEC3", 34962, minmax=True)

    # Shift skeleton joints cleanly through the exact same `deform()` + recompute local translations & IBMs!
    joint_rz_map = np.zeros(len(skin_joints), dtype=np.int32)
    for si, nm in enumerate(jnames):
        lo = nm.lower()
        if lo.startswith("head") or lo.startswith("face_"):
            joint_rz_map[si] = 1
        elif ("hand" in lo or "index" in lo or "middle" in lo or "ring" in lo or "pinky" in lo or "thumb" in lo or "finger" in lo):
            joint_rz_map[si] = 2 if (lo.endswith("_l") or lo.endswith("l")) else (3 if (lo.endswith("_r") or lo.endswith("r")) else 0)
        elif "foot" in lo or "ball" in lo or "toe" in lo:
            joint_rz_map[si] = 4 if (lo.endswith("_l") or lo.endswith("l")) else (5 if (lo.endswith("_r") or lo.endswith("r")) else 0)

    new_worlds = [m.copy() for m in worlds]
    j_orig_pos = np.asarray([worlds[ji][:3, 3] for ji in skin_joints], dtype=np.float64)
    j_new_pos = deform(j_orig_pos, joint_rz_map)
    for si, ji in enumerate(skin_joints):
        if jnames[si].lower() == "root":
            continue
        new_worlds[ji][:3, 3] = j_new_pos[si]

    # Recompute local node translations for each moved joint from its parent's new world matrix
    for si, ji in enumerate(skin_joints):
        if jnames[si].lower() == "root":
            continue
        pi = parents[ji]
        if pi >= 0:
            pl = np.linalg.inv(new_worlds[pi]) @ new_worlds[ji]
            t_local = pl[:3, 3]
        else:
            t_local = new_worlds[ji][:3, 3]
        nd = nodes[ji]
        nd.pop("matrix", None)
        nd["translation"] = [float(t_local[0]), float(t_local[1]), float(t_local[2])]

    # Recompute exact inverseBindMatrices preserving any existing bind-pose rotation/offset
    # (critical for `ours.py` rigs where `upperArmL`/`R` store the arms-hanging rotation in IBM!)
    old_ibm = read_acc(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
    new_ibm = old_ibm.copy()
    for si, ji in enumerate(skin_joints):
        if jnames[si].lower() == "root":
            continue
        delta = np.eye(4, dtype=np.float64)
        delta[:3, 3] = j_new_pos[si] - j_orig_pos[si]
        new_ibm[si] = old_ibm[si] @ np.linalg.inv(delta)
    # Preserve column-major layout expected by glTF 2.0
    skin["inverseBindMatrices"] = append_acc(new_ibm.transpose(0, 2, 1).astype(np.float32).reshape(-1, 16), 5126, "MAT4")

    # Update animation translation tracks:
    # 1. Replace bone-length translation channels on non-root/non-hip moved joints with their new local offsets
    #    (prevents baked raw-rig clips like dock-worker `Walk` from snapping morphed leg/spine bones back!).
    # 2. Scale `root` / `hips` / `pelvis` `translation.y` by the legs' new length ratio (`leg_ratio`).
    hip_name = "hips" if "hips" in jnames else "pelvis"
    hip_si = jnames.index(hip_name)
    hip_node = skin_joints[hip_si]
    root_node = skin_joints[jnames.index("root")] if "root" in jnames else -1
    orig_leg = max(1e-4, float(landmarks["hips"][1] - landmarks["ankle"][1]))
    new_leg = max(1e-4, float(j_new_pos[hip_si, 1] - (j_new_pos[jnames.index("footL"), 1] if "footL" in jnames else j_new_pos[jnames.index("foot_l"), 1])))
    leg_ratio = new_leg / orig_leg
    joint_node_to_si = {ji: si for si, ji in enumerate(skin_joints)}

    for anim in g.get("animations", []):
        for ch in anim.get("channels", []):
            tgt = ch.get("target", {})
            if tgt.get("path") != "translation":
                continue
            ni = tgt.get("node")
            samp = anim["samplers"][ch["sampler"]]
            vals = read_acc(samp["output"]).astype(np.float32)
            if ni == root_node:
                vals[:, 1] *= leg_ratio
                samp["output"] = append_acc(vals, 5126, "VEC3")
            elif ni == hip_node:
                # For raw rigs where pelvis stores rest-relative bob around 0, shift/scale cleanly
                if abs(float(vals[:, 1].mean())) < 0.08:
                    vals[:, 1] *= leg_ratio
                else:
                    vals[:, 1] *= leg_ratio
                samp["output"] = append_acc(vals, 5126, "VEC3")
            elif ni in joint_node_to_si:
                # Constant offset tracks baked per bone (e.g. dock-worker `Walk`)
                ptp = float(np.ptp(vals, axis=0).max())
                if ptp < 1e-4 and "translation" in nodes[ni]:
                    nt = np.asarray(nodes[ni]["translation"], dtype=np.float32)
                    vals[:] = nt[None, :]
                    samp["output"] = append_acc(vals, 5126, "VEC3")

    # Save first, then ground Idle/Walk clips against the actual skinned sole height (`soles.py` math!)
    _save_glb(out_path, g, buf)
    _ground_clips(out_path, ("Idle", "Idle_Loop", "Walk", "Walk_Loop"))
    g, raw_b = _load_glb(out_path)
    meta = {
        "in": str(in_path.name), "out": str(out_path.name),
        "tall": tall, "heavy": heavy, "broad": broad, "age": age,
        "heightM": round(float(deform(np.array([[0, y_max, 0]]))[0, 1] - new_y_min), 3),
        "hipScaleY": round(leg_ratio, 4),
        "bytes": out_path.stat().st_size,
    }
    print(f"Morphed {in_path.name} -> {out_path.name}  tall={tall} heavy={heavy} broad={broad} age={age}  height≈{meta['heightM']}m  {meta['bytes']/1e3:.0f} KB")
    return meta


def _quat_mat(q: np.ndarray) -> np.ndarray:
    x, y, z, w = q / max(1e-12, float(np.linalg.norm(q)))
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float64)


def _ground_clips(path: Path, clip_names: tuple[str, ...]) -> None:
    """Shift each clip's root/pelvis vertical translation so the lowest skinned sole
    sits cleanly on y = 0.000 m across 13 evenly spaced frames (matching `soles.py`).
    """
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from glb import Glb

    m = Glb(str(path))
    g = m.g
    nodes = g["nodes"]
    up = {c: i for i, nd in enumerate(nodes) for c in nd.get("children", [])}
    skin = g["skins"][0]
    joints = skin["joints"]
    jnames = [nodes[ji].get("name", "").lower() for ji in joints]
    ibms = m.acc(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)

    verts, j_arrs, w_arrs = [], [], []
    for mesh in g["meshes"]:
        if "phone" in mesh.get("name", "").lower() or mesh.get("name") == "Card" or mesh.get("name", "").startswith("eye-"):
            continue
        for pr in mesh["primitives"]:
            at = pr["attributes"]
            if "JOINTS_0" not in at or "WEIGHTS_0" not in at:
                continue
            p = m.acc(at["POSITION"])
            # Sample lowest vertices (y < 0.25) so grounding is fast & exact
            low = p[:, 1] < 0.28
            if not low.any():
                continue
            verts.append(np.c_[p[low], np.ones(int(low.sum()))])
            j_arrs.append(m.acc(at["JOINTS_0"])[low].astype(int))
            w = m.acc(at["WEIGHTS_0"])[low].astype(np.float64)
            w /= np.maximum(w.sum(1, keepdims=True), 1e-8)
            w_arrs.append(w)
    if not verts:
        return
    V = np.vstack(verts)
    J = np.vstack(j_arrs)
    W = np.vstack(w_arrs)

    root_ni = joints[jnames.index("root")] if "root" in jnames else -1
    hip_ni = joints[jnames.index("hips")] if "hips" in jnames else (joints[jnames.index("pelvis")] if "pelvis" in jnames else -1)

    g_raw, raw_b = _load_glb(path)
    buf = bytearray(raw_b)
    changed = False

    for anim in g.get("animations", []):
        if anim["name"] not in clip_names:
            continue
        key_tracks = {}
        trans_ch = {}
        for ch in anim["channels"]:
            ni, pth = ch["target"]["node"], ch["target"]["path"]
            samp = anim["samplers"][ch["sampler"]]
            tx = m.acc(samp["input"])[:, 0]
            ty = m.acc(samp["output"])
            key_tracks[(ni, pth)] = (tx, ty)
            if pth == "translation":
                trans_ch[ni] = ch
        if not key_tracks:
            continue
        end = max(float(tx[-1]) for tx, _ in key_tracks.values())
        mins = []
        for t in np.linspace(0.0, end, 13):
            cache = {}
            def world(i: int) -> np.ndarray:
                if i in cache:
                    return cache[i]
                nd = nodes[i]
                L = np.eye(4, dtype=np.float64)
                def at(pth: str, default):
                    if (i, pth) not in key_tracks:
                        return np.asarray(default, dtype=np.float64)
                    tx, ty = key_tracks[(i, pth)]
                    q = np.array([np.interp(t, tx, ty[:, k]) for k in range(ty.shape[1])], dtype=np.float64)
                    return q / max(1e-12, float(np.linalg.norm(q))) if pth == "rotation" else q
                L[:3, :3] = _quat_mat(at("rotation", nd.get("rotation", [0, 0, 0, 1])))
                L[:3, 3] = at("translation", nd.get("translation", [0, 0, 0]))
                M = (world(up[i]) @ L) if i in up else L
                cache[i] = M
                return M
            S = np.array([world(i) for i in joints]) @ ibms
            y_vals = np.einsum("ni,nij,nj->n", W, S[J][:, :, 1], V)
            mins.append(float(y_vals.min()))
        # Shift so the lowest sole across the whole clip sits right on y = 0.000 m
        dy = -min(mins)
        if abs(dy) < 0.001:
            continue
        # Prefer root if animated, else hip/pelvis if animated, else root
        tgt_ni = root_ni if root_ni in trans_ch else (hip_ni if hip_ni in trans_ch else -1)
        if tgt_ni < 0:
            continue
        # Convert world +dy into parent's local frame (handles Z-up/rotated pelvis cleanly!)
        _, w_now, _ = _node_mats(nodes)
        p_rot = w_now[up[tgt_ni]][:3, :3] if tgt_ni in up else np.eye(3)
        local_delta = p_rot.T @ np.array([0.0, dy, 0.0], dtype=np.float64)
        ch = trans_ch[tgt_ni]
        a_raw = g_raw["animations"][g["animations"].index(anim)]
        s_idx = a_raw["channels"][anim["channels"].index(ch)]["sampler"]
        out_acc_idx = a_raw["samplers"][s_idx]["output"]
        oa = g_raw["accessors"][out_acc_idx]
        ov = g_raw["bufferViews"][oa["bufferView"]]
        off = ov.get("byteOffset", 0) + oa.get("byteOffset", 0)
        arr = np.frombuffer(buf, dtype=np.float32, count=oa["count"] * 3, offset=off).reshape(oa["count"], 3).copy()
        arr += local_delta.astype(np.float32)[None, :]
        buf[off:off + arr.nbytes] = arr.tobytes()
        changed = True
        print(f"    grounded {anim['name']:10s}: dy={dy*1000:+.1f} mm on {nodes[tgt_ni].get('name')}")
    if changed:
        _save_glb(path, g_raw, buf)


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    in_p, out_p = Path(sys.argv[1]), Path(sys.argv[2])
    kw = {"tall": 1.0, "heavy": 0.0, "broad": 0.0, "age": 0.0}
    ref = None
    for arg in sys.argv[3:]:
        k, v = arg.split("=", 1)
        if k == "ref":
            ref = Path(v)
        elif k in kw:
            kw[k] = float(v)
        else:
            sys.exit(f"Unknown param: {arg}")
    morph(in_p, out_p, ref_glb=ref, **kw)


if __name__ == "__main__":
    main()
