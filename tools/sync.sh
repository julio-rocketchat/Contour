#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Package the same offline design resources for CLI users without a skill.
mkdir -p contour/mods/d2-studio/agent-design
rsync -a --delete --exclude '.DS_Store' skills/contour/{design,references} contour/mods/d2-studio/agent-design/
# Mirror the complete mod. Never touch an installed copy.
rsync -a --delete --exclude '.DS_Store' --exclude '__pycache__' --exclude 'gpui-kit.d.ts' --exclude 'jsconfig.json' contour/mods/d2-studio/ contour-layout/mods/d2-studio/
cp contour-layout/preview.png contour-layout/layouts/herdr-contour.png
