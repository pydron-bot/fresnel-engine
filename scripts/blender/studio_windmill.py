"""Build the Studio worlds model sample: a small trail windmill with one looping clip.

Original geometry, made here from primitives. No textures, so the GLB stays small and
self-contained. Run through `node scripts/blender/build-studio-sample.mjs`, or directly:

    blender --background --factory-startup --python scripts/blender/studio_windmill.py

With the `bpy` wheel (Blender as a Python module) `python scripts/blender/studio_windmill.py`
works the same way.
"""

import math
import os
import sys
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
OUT = Path(os.environ.get('STUDIO_SAMPLE_OUT', HERE.parents[1] / 'examples/public/studio-samples/trail-windmill.glb'))
FPS = 30
TURN_FRAMES = 120  # one revolution in four seconds


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = TURN_FRAMES + 1
    scene.unit_settings.system = 'METRIC'


def material(name, color, roughness=0.8, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    return mat


def finish(obj, mat, name, parent=None):
    obj.name = name
    obj.data.name = name
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = False
    if parent is not None:
        obj.parent = parent
    return obj


def apply_transform(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def build():
    reset()
    timber = material('Timber', (0.36, 0.22, 0.13))
    stone = material('Stone', (0.47, 0.46, 0.43), 0.95)
    sail = material('Sail', (0.86, 0.81, 0.68), 0.9)
    trim = material('Trim', (0.95, 0.55, 0.22), 0.55)
    iron = material('Iron', (0.16, 0.17, 0.19), 0.45, 0.8)

    # Blender is Z-up; the glTF exporter converts to Y-up. The model stands on its origin.
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.7, depth=0.5, location=(0, 0, 0.25))
    base = finish(bpy.context.object, stone, 'Base')

    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.55, radius2=0.32, depth=2.4, location=(0, 0, 1.7))
    tower = finish(bpy.context.object, timber, 'Tower')

    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.46, radius2=0.0, depth=0.6, location=(0, 0, 3.2))
    roof = finish(bpy.context.object, trim, 'Roof')

    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.2, 0.7))
    door = finish(bpy.context.object, iron, 'Door')
    door.scale = (0.32, 0.5, 0.56)
    door.location = (0, -0.5, 0.78)
    apply_transform(door)

    # The rotor turns about the windmill's local -Y axis (glTF +Z faces the viewer after export).
    bpy.ops.object.empty_add(type='PLAIN_AXES', location=(0, -0.48, 2.55))
    rotor = bpy.context.object
    rotor.name = 'Rotor'

    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.13, depth=0.22, location=(0, 0, 0))
    hub = finish(bpy.context.object, iron, 'Hub', rotor)
    hub.rotation_euler = (math.pi / 2, 0, 0)
    apply_transform(hub)
    hub.location = (0, 0, 0)

    for i in range(4):
        angle = i * math.pi / 2
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
        arm = finish(bpy.context.object, timber, f'Arm {i + 1}', rotor)
        arm.scale = (0.08, 0.06, 1.25)
        apply_transform(arm)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
        blade = finish(bpy.context.object, sail, f'Sail {i + 1}', rotor)
        blade.scale = (0.34, 0.02, 0.9)
        apply_transform(blade)
        for obj, reach, side in ((arm, 0.66, 0.0), (blade, 0.82, 0.2)):
            obj.location = (math.sin(angle) * reach + math.cos(angle) * side, -0.04, math.cos(angle) * reach - math.sin(angle) * side)
            obj.rotation_euler = (0, angle, 0)

    rotor.rotation_mode = 'XYZ'
    rotor.rotation_euler = (0, 0, 0)
    rotor.keyframe_insert('rotation_euler', index=1, frame=1)
    rotor.rotation_euler = (0, -2 * math.pi, 0)
    rotor.keyframe_insert('rotation_euler', index=1, frame=TURN_FRAMES + 1)
    action = rotor.animation_data.action
    action.name = 'Turn'
    set_linear(rotor)
    return [base, tower, roof, door, rotor]


def set_linear(obj):
    """Constant speed. Blender 4.4 moved F-curves into layered actions; support both layouts."""
    action = obj.animation_data.action
    curves = []
    if hasattr(action, 'fcurves') and len(getattr(action, 'fcurves', [])):
        curves = list(action.fcurves)
    else:
        for layer in getattr(action, 'layers', []):
            for strip in layer.strips:
                for bag in strip.channelbags:
                    curves.extend(bag.fcurves)
    if not curves:
        raise RuntimeError('No animation curves to set')
    for curve in curves:
        for key in curve.keyframe_points:
            key.interpolation = 'LINEAR'


def export():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=str(OUT),
        export_format='GLB',
        use_selection=False,
        export_yup=True,
        export_apply=True,
        export_animations=True,
        export_force_sampling=True,
        export_frame_range=True,
        export_texcoords=False,
        export_normals=True,
        export_materials='EXPORT',
        export_cameras=False,
        export_lights=False,
    )
    size = OUT.stat().st_size
    print(f'Wrote {OUT} ({size} bytes)')
    if size > 96 * 1024:
        raise RuntimeError('Sample is larger than its 96 KiB budget')


if __name__ == '__main__':
    try:
        build()
        export()
    except Exception as error:  # Blender ignores exit codes from uncaught errors without --python-exit-code
        print(error, file=sys.stderr)
        raise
