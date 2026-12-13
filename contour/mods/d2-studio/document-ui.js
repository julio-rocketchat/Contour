import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { pickFolder, home, window as hostWindow } from "herdr";
import { button } from "./ui.js";
import { diagramName } from "./drafts.js";
import { basename, dirname, joinPath, normalizePath } from "./paths.js";

function overlay(id, dismiss) {
  const root = h_flex().id(id).absolute().inset_0().size_full().p(24).items_center().justify_center().bg("#00000080")
    .on_mouse_move((_event, cx) => cx.stop_propagation())
    .on_scroll_wheel((_event, cx) => cx.stop_propagation());
  for (const mouseButton of ["left", "right", "middle"]) {
    root.on_mouse_down(mouseButton, (_event, cx) => {
      cx.stop_propagation();
      if (mouseButton === "left") dismiss(cx);
    }).on_mouse_up(mouseButton, (_event, cx) => cx.stop_propagation());
  }
  return root;
}

function panel(id, colors) {
  const content = v_flex().id(id).w(440).max_w("100%").max_h("100%").overflow_y_scroll().p(20).gap(14)
    .bg(colors.panel).text_color(colors.fg).border(1).border_color(colors.border).rounded(9);
  for (const mouseButton of ["left", "right", "middle"]) {
    content.on_mouse_down(mouseButton, (_event, cx) => cx.stop_propagation());
  }
  return content;
}

function restoreFocus(view) {
  if (view.mode === "source") view.editor.focus();
  else view.focus.focus();
}

export class CanvasTitle {
  constructor(view) {
    this.view=view;
    this.input=InputState.new({placeholder:"Canvas name"});
    this.input.on("submit",(_,cx)=>this.submit(cx));
    this.input.on("blur",(_,cx)=>this.submit(cx));
  }

  get name() {
    const {path,draft}=this.view;
    return path ? basename(path).replace(/\.d2$/i,"") : draft?.name || "Untitled";
  }

  open(cx) {
    const v=this.view;
    if (!v.loaded || this.active || this.busy) return;
    if (v.saving || v.importingImages || v.exporting) {v.flash("Wait for the file operation to finish",cx);return;}
    v.finishPendingText(cx);
    if (v.labelEdit) return;
    v.cancelDrag(cx);v.activeMenu=null;v.focusMode=false;
    this.active=true;
    this.input.set_value(this.name);
    this.input.set_selected_range({start:0,end:this.name.length});
    this.input.focus();cx.notify();
  }

  cancel(cx) {
    this.active=false;
    restoreFocus(this.view);cx.notify();
  }

  submit(cx) {
    if (!this.active) return;
    const v=this.view;
    this.active=false;
    const value=this.input.value();
    restoreFocus(v);cx.notify();
    if (!value.trim() || value===this.name) return;
    try {
      const name=diagramName(value, hostWindow().platform === "windows");
      if (name===this.name) return;
      if (!v.path) {
        v.draft=v.drafts.rename(v.draft,name);
        return;
      }
      if (v.saving || v.importingImages || v.exporting) throw new Error("Wait for the file operation to finish, then rename again.");
      this.busy=true;
      cx.spawn(async cx=>{
        try {await v.renameFile(name,cx);}
        catch(error) {v.error="Could not rename file: "+error.message;}
        finally {this.busy=false;cx.notify();}
      });
    } catch(error) {v.error=error.message;}
  }

  render(c) {
    if (!this.active) return div().id("canvas-title").min_w(0).truncate().px(5).py(5).rounded(6).font_medium()
      .role("button").accessibility_label("Rename canvas: "+this.name).cursor_pointer().hover(s=>s.bg(c.hover))
      .tooltip(this.busy?"Renaming…":"Click to rename · "+(this.view.path || this.name))
      .on_click((_,cx)=>{cx.stop_propagation();this.open(cx);}).child(this.name);
    return h_flex().id("canvas-title-edit").flex_1().min_w(0).gap(4).items_center()
      .on_mouse_down_out((_,cx)=>this.submit(cx))
      .child(Input.new(this.input).id("canvas-name").accessibility_label("Canvas name").flex_1().min_w(0).h(30).px(6)
        .bg(c.bg).border(1).border_color(c.accent).rounded(6).text_color(c.fg))
      .child(button("accept-title","Rename · Enter",cx=>this.submit(cx),c,{icon:"check",iconOnly:true,selected:true}));
  }
}

export class SaveDialog {
  constructor(view) {
    this.view = view;
    this.active = false;
    this.busy = false;
    this.filename = InputState.new({ placeholder: "Untitled.d2" });
    this.folder = "";
    this.error = "";
    this.filename.on("submit", (_event, cx) => cx.spawn(async cx => this.submit(cx)));
  }

  open(cx) {
    if (this.busy || this.view.saving) return;
    const path = this.view.path;
    const name = path ? `${basename(path).replace(/\.d2$/i, "")} copy` : this.view.draft?.name || "Untitled";
    this.filename.set_value(`${name}.d2`);
    this.folder = path ? dirname(path) : normalizePath(home());
    this.error = "";
    this.historyError = false;
    this.active = true;
    this.filename.focus();
    cx.notify();
  }

  close(cx) {
    if (!this.active || this.busy || this.view.saving) return;
    this.active = false;
    if (this.view.path && this.view.mode === "diagram" && this.view.source !== this.view.diskSource) this.view.scheduleSave(cx);
    restoreFocus(this.view);
    cx.notify();
  }

  keyDown(event, cx) {
    if (!this.active) return false;
    if (event.key === "escape" || event.keystroke === "escape") {
      cx.stop_propagation();
      this.close(cx);
    }
    return true;
  }

  async changeFolder(cx) {
    if (!this.active || this.busy || this.view.saving) return;
    this.busy = true;
    cx.notify();
    try {
      const folder = await pickFolder({ prompt: "Choose where to save the diagram" });
      if (folder) {
        this.folder = normalizePath(folder);
        this.error = "";
      }
    } catch (error) {
      this.error = `Could not choose a folder: ${String(error)}. Try Change folder again.`;
    } finally {
      this.busy = false;
      cx.notify();
    }
  }

  async submit(cx, currentOnly = false) {
    if (!this.active || this.busy || this.view.saving) return false;
    let filename;
    try {filename=diagramName(this.filename.value(), hostWindow().platform === "windows")+".d2";}
    catch(error) {this.error=error.message;cx.notify();return false;}
    this.busy = true;
    this.error = "";
    this.historyError = false;
    cx.notify();
    let saved = false;
    try {
      saved = await this.view.saveAs(joinPath(this.folder, filename), cx, currentOnly);
      if (!saved) this.error = this.view.error || "Could not save the diagram. Try another name or folder, then Save again.";
    } catch (error) {
      this.error = `${String(error)}. Try another name or folder, then Save again.`;
    } finally {
      this.busy = false;
      if (saved) this.close(cx);
      cx.notify();
    }
    return saved;
  }

  render(colors) {
    if (!this.active) return null;
    const disabled = this.busy || this.view.saving;
    const content = panel("save-dialog-panel", colors)
      .child(div().text_size(16).font_medium().child(this.view.path ? "Save a Copy" : "Save diagram"))
      .child(div().text_size(12).text_color(colors.muted).child(this.view.path
        ? "Open the copy after saving. The original file won’t be changed."
        : "Choose a name and folder for your D2 file."))
      .child(v_flex().gap(6)
        .child(div().text_size(12).font_medium().child("File name"))
        .child(Input.new(this.filename).id("save-filename").w_full().h(36).px(10).bg(colors.bg).border(1).border_color(colors.border).rounded(6)
          .disabled(disabled).accessibility_label("Diagram file name")))
      .child(v_flex().gap(6)
        .child(div().text_size(12).font_medium().child("Folder"))
        .child(h_flex().gap(8).items_center()
          .child(div().id("save-folder-path").flex_1().min_w(0).text_size(12).text_color(colors.muted).truncate().tooltip(this.folder).child(this.folder))
          .child(button("save-change-folder", "Change folder", cx => cx.spawn(async cx => this.changeFolder(cx)), colors).disabled(disabled))));
    if (this.error) content.child(div().id("save-dialog-error").text_size(12).text_color(colors.error).child(this.error));
    if (this.historyError) content.child(button("save-current", "Save current diagram without undo history",
      cx => cx.spawn(async cx => this.submit(cx, true)), colors).disabled(disabled));
    content.child(h_flex().gap(8).justify_end()
      .child(button("save-cancel", "Cancel", cx => this.close(cx), colors).disabled(disabled))
      .child(button("save-submit", this.view.saving ? "Saving…" : this.view.path ? "Save a Copy" : "Save", cx => cx.spawn(async cx => this.submit(cx)), colors, { primary: true }).disabled(disabled)));
    return overlay("save-dialog", cx => this.close(cx)).child(content);
  }

  release() {
    this.filename.release();
  }
}

export function draftDialog(view, colors) {
  if (view.activeMenu !== "drafts") return null;
  const dismiss = cx => {
    view.activeMenu = null;
    view.discardCandidate = null;
    restoreFocus(view);
    cx.notify();
  };
  const content = panel("draft-dialog-panel", colors)
    .child(h_flex().gap(8).items_center().justify_between()
      .child(div().text_size(16).font_medium().child("Drafts"))
      .child(button("draft-close", "Close drafts", dismiss, colors, { icon: "close", iconOnly: true })))
    .child(div().text_size(12).text_color(colors.muted).child("Canvases and file edits saved locally on this device. Choose a draft to continue editing."));
  const { records: drafts, damaged } = view.drafts.list();
  if (damaged) content.child(div().text_size(12).text_color(colors.error).child(damaged === 1 ? "One unreadable draft was left untouched." : damaged + " unreadable drafts were left untouched."));
  const busy = view.saving || view.importingImages;
  if (!drafts.length) content.child(div().id("draft-empty").py(12).text_size(13).text_color(colors.muted).child("No drafts yet."));
  for (const draft of drafts) {
    const current = view.draft?.id === draft.id;
    const row = v_flex().id(`draft-row-${draft.id}`).gap(4).p(10).bg(colors.bg).border(1).border_color(colors.border).rounded(6)
      .child(h_flex().gap(8).items_center()
        .child(button(`draft-restore-${draft.id}`, draft.name || "Untitled", cx => cx.spawn(async cx => {
          if (await view.restoreDraft(draft.id, cx)) {
            view.activeMenu = null;
            restoreFocus(view);
          }
          cx.notify();
        }), colors).flex_1().min_w(0).justify_start().disabled(busy || Boolean(view.discardCandidate)))
        .child(button(`draft-discard-${draft.id}`, `Discard ${draft.name || "Untitled"}`, cx => view.requestDiscardDraft(draft.id, cx), colors,
          { icon: "trash", iconOnly: true }).disabled(busy)))
      .child(div().text_size(11).text_color(colors.muted).child(`${current ? "Open · " : ""}${draft.updated ? `Updated ${new Date(draft.updated).toLocaleString()}` : "Recovered file"}`));
    if (draft.path) row.child(div().text_size(11).truncate().tooltip(draft.path).text_color(colors.muted).child(draft.path));
    if (view.discardCandidate?.id === draft.id) row.child(v_flex().gap(8).pt(8)
      .child(div().text_size(13).font_medium().text_color(colors.error).child(`Discard ${draft.name || "Untitled"}?`))
      .child(div().text_size(12).text_color(colors.muted).child(`This cannot be undone. Saved files are not deleted.${current ? draft.path ? " Reloads the saved file, or opens a blank canvas if missing." : " Opens a blank canvas." : ""}`))
      .child(h_flex().gap(8)
        .child(button("draft-discard-cancel", "Keep draft", cx => { view.discardCandidate = null; cx.notify(); }, colors))
        .child(button("draft-discard-confirm", "Discard draft", cx => cx.spawn(async cx => view.discardDraft(draft.id, cx)), colors,
          { primary: true }).disabled(busy))));
    content.child(row);
  }
  if (view.error) content.child(div().id("draft-dialog-error").text_size(12).text_color(colors.error).child(view.error));
  return overlay("draft-dialog", dismiss).child(content);
}
