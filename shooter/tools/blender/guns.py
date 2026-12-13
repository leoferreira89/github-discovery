"""
Thomas's guns (spec 0008): a 1911-style pistol, the same with a silencer, a pump trench shotgun and a Thompson with
a drum. One object per gun, each with a `muzzle_<id>` empty; the game hangs the equipped one on Thomas's `gun_mount`.

    blender -b --factory-startup -P tools/blender/guns.py -- out.glb [--raw] [preview.png]     (pnpm model guns)

Blender: Z up, guns point +Y (glTF/three: -Z). The origin of every gun is the centre of its rear grip, where the
right hand closes: thomas_rigged.py puts `gun_mount` there (GRIP_R), so a gun needs no offset. Long guns put their
fore grip / pump under the left hand of Thomas's rest pose (about 19 cm ahead of the right hand).
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
OUT = os.path.abspath(ARGS[0] if ARGS else "guns.glb")
PREVIEW = os.path.abspath(ARGS[1]) if len(ARGS) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, metallic, roughness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = roughness
    return m


MATS = [
    material("GunBlued", (0.05, 0.053, 0.062), 0.85, 0.36),  # 0 blued steel
    material("GunWalnut", (0.2, 0.075, 0.03), 0.0, 0.5),  # 1 walnut
    material("GunBakelite", (0.045, 0.025, 0.018), 0.0, 0.6),  # 2 dark grips, butt plate
    material("GunParkerized", (0.07, 0.072, 0.07), 0.7, 0.62),  # 3 matte suppressor
]


class Gun:
    """Collects boxes and tubes in one bmesh; C is the offset every part is given in (long guns: their receiver)."""

    def __init__(self, c=(0, 0, 0)):
        self.bm = bmesh.new()
        self.c = Vector(c)

    def box(self, at, size, mat=0, tilt=0.0, bevel=0.0025):
        m = Matrix.Translation(self.c + Vector(at)) @ Matrix.Rotation(tilt, 4, "X") @ Matrix.Diagonal((*size, 1))
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        faces = {f for v in r["verts"] for f in v.link_faces}
        for f in faces:
            f.material_index = mat
        if bevel:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=min(bevel, min(size) * 0.3), segments=1, affect="EDGES")

    def tube(self, y0, y1, r, z=0.0, mat=0, seg=16, x=0.0):
        m = Matrix.Translation(self.c + Vector((x, (y0 + y1) / 2, z))) @ Matrix.Rotation(math.pi / 2, 4, "X")
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=y1 - y0, matrix=m)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = mat
            f.smooth = len(f.verts) == 4

    def drum(self, at, r, width, mat=0, seg=28):
        """A cylinder across the gun (axis X)."""
        m = Matrix.Translation(self.c + Vector(at)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=width, matrix=m)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = mat
            f.smooth = len(f.verts) == 4

    def build(self, name, muzzle, at_x=0.0):
        me = bpy.data.meshes.new(name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for m in MATS:
            me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        scene.collection.objects.link(ob)
        mz = bpy.data.objects.new(f"muzzle_{name}", None)
        mz.empty_display_size = 0.02
        scene.collection.objects.link(mz)
        mz.parent = ob
        mz.location = self.c + Vector(muzzle)
        ob.location.x = at_x  # spread out for the preview only; reset before export
        return ob


# Long guns: C is the receiver centre, as in thomas_rigged.py (GUN_C); the rear grip (origin) is C + (0, -0.08, -0.09).
LONG_C = (0, 0.08, 0.09)


# =========================================================================== M1911-style pistol
def pistol(g):
    g.box((0, 0, 0), (0.03, 0.048, 0.1), 2, -0.22)  # grip panels
    g.box((0, -0.012, -0.056), (0.029, 0.046, 0.008), 0, -0.22)  # magazine base
    g.box((0, 0.05, 0.058), (0.026, 0.14, 0.022))  # frame
    g.box((0, 0.06, 0.083), (0.028, 0.205, 0.03))  # slide
    for i in range(6):  # rear serrations
        g.box((0, -0.025 + i * 0.006, 0.083), (0.0295, 0.0022, 0.024), 0, 0, 0)
    g.box((0, 0.152, 0.101), (0.004, 0.008, 0.008), 0, 0, 0)  # front sight
    g.box((0, -0.03, 0.101), (0.02, 0.006, 0.008), 0, 0, 0)  # rear sight
    g.tube(0.155, 0.166, 0.009, z=0.08)  # barrel bushing
    g.box((0, 0.052, 0.032), (0.007, 0.05, 0.005), 0, 0, 0)  # trigger guard, bottom
    g.box((0, 0.076, 0.044), (0.007, 0.005, 0.03), 0, 0, 0)  # trigger guard, front
    g.box((0, 0.04, 0.045), (0.005, 0.006, 0.02), 0, 0.2, 0)  # trigger
    g.box((0, -0.046, 0.085), (0.01, 0.012, 0.018), 0, 0.3, 0)  # hammer
    g.box((0.015, 0.02, 0.068), (0.004, 0.02, 0.008), 0, 0, 0)  # slide stop


p = Gun()
pistol(p)
guns = [p.build("pistol", (0, 0.172, 0.08), -0.9)]

s = Gun()
pistol(s)
s.tube(0.163, 0.335, 0.0165, z=0.08, mat=3, seg=20)  # suppressor
s.tube(0.155, 0.165, 0.011, z=0.08, mat=0)  # mount collar
guns.append(s.build("silenced", (0, 0.34, 0.08), -0.45))

# =========================================================================== trench shotgun (pump)
g = Gun(LONG_C)
g.box((0, -0.02, -0.005), (0.042, 0.17, 0.07))  # receiver
g.box((0.0215, -0.01, 0.005), (0.002, 0.07, 0.025), 0, 0, 0)  # ejection port
g.tube(0.06, 0.66, 0.012, z=0.012)  # barrel
g.tube(0.06, 0.57, 0.0105, z=-0.018)  # magazine tube
g.box((0, 0.575, -0.003), (0.022, 0.014, 0.047))  # barrel band
g.box((0, 0.655, 0.026), (0.005, 0.005, 0.006), 0, 0, 0)  # bead sight
g.box((0, 0.11, -0.022), (0.04, 0.15, 0.04), 1, 0, 0.005)  # pump (under the left hand)
for i in range(7):  # pump grooves
    g.box((0, 0.06 + i * 0.017, -0.022), (0.0415, 0.004, 0.036), 2, 0, 0)
g.box((0, -0.045, -0.05), (0.008, 0.055, 0.005), 0, 0, 0)  # trigger guard
g.box((0, -0.035, -0.048), (0.005, 0.006, 0.022), 0, 0.2, 0)  # trigger
g.box((0, -0.085, -0.07), (0.036, 0.048, 0.095), 1, -0.3)  # pistol grip (where the right hand closes)
g.box((0, -0.235, -0.03), (0.04, 0.26, 0.068), 1, 0.12, 0.006)  # stock
g.box((0, -0.365, -0.058), (0.042, 0.012, 0.11), 2, 0.12)  # butt plate
guns.append(g.build("shotgun", (0, 0.665, 0.012), 0.1))

# =========================================================================== Thompson with a 50-round drum
t = Gun(LONG_C)
t.box((0, 0.02, 0), (0.045, 0.26, 0.065))  # receiver
t.box((0, 0.0, 0.04), (0.012, 0.035, 0.016), 0, 0, 0.0015)  # cocking knob
t.box((0, -0.095, 0.046), (0.022, 0.014, 0.024), 0, 0, 0.0015)  # rear sight
t.tube(0.15, 0.46, 0.013, z=0.01)  # barrel
for i in range(10):  # cooling fins
    t.tube(0.16 + i * 0.013, 0.167 + i * 0.013, 0.021, z=0.01, seg=14)
t.tube(0.455, 0.505, 0.018, z=0.01)  # Cutts compensator
t.box((0, 0.48, 0.03), (0.006, 0.01, 0.018), 0, 0, 0)  # front sight
t.drum((0, 0.02, -0.08), 0.053, 0.046)  # drum
t.drum((0, 0.02, -0.08), 0.018, 0.05, seg=12)  # drum key
t.box((0, -0.035, -0.045), (0.008, 0.045, 0.005), 0, 0, 0)  # trigger guard
t.box((0, -0.03, -0.045), (0.005, 0.006, 0.022), 0, 0.2, 0)  # trigger
t.box((0, -0.08, -0.075), (0.034, 0.045, 0.1), 1, -0.3)  # rear grip
t.box((0, 0.11, -0.065), (0.032, 0.038, 0.085), 1, 0.15)  # fore grip (under the left hand)
t.box((0, 0.115, -0.11), (0.036, 0.046, 0.014), 1, 0, 0.004)  # fore grip knob
t.box((0, -0.25, -0.022), (0.038, 0.25, 0.058), 1, 0.1, 0.006)  # stock
t.box((0, -0.375, -0.045), (0.04, 0.024, 0.115), 2, 0.1)  # butt plate
guns.append(t.build("thompson", (0, 0.51, 0.01), 0.9))

# =========================================================================== preview (all four side by side)
if PREVIEW:
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (0.32, 0.32, 0.34)
    for nm, rot, e in (("key", (50, 0, 40), 4.0), ("fill", (70, 0, -120), 1.6)):
        lt = bpy.data.objects.new(nm, bpy.data.lights.new(nm, "SUN"))
        lt.data.energy = e
        lt.rotation_euler = tuple(math.radians(a) for a in rot)
        scene.collection.objects.link(lt)
    for i, ob in enumerate(guns):  # in a row, side views
        ob.location = (0, 0, 1.05 - i * 0.33)
        ob.rotation_euler = (0, 0, math.radians(-90))
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 1400, 1100
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 1.45
    cam.location = (0.17, -3, 0.58)
    cam.rotation_euler = (math.radians(90), 0, 0)
    scene.camera = cam
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    print("Preview", PREVIEW)

for ob in guns:
    ob.location = (0, 0, 0)
    ob.rotation_euler = (0, 0, 0)
bpy.ops.object.select_all(action="SELECT")
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True)
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")
