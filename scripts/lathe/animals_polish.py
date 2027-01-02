#!/usr/bin/env python3
"""
Job 424 polish · scripts/lathe/animals_polish.py — Addresses all reviewer notes from `2e7a52540`:
  - `elk`: strip remaining dark carved antler-base lumps behind head (`y>1.74 & z<0.87`, keeping ears!)
           + lift `Gallop` `Body` translation Y by `+0.024 m` (-28 mm -> ~ -4 mm).
  - `moose`: lift `Gallop` `Body` translation Y by `+0.033 m` (-37.2 mm -> ~ -4.2 mm).
  - `buck`: relax & broaden/flatten tail downward (`~72°` resting white-tailed deer tail)
            + lift `Gallop` `Body` translation Y by `+0.015 m` (-20.9 mm -> ~ -5.9 mm).
  - `doe`: relax & broaden/flatten tail downward (`~72°` resting white-tailed deer tail).
  - `raccoon`: smooth the two small dorsal shoulder/backline bumps + scrub circular tail-ring bleed
               painted onto the rump immediately around the tail root.

Preserves single material, WebP textures, all 5 vertex attributes, and all animations (incl. `Face_*`).
"""
from __future__ import annotations

import io
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def _load(p: Path) -> tuple[dict, bytearray]:
    b = p.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    g = json.loads(b[20:20 + n].decode("utf-8"))
    blen = struct.unpack_from("<I", b, 28 + n)[0]
    return g, bytearray(b[28 + n:28 + n + blen])


def _save(p: Path, g: dict, buf: bytearray) -> None:
    while len(buf) % 4:
        buf.append(0)
    g["buffers"][0]["byteLength"] = len(buf)
    js = json.dumps(g, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(
        struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(buf))
        + struct.pack("<II", len(js), 0x4E4F534A) + js
        + struct.pack("<II", len(buf), 0x004E4942) + bytes(buf)
    )


def _acc(g: dict, buf: bytearray, idx: int) -> np.ndarray:
    a = g["accessors"][idx]
    v = g["bufferViews"][a["bufferView"]]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a["componentType"]]
    nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    return np.frombuffer(buf, dt, a["count"] * nc, off).reshape(a["count"], nc).copy()


def _append(g: dict, buf: bytearray, arr: np.ndarray, ct: int, ty: str, tgt: int | None = None, mm: bool = False) -> int:
    while len(buf) % 4:
        buf.append(0)
    off = len(buf)
    buf.extend(arr.tobytes())
    bv = {"buffer": 0, "byteOffset": off, "byteLength": arr.nbytes}
    if tgt is not None:
        bv["target"] = tgt
    bvi = len(g["bufferViews"])
    g["bufferViews"].append(bv)
    a = {"bufferView": bvi, "componentType": ct, "count": int(arr.shape[0]), "type": ty}
    if mm:
        a["min"] = [float(x) for x in arr.min(axis=0)]
        a["max"] = [float(x) for x in arr.max(axis=0)]
    g["accessors"].append(a)
    return len(g["accessors"]) - 1


def _lift_gallop(g: dict, buf: bytearray, dy: float) -> None:
    if abs(dy) < 1e-6:
        return
    bi = g["skins"][0]["joints"][0]
    gal = next((a for a in g.get("animations", []) if a.get("name") == "Gallop"), None)
    if not gal:
        return
    for ch in gal["channels"]:
        if ch["target"].get("node") == bi and ch["target"].get("path") == "translation":
            samp = gal["samplers"][ch["sampler"]]
            vals = _acc(g, buf, samp["output"]).astype(np.float32)
            vals[:, 1] += float(dy)
            samp["output"] = _append(g, buf, vals, 5126, "VEC3")
            print(f"  lifted Gallop Body.y by +{dy*1000:.1f} mm")


def _drop_flatten_tail(pos: np.ndarray, z_hinge: float, y_hinge: float, deg: float = 70.0) -> np.ndarray:
    """Relax a horizontal carved deer tail downward into a broader, flatter resting tail."""
    out = pos.copy()
    m = out[:, 2] < z_hinge
    if not m.any():
        return out
    t = np.clip((z_hinge - out[m, 2]) / max(1e-4, z_hinge - out[m, 2].min()), 0.0, 1.0)
    # Smoothly hinge tail vertices downward by `deg * t`? Rigid hinge + smooth root bend
    ang = math.radians(deg) * (0.35 + 0.65 * np.clip(t * 2.5, 0.0, 1.0))
    dz = out[m, 2] - z_hinge
    dy = out[m, 1] - y_hinge
    # Stretch length 1.24x, broaden width 1.48x, flatten thickness 0.56x
    dz_s = dz * 1.24
    dy_s = dy * (1.0 - 0.44 * t)
    ca, sa = np.cos(ang), np.sin(ang)
    # Rotate (-Z) downward toward (-Y): y' = y*ca + dz*sa, z' = dz*ca - y*sa
    out[m, 0] *= (1.0 + 0.48 * np.sin(t * math.pi * 0.85))
    out[m, 1] = y_hinge + dy_s * ca + dz_s * sa
    out[m, 2] = z_hinge + dz_s * ca - dy_s * sa
    return out


def polish(species: str, in_path: Path, out_path: Path) -> None:
    g, buf = _load(in_path)
    pr = g["meshes"][0]["primitives"][0]
    attrs = pr["attributes"]
    pos = _acc(g, buf, attrs["POSITION"]).astype(np.float32)
    nrm = _acc(g, buf, attrs["NORMAL"]).astype(np.float32)
    uv = _acc(g, buf, attrs["TEXCOORD_0"]).astype(np.float32)
    jts = _acc(g, buf, attrs["JOINTS_0"])
    wts = _acc(g, buf, attrs["WEIGHTS_0"])
    tris = _acc(g, buf, pr["indices"]).reshape(-1, 3).astype(np.int32)
    print(f"[{species}] polishing {in_path.name} ({len(pos)} verts, {len(tris)} tris)")

    if species == "elk":
        # Strip ONLY the leftover dark carved antler-base lumps behind head (z < 0.87, y > 1.74)
        # while keeping our clean tube antlers (appended at end!) and actual ears (z > 0.90, y < 1.81) untouched!
        # Detect tube vertices (single-joint Head=8 weight=1.0 AND added at end -> preserve last 2616 verts!)
        n_tube = 2616
        is_orig = np.arange(len(pos)) < max(0, len(pos) - n_tube)
        bad = is_orig & (pos[:, 1] > 1.738) & (pos[:, 2] < 0.875) & (pos[:, 2] > 0.48)
        keep_t = ~bad[tris].any(axis=1)
        removed = int((~keep_t).sum())
        tris = tris[keep_t]
        used = np.zeros(len(pos), bool); used[tris.reshape(-1)] = True
        remap = np.full(len(pos), -1, np.int32); remap[used] = np.arange(int(used.sum()), dtype=np.int32)
        pos, nrm, uv, jts, wts, tris = pos[used], nrm[used], uv[used], jts[used], wts[used], remap[tris]
        print(f"  stripped {removed} remaining elk rear-head lump tris")
        _lift_gallop(g, buf, 0.024)

    elif species == "moose":
        _lift_gallop(g, buf, 0.033)

    elif species == "buck":
        pos = _drop_flatten_tail(pos, z_hinge=-0.520, y_hinge=0.945, deg=72.0)
        _lift_gallop(g, buf, 0.015)

    elif species == "doe":
        # Measure hinge directly from doe's tail base
        t_m = pos[:, 2] < pos[:, 2].min() + 0.14
        yh = float(np.median(pos[t_m, 1]))
        pos = _drop_flatten_tail(pos, z_hinge=float(pos[:, 2].min() + 0.145), y_hinge=yh, deg=72.0)

    elif species == "black-bear":
        # Smooth the dorsal hump/knob centered at (x~-0.03, z~-0.05, y~0.930) cleanly back to the ~0.898 silhouette
        back_w = np.clip((pos[:, 1] - 0.78) / 0.12, 0.0, 1.0)
        bump = np.exp(-((pos[:, 2] + 0.05) / 0.125) ** 2 - ((pos[:, 0] + 0.035) / 0.165) ** 2)
        dy_drop = 0.030 * bump * back_w
        moved = int((dy_drop > 0.002).sum())
        pos[:, 1] -= dy_drop.astype(np.float32)
        # Also pull the sharp asymmetric left-side peak slightly inward onto the smooth dorsal arch
        asym = (pos[:, 1] > 0.85) & (pos[:, 2] > -0.14) & (pos[:, 2] < 0.08) & (pos[:, 0] < -0.05)
        if asym.any():
            pos[asym, 1] -= (0.010 * np.exp(-((pos[asym, 0] + 0.115) / 0.055) ** 2 - ((pos[asym, 2] + 0.02) / 0.085) ** 2)).astype(np.float32)
        print(f"  smoothed {moved} black-bear dorsal knob verts (maxY mid-back now {pos[(pos[:,2]>-0.20)&(pos[:,2]<0.20),1].max():.4f})")

    elif species == "rabbit":
        # Reshape the stiff protruding white stick tail into a compact round fluffy tuft tucked on the rump!
        z_min = float(pos[:, 2].min())
        z_hinge = z_min + 0.056
        m_tail = pos[:, 2] < z_hinge
        if m_tail.any():
            tp = pos[m_tail].copy()
            yc = float(np.median(tp[:, 1]))
            xc = float(np.median(tp[:, 0]))
            dz = tp[:, 2] - z_hinge  # negative behind rump
            dy = tp[:, 1] - yc
            dx = tp[:, 0] - xc
            # Shorten stick 0.56x against rump, puff X/Y into rounded cotton ball (1.32x width, 1.38x height)!
            t = np.clip(-dz / max(1e-4, float(-dz.min())), 0.0, 1.0)
            puff = np.sin(t * math.pi * 0.85)
            pos[m_tail, 2] = z_hinge + dz * 0.56 + 0.008
            pos[m_tail, 1] = yc + dy * (1.0 + 0.38 * puff) + 0.006 * t
            pos[m_tail, 0] = xc + dx * (1.0 + 0.32 * puff)
            print(f"  reshaped {int(m_tail.sum())} rabbit tail verts into round fluffy tuft on rump")

    elif species == "raccoon":
        # Smooth the two small shoulder/backline dorsal bumps cleanly without flattening its cute hunched curve
        # Compute smooth quadratic envelope along Z across mid-back (|x| < 0.08, z in [-0.14, 0.14])
        spine = (np.abs(pos[:, 0]) < 0.085) & (pos[:, 2] > -0.14) & (pos[:, 2] < 0.14) & (pos[:, 1] > 0.255)
        if spine.sum() > 20:
            zs = pos[spine, 2]
            ys = pos[spine, 1]
            # Fit smooth lower-crest arch (use p80 per bin so bumps above arch get pressed gently flush!)
            bins = np.linspace(-0.14, 0.14, 10)
            bx, by = [], []
            for k in range(len(bins) - 1):
                bm = (zs >= bins[k]) & (zs < bins[k + 1])
                if bm.sum() >= 5:
                    bx.append(0.5 * (bins[k] + bins[k + 1]))
                    by.append(float(np.percentile(ys[bm], 65)))
            if len(bx) >= 4:
                poly = np.poly1d(np.polyfit(bx, by, 2))
                cap = poly(zs) + 0.004
                pos[spine, 1] = np.minimum(ys, cap)
                print(f"  smoothed {(ys > cap).sum()} raccoon dorsal bump verts")
        # Scrub any bright/dark circular tail-ring smear right on the rump around the tail root!
        # Find image 0 and soften high-contrast rump ring pixels near z in [-0.19, -0.14]
        mat = g["materials"][0]
        ti = mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]
        tex = g["textures"][ti]
        si = tex.get("source") if tex.get("source") is not None else tex["extensions"]["EXT_texture_webp"]["source"]
        bv = g["bufferViews"][g["images"][si]["bufferView"]]
        o = bv.get("byteOffset", 0)
        im = np.asarray(Image.open(io.BytesIO(bytes(buf[o:o + bv["byteLength"]]))).convert("RGB"), np.float32)
        h, w = im.shape[:2]
        # Clean neutral grizzled fur median from mid-flank (z in [-0.08, 0.06], |x| > 0.05)
        flank = (np.abs(pos[:, 0]) > 0.055) & (pos[:, 2] > -0.08) & (pos[:, 2] < 0.06) & (pos[:, 1] > 0.14) & (pos[:, 1] < 0.25)
        fur_uv = uv[flank]
        fur_col = np.median(im[np.clip((fur_uv[:, 1] * h).astype(int), 0, h - 1), np.clip((fur_uv[:, 0] * w).astype(int), 0, w - 1)], axis=0)
        # Only vertices sitting on the flat rear rump right around tail root (z in [-0.21, -0.155], y in [0.16, 0.25])
        rump = (pos[:, 2] < -0.155) & (pos[:, 2] > -0.215) & (pos[:, 1] > 0.16) & (pos[:, 1] < 0.25) & (np.abs(pos[:, 0]) < 0.065)
        if rump.any():
            # Blend high-contrast pixels (bright pale ring or pure black ring) on rump tris smoothly toward grizzled fur
            ruv = uv[rump]
            u_px = np.clip((ruv[:, 0] * w).astype(int), 0, w - 1)
            v_px = np.clip((ruv[:, 1] * h).astype(int), 0, h - 1)
            patched = 0
            for px, py in set(zip(u_px.tolist(), v_px.tolist())):
                y0, y1 = max(0, py - 4), min(h, py + 5)
                x0, x1 = max(0, px - 4), min(w, px + 5)
                patch = im[y0:y1, x0:x1]
                lum = patch.mean(axis=2)
                ring_px = (lum > 142.0) | (lum < 36.0)
                if ring_px.any():
                    patch[ring_px] = patch[ring_px] * 0.2 + fur_col * 0.8
                    patched += int(ring_px.sum())
            if patched:
                bio = io.BytesIO()
                Image.fromarray(np.clip(im, 0, 255).astype(np.uint8), "RGB").save(bio, "WEBP", quality=90)
                raw_w = bio.getvalue()
                while len(buf) % 4:
                    buf.append(0)
                off = len(buf); buf.extend(raw_w)
                bv["byteOffset"] = off; bv["byteLength"] = len(raw_w)
                print(f"  softened {patched} raccoon rump tail-ring texels toward fur {fur_col.round()}")

    # Overwrite POSITION in-place when vertex count is unchanged (keeps GLB file size lean!)
    idx_comp = 5123 if len(pos) < 65535 else 5125
    j_comp = 5121 if jts.dtype == np.uint8 else 5123
    w_comp = 5121 if wts.dtype == np.uint8 else (5123 if wts.dtype == np.uint16 else 5126)
    pa = g["accessors"][attrs["POSITION"]]
    pbv = g["bufferViews"][pa["bufferView"]]
    p_arr = pos.astype("<f4")
    if pa["count"] == len(p_arr) and pbv["byteLength"] == p_arr.nbytes and pa.get("byteOffset", 0) == 0:
        off = pbv.get("byteOffset", 0)
        buf[off:off + p_arr.nbytes] = p_arr.tobytes()
        pa["min"] = [float(x) for x in p_arr.min(axis=0)]
        pa["max"] = [float(x) for x in p_arr.max(axis=0)]
    else:
        attrs["POSITION"] = _append(g, buf, p_arr, 5126, "VEC3", 34962, mm=True)
        attrs["NORMAL"] = _append(g, buf, nrm.astype(np.float32), 5126, "VEC3", 34962)
        attrs["TEXCOORD_0"] = _append(g, buf, uv.astype(np.float32), 5126, "VEC2", 34962)
        attrs["JOINTS_0"] = _append(g, buf, jts, j_comp, "VEC4", 34962)
        attrs["WEIGHTS_0"] = _append(g, buf, wts, w_comp, "VEC4", 34962)
        if w_comp != 5126:
            g["accessors"][attrs["WEIGHTS_0"]]["normalized"] = True
        pr["indices"] = _append(g, buf, tris.reshape(-1).astype("<u2" if idx_comp == 5123 else "<u4"), idx_comp, "SCALAR", 34963)
    _save(out_path, g, buf)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    polish(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]))
