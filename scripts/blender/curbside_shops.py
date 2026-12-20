"""Pack Curbside shop interiors for Three.js. Run instructions in shops/README.md."""

from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / 'examples/public/assets/curbside/materials'
# Blender pixels start at the bottom left, just like UVs with TextureLoader's flipY enabled.
SHOPS = ('cafe', 'florist', 'records', 'workshop')
BUDGET = {512: 200 * 1024, 1024: 600 * 1024}


def load_rgb(path, size, target):
    image = bpy.data.images.load(str(path), check_existing=False)
    if tuple(image.size) != (size, size) or image.depth != 24 or image.colorspace_settings.name != 'sRGB':
        raise ValueError(f'Expected {size} × {size} opaque 8-bit sRGB at {path}')
    if target != size:
        image.scale(target, target)
    rgba = np.empty((target, target, 4), dtype=np.float32)
    image.pixels.foreach_get(rgba.ravel())
    bpy.data.images.remove(image)
    return rgba


def panel(pixels, index, side):
    row, col = divmod(index, 2)
    return pixels[row * side:(row + 1) * side, col * side:(col + 1) * side]


def pack(side, scene):
    # Downsample separately so the filter cannot pull color from an adjacent shop.
    width = 2 * side
    pixels = np.empty((width, width, 4), dtype=np.float32)
    for index, name in enumerate(SHOPS):
        panel(pixels, index, side)[:] = load_rgb(HERE / 'shops' / f'{name}.png', 1024, side)

    path = OUT / f'shops-{side}.webp'
    atlas = bpy.data.images.new('Shops', width=width, height=width, alpha=False, float_buffer=False)
    atlas.colorspace_settings.name = 'sRGB'
    atlas.pixels.foreach_set(pixels.ravel())
    atlas.save_render(str(path), scene=scene)
    bpy.data.images.remove(atlas)

    # Check each decoded panel against its original to catch swapped axes, flips or a color transform.
    decoded = load_rgb(path, width, width)
    for index, name in enumerate(SHOPS):
        error = np.abs(panel(decoded, index, side) - panel(pixels, index, side))
        mae = error[:, :, :3].mean()
        print(f'{name} {mae:.4f}')
        if mae > 0.05:
            raise ValueError(f'{path.name} {name} mean color error {mae:.4f} exceeds 0.05')

    size = path.stat().st_size
    print(f'{path.name} {size} / {BUDGET[side]} bytes')
    if size >= BUDGET[side]:
        raise ValueError(f'{path.name} exceeds its texture budget')


def bake():
    OUT.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.view_settings.view_transform = 'Standard'
    settings = scene.render.image_settings
    settings.file_format = 'WEBP'
    settings.color_mode = 'RGB'
    settings.quality = 82
    for side in BUDGET:
        pack(side, scene)


if __name__ == '__main__':
    bake()
