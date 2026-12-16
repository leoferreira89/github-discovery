#!/usr/bin/env bash
# The newest ChatGPT download -> images/bar/<name>_sheet.png -> cut into Hunyuan views (images/hunyuan/prop_<name>_*.png).
#   bash tools/blender/take_sheet.sh <name>
set -e
cd "$(dirname "$0")/../.."
F="$(ls -t ~/Downloads/*.png | head -1)"
echo "$F"
mkdir -p tools/blender/images/bar
cp "$F" "tools/blender/images/bar/$1_sheet.png"
../hunyuan3d/.venv/Scripts/python.exe -I tools/blender/crop_car_sheet.py "tools/blender/images/bar/$1_sheet.png" "prop_$1"
