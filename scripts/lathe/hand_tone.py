"""Match a figure's ready-made `arms` / hands texture tone to the cheeks of its face.

Samples CIE Lab skin tone from the left and right cheek regions of `body` (strictly below the
eyes and outside the nose, never the lit forehead), then shifts the `arms` baseColor texture's
median Lab `(L, a, b)` onto the cheek tone while preserving all drawn shading, creases, nails,
and knuckle variation.

Usage:
    python3 scripts/lathe/hand_tone.py IN.glb OUT.glb
"""
from __future__ import annotations

import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glb import Glb


# ---------------------------------------------------------------------------
# Exact sRGB <-> CIE Lab (D65) conversion
# ---------------------------------------------------------------------------

def _srgb_to_linear(c: np.ndarray) -> np.ndarray:
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _linear_to_srgb(c: np.ndarray) -> np.ndarray:
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * (np.maximum(c, 0.0) ** (1.0 / 2.4)) - 0.055)


def rgb_to_lab(rgb255: np.ndarray) -> np.ndarray:
    lin = _srgb_to_linear(rgb255.astype(np.float64) / 255.0)
    M = np.array([
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ], dtype=np.float64)
    xyz = lin @ M.T
    xyz /= np.array([0.95047, 1.0, 1.08883], dtype=np.float64)
    eps = (6.0 / 29.0) ** 3
    kap = (29.0 / 6.0) ** 2 / 3.0
    f = np.where(xyz > eps, np.cbrt(np.maximum(xyz, 0.0)), kap * xyz + 4.0 / 29.0)
    L = 116.0 * f[..., 1] - 16.0
    a = 500.0 * (f[..., 0] - f[..., 1])
    b = 200.0 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], axis=-1)


def lab_to_rgb(lab: np.ndarray) -> np.ndarray:
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    fy = (L + 16.0) / 116.0
    fx = fy + a / 500.0
    fz = fy - b / 200.0
    d = 6.0 / 29.0
    xyz = np.stack([
        np.where(fx > d, fx ** 3, 3 * d * d * (fx - 4.0 / 29.0)),
        np.where(fy > d, fy ** 3, 3 * d * d * (fy - 4.0 / 29.0)),
        np.where(fz > d, fz ** 3, 3 * d * d * (fz - 4.0 / 29.0)),
    ], axis=-1)
    xyz *= np.array([0.95047, 1.0, 1.08883], dtype=np.float64)
    M_inv = np.array([
        [3.2404542, -1.5371385, -0.4985314],
        [-0.9692660, 1.8760108, 0.0415560],
        [0.0556434, -0.2040259, 1.0572252],
    ], dtype=np.float64)
    lin = xyz @ M_inv.T
    return np.clip(_linear_to_srgb(lin) * 255.0, 0.0, 255.0)


def _tex_source(g: dict, tex_idx: int) -> int:
    t = g["textures"][tex_idx]
    if "source" in t:
        return int(t["source"])
    ext = t.get("extensions", {})
    if "EXT_texture_webp" in ext:
        return int(ext["EXT_texture_webp"]["source"])
    raise KeyError(f"Texture {tex_idx} lacks source")


def _sample_uv(im: np.ndarray, uv: np.ndarray) -> np.ndarray:
    h, w, _ = im.shape
    x = np.clip((np.mod(uv[:, 0], 1.0) * (w - 1)).round().astype(int), 0, w - 1)
    y = np.clip((np.mod(uv[:, 1], 1.0) * (h - 1)).round().astype(int), 0, h - 1)
    return im[y, x]


def _coverage_mask(w: int, h: int, uv: np.ndarray, tris: np.ndarray) -> np.ndarray:
    mask = Image.new("L", (w, h), 0)
    dr = ImageDraw.Draw(mask)
    pts_uv = np.stack([np.mod(uv[:, 0], 1.0) * (w - 1), np.mod(uv[:, 1], 1.0) * (h - 1)], axis=-1)
    for tri in tris:
        dr.polygon([tuple(pts_uv[i]) for i in tri], fill=255)
    return np.asarray(mask) > 0


def match_hands_to_cheeks(in_path: str, out_path: str) -> dict:
    m = Glb(in_path)
    g = m.g

    # Prefer `body-skin` when `heal_skin.py` / `make.py` split the face onto its own material mesh!
    body_mesh = (
        next((ms for ms in g["meshes"] if ms.get("name", "") == "body-skin"), None)
        or next((ms for ms in g["meshes"] if ms.get("name", "") == "body"), None)
        or next((ms for ms in g["meshes"] if ms.get("name", "").startswith("body") and "phone" not in ms.get("name", "")), None)
    )
    arms_mesh = (
        next((ms for ms in g["meshes"] if ms.get("name", "") == "arms"), None)
        or next((ms for ms in g["meshes"] if ms.get("name", "").startswith("arms") and "phone" not in ms.get("name", "")), None)
    )
    if body_mesh is None or arms_mesh is None:
        # No separate `arms` mesh: copy cleanly unchanged
        if Path(in_path).resolve() != Path(out_path).resolve():
            Path(out_path).write_bytes(Path(in_path).read_bytes())
        return {"skipped": "no separate arms mesh"}

    bp = body_mesh["primitives"][0]
    ap = arms_mesh["primitives"][0]
    b_mat = g["materials"][bp["material"]]
    a_mat = g["materials"][ap["material"]]
    b_si = _tex_source(g, b_mat["pbrMetallicRoughness"]["baseColorTexture"]["index"])
    a_si = _tex_source(g, a_mat["pbrMetallicRoughness"]["baseColorTexture"]["index"])
    if b_si == a_si:
        if Path(in_path).resolve() != Path(out_path).resolve():
            Path(out_path).write_bytes(Path(in_path).read_bytes())
        return {"skipped": "arms shares body texture"}

    # Locate eye midpoint so cheeks are found purely from geometry (never forehead!)
    eyes = [ms for ms in g["meshes"] if ms.get("name", "").startswith("eye")]
    b_pos = m.acc(bp["attributes"]["POSITION"])
    b_nrm = m.acc(bp["attributes"]["NORMAL"])
    b_uv = m.acc(bp["attributes"]["TEXCOORD_0"])
    if len(eyes) >= 2:
        ec = [m.acc(e["primitives"][0]["attributes"]["POSITION"]).mean(axis=0) for e in eyes[:2]]
        eye_mid = 0.5 * (ec[0] + ec[1])
        eye_span = float(abs(ec[0][0] - ec[1][0]))
    else:
        y_top = float(b_pos[:, 1].max())
        eye_mid = np.array([0.0, y_top - 0.105, float(np.percentile(b_pos[b_pos[:, 1] > y_top - 0.16, 2], 90)) - 0.03])
        eye_span = 0.062

    # Cheek zones: strictly below eyes (eye_y - 0.056 .. eye_y - 0.016), lateral to nose (0.38*span .. 1.15*span)
    dx = np.abs(b_pos[:, 0] - eye_mid[0])
    cheek = (
        (b_pos[:, 1] >= eye_mid[1] - 0.056)
        & (b_pos[:, 1] <= eye_mid[1] - 0.016)
        & (dx >= max(0.022, eye_span * 0.38))
        & (dx <= max(0.068, eye_span * 1.15))
        & (b_pos[:, 2] >= eye_mid[2] - 0.035)
        & (b_nrm[:, 2] > 0.35)
    )
    if cheek.sum() < 12:
        # Relax slightly for side-angled or smaller heads
        cheek = (
            (b_pos[:, 1] >= eye_mid[1] - 0.068)
            & (b_pos[:, 1] <= eye_mid[1] - 0.012)
            & (dx >= 0.018)
            & (dx <= 0.075)
            & (b_nrm[:, 2] > 0.2)
        )
    if cheek.sum() < 6:
        if Path(in_path).resolve() != Path(out_path).resolve():
            Path(out_path).write_bytes(Path(in_path).read_bytes())
        return {"skipped": f"only {int(cheek.sum())} cheek verts"}

    b_img = np.asarray(Image.open(io.BytesIO(m.view(g["images"][b_si]["bufferView"]))).convert("RGB"), dtype=np.float32)
    cheek_rgb = _sample_uv(b_img, b_uv[cheek])
    cheek_lab = rgb_to_lab(cheek_rgb)
    # Keep true cheek skin (reject black gutters, dark facial hair, nostril shadows, or bright hotspots)
    skin_ok = (cheek_lab[:, 0] >= 20.0) & (cheek_lab[:, 0] <= 90.0) & (cheek_lab[:, 1] > 2.0) & (cheek_lab[:, 2] > 2.0)
    if skin_ok.sum() >= 6:
        cheek_lab = cheek_lab[skin_ok]
        cheek_rgb = cheek_rgb[skin_ok]
    lo_l, hi_l = np.percentile(cheek_lab[:, 0], [22, 82])
    mid_ok = (cheek_lab[:, 0] >= lo_l) & (cheek_lab[:, 0] <= hi_l)
    if mid_ok.sum() >= 6:
        cheek_lab = cheek_lab[mid_ok]
        cheek_rgb = cheek_rgb[mid_ok]
    target_lab = np.median(cheek_lab, axis=0)

    # Read arms texture and compute median Lab strictly over covered UV triangles
    a_raw = m.view(g["images"][a_si]["bufferView"])
    a_pil = Image.open(io.BytesIO(a_raw)).convert("RGB")
    a_img = np.asarray(a_pil, dtype=np.float32)
    a_uv = m.acc(ap["attributes"]["TEXCOORD_0"])
    a_tris = np.rint(m.acc(ap["indices"])).astype(np.int32).reshape(-1, 3)
    cov = _coverage_mask(a_img.shape[1], a_img.shape[0], a_uv, a_tris)
    if cov.sum() < 50:
        cov = a_img.max(axis=2) > 12.0

    # Sample Lab over mid-tone hand pixels (preserve fingernails/deep creases out of median estimate)
    a_lab_all = rgb_to_lab(a_img)
    cov_lab = a_lab_all[cov]
    ha_lo, ha_hi = np.percentile(cov_lab[:, 0], [18, 88])
    mid_ok = (cov_lab[:, 0] >= ha_lo) & (cov_lab[:, 0] <= ha_hi)
    src_lab = np.median(cov_lab[mid_ok], axis=0) if mid_ok.sum() >= 30 else np.median(cov_lab, axis=0)

    # Compute smooth additive + mild multiplicative Lab transfer (keeps drawn shading & creases!)
    # Cap cheek redness `a` so flushed/weathered cheeks (e.g. fisherman) never turn hands lobster-pink,
    # while still letting green-cast hands (e.g. courier) shift fully onto warm natural skin.
    target_a = min(float(target_lab[1]), 14.5)
    dL = target_lab[0] - src_lab[0]
    da = target_a - src_lab[1]
    db = target_lab[2] - src_lab[2]
    ratio_L = float(np.clip(target_lab[0] / max(src_lab[0], 10.0), 0.55, 1.45))

    out_lab = a_lab_all.copy()
    # Blend additive shift & multiplicative ratio so shadows stay dark and highlights stay shaded
    L_shift = out_lab[:, :, 0] + dL
    L_scale = out_lab[:, :, 0] * ratio_L
    out_lab[:, :, 0] = np.clip(0.55 * L_shift + 0.45 * L_scale, 0.0, 100.0)
    # Full chromaticity shift onto cheek skin hue/saturation while retaining local palm/knuckle variation
    out_lab[:, :, 1] = np.clip(out_lab[:, :, 1] + da, -128.0, 127.0)
    out_lab[:, :, 2] = np.clip(out_lab[:, :, 2] + db, -128.0, 127.0)
    # Keep uncovered black gutter pixels untouched except inside UV padding
    non_black = a_img.max(axis=2) > 2.0
    out_rgb = a_img.copy()
    converted = lab_to_rgb(out_lab)
    out_rgb[non_black] = converted[non_black]
    out_rgb = np.clip(np.round(out_rgb), 0, 255).astype(np.uint8)

    # Encode preserving original mimeType (`image/webp`, `image/png`, or `image/jpeg`)
    mime = g["images"][a_si].get("mimeType", "image/png")
    bio = io.BytesIO()
    out_pil = Image.fromarray(out_rgb, "RGB")
    if "webp" in mime:
        out_pil.save(bio, "WEBP", quality=88, method=6)
    elif "jpeg" in mime or "jpg" in mime:
        out_pil.save(bio, "JPEG", quality=92, subsampling=0)
    else:
        out_pil.save(bio, "PNG")
        g["images"][a_si]["mimeType"] = "image/png"
    m.new[g["images"][a_si]["bufferView"]] = bio.getvalue()
    m.save(out_path)

    before_rgb = np.round(np.median(a_img[cov], axis=0)).astype(int).tolist()
    after_rgb = np.round(np.median(out_rgb[cov], axis=0)).astype(int).tolist()
    cheek_med = np.round(np.median(cheek_rgb, axis=0)).astype(int).tolist()
    info = {
        "cheek_verts": int(cheek.sum()),
        "cheek_rgb": cheek_med,
        "hand_before_rgb": before_rgb,
        "hand_after_rgb": after_rgb,
        "delta_lab": [round(float(dL), 2), round(float(da), 2), round(float(db), 2)],
    }
    print(f"hand_tone: cheek={cheek_med}  hand {before_rgb} -> {after_rgb}  dLab={info['delta_lab']}")
    return info


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    if not Path(sys.argv[1]).exists():
        sys.exit(f"Input model not found: {sys.argv[1]}")
    match_hands_to_cheeks(sys.argv[1], sys.argv[2])
