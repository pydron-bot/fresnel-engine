"""Build both versions of the Studio seat. Run at repository root in background Blender."""
from pathlib import Path
import bpy

out = Path(__file__).resolve().parents[2] / 'examples/public/studio-samples'


def make(revised):
    bpy.ops.wm.read_factory_settings(use_empty=True)

    def finish(name, rgb, metal=0):
        material = bpy.data.materials.new(name)
        shader = material.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = (*rgb, 1)
        shader.inputs["Metallic"].default_value = metal
        shader.inputs["Roughness"].default_value = .48
        return material

    timber = finish("Oak", (.62, .25, .07) if not revised else (.3, .12, .042))
    grain = finish("Sunlit edge", (.79, .42, .15))
    steel = finish("Enamel", (.025, .10, .105), .55)
    trim = finish("Brass", (.89, .53, .13), .7)

    def beam(name, x, y, z, w, d, h, mat, radius=.009):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
        obj = bpy.context.object
        obj.name = name
        obj.dimensions = (w, d, h)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        obj.data.materials.append(mat)
        bevel = obj.modifiers.new(name="Soft edge", type="BEVEL")
        bevel.width, bevel.segments = radius, 2
        return obj

    width = 2.2 if revised else 1.92
    for row in range(5):
        center = row == 2
        plank = beam("Middle" if center else f"Board {row}", 0, (row-2)*.108, .448, width, .099, .044, timber)
        if center:
            plank["fresnel_id"] = "seat"
            if revised:
                plank.name = "Seat plank"
                # Apply the new origin without moving the surface.
                bpy.context.scene.cursor.location = (.15, 0, .448)
                bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    for side in (-1, 1):
        x = side * (width / 2 - .21)
        beam(f"Cradle {side}", x, 0, .394, .074, .53, .066, steel)
        for end in (-1, 1):
            beam(f"Foot {side} {end}", x, end*.20, .195, .065, .069, .39, steel)
            beam(f"Pad {side} {end}", x, end*.20, .018, .11, .12, .036, steel)
        beam(f"Back post {side}", x, .278, .693, .066, .055, .62, steel)
        if revised:
            beam(f"Side {side}", x, -.16, .545, .055, .055, .29, steel)
            beam(f"Arm {side}", x, .02, .712, .09, .53, .055, timber)
    for row in range(3):
        beam(f"Back {row}", 0, .226, .64 + row*.146, width, .042, .13, timber if row != 2 else grain)
        for side in (-1, 1):
            beam(f"Fastener {row} {side}", side*(width/2-.21), .202, .64 + row*.146, .027, .014, .027, trim, .005)
    if revised:
        beam("Plate", 0, .20, .932, .26, .016, .075, trim)
    path = out / ('park-bench-wide.glb' if revised else 'park-bench.glb')
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', export_apply=True,
                              export_extras=True, export_yup=True, export_animations=False, export_texcoords=False)


make(False)
make(True)
