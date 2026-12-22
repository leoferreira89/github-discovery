"""
Split a vehicle turnaround sheet (front, side with the nose to the right, rear, in one row on a plain backdrop) into
three square views for Hunyuan3D-2mv: images/hunyuan/<name>_front.png, _left.png, _back.png.
The side view is mirrored: Hunyuan's "left" view faces left.

    python tools/blender/crop_car_sheet.py sheet.png <name>      (any Python with Pillow and numpy)
"""

import os
import sys

import numpy as np
from PIL import Image, ImageFilter, ImageOps

src, name = sys.argv[1:3]
# FACING_LEFT=1: the sheet's side view faces left (the picture is turned the other way round).
FACING_LEFT = os.environ.get("FACING_LEFT") == "1"
GAP = float(sys.argv[3]) if len(sys.argv) > 3 else 0.02  # merge gaps narrower than this share of the width
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images", "hunyuan")
im = Image.open(src).convert("RGB")
a = np.asarray(im, np.float32) / 255
H, W, _ = a.shape
# The backdrop: a soft grey gradient, taken per row from both margins.
bg = np.median(np.concatenate([a[:, :12], a[:, -12:]], 1), 1, keepdims=True)
fg = np.abs(a - bg).sum(-1) > 0.09
# A drawn ground line under the views (rows dark nearly all the way across) is not part of any of them.
fg[fg.mean(1) > 0.97] = False
cols = fg.sum(0) > 3
runs, start = [], None
for x, c in enumerate(list(cols) + [False]):
    if c and start is None:
        start = x
    elif not c and start is not None:
        if x - start > W * 0.05:
            runs.append((start, x))
        start = None
# Merge gaps narrower than 2% of the width (a mirror, a bumper corner).
merged = []
for r in runs:
    if merged and r[0] - merged[-1][1] < W * GAP:
        merged[-1] = (merged[-1][0], r[1])
    else:
        merged.append(r)
merged = sorted(sorted(merged, key=lambda r: r[1] - r[0])[-3:])
if len(merged) != 3:
    sys.exit(f"could not find three views: {merged}")
os.makedirs(OUT, exist_ok=True)
fill = tuple(int(v * 255) for v in np.median(bg, (0, 1)))
for (x0, x1), view in zip(merged, ("front", "left", "back")):
    rows = np.where(fg[:, x0:x1].sum(1) > 2)[0]
    y0, y1 = rows[0], rows[-1] + 1
    crop = im.crop((x0, y0, x1, y1))
    # Tight cut-out for car_painted.py to project onto the model: alpha is the car, holes (pale chrome,
    # white paint) filled where a pixel lies inside both its row's and its column's span, edges eroded.
    m = fg[y0:y1, x0:x1]
    rows_span = np.maximum.accumulate(m, 1) & np.maximum.accumulate(m[:, ::-1], 1)[:, ::-1]
    cols_span = np.maximum.accumulate(m, 0) & np.maximum.accumulate(m[::-1], 0)[::-1]
    alpha = Image.fromarray(((m | (rows_span & cols_span)) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5))
    cut = crop.copy()
    cut.putalpha(alpha)
    # OTHER_SIDE=1: a sheet of the car's far side (its side view nose to the left, lettering that reads): only that
    # cut-out, unmirrored, for car_painted.py to put on that side (<name>_proj_other.png).
    if os.environ.get("OTHER_SIDE") == "1":
        if view == "left":
            cut.save(os.path.join(OUT, f"{name}_proj_other.png"))
            print("other side", (x0, y0, x1, y1))
        continue
    if view == "left" and FACING_LEFT:
        cut = ImageOps.mirror(cut)
    cut.save(os.path.join(OUT, f"{name}_proj_{view}.png"))
    if view == "left" and not FACING_LEFT:
        crop = ImageOps.mirror(crop)
    side = int(max(crop.size) * 1.15)
    sq = Image.new("RGB", (side, side), fill)
    sq.paste(crop, ((side - crop.width) // 2, (side - crop.height) // 2))
    sq.resize((1024, 1024), Image.LANCZOS).save(os.path.join(OUT, f"{name}_{view}.png"))
    print(view, (x0, y0, x1, y1))
