#!/usr/bin/env bash
# The 1940s fleet (2026-12-21, specs 0010 and 0055): ChatGPT turnaround sheets (images/cars/<kind>_sheet.png: front,
# side with the nose to the right, rear; cut by crop_car_sheet.py into images/hunyuan/car_<kind>_*.png) → Hunyuan3D-2mv
# shape → cleaned (prop_shape.py) → Hunyuan3D-2.1 paint → stretched to the real size with the sheet's side and rear
# projected on (car_painted.py) → public/models/hy/car_<kind>.glb (1024² JPEG, Draco).
# Each step skips what is already done. The two GPU steps take the machine's GPU lock, and give it back even if they fail.
#   usage: bash tools/blender/cars40.sh [cut|shape|paint|bake] [kind ...]
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W)  # C:/..., which Blender reads in a kind:path argument too (MSYS converts only bare paths)
BLENDER="C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"
HY="$ROOT/tools/blender/images/hunyuan"
OUT="$ROOT/public/models/hy"
PREV="$ROOT/tools/blender/images/cars/preview"
mkdir -p "$OUT" "$PREV"
LOCK="$ROOT/../.gpu.lock"
lock() { until mkdir "$LOCK" 2>/dev/null; do echo "(GPU busy, waiting)"; sleep 60; done; trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT; }
unlock() { rmdir "$LOCK" 2>/dev/null || true; trap - EXIT; }
STEP=$1
shift || true
# kind: length width height (metres), bumper to bumper, mirror to mirror, tyre to roof (lamp, sign) as the sheet has
# them (its views' pixels), the height 5% under (ChatGPT draws them tall: a late-40s sedan stands about 1.75 m).
declare -A SIZE=(
  [sedan40]="5.2 1.93 1.75" [coupe40]="5.1 1.94 1.72" [taxi40]="5.2 1.93 1.88" [police40]="5.2 1.97 2.08"
  [van40]="5.3 1.97 1.91" [truck40]="5.2 1.9 1.97"
)
KINDS=("$@")
[ ${#KINDS[@]} -eq 0 ] && KINDS=(sedan40 coupe40 taxi40 police40 van40 truck40)
NAMES=()
for k in "${KINDS[@]}"; do NAMES+=("car_$k"); done

if [ "$STEP" = cut ]; then
  for k in "${KINDS[@]}"; do
    ../hunyuan3d/.venv/Scripts/python.exe -I tools/blender/crop_car_sheet.py "tools/blender/images/cars/${k}_sheet.png" "car_$k" "${GAP:-0.01}"
  done
fi
if [ "$STEP" = shape ]; then
  lock
  (cd ../hunyuan3d && .venv/Scripts/python.exe gen_thugs.py "$(cd "$HY" && pwd -W)" "${NAMES[@]}" 2>&1 | grep -E "done|skip|Error" || true)
  unlock
  for p in "${NAMES[@]}"; do
    [ -f "$HY/${p}_shape.glb" ] && continue
    "$BLENDER" -b --factory-startup -P tools/blender/prop_shape.py -- "$HY/${p}_shape_raw.glb" "$HY/${p}_shape.glb" "$PREV/${p}_clay.png" 2>&1 | grep -E "FACES|Error" || true
  done
fi
if [ "$STEP" = paint ]; then
  todo=()
  for p in "${NAMES[@]}"; do [ -f "$HY/${p}_painted/mesh.obj" ] || todo+=("$p"); done
  if [ ${#todo[@]} -gt 0 ]; then
    lock
    (cd ../hunyuan3d21 && .venv/Scripts/python.exe paint_thugs.py "$(cd "$HY" && pwd -W)" "${todo[@]}" --light 2>&1 | grep -E "painted|done|Error|Traceback" || true)
    unlock
  fi
fi
if [ "$STEP" = bake ]; then
  for k in "${KINDS[@]}"; do
    p="car_$k"
    read -r l w h <<<"${SIZE[$k]}"
    CAR_FACES=12000 "$BLENDER" -b --factory-startup -P tools/blender/car_painted.py -- "$p" "$l" "$w" "$h" "$HY/${p}_baked.glb" "$PREV" 2>&1 | grep -E "CAR|projected|Error" || true
    npx gltf-transform resize "$HY/${p}_baked.glb" "$HY/${p}_r.glb" --width 1024 --height 1024 >/dev/null
    npx gltf-transform jpeg "$HY/${p}_r.glb" "$HY/${p}_j.glb" --formats "*" >/dev/null
    npx gltf-transform draco "$HY/${p}_j.glb" "$OUT/$p.glb" >/dev/null
    rm -f "$HY/${p}_r.glb" "$HY/${p}_j.glb"
    echo "$p $(du -k "$OUT/$p.glb" | cut -f1) KB"
  done
fi
# Linden Avenue's four (map 3: the sedan, the coupe, the bakery's van, the prowl car), each cut by car_painted.py to its
# share of the Whitlock's triangle budget (whitlock-cars.ts LINDEN_TRIS: the prowl car, by the cordon, gets the most),
# then on one 2048² atlas (linden_cars.py) → public/models/hy/linden_cars.glb.
if [ "$STEP" = linden ]; then
  declare -A LOD=([sedan40]=1500 [coupe40]=1500 [van40]=1500 [police40]=2100)
  args=()
  for k in sedan40 coupe40 van40 police40; do
    p="car_$k"
    read -r l w h <<<"${SIZE[$k]}"
    CAR_FACES=${LOD[$k]} "$BLENDER" -b --factory-startup -P tools/blender/car_painted.py -- "$p" "$l" "$w" "$h" "$HY/${p}_lod.glb" 2>&1 | grep -E "CAR|Error" || true
    args+=("$k:$HY/${p}_lod.glb")
  done
  "$BLENDER" -b --factory-startup -P tools/blender/linden_cars.py -- "$HY/linden_cars_baked.glb" "${args[@]}" --preview "$PREV" 2>&1 | grep -E "LINDEN|Exported|Error" || true
  npx gltf-transform jpeg "$HY/linden_cars_baked.glb" "$HY/linden_cars_j.glb" --formats "*" --quality 85 >/dev/null
  npx gltf-transform draco "$HY/linden_cars_j.glb" "$OUT/linden_cars.glb" >/dev/null
  rm -f "$HY/linden_cars_j.glb"
  echo "linden_cars $(du -k "$OUT/linden_cars.glb" | cut -f1) KB"
  # Their near LOD, for the camera down on the avenue: the full 12k models (the bake step's), on an atlas of their own.
  "$BLENDER" -b --factory-startup -P tools/blender/linden_cars.py -- "$HY/linden_cars_near_baked.glb" \
    sedan40:"$HY/car_sedan40_baked.glb" coupe40:"$HY/car_coupe40_baked.glb" van40:"$HY/car_van40_baked.glb" \
    police40:"$HY/car_police40_baked.glb" --preview "$PREV" 2>&1 | grep -E "LINDEN|Exported|Error" || true
  npx gltf-transform jpeg "$HY/linden_cars_near_baked.glb" "$HY/linden_cars_near_j.glb" --formats "*" --quality 85 >/dev/null
  npx gltf-transform draco "$HY/linden_cars_near_j.glb" "$OUT/linden_cars_near.glb" >/dev/null
  rm -f "$HY/linden_cars_near_j.glb"
  echo "linden_cars_near $(du -k "$OUT/linden_cars_near.glb" | cut -f1) KB"
fi
