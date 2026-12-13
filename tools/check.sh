#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mod=contour/mods/d2-studio
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
for name in contour contour-layout; do
  test -s "$name/RECIPE.md"
  test -s "$name/preview.png"
done
for folder in design references; do
  diff -qr -x .DS_Store "skills/contour/$folder" "$mod/agent-design/$folder"
done
diff -qr -x jsconfig.json -x gpui-kit.d.ts -x .DS_Store -x __pycache__ "$mod" contour-layout/mods/d2-studio
cmp contour-layout/preview.png contour-layout/layouts/herdr-contour.png
cmp LICENSE "$mod/LICENSE"
node -e 'for(const path of process.argv.slice(1)) JSON.parse(require("fs").readFileSync(path,"utf8"))' "$mod/mod.json" contour-layout/layouts/herdr-contour.json
node --experimental-webstorage --test "$mod"/tests/*.test.mjs
d2 validate examples/canvas/delivery.d2
for file in examples/*.d2; do
  d2 validate "$file"
  for engine in dagre elk; do
    d2 --layout="$engine" "$file" "$tmp/$engine.svg"
  done
done
if [[ $(uname -s) == Darwin ]]; then
  mkdir -p "$tmp/mods"
  cp -R "$mod" "$tmp/mods/"
  python3 "$tmp/mods/d2-studio/icon-packs.py" load "$tmp" > "$tmp/icons.json"
  node - "$tmp/icons.json" <<'NODE'
const fs = require('node:fs');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const library = read(read(process.argv[2]).indexPath);
const catalog = read('contour/mods/d2-studio/icon-catalog.json');
require('node:assert/strict').equal(library.total,catalog.packs.reduce((n,p) => n+p.icons.length,0));
NODE
  swiftc "$mod/rename-file.swift" -o "$tmp/rename"
  echo diagram > "$tmp/a.d2"; echo existing > "$tmp/b.d2"
  if "$tmp/rename" "$tmp/a.d2" "$tmp/b.d2" 2>"$tmp/reason"; then exit 1; fi
  grep -qx existing "$tmp/b.d2"
  "$tmp/rename" "$tmp/a.d2" "$tmp/Plan α.d2"
  grep -qx diagram "$tmp/Plan α.d2"
  for helper in image-assets clipboard-image render-export labels; do
    swiftc -typecheck "$mod/$helper.swift"
  done
fi
