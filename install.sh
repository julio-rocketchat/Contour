#!/bin/bash
# Install into Herdr's home, never into its user data or existing mod folders.
set -euo pipefail
cd "$(dirname "$0")"
case "$*" in
  '') package=contour ;;
  --layout) package=contour-layout ;;
  *) echo 'Usage: bash install.sh [--layout]' >&2; exit 2 ;;
esac
fail() { echo "Contour: $*" >&2; exit 1; }
[[ $(uname -s) == Darwin ]] || fail 'The native image and file helpers require macOS.'
command -v herdr-app >/dev/null || fail 'Install Herdr and add herdr-app to PATH.'
command -v d2 >/dev/null || fail 'Install the D2 CLI (brew install d2) and restart Herdr with d2 on PATH.'
xcrun --find swift >/dev/null && /usr/bin/python3 -V >/dev/null || fail 'Install the Apple Command Line Tools: xcode-select --install'
home=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
[[ $home == /* ]] || fail 'HERDR_APP_HOME must be an absolute path.'
mod="$home/mods/d2-studio"
layout="$home/layouts/herdr-contour"
source_mod="$package/mods/d2-studio"
reuse=false
if [[ -e $mod || -L $mod ]]; then
  [[ ! -L $mod && -d $mod ]] && diff -qr -x gpui-kit.d.ts -x jsconfig.json -x .DS_Store "$source_mod" "$mod" >/dev/null || fail "Different mod already present: $mod. No files replaced."
  reuse=true
fi
if [[ $package == contour-layout ]]; then
  for ext in json png; do
    [[ ! -e $layout.$ext && ! -L $layout.$ext ]] || fail "Already exists: $layout.$ext. No files replaced."
  done
fi
# Herdr writes its own TypeScript declarations and editor settings during
# checks. Run against a staging copy, not the checkout or a user installation.
mkdir -p "$home/mods"
stage=$(mktemp -d "$home/.contour.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
cp -R "$source_mod" "$stage/"
herdr-app check "$stage/d2-studio"
if ! $reuse; then
  rm -f "$stage/d2-studio/gpui-kit.d.ts" "$stage/d2-studio/jsconfig.json"
  # Exclusive rename: Herdr only sees a complete mod, never a partial copy.
  /usr/bin/swift "$source_mod/rename-file.swift" "$stage/d2-studio" "$mod"
fi
if [[ $package == contour-layout ]]; then
  mkdir -p "$home/layouts"
  for ext in png json; do
    (set -C; cat "$package/layouts/herdr-contour.$ext" > "$layout.$ext")
  done
  echo 'Switch when ready: herdr-app do layout.switch --name herdr-contour'
fi
echo 'In the Herdr command palette, choose Open Contour as a tab.'
