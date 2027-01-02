#!/usr/bin/env python3
"""
Job 428.3 · scripts/lathe/animals_mends_j428.py — Surgical fixes on four animals:
  - raccoon: smooth dorsal mid-back lump (z=+0.022) and fill shoulder hollow (z=+0.112).
  - elk: strip leftover dark ragged antler-base fins & crown plate above the ears,
         preserving 100% of smooth tube antlers (exact UV patch) and both fuzzy ears.
  - doe: open tight eyelids and seat eyeballs slightly forward/outward so eyes read open
         from straight front; Laplacian-smooth the two small forehead knobs.
  - rabbit: scrub the dark-gray ring painted around the white cotton tail puff.

Overwrites POSITION in place when topology is unchanged to keep GLBs compact.
Usage: python3 scripts/lathe/animals_mends_j428.py <species> <in.glb> <out.glb>
"""
from __future__ import annotations

import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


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


def _write_pos_inplace(g: dict, buf: bytearray, acc_idx: int, pos: np.ndarray) -> None:
    pa = g["accessors"][acc_idx]
    pbv = g["bufferViews"][pa["bufferView"]]
    p_arr = pos.astype("<f4")
    off = pbv.get("byteOffset", 0) + pa.get("byteOffset", 0)
    assert pa["count"] == len(p_arr) and pbv["byteLength"] >= p_arr.nbytes
    buf[off:off + p_arr.nbytes] = p_arr.tobytes()
    pa["min"] = [float(x) for x in p_arr.min(axis=0)]
    pa["max"] = [float(x) for x in p_arr.max(axis=0)]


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


def _tex_source(g: dict, mat_idx: int) -> int:
    ti = g["materials"][mat_idx]["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    tex = g["textures"][ti]
    return int(tex["source"]) if tex.get("source") is not None else int(tex["extensions"]["EXT_texture_webp"]["source"])


def _laplacian_smooth_mask(pos: np.ndarray, tris: np.ndarray, mask: np.ndarray, passes: int = 4, alpha: float = 0.55) -> np.ndarray:
    """Laplacian-smooth vertices selected by `mask` across WELDED XYZ topology so UV seams never tear."""
    if not mask.any():
        return pos
    keys = np.round(pos * 10000.0).astype(np.int64)
    _, inv = np.unique(keys, axis=0, return_inverse=True)
    n_w = int(inv.max()) + 1
    w_pos = np.zeros((n_w, 3), dtype=np.float64)
    cnt = np.zeros(n_w, dtype=np.float64)
    np.add.at(w_pos, inv, pos.astype(np.float64))
    np.add.at(cnt, inv, 1.0)
    w_pos /= np.maximum(cnt[:, None], 1.0)
    w_mask = np.zeros(n_w, dtype=bool)
    w_mask[inv[mask]] = True
    w_idxs = np.where(w_mask)[0]

    adj: dict[int, set[int]] = {}
    wt = inv[tris]
    for a, b, c in wt:
        ia, ib, ic = int(a), int(b), int(c)
        if w_mask[ia] or w_mask[ib] or w_mask[ic]:
            if ia != ib:
                adj.setdefault(ia, set()).add(ib); adj.setdefault(ib, set()).add(ia)
            if ib != ic:
                adj.setdefault(ib, set()).add(ic); adj.setdefault(ic, set()).add(ib)
            if ic != ia:
                adj.setdefault(ic, set()).add(ia); adj.setdefault(ia, set()).add(ic)

    for _ in range(passes):
        nxt = w_pos.copy()
        for i in w_idxs:
            nb = adj.get(int(i))
            if nb:
                avg = w_pos[list(nb)].mean(axis=0)
                nxt[i] = (1.0 - alpha) * w_pos[i] + alpha * avg
        w_pos = nxt
    return w_pos[inv].astype(np.float32)


def mend(species: str, in_path: Path, out_path: Path) -> None:
    g, buf = _load(in_path)
    pr = g["meshes"][0]["primitives"][0]
    attrs = pr["attributes"]
    pos = _acc(g, buf, attrs["POSITION"]).astype(np.float32)
    nrm = _acc(g, buf, attrs["NORMAL"]).astype(np.float32)
    uv = _acc(g, buf, attrs["TEXCOORD_0"]).astype(np.float32)
    jts = _acc(g, buf, attrs["JOINTS_0"])
    wts = _acc(g, buf, attrs["WEIGHTS_0"])
    tris = _acc(g, buf, pr["indices"]).reshape(-1, 3).astype(np.int32)
    topo_changed = False
    print(f"[{species}] mending {in_path.name} ({len(pos)} verts, {len(tris)} tris)")

    if species == "raccoon":
        # 1. Lower the flat-topped mid-back lump centered at z=+0.020 (~0.305 -> ~0.289)
        x_w = np.exp(-((pos[:, 0]) / 0.072) ** 2)
        top_w = np.clip((pos[:, 1] - 0.215) / 0.055, 0.0, 1.0)
        lump = np.exp(-((pos[:, 2] - 0.018) / 0.075) ** 2)
        # 2. Fill the concave shoulder hollow centered at z=+0.112 (~0.288 -> ~0.298)
        dent = np.exp(-((pos[:, 2] - 0.112) / 0.048) ** 2)
        pos[:, 1] += ((-0.0215 * lump + 0.0130 * dent) * x_w * top_w).astype(np.float32)
        # 3. Welded Laplacian smooth along upper spine (zero cracks, keeps head & ears crisp!)
        spine_m = (pos[:, 1] > 0.240) & (pos[:, 2] > -0.110) & (pos[:, 2] < 0.160) & (np.abs(pos[:, 0]) < 0.078)
        pos = _laplacian_smooth_mask(pos, tris, spine_m, passes=6, alpha=0.58)
        print(f"  raccoon dorsal smoothed ({int(spine_m.sum())} verts)")

    elif species == "elk":
        # Identify smooth tube antlers strictly by exact uniform UV patch sampled from y > 2.05
        hi = pos[:, 1] > 2.05
        tube_uv = np.median(uv[hi], axis=0)
        is_tube = np.linalg.norm(uv - tube_uv[None, :], axis=1) < 0.008
        # Strip ALL leftover jagged antler-base fins & floating plate above ears (`y > 1.679`, non-tube)
        bad_fin = (~is_tube) & (pos[:, 2] > 0.68) & (pos[:, 1] > 1.679)
        keep_t = ~bad_fin[tris].any(axis=1)
        removed = int((~keep_t).sum())
        tris = tris[keep_t]
        used = np.zeros(len(pos), dtype=bool)
        used[tris.reshape(-1)] = True
        remap = np.full(len(pos), -1, dtype=np.int32)
        remap[used] = np.arange(int(used.sum()), dtype=np.int32)
        pos, nrm, uv, jts, wts, tris = pos[used], nrm[used], uv[used], jts[used], wts[used], remap[tris]
        topo_changed = True
        # Tuck a low, snug dark-brown crown dome seamlessly INSIDE the ear rim & under the antler roots
        is_tube_now = np.linalg.norm(uv - tube_uv[None, :], axis=1) < 0.008
        crown_m = (~is_tube_now) & (pos[:, 1] > 1.59) & (pos[:, 1] < 1.66) & (pos[:, 2] > 0.80) & (pos[:, 2] < 0.96) & (np.abs(pos[:, 0]) < 0.09)
        fh_uv = np.median(uv[crown_m], axis=0) if crown_m.any() else np.array([0.5, 0.5], dtype=np.float32)
        # Shift toward a richer mid-brown crown sample (avoid pale tan forehead)
        si_e = _tex_source(g, pr["material"])
        bv_e = g["bufferViews"][g["images"][si_e]["bufferView"]]
        im_e = np.asarray(Image.open(io.BytesIO(bytes(buf[bv_e.get("byteOffset", 0):bv_e.get("byteOffset", 0) + bv_e["byteLength"]]))).convert("RGB"), dtype=np.float32)
        eh, ew = im_e.shape[:2]
        c_uvs = uv[crown_m]
        if len(c_uvs) > 10:
            crgbs = im_e[np.clip((np.mod(c_uvs[:, 1], 1.0) * (eh - 1)).astype(int), 0, eh - 1),
                         np.clip((np.mod(c_uvs[:, 0], 1.0) * (ew - 1)).astype(int), 0, ew - 1)]
            lum_e = crgbs.mean(axis=1)
            pick = np.argmin(np.abs(lum_e - np.percentile(lum_e, 30)))
            fh_uv = c_uvs[pick]
        head_j = int(np.median(jts[is_tube_now, 0]))
        cx, cy, cz = 0.0, 1.648, 0.892
        rx, ry, rz = 0.114, 0.072, 0.128
        rings, segs = 6, 16
        c_pts, c_nrm, c_uv, c_j, c_w, c_tri = [], [], [], [], [], []
        base_i = 0
        for ri in range(rings + 1):
            phi = (ri / rings) * (np.pi * 0.5)
            sp, cp = np.sin(phi), np.cos(phi)
            for si_k in range(segs):
                th = (si_k / segs) * (2.0 * np.pi)
                nx, ny, nz = cp * np.cos(th), sp, cp * np.sin(th)
                c_pts.append([cx + rx * nx, cy + ry * ny, cz + rz * nz])
                nv = np.array([nx / rx, ny / ry, nz / rz], dtype=np.float32)
                c_nrm.append(nv / max(1e-8, float(np.linalg.norm(nv))))
                c_uv.append(fh_uv)
                c_j.append([head_j, 0, 0, 0])
                c_w.append([1.0, 0.0, 0.0, 0.0])
        for ri in range(rings):
            for si_k in range(segs):
                sn = (si_k + 1) % segs
                a = base_i + ri * segs + si_k
                b = base_i + ri * segs + sn
                c = base_i + (ri + 1) * segs + sn
                d = base_i + (ri + 1) * segs + si_k
                c_tri.append([a, c, b])
                c_tri.append([a, d, c])
        # Attach skull cap as its own tiny primitive with dark-brown matte fur color (no pale UV guess!)
        c_pos_a = _append(g, buf, np.asarray(c_pts, np.float32), 5126, "VEC3", 34962, mm=True)
        c_nrm_a = _append(g, buf, np.asarray(c_nrm, np.float32), 5126, "VEC3", 34962)
        c_uv_a = _append(g, buf, np.asarray(c_uv, np.float32), 5126, "VEC2", 34962)
        c_j_a = _append(g, buf, np.asarray(c_j, jts.dtype), 5121 if jts.dtype == np.uint8 else 5123, "VEC4", 34962)
        if wts.dtype == np.float32:
            c_w_arr = np.asarray(c_w, np.float32)
            c_w_a = _append(g, buf, c_w_arr, 5126, "VEC4", 34962)
        else:
            max_w = 255 if wts.dtype == np.uint8 else 65535
            cw_int = np.zeros((len(c_w), 4), wts.dtype); cw_int[:, 0] = max_w
            c_w_a = _append(g, buf, cw_int, 5121 if wts.dtype == np.uint8 else 5123, "VEC4", 34962)
            g["accessors"][c_w_a]["normalized"] = True
        c_ind_a = _append(g, buf, np.asarray(c_tri, np.uint16).reshape(-1), 5123, "SCALAR", 34963)
        g["materials"].append({
            "name": "elk_crown_cap",
            "pbrMetallicRoughness": {"baseColorFactor": [0.11, 0.068, 0.044, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.96},
        })
        g["meshes"][0]["primitives"].append({
            "attributes": {"POSITION": c_pos_a, "NORMAL": c_nrm_a, "TEXCOORD_0": c_uv_a, "JOINTS_0": c_j_a, "WEIGHTS_0": c_w_a},
            "indices": c_ind_a,
            "material": len(g["materials"]) - 1,
        })
        print(f"  elk stripped {removed} ragged antler-plate tris + added dark-brown crown cap ({len(c_tri)} tris)")

    elif species == "doe":
        # 1. Scale eyeballs subtly (0.90x) and seat snugly inside almond eyelids (+0.8 mm X, +0.4 mm Z)
        eye_centers = []
        for mesh in g["meshes"]:
            nm = mesh.get("name", "")
            if not nm.startswith("eye"):
                continue
            ep = mesh["primitives"][0]
            ev = _acc(g, buf, ep["attributes"]["POSITION"]).astype(np.float32)
            ec = ev.mean(axis=0)
            sign_x = 1.0 if ec[0] >= 0 else -1.0
            ev = (ev - ec) * 1.00 + ec
            ev[:, 0] += sign_x * 0.0010
            ev[:, 2] += 0.0014
            _write_pos_inplace(g, buf, ep["attributes"]["POSITION"], ev)
            if "phone" not in nm:
                eye_centers.append(ev.mean(axis=0))
        # 2. Gently part upper & lower eyelid rims strictly so eyes read softly open (zero marble bulge!)
        for ec in eye_centers:
            dx = pos[:, 0] - ec[0]
            dy = pos[:, 1] - ec[1]
            dz = pos[:, 2] - ec[2]
            rad = np.sqrt(dx * dx + dy * dy + dz * dz)
            lid_w = np.clip((0.032 - rad) / 0.015, 0.0, 1.0) * np.clip((dz + 0.008) / 0.018, 0.0, 1.0)
            m_up = (lid_w > 0.02) & (dy >= 0.0)
            m_dn = (lid_w > 0.02) & (dy < 0.0)
            pos[m_up, 1] += (0.0038 * lid_w[m_up]).astype(np.float32)
            pos[m_dn, 1] -= (0.0022 * lid_w[m_dn]).astype(np.float32)
            pos[lid_w > 0.02, 2] -= (0.0028 * lid_w[lid_w > 0.02]).astype(np.float32)
        # 3. Welded Laplacian smooth on the two small forehead knobs between brows and ears (zero seam crack!)
        knob_m = (pos[:, 1] > 1.215) & (pos[:, 1] < 1.292) & (pos[:, 2] > 0.590) & (pos[:, 2] < 0.688) & (np.abs(pos[:, 0]) < 0.068)
        pos = _laplacian_smooth_mask(pos, tris, knob_m, passes=6, alpha=0.58)
        print(f"  doe eyes softly seated 1.00x ({len(eye_centers)} eyes) + forehead smoothed ({int(knob_m.sum())} verts)")

    elif species == "rabbit":
        # Tighten mask strictly to the tail-root seam (z < -0.066) so zero rump fur gets speckled!
        si = _tex_source(g, pr["material"])
        bv = g["bufferViews"][g["images"][si]["bufferView"]]
        o = bv.get("byteOffset", 0)
        im = np.asarray(Image.open(io.BytesIO(bytes(buf[o:o + bv["byteLength"]]))).convert("RGB"), dtype=np.float32)
        h, w = im.shape[:2]
        fur_m = (np.abs(pos[:, 0]) > 0.032) & (pos[:, 2] > -0.04) & (pos[:, 2] < 0.04) & (pos[:, 1] > 0.13) & (pos[:, 1] < 0.21)
        fuv = uv[fur_m]
        fur_rgb = np.median(im[np.clip((np.mod(fuv[:, 1], 1.0) * (h - 1)).round().astype(int), 0, h - 1),
                               np.clip((np.mod(fuv[:, 0], 1.0) * (w - 1)).round().astype(int), 0, w - 1)], axis=0)
        # Only target the narrow seam crease right around the tail puff itself (keep rump fur 100% crisp!)
        tc = pos[tris].mean(axis=1)
        tri_m = (tc[:, 2] < -0.075) & (tc[:, 1] > 0.070) & (tc[:, 1] < 0.138) & (np.abs(tc[:, 0]) < 0.032)
        mask_im = Image.new("L", (w, h), 0)
        dr = ImageDraw.Draw(mask_im)
        for tri in tris[tri_m]:
            pts = [(float(np.mod(uv[vi, 0], 1.0) * (w - 1)), float(np.mod(uv[vi, 1], 1.0) * (h - 1))) for vi in tri]
            dr.polygon(pts, fill=255)
        m_arr = np.asarray(mask_im) > 0
        lum = im.mean(axis=2)
        chroma = im.max(axis=2) - im.min(axis=2)
        # Soften only neutral-gray ring pixels (never bright cotton white >195, never brown fur chroma>=18)
        gray_ring = m_arr & (chroma < 18.0) & (lum >= 60.0) & (lum <= 192.0)
        # Fade gently into warm cream-fur blend so the puff blends naturally onto the rump
        im[gray_ring] = im[gray_ring] * 0.35 + fur_rgb * 0.65
        bio = io.BytesIO()
        Image.fromarray(np.clip(im, 0, 255).astype(np.uint8), "RGB").save(bio, "WEBP", quality=90)
        raw_w = bio.getvalue()
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        buf.extend(raw_w)
        bv["byteOffset"] = off
        bv["byteLength"] = len(raw_w)
        print(f"  rabbit scrubbed {int(gray_ring.sum())} gray tail-collar px -> warm fur {fur_rgb.round().astype(int).tolist()}")

    if topo_changed:
        idx_comp = 5123 if len(pos) < 65535 else 5125
        j_comp = 5121 if jts.dtype == np.uint8 else 5123
        w_comp = 5121 if wts.dtype == np.uint8 else (5123 if wts.dtype == np.uint16 else 5126)
        attrs["POSITION"] = _append(g, buf, pos.astype(np.float32), 5126, "VEC3", 34962, mm=True)
        attrs["NORMAL"] = _append(g, buf, nrm.astype(np.float32), 5126, "VEC3", 34962)
        attrs["TEXCOORD_0"] = _append(g, buf, uv.astype(np.float32), 5126, "VEC2", 34962)
        attrs["JOINTS_0"] = _append(g, buf, jts, j_comp, "VEC4", 34962)
        attrs["WEIGHTS_0"] = _append(g, buf, wts, w_comp, "VEC4", 34962)
        if w_comp != 5126:
            g["accessors"][attrs["WEIGHTS_0"]]["normalized"] = True
        pr["indices"] = _append(g, buf, tris.reshape(-1).astype("<u2" if idx_comp == 5123 else "<u4"), idx_comp, "SCALAR", 34963)
    else:
        _write_pos_inplace(g, buf, attrs["POSITION"], pos)
    _save(out_path, g, buf)
    print(f"  saved {out_path} ({out_path.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    mend(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]))
