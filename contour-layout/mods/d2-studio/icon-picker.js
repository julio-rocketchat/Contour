import { div, image } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { pickFolder, pickFiles } from "herdr";
import { button } from "./ui.js";
import { IconLibrary } from "./icon-library.js";

const PAGE_SIZE = 48;

function message(error) {
  return error instanceof Error ? error.message : String(error);
}

function preview(asset, size) {
  const scale = size / Math.max(asset.width || 1, asset.height || 1);
  return image(asset.thumbnailPath || asset.path).w(Math.max(1, (asset.width || 1) * scale))
    .h(Math.max(1, (asset.height || 1) * scale)).flex_none();
}

export class IconPicker {
  constructor(view) {
    this.view = view;
    this.library = new IconLibrary(view.home);
    this.active = false;
    this.searchInput = null;
    this.focus = null;
    this.searchFocused = false;
    this.loading = false;
    this.importing = false;
    this.inserting = false;
    this.removing = false;
    this.released = false;
    this.session = 0;
    this.query = "";
    this.pack = "all";
    this.category = "all";
    this.mode = "all";
    this.offset = 0;
    this.selectedId = null;
    this.inside = false;
    this.artworkVariant = "original";
    this.previewDark = false;
    this.error = "";
    this.importSummary = null;
    this.managing = false;
    this.showPackHelp = false;
    this.showFilters = false;
    this.showDetails = false;
    this.removeId = null;
  }

  open(cx, inside = false) {
    if (this.active || this.released) return;
    this.active = true;
    this.session += 1;
    this.inside = inside && this.view.canAttachLibraryIcon;
    this.artworkVariant = "original";
    this.error = "";
    this.removeId = null;
    this.managing = false;
    this.showPackHelp = false;
    this.showFilters = false;
    this.showDetails = false;
    this.focus = cx.focus_handle();
    this.searchInput = InputState.new({ placeholder: "Search icons, services, or aliases…", value: this.query });
    this.searchInput.on("focus", () => { this.searchFocused = true; this.view.textFocus = "iconSearch"; });
    this.searchInput.on("blur", () => {
      this.searchFocused = false;
      if (this.view.textFocus === "iconSearch") this.view.textFocus = null;
    });
    this.searchInput.on("change", (_event, cx) => {
      if (!this.active) return;
      this.query = this.searchInput.value();
      this.resetPage(cx);
    });
    this.searchInput.on("submit", (_event, cx) => cx.spawn(async cx => this.insert(cx)));
    this.searchInput.focus();
    if (!this.library.loaded && !this.loading) cx.spawn(async cx => this.load(cx));
    cx.notify();
  }

  close(cx) {
    if (!this.active) return;
    this.active = false;
    this.session += 1;
    this.releaseInput();
    if (this.view.mode === "source") this.view.editor.focus();
    else this.view.focus.focus();
    cx.notify();
  }

  releaseInput() {
    this.searchInput?.release();
    this.searchInput = null;
    this.focus?.release();
    this.focus = null;
    this.searchFocused = false;
    if (this.view.textFocus === "iconSearch") this.view.textFocus = null;
  }

  keyDown(event, cx) {
    if (!this.active) return false;
    // Unhandled input keys must reach native text insertion. Returning true
    // still keeps canvas shortcuts out of this modal.
    if (event.key === "escape" || event.keystroke === "escape") {
      cx.stop_propagation();
      this.close(cx);
    } else if ((event.key === "enter" || event.keystroke === "enter") && !this.searchFocused) {
      cx.stop_propagation();
      if (this.removeId) return true;
      cx.spawn(async cx => this.insert(cx));
    } else if (!this.searchFocused) cx.stop_propagation();
    return true;
  }

  async load(cx) {
    if (this.loading || this.library.loaded || this.released) return;
    this.loading = true;
    this.error = "";
    cx.notify();
    try {
      await this.library.load();
    } catch (error) {
      this.error = `Could not load the local icon library: ${message(error)}`;
    } finally {
      this.loading = false;
      if (!this.released) cx.notify();
    }
  }

  results() {
    return this.library.search({ query: this.query, pack: this.pack, category: this.category,
      mode: this.mode, offset: this.offset, limit: PAGE_SIZE });
  }

  resetPage(cx) {
    this.offset = 0;
    this.selectedId = null;
    this.removeId = null;
    cx.notify();
  }

  chooseFilter(field, value, cx) {
    this[field] = value;
    if (field === "pack") this.category = "all";
    this.resetPage(cx);
  }

  async favorite(icon, cx) {
    try {
      await this.library.toggleFavorite(icon.id);
      if (!this.released) {
        const result = this.results();
        if (!result.items.length && this.offset) this.offset = Math.max(0, this.offset - PAGE_SIZE);
      }
    } catch (error) {
      this.error = `Could not save this favorite: ${message(error)}`;
    }
    if (!this.released) cx.notify();
  }

  async insert(cx) {
    if (!this.active || this.loading || this.importing || this.inserting || this.removing || !this.library.loaded || this.removeId) return false;
    if (this.inside && !this.view.canAttachLibraryIcon) {
      this.error = "Select one regular shape before inserting an icon inside it, or choose Standalone icon.";
      cx.notify();
      return false;
    }
    const result = this.results();
    const icon = result.items.find(item => item.id === this.selectedId) || result.items[0];
    if (!icon) return false;
    const session = this.session;
    this.inserting = true;
    this.error = "";
    cx.notify();
    let inserted = false;
    try {
      inserted = await this.view.insertLibraryIcon(icon, this.chosenAsset(icon), cx, this.inside);
      if (inserted) {
        // Insertion is already committed: a preference-write failure must not
        // invite a second insert of the same icon.
        try { await this.library.recordUse(icon.id); } catch (_) { /* Diagram insertion succeeded. */ }
        if (this.active && this.session === session) this.close(cx);
      } else if (this.active && this.session === session) {
        this.error = this.view.error || "The icon could not be inserted. Try again or choose another icon.";
      }
    } catch (error) {
      if (this.active && this.session === session) this.error = `Could not insert the icon: ${message(error)}`;
    } finally {
      this.inserting = false;
      if (!this.released) cx.notify();
    }
    return inserted;
  }

  async importPack(kind, cx) {
    if (!this.active || !this.library.loaded || this.loading || this.importing || this.inserting || this.removing) return;
    this.importing = true;
    this.error = "";
    this.importSummary = null;
    cx.notify();
    try {
      let path;
      if (kind === "folder") path = await pickFolder({ prompt: "Import a local icon pack folder" });
      else path = (await pickFiles({ prompt: "Import a local icon pack ZIP", multiple: false }))?.[0];
      if (!path) return;
      if (kind === "zip" && !/\.zip$/i.test(path)) throw new Error("Choose a .zip archive, or use Import folder for an unpacked pack.");
      const result = kind === "folder" ? await this.library.importFolder(path) : await this.library.importZip(path);
      this.importSummary = { name: result.pack.name, imported: result.imported, skipped: result.skipped, warnings: result.warnings || [] };
      this.pack = result.pack.id;
      this.category = "all";
      this.mode = "all";
      this.query = "";
      this.searchInput?.set_value("");
      this.offset = 0;
      this.selectedId = null;
      this.managing = false;
      this.removeId = null;
    } catch (error) {
      this.error = error?.committed ? message(error) : `Could not import the local icon pack: ${message(error)}`;
    } finally {
      this.importing = false;
      if (!this.released) cx.notify();
    }
  }

  async removePack(cx) {
    if (!this.removeId || this.importing || this.inserting || this.removing) return;
    const pack = this.library.packs.find(item => item.id === this.removeId);
    if (!pack || pack.builtin) return;
    this.removing = true;
    this.error = "";
    cx.notify();
    try {
      await this.library.removePack(pack.id);
      if (this.pack === pack.id) { this.pack = "all"; this.category = "all"; }
      this.selectedId = null;
      this.offset = 0;
      this.removeId = null;
      this.importSummary = null;
    } catch (error) {
      this.error = `Could not remove the icon pack: ${message(error)}`;
    } finally {
      this.removing = false;
      if (!this.released) cx.notify();
    }
  }

  filterRow(label, field, choices, colors, disabled) {
    const row = h_flex().id(`icon-filter-${field}`).w_full().gap(4).items_center().overflow_x_scroll().flex_none();
    row.child(div().flex_none().w(84).text_size(12).text_color(colors.muted).child(label));
    for (const [value, title] of choices) row.child(button(`icon-${field}-${value}`, title,
      cx => this.chooseFilter(field, value, cx), colors, { selected: this[field] === value }).flex_none().disabled(disabled));
    return row;
  }

  chosenAsset(icon) {
    if (this.artworkVariant === "original" || !icon.variants?.[this.artworkVariant]) return icon.asset;
    return this.library.asset(icon, this.artworkVariant) || icon.asset;
  }

  tile(icon, colors, width, disabled, selectedId) {
    const asset = this.chosenAsset(icon);
    const selected = selectedId === icon.id;
    const favorite = this.library.isFavorite(icon.id);
    const pack = this.library.packs.find(pack => pack.id === icon.packId);
    const tile = v_flex().id(`icon-${icon.id}`).w(width).h(112).flex_none().p(6).gap(3).rounded(6)
      .border(1).border_color(selected ? colors.accent : colors.border)
      .bg(selected ? colors.selection : colors.panel).cursor_pointer().accessibility_label(`${icon.name}, ${pack?.name || icon.packId}`)
      .role("button").tooltip(`${icon.name}${pack ? ` · ${pack.name}` : ""}`)
      .hover(style => style.border_color(colors.accent))
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => {
        cx.stop_propagation();
        if (disabled) return;
        this.selectedId = icon.id;
        this.focus.focus();
        this.error = "";
        cx.notify();
      });
    // Keep original logo colors, with a neutral light plate for dark marks.
    const plate = h_flex().w_full().h(50).flex_none().items_center().justify_center().rounded(4)
      .bg(this.previewDark ? "#1F1F1F" : "#FFFFFF").child(preview(asset, 42));
    tile.child(plate).child(h_flex().w_full().gap(2).items_center()
      .child(div().flex_1().min_w(0).max_h(30).overflow_hidden().text_size(12).line_height(1.15).text_color(colors.fg).child(icon.name))
      .child(button(`favorite-${icon.id}`, favorite ? "★" : "☆", cx => cx.spawn(async cx => this.favorite(icon, cx)), colors,
        { selected: favorite, tooltip: `${favorite ? "Remove" : "Add"} ${icon.name} ${favorite ? "from" : "to"} favorites` }).w(28).h(26).px(0).disabled(disabled)))
      .child(div().text_size(10).line_height(1.2).text_color(colors.muted).truncate().child(pack?.name || icon.packId));
    return tile;
  }

  packManager(colors, disabled) {
    const panel = v_flex().id("icon-pack-manager").gap(8).p(10).rounded(6).bg(colors.raised).max_h(180).overflow_y_scroll();
    panel.child(div().text_size(12).text_color(colors.muted).child("Removing a custom pack only removes it from this library. Icons already in diagrams are unaffected."));
    const packs = this.library.packs.filter(pack => !pack.builtin);
    if (!packs.length) panel.child(div().text_size(12).child("No custom packs yet. Import a folder or ZIP to add one."));
    for (const pack of packs) {
      const row = h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(12).truncate().tooltip(`${pack.name} · ${pack.version} · ${pack.license}`).child(pack.name));
      row.child(button(`icon-remove-pack-${pack.id}`, "Remove…", cx => { this.removeId = pack.id; cx.notify(); }, colors).disabled(disabled));
      panel.child(row);
    }
    return panel;
  }

  packHelp(colors) {
    const example = v_flex().id("icon-pack-format-example").gap(2).p(8).rounded(4).bg(colors.bg).text_size(11)
      .child(div().child("{"))
      .child(div().pl(12).child('"name": "My architecture icons",'))
      .child(div().pl(12).child('"icons": [{'))
      .child(div().pl(24).child('"name": "Gateway", "file": "gateway.svg",'))
      .child(div().pl(24).child('"category": "Networking", "tags": ["proxy", "edge"]'))
      .child(div().pl(12).child("}]"))
      .child(div().child("}"));
    return v_flex().id("icon-pack-format-help").gap(6).p(10).rounded(6).bg(colors.raised)
      .child(div().text_size(12).font_medium().child("Local pack format"))
      .child(div().text_size(12).text_color(colors.muted).child("Import a folder or ZIP of icons. Without a manifest, supported images are discovered automatically. Originals are never modified."))
      .child(div().text_size(12).text_color(colors.muted).child("Optionally add pack.json at the pack root to name the pack and define searchable labels, categories, and aliases. File paths are relative to that root:"))
      .child(example)
      .child(div().text_size(12).text_color(colors.muted).child("Insertion copies a local SVG/image into your diagram, or attaches one to the selected shape. No remote URL or network fetch is used."))
      .child(div().text_size(12).text_color(colors.muted).child("Original keeps the vendor's original colors. Light artwork and Dark artwork select fixed alternatives where available. Artwork colors stay fixed when the UI theme changes."));
  }

  render(colors) {
    if (!this.active) return null;
    const width = Math.max(240, Math.min(920, this.view.size.width - 32));
    const height = Math.max(200, Math.min(780, this.view.size.height - 32));
    const busy = this.loading || this.importing || this.inserting || this.removing;
    const result = this.library.loaded ? this.results() : { items: [], total: 0 };
    const selected = result.items.find(item => item.id === this.selectedId) || result.items[0];
    const root = h_flex().id("icon-picker").absolute().inset_0().size_full().p(16).items_center().justify_center()
      .bg("#00000080").track_focus(this.focus)
      .on_key_down((event, cx) => this.keyDown(event, cx))
      .on_key_up((_event, cx) => { if (!this.searchFocused) cx.stop_propagation(); })
      .on_mouse_move((_event, cx) => cx.stop_propagation())
      .on_scroll_wheel((_event, cx) => cx.stop_propagation());
    for (const mouseButton of ["left", "right", "middle"]) {
      root.on_mouse_down(mouseButton, (_event, cx) => cx.stop_propagation())
        .on_mouse_up(mouseButton, (_event, cx) => cx.stop_propagation());
    }
    const panel = v_flex().id("icon-picker-panel").w(width).h(height).max_w("100%").max_h("100%")
      .min_h(0).gap(8).p(12).bg(colors.panel).text_color(colors.fg).border(1).border_color(colors.border).rounded(9).overflow_hidden();
    panel.child(h_flex().gap(8).items_center().flex_none()
      .child(div().text_size(16).font_medium().child("Icon library"))
      .child(div().flex_1().min_w(0).text_size(12).text_color(colors.muted).truncate().child("Local icons · Original colors · No network"))
      .child(button("icon-picker-close", "Close", cx => this.close(cx), colors, { tooltip: "Close icon library · Esc" })));
    const controls = v_flex().id("icon-picker-controls").gap(6).max_h(Math.max(74, Math.min(190, height * 0.36))).overflow_y_scroll().flex_none();
    const activeFilters = [];
    if (this.pack !== "all") activeFilters.push(this.library.packs.find(pack => pack.id === this.pack)?.name || this.pack);
    if (this.category !== "all") activeFilters.push(this.category);
    const searchRow = h_flex().w_full().gap(8).items_center().flex_none()
      .child(Input.new(this.searchInput).id("icon-search").flex_1().min_w(0).h(36).px(10).bg(colors.bg)
        .border(1).border_color(colors.border).rounded(6).disabled(this.importing || this.inserting || this.removing).accessibility_label("Search local icons"));
    if (activeFilters.length) searchRow.child(div().id("icon-active-filters").w(Math.min(240, width * 0.3)).min_w(0)
      .text_size(12).text_color(colors.muted).truncate().tooltip(activeFilters.join(" · ")).child(activeFilters.join(" · ")));
    controls.child(searchRow);
    const collection = h_flex().id("icon-filter-mode").gap(2).items_center().flex_none();
    for (const [mode, title] of [["all", "All"], ["favorites", "Favorites"], ["recent", "Recent"]]) {
      collection.child(button(`icon-mode-${mode}`, title, cx => this.chooseFilter("mode", mode, cx), colors, { selected: this.mode === mode }).disabled(busy));
    }
    controls.child(h_flex().id("icon-library-actions").gap(4).items_center().flex_wrap().flex_none()
      .child(collection)
      .child(button("icon-filters-toggle", activeFilters.length ? `Filters (${activeFilters.length})` : "Filters", cx => { this.showFilters = !this.showFilters; cx.notify(); }, colors,
        { selected: this.showFilters || Boolean(activeFilters.length), tooltip: activeFilters.length ? `Provider / category: ${activeFilters.join(" · ")}` : "Filter by provider and category" }))
      .child(button("icon-import-folder", this.importing ? "Importing…" : "Import folder", cx => cx.spawn(async cx => this.importPack("folder", cx)), colors).disabled(busy || !this.library.loaded))
      .child(button("icon-import-zip", "Import ZIP", cx => cx.spawn(async cx => this.importPack("zip", cx)), colors).disabled(busy || !this.library.loaded))
      .child(button("icon-manage-packs", "Packs", cx => { this.managing = !this.managing; this.removeId = null; cx.notify(); }, colors, { selected: this.managing, tooltip: "Manage custom packs" }).disabled(busy))
      .child(button("icon-pack-help", "Pack format", cx => { this.showPackHelp = !this.showPackHelp; cx.notify(); }, colors, { selected: this.showPackHelp, tooltip: "Pack format / help" })));
    if (this.showFilters) {
      controls.child(this.filterRow("Provider / pack", "pack", [["all", "All providers"], ...this.library.packs.map(pack => [pack.id, pack.name])], colors, busy));
      controls.child(this.filterRow("Category", "category", [["all", "All categories"], ...this.library.categories(this.pack).map(category => [category, category])], colors, busy));
    }
    if (this.managing) controls.child(this.packManager(colors, busy));
    if (this.showPackHelp) controls.child(this.packHelp(colors));
    if (this.removeId) {
      const pack = this.library.packs.find(pack => pack.id === this.removeId);
      controls.child(v_flex().id("icon-remove-confirmation").gap(6).p(10).border(1).border_color(colors.border).rounded(6)
        .child(div().text_size(12).child(`Remove “${pack?.name || "this pack"}” from the library? Diagram assets are unaffected.`))
        .child(h_flex().gap(6)
          .child(button("icon-remove-cancel", "Keep pack", cx => { this.removeId = null; cx.notify(); }, colors).disabled(busy))
          .child(button("icon-remove-confirm", this.removing ? "Removing…" : "Remove pack", cx => cx.spawn(async cx => this.removePack(cx)), colors, { primary: true }).disabled(busy))));
    }
    if (this.importSummary) {
      const summary = this.importSummary;
      const block = v_flex().id("icon-import-summary").gap(4).max_h(110).overflow_y_scroll().p(8).bg(colors.raised).rounded(6)
        .child(div().text_size(12).child(`${summary.name}: ${summary.imported} imported, ${summary.skipped.length} skipped.`));
      for (const skipped of summary.skipped) block.child(div().text_size(11).text_color(colors.muted).child(`${skipped.file}: ${skipped.error}`));
      for (const warning of summary.warnings) block.child(div().text_size(11).text_color(colors.muted).child(String(warning)));
      controls.child(block);
    }
    if (this.error) controls.child(div().id("icon-picker-error").text_size(12).text_color(colors.error).child(this.error));
    panel.child(controls);
    const grid = v_flex().id("icon-tiles").w_full().flex_1().min_h(0).gap(8).overflow_y_scroll();
    if (this.loading || this.importing || !this.library.loaded) {
      grid.child(v_flex().flex_1().gap(8).items_center().justify_center()
        .child(div().text_size(13).text_color(colors.muted).child(this.importing ? "Importing and preparing local icons…" : this.loading ? "Preparing local icon thumbnails…" : "The icon library could not be loaded."))
        .when(!this.loading && !this.importing, element => element.child(button("icon-load-retry", "Retry loading", cx => cx.spawn(async cx => this.load(cx)), colors))));
    } else if (!result.items.length) {
      grid.child(v_flex().flex_1().gap(6).items_center().justify_center()
        .child(div().text_size(14).child(this.mode === "favorites" ? "No matching favorites" : this.mode === "recent" ? "No matching recent icons" : "No icons found"))
        .child(div().text_size(12).text_color(colors.muted).child(this.mode === "favorites" ? "Star an icon to save it here, or broaden your filters." : this.mode === "recent" ? "Inserted icons appear here. Try All to browse the library." : "Try another search, provider, or category, or import your own pack.")));
    } else {
      const columns = Math.max(1, Math.min(8, Math.floor((width - 24 + 8) / 112)));
      const tileWidth = Math.max(90, Math.floor((width - 24 - (columns - 1) * 8) / columns));
      for (let index = 0; index < result.items.length; index += columns) {
        const row = h_flex().gap(8).flex_none();
        for (const icon of result.items.slice(index, index + columns)) row.child(this.tile(icon, colors, tileWidth, busy, selected?.id));
        grid.child(row);
      }
    }
    panel.child(grid);
    if (this.library.loaded) panel.child(h_flex().id("icon-pagination").gap(6).items_center().flex_none()
      .child(div().flex_1().text_size(12).text_color(colors.muted).child(result.total ? `${this.offset + 1}–${Math.min(this.offset + PAGE_SIZE, result.total)} of ${result.total}` : "0 icons"))
      .child(button("icon-page-previous", "Previous", cx => { this.offset = Math.max(0, this.offset - PAGE_SIZE); this.selectedId = null; cx.notify(); }, colors).disabled(busy || !this.offset))
      .child(button("icon-page-next", "Next", cx => { this.offset += PAGE_SIZE; this.selectedId = null; cx.notify(); }, colors).disabled(busy || this.offset + PAGE_SIZE >= result.total)));
    if (selected) {
      const pack = this.library.packs.find(pack => pack.id === selected.packId);
      const selectedArtwork = selected.variants?.[this.artworkVariant] ? this.artworkVariant : "original";
      const details = v_flex().id("icon-selected-details").gap(4).flex_none();
      const selectionRow = h_flex().gap(4).items_center().flex_wrap()
        .child(div().flex_1().min_w(0).text_size(12).font_medium().truncate()
          .tooltip(`${selected.name} · ${pack?.name || selected.packId}`).child(`${selected.name} · ${pack?.name || selected.packId}`));
      const artwork = h_flex().id("icon-artwork-options").gap(2).items_center().flex_none();
      for (const [variant, label] of [["original", "Original"], ["light", "Light artwork"], ["dark", "Dark artwork"]]) {
        if (variant !== "original" && !selected.variants?.[variant]) continue;
        artwork.child(button(`icon-artwork-${variant}`, label, cx => { this.artworkVariant = variant; this.previewDark = variant === "dark"; cx.notify(); }, colors,
          { selected: selectedArtwork === variant }).disabled(busy));
      }
      selectionRow.child(artwork).child(button("icon-details-toggle", "Details", cx => { this.showDetails = !this.showDetails; cx.notify(); }, colors, { selected: this.showDetails }));
      selectionRow.child(button("icon-preview-contrast", this.previewDark ? "Preview: dark" : "Preview: light",
        cx => { this.previewDark = !this.previewDark; cx.notify(); }, colors,
        { tooltip: "Toggle the thumbnail backdrop for light or dark artwork; diagram colors stay unchanged" }));
      details.child(selectionRow);
      if (this.showDetails) details.child(v_flex().id("icon-expanded-details").gap(3).max_h(88).overflow_y_scroll()
        .child(div().text_size(11).text_color(colors.muted).child(`${pack?.name || selected.packId} · ${selected.category} · Version ${pack?.version || "—"} · License: ${pack?.license || "Not specified"}`))
        .child(div().text_size(11).text_color(colors.muted).child(`Source: ${pack?.source || "Local custom pack"}`))
        .child(div().text_size(11).text_color(colors.muted).child("Artwork colors stay fixed when the UI theme changes."))
        .when(Boolean(selected.tags?.length), element => element.child(div().text_size(11).text_color(colors.muted).child(`Aliases / tags: ${selected.tags.join(", ")}`))));
      panel.child(details);
    }
    const footer = h_flex().gap(6).items_center().flex_wrap().flex_none();
    footer.child(button("icon-mode-standalone", "Standalone icon", cx => { this.inside = false; cx.notify(); }, colors, { selected: !this.inside }).disabled(busy));
    footer.child(button("icon-mode-inside", "Inside selected shape", cx => { this.inside = true; cx.notify(); }, colors,
      { selected: this.inside, tooltip: this.view.canAttachLibraryIcon ? "Place this icon inside the selected shape" : "Select exactly one regular shape to use this mode" }).disabled(busy || !this.view.canAttachLibraryIcon));
    footer.child(div().flex_1());
    footer.child(button("icon-insert", this.inserting ? "Inserting…" : "Insert icon", cx => cx.spawn(async cx => this.insert(cx)), colors, { primary: true })
      .disabled(busy || !selected || Boolean(this.removeId) || (this.inside && !this.view.canAttachLibraryIcon)));
    panel.child(footer);
    return root.child(panel);
  }

  release() {
    this.released = true;
    this.active = false;
    this.session += 1;
    this.releaseInput();
  }
}
