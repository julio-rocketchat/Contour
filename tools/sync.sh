#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Only this generated mirror is replaced. Never touch an installed mod.
rsync -a --delete --exclude '.DS_Store' --exclude '__pycache__' --exclude 'gpui-kit.d.ts' --exclude 'jsconfig.json' contour/mods/d2-studio/ contour-layout/mods/d2-studio/
cp contour-layout/preview.png contour-layout/layouts/herdr-contour.png
