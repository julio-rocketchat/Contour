# Contributing to Contour

Edit `contour/mods/d2-studio/`. It is the canonical implementation. The layout package contains a byte-identical copy so that either gallery folder installs independently. Run `bash tools/sync.sh` after editing it. The layout JSON and its preview live in `contour-layout/layouts/`.

## Checks

Use Node 24, D2 0.10.1, Herdr Desktop 0.1.21 and the prerequisites in the README. Use Git Bash for shell scripts on Windows. From the repository root:

```sh
bash tools/sync.sh
bash tools/check.sh
herdr-app check contour/mods/d2-studio
```

The check script runs the model and recovery tests, validates and renders portable examples, checks both gallery packages, and checks the Swift helpers on macOS. CI also exercises install conflicts, D2 input, renames, the icon pipeline and exports in a temporary Herdr home. Windows and Linux use a private Python 3.12 environment. Check the [wheel pins](contour/mods/d2-studio/requirements.txt) for each supported architecture when changing dependencies.

Before a release, install each package in an empty `HERDR_APP_HOME` with `bash install.sh` or `bash install.sh --layout`. Open the example files, switch Canvas → Split → Canvas, move a label and undo, rename a draft, save and reopen. Check both themes and compact widths. Confirm existing files cannot be overwritten by a rename. Switch to `herdr-contour`, resize the terminal/canvas divider, then switch back. Keep user tabs, private drawings, machine paths and terminal history out of gallery media.

Report the Herdr and D2 versions, expected and actual behavior, and a small non-sensitive D2 reproduction. Include before/after screenshots for visual changes. Keep the two recipes current. Contribute only assets you have rights to distribute and retain all notices.
