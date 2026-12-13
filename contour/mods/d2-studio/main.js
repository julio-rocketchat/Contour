import {workspace,thumbnail,recentFiles,saveRecent,forgetFile,prepareGallery} from "./workspace.js";
import { Commands } from "./commands.js";
import {animate,mixPalette} from "./motion.js";
import { compile } from "./cli.js";
import { invalidateRoutes } from "./geometry.js";
import { insertTemplate } from "./library.js";
import { Preview } from "./preview.js";
import { minimap, presentationBar } from "./navigation.js";
import { paperColor, paperLines, paperWeight } from "./paper.js";
import { View, div, PathBuilder } from "gpui-kit";
import { header as workspaceHeader, dock, footer } from "./chrome.js";
import { h_flex, v_flex, Editor, EditorState, Input, InputState, Textarea, TextareaState } from "gpui-base";
import { appHome, readTextFile, writeTextFile, pickFiles, pickFolder, props, settings, checking, closeOverlay, run, nextCommand, panes, spaces } from "herdr";
import { helper, shortcut, canvasFont, labelStore } from "./platform.js";
import { LabelCache, OVERVIEW_ZOOM } from "./label-cache.js";
import { normalizePath, dirname, joinPath } from "./paths.js";
import { parseDocument, positionEditor, patchNode, patchNodes, patchEdge, addNode, deleteItems, nextId, autoLayoutSource } from "./model.js";
import { connect, connectionEndpoint, connectionOptions, endpointChanges, endpointNode } from "./connections.js";
import { regroup, expandContainers } from "./model.js";
import { tidy } from "./layout.js";
import { SceneIds, snapshot } from "./scene.js";
import { screenPoint, worldPoint, fitCamera, zoomCamera, hitNode, edgeRoute, edgeHandles, edgeLabelBox, bendEdge, ports } from "./geometry.js";
import { renderShape, renderEdge } from "./painting.js";
import { viewport } from "./viewport.js";
import { CaptureSurface } from "./capture.js";
import { LiveSession } from "./live.js";
import { Review } from "./review.js";
import { previewResize as scaleSelection, resizeSource } from "./resize.js";
import { beginSelection, canvasCursor, selectionFrame, targetAt } from "./gestures.js";
import { findMatches, adjacentShape } from "./manipulation.js";
import { selectionBar, bulkInspector, contextMenu, searchBar, inspectorPanel, inspectorShell } from "./canvas-controls.js";
import { declarationRange } from "./model.js";
import { captureStyle, applyStyles, rememberedStyle } from "./styles.js";
import { button, icon, surface, scrollBoundary } from "./ui.js";
import { theme } from "herdr";
import { PALETTES, MONO, UI, systemPalette } from "./design.js";
import { createMove, previewMove, moveSource, translatedNode } from "./selection.js";
import { copySelection as serializeSelection, pasteSelection as pasteObjects, duplicateSelection as duplicateObjects } from "./clipboard.js";
import { snapMove, snapPoint, snapResize } from "./snapping.js";
import { arrangeSelection } from "./alignment.js";
import { exportDiagram, exportSnapshot } from "./export.js";
import { themeSource, THEMES } from "./themes.js";
import { textStyle, nodeTextBox, fitTextNode, fitEditedLabel, fitNodeChanges, fitNewNode, fitResize } from "./text.js";
import { textControls, labelInput, featureMenu } from "./controls.js";
import { ColorPicker, colorHex } from "./color-picker.js";
import { ImageStore, IMAGE_EXTENSIONS, imageSize } from "./images.js";
import { DraftStore } from "./drafts.js";
import { CanvasTitle, SaveDialog, draftDialog } from "./document-ui.js";
import { HistoryImageError, relocateDocumentImages } from "./document-images.js";
import { IconPicker } from "./icon-picker.js";

import { shapes as SHAPES, equalSides } from "./shapes.js";
import { studioPanel, shapeStyle, connectorControls, choices } from "./studio-tools.js";
const ROUTING = [["adaptive", "Adaptive"], ["straight", "Straight"], ["curved", "Curved"]];
const EXAMPLE = "a: { label: Canvas; left: 80; top: 100; width: 180; height: 88 }\nb: { label: D2 source; left: 400; top: 100; width: 180; height: 88 }\na -> b\n";
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const bounds = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });

export default class Contour extends View {
  get palette() {return this.appearance==="system"?systemPalette(theme()):PALETTES[this.appearance] || PALETTES.dark;}
  toggleFocus(cx) {
    if (!this.prepareSelection(cx)) return;
    this.focusMode=!this.focusMode;this.revealTools=false;
    this.focusPanel=false;this.hover=null;cx.notify();
  }
  get colors() {return this.tweenColors || this.palette;}

  flyTo(target,cx,instant=false) {
    this.flight?.cancel();
    if (instant || this.reducedMotion || checking()) {this.camera=target;return;}
    const start=this.camera;
    animate(this,"flight",240,cx,t=>{
      this.camera=t===1?target:{x:start.x+(target.x-start.x)*t,y:start.y+(target.y-start.y)*t,zoom:start.zoom+(target.zoom-start.zoom)*t};
    });
  }

  flash(message,cx) {
    if(checking()) return;
    this.toast=message;
    this.toastTimer?.cancel();
    this.toastTimer=cx.timer.after(1900,cx=>{this.toast=null;cx.notify();});
    cx.notify();
  }

  init(_props, cx) {
    this.home = normalizePath(appHome());
    this.path = props()?.path ? normalizePath(props().path) : null;
    this.transient=!!props()?.transient;
    this.draft = null;
    this.conflict = false;
    this.drafts = new DraftStore();
    this.recents=recentFiles();
    this.discardCandidate = null;
    this.documentVersion = 0;
    this.identities = new SceneIds();
    this.diagnostics = null;
    this.preview = new Preview();
    this.source = "";
    this.diskSource = null;
    this.nodes = [];
    this.allNodes = [];
    this.nodeById = new Map();
    this.edges = [];
    this.warnings = [];
    this.selection = new Set();
    this.edgeSelection = new Set();
    this.mode = "diagram";
    this.tool = "select";
    this.appearance = localStorage.getItem("appearance") || "dark";
    this.styles = JSON.parse(localStorage.getItem("toolStyles") || "{}");
    for (const [shape] of [...SHAPES,["edge"],["image"]]) this.styles[shape] = {fontFamily:"mono",...this.styles[shape]};
    this.styles.rectangle.borderRadius ??= 12;
    this.copiedStyle = null;
    this.pinInspector=localStorage.getItem("pinInspector")==="true";
    this.inspectorWidth=Number(localStorage.getItem("inspectorWidth")) || 288;
    this.inspecting=false;
    this.hover = null;
    this.paintedEdges = new Map();
    this.searchInput = InputState.new({ placeholder: "Find shapes and arrow labels…" });
    this.searchInput.on("change", (_, cx) => { if (this.activeMenu === "find") this.findStep(0, cx); });
    this.searchInput.on("submit", (_, cx) => this.findStep(1, cx));
    this.componentName=InputState.new({placeholder:"Component name"});
    this.componentName.on("focus",()=>{this.textFocus="component";});
    this.componentName.on("blur",()=>{this.textFocus=null;});
    this.camera = { x: 100, y: 100, zoom: 1 };
    this.coordinateOrigin = { x: 0, y: 0 };
    this.size = { width: 1100, height: 640 };
    this.showMap = localStorage.getItem("minimap") === "true";
    this.fitPending = true;
    this.undoStack = [];
    this.redoStack = [];
    this.drag = null;
    this.connectFrom = null;
    this.reconnect = null;
    this.arrowRouting = ROUTING.some(option => option[0] === localStorage.getItem("arrowRouting")) ? localStorage.getItem("arrowRouting") : "adaptive";
    this.pointer = { x: 0, y: 0 };
    this.spaceHeld = false;
    this.gridEnabled = localStorage.getItem("gridEnabled") === "true";
    this.guidesEnabled = localStorage.getItem("guidesEnabled") !== "false";
    this.background=localStorage.getItem("background") || "dots";
    this.gridStrength=Number(localStorage.getItem("gridStrength")) || 24;
    this.dock=localStorage.getItem("dock") || "bottom";
    this.favorites=JSON.parse(localStorage.getItem("favorites") || "[]");
    this.recentShapes=JSON.parse(localStorage.getItem("recentShapes") || "[]");
    this.reducedMotion=localStorage.getItem("reducedMotion")==="true";
    this.exportPalette=localStorage.getItem("exportPalette") || "match";
    this.activeGuides = [];
    this.activeMenu = null;
    this.exportBackground = true;
    this.exporting = false;
    this.importingImages = false;
    this.imageStore = new ImageStore(this.home, cx);
    this.labelEdit = null;
    this.lastPaste = null;
    this.pasteCount = 0;
    this.loaded = false;
    this.error = null;
    this.exportScale=2;
    this.exportSelection=false;
    this.status = "Opening diagram…";
    this.saveTask = null;
    this.saving = false;
    this.editorUpdating = false;
    this.focus = cx.focus_handle();
    this.editor = this.makeEditor("");
    this.label = TextareaState.new({ placeholder: "Label", rows: 3 });
    this.label.on("focus", () => { this.textFocus = "label"; });
    this.label.on("submit", (_event, cx) => { if (this.labelEdit) this.finishLabelEdit(cx); else this.applyLabel(cx); });
    this.label.on("blur", (_event, cx) => { if (this.labelEdit) this.finishLabelEdit(cx, true, false); else this.applyLabel(cx); this.textFocus = null; });
    this.textFields = {};
    for (const key of ["fontSize"]) {
      const field = InputState.new({ placeholder: "Mixed" });
      field.on("focus", () => { this.textFocus = key; });
      field.on("blur", (_event, cx) => { this.applyTextField(key, cx); this.textFocus = null; });
      field.on("submit", (_event, cx) => this.applyTextField(key, cx));
      this.textFields[key] = field;
    }
    this.colorPicker = new ColorPicker(this);
    this.title=new CanvasTitle(this);
    this.saveDialog = new SaveDialog(this);
    this.iconPicker = new IconPicker(this);
    this.commands=new Commands(this);
    this.fields = {};
    for (const key of ["x", "y", "width", "height"]) {
      const field = InputState.new();
      field.on("focus", () => { this.textFocus = key; });
      field.on("blur", (_event, cx) => { this.applyField(key, cx); this.textFocus = null; });
      field.on("submit", (_event, cx) => this.applyField(key, cx));
      this.fields[key] = field;
    }
    this.live = new LiveSession(this);
    this.review = new Review(this);
    this.capture = this.transient && props()?.capture ? new CaptureSurface(this, props().capture) : null;
    if (checking()) {
      this.source = EXAMPLE;
      this.diskSource = EXAMPLE;
      this.loadGraph(EXAMPLE);
      this.loaded = true;
      this.status = "Native canvas";
      return;
    }
    // The host registers the pane after init. Its default label is the storage ID.
    const paneId = props()?.pane;
    if (!props()?.overlay) cx.timer.after(0, () => {
      const pane = panes().find(p => p.mod === "d2-studio" && (paneId ? p.pane === paneId : p.focused));
      if (!pane || pane.pane.includes("/")) return;
      if (!pane.name) run("pane.rename", { pane: pane.pane, name: "Contour" });
      if (spaces().some(s => s.tabs.some(t => t.id === pane.tab && t.panes === 1 && t.name === "D2 Studio"))) {
        run("tab.rename", { id: pane.tab, name: "Contour" });
      }
    });
    // Let Herdr finish replacing the layout before dispatching file I/O.
    // A read started during the swap can lose its completion with the old host.
    cx.timer.after(0, cx => cx.spawn(async cx => {
      try { await this.openInitial(cx); }
      catch (error) {
        if (this.loaded) return;
        if (!this.capture) this.activateDraft(this.drafts.create(), cx);
        this.error = String(error);
        this.status = this.loaded ? "Could not open diagram · new draft" : "Could not open diagram";
        cx.notify();
      }
    }));
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (this.capture) { this.capture.command(command, cx); continue; }
        if (!this.loaded) continue;
        if (this.review.pending) {
          if (command === "review-accept") this.review.accept(cx);
          if (command === "cancel" || command === "review-discard") this.review.close(cx);
          continue;
        }
        if (this.title.busy) continue;
        if (this.title.active) {
          if (command==="cancel") this.title.cancel(cx);
          else if (command==="rename" || command==="save") this.title.submit(cx);
          continue;
        }
        if (this.saveDialog.active) {
          if (command === "cancel") this.saveDialog.close(cx);
          else if (command === "save") cx.spawn(async cx => this.saveDialog.submit(cx));
          continue;
        }
        if (this.iconPicker.active) {
          if (command === "cancel" || command === "icons") this.iconPicker.close(cx);
          continue;
        }
        if (this.presentation && !["next-slide","present","close"].includes(command)) {
          if (command === "cancel") this.present(cx);
          continue;
        }
        if (this.commands.active) {
          if (command==="cancel" || command==="commands") this.commands.close(cx);
          else if (command==="close") this.requestClose(cx);
          continue;
        }
        if (this.activeMenu==="home" && (command==="cancel" || command==="home")) {this.activeMenu=null;this.focus.focus();cx.notify();continue;}
        if (this.activeMenu==="home" && !["new","close","drafts","commands","forget-recent"].includes(command)) continue;
        if (command === "close") this.requestClose(cx);
        else if (command === "new") cx.spawn(async cx => this.newDiagram(cx));
        else if (command === "drafts") this.showDrafts(cx);
        else if(command==="home") this.showHome(cx);
        else if(command==="commands") this.commands.open(cx);
        else if(command==="rename") this.title.open(cx);
        else if(command==="shortcuts") this.toggleMenu("shortcuts",cx);
        else if(command==="focus-mode") this.toggleFocus(cx);
        else if(command==="forget-recent" && this.path) forgetFile(this,this.path,cx);
        else if (command === "save-copy") this.requestCopy(cx);
        else if (command === "light" || command === "dark") this.setAppearance(command, cx);
        else if (command === "appearance") this.toggleMenu("appearance",cx);
        else if (command==="themes") this.toggleMenu("themes",cx);
        else if (command.startsWith("diagram-") && THEMES[command.slice(8)]) this.applyTheme(command.slice(8),cx);
        else if (command.startsWith("theme-") && (PALETTES[command.slice(6)] || command==="theme-system")) this.setAppearance(command.slice(6),cx);
        else if (command === "source") this.setMode("source", cx);
        else if (command === "diagram") this.setMode("diagram", cx);
        else if (command === "split" || command === "preview") this.setMode("split",cx);
        else if (command === "fit") this.fit(cx);
        else if (command === "fit-selection") this.fitSelection(cx);
        else if (command === "find") this.openSearch(cx);
        else if (command === "add-connected") this.addConnected([1, 0], cx);
        else if (command === "copy-style") this.copyStyle(cx);
        else if (command === "paste-style") this.pasteStyle(cx);
        else if (command === "bulk-style" || command === "properties") this.toggleInspector(cx);
        else if (command === "reveal-source") this.revealSource(cx);
        else if (command === "next-shape") this.cycleSelection(1, cx);
        else if (command === "select-all") this.selectAll(cx);
        else if (command === "next-arrow") this.cycleEdge(cx);
        else if (command === "copy") this.copySelection(cx);
        else if (command === "cut") this.cutSelection(cx);
        else if (command === "paste") this.pasteSelection(cx);
        else if (command === "duplicate") this.duplicateSelection(cx);
        else if (command === "image") cx.spawn(async cx => this.chooseImage(cx));
        else if (command === "icons") this.openIconLibrary(cx);
        else if (["studio", "shapes", "library", "agents"].includes(command)) this.toggleMenu(command,cx);
        else if (command === "live") this.live.toggle(cx);
        else if (command === "check-layout") this.review.check(cx);
        else if (command === "template") insertTemplate(this,0,cx);
        else if (["group","ungroup","boundary"].includes(command)) this.group(command,cx);
        else if (command === "expand-containers") this.expandContainers(cx);
        else if (command === "layout-right" || command === "layout-down") this.tidy(command === "layout-down",cx);
        else if (["markdown","code","sticky"].includes(command)) this.insertBlock(command,cx);
        else if (command === "minimap") this.toggleMap(cx);
        else if (command === "present") this.present(cx);
        else if (command === "next-slide" && this.presentation) this.slide(1,cx);
        else if (command === "edit-label") this.startLabelEdit(cx);
        else if (command === "export-menu") this.toggleMenu("export", cx);
        else if (command === "copy-d2" || command === "copy-portable") this.copySource(command === "copy-portable",cx);
        else if (command === "arrange-menu") this.toggleMenu("arrange", cx);
        else if (command === "toggle-grid") this.toggleSnapping("grid", cx);
        else if (command === "toggle-guides") this.toggleSnapping("guides", cx);
        else if (command.startsWith("align-")) this.arrange(command.slice(6), cx);
        else if (command.startsWith("color-")) this.colorPicker.open(command.slice(6) === "text" ? "fontColor" : command.slice(6), cx);
        else if (command === "cancel") this.keyDown({ key: "escape", keystroke: "escape" }, cx);
        else if (command.startsWith("routing-")) this.setRouting(command.slice(8), cx);
        else if (command === "save") cx.spawn(async cx => this.save(cx));
        else if (command === "undo" || command === "redo") this.history(command, cx);
        else if (command === "select" || command === "hand" || command === "arrow" || SHAPES.some(shape => shape[0] === command)) this.setTool(command, cx);
      }
    });
  }

  get documentPath() {
    return this.path || this.draft?.originPath || `${this.home}/data/d2-studio-drafts/${this.draft?.id || "pending"}/Untitled.d2`;
  }

  rememberFile(modified=false) {
    if (checking() || this.transient) return;
    const now=Date.now();
    saveRecent(this,{path:this.path,opened:now,...(modified && {modified:now}),art:thumbnail(this.nodes,this.edges)});
  }

  showHome(cx) {
    this.finishPendingText(cx);
    if (this.labelEdit) return;
    this.cancelDrag(cx);this.focus.focus();this.keepDraft();
    this.recents=recentFiles();this.homeDrafts=this.drafts.list().records;
    this.activeMenu="home";prepareGallery(this,cx);cx.notify();
  }

  openRecent(path,cx) {
    cx.spawn(async cx=>{
      try {await this.openPath(path,cx);}
      catch(error) {this.error=String(error);cx.notify();}
    });
  }

  async openInitial(cx) {
    if (this.path) return this.openPath(this.path, cx);
    const active = localStorage.getItem("activeUntitled");
    const draft = active && this.drafts.get(active);
    if (draft) { this.activateDraft(draft, cx); return true; }
    const path = localStorage.getItem("lastPath");
    if (path) return this.openPath(path, cx);
    return this.newDiagram(cx);
  }

  async prepareDocumentSwitch(cx) {
    if (this.saving || this.importingImages) return false;
    this.colorPicker.dismiss(cx);
    this.finishPendingText(cx);
    if (this.labelEdit) return false;
    this.cancelDrag(cx);
    this.keepDraft();
    this.saveTask?.cancel();
    if (this.loaded && this.path && !this.conflict && this.source !== this.diskSource) {
      const source = this.source;
      if (!await this.save(cx)) {
        // An unfinished Source edit can stay in Drafts. Never switch away
        // from newer edits or a recovery another tab replaced or removed.
        if (this.mode !== "source" || this.source !== source || this.draft?.source !== source ||
            this.drafts.token(this.draft.id) !== this.draft.token) return false;
        this.flash("Unsaved source kept in Drafts", cx);
      }
    }
    this.saveTask?.cancel();
    this.saveDialog.close(cx);
    this.iconPicker.close(cx);
    return true;
  }

  resetDocument(source, cx) {
    if (this.live.id || this.live.starting) this.live.disconnect(cx);
    const previousLabels = this.labelCache;
    if (previousLabels) cx.spawn(() => previousLabels.close());
    this.labelCache = this.capture ? null : new LabelCache(labelStore(this.home));
    this.review.pending = null;
    this.title.active=false;
    this.flight?.cancel();
    this.split=false;
    this.presentation=null;
    this.mode="diagram";
    if (this.preview.path) cx.spawn(async ()=>this.preview.clear());
    this.focusMode=false;this.revealTools=false;this.focusPanel=false;
    this.documentVersion++;
    this.diagnosticTimer?.cancel();
    this.diagnostics = null;
    this.edges = [];
    this.identities = new SceneIds();
    this.inspecting=false;
    this.searchInput.set_value("");
    this.lastPaste = null;
    this.pasteCount = 0;
    this.selection.clear();
    this.edgeSelection.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.coordinateOrigin = { x: 0, y: 0 };
    this.drag = null;
    this.connectFrom = null;
    this.reconnect = null;
    this.activeGuides = [];
    this.activeMenu = null;
    this.textFocus = null;
    this.tool = "select";
    this.spaceHeld = false;
    this.saveAgain = false;
    this.replaceSource(source);
    this.loadGraph(source);
    this.loaded = true;
    this.syncInspector();
    this.fitPending=true;
    this.fit(cx);
    this.focus.focus();
  }

  activateDraft(draft, cx) {
    this.path = null;
    this.draft = draft;
    this.conflict = false;
    this.diskSource = null;
    this.mode = "diagram";
    this.resetDocument(draft.source, cx);
    localStorage.setItem("activeUntitled", draft.id);
    this.status = "Not saved to a file · draft kept locally";
    cx.notify();
  }

  async newDiagram(cx) {
    if (!await this.prepareDocumentSwitch(cx)) return false;
    this.activateDraft(this.drafts.create(), cx);
    return true;
  }

  showDrafts(cx) {
    this.colorPicker.dismiss(cx);
    this.finishPendingText(cx);
    if (this.labelEdit) return;
    this.cancelDrag(cx);
    this.keepDraft();
    this.discardCandidate = null;
    this.activeMenu = "drafts";
    this.focus.focus();
    cx.notify();
  }

  requestDiscardDraft(id, cx) {
    const draft = this.drafts.get(id);
    if (!draft || (this.draft?.id === id && this.draft.token !== draft.token)) {
      this.error = "This draft changed in another tab. Reopen it before discarding.";
      cx.notify();
      return;
    }
    this.discardCandidate = draft;
    cx.notify();
  }

  async discardDraft(id, cx) {
    const draft = this.discardCandidate;
    if (draft?.id !== id) return false;
    if (this.saving || this.importingImages) {
      this.error = "Wait for saving or image import to finish before discarding a draft.";
      cx.notify();
      return false;
    }
    const current = this.draft?.id === id;
    let disk = null;
    if (current && draft.path) {
      try { disk = await readTextFile(draft.path); }
      catch (error) { this.error = String(error); cx.notify(); return false; }
      if (this.discardCandidate !== draft || this.draft?.id !== id || this.saving) return false;
    }
    this.discardCandidate = null;
    if (!this.drafts.remove(draft)) {
      this.error = "The draft changed. Nothing was discarded.";
      cx.notify();
      return false;
    }
    if (current) {
      this.saveTask?.cancel();
      if (disk === null) this.activateDraft(this.drafts.create(), cx);
      else {
        this.draft = null;
        this.conflict = false;
        this.diskSource = disk;
        this.resetDocument(disk, cx);
      }
    }
    this.activeMenu = current ? null : "drafts";
    this.status = `Discarded ${draft.name}${current ? disk === null ? " · new canvas ready" : " · reloaded from disk" : ""}`;
    cx.notify();
    return true;
  }

  async restoreDraft(id, cx) {
    const draft = this.drafts.get(id);
    if (!draft) { this.error = "This draft is no longer available."; cx.notify(); return false; }
    if (draft.token !== this.draft?.token || draft.id !== this.draft?.id) {
      if (draft.path) {
        try { return await this.openPath(draft.path, cx); }
        catch (error) { this.error = String(error); cx.notify(); return false; }
      }
      if (!await this.prepareDocumentSwitch(cx)) return false;
      const latest = this.drafts.get(id);
      if (!latest) { this.error = "This draft is no longer available."; cx.notify(); return false; }
      this.activateDraft(latest, cx);
    }
    this.activeMenu = null;
    cx.notify();
    return true;
  }

  makeEditor(source) {
    const c = this.colors;
    const editor = EditorState.new({ language: "d2", value: source, font_family: MONO, font_size: 13, line_numbers: true, folding: true,
      syntax: { keyword: c.fg, string: c.accent, comment: c.muted, number: c.accent, punctuation: c.muted } });
    editor.on("change", (_event, cx) => {
      if (this.editorUpdating) return;
      this.source = this.editor.value();
      this.live.revision++;
      this.scheduleDiagnostics(cx);
      this.keepDraft();
      this.status = "Source edited";
      cx.notify();
    });
    return editor;
  }

  async validateSource(source, cwd = dirname(this.documentPath)) {
    await compile(source,cwd,["validate","-"],10000,!this.path);
  }

  scheduleDiagnostics(cx) {
    this.diagnosticTimer?.cancel();
    this.diagnostics = null;
    const source = this.source, version = this.documentVersion;
    this.diagnosticTimer = cx.timer.after(320, cx => cx.spawn(async cx => {
      let error = null;
      try { await this.validateSource(source); } catch (e) { error = e.message; }
      if (this.source !== source || version !== this.documentVersion || this.mode !== "source") return;
      this.diagnostics = { source, error, pinned: !error && parseDocument(source).nodes.some(n => n.pinned) };
      if (!error && this.split) await this.preview.render(this,cx);
      cx.notify();
    }));
  }

  replaceSource(source) {
    this.live.revision++;
    this.source = source;
    this.editorUpdating = true;
    this.editor.set_value(source);
    this.editorUpdating = false;
  }

  loadGraph(source, saved = null, sourceEdit = false, graph = parseDocument(source)) {
    this.positions = null;
    this.graph = graph;
    this.hover = null;
    this.paintFrame = null;
    this.paintedEdges.clear();
    this.allNodes = graph.nodes;
    invalidateRoutes(this.allNodes);
    for (const node of graph.nodes) if (node.shape === "image" || node.icon) node.imageState = this.imageStore.state(node.icon, this.documentPath);
    this.nodeById = new Map(graph.nodes.map(node => [node.id, node]));
    this.nodes = graph.nodes.filter(node => !node.anchor);
    this.edgeSelection = this.identities.reconcile(this.edges, graph.edges, this.edgeSelection, saved?.uids, sourceEdit);
    if (saved) {
      this.selection = new Set(saved.nodes);
      this.edgeSelection = new Set(saved.edges);
    }
    this.edges = graph.edges;
    this.warnings = graph.warnings;
    this.renderIssues = graph.renderIssues;
    this.graphSource = source;
    this.selection = new Set([...this.selection].filter(id => this.nodeById.has(id) && !this.nodeById.get(id).anchor));
    const edgeIds = new Set(this.edges.map(edge => edge.id));
    this.edgeSelection = new Set([...this.edgeSelection].filter(id => edgeIds.has(id)));
    this.error = null;
  }

  keepDraft() {
    if (checking() || !this.loaded) return;
    const previous = this.draft;
    this.draft = this.drafts.sync(previous, this.path, this.source, this.diskSource, this.documentPath, this.conflict);
    if (this.draft && this.draft.id !== (this.path || previous?.id)) {
      this.saveTask?.cancel();
      this.documentVersion++;
      this.path = null;
      this.diskSource = null;
      this.conflict = false;
      localStorage.setItem("activeUntitled", this.draft.id);
      this.error = "Another tab changed this draft. Your edits are in a separate recovered copy.";
    }
  }

  async openPath(path, cx) {
    path = normalizePath(path);
    if (!await this.prepareDocumentSwitch(cx)) return false;
    const version = this.documentVersion, previous = this.source;
    let source;
    try { source = await readTextFile(path); }
    catch (error) { if (this.documentVersion !== version) return false; throw error; }
    if (this.documentVersion !== version || this.source !== previous || this.title.busy) return false;
    const draft = this.drafts.get(path);
    if (source === null && !draft) throw new Error(`File not found: ${path}`);
    this.path = path;
    this.draft = draft;
    if (!this.transient) {
      localStorage.setItem("lastPath",path);
      localStorage.removeItem("activeUntitled");
    }
    this.diskSource = draft?.base ?? source;
    this.conflict = !!draft && draft.base !== source;
    this.resetDocument(draft?.source ?? source, cx);
    this.rememberFile();
    this.status = draft ? "Restored unsaved draft" : "All changes saved";
    if (!draft && this.drafts.has(path)) this.error = "A damaged draft was left untouched. Opened the saved file.";
    this.focus.focus();
    cx.notify();
    return true;
  }

  async chooseFile(cx) {
    this.finishPendingText(cx);
    try {
      const paths = await pickFiles({ prompt: "Open D2 diagram" });
      if (!paths?.length) return;
      if (!paths[0].toLowerCase().endsWith(".d2")) throw new Error("Choose a .d2 file");
      await this.openPath(paths[0], cx);
    } catch (error) { this.error = String(error); cx.notify(); }
  }

  get canAttachLibraryIcon() {
    const node = this.selectionSize === 1 && this.nodes.find(node => this.selection.has(node.id));
    return !!node && !node.anchor && node.shape !== "image" && node.shape !== "text";
  }

  openIconLibrary(cx, inside = false) {
    if (!this.loaded) return;
    if (!this.prepareSelection(cx)) {
      this.error = "Switch to Canvas before adding an icon.";
      cx.notify();
      return;
    }
    if (inside && !this.canAttachLibraryIcon) return;
    this.iconPicker.open(cx, inside);
  }

  async insertLibraryIcon(icon, asset, cx, inside = false) {
    if (!inside) return this.importImages([asset.filePath], cx, null, { icon: true, label: icon.name });
    if (!this.canAttachLibraryIcon || this.importingImages || !this.prepareSelection(cx)) return false;
    const id = this.selection.values().next().value, path = this.documentPath, source = this.source;
    this.importingImages = true;
    this.status = "Adding icon…";
    cx.notify();
    try {
      const imported = await this.imageStore.importFile(asset.filePath, path);
      this.checkImageDocument(path, source);
      this.commit(patchNode(source, id, fitNodeChanges(this.nodeById.get(id), { icon: imported.icon })), cx);
      this.select(id, cx);
      this.status = `Added ${icon.name} icon`;
      return true;
    } catch (error) { this.error = String(error); this.status = "Could not add icon"; return false; }
    finally { this.importingImages = false; cx.notify(); }
  }

  async chooseImage(cx, replaceId = null) {
    if (this.importingImages) return;
    if (!this.prepareSelection(cx)) {
      this.error = "Switch to Canvas before adding an image.";
      cx.notify();
      return;
    }
    const path = this.documentPath;
    try {
      const files = await pickFiles({ prompt: replaceId ? "Replace image" : "Add images to canvas", multiple: !replaceId });
      if (!files?.length || this.documentPath !== path) return;
      await this.importImages(files, cx, replaceId);
    } catch (error) { this.error = String(error); cx.notify(); }
  }

  async importImages(files, cx, replaceId = null, options = {}) {
    if (!this.loaded || this.importingImages || !files.length || !this.prepareSelection(cx)) return false;
    const path = this.documentPath, source = this.source;
    if (replaceId && this.nodeById.get(replaceId)?.shape !== "image") return false;
    this.importingImages = true;
    this.status = "Importing images…";
    cx.notify();
    try {
      const center = worldPoint({ x: this.size.width / 2, y: this.size.height / 2 }, this.camera);
      let next = source;
      const ids = [];
      for (const file of replaceId ? files.slice(0, 1) : files) {
        const asset = await this.imageStore.importFile(file, path);
        const id = replaceId || nextId(next, "image");
        if (replaceId) next = patchNode(next, id, { icon: asset.icon });
        else {
          const size = options.icon ? { width: 96, height: 96 } : imageSize(asset), offset = ids.length * 24;
          next = addNode(next, { ...this.styles.image, id, shape: "image", icon: asset.icon, label: options.label ?? "", ...size,
            x: Math.round(center.x - size.width / 2 + offset), y: Math.round(center.y - size.height / 2 + offset) });
        }
        ids.push(id);
      }
      this.checkImageDocument(path, source);
      this.insertSelection({ source: next, nodeIds: ids, edgeIds: [] }, cx);
      this.status = replaceId ? "Image replaced" : `Added ${ids.length === 1 ? "image" : `${ids.length} images`}`;
      return true;
    } catch (error) { this.error = String(error); this.status = "Image import failed"; return false; }
    finally { this.importingImages = false; cx.notify(); }
  }

  checkImageDocument(path, source) {
    if (this.documentPath !== path || this.source !== source || this.mode !== "diagram") {
      throw new Error("The diagram changed while images were being imported. Please try again.");
    }
  }

  reloadImage(id, cx) {
    const node = this.nodeById.get(id);
    if (node?.shape !== "image") return;
    this.imageStore.invalidate(node.icon, this.documentPath);
    this.loadGraph(this.source);
    cx.notify();
  }

  restoreImageSize(id, cx) {
    const node = this.nodeById.get(id), asset = node?.imageState?.asset;
    if (asset) this.changeNode(id, imageSize(asset), cx);
  }

  async renameFile(name,cx) {
    const old=this.path, path=joinPath(dirname(old),name+".d2");
    if (this.conflict || this.drafts.token(old)!==(this.draft?.token??null)) throw new Error("Resolve the draft conflict first.");
    if (this.drafts.has(path)) throw new Error("That name has unsaved changes in Drafts.");
    this.saveTask?.cancel();
    this.saving=true;
    try {
      if (await readTextFile(old)!==this.diskSource) throw new Error("The file changed on disk. Reopen it before renaming.");
      await helper("desktop",["rename",old,path]);
      // Keep relative image references and undo history intact. Only the file
      // name changes; a referenced .assets directory may be shared by others.
      const previous=this.draft;
      this.path=path;this.documentVersion++;
      this.draft=null;
      this.keepDraft();
      if (previous) this.drafts.remove(previous);
      if (!this.transient) {
        if (localStorage.getItem("lastPath")===old) localStorage.setItem("lastPath",path);
        saveRecent(this,{path,art:thumbnail(this.nodes,this.edges)},old);
      }
      if (this.mode==="source") this.scheduleDiagnostics(cx);
    } finally {
      this.saving=false;this.saveAgain=false;
      if (this.source!==this.diskSource) this.scheduleSave(cx);
    }
  }

  requestCopy(cx) {
    if (!this.loaded || this.saving || this.importingImages || this.saveDialog.active) return;
    this.finishPendingText(cx);
    if (this.labelEdit) return;
    this.cancelDrag(cx);
    this.activeMenu = null;
    this.discardCandidate = null;
    this.saveTask?.cancel();
    this.keepDraft();
    this.saveDialog.open(cx);
  }

  async save(cx) {
    if (!this.loaded) return false;
    this.finishPendingText(cx);
    if (this.labelEdit) return false;
    if (this.conflict) { this.requestCopy(cx); return false; }
    if (!this.path) {
      this.activeMenu = null;
      this.keepDraft();
      this.saveDialog.open(cx);
      return false;
    }
    if (this.saving) { this.saveAgain = true; return false; }
    if (this.source === this.diskSource) return true;
    this.saving = true;
    const path = this.path, source = this.source, expected = this.diskSource;
    this.status = "Saving…";
    cx.notify();
    let saved = false;
    try {
      await this.validateSource(source);
      if (this.source !== source || this.path !== path) { this.scheduleSave(cx); return false; }
      await writeTextFile(path, source, expected);
      if (this.path === path) {
        this.diskSource = source;
        this.rememberFile(true);
        this.keepDraft();
        this.error = null;
        this.status = this.source === source ? "All changes saved" : "Unsaved changes";
      }
      saved = this.path === path && this.source === source;
    } catch (error) {
      if (this.path !== path) return false;
      try {
        const disk = await readTextFile(path);
        if (this.path !== path) return false;
        this.conflict = disk !== expected;
        if (this.conflict) this.keepDraft();
      }
      catch { /* The write error remains actionable even if the file cannot be read. */ }
      this.error = this.conflict ? null : `Save failed. Your draft is retained. ${String(error)}`;
      this.status = "Not saved";
    } finally { this.saving = false; cx.notify(); }
    if (this.saveAgain || (this.diskSource === source && this.source !== source)) {
      this.saveAgain = false;
      this.scheduleSave(cx);
    }
    return saved;
  }

  async saveAs(path, cx, currentOnly = false) {
    path = normalizePath(path);
    if (!this.loaded || this.saving) return false;
    if (path === this.path || this.drafts.has(path)) {
      this.error = "Choose a new file name. This location is already open or has unsaved changes.";
      cx.notify();
      return false;
    }
    if (this.importingImages) { this.error = "Wait for the image import to finish, then save."; cx.notify(); return false; }
    this.finishPendingText(cx);
    if (this.labelEdit) return false;
    const draft = this.draft, version = this.documentVersion, source = this.source, fromPath = this.documentPath;
    this.saveTask?.cancel();
    const undo = currentOnly ? [] : this.undoStack.slice(), redo = currentOnly ? [] : this.redoStack.slice();
    this.saving = true;
    this.status = "Saving…";
    cx.notify();
    try {
      await this.validateSource(source, dirname(path));
      const sources = await relocateDocumentImages([source, ...undo.map(entry => entry.source), ...redo.map(entry => entry.source)], fromPath, path, this.imageStore);
      if (sources[0] !== source) await this.validateSource(sources[0], dirname(path));
      if (this.documentVersion !== version || this.source !== source) throw new Error("The document changed. Try Save again.");
      if (this.drafts.has(path)) throw new Error("The destination has unsaved changes. Choose a different name.");
      await writeTextFile(path, sources[0], null);
      if (this.documentVersion !== version || this.source !== source) throw new Error(`A snapshot was saved to ${path}, but your newer draft is still open.`);
      this.documentVersion++;
      this.path = path;
      this.draft = null;
      this.conflict = false;
      this.diskSource = sources[0];
      this.replaceSource(sources[0]);
      this.loadGraph(sources[0]);
      this.undoStack = undo.map((entry, index) => ({ ...entry, source: sources[index + 1] }));
      this.redoStack = redo.map((entry, index) => ({ ...entry, source: sources[index + 1 + undo.length] }));
      localStorage.setItem("lastPath", path);
      localStorage.removeItem("activeUntitled");
      if (draft) this.drafts.remove(draft);
      this.syncInspector();
      this.rememberFile(true);
      this.status = "All changes saved";
      this.error = null;
      return true;
    } catch (error) {
      this.saveDialog.historyError = error instanceof HistoryImageError;
      this.error = `Save failed. Your diagram is still open. ${String(error)}`;
      this.status = "Not saved";
      this.keepDraft();
      return false;
    } finally { this.saving = false; cx.notify(); }
  }

  scheduleSave(cx) {
    this.saveTask?.cancel();
    if (!this.path || this.conflict || this.saveDialog.active || this.mode === "source") return;
    this.saveTask = cx.timer.after(350, cx => cx.spawn(async cx => this.save(cx)));
  }

  commitMove(source, plan, cx, previous = source) {
    if (source === previous && source === this.source && source === this.graphSource) {
      this.positions ??= positionEditor(source);
      const next = this.positions?.move(plan);
      if (next != null) {
        const dx = Math.round(plan.dx), dy = Math.round(plan.dy);
        if (dx !== plan.dx || dy !== plan.dy) {
          previewMove(plan, dx, dy);
          invalidateRoutes(this.allNodes, plan.nodes);
        }
        this.recordChange(next, cx, previous, 0, 0, this.graph);
        return;
      }
    }
    this.commit(moveSource(source, plan), cx, previous);
  }

  commit(source, cx, previous = this.source) {
    if (source === previous) return;
    const graph = parseDocument(source), { nodes } = graph;
    let shiftX = 0, shiftY = 0;
    for (const node of nodes) {
      shiftX = Math.max(shiftX, -node.x);
      shiftY = Math.max(shiftY, -node.y);
    }
    // D2 positions are non-negative. Rebase the document and camera together
    // so crossing the origin never clamps a drag or visibly moves other nodes.
    if (shiftX || shiftY) source = patchNodes(source, nodes.map(node => translatedNode(node, node, shiftX, shiftY)));
    if (shiftX || shiftY) for (const edge of graph.edges) {
      if (edge.via) source = patchEdge(source, edge.id, { via: { x: edge.via.x + shiftX, y: edge.via.y + shiftY } });
    }
    this.recordChange(source, cx, previous, shiftX, shiftY, shiftX || shiftY ? undefined : graph);
  }

  recordChange(source, cx, previous, shiftX = 0, shiftY = 0, graph) {
    if (source === previous) return;
    this.undoStack.push(snapshot(this, previous));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
    this.coordinateOrigin.x += shiftX;
    this.coordinateOrigin.y += shiftY;
    this.camera.x -= shiftX * this.camera.zoom;
    this.camera.y -= shiftY * this.camera.zoom;
    this.replaceSource(source);
    if (graph && graph === this.graph) {
      this.graphSource = source;
      this.hover = this.paintFrame = this.error = null;
      this.paintedEdges.clear();
    } else this.loadGraph(source, null, false, graph);
    this.keepDraft();
    this.status = this.path ? "Unsaved changes" : "Draft saved locally · not saved to a file";
    this.scheduleSave(cx);
    cx.notify();
  }

  history(direction, cx) {
    this.cancelDrag(cx);
    const from = direction === "undo" ? this.undoStack : this.redoStack;
    const to = direction === "undo" ? this.redoStack : this.undoStack;
    if (!from.length) return;
    to.push(snapshot(this, this.source));
    const entry = from.pop();
    this.camera.x += (this.coordinateOrigin.x - entry.origin.x) * this.camera.zoom;
    this.camera.y += (this.coordinateOrigin.y - entry.origin.y) * this.camera.zoom;
    this.coordinateOrigin = { ...entry.origin };
    this.replaceSource(entry.source);
    this.loadGraph(entry.source, entry);
    this.keepDraft();
    this.syncInspector();
    if (this.mode === "source") {
      this.status="Source edited";
      this.scheduleDiagnostics(cx);
    } else this.scheduleSave(cx);
    cx.notify();
  }

  setAppearance(appearance, cx) {
    const from=this.colors;
    this.themeTimer?.cancel();this.tweenColors=null;
    this.colorPicker.dismiss(cx);
    const selection = this.editor.selected_range();
    this.appearance = appearance;
    if (!checking()) localStorage.setItem("appearance", appearance);
    this.editor.release();
    this.editor = this.makeEditor(this.source);
    this.editor.set_selected_range(selection);
    if (this.mode === "source") this.editor.focus();
    if (this.showInspector) this.syncInspector();
    const to=this.palette;
    if (!checking() && !this.reducedMotion && from.light===to.light) animate(this,"themeTimer",160,cx,t=>{this.tweenColors=mixPalette(from,to,t);});
    cx.notify();
  }

  setMode(mode, cx) {
    this.finishPendingText(cx);
    this.activeMenu = null;
    const transition=this.transition={};
    if (mode === "split" || mode === "source") {
      this.focusMode=false;
      const split=mode==="split";
      mode="source";
      if (split!==!!this.split) {
        this.split=split;
        if (!split) cx.spawn(async ()=>this.preview.clear());
        if (this.mode==="source") {this.scheduleDiagnostics(cx);this.editor.focus();cx.notify();return;}
      }
    }
    if (mode === this.mode) return;
    if (mode === "source") {
      this.saveTask?.cancel();
      this.cancelDrag(cx);
      this.connectFrom = null;
      this.reconnect = null;
      this.mode = mode;
      this.scheduleDiagnostics(cx);
      this.editor.focus();
      cx.notify();
      return;
    }
    const source = this.source;
    const version = this.documentVersion;
    this.status = "Checking D2 source…";
    cx.spawn(async cx => {
      try {
        if (this.diagnostics?.source!==source || this.diagnostics.error) await this.validateSource(source);
        if (this.source !== source || this.documentVersion !== version || this.transition!==transition) return;
        if (this.graphSource !== source) {
          this.undoStack.push(snapshot(this, this.graphSource));
          if (this.undoStack.length > 100) this.undoStack.shift();
          this.redoStack = [];
        }
        this.loadGraph(source, null, true);
        this.syncInspector();
        this.mode = "diagram";
        this.split=false;
        this.diagnosticTimer?.cancel();
        cx.spawn(async ()=>this.preview.clear());
        this.focus.focus();
        this.keepDraft();
        this.scheduleSave(cx);
        this.status = "Source applied";
      } catch (error) {
        if (this.source === source && this.documentVersion === version && this.transition===transition) {
          this.error = String(error); this.status = "Fix source errors before returning to the canvas";
        }
      }
      cx.notify();
    });
  }

  requestClose(cx) {
    this.finishPendingText(cx);
    this.cancelDrag(cx);
    this.keepDraft();
    cx.spawn(async cx => {
      await localStorage.flush();
      if (props()?.overlay) closeOverlay(props().overlay);
      else if (props()?.pane) run("pane.close", { pane: props().pane });
      else run("overlay.close");
    });
  }

  async close(cx) {
    const cleanup = this.live.stop();
    const labels = this.labelCache?.close();
    this.title.active=false;this.title.input.release();
    for (const timer of [this.flight,this.themeTimer,this.toastTimer,this.menuTimer,this.galleryTimer]) timer?.cancel();
    this.diagnosticTimer?.cancel();
    this.split=false;
    await this.preview.clear();
    this.colorPicker.release(cx);
    this.imageStore.close();
    this.saveDialog.release();
    this.iconPicker.release();
    this.commands.active=false;this.commands.input.release();
    this.finishPendingText(cx);
    this.saveTask?.cancel();
    this.keepDraft();
    this.editor?.release();
    this.componentName.release();
    this.searchInput.release();
    this.label?.release();
    for (const field of Object.values(this.fields)) field.release();
    for (const field of Object.values(this.textFields)) field.release();
    this.focus?.release();
    await Promise.all([localStorage.flush(), cleanup, labels]);
  }

  setTool(tool, cx) {
    this.finishPendingText(cx);
    this.activeMenu = null;
    this.cancelDrag(cx);
    this.connectFrom = null;
    this.reconnect = null;
    this.hover = null;
    this.tool = tool;
    if (SHAPES.some(([name])=>name===tool)) this.preference("recentShapes",[tool,...this.recentShapes.filter(s=>s!==tool)].slice(0,4),cx);
    if (this.mode === "source") { this.setMode("diagram", cx); return; }
    this.mode = "diagram";
    this.focus.focus();
    cx.notify();
  }

  toggleMap(cx) {
    this.showMap=!this.showMap;
    if (!checking()) localStorage.setItem("minimap",String(this.showMap));
    cx.notify();
  }

  present(cx) {
    if (this.presentation) {
      this.flyTo(this.presentation.camera,cx);
      this.restoreSelection(this.presentation.selection);
      this.presentation=null;
      cx.notify();return;
    }
    if (!this.prepareSelection(cx)) return;
    const selected=this.nodes.filter(n=>this.selection.has(n.id)), groups=this.nodes.filter(n=>n.container);
    const slides=selected.length?selected:groups.length?groups:this.nodes;
    this.presentation={camera:{...this.camera},index:-1,slides,selection:{nodes:[...this.selection],edges:[...this.edgeSelection]}};
    this.tool="select";this.connectFrom=null;this.reconnect=null;this.hover=null;
    this.select(null,cx);this.fit(cx);
  }

  slide(step,cx) {
    const p=this.presentation, count=p.slides.length+1;
    p.index=(p.index+1+step+count)%count-1;
    if (p.index<0) this.fit(cx);
    else {
      this.flyTo(fitCamera([p.slides[p.index]],{width:this.size.width,height:Math.max(1,this.size.height-64)}),cx);
      cx.notify();
    }
  }

  fit(cx) {
    const box = this.graphBounds();
    this.flyTo(fitCamera(box?[box]:[],this.size),cx,this.fitPending);
    this.fitPending=true;
    cx.notify();
  }

  fitSelection(cx) {
    if (!this.selectionSize || this.mode !== "diagram") return;
    const box = this.graphBounds(true, true);
    if (!box) return;
    const side = this.showInspector ? this.panelWidth+24 : 0;
    const top = this.activeMenu === "find" || this.dock==="top" ? 124 : 72;
    const target=fitCamera([box],{width:Math.max(120,this.size.width-side),height:Math.max(1,this.size.height-top-80)});
    target.y+=top;
    this.flyTo(target,cx);
    this.fitPending = false;
    this.hover = null;
    cx.notify();
  }

  openSearch(cx) {
    if (!this.prepareSelection(cx)) return;
    this.tool = "select";
    this.connectFrom = this.reconnect = null;
    this.activeMenu = "find";
    this.searchInput.focus();
    this.searchInput.set_selected_range({ start: 0, end: this.searchInput.value().length });
    this.findStep(0, cx);
  }

  findStep(delta, cx) {
    if (this.activeMenu !== "find") return;
    if (!delta) {
      this.matches = findMatches(this.nodes, this.edges, this.searchInput.value());
      this.matchIndex = 0;
    } else if (this.matches.length) {
      this.matchIndex = (this.matchIndex + delta + this.matches.length) % this.matches.length;
    }
    const match = this.matches[this.matchIndex];
    if (match) {
      if (match.node) this.select(match.node, cx);
      else this.selectEdge(match.edge, cx);
      this.fitSelection(cx);
    }
    this.searchInput.focus();
    cx.notify();
  }

  closeSearch(cx) {
    this.activeMenu = null;
    this.focus.focus();
    cx.notify();
  }

  addConnected(offset, cx) {
    if (!this.prepareSelection(cx) || this.selectionSize !== 1 || !this.selection.size) return;
    const from = this.nodeById.get(this.selection.values().next().value);
    const shape = ["image", "text"].includes(from.shape) ? "rectangle" : from.shape;
    try {
      const { source, id } = adjacentShape(this.source, this.nodes, from, offset, this.styles[shape], this.arrowOptions());
      this.commit(source, cx);
      this.tool = "select";
      this.connectFrom = this.reconnect = null;
      this.select(id, cx);
      const node = this.nodeById.get(id), p = screenPoint(node, this.camera);
      if (p.x < 32 || p.y < 90 || p.x + node.width * this.camera.zoom > this.size.width - 32 ||
          p.y + node.height * this.camera.zoom > this.size.height - 70) this.fitSelection(cx);
    } catch (error) { this.error = String(error); cx.notify(); }
  }

  arrowOptions() {
    return { ...this.styles.edge, routing: this.arrowRouting };
  }

  zoom(factor, cx, point = { x: this.size.width / 2, y: this.size.height / 2 }) {
    this.flight?.cancel();
    this.camera = zoomCamera(this.camera, point, factor);
    this.fitPending = false;
    cx.notify();
  }

  get selectionSize() {
    return this.selection.size + this.edgeSelection.size;
  }

  get selectedEdge() {
    return this.selectionSize === 1 && this.edgeSelection.size === 1 ? this.edgeSelection.values().next().value : null;
  }

  selectAll(cx) {
    this.focus.focus();
    this.cancelDrag(cx);
    this.connectFrom = null;
    this.reconnect = null;
    this.tool = "select";
    this.selection = new Set(this.nodes.map(node => node.id));
    this.edgeSelection = new Set(this.edges.map(edge => edge.id));
    this.syncInspector();
    cx.notify();
  }

  expandContainers(cx) {
    if (!this.prepareSelection(cx)) return;
    try {
      const source=expandContainers(this.source);
      const {nodes,edges}=parseDocument(source);
      this.commit(tidy(source,nodes,edges,false),cx);
      this.fit(cx);
    } catch (error) {this.error=String(error);cx.notify();}
  }

  insertBlock(kind,cx) {
    if (!this.prepareSelection(cx)) return;
    const id=nextId(this.source,"note"), sticky=kind==="sticky";
    const center=worldPoint({x:this.size.width/2,y:this.size.height/2},this.camera);
    const width=sticky?188:328, height=sticky?188:176;
    const content=sticky ? {label:"Note",fill:"#fef08a",fontColor:"#422006",stroke:"#eab308",shadow:true,borderRadius:6} :
      kind==="code" ? {label:"const answer = 42;",blockLanguage:"js"} : {label:"# Heading\n\n- First item\n- Second item",blockLanguage:"md"};
    try {
      this.commit(addNode(this.source,{id,width,height,x:Math.round(center.x-width/2),y:Math.round(center.y-height/2),...content}),cx);
      this.select(id,cx); this.startLabelEdit(cx);
    } catch (error) { this.error=String(error);cx.notify(); }
  }

  tidy(vertical,cx) {
    if (!this.prepareSelection(cx)) return;
    try { this.commit(tidy(this.source,this.nodes,this.edges,vertical),cx); this.fit(cx); }
    catch (error) { this.error=String(error); cx.notify(); }
  }

  group(operation,cx) {
    if (!this.prepareSelection(cx)) return;
    try {
      const result = regroup(this.source,this.selection,operation);
      this.commit(result.source,cx);
      this.selection = new Set(result.selected);
      this.edgeSelection.clear();
      this.syncInspector();
    } catch (error) { this.error=String(error); }
    cx.notify();
  }

  select(id, cx, append = false) {
    this.colorPicker.dismiss(cx);
    if (!append) { this.selection.clear(); this.edgeSelection.clear(); }
    if (append && this.selection.has(id)) this.selection.delete(id);
    else if (id) this.selection.add(id);
    this.syncInspector();
    cx.notify();
  }

  cycleSelection(direction, cx) {
    if (!this.nodes.length) return;
    const index = this.nodes.findIndex(node => this.selection.has(node.id));
    const next = index < 0 ? (direction > 0 ? 0 : this.nodes.length - 1) : (index + direction + this.nodes.length) % this.nodes.length;
    this.select(this.nodes[next].id, cx);
  }

  toggleMenu(name, cx) {
    if (name==="agents" && this.activeMenu!==name && !this.prepareSelection(cx)) return;
    this.focus.focus();
    if (this.mode === "source" && name !== "edit") this.setMode("diagram", cx);
    this.activeMenu = this.activeMenu === name ? null : name;
    this.menuTimer?.cancel();this.menuAlpha=1;
    if (this.activeMenu && !checking() && !this.reducedMotion) animate(this,"menuTimer",150,cx,t=>{this.menuAlpha=.35+.65*t;});
    cx.notify();
  }

  prepareSelection(cx) {
    this.finishPendingText(cx);
    if (this.labelEdit) return false;
    if (this.mode !== "diagram") return false;
    this.focus.focus();
    this.cancelDrag(cx);
    this.activeMenu = null;
    return true;
  }

  copySelection(cx) {
    if (!this.prepareSelection(cx)) return false;
    try {
      const text = serializeSelection(this.source, this.selection, this.edgeSelection, this.documentPath);
      if (!text) return false;
      cx.write_to_clipboard(text);
      this.status = "Selection copied";
      this.flash(this.status,cx);
      cx.notify();
      return true;
    } catch (error) { this.error = String(error); cx.notify(); return false; }
  }

  cutSelection(cx) {
    if (this.copySelection(cx)) this.deleteSelection(cx);
  }

  insertSelection(result, cx) {
    this.commit(result.source, cx);
    this.selection = new Set(result.nodeIds);
    this.edgeSelection = new Set(result.edgeIds);
    this.tool = "select";
    this.syncInspector();
    cx.notify();
  }

  pasteSelection(cx, position = null) {
    if (this.importingImages || !this.prepareSelection(cx)) return;
    const text = cx.read_from_clipboard(), path = this.documentPath, source = this.source;
    this.importingImages = true;
    cx.spawn(async cx => {
      let handedOff = false;
      try {
        let asset = JSON.parse(await helper("clipboard_image", [this.home, path]));
        if (asset?.mime === "image/svg+xml") asset = await this.imageStore.importFile(asset.filePath, path);
        this.checkImageDocument(path, source);
        if (asset) {
          const center = position || worldPoint({ x: this.size.width / 2, y: this.size.height / 2 }, this.camera);
          const size = imageSize(asset), id = nextId(source, "image");
          const next = addNode(source, { ...this.styles.image, id, shape: "image", icon: asset.icon, label: "", ...size,
            x: Math.round(center.x - size.width / 2), y: Math.round(center.y - size.height / 2) });
          this.insertSelection({ source: next, nodeIds: [id], edgeIds: [] }, cx);
          this.status = "Added image";
        } else if (text) {
          this.importingImages = false;
          handedOff = true;
          this.pasteText(text, cx, position);
        }
      } catch (error) { this.error = String(error); this.status = "Image paste failed"; }
      finally {
        if (!handedOff) this.importingImages = false;
        cx.notify();
      }
    });
  }

  pasteText(text, cx, position) {
    try {
      const next = !position && text === this.lastPaste ? this.pasteCount + 1 : 0;
      const at = position || worldPoint({ x: this.size.width / 2 + next * 24 * this.camera.zoom, y: this.size.height / 2 + next * 24 * this.camera.zoom }, this.camera);
      const source = this.source, path = this.documentPath;
      const result = pasteObjects(source, text, at);
      const images = parseDocument(result.source).nodes.filter(node => result.nodeIds.includes(node.id) && node.icon);
      const finish = cx => {
        this.checkImageDocument(path, source);
        this.insertSelection(result, cx);
        this.lastPaste = text;
        this.pasteCount = next;
      };
      if (!images.length) finish(cx);
      else {
        this.importingImages = true;
        this.status = "Pasting images…";
        cx.notify();
        cx.spawn(async cx => {
          try {
            for (const node of images) {
              const asset = await this.imageStore.importFile(node.icon, path);
              result.source = patchNode(result.source, node.id, { icon: asset.icon });
            }
            finish(cx);
          } catch (error) { this.error = String(error); this.status = "Image paste failed"; }
          finally { this.importingImages = false; cx.notify(); }
        });
      }
    } catch (error) { this.error = String(error); cx.notify(); }
  }

  duplicateSelection(cx) {
    if (!this.prepareSelection(cx) || !this.selectionSize) return;
    try { this.insertSelection(duplicateObjects(this.source, this.selection, this.edgeSelection), cx); }
    catch (error) { this.error = String(error); cx.notify(); }
  }

  arrange(operation, cx) {
    if (!this.prepareSelection(cx)) return;
    try {
      this.commit(arrangeSelection(this.source, this.selection, this.edgeSelection, operation), cx);
      this.syncInspector();
    } catch (error) { this.error = String(error); cx.notify(); }
  }

  snapOptions(modifiers = {}) {
    return { grid: this.gridEnabled, guides: this.guidesEnabled, gridSize: 16,
      tolerance: 6 / this.camera.zoom, bypass: modifiers.platform || modifiers.control, constrain: modifiers.shift };
  }

  toggleSnapping(kind, cx) {
    const field = kind === "grid" ? "gridEnabled" : "guidesEnabled";
    this[field] = !this[field];
    localStorage.setItem(field, String(this[field]));
    this.activeGuides = [];
    cx.notify();
  }

  previewSnappedMove(drag, dx, dy, modifiers) {
    if (drag.duplicate && !drag.copySource) {
      const result = duplicateObjects(drag.source, this.selection, this.edgeSelection, { x: 0, y: 0 });
      drag.copySource = result.source;
      this.loadGraph(result.source);
      this.selection = new Set(result.nodeIds);
      this.edgeSelection = new Set(result.edgeIds);
      this.prepareMove(drag);
    }
    const snapped = snapMove(drag.snapBox, dx, dy, drag.targets, this.snapOptions(modifiers));
    if (snapped.dx !== drag.plan.dx || snapped.dy !== drag.plan.dy) {
      previewMove(drag.plan, snapped.dx, snapped.dy);
      invalidateRoutes(this.allNodes, drag.plan.nodes);
    }
    this.activeGuides = snapped.guides;
  }

  applyTheme(name,cx) {
    if (!this.prepareSelection(cx)) return;
    try {this.commit(themeSource(this.source,name),cx);this.activeMenu=null;cx.notify();}
    catch(error) {this.error=String(error);cx.notify();}
  }

  preference(key,value,cx) {
    this[key]=value;
    if (!checking()) localStorage.setItem(key,Array.isArray(value)?JSON.stringify(value):String(value));
    cx.notify();
  }

  renderGrid(colors) {
    const {background:kind,camera,size}=this;
    const key=[kind,camera.x,camera.y,camera.zoom,size.width,size.height].join(":");
    if (key!==this.patternKey) {
      const path=PathBuilder.stroke(paperWeight(kind));
      paperLines(kind,camera,size,(x,y,a,b)=>path.move_to(x,y).line_to(a,b),dash=>path.dash_array(dash));
      this.pattern=path.build();this.patternKey=key;
    }
    const stroke = paperColor(kind, colors, this.gridStrength, camera.zoom);
    return window.paint_path(this.pattern, stroke).absolute().inset_0();
  }

  previewResize(drag, dx, dy, modifiers) {
    const aspect = drag.plan?.proportional || equalSides(drag.node.shape) || (drag.node.shape === "image" ? !modifiers.shift : modifiers.shift);
    const { guides, ...box } = snapResize(drag.node, drag.corner, dx, dy, drag.targets, {
      ...this.snapOptions(modifiers), aspect, minWidth: drag.plan?.minWidth, minHeight: drag.plan?.minHeight,
    });
    if (drag.plan) scaleSelection(drag.plan, box);
    else {
      if (fitResize(drag.node, box, drag.corner, aspect)) guides.length = 0;
      Object.assign(this.nodeById.get(drag.node.id), box);
    }
    invalidateRoutes(this.allNodes, drag.plan?.nodes ?? [{node:this.nodeById.get(drag.node.id)}]);
    this.activeGuides = guides;
  }

  finishPendingText(cx) {
    if (this.labelEdit) this.finishLabelEdit(cx, true, false);
    else if (this.textFocus === "label") this.applyLabel(cx);
    else if (this.textFields[this.textFocus]) this.applyTextField(this.textFocus, cx);
  }

  saveLabelOnOutsideClick(cx) {
    if (!this.labelEdit && this.textFocus !== "label") return true;
    this.finishPendingText(cx);
    if (this.labelEdit) { cx.stop_propagation(); return false; }
    this.textFocus = null;
    this.label.blur();
    return true;
  }

  startLabelEdit(cx) {
    if (!this.prepareSelection(cx) || this.selectionSize !== 1) return;
    const edge = this.edges.find(edge => edge.id === this.selectedEdge);
    const node = edge ? null : this.nodes.find(node => this.selection.has(node.id));
    const item = node || edge;
    this.labelEdit = { kind: edge ? "edge" : "node", id: item.id, original: item.label };
    item.editing = true;
    this.label.set_value(item.label);
    this.label.set_soft_wrap(item.wrap !== false);
    this.label.set_selected_range({ start: 0, end: item.label.length });
    this.label.focus();
    cx.notify();
  }

  finishLabelEdit(cx, apply = true, focus = true) {
    const edit = this.labelEdit;
    if (!edit) return;
    const item = edit.kind === "node" ? this.nodeById.get(edit.id) : this.edges.find(edge => edge.id === edit.id);
    const label = this.label.value();
    this.labelEdit = null;
    this.textFocus = null;
    delete item.editing;
    try {
      if (apply && label !== edit.original) {
        let source;
        if (edit.kind === "edge") source = patchEdge(this.source, edit.id, { label });
        else if (item.shape === "text" && !label.trim()) source = deleteItems(this.source, [edit.id]);
        else {
          source=patchNode(this.source,edit.id,fitEditedLabel(item,label));
        }
        this.commit(source, cx);
      }
    } catch (error) {
      this.labelEdit = edit;
      item.editing = true;
      this.textFocus = "label";
      this.error = String(error);
      if (focus) this.label.focus();
      cx.notify();
      return;
    }
    this.syncInspector();
    if (focus) this.focus.focus();
    cx.notify();
  }

  inlineLabel(colors) {
    const edit = this.labelEdit;
    const item = edit.kind === "node" ? this.nodeById.get(edit.id) : this.edges.find(edge => edge.id === edit.id);
    const style = textStyle(item, edit.kind);
    let box;
    if (edit.kind === "node") box = nodeTextBox(item);
    else {
      const { source, target } = this.edgeNodes(item);
      box = edgeLabelBox(item, source, target, this.allNodes);
    }
    const point = screenPoint(box, this.camera), z = this.camera.zoom;
    const input = Textarea.new(this.label).size_full()
      .px(4).py(2).bg(colors.panel).border(1).border_color(colors.accent).rounded(4)
      .font_family(canvasFont(style.fontFamily)).text_size(style.fontSize * z).text_color(style.fontColor || colors.fg);
    if (style.bold) input.font_bold();
    if (style.italic) input.italic();
    if (style.textAlign === "left") input.text_left();
    else if (style.textAlign === "right") input.text_right();
    else input.text_center();
    return div().id("inline-label-editor").absolute().left(point.x).top(point.y)
      .w(Math.max(100, box.width * z)).h(Math.max(64, box.height * z))
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_mouse_down_out((_event, cx) => this.saveLabelOnOutsideClick(cx))
      .child(input);
  }

  get showInspector() {return this.selectionSize>0 && (this.focusMode?this.focusPanel:this.inspecting || this.pinInspector);}
  get panelWidth() {return Math.min(this.inspectorWidth,Math.max(252,this.size.width-24));}

  toggleInspector(cx,open=!this.showInspector) {
    if (!this.prepareSelection(cx) || !this.selectionSize) return;
    if (this.focusMode) {this.focusPanel=open;this.syncInspector();cx.notify();return;}
    if (!open && this.pinInspector) this.preference("pinInspector",false,cx);
    this.inspecting=open;this.syncInspector();cx.notify();
    if (open && this.size.width>this.panelWidth+200) {
      const box=this.graphBounds(true,true);
      if (!box) return;
      const right=(box.x+box.width)*this.camera.zoom+this.camera.x;
      const usable=this.size.width-this.panelWidth-40;
      if (right>usable) {
        if (box.width*this.camera.zoom>usable-24) this.fitSelection(cx);
        else {this.fitPending=false;this.flyTo({...this.camera,x:this.camera.x+usable-right},cx);}
      }
    }
  }

  revealSource(cx) {
    if (!this.prepareSelection(cx) || this.selectionSize!==1) return;
    const range=declarationRange(this.source,this.inspectorId,this.selectedEdge);
    this.setMode("source",cx);
    if (range) this.editor.set_selected_range(range);
  }

  selectedItems() {
    const items = Array.from(this.selection, id => this.nodeById.get(id));
    if (this.edgeSelection.size) for (const edge of this.edges) if (this.edgeSelection.has(edge.id)) items.push(edge);
    return items;
  }

  copyStyle(cx) {
    if (!this.prepareSelection(cx) || this.selectionSize !== 1) return;
    this.copiedStyle = captureStyle(this.selectedItems()[0], this.selectedEdge ? "edge" : "node", this.colors);
    this.status = shortcut("Style copied · ⌥⌘V to apply");
    this.flash(this.status,cx);
    cx.notify();
  }

  pasteStyle(cx) {
    if (this.copiedStyle && this.prepareSelection(cx) && this.selectionSize) this.applyStyle(this.copiedStyle, cx);
  }

  remember(items, changes) {
    const seen = new Set();
    for (const item of items) {
      const key = item.shape || "edge";
      if (seen.has(key)) continue;
      seen.add(key);
      const patch = rememberedStyle(item, item.shape ? "node" : "edge", changes);
      const defaults = this.styles[key] ??= {};
      for (const [field, value] of Object.entries(patch)) {
        if (value === null) delete defaults[field];
        else defaults[field] = value;
      }
    }
    if (!checking()) localStorage.setItem("toolStyles", JSON.stringify(this.styles));
  }

  applyStyle(style, cx) {
    try {
      const source = applyStyles(this.source, this.selection, this.edgeSelection, style);
      if (source !== this.source) this.recordChange(source, cx, this.source);
      this.remember(this.selectedItems(), style.values);
      this.syncInspector();
      return true;
    } catch (error) { this.error = String(error); cx.notify(); return false; }
  }

  colorItems(field) {
    return this.selectedItems().filter(item => field === "fontColor" ||
      (field === "stroke" && item.shape !== "text") || (field === "fill" && item.shape && item.shape !== "text"));
  }

  colorTarget(field) {
    const item = this.colorItems(field)[0];
    return item ? { item, kind: item.shape ? "node" : "edge" } : null;
  }

  colorValue(item, kind, field) {
    const colors = this.colors;
    if (item.shape === "image" && field !== "fontColor") return item[field] ?? "transparent";
    return item[field] ?? (field === "fontColor" ? kind === "edge" ? colors.muted : colors.fg : field === "fill" ? colors.node : colors.stroke);
  }

  applyColor(kind, id, field, value, cx) {
    const item = kind === "node" ? this.nodeById.get(id) : this.edges.find(edge => edge.id === id);
    if (this.selectionSize === 1 && colorHex(this.colorValue(item, kind, field)) === value) return true;
    return this.applyStyle({ kind: "any", values: { [field]: value } }, cx);
  }

  applyText(changes, cx) {
    if (this.selectionSize > 1) return this.applyStyle({ kind: "any", values: changes }, cx);
    if (this.labelEdit) this.finishLabelEdit(cx, true, false);
    this.applyLabel(cx);
    const edge = this.edges.find(edge => edge.id === this.selectedEdge);
    const node = edge ? null : this.nodes.find(node => this.selectionSize === 1 && this.selection.has(node.id));
    if (!node && !edge) return;
    try {
      if (node) changes = fitNodeChanges(node, changes);
      this.commit(edge ? patchEdge(this.source, edge.id, changes) : patchNode(this.source, node.id, changes), cx);
      this.remember([node || edge], changes);
      this.syncInspector();
    } catch (error) { this.error = String(error); cx.notify(); }
  }

  applyTextField(key, cx) {
    const edge = this.edges.find(edge => edge.id === this.selectedEdge);
    const item = this.selectionSize > 1 ? this.commonStyle : edge || this.nodes.find(node => this.selection.has(node.id));
    if (!item) return;
    const style = this.selectionSize > 1 ? item : textStyle(item, edge ? "edge" : "node");
    const value = this.textFields[key].value().trim();
    if (style.fontSize === null && !value) return;
    if (!/^[0-9]+$/.test(value) || Number(value) < 8 || Number(value) > 100) {
      this.error = "Font size must be an integer from 8 to 100 px"; cx.notify(); return;
    }
    if (Number(value) !== style.fontSize) this.applyText({ fontSize: Number(value) }, cx);
  }

  fitLabel(cx) {
    if (this.labelEdit) this.finishLabelEdit(cx, true, false);
    this.applyLabel(cx);
    const node = this.nodes.find(node => this.selectionSize === 1 && this.selection.has(node.id));
    if (node) this.changeNode(node.id, fitTextNode(node), cx);
  }

  sharingSource(selectionOnly) {
    if (!selectionOnly) return this.source;
    const data=serializeSelection(this.source,this.selection,this.edgeSelection);
    if (!data) throw new Error("Select shapes or arrows first.");
    const {bounds:b}=JSON.parse(data);
    return pasteObjects("",data,{x:b.x+b.width/2,y:b.y+b.height/2}).source;
  }

  copySource(portable,cx) {
    this.finishPendingText(cx);
    if (this.labelEdit) return;
    try {
      const source=this.sharingSource(this.exportSelection && !!this.selectionSize);
      this.activeMenu=null;
      if (!portable) {
        cx.write_to_clipboard(source);
        this.status="Copied editable D2";
        this.flash(this.status,cx);
      } else {
        const path=this.documentPath, original=this.source, version=this.documentVersion;
        cx.spawn(async cx=>{
          try {
            const copy=await this.imageStore.d2.document(autoLayoutSource(source),path,"repair");
            if (version!==this.documentVersion || path!==this.documentPath || original!==this.source) throw new Error("Diagram changed. Copy again.");
            cx.write_to_clipboard(copy.source);
            this.status=copy.notices.length ? "Copied portable D2 · include the updated assets folder" : "Copied D2 · auto layout";
            this.flash(this.status,cx);
          } catch (error) { this.error=String(error); }
          cx.notify();
        });
      }
    } catch (error) {this.error=String(error);}
    cx.notify();
  }

  async exportFile(format, cx) {
    if (this.exporting) return;
    this.finishPendingText(cx);
    if (this.labelEdit) return;
    this.focus.focus();
    this.cancelDrag(cx);
    this.activeMenu = null;
    try {
      if (this.graphSource !== this.source) this.loadGraph(this.source);
      this.exporting=true;
      const documentPath = this.documentPath, selected = this.exportSelection && !!this.selectionSize;
      const source = format === "d2" ? this.sharingSource(selected) : this.source;
      const graph = format === "d2" ? null : exportSnapshot(source,
        selected ? { nodeIds: this.selection, edgeIds: this.edgeSelection } : undefined);
      const version=this.documentVersion;
      const folder = await pickFolder({ prompt: `Export ${format.toUpperCase()} here` });
      if (!folder) { cx.notify(); return; }
      if (version!==this.documentVersion) throw new Error("Document changed. Choose Export again.");
      this.status = `Exporting ${format.toUpperCase()}…`;
      cx.notify();
      const stem=this.title.name;
      const path = joinPath(folder,`${stem}-${Date.now()}.${format}`);
      if (format === "d2") {
        const copy = await this.imageStore.d2.document(autoLayoutSource(source), documentPath, "copy", path);
        await this.validateSource(copy.source, folder);
        await writeTextFile(path, copy.source, null);
      } else {
        const colors = PALETTES[this.exportPalette] ?? this.palette;
        await exportDiagram({...graph,imageStore:this.imageStore,documentPath,colors,format,path,background:this.exportBackground,scale:this.exportScale,
          paper:this.exportPaper && this.exportBackground ? this.background : "plain",strength:this.gridStrength});
      }
      this.status = `Exported ${path.split(/[\\/]/).pop()}`;
      this.flash(this.status,cx);
      this.error = null;
      this.exportedPath = path;
    } catch (error) { this.error = `Export failed: ${error.message || error}`; this.status = "Export failed"; }
    finally { this.exporting = false; cx.notify(); }
  }

  syncInspector() {
    if (!this.selectionSize) this.inspecting=false;
    const node = this.nodes.find(node => this.selectionSize === 1 && this.selection.has(node.id));
    const edge = this.edges.find(edge => edge.id === this.selectedEdge);
    this.inspectorId = node?.id ?? null;
    this.inspectorEdgeId = edge?.id ?? null;
    this.label.set_value(node?.label || edge?.label || "");
    const item = node || edge;
    const style = textStyle(item || {}, edge ? "edge" : "node");
    this.textFields.fontSize.set_value(item ? String(style.fontSize) : "");
    if (this.selectionSize>1 && this.showInspector) {
      const common = {};
      for (const selected of this.selectedItems()) {
        const { values } = captureStyle(selected, selected.shape ? "node" : "edge", this.colors);
        for (const [field, value] of Object.entries(values)) {
          common[field] = field in common && common[field] !== value ? null : value;
        }
      }
      this.commonStyle = common;
      this.textFields.fontSize.set_value(common.fontSize === null ? "" : String(common.fontSize));
    }
    for (const key of ["x", "y", "width", "height"]) this.fields[key].set_value(node ? String(Math.round(node[key])) : "");
  }

  applyLabel(cx) {
    const edge = this.edges.find(edge => edge.id === this.inspectorEdgeId);
    if (edge) {
      if (this.label.value() !== edge.label) this.changeEdge(edge.id, { label: this.label.value() }, cx);
      return;
    }
    const node = this.nodes.find(node => node.id === this.inspectorId);
    if (!node || this.label.value() === node.label) return;
    try {
      if (node.shape === "text" && !this.label.value().trim()) this.commit(deleteItems(this.source, [node.id]), cx);
      else {
        this.commit(patchNode(this.source,node.id,fitEditedLabel(node,this.label.value())),cx);
      }
      this.syncInspector();
    }
    catch (error) { this.error = String(error); cx.notify(); }
  }

  selectEdge(id, cx, append = false) {
    this.colorPicker.dismiss(cx);
    if (!append) { this.selection.clear(); this.edgeSelection.clear(); }
    if (append && this.edgeSelection.has(id)) this.edgeSelection.delete(id);
    else if (id) this.edgeSelection.add(id);
    this.syncInspector();
    cx.notify();
  }

  cycleEdge(cx) {
    if (!this.edges.length) return;
    const index = this.edges.findIndex(edge => edge.id === this.selectedEdge);
    this.selectEdge(this.edges[(index + 1) % this.edges.length].id, cx);
  }

  changeEdge(id, changes, cx) {
    try {
      this.commit(patchEdge(this.source, id, changes), cx);
      if ("width" in changes || "dash" in changes) this.remember([this.edges.find(edge => edge.id === id)], changes);
      this.syncInspector();
    } catch (error) { this.error = String(error); cx.notify(); }
  }

  setRouting(routing, cx) {
    if (!ROUTING.some(option => option[0] === routing)) return;
    const edge = this.edges.find(edge => edge.id === this.selectedEdge);
    if (edge) this.changeEdge(edge.id, edge.waypoints?.length ? {routing,waypoints:[]} : {routing}, cx);
    if (!edge || this.edges.find(e => e.id === edge.id)?.routing === routing) {
      this.arrowRouting = routing;
      localStorage.setItem("arrowRouting", routing);
      cx.notify();
    }
  }

  edgeNodes(edge) {
    const override = this.drag?.plan?.overrides?.get(edge.id);
    return override || { source: this.nodeById.get(edge.source), target: this.nodeById.get(edge.target) };
  }

  edgeGeometry(edge) {
    const { source, target } = this.edgeNodes(edge);
    return source && target ? { source, target, handles: edgeHandles(edge, source, target, this.allNodes) } : null;
  }

  graphBounds(selectedOnly = false, captions = !selectedOnly) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    const include = (x, y) => {
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, x); bottom = Math.max(bottom, y);
    };
    for (const node of this.nodes) {
      if (selectedOnly && !this.selection.has(node.id)) continue;
      include(node.x, node.y);
      include(node.x + node.width, node.y + node.height);
      if (captions && node.shape === "image" && node.label) {
        const caption = nodeTextBox(node);
        include(caption.x + caption.width, caption.y + caption.height);
      }
    }
    for (const edge of this.edges) if (!selectedOnly || this.edgeSelection.has(edge.id)) {
      const { source, target } = this.edgeNodes(edge);
      for (const point of edgeRoute(edge, source, target, this.allNodes)) include(point.x, point.y);
      if (edge.label) {
        const label = edgeLabelBox(edge, source, target, this.allNodes);
        include(label.x, label.y);
        include(label.x + label.width, label.y + label.height);
      }
    }
    return left === Infinity ? null : { x: left, y: top, width: right - left, height: bottom - top };
  }

  selectBox(drag, point) {
    const box = bounds(drag.point, point);
    const inside = point => point.x >= box.x && point.y >= box.y && point.x <= box.x + box.width && point.y <= box.y + box.height;
    this.selection = new Set(drag.append ? drag.previous.nodes : []);
    this.edgeSelection = new Set(drag.append ? drag.previous.edges : []);
    if (!drag.moved) return;
    for (const node of this.nodes) {
      if (inside(node) && inside({ x: node.x + node.width, y: node.y + node.height })) this.selection.add(node.id);
    }
    for (const edge of this.edges) {
      const { source, target } = this.edgeNodes(edge);
      if (edgeRoute(edge, source, target, this.allNodes).every(inside)) this.edgeSelection.add(edge.id);
    }
  }

  hitCanvasNode(point) {
    const hit = hitNode(this.allNodes, point);
    if (hit) return hit;
    for (let index = this.nodes.length - 1; index >= 0; index--) {
      const node = this.nodes[index];
      if (node.shape !== "image" || !node.label) continue;
      const box = nodeTextBox(node);
      if (point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height) return node;
    }
    return null;
  }

  hitArrowLabel(point, hover = false) {
    for (let index = this.edges.length - 1; index >= 0; index--) {
      const edge = this.edges[index];
      if (!edge.label) continue;
      let box;
      if (hover) box = this.paintedEdges.get(edge.id)?.label;
      else {
        const { source, target } = this.edgeNodes(edge);
        box = edgeLabelBox(edge, source, target, this.allNodes);
      }
      if (!box) continue;
      if (point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height) return edge;
    }
    return null;
  }

  positionArrowLabel(edge, offset, cx) {
    // Moving a label must not pin unpositioned D2 nodes or change the route.
    const source = patchEdge(this.source, edge.id, { labelOffset: offset });
    this.recordChange(source, cx, this.source);
    this.syncInspector();
  }

  startMove(base) {
    this.drag = { ...base, kind: "move" };
    if (!base.duplicate) this.prepareMove(this.drag);
  }

  prepareMove(drag) {
    drag.plan = createMove(this.allNodes, this.edges, this.selection, this.edgeSelection);
    drag.snapBox = this.graphBounds(true);
    drag.targets = this.nodes.filter(node => !drag.plan.nodeIds.has(node.id));
  }

  restoreSelection(previous) {
    this.selection = new Set(previous.nodes);
    this.edgeSelection = new Set(previous.edges);
    this.syncInspector();
  }

  endpointAt(point, modifiers = {}) {
    return connectionEndpoint(this.allNodes, point, this.camera.zoom, this.snapOptions(modifiers));
  }

  applyField(key, cx) {
    const node = this.nodes.find(node => node.id === this.inspectorId);
    if (!node) return;
    const value = Number(this.fields[key].value());
    if (!Number.isFinite(value) || ((key === "width" || key === "height") && value < 32)) {
      this.error = "Enter a finite position or a size of at least 32 px";
      cx.notify();
      return;
    }
    this.changeNode(node.id, { [key]: Math.round(value) }, cx);
  }

  changeNode(id, changes, cx) {
    try {
      const current = this.nodeById.get(id);
      this.commit(patchNode(this.source, id, fitNodeChanges(current, changes)), cx);
      this.syncInspector();
    } catch (error) { this.error = String(error); cx.notify(); }
  }

  deleteSelection(cx) {
    this.cancelDrag(cx);
    if (!this.selectionSize) return;
    try {
      this.commit(deleteItems(this.source, [...this.selection], [...this.edgeSelection]), cx);
      this.selection.clear();
      this.edgeSelection.clear();
      this.syncInspector();
    } catch (error) { this.error = String(error); cx.notify(); }
  }

  keyDown(event, cx) {
    if (this.capture || !this.loaded) return;
    if (this.review.pending) {
      cx.stop_propagation();
      if (event.key === "escape") this.review.close(cx);
      return;
    }
    const key = event.keystroke;
    if (this.title.busy) {cx.stop_propagation();return;}
    if (this.title.active) {
      if (event.key==="escape") {cx.stop_propagation();this.title.cancel(cx);}
      return;
    }
    if (this.presentation) {
      cx.stop_propagation();
      if (event.key==="escape") this.present(cx);
      else if (["right","space","down","enter"].includes(event.key)) this.slide(1,cx);
      else if (["left","up"].includes(event.key)) this.slide(-1,cx);
      return;
    }
    if (this.iconPicker.keyDown(event, cx)) return;
    if (this.saveDialog.keyDown(event, cx)) return;
    if (this.colorPicker.keyDown(event, cx)) return;
    if (this.commands.active) {this.commands.key(event,cx);return;}
    if (this.activeMenu==="home") {
      cx.stop_propagation();
      if (event.key==="escape") {this.activeMenu=null;(this.mode==="source"?this.editor:this.focus).focus();cx.notify();}
      else if (["cmd-k","ctrl-k"].includes(key)) this.commands.open(cx);
      return;
    }
    if (["cmd-k","ctrl-k"].includes(key) && this.activeMenu!=="drafts") {cx.stop_propagation();this.commands.open(cx);return;}
    if (this.activeMenu === "find") {
      if (event.key === "escape") this.closeSearch(cx);
      else if (event.key === "up" || key === "shift-enter") this.findStep(-1, cx);
      else if (event.key === "down") this.findStep(1, cx);
      else return;
      cx.stop_propagation();
      return;
    }
    if (this.activeMenu === "drafts") {
      cx.stop_propagation();
      if (event.key === "escape" || key === "escape") {
        if (this.discardCandidate) this.discardCandidate = null;
        else {
          this.activeMenu = null;
          if (this.mode === "source") this.editor.focus();
          else this.focus.focus();
        }
        cx.notify();
      }
      return;
    }
    if (this.labelEdit && (key === "cmd-enter" || key === "ctrl-enter")) { this.finishLabelEdit(cx); cx.stop_propagation(); return; }
    if (key === "cmd-shift-s" || key === "ctrl-shift-s") { cx.stop_propagation(); this.requestCopy(cx); return; }
    if (key === "cmd-s" || key === "ctrl-s") { this.finishPendingText(cx); cx.stop_propagation(); cx.spawn(async cx => this.save(cx)); return; }
    if (event.key === "escape" || key === "escape") {
      if (this.labelEdit) { this.finishLabelEdit(cx, false); cx.stop_propagation(); return; }
      if (this.activeMenu) { this.activeMenu = null; cx.stop_propagation(); cx.notify(); return; }
      const active = this.drag || this.connectFrom || this.reconnect;
      if (!active && this.focusMode) {
        if (this.showInspector) this.toggleInspector(cx,false); else this.toggleFocus(cx);
        cx.stop_propagation();return;
      }
      this.cancelDrag(cx);
      this.connectFrom = null;
      this.reconnect = null;
      this.tool = "select";
      if (this.textFocus) { this.syncInspector(); this.focus.focus(); }
      if (!active && this.mode !== "source") { this.selection.clear(); this.edgeSelection.clear(); this.syncInspector(); }
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (this.mode === "source") return;
    if (this.textFocus) return;
    if (this.drag) return;
    if (key==="cmd-." || key==="ctrl-.") {this.toggleFocus(cx);cx.stop_propagation();return;}
    if (key==="?" || key==="shift-/") {this.toggleMenu("shortcuts",cx);cx.stop_propagation();return;}
    if (key==="cmd-i" || key==="ctrl-i") {this.toggleInspector(cx);cx.stop_propagation();return;}
    if ((event.modifiers.platform || event.modifiers.control) && event.key === "g") {
      this.group(event.modifiers.shift ? "ungroup" : "group",cx); cx.stop_propagation(); return;
    }
    if (key === "cmd-f" || key === "ctrl-f" || key === "/") { this.openSearch(cx); cx.stop_propagation(); return; }
    if ((event.modifiers.platform || event.modifiers.control) && event.modifiers.alt && ["c", "v"].includes(event.key)) {
      if (event.key === "c") this.copyStyle(cx);
      else this.pasteStyle(cx);
      cx.stop_propagation();
      return;
    }
    if (key === "cmd-c" || key === "ctrl-c") { this.copySelection(cx); cx.stop_propagation(); return; }
    if (key === "cmd-x" || key === "ctrl-x") { this.cutSelection(cx); cx.stop_propagation(); return; }
    if (key === "cmd-v" || key === "ctrl-v") { this.pasteSelection(cx); cx.stop_propagation(); return; }
    if (key === "cmd-d" || key === "ctrl-d") { this.duplicateSelection(cx); cx.stop_propagation(); return; }
    if (key === "f2") { this.startLabelEdit(cx); cx.stop_propagation(); return; }
    if (key === "tab" || key === "shift-tab") { this.cycleSelection(event.modifiers.shift ? -1 : 1, cx); cx.stop_propagation(); return; }
    if (key === "cmd-a" || key === "ctrl-a") {
      this.selectAll(cx);
      cx.stop_propagation(); return;
    }
    if (key === "space") { this.spaceHeld = true; this.hover = null; cx.notify(); cx.stop_propagation(); return; }
    if (key === "cmd-z" || key === "ctrl-z") { this.history("undo", cx); cx.stop_propagation(); return; }
    if (key === "cmd-shift-z" || key === "ctrl-shift-z" || key === "ctrl-y") { this.history("redo", cx); cx.stop_propagation(); return; }
    if (key === "backspace" || key === "delete") { this.deleteSelection(cx); cx.stop_propagation(); return; }
    if (key === "shift-i") { this.openIconLibrary(cx); cx.stop_propagation(); return; }
    if (key === "i") { cx.spawn(async cx => this.chooseImage(cx)); cx.stop_propagation(); return; }
    if (key==="n") {this.insertBlock("sticky",cx);cx.stop_propagation();return;}
    const tools = { v: "select", a: "arrow", r: "rectangle", o: "oval", d: "diamond", b: "cylinder", h: "hand", x: "hexagon", t: "text" };
    if (tools[key]) { this.setTool(tools[key], cx); cx.stop_propagation(); return; }
    if (key === "1") { this.fit(cx); cx.stop_propagation(); return; }
    if (key === "2" || key === "shift-2") { this.fitSelection(cx); cx.stop_propagation(); return; }
    const offsets = { left: [-1,0], right: [1,0], up: [0,-1], down: [0,1] };
    const offset = offsets[event.key];
    if (offset && this.selectionSize) {
      if (event.modifiers.alt) {
        if (!event.is_held) this.addConnected(offset, cx);
        cx.stop_propagation();
        return;
      }
      this.cancelDrag(cx);
      const step = event.modifiers.shift ? 10 : 1;
      try {
        const plan = createMove(this.allNodes, this.edges, this.selection, this.edgeSelection);
        previewMove(plan, offset[0] * step, offset[1] * step);
        invalidateRoutes(this.allNodes, plan.nodes);
        this.commitMove(this.source, plan, cx);
        this.syncInspector();
      } catch (error) { this.loadGraph(this.source); this.error = String(error); cx.notify(); }
      cx.stop_propagation();
    }
  }

  eventPoint(event) {
    const zoom = settings().zoom || 1;
    return { x: event.local_position.x / zoom, y: event.local_position.y / zoom };
  }

  openContext(event, cx) {
    if (this.presentation) return;
    if (!this.loaded || !event.local_position || !this.prepareSelection(cx)) return;
    this.tool = "select";
    this.hover = this.connectFrom = this.reconnect = null;
    this.menuScreen = this.eventPoint(event);
    this.menuPoint = worldPoint(this.menuScreen, this.camera);
    const target = targetAt(this, this.menuPoint, {});
    if (!target) this.select(null, cx);
    else if (target.node && !this.selection.has(target.node.id)) this.select(target.node.id, cx);
    else if (target.edge && !this.edgeSelection.has(target.edge.id)) this.selectEdge(target.edge.id, cx);
    this.activeMenu = "context";
    cx.notify();
  }

  pointerDown(event, cx) {
    this.flight?.cancel();
    if (this.presentation) return;
    if (!this.loaded || !event.local_position) return;
    if (!this.saveLabelOnOutsideClick(cx)) return;
    if (this.colorPicker.active) {
      this.colorPicker.done(cx);
      if (this.colorPicker.active) return;
    }
    this.activeMenu = null;
    this.hover = null;
    this.focus.focus();
    const screen = this.eventPoint(event), point = worldPoint(screen, this.camera);
    const origin = { ...event.position };
    const base = { screen, point, origin, source: this.source, camera: { ...this.camera }, moved: false };
    this.pointer = point;
    this.pointerModifiers = event.modifiers;
    if (event.button === "middle" || this.tool === "hand" || this.spaceHeld) {
      this.drag = { ...base, kind: "pan", button: event.button };
      return;
    }
    if (this.reconnect?.end === "waypoint") {
      const edge = this.edges.find(e=>e.id===this.reconnect.id);
      this.reconnect = null;
      if (!edge) return;
      const {source:a,target:b} = this.edgeNodes(edge);
      const mid = (axis,size) => (a[axis]+b[axis]+(a.anchor?0:a[size]/2)+(b.anchor?0:b[size]/2))/2;
      const offset = {x:point.x-mid("x","width"),y:point.y-mid("y","height")};
      this.changeEdge(edge.id,{waypoints:[...(edge.waypoints||[]),offset],via:null},cx);
      return;
    }
    if (this.reconnect) {
      this.changeEdge(this.reconnect.id, endpointChanges(this.reconnect.end, this.endpointAt(point, event.modifiers)), cx);
      this.reconnect = null;
      return;
    }
    if (this.tool === "select" && !this.connectFrom) {
      beginSelection(this, base, event, cx);
      cx.notify();
      return;
    }
    if (this.tool === "arrow" || this.connectFrom) {
      const endpoint = this.endpointAt(point, event.modifiers);
      if (this.connectFrom) this.finishConnection(endpoint, cx);
      else {
        this.connectFrom = endpoint;
        this.drag = { ...base, kind: "connect" };
      }
      cx.notify();
      return;
    }
    if (SHAPES.some(shape => shape[0] === this.tool)) {
      this.drag = { ...base, point: snapPoint(point, this.snapOptions(event.modifiers)), kind: "create", shape: this.tool };
      cx.notify();
      return;
    }
  }

  pointerMove(event, cx) {
    if (this.capture || this.review.pending) return;
    if (this.panelResize) {
      const {x,width}=this.panelResize;
      this.inspectorWidth=Math.max(256,Math.min(460,Math.round(width+(x-event.position.x)/(settings().zoom || 1))));
      cx.notify();return;
    }
    if (this.presentation) return;
    if (!event.local_position) return;
    const screen = this.eventPoint(event);
    if (this.focusMode && !this.drag) {
      const gap=this.size.height-screen.y;
      const reveal=gap>=0 && gap<(this.revealTools?134:24) && screen.x>=0 && screen.x<this.size.width;
      if (reveal!==this.revealTools) {this.revealTools=reveal;cx.notify();}
    }
    const point = worldPoint(screen, this.camera);
    this.pointerModifiers = event.modifiers;
    if (!this.drag) {
      if (this.connectFrom || (this.reconnect && this.reconnect.end !== "waypoint")) { this.pointer = point; cx.notify(); }
      else {
        const inside = screen.x >= 0 && screen.y >= 0 && screen.x < this.size.width && screen.y < this.size.height;
        const target = inside && !this.activeMenu && !this.spaceHeld && this.tool === "select" && !this.reconnect &&
          !this.labelEdit && !this.colorPicker.active ? targetAt(this, point, event.modifiers, true) : null;
        if (target?.node!==this.hover?.node || target?.edge!==this.hover?.edge || target?.cursor!==this.hover?.cursor || target?.kind!==this.hover?.kind || target?.handle?.x!==this.hover?.handle?.x || target?.handle?.y!==this.hover?.handle?.y) {
          this.hover = target;
          cx.notify();
        }
      }
      return;
    }
    const drag = this.drag;
    if (!event.pressed_button) { this.cancelDrag(cx); this.connectFrom = null; return; }
    this.pointer = point;
    const zoom = settings().zoom || 1;
    const dx = (event.position.x - drag.origin.x) / zoom / drag.camera.zoom;
    const dy = (event.position.y - drag.origin.y) / zoom / drag.camera.zoom;
    drag.moved ||= Math.hypot(dx, dy) * drag.camera.zoom > 3;
    if (drag.kind === "pan") {
      this.camera = { ...drag.camera, x: drag.camera.x + dx * drag.camera.zoom, y: drag.camera.y + dy * drag.camera.zoom };
      this.fitPending = false;
    } else if (drag.kind === "move") {
      if (drag.moved) {
        try { this.previewSnappedMove(drag, dx, dy, event.modifiers); }
        catch (error) { this.cancelDrag(cx); this.error = String(error); }
      }
    } else if (drag.kind === "marquee") {
      this.selectBox(drag, point);
    } else if (drag.kind === "label") {
      if (drag.moved) drag.edge.labelOffset = { x: (drag.offset?.x ?? 0) + dx, y: (drag.offset?.y ?? 0) + dy };
    } else if (drag.kind === "bend" && drag.moved) {
      const edge = this.edges.find(edge => edge.id === drag.edgeId);
      const geometry = this.edgeGeometry(edge);
      Object.assign(edge, bendEdge(edge, geometry.source, geometry.target, { x: drag.control.x + dx, y: drag.control.y + dy }, this.allNodes));
    } else if (drag.kind === "waypoint" && drag.moved) {
      drag.edge.waypoints = drag.points.map((p,i)=>i === drag.grip ? {x:p.x+dx,y:p.y+dy} : p);
    } else if (drag.kind === "resize") {
      if (drag.moved) this.previewResize(drag, dx, dy, event.modifiers);
    } else if (drag.kind === "create") {
      this.pointer = snapPoint(point, this.snapOptions(event.modifiers));
    }
    cx.notify();
  }

  pointerUp(event, cx) {
    if (this.panelResize) {this.panelResize=null;this.preference("inspectorWidth",this.inspectorWidth,cx);return;}
    if (!this.drag) return;
    if (event.local_position) this.pointer = worldPoint(this.eventPoint(event), this.camera);
    const drag = this.drag;
    this.drag = null;
    try {
      if (drag.kind === "move" || drag.kind === "label") {
        const zoom = (settings().zoom || 1) * drag.camera.zoom;
        const dx = (event.position.x - drag.origin.x) / zoom, dy = (event.position.y - drag.origin.y) / zoom;
        if (!drag.moved && Math.hypot(dx, dy) * drag.camera.zoom <= 3) {
          if (drag.toggle) {
            this.restoreSelection(drag.previous);
            if (drag.toggle.node) this.select(drag.toggle.node, cx, true);
            else this.selectEdge(drag.toggle.edge, cx, true);
          }
          return;
        }
        if (drag.kind === "label") {
          drag.edge.labelOffset = drag.offset;
          if (this.source !== drag.source || (!dx && !dy)) return;
          const x = (drag.offset?.x ?? 0) + dx, y = (drag.offset?.y ?? 0) + dy;
          this.positionArrowLabel(drag.edge, x || y ? { x, y } : null, cx);
          return;
        }
        this.previewSnappedMove(drag, dx, dy, event.modifiers);
        if (!Math.round(drag.plan.dx) && !Math.round(drag.plan.dy)) {
          this.loadGraph(drag.source);
          if (drag.duplicate) this.restoreSelection(drag.previous);
          return;
        }
        this.commitMove(drag.copySource ?? drag.source, drag.plan, cx, drag.source);
        this.syncInspector();
      } else if (drag.kind === "waypoint") {
        if (drag.moved) this.changeEdge(drag.edge.id,{waypoints:drag.edge.waypoints},cx);
      } else if (drag.kind === "bend") {
        if (!drag.moved) return;
        const edge = this.edges.find(edge => edge.id === drag.edgeId);
        this.commit(patchEdge(drag.source, edge.id, { bend: edge.bend, via: edge.via }), cx, drag.source);
        this.syncInspector();
      } else if (drag.kind === "reconnect") {
        if (!drag.moved && distance(drag.point, this.pointer) * this.camera.zoom <= 3) return;
        this.changeEdge(drag.edgeId, endpointChanges(drag.end, this.endpointAt(this.pointer, event.modifiers)), cx);
      } else if (drag.kind === "resize") {
        const zoom = (settings().zoom || 1) * drag.camera.zoom;
        const dx = (event.position.x - drag.origin.x) / zoom, dy = (event.position.y - drag.origin.y) / zoom;
        if (!drag.moved && Math.hypot(dx, dy) * drag.camera.zoom <= 3) return;
        this.previewResize(drag, dx, dy, event.modifiers);
        const node = !drag.plan && this.nodeById.get(drag.node.id);
        const source = drag.plan ? resizeSource(drag.source, drag.plan) :
          patchNode(drag.source, node.id, { x: Math.round(node.x), y: Math.round(node.y), width: Math.round(node.width), height: Math.round(node.height) });
        if (source === drag.source) this.loadGraph(source);
        this.commit(source, cx, drag.source);
        this.syncInspector();
      } else if (drag.kind === "create") {
        this.pointer = snapPoint(this.pointer, this.snapOptions(event.modifiers));
        const box = drag.moved ? bounds(drag.point, this.pointer) : { x: drag.point.x, y: drag.point.y, width: 180, height: drag.shape === "text" ? 48 : 88 };
        const id = nextId(this.source);
        const label = SHAPES.find(shape => shape[0] === drag.shape)?.[1] || "Shape";
        const node = { id, label, shape: drag.shape, x: Math.round(box.x), y: Math.round(box.y), width: Math.max(40, Math.round(box.width)), height: Math.max(32, Math.round(box.height)) };
        if (equalSides(node.shape)) node.width = node.height = Math.max(40, Math.min(node.width, node.height));
        this.commit(addNode(this.source, fitNewNode({ ...this.styles[node.shape], ...node })), cx);
        this.tool = "select";
        this.select(id, cx);
        if (drag.shape === "text") this.startLabelEdit(cx);
      } else if (drag.kind === "connect") {
        if (drag.moved || distance(drag.point, this.pointer) * this.camera.zoom > 3) this.finishConnection(this.endpointAt(this.pointer, event.modifiers), cx);
      } else if (drag.kind === "marquee") {
        this.selectBox(drag, this.pointer);
        this.syncInspector();
      }
    } catch (error) {
      this.loadGraph(this.source);
      if (drag.previous) this.restoreSelection(drag.previous);
      this.error = String(error);
    }
    finally { this.activeGuides = []; cx.notify(); }
  }

  finishConnection(target, cx) {
    const from = this.connectFrom;
    if (!from) return;
    if (from.point && target.point && distance(from.point, target.point) * this.camera.zoom <= 3) return;
    this.commit(connect(this.source, from, target, this.arrowOptions()), cx);
    this.connectFrom = null;
    this.drag = null;
    this.tool = "select";
    this.selectEdge(this.edges[this.edges.length - 1].id, cx);
  }

  cancelDrag(cx) {
    this.colorPicker.dismiss(cx);
    if (!this.drag) return;
    this.activeGuides = [];
    if (this.drag.kind === "label") this.drag.edge.labelOffset = this.drag.offset;
    if (["move", "resize", "bend", "waypoint"].includes(this.drag.kind)) this.loadGraph(this.drag.source);
    if (this.drag.previous) this.restoreSelection(this.drag.previous);
    if (this.drag.kind === "pan") this.camera = this.drag.camera;
    this.drag = null;
    cx.notify();
  }

  canvas(colors, cx) {
    const canvas = div().id("d2-canvas").relative().flex_1().min_h(0).overflow_hidden().bg(colors.bg)
      .on_size_change((size, cx) => {
        const zoom = settings().zoom || 1;
        this.size = { width: size.width / zoom, height: size.height / zoom };
        this.canvasMeasured = true;
        if (this.fitPending && this.loaded && !this.presentation && !this.drag) this.fit(cx);
        else cx.notify();
      })
      .on_mouse_down("left", (event, cx) => { cx.stop_propagation(); this.pointerDown(event, cx); })
      .on_mouse_down("right", (event, cx) => { cx.stop_propagation(); this.openContext(event, cx); })
      .on_mouse_down("middle", (event, cx) => { cx.stop_propagation(); this.pointerDown(event, cx); })
      .on_window_mouse_move((event, cx) => this.pointerMove(event, cx))
      .on_window_mouse_up("left", (event, cx) => this.pointerUp(event, cx))
      .on_window_mouse_up("middle", (event, cx) => this.pointerUp(event, cx))
      .on_scroll_wheel((event, cx) => {
        this.flight?.cancel();
        if (event.modifiers.control || event.modifiers.platform) this.zoom(Math.exp(event.delta.y * 0.008), cx, event.local_position ? this.eventPoint(event) : undefined);
        else { this.camera.x += event.delta.x / (settings().zoom || 1); this.camera.y += event.delta.y / (settings().zoom || 1); this.fitPending = false; cx.notify(); }
        cx.stop_propagation();
      })
      .on_pinch((event, cx) => { this.zoom(1 + event.delta, cx, event.local_position ? this.eventPoint(event) : undefined); cx.stop_propagation(); })
      .on_drop((event, cx) => {
        if (this.presentation) return;
        if (this.iconPicker.active || this.saveDialog.active) return;
        const path = event.paths?.find(path => path.toLowerCase().endsWith(".d2"));
        if (path) cx.spawn(async cx => { try { await this.openPath(path, cx); } catch (error) { this.error = String(error); cx.notify(); } });
        else {
          const images = event.paths?.filter(path => IMAGE_EXTENSIONS.test(path));
          if (images?.length) cx.spawn(async cx => this.importImages(images, cx));
        }
      });
    const elements = [];
    canvas[`cursor_${canvasCursor(this)}`]();
    this.paintedEdges.clear();
    // The provisional viewport can cost thousands of grid segments that
    // would be discarded as soon as Herdr reports the real pane dimensions.
    if (this.canvasMeasured && this.background!=="plain" && !this.presentation) elements.push(this.renderGrid(colors));
    const visible = viewport(this);
    const labels = this.canvasMeasured && this.camera.zoom < OVERVIEW_ZOOM ? this.labelCache : null;
    labels?.begin(this.camera.zoom, !this.tweenColors && !this.drag && !this.colorPicker.active);
    for (const node of visible.nodes) if (node.container) elements.push(...renderShape(node,this.camera,colors,window,this.size,labels));
    const reconnect = this.drag?.kind === "reconnect" ? (this.drag.moved ? this.drag : null) :
      this.reconnect?.end !== "waypoint" ? this.reconnect : null;
    const pending = this.connectFrom || reconnect ? this.endpointAt(this.pointer, this.pointerModifiers) : null;
    for (const edge of visible.edges) {
      let { source, target } = this.edgeNodes(edge);
      let preview = edge;
      if (reconnect && (reconnect.edgeId ?? reconnect.id) === edge.id) {
        const node = endpointNode(pending, this.nodeById, reconnect.end);
        if (reconnect.end === "source") source = node;
        else target = node;
        preview = { ...edge, [`${reconnect.end}Port`]: pending.port ?? null, lane: 0 };
      }
      preview.selected = (this.edgeSelection.has(edge.id) || this.hover?.edge === edge) && this.colorPicker.active?.field !== "stroke";
      if (source && target) elements.push(...renderEdge(preview, source, target, this.camera, colors, window, this.allNodes, this.paintedEdges, this.size, labels));
    }
    for (const node of visible.nodes) if (!node.container) elements.push(...renderShape(node,this.camera,colors,window,this.size,labels));
    labels?.finish(cx);
    if (this.presentation) return canvas.children(elements).child(presentationBar(this,colors));
    if (this.connectFrom) {
      const source = endpointNode(this.connectFrom, this.nodeById, "source");
      const target = endpointNode(pending, this.nodeById, "target");
      if (target.id !== source.id || pending.port && pending.port !== this.connectFrom.port) {
        const edge = connectionOptions(this.connectFrom, pending, this.arrowOptions());
        edge.selected = true;
        elements.push(...renderEdge(edge, source, target, this.camera, colors, window, this.allNodes));
      }
    }
    if (pending?.node) {
      const target = this.nodeById.get(pending.node), p = screenPoint(target, this.camera);
      elements.push(div().absolute().left(p.x - 4).top(p.y - 4).w(target.width * this.camera.zoom + 8).h(target.height * this.camera.zoom + 8).border(2).border_color(colors.accent).rounded(4));
      for (const port of ports(target)) {
        const hot = port.side === pending.port, r = hot ? 6 : 4;
        const pt = screenPoint(port, this.camera);
        elements.push(div().absolute().left(pt.x-r).top(pt.y-r).size(r*2).rounded(r)
          .bg(hot ? colors.accent : colors.panel).border(2).border_color(colors.accent));
      }
    }
    if (this.drag?.kind === "create") {
      const box = this.drag.moved ? bounds(this.drag.point, this.pointer) : { ...this.drag.point, width: 180, height: 88 };
      if (equalSides(this.drag.shape)) box.width = box.height = Math.min(box.width, box.height);
      elements.push(...renderShape({ ...this.styles[this.drag.shape], id: "draft", label: "", shape: this.drag.shape, ...box }, this.camera, { ...colors, stroke: colors.accent }, window));
    }
    if (this.drag?.kind === "marquee" && this.drag.moved) {
      const box = bounds(this.drag.point, this.pointer), position = screenPoint(box, this.camera);
      elements.push(div().absolute().left(position.x).top(position.y).w(box.width * this.camera.zoom).h(box.height * this.camera.zoom).bg(colors.selection).border(1).border_color(colors.accent));
    }
    for (const node of visible.nodes) if (this.selection.has(node.id) || node === this.hover?.node) {
      const p = screenPoint(node, this.camera), z = this.camera.zoom;
      const selected=this.selection.has(node.id);
      const outline=div().id("outline-"+node.id).absolute().left(p.x-4).top(p.y-4).w(node.width*z+8).h(node.height*z+8).border(1).border_color(colors.accent).rounded(selected?4:Math.min(16,(node.borderRadius||2)*z+4));
      elements.push(selected?outline:outline.opacity(.72));
    }
    this.paintFrame = selectionFrame(this);
    if (this.paintFrame) {
      const { box, handles, ports } = this.paintFrame;
      if (this.selectionSize > 1) {
        const p = screenPoint(box, this.camera), z = this.camera.zoom;
        elements.push(div().id("group-selection").absolute().left(p.x - 4).top(p.y - 4).w(box.width * z + 8).h(box.height * z + 8).border(1).border_color(colors.accent).rounded(4));
      }
      for (const handle of handles) {
        const p = screenPoint(handle, this.camera);
        const hot=this.hover?.kind==="resize" && this.hover.handle.x===handle.x && this.hover.handle.y===handle.y;
        const r=hot?5:4;
        elements.push(div().absolute().left(p.x-r).top(p.y-r).size(r*2).bg(hot?colors.accent:colors.panel).border(1).border_color(colors.accent).rounded(2));
      }
      for (const port of ports) {
        const p = screenPoint(port, this.camera);
        elements.push(div().absolute().left(p.x - 5).top(p.y - 5).size(10).bg(colors.panel).border(2).border_color(colors.accent).rounded(5));
      }
      if (this.drag?.kind==="resize" || this.drag?.kind==="move") {
        const p=screenPoint({x:box.x+box.width/2,y:box.y+box.height},this.camera);
        const text=this.drag.kind==="resize"?Math.round(box.width)+" × "+Math.round(box.height):Math.round(box.x)+", "+Math.round(box.y);
        elements.push(div().absolute().left(Math.max(4,p.x-56)).top(Math.min(p.y+26,this.size.height-30)).w(112).text_center().py(4).font_family(MONO).text_size(11).rounded(6).bg(colors.accent).text_color(colors.bg).child(text));
      }
    }
    if (this.hover?.kind === "label" && !this.edgeSelection.has(this.hover.edge.id)) {
      const box = this.paintedEdges.get(this.hover.edge.id)?.label;
      if (box) {
        const p = screenPoint(box, this.camera);
        elements.push(div().absolute().left(p.x).top(p.y).w(box.width * this.camera.zoom).h(box.height * this.camera.zoom).border(1).border_color(colors.accent).rounded(4));
      }
    }
    const selected = !reconnect && this.selectedEdge && this.edges.find(edge => edge.id === this.selectedEdge);
    const geometry = selected && this.edgeGeometry(selected);
    if (geometry && selected.label && !selected.editing && this.tool === "select" && !this.connectFrom) {
      const box = edgeLabelBox(selected, geometry.source, geometry.target, this.allNodes);
      const p = screenPoint(box, this.camera);
      const outline = div().absolute().left(p.x).top(p.y).w(box.width * this.camera.zoom).h(box.height * this.camera.zoom)
        .border(1).border_color(colors.accent).rounded(4);
      elements.push(this.drag?.kind === "label" ? outline.cursor_grabbing() : outline.cursor_grab());
    }
    if (geometry) for (const [kind, point] of Object.entries(geometry.handles)) {
      if (!point) continue;
      const p = screenPoint(point, this.camera), size = kind === "bend" ? 9 : 12;
      elements.push(div().absolute().left(p.x - size / 2).top(p.y - size / 2).size(size).bg(colors.panel).border(2).border_color(colors.accent).rounded(kind === "bend" ? 2 : 6));
    }
    const showTools=!this.focusMode || this.revealTools;
    if (showTools && !this.nodes.length && !this.edges.length && !this.connectFrom && !this.drag && this.loaded) elements.push(v_flex().absolute().left(Math.max(8, this.size.width / 2 - 180)).top(Math.max(40, this.size.height / 2 - 52)).w(Math.min(360,this.size.width-16)).gap(8).items_center().text_center()
      .child(div().text_size(20).font_medium().child("A little space to think"))
      .child(div().text_size(14).text_color(colors.muted).child("Choose a shape, add an image, or draw an arrow anywhere.")));
    if (!this.focusMode && this.showMap && !this.showInspector && this.nodes.length && this.size.width>420 && this.size.height>360) elements.push(minimap(this,colors));
    if (showTools) elements.push(dock(this,colors),footer(this,colors));
    if (this.labelEdit) elements.push(this.inlineLabel(colors));
    if (!this.drag && !this.labelEdit && !this.activeMenu && this.selectionSize && this.tool==="select" && !this.reconnect && !this.connectFrom && !this.colorPicker.active) {
      if (this.showInspector) elements.push(this.selectionSize>1 ? bulkInspector(this,colors) : this.selectedEdge ? this.edgeInspector(colors) : this.inspector(colors));
      else if (!this.focusMode) elements.push(selectionBar(this,colors));
    }
    if (showTools && (this.tool === "arrow" || this.connectFrom)) {
      const routing = surface(colors).absolute().top(76).left(Math.max(16, this.size.width / 2 - 150));
      for (const [value, label] of ROUTING) routing.child(button(`new-arrow-${value}`, label, cx => { this.edgeSelection.clear(); this.setRouting(value, cx); }, colors, { selected: this.arrowRouting === value }));
      elements.push(routing);
    }
    for (const guide of this.activeGuides) {
      const a = screenPoint(guide.axis === "x" ? { x: guide.value, y: guide.start } : { x: guide.start, y: guide.value }, this.camera);
      const b = screenPoint(guide.axis === "x" ? { x: guide.value, y: guide.end } : { x: guide.end, y: guide.value }, this.camera);
      elements.push(div().absolute().left(a.x).top(a.y).w(Math.max(1, b.x - a.x)).h(Math.max(1, b.y - a.y)).bg(colors.accent));
      if (guide.gap != null) {
        const vertical = guide.axis === "x";
        for (const p of [a, b]) elements.push(div().absolute().left(p.x - (vertical ? 4 : 0)).top(p.y - (vertical ? 0 : 4)).w(vertical ? 9 : 1).h(vertical ? 1 : 9).bg(colors.accent));
        elements.push(div().absolute().left((a.x+b.x)/2+(vertical?6:-19)).top((a.y+b.y)/2-(vertical?8:20)).w(38).font_family(MONO).text_center().text_size(11).bg(colors.panel).text_color(colors.accent).rounded(4).child(String(guide.gap)));
      }
    }
    if (this.toast && !this.activeMenu && !this.drag) elements.push(div().absolute().top(16).left(Math.max(12,(this.size.width-280)/2)).w(280).text_size(12).text_center().truncate().bg(colors.raised).border(1).border_color(colors.border).rounded(10).py(10).px(12).shadow_md().child(this.toast));
    const menu = studioPanel(this, colors) || featureMenu(this, colors);
    if (menu) elements.push(menu.opacity(this.menuAlpha??1));
    if (this.activeMenu === "context") elements.push(contextMenu(this, colors));
    if (this.activeMenu === "find") elements.push(searchBar(this, colors));
    const picker = this.colorPicker.render(colors);
    if (picker) elements.push(picker);
    return canvas.children(elements);
  }

  edgeInspector(colors) {
    const edge = this.edges.find(edge => edge.id === this.selectedEdge);
    if (!edge) return div();
    const geometry = this.edgeGeometry(edge);
    if (!geometry) return div();
    const panel = inspectorPanel(this,colors,"Connector")
      .child(v_flex().gap(6).child(div().text_size(12).text_color(colors.muted).child("Label"))
        .child(labelInput(this, colors)));
    if (edge.label) {
      panel.child(div().text_size(12).text_color(colors.muted).child("Drag the label on the canvas to move it. Double-click to edit."));
      if (edge.labelOffset) panel.child(button("reset-arrow-label", "Reset label position", cx => {
        try { this.positionArrowLabel(edge, null, cx); }
        catch (error) { this.error = String(error); cx.notify(); }
      }, colors));
    }
    const routing = h_flex().gap(4);
    for (const [value, label] of ROUTING) routing.child(button(`arrow-${value}`, label, cx => this.setRouting(value, cx), colors, { selected: edge.routing === value }).px(8).text_size(12));
    panel.child(v_flex().gap(6).child(div().text_size(12).text_color(colors.muted).child("Routing")).child(routing));
    panel.child(connectorControls(this,edge,colors));
    panel.child(textControls(this, edge, colors));
    for (const end of ["source", "target"]) {
      const node = this.nodeById.get(edge[end]);
      panel.child(button(`arrow-${end}`, `${end === "source" ? "From" : "To"}: ${node?.anchor ? "Free point" : edge[end]}`, cx => {
        this.reconnect = { id: edge.id, end };
        this.focus.focus();
        cx.notify();
      }, colors, { tooltip: "Drop on a dot to fix the side, inside for automatic routing, or hold Ctrl/Cmd for a free point" }).w_full().overflow_hidden());
    }
    const stroke = h_flex().gap(4);
    for (const width of [1, 2, 3]) stroke.child(button(`arrow-width-${width}`, `${width} px`, cx => this.changeEdge(edge.id, { width }, cx), colors, { selected: (edge.width || 1.5) === width }));
    panel.child(stroke).child(button("arrow-dash", edge.dash ? "Dashed line" : "Solid line", cx => this.changeEdge(edge.id, { dash: !edge.dash }, cx), colors))
      .child(button("reverse-arrow", "Reverse direction", cx => this.changeEdge(edge.id, { source: edge.target, target: edge.source, sourcePort: edge.targetPort, targetPort: edge.sourcePort, bend: -(edge.bend ?? 60), ...(edge.waypoints && {waypoints:[...edge.waypoints].reverse()}) }, cx), colors))
      .child(div().text_size(12).text_color(colors.muted).child(geometry.source.anchor && geometry.target.anchor ? "Drag the line to move it. Drag handles to reshape or attach." : "Drag endpoints anywhere to detach or reconnect."));
    return inspectorShell(this,panel,colors);
  }

  inspector(colors) {
    const node = this.nodes.find(node => this.selection.has(node.id));
    if (!node) return div();
    const panel=inspectorPanel(this,colors,node.container?"Container":node.shape==="image"?"Image":"Shape");
    if (node.shape === "image") {
      panel.child(button("replace-image", this.importingImages ? "Importing…" : "Replace image", cx => cx.spawn(async cx => this.chooseImage(cx, node.id)), colors, { icon: "image" }));
      panel.child(div().text_size(12).text_color(colors.muted).child("Image opacity"))
        .child(choices(colors,"opacity",[[.25,"25%"],[.5,"50%"],[.75,"75%"],[1,"100%"]],node.opacity??1,(opacity,cx)=>this.changeNode(node.id,{opacity},cx)));
      const state = node.imageState;
      if (state?.asset) {
        panel.child(div().text_size(12).text_color(colors.muted).child(`${state.asset.width} × ${state.asset.height} px · ${state.asset.mime === "image/svg+xml" ? "SVG" : "PNG"} asset`));
        panel.child(button("restore-image-size", "Restore proportions", cx => this.restoreImageSize(node.id, cx), colors));
      } else {
        panel.child(div().text_size(12).text_color(state?.error ? colors.error : colors.muted).child(state?.error || "Loading image…"));
        if (state?.error) panel.child(button("reload-image", "Retry loading", cx => this.reloadImage(node.id, cx), colors));
      }
    }
    panel.child(v_flex().gap(6).child(div().text_size(12).text_color(colors.muted).child(node.shape === "image" ? "Caption" : "Label"))
      .child(labelInput(this, colors)));
    if (node.shape !== "image" && node.shape !== "text") {
      const icons = h_flex().gap(6)
        .child(button("shape-icon", node.icon ? "Replace icon" : "Add icon", cx => this.openIconLibrary(cx, true), colors, { icon: "library" }));
      if (node.icon) icons.child(button("shape-remove-icon", "Remove icon", cx => this.changeNode(node.id, { icon: null }, cx), colors, { icon: "close", iconOnly: true }));
      panel.child(icons);
    }
    panel.child(textControls(this, node, colors));
    if (node.blockLanguage) {
      panel.child(div().text_size(12).text_color(colors.muted).child("D2 block · "+node.blockLanguage));
      for (const tags of [["md","js","ts"],["python","go","sql"]]) {
        const row=h_flex().gap(4);
        for (const tag of tags) row.child(button("block-"+tag,tag,cx=>this.changeNode(node.id,{blockLanguage:tag},cx),colors,{selected:node.blockLanguage===tag}));
        panel.child(row);
      }
    }
    if (node.shape !== "image") {
      if (node.shape !== "text") panel.child(shapeStyle(this, node, colors));
      panel.child(button("choose-type", "Type · " + (SHAPES.find(s=>s[0]===node.shape)?.[1] ?? node.shape), cx=>this.toggleMenu("types",cx), colors));
    }
    for (const row of [["x","y"], ["width","height"]]) {
      const fields = h_flex().gap(8);
      for (const key of row) fields.child(h_flex().flex_1().min_w(0).gap(4).px(8).rounded(6).bg(colors.bg).border(1).border_color(colors.border)
        .child(div().text_size(12).text_color(colors.muted).child(key[0].toUpperCase()))
        .child(Input.new(this.fields[key]).accessibility_label(key).flex_1().min_w(0).h(32).font_family(MONO).text_color(colors.fg)));
      panel.child(fields);
    }
    return inspectorShell(this,panel,colors);
  }

  render(cx) {
    const colors={...this.colors,reducedMotion:this.reducedMotion};
    const root = v_flex().id("d2-studio").relative().size_full().min_h(0).overflow_hidden().rounded(UI.radius).bg(colors.bg).text_color(colors.fg).font_family(UI.font).text_size(UI.body)
      .when(Number(props()?.maxWidth)>=280,r=>r.max_w(Number(props().maxWidth)))
      .on_size_change((s,cx)=>{
        if (this.mode==="source" || this.activeMenu==="home") {const z=settings().zoom||1;this.size={width:s.width/z,height:s.height/z-46};cx.notify();}
      })
      .track_focus(this.focus)
      .on_key_down((event, cx) => this.keyDown(event, cx))
      .on_key_up((event, cx) => { if (event.key === "space") { this.spaceHeld = false; cx.notify(); } });
    if (!this.loaded && !this.capture) return root.child(div().p(16).child(this.status));
    if (this.review.pending) return root.child(this.review.render(colors));
    if (this.live.id) {
      const live = this.live, active = live.running.size > 0, activity = live.activity;
      const bar = h_flex().flex_none().items_center().px(10).gap(8).bg(colors.panel).border_b(1).border_color(colors.border)
        .child(div().size(6).flex_none().rounded(3).bg(colors.accent))
        .child(div().flex_none().text_size(12).font_medium().text_color(colors.accent).tooltip("Session " + live.id).child("Live"))
        .child(div().flex_none().w(1).h(13).mx(2).bg(colors.border))
        .child(icon("robot", active ? colors.accent : colors.muted, 16))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(active ? colors.fg : colors.muted)
          .tooltip(activity + " · " + live.id).child(activity));
      if (this.size.width >= 500) bar.child(div().font_family(MONO).text_size(11).text_color(colors.muted).child(live.id));
      root.child(bar.child(button("live-stop","Stop sharing",cx=>live.toggle(cx),colors,{selected:true})));
    }
    if (this.activeMenu==="home") return root.child(workspace(this,colors));
    if (!this.presentation && !this.focusMode) root.child(workspaceHeader(this,colors,!!props()?.overlay));
    if (this.presentation) return root.child(this.canvas(colors, cx));
    if (this.conflict) root.child(h_flex().flex_none().items_center().px(12).py(8).gap(8).bg(colors.panel)
      .child(div().flex_1().min_w(0).text_color(colors.error).child("File changed or was removed outside Contour. Autosave paused. Your draft is kept locally."))
      .child(button("conflict-copy", "Save a Copy…", cx => this.requestCopy(cx), colors, { primary: true }))
      .child(button("conflict-review", "Drafts", cx => this.showDrafts(cx), colors)));
    if (this.error) root.child(h_flex().flex_none().px(16).py(10).gap(12).items_center().bg(colors.panel).border_b(1).border_color(colors.border)
      .child(div().flex_1().text_size(12).text_color(colors.error).child(this.error))
      .child(button("dismiss-error", "Dismiss error", cx => { this.error = null; cx.notify(); }, colors, { icon: "close", iconOnly: true })));
    if (this.mode === "source") {
      const source = v_flex().relative().flex_1().min_h(0)
        .on_mouse_down("left", (_event, cx) => {
          cx.stop_propagation();
          if (this.activeMenu === "edit") { this.activeMenu = null; cx.notify(); }
        })
        .child(Editor.new(this.editor).flex_1().min_h(0).px(16).py(12).bg(colors.bg).text_color(colors.fg));
      const diagnostic = this.diagnostics;
      source.child(div().flex_none().px(14).py(7).text_size(12).bg(colors.panel).text_color(diagnostic?.error ? colors.error : colors.muted)
        .child(!diagnostic ? "Checking D2…" : diagnostic.error || (diagnostic.pinned ? "Valid D2 · Locked positions need TALA. Use D2 · Auto layout for Dagre or ELK." : "Valid D2")));
      if (this.activeMenu === "edit") source.child(featureMenu(this, colors));
      if (this.split) {
        const stacked=this.size.width<690;
        const split=(stacked?v_flex():h_flex()).flex_1().min_h(0).items_stretch();
        root.child(split.child(source.min_w(0)).child(this.preview.pane(this,colors).min_h(0).when(stacked,p=>p.h(this.size.height/2))));
      }
      else root.child(source);
    }
    else root.child(this.canvas(colors, cx));
    if (!this.focusMode && this.warnings.length) root.child(div().flex_none().px(16).py(8).bg(colors.panel).text_size(12).text_color(colors.muted).truncate().tooltip(this.warnings.join(" · ")).child(this.warnings.join(" · ")));
    const drafts = draftDialog(this, colors), save = this.saveDialog.render(colors);
    if (drafts) root.child(drafts);
    if (save) root.child(save);
    const icons = this.iconPicker.render(colors);
    if (icons) root.child(icons);
    if (this.commands.active) root.child(this.commands.render(colors));
    if (this.title.busy) root.child(div().absolute().inset_0().cursor_default().on_mouse_down("left",(_,cx)=>cx.stop_propagation()).on_mouse_down("right",(_,cx)=>cx.stop_propagation()));
    return this.capture ? this.capture.render(root, cx) : root;
  }
}
