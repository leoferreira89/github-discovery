#!/bin/bash
# Spec 0039: builds new pedestrians one at a time, in the order given, as each one's cropped views appear
# (crop_sheet.py writes images/hunyuan/<name>_front.png): Hunyuan3D-2mv shape -> decimate to 120k faces
# (decimate.py) -> Hunyuan3D-2.1 paint (--light). Then `node tools/blender/build-pedestrians.mjs <name>` rigs them.
#
#   bash tools/blender/ped_queue.sh newsboy nurse ...
R=C:/Users/leo-msi-a16/Documents/RainFall
HY=$R/shooter/tools/blender/images/hunyuan
B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
HERE=$R/shooter/tools/blender
for n in "$@"; do
  until [ -f $HY/${n}_front.png ] && [ -f $HY/${n}_back.png ]; do sleep 20; done
  echo "== $n $(date +%T)"
  (cd $R/hunyuan3d && HF_HOME="$(pwd -W)/.hf" U2NET_HOME="$(pwd -W)/.u2net" PYTHONIOENCODING=utf-8 .venv/Scripts/python.exe -u gen_thugs.py $HY $n 2>&1 | grep -E "done|skip|Error|Traceback")
  [ -f $HY/${n}_shape.glb ] || "$B" -b --factory-startup -P $HERE/decimate.py -- $HY/${n}_shape_raw.glb $HY/${n}_shape.glb 120000 2>&1 | grep DONE
  (cd $R/hunyuan3d21 && HF_HOME="$R/hunyuan3d/.hf" PYTHONIOENCODING=utf-8 .venv/Scripts/python.exe -u paint_thugs.py $HY $n --light 2>&1 | grep -E "painted|skip|Error|Traceback")
  [ -f $HY/${n}_painted/mesh.obj ] && echo "PAINTED $n $(date +%T)" || echo "FAILED $n $(date +%T)"
done
echo QUEUE_DONE
