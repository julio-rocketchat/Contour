<h1 align="center">
  <img src="assets/contour.svg" width="400" alt="Contour">
</h1>

<p align="center"><strong>Draw in Herdr. Share editable D2.</strong></p>

Move a service, drag an arrow label or change a line of source. Contour is a native canvas for [Herdr](https://herdr.dev/) on macOS, Linux and Windows. Your diagram is a text file you can diff, review and render outside the app.

[Install](#install) · [Try an example](examples/delivery.d2) · [Watch the short tour](assets/tour.webp) · [See the layout](contour-layout/preview.png) · [Contribute](CONTRIBUTING.md)

<h3 align="center">Rocket.Chat — Obsidian</h3>

![Example Rocket.Chat deployment: Cloudflare proxies HTTPS and secure WebSockets (WSS) between web, desktop and Android clients and the Rocket.Chat server.](assets/rocket-chat-obsidian.png)

<h3 align="center">GitOps — Paper</h3>

![GitHub Actions publishing to Docker Hub and updating the configuration that Argo CD deploys to Kubernetes](assets/gitops-paper.png)

<h3 align="center">Observability — Midnight</h3>

![OpenTelemetry routing metrics, logs and traces to Prometheus, Loki and Tempo for Grafana to query](assets/observability-midnight.png)

## Install

Install [Herdr Desktop](https://herdr.dev/download/) and [D2](https://d2lang.com/tour/install/). Make sure `herdr-app` and `d2` are on PATH, then restart Herdr. No Node installation or API key is needed to draw.

| Desktop | Requirements |
| --- | --- |
| macOS, Apple silicon | Apple Command Line Tools (`xcode-select --install`); `brew install d2` if needed. No extra Python packages. |
| Linux, x64 or arm64 | Python 3.12 with `venv`, Liberation Sans, and `wl-clipboard` on Wayland or `xclip` on X11 for image paste. Use glibc with Vulkan, EGL, OpenGL and Fontconfig (`libegl1 libgl1 libfontconfig1` on Ubuntu). |
| Windows, x64 | Native Herdr, Python 3.12 x64 and D2 for Windows. Run the installer in PowerShell, not inside WSL. |

On Linux and Windows, setup downloads [pinned wheels](contour/mods/d2-studio/requirements.txt) into `contour-runtime` under Herdr’s home. It does not change your system Python. When copying the gallery folder yourself, run `mods/d2-studio/setup_runtime.py` once with Python 3.12.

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
# macOS or Linux
bash install.sh
# Windows (PowerShell)
py -3.12 install.py
```

Append `--layout` to the install command to add the terminal layout.

For the layout run `herdr-app do layout.switch --name herdr-contour`. Use the layout picker to switch back. To update, save your work, close Contour, switch away from the layout and back up your installed mod and layout files outside Herdr’s home before installing a newer checkout. To remove, move `mods/d2-studio/` and, if installed, `layouts/herdr-contour.json` and `layouts/herdr-contour.png` out of Herdr’s home. Keep your data directory, drawings and associated assets.

</details>

## Draw, review, share

1. Click the Terrain mark to choose a template or open [an example](examples/). Click the title to rename. Drafts are local; press **⌘S** (macOS) or **Ctrl+S** (Linux and Windows) to create a file. Canvas edits to a saved file can autosave, so work on a copy when experimenting.
2. Press **R** for a box, **A** for a connector, **V** to select. Drag an arrow label to position it. **⌘K** or **Ctrl+K** finds actions and objects. **Split** shows source beside a D2-rendered preview.
3. Choose **Export → Copy source** for the editable original, including canvas positions and editor comments. To use stock Dagre or ELK, choose **Copy portable** or **D2 · Auto layout**. These drop editor positioning and route hints; the layout may change. Pinned D2 coordinates require TALA for external rendering. Include adjacent image assets when sharing a file.
4. Export SVG, PNG or PDF for a fixed visual. To ask an installed agent for feedback, review the exact D2 snapshot before sending it to a new tab.

![Source and rendered preview in Contour](assets/split.png)

Contour isn’t a full visual editor for every D2 construct. Use source mode for unsupported syntax. Live preview pauses for external URLs and imports. Open only trusted files: D2 can process imports and local file references.

## Local data and permissions

Diagrams, local drafts, preferences, recent paths and image caches stay on your machine unless you share them. Contour reads and writes files, reads pasted images, uses the clipboard and runs D2 and local Python helpers. On macOS, image handling, export and file moves use Swift. The mod does not need a hosted service. Sending a snapshot to an agent is optional; that agent’s settings determine where the text goes. [Recipe and runtime details](contour/RECIPE.md).

## License

[MIT](LICENSE) for Contour code and original artwork. The 61 bundled Kubernetes and Lucide icons have [separate licenses and notices](contour/mods/d2-studio/icons/ATTRIBUTION.txt). Import other icon packs locally from folders or ZIPs when you have permission to use them. Herdr and D2 are separate projects.
