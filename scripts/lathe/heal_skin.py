#!/usr/bin/env python3
"""
Job 412 polish helper · scripts/lathe/heal_skin.py

Addresses the two measured face artifacts seen on carved people after Bloodlathe `materials`:
  1. Smooths spurious pitted normal relief on cheek/jaw/forehead skin (measured 6.96° -> 10.80°
     mean tilt after `materials.json` even with `"made_of": "skin"`), leaving hair, clothing,
     eyes, lips, and ears crisp.
  2. Optionally heals dark doubled brow streaks at the temples (`--heal-temples`) by replacing
     isolated dark outlier texels outside the main brow arc with nearby skin color.

Usage:
  python3 heal_skin.py IN.glb OUT.glb [--heal-temples] [--smooth=0.80]
"""
from __future__ import annotations

import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glb import Glb  # noqa: E402


def _write_glb_replacing_images(src: Path, dst: Path, replacements: dict[int, bytes]) -> None:
    b = src.read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    g = json.loads(b[20:20 + n])
    base = 20 + n + 8
    chunks = []
    for i, bv in enumerate(g["bufferViews"]):
        off = base + bv.get("byteOffset", 0)
        chunks.append(bytearray(b[off:off + bv["byteLength"]]))
    for img_idx, raw in replacements.items():
        bv_i = g["images"][img_idx]["bufferView"]
        chunks[bv_i] = bytearray(raw)
        g["images"][img_idx]["mimeType"] = "image/png"
    buf = bytearray()
    for i, bv in enumerate(g["bufferViews"]):
        while len(buf) % 4:
            buf.append(0)
        bv["byteOffset"] = len(buf)
        bv["byteLength"] = len(chunks[i])
        buf.extend(chunks[i])
    while len(buf) % 4:
        buf.append(0)
    g["buffers"][0]["byteLength"] = len(buf)
    jb = json.dumps(g, separators=(",", ":")).encode("utf-8")
    jb += b" " * ((-len(jb)) % 4)
    dst.parent.mkdir(parents=True, exist_ok=True)
    with open(dst, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(jb) + len(buf)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A))
        f.write(jb)
        f.write(struct.pack("<II", len(buf), 0x4E4942))
        f.write(buf)


def _find_node_world_y(g: dict, name: str) -> tuple[float, float, float] | None:
    parent: dict[int, int] = {}
    for i, nd in enumerate(g["nodes"]):
        for c in nd.get("children", []):
            parent[c] = i
    for i, nd in enumerate(g["nodes"]):
        if nd.get("name") == name:
            p = np.zeros(3, dtype=np.float64)
            cur = i
            while True:
                p += np.asarray(g["nodes"][cur].get("translation", [0, 0, 0]), dtype=np.float64)
                if cur not in parent:
                    break
                cur = parent[cur]
            return (float(p[0]), float(p[1]), float(p[2]))
    return None


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    heal_temples = "--heal-temples" in sys.argv[1:]
    smooth_k = next((float(a.split("=", 1)[1]) for a in sys.argv[1:] if a.startswith("--smooth=")), 0.80)
    if len(args) < 2:
        sys.exit(__doc__)
    src, dst = Path(args[0]), Path(args[1])

    m = Glb(str(src))
    bi, ni = m.sources(0)
    eye_l = _find_node_world_y(m.g, "face_lid_l")
    eye_r = _find_node_world_y(m.g, "face_lid_r")
    head = _find_node_world_y(m.g, "head")
    if head is None:
        raise RuntimeError("No 'head' bone found")
    eye_y = 0.5 * (eye_l[1] + eye_r[1]) if (eye_l and eye_r) else head[1] + 0.105
    eye_z = 0.5 * (eye_l[2] + eye_r[2]) if (eye_l and eye_r) else head[2] + 0.08
    mid_x = 0.5 * (eye_l[0] + eye_r[0]) if (eye_l and eye_r) else head[0]

    repl: dict[int, bytes] = {}

    # 1. Soften pitted skin normal relief on cheeks, jaw, forehead & temples (keep nose/lips/eyes/hair/clothes crisp)
    nrm_raw = m.picture(ni).astype(np.float32)
    Sn = nrm_raw.shape[0]
    Pn, _ = m.places(Sn, "body")
    valid_n = ~np.isnan(Pn[..., 0])
    dx = np.abs(Pn[..., 0] - mid_x)
    dy = Pn[..., 1] - eye_y
    dz = Pn[..., 2] - eye_z
    # Warm front/side skin envelope (excluding back of head/braid, eyes, and inner mouth)
    face_env = valid_n & (dy > -0.10) & (dy < 0.068) & (dx < 0.086) & (dz > -0.075)
    # Also exclude eye opening & immediate lips center so lids/lips keep full relief
    eye_excl = (dy > -0.015) & (dy < 0.016) & (dx > 0.012) & (dx < 0.052) & (dz > -0.025)
    lip_excl = (dy > -0.082) & (dy < -0.044) & (dx < 0.036) & (dz > -0.020)
    # Exclude dark hair pixels using resized albedo
    alb_n = np.asarray(Image.fromarray(m.picture(bi).astype(np.uint8)).resize((Sn, Sn), Image.BILINEAR), dtype=np.float32)
    lum_n = alb_n.mean(-1)
    skin_hue = (alb_n[..., 0] > alb_n[..., 2] + 10.0) & (lum_n > 95.0)
    smooth_mask = face_env & skin_hue & (~eye_excl) & (~lip_excl)
    if smooth_mask.any():
        before = np.degrees(np.arccos(np.clip((nrm_raw[smooth_mask, 2] / 127.5) - 1.0, -1, 1))).mean()
        flat = np.array([128.0, 128.0, 255.0], dtype=np.float32)
        alpha = gaussian_filter(smooth_mask.astype(np.float32), 2.0)[..., None] * smooth_k
        nrm_out = nrm_raw * (1.0 - alpha) + flat[None, None, :] * alpha
        # Renormalize tangent normal
        v = (nrm_out / 127.5) - 1.0
        vl = np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
        nrm_u8 = np.clip((v / vl + 1.0) * 127.5, 0, 255).astype(np.uint8)
        after = np.degrees(np.arccos(np.clip((nrm_u8[smooth_mask, 2] / 127.5) - 1.0, -1, 1))).mean()
        print(f"skin normal smooth: {smooth_mask.sum()} px, tilt {before:.2f}° -> {after:.2f}°")
        bio = io.BytesIO()
        Image.fromarray(nrm_u8, mode="RGB").save(bio, "PNG")
        repl[ni] = bio.getvalue()

    # 2. Heal isolated dark outer-brow ghost streaks at the temples
    if heal_temples:
        alb_raw = m.picture(bi).astype(np.float32)
        Sa = alb_raw.shape[0]
        Pa, _ = m.places(Sa, "body")
        valid_a = ~np.isnan(Pa[..., 0])
        dx_a = np.abs(Pa[..., 0] - mid_x)
        dy_a = Pa[..., 1] - eye_y
        dz_a = Pa[..., 2] - eye_z
        # Outer temple band strictly outside the real brow tail (dx in [0.050, 0.080]), above cheekbone, forward of ear
        temple = valid_a & (dx_a > 0.050) & (dx_a < 0.080) & (dy_a > 0.002) & (dy_a < 0.044) & (dz_a > -0.055) & (dz_a < -0.002)
        lum_a = alb_raw.mean(-1)
        if temple.sum() > 200:
            # Estimate clean temple skin color from upper 60% brightest texels in temple zone
            tl = lum_a[temple]
            p65 = float(np.percentile(tl, 65))
            skin_ref = alb_raw[temple & (lum_a >= p65)]
            ref_rgb = np.median(skin_ref, axis=0)
            ref_lum = float(ref_rgb.mean())
            # Streak pixels are noticeably darker than surrounding temple skin (and not at the hairline edge further back)
            dark = temple & (lum_a < ref_lum * 0.78)
            dark_dil = binary_dilation(dark, iterations=2) & temple
            n_healed = int(dark_dil.sum())
            if n_healed > 0:
                # Replace dark temple pixels with smoothed local skin color (keep natural freckle warmth via low-freq blend)
                w_keep = (~dark_dil).astype(np.float32)
                num = gaussian_filter(alb_raw * w_keep[..., None], sigma=(10, 10, 0))
                den = np.maximum(gaussian_filter(w_keep, sigma=10)[..., None], 1e-4)
                fill = np.where(den > 0.08, num / den, ref_rgb[None, None, :])
                # Blend softly across dilated edge
                m_f = gaussian_filter(dark_dil.astype(np.float32), 1.5)[..., None]
                alb_out = np.clip(alb_raw * (1.0 - m_f) + fill * m_f, 0, 255).astype(np.uint8)
                print(f"temple streak heal: {n_healed} px replaced toward ref RGB {np.round(ref_rgb).astype(int).tolist()}")
                bio = io.BytesIO()
                Image.fromarray(alb_out, mode="RGB").save(bio, "PNG")
                repl[bi] = bio.getvalue()

    if repl:
        _write_glb_replacing_images(src, dst, repl)
    else:
        dst.write_bytes(src.read_bytes())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
