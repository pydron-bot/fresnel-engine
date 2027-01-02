"""Unit tests for the lathe tools brought together on feat/lathe-tools.

Verifies for each tool:
- no NaN values in POSITION, NORMAL, TEXCOORD_0, or WEIGHTS_0
- skin weights sum to 1.0 on skinned meshes
- no open boundary edges where the tool promises a closed shell
- clean error messages (non-zero exit, readable sentence, no traceback) on missing/wrong drawings
"""
from __future__ import annotations

import io
import json
import struct
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from glb import Glb  # noqa: E402
import hinges  # noqa: E402
import things  # noqa: E402


def _pad4(b: bytes, fill: bytes = b"\x00") -> bytes:
    return b + fill * (-len(b) % 4)


def _write_glb(path: Path, g: dict, buf: bytes) -> None:
    buf = _pad4(buf, b"\x00")
    g["buffers"][0]["byteLength"] = len(buf)
    js = _pad4(json.dumps(g, separators=(",", ":")).encode("utf-8"), b" ")
    total = 12 + 8 + len(js) + 8 + len(buf)
    with path.open("wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack("<II", len(buf), 0x004E4942))
        f.write(buf)


def _uv_sphere(center, radii, n_lon=20, n_lat=12):
    u = np.linspace(0, 2 * np.pi, n_lon, endpoint=False)
    v = np.linspace(0.08, np.pi - 0.08, n_lat)
    verts, nrms, uvs, tris = [], [], [], []
    verts.append([center[0], center[1] + radii[1], center[2]])
    nrms.append([0.0, 1.0, 0.0])
    uvs.append([0.5, 0.05])
    for iv, theta in enumerate(v):
        for iu, phi in enumerate(u):
            nx = np.sin(theta) * np.cos(phi)
            ny = np.cos(theta)
            nz = np.sin(theta) * np.sin(phi)
            verts.append([center[0] + nx * radii[0], center[1] + ny * radii[1], center[2] + nz * radii[2]])
            nrms.append([nx, ny, nz])
            uvs.append([0.05 + 0.9 * (iu / n_lon), 0.1 + 0.8 * ((iv + 1) / (n_lat + 1))])
    bot = len(verts)
    verts.append([center[0], center[1] - radii[1], center[2]])
    nrms.append([0.0, -1.0, 0.0])
    uvs.append([0.5, 0.95])
    for iu in range(n_lon):
        tris.append([0, 1 + (iu + 1) % n_lon, 1 + iu])
    for iv in range(n_lat - 1):
        r0 = 1 + iv * n_lon
        r1 = r0 + n_lon
        for iu in range(n_lon):
            inext = (iu + 1) % n_lon
            tris.append([r0 + iu, r0 + inext, r1 + iu])
            tris.append([r0 + inext, r1 + inext, r1 + iu])
    rl = 1 + (n_lat - 1) * n_lon
    for iu in range(n_lon):
        tris.append([bot, rl + iu, rl + (iu + 1) % n_lon])
    return (
        np.asarray(verts, np.float32),
        np.asarray(nrms, np.float32),
        np.asarray(uvs, np.float32),
        np.asarray(tris, np.uint32),
    )


def _encode_png(rgb: np.ndarray) -> bytes:
    bio = io.BytesIO()
    Image.fromarray(rgb.astype(np.uint8), "RGB").save(bio, "PNG")
    return bio.getvalue()


def _make_skinned_glb(path: Path, body_center, body_radii, joint_name="head", body_rgb=(170, 140, 110), with_arms=False, hair_top=False, with_orm_nrm=False) -> None:
    buf = bytearray()
    bvs, accs = [], []

    def add_arr(arr: np.ndarray, comp: int, kind: str, target: int | None = None, norm=False, minmax=False) -> int:
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        raw = arr.tobytes()
        buf.extend(raw)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        bvs.append(bv)
        acc = {"bufferView": len(bvs) - 1, "componentType": comp, "count": int(arr.shape[0]), "type": kind}
        if norm:
            acc["normalized"] = True
        if minmax:
            acc["min"] = [float(x) for x in arr.min(0)]
            acc["max"] = [float(x) for x in arr.max(0)]
        accs.append(acc)
        return len(accs) - 1

    def add_img(data: bytes) -> int:
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        buf.extend(data)
        bvs.append({"buffer": 0, "byteOffset": off, "byteLength": len(data)})
        return len(bvs) - 1

    pos, nrm, uv, tris = _uv_sphere(body_center, body_radii, n_lon=28, n_lat=18)
    jts = np.zeros((len(pos), 4), np.uint8)
    wts = np.zeros((len(pos), 4), np.uint8)
    wts[:, 0] = 255

    tex_arr = np.full((128, 128, 3), body_rgb, dtype=np.uint8)
    if hair_top:
        # Dark brown hair crown band for hair.py detection + cheek skin below.
        tex_arr[:60, :, :] = (46, 32, 24)
        tex_arr[60:, :, :] = (205, 162, 132)
    img_bv = add_img(_encode_png(tex_arr))
    images = [{"bufferView": img_bv, "mimeType": "image/png"}]
    textures = [{"source": 0}]
    materials = [{
        "name": "body_mat",
        "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "roughnessFactor": 0.85, "metallicFactor": 0.0},
    }]
    if with_orm_nrm:
        nrm_bv = add_img(_encode_png(np.full((64, 64, 3), (128, 128, 255), dtype=np.uint8)))
        orm_bv = add_img(_encode_png(np.full((64, 64, 3), (255, 220, 0), dtype=np.uint8)))
        images.extend([{"bufferView": nrm_bv, "mimeType": "image/png"}, {"bufferView": orm_bv, "mimeType": "image/png"}])
        textures.extend([{"source": 1}, {"source": 2}])
        materials[0]["normalTexture"] = {"index": 1}
        materials[0]["pbrMetallicRoughness"]["metallicRoughnessTexture"] = {"index": 2}

    meshes = [{
        "name": "body",
        "primitives": [{
            "attributes": {
                "POSITION": add_arr(pos, 5126, "VEC3", 34962, minmax=True),
                "NORMAL": add_arr(nrm, 5126, "VEC3", 34962),
                "TEXCOORD_0": add_arr(uv, 5126, "VEC2", 34962),
                "JOINTS_0": add_arr(jts, 5121, "VEC4", 34962),
                "WEIGHTS_0": add_arr(wts, 5121, "VEC4", 34962, norm=True),
            },
            "indices": add_arr(tris.reshape(-1), 5125, "SCALAR", 34963),
            "material": 0,
        }],
    }]
    nodes = [
        {"name": "root", "children": [1, 2]},
        {"name": joint_name, "translation": [float(body_center[0]), float(body_center[1]), float(body_center[2])]},
        {"name": "body", "mesh": 0, "skin": 0},
    ]

    if with_arms:
        apos, anrm, auv, atris = _uv_sphere((0.35, 1.0, 0.0), (0.04, 0.08, 0.04), n_lon=12, n_lat=8)
        ajts = np.zeros((len(apos), 4), np.uint8)
        awts = np.zeros((len(apos), 4), np.uint8)
        awts[:, 0] = 255
        arms_bv = add_img(_encode_png(np.full((64, 64, 3), (120, 90, 75), dtype=np.uint8)))
        images.append({"bufferView": arms_bv, "mimeType": "image/png"})
        textures.append({"source": len(images) - 1})
        materials.append({
            "name": "arms",
            "pbrMetallicRoughness": {"baseColorTexture": {"index": len(textures) - 1}, "roughnessFactor": 0.8},
        })
        meshes.append({
            "name": "arms",
            "primitives": [{
                "attributes": {
                    "POSITION": add_arr(apos, 5126, "VEC3", 34962, minmax=True),
                    "NORMAL": add_arr(anrm, 5126, "VEC3", 34962),
                    "TEXCOORD_0": add_arr(auv, 5126, "VEC2", 34962),
                    "JOINTS_0": add_arr(ajts, 5121, "VEC4", 34962),
                    "WEIGHTS_0": add_arr(awts, 5121, "VEC4", 34962, norm=True),
                },
                "indices": add_arr(atris.reshape(-1), 5125, "SCALAR", 34963),
                "material": len(materials) - 1,
            }],
        })
        nodes.append({"name": "arms", "mesh": 1, "skin": 0})
        nodes[0]["children"].append(len(nodes) - 1)

    ibm = np.eye(4, dtype=np.float32)
    ibm[3, :3] = -np.asarray(body_center, dtype=np.float32)
    ibm_acc = add_arr(ibm.reshape(1, 16), 5126, "MAT4")
    g = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": nodes,
        "meshes": meshes,
        "skins": [{"joints": [1], "inverseBindMatrices": ibm_acc}],
        "materials": materials,
        "textures": textures,
        "images": images,
        "accessors": accs,
        "bufferViews": bvs,
        "buffers": [{"byteLength": 0}],
    }
    _write_glb(path, g, bytes(buf))


def _make_blue_ear_sheet(path: Path) -> None:
    im = Image.new("RGB", (512, 128), (0, 0, 230))
    d = ImageDraw.Draw(im)
    for q in range(4):
        ox = q * 128
        d.polygon([(ox + 64, 14), (ox + 92, 62), (ox + 82, 114), (ox + 46, 114), (ox + 36, 62)], fill=(155, 118, 86))
        if q in (0, 3):
            d.polygon([(ox + 64, 28), (ox + 78, 66), (ox + 72, 108), (ox + 56, 108), (ox + 50, 66)], fill=(208, 178, 152))
    im.save(path, "PNG")


def _make_blue_fin_sheet(path: Path, upright: bool) -> None:
    im = Image.new("RGB", (512, 256), (0, 0, 230))
    d = ImageDraw.Draw(im)
    if upright:
        # Left half: stump points right; right half: mirrored, stump points left.
        d.polygon([(236, 108), (120, 22), (82, 34), (156, 128), (94, 224), (132, 234), (236, 148)], fill=(96, 104, 116))
        d.polygon([(276, 108), (392, 22), (430, 34), (356, 128), (418, 224), (380, 234), (276, 148)], fill=(96, 104, 116))
    else:
        for ox in (0, 256):
            d.polygon([(ox + 128, 36), (ox + 150, 96), (ox + 236, 170), (ox + 216, 198), (ox + 128, 158), (ox + 40, 198), (ox + 20, 170), (ox + 106, 96)], fill=(70, 78, 92))
    im.save(path, "PNG")


def _check_glb(path: Path, expect_skinned=False, check_closed=False) -> dict:
    g = Glb(str(path))
    doc = g.g
    stats = {"meshes": len(doc["meshes"]), "tris": 0}
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            for key in ("POSITION", "NORMAL", "TEXCOORD_0"):
                arr = g.acc(attrs[key])
                assert np.all(np.isfinite(arr)), f"{path.name}/{mesh['name']}: NaN/Inf in {key}"
            if expect_skinned and "WEIGHTS_0" in attrs:
                w = g.acc(attrs["WEIGHTS_0"]).astype(np.float64)
                assert np.all(np.isfinite(w)), f"{path.name}/{mesh['name']}: NaN/Inf in WEIGHTS_0"
                sums = w.sum(axis=1)
                assert np.allclose(sums, 1.0, atol=0.02), f"{path.name}/{mesh['name']}: weight sum range [{sums.min():.3f}, {sums.max():.3f}]"
            idx = g.acc(prim["indices"]).astype(np.int64).reshape(-1, 3)
            pos = g.acc(attrs["POSITION"])
            assert idx.max() < len(pos), f"{path.name}/{mesh['name']}: index out of range"
            stats["tris"] += len(idx)
            if check_closed:
                # Weld by quantized 0.1 mm coordinates so UV seams don't look like holes.
                _, remap = np.unique(np.round(pos * 10000).astype(np.int64), axis=0, return_inverse=True)
                edges = Counter()
                for a, b, c in remap[idx]:
                    if a == b or b == c or c == a:
                        continue
                    for u, v in ((a, b), (b, c), (c, a)):
                        edges[(min(u, v), max(u, v))] += 1
                open_edges = sum(1 for count in edges.values() if count == 1)
                assert open_edges == 0, f"{path.name}/{mesh['name']}: {open_edges} open boundary edges"
    return stats


def _run(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, *args], capture_output=True, text=True)


def _expect_fail_clean(*args: str, needle: str) -> None:
    r = _run(*args)
    assert r.returncode != 0, f"expected failure for {args}"
    msg = (r.stdout + r.stderr).strip()
    assert "Traceback" not in msg, f"raw traceback leaked for {args}:\n{msg}"
    assert needle.lower() in msg.lower(), f"expected {needle!r} in error message, got:\n{msg}"


def main() -> None:
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)

        # 1. hand_tone.py (people arms matched to cheeks)
        person = tmp / "person.glb"
        _make_skinned_glb(person, (0.0, 1.55, 0.0), (0.10, 0.13, 0.11), joint_name="head", with_arms=True, hair_top=True, with_orm_nrm=True)
        hands_out = tmp / "person_hands.glb"
        r = _run(str(HERE / "hand_tone.py"), str(person), str(hands_out))
        assert r.returncode == 0, r.stdout + r.stderr
        _check_glb(hands_out, expect_skinned=True, check_closed=True)
        _expect_fail_clean(str(HERE / "hand_tone.py"), str(tmp / "missing.glb"), str(tmp / "x.glb"), needle="not found")

        # 2. hair.py (alpha-cutout short-hair outline cards)
        hair_out = tmp / "person_hair.glb"
        r = _run(str(HERE / "hair.py"), str(person), str(hair_out), "--mode=short", "--outline-only", "--cards=120")
        assert r.returncode == 0, r.stdout + r.stderr
        _check_glb(hair_out, expect_skinned=True)
        hg = Glb(str(hair_out)).g
        hair_mat = next(m for m in hg["materials"] if m.get("alphaMode") == "MASK")
        assert hair_mat["alphaCutoff"] == 0.48
        _expect_fail_clean(str(HERE / "hair.py"), str(tmp / "missing.glb"), str(tmp / "x.glb"), needle="not found")

        # 3. ears.py (standalone 4-view ear attachment)
        doe = tmp / "doe.glb"
        _make_skinned_glb(doe, (0.0, 0.90, 0.25), (0.09, 0.10, 0.16), joint_name="Head", body_rgb=(150, 114, 82), with_orm_nrm=True)
        ear_sheet = tmp / "ear.png"
        _make_blue_ear_sheet(ear_sheet)
        doe_ears = tmp / "doe_ears.glb"
        r = _run(str(HERE / "ears.py"), str(doe), str(ear_sheet), str(doe_ears))
        assert r.returncode == 0, r.stdout + r.stderr
        ears_stats = _check_glb(doe_ears, expect_skinned=True)
        assert ears_stats["tris"] > _check_glb(doe)["tris"]
        _expect_fail_clean(str(HERE / "ears.py"), str(doe), str(tmp / "no_ear.png"), str(tmp / "x.glb"), needle="not found")
        blank = tmp / "blank.png"
        Image.new("RGB", (256, 64), (0, 0, 230)).save(blank, "PNG")
        _expect_fail_clean(str(HERE / "ears.py"), str(doe), str(blank), str(tmp / "x.glb"), needle="empty")

        # 4. antlers.py (default strip+tube AND folded --from-pedicles for buck/elk/moose)
        for sp in ("buck", "elk", "moose"):
            ant_out = tmp / f"{sp}_antlers.glb"
            r = _run(str(HERE / "antlers.py"), sp, str(doe), str(ant_out), "--from-pedicles")
            assert r.returncode == 0, f"{sp}: {r.stdout}{r.stderr}"
            st = _check_glb(ant_out, expect_skinned=True)
            assert st["tris"] > _check_glb(doe)["tris"]
        buck_strip = tmp / "buck_strip.glb"
        r = _run(str(HERE / "antlers.py"), "buck", str(doe), str(buck_strip))
        assert r.returncode == 0, r.stdout + r.stderr
        _check_glb(buck_strip, expect_skinned=True)
        _expect_fail_clean(str(HERE / "antlers.py"), "moose", str(doe), str(tmp / "x.glb"), needle="from-pedicles")
        _expect_fail_clean(str(HERE / "antlers.py"), "buck", str(tmp / "missing.glb"), str(tmp / "x.glb"), needle="not found")
        _expect_fail_clean(str(HERE / "antlers.py"), "zebra", str(doe), str(tmp / "x.glb"), needle="unknown species")

        # 5. flat.py (horizontal fluke default AND folded upright=1 shark tail)
        fish = tmp / "fish.glb"
        _make_skinned_glb(fish, (0.0, 0.0, 0.0), (0.14, 0.16, 0.90), joint_name="Spine", body_rgb=(82, 92, 108), with_orm_nrm=True)
        fluke_sheet = tmp / "flukes.png"
        _make_blue_fin_sheet(fluke_sheet, upright=False)
        flat_out = tmp / "whale_flat.glb"
        r = _run(str(HERE / "flat.py"), str(fish), str(fluke_sheet), str(flat_out))
        assert r.returncode == 0, r.stdout + r.stderr
        _check_glb(flat_out, expect_skinned=True)

        tail_sheet = tmp / "tail-fin.png"
        _make_blue_fin_sheet(tail_sheet, upright=True)
        up_out = tmp / "shark_up.glb"
        r = _run(str(HERE / "flat.py"), str(fish), str(tail_sheet), str(up_out), "upright=1", "height=0.34", "thick=0.14", "embed=0.055")
        assert r.returncode == 0, r.stdout + r.stderr
        _check_glb(up_out, expect_skinned=True)
        _expect_fail_clean(str(HERE / "flat.py"), str(fish), str(tmp / "no_fin.png"), str(tmp / "x.glb"), "upright=1", needle="not found")
        _expect_fail_clean(str(HERE / "flat.py"), str(fish), str(blank), str(tmp / "x.glb"), "upright=1", needle="empty")

        # 6. parts.py (coffee-mug.json recipe)
        mug_out = tmp / "parts_mug.glb"
        r = _run(str(HERE / "parts.py"), str(HERE / "props" / "coffee-mug.json"), str(mug_out), str(tmp / "parts_mug.raw.glb"))
        assert r.returncode == 0, r.stdout + r.stderr
        mug_stats = _check_glb(mug_out)
        assert mug_stats["tris"] > 0

        # 7. things.py (one procedural worn/held prop)
        fn, max_tris = things.BUILDERS["coffee-mug"]
        mb, atlas, extras = fn()
        raw_thing = tmp / "thing_mug.raw.glb"
        info = things.write_raw_glb(raw_thing, "coffee-mug", mb, atlas, extras, max_tris=max_tris)
        assert info["tris"] <= max_tris and "fit" in extras
        _check_glb(raw_thing)

        # 8. hinges.py (two closed rigid box shells with parent-child turning hinge)
        def _box_mesh(lo, hi):
            x0, y0, z0 = lo
            x1, y1, z1 = hi
            corners = np.array([
                [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
                [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
            ], dtype=np.float32)
            idx = np.array([
                [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
                [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6],
                [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5],
            ], dtype=np.uint32)
            nrm = np.tile(np.array([0.0, 1.0, 0.0], np.float32), (8, 1))
            uv = np.zeros((8, 2), np.float32)
            return {"pos": corners, "nor": nrm, "uv": uv, "idx": idx}

        hinged_out = tmp / "hinged.glb"
        spec = {
            "parts": {
                "door": {"parent": "body", "pivot": [0.5, 0, 0], "kind": "turn", "axis": [0, 1, 0], "range": [0, 70]},
            },
            "moves": {
                "open": {"duration": 1.0, "tracks": [{"part": "door", "values": [[0.0, 0.0], [1.0, 70.0]]}]},
            },
        }
        tex = np.full((64, 64, 3), 140, dtype=np.uint8)
        hinges.build_hinged_glb(
            {"body": _box_mesh((-0.5, 0, -0.2), (0.5, 1, 0.2)), "door": _box_mesh((0.5, 0, -0.2), (1.0, 1, 0.2))},
            spec,
            tex,
            np.full((64, 64, 3), (128, 128, 255), dtype=np.uint8),
            np.full((64, 64, 3), (255, 200, 0), dtype=np.uint8),
            hinged_out,
            max_tex=64,
        )
        _check_glb(hinged_out, check_closed=True)
        hdoc = Glb(str(hinged_out)).g
        assert any(a["name"] == "open" for a in hdoc.get("animations", []))

        # 9. make.py stops cleanly when source/head.png is missing (no silent skip).
        fig = tmp / "fig"
        (fig / "source").mkdir(parents=True)
        _expect_fail_clean(str(HERE / "make.py"), str(fig), str(tmp / "out.glb"), f"model={person}", "from=build", needle="no source/head.png")

    print("PASS: test-lathe-tools.py (hand_tone, hair, ears, antlers, flat, parts, things, hinges, make)")


if __name__ == "__main__":
    main()
