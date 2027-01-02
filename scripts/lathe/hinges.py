#!/usr/bin/env python3
"""
Job 401 · scripts/lathe/hinges.py — Reusable hinged/sliding rigid-prop GLB assembler.

Takes per-part triangle geometry dicts + a `parts.json` specification describing hierarchy, pivot,
axis, kind (`turn` or `slide`), range, and animation moves, and writes ONE clean glTF 2.0 `.glb`:
  - ONE shared PBR material (baseColor + normal + metallicRoughness ORM textures, maxTex <= 2048)
  - ONE vertex layout across every mesh: POSITION, NORMAL, TEXCOORD_0
  - ONE draw call for all static geometry (`body`) + AT MOST ONE draw call per moving part node
  - True physical pivot origin on every moving part node (so rotating/sliding never drifts or gaps)
  - Parent-child node hierarchy (e.g. `fork_carriage` rides inside `mast_inner`, `wheel_rl` inside `steer_rl`)
  - Named animation clips (`fork-up`, `mast-lift`, `wheels`, `steer`, `rudder`, `winch`, etc.)

Pure Python + numpy + Pillow (no bpy, no sudo).
"""
from __future__ import annotations

import io
import json
import math
import struct
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image


def quat_from_axis_angle(axis: tuple[float, float, float], angle_rad: float) -> list[float]:
    ax = np.asarray(axis, dtype=np.float64)
    n = np.linalg.norm(ax)
    if n < 1e-12:
        return [0.0, 0.0, 0.0, 1.0]
    ax /= n
    s = math.sin(angle_rad * 0.5)
    return [float(ax[0] * s), float(ax[1] * s), float(ax[2] * s), float(math.cos(angle_rad * 0.5))]


def encode_webp_or_jpeg(img_rgb: np.ndarray, max_dim: int = 2048, fmt: str = "WEBP", quality: int = 88) -> tuple[bytes, str]:
    im = Image.fromarray(np.clip(img_rgb, 0, 255).astype(np.uint8), mode="RGB")
    if max(im.width, im.height) > max_dim:
        im.thumbnail((max_dim, max_dim), Image.LANCZOS)
    bio = io.BytesIO()
    if fmt.upper() == "WEBP":
        im.save(bio, "WEBP", quality=quality, method=4)
        return bio.getvalue(), "image/webp"
    im.save(bio, "JPEG", quality=quality, subsampling=0)
    return bio.getvalue(), "image/jpeg"


class _BinWriter:
    def __init__(self) -> None:
        self.buf = bytearray()
        self.views: list[dict[str, Any]] = []
        self.accessors: list[dict[str, Any]] = []

    def add_bytes(self, data: bytes, target: int | None = None) -> int:
        pad = (-len(self.buf)) % 4
        if pad:
            self.buf.extend(b"\x00" * pad)
        off = len(self.buf)
        self.buf.extend(data)
        view: dict[str, Any] = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            view["target"] = target
        self.views.append(view)
        return len(self.views) - 1

    def add_accessor(
        self,
        arr: np.ndarray,
        component_type: int,
        acc_type: str,
        target: int | None = None,
        minmax: bool = False,
    ) -> int:
        arr = np.ascontiguousarray(arr)
        bv = self.add_bytes(arr.tobytes(), target=target)
        acc: dict[str, Any] = {
            "bufferView": bv,
            "componentType": component_type,
            "count": int(arr.shape[0]),
            "type": acc_type,
        }
        if minmax:
            if acc_type == "SCALAR":
                acc["min"] = [float(arr.min())]
                acc["max"] = [float(arr.max())]
            else:
                acc["min"] = [float(x) for x in arr.min(axis=0)]
                acc["max"] = [float(x) for x in arr.max(axis=0)]
        self.accessors.append(acc)
        return len(self.accessors) - 1


def build_hinged_glb(
    part_meshes: dict[str, dict[str, np.ndarray]],
    parts_spec: dict[str, Any],
    albedo_rgb: np.ndarray,
    normal_rgb: np.ndarray,
    orm_rgb: np.ndarray,
    out_glb: str | Path,
    *,
    max_tex: int = 2048,
    img_fmt: str = "JPEG",
) -> dict[str, Any]:
    """
    `part_meshes`: mapping `part_name -> {"pos": (N,3) f32, "nor": (N,3) f32, "uv": (N,2) f32, "idx": (M,) u32}`
    `parts_spec`:
      {
        "parts": {
          "part_name": {
            "parent": "body" | other_part_name,
            "pivot": [x, y, z],         # world-space hinge/slide origin in metres
            "axis": [ax, ay, az],       # unit axis in local space
            "kind": "turn" | "slide",
            "range": [v0, v1],          # degrees for `turn`, metres for `slide`
          }, ...
        },
        "moves": {
          "move_name": {
            "duration": 2.4,
            "tracks": [
              { "part": "part_name", "values": [[t_frac, value], ...] }
            ]
          }, ...
        }
      }
    """
    w = _BinWriter()

    alb_b, alb_mime = encode_webp_or_jpeg(albedo_rgb, max_tex, img_fmt, 90)
    nrm_b, nrm_mime = encode_webp_or_jpeg(normal_rgb, max_tex, img_fmt, 88)
    orm_b, orm_mime = encode_webp_or_jpeg(orm_rgb, max_tex, img_fmt, 86)

    bv_alb = w.add_bytes(alb_b)
    bv_nrm = w.add_bytes(nrm_b)
    bv_orm = w.add_bytes(orm_b)

    images = [
        {"bufferView": bv_alb, "mimeType": alb_mime},
        {"bufferView": bv_nrm, "mimeType": nrm_mime},
        {"bufferView": bv_orm, "mimeType": orm_mime},
    ]
    samplers = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}]
    textures = [
        {"source": 0, "sampler": 0},
        {"source": 1, "sampler": 0},
        {"source": 2, "sampler": 0},
    ]
    materials = [
        {
            "name": "shared_prop_material",
            "doubleSided": False,
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
                "metallicRoughnessTexture": {"index": 2},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": 1, "scale": 1.0},
            "occlusionTexture": {"index": 2, "strength": 0.65},
        }
    ]

    spec_parts: dict[str, dict[str, Any]] = parts_spec.get("parts", {})
    nodes: list[dict[str, Any]] = []
    meshes: list[dict[str, Any]] = []
    node_idx: dict[str, int] = {}
    pivots: dict[str, np.ndarray] = {"body": np.zeros(3, dtype=np.float64)}
    children_map: dict[str, list[str]] = {"body": []}

    for name, cfg in spec_parts.items():
        pivots[name] = np.asarray(cfg.get("pivot", [0.0, 0.0, 0.0]), dtype=np.float64)
        children_map.setdefault(name, [])

    # Create body (root static node) + one node per declared part (even empty carrier nodes like `steer_rl`!)
    ordered_names = ["body"] + list(spec_parts.keys())
    total_tris = 0
    for name in ordered_names:
        parent = "body" if name == "body" else spec_parts[name].get("parent", "body")
        local_t = pivots[name] - pivots.get(parent, np.zeros(3))
        node: dict[str, Any] = {"name": name}
        if np.linalg.norm(local_t) > 1e-9:
            node["translation"] = [float(x) for x in local_t]

        geo = part_meshes.get(name)
        if geo is not None and geo["idx"].size > 0:
            # Shift vertices into node's hinge-centered local space!
            pos = (geo["pos"].astype(np.float64) - pivots[name][None, :]).astype(np.float32)
            nor = geo["nor"].astype(np.float32)
            uv = geo["uv"].astype(np.float32)
            idx = geo["idx"].astype(np.uint32).reshape(-1)
            n_len = np.linalg.norm(nor, axis=1, keepdims=True)
            nor = np.where(n_len > 1e-8, nor / np.maximum(n_len, 1e-8), np.array([[0.0, 1.0, 0.0]], dtype=np.float32))
            acc_p = w.add_accessor(pos, 5126, "VEC3", target=34962, minmax=True)
            acc_n = w.add_accessor(nor, 5126, "VEC3", target=34962)
            acc_u = w.add_accessor(uv, 5126, "VEC2", target=34962)
            if idx.max() < 65535:
                acc_i = w.add_accessor(idx.astype(np.uint16), 5123, "SCALAR", target=34963)
            else:
                acc_i = w.add_accessor(idx, 5125, "SCALAR", target=34963)
            meshes.append({
                "name": f"{name}_mesh",
                "primitives": [{
                    "attributes": {"POSITION": acc_p, "NORMAL": acc_n, "TEXCOORD_0": acc_u},
                    "indices": acc_i,
                    "material": 0,
                }],
            })
            node["mesh"] = len(meshes) - 1
            total_tris += int(idx.size // 3)

        node_idx[name] = len(nodes)
        nodes.append(node)
        if name != "body":
            children_map.setdefault(parent, []).append(name)

    for parent_name, kids in children_map.items():
        if kids and parent_name in node_idx:
            nodes[node_idx[parent_name]]["children"] = [node_idx[k] for k in kids]

    # Build glTF animations for every move in parts_spec["moves"]
    animations: list[dict[str, Any]] = []
    for move_name, move_cfg in parts_spec.get("moves", {}).items():
        dur = float(move_cfg.get("duration", 2.0))
        samplers_a: list[dict[str, Any]] = []
        channels: list[dict[str, Any]] = []
        for tr in move_cfg.get("tracks", []):
            pname = tr["part"]
            if pname not in spec_parts:
                raise KeyError(f"Move {move_name} references unknown part {pname}")
            pcfg = spec_parts[pname]
            parent = pcfg.get("parent", "body")
            base_t = pivots[pname] - pivots.get(parent, np.zeros(3))
            axis = np.asarray(pcfg.get("axis", [0.0, 1.0, 0.0]), dtype=np.float64)
            axis_len = np.linalg.norm(axis)
            axis = axis / axis_len if axis_len > 1e-12 else np.array([0.0, 1.0, 0.0])
            kind = pcfg["kind"]

            pts = tr["values"]
            times = np.asarray([float(p[0]) * dur for p in pts], dtype=np.float32)
            acc_t = w.add_accessor(times, 5126, "SCALAR", minmax=True)
            if kind == "turn":
                quats = np.asarray([quat_from_axis_angle(tuple(axis), math.radians(float(p[1]))) for p in pts], dtype=np.float32)
                acc_v = w.add_accessor(quats, 5126, "VEC4")
                path = "rotation"
            elif kind == "slide":
                vecs = np.asarray([base_t + axis * float(p[1]) for p in pts], dtype=np.float32)
                acc_v = w.add_accessor(vecs, 5126, "VEC3")
                path = "translation"
            else:
                raise ValueError(f"Unknown part kind: {kind}")
            samplers_a.append({"input": acc_t, "interpolation": "LINEAR", "output": acc_v})
            channels.append({"sampler": len(samplers_a) - 1, "target": {"node": node_idx[pname], "path": path}})
        if channels:
            animations.append({"name": move_name, "samplers": samplers_a, "channels": channels})

    # Pad BIN to 4 bytes
    end_pad = (-len(w.buf)) % 4
    if end_pad:
        w.buf.extend(b"\x00" * end_pad)

    gltf: dict[str, Any] = {
        "asset": {"version": "2.0", "generator": "fresnel-lathe-hinges"},
        "scene": 0,
        "scenes": [{"nodes": [node_idx["body"]]}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "textures": textures,
        "samplers": samplers,
        "images": images,
        "bufferViews": w.views,
        "accessors": w.accessors,
        "buffers": [{"byteLength": len(w.buf)}],
    }
    if animations:
        gltf["animations"] = animations

    j_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    j_pad = (-len(j_bytes)) % 4
    if j_pad:
        j_bytes += b" " * j_pad

    total = 12 + 8 + len(j_bytes) + 8 + len(w.buf)
    header = struct.pack("<IIIII", 0x46546C67, 2, total, len(j_bytes), 0x4E4F534A)
    bin_hdr = struct.pack("<II", len(w.buf), 0x004E4942)
    out_p = Path(out_glb)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    out_p.write_bytes(header + j_bytes + bin_hdr + bytes(w.buf))

    return {
        "path": str(out_p),
        "bytes": total,
        "mb": round(total / (1024 * 1024), 3),
        "tris": total_tris,
        "draws": len(meshes),
        "parts": list(spec_parts.keys()),
        "moves": [a["name"] for a in animations],
    }


def _read_glb(path: str | Path) -> tuple[dict[str, Any], bytes]:
    raw = Path(path).read_bytes()
    magic, ver, _ = struct.unpack_from("<III", raw, 0)
    if magic != 0x46546C67 or ver != 2:
        raise ValueError(f"Not a glTF 2.0 binary: {path}")
    jlen, jtype = struct.unpack_from("<II", raw, 12)
    if jtype != 0x4E4F534A:
        raise ValueError(f"Missing JSON chunk in {path}")
    g = json.loads(raw[20:20 + jlen].decode("utf-8"))
    blen, btype = struct.unpack_from("<II", raw, 20 + jlen)
    if btype != 0x004E4942:
        raise ValueError(f"Missing BIN chunk in {path}")
    return g, raw[28 + jlen:28 + jlen + blen]


def _read_acc(g: dict[str, Any], blob: bytes, idx: int) -> np.ndarray:
    a = g["accessors"][idx]
    bv = g["bufferViews"][a["bufferView"]]
    dt = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a["componentType"]]
    nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    item = np.dtype(dt).itemsize
    stride = bv.get("byteStride") or (item * nc)
    base = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    out = np.empty((a["count"], nc), dtype=dt)
    for k in range(a["count"]):
        off = base + k * stride
        out[k] = np.frombuffer(blob, dtype=dt, count=nc, offset=off)
    return out.astype(np.float32) if a["componentType"] == 5126 else out


def split_prop_glb(
    src_glb: str | Path,
    prop_json: str | Path,
    parts_json: str | Path,
    out_glb: str | Path,
    *,
    max_tex: int = 2048,
) -> dict[str, Any]:
    """
    Re-packs an existing single-material Bloodlathe prop GLB into hinged part nodes using `"part"`
    tags in `prop.json` (matched by each piece's axis-aligned box center/bounds) and `parts.json`.
    """
    g, blob = _read_glb(src_glb)
    prop = json.loads(Path(prop_json).read_text(encoding="utf-8"))
    parts_spec = json.loads(Path(parts_json).read_text(encoding="utf-8"))

    # Collect tagged piece boxes from prop.json
    boxes: list[tuple[np.ndarray, np.ndarray, str]] = []
    for piece in prop.get("pieces", []):
        pname = piece.get("part")
        if not pname or pname not in parts_spec.get("parts", {}):
            continue
        at = piece.get("at") or piece.get("center") or [0.0, 0.0, 0.0]
        sz = piece.get("size") or [0.1, 0.1, 0.1]
        c = np.asarray(at, dtype=np.float32)
        h = np.asarray(sz, dtype=np.float32) * 0.5 + 0.02
        boxes.append((c - h, c + h, pname))

    # Extract embedded PBR textures from material 0
    mat = g["materials"][0]
    def _img_arr(tex_info: dict[str, Any], fallback: np.ndarray) -> np.ndarray:
        if not tex_info:
            return fallback
        src_i = g["textures"][tex_info["index"]]["source"]
        bv = g["bufferViews"][g["images"][src_i]["bufferView"]]
        raw = blob[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
        return np.asarray(Image.open(io.BytesIO(raw)).convert("RGB"), dtype=np.float32)

    alb = _img_arr(mat.get("pbrMetallicRoughness", {}).get("baseColorTexture"), np.full((64, 64, 3), 180.0, np.float32))
    nrm = _img_arr(mat.get("normalTexture"), np.full((64, 64, 3), [128.0, 128.0, 255.0], np.float32))
    orm = _img_arr(mat.get("pbrMetallicRoughness", {}).get("metallicRoughnessTexture"), np.full((64, 64, 3), [255.0, 180.0, 0.0], np.float32))

    # Bucket triangles by piece `"part"` (or `"body"` if unmatched)
    buckets: dict[str, dict[str, list]] = {}
    def _append_tri(pname: str, p3: np.ndarray, n3: np.ndarray, u2: np.ndarray) -> None:
        b = buckets.setdefault(pname, {"pos": [], "nor": [], "uv": [], "idx": []})
        base = len(b["pos"])
        b["pos"].extend(p3.tolist())
        b["nor"].extend(n3.tolist())
        b["uv"].extend(u2.tolist())
        b["idx"].extend([base, base + 1, base + 2])

    for mesh in g.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim["attributes"]
            pos = _read_acc(g, blob, attrs["POSITION"])
            nor = _read_acc(g, blob, attrs["NORMAL"]) if "NORMAL" in attrs else np.tile([0.0, 1.0, 0.0], (len(pos), 1)).astype(np.float32)
            uv = _read_acc(g, blob, attrs["TEXCOORD_0"]) if "TEXCOORD_0" in attrs else np.zeros((len(pos), 2), dtype=np.float32)
            idx = _read_acc(g, blob, prim["indices"]).reshape(-1).astype(np.int64)
            for t in range(0, len(idx), 3):
                ids = idx[t:t + 3]
                ctr = pos[ids].mean(axis=0)
                owner = "body"
                for lo, hi, pname in boxes:
                    if np.all(ctr >= lo) and np.all(ctr <= hi):
                        owner = pname
                        break
                _append_tri(owner, pos[ids], nor[ids], uv[ids])

    part_meshes = {
        k: {
            "pos": np.asarray(v["pos"], dtype=np.float32),
            "nor": np.asarray(v["nor"], dtype=np.float32),
            "uv": np.asarray(v["uv"], dtype=np.float32),
            "idx": np.asarray(v["idx"], dtype=np.uint32),
        }
        for k, v in buckets.items()
    }
    return build_hinged_glb(part_meshes, parts_spec, alb, nrm, orm, out_glb, max_tex=max_tex, img_fmt="JPEG")


if __name__ == "__main__":
    import sys as _sys
    if len(_sys.argv) != 5:
        _sys.exit("Usage: python3 hinges.py prop.glb prop.json parts.json out.glb")
    print(json.dumps(split_prop_glb(_sys.argv[1], _sys.argv[2], _sys.argv[3], _sys.argv[4]), indent=2))
