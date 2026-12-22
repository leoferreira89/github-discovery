#!/usr/bin/env bash
# Dock Seven's lorries (spec 0043, 2026-12-20): ChatGPT turnaround sheets (images/dock/truck_<kind>_sheet.png, cut by
# crop_car_sheet.py into images/hunyuan/truck_<kind>_*.png, gap 0.001: the views nearly touch) → Hunyuan3D-2mv shape →
# cleaned (prop_shape.py) → Hunyuan3D-2.1 paint → stretched to the real size with the sheet's side and rear projected
# on (car_painted.py) → public/models/hy/dock/truck_<kind>.glb (1024² JPEG, Draco).
# Each step skips what is already done. The GPU steps need the machine's GPU lock (mkdir ../.gpu.lock), taken outside.
#   usage: bash tools/blender/dock_trucks.sh [shape|paint|bake] [kind ...]
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd)
BLENDER="C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"
HY="$ROOT/tools/blender/images/hunyuan"
OUT="$ROOT/public/models/hy/dock"
export PATH="$PATH:/c/Program Files/KTX-Software/bin"  # toktx, for the KTX2 albedo (spec 0056 M1)
PREV="$ROOT/tools/blender/images/dock/preview"
mkdir -p "$OUT" "$PREV"
STEP=$1
shift || true
# kind: length width height (metres), as the collision boxes in dock-layout.ts (mirrors a little wider)
declare -A SIZE=([tilt]="7.0 2.55 3.3" [stake]="7.0 2.55 3.35")
KINDS=("$@")
[ ${#KINDS[@]} -eq 0 ] && KINDS=(tilt stake)
NAMES=()
for k in "${KINDS[@]}"; do NAMES+=("truck_$k"); done

if [ "$STEP" = shape ]; then
  (cd ../hunyuan3d && .venv/Scripts/python.exe gen_thugs.py "$(cd "$HY" && pwd -W)" "${NAMES[@]}" 2>&1 | grep -E "done|skip|Error" || true)
  for p in "${NAMES[@]}"; do
    [ -f "$HY/${p}_shape.glb" ] && continue
    "$BLENDER" -b --factory-startup -P tools/blender/prop_shape.py -- "$HY/${p}_shape_raw.glb" "$HY/${p}_shape.glb" "$PREV/${p}_clay.png" 2>&1 | grep -E "FACES|Error" || true
  done
fi
if [ "$STEP" = paint ]; then
  todo=()
  for p in "${NAMES[@]}"; do [ -f "$HY/${p}_painted/mesh.obj" ] || todo+=("$p"); done
  if [ ${#todo[@]} -gt 0 ]; then
    (cd ../hunyuan3d21 && .venv/Scripts/python.exe paint_thugs.py "$(cd "$HY" && pwd -W)" "${todo[@]}" --light 2>&1 | grep -E "painted|Error|Traceback" || true)
  fi
fi
if [ "$STEP" = bake ]; then
  for k in "${KINDS[@]}"; do
    p="truck_$k"
    read -r l w h <<<"${SIZE[$k]}"
    "$BLENDER" -b --factory-startup -P tools/blender/car_painted.py -- "$p" "$l" "$w" "$h" "$HY/${p}_baked.glb" "$PREV" 2>&1 | grep -E "CAR|projected|Error" || true
    npx gltf-transform resize "$HY/${p}_baked.glb" "$HY/${p}_r.glb" --width 1024 --height 1024 >/dev/null
    npx gltf-transform etc1s "$HY/${p}_r.glb" "$HY/${p}_j.glb" --quality 200 >/dev/null  # KTX2, spec 0056 M1
    npx gltf-transform draco "$HY/${p}_j.glb" "$OUT/$p.glb" >/dev/null
    rm -f "$HY/${p}_r.glb" "$HY/${p}_j.glb"
    echo "$p $(du -k "$OUT/$p.glb" | cut -f1) KB"
  done
fi
