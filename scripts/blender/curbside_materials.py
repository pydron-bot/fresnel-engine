"""Bake the Curbside sRGB base color maps. See source/README.md for the Blender command."""

import json
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / 'examples/public/assets/curbside/materials'
NAMES = ('asphalt', 'concrete', 'brick', 'metal', 'grass', 'soil')
BUDGET = {1024: 2048 * 1024, 512: 550 * 1024}
QUALITY = 82


def load_rgb(path, side):
    image = bpy.data.images.load(str(path), check_existing=False)
    if tuple(image.size) != (side, side) or image.depth != 24 or image.colorspace_settings.name != 'sRGB':
        raise ValueError(f'Expected {side} × {side} opaque 8-bit sRGB at {path}')
    return image


def measure(path, side):
    # Measure the decoded output including downsampling and codec losses. Blender exposes
    # this byte-backed image as normalized sRGB. Linearize per pixel before averaging.
    image = load_rgb(path, side)
    pixels = np.empty(side * side * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    rgb = pixels.reshape(-1, 4)[:, :3]
    linear = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    mean = linear.mean(axis=0, dtype=np.float64)
    return {
        'bytes': path.stat().st_size,
        'meanSrgb': rgb.mean(axis=0, dtype=np.float64).round(6).tolist(),
        'meanLinear': mean.round(6).tolist(),
        'luminance': round(float(mean @ [0.2126, 0.7152, 0.0722]), 6),
    }


def bake():
    OUT.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.view_settings.view_transform = 'Standard'
    settings = scene.render.image_settings
    settings.file_format = 'WEBP'
    settings.color_mode = 'RGB'
    settings.quality = QUALITY

    files = {}
    for side, limit in BUDGET.items():
        total = 0
        for name in NAMES:
            image = load_rgb(HERE / 'source' / f'{name}.png', 1024)
            if side != 1024:
                image.scale(side, side)
            settings.quality = 72 if name in ('grass', 'soil') else QUALITY
            path = OUT / f'{name}-{side}.webp'
            image.save_render(str(path), scene=scene)
            bpy.data.images.remove(image)
            files[path.name] = measure(path, side)
            files[path.name]['quality'] = settings.quality
            total += files[path.name]['bytes']
        print(f'{side} px maps: {total} / {limit} bytes')
        if total >= limit:
            raise ValueError(f'{side} px maps exceed texture budget')

    manifest = {'colorSpace': 'sRGB', 'quality': QUALITY, 'files': files}
    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    bake()
