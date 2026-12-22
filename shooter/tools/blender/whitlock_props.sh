#!/usr/bin/env bash
# Dr. Graves's furniture at the Whitlock (spec 0055), made as the office's (spec 0027): ChatGPT reference sheets
# (images/whitlock/<name>_sheet.png, cut by crop_car_sheet.py into images/hunyuan/prop_<name>_*.png) → Hunyuan3D-2mv shape → cleaned (prop_shape.py) →
# Hunyuan3D-2.1 paint → sized and re-projected (prop_painted.py) → public/models/hy/whitlock/prop_<name>.glb.
# Each step skips what is already done.  usage: bash tools/blender/whitlock_props.sh [name ...]
# The two GPU steps take the machine's GPU lock (one CUDA job at a time), and give it back even if they fail.
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd)
BLENDER="C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"
HY="$ROOT/tools/blender/images/hunyuan"
OUT="${PROP_OUT:-$ROOT/public/models/hy/whitlock}"  # PROP_OUT: somewhere else (the bar's jukebox: public/models/hy/bar)
export PATH="$PATH:/c/Program Files/KTX-Software/bin"  # toktx, for the KTX2 albedo (spec 0056 M1)
PREV="$ROOT/tools/blender/images/whitlock/preview"
mkdir -p "$OUT" "$PREV"
LOCK="$ROOT/../.gpu.lock"
lock() { until mkdir "$LOCK" 2>/dev/null; do echo "(GPU busy, waiting)"; sleep 60; done; trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT; }
unlock() { rmdir "$LOCK" 2>/dev/null || true; trap - EXIT; }
# name: depth width height (metres)
declare -A SIZE=(
  [wl_bed]="2.05 1.5 1.25" [wl_wingback]="0.9 0.85 1.1" [wl_vanity]="0.48 1.1 1.45" [wl_dining_table]="0.9 1.3 0.76" [wl_dining_chair]="0.5 0.46 0.95"
)
NAMES=("$@")
[ ${#NAMES[@]} -eq 0 ] && NAMES=(wl_bed wl_wingback wl_vanity wl_dining_table wl_dining_chair)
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
  npx gltf-transform etc1s "$HY/${p}_r.glb" "$HY/${p}_j.glb" --quality 200 >/dev/null  # KTX2, spec 0056 M1
  npx gltf-transform draco "$HY/${p}_j.glb" "$OUT/$p.glb" >/dev/null
  rm -f "$HY/${p}_r.glb" "$HY/${p}_j.glb"
  echo "$p $(du -k "$OUT/$p.glb" | cut -f1) KB"
done
