"""
Morelli & Sons, Gunsmith: a detailed 4-storey brick shop for Delancey Street (spec 0004 D-6/D-7).

Run headless (from the shooter folder):
    blender -b --factory-startup -P tools/blender/gunsmith.py -- public/models/gunsmith.glb [preview_dir]

Conventions (so it drops straight into the game):
- Blender is Z-up; the street-facing wall is at y = 0 and the building runs back to y = DEPTH (+y); "out" is -y.
  glTF export turns -y into +z, so in the game the front faces +z with the origin at the front wall's centre, ground level.
- Footprint: 12 m wide (x = -6..6), 14 m deep. Height 14.6 m incl. parapet (matches the game's collision box).
  Shop dressing (awning, lamps, fire escape, cellar doors) may reach up to ~1.8 m over the sidewalk.
- Every texture is generated here with numpy and embedded in the .glb: no external image files are needed.

Store analysis (1920s-40s New York gunsmith, family business):
- Narrow recessed entry with glazed side returns, mosaic threshold, panelled door with gilt lettering, folding security gate.
- Two display windows: walnut-panelled back wall, wall rack of long guns, velvet tiers with revolvers and ammunition,
  a target board, pendant lamps; gilt window lettering.
- Painted timber shopfront: fluted pilasters, fascia with raised serif letters, gooseneck sign lamps, striped canvas awning.
- Building: red brick with segmental brick arches, stone sills/keystones, double-hung sash windows with life behind them
  (curtains, blinds, a flower box, one boarded window), quoins, a deep bracketed cornice with a date tablet, rain and soot
  staining, a rusty fire escape, downpipe, utility meter, faded painted "ghost" adverts on the alley walls, and a busy roof.
"""

import math
import os
import sys
from contextlib import contextmanager

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

args = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
OUT = os.path.abspath(args[0] if args else "gunsmith.glb")
PREVIEW_DIR = os.path.abspath(args[1]) if len(args) > 1 else None

W, DEPTH = 12.0, 14.0
HX = W / 2
GROUND_H = 3.8  # shop floor
FLOOR_H = 3.4  # upper floors
FLOORS = 4
ROOF = GROUND_H + FLOOR_H * (FLOORS - 1)  # 14.0
PARAPET = ROOF + 0.6  # 14.6
WALL_T = 0.3  # thickness of the front skin (window recess depth)
SHOP_DEPTH = 1.35  # open depth behind the shop windows
SH_TOP = 3.25  # underside of the fascia
SIDEWALK = 0.1  # the game's sidewalk surface height

rng = np.random.default_rng(1931)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def load_font(*names):
    for n in names:
        p = os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", n)
        if os.path.exists(p):
            return bpy.data.fonts.load(p)
    return None


SERIF = load_font("georgiab.ttf", "timesbd.ttf")
SERIF_PLAIN = load_font("georgia.ttf", "times.ttf") or SERIF


# =========================================================================== textures (numpy)
def make_image(name, rgba, non_color=False):
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name, width=w, height=h, alpha=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.ascontiguousarray(rgba, dtype=np.float32).ravel())
    img.pack()
    return img


def lin(c):
    c = np.clip(np.asarray(c, dtype=np.float64), 0, 1)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def rgba(rgb, a=None):
    h, w, _ = rgb.shape
    return np.concatenate([rgb, np.ones((h, w, 1)) if a is None else a[..., None]], -1)


def normal_from_height(hgt, strength):
    gy, gx = np.gradient(hgt)
    nx, ny, nz = -gx * strength, -gy * strength, np.ones_like(hgt)
    n = np.sqrt(nx * nx + ny * ny + nz * nz)
    return rgba(np.stack([nx / n * 0.5 + 0.5, ny / n * 0.5 + 0.5, nz / n * 0.5 + 0.5], -1))


def smooth_noise(size, cells, seed, wy=None):
    """Tileable value noise (cells × cells grid, smoothstep-interpolated)."""
    cy = wy or cells
    r = np.random.default_rng(seed).random((cy, cells))
    tx = np.linspace(0, cells, size, endpoint=False)
    ty = np.linspace(0, cy, size, endpoint=False)
    ix, iy = np.floor(tx).astype(int), np.floor(ty).astype(int)
    fx, fy = tx - ix, ty - iy
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    jx, jy = (ix + 1) % cells, (iy + 1) % cy
    a = r[iy][:, ix] * (1 - fx) + r[iy][:, jx] * fx
    b = r[jy][:, ix] * (1 - fx) + r[jy][:, jx] * fx
    return a * (1 - fy)[:, None] + b * fy[:, None]


def fbm(size, seed, octaves=4, base=4):
    out, amp, tot = np.zeros((size, size)), 1.0, 0.0
    for o in range(octaves):
        out += smooth_noise(size, base * 2**o, seed + o) * amp
        tot += amp
        amp *= 0.5
    return out / tot


BRICK_TILE = 2.4  # metres per brick texture tile


def brick_textures(size=1024, rows=32, per_row=11):
    v, u = np.mgrid[0:size, 0:size] / size
    row = np.floor(v * rows).astype(int)
    cu = u * per_row + (row % 2) * 0.5
    col = np.floor(cu).astype(int) % per_row
    fu, fv = cu - np.floor(cu), v * rows - row
    mortar = (fu < 0.045) | (fv < 0.14)
    ids = (row * 131 + col * 17) % 4096
    pal = np.array([[0.47, 0.20, 0.15], [0.52, 0.24, 0.17], [0.40, 0.17, 0.13], [0.56, 0.29, 0.20], [0.36, 0.18, 0.15], [0.44, 0.22, 0.19], [0.30, 0.16, 0.14]])
    pick = np.random.default_rng(7).integers(0, len(pal), 4096)
    shade = np.random.default_rng(8).uniform(0.8, 1.12, 4096)
    base = pal[pick[ids]] * shade[ids][..., None]
    grain = (np.random.default_rng(9).random((size, size)) - 0.5) * 0.08
    blotch = fbm(size, 10)
    # Burnt "header" bricks and efflorescence on a few.
    burnt = (np.random.default_rng(12).random(4096) < 0.08)[ids]
    salt = (np.random.default_rng(13).random(4096) < 0.05)[ids] * np.clip(smooth_noise(size, 64, 14) - 0.4, 0, 1)
    col_rgb = base * (0.8 + 0.35 * blotch[..., None]) + grain[..., None]
    col_rgb = np.where(burnt[..., None], col_rgb * 0.55, col_rgb) + salt[..., None] * 0.35
    mortar_rgb = np.array([0.33, 0.31, 0.28]) * (0.8 + 0.4 * blotch[..., None]) + grain[..., None] * 0.6
    rgb = np.where(mortar[..., None], mortar_rgb, col_rgb)
    rgb *= (0.78 + 0.22 * smooth_noise(size, 24, 11, wy=1))[..., None]  # vertical soot streaks
    # Height: bevelled brick faces, chipped edges, recessed mortar.
    edge = np.minimum.reduce([fu, 1 - fu, fv, 1 - fv])
    chips = smooth_noise(size, 96, 15) * 0.35
    hgt = np.clip(edge * 7 - chips, 0, 1) * (~mortar) + grain * 0.5
    # Roughness (G channel): wet brick faces are glossier than mortar; random wet streaks.
    wet = smooth_noise(size, 18, 16, wy=2)
    rough = np.where(mortar, 0.92, 0.62 - 0.25 * wet)
    mr = rgba(np.stack([np.zeros_like(rough), rough, np.zeros_like(rough)], -1))
    return (
        make_image("brick_albedo", rgba(lin(rgb))),
        make_image("brick_normal", normal_from_height(hgt, 7.0), non_color=True),
        make_image("brick_rough", mr, non_color=True),
    )


def noise_texture(name, rgb, amount, size=512, seed=1, grain=0.6, streak=False):
    n = fbm(size, seed)
    g = (np.random.default_rng(seed + 1).random((size, size)) - 0.5) * amount * grain
    c = np.array(rgb)[None, None, :] * (1 - amount / 2 + amount * n[..., None]) + g[..., None]
    if streak:
        c *= (0.75 + 0.25 * smooth_noise(size, 40, seed + 2, wy=1))[..., None]
    return make_image(name, rgba(lin(c)))


def wood_texture(name, rgb, size=512, seed=3):
    v, u = np.mgrid[0:size, 0:size] / size
    warp = fbm(size, seed) * 6
    rings = 0.5 + 0.5 * np.sin((u * 18 + warp) * math.pi * 2)
    fibre = smooth_noise(size, 128, seed + 5, wy=4)
    k = 0.75 + 0.2 * rings + 0.12 * fibre
    return make_image(name, rgba(lin(np.array(rgb)[None, None, :] * k[..., None])))


def stripe_texture(name, a, b, size=512, stripes=8):
    u = np.mgrid[0:size, 0:size][1] / size
    band = (np.floor(u * stripes) % 2)[..., None]
    rgb = np.where(band > 0, np.array(a), np.array(b)) * (0.85 + 0.15 * fbm(size, 21)[..., None])
    return make_image(name, rgba(lin(rgb)))


def mosaic_texture(name, size=512, cells=32):
    v, u = np.mgrid[0:size, 0:size] / size
    i, j = np.floor(u * cells), np.floor(v * cells)
    fu, fv = u * cells - i, v * cells - j
    grout = (fu < 0.1) | (fv < 0.1)
    ci, cj = i - cells / 2 + 0.5, j - cells / 2 + 0.5
    ring = np.maximum(np.abs(ci), np.abs(cj))
    black = (ring % 4 < 1) | ((ring < 6) & ((ci + cj) % 2 == 0))
    jitter = np.random.default_rng(31).uniform(0.85, 1.05, (cells, cells))[j.astype(int), i.astype(int)]
    tile = np.where(black[..., None], np.array([0.06, 0.06, 0.07]), np.array([0.82, 0.8, 0.74])) * jitter[..., None]
    rgb = np.where(grout[..., None], np.array([0.35, 0.33, 0.3]), tile)
    return make_image(name, rgba(lin(rgb)))


def prism_texture(name, size=256, cells=6):
    """Luxfer prism-glass transom: square amber tiles with horizontal ridges in a dark metal grid (tiles 0.6 m / cells)."""
    v, u = np.mgrid[0:size, 0:size] / size
    fu, fv = u * cells % 1, v * cells % 1
    frame = (np.minimum(fu, 1 - fu) < 0.06) | (np.minimum(fv, 1 - fv) < 0.06)
    ridges = 0.55 + 0.45 * (np.sin(fv * np.pi * 10) * 0.5 + 0.5) ** 2
    jitter = np.random.default_rng(61).uniform(0.8, 1.1, (cells, cells))[(v * cells).astype(int), (u * cells).astype(int)]
    glow = 1 - 0.35 * ((fu - 0.5) ** 2 + (fv - 0.5) ** 2) * 4  # brighter centres
    tile = np.array([1.0, 0.72, 0.4]) * (ridges * jitter * glow)[..., None]
    rgb = np.where(frame[..., None], np.array([0.05, 0.045, 0.04]), tile)
    return make_image(name, rgba(lin(rgb)))


def stain_texture(name, size=256):
    """Dark rain/soot stain: opaque at the top (v = 1) fading down, broken into drips."""
    v, u = np.mgrid[0:size, 0:size] / size
    drips = smooth_noise(size, 14, 41, wy=1)
    a = np.clip((v - (1 - drips * 0.95)) * 2.2, 0, 1) * (0.55 + 0.45 * smooth_noise(size, 30, 42))
    a *= np.clip(np.minimum(u, 1 - u) * 8, 0, 1)
    rgb = np.ones((size, size, 3)) * np.array([0.02, 0.018, 0.015])
    return make_image(name, rgba(rgb, a * 0.85))


def paper_texture(name, size=256, seed=51):
    n = fbm(size, seed)
    rgb = np.array([0.78, 0.72, 0.58])[None, None, :] * (0.75 + 0.3 * n[..., None])
    v, u = np.mgrid[0:size, 0:size] / size
    torn = (smooth_noise(size, 20, seed + 1) > 0.78) & (v < 0.25)
    a = np.where(torn, 0.0, 1.0)
    return make_image(name, rgba(lin(rgb), a))


# =========================================================================== materials
def material(name, color=(0.5, 0.5, 0.5), rough=0.8, metal=0.0, image=None, normal=None, rough_img=None, emit=None, emit_strength=0.0, alpha=1.0, alpha_img=False, emit_img=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*lin(color), 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if image is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = image
        nt.links.new(t.outputs["Color"], p.inputs["Base Color"])
        if alpha_img:
            nt.links.new(t.outputs["Alpha"], p.inputs["Alpha"])
    if normal is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = normal
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    if rough_img is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = rough_img
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], p.inputs["Roughness"])
    if emit is not None:
        p.inputs["Emission Color"].default_value = (*lin(emit), 1)
        p.inputs["Emission Strength"].default_value = emit_strength
    if emit_img is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = emit_img
        nt.links.new(t.outputs["Color"], p.inputs["Emission Color"])
        p.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1:
        p.inputs["Alpha"].default_value = alpha
    if alpha < 1 or alpha_img:
        if hasattr(m, "surface_render_method"):
            m.surface_render_method = "BLENDED"
        else:
            m.blend_method = "BLEND"
    return m


brick_alb, brick_nrm, brick_rgh = brick_textures()
WARM = (1.0, 0.68, 0.36)
MAT = {
    "brick": material("Brick", image=brick_alb, normal=brick_nrm, rough_img=brick_rgh),
    "stone": material("Stone", image=noise_texture("stone", (0.62, 0.58, 0.51), 0.35, seed=3, streak=True), rough=0.85),
    "paint": material("ShopGreen", image=noise_texture("paint", (0.09, 0.19, 0.15), 0.25, seed=5, grain=1.2), rough=0.4),
    "cream": material("CreamPaint", image=noise_texture("cream", (0.72, 0.66, 0.52), 0.2, seed=6), rough=0.55),
    "gold": material("GoldLeaf", color=(0.95, 0.72, 0.32), rough=0.25, metal=1.0, emit=(1.0, 0.72, 0.32), emit_strength=0.35),
    "glass": material("Glass", color=(0.1, 0.12, 0.14), rough=0.03, metal=0.1, alpha=0.22),
    "glass_dark": material("GlassDark", color=(0.03, 0.04, 0.06), rough=0.05, metal=0.6),
    "glass_lit": material("GlassLit", color=(0.3, 0.2, 0.1), rough=0.1, emit=WARM, emit_strength=1.1),
    "prism": material("PrismGlass", image=(prism_img := prism_texture("prism")), emit_img=prism_img, emit_strength=0.9, rough=0.15),
    "glass_cool": material("GlassCool", color=(0.1, 0.12, 0.16), rough=0.1, emit=(0.55, 0.65, 0.9), emit_strength=0.35),
    "curtain_red": material("CurtainRed", color=(0.45, 0.08, 0.07), rough=0.9, emit=(1.0, 0.3, 0.2), emit_strength=0.35),
    "curtain_lace": material("CurtainLace", color=(0.8, 0.75, 0.62), rough=0.9, emit=WARM, emit_strength=0.55),
    "shade": material("Blind", color=(0.7, 0.6, 0.42), rough=0.9, emit=WARM, emit_strength=0.5),
    "panel": material("WalnutPanel", image=wood_texture("walnut", (0.32, 0.17, 0.08), seed=8), rough=0.5, emit=(0.6, 0.35, 0.18), emit_strength=0.25),
    "velvet": material("Velvet", color=(0.42, 0.04, 0.06), rough=1.0, emit=(0.6, 0.08, 0.08), emit_strength=0.2),
    "wood": material("Wood", image=wood_texture("wood", (0.27, 0.15, 0.08), seed=7), rough=0.6),
    "stock": material("Walnut", image=wood_texture("stock", (0.36, 0.17, 0.07), seed=9), rough=0.35),
    "gunmetal": material("Gunmetal", color=(0.06, 0.06, 0.07), rough=0.28, metal=0.95),
    "iron": material("Iron", color=(0.08, 0.08, 0.085), rough=0.55, metal=0.75),
    "rust": material("RustIron", image=noise_texture("rust", (0.2, 0.09, 0.05), 0.6, seed=19, grain=1.5), rough=0.75, metal=0.4),
    "roof": material("Roof", image=noise_texture("roof", (0.09, 0.09, 0.1), 0.5, seed=9, grain=1.2), rough=0.55),
    "tank": material("TankWood", image=wood_texture("tankwood", (0.3, 0.2, 0.12), seed=11), rough=0.85),
    "lamp": material("LampGlow", color=(1, 0.85, 0.6), emit=(1.0, 0.8, 0.5), emit_strength=6.0),
    "neon": material("BulbGlow", color=(1, 0.9, 0.7), emit=(1.0, 0.82, 0.55), emit_strength=4.0),
    "brass": material("Brass", color=(0.8, 0.6, 0.3), rough=0.3, metal=1.0),
    "mosaic": material("Mosaic", image=mosaic_texture("mosaic"), rough=0.3),
    "awning": material("Awning", image=stripe_texture("awning", (0.1, 0.24, 0.17), (0.75, 0.7, 0.58)), rough=0.85),
    "stain": material("Stain", image=stain_texture("stain"), rough=0.9, alpha_img=True),
    "paper": material("Paper", image=paper_texture("paper"), rough=0.95, alpha_img=True),
    "ink": material("Ink", color=(0.08, 0.06, 0.05), rough=0.9),
    "ink_red": material("InkRed", color=(0.5, 0.06, 0.04), rough=0.9),
    "ghost": material("GhostPaint", color=(0.5, 0.45, 0.37), rough=0.95, alpha=0.5),
    "ghost_bg": material("GhostGround", color=(0.2, 0.17, 0.15), rough=0.95, alpha=0.35),
    "ammo_red": material("AmmoRed", color=(0.55, 0.08, 0.06), rough=0.6, emit=(0.6, 0.1, 0.1), emit_strength=0.2),
    "ammo_green": material("AmmoGreen", color=(0.1, 0.3, 0.15), rough=0.6, emit=(0.1, 0.4, 0.2), emit_strength=0.15),
    "target_w": material("TargetWhite", color=(0.85, 0.82, 0.72), rough=0.9, emit=(1, 0.9, 0.7), emit_strength=0.3),
    "target_r": material("TargetRed", color=(0.6, 0.06, 0.05), rough=0.9, emit=(0.8, 0.1, 0.05), emit_strength=0.25),
    "plant": material("Plant", color=(0.12, 0.25, 0.08), rough=0.8),
    "terracotta": material("Terracotta", color=(0.5, 0.22, 0.12), rough=0.9),
    "cloth": material("Laundry", color=(0.75, 0.72, 0.65), rough=0.95),
    "cloth_blue": material("LaundryBlue", color=(0.2, 0.28, 0.45), rough=0.95),
}
# World-projected UV tile size (metres per repeat). Materials not listed use 1 m.
TILE = {"prism": 0.6, "brick": BRICK_TILE, "stone": 1.5, "paint": 2.0, "cream": 2.0, "wood": 1.0, "panel": 1.2, "stock": 0.4, "roof": 4.0, "tank": 1.2, "rust": 1.5, "mosaic": 1.6, "awning": 2.4}
# Bevelled (rounded edge) materials: catch highlights on edges.
BEVEL = {"stone": 0.012, "paint": 0.008}

# =========================================================================== geometry helpers
bms = {}  # (layer, material) -> bmesh
decals = []  # (layer, mat, 4 corners, uv quad) for UV-exact quads (stains, posters)
XF = [Matrix.Identity(4)]
# Layers decide what survives into the low-poly game model:
#   "bake" — flush facade detail; baked into the low-poly wall textures, then dropped.
#   "keep" — real 3D kept in the game model (silhouette: cornice, awning, fire escape, signs, roof, entry recess).
#   "hi"   — only in the high-poly reference (glass and what's behind it); replaced by fake-interior windows.
LAYER = ["bake"]
STAINS = []  # (wall, a0, a1, z0, z1, flip) composited into the baked albedo
WINDOWS = []  # fake-interior window quads for the game


@contextmanager
def layer(name):
    LAYER.append(name)
    try:
        yield
    finally:
        LAYER.pop()


@contextmanager
def xf(m):
    XF.append(XF[-1] @ m)
    try:
        yield
    finally:
        XF.pop()


def T(x, y, z):
    return Matrix.Translation((x, y, z))


def RX(deg):
    return Matrix.Rotation(math.radians(deg), 4, "X")


def RY(deg):
    return Matrix.Rotation(math.radians(deg), 4, "Y")


def RZ(deg):
    return Matrix.Rotation(math.radians(deg), 4, "Z")


def bm_for(mat):
    key = (LAYER[-1], mat)
    if key not in bms:
        bms[key] = bmesh.new()
    return bms[key]


def box(x0, x1, y0, y1, z0, z1, mat, rot=None, pivot=None):
    """Box from min/max corners (current transform applied; optional `rot` about `pivot`/centre)."""
    c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    m = T(*c) @ Matrix.Diagonal((max(x1 - x0, 1e-4), max(y1 - y0, 1e-4), max(z1 - z0, 1e-4), 1))
    if rot is not None:
        pv = pivot if pivot is not None else c
        m = T(*pv) @ rot @ T(*-pv) @ m
    bmesh.ops.create_cube(bm_for(mat), size=1.0, matrix=XF[-1] @ m)


def cbox(cx, cy, cz, sx, sy, sz, mat, rot=None):
    box(cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, cz - sz / 2, cz + sz / 2, mat, rot=rot)


def cyl(x, y, z0, z1, r, mat, seg=16, r2=None, rot=None, smooth=True):
    """Cylinder/cone along local Z from z0 to z1 at (x, y); `rot` turns it about its own centre."""
    h = z1 - z0
    m = T(x, y, z0 + h / 2)
    if rot is not None:
        m = m @ rot
    res = bmesh.ops.create_cone(bm_for(mat), cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h, matrix=XF[-1] @ m)
    if smooth:
        for v in res["verts"]:
            for f in v.link_faces:
                if abs((f.normal @ Vector((0, 0, 1)))) < 0.95:
                    f.smooth = True


def pipe(p0, p1, r, mat, seg=10):
    """Cylinder between two points."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    mid = (p0 + p1) / 2
    with xf(T(*mid) @ q.to_matrix().to_4x4()):
        cyl(0, 0, -d.length / 2, d.length / 2, r, mat, seg=seg)


def sphere(x, y, z, r, mat, seg=10):
    bmesh.ops.create_uvsphere(bm_for(mat), u_segments=seg, v_segments=max(4, seg // 2), radius=r, matrix=XF[-1] @ T(x, y, z))


def decal(x0, x1, z0, z1, y, mat, flip=False, axis="y"):
    """UV-exact quad on a wall facing -y (axis 'y', at y) or ±x (axis '+x'/'-x', x = y arg, x0/x1 as y-range)."""
    if axis == "y":
        pts = [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
    elif axis == "-x":
        pts = [(y, x1, z0), (y, x0, z0), (y, x0, z1), (y, x1, z1)]
    else:
        pts = [(y, x0, z0), (y, x1, z0), (y, x1, z1), (y, x0, z1)]
    uv = [(0, 1), (1, 1), (1, 0), (0, 0)] if flip else [(0, 0), (1, 0), (1, 1), (0, 1)]
    lay = LAYER[-1]
    if mat == "stain":
        # Stains are composited into the baked albedo (alpha decals don't bake well); keep them only in the reference.
        wall = {"y": "front", "-x": "west", "+x": "east"}[axis]
        STAINS.append((wall, x0, x1, z0, z1, flip))
        lay = "hi"
    decals.append((lay, mat, [(XF[-1] @ Vector(p)) for p in pts], uv))


def finish():
    """Turns the accumulated geometry into objects; returns {layer: [objects]}."""
    out = {"bake": [], "keep": [], "hi": []}
    for (lay, mat), bm in bms.items():
        uv = bm.loops.layers.uv.verify()
        tile = TILE.get(mat, 1.0)
        bm.normal_update()
        for f in bm.faces:
            n = f.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            for loop in f.loops:
                p = loop.vert.co
                if ax == 2:
                    loop[uv].uv = (p.x / tile, p.y / tile)
                elif ax == 0:
                    loop[uv].uv = (p.y / tile, p.z / tile)
                else:
                    loop[uv].uv = (p.x / tile, p.z / tile)
        me = bpy.data.meshes.new(f"{lay}_{mat}")
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(f"{lay}_{mat}", me)
        me.materials.append(MAT[mat])
        scene.collection.objects.link(ob)
        if mat in BEVEL:
            mod = ob.modifiers.new("bevel", "BEVEL")
            mod.width = BEVEL[mat]
            mod.segments = 1
            mod.limit_method = "ANGLE"
        out[lay].append(ob)
    by_key = {}
    for lay, mat, pts, uvq in decals:
        by_key.setdefault((lay, mat), []).append((pts, uvq))
    for (lay, mat), quads in by_key.items():
        bm = bmesh.new()
        uv = bm.loops.layers.uv.verify()
        for pts, uvq in quads:
            f = bm.faces.new([bm.verts.new(p) for p in pts])
            for loop, t in zip(f.loops, uvq):
                loop[uv].uv = t
        me = bpy.data.meshes.new(f"{lay}_{mat}_decal")
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(f"{lay}_{mat}_decal", me)
        me.materials.append(MAT[mat])
        scene.collection.objects.link(ob)
        out[lay].append(ob)
    for ob in text_objs:
        out[ob["layer"]].append(ob)
    return out


text_objs = []


def text(body, x, y, z, size, mat, align="CENTER", facing="-y", extrude=0.02, font=None, spacing=1.0, max_w=None):
    """Extruded text mesh standing up and facing `facing` ('-y', '+x', '-x', '+y')."""
    cu = bpy.data.curves.new("txt", "FONT")
    cu.body = body
    cu.size = size
    cu.extrude = extrude
    cu.align_x = align
    cu.align_y = "CENTER"
    cu.space_character = spacing
    cu.resolution_u = 3  # far fewer faces than the default 12; still smooth at street distance
    f = font or SERIF
    if f:
        cu.font = f
    ob = bpy.data.objects.new("txt", cu)
    scene.collection.objects.link(ob)
    rz = {"-y": 0, "+x": math.pi / 2, "-x": -math.pi / 2, "+y": math.pi}[facing]
    ob.matrix_world = XF[-1] @ T(x, y, z) @ RZ(math.degrees(rz)) @ RX(90)
    bpy.context.view_layer.update()
    if max_w is not None:
        width = ob.dimensions.x
        if width > max_w:
            s = max_w / width
            ob.scale = (s, s, s)
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.convert(target="MESH")
    ob.select_set(False)
    ob.data.materials.clear()
    ob.data.materials.append(MAT[mat])
    ob["layer"] = LAYER[-1]
    text_objs.append(ob)
    return ob


# =========================================================================== reusable props
def rifle(scope=False, double=False):
    """Long gun standing upright in local space: butt at z = 0, length ~1.15 m, profile in XZ, thickness along Y."""
    t = 0.022
    # Stock (tapered: two boxes), butt plate, wrist, receiver, trigger guard, forend, barrel(s), sights.
    box(-0.06, 0.055, -t, t, 0.0, 0.16, "stock")
    box(-0.045, 0.045, -t, t, 0.16, 0.3, "stock", rot=RY(-4))
    box(-0.062, 0.057, -t - 0.002, t + 0.002, 0.0, 0.015, "gunmetal")
    box(-0.022, 0.03, -t * 0.8, t * 0.8, 0.29, 0.4, "stock")
    box(-0.028, 0.038, -t * 0.9, t * 0.9, 0.4, 0.58, "gunmetal")
    box(-0.06, -0.028, -0.004, 0.004, 0.43, 0.44, "gunmetal")
    box(-0.06, -0.052, -0.004, 0.004, 0.44, 0.5, "gunmetal")
    box(-0.045, -0.028, -0.003, 0.003, 0.465, 0.48, "gunmetal")  # trigger
    box(-0.012, 0.03, -t * 0.85, t * 0.85, 0.58, 0.9, "stock")
    for k, bx in enumerate((0.022, 0.0) if double else (0.02,)):
        cyl(bx, 0, 0.56, 1.16, 0.011, "gunmetal", seg=10)
    box(0.015, 0.03, -0.003, 0.003, 1.13, 1.155, "gunmetal")  # front sight
    if not double:
        box(0.036, 0.044, -0.008, 0.008, 0.47, 0.53, "gunmetal")  # bolt handle
        cyl(0.05, -0.012, 0.47, 0.475, 0.01, "gunmetal", seg=8)
    if scope:
        for zz in (0.43, 0.6):
            box(0.034, 0.055, -0.006, 0.006, zz, zz + 0.02, "gunmetal")
        cyl(0.07, 0, 0.36, 0.7, 0.016, "gunmetal", seg=12)
        cyl(0.07, 0, 0.36, 0.4, 0.022, "gunmetal", seg=12, r2=0.016)
        cyl(0.07, 0, 0.66, 0.72, 0.016, "gunmetal", seg=12, r2=0.024)


def revolver():
    """Revolver lying in the XZ plane (profile towards -y), muzzle to +x, ~0.28 m long, bottom of grip at z = 0."""
    t = 0.016
    box(-0.06, -0.015, -t, t, 0.0, 0.1, "stock", rot=RY(-18), pivot=Vector((-0.03, 0, 0.1)))
    box(-0.05, 0.04, -t, t, 0.09, 0.13, "gunmetal")
    with xf(T(0.012, 0, 0.11) @ RY(90)):
        cyl(0, 0, -0.025, 0.025, 0.026, "gunmetal", seg=12)
    with xf(T(0.12, 0, 0.122) @ RY(90)):
        cyl(0, 0, -0.085, 0.085, 0.009, "gunmetal", seg=10)
    box(0.035, 0.2, -0.007, 0.007, 0.1, 0.112, "gunmetal")  # ejector rod housing
    box(-0.07, -0.045, -0.005, 0.005, 0.12, 0.15, "gunmetal", rot=RY(25))  # hammer
    box(-0.02, -0.005, -0.004, 0.004, 0.06, 0.09, "gunmetal")  # trigger
    box(-0.035, 0.005, -0.004, 0.004, 0.06, 0.065, "gunmetal")  # guard


def pendant(x, y, z_top, drop):
    cyl(x, y, z_top - drop, z_top, 0.004, "iron", seg=6)
    cyl(x, y, z_top - drop - 0.12, z_top - drop, 0.16, "paint", seg=16, r2=0.03)
    sphere(x, y, z_top - drop - 0.1, 0.045, "lamp", seg=8)


def gooseneck(x, z):
    """Sign lamp: bracket on the wall, arm out over the fascia, shade facing back down at the sign."""
    box(x - 0.05, x + 0.05, -0.02, 0.0, z - 0.06, z + 0.06, "paint")
    pipe((x, -0.02, z), (x, -0.45, z + 0.12), 0.012, "paint")
    pipe((x, -0.45, z + 0.12), (x, -0.62, z), 0.012, "paint")
    with xf(T(x, -0.62, z - 0.05) @ RX(-35)):
        cyl(0, 0, -0.08, 0.05, 0.13, "paint", seg=14, r2=0.04)
        sphere(0, 0, -0.06, 0.04, "lamp", seg=8)


def flower_box(x0, x1, z, y):
    box(x0, x1, y - 0.22, y, z, z + 0.18, "wood")
    for k in range(int((x1 - x0) / 0.16)):
        px = x0 + 0.08 + k * 0.16
        sphere(px, y - 0.11, z + 0.24 + rng.random() * 0.06, 0.09 + rng.random() * 0.03, "plant", seg=7)
        if k % 2 == 0:
            sphere(px + 0.03, y - 0.17, z + 0.33, 0.035, "target_r", seg=6)


# =========================================================================== body
box(-HX, HX, SHOP_DEPTH, DEPTH, 0, GROUND_H, "brick")
box(-HX, HX, WALL_T, DEPTH, GROUND_H, ROOF, "brick")
LAYER.append("keep")  # roof surface and parapet sit above the baked walls
box(-HX + 0.3, HX - 0.3, 0.3, DEPTH - 0.3, ROOF, ROOF + 0.04, "roof")
PT = 0.3
for xa, xb, ya, yb in ((-HX, HX, 0, PT), (-HX, HX, DEPTH - PT, DEPTH), (-HX, -HX + PT, 0, DEPTH), (HX - PT, HX, 0, DEPTH)):
    box(xa, xb, ya, yb, ROOF, PARAPET, "brick")
    box(xa - 0.06, xb + 0.06, ya - 0.06, yb + 0.06, PARAPET, PARAPET + 0.1, "stone")
    box(xa - 0.08, xb + 0.08, ya - 0.08, yb + 0.08, PARAPET + 0.1, PARAPET + 0.14, "stone")
LAYER.pop()

# --------------------------------------------------------------------------- upper facade windows
BAYS = (-3.6, 0.0, 3.6)
WIN_W, WIN_H, SILL = 1.35, 2.05, 0.85


def front_skin_floor(z0, z1, openings):
    xs = sorted({-HX, HX, *[o[0] for o in openings], *[o[1] for o in openings]})
    for xa, xb in zip(xs[:-1], xs[1:]):
        hole = next((o for o in openings if o[0] <= xa and xb <= o[1]), None)
        if hole is None:
            box(xa, xb, 0, WALL_T, z0, z1, "brick")
        else:
            if hole[2] > z0:
                box(xa, xb, 0, WALL_T, z0, hole[2], "brick")
            if hole[3] < z1:
                box(xa, xb, 0, WALL_T, hole[3], z1, "brick")


def sash_window(bx, wz0, wz1, state, curtain=None):
    """Double-hung 2-over-2 sash in a recess, with what's behind it. `state` picks the life behind the glass."""
    xa, xb = bx - WIN_W / 2, bx + WIN_W / 2
    mid = wz0 + (wz1 - wz0) * 0.52
    fr = 0.06
    back = WALL_T - 0.02
    glass = {"lit": "glass_lit", "dark": "glass_dark", "curtain": "glass_lit", "blind": "glass_lit", "tv": "glass_cool", "boarded": "glass_dark", "open": "glass_dark"}[state]
    with layer("hi"):
        box(xa, xb, back - 0.02, back, wz0, wz1, glass)
    if state != "boarded":
        room, light = {"lit": ("apt1", 1.0), "curtain": ("apt2", 0.9), "blind": ("apt2", 0.6), "tv": ("apt3", 0.95), "dark": ("apt1", 0.12), "open": ("apt1", 0.8)}[state]
        wdef = dict(name=f"win_{bx:+.1f}_{wz0:.1f}", x0=xa + 0.05, x1=xb - 0.05, z0=wz0 + 0.05, z1=wz1 - 0.05, room=room, brightness=light, depth=1.6)
        if curtain:
            wdef.update(brightness=curtain[1], curtain=list(curtain[0]), silhouette=-1 if curtain[2] is None else curtain[2])
        WINDOWS.append(wdef)
        # Real sash bars in front of the glass (kept 3D, dark rusted iron): frame, meeting rail, centre bar per sash.
        with layer("keep"):
            gx0, gx1, gz0, gz1 = xa + 0.05, xb - 0.05, wz0 + 0.05, wz1 - 0.05
            fy0, fy1 = -0.03, -0.004
            box(gx0 - 0.02, gx1 + 0.02, fy0, fy1, gz0 - 0.02, gz0 + 0.05, "rust")
            box(gx0 - 0.02, gx1 + 0.02, fy0, fy1, gz1 - 0.05, gz1 + 0.02, "rust")
            box(gx0 - 0.02, gx0 + 0.05, fy0, fy1, gz0, gz1, "rust")
            box(gx1 - 0.05, gx1 + 0.02, fy0, fy1, gz0, gz1, "rust")
            box(gx0, gx1, -0.05, fy1, mid - 0.035, mid + 0.035, "rust")  # meeting rail (lower sash proud)
            box(bx - 0.02, bx + 0.02, -0.045, fy1, gz0, mid, "rust")
            box(bx - 0.02, bx + 0.02, fy0, fy1, mid, gz1, "rust")
    # Box frame (painted), lower sash (front plane), upper sash (back plane) — the offset reads as real sashes.
    box(xa, xb, WALL_T - 0.14, back - 0.02, wz0, wz0 + 0.05, "cream")
    box(xa, xb, WALL_T - 0.14, back - 0.02, wz1 - 0.05, wz1, "cream")
    box(xa, xa + 0.05, WALL_T - 0.14, back - 0.02, wz0, wz1, "cream")
    box(xb - 0.05, xb, WALL_T - 0.14, back - 0.02, wz0, wz1, "cream")
    lower_top = mid + (0.35 if state == "open" else 0.0)
    for (za, zb, yy) in ((wz0 + 0.05, lower_top + 0.03, WALL_T - 0.1), (mid - 0.03, wz1 - 0.05, WALL_T - 0.06)):
        box(xa + 0.05, xb - 0.05, yy - 0.035, yy, za, za + fr, "cream")
        box(xa + 0.05, xb - 0.05, yy - 0.035, yy, zb - fr, zb, "cream")
        box(xa + 0.05, xa + 0.05 + fr, yy - 0.035, yy, za, zb, "cream")
        box(xb - 0.05 - fr, xb - 0.05, yy - 0.035, yy, za, zb, "cream")
        box(bx - 0.018, bx + 0.018, yy - 0.03, yy, za, zb, "cream")
    LAYER.append("keep" if state == "boarded" else "hi")
    if state == "curtain":
        for s in (-1, 1):
            cx = bx + s * (WIN_W / 2 - 0.25)
            for k in range(4):
                box(cx - 0.2 + k * 0.1, cx - 0.12 + k * 0.1, back - 0.06 - (k % 2) * 0.02, back - 0.04 - (k % 2) * 0.02, wz0 + 0.1, wz1 - 0.08, "curtain_red")
        box(xa + 0.05, xb - 0.05, back - 0.07, back - 0.05, wz1 - 0.3, wz1 - 0.06, "curtain_red")  # valance
    elif state == "blind":
        box(xa + 0.07, xb - 0.07, back - 0.05, back - 0.04, mid + 0.05, wz1 - 0.06, "shade")
        cyl(bx, back - 0.06, mid + 0.02, mid + 0.06, 0.012, "brass", seg=6)
    elif state == "lit":
        box(xa + 0.07, xb - 0.07, back - 0.05, back - 0.04, wz0 + 0.06, wz1 - 0.06, "curtain_lace")
    elif state == "boarded":
        for k in range(5):
            z = wz0 + 0.1 + k * 0.38
            box(xa - 0.05, xb + 0.05, -0.04, 0.0, z, z + 0.3, "wood", rot=RY(rng.uniform(-6, 6)))
    elif state == "open":
        box(xa + 0.1, xb - 0.1, back - 0.4, back - 0.38, wz0 + 0.1, wz1 - 0.1, "curtain_lace")
    LAYER.pop()


def segmental_arch(bx, wz1):
    """Brick voussoirs fanned over the opening + stone keystone and springers."""
    half = WIN_W / 2 + 0.06
    ang = math.radians(48)
    R = half / math.sin(ang)
    cz = wz1 + 0.02 - R * math.cos(ang)
    n = 11
    for k in range(n):
        a = -ang + (2 * ang) * (k + 0.5) / n
        rr = R + 0.17
        px, pz = bx + rr * math.sin(a), cz + rr * math.cos(a)
        mat = "stone" if k == n // 2 else "brick"
        h = 0.42 if mat == "stone" else 0.34
        with xf(T(px, 0, pz) @ RY(math.degrees(a))):
            box(-0.075 if mat == "brick" else -0.11, 0.075 if mat == "brick" else 0.11, -0.04 if mat == "brick" else -0.08, WALL_T, -h / 2, h / 2, mat)
    # Infill (tympanum) between the flat window head and the arch, slightly recessed.
    box(bx - half, bx + half, 0.03, WALL_T, wz1, wz1 + 0.2, "brick")
    for s in (-1, 1):
        box(bx + s * half - 0.12, bx + s * half + 0.12, -0.05, WALL_T, wz1 - 0.12, wz1 + 0.02, "stone")


window_states = {
    (1, 0): "curtain", (1, 1): "lit", (1, 2): "dark",
    (2, 0): "blind", (2, 1): "boarded", (2, 2): "lit",
    (3, 0): "dark", (3, 1): "curtain", (3, 2): "tv",
}
# Closed curtains (drawn in the game's window shader): (fabric colour, how lit from behind, silhouette x 0..1 or None).
window_curtains = {
    (1, 0): ((0.55, 0.16, 0.12), 0.8, 0.62),  # red drapes, lamp on, someone standing behind
    (1, 2): ((0.3, 0.32, 0.28), 0.06, None),  # drawn and dark: nobody home
    (2, 0): ((0.78, 0.7, 0.52), 0.5, None),  # cream curtains, dim lamp
    (3, 1): ((0.35, 0.42, 0.3), 0.55, 0.35),  # green curtains, a faint shadow
}
for f in range(1, FLOORS):
    z0 = GROUND_H + (f - 1) * FLOOR_H
    z1 = z0 + FLOOR_H
    wz0, wz1 = z0 + SILL, z0 + SILL + WIN_H
    front_skin_floor(z0, z1, [(bx - WIN_W / 2, bx + WIN_W / 2, wz0, wz1) for bx in BAYS])
    for i, bx in enumerate(BAYS):
        sash_window(bx, wz0, wz1, window_states[(f, i)], window_curtains.get((f, i)))
        segmental_arch(bx, wz1)
        # Stone sill with drip edge and corbel blocks.
        box(bx - WIN_W / 2 - 0.14, bx + WIN_W / 2 + 0.14, -0.13, WALL_T - 0.04, wz0 - 0.1, wz0, "stone")
        box(bx - WIN_W / 2 - 0.12, bx + WIN_W / 2 + 0.12, -0.1, 0, wz0 - 0.14, wz0 - 0.1, "stone")
        for s in (-1, 1):
            box(bx + s * (WIN_W / 2 + 0.02) - 0.06, bx + s * (WIN_W / 2 + 0.02) + 0.06, -0.08, 0, wz0 - 0.28, wz0 - 0.14, "stone")
        # Rain stain under the sill.
        decal(bx - WIN_W / 2 - 0.05, bx + WIN_W / 2 + 0.05, wz0 - 1.5, wz0 - 0.12, -0.004, "stain")
    if f == 2:
        with layer("keep"):
            flower_box(-3.6 - 0.62, -3.6 + 0.62, z0 + SILL - 0.08, -0.14)
    box(-HX - 0.02, HX + 0.02, -0.07, WALL_T, z0 - 0.07, z0 + 0.07, "stone")  # string course
    box(-HX - 0.03, HX + 0.03, -0.09, WALL_T, z0 + 0.04, z0 + 0.09, "stone")

# Air-conditioner-era detail would be anachronistic; instead a radio aerial wire and a hanging laundry line on the escape.

# --------------------------------------------------------------------------- quoins + side walls
for k in range(int((ROOF - GROUND_H) / 0.45)):
    z = GROUND_H + k * 0.45
    wide = 0.55 if k % 2 == 0 else 0.35
    for s in (-1, 1):
        xo = s * HX
        box(min(xo, xo - s * wide), max(xo, xo - s * wide), -0.04, 0.6 if k % 2 == 0 else 0.4, z + 0.02, z + 0.43, "stone")
        box(min(xo, xo + s * 0.04), max(xo, xo + s * 0.04), -0.04, 0.6 if k % 2 == 0 else 0.4, z + 0.02, z + 0.43, "stone")


def side_windows(x_wall, out):
    """Simpler flush windows on the alley walls (out = -1 for the west wall, +1 for the east)."""
    for f in range(1, FLOORS):
        z0 = GROUND_H + (f - 1) * FLOOR_H + SILL
        for k, yc in enumerate((3.2, 7.0, 10.8)):
            state = ("lit", "dark", "blind", "dark")[(f + k + (out > 0)) % 4]
            xo = x_wall + out * 0.0
            box(min(xo, xo + out * 0.03), max(xo, xo + out * 0.03), yc - 0.62, yc + 0.62, z0 - 0.05, z0 + 1.9, "cream")
            box(min(xo, xo + out * 0.04), max(xo, xo + out * 0.04), yc - 0.54, yc + 0.54, z0 + 0.03, z0 + 1.82, "glass_lit" if state != "dark" else "glass_dark")
            box(min(xo, xo + out * 0.05), max(xo, xo + out * 0.05), yc - 0.54, yc + 0.54, z0 + 0.88, z0 + 0.94, "cream")
            box(min(xo, xo + out * 0.05), max(xo, xo + out * 0.05), yc - 0.02, yc + 0.02, z0 + 0.03, z0 + 1.82, "cream")
            if state == "blind":
                box(min(xo, xo + out * 0.045), max(xo, xo + out * 0.045), yc - 0.5, yc + 0.5, z0 + 1.0, z0 + 1.8, "shade")
            box(min(xo, xo + out * 0.14), max(xo, xo + out * 0.14), yc - 0.72, yc + 0.72, z0 - 0.12, z0 - 0.02, "stone")
            box(min(xo, xo + out * 0.08), max(xo, xo + out * 0.08), yc - 0.7, yc + 0.7, z0 + 1.9, z0 + 2.1, "stone")
            decal(yc - 0.68, yc + 0.68, z0 - 1.3, z0 - 0.1, x_wall + out * 0.005, "stain", axis="+x" if out > 0 else "-x")


side_windows(-HX, -1)
side_windows(HX, 1)

# Ghost signs: faded painted adverts high on both alley walls.
with xf(Matrix.Identity(4)):
    gx = -HX - 0.006
    with layer("hi"):
        box(gx - 0.002, gx, 1.6, 12.4, 11.0, 13.4, "ghost_bg")
    text("MORELLI & SONS", gx - 0.01, 7.0, 12.55, 1.0, "ghost", facing="-x", extrude=0.002, max_w=10.2)
    text("FINE FIREARMS  -  AMMUNITION  -  REPAIRS", gx - 0.01, 7.0, 11.55, 0.42, "ghost", facing="-x", extrude=0.002, font=SERIF_PLAIN, max_w=10.2)
    gx = HX + 0.006
    with layer("hi"):
        box(gx, gx + 0.002, 3.0, 11.0, 11.4, 13.2, "ghost_bg")
    text("GUNSMITHS", gx + 0.01, 7.0, 12.55, 0.95, "ghost", facing="+x", extrude=0.002, max_w=7.4)
    text("SINCE 1921", gx + 0.01, 7.0, 11.75, 0.45, "ghost", facing="+x", extrude=0.002, font=SERIF_PLAIN)

# Back wall: plain windows (seen from the railway) + soot.
for f in range(1, FLOORS):
    z0 = GROUND_H + (f - 1) * FLOOR_H + SILL
    for bx in (-3.6, 0.0, 3.6):
        box(bx - 0.6, bx + 0.6, DEPTH, DEPTH + 0.03, z0, z0 + 1.9, "cream")
        box(bx - 0.52, bx + 0.52, DEPTH + 0.03, DEPTH + 0.04, z0 + 0.06, z0 + 1.84, "glass_dark" if (f + bx) % 2 else "glass_lit")
        box(bx - 0.7, bx + 0.7, DEPTH, DEPTH + 0.12, z0 - 0.1, z0, "stone")

# --------------------------------------------------------------------------- cornice (stepped mouldings, frieze, brackets, date tablet)
CB = ROOF - 1.2  # bottom of the frieze
box(-HX - 0.05, HX + 0.05, -0.06, WALL_T, CB, CB + 0.1, "stone")  # architrave
box(-HX, HX, -0.02, WALL_T, CB + 0.1, ROOF - 0.45, "brick")  # frieze field
LAYER.append("keep")  # the projecting cornice and everything above the roof line stay 3D
for k in range(4):
    p = 0.12 + k * 0.1
    box(-HX - p * 0.8, HX + p * 0.8, -p, WALL_T, ROOF - 0.45 + k * 0.1, ROOF - 0.35 + k * 0.1, "stone")
box(-HX - 0.5, HX + 0.5, -0.58, WALL_T + 0.1, ROOF - 0.05, ROOF + 0.06, "stone")  # corona
box(-HX - 0.48, HX + 0.48, -0.56, -0.5, ROOF - 0.12, ROOF - 0.05, "stone")  # drip
xx = -HX - 0.3
while xx < HX + 0.3:
    box(xx, xx + 0.1, -0.5, -0.38, ROOF - 0.18, ROOF - 0.06, "stone")  # dentils
    xx += 0.2
for bx in (-HX + 0.15, -1.8, 1.8, HX - 0.15):  # scroll brackets
    box(bx - 0.13, bx + 0.13, -0.5, 0, ROOF - 0.3, ROOF - 0.06, "stone")
    box(bx - 0.12, bx + 0.12, -0.36, 0, ROOF - 0.65, ROOF - 0.3, "stone")
    box(bx - 0.11, bx + 0.11, -0.22, 0, ROOF - 1.05, ROOF - 0.65, "stone")
    with xf(T(bx, -0.18, ROOF - 1.02) @ RY(90)):
        cyl(0, 0, -0.11, 0.11, 0.08, "stone", seg=12)
    with xf(T(bx, -0.42, ROOF - 0.28) @ RY(90)):
        cyl(0, 0, -0.13, 0.13, 0.1, "stone", seg=12)
LAYER.pop()
for px in (-3.9, 3.9):  # recessed frieze panels
    box(px - 1.5, px + 1.5, -0.05, -0.02, CB + 0.18, ROOF - 0.52, "stone")
    box(px - 1.4, px + 1.4, -0.06, -0.05, CB + 0.24, ROOF - 0.58, "brick")
# Date tablet in the parapet.
LAYER.append("keep")
box(-1.6, 1.6, -0.12, 0.0, ROOF + 0.08, PARAPET + 0.55, "stone")
box(-1.75, 1.75, -0.16, 0.0, PARAPET + 0.55, PARAPET + 0.66, "stone")
box(-0.3, 0.3, -0.14, 0.0, PARAPET + 0.66, PARAPET + 0.9, "stone")
text("MORELLI  1921", 0, -0.13, ROOF + 0.4, 0.34, "stone", extrude=0.015)
LAYER.pop()
decal(-HX, HX, CB - 1.6, CB, -0.004, "stain")  # soot under the cornice

# =========================================================================== shopfront
box(-HX, -HX + 0.45, 0, SHOP_DEPTH, 0, GROUND_H, "brick")
box(HX - 0.45, HX, 0, SHOP_DEPTH, 0, GROUND_H, "brick")
box(-HX + 0.45, HX - 0.45, 0, WALL_T, SH_TOP + 0.55, GROUND_H, "brick")
# Rusticated stone base at both end piers.
for s in (-1, 1):
    for k in range(7):
        z = k * 0.5
        xo = s * HX
        box(min(xo, xo - s * 0.52), max(xo, xo - s * 0.52), -0.06, 0.3, z + 0.02, z + 0.47, "stone")
        box(min(xo, xo + s * 0.04), max(xo, xo + s * 0.04), -0.06, 0.6, z + 0.02, z + 0.47, "stone")

# Fluted pilasters with stepped capitals and stone plinths.
for px in (-HX + 0.62, -1.0, 1.0, HX - 0.62):
    box(px - 0.2, px + 0.2, -0.16, WALL_T, 0.22, SH_TOP - 0.18, "paint")
    for k in (-0.1, 0.0, 0.1):
        box(px + k - 0.018, px + k + 0.018, -0.18, -0.15, 0.45, SH_TOP - 0.4, "iron")
    box(px - 0.26, px + 0.26, -0.22, WALL_T, SH_TOP - 0.18, SH_TOP - 0.06, "paint")
    box(px - 0.29, px + 0.29, -0.25, WALL_T, SH_TOP - 0.06, SH_TOP, "paint")
    box(px - 0.26, px + 0.26, -0.21, WALL_T, 0, 0.22, "stone")

# Fascia: moulded box with gilt border and raised serif letters; cornice moulding above.
box(-HX + 0.3, HX - 0.3, -0.2, WALL_T, SH_TOP, SH_TOP + 0.58, "paint")
box(-HX + 0.2, HX - 0.2, -0.3, WALL_T, SH_TOP + 0.58, SH_TOP + 0.66, "paint")
box(-HX + 0.15, HX - 0.15, -0.36, WALL_T, SH_TOP + 0.66, SH_TOP + 0.72, "paint")
box(-HX + 0.38, HX - 0.38, -0.225, -0.2, SH_TOP + 0.05, SH_TOP + 0.53, "gold")
box(-HX + 0.44, HX - 0.44, -0.23, -0.2, SH_TOP + 0.09, SH_TOP + 0.49, "paint")
text("MORELLI & SONS", 0, -0.245, SH_TOP + 0.29, 0.36, "gold", extrude=0.025, max_w=7.6)
for s in (-1, 1):
    text("GUNSMITHS", s * 4.45, -0.245, SH_TOP + 0.29, 0.15, "gold", extrude=0.01, font=SERIF_PLAIN)
with layer("keep"):
    for x in (-3.6, 0.0):  # none at 3.6: the fire-escape landing is there
        gooseneck(x, SH_TOP + 1.05)

# Display windows: risers with basement grilles, glass, transoms with prism lights, display interiors.
for side, (xa, xb) in ((-1, (-HX + 0.82, -1.2)), (1, (1.2, HX - 0.82))):
    box(xa, xb, -0.08, WALL_T, 0, 0.72, "paint")
    box(xa + 0.08, xb - 0.08, -0.1, -0.08, 0.1, 0.62, "paint")
    box(xa + 0.14, xb - 0.14, -0.11, -0.1, 0.16, 0.56, "wood")
    for gx in np.linspace(xa + 0.4, xb - 0.4, 2):
        box(gx - 0.3, gx + 0.3, -0.12, -0.1, 0.22, 0.5, "iron")
        for k in range(9):
            box(gx - 0.27 + k * 0.067, gx - 0.25 + k * 0.067, -0.13, -0.12, 0.24, 0.48, "brass")
    box(xa - 0.02, xb + 0.02, -0.14, 0.05, 0.72, 0.8, "paint")  # sill
    with layer("hi"):
        box(xa, xb, 0.0, 0.02, 0.8, 2.62, "glass")
    WINDOWS.append(dict(name=f"win_shop_{'L' if side < 0 else 'R'}", x0=xa, x1=xb, z0=0.86, z1=2.56, room="shop", brightness=1.0, depth=1.0))
    box(xa, xb, -0.07, 0.03, 0.8, 0.86, "brass")  # brass glazing bar
    box(xa, xb, -0.07, 0.03, 2.56, 2.64, "paint")  # transom bar
    box(xa, xb, 0.0, 0.02, 2.64, SH_TOP - 0.02, "prism")  # prism glass transom
    for t in np.linspace(0, 1, 7)[1:-1]:
        mx = xa + (xb - xa) * t
        box(mx - 0.02, mx + 0.02, -0.04, 0.03, 2.64, SH_TOP - 0.02, "paint")
    mxw = (xa + xb) / 2
    box(mxw - 0.035, mxw + 0.035, -0.06, 0.03, 0.8, 2.56, "paint")
    with layer("keep"):  # gilt lettering stays on the glass, in front of the fake interior
        text("FIREARMS  &  REPAIRS" if side < 0 else "GUNS  -  AMMUNITION", mxw, -0.006, 1.86, 0.15, "gold", extrude=0.002, max_w=xb - xa - 0.5)
        text("SPORTING GOODS" if side < 0 else "BOUGHT & SOLD", mxw, -0.006, 1.68, 0.1, "gold", extrude=0.002, font=SERIF_PLAIN)

    # ---- display interior (y = 0.05 .. 1.3): reference only; the game uses a fake-interior window ----
    LAYER.append("hi")
    box(xa, xb, 0.05, 1.3, 0.72, 0.78, "panel")  # display floor
    box(xa, xb, 1.28, 1.34, 0.78, SH_TOP, "panel")  # back wall panelling
    for bxp in np.arange(xa + 0.15, xb - 0.1, 0.3):
        box(bxp, bxp + 0.02, 1.26, 1.28, 0.78, SH_TOP, "wood")
    box(xa, xb, 0.05, 1.34, SH_TOP - 0.02, SH_TOP, "panel")  # ceiling
    for s2, x_end in ((-1, xa), (1, xb)):
        box(x_end - 0.02 if s2 > 0 else x_end, x_end if s2 > 0 else x_end + 0.02, 0.05, 1.34, 0.78, SH_TOP, "panel")
    # Wall rack of long guns (alternating scope / double-barrel), on two rails.
    box(xa + 0.1, xb - 0.1, 1.16, 1.26, 1.05, 1.1, "wood")
    box(xa + 0.1, xb - 0.1, 1.16, 1.26, 1.95, 2.0, "wood")
    n = 6
    for k in range(n):
        gx = xa + 0.35 + k * (xb - xa - 0.7) / (n - 1)
        with xf(T(gx, 1.15, 0.92) @ RY(-6 if k % 2 else 6)):
            rifle(scope=(k % 3 == 0), double=(k % 3 == 2))
    # Target board on the back wall between the rails.
    with xf(T(mxw, 1.24, 2.32) @ RX(90)):
        for i, (r, m) in enumerate(((0.24, "target_w"), (0.19, "target_r"), (0.14, "target_w"), (0.09, "target_r"), (0.04, "target_w"))):
            cyl(0, 0, 0.0, 0.006 * (i + 1), r, m, seg=24, smooth=False)  # smaller rings stand proud
    # Velvet tiers with revolvers on easels, ammo boxes, price cards.
    box(xa + 0.1, xb - 0.1, 0.25, 0.95, 0.78, 0.92, "velvet")
    box(xa + 0.15, xb - 0.15, 0.55, 0.95, 0.92, 1.06, "velvet")
    for k in range(3):
        gx = xa + 0.55 + k * (xb - xa - 1.1) / 2
        with xf(T(gx - 0.08, 0.42, 0.93) @ RZ(8 * (k - 1))):
            box(0.0, 0.004, -0.06, 0.06, 0.0, 0.1, "brass", rot=RX(-30))  # easel
            with xf(T(0, -0.02, 0.02) @ RX(-18)):
                revolver()
        box(gx - 0.05, gx + 0.05, 0.25, 0.28, 0.92, 0.98, "paper")  # price card
    for k in range(7):
        gx = xa + 0.3 + k * (xb - xa - 0.6) / 6
        m = "ammo_red" if k % 2 else "ammo_green"
        for lvl in range(1 + (k % 3 == 0)):
            box(gx - 0.07, gx + 0.07, 0.62, 0.74, 1.06 + lvl * 0.065, 1.12 + lvl * 0.065, m)
            box(gx - 0.072, gx + 0.072, 0.615, 0.62, 1.08 + lvl * 0.065, 1.1 + lvl * 0.065, "gold")
    for k in range(2):
        pendant(xa + (xb - xa) * (0.3 + 0.4 * k), 0.7, SH_TOP - 0.02, 0.38)
    LAYER.pop()

# Recessed entry: glazed side returns, mosaic floor, panelled door, transom with street number, folding gates.
LAYER.append("keep")  # entry recess, gates, awning and blade sign stay 3D
DOOR_Y = 1.05
box(-1.0, 1.0, 0.0, DOOR_Y + 0.1, 0.0, 0.08, "mosaic")
box(-1.05, 1.05, -0.4, 0.0, 0.0, 0.08, "stone")
for s in (-1, 1):
    x = s * 0.82
    box(min(x, x + s * 0.18), max(x, x + s * 0.18), 0.0, DOOR_Y, 0.08, 0.72, "paint")
    box(min(x, x + s * 0.02), max(x, x + s * 0.02), 0.05, DOOR_Y - 0.05, 0.75, 2.6, "glass")
    box(min(x, x + s * 0.18), max(x, x + s * 0.18), 0.0, DOOR_Y, 2.6, SH_TOP, "paint")
    box(min(x, x + s * 0.06), max(x, x + s * 0.06), 0.0, 0.06, 0.72, 2.6, "brass")
    box(min(x, x + s * 0.06), max(x, x + s * 0.06), DOOR_Y - 0.06, DOOR_Y, 0.72, 2.6, "paint")
box(-0.82, 0.82, 0.0, DOOR_Y, SH_TOP - 0.04, SH_TOP, "panel")  # recess ceiling
box(-0.78, 0.78, DOOR_Y, DOOR_Y + 0.08, 0.08, SH_TOP, "paint")  # door case
box(-0.62, 0.62, DOOR_Y - 0.02, DOOR_Y, 0.1, 2.48, "wood")  # door leaf
WINDOWS.append(dict(name="win_door", x0=-0.48, x1=0.48, z0=1.22, z1=2.3, y=DOOR_Y - 0.025, room="shop", brightness=0.8, depth=1.0))  # door glass: fake interior
box(-0.5, 0.5, DOOR_Y - 0.045, DOOR_Y - 0.03, 1.18, 1.22, "wood")
box(-0.5, 0.5, DOOR_Y - 0.045, DOOR_Y - 0.03, 2.3, 2.34, "wood")
for s in (-1, 1):
    box(s * 0.5 - 0.02, s * 0.5 + 0.02, DOOR_Y - 0.045, DOOR_Y - 0.03, 1.18, 2.34, "wood")
    box(s * 0.3 - 0.2, s * 0.3 + 0.2, DOOR_Y - 0.04, DOOR_Y - 0.02, 0.35, 1.0, "wood")  # lower panels
box(-0.58, 0.58, DOOR_Y - 0.035, DOOR_Y - 0.02, 0.1, 0.3, "brass")  # kick plate
box(-0.2, 0.2, DOOR_Y - 0.04, DOOR_Y - 0.02, 1.08, 1.12, "brass")  # letter slot
cyl(0.5, DOOR_Y - 0.06, 1.12, 1.24, 0.018, "brass", seg=8)
sphere(0.5, DOOR_Y - 0.09, 1.2, 0.035, "brass", seg=8)
text("MORELLI", 0, DOOR_Y - 0.035, 1.95, 0.15, "gold", extrude=0.002)
text("& SONS", 0, DOOR_Y - 0.035, 1.75, 0.11, "gold", extrude=0.002)
# Hanging OPEN card on a chain.
pipe((0, DOOR_Y - 0.05, 2.25), (-0.12, DOOR_Y - 0.05, 2.12), 0.003, "brass", seg=4)
pipe((0, DOOR_Y - 0.05, 2.25), (0.12, DOOR_Y - 0.05, 2.12), 0.003, "brass", seg=4)
box(-0.16, 0.16, DOOR_Y - 0.06, DOOR_Y - 0.05, 1.98, 2.12, "cream")
text("OPEN", 0, DOOR_Y - 0.062, 2.05, 0.085, "ink_red", extrude=0.001)
box(-0.78, 0.78, DOOR_Y - 0.02, DOOR_Y, 2.55, SH_TOP - 0.04, "prism")  # transom
text("121", 0, DOOR_Y - 0.03, 2.86, 0.22, "gold", extrude=0.004)
sphere(0.0, DOOR_Y - 0.12, SH_TOP - 0.12, 0.06, "brass", seg=10)  # shop bell
cyl(0, 0.5, SH_TOP - 0.2, SH_TOP - 0.03, 0.15, "brass", seg=12)  # porch lamp
cyl(0, 0.5, SH_TOP - 0.36, SH_TOP - 0.2, 0.11, "lamp", seg=12)
# Folding scissor gates, pushed back against the recess mouth.
for s in (-1, 1):
    x0g = s * 0.6
    for k in range(5):
        xg = x0g + s * k * 0.045
        box(xg - 0.008, xg + 0.008, -0.02, 0.0, 0.12, 2.55, "iron")
    for zg in np.arange(0.2, 2.5, 0.22):
        box(min(x0g, x0g + s * 0.18), max(x0g, x0g + s * 0.18), -0.025, -0.02, zg, zg + 0.012, "iron", rot=RY(28 * s))
    box(min(x0g, x0g + s * 0.2), max(x0g, x0g + s * 0.2), -0.03, 0.0, 2.55, 2.62, "iron")

# Striped canvas awning on wrought arms, with a scalloped valance.
# Mounted just under the fascia so the sign stays visible; slopes down and out over the sidewalk.
AW_Z0, AW_Z1, AW_OUT = SH_TOP - 0.08, 2.45, 1.4
aw_len = math.hypot(AW_OUT, AW_Z0 - AW_Z1)
aw_ang = math.degrees(math.atan2(AW_Z0 - AW_Z1, AW_OUT))
for s, (xa, xb) in ((-1, (-HX + 0.7, -1.1)), (1, (1.1, HX - 0.7))):
    with xf(T((xa + xb) / 2, -0.32, AW_Z0) @ RX(aw_ang)):
        box(-(xb - xa) / 2, (xb - xa) / 2, -aw_len, 0, -0.02, 0.0, "awning")
    box(xa, xb, -0.36, -0.28, AW_Z0 - 0.05, AW_Z0 + 0.05, "paint")  # roller box
    vz = AW_Z1
    box(xa, xb, -AW_OUT - 0.34, -AW_OUT - 0.32, vz - 0.24, vz, "awning")
    for k in range(int((xb - xa) / 0.3)):
        cxs = xa + 0.15 + k * 0.3
        with xf(T(cxs, -AW_OUT - 0.33, vz - 0.24) @ RX(90)):
            cyl(0, 0, -0.008, 0.008, 0.13, "awning", seg=10, smooth=False)
    text("GUNSMITHS - EST. 1921" if s < 0 else "REPAIRS - APPRAISALS", (xa + xb) / 2, -AW_OUT - 0.345, vz - 0.12, 0.12, "cream", extrude=0.002, font=SERIF_PLAIN, max_w=xb - xa - 0.4)
    for xe in (xa + 0.1, xb - 0.1):
        pipe((xe, -0.3, AW_Z0 - 0.5), (xe, -AW_OUT - 0.3, AW_Z1 + 0.02), 0.014, "iron")

# Projecting blade sign on a scrolled iron bracket: stacked "GUNS" with bulb border.
SX = -HX + 0.42
box(SX - 0.03, SX + 0.03, -1.45, 0.0, 6.0, 6.07, "iron")
pipe((SX, -0.02, 5.2), (SX, -0.9, 6.0), 0.018, "iron")
with xf(T(SX, -0.55, 5.6) @ RY(90)):
    cyl(0, 0, -0.02, 0.02, 0.13, "iron", seg=14)
for yy in (-1.3, -0.5):
    pipe((SX, yy, 6.0), (SX, yy, 5.85), 0.008, "iron", seg=6)
box(SX - 0.05, SX + 0.05, -1.38, -0.42, 3.85, 5.85, "paint")
box(SX - 0.055, SX + 0.055, -1.4, -0.4, 5.85, 5.9, "gold")
box(SX - 0.055, SX + 0.055, -1.4, -0.4, 3.8, 3.85, "gold")
for k in range(12):
    zz = 3.95 + k * 0.155
    for yy in (-1.34, -0.46):
        for s in (-1, 1):
            sphere(SX + s * 0.06, yy, zz, 0.022, "neon", seg=6)
for side, facing in ((-1, "-x"), (1, "+x")):
    for k, ch in enumerate("GUNS"):
        text(ch, SX + side * 0.056, -0.9, 5.45 - k * 0.43, 0.38, "gold", facing=facing, extrude=0.01)

LAYER.pop()
# Utilities on the left pier: meter box, conduit, gas pipe; handbills on the right pier.
box(-HX + 0.08, -HX + 0.36, -0.12, 0.0, 1.3, 1.75, "iron")
cyl(-HX + 0.22, -0.13, 1.45, 1.6, 0.06, "glass_dark", seg=12, rot=RX(90))
pipe((-HX + 0.22, -0.04, 1.75), (-HX + 0.22, -0.04, GROUND_H + 0.3), 0.02, "iron")
pipe((-HX + 0.32, -0.05, 0.08), (-HX + 0.32, -0.05, 1.3), 0.025, "rust")
for k, (txt, sub, z) in enumerate((("RIFLE CLUB", "SUNDAY 9 A.M.", 1.6), ("TURKEY SHOOT", "PRIZES", 1.05))):
    with xf(T(HX - 0.23, -0.065, z) @ RY(rng.uniform(-4, 4))):
        decal(-0.18, 0.18, -0.24, 0.24, 0.0, "paper")
        text(txt, 0, -0.003, 0.1, 0.05, "ink", extrude=0.0005)
        text(sub, 0, -0.003, -0.02, 0.035, "ink_red", extrude=0.0005, font=SERIF_PLAIN)

# Everything from here on (downpipe, cellar doors, fire escape, roof) stays 3D.
LAYER.append("keep")
# Downpipe with hopper head, brackets and shoe (right corner).
DPX = HX - 0.12
box(DPX - 0.14, DPX + 0.14, -0.3, -0.02, ROOF - 1.35, ROOF - 1.1, "rust")
pipe((DPX, -0.16, ROOF - 1.35), (DPX, -0.16, 0.25), 0.065, "rust")
pipe((DPX, -0.16, 0.25), (DPX, -0.4, 0.08), 0.065, "rust")
for zb in np.arange(1.0, ROOF - 1.4, 1.8):
    box(DPX - 0.09, DPX + 0.09, -0.24, 0.0, zb, zb + 0.05, "iron")

# Base grime + cellar doors in the sidewalk.
decal(-HX, HX, 0.0, 0.6, -0.25, "stain", flip=True)
box(2.4, 3.9, -1.75, -0.35, SIDEWALK, SIDEWALK + 0.03, "rust")
box(3.14, 3.16, -1.75, -0.35, SIDEWALK + 0.03, SIDEWALK + 0.035, "iron")
for hx_ in (2.7, 3.6):
    box(hx_ - 0.08, hx_ + 0.08, -1.1, -1.0, SIDEWALK + 0.03, SIDEWALK + 0.05, "iron")

# =========================================================================== fire escape (right bay), rusted
FX = 3.6
for f in range(1, FLOORS):
    z = GROUND_H + (f - 1) * FLOOR_H
    box(FX - 1.5, FX + 1.5, -1.15, 0.0, z - 0.05, z, "rust")
    for gx in np.arange(FX - 1.45, FX + 1.5, 0.12):
        box(gx, gx + 0.03, -1.12, -0.02, z - 0.03, z + 0.005, "rust")
    for s in (-1, 1):  # brackets into the wall
        pipe((FX + s * 1.3, -1.1, z - 0.03), (FX + s * 1.3, -0.02, z - 0.8), 0.022, "rust")
    box(FX - 1.52, FX + 1.52, -1.18, -1.12, z + 0.95, z + 1.0, "rust")
    box(FX - 1.52, FX + 1.52, -1.18, -1.12, z + 0.1, z + 0.14, "rust")
    for px in np.linspace(FX - 1.5, FX + 1.5, 15):
        box(px - 0.012, px + 0.012, -1.16, -1.14, z, z + 0.97, "rust")
    for s in (-1, 1):
        box(FX + s * 1.5 - 0.02, FX + s * 1.5 + 0.02, -1.16, 0, z + 0.95, z + 1.0, "rust")
        for px in np.linspace(-1.1, 0, 6):
            box(FX + s * 1.5 - 0.012, FX + s * 1.5 + 0.012, px - 0.012, px + 0.012, z, z + 0.97, "rust")
    if f < FLOORS - 1:
        rise, run = FLOOR_H, 2.4
        ang = math.atan2(rise, run)
        d = 1 if f % 2 else -1
        rot = Matrix.Rotation(-ang * d, 4, "Y")
        L = math.hypot(run, rise)
        c = Vector((FX, -0.75, z + rise / 2))
        for sy in (-1.02, -0.48):
            box(FX - L / 2, FX + L / 2, sy - 0.02, sy + 0.02, c.z - 0.09, c.z + 0.09, "rust", rot=rot, pivot=c)
            box(FX - L / 2, FX + L / 2, sy - 0.015, sy + 0.015, c.z + 0.82, c.z + 0.86, "rust", rot=rot, pivot=c)
        for k in range(1, 14):
            t = k / 14 - 0.5
            p = c + (rot @ Vector((t * L, 0, 0, 0))).to_3d()
            box(p.x - 0.12, p.x + 0.12, -1.0, -0.5, p.z - 0.015, p.z + 0.015, "rust")
    # Life on the landings: a bucket on the second.
    if f == 2:
        cyl(FX + 1.1, -0.4, z, z + 0.3, 0.14, "iron", seg=12, r2=0.17)
# Drop ladder, stowed: slid UP above the first landing (out of the way of the awning).
for lx in (FX + 0.9, FX + 1.32):
    box(lx - 0.02, lx + 0.02, -1.08, -1.04, GROUND_H - 0.05, GROUND_H + 2.05, "rust")
for k in range(7):
    z = GROUND_H + 0.05 + k * 0.3
    box(FX + 0.9, FX + 1.32, -1.08, -1.04, z, z + 0.03, "rust")

# =========================================================================== roof
for yy in np.arange(1.0, DEPTH - 0.5, 1.0):  # tar paper seams
    box(-HX + 0.3, HX - 0.3, yy, yy + 0.04, ROOF + 0.04, ROOF + 0.06, "roof")
# Water tower: steel frame, staved tank with hoops, ladder, conical roof with finial.
TX, TY, TZ = -2.4, 8.5, ROOF + 1.6
for lx, ly in ((-0.9, -0.9), (0.9, -0.9), (-0.9, 0.9), (0.9, 0.9)):
    box(TX + lx - 0.07, TX + lx + 0.07, TY + ly - 0.07, TY + ly + 0.07, ROOF, TZ + 0.3, "iron")
for s in (-1, 1):
    pipe((TX - 0.9, TY + s * 0.9, ROOF + 0.2), (TX + 0.9, TY + s * 0.9, TZ - 0.1), 0.02, "iron")
    pipe((TX + s * 0.9, TY - 0.9, ROOF + 0.2), (TX + s * 0.9, TY + 0.9, TZ - 0.1), 0.02, "iron")
box(TX - 1.15, TX + 1.15, TY - 1.15, TY + 1.15, TZ + 0.25, TZ + 0.4, "iron")
for k in range(24):
    a = 2 * math.pi * k / 24
    with xf(T(TX + 1.27 * math.cos(a), TY + 1.27 * math.sin(a), TZ + 0.4) @ RZ(math.degrees(a))):
        box(-0.05, 0.05, -0.17, 0.17, 0, 2.5, "tank")
cyl(TX, TY, TZ + 0.4, TZ + 2.9, 1.25, "tank", seg=24)
for hz in np.linspace(TZ + 0.6, TZ + 2.7, 5):
    cyl(TX, TY, hz, hz + 0.05, 1.36, "iron", seg=24)
cyl(TX, TY, TZ + 2.9, TZ + 3.8, 1.48, "roof", seg=24, r2=0.1)
sphere(TX, TY, TZ + 3.85, 0.1, "iron", seg=8)
for lx in (TX + 1.4, TX + 1.7):
    box(lx - 0.02, lx + 0.02, TY - 0.02, TY + 0.02, ROOF, TZ + 3.0, "iron")
for z in np.arange(ROOF + 0.3, TZ + 3.0, 0.32):
    box(TX + 1.4, TX + 1.7, TY - 0.015, TY + 0.015, z, z + 0.03, "iron")
# Chimneys with corbelled caps and clay pots.
for cx_, cy_ in ((4.6, 11.8), (-5.0, 3.2), (1.4, 12.6)):
    box(cx_ - 0.45, cx_ + 0.45, cy_ - 0.35, cy_ + 0.35, ROOF, PARAPET + 1.6, "brick")
    box(cx_ - 0.52, cx_ + 0.52, cy_ - 0.42, cy_ + 0.42, PARAPET + 1.45, PARAPET + 1.55, "brick")
    box(cx_ - 0.55, cx_ + 0.55, cy_ - 0.45, cy_ + 0.45, PARAPET + 1.6, PARAPET + 1.72, "stone")
    for ox in (-0.18, 0.18):
        cyl(cx_ + ox, cy_, PARAPET + 1.72, PARAPET + 2.15, 0.12, "terracotta", seg=10, r2=0.1)
# Stair bulkhead with door, lamp and gooseneck vent.
box(2.0, 4.6, 3.0, 5.4, ROOF, ROOF + 2.6, "brick")
box(1.85, 4.75, 2.85, 5.55, ROOF + 2.6, ROOF + 2.72, "stone")
box(2.8, 3.8, 2.96, 3.0, ROOF + 0.06, ROOF + 2.15, "wood")
box(2.75, 3.85, 2.94, 3.0, ROOF + 2.15, ROOF + 2.25, "stone")
sphere(3.65, 2.95, ROOF + 1.1, 0.03, "brass", seg=6)
cyl(3.3, 2.9, ROOF + 2.3, ROOF + 2.45, 0.08, "iron", seg=10)
cyl(3.3, 2.9, ROOF + 2.2, ROOF + 2.3, 0.06, "lamp", seg=10)
# Pyramid skylights.
for sx_, sy_ in ((-3.0, 3.2), (0.4, 6.8)):
    box(sx_ - 0.8, sx_ + 0.8, sy_ - 0.6, sy_ + 0.6, ROOF, ROOF + 0.4, "paint")
    with xf(T(sx_, sy_, ROOF + 0.4)):
        cyl(0, 0, 0, 0.5, 0.95, "glass_lit", seg=4, r2=0.05, rot=RZ(45), smooth=False)
# Mushroom vents, a radio aerial with guy wires, a clothesline, crates.
for vx, vy in ((3.9, 8.0), (-4.6, 12.4), (0.0, 10.2), (-5.0, 6.0)):
    cyl(vx, vy, ROOF, ROOF + 0.9, 0.16, "iron", seg=12)
    cyl(vx, vy, ROOF + 0.9, ROOF + 1.12, 0.3, "iron", seg=12, r2=0.05)
pipe((5.0, 1.0, ROOF), (5.0, 1.0, ROOF + 4.5), 0.03, "iron")
for gx_, gy_ in ((4.0, 0.6), (5.6, 2.0), (4.6, 2.2)):
    pipe((5.0, 1.0, ROOF + 4.3), (gx_, gy_, ROOF + 0.1), 0.004, "iron", seg=4)
pipe((5.0, 1.0, ROOF + 4.4), (-5.6, 0.4, PARAPET + 0.2), 0.004, "iron", seg=4)
for px_ in (-1.0, 3.0):
    pipe((px_, 12.6, ROOF), (px_, 12.6, ROOF + 1.9), 0.03, "wood")
pipe((-1.0, 12.6, ROOF + 1.85), (3.0, 12.6, ROOF + 1.8), 0.004, "cream", seg=4)
for k, (cx_, m) in enumerate(((-0.4, "cloth"), (0.5, "cloth_blue"), (1.3, "cloth"), (2.2, "cloth_blue"))):
    box(cx_ - 0.28, cx_ + 0.28, 12.59, 12.61, ROOF + 1.1 + k * 0.03, ROOF + 1.82, m)
box(-4.8, -4.0, 9.0, 9.6, ROOF, ROOF + 0.55, "wood")
box(-4.6, -4.1, 9.1, 9.5, ROOF + 0.55, ROOF + 0.95, "wood")

# =========================================================================== build
LAYERS = finish()


def deselect_all():
    for o in bpy.context.selected_objects:
        o.select_set(False)


def pixels(img):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def set_pixels(img, arr):
    img.pixels.foreach_set(np.ascontiguousarray(arr, np.float32).ravel())
    img.pack()


# --------------------------------------------------------------------------- fake-interior images (from ChatGPT)
IMG_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images")


def load_room_images():
    """shop.png = gunsmith interior; apartments.png = sheet of 3 portrait panels split into apt1..apt3."""
    rooms = {}

    def placeholder(name, rgb):
        return make_image(name, rgba(np.ones((64, 64, 3)) * np.array(rgb)))

    shop = os.path.join(IMG_DIR, "gunsmith_interior_shop.png")
    if os.path.exists(shop):
        img = bpy.data.images.load(shop)
        img.scale(1024, int(1024 * img.size[1] / img.size[0]))
        img.name = "room_shop"
        img.pack()
        rooms["shop"] = img
    else:
        rooms["shop"] = placeholder("room_shop", (0.4, 0.25, 0.12))
    sheet = os.path.join(IMG_DIR, "gunsmith_interior_apartments.png")
    # The apartment sheet stays whole (3 panels side by side): every upper window shares one texture, and the game
    # picks the panel from the window's `panel` extra — so all of them can be drawn in one call.
    if os.path.exists(sheet):
        img = bpy.data.images.load(sheet)
        img.scale(1152, int(1152 * img.size[1] / img.size[0]))
        img.name = "room_apts"
        img.pack()
        rooms["apts"] = img
    else:
        rooms["apts"] = placeholder("room_apts", (0.45, 0.32, 0.2))
    return rooms


def make_windows(rooms):
    """One quad per window just in front of the wall; the game swaps its material for the fake-interior shader."""
    mats = {}
    out = []
    for wdef in WINDOWS:
        panel = {"apt1": 0, "apt2": 1, "apt3": 2}.get(wdef["room"], -1)
        room = "apts" if panel >= 0 else wdef["room"]
        if room not in mats:
            mats[room] = material(f"Interior_{room}", image=rooms[room], rough=0.1)
        bm = bmesh.new()
        uv = bm.loops.layers.uv.verify()
        y = wdef.get("y", -0.003)
        pts = [(wdef["x0"], y, wdef["z0"]), (wdef["x1"], y, wdef["z0"]), (wdef["x1"], y, wdef["z1"]), (wdef["x0"], y, wdef["z1"])]
        f = bm.faces.new([bm.verts.new(p) for p in pts])
        f.normal_update()
        if f.normal.y > 0:
            f.normal_flip()
        for loop in f.loops:
            p = loop.vert.co
            loop[uv].uv = ((p.x - wdef["x0"]) / (wdef["x1"] - wdef["x0"]), (p.z - wdef["z0"]) / (wdef["z1"] - wdef["z0"]))
        me = bpy.data.meshes.new(wdef["name"])
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mats[room])
        ob = bpy.data.objects.new(wdef["name"], me)
        ob["interior"] = 1
        ob["brightness"] = wdef["brightness"]
        if "curtain" in wdef:
            ob["curtain"] = wdef["curtain"]
            ob["silhouette"] = wdef["silhouette"]
        ob["depth"] = wdef["depth"]
        ob["panel"] = panel
        scene.collection.objects.link(ob)
        out.append(ob)
    return out


# --------------------------------------------------------------------------- baking flush detail onto low-poly walls
def bake_wall(name, rects, to3d, outward, uvf, res, extrusion, ray, stains, out_sizes):
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.verify()
    for a0, a1, z0, z1 in rects:
        f = bm.faces.new([bm.verts.new(to3d(a, z)) for a, z in ((a0, z0), (a1, z0), (a1, z1), (a0, z1))])
        f.normal_update()
        if f.normal.dot(Vector(outward)) < 0:
            f.normal_flip()
        for loop in f.loops:
            loop[uvl].uv = uvf(loop.vert.co)
    me = bpy.data.meshes.new("wall_" + name)
    bm.to_mesh(me)
    bm.free()
    plane = bpy.data.objects.new("wall_" + name, me)
    scene.collection.objects.link(plane)

    bake_mat = bpy.data.materials.new("bake_" + name)
    bake_mat.use_nodes = True
    me.materials.append(bake_mat)
    node = bake_mat.node_tree.nodes.new("ShaderNodeTexImage")
    bake_mat.node_tree.nodes.active = node

    w, h = res
    imgs = {}
    # No roughness bake: a constant reads the same at street distance and saves ~1 MB.
    for kind, colour in (("DIFFUSE", True), ("EMIT", True), ("NORMAL", False), ("AO", False)):
        img = bpy.data.images.new(f"{name}_{kind.lower()}", width=w, height=h, alpha=False)
        if not colour:
            img.colorspace_settings.name = "Non-Color"
        node.image = img
        deselect_all()
        for o in LAYERS["bake"]:
            o.select_set(True)
        plane.select_set(True)
        bpy.context.view_layer.objects.active = plane
        scene.cycles.samples = 24 if kind == "AO" else 2
        bpy.ops.object.bake(
            type=kind,
            pass_filter={"COLOR"} if kind == "DIFFUSE" else set(),
            use_selected_to_active=True,
            cage_extrusion=extrusion,
            max_ray_distance=ray,
            margin=6,
            normal_space="TANGENT",
            use_clear=True,
        )
        imgs[kind] = img

    # AO darkens the albedo (contact shadows in recesses); stains are multiplied in.
    alb = pixels(imgs["DIFFUSE"])
    ao = pixels(imgs["AO"])[..., 0]
    alb[..., :3] *= (0.3 + 0.7 * ao)[..., None]
    stain = pixels(bpy.data.images["stain"])[..., 3]
    for a0, a1, z0, z1, flip in stains:
        u0, v0 = uvf(to3d(a0, z0))
        u1, v1 = uvf(to3d(a1, z1))
        x0, x1 = sorted((int(u0 * w), int(u1 * w)))
        y0, y1 = sorted((int(v0 * h), int(v1 * h)))
        x0, x1, y0, y1 = max(x0, 0), min(x1, w), max(y0, 0), min(y1, h)
        if x1 <= x0 or y1 <= y0:
            continue
        sy = np.linspace(0, stain.shape[0] - 1, y1 - y0).astype(int)
        sx = np.linspace(0, stain.shape[1] - 1, x1 - x0).astype(int)
        a = stain[sy][:, sx]
        if flip:
            a = a[::-1]
        alb[y0:y1, x0:x1, :3] *= (1 - a)[..., None]
    set_pixels(imgs["DIFFUSE"], alb)
    # Bake big, ship small: downscaling supersamples the bake. GPU memory is what limits a street of these buildings,
    # so each map gets only the resolution it needs (the glow map is mostly black; normals are subtle at distance).
    for kind, size in zip(("DIFFUSE", "NORMAL", "EMIT"), out_sizes):
        imgs[kind].scale(size, size)
    for img in imgs.values():
        img.pack()

    final = material(f"Wall_{name}", image=imgs["DIFFUSE"], normal=imgs["NORMAL"], rough=0.85, emit=(1, 1, 1), emit_strength=1.0)
    p = final.node_tree.nodes["Principled BSDF"]
    t = final.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = imgs["EMIT"]
    final.node_tree.links.new(t.outputs["Color"], p.inputs["Emission Color"])
    me.materials.clear()
    me.materials.append(final)
    return plane


def merge_by_material(objs):
    """One object per material (bevels and text applied first): each object is a draw call in the game."""
    deselect_all()
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target="MESH")
    groups = {}
    for o in objs:
        groups.setdefault(o.data.materials[0].name, []).append(o)
    merged = []
    for name, group in groups.items():
        deselect_all()
        for o in group:
            o.select_set(True)
        bpy.context.view_layer.objects.active = group[0]
        if len(group) > 1:
            bpy.ops.object.join()
        group[0].name = "keep_" + name
        merged.append(group[0])
    return merged


LOWPOLY = "--hi" not in sys.argv
RAW = "--raw" in sys.argv
if LOWPOLY:
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.render.bake.use_selected_to_active = True
    walls = [
        bake_wall(
            "front",
            [(-HX, -0.82, 0, ROOF), (0.82, HX, 0, ROOF), (-0.82, 0.82, SH_TOP, ROOF)],
            lambda a, z: Vector((a, 0, z)),
            (0, -1, 0),
            lambda c: ((c.x + HX) / W, c.z / ROOF),
            (2048, 2048),
            0.45,
            1.0,
            [s[1:] for s in STAINS if s[0] == "front"],
            (1536, 1024, 512),
        ),
        bake_wall("west", [(0, DEPTH, 0, ROOF)], lambda a, z: Vector((-HX, a, z)), (-1, 0, 0), lambda c: ((DEPTH - c.y) / DEPTH, c.z / ROOF), (1024, 1024), 0.2, 0.5, [s[1:] for s in STAINS if s[0] == "west"], (512, 512, 256)),
        bake_wall("east", [(0, DEPTH, 0, ROOF)], lambda a, z: Vector((HX, a, z)), (1, 0, 0), lambda c: (c.y / DEPTH, c.z / ROOF), (1024, 1024), 0.2, 0.5, [s[1:] for s in STAINS if s[0] == "east"], (512, 512, 256)),
        bake_wall("back", [(-HX, HX, 0, ROOF)], lambda a, z: Vector((a, DEPTH, z)), (0, 1, 0), lambda c: ((HX - c.x) / W, c.z / ROOF), (512, 512), 0.2, 0.5, [], (256, 256, 128)),
    ]
    windows = make_windows(load_room_images())
    for o in LAYERS["bake"] + LAYERS["hi"]:
        bpy.data.objects.remove(o, do_unlink=True)
    objs = merge_by_material(LAYERS["keep"]) + walls + windows
else:
    objs = LAYERS["bake"] + LAYERS["keep"] + LAYERS["hi"]

# =========================================================================== export
deselect_all()
for ob in objs:
    ob.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_extras=True,
    # --raw: lossless PNG, no Draco, for tools/blender/compress.mjs to turn into KTX2 + Draco (the game build).
    export_image_format="AUTO" if RAW else "WEBP",
    export_image_quality=80,
    export_draco_mesh_compression_enable=not RAW,
    export_draco_mesh_compression_level=7,
)
faces = sum(len(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons) for o in objs)
print(f"Exported {OUT} ({os.path.getsize(OUT) / 1e6:.2f} MB, ~{faces} faces, {'low-poly baked' if LOWPOLY else 'high-poly'})")

# =========================================================================== optional preview renders
if PREVIEW_DIR:
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    world = bpy.data.worlds.new("night")
    scene.world = world
    try:
        world.use_nodes = True
        world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.012, 0.015, 0.025, 1)
    except Exception:
        world.color = (0.012, 0.015, 0.025)
    moon = bpy.data.objects.new("moon", bpy.data.lights.new("moon", "SUN"))
    moon.data.energy = 0.5
    moon.data.color = (0.62, 0.7, 1.0)
    moon.rotation_euler = (math.radians(55), 0, math.radians(-30))
    scene.collection.objects.link(moon)
    for i, (lx, ly) in enumerate(((-4.0, -4.6), (5.0, -4.6))):
        street = bpy.data.objects.new(f"street{i}", bpy.data.lights.new(f"street{i}", "POINT"))
        street.data.energy = 900
        street.data.color = (1.0, 0.75, 0.45)
        street.location = (lx, ly, 4.5)
        scene.collection.objects.link(street)
    for i, xs_ in enumerate((-3.0, 3.0)):  # light inside each display
        l = bpy.data.objects.new(f"shop{i}", bpy.data.lights.new(f"shop{i}", "POINT"))
        l.data.energy = 60
        l.data.color = WARM
        l.location = (xs_, 0.6, 2.6)
        scene.collection.objects.link(l)
    gme = bpy.data.meshes.new("ground")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30)
    bm.to_mesh(gme)
    gob = bpy.data.objects.new("ground", gme)
    gob.data.materials.append(material("asphalt", color=(0.05, 0.05, 0.06), rough=0.2))
    scene.collection.objects.link(gob)
    scene.render.resolution_x, scene.render.resolution_y = 1100, 820
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    views = {
        "front": ((-7.0, -17.0, 4.5), (0, 0, 6.8), 28),
        "shop": ((-2.2, -6.0, 1.7), (-0.8, 0, 2.0), 30),
        "roof": ((-14.0, -10.0, 22.0), (0, 6, 14.0), 30),
        "alley": ((-9.0, -6.0, 3.0), (-6, 6, 9.0), 22),
    }
    for name, (loc, look, lens) in views.items():
        cam = bpy.data.objects.new("cam_" + name, bpy.data.cameras.new("cam_" + name))
        cam.location = loc
        cam.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        scene.collection.objects.link(cam)
        scene.camera = cam
        scene.render.filepath = os.path.join(PREVIEW_DIR, f"gunsmith_{name}.png")
        bpy.ops.render.render(write_still=True)
    print(f"Previews in {PREVIEW_DIR}")
