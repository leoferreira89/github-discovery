#!/usr/bin/env bash
# The Linden Diner and the bakery window (spec 0055, 2026-12-21), made as the office's (spec 0027): ChatGPT sheets
# (images/whitlock/<name>_sheet.png, cut by crop_car_sheet.py into images/hunyuan/prop_<name>_*.png) → Hunyuan3D-2mv shape → cleaned (prop_shape.py) →
# Hunyuan3D-2.1 paint → sized and re-projected (prop_painted.py) → public/models/hy/whitlock/prop_<name>.glb.
# Each step skips what is already done.  usage: bash tools/blender/diner_props.sh [name ...]
# The two GPU steps take the machine's GPU lock (one CUDA job at a time), and give it back even if they fail.
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd)
BLENDER="C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"
HY="$ROOT/tools/blender/images/hunyuan"
OUT="${PROP_OUT:-$ROOT/public/models/hy/whitlock}"  # PROP_OUT: somewhere else (the bar's jukebox: public/models/hy/bar)
PREV="$ROOT/tools/blender/images/whitlock/preview"
mkdir -p "$OUT" "$PREV"
LOCK="$ROOT/../.gpu.lock"
lock() { until mkdir "$LOCK" 2>/dev/null; do echo "(GPU busy, waiting)"; sleep 60; done; trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT; }
unlock() { rmdir "$LOCK" 2>/dev/null || true; trap - EXIT; }
# name: depth width height (metres)
declare -A SIZE=(
  [dn_stool]="0.42 0.42 0.78" [dn_booth]="0.62 1.25 1.12" [dn_table]="0.72 1.05 0.76"
  [bk_basket]="0.42 0.62 0.34" [bk_cake]="0.34 0.34 0.38" [bk_pie]="0.27 0.27 0.08" [bk_pastries]="0.36 0.52 0.09" [bk_loaves]="0.30 0.62 0.18"
)
NAMES=("$@")
[ ${#NAMES[@]} -eq 0 ] && NAMES=(dn_stool dn_booth dn_table bk_basket bk_cake bk_pie bk_pastries bk_loaves)
PROPS=()
for n in "${NAMES[@]}"; do PROPS+=("prop_$n"); done

echo "== shape"
lock
(cd ../hunyuan3d && .venv/Scripts/python.exe gen_thugs.py "$(cd "$HY" && pwd -W)" "${PROPS[@]}" 2>&1 | grep -E "done|skip|Error" || true)
unlock
echo "== clean"
for p in "${PROPS[@]}"; do
  [ -f "$HY/${p}_shape.glb" ] && continue
  "$BLENDER" -b --factory-startup -P tools/blender/prop_shape.py -- "$HY/${p}_shape_raw.glb" "$HY/${p}_shape.glb" "$PREV/${p}_clay.png" 2>&1 | grep -E "FACES|Error" || true
done
echo "== paint"
todo=()
for p in "${PROPS[@]}"; do [ -f "$HY/${p}_painted/mesh.obj" ] || todo+=("$p"); done
if [ ${#todo[@]} -gt 0 ]; then
  lock
  (cd ../hunyuan3d21 && .venv/Scripts/python.exe paint_thugs.py "$(cd "$HY" && pwd -W)" "${todo[@]}" --light 2>&1 | grep -E "done|Error|Traceback" || true)
  unlock
fi
echo "== bake + ship"
for n in "${NAMES[@]}"; do
  p="prop_$n"
  [ -f "$OUT/$p.glb" ] && continue
  read -r d w h <<<"${SIZE[$n]}"
  "$BLENDER" -b --factory-startup -P tools/blender/prop_painted.py -- "$p" "$d" "$w" "$h" "$HY/${p}_baked.glb" "$PREV" 2>&1 | grep -E "PROP|projected|Error" || true
  npx gltf-transform resize "$HY/${p}_baked.glb" "$HY/${p}_r.glb" --width 1024 --height 1024 >/dev/null
  # JPEG, not KTX2 (spec 0056 M1): whitlock-diner.ts paints these into one canvas atlas at load.
  npx gltf-transform jpeg "$HY/${p}_r.glb" "$HY/${p}_j.glb" --formats "*" >/dev/null
  npx gltf-transform draco "$HY/${p}_j.glb" "$OUT/$p.glb" >/dev/null
  rm -f "$HY/${p}_r.glb" "$HY/${p}_j.glb"
  echo "$p $(du -k "$OUT/$p.glb" | cut -f1) KB"
done
