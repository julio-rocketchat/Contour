# Herdr + Contour

Keep a terminal or coding agent on the left and a native D2 diagram on the right. Switch terminal tabs without losing the drawing, drag the divider to make room, then copy portable D2 or export a picture. For Herdr Desktop on macOS, Linux and Windows.

![Herdr + Contour](preview.png)

## What you see

A 42 px draggable tab strip with platform window controls spans the top. Below it, the active terminal tab takes one third of the width and Contour two thirds. Inset the workspace 8 px vertically and 10 px horizontally, with an 8 px gap. Round the canvas corners to 10 px and give it a thin border.

- The workspace starts with the six-line Terrain Graphite mark, Contour title, Continue editing, Blank canvas, Open D2 and Drafts. Local drafts, recent files and a responsive gallery of nine templates sit below. Cards use little drawings of the actual graph. Long workspaces scroll.
- The 46 px editor header has the workspace mark, file menu, editable title, D2 badge, Canvas / Split / Source switcher, undo, redo, presentation, agent sharing, save state and export. The robot next to Present opens the agent panel without granting access. It stays highlighted during live sharing. Floating windows add Close. Below 820 px controls compact, below 500 px use the file menu to get home.
- The canvas is a clipped viewport with a world-aligned dotted background, shape labels, connectors and movable arrow labels. The floating tool strip sits at the bottom by default. Zoom and fit controls sit to the left; search, properties and focus controls to the right. Selection reveals handles and a contextual toolbar. An optional minimap tracks the viewport. An empty board prompts you to draw.
- The default Obsidian palette uses #101113 paper, #181A1E panels, #30333B borders, #E6E8ED text and #A4A5FF accents. Paper mode is #F7F7F5 with white panels. Use Geist at 13 px for controls and Geist Mono for code. Standard controls are 32 px high, drawing tools 38 px. Rounded surfaces and a 4 px spacing unit keep compact controls aligned.
- Source mode is a multiline editor with diagnostics. Split puts source and a white D2 preview side by side or stacks them when narrow. The preview has Dagre and ELK choices. The inspector changes with the selection. Export offers the diagram or selection, copy actions, portable D2, SVG, PNG and PDF.

## How it behaves

Switch to **herdr-contour**. The tab strip selects the terminal on the left, while the right editor stays mounted. Drag the divider to resize. Use a terminal tab here, not another Contour tab. The layout never launches an agent itself. Use the layout picker to switch back.

- Open **Open Contour as a tab** or **Open Contour** from the palette. Resume the active draft or last document, otherwise start a local draft. Click a title to rename, Enter or click away to commit, Escape to cancel. A saved file moves within its folder without replacing an existing file. Drafts are separate from disk files.
- On Windows and Linux use Ctrl instead of Cmd and Alt instead of Option. Ctrl+Y also redoes an edit.
- Use V to select, H to pan, R for rectangles, O for ellipses, D for a diamond, B for a database, A for a connector, T for text, N for a sticky note, I for images and Shift-I for the icon picker. Drag objects, handles or an arrow label. Hover for tooltips. Use Tab to cycle objects, F2 to edit a label, Cmd-Enter to apply it and Escape to leave an operation. Cmd-K opens commands and search, Cmd-I properties, Cmd-. focus mode, 1 fits the diagram and 2 fits selection. Use Cmd-Z / Shift-Cmd-Z for undo / redo.
- Drag from a round handle to lock the starting side. Drop on a dot to lock the destination side, inside a shape for automatic routing, or hold Cmd for a free endpoint. Editing labels grows shapes to fit; moving groups keeps nested objects together.
- Cmd-S saves and Shift-Cmd-S saves a copy. Canvas changes can autosave; source edits have a separate validation and save path. A changed disk file pauses autosave rather than overwriting it. Drafts can be restored or discarded. Discarding does not delete a saved file.
- Copy source retains layout. Copy portable and D2 · Auto layout remove editor positioning and routing information so standard engines can rearrange the diagram. Share the adjacent assets directory too. Use image or PDF export for the native visual. PNG supports 1×, 2× and 4× and a transparent background is optional.
- Split checks local icons with the D2 renderer, using cached copies without editing the document. Preserve compatible vectors, use a 2048 px PNG for SVGs D2 cannot import, and mark missing images in the preview only. Portable exports and agent proposals must not silently omit broken images.
- Visual exports stop if the canvas omits unsupported D2. Copy source still works. Selection exports hide unselected objects without rerouting arrows around the new empty space.
- **Check layout** in Commands reviews overlaps and routing. Compare Before and After; Apply is one undo step.
- **Live collaboration** is the only agent workflow. **Share this canvas** grants local access to the whole open document, including unsaved changes. Never enable sharing without the user's permission. **Copy agent instructions** copies the session ID and CLI guidance, not D2. Paste into an existing agent tab and add your task. Use **Stop sharing** to disconnect.
- The **Live** bar shows current CLI activity and briefly marks the last operation as **Recent**. It does not track agents between commands. Hover over **Live** for the session ID in compact panes.
- Optional CLI: Node.js 24+, no npm install. From Herdr’s home run `node mods/d2-studio/contour.mjs --help`. Use `live inspect` to read the viewport, selection and revision, then `live propose --revision ID --ops "@changes.json"` for canvas review. Do not write to a file open in the editor or approve your own proposal. `render` exports a diagram; `capture` opens an isolated Herdr window for a full screenshot.
- For design guidance without a skill, use `contour design`. Compare the checkout images from `contour design graphite` to see what validation misses. For live edits, inspect `contour live preview --revision ID --ops "@changes.json" -o candidate.png` before proposing the same changes. Use the same session throughout.

## Built from

Copy `layouts/herdr-contour.json` and `layouts/herdr-contour.png` under the same names alongside the mod. The root is a column with a shipped `terminals-bar` block and a resizable row. Its `terminal` block shows `tab: active` with `terminals-pane` headers for splits, minimum 260 px, weight 1. Its `contour` block hosts `d2-studio` directly with no file props, minimum 360 px, weight 2. Use a system-independent canvas background and border tokens. No custom key bindings. Run `herdr-app do layout.switch --name herdr-contour`.

- Install `mods/d2-studio/` as one unit. Keep this folder name: assets, helpers, commands and saved data use it. No keys file is needed. Compare existing installations before upgrading. Keep `contour-runtime` outside the mod, under Herdr’s home.
- `main.js` is a GPUI View using `gpui-kit` and `gpui-base`. Use a focus handle, native InputState fields, viewport size changes, mouse / key events, Paths and images. `chrome.js`, `workspace.js`, `document-ui.js` and `ui.js` build the native surfaces. `contour-dark.svg` and `contour-light.svg` are the marks. `design.js` defines the UI themes. `props().path` can request a particular file; `transient` skips recent-file updates. Pane and overlay props identify host surfaces.
- `model.js` parses the editable subset and patches source ranges; preserve unrelated comments, chains and unknown syntax. `scene.js` maintains identities and `geometry.js` handles camera transforms, routing, label geometry and drawing. Reuse scene geometry for export. Keep drafts, recovery tokens, preferences and recent paths in localStorage. Store temporary image and icon caches beneath the Herdr home, outside the mod.
- Use Herdr `appHome`, `readTextFile`, `writeTextFile`, `pickFiles`, `pickFolder`, `settings`, `theme`, `props`, `checking`, `nextCommand`, `exec`, `run`, `panes`, `spaces` and `closeOverlay`. Host actions include `pane.rename`, `tab.rename`, `pane.close` and `overlay.close`. Read and write the clipboard only for user copy/paste actions. Contour does not launch agents. An agent reading a shared canvas may send content to its provider.
- **External access:** local diagrams, clipboard, images, user-selected folders and ZIPs. Python passes source to D2 on stdin in the document folder and prepares local icon catalogs. macOS uses Swift for image processing, paste, export and exclusive rename. Windows and Linux use private Python helpers; Linux reads clipboard images through wl-paste or xclip. No account or network service is required for editing. D2 can process external references; use trusted source. The bundled 31 Kubernetes and 30 Lucide assets have separate notices in `icons/`.

## Watch out

- Check that `herdr-app` and `d2` are on PATH (reference versions 0.1.21 and 0.10.1). Restart Herdr after PATH changes. Use Herdr’s home for all paths: `HERDR_APP_HOME`, otherwise `XDG_CONFIG_HOME/herdr-app`, otherwise `~/.config/herdr-app`. Do not copy the recipe or screenshot into the mod.
- **macOS (Apple silicon):** install Apple Command Line Tools for `swift` and `python3`. No private runtime is needed.
- **Linux (x64 or arm64):** use glibc 2.28 or newer, Vulkan, EGL, OpenGL, Fontconfig and Liberation Sans. Install `wl-clipboard` on Wayland or `xclip` on X11 for image paste.
- **Windows (x64):** use native Windows builds of Herdr, D2 and Python, not WSL.
- **Linux and Windows:** obtain consent before downloading packages. Use Python 3.12 with `venv` and pip. After copying or updating the mod, run `python3.12 mods/d2-studio/setup_runtime.py` on Linux or `py -3.12 mods/d2-studio/setup_runtime.py` in PowerShell from Herdr’s home. This installs hash-pinned wheels into `contour-runtime`.
- Unpositioned objects start on the editor grid, not the D2 engine’s layout. Pinned coordinates need TALA in an external D2 renderer. In Split, compile a portable copy, never rewrite the document for preview. Preview pauses on external URLs and imports. Unsupported D2 features may require Source mode. Keep relative assets with their source. Imported icons should be artwork you may legally use.
- Existing mod folders may hold local customizations. Avoid simultaneously editing the same file in multiple views. Never publish drafts, user paths or caches. An empty desktop check must not open the last file or start background work.

## Done when

1. Run `herdr-app check mods/d2-studio` in the installed home. Open Contour, draw a rectangle and connect it to another. Drag an arrow label, undo, then redo.
2. Rename a draft, close and reopen, save a new .d2 file and verify that a conflicting rename preserves both files. Open Drafts and check that another unsaved diagram is still there.
3. Switch to Split, edit a label and see a successful render. Copy portable D2, validate it with `d2 validate drawing.d2` and render with both Dagre and ELK. Export SVG, PNG and PDF.
4. Open the icon library, inspect Kubernetes and Lucide artwork, and try both light and dark mode. Confirm that opening **Live collaboration** does not start sharing.
5. Check the layout preview, drag the divider, switch terminal tabs and verify the drawing stays open. Switch back to the original layout.
