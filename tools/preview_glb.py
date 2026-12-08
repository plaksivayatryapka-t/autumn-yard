"""Render quick workbench previews of a GLB: blender -b --python tools/preview_glb.py -- in.glb out_prefix [dist]"""
import sys, math
import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
src, prefix = args[0], args[1]
dist = float(args[2]) if len(args) > 2 else 1.1
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
dg = bpy.context.evaluated_depsgraph_get()
for o in objs:
    ev = o.evaluated_get(dg)
    for v in ev.to_mesh().vertices:
        w = o.matrix_world @ v.co
        mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
center = (mn + mx) / 2
if len(args) > 3:  # explicit focus point in blender coords "x,y,z"
    center = Vector(tuple(float(t) for t in args[3].split(',')))
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'MATERIAL'
scene.display.shading.single_color = (0.75, 0.7, 0.62)
scene.display.shading.show_cavity = True
scene.render.resolution_x = 900; scene.render.resolution_y = 700
scene.world = bpy.data.worlds.new('w'); scene.world.color = (0.2, 0.2, 0.22)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
scene.collection.objects.link(cam); scene.camera = cam
cam.data.lens = 50
views = {'side': (1, 0, 0.15), 'front': (0, -1, 0.1), 'q34': (0.8, -0.7, 0.45), 'top': (0.01, 0, 1)}
for name, d in views.items():
    d = Vector(d).normalized()
    cam.location = center + d * dist
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = f'{prefix}_{name}.png'
    bpy.ops.render.render(write_still=True)
print('PREVIEW DONE')
