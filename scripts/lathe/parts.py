#!/usr/bin/env python3
"""
Job 419 · scripts/lathe/parts.py — Declarative parametric prop builder driven by `prop.json`.

Supports:
  - `lathe`        : revolved profile with optional twist & helical pleats
  - `hollow_lathe` : solid-walled hollow shell (outer profile + rounded rim + inner cavity)
  - `tube`         : swept circular/oval tube along a 3D polyline
  - `band`         : swept rounded-rectangular strap/flat-bar along a 3D polyline
  - `rounded_box`  : subdivided rounded-edge box
  - `box`          : oriented flat-shaded box

Material policy:
  - Primary opaque PBR atlas material (baseColor + metallicRoughness ORM + OpenGL green-up normal).
  - Optional SINGLE second material: `glass` (`alphaMode: "BLEND"`, low roughness, double-sided).
    No other second material is allowed.
  - Vertex layout across every primitive: POSITION, NORMAL, TEXCOORD_0.
  - Packed as WebP through `scripts/lathe/pack.py` (max 1024px).

Pure Python + numpy + Pillow (zero bpy, zero sudo).
"""
from __future__ import annotations

import io
import json
import math
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from things import Atlas, MeshBuilder, fbm, value_noise  # noqa: E402


# ---------------------------------------------------------------------------
# Color sampling & procedural swatch painter
# ---------------------------------------------------------------------------

def sample_drawing_palette(image_path: Path) -> np.ndarray:
    """Return median foreground RGB (excluding blue chroma backdrop) as float32[3]."""
    im = np.asarray(Image.open(image_path).convert("RGB"))
    bg = (im[..., 2].astype(np.int32) - np.maximum(im[..., 0], im[..., 1]).astype(np.int32)) > 40
    fg = im[~bg]
    if len(fg) < 64:
        return np.array([140.0, 140.0, 140.0], dtype=np.float32)
    return np.median(fg, axis=0).astype(np.float32)


def paint_swatch(
    atlas: Atlas,
    rect: tuple[int, int, int, int],
    spec: dict[str, Any],
    fallback_rgb: np.ndarray,
    seed: int,
) -> tuple[float, float, float, float]:
    w, h = rect[2] - rect[0], rect[3] - rect[1]
    kind = spec.get("kind", "solid")
    base = np.asarray(spec.get("color", fallback_rgb), dtype=np.float32)
    rough = float(spec.get("rough", 0.45))
    metal = float(spec.get("metal", 0.0))
    height: np.ndarray | None = None
    n_strength = float(spec.get("normal_strength", 1.4))

    if kind == "solid":
        alb = base
        r_map: float | np.ndarray = rough
        m_map: float | np.ndarray = metal
    elif kind == "enamel":
        n1 = fbm(w, h, 8, 8, 3, seed=seed)
        flecks = (value_noise(w, h, max(16, w // 8), max(16, h // 8), seed + 7) > 0.968).astype(np.float32)
        alb = base[None, None, :] * (0.92 + 0.12 * n1[..., None])
        alb = alb * (1.0 - flecks[..., None] * 0.32) + np.array([110, 102, 92])[None, None, :] * (flecks[..., None] * 0.32)
        r_map = np.clip(rough + flecks * 0.16, 0.14, 0.72)
        m_map = metal
        height = n1 * 0.12 + flecks * 0.08
    elif kind == "painted_metal":
        n1 = fbm(w, h, 8, 8, 4, seed=seed)
        n2 = fbm(w, h, 24, 24, 3, seed=seed + 5)
        yy = np.minimum(np.arange(h), h - 1 - np.arange(h))[:, None] / float(h)
        xx = np.minimum(np.arange(w), w - 1 - np.arange(w))[None, :] / float(w)
        edge = np.clip((0.06 - np.minimum(xx, yy)) / 0.06, 0, 1) * np.clip((n2 - 0.40) * 2.5, 0, 1)
        alb = base[None, None, :] * (0.84 + 0.24 * n1[..., None])
        alb = alb * (1.0 - edge[..., None]) + np.array([162, 160, 154])[None, None, :] * edge[..., None]
        r_map = np.clip(rough + (n2 - 0.5) * 0.14, 0.18, 0.78)
        m_map = np.clip(metal + edge * 0.85, 0.0, 0.92)
        height = n2 * 0.18 - edge * 0.24
    elif kind == "brushed_metal":
        ns = fbm(w, h, max(8, w // 16), 4, 2, seed=seed)
        alb = base[None, None, :] * (0.88 + 0.22 * ns[..., None])
        r_map = np.clip(rough + (ns - 0.5) * 0.08, 0.14, 0.65)
        m_map = float(spec.get("metal", 0.90))
        height = ns * 0.16
    elif kind == "wood":
        nw = fbm(w, h, 6, 28, 4, seed=seed)
        grain = 0.5 + 0.5 * np.sin((np.linspace(0, 10, w)[None, :] + nw * 2.2) * 2.0 * math.pi)
        alb = base[None, None, :] * (0.76 + 0.34 * grain[..., None])
        r_map = rough
        m_map = 0.0
        height = grain * 0.26
    elif kind == "cork":
        nc = fbm(w, h, 24, 24, 3, seed=seed)
        pits = (value_noise(w, h, max(24, w // 6), max(24, h // 6), seed + 13) > 0.78).astype(np.float32)
        alb = base[None, None, :] * (0.84 + 0.26 * nc[..., None]) - pits[..., None] * 38.0
        r_map = 0.90
        m_map = 0.0
        height = nc * 0.30 - pits * 0.65
        n_strength = float(spec.get("normal_strength", 2.4))
    elif kind == "label":
        np_ = fbm(w, h, 16, 16, 3, seed=seed)
        alb = base[None, None, :] * (0.94 + 0.08 * np_[..., None])
        # Clean printed border + simple typographic bars (zero external font/image dependency)
        b = max(4, min(w, h) // 18)
        ink = np.asarray(spec.get("ink", [42, 62, 46]), dtype=np.float32)
        gold = np.asarray(spec.get("accent", [168, 134, 62]), dtype=np.float32)
        alb[b:b + 3, b:-b] = gold
        alb[-b - 3:-b, b:-b] = gold
        alb[b:-b, b:b + 3] = gold
        alb[b:-b, -b - 3:-b] = gold
        alb[int(h * 0.30):int(h * 0.36), int(w * 0.16):int(w * 0.84)] = ink
        alb[int(h * 0.45):int(h * 0.56), int(w * 0.24):int(w * 0.76)] = ink
        alb[int(h * 0.66):int(h * 0.70), int(w * 0.30):int(w * 0.70)] = gold
        alb = np.roll(alb, w // 2, axis=1)  # place printed front at ang=0 (+Z) when wrapped on lathe
        r_map = 0.76
        m_map = 0.0
        height = np_ * 0.14
    elif kind == "woven":
        u = np.arange(w, dtype=np.float32)[None, :]
        v = np.arange(h, dtype=np.float32)[:, None]
        wv = 0.5 + 0.25 * np.sin(u * 1.4) + 0.25 * np.sin(v * 1.4)
        nf = fbm(w, h, 16, 16, 3, seed=seed)
        alb = base[None, None, :] * (0.88 + 0.18 * nf[..., None]) + (wv[..., None] - 0.5) * 8.0
        r_map = rough
        m_map = 0.0
        height = nf * 0.20 + wv * 0.18
    elif kind == "rubber":
        nr = fbm(w, h, 24, 24, 2, seed=seed)
        ribs = 0.5 + 0.5 * np.sin(np.linspace(0, 1, h, dtype=np.float32)[:, None] * 12.0 * 2.0 * math.pi) if spec.get("ribbed") else 0.0
        alb = base[None, None, :] + (nr[..., None] - 0.5) * 14.0 + ribs * 12.0
        r_map = float(spec.get("rough", 0.86))
        m_map = 0.0
        height = nr * 0.25 + (ribs * 0.75 if spec.get("ribbed") else 0.0)
    elif kind == "tortoiseshell":
        n1 = fbm(w, h, 7, 7, 4, seed=seed)
        n2 = fbm(w, h, 14, 14, 3, seed=seed + 9)
        amber = np.clip((n1 * 0.68 + n2 * 0.32 - 0.44) * 3.8, 0.0, 1.0)
        alb = np.array([34, 16, 8], dtype=np.float32)[None, None, :] * (1.0 - amber[..., None]) + base[None, None, :] * amber[..., None]
        r_map = float(spec.get("rough", 0.16))
        m_map = 0.0
        height = n2 * 0.06
    else:
        raise ValueError(f"Unknown swatch kind: {kind}")

    return atlas.paint(rect, np.clip(alb, 0, 255), r_map, m_map, height, n_strength)


def pack_atlas_rects(names: list[str], size: int) -> dict[str, tuple[int, int, int, int]]:
    """Pack N swatch tiles into a clean power-of-two grid inside `size x size`."""
    n = max(len(names), 1)
    cols = math.ceil(math.sqrt(n))
    rows = math.ceil(n / cols)
    cw = size // cols
    ch = size // rows
    out = {}
    for i, nm in enumerate(names):
        r = i // cols
        c = i % cols
        out[nm] = (c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)
    return out


# ---------------------------------------------------------------------------
# Hollow-lathe helper (outer wall + rounded rim + inner cavity)
# ---------------------------------------------------------------------------

def add_hollow_lathe(
    mb: MeshBuilder,
    outer_ry: list[tuple[float, float]],
    wall: float,
    bottom_thick: float,
    segs: int,
    uv_outer: tuple[float, float, float, float],
    uv_inner: tuple[float, float, float, float],
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
    scale_xz: tuple[float, float] = (1.0, 1.0),
    punt: float = 0.0,
) -> None:
    """Build a solid-walled hollow revolved shape with guaranteed outward normals."""
    # Outer wall (bottom -> top)
    mb.add_lathe(outer_ry, segs, uv_outer, center=center, scale_xz=scale_xz, cap_bottom=(outer_ry[0][0] > 1e-5))
    # Rounded rim lip connecting outer top to inner top
    r_top, y_top = outer_ry[-1]
    r_in_top = max(0.002, r_top - wall)
    rim_mid_r = 0.5 * (r_top + r_in_top)
    rim_rad = 0.5 * wall
    rim_prof = [
        (r_top, y_top),
        (rim_mid_r + rim_rad * 0.7, y_top + rim_rad * 0.75),
        (rim_mid_r, y_top + rim_rad),
        (rim_mid_r - rim_rad * 0.7, y_top + rim_rad * 0.75),
        (r_in_top, y_top),
    ]
    mb.add_lathe(rim_prof, segs, uv_outer, center=center, scale_xz=scale_xz)
    # Inner cavity wall (top -> bottom -> center, reversed so normals point INTO cavity!)
    y_min = outer_ry[0][1]
    inner_ry: list[tuple[float, float]] = []
    for r, y in reversed(outer_ry):
        if y <= y_min + bottom_thick:
            continue
        inner_ry.append((max(0.001, r - wall), y))
    floor_y = y_min + bottom_thick
    last_r = inner_ry[-1][0] if inner_ry else max(0.002, outer_ry[0][0] - wall)
    inner_ry.append((last_r * 0.85, floor_y))
    inner_ry.append((0.0, floor_y + punt))
    # Note: reversed order top->bottom already faces inward!
    mb.add_lathe(inner_ry, segs, uv_inner, center=center, scale_xz=scale_xz, reverse=False)


# ---------------------------------------------------------------------------
# Declarative prop assembler + 1-or-2 material GLB writer
# ---------------------------------------------------------------------------

def _add_part(mb: MeshBuilder, p: dict[str, Any], uvs: dict[str, tuple[float, float, float, float]]) -> None:
    kind = p["type"]
    uv_r = uvs[p.get("swatch", next(iter(uvs)))] if uvs else (0.0, 0.0, 1.0, 1.0)
    center = tuple(p.get("center", [0.0, 0.0, 0.0]))
    if kind == "lathe":
        pleats = p.get("pleats")
        r_mod = None
        if pleats:
            cnt = float(pleats.get("count", 8))
            amp = float(pleats.get("amp", 0.08))
            r_mod = lambda a, v, y, _c=cnt, _a=amp: 1.0 + _a * math.cos(a * _c) * math.sin(v * math.pi)
        mb.add_lathe(
            [tuple(x) for x in p["profile"]],
            int(p.get("segs", 24)),
            uv_r,
            center=center,
            scale_xz=tuple(p.get("scale_xz", [1.0, 1.0])),
            twist=float(p.get("twist", 0.0)),
            r_mod=r_mod,
            reverse=bool(p.get("reverse", False)),
            cap_bottom=bool(p.get("cap_bottom", False)),
            cap_top=bool(p.get("cap_top", False)),
        )
    elif kind == "hollow_lathe":
        uv_in = uvs[p.get("inner_swatch", p.get("swatch", next(iter(uvs))))] if uvs else uv_r
        add_hollow_lathe(
            mb,
            [tuple(x) for x in p["outer"]],
            float(p["wall"]),
            float(p.get("bottom_thick", float(p["wall"]) * 2.0)),
            int(p.get("segs", 28)),
            uv_r,
            uv_in,
            center=center,
            scale_xz=tuple(p.get("scale_xz", [1.0, 1.0])),
            punt=float(p.get("punt", 0.0)),
        )
    elif kind == "tube":
        mb.add_tube(
            np.asarray(p["points"], dtype=np.float64),
            p["radius"] if isinstance(p["radius"], (int, float)) else np.asarray(p["radius"], dtype=np.float64),
            int(p.get("segs", 8)),
            uv_r,
            closed=bool(p.get("closed", False)),
            cap_ends=bool(p.get("cap_ends", True)),
            oval_ratio=float(p.get("oval_ratio", 1.0)),
        )
    elif kind == "band":
        mb.add_strap(
            np.asarray(p["points"], dtype=np.float64),
            p["width"] if isinstance(p["width"], (int, float)) else np.asarray(p["width"], dtype=np.float64),
            p["thick"] if isinstance(p["thick"], (int, float)) else np.asarray(p["thick"], dtype=np.float64),
            np.asarray(p.get("normal", [0.0, 0.0, 1.0]), dtype=np.float64),
            uv_r,
            cap_ends=bool(p.get("cap_ends", True)),
            round_segs=int(p.get("round_segs", 6)),
        )
    elif kind == "rounded_box":
        mb.add_rounded_box(
            center,
            tuple(p["size"]),
            float(p.get("bevel", 0.006)),
            uv_r,
            nx=int(p.get("nx", 6)),
            ny=int(p.get("ny", 4)),
            nz=int(p.get("nz", 4)),
        )
    elif kind == "box":
        rot = tuple(math.radians(a) for a in p["rot_deg"]) if "rot_deg" in p else None
        mb.add_box(center, tuple(p["size"]), uv_r, rot)
    else:
        raise ValueError(f"Unknown part type: {kind}")


def build_from_spec(spec_path: Path, raw_dst: Path, packed_dst: Path) -> dict[str, Any]:
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    name = spec["name"]
    tex_size = int(spec.get("texture_size", 1024))
    max_tris = int(spec.get("max_tris", 3000))
    extras = spec.get("extras", {})

    fallback_rgb = np.array([150.0, 150.0, 150.0], dtype=np.float32)
    sample_from = spec.get("sample_from")
    if sample_from:
        sp = (spec_path.parent / sample_from).resolve()
        if sp.exists():
            fallback_rgb = sample_drawing_palette(sp)

    swatches: dict[str, dict[str, Any]] = spec.get("swatches", {})
    glass_cfg: dict[str, Any] | None = spec.get("glass")
    opaque_names = [k for k in swatches.keys()]
    atlas = Atlas(size=tex_size)
    uv_rects: dict[str, tuple[float, float, float, float]] = {}
    if opaque_names:
        rects = pack_atlas_rects(opaque_names, tex_size)
        for i, sn in enumerate(opaque_names):
            uv_rects[sn] = paint_swatch(atlas, rects[sn], swatches[sn], fallback_rgb, seed=301 + i * 29)

    mb_opaque = MeshBuilder()
    mb_glass = MeshBuilder()
    for part in spec["parts"]:
        mat_slot = part.get("material", "opaque")
        if mat_slot == "glass":
            assert glass_cfg is not None, f"{name}: part uses 'glass' but no 'glass' material defined"
            _add_part(mb_glass, part, {})
        elif mat_slot == "opaque":
            _add_part(mb_opaque, part, uv_rects)
        else:
            raise ValueError(f"{name}: only 'opaque' and optional 'glass' materials allowed (got '{mat_slot}')")

    prims = []
    materials = []
    buf = bytearray()
    bvs: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []

    def push(raw: bytes, target: int | None = None) -> int:
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        buf.extend(raw)
        bv: dict[str, Any] = {"buffer": 0, "byteOffset": off, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        bvs.append(bv)
        return len(bvs) - 1

    def emit_prim(mb: MeshBuilder, mat_idx: int) -> tuple[int, int, list[float], list[float]]:
        pos, nrm, uv, idx = mb.build_arrays()
        assert np.isfinite(pos).all() and np.isfinite(nrm).all() and np.isfinite(uv).all()
        pmin, pmax = pos.min(axis=0), pos.max(axis=0)
        bv_p = push(pos.tobytes(), 34962)
        bv_n = push(nrm.tobytes(), 34962)
        bv_u = push(uv.tobytes(), 34962)
        u16 = len(pos) < 65535
        bv_i = push(idx.astype(np.uint16).tobytes() if u16 else idx.astype(np.uint32).tobytes(), 34963)
        a0 = len(accessors)
        accessors.extend([
            {"bufferView": bv_p, "componentType": 5126, "count": len(pos), "type": "VEC3",
             "min": [float(x) for x in pmin], "max": [float(x) for x in pmax]},
            {"bufferView": bv_n, "componentType": 5126, "count": len(nrm), "type": "VEC3"},
            {"bufferView": bv_u, "componentType": 5126, "count": len(uv), "type": "VEC2"},
            {"bufferView": bv_i, "componentType": 5123 if u16 else 5125, "count": len(idx), "type": "SCALAR",
             "min": [int(idx.min())], "max": [int(idx.max())]},
        ])
        prims.append({"attributes": {"POSITION": a0, "NORMAL": a0 + 1, "TEXCOORD_0": a0 + 2}, "indices": a0 + 3, "material": mat_idx})
        return len(idx) // 3, len(pos), [float(x) for x in pmin], [float(x) for x in pmax]

    textures: list[dict[str, Any]] = []
    images: list[dict[str, Any]] = []
    total_tris = 0
    total_verts = 0
    gmin = [1e9, 1e9, 1e9]
    gmax = [-1e9, -1e9, -1e9]

    def enc_png(arr: np.ndarray) -> bytes:
        bio = io.BytesIO()
        Image.fromarray(arr, mode="RGB").save(bio, "PNG", optimize=True)
        return bio.getvalue()

    if mb_opaque.pos:
        bv_a = push(enc_png(atlas.albedo))
        bv_o = push(enc_png(atlas.orm))
        bv_n = push(enc_png(atlas.normal))
        images.extend([
            {"bufferView": bv_a, "mimeType": "image/png", "name": f"{name}_base"},
            {"bufferView": bv_o, "mimeType": "image/png", "name": f"{name}_orm"},
            {"bufferView": bv_n, "mimeType": "image/png", "name": f"{name}_normal"},
        ])
        textures.extend([{"source": 0, "sampler": 0}, {"source": 1, "sampler": 0}, {"source": 2, "sampler": 0}])
        materials.append({
            "name": f"{name}_opaque",
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicRoughnessTexture": {"index": 1},
                "metallicFactor": 1.0,
                "roughnessFactor": 1.0,
            },
            "normalTexture": {"index": 2, "scale": 1.0},
        })
        t, v, mn, mx = emit_prim(mb_opaque, len(materials) - 1)
        total_tris += t; total_verts += v
        gmin = [min(gmin[i], mn[i]) for i in range(3)]
        gmax = [max(gmax[i], mx[i]) for i in range(3)]

    if mb_glass.pos and glass_cfg is not None:
        rgb = glass_cfg.get("color", [0.16, 0.44, 0.22])
        alpha = float(glass_cfg.get("alpha", 0.56))
        materials.append({
            "name": f"{name}_glass",
            "alphaMode": "BLEND",
            "doubleSided": bool(glass_cfg.get("double_sided", True)),
            "pbrMetallicRoughness": {
                "baseColorFactor": [float(rgb[0]), float(rgb[1]), float(rgb[2]), alpha],
                "metallicFactor": float(glass_cfg.get("metal", 0.06)),
                "roughnessFactor": float(glass_cfg.get("rough", 0.08)),
            },
        })
        t, v, mn, mx = emit_prim(mb_glass, len(materials) - 1)
        total_tris += t; total_verts += v
        gmin = [min(gmin[i], mn[i]) for i in range(3)]
        gmax = [max(gmax[i], mx[i]) for i in range(3)]

    assert 1 <= len(materials) <= 2, f"{name}: material count {len(materials)} violates <=2 policy"
    assert total_tris <= max_tris, f"{name}: {total_tris} tris exceeds {max_tris}"

    while len(buf) % 4:
        buf.append(0)
    gltf: dict[str, Any] = {
        "asset": {"version": "2.0", "generator": "scripts/lathe/parts.py"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": name, "mesh": 0, "extras": extras}],
        "meshes": [{"name": name, "primitives": prims}],
        "materials": materials,
        "bufferViews": bvs,
        "buffers": [{"byteLength": len(buf)}],
        "accessors": accessors,
    }
    if textures:
        gltf["textures"] = textures
        gltf["images"] = images
        gltf["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}]

    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    jb += b" " * ((-len(jb)) % 4)
    raw_dst.parent.mkdir(parents=True, exist_ok=True)
    with open(raw_dst, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(jb) + len(buf)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A))
        f.write(jb)
        f.write(struct.pack("<II", len(buf), 0x4E4942))
        f.write(buf)

    packed_dst.parent.mkdir(parents=True, exist_ok=True)
    pack_py = Path(__file__).resolve().parent / "pack.py"
    subprocess.run([sys.executable, str(pack_py), str(raw_dst), str(packed_dst), str(tex_size), str(tex_size), ""], check=True)
    dims = [round(gmax[i] - gmin[i], 4) for i in range(3)]
    return {"name": name, "tris": total_tris, "verts": total_verts, "materials": len(materials),
            "dims": dims, "size_kb": round(packed_dst.stat().st_size / 1024.0, 1), "extras": extras}


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: parts.py <prop.json> <out.glb> [raw.glb]", file=sys.stderr)
        return 2
    spec_path = Path(sys.argv[1]).resolve()
    out_glb = Path(sys.argv[2]).resolve()
    raw_glb = Path(sys.argv[3]).resolve() if len(sys.argv) > 3 else out_glb.with_suffix(".raw.glb")
    info = build_from_spec(spec_path, raw_glb, out_glb)
    print(json.dumps(info))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
