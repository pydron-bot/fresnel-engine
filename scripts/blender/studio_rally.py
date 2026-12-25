"""Export just the original sports body from the Curbside fleet for the Studio track.
blender --background --factory-startup --python scripts/blender/studio_rally.py
"""
from pathlib import Path
import math
import bpy

public = Path(__file__).resolve().parents[2] / 'examples/public'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(public / 'assets/curbside/coachwork.glb'))
bpy.ops.object.select_all(action='DESELECT')
car = bpy.data.objects['sports']
car.rotation_mode = 'XYZ'
car.rotation_euler.z = math.pi
for obj in (car, *car.children_recursive):
    obj.select_set(True)
paint = bpy.data.materials['paint']
paint.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (1, .15, .035, 1)
bpy.ops.export_scene.gltf(filepath=str(public / 'studio-samples/rally.glb'), use_selection=True,
                         export_format='GLB', export_animations=False, export_yup=True)
