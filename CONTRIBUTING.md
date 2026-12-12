# Contributing to Contour

Edit `contour/mods/d2-studio/`. It is the canonical implementation. The layout package contains a byte-identical copy so that either gallery folder installs independently without symlinks, downloads or build steps. Run `bash tools/sync.sh` after editing it. The layout JSON and its preview live in `contour-layout/layouts/`.

## Checks

Use Node 24, D2 0.10.1 and Apple Command Line Tools. From the repository root:

```sh
bash tools/sync.sh
bash tools/check.sh
herdr-app check contour/mods/d2-studio
```

The check script runs the model and recovery tests, validates and renders portable examples, checks both gallery packages, and exercises the icon pipeline and exclusive file moves in a disposable home on macOS. CI runs those checks without a desktop session. Native interaction still needs Herdr.

Before a release, install each package in an empty `HERDR_APP_HOME` with `bash install.sh` or `bash install.sh --layout`. Open the example files, switch Canvas → Split → Canvas, move a label and undo, rename a draft, save and reopen. Check both themes and compact widths. Confirm existing files cannot be overwritten by a rename. Switch to `herdr-contour`, resize the terminal/canvas divider, then switch back. Keep user tabs, private drawings, machine paths and terminal history out of gallery media.

Report the Herdr and D2 versions, expected and actual behavior, and a small non-sensitive D2 reproduction. Include before/after screenshots for visual changes. Keep the two recipes current. Contribute only assets you have rights to distribute and retain all notices.
