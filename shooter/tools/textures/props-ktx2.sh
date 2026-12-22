#!/usr/bin/env bash
# Spec 0056 M1: the Hunyuan props' baked albedo from JPEG to KTX2, keeping Draco. ETC1S for the albedo (~0.7 MB on the
# GPU, not 5.6 MB), UASTC only for a prop named in LETTERING below.
# Idempotent: a GLB already on KTX2 is skipped. Needs KTX-Software (toktx). Run from shooter:
#   bash tools/textures/props-ktx2.sh [glb ...]     (no arguments: every prop below)
# Left on JPEG, on purpose: the diner's and the bakery's models (whitlock/prop_dn_*, prop_bk_*), which
# whitlock-diner.ts paints into one canvas atlas at load (a compressed texture can't be drawn to a canvas); the cars
# and the dogs (their loaders, map/cars.ts and street-dogs.ts, have no KTX2 loader yet).
set -euo pipefail
export PATH="$PATH:/c/Program Files/KTX-Software/bin"
TMP="${TMPDIR:-/tmp}/props-ktx2"
mkdir -p "$TMP"
# UASTC (for lettering) came out 0.8-1.1 MB a prop, 4x over the 200-300 KB rule; at a 1024² bake no dial or key is
# sharp enough to need it, so every prop is ETC1S. Name a prop here to give it UASTC anyway.
LETTERING=""
if [ $# -gt 0 ]; then LIST=("$@"); else
  LIST=(public/models/hy/apartment/*.glb public/models/hy/bar/*.glb public/models/hy/office/*.glb \
        public/models/hy/whitlock/prop_wl_*.glb public/models/hy/dock/truck_*.glb)
fi
for f in "${LIST[@]}"; do
  info=$(npx gltf-transform inspect "$f" --format csv 2>/dev/null || true)
  if echo "$info" | grep -q "image/ktx2"; then echo "skip (ktx2) $f"; continue; fi
  if ! echo "$info" | grep -qE "image/(jpeg|png)"; then echo "skip (no texture) $f"; continue; fi
  n=$(basename "$f" .glb)
  before=$(du -k "$f" | cut -f1)
  if [[ " $LETTERING " == *" $n "* ]]; then
    npx gltf-transform uastc "$f" "$TMP/$n.k.glb" --level 2 --rdo --rdo-lambda 2 --zstd 18 >/dev/null 2>&1
    mode=uastc
  else
    npx gltf-transform etc1s "$f" "$TMP/$n.k.glb" --quality 200 >/dev/null 2>&1
    mode=etc1s
  fi
  npx gltf-transform draco "$TMP/$n.k.glb" "$TMP/$n.d.glb" >/dev/null 2>&1
  mv "$TMP/$n.d.glb" "$f"
  rm -f "$TMP/$n.k.glb"
  echo "$mode $f ${before} KB -> $(du -k "$f" | cut -f1) KB"
done
