"""
1990s street cars (spec 0010): a full-size sedan, a hatchback, a station wagon and a yellow cab.
One object per car (`car_sedan`, `car_hatch`, `car_wagon`, `car_taxi`).

    blender -b --factory-startup -P tools/blender/cars.py -- out.glb [--raw] [preview.png]     (pnpm model cars)

Blender: Z up, cars face +Y (glTF/three: -Z). Origin = centre of the car on the ground.
The body and the greenhouse are lofted from cross-sections taken every few centimetres along the car, so the
rounded 90s shapes (sloped noses, wheel arches, tumblehome) come from a handful of profile curves per model.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
OUT = os.path.abspath(ARGS[0] if ARGS else "cars.glb")
PREVIEW = os.path.abspath(ARGS[1]) if len(ARGS) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, metallic=0.0, roughness=0.5, coat=0.0, emission=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = roughness
    if coat:
        p.inputs["Coat Weight"].default_value = coat
        p.inputs["Coat Roughness"].default_value = 0.04
    if emission:
        p.inputs["Emission Color"].default_value = (*emission, 1)
        p.inputs["Emission Strength"].default_value = strength
    return m


# Material slots shared by every car; slot 0 (paint) is per car.
PAINT, GLASS, TRIM, CHROME, TIRE, RIM, HEAD, TAIL, PLATE, SIGN = range(10)
SHARED = [
    material("CarGlass", (0.012, 0.016, 0.02), 0.2, 0.04),
    material("CarTrim", (0.025, 0.025, 0.027), 0.0, 0.55),  # black plastic: bumpers' strips, grille, liners
    material("CarChrome", (0.75, 0.76, 0.78), 1.0, 0.18),
    material("CarTire", (0.02, 0.02, 0.021), 0.0, 0.85),
    material("CarRim", (0.42, 0.43, 0.45), 0.9, 0.32),
    material("CarHeadlight", (0.75, 0.76, 0.74), 0.1, 0.08, emission=(1.0, 0.95, 0.85), strength=0.15),
    material("CarTaillight", (0.35, 0.02, 0.02), 0.0, 0.15, emission=(1.0, 0.05, 0.02), strength=0.4),
    material("CarPlate", (0.78, 0.74, 0.55), 0.0, 0.5),
    material("CarTaxiSign", (0.9, 0.88, 0.8), 0.0, 0.4, emission=(1.0, 0.9, 0.65), strength=1.5),
]


def smooth(t):
    return t * t * (3 - 2 * t)


def curve(keys, y):
    """Smoothstep interpolation through (y, value) keys sorted by y."""
    if y <= keys[0][0]:
        return keys[0][1]
    for (y0, v0), (y1, v1) in zip(keys, keys[1:]):
        if y <= y1:
            return v0 + (v1 - v0) * smooth((y - y0) / (y1 - y0))
    return keys[-1][1]


class Spec:
    def __init__(self, name, length, hw, wheels, shoulder, half_width, roof, ws_base, roof_front, roof_rear, rear_base,
                 paint, rocker=0.24, b_pillar=-0.45, c_pillar_glass=False, wheel_r=0.33):
        self.__dict__.update(locals())
        del self.__dict__["self"]


class Car:
    def __init__(self, s: Spec):
        self.s = s
        self.bm = bmesh.new()

    # ---------------------------------------------------------------- profile curves
    def bottom(self, y):
        s = self.s
        end = s.length / 2
        z = s.rocker + 0.14 * smooth(max(0.0, (abs(y) - (end - 0.3)) / 0.3))  # bumpers tuck up
        for wy in s.wheels:
            d = abs(y - wy) / 0.42
            if d < 1:
                z = max(z, s.rocker + (0.72 - s.rocker) * math.sqrt(1 - d * d))
        return z

    # ---------------------------------------------------------------- lofting
    def loft(self, stations, ring, mat, centre, closed=True, cap=False):
        rings = [[self.bm.verts.new(p) for p in ring(y)] for y in stations]
        n = len(rings[0])
        segs = n if closed else n - 1
        for i in range(len(rings) - 1):
            ym = (stations[i] + stations[i + 1]) / 2
            for j in range(segs):
                k = (j + 1) % n
                f = self.bm.faces.new((rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]))
                f.material_index = mat(ym, j)
                f.smooth = True
                self.orient(f, Vector(centre(ym)))
        if cap:
            for r, sign in ((rings[0], -1), (rings[-1], 1)):
                f = self.bm.faces.new(r)
                f.material_index = PAINT
                f.smooth = False
                f.normal_update()
                if f.normal.y * sign < 0:
                    f.normal_flip()

    @staticmethod
    def orient(f, c):
        f.normal_update()
        out = f.calc_center_median() - c
        out.y = 0
        if f.normal.dot(out) < 0:
            f.normal_flip()

    def body(self):
        s = self.s
        end = s.length / 2
        stations = [-end + i * 0.04 for i in range(int(s.length / 0.04) + 1)]
        stations[-1] = end

        def ring(y):
            zb, zs, hw = self.bottom(y), curve(s.shoulder, y), curve(s.half_width, y)
            zm = zb + (zs - zb) * 0.45
            side = [(0.90, zb), (0.985, zb + 0.06), (1.0, zm), (0.99, zs - 0.08), (0.93, zs - 0.01), (0.5, zs + 0.025)]
            pts = [(-hw * fx, y, z) for fx, z in side] + [(0, y, zs + 0.03)]
            pts += [(hw * fx, y, z) for fx, z in reversed(side)] + [(0, y, zb)]
            return pts

        self.loft(stations, ring, lambda y, j: PAINT, lambda y: (0, y, (self.bottom(y) + curve(s.shoulder, y)) / 2), cap=True)

    def greenhouse(self):
        s = self.s
        n = max(8, int((s.ws_base - s.rear_base) / 0.04))
        stations = [s.rear_base + (s.ws_base - s.rear_base) * i / n for i in range(n + 1)]

        def roof(y):
            zs = curve(s.shoulder, y)
            if y > s.roof_front:
                t = (s.ws_base - y) / (s.ws_base - s.roof_front)
                return zs + 0.004 + (s.roof - zs) * math.sin(t * math.pi / 2) ** 0.8
            if y < s.roof_rear:
                t = (y - s.rear_base) / (s.roof_rear - s.rear_base)
                return zs + 0.004 + (s.roof - zs) * math.sin(t * math.pi / 2) ** 0.8
            return s.roof

        def ring(y):
            zs, hw, zr = curve(s.shoulder, y) + 0.02, curve(s.half_width, y), roof(y)
            gb, gr = hw * 0.9, hw * 0.74
            return [(-gb, y, zs), (-gr, y, zr), (-gr + 0.08, y, zr + 0.015), (gr - 0.08, y, zr + 0.015), (gr, y, zr), (gb, y, zs)]

        def mat(y, j):
            front, rear = y > s.roof_front, y < s.roof_rear
            if j in (0, 4):  # side windows, with B and C pillars
                if abs(y - s.b_pillar) < 0.06:
                    return PAINT
                if rear and not s.c_pillar_glass:
                    return PAINT
                return GLASS
            if j == 2 and (front or rear):  # windscreen, rear window
                return GLASS
            return PAINT

        self.loft(stations, ring, mat, lambda y: (0, y, curve(s.shoulder, y)), closed=False)

    # ---------------------------------------------------------------- simple parts
    def box(self, at, size, mat, bevel=0.012):
        m = Matrix.Translation(Vector(at)) @ Matrix.Diagonal((*size, 1))
        r = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        faces = {f for v in r["verts"] for f in v.link_faces}
        for f in faces:
            f.material_index = mat
            f.smooth = False
        if bevel:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=1, affect="EDGES", profile=0.5)

    def wheel_part(self, x, y, r, width, mat, seg=24):
        m = Matrix.Translation((x, y, self.s.wheel_r)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=width, matrix=m)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = mat
            f.smooth = len(f.verts) == 4

    def details(self):
        s = self.s
        end = s.length / 2
        hw = curve(s.half_width, 0)
        wr = s.wheel_r
        for wy in s.wheels:
            self.box((0, wy, 0.5), (2 * (hw - 0.3), 0.82, 0.5), TRIM, 0)  # wheel-well liner
            for sx in (-1, 1):
                x = sx * (hw - 0.16)
                self.wheel_part(x, wy, wr, 0.21, TIRE)
                self.wheel_part(x + sx * 0.004, wy, wr * 0.62, 0.21, RIM)
                self.wheel_part(x + sx * 0.008, wy, 0.06, 0.21, CHROME, 12)
        zf = curve(s.shoulder, end - 0.05)
        zr = curve(s.shoulder, -end + 0.05)
        hf = curve(s.half_width, end)
        hr = curve(s.half_width, -end)
        # Front: wrap-around bumper, slim grille, flush composite headlights, plate.
        self.box((0, end - 0.1, 0.4), (2 * hf + 0.06, 0.26, 0.22), TRIM, 0.03)
        self.box((0, end - 0.02, zf - 0.13), (0.62, 0.1, 0.09), TRIM)
        for sx in (-1, 1):
            self.box((sx * (hf - 0.24), end - 0.04, zf - 0.13), (0.42, 0.1, 0.12), HEAD)
            self.box((sx * (hf - 0.04), end - 0.12, zf - 0.13), (0.09, 0.12, 0.1), HEAD)
        self.box((0, end + 0.035, 0.4), (0.3, 0.02, 0.15), PLATE, 0)
        # Rear: bumper, wide tail lights, plate.
        self.box((0, -end + 0.1, 0.42), (2 * hr + 0.06, 0.26, 0.22), TRIM, 0.03)
        for sx in (-1, 1):
            self.box((sx * (hr - 0.24), -end + 0.03, zr - 0.12), (0.4, 0.1, 0.15), TAIL)
        self.box((0, -end - 0.035, 0.58), (0.3, 0.02, 0.15), PLATE, 0)
        # Sides: mirrors, rubbing strips, door seams and handles.
        zb = curve(s.shoulder, s.ws_base)
        y_front, y_rear = s.wheels[0] - 0.45, s.wheels[1] + 0.45
        for sx in (-1, 1):
            self.box((sx * (hw + 0.06), s.ws_base - 0.2, zb + 0.1), (0.12, 0.08, 0.1), TRIM)
            self.box((sx * hw, (y_front + y_rear) / 2, 0.56), (0.035, y_front - y_rear, 0.06), TRIM, 0.008)
            for y in (s.ws_base - 0.08, s.b_pillar, s.b_pillar - 0.9 if s.name != "hatch" else None):
                if y is None or y < y_rear - 0.1:
                    continue
                zt = curve(s.shoulder, y) - 0.04
                self.box((sx * (hw + 0.001), y, (s.rocker + 0.08 + zt) / 2), (0.012, 0.008, zt - s.rocker - 0.08), TRIM, 0)
                self.box((sx * (hw + 0.004), y - 0.22, zt - 0.12), (0.014, 0.12, 0.03), TRIM, 0.004)

    def build(self, extra=None):
        self.body()
        self.greenhouse()
        self.details()
        if extra:
            extra(self)
        me = bpy.data.meshes.new(f"car_{self.s.name}")
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(f"car_{self.s.name}", me)
        ob.data.materials.append(self.s.paint)
        for m in SHARED:
            ob.data.materials.append(m)
        scene.collection.objects.link(ob)
        return ob


SEDAN_SHOULDER = [(-2.48, 0.78), (-2.4, 0.9), (-2.15, 0.96), (-1.6, 0.97), (0.75, 0.96), (1.6, 0.88), (2.3, 0.78), (2.48, 0.66)]
SEDAN_WIDTH = [(-2.48, 0.8), (-2.33, 0.89), (-2.0, 0.92), (2.0, 0.92), (2.33, 0.88), (2.48, 0.78)]

sedan = Spec("sedan", 4.96, 0.92, (1.42, -1.42), SEDAN_SHOULDER, SEDAN_WIDTH, roof=1.42,
             ws_base=0.75, roof_front=0.0, roof_rear=-0.95, rear_base=-1.62,
             paint=material("PaintSedan", (0.08, 0.1, 0.13), 0.55, 0.35, coat=1.0))
taxi = Spec("taxi", 4.96, 0.92, (1.42, -1.42), SEDAN_SHOULDER, SEDAN_WIDTH, roof=1.42,
            ws_base=0.75, roof_front=0.0, roof_rear=-0.95, rear_base=-1.62,
            paint=material("PaintTaxi", (0.8, 0.52, 0.02), 0.0, 0.35, coat=1.0))
hatch = Spec("hatch", 4.1, 0.85,
             (1.25, -1.2),
             [(-2.05, 0.74), (-1.98, 0.92), (-1.8, 0.94), (0.9, 0.93), (1.6, 0.82), (1.92, 0.74), (2.05, 0.62)],
             [(-2.05, 0.77), (-1.9, 0.84), (-1.6, 0.85), (1.6, 0.85), (1.9, 0.82), (2.05, 0.74)],
             roof=1.4, ws_base=0.9, roof_front=0.2, roof_rear=-1.4, rear_base=-1.96, b_pillar=-0.15,
             c_pillar_glass=True,
             paint=material("PaintHatch", (0.3, 0.03, 0.04), 0.4, 0.38, coat=1.0))
wagon = Spec("wagon", 5.0, 0.92, (1.42, -1.38),
             [(-2.5, 0.8), (-2.44, 0.94), (-2.3, 0.97), (0.75, 0.96), (1.6, 0.88), (2.32, 0.78), (2.5, 0.66)],
             [(-2.5, 0.84), (-2.38, 0.91), (-2.1, 0.92), (2.0, 0.92), (2.35, 0.88), (2.5, 0.78)],
             roof=1.46, ws_base=0.75, roof_front=0.0, roof_rear=-2.12, rear_base=-2.36, b_pillar=-0.45,
             c_pillar_glass=True,
             paint=material("PaintWagon", (0.08, 0.17, 0.12), 0.45, 0.4, coat=1.0))


def roof_rails(c: Car):
    s = c.s
    for sx in (-1, 1):
        c.box((sx * 0.6, -1.0, s.roof + 0.05), (0.04, 2.0, 0.04), CHROME, 0.008)
        for y in (-1.95, -0.05):
            c.box((sx * 0.6, y, s.roof + 0.025), (0.05, 0.06, 0.05), TRIM, 0)


def taxi_sign(c: Car):
    s = c.s
    c.box((0, -0.45, s.roof + 0.12), (0.62, 0.22, 0.22), SIGN, 0.02)
    c.box((0, -0.45, s.roof + 0.02), (0.66, 0.26, 0.04), TRIM, 0)


cars = [Car(sedan).build(), Car(hatch).build(), Car(wagon).build(roof_rails), Car(taxi).build(taxi_sign)]

if PREVIEW:
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.32, 0.32, 0.34, 1)
    for nm, rot, e in (("key", (50, 0, 30), 4.0), ("fill", (70, 0, -130), 1.6)):
        lt = bpy.data.objects.new(nm, bpy.data.lights.new(nm, "SUN"))
        lt.data.energy = e
        lt.rotation_euler = tuple(math.radians(a) for a in rot)
        scene.collection.objects.link(lt)
    for i, ob in enumerate(cars):  # 2 × 2 grid, three-quarter front views
        ob.location = ((i % 2) * 6.2 - 3.1, (i // 2) * 7.5, 0)
        ob.rotation_euler = (0, 0, math.radians(float(os.environ.get("CAR_YAW", "-35"))))
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1100
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 13.5
    cam.location = (0, -20, 12)
    cam.rotation_euler = (math.radians(62), 0, 0)
    scene.camera = cam
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    print("Preview", PREVIEW)
    for ob in cars:
        ob.location = (0, 0, 0)
        ob.rotation_euler = (0, 0, 0)

bpy.ops.object.select_all(action="SELECT")
for ob in list(scene.objects):
    if ob.type != "MESH":
        ob.select_set(False)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True)
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB)")
