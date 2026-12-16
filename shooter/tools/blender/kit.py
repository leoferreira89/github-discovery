"""
Delancey Street building kit (spec 0004 D-8 .. D-10): everything a building script needs, so each building file only
describes what makes it different.

A building script does:
    import kit
    kit.setup("hotel", width=22, floors=9, style="stone", ...)   # dimensions, wall style, accent colours
    from kit import *                                             # helpers + the configured dimensions
    ... describe the facade with box()/text()/sash_window()/upper_floors()/fire_escape()/roof_clutter() ...
    kit.build()                                                   # bake, fake-interior windows, export, previews

Conventions (so it drops straight into the game):
- Blender is Z-up; the street-facing wall is at y = 0 and the building runs back to y = DEPTH (+y); "out" is -y.
  glTF export turns -y into +z, so in the game the front faces +z with the origin at the front wall's centre, ground level.
- Every procedural texture is generated with numpy; room photos for the windows come from tools/blender/images/.
- Layers: "bake" (flush detail baked onto low-poly walls), "keep" (real 3D in the game), "hi" (reference only).
"""

import math
import os
import sys
from contextlib import contextmanager

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

# --------------------------------------------------------------------------- configuration (set by setup())
NAME = "building"
W = DEPTH = HX = GROUND_H = FLOOR_H = ROOF = PARAPET = 0.0
FLOORS = 0
WALL_T = 0.3  # thickness of the front skin (window recess depth)
SIDEWALK = 0.1  # the game's sidewalk surface height
STYLE = "redBrick"
FRONT_HOLES = []  # (x0, x1, z0, z1) openings cut through the baked front wall (recessed entries)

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


BRICK_PALETTES = {
    "redBrick": [[0.47, 0.20, 0.15], [0.52, 0.24, 0.17], [0.40, 0.17, 0.13], [0.56, 0.29, 0.20], [0.36, 0.18, 0.15], [0.44, 0.22, 0.19], [0.30, 0.16, 0.14]],
    "brownBrick": [[0.36, 0.25, 0.18], [0.40, 0.28, 0.2], [0.31, 0.21, 0.15], [0.44, 0.31, 0.22], [0.28, 0.2, 0.15], [0.35, 0.24, 0.19], [0.25, 0.18, 0.14]],
    "darkBrick": [[0.25, 0.14, 0.12], [0.29, 0.16, 0.13], [0.21, 0.12, 0.11], [0.33, 0.19, 0.15], [0.18, 0.11, 0.1], [0.26, 0.15, 0.14], [0.16, 0.1, 0.09]],
}


def ashlar_textures(size=1024, rows=8, per_row=3):
    """Cut limestone blocks (2.4 m tile: 0.3 m courses, 0.8 m blocks), weathered and soot-streaked."""
    v, u = np.mgrid[0:size, 0:size] / size
    row = np.floor(v * rows).astype(int)
    cu = u * per_row + (row % 2) * 0.5
    col = np.floor(cu).astype(int) % per_row
    fu, fv = cu - np.floor(cu), v * rows - row
    joint = (fu < 0.012) | (fv < 0.03)
    ids = (row * 131 + col * 17) % 4096
    shade = np.random.default_rng(8).uniform(0.86, 1.08, 4096)[ids]
    blotch = fbm(size, 10)
    grain = (np.random.default_rng(9).random((size, size)) - 0.5) * 0.06
    base = np.array([0.6, 0.56, 0.49]) * (shade * (0.82 + 0.3 * blotch))[..., None] + grain[..., None]
    rgb = np.where(joint[..., None], np.array([0.3, 0.28, 0.25]), base)
    rgb *= (0.7 + 0.3 * smooth_noise(size, 24, 11, wy=1))[..., None]  # rain/soot streaks
    edge = np.minimum.reduce([fu / 3, (1 - fu) / 3, fv, 1 - fv])
    hgt = np.clip(edge * 12, 0, 1) * (~joint) + grain * 0.6 + smooth_noise(size, 96, 15) * 0.15
    rough = np.where(joint, 0.95, 0.75)
    mr = rgba(np.stack([np.zeros_like(rough), rough, np.zeros_like(rough)], -1))
    return (
        make_image("brick_albedo", rgba(lin(rgb))),
        make_image("brick_normal", normal_from_height(hgt, 5.0), non_color=True),
        make_image("brick_rough", mr, non_color=True),
    )


def brick_textures(size=1024, rows=32, per_row=11, palette="redBrick"):
    v, u = np.mgrid[0:size, 0:size] / size
    row = np.floor(v * rows).astype(int)
    cu = u * per_row + (row % 2) * 0.5
    col = np.floor(cu).astype(int) % per_row
    fu, fv = cu - np.floor(cu), v * rows - row
    mortar = (fu < 0.045) | (fv < 0.14)
    ids = (row * 131 + col * 17) % 4096
    pal = np.array(BRICK_PALETTES[palette])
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


def glassblock_texture(name, size=256, cells=4):
    """Glass blocks (0.2 m) in white mortar, lit warmly from inside with a wavy distortion pattern."""
    v, u = np.mgrid[0:size, 0:size] / size
    fu, fv = u * cells % 1, v * cells % 1
    mortar = (np.minimum(fu, 1 - fu) < 0.05) | (np.minimum(fv, 1 - fv) < 0.05)
    waves = 0.6 + 0.4 * np.sin(fu * np.pi * 6) * np.sin(fv * np.pi * 6)
    glow = 1 - 0.5 * ((fu - 0.5) ** 2 + (fv - 0.5) ** 2) * 4
    tile = np.array([0.95, 0.75, 0.5]) * (waves * glow)[..., None] * 0.8
    rgb = np.where(mortar[..., None], np.array([0.55, 0.53, 0.5]), tile)
    return make_image(name, rgba(lin(rgb)))


def marble_texture(name, size=512, seed=41):
    """Pale veined marble for lobby columns and steps."""
    v, u = np.mgrid[0:size, 0:size] / size
    veins = np.abs(np.sin((u * 3 + v * 2 + fbm(size, seed) * 4) * math.pi))
    k = 0.78 + 0.22 * veins ** 0.3
    rgb = np.array([0.82, 0.8, 0.76]) * k[..., None]
    return make_image(name, rgba(lin(rgb)))


def shutter_textures(size=512, ribs=12, seed=61):
    """Corrugated steel roll-down shutter (one tile = 1 m): galvanised ribs, rust bloom, soot streaks, scuffs."""
    v, u = np.mgrid[0:size, 0:size] / size
    rib = v * ribs - np.floor(v * ribs)
    profile = 0.5 - 0.5 * np.cos(rib * 2 * math.pi)  # rounded corrugation
    groove = (rib < 0.07).astype(float)  # dark slat joint
    base = np.array([0.42, 0.43, 0.44]) * (0.75 + 0.35 * fbm(size, seed)[..., None])
    rust = np.clip(smooth_noise(size, 10, seed + 1) * 1.6 - 0.75, 0, 1) * np.clip(fbm(size, seed + 2, base=16) * 1.4 - 0.3, 0, 1)
    rgb = base * (0.7 + 0.35 * profile[..., None]) * (1 - 0.6 * groove[..., None])
    rgb = rgb * (1 - rust[..., None]) + np.array([0.3, 0.14, 0.07]) * rust[..., None] * (0.8 + 0.4 * profile[..., None])
    rgb *= (0.7 + 0.3 * smooth_noise(size, 20, seed + 3, wy=1))[..., None]  # vertical grime streaks
    scuff = (np.random.default_rng(seed + 4).random((size, size)) - 0.5) * 0.05
    rgb += scuff[..., None]
    hgt = profile * 0.8 - groove * 0.6
    return (make_image("shutter_albedo", rgba(lin(np.clip(rgb, 0, 1)))),
            make_image("shutter_normal", normal_from_height(hgt, 4.0), non_color=True))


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


WARM = (1.0, 0.68, 0.36)
MAT = {}


def neon(name, rgb, strength=7.0):
    return material(name, color=rgb, emit=rgb, emit_strength=strength, rough=0.3)


def setup(name, width, floors, depth=14.0, ground_h=3.8, floor_h=3.4, parapet=0.6, style="redBrick", paint=(0.09, 0.19, 0.15), awning=((0.1, 0.24, 0.17), (0.75, 0.7, 0.58)), seed=1931):
    """Sets the building's dimensions and builds its materials. Call before `from kit import *`."""
    global NAME, W, DEPTH, HX, GROUND_H, FLOOR_H, FLOORS, ROOF, PARAPET, STYLE, rng
    NAME, W, DEPTH, HX = name, float(width), float(depth), width / 2
    GROUND_H, FLOOR_H, FLOORS = ground_h, floor_h, floors
    ROOF = GROUND_H + FLOOR_H * (FLOORS - 1)
    PARAPET = ROOF + parapet
    STYLE = style
    rng = np.random.default_rng(seed)
    wall = ashlar_textures() if style == "stone" else brick_textures(palette=style)
    MAT.update({
        "brick": material("Brick", image=wall[0], normal=wall[1], rough_img=wall[2]),
        "stone": material("Stone", image=noise_texture("stone", (0.62, 0.58, 0.51), 0.4, seed=3, grain=0.9), rough=0.85),
        "paint": material("ShopPaint", image=noise_texture("paint", paint, 0.25, seed=5, grain=1.2), rough=0.4),
        "cream": material("CreamPaint", image=noise_texture("cream", (0.72, 0.66, 0.52), 0.2, seed=6), rough=0.55),
        "gold": material("GoldLeaf", color=(0.95, 0.72, 0.32), rough=0.25, metal=1.0, emit=(1.0, 0.72, 0.32), emit_strength=0.35),
        "glass": material("Glass", color=(0.1, 0.12, 0.14), rough=0.03, metal=0.1, alpha=0.22),
        "glass_dark": material("GlassDark", color=(0.03, 0.04, 0.06), rough=0.05, metal=0.6),
        "glass_lit": material("GlassLit", color=(0.3, 0.2, 0.1), rough=0.1, emit=WARM, emit_strength=1.1),
        "prism": material("PrismGlass", image=(prism_img := prism_texture("prism")), emit_img=prism_img, emit_strength=0.9, rough=0.15),
        "glassblock": material("GlassBlock", image=(gb := glassblock_texture("glassblock")), emit_img=gb, emit_strength=0.6, rough=0.2),
        "panel": material("WalnutPanel", image=wood_texture("walnut", (0.32, 0.17, 0.08), seed=8), rough=0.5),
        "wood": material("Wood", image=wood_texture("wood", (0.27, 0.15, 0.08), seed=7), rough=0.6),
        "iron": material("Iron", color=(0.08, 0.08, 0.085), rough=0.55, metal=0.75),
        "rust": material("RustIron", image=noise_texture("rust", (0.2, 0.09, 0.05), 0.6, seed=19, grain=1.5), rough=0.75, metal=0.4),
        "roof": material("Roof", image=noise_texture("roof", (0.09, 0.09, 0.1), 0.5, seed=9, grain=1.2), rough=0.55),
        "tank": material("TankWood", image=wood_texture("tankwood", (0.3, 0.2, 0.12), seed=11), rough=0.85),
        "lamp": material("LampGlow", color=(1, 0.85, 0.6), emit=(1.0, 0.8, 0.5), emit_strength=6.0),
        "bulb": material("BulbGlow", color=(1, 0.9, 0.7), emit=(1.0, 0.82, 0.55), emit_strength=4.0),
        "brass": material("Brass", color=(0.8, 0.6, 0.3), rough=0.3, metal=1.0),
        "chrome": material("Chrome", color=(0.75, 0.75, 0.78), rough=0.15, metal=1.0),
        "marble": material("Marble", image=marble_texture("marble"), rough=0.2),
        "mosaic": material("Mosaic", image=mosaic_texture("mosaic"), rough=0.3),
        "awning": material("Awning", image=stripe_texture("awning", *awning), rough=0.85),
        "canvas": material("Canvas", image=noise_texture("canvas", awning[0], 0.25, seed=23), rough=0.9),
        "stain": material("Stain", image=stain_texture("stain"), rough=0.9, alpha_img=True),
        "paper": material("Paper", image=paper_texture("paper"), rough=0.95, alpha_img=True),
        "ink": material("Ink", color=(0.08, 0.06, 0.05), rough=0.9),
        "ink_red": material("InkRed", color=(0.5, 0.06, 0.04), rough=0.9),
        "plant": material("Plant", color=(0.12, 0.25, 0.08), rough=0.8),
        "terracotta": material("Terracotta", color=(0.5, 0.22, 0.12), rough=0.9),
        "neon_red": neon("NeonRed", (1.0, 0.18, 0.15)),
        "neon_green": neon("NeonGreen", (0.35, 1.0, 0.35)),
        "neon_pink": neon("NeonPink", (1.0, 0.3, 0.6)),
        "neon_blue": neon("NeonBlue", (0.4, 0.65, 1.0)),
        "neon_amber": neon("NeonAmber", (1.0, 0.65, 0.2)),
        "sign_back": material("SignBack", color=(0.04, 0.04, 0.05), rough=0.6, metal=0.3),
        "shutter": material("Shutter", image=(sh := shutter_textures())[0], normal=sh[1], rough=0.55, metal=0.5),
        "neon_off": material("NeonOff", color=(0.12, 0.1, 0.1), rough=0.15, metal=0.1),
        "bulb_off": material("BulbOff", color=(0.35, 0.33, 0.3), rough=0.1),
    })


# World-projected UV tile size (metres per repeat). Materials not listed use 1 m.
TILE = {"prism": 0.6, "brick": BRICK_TILE, "stone": 1.5, "paint": 2.0, "cream": 2.0, "wood": 1.0, "panel": 1.2, "stock": 0.4, "roof": 4.0, "tank": 1.2, "rust": 1.5, "mosaic": 1.6, "awning": 2.4, "canvas": 2.0, "marble": 1.5, "glassblock": 0.8, "shutter": 1.0}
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


# =========================================================================== small props
def pendant(x, y, z_top, drop, shade="paint"):
    cyl(x, y, z_top - drop, z_top, 0.004, "iron", seg=6)
    cyl(x, y, z_top - drop - 0.12, z_top - drop, 0.16, shade, seg=16, r2=0.03)
    sphere(x, y, z_top - drop - 0.1, 0.045, "lamp", seg=8)


def gooseneck(x, z, mat="paint"):
    """Sign lamp: bracket on the wall, arm out over the fascia, shade facing back down at the sign."""
    box(x - 0.05, x + 0.05, -0.02, 0.0, z - 0.06, z + 0.06, mat)
    pipe((x, -0.02, z), (x, -0.45, z + 0.12), 0.012, mat)
    pipe((x, -0.45, z + 0.12), (x, -0.62, z), 0.012, mat)
    with xf(T(x, -0.62, z - 0.05) @ RX(-35)):
        cyl(0, 0, -0.08, 0.05, 0.13, mat, seg=14, r2=0.04)
        sphere(0, 0, -0.06, 0.04, "lamp", seg=8)


def flower_box(x0, x1, z, y):
    box(x0, x1, y - 0.22, y, z, z + 0.18, "wood")
    for k in range(int((x1 - x0) / 0.16)):
        px = x0 + 0.08 + k * 0.16
        sphere(px, y - 0.11, z + 0.24 + rng.random() * 0.06, 0.09 + rng.random() * 0.03, "plant", seg=7)
        if k % 2 == 0:
            sphere(px + 0.03, y - 0.17, z + 0.33, 0.035, "ink_red", seg=6)


def neon_tube(points, mat, r=0.018):
    """A bent neon tube through `points` (each segment a thin glowing pipe, joints rounded)."""
    for a, b in zip(points[:-1], points[1:]):
        pipe(a, b, r, mat, seg=6)
    for p in points:
        sphere(*p, r, mat, seg=6)


def neon_text(body, x, y, z, size, mat, facing="-y", font=None, max_w=None, backing=True):
    """Neon lettering: glowing extruded letters on a dark sign-board outline (reads as tubes at street distance)."""
    ob = text(body, x, y - 0.01, z, size, mat, extrude=0.012, facing=facing, font=font, max_w=max_w)
    return ob


# =========================================================================== facade building blocks
WIN_W, WIN_H, SILL = 1.35, 2.05, 0.85


def body(shop_depth=1.35):
    """Solid core (ground floor set back behind the shopfront), roof deck and parapet ring."""
    box(-HX, HX, shop_depth, DEPTH, 0, GROUND_H, "brick")
    box(-HX, HX, WALL_T, DEPTH, GROUND_H, ROOF, "brick")
    with layer("keep"):
        box(-HX + 0.3, HX - 0.3, 0.3, DEPTH - 0.3, ROOF, ROOF + 0.04, "roof")
        for yy in np.arange(1.0, DEPTH - 0.5, 1.0):  # tar paper seams
            box(-HX + 0.3, HX - 0.3, yy, yy + 0.04, ROOF + 0.04, ROOF + 0.06, "roof")
        PT = 0.3
        for xa, xb, ya, yb in ((-HX, HX, 0, PT), (-HX, HX, DEPTH - PT, DEPTH), (-HX, -HX + PT, 0, DEPTH), (HX - PT, HX, 0, DEPTH)):
            box(xa, xb, ya, yb, ROOF, PARAPET, "brick")
            box(xa - 0.06, xb + 0.06, ya - 0.06, yb + 0.06, PARAPET, PARAPET + 0.1, "stone")
            box(xa - 0.08, xb + 0.08, ya - 0.08, yb + 0.08, PARAPET + 0.1, PARAPET + 0.14, "stone")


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


def panel(i, n=3, inset=0.03):
    """UV rect (u0, v0, u1, v1) of panel i of an n-panel room sheet, trimming the gutters."""
    return (i / n + inset / n, 0.0, (i + 1) / n - inset / n, 1.0)


# Window "life" presets: which panel of the room sheet, how bright, and curtains/blinds.
STATES = {
    "lit": dict(panel=0, brightness=1.0),
    "lit2": dict(panel=1, brightness=0.95),
    "tv": dict(panel=2, brightness=0.9),
    "dim": dict(panel=1, brightness=0.45),
    "dark": dict(panel=0, brightness=0.1),
    "red_curtain": dict(panel=0, brightness=0.8, curtain=(0.55, 0.16, 0.12), silhouette=0.6),
    "green_curtain": dict(panel=0, brightness=0.55, curtain=(0.35, 0.42, 0.3)),
    "cream_curtain": dict(panel=0, brightness=0.5, curtain=(0.78, 0.7, 0.52)),
    "drawn_dark": dict(panel=0, brightness=0.06, curtain=(0.3, 0.32, 0.28)),
    "blinds": dict(panel=1, brightness=0.9, blinds=True),
    "blinds_dark": dict(panel=0, brightness=0.15, blinds=True),
    # Blinds shut tight: the slats are all you see, lit from behind (2 = closed in the game's window shader).
    "blinds_closed": dict(panel=1, brightness=0.85, blinds=2),
    "blinds_closed_dim": dict(panel=0, brightness=0.35, blinds=2),
}


def add_window(wall, a0, a1, z0, z1, room, state="lit", rect=None, depth=1.6, off=0.003):
    """Registers a fake-interior window quad on a wall ('front', 'west', 'east', 'back'); a0..a1 run along the wall."""
    st = STATES[state] if isinstance(state, str) else state
    if rect is None:
        rect = panel(st.get("panel", 0)) if ROOMS.get(room, {}).get("panels", 1) == 3 else (0.0, 0.0, 1.0, 1.0)
    w = dict(wall=wall, a0=a0, a1=a1, z0=z0, z1=z1, room=room, rect=rect, brightness=st.get("brightness", 1.0), depth=depth, off=off)
    if "curtain" in st:
        w.update(curtain=list(st["curtain"]), silhouette=st.get("silhouette", -1))
    if st.get("blinds"):
        w["blinds"] = int(st["blinds"])
    WINDOWS.append(w)


def sash_bars(wall, a0, a1, z0, z1, mat="rust", rail=0.52, centre=True):
    """Real sash bars just in front of a window quad (kept 3D): frame, meeting rail, centre bar per sash."""
    mid = z0 + (z1 - z0) * rail
    c = (a0 + a1) / 2
    with layer("keep"):
        for (b0, b1, c0, c1, d0, d1) in (
            (a0 - 0.02, a1 + 0.02, z0 - 0.02, z0 + 0.05, 0.004, 0.03),
            (a0 - 0.02, a1 + 0.02, z1 - 0.05, z1 + 0.02, 0.004, 0.03),
            (a0 - 0.02, a0 + 0.05, z0, z1, 0.004, 0.03),
            (a1 - 0.05, a1 + 0.02, z0, z1, 0.004, 0.03),
            (a0, a1, mid - 0.035, mid + 0.035, 0.004, 0.05),
        ) + (((c - 0.02, c + 0.02, z0, z1, 0.004, 0.045),) if centre else ()):
            wall_box(wall, b0, b1, c0, c1, d0, d1, mat)


def wall_box(wall, a0, a1, z0, z1, d0, d1, mat):
    """Box on a wall's outside: a along the wall, d = distance out from the wall surface."""
    if wall == "front":
        box(a0, a1, -d1, -d0, z0, z1, mat)
    elif wall == "back":
        box(a0, a1, DEPTH + d0, DEPTH + d1, z0, z1, mat)
    elif wall == "west":
        box(-HX - d1, -HX - d0, a0, a1, z0, z1, mat)
    else:
        box(HX + d0, HX + d1, a0, a1, z0, z1, mat)


def sash_window(bx, wz0, wz1, state, room="apts_low", win_w=None, frame="rust"):
    """Recessed double-hung sash on the front: glass for the reference, fake-interior quad + 3D bars for the game."""
    win_w = win_w or WIN_W
    xa, xb = bx - win_w / 2, bx + win_w / 2
    with layer("hi"):
        box(xa, xb, WALL_T - 0.04, WALL_T - 0.02, wz0, wz1, "glass_lit")
    if state == "boarded":
        with layer("keep"):
            for k in range(int((wz1 - wz0) / 0.38)):
                z = wz0 + 0.1 + k * 0.38
                box(xa - 0.05, xb + 0.05, -0.04, 0.0, z, z + 0.3, "wood", rot=RY(rng.uniform(-6, 6)))
        add_window("front", xa + 0.05, xb - 0.05, wz0 + 0.05, wz1 - 0.05, room, "dark")
        return
    add_window("front", xa + 0.05, xb - 0.05, wz0 + 0.05, wz1 - 0.05, room, state)
    sash_bars("front", xa + 0.05, xb - 0.05, wz0 + 0.05, wz1 - 0.05, frame)


def segmental_arch(bx, wz1, win_w=None, mat="brick"):
    """Brick voussoirs fanned over the opening + stone keystone and springers."""
    win_w = win_w or WIN_W
    half = win_w / 2 + 0.06
    ang = math.radians(48)
    R = half / math.sin(ang)
    cz = wz1 + 0.02 - R * math.cos(ang)
    n = 11
    for k in range(n):
        a = -ang + (2 * ang) * (k + 0.5) / n
        rr = R + 0.17
        px, pz = bx + rr * math.sin(a), cz + rr * math.cos(a)
        m = "stone" if k == n // 2 else mat
        h = 0.42 if m == "stone" else 0.34
        with xf(T(px, 0, pz) @ RY(math.degrees(a))):
            box(-0.075 if m != "stone" else -0.11, 0.075 if m != "stone" else 0.11, -0.04 if m != "stone" else -0.08, WALL_T, -h / 2, h / 2, m)
    box(bx - half, bx + half, 0.03, WALL_T, wz1, wz1 + 0.2, "brick")
    for s in (-1, 1):
        box(bx + s * half - 0.12, bx + s * half + 0.12, -0.05, WALL_T, wz1 - 0.12, wz1 + 0.02, "stone")


def lintel(bx, wz1, win_w=None, keystone=True):
    """Flat stone lintel with ears and an optional keystone."""
    win_w = win_w or WIN_W
    box(bx - win_w / 2 - 0.16, bx + win_w / 2 + 0.16, -0.06, WALL_T, wz1, wz1 + 0.28, "stone")
    box(bx - win_w / 2 - 0.2, bx + win_w / 2 + 0.2, -0.09, WALL_T, wz1 + 0.28, wz1 + 0.34, "stone")
    if keystone:
        box(bx - 0.12, bx + 0.12, -0.1, WALL_T, wz1 - 0.04, wz1 + 0.36, "stone")


def hood(bx, wz0, wz1, win_w=None):
    """Classical stone surround: architraves, cornice-capped hood on consoles."""
    win_w = win_w or WIN_W
    for s in (-1, 1):
        box(bx + s * (win_w / 2 + 0.06) - 0.08, bx + s * (win_w / 2 + 0.06) + 0.08, -0.05, WALL_T, wz0, wz1 + 0.1, "stone")
        box(bx + s * (win_w / 2 + 0.14) - 0.06, bx + s * (win_w / 2 + 0.14) + 0.06, -0.16, 0, wz1 - 0.05, wz1 + 0.3, "stone")
    box(bx - win_w / 2 - 0.14, bx + win_w / 2 + 0.14, -0.05, WALL_T, wz1 + 0.1, wz1 + 0.3, "stone")
    box(bx - win_w / 2 - 0.26, bx + win_w / 2 + 0.26, -0.2, WALL_T, wz1 + 0.3, wz1 + 0.4, "stone")


def sill(bx, wz0, win_w=None):
    win_w = win_w or WIN_W
    box(bx - win_w / 2 - 0.14, bx + win_w / 2 + 0.14, -0.13, WALL_T - 0.04, wz0 - 0.1, wz0, "stone")
    box(bx - win_w / 2 - 0.12, bx + win_w / 2 + 0.12, -0.1, 0, wz0 - 0.14, wz0 - 0.1, "stone")
    decal(bx - win_w / 2 - 0.05, bx + win_w / 2 + 0.05, wz0 - 1.5, wz0 - 0.12, -0.004, "stain")


def floor_z(f):
    """Bottom of floor f (0 = ground)."""
    return 0.0 if f == 0 else GROUND_H + (f - 1) * FLOOR_H


def upper_floors(bays, state_of, room="apts_low", head="arch", win_w=None, win_h=None, sill_h=None, first=1, last=None, string_course=True):
    """Every upper floor: brick skin with openings, sash windows with life, heads, sills, string courses."""
    win_w, win_h, sill_h = win_w or WIN_W, win_h or WIN_H, sill_h or SILL
    for f in range(first, last or FLOORS):
        z0, z1 = floor_z(f), floor_z(f) + FLOOR_H
        wz0, wz1 = z0 + sill_h, z0 + sill_h + win_h
        front_skin_floor(z0, z1, [(bx - win_w / 2, bx + win_w / 2, wz0, wz1) for bx in bays])
        for i, bx in enumerate(bays):
            st = state_of(f, i)
            r = room(f, i) if callable(room) else room
            sash_window(bx, wz0, wz1, st, room=r, win_w=win_w)
            {"arch": lambda: segmental_arch(bx, wz1, win_w), "lintel": lambda: lintel(bx, wz1, win_w), "hood": lambda: hood(bx, wz0, wz1, win_w)}[head]()
            sill(bx, wz0, win_w)
        if string_course:
            box(-HX - 0.02, HX + 0.02, -0.07, WALL_T, z0 - 0.07, z0 + 0.07, "stone")
            box(-HX - 0.03, HX + 0.03, -0.09, WALL_T, z0 + 0.04, z0 + 0.09, "stone")


def cycle_states(*names, seed=0):
    """A state_of(f, i) that varies windows deterministically through `names`."""
    r = np.random.default_rng(seed)
    table = {}

    def state_of(f, i):
        if (f, i) not in table:
            table[(f, i)] = names[int(r.integers(0, len(names)))]
        return table[(f, i)]

    return state_of


def quoins(z_from=None):
    z_from = GROUND_H if z_from is None else z_from
    for k in range(int((ROOF - z_from) / 0.45)):
        z = z_from + k * 0.45
        wide = 0.55 if k % 2 == 0 else 0.35
        for s in (-1, 1):
            xo = s * HX
            box(min(xo, xo - s * wide), max(xo, xo - s * wide), -0.04, 0.6 if k % 2 == 0 else 0.4, z + 0.02, z + 0.43, "stone")
            box(min(xo, xo + s * 0.04), max(xo, xo + s * 0.04), -0.04, 0.6 if k % 2 == 0 else 0.4, z + 0.02, z + 0.43, "stone")


def side_windows(walls=("west", "east"), room="apts_low", states=("lit", "dark", "drawn_dark", "dim", "cream_curtain", "dark"), skip=()):
    """Plain windows on the alley walls and the back: flush stone trim (baked) + fake interiors + 3D bars."""
    spots = {"west": np.linspace(2.6, DEPTH - 2.6, max(2, int(DEPTH / 4.2))), "east": np.linspace(2.6, DEPTH - 2.6, max(2, int(DEPTH / 4.2))),
             "back": np.linspace(-HX + 2.0, HX - 2.0, max(2, int(W / 4.0)))}
    k = 0
    for wall in walls:
        for f in range(1, FLOORS):
            z0 = floor_z(f) + SILL
            for a in spots[wall]:
                if (wall, f) in skip:
                    continue
                st = states[(k * 7 + f * 3) % len(states)]
                k += 1
                a0, a1 = a - 0.55, a + 0.55
                wall_box(wall, a0 - 0.1, a1 + 0.1, z0 - 0.14, z0 - 0.02, 0.0, 0.14, "stone")  # sill
                wall_box(wall, a0 - 0.08, a1 + 0.08, z0 + 1.85, z0 + 2.05, 0.0, 0.08, "stone")  # lintel
                wall_box(wall, a0 - 0.06, a0, z0, z0 + 1.85, 0.0, 0.03, "stone")
                wall_box(wall, a1, a1 + 0.06, z0, z0 + 1.85, 0.0, 0.03, "stone")
                add_window(wall, a0, a1, z0, z0 + 1.85, room, st, off=0.004)
                sash_bars(wall, a0, a1, z0, z0 + 1.85)
                sx = {"west": "-x", "east": "+x"}.get(wall)
                if sx:
                    decal(a0 - 0.1, a1 + 0.1, z0 - 1.3, z0 - 0.1, (-HX - 0.005) if wall == "west" else (HX + 0.005), "stain", axis=sx)


def cornice(tablet=None, brackets=None, depth=0.5):
    """Bracketed sheet-metal/stone cornice under the parapet, with an optional name/date tablet."""
    CB = ROOF - 1.2
    box(-HX - 0.05, HX + 0.05, -0.06, WALL_T, CB, CB + 0.1, "stone")
    box(-HX, HX, -0.02, WALL_T, CB + 0.1, ROOF - 0.45, "brick")
    with layer("keep"):
        for k in range(4):
            p = 0.12 + k * 0.1
            box(-HX - p * 0.8, HX + p * 0.8, -p, WALL_T, ROOF - 0.45 + k * 0.1, ROOF - 0.35 + k * 0.1, "stone")
        box(-HX - depth, HX + depth, -depth - 0.08, WALL_T + 0.1, ROOF - 0.05, ROOF + 0.06, "stone")
        xx = -HX - 0.3
        while xx < HX + 0.3:
            box(xx, xx + 0.1, -depth, -depth + 0.12, ROOF - 0.18, ROOF - 0.06, "stone")
            xx += 0.2
        n = brackets or max(4, int(W / 3.2))
        for bx in np.linspace(-HX + 0.15, HX - 0.15, n):
            box(bx - 0.13, bx + 0.13, -depth, 0, ROOF - 0.3, ROOF - 0.06, "stone")
            box(bx - 0.12, bx + 0.12, -depth + 0.14, 0, ROOF - 0.65, ROOF - 0.3, "stone")
            box(bx - 0.11, bx + 0.11, -depth + 0.28, 0, ROOF - 1.05, ROOF - 0.65, "stone")
        if tablet:
            tw = min(W * 0.5, 0.3 * len(tablet) + 0.8)
            box(-tw / 2, tw / 2, -0.12, 0.0, ROOF + 0.08, PARAPET + 0.55, "stone")
            box(-tw / 2 - 0.15, tw / 2 + 0.15, -0.16, 0.0, PARAPET + 0.55, PARAPET + 0.66, "stone")
            text(tablet, 0, -0.13, ROOF + 0.4, 0.34, "stone", extrude=0.015, max_w=tw - 0.3)
    decal(-HX, HX, CB - 1.6, CB, -0.004, "stain")


def downpipe(x):
    with layer("keep"):
        box(x - 0.14, x + 0.14, -0.3, -0.02, ROOF - 1.35, ROOF - 1.1, "rust")
        pipe((x, -0.16, ROOF - 1.35), (x, -0.16, 0.25), 0.065, "rust")
        pipe((x, -0.16, 0.25), (x, -0.4, 0.08), 0.065, "rust")
        for zb in np.arange(1.0, ROOF - 1.4, 1.8):
            box(x - 0.09, x + 0.09, -0.24, 0.0, zb, zb + 0.05, "iron")


def fire_escape(FX, top=None, width=3.0, drop_ladder=True):
    """Rusted fire escape centred on bay x = FX: landings at each upper floor, zig-zag stairs, ladder stowed up
    (drop_ladder=False: none, the game adds a working one)."""
    top = top or FLOORS - 1
    hw = width / 2
    with layer("keep"):
        for f in range(1, top + 1):
            z = floor_z(f)
            box(FX - hw, FX + hw, -1.15, 0.0, z - 0.05, z, "rust")
            for gx in np.arange(FX - hw + 0.05, FX + hw, 0.12):
                box(gx, gx + 0.03, -1.12, -0.02, z - 0.03, z + 0.005, "rust")
            for s in (-1, 1):
                pipe((FX + s * (hw - 0.2), -1.1, z - 0.03), (FX + s * (hw - 0.2), -0.02, z - 0.8), 0.022, "rust")
            box(FX - hw - 0.02, FX + hw + 0.02, -1.18, -1.12, z + 0.95, z + 1.0, "rust")
            box(FX - hw - 0.02, FX + hw + 0.02, -1.18, -1.12, z + 0.1, z + 0.14, "rust")
            for px in np.linspace(FX - hw, FX + hw, 15):
                box(px - 0.012, px + 0.012, -1.16, -1.14, z, z + 0.97, "rust")
            for s in (-1, 1):
                box(FX + s * hw - 0.02, FX + s * hw + 0.02, -1.16, 0, z + 0.95, z + 1.0, "rust")
                for px in np.linspace(-1.1, 0, 6):
                    box(FX + s * hw - 0.012, FX + s * hw + 0.012, px - 0.012, px + 0.012, z, z + 0.97, "rust")
            if f < top:
                rise, run = FLOOR_H, width * 0.8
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
        # Drop ladder stowed UP above the first landing, clear of any awning or sign below.
        if not drop_ladder:
            return
        for lx in (FX + hw - 0.6, FX + hw - 0.18):
            box(lx - 0.02, lx + 0.02, -1.08, -1.04, GROUND_H - 0.05, GROUND_H + 2.05, "rust")
        for k in range(7):
            z = GROUND_H + 0.05 + k * 0.3
            box(FX + hw - 0.6, FX + hw - 0.18, -1.08, -1.04, z, z + 0.03, "rust")


def water_tower(TX, TY):
    TZ = ROOF + 1.6
    with layer("keep"):
        for lx, ly in ((-0.9, -0.9), (0.9, -0.9), (-0.9, 0.9), (0.9, 0.9)):
            box(TX + lx - 0.07, TX + lx + 0.07, TY + ly - 0.07, TY + ly + 0.07, ROOF, TZ + 0.3, "iron")
        for s in (-1, 1):
            pipe((TX - 0.9, TY + s * 0.9, ROOF + 0.2), (TX + 0.9, TY + s * 0.9, TZ - 0.1), 0.02, "iron")
            pipe((TX + s * 0.9, TY - 0.9, ROOF + 0.2), (TX + s * 0.9, TY + 0.9, TZ - 0.1), 0.02, "iron")
        box(TX - 1.15, TX + 1.15, TY - 1.15, TY + 1.15, TZ + 0.25, TZ + 0.4, "iron")
        cyl(TX, TY, TZ + 0.4, TZ + 2.9, 1.25, "tank", seg=24)
        for hz in np.linspace(TZ + 0.6, TZ + 2.7, 5):
            cyl(TX, TY, hz, hz + 0.05, 1.3, "iron", seg=24)
        cyl(TX, TY, TZ + 2.9, TZ + 3.8, 1.42, "roof", seg=24, r2=0.1)
        sphere(TX, TY, TZ + 3.85, 0.1, "iron", seg=8)
        for lx in (TX + 1.35, TX + 1.65):
            box(lx - 0.02, lx + 0.02, TY - 0.02, TY + 0.02, ROOF, TZ + 3.0, "iron")
        for z in np.arange(ROOF + 0.3, TZ + 3.0, 0.32):
            box(TX + 1.35, TX + 1.65, TY - 0.015, TY + 0.015, z, z + 0.03, "iron")


def roof_clutter(chimneys=(), bulkhead=None, vents=(), skylights=()):
    with layer("keep"):
        for cx_, cy_ in chimneys:
            box(cx_ - 0.45, cx_ + 0.45, cy_ - 0.35, cy_ + 0.35, ROOF, PARAPET + 1.6, "brick")
            box(cx_ - 0.55, cx_ + 0.55, cy_ - 0.45, cy_ + 0.45, PARAPET + 1.6, PARAPET + 1.72, "stone")
            for ox in (-0.18, 0.18):
                cyl(cx_ + ox, cy_, PARAPET + 1.72, PARAPET + 2.15, 0.12, "terracotta", seg=10, r2=0.1)
        if bulkhead:
            bx_, by_ = bulkhead
            box(bx_ - 1.3, bx_ + 1.3, by_ - 1.2, by_ + 1.2, ROOF, ROOF + 2.6, "brick")
            box(bx_ - 1.45, bx_ + 1.45, by_ - 1.35, by_ + 1.35, ROOF + 2.6, ROOF + 2.72, "stone")
            box(bx_ - 0.5, bx_ + 0.5, by_ - 1.24, by_ - 1.2, ROOF + 0.06, ROOF + 2.15, "wood")
            cyl(bx_, by_ - 1.3, ROOF + 2.2, ROOF + 2.3, 0.06, "lamp", seg=10)
        for vx, vy in vents:
            cyl(vx, vy, ROOF, ROOF + 0.9, 0.16, "iron", seg=12)
            cyl(vx, vy, ROOF + 0.9, ROOF + 1.12, 0.3, "iron", seg=12, r2=0.05)
        for sx_, sy_ in skylights:
            box(sx_ - 0.8, sx_ + 0.8, sy_ - 0.6, sy_ + 0.6, ROOF, ROOF + 0.4, "iron")
            with xf(T(sx_, sy_, ROOF + 0.4)):
                cyl(0, 0, 0, 0.5, 0.95, "prism", seg=4, r2=0.05, rot=RZ(45), smooth=False)


def base_grime():
    decal(-HX, HX, 0.0, 0.6, -0.25, "stain", flip=True)


# =========================================================================== build helpers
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
# Room images: file, width to ship at, and whether it is a sheet of 3 portrait panels.
ROOMS = {
    "apts_low": dict(file="gunsmith_interior_apartments.png", width=1152, panels=3),  # upper floors, seen from below
    "apts_eye": dict(file="delancey_apartments_eye.png", width=1152, panels=3),  # ground floor, eye level
    "upper2": dict(file="delancey_upper_rooms.png", width=1152, panels=3),  # office / hotel room / apartment, from below
    "shop": dict(file="gunsmith_interior_shop.png", width=1024, panels=1),
    "pawn": dict(file="delancey_pawnshop.png", width=1024, panels=1),
    "bar": dict(file="delancey_bar.png", width=1024, panels=1),
    "hotel_lobby": dict(file="delancey_hotel_lobby.png", width=1024, panels=1),
    "office_lobby": dict(file="delancey_office_lobby.png", width=1024, panels=1),
}
MISSING = []  # room images that were not found (reported by the texture check)


def load_room(key):
    spec = ROOMS[key]
    path = os.path.join(IMG_DIR, spec["file"])
    if not os.path.exists(path):
        MISSING.append(spec["file"])
        return make_image("room_" + key, rgba(np.ones((64, 64, 3)) * np.array((0.45, 0.32, 0.2))))
    img = bpy.data.images.load(path)
    img.scale(spec["width"], int(spec["width"] * img.size[1] / img.size[0]))
    img.name = "room_" + key
    img.pack()
    return img


def make_windows():
    """One quad per window just outside its wall; the game swaps its material for the fake-interior shader."""
    mats, out = {}, []
    for i, w in enumerate(WINDOWS):
        room = w["room"]
        if room not in mats:
            mats[room] = material(f"Interior_{room}", image=load_room(room), rough=0.1)
        a0, a1, z0, z1, off = w["a0"], w["a1"], w["z0"], w["z1"], w["off"]
        # Corners left->right as seen from outside, so u runs left to right on every wall.
        if w["wall"] == "front":
            pts, n = [(a0, -off, z0), (a1, -off, z0), (a1, -off, z1), (a0, -off, z1)], Vector((0, -1, 0))
        elif w["wall"] == "back":
            pts, n = [(a1, DEPTH + off, z0), (a0, DEPTH + off, z0), (a0, DEPTH + off, z1), (a1, DEPTH + off, z1)], Vector((0, 1, 0))
        elif w["wall"] == "west":
            pts, n = [(-HX - off, a1, z0), (-HX - off, a0, z0), (-HX - off, a0, z1), (-HX - off, a1, z1)], Vector((-1, 0, 0))
        else:
            pts, n = [(HX + off, a0, z0), (HX + off, a1, z0), (HX + off, a1, z1), (HX + off, a0, z1)], Vector((1, 0, 0))
        bm = bmesh.new()
        uv = bm.loops.layers.uv.verify()
        f = bm.faces.new([bm.verts.new(p) for p in pts])
        f.normal_update()
        if f.normal.dot(n) < 0:
            f.normal_flip()
        uvs = {tuple(round(c, 5) for c in p): t for p, t in zip(pts, ((0, 0), (1, 0), (1, 1), (0, 1)))}
        for loop in f.loops:
            loop[uv].uv = uvs[tuple(round(c, 5) for c in loop.vert.co)]
        name = f"win_{i}"
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mats[room])
        ob = bpy.data.objects.new(name, me)
        ob["interior"] = 1
        ob["brightness"] = w["brightness"]
        ob["depth"] = w["depth"]
        ob["w"] = abs(a1 - a0)
        ob["h"] = abs(z1 - z0)
        ob["rect"] = list(w["rect"])
        if "curtain" in w:
            ob["curtain"] = w["curtain"]
            ob["silhouette"] = w["silhouette"]
        if w.get("blinds"):
            ob["blinds"] = w["blinds"]
        scene.collection.objects.link(ob)
        out.append(ob)
    return out


# --------------------------------------------------------------------------- baking flush detail onto low-poly walls
def wall_rects(a0, a1, z0, z1, holes):
    """Splits a wall rectangle into quads around rectangular holes (x0, x1, z0, z1)."""
    xs = sorted({a0, a1, *[h[0] for h in holes], *[h[1] for h in holes]})
    out = []
    for xa, xb in zip(xs[:-1], xs[1:]):
        cuts = sorted((h[2], h[3]) for h in holes if h[0] <= xa and xb <= h[1])
        z = z0
        for c0, c1 in cuts:
            if c0 > z:
                out.append((xa, xb, z, c0))
            z = max(z, c1)
        if z < z1:
            out.append((xa, xb, z, z1))
    return out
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


# --------------------------------------------------------------------------- texture check
# Materials that are meant to be a flat colour (metal, glow, glass, ink): everything else must carry a texture.
FLAT_OK = ("BulbOff", "Iron", "Chrome", "Brass", "GoldLeaf", "LampGlow", "BulbGlow", "Neon", "Glass", "Ink", "SignBack", "Plant", "Terracotta")


def check_textures(objs):
    """'No empty textures': every surface is textured or deliberately flat, room images exist, bakes aren't blank."""
    problems = [f"missing room image {m}" for m in sorted(set(MISSING))]
    for o in objs:
        for m in o.data.materials:
            nodes = m.node_tree.nodes if m.use_nodes else []
            has_img = any(n.type == "TEX_IMAGE" and n.image is not None for n in nodes)
            if not has_img and not m.name.startswith(FLAT_OK):
                problems.append(f"untextured material {m.name} on {o.name}")
            for n in nodes:
                if n.type == "TEX_IMAGE" and n.image is not None and n.image.name.endswith("_diffuse"):
                    px = pixels(n.image)[..., :3]
                    if px.mean() < 0.01 or px.std() < 0.005:
                        problems.append(f"baked texture {n.image.name} looks empty (mean {px.mean():.3f})")
    for p in problems:
        print("TEXTURE CHECK:", p)
    print(f"TEXTURE CHECK: {'OK' if not problems else str(len(problems)) + ' problem(s)'} ({NAME})")
    return problems


# --------------------------------------------------------------------------- build: bake, windows, export, previews
def build(preview_lights=()):
    """Bakes the front/side/back walls, adds fake-interior windows, merges by material, exports, renders previews."""
    global LAYERS
    args = [a for a in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) if not a.startswith("--")]
    out = os.path.abspath(args[0] if args else f"{NAME}.glb")
    preview_dir = os.path.abspath(args[1]) if len(args) > 1 else None
    lowpoly, raw = "--hi" not in sys.argv, "--raw" in sys.argv
    LAYERS = finish()
    if lowpoly:
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.render.bake.use_selected_to_active = True
        side = lambda wall: [s[1:] for s in STAINS if s[0] == wall]
        fw = 2048 if W <= 14 else 4096 if W > 20 else 3072
        walls = [
            bake_wall("front", wall_rects(-HX, HX, 0, ROOF, FRONT_HOLES), lambda a, z: Vector((a, 0, z)), (0, -1, 0),
                      lambda c: ((c.x + HX) / W, c.z / ROOF), (fw, 2048 if ROOF < 20 else 3072), 0.45, 1.0, side("front"),
                      (min(fw, 2048), 1024, 512)),
            bake_wall("west", [(0, DEPTH, 0, ROOF)], lambda a, z: Vector((-HX, a, z)), (-1, 0, 0),
                      lambda c: ((DEPTH - c.y) / DEPTH, c.z / ROOF), (1024, 1024), 0.2, 0.5, side("west"), (512, 512, 256)),
            bake_wall("east", [(0, DEPTH, 0, ROOF)], lambda a, z: Vector((HX, a, z)), (1, 0, 0),
                      lambda c: (c.y / DEPTH, c.z / ROOF), (1024, 1024), 0.2, 0.5, side("east"), (512, 512, 256)),
            bake_wall("back", [(-HX, HX, 0, ROOF)], lambda a, z: Vector((a, DEPTH, z)), (0, 1, 0),
                      lambda c: ((HX - c.x) / W, c.z / ROOF), (512, 512), 0.2, 0.5, [], (256, 256, 128)),
        ]
        windows = make_windows()
        for o in LAYERS["bake"] + LAYERS["hi"]:
            bpy.data.objects.remove(o, do_unlink=True)
        objs = merge_by_material(LAYERS["keep"]) + walls + windows
    else:
        objs = LAYERS["bake"] + LAYERS["keep"] + LAYERS["hi"]

    check_textures(objs)
    deselect_all()
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_extras=True,
        # --raw: lossless PNG, no Draco, for tools/blender/build-model.mjs to turn into KTX2 + Draco (the game build).
        export_image_format="AUTO" if raw else "WEBP",
        export_image_quality=80,
        export_draco_mesh_compression_enable=not raw,
        export_draco_mesh_compression_level=7,
    )
    faces = sum(len(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons) for o in objs)
    print(f"Exported {out} ({os.path.getsize(out) / 1e6:.2f} MB, ~{faces} faces, {len(objs)} objects)")
    if preview_dir:
        render_previews(preview_dir, preview_lights)


def render_previews(preview_dir, extra_lights=()):
    os.makedirs(preview_dir, exist_ok=True)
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
    for i, (lx, ly, lz, e) in enumerate([(-HX * 0.6, -4.6, 4.5, 900), (HX * 0.6, -4.6, 4.5, 900), *extra_lights]):
        l = bpy.data.objects.new(f"pl{i}", bpy.data.lights.new(f"pl{i}", "POINT"))
        l.data.energy = e
        l.data.color = (1.0, 0.75, 0.45)
        l.location = (lx, ly, lz)
        scene.collection.objects.link(l)
    gme = bpy.data.meshes.new("ground")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=60)
    bm.to_mesh(gme)
    gob = bpy.data.objects.new("ground", gme)
    gob.data.materials.append(material("asphalt", color=(0.05, 0.05, 0.06), rough=0.2))
    scene.collection.objects.link(gob)
    scene.render.resolution_x, scene.render.resolution_y = 1100, 820
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    dist = max(W, ROOF) * 1.25 + 4
    views = {
        "front": ((-W * 0.35, -dist, ROOF * 0.3), (0, 0, ROOF * 0.48), 28),
        "street": ((-HX * 0.5, -6.0, 1.7), (HX * 0.1, 0, 2.6), 24),
        "roof": ((-W * 1.1, -W * 0.8, ROOF + W), (0, DEPTH / 2, ROOF), 30),
        "side": ((-HX - 8.0, -7.0, ROOF * 0.4), (-HX, DEPTH / 2, ROOF * 0.5), 24),
    }
    for name, (loc, look, lens) in views.items():
        cam = bpy.data.objects.new("cam_" + name, bpy.data.cameras.new("cam_" + name))
        cam.location = loc
        cam.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        scene.collection.objects.link(cam)
        scene.camera = cam
        scene.render.filepath = os.path.join(preview_dir, f"{NAME}_{name}.png")
        bpy.ops.render.render(write_still=True)
    print(f"Previews in {preview_dir}")
