"""
Thomas, the player character (spec 0002 / 0005): the noir detective from the reference sheet
(tools/blender/images/thomas_sheet.webp + thomas_face.webp). Long worn brown suede trench coat hanging open, untied
belt hanging at the sides, off-white shirt, black tie, charcoal trousers, brown shoes, dark wavy hair, moustache and
goatee. The face is the close-up photo projected onto a sculpted head.

Built in T-pose (to match the sheet), skinned to a skeleton, then posed holding the SMG; that pose becomes the rest
pose, so the game only has to swing the legs (thigh/shin bones) and sway the coat.

    blender -b --factory-startup -P tools/blender/thomas.py -- out.glb [preview_dir] [--tpose]

Blender: Z up, the character faces +Y (glTF/three: -Z), right hand on +X. Feet at z = 0, ~1.86 m tall.
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402  (factory reset + texture helpers)
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from kit import fbm, lin, make_image, material, normal_from_height, rgba, smooth_noise  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
OUT = os.path.abspath(ARGS[0] if ARGS else "thomas.glb")
PREVIEW = os.path.abspath(ARGS[1]) if len(ARGS) > 1 else None
TPOSE = "--tpose" in sys.argv
IMG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images")
scene = bpy.context.scene
rng = np.random.default_rng(1947)
TAU = 2 * math.pi
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def smooth(a, b, v):
    t = clamp((v - a) / (b - a))
    return t * t * (3 - 2 * t)


# =========================================================================== textures
FACE_PATH = os.path.join(IMG, "thomas_face.webp")
face_img = bpy.data.images.load(FACE_PATH)
FW, FH = face_img.size
PX = 0.000354  # metres per photo pixel (eye line to chin = 353 px = 0.125 m)
EYE_PX, MID_PX, EYE_Z = 362, 553, 1.761  # photo row of the eyes, column of the face centre, model height of the eyes
face_px = np.array(face_img.pixels[:], np.float32).reshape(FH, FW, 4)  # row 0 = bottom


def photo_rgb(x0, y0, x1, y1):
    """Mean sRGB colour of a region of the face photo (pixel coords, y down)."""
    return face_px[FH - y1 : FH - y0, x0:x1, :3].reshape(-1, 3).mean(0)


SKIN = photo_rgb(520, 200, 600, 260) * 0.55 + photo_rgb(400, 440, 460, 500) * 0.45


def tex_coat(size=1024):
    """Worn brown suede: mottled dye, lighter scuffed wear, darker damp patches, fine nap, a few seams of grime."""
    base = np.array([0.38, 0.29, 0.19])
    mott = fbm(size, 101, octaves=5, base=6)
    wear = np.clip(fbm(size, 102, octaves=5, base=5) * 2.2 - 1.1, 0, 1) * np.clip(fbm(size, 103, base=24) * 1.6 - 0.3, 0, 1)
    damp = np.clip(smooth_noise(size, 6, 104) * 1.5 - 0.8, 0, 1)
    nap = (np.random.default_rng(105).random((size, size)) - 0.5) * 0.06
    rgb = base * (0.72 + 0.5 * mott[..., None]) + nap[..., None]
    rgb = rgb * (1 - 0.35 * damp[..., None]) + np.array([0.5, 0.44, 0.34]) * wear[..., None] * 0.4
    hgt = mott * 0.4 + nap * 2 + wear * 0.3
    return (make_image("coat_albedo", rgba(lin(np.clip(rgb, 0, 1)))),
            make_image("coat_normal", normal_from_height(hgt, 2.5), non_color=True))


def tex_cloth(name, rgb, size=512, stripe=0, amount=0.12, seed=1):
    n = fbm(size, seed, base=12)
    g = (np.random.default_rng(seed + 1).random((size, size)) - 0.5) * 0.05
    c = np.array(rgb) * (1 - amount + 2 * amount * n[..., None]) + g[..., None]
    if stripe:  # faint chalk pinstripe
        u = np.mgrid[0:size, 0:size][1] / size
        c += (np.abs(((u * stripe) % 1) - 0.5) < 0.02)[..., None] * 0.035
    weave = np.sin(np.mgrid[0:size, 0:size][0] * 1.6) * np.sin(np.mgrid[0:size, 0:size][1] * 1.6)
    return (make_image(name + "_albedo", rgba(lin(np.clip(c, 0, 1)))),
            make_image(name + "_normal", normal_from_height(weave * 0.3 + n * 0.5, 1.0), non_color=True))


def tex_leather(name, rgb, size=512, seed=7):
    n = fbm(size, seed, base=10)
    scuff = np.clip(smooth_noise(size, 30, seed + 1) * 1.7 - 1.1, 0, 1)
    c = np.array(rgb) * (0.75 + 0.45 * n[..., None]) + scuff[..., None] * 0.12
    return (make_image(name + "_albedo", rgba(lin(np.clip(c, 0, 1)))),
            make_image(name + "_normal", normal_from_height(n * 0.6 + scuff * 0.3, 1.5), non_color=True))


def tex_hair(size=512):
    """Dark wavy strands running along v (UV v follows the hair flow), with sheen streaks."""
    v, u = np.mgrid[0:size, 0:size] / size
    wave = fbm(size, 201, base=4)
    strands = 0.5 + 0.5 * np.sin((u * 90 + wave * 6) * TAU)
    fine = 0.5 + 0.5 * np.sin((u * 240 + wave * 11) * TAU)
    sheen = np.clip(smooth_noise(size, 8, 202) * 1.6 - 0.7, 0, 1)
    c = np.array([0.075, 0.055, 0.042]) * (0.45 + 0.5 * strands[..., None] + 0.3 * fine[..., None]) + sheen[..., None] * 0.05
    return (make_image("hair_albedo", rgba(lin(np.clip(c, 0, 1)))),
            make_image("hair_normal", normal_from_height(strands * 0.6 + fine * 0.3, 0.8), non_color=True))


def tex_skin(size=256):
    # Same values as the face photo (sRGB, stored as-is), so hands match the face.
    n = fbm(size, 301, base=16)
    c = SKIN * (0.9 + 0.2 * n[..., None])
    return make_image("skin_albedo", rgba(np.clip(c, 0, 1)))


def box_blur(a, r):
    """Separable box blur with clamped edges, radius r pixels, over the first two axes."""
    for axis in (0, 1):
        pad = [(0, 0)] * a.ndim
        pad[axis] = (r + 1, r)
        c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis)
        n = a.shape[axis]
        a = np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis=axis) - np.take(c, range(n), axis=axis)
        a = a / (2 * r + 1)
    return a


def gauss(a, r):
    for _ in range(3):
        a = box_blur(a, r)
    return a


def tex_face(size=1024):
    """The face photo with everything outside the face (hair, background, collar) replaced by skin grown out from the
    face edge, with pores and jaw stubble, so the head can be wrapped all the way round without seams or smears."""
    src = face_px[::-1, :, :3].astype(np.float64)  # rows top-down, sRGB as stored
    H, W = src.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]
    e = ((xx - MID_PX) / 215) ** 2 + ((yy - 445) / 320) ** 2  # forehead to under the goatee
    lum = src.mean(-1)
    m = np.clip((1.0 - e) / 0.15, 0, 1)
    m = np.where((e > 0.5) & (lum < 0.2) & (yy < 420), 0.0, m)  # hair and background at the temples are not skin (the beard is)
    m = gauss(m, 10)  # wide, soft blend into the grown-out skin
    # Skin fill: normalised convolution of the solid face interior, coarse to fine.
    k = 4
    hs, ws = H // k, W // k
    sm = src[: hs * k, : ws * k].reshape(hs, k, ws, k, 3).mean((1, 3))
    hard = (m[: hs * k, : ws * k].reshape(hs, k, ws, k).mean((1, 3)) > 0.97).astype(np.float64)
    slum = sm.mean(-1)
    hard *= slum > np.median(slum[hard > 0])  # bare skin only: no brows, eyes, moustache or shadow
    skin_mean = (sm * hard[..., None]).sum((0, 1)) / hard.sum()
    fill = np.broadcast_to(skin_mean, sm.shape).copy()
    for r in (40, 20, 10, 5):
        den = gauss(hard, r)
        nc = gauss(sm * hard[..., None], r) / np.maximum(den, 1e-6)[..., None]
        w = np.clip(den * 3, 0, 1)[..., None]
        fill = fill * (1 - w) + nc * w
    big = np.repeat(np.repeat(fill * 0.9, k, 0), k, 1)  # a touch darker: the photo's skin is lit from the front
    big = np.pad(big, ((0, H - big.shape[0]), (0, W - big.shape[1]), (0, 0)), mode="edge")
    pores = fbm(H, 311, octaves=4, base=48)[:, :W]
    big = big * (0.93 + 0.14 * pores[..., None])
    # Stubble along the jaw (the band of the moustache-to-chin rows, outside the photo's face).
    jaw = np.clip((yy - 560) / 60, 0, 1) * np.clip((760 - yy) / 50, 0, 1) * np.clip((420 - np.abs(xx - MID_PX)) / 120, 0, 1)
    speck = (np.random.default_rng(312).random((H, W)) > 0.55).astype(np.float64)
    big = big * (1 - (0.12 + 0.12 * speck[..., None]) * jaw[..., None])
    out = src * m[..., None] + big * (1 - m[..., None])
    img = make_image("face_photo", rgba(out[::-1].copy()))
    img.scale(size, size)
    return img, skin_mean


face_tex, SKIN_FROM_FACE = tex_face()


def tex_metal(name, rgb, size=256, seed=11):
    n = fbm(size, seed, base=20)
    c = np.array(rgb) * (0.8 + 0.4 * n[..., None])
    return make_image(name, rgba(lin(np.clip(c, 0, 1))))


coat_a, coat_n = tex_coat()
shirt_a, shirt_n = tex_cloth("shirt", (0.74, 0.72, 0.67), amount=0.08, seed=21)
trou_a, trou_n = tex_cloth("trousers", (0.13, 0.12, 0.12), stripe=40, amount=0.15, seed=31)
tie_a, tie_n = tex_cloth("tie", (0.045, 0.04, 0.04), amount=0.2, seed=41)
shoe_a, shoe_n = tex_leather("shoe", (0.24, 0.12, 0.06), seed=51)
belt_a, belt_n = tex_leather("belt", (0.12, 0.07, 0.04), seed=61)
hair_a, hair_n = tex_hair()

MATS = {
    "coat": material("Coat", image=coat_a, normal=coat_n, rough=0.78),
    "shirt": material("Shirt", image=shirt_a, normal=shirt_n, rough=0.85),
    "tie": material("Tie", image=tie_a, normal=tie_n, rough=0.45),
    "trousers": material("Trousers", image=trou_a, normal=trou_n, rough=0.9),
    "shoes": material("Shoes", image=shoe_a, normal=shoe_n, rough=0.35),
    "leather": material("Leather", image=belt_a, normal=belt_n, rough=0.5),
    "skin": material("Skin", image=tex_skin(), rough=0.6),
    "face": material("Face", image=face_tex, rough=0.6),
    "hair": material("Hair", image=hair_a, normal=hair_n, rough=0.75),
    "metal": material("Buckle", image=tex_metal("buckle_tex", (0.62, 0.6, 0.55)), rough=0.3, metal=1.0),
    "button": material("Button", image=tex_metal("button_tex", (0.12, 0.08, 0.05), seed=12), rough=0.4),
    "gunmetal": material("GunMetal", image=tex_metal("gunmetal_tex", (0.14, 0.15, 0.17), seed=13), rough=0.4, metal=0.8),
    "gunwood": material("GunWood", image=kit.wood_texture("gunwood_tex", (0.42, 0.24, 0.12), seed=14), rough=0.55),
}
MAT_ORDER = list(MATS)

# =========================================================================== skeleton (T-pose joints)
HIP_Z, KNEE_Z, ANKLE_Z = 0.97, 0.52, 0.09
LEG_X = 0.105
SH_Z, SH_X, ELB_X, WR_X, HAND_X = 1.47, 0.185, 0.45, 0.70, 0.83
BONES = {  # name: (head, tail, parent)
    "hips": ((0, 0, HIP_Z), (0, 0, 1.12), None),
    "spine": ((0, 0, 1.12), (0, 0, 1.3), "hips"),
    "chest": ((0, 0, 1.3), (0, 0, 1.5), "spine"),
    "neck": ((0, 0, 1.52), (0, 0.005, 1.64), "chest"),
    "head": ((0, 0.005, 1.64), (0, 0.005, 1.86), "neck"),
}
for s, sx in (("R", 1), ("L", -1)):
    BONES.update({
        f"shoulder_{s}": ((sx * 0.04, 0, SH_Z + 0.01), (sx * SH_X, 0, SH_Z), "chest"),
        f"upperarm_{s}": ((sx * SH_X, 0, SH_Z), (sx * ELB_X, 0, SH_Z), f"shoulder_{s}"),
        f"forearm_{s}": ((sx * ELB_X, 0, SH_Z), (sx * WR_X, 0, SH_Z), f"upperarm_{s}"),
        f"hand_{s}": ((sx * WR_X, 0, SH_Z), (sx * HAND_X, 0, SH_Z), f"forearm_{s}"),
        f"thigh_{s}": ((sx * LEG_X, 0, HIP_Z), (sx * LEG_X, 0.01, KNEE_Z), "hips"),
        f"shin_{s}": ((sx * LEG_X, 0.01, KNEE_Z), (sx * LEG_X, 0, ANKLE_Z), f"thigh_{s}"),
        f"foot_{s}": ((sx * LEG_X, 0, ANKLE_Z), (sx * LEG_X, 0.15, 0.025), f"shin_{s}"),
    })


def seg_dist(p, bone):
    a, b = Vector(BONES[bone][0]), Vector(BONES[bone][1])
    ab = b - a
    t = clamp((p - a).dot(ab) / ab.length_squared)
    return (a + ab * t - p).length


def nearest(p, bones, power=6):
    """Smooth inverse-distance weights over a chain of bones (soft joints)."""
    w = {b: 1.0 / max(seg_dist(p, b), 1e-3) ** power for b in bones}
    t = sum(w.values())
    return {b: v / t for b, v in w.items()}


def torso_w(p):
    if p.z < 1.12:
        return {"hips": 1.0}
    if p.z > 1.5:
        return {"chest": 1.0}
    return nearest(p, ("hips", "spine", "chest"), 4)


def arm_w(side):
    def f(p):
        if abs(p.x) < 0.12:
            return torso_w(p)
        return nearest(p, ("chest", f"shoulder_{side}", f"upperarm_{side}", f"forearm_{side}", f"hand_{side}"))
    return f


def leg_w(side):
    def f(p):
        if p.z > HIP_Z + 0.04:
            return {"hips": 1.0}
        return nearest(p, ("hips", f"thigh_{side}", f"shin_{side}", f"foot_{side}"))
    return f


def coat_w(p):
    """Upper coat rides the torso; the skirt hangs from the hips and is dragged a little by each thigh."""
    if p.z > 1.0:
        return torso_w(p)
    t = smooth(1.0, 0.45, p.z)
    right = smooth(-0.12, 0.12, p.x)
    back = 1.0 if p.y < 0 else 0.75
    wr, wl = 0.55 * t * right * back, 0.55 * t * (1 - right) * back
    return {"hips": 1 - wr - wl, "thigh_R": wr, "thigh_L": wl}


def fixed(bone):
    return lambda p: {bone: 1.0}


# =========================================================================== mesh building
class Part:
    """Geometry for one material with per-loop UVs and per-vertex bone weights."""

    def __init__(self, name, mat, weigh):
        self.name, self.mat, self.weigh = name, mat, weigh
        self.v, self.f, self.uv = [], [], []

    def vert(self, p):
        self.v.append(Vector(p))
        return len(self.v) - 1

    def face(self, idx, uvs):
        self.f.append(list(idx))
        self.uv.append(list(uvs))


PARTS = []


def part(name, mat, weigh):
    p = Part(name, mat, weigh)
    PARTS.append(p)
    return p


def loft(pt, rings, axis_pts, closed=True, tile=0.5, cap_start=False, cap_end=False, uv_rot=False):
    """Skins a list of rings (equal-length point lists). Faces point away from the ring's axis point."""
    n = len(rings[0])
    ids = [[pt.vert(p) for p in ring] for ring in rings]
    vs = [0.0]
    for a, b in zip(axis_pts[:-1], axis_pts[1:]):
        vs.append(vs[-1] + (Vector(b) - Vector(a)).length)
    for i in range(len(rings) - 1):
        us, acc = [0.0], 0.0
        ring = rings[i]
        for j in range(n - (0 if closed else 1)):
            acc += (ring[(j + 1) % n] - ring[j]).length
            us.append(acc)
        for j in range(n if closed else n - 1):
            j2 = (j + 1) % n
            quad = [ids[i][j], ids[i][j2], ids[i + 1][j2], ids[i + 1][j]]
            uvq = [(us[j], vs[i]), (us[j + 1], vs[i]), (us[j + 1], vs[i + 1]), (us[j], vs[i + 1])]
            uvq = [((v, u) if uv_rot else (u, v)) for u, v in uvq]
            uvq = [(u / tile, v / tile) for u, v in uvq]
            pts = [pt.v[k] for k in quad]
            nrm = (pts[1] - pts[0]).cross(pts[3] - pts[0])
            centre = sum(pts, Vector()) / 4
            ax = (Vector(axis_pts[i]) + Vector(axis_pts[i + 1])) / 2
            if nrm.dot(centre - ax) < 0:
                quad, uvq = quad[::-1], uvq[::-1]
            pt.face(quad, uvq)
    for cap, ring_ids, axp in ((cap_start, ids[0], axis_pts[0]), (cap_end, ids[-1], axis_pts[-1])):
        if cap:
            c = pt.vert(axp)
            for j in range(n):
                tri = [ring_ids[j], ring_ids[(j + 1) % n], c]
                pts = [pt.v[k] for k in tri]
                nrm = (pts[1] - pts[0]).cross(pts[2] - pts[0])
                other = Vector(axis_pts[1] if ring_ids is ids[0] else axis_pts[-2])
                if nrm.dot(Vector(axp) - other) < 0:
                    tri = tri[::-1]
                pt.face(tri, [(0.5, 0.5)] * 3)
    return ids


def ring(c, a, b, ra, rb, n=24, phi0=0.0, phi1=TAU, closed=True, wobble=None, sq=1.0):
    """Ellipse around c in the plane (a, b): p = c + a*ra*sin(phi) + b*rb*cos(phi); phi = 0 points along b."""
    c, a, b = Vector(c), Vector(a), Vector(b)
    pts = []
    count = n if closed else n + 1
    for k in range(count):
        phi = phi0 + (phi1 - phi0) * k / n
        s, co = math.sin(phi), math.cos(phi)
        if sq != 1.0:  # superellipse: boxier cross-section
            s, co = math.copysign(abs(s) ** sq, s), math.copysign(abs(co) ** sq, co)
        r = 1.0 + (wobble(phi) if wobble else 0.0)
        pts.append(c + a * (ra * s * r) + b * (rb * co * r))
    return pts


def box(pt, c, size, rot=Matrix.Identity(3), tile=0.2):
    c = Vector(c)
    hx, hy, hz = (s / 2 for s in size)
    corners = [Vector((sx * hx, sy * hy, sz * hz)) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    ids = [pt.vert(c + rot @ q) for q in corners]
    for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
        pt.face([ids[k] for k in f], [(0, 0), (size[0] / tile, 0), (size[0] / tile, size[2] / tile), (0, size[2] / tile)])


def tube(pt, path, radii, n=12, tile=0.3, caps=True):
    """Round tube along a polyline (for straps, locks, gun parts)."""
    path = [Vector(p) for p in path]
    rings_ = []
    for i, p in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        a = d.cross(Z if abs(d.dot(Z)) < 0.9 else X).normalized()
        b = d.cross(a).normalized()
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        rr = r if isinstance(r, tuple) else (r, r)
        rings_.append(ring(p, a, b, rr[0], rr[1], n))
    loft(pt, rings_, path, tile=tile, cap_start=caps, cap_end=caps)


# --------------------------------------------------------------------------- coat
# (z, half-width, half-depth, centre y, front opening in metres)
COAT = [
    (1.565, 0.095, 0.082, -0.012, 0.075),
    (1.54, 0.165, 0.11, -0.01, 0.09),
    (1.505, 0.215, 0.124, -0.006, 0.11),
    (1.45, 0.226, 0.13, 0.0, 0.15),
    (1.38, 0.212, 0.134, 0.006, 0.19),
    (1.28, 0.197, 0.134, 0.01, 0.17),
    (1.18, 0.186, 0.13, 0.01, 0.15),
    (1.12, 0.182, 0.126, 0.006, 0.15),
    (1.02, 0.196, 0.134, 0.0, 0.16),
    (0.86, 0.226, 0.15, 0.0, 0.17),
    (0.66, 0.256, 0.168, -0.006, 0.18),
    (0.47, 0.279, 0.183, -0.01, 0.19),
    (0.41, 0.283, 0.186, -0.01, 0.19),
]


def coat_fold(z):
    amp = 0.012 + 0.03 * smooth(1.05, 0.45, z)
    return lambda phi: amp * (0.6 * math.sin(phi * 7 + 1.3) + 0.4 * math.sin(phi * 12 + 0.4 + z * 3))


def coat_point(phi, z, out=0.0):
    """Point on the coat surface at angle phi (0 = front) and height z (interpolated rings), pushed out by `out`."""
    for (z0, a0, b0, c0, _), (z1, a1, b1, c1, _) in zip(COAT[:-1], COAT[1:]):
        if z1 <= z <= z0:
            t = (z0 - z) / (z0 - z1)
            a, b, cy = a0 + (a1 - a0) * t, b0 + (b1 - b0) * t, c0 + (c1 - c0) * t
            r = 1 + coat_fold(z)(phi)
            p = Vector((math.sin(phi) * a * r, cy + math.cos(phi) * b * r, z))
            nrm = Vector((math.sin(phi) / a, math.cos(phi) / b, 0)).normalized()
            return p + nrm * out, nrm
    raise ValueError(z)


coat = part("coat", "coat", coat_w)
rings_, axes = [], []
for z, a, b, cy, gap in COAT:
    g = gap / ((a + b) / 2)
    rings_.append(ring((0, cy, z), X, Y, a, b, n=40, phi0=g / 2, phi1=TAU - g / 2, closed=False, wobble=coat_fold(z)))
    axes.append((0, cy, z))
loft(coat, rings_, axes, closed=False, tile=0.6)

# Lapels: folded back either side of the opening, notched at the collar.
lap = part("lapels", "coat", coat_w)
for s in (1, -1):
    pts_in, pts_out, ax = [], [], []
    for z, width in ((1.55, 0.06), (1.5, 0.1), (1.44, 0.11), (1.37, 0.095), (1.3, 0.06), (1.22, 0.025), (1.16, 0.0)):
        gap = next(g for zz, *_, g in COAT if zz <= z + 1e-6) if z < 1.565 else 0.075
        a_ = (0.2 + 0.18) / 2
        phi_edge = s * (gap / 2 / a_ + 0.01)
        p_in, n_in = coat_point(phi_edge % TAU, z, 0.012)
        p_out, _ = coat_point((phi_edge + s * (width / a_ + 0.001)) % TAU, z, 0.008)
        pts_in.append(p_in)
        pts_out.append(p_out)
        ax.append(p_in - n_in * 0.1)
    loft(lap, [[pi, po] for pi, po in zip(pts_in, pts_out)], ax, closed=False, tile=0.6)

# Collar: a stand-up band around the neck, its points falling onto the lapels.
col = part("collar", "coat", torso_w)
collar_rings = [ring((0, -0.012, z), X, Y, a, b, n=28, phi0=0.5, phi1=TAU - 0.5, closed=False)
                for z, a, b in ((1.555, 0.1, 0.086), (1.59, 0.09, 0.08), (1.605, 0.1, 0.09), (1.565, 0.13, 0.11))]
loft(col, collar_rings, [(0, -0.012, 1.555), (0, -0.012, 1.59), (0, -0.012, 1.61), (0, -0.012, 1.62)], closed=False, tile=0.6)

# Back yoke (storm cape) across the shoulders, epaulettes, back belt, hanging belt ends, buttons, pockets.
yoke = part("yoke", "coat", torso_w)
loft(yoke, [[coat_point(phi, z, 0.012)[0] for phi in np.linspace(2.0, TAU - 2.0, 18)] for z in (1.52, 1.45, 1.38, 1.35)],
     [(0, 0, z) for z in (1.52, 1.45, 1.38, 1.35)], closed=False, tile=0.6)
belt = part("coatbelt", "coat", coat_w)
loft(belt, [[coat_point(phi, z, 0.011)[0] for phi in np.linspace(1.45, TAU - 1.45, 22)] for z in (1.15, 1.12, 1.09)],
     [(0, 0, z) for z in (1.15, 1.12, 1.09)], closed=False, tile=0.3)
for s in (1, -1):  # untied belt ends hanging from the side loops
    top, nrm = coat_point((s * 1.62) % TAU, 1.12, 0.03)
    path = [top + Vector((0, 0, -dz)) + nrm * (0.012 * math.sin(dz * 4)) for dz in np.linspace(0, 0.45, 8)]
    tube(belt, path, [(0.022, 0.006)] * 8, n=8, tile=0.3)
    if s < 0:  # buckle on the left end
        buck = part("buckle_belt", "metal", coat_w)
        box(buck, path[-1] + Vector((0, 0, -0.03)), (0.05, 0.012, 0.045))
    loopp = part(f"loop{s}", "coat", coat_w)
    box(loopp, coat_point((s * 1.62) % TAU, 1.12, 0.022)[0], (0.03, 0.03, 0.07))
btn = part("buttons", "button", coat_w)
for s in (1, -1):
    for z in (1.33, 1.21, 1.03, 0.9, 0.76):
        gap = next(g for zz, *_, g in COAT if zz <= z)
        p, nrm = coat_point((s * (gap / 2 / 0.19 + 0.2)) % TAU, z, 0.008)
        box(btn, p, (0.02, 0.012, 0.02))
for s in (1, -1):  # flap pockets
    p, nrm = coat_point((s * 1.0) % TAU, 0.93, 0.01)
    rot = Matrix.Rotation(math.atan2(nrm.x, nrm.y), 3, "Z").inverted()
    box(coat, p, (0.15, 0.012, 0.055), rot=rot.inverted() @ Matrix.Rotation(0, 3, "Z"))
    for sh in (1, -1):  # epaulettes
        pass
for s in (1, -1):
    box(col, (s * 0.15, -0.01, 1.535), (0.085, 0.04, 0.01), rot=Matrix.Rotation(s * 0.35, 3, "Y"))
    box(btn, (s * 0.18, -0.01, 1.525), (0.016, 0.016, 0.01), rot=Matrix.Rotation(s * 0.35, 3, "Y"))

# --------------------------------------------------------------------------- sleeves, cuffs, hands
SLEEVE = [(0.12, 0.09, 0.088), (0.2, 0.082, 0.078), (0.3, 0.072, 0.07), (0.45, 0.062, 0.062), (0.6, 0.057, 0.056),
          (0.645, 0.064, 0.063), (0.69, 0.066, 0.064), (0.7, 0.064, 0.062)]
for side, sx in (("R", 1), ("L", -1)):
    sl = part(f"sleeve_{side}", "coat", arm_w(side))
    def sleeve_wob(x):
        return lambda phi: 0.025 * math.sin(phi * 5 + x * 20) * smooth(0.2, 0.5, x)
    rs = [ring((sx * x, 0, SH_Z - 0.01 * x), Z, Y, rz, ry, n=18, wobble=sleeve_wob(x)) for x, ry, rz in SLEEVE]
    loft(sl, rs, [(sx * x, 0, SH_Z - 0.01 * x) for x, *_ in SLEEVE], tile=0.6)
    cuffstrap = part(f"cuffstrap_{side}", "coat", arm_w(side))
    loft(cuffstrap, [ring((sx * x, 0, SH_Z - 0.006), Z, Y, 0.067, 0.066, n=18) for x in (0.6, 0.63)],
         [(sx * 0.6, 0, SH_Z), (sx * 0.63, 0, SH_Z)], tile=0.3)
    box(part(f"cuffbuckle_{side}", "metal", arm_w(side)), (sx * 0.615, 0.0, SH_Z + 0.068), (0.028, 0.02, 0.008))
    sc = part(f"shirtcuff_{side}", "shirt", arm_w(side))
    loft(sc, [ring((sx * x, 0, SH_Z - 0.007), Z, Y, 0.042, 0.044, n=14) for x in (0.66, 0.715)],
         [(sx * 0.66, 0, SH_Z), (sx * 0.715, 0, SH_Z)], tile=0.2, cap_end=False)
    hand = part(f"hand_{side}", "skin", arm_w(side))
    HAND = [(0.7, 0.03, 0.022), (0.72, 0.038, 0.024), (0.76, 0.044, 0.027), (0.79, 0.043, 0.026), (0.81, 0.036, 0.022), (0.82, 0.022, 0.014)]
    loft(hand, [ring((sx * x, 0.0, SH_Z - 0.006), Z, Y, rz, ry, n=12, sq=0.75) for x, ry, rz in HAND],
         [(sx * x, 0, SH_Z) for x, *_ in HAND], tile=0.1, cap_end=True)
    tube(hand, [(sx * 0.73, 0.03, SH_Z - 0.01), (sx * 0.765, 0.045, SH_Z - 0.02), (sx * 0.79, 0.04, SH_Z - 0.035)],
         [0.011, 0.01, 0.009], n=8, tile=0.1)  # thumb

# --------------------------------------------------------------------------- shirt, tie, trousers, belt, shoes
shirt = part("shirt", "shirt", torso_w)
SH = [(1.6, 0.06, 0.058, 0.0), (1.56, 0.075, 0.07, 0.0), (1.5, 0.15, 0.1, 0.0), (1.38, 0.168, 0.112, 0.012),
      (1.25, 0.158, 0.11, 0.015), (1.12, 0.152, 0.105, 0.008)]
loft(shirt, [ring((0, cy, z), X, Y, a, b, n=28) for z, a, b, cy in SH], [(0, cy, z) for z, a, b, cy in SH], tile=0.4)
sc_ = part("shirtcollar", "shirt", torso_w)
for s in (1, -1):  # collar points
    box(sc_, (s * 0.035, 0.065, 1.575), (0.05, 0.012, 0.035), rot=Matrix.Rotation(s * 0.5, 3, "Y") @ Matrix.Rotation(-0.35, 3, "X"))
loft(sc_, [ring((0, -0.004, z), X, Y, 0.066, 0.064, n=20, phi0=0.25, phi1=TAU - 0.25, closed=False) for z in (1.585, 1.62)],
     [(0, -0.004, 1.585), (0, -0.004, 1.62)], closed=False, tile=0.3)


def shirt_front(z):
    for (z0, a0, b0, c0), (z1, a1, b1, c1) in zip(SH[:-1], SH[1:]):
        if z1 <= z <= z0:
            t = (z0 - z) / (z0 - z1)
            return c0 + (c1 - c0) * t + b0 + (b1 - b0) * t
    return 0.11


tie = part("tie", "tie", torso_w)
TIE = [(1.575, 0.017), (1.55, 0.022), (1.45, 0.03), (1.3, 0.036), (1.19, 0.04), (1.165, 0.0)]
tl = [[Vector((-w, shirt_front(z) + 0.007, z)), Vector((w, shirt_front(z) + 0.007, z))] for z, w in TIE]
loft(tie, tl, [(0, shirt_front(z) - 0.05, z) for z, _ in TIE], closed=False, tile=0.2)
box(tie, (0, shirt_front(1.57) + 0.012, 1.572), (0.04, 0.022, 0.032))

for side, sx in (("R", 1), ("L", -1)):
    leg = part(f"leg_{side}", "trousers", leg_w(side))
    LEG = [(1.0, 0.09, 0.095), (0.9, 0.088, 0.093), (0.72, 0.078, 0.082), (KNEE_Z, 0.068, 0.072), (0.3, 0.068, 0.07),
           (0.12, 0.072, 0.074), (0.085, 0.073, 0.075)]
    loft(leg, [ring((sx * LEG_X, 0.004, z), X, Y, a, b, n=16, wobble=lambda phi, z=z: 0.02 * math.sin(phi * 4 + z * 9))
               for z, a, b in LEG], [(sx * LEG_X, 0, z) for z, *_ in LEG], tile=0.4)
    shoe = part(f"shoe_{side}", "shoes", leg_w(side))
    SHOE = [(-0.075, 0.034, 0.035, 0.05), (-0.055, 0.046, 0.05, 0.06), (-0.01, 0.05, 0.06, 0.065), (0.05, 0.052, 0.045, 0.05),
            (0.12, 0.05, 0.034, 0.04), (0.18, 0.044, 0.028, 0.032), (0.215, 0.03, 0.02, 0.024), (0.232, 0.012, 0.01, 0.02)]
    rings_s = []
    for y, a, b, cz in SHOE:
        pts = ring((sx * LEG_X, y, cz), X, Z, a, b, n=16)
        rings_s.append([Vector((p.x, p.y, max(p.z, 0.004))) for p in pts])
    loft(shoe, rings_s, [(sx * LEG_X, y, cz) for y, a, b, cz in SHOE], tile=0.15, cap_start=True, cap_end=True, uv_rot=True)
    box(shoe, (sx * LEG_X, 0.075, 0.007), (0.088, 0.29, 0.014))  # sole and heel
pelvis = part("pelvis", "trousers", torso_w)
PV = [(1.13, 0.158, 0.108), (1.04, 0.168, 0.114), (0.95, 0.158, 0.11), (0.88, 0.12, 0.09)]
loft(pelvis, [ring((0, 0.005, z), X, Y, a, b, n=24) for z, a, b in PV], [(0, 0, z) for z, *_ in PV], tile=0.4)
tb = part("trouserbelt", "leather", torso_w)
loft(tb, [ring((0, 0.006, z), X, Y, 0.162, 0.112, n=24) for z in (1.125, 1.09)], [(0, 0, 1.125), (0, 0, 1.09)], tile=0.3)
box(part("trouserbuckle", "metal", torso_w), (0, 0.12, 1.107), (0.05, 0.01, 0.04))

# --------------------------------------------------------------------------- head, ears, neck, hair
HEAD_C = Vector((0.0, 0.004, 1.751))


def head_point(lat, lon):
    """Sculpted head: boxy superellipsoid + nose, brow, eye sockets, cheekbones, jaw, chin."""
    cl, sl = math.cos(lat), math.sin(lat)
    sx_, cy_ = math.sin(lon), math.cos(lon)
    hx = math.copysign(abs(sx_) ** 0.8, sx_) * abs(cl) ** 0.9
    hy = math.copysign(abs(cy_) ** 0.8, cy_) * abs(cl) ** 0.9
    lz = (0.112 if sl > 0 else 0.124) * sl
    x = 0.074 * hx
    y = (0.094 if hy > 0 else 0.102) * hy
    front = max(hy, 0.0)
    # Jaw narrows and the chin comes forward below the mouth.
    jaw = smooth(-0.01, -0.1, lz)
    x *= 1 - 0.3 * jaw
    y += front * jaw * 0.012
    # Brow ridge, eye sockets, cheekbones, nose, lips, chin.
    y += front * 0.009 * math.exp(-((lz - 0.028) / 0.012) ** 2) * smooth(0.07, 0.02, abs(x))
    y -= front * 0.01 * math.exp(-((abs(x) - 0.036) / 0.016) ** 2 - ((lz - 0.008) / 0.012) ** 2)
    x += math.copysign(0.006, x) * math.exp(-((lz + 0.01) / 0.025) ** 2) * front
    nose = math.exp(-(x / 0.012) ** 2) * smooth(0.02, -0.03, lz) * smooth(-0.048, -0.034, lz)
    y += front * nose * (0.008 + 0.018 * smooth(0.02, -0.03, lz))
    y += front * 0.005 * math.exp(-(x / 0.03) ** 2 - ((lz + 0.068) / 0.01) ** 2)
    y += front * 0.008 * math.exp(-(x / 0.035) ** 2 - ((lz + 0.105) / 0.02) ** 2)
    return HEAD_C + Vector((x, y, lz))


def photo_uv(p):
    u = (MID_PX + p.x / PX) / FW
    v = 1 - (EYE_PX + (EYE_Z - p.z) / PX) / FH
    return (u, v)


head = part("head", "face", fixed("head"))
LAT, LON = 26, 40
grid = [[head_point(-math.pi / 2 * 0.985 + math.pi * 0.985 * i / LAT, TAU * j / LON) for j in range(LON)] for i in range(LAT + 1)]
gid = [[head.vert(p) for p in row] for row in grid]


def arcs(row, step):
    """Horizontal arc length from the front centre (j = 0) to each vertex, walking round one way (+1 or -1)."""
    out, acc, j = {0: 0.0}, 0.0, 0
    for _ in range(LON // 2 + 1):
        j2 = (j + step) % LON
        a, b = row[j], row[j2]
        acc += math.hypot(b.x - a.x, b.y - a.y)
        out[j2] = acc * step
        j = j2
    return out


ARC_POS = [arcs(row, 1) for row in grid]
ARC_NEG = [arcs(row, -1) for row in grid]


def head_uv(i, j, side):
    """Front: the photo, planar (keeps the features where they are). Round the sides the mapping follows arc length,
    so it walks out of the face into the skin the texture carries on past the photo's face edge (no smear, no seam)."""
    p = grid[i][j]
    lon = abs(((TAU * j / LON + math.pi) % TAU) - math.pi)
    s = (ARC_POS if side > 0 else ARC_NEG)[i].get(j, 0.0)
    w = smooth(0.5, 1.1, lon)
    m = p.x * (1 - w) + s * w
    u = clamp((MID_PX + m / PX) / FW, 0.004, 0.996)
    v = clamp(1 - (EYE_PX + (EYE_Z - p.z) / PX) / FH, 0.004, 0.996)
    return (u, v)


for i in range(LAT):
    for j in range(LON):
        j2 = (j + 1) % LON
        side = 1 if j < LON // 2 else -1
        quad = [gid[i][j], gid[i + 1][j], gid[i + 1][j2], gid[i][j2]]
        uvs = [head_uv(i, j, side), head_uv(i + 1, j, side), head_uv(i + 1, j2, side), head_uv(i, j2, side)]
        pts = [head.v[k] for k in quad]
        centre = sum(pts, Vector()) / 4
        nrm = (pts[1] - pts[0]).cross(pts[3] - pts[0])
        if nrm.dot(centre - HEAD_C) < 0:
            quad, uvs = quad[::-1], uvs[::-1]
        head.face(quad, uvs)
for s in (1, -1):  # ears, on the skin the face texture carries past the cheeks
    ear = part(f"ear_{s}", "face", fixed("head"))
    # A shell: base on the scalp, the rim (helix) standing out and leaning back, a lip folding in, a hollow bowl.
    ec = Vector((s * 0.066, -0.01, 1.744))
    out = Matrix.Rotation(-s * 0.25, 3, "Z") @ Vector((s, 0, 0))  # flares a little backwards
    up = Matrix.Rotation(-0.2, 3, "X") @ Z  # leans back
    fwd = up.cross(out).normalized() * s
    ts = np.linspace(0, TAU, 16, endpoint=False)

    def ear_ring(scale, o):
        pts_ = []
        for t in ts:
            lobe = 0.85 if math.sin(t) < 0 else 1.0  # narrower lobe
            o_t = o * (0.65 if math.sin(t) < -0.5 else 1.0)  # lobe sits closer to the head
            pts_.append(ec + fwd * (0.018 * scale * lobe * math.cos(t)) + up * (0.03 * scale * math.sin(t)) + out * o_t)
        return pts_

    rings_e = [ear_ring(0.85, 0.0), ear_ring(1.0, 0.014), ear_ring(0.95, 0.019), ear_ring(0.7, 0.016)]
    ids_e = [[ear.vert(p) for p in r] for r in rings_e]
    bowl = ear.vert(ec + out * 0.006 + fwd * 0.003)
    ex = MID_PX + s * 0.1 / PX

    def euv(p, ex=ex):
        return ((ex + (p.y + 0.01) / PX * 0.5) / FW, 1 - (430 + (1.744 - p.z) / PX * 0.5) / FH)

    BOWL_UV = (ex / FW, 1 - 660 / FH)  # the shaded stubble band: a darker hollow
    n_e = len(ts)
    for r in range(len(rings_e) - 1):
        for k in range(n_e):
            k2 = (k + 1) % n_e
            quad = [ids_e[r][k], ids_e[r][k2], ids_e[r + 1][k2], ids_e[r + 1][k]]
            quad = quad if s > 0 else quad[::-1]
            ear.face(quad, [euv(ear.v[q]) for q in quad])
    for k in range(n_e):
        tri = [ids_e[-1][k], ids_e[-1][(k + 1) % n_e], bowl]
        tri = tri if s > 0 else tri[::-1]
        ear.face(tri, [euv(ear.v[tri[0]]), euv(ear.v[tri[1]]), BOWL_UV] if s > 0 else [BOWL_UV, euv(ear.v[tri[1]]), euv(ear.v[tri[2]])])
neck = part("neck", "face", fixed("neck"))
NK = [(1.52, 0.066, 0.062), (1.6, 0.062, 0.058), (1.67, 0.058, 0.055)]
loft(neck, [ring((0, -0.004, z), X, Y, a, b, n=16) for z, a, b in NK], [(0, -0.004, z) for z, *_ in NK], tile=0.2)
# Onto the grown-out skin beside the cheek (the photo's own neck is beard and collar).
neck.uv = [[((MID_PX + 0.1 / PX) / FW + u * 0.03, 0.4 + v * 0.05) for u, v in f] for f in neck.uv]  # in the jaw shadow


def hairline(lon):
    """Height (relative to the head centre) where the hair starts, by angle around the head (0 = front)."""
    a = abs(((lon + math.pi) % TAU) - math.pi)  # 0 front .. pi back
    pts = [(0.0, 0.082), (0.6, 0.07), (1.1, 0.045), (1.3, 0.0), (1.42, -0.025), (1.52, 0.03), (1.85, 0.02), (2.1, -0.04),
           (2.5, -0.06), (math.pi, -0.066)]  # sideburns in front of the ears, then over them
    for (a0, h0), (a1, h1) in zip(pts[:-1], pts[1:]):
        if a0 <= a <= a1:
            return h0 + (h1 - h0) * (a - a0) / (a1 - a0)
    return -0.075


hair = part("hair", "hair", fixed("head"))
HL = 22
hrows = []
for i in range(HL + 1):
    row = []
    for j in range(LON):
        lon = TAU * j / LON
        z_start = hairline(lon)
        lat_start = math.asin(clamp(z_start / 0.112, -1, 1))
        lat = lat_start + (math.pi / 2 * 0.985 - lat_start) * i / HL
        p = head_point(lat, lon)
        d = (p - HEAD_C).normalized()
        thick = 0.003 + 0.007 * smooth(0, 0.6, i / HL)  # dark base under the locks
        row.append(p + d * thick)
    hrows.append(row)
hid = [[hair.vert(p) for p in row] for row in hrows]
for i in range(HL):
    for j in range(LON):
        j2 = (j + 1) % LON
        quad = [hid[i][j], hid[i][j2], hid[i + 1][j2], hid[i + 1][j]]
        pts = [hair.v[k] for k in quad]
        centre = sum(pts, Vector()) / 4
        uvs = [(j / LON * 3, i / HL), ((j + 1) / LON * 3, i / HL), ((j + 1) / LON * 3, (i + 1) / HL), (j / LON * 3, (i + 1) / HL)]
        nrm = (pts[1] - pts[0]).cross(pts[3] - pts[0])
        if nrm.dot(centre - HEAD_C) < 0:
            quad, uvs = quad[::-1], uvs[::-1]
        hair.face(quad, uvs)
# Hairline rim (thickness at the edge) and loose locks falling over the forehead and temples.
rim = [[hrows[0][j], grid_p] for j, grid_p in enumerate(head_point(math.asin(clamp(hairline(TAU * j / LON) / 0.112, -1, 1)) - 0.02, TAU * j / LON) for j in range(LON))]
loft(hair, [[r[0] for r in rim], [r[1] for r in rim]], [HEAD_C + Vector((0, 0, 0.06)), HEAD_C], closed=True, tile=0.05)
def dir_of(lat, lon):
    return Vector((math.cos(lat) * math.sin(lon), math.cos(lat) * math.cos(lon), math.sin(lat)))


def lat_at(lon, dz=0.0):
    return math.asin(clamp((hairline(lon) + dz) / 0.112, -1, 1))


def on_head(d, off):
    p = head_point(math.asin(clamp(d.z, -1, 1)), math.atan2(d.x, d.y))
    n = (p - HEAD_C).normalized()
    return p + n * off, n


def lock(d0, d1, n=12, width=0.022, thick=0.007, off0=0.006, puff=0.016, front=0.0, wave=0.006, phase=0.0, tip=0.0):
    """One lock of hair: a flat tapering ribbon following the scalp along the great circle d0 -> d1, lifted off it
    (puff in the middle, extra volume at the front, ends curling out), waving sideways."""
    d0, d1 = d0.normalized(), d1.normalized()
    axis, ang = d0.cross(d1).normalized(), d0.angle(d1)
    pts, nrms = [], []
    for k in range(n):
        t = k / (n - 1)
        off = off0 + puff * math.sin(math.pi * t) ** 0.7 + front * math.exp(-((t - 0.2) / 0.14) ** 2) * smooth(0, 0.12, t) + tip * t ** 3
        p, nrm = on_head(Matrix.Rotation(ang * t, 3, axis) @ d0, off)
        pts.append(p)
        nrms.append(nrm)
    rings_, centres = [], []
    for k in range(n):
        t = k / (n - 1)
        tan = (pts[min(k + 1, n - 1)] - pts[max(k - 1, 0)]).normalized()
        b = tan.cross(nrms[k]).normalized()
        up = b.cross(tan).normalized()
        c = pts[k] + b * wave * math.sin(t * 7 + phase) + up * 0.003 * math.sin(t * 5 + phase * 1.3)
        rings_.append(ring(c, b, up, width * (1 - 0.75 * t ** 1.5) + 0.002, thick * (1 - 0.5 * t) + 0.001, n=8))
        centres.append(c)
    loft(hair, rings_, centres, tile=0.05, cap_start=True, cap_end=True)


hrng = np.random.default_rng(77)
for k in range(22):  # top: from the front hairline, up with a little volume and swept back over the crown
    lon0 = -1.2 + 2.4 * k / 21 + hrng.uniform(-0.04, 0.04)
    lock(dir_of(lat_at(lon0, 0.002), lon0), dir_of(-0.3 + hrng.uniform(-0.15, 0.1), math.pi - lon0 * 0.45), n=16,
         width=0.018, thick=0.006, off0=0.001, puff=0.013, front=0.014 * (1 - abs(lon0) / 1.3), wave=0.007,
         phase=k * 1.7)
for s in (1, -1):  # sides: above the ears, back to the nape, ends curling out
    for k in range(7):
        lon0 = s * (1.55 + 0.45 * k / 6)  # above and behind the ear, leaving it clear
        lat0 = lat_at(lon0, 0.006)
        lock(dir_of(lat0, lon0), dir_of(lat0 * 0.4 - 0.15, s * 2.7), n=10, width=0.016, thick=0.006, off0=0.002,
             puff=0.005, wave=0.005, phase=k * 1.3, tip=0.008)
for k in range(14):  # back: from the crown down to the nape
    lon = math.pi - 1.1 + 2.2 * k / 13 + hrng.uniform(-0.05, 0.05)
    lock(dir_of(1.1, lon), dir_of(lat_at(lon, 0.004), lon + 0.15 * math.sin(k)), n=12, width=0.022, thick=0.007,
         off0=0.004, puff=0.008, wave=0.006, phase=k * 2.1, tip=0.016)
for s in (1, -1):  # sideburns
    lock(dir_of(0.45, s * 1.32), dir_of(-0.2, s * 1.38), n=6, width=0.014, thick=0.004, off0=0.001, puff=0.002, wave=0.002)
for lon, drop, curl in ((0.12, 0.05, 0.4), (0.3, 0.045, -0.3), (-0.2, 0.035, 0.5)):  # loose strands on the forehead
    top = head_point(lat_at(lon, 0.02), lon)
    d = (top - HEAD_C).normalized()
    path = [top + d * (0.022 + 0.006 * math.sin(t * 3)) + Vector((curl * 0.02 * math.sin(t * 2), 0, -drop * t))
            for t in np.linspace(0, 1, 6)]
    tube(hair, path, [0.008, 0.007, 0.006, 0.005, 0.003, 0.0015], n=7, tile=0.05)

# =========================================================================== objects, armature, skinning
arm_data = bpy.data.armatures.new("ThomasRig")
rig = bpy.data.objects.new("ThomasRig", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, (h, t, parent) in BONES.items():
    eb = arm_data.edit_bones.new(name)
    eb.head, eb.tail = h, t
    eb.roll = 0.0
for name, (h, t, parent) in BONES.items():
    if parent:
        arm_data.edit_bones[name].parent = arm_data.edit_bones[parent]
        arm_data.edit_bones[name].use_connect = (Vector(BONES[parent][1]) - Vector(h)).length < 1e-4
bpy.ops.object.mode_set(mode="OBJECT")

objs = []
for pt in PARTS:
    if not pt.f:
        continue
    me = bpy.data.meshes.new(pt.name)
    me.from_pydata([tuple(v) for v in pt.v], [], pt.f)
    uvl = me.uv_layers.new(name="UVMap")
    k = 0
    for poly, uvs in zip(me.polygons, pt.uv):
        for li, uv in zip(poly.loop_indices, uvs):
            uvl.data[li].uv = uv
        k += 1
    me.materials.append(MATS[pt.mat])
    me.validate()
    for poly in me.polygons:
        poly.use_smooth = pt.mat not in ("button", "metal")
    ob = bpy.data.objects.new(pt.name, me)
    scene.collection.objects.link(ob)
    groups = {}
    for vi, v in enumerate(pt.v):
        for bone, w in pt.weigh(v).items():
            if w > 1e-3:
                if bone not in groups:
                    groups[bone] = ob.vertex_groups.new(name=bone)
                groups[bone].add([vi], w, "REPLACE")
    objs.append(ob)

# One skinned mesh: join every part (materials become groups).
bpy.ops.object.select_all(action="DESELECT")
for ob in objs:
    ob.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "Thomas"
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))
body.parent = rig
mod = body.modifiers.new("Armature", "ARMATURE")
mod.object = rig


# =========================================================================== pose: hands on the SMG, then make it the rest pose
GUN_C = Vector((0.1, 0.3, 1.26))  # receiver centre; the gun points +Y
GRIP_R = GUN_C + Vector((0.0, -0.06, -0.09))
GRIP_L = GUN_C + Vector((-0.005, 0.2, -0.075))


def two_bone(shoulder, target, la, lb, pole):
    d = target - shoulder
    dist = min(d.length, (la + lb) * 0.999)
    dn = d.normalized()
    cos_a = clamp((la * la + dist * dist - lb * lb) / (2 * la * dist), -1, 1)
    perp = (pole - dn * pole.dot(dn)).normalized()
    elbow = shoulder + dn * (la * cos_a) + perp * (la * math.sqrt(1 - cos_a * cos_a))
    return elbow, shoulder + dn * dist


def aim_bone(pb, head, tail):
    """Points pose bone pb from head to tail (armature space), keeping its roll as close to rest as possible."""
    rest = pb.bone.matrix_local
    rest_dir = (rest.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = rest_dir.rotation_difference((tail - head).normalized())
    m = (q.to_matrix() @ rest.to_3x3()).to_4x4()
    m.translation = head
    pb.matrix = m
    bpy.context.view_layer.update()


if not TPOSE:
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    pbs = rig.pose.bones
    for side, target, pole, sh_fwd in (("R", GRIP_R, Vector((1.0, -0.4, -1.0)), 0.04), ("L", GRIP_L, Vector((-1.0, 0.0, -1.2)), 0.07)):
        sx = 1 if side == "R" else -1
        sh_head = Vector(BONES[f"shoulder_{side}"][0])
        sh_tail = Vector((sx * (SH_X - 0.01), sh_fwd, SH_Z - 0.01))
        aim_bone(pbs[f"shoulder_{side}"], sh_head, sh_tail)
        la = ELB_X - SH_X
        lb = WR_X - ELB_X
        wrist_target = target - (target - sh_tail).normalized() * 0.055
        elbow, wrist = two_bone(sh_tail, wrist_target, la, lb, pole)
        aim_bone(pbs[f"upperarm_{side}"], sh_tail, elbow)
        aim_bone(pbs[f"forearm_{side}"], elbow, wrist)
        aim_bone(pbs[f"hand_{side}"], wrist, wrist + (target - wrist).normalized() * (HAND_X - WR_X))
    # A hint of attitude: head down a touch, chest turned into the gun.
    pbs["head"].rotation_mode = "XYZ"
    pbs["head"].rotation_euler = (math.radians(6), 0, 0)
    pbs["chest"].rotation_mode = "XYZ"
    pbs["chest"].rotation_euler = (0, math.radians(-8), 0)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    with bpy.context.temp_override(object=body, active_object=body):
        bpy.ops.object.modifier_apply(modifier="Armature")
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    mod = body.modifiers.new("Armature", "ARMATURE")
    mod.object = rig

# =========================================================================== SMG (period look), parented to the right hand
gun = Part("gun", "gunmetal", None)
wood = Part("gunwood", "gunwood", None)
c = GUN_C
box(gun, c + Vector((0, 0.02, 0)), (0.055, 0.3, 0.075))  # receiver
tube(gun, [c + Vector((0, 0.17, 0.01)), c + Vector((0, 0.48, 0.01))], 0.015, n=10)  # barrel
tube(gun, [c + Vector((0, 0.18, 0.01)), c + Vector((0, 0.33, 0.01))], 0.027, n=12)  # finned shroud
for k in range(6):
    tube(gun, [c + Vector((0, 0.19 + k * 0.024, 0.01)), c + Vector((0, 0.2 + k * 0.024, 0.01))], 0.031, n=12)
tube(gun, [c + Vector((0, 0.47, 0.01)), c + Vector((0, 0.5, 0.01))], 0.02, n=10)  # compensator
box(gun, c + Vector((0, 0.08, -0.11)), (0.032, 0.05, 0.15))  # magazine
box(gun, c + Vector((0, -0.02, 0.05)), (0.012, 0.02, 0.02))  # rear sight
box(gun, c + Vector((0, 0.46, 0.035)), (0.008, 0.012, 0.025))  # front sight
box(wood, c + Vector((0, -0.15, -0.035)), (0.04, 0.12, 0.075), rot=Matrix.Rotation(-0.12, 3, "X"))  # short stock
box(wood, c + Vector((0, -0.06, -0.08)), (0.036, 0.045, 0.1), rot=Matrix.Rotation(0.3, 3, "X"))  # pistol grip
box(wood, c + Vector((0, 0.2, -0.065)), (0.034, 0.04, 0.085), rot=Matrix.Rotation(-0.15, 3, "X"))  # fore grip
gun_objs = []
for pt in (gun, wood):
    me = bpy.data.meshes.new(pt.name)
    me.from_pydata([tuple(v) for v in pt.v], [], pt.f)
    uvl = me.uv_layers.new(name="UVMap")
    for poly, uvs in zip(me.polygons, pt.uv):
        for li, uv in zip(poly.loop_indices, uvs):
            uvl.data[li].uv = uv
    me.materials.append(MATS[pt.mat])
    ob = bpy.data.objects.new(pt.name, me)
    scene.collection.objects.link(ob)
    gun_objs.append(ob)
muzzle = bpy.data.objects.new("muzzle", None)
muzzle.location = c + Vector((0, 0.51, 0.01))
scene.collection.objects.link(muzzle)
bpy.context.view_layer.update()
for ob in gun_objs + [muzzle]:
    mw = ob.matrix_world.copy()
    ob.parent = rig
    ob.parent_type = "BONE"
    ob.parent_bone = "hand_R" if not TPOSE else "chest"
    bpy.context.view_layer.update()
    ob.matrix_world = mw


# =========================================================================== texture check + export + previews
def check_textures():
    problems = []
    for ob in [body] + gun_objs:
        for m in ob.data.materials:
            if not any(n.type == "TEX_IMAGE" and n.image is not None for n in m.node_tree.nodes):
                problems.append(f"untextured material {m.name}")
    used = {m.name for m in body.data.materials}
    for slot_i, m in enumerate(body.data.materials):
        if not any(p.material_index == slot_i for p in body.data.polygons):
            problems.append(f"material {m.name} unused")
    for p in problems:
        print("TEXTURE CHECK:", p)
    print(f"TEXTURE CHECK: {'OK' if not problems else str(len(problems)) + ' problem(s)'} (thomas, {len(used)} materials)")


check_textures()
bpy.ops.object.select_all(action="DESELECT")
for ob in [rig, body, muzzle] + gun_objs:
    ob.select_set(True)
bpy.context.view_layer.objects.active = rig
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_skins=True,
                          export_animations=False, export_image_format="AUTO",
                          export_def_bones=False)
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB, {len(body.data.polygons)} faces)")

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    face_tex.filepath_raw = os.path.join(PREVIEW, "face_texture.png")
    face_tex.file_format = "PNG"
    face_tex.save()
    world = bpy.data.worlds.new("grey")
    scene.world = world
    world.color = (0.35, 0.35, 0.36)
    for name, rot, e in (("key", (55, 0, 150), 4.0), ("fill", (65, 0, -140), 1.5), ("rim", (60, 0, 10), 2.5)):
        L = bpy.data.objects.new(name, bpy.data.lights.new(name, "SUN"))
        L.data.energy = e
        L.rotation_euler = tuple(math.radians(a) for a in rot)
        scene.collection.objects.link(L)
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.view_settings.view_transform = "Standard"
    views = {
        "front": ((0, 6.0, 0.95), (0, 0, 0.95), 2.05, (700, 900)),
        "side": ((6.0, 0, 0.95), (0, 0, 0.95), 2.05, (700, 900)),
        "back": ((0, -6.0, 0.95), (0, 0, 0.95), 2.05, (700, 900)),
        "three_q": ((3.0, 4.6, 1.9), (0, 0, 0.95), 2.05, (700, 900)),
        "face": ((0.25, 0.9, 1.72), (0, 0, 1.6), 0.6, (700, 700)),
        "back_close": ((0.3, -4.0, 1.2), (0.3, 0, 1.2), 0.9, (700, 700)),
        "face_side": ((0.9, 0.3, 1.74), (0, 0, 1.72), 0.45, (600, 600)),
        "head_3q": ((0.6, 0.75, 1.8), (0, 0, 1.73), 0.42, (600, 600)),
        "head_back": ((-0.45, -0.85, 1.85), (0, 0, 1.72), 0.42, (600, 600)),
    }
    for name, (loc, look, lens, res) in views.items():
        cam = bpy.data.objects.new("cam_" + name, bpy.data.cameras.new("cam_" + name))
        cam.location = loc
        cam.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = lens
        scene.collection.objects.link(cam)
        scene.camera = cam
        scene.render.resolution_x, scene.render.resolution_y = res
        scene.render.filepath = os.path.join(PREVIEW, f"thomas{'_t' if TPOSE else ''}_{name}.png")
        bpy.ops.render.render(write_still=True)
    print("previews in", PREVIEW)
