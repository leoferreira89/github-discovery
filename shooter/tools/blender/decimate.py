# Decimates a mesh to n faces (spec 0020/0039): blender -b --factory-startup -P tools/blender/decimate.py -- src.glb dst.glb n
import bpy, sys
src, dst, n = sys.argv[sys.argv.index("--")+1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
ob = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
m = ob.modifiers.new("d", "DECIMATE"); m.ratio = int(n) / len(ob.data.polygons)
bpy.ops.object.modifier_apply(modifier="d")
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_normals=False)
print("DONE", len(ob.data.polygons))
