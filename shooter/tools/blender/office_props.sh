#!/usr/bin/env bash
# The office's furniture (spec 0027): ChatGPT reference sheets (images/office/<name>_sheet.png, cut by
# crop_car_sheet.py into images/hunyuan/prop_<name>_*.png) → Hunyuan3D-2mv shape → cleaned (prop_shape.py) →
# Hunyuan3D-2.1 paint → sized and re-projected (prop_painted.py) → public/models/hy/office/prop_<name>.glb.
# Each step skips what is already done.  usage: bash tools/blender/office_props.sh [name ...]
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd)
BLENDER="C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"
HY="$ROOT/tools/blender/images/hunyuan"
OUT="${PROP_OUT:-$ROOT/public/models/hy/office}"  # PROP_OUT: somewhere else (the bar's jukebox: public/models/hy/bar)
export PATH="$PATH:/c/Program Files/KTX-Software/bin"  # toktx, for the KTX2 albedo (spec 0056 M1)
PREV="$ROOT/tools/blender/images/office/preview"
mkdir -p "$OUT" "$PREV"
# name: depth width height (metres)
declare -A SIZE=(
  [desk]="0.9 1.7 0.78" [chair]="0.62 0.62 1.0" [armchair]="0.85 0.85 0.85" [cabinet]="0.7 0.48 1.35"
  [sofa]="0.88 2.1 0.8" [bookcase]="0.38 1.0 2.0" [safe]="0.7 0.7 1.0" [cooler]="0.4 0.4 1.35"
  [jukebox]="0.6 0.95 1.6" [stool]="0.42 0.42 0.78" [pubchair]="0.46 0.42 0.9" [round_table]="0.8 0.8 0.76" [card_table]="0.9 0.9 0.78" [booth]="0.55 1.6 1.42" [counter]="0.82 1.7 1.1" [backbar]="0.55 1.45 0.95" [taps]="0.3 0.55 0.5" [register]="0.42 0.4 0.45" [coatrack]="0.5 0.5 1.9" [cigmachine]="0.45 0.7 1.6"
  [jack]="0.62 0.2 0.42" [podengo]="0.85 0.24 0.74"
  [typewriter]="0.36 0.45 0.24" [telephone]="0.24 0.2 0.15" [lamp]="0.2 0.32 0.4" [radiator]="0.22 1.1 0.68"
)
NAMES=("$@")
[ ${#NAMES[@]} -eq 0 ] && NAMES=(desk chair armchair cabinet sofa bookcase safe cooler typewriter telephone lamp radiator)
PROPS=()
for n in "${NAMES[@]}"; do PROPS+=("prop_$n"); done

echo "== shape"
(cd ../hunyuan3d && .venv/Scripts/python.exe gen_thugs.py "$(cd "$HY" && pwd -W)" "${PROPS[@]}" 2>&1 | grep -E "done|skip|Error" || true)
echo "== clean"
for p in "${PROPS[@]}"; do
  [ -f "$HY/${p}_shape.glb" ] && continue
  "$BLENDER" -b --factory-startup -P tools/blender/prop_shape.py -- "$HY/${p}_shape_raw.glb" "$HY/${p}_shape.glb" "$PREV/${p}_clay.png" 2>&1 | grep -E "FACES|Error" || true
done
echo "== paint"
todo=()
for p in "${PROPS[@]}"; do [ -f "$HY/${p}_painted/mesh.obj" ] || todo+=("$p"); done
if [ ${#todo[@]} -gt 0 ]; then
  (cd ../hunyuan3d21 && .venv/Scripts/python.exe paint_thugs.py "$(cd "$HY" && pwd -W)" "${todo[@]}" --light 2>&1 | grep -E "done|Error|Traceback" || true)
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
