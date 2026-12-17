"""Makes a seamless game texture from a near-tileable wallpaper (spec 0038).

    blender -b --factory-startup -P tools/blender/tile_wallpaper.py -- <src.png> <out.webp> <preview.png>

Offsets the image by half so its wrap seams cross the middle, then covers the cross with a copy shifted by one
pattern period (418 px for apt2_wallpaper.png), feathered out over plain paper. Writes a 1024 px WebP.
"""
import bpy, numpy as np, sys
args = sys.argv[sys.argv.index('--')+1:]
src, out, preview = args
P = 418
img = bpy.data.images.load(src)
w,h = img.size
a = np.array(img.pixels[:], dtype=np.float32).reshape(h,w,4)
# 1. Offset by half: the wrap seams become a cross through the middle; the edges are now interior paper.
o = np.roll(a, (h//2, w//2), axis=(0,1))
# 2. A copy shifted by one pattern period has its seams elsewhere and the same pattern under ours: blend it in
#    over a feathered band around the cross.
def berr(dy,dx):
    t=np.roll(o,(dy,dx),axis=(0,1))
    e=0
    for sl in (np.s_[h//2-60:h//2-20,:], np.s_[h//2+20:h//2+60,:], np.s_[:,w//2-60:w//2-20], np.s_[:,w//2+20:w//2+60]):
        e+=float(np.abs(t[sl][...,:3]-o[sl][...,:3]).mean())
    return e
best=(0,418,418)
s = np.roll(o, (best[1], best[2]), axis=(0,1))
def band(n, c, half):
    # Fully the shifted copy within 52 px of the cut (a whole rosebud: the source lacks the row that falls on its
    # top/bottom edge), feathered to the original over the next 40 px of plain paper and trellis.
    x = np.abs(np.arange(n, dtype=np.float32) - c + 0.5)
    t = np.clip((half + 40 - x) / 40, 0, 1)
    return t*t*(3-2*t)
bx = band(w, w//2, 52)[None,:]
by = band(h, h//2, 52)[:,None]
m = np.maximum(bx, by)[:,:,None]
r = o*(1-m) + s*m
r[:,:,3] = 1
def seam(x): return float(np.abs(x[:,0,:3]-x[:,-1,:3]).mean()), float(np.abs(x[0,:,:3]-x[-1,:,:3]).mean())
print("SEAM before", seam(a), "after", seam(r), "mid-col jump", float(np.abs(r[:,w//2,:3]-r[:,w//2-1,:3]).mean()))
res = bpy.data.images.new("wp", w, h, alpha=False)
res.pixels[:] = r.ravel()
res.scale(1024, 1024)
sc = bpy.context.scene
sc.render.image_settings.file_format = 'WEBP'
sc.render.image_settings.quality = 82
sc.render.image_settings.color_mode = 'RGB'
res.save_render(out, scene=sc)
# Preview: 2x2 tiles at half size to eyeball the seams.
pv = np.array(res.pixels[:], dtype=np.float32).reshape(1024,1024,4)
pv = np.tile(np.roll(pv,(512,512),axis=(0,1)), (2,2,1))[::2, ::2]
pimg = bpy.data.images.new("pv", 1024, 1024, alpha=False); pimg.pixels[:] = pv.ravel()
sc.render.image_settings.file_format = 'PNG'
pimg.save_render(preview, scene=sc)
print("DONE")
