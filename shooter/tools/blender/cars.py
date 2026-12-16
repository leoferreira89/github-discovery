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


def material(name, color, metallic=0.0, roughness=0.5, coat=0.0, emission=None, strength=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = roughness
    if alpha < 1:
        p.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    if coat:
        p.inputs["Coat Weight"].default_value = coat
        p.inputs["Coat Roughness"].default_value = 0.04
    if emission:
        p.inputs["Emission Color"].default_value = (*emission, 1)
        p.inputs["Emission Strength"].default_value = strength
    return m


# Material slots shared by every car; slot 0 (paint) is per car.
PAINT, GLASS, TRIM, CHROME, TIRE, RIM, HEAD, TAIL, PLATE, SIGN, AMBER, CABIN, REVERSE, RUBBER = range(14)
SHARED = [
    # Tinted, see-through: the seats and the dash show through it.
    material("CarGlass", (0.012, 0.016, 0.02), 0.0, 0.03, alpha=0.8),
    material("CarTrim", (0.025, 0.025, 0.027), 0.0, 0.55),  # black plastic: bumpers' strips, grille, liners
    material("CarChrome", (0.75, 0.76, 0.78), 1.0, 0.18),
    material("CarTire", (0.02, 0.02, 0.021), 0.0, 0.85),
    material("CarRim", (0.42, 0.43, 0.45), 0.9, 0.32),
    material("CarHeadlight", (0.75, 0.76, 0.74), 0.1, 0.08, emission=(1.0, 0.95, 0.85), strength=0.15),
    material("CarTaillight", (0.35, 0.02, 0.02), 0.0, 0.15, emission=(1.0, 0.05, 0.02), strength=0.4),
    material("CarPlate", (0.78, 0.74, 0.55), 0.0, 0.5),
    material("CarTaxiSign", (0.9, 0.88, 0.8), 0.0, 0.4, emission=(1.0, 0.9, 0.65), strength=1.5),
    material("CarAmber", (0.6, 0.28, 0.02), 0.0, 0.15, emission=(1.0, 0.45, 0.05), strength=0.15),
    material("CarCabin", (0.045, 0.042, 0.04), 0.0, 0.8),  # seats, dash, door cards
    material("CarReverse", (0.8, 0.8, 0.78), 0.0, 0.1),
    material("CarRubber", (0.01, 0.01, 0.011), 0.0, 0.7),  # window seals, wipers
]


def smooth(t):
    return t * t * (3 - 2 * t)


def curve(keys, y):
    """A monotone cubic (Fritsch-Carlson) through (y, value) keys sorted by y: smooth panels, no ridges at the keys
    (smoothstep went flat at every key, and the hoods came out terraced), and no overshoot between them."""
    if y <= keys[0][0]:
        return keys[0][1]
    if y >= keys[-1][0]:
        return keys[-1][1]
    ys = [k[0] for k in keys]
    vs = [k[1] for k in keys]
    n = len(keys)
    d = [(vs[i + 1] - vs[i]) / (ys[i + 1] - ys[i]) for i in range(n - 1)]
    m = [0.0] * n
    for i in range(1, n - 1):
        if d[i - 1] * d[i] > 0:
            w1, w2 = 2 * (ys[i + 1] - ys[i]) + (ys[i] - ys[i - 1]), (ys[i + 1] - ys[i]) + 2 * (ys[i] - ys[i - 1])
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    m[0], m[-1] = d[0], d[-1]
    i = max(j for j in range(n - 1) if ys[j] <= y)
    h = ys[i + 1] - ys[i]
    t = (y - ys[i]) / h
    t2, t3 = t * t, t * t * t
    return ((2 * t3 - 3 * t2 + 1) * vs[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * vs[i + 1]
            + (t3 - t2) * h * m[i + 1])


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

        def mat(y, j):
            # Under the greenhouse the body's top is the cabin floor, seen through the glass: dark, not paint.
            if j in (4, 5, 6, 7) and s.rear_base + 0.05 < y < s.ws_base - 0.05:
                return CABIN
            return PAINT

        self.loft(stations, ring, mat, lambda y: (0, y, (self.bottom(y) + curve(s.shoulder, y)) / 2), cap=True)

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
                    return RUBBER  # blacked-out B pillar, as the 90s did
                if rear and not s.c_pillar_glass:
                    return PAINT
                return GLASS
            if j == 2 and (front or rear):  # windscreen, rear window
                return GLASS
            return PAINT

        self.loft(stations, ring, mat, lambda y: (0, y, curve(s.shoulder, y)), closed=False)

    # ---------------------------------------------------------------- simple parts
    def box(self, at, size, mat, bevel=0.012, rot=None):
        m = Matrix.Translation(Vector(at))
        if rot:
            m = m @ Matrix.Rotation(rot[0], 4, rot[1])
        m = m @ Matrix.Diagonal((*size, 1))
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

    def lathe(self, x, y, sx, profile, mat, seg=28, z=None):
        """A solid of revolution about the axle (along x) at (x, y): profile = (radius, offset outward from x)."""
        z = self.s.wheel_r if z is None else z
        rings = []
        for r, a in profile:
            if r < 1e-4:
                rings.append([self.bm.verts.new((x + sx * a, y, z))])
                continue
            rings.append([self.bm.verts.new((x + sx * a, y + r * math.cos(2 * math.pi * k / seg), z + r * math.sin(2 * math.pi * k / seg)))
                          for k in range(seg)])
        for ra, rb in zip(rings, rings[1:]):
            for k in range(seg):
                k1 = (k + 1) % seg
                if len(ra) == 1:
                    vs = (ra[0], rb[k1], rb[k])
                elif len(rb) == 1:
                    vs = (ra[k], ra[k1], rb[0])
                else:
                    vs = (ra[k], ra[k1], rb[k1], rb[k])
                f = self.bm.faces.new(vs if sx > 0 else tuple(reversed(vs)))
                f.material_index = mat
                f.smooth = True

    def wheel(self, x, wy, sx):
        """A tyre with a rounded sidewall and tread, a dished steel rim, a 90s slotted hubcap and five lug nuts."""
        R, W = self.s.wheel_r, 0.205
        h = W / 2
        self.lathe(x, wy, sx, [(R * 0.64, -h + 0.012), (R * 0.82, -h), (R * 0.96, -h + 0.012), (R, -h + 0.04), (R, h - 0.04),
                               (R * 0.96, h - 0.012), (R * 0.82, h), (R * 0.64, h - 0.01)], TIRE)
        self.lathe(x, wy, sx, [(R * 0.64, h - 0.01), (R * 0.62, h - 0.03), (R * 0.56, h - 0.035)], RIM)
        self.lathe(x, wy, sx, [(R * 0.56, h - 0.035), (R * 0.53, h - 0.012), (R * 0.42, h - 0.004), (R * 0.2, h + 0.002),
                               (R * 0.12, h + 0.008), (0, h + 0.01)], CHROME)
        for k in range(8):  # the hubcap's slots
            t = 2 * math.pi * (k + 0.5) / 8
            self.box((x + sx * (h - 0.001), wy + R * 0.33 * math.cos(t), R + R * 0.33 * math.sin(t)),
                     (0.006, 0.026, 0.07), TRIM, 0, rot=(t + math.pi / 2, "X"))
        for k in range(5):
            t = 2 * math.pi * k / 5
            self.box((x + sx * (h + 0.006), wy + R * 0.16 * math.cos(t), R + R * 0.16 * math.sin(t)), (0.012, 0.016, 0.016), CHROME, 0.003)

    def cabin(self):
        """What the tinted glass lets you see: front buckets with headrests, the rear bench, the dash and the wheel."""
        s = self.s
        hw = curve(s.half_width, 0)
        zs = curve(s.shoulder, 0)
        inner = hw * 0.74 - 0.12
        y_front = s.b_pillar + 0.1
        for sx in (-1, 1):
            self.box((sx * inner * 0.5, y_front, zs - 0.05), (inner * 0.8, 0.14, 0.62), CABIN, 0.03, rot=(-0.18, "X"))
            self.box((sx * inner * 0.5, y_front - 0.08, zs + 0.34), (0.26, 0.1, 0.18), CABIN, 0.03)
        if s.rear_base < y_front - 1.0:
            self.box((0, y_front - 0.95, zs - 0.08), (2 * inner, 0.14, 0.56), CABIN, 0.03, rot=(-0.2, "X"))
        y_dash = s.ws_base - 0.12
        self.box((0, y_dash, zs + 0.02), (2 * inner + 0.1, 0.36, 0.14), CABIN, 0.04)
        # The wheel, on the driver's (left) side, leaning back.
        sw_at = Vector((-inner * 0.5, y_dash - 0.3, zs + 0.12))
        res = bmesh.ops.create_cone(self.bm, cap_ends=False, segments=16, radius1=0.19, radius2=0.19, depth=0.03,
                                    matrix=Matrix.Translation(sw_at) @ Matrix.Rotation(math.pi / 2 - 0.45, 4, "X"))
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = RUBBER
            f.smooth = True

    def details(self):
        s = self.s
        end = s.length / 2
        hw = curve(s.half_width, 0)
        for wy in s.wheels:
            self.box((0, wy, 0.5), (2 * (hw - 0.3), 0.82, 0.5), TRIM, 0)  # wheel-well liner
            for sx in (-1, 1):
                self.wheel(sx * (hw - 0.16), wy, sx)
        self.cabin()
        zf = curve(s.shoulder, end - 0.05)
        zr = curve(s.shoulder, -end + 0.05)
        hf = curve(s.half_width, end)
        hr = curve(s.half_width, -end)
        # Front bumper: body colour, a black rubbing strip, a black valance under it.
        self.box((0, end - 0.1, 0.42), (2 * hf + 0.06, 0.26, 0.2), PAINT, 0.04)
        self.box((0, end + 0.035, 0.44), (2 * hf + 0.02, 0.02, 0.06), TRIM, 0.006)
        self.box((0, end - 0.14, 0.27), (2 * hf - 0.1, 0.22, 0.1), TRIM, 0.02)
        # Grille: chrome surround, black mesh, three chrome bars.
        gy = end - 0.02
        self.box((0, gy, zf - 0.13), (0.66, 0.1, 0.13), CHROME, 0.012)
        self.box((0, gy + 0.008, zf - 0.13), (0.6, 0.1, 0.1), TRIM, 0)
        for dz in (-0.03, 0.0, 0.03):
            self.box((0, gy + 0.06, zf - 0.13 + dz), (0.6, 0.012, 0.01), CHROME, 0)
        # Headlights: a chrome reflector behind a clear lens; amber corner lamps wrapping round the side.
        for sx in (-1, 1):
            self.box((sx * (hf - 0.24), end - 0.05, zf - 0.13), (0.42, 0.1, 0.13), CHROME, 0.01)
            self.box((sx * (hf - 0.24), end - 0.01, zf - 0.13), (0.4, 0.04, 0.11), HEAD, 0.006)
            self.box((sx * (hf - 0.04), end - 0.12, zf - 0.13), (0.09, 0.14, 0.11), AMBER, 0.01)
        self.box((0, end + 0.05, 0.4), (0.3, 0.02, 0.15), PLATE, 0)
        # Rear bumper, as the front; tail lights with an amber band and a white reverse lamp each.
        self.box((0, -end + 0.1, 0.44), (2 * hr + 0.06, 0.26, 0.2), PAINT, 0.04)
        self.box((0, -end - 0.035, 0.46), (2 * hr + 0.02, 0.02, 0.06), TRIM, 0.006)
        self.box((0, -end + 0.14, 0.29), (2 * hr - 0.1, 0.22, 0.1), TRIM, 0.02)
        for sx in (-1, 1):
            self.box((sx * (hr - 0.24), -end + 0.03, zr - 0.12), (0.4, 0.1, 0.15), TAIL, 0.01)
            self.box((sx * (hr - 0.12), -end + 0.005, zr - 0.17), (0.14, 0.06, 0.04), AMBER, 0)
            self.box((sx * (hr - 0.36), -end + 0.005, zr - 0.17), (0.12, 0.06, 0.04), REVERSE, 0)
        self.box((0, -end - 0.012, 0.6), (0.3, 0.02, 0.15), PLATE, 0)
        # Exhaust, under the rear bumper on the right.
        self.box((hr - 0.4, -end + 0.08, 0.28), (0.065, 0.24, 0.065), CHROME, 0.025)
        self.box((hr - 0.4, -end - 0.041, 0.28), (0.045, 0.002, 0.045), TRIM, 0)
        # Wipers at the foot of the windscreen; a whip aerial on the front wing.
        zw = curve(s.shoulder, s.ws_base) + 0.04
        for sx in (-0.42, 0.12):
            self.box((sx, s.ws_base - 0.06, zw), (0.5, 0.015, 0.012), RUBBER, 0, rot=(0.25, "Z"))
        self.box((hw - 0.1, s.wheels[0] + 0.1, curve(s.shoulder, s.wheels[0]) + 0.31), (0.005, 0.005, 0.62), CHROME, 0)
        # Sides: mirrors (body colour on a black foot), rubbing strips, door seams and handles.
        zb = curve(s.shoulder, s.ws_base)
        y_front, y_rear = s.wheels[0] - 0.45, s.wheels[1] + 0.45
        for sx in (-1, 1):
            self.box((sx * (hw * 0.9 + 0.02), s.ws_base - 0.18, zb + 0.05), (0.07, 0.07, 0.05), RUBBER, 0.008)
            self.box((sx * (hw * 0.9 + 0.09), s.ws_base - 0.2, zb + 0.1), (0.13, 0.08, 0.1), PAINT, 0.02)
            self.box((sx * (hw * 0.9 + 0.09), s.ws_base - 0.245, zb + 0.1), (0.11, 0.01, 0.08), CHROME, 0)
            self.box((sx * hw, (y_front + y_rear) / 2, 0.56), (0.035, y_front - y_rear, 0.06), TRIM, 0.008)
            # Fuel flap on the right rear wing.
            if sx > 0:
                self.box((hw + 0.001, s.wheels[1] - 0.55, curve(s.shoulder, s.wheels[1]) - 0.16), (0.008, 0.17, 0.12), TRIM, 0)
                self.box((hw + 0.003, s.wheels[1] - 0.55, curve(s.shoulder, s.wheels[1]) - 0.16), (0.008, 0.155, 0.105), PAINT, 0)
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
        # Crisp creases where the panels turn sharply (bumper corners, the shut lines of the nose and tail); smooth elsewhere.
        sharp = [e for e in self.bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(42)]
        bmesh.ops.split_edges(self.bm, edges=sharp)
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
