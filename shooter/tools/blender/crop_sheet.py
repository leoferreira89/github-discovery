"""
Split a character turnaround sheet (front, side, back side by side on a plain backdrop) into three square views for
Hunyuan3D-2mv: images/hunyuan/<name>_front.png, _left.png, _back.png.

    blender -b --factory-startup -P tools/blender/crop_sheet.py -- sheet.png <name>

The figures are found as runs of foreground columns; the three widest runs, left to right, are front, side and back.
A ground line under the feet (common in generated sheets) is removed first.
"""

import os
import sys

import bpy
import numpy as np

src, name = sys.argv[sys.argv.index("--") + 1 :][:2]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images", "hunyuan")
im = bpy.data.images.load(os.path.abspath(src))
W, H = im.size
a = np.array(im.pixels[:], np.float32).reshape(H, W, 4)[::-1].copy()  # rows top-down
a[..., 3] = 1
bg = np.median(np.concatenate([a[4:30, 4:30], a[4:30, -30:-4]]).reshape(-1, 4), 0)
# The backdrop is a soft gradient: model it per row and per column (medians, the figures cover little of either).
rgb = a[..., :3]
greyish = (np.abs(rgb - bg[:3]).sum(-1) < 0.12) & (np.ptp(rgb, -1) < 0.04)  # backdrop candidates
rowbg = np.empty((H, 1, 3), np.float32)
for r in range(H):
    pix = rgb[r][greyish[r]]
    rowbg[r, 0] = np.median(pix, 0) if len(pix) > 20 else np.nan
ok = ~np.isnan(rowbg[:, 0, 0])
for ch in range(3):
    rowbg[:, 0, ch] = np.interp(np.arange(H), np.nonzero(ok)[0], rowbg[ok, 0, ch])
diff = np.abs(rgb - rowbg).sum(-1)
fg = diff > 0.1
# speckle: keep pixels with most of their 5x5 neighbourhood set
k = np.pad(np.pad(fg, 2).astype(np.int32).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
box = k[5:, 5:] - k[:-5, 5:] - k[5:, :-5] + k[:-5, :-5]
fg = fg & (box >= 13)
# Thin horizontal lines that span most of the width are a ground line, not the figure.
rows = fg.mean(1)
for r in np.nonzero(rows > 0.5)[0]:
    if r < H * 0.85:
        continue
    a[r] = bg
    fg[r] = False
count = fg.sum(0)
# Bodies: columns where the figure is tall (legs and torso), as three runs; arms are thin and do not count.
dense = count > H * 0.3
runs, start = [], None
for x, c in enumerate(list(dense) + [False]):
    if c and start is None:
        start = x
    elif not c and start is not None:
        runs.append((start, x))
        start = None
merged = []
for r in runs:
    if merged and r[0] - merged[-1][1] < 40:  # the gap between two legs
        merged[-1] = (merged[-1][0], r[1])
    else:
        merged.append(r)
bodies = sorted(sorted(merged, key=lambda r: r[1] - r[0])[-3:])
print("bodies", merged, "chosen", bodies)
if len(bodies) < 3:
    raise SystemExit("could not find three figures")
# Cuts between figures: the emptiest column between two bodies (ties -> the middle of the empty stretch).
cuts = [0]
for (a0, a1), (b0, b1) in zip(bodies[:-1], bodies[1:]):
    seg = count[a1:b0]
    lo = seg.min()
    xs = np.nonzero(seg == lo)[0]
    cuts.append(a1 + int(np.median(xs)))
cuts.append(W)
print("cuts", cuts, "min counts", [int(count[c]) for c in cuts[1:-1]])
for view, x0, x1 in zip(("front", "left", "back"), cuts[:-1], cuts[1:]):
    xs = np.nonzero(count[x0:x1] > 2)[0]
    x0, x1 = x0 + xs.min(), x0 + xs.max() + 1
    ys = np.nonzero(fg[:, x0:x1].any(1))[0]
    y0, y1 = max(0, ys.min() - 12), min(H, ys.max() + 12)
    c = a[y0:y1, x0:x1]
    h, w = c.shape[:2]
    s = int(max(h, w) * 1.08)
    out = np.tile(bg, (s, s, 1)).astype(np.float32)
    oy, ox = (s - h) // 2, (s - w) // 2
    out[oy : oy + h, ox : ox + w] = c
    img = bpy.data.images.new(view, s, s, alpha=True)
    img.pixels.foreach_set(out[::-1].ravel())
    img.filepath_raw = os.path.join(OUT, f"{name}_{view}.png")
    img.file_format = "PNG"
    img.save()
    print("SAVED", view, s, (x0, y0, x1, y1))
