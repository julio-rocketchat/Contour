# Contributing to Contour

Edit `contour/mods/d2-studio/`. It is the canonical implementation. The layout package contains a byte-identical copy so that either gallery folder installs independently. Run `bash tools/sync.sh` after editing it. The layout JSON and its preview live in `contour-layout/layouts/`.

Edit agent guidance and examples under `skills/contour/design/` and `skills/contour/references/`. `tools/sync.sh` packages these resources in both mods under `agent-design/` for the offline CLI. Keep each `diagram.d2` with its local `icons/`. Render a fresh preview using the command in its notes and inspect it before replacing `preview.png`. Check permissions for every asset before distribution.

## Checks

Use Node 24, D2 0.10.1, Herdr Desktop 0.1.21 and the [desktop prerequisites](README.md#install). The shell scripts require Bash; `tools/sync.sh` also requires `rsync`. On Windows use Git Bash with `rsync` on PATH for these scripts, and native PowerShell for installation. From the repository root:

```sh
bash tools/sync.sh
bash tools/check.sh
herdr-app check contour/mods/d2-studio
```

The check script runs the model and recovery tests, validates and renders portable examples, checks both gallery packages, and checks the Swift helpers on macOS. Run `python3 tools/desktop_check.py` on macOS, `python3.12 tools/desktop_check.py` on Linux or `py -3.12 tools/desktop_check.py` in PowerShell to check both installers in a temporary Herdr home. On Linux and Windows this downloads the private Python runtime dependencies. Check the [wheel pins](contour/mods/d2-studio/requirements.txt) for each supported architecture when changing dependencies.

Run `python3 tools/benchmark.py` in a desktop session before a release. It opens a temporary Herdr profile with generated boards of 250, 500 and 1,000 elements (nodes plus connectors). Compare the mean and p95 on the same display and power settings. Redraw intervals measure native render callbacks, not displayed frames. Release measures pointer-up handling, including the D2 edit, not deferred autosave. Use `--strict` on a 60 Hz or faster reference machine to check the mean 60 Hz redraw and 10 ms release budgets.

If the display is asleep, `python3 tools/benchmark.py --offscreen --frames 5` forces native paints and reports only JavaScript scene construction and release times. This cannot verify FPS. Linux and Windows use the installer's private runtime in the disposable profile.

CI checks macOS on Apple silicon, Ubuntu x64 under X11 and Windows x64. It captures the actual Herdr canvas in both light and dark modes and checks the Split preview. Linux arm64 and native Wayland clipboard behavior need separate desktop checks.

Before a release, use the [installation commands](README.md#install) to try the mod and the layout in separate empty `HERDR_APP_HOME` directories. Launch Herdr from the same environment as the installer. Open the example files, switch Canvas → Split → Canvas, move a label and undo, rename a draft, save and reopen. Check both themes and compact widths. Confirm existing files cannot be overwritten by a rename. Switch to `herdr-contour`, resize the terminal/canvas divider, then switch back. Keep user tabs, private drawings, machine paths and terminal history out of gallery media.

Report the Herdr and D2 versions, expected and actual behavior, and a small non-sensitive D2 reproduction. Include before/after screenshots for visual changes. Keep the two recipes current. Contribute only assets you have rights to distribute and retain all notices.
