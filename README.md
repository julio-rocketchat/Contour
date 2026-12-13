<h1 align="center">
  <img src="assets/contour.svg" width="400" alt="Contour">
</h1>

<p align="center"><strong>A little space to think - for humans and agents</strong></p>

Contour is a native diagramming canvas for [Herdr](https://herdr.dev/) on macOS, Linux and Windows. Draw visually, edit the underlying D2, and share diagrams as plain-text files you can version, review and render anywhere.

[Install](#install) · [Try an example](examples/delivery.d2) · [Work with an agent](#work-with-an-agent) · [See the layout](contour-layout/preview.png) · [Contribute](CONTRIBUTING.md)

<h3 align="center">Rocket.Chat - Obsidian</h3>

![Example Rocket.Chat deployment: Cloudflare proxies HTTPS and secure WebSockets (WSS) between web, desktop and Android clients and the Rocket.Chat server.](assets/rocket-chat-obsidian-https-wss.png)

<h3 align="center">GitOps - Paper</h3>

![GitHub Actions publishing to Docker Hub and updating the configuration that Argo CD deploys to Kubernetes](assets/gitops-paper.png)

<h3 align="center">Observability - Midnight</h3>

![OpenTelemetry routing metrics, logs and traces to Prometheus, Loki and Tempo for Grafana to query](assets/observability-midnight.png)

## Install

Install [Herdr Desktop](https://herdr.dev/download/) and [D2](https://d2lang.com/tour/install/). Make sure `herdr-app` and `d2` are on PATH, then restart Herdr. No Node installation or API key is needed to draw.

| Desktop | Requirements |
| --- | --- |
| macOS, Apple silicon | Apple Command Line Tools (`xcode-select --install`) for `swift` and `python3`. No extra Python packages. |
| Linux, x64 or arm64 | Python 3.12 with `venv` and pip, glibc 2.28 or newer, Vulkan, EGL, OpenGL, Fontconfig and Liberation Sans. For image paste, install `wl-clipboard` on Wayland or `xclip` on X11. |
| Windows, x64 | Native Windows builds of Herdr, D2 and Python 3.12 x64 with pip. Run the installer in PowerShell, not inside WSL. |

On Linux and Windows, setup downloads [hash-pinned packages](contour/mods/d2-studio/requirements.txt) into a private `contour-runtime` folder in Herdr’s home. It does not change your system Python. On Ubuntu, the graphics libraries include `libegl1`, `libgl1` and `libfontconfig1`.

Herdr’s home defaults to `~/.config/herdr-app` (`$HOME\.config\herdr-app` in PowerShell). If you set `HERDR_APP_HOME` or `XDG_CONFIG_HOME`, use the same environment for Herdr and the installer, and adjust the guide path in the prompts below.

**Keep your layout.** Give your agent in Herdr this line:

```text
Read ~/.config/herdr-app/AGENTS.md and add this mod: https://github.com/julio-rocketchat/Contour/tree/main/contour
```

Open the command palette and choose **Open Contour as a tab** or **Open Contour** for a floating window.

**Work beside a terminal.** For a separate, resizable layout with Contour and your active terminal tab, use this instead:

```text
Read ~/.config/herdr-app/AGENTS.md and add this layout: https://github.com/julio-rocketchat/Contour/tree/main/contour-layout
```

Both packages ship the same mod. Install **one**, not two. The folder name `d2-studio` is intentional: it keeps paths, saved state and commands stable. If that folder is already in use, stop and compare versions; do not overwrite or casually rename it.

<details>
<summary>Install manually, update or remove</summary>

Review the code before running it. The installer checks dependencies and runs Herdr’s native check before installing. It respects `HERDR_APP_HOME`, refuses to replace a different mod or an existing layout, and does not change your active layout or key bindings.

```sh
git clone https://github.com/julio-rocketchat/Contour.git
cd Contour
```

Run **one** command from the table. The layout includes the mod.

| Desktop | Mod only | Mod and terminal layout |
| --- | --- | --- |
| macOS or Linux | `bash install.sh` | `bash install.sh --layout` |
| Windows (PowerShell) | `py -3.12 install.py` | `py -3.12 install.py --layout` |

If you copied the mod instead of running the installer, run `python3.12 mods/d2-studio/setup_runtime.py` on Linux or `py -3.12 mods/d2-studio/setup_runtime.py` on Windows from Herdr’s home. Repeat after copying an update. macOS skips this step.

**Switch layouts:** Run `herdr-app do layout.switch --name herdr-contour`. Use the layout picker to switch back.

**Update or remove:** Save your work, close Contour and switch away from its layout. Move `mods/d2-studio/` and, if installed, `layouts/herdr-contour.json` and `layouts/herdr-contour.png` outside Herdr’s home as a backup. Keep `data/`, your drawings and their assets. To update, run the installer from the new checkout. To uninstall on Linux or Windows, also remove Contour’s `contour-runtime/` when no other Contour installation uses it.

</details>

## Draw, review, share

1. Click the Terrain mark to choose a template or open [an example](examples/). Click the title to rename. Drafts are local; press **⌘S** (macOS) or **Ctrl+S** (Linux and Windows) to create a file. Canvas edits to a saved file can autosave, so work on a copy when experimenting.
2. Press **R** for a box, **A** for a connector, **V** to select. Drag an arrow label to position it. **⌘K** or **Ctrl+K** finds actions and objects. **Split** shows source beside a D2-rendered preview.
3. Choose **Export → Copy source** for the editable original, including canvas positions and editor comments. To use stock Dagre or ELK, choose **Copy portable** or **D2 · Auto layout**. These drop editor positioning and route hints; the layout may change. Pinned D2 coordinates require TALA for external rendering. Include adjacent image assets when sharing a file.
4. Export SVG, PNG or PDF for a fixed visual. To ask an installed agent for feedback, review the exact D2 snapshot before sending it to a new tab.

![Source and rendered preview in Contour](assets/split.png)

Contour isn’t a full visual editor for every D2 construct. Use source mode for unsupported syntax. Live preview pauses for external URLs and imports. Open only trusted files: D2 can process imports and local file references.

## Work with an agent

**On the canvas:** Open Commands (`Cmd+K` or `Ctrl+K`) and choose **Check layout** to inspect overlaps, blocked connectors and crossings. Compare the proposed routing and label changes before applying them. Contour leaves manually positioned nodes in place.

**In the terminal:** Add `--cli` to the [manual installer](#install) with Node.js 24+ on PATH. Put `~/.local/bin` on PATH (`$HOME\.local\bin` in PowerShell) or choose a launcher directory with `--bin-dir`. If you installed from the gallery, you can also run `node mods/d2-studio/contour.mjs --help` from Herdr’s home. The canvas itself doesn't require Node.

```sh
contour inspect examples/canvas/delivery.d2 --id compile
contour icons search database
contour validate examples/canvas/delivery.d2 --visual
contour render examples/canvas/delivery.d2 --theme midnight -o board.png
contour export examples/canvas/delivery.d2 --format svg -o board.svg
contour capture examples/canvas/delivery.d2 --theme paper --scale 6 -o cover.png
```

`render` and `export` use Contour’s scene geometry without a window. `capture` opens a temporary, isolated Herdr window and includes the toolbar. Scale 6 produces a 7776 × 4248 PNG. Check `nativeScale` for the actual desktop pixel density before resampling.

<details>
<summary>Edit files or propose changes to an open canvas</summary>

Save this as `changes.json`. Use the IDs from `inspect`, including the index for parallel arrows.

```json
[
  {"op":"add","id":"cache","label":"Build cache","near":"compile","icon":"security:database"},
  {"op":"connect","from":"compile","to":"cache","label":"Store"}
]
```

```sh
contour edit examples/canvas/delivery.d2 --ops "@changes.json" --preview proposal.png
contour edit examples/canvas/delivery.d2 --ops "@changes.json" -o examples/canvas/proposal.d2
```

`edit` returns proposed D2 by default. `-o` creates a new file beside the original. `--write` replaces the file; pass `--revision` from `inspect` to reject a stale edit. For an **open** document use live review instead. Icon IDs and local image paths are imported into a neighboring `.assets` directory, even for previews. Keep it with the D2. Use `--fix` instead of `--ops` for automatic route and label suggestions. `validate --visual` reports object IDs and positions, exits 2 for visual errors and treats crossings as warnings. Run `contour --help` for more operations.

For live review, choose **Share this canvas with local agents** in Commands. Leave the canvas in Canvas mode. You can invite an installed agent from **Ask a Herdr agent** using **Live canvas**, or use the CLI yourself:

```sh
contour live inspect
contour live select --id compile --fit
contour live inspect --selection
contour live render --selection -o selection.png
contour live propose --ops "@changes.json" --title "Cache build artifacts"
```

Use `--session` with the ID on the canvas if several are shared. Include `--revision` from `live inspect` when proposing changes based on an earlier inspection. **Before** and **After** show the proposal without changing the document. **Discard** cancels. **Apply** creates one undo step. Saving follows the normal canvas rules.

Live access is off by default. While enabled, local programs running as you can read the entire document, including unsaved edits, paths, viewport and selection, and propose changes. `--selection` filters results, not permissions. There is no network listener. Use **Stop sharing** to disconnect, or switch documents. For a one-time handoff, send a reviewed snapshot instead. Your chosen agent may send content to its provider.

</details>

## Local data and permissions

Diagrams, local drafts, preferences, recent paths and image caches stay on your machine unless you share them. Contour reads and writes files, reads pasted images, uses the clipboard and runs D2 and local Python helpers. On macOS, image handling, export and file moves use Swift. The mod does not need a hosted service. Sending a snapshot to an agent is optional; that agent’s settings determine where the text goes. [Recipe and runtime details](contour/RECIPE.md).

## License

[MIT](LICENSE) for Contour code and original artwork. The 61 bundled Kubernetes and Lucide icons have [separate licenses and notices](contour/mods/d2-studio/icons/ATTRIBUTION.txt). Import other icon packs locally from folders or ZIPs when you have permission to use them. Herdr and D2 are separate projects.
