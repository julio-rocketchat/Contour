<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/contour-dark.svg">
    <img src="assets/contour-light.svg" width="360" alt="Contour">
  </picture>
</h1>

<p align="center"><strong>Draw in Herdr. Share editable D2.</strong></p>

Move a service, drag an arrow label or change a line of source. Contour is a native canvas for [Herdr](https://herdr.dev/) on macOS. Your diagram is a text file you can diff, review and render outside the app.

![Contour showing a delivery pipeline](contour/preview.png)

[Try an example](examples/delivery.d2) · [Watch the short tour](assets/tour.webp) · [See the layout](contour-layout/preview.png) · [Contribute](CONTRIBUTING.md)

## Install

Use Herdr for macOS (tested with **0.1.21**), [D2](https://d2lang.com/tour/install/) (tested with **0.10.1**) and Apple’s Command Line Tools for Swift and Python 3. No Node installation or API key is needed to draw. Install missing tools with `brew install d2` and `xcode-select --install`, then restart Herdr with `d2` on its PATH.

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

Review the code before running it. The installer checks dependencies, runs Herdr’s native check and copies only the mod and optional layout. It respects `HERDR_APP_HOME`, refuses to replace a different mod or an existing layout, and does not change your active layout or key bindings.

```sh
git clone https://github.com/julio-rocketchat/Contour.git
cd Contour
bash install.sh             # standalone
# OR: bash install.sh --layout
```

For the layout run `herdr-app do layout.switch --name herdr-contour`. Use the layout picker to switch back. To update, save your work, close Contour, switch away from the layout and back up your installed mod and layout files outside Herdr’s home before installing a newer checkout. To remove, move `mods/d2-studio/` and, if installed, `layouts/herdr-contour.json` and `layouts/herdr-contour.png` out of Herdr’s home. Keep your data directory, drawings and associated assets.

</details>

## Draw, review, share

1. Click the Terrain mark to choose a template or open [an example](examples/). Click the title to rename. Drafts are local; press **⌘S** to create a file. Canvas edits to a saved file can autosave, so work on a copy when experimenting.
2. Press **R** for a box, **A** for a connector, **V** to select. Drag an arrow label to position it. **⌘K** finds actions and objects. **Split** shows source beside a D2-rendered preview.
3. Choose **Export → Copy source** for the editable original, including canvas positions and editor comments. To use stock Dagre or ELK, choose **Copy portable** or **D2 · Auto layout**. These drop editor positioning and route hints; the layout may change. Pinned D2 coordinates require TALA for external rendering. Include adjacent image assets when sharing a file.
4. Export SVG, PNG or PDF for a fixed visual. To ask an installed agent for feedback, review the exact D2 snapshot before sending it to a new tab.

![Source and rendered preview in Contour](assets/split.png)

Contour isn’t a full visual editor for every D2 construct. Use source mode for unsupported syntax. Live preview pauses for external URLs and imports. Open only trusted files: D2 can process imports and local file references.

## Local data and permissions

Diagrams, local drafts, preferences, recent paths and image caches stay on your machine unless you share them. Contour reads and writes files, reads pasted images, uses the clipboard and runs D2, shell utilities, Python and Swift helpers locally. The mod does not need a hosted service. Sending a snapshot to an agent is optional; that agent’s settings determine where the text goes. [Recipe and runtime details](contour/RECIPE.md).

## License

[MIT](LICENSE) for Contour code and original artwork. The 61 bundled Kubernetes and Lucide icons have [separate licenses and notices](contour/mods/d2-studio/icons/ATTRIBUTION.txt). Import other icon packs locally from folders or ZIPs when you have permission to use them. Herdr and D2 are separate projects.
