import { div } from "gpui-kit";
import { h_flex, v_flex, Input, Textarea } from "gpui-base";
import { button } from "./ui.js";
import { appearanceControls } from "./color-picker.js";

function panel(colors) {
  return v_flex().p(12).gap(10).bg(colors.panel).border(1).border_color(colors.border).rounded(9)
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation());
}

export function textControls(view, item, colors) {
  const controls = v_flex().gap(8);
  controls.child(appearanceControls(view, item, view.selectionSize > 1 ? "selection" : view.selectedEdge ? "edge" : "node", colors));
  const family = h_flex().gap(4);
  for (const [value, label] of [["sans", "Sans"], ["mono", "Mono"]]) family.child(button(`font-${value}`, label,
    cx => view.applyText({ fontFamily: value }, cx), colors, { selected: item.fontFamily !== null && (item.fontFamily || "sans") === value }));
  controls.child(family);
  controls.child(h_flex().gap(6).items_center()
    .child(div().tooltip("Font size · 8–100 px").child(Input.new(view.textFields.fontSize).w(58).h(32).px(8).bg(colors.bg).border(1).border_color(colors.border).rounded(6)))
    .child(button("text-bold", "Bold", cx => view.applyText({ bold: !item.bold }, cx), colors, { selected: !!item.bold }).font_bold())
    .child(button("text-italic", "Italic", cx => view.applyText({ italic: !item.italic }, cx), colors, { selected: !!item.italic }).italic()));
  const align = h_flex().gap(3);
  for (const [value, label] of [["left", "Left"], ["center", "Centre"], ["right", "Right"]]) align.child(button(`text-align-${value}`, label,
    cx => view.applyText({ textAlign: value }, cx), colors, { selected: item.textAlign !== null && (item.textAlign || "center") === value }).px(6));
  controls.child(align);
  const vertical = h_flex().gap(3);
  for (const [value, label] of [["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]]) vertical.child(button(`text-vertical-${value}`, label,
    cx => view.applyText({ verticalAlign: value }, cx), colors, { selected: item.verticalAlign !== null && (item.verticalAlign || "middle") === value }).px(5));
  controls.child(vertical);
  controls.child(button("text-wrap", item.wrap === null ? "Mixed wrapping" : item.wrap === false ? "Wrapping off" : "Wrap text", cx => view.applyText({ wrap: item.wrap !== true && item.wrap !== undefined }, cx), colors, { selected: item.wrap !== false && item.wrap !== null }));
  if (view.selectionSize === 1 && view.selection.size && item.shape !== "image") controls.child(button("fit-text", "Fit shape to text", cx => view.fitLabel(cx), colors));
  return controls;
}

export function labelInput(view, colors) {
  return v_flex().id("inspector-label-editor").h(76).w_full()
    .on_mouse_down_out((_event, cx) => view.saveLabelOnOutsideClick(cx))
    .tooltip("Multiline label · click outside to save · double-click the canvas label to edit inline")
    .child(Textarea.new(view.label).size_full().px(8).py(6).bg(colors.bg).border(1).border_color(colors.border).rounded(6).text_color(colors.fg));
}

export function featureMenu(view, colors) {
  if (view.activeMenu === "edit") {
    const menu = panel(colors).id("file-menu").max_h(Math.max(130,view.size.height-30)).overflow_y_scroll().absolute().top(10).left(10).w(238).gap(2).shadow_md();
    const actions = view.mode === "source" ? [] : [
      ["copy", "Copy · ⌘/Ctrl+C", cx => view.copySelection(cx)],
      ["cut", "Cut · ⌘/Ctrl+X", cx => view.cutSelection(cx)],
      ["paste", "Paste · ⌘/Ctrl+V", cx => view.pasteSelection(cx)],
      ["duplicate", "Duplicate · ⌘/Ctrl+D", cx => view.duplicateSelection(cx)],
      ["edit-label", "Edit label · F2", cx => view.startLabelEdit(cx)],
      ["icons", "Icon library · Shift+I", cx => view.openIconLibrary(cx)],
      ["find", "Find on canvas · ⌘F", cx => view.openSearch(cx)],
    ];
    actions.unshift(["new","New diagram",cx=>cx.spawn(async cx=>view.newDiagram(cx))],["open","Open D2 file…",cx=>cx.spawn(async cx=>view.chooseFile(cx))]);
    if (view.mode === "diagram") actions.splice(2,0,["insert","Insert & arrange…",cx=>view.toggleMenu("studio",cx)],["appearance","Appearance…",cx=>view.toggleMenu("appearance",cx)]);
    if (view.mode==="diagram") actions.splice(4,0,["focus","Focus mode   ⌘.",cx=>view.toggleFocus(cx)]);
    if (view.mode === "diagram" && view.selectionSize === 1) actions.push(["copy-style", "Copy style · ⌥⌘C", cx => view.copyStyle(cx)]);
    if (view.mode === "diagram" && view.selectionSize && view.copiedStyle) actions.push(["paste-style", "Paste style · ⌥⌘V", cx => view.pasteStyle(cx)]);
    actions.push(["drafts", "Drafts", cx => view.showDrafts(cx)]);
    actions.push(["rename","Rename canvas…",cx=>view.title.open(cx)]);
    if (view.path) actions.push(["save-copy", "Save a Copy… · ⇧⌘S", cx => view.requestCopy(cx)]);
    actions.unshift(["home","Workspace home",cx=>view.showHome(cx)]);
    actions.unshift(["commands","Commands…  ⌘K",cx=>view.commands.open(cx)]);
    if (view.mode==="diagram") actions.push(["help","Keyboard shortcuts   ?",cx=>view.toggleMenu("shortcuts",cx)]);
    for (const [id, label, action] of actions) {
      menu.child(button("edit-"+id,label,cx=>{view.activeMenu=null;action(cx);cx.notify();},colors).justify_start().w_full().flex_none());
    }
    return menu;
  }
  if (view.activeMenu === "arrange") {
    const menu = panel(colors).absolute().top(132).left(16).w(284);
    menu.child(div().font_medium().child("Tidy up · 48 px gaps"));
    menu.child(h_flex().gap(4)
      .child(button("arrange-row", "Row", cx => view.arrange("row", cx), colors).flex_1())
      .child(button("arrange-column", "Column", cx => view.arrange("column", cx), colors).flex_1()));
    menu.child(div().font_medium().child("Align selection"));
    for (const row of [[["left", "Left"], ["hcenter", "Centre"], ["right", "Right"]], [["top", "Top"], ["vcenter", "Middle"], ["bottom", "Bottom"]]]) {
      const buttons = h_flex().gap(4);
      for (const [op, label] of row) buttons.child(button(`arrange-${op}`, label, cx => view.arrange(op, cx), colors).flex_1());
      menu.child(buttons);
    }
    menu.child(div().text_size(12).text_color(colors.muted).child("Distribute spacing · 3+ items"));
    for (const [op, label] of [["distribute-h", "Horizontal"], ["distribute-v", "Vertical"]]) menu.child(button(`arrange-${op}`, label, cx => view.arrange(op, cx), colors));
    return menu;
  }
  if (view.activeMenu === "export") {
    const menu = panel(colors).id("export-scroll").absolute().top(12).right(16).w(278).max_h(Math.max(144,view.size.height-32)).overflow_y_scroll();
    menu.child(div().font_medium().child("Export & share"));
    if (view.selectionSize) menu.child(h_flex().gap(4)
      .child(button("export-full","Diagram",cx=>{view.exportSelection=false;cx.notify();},colors,{selected:!view.exportSelection}))
      .child(button("export-some","Selection",cx=>{view.exportSelection=true;cx.notify();},colors,{selected:view.exportSelection})));
    menu.child(h_flex().gap(4).child(button("copy-d2","Copy source",cx=>view.copySource(false,cx),colors))
      .child(button("copy-portable","Copy portable",cx=>view.copySource(true,cx),colors)));
    menu.child(button("export-d2", "D2 · Auto layout", cx => cx.spawn(async cx => view.exportFile("d2", cx)), colors).w_full());
    menu.child(div().text_size(12).text_color(colors.muted).child("Editable copy for standard D2. Layout and arrow routes will change. Share the adjacent assets folder with images."));
    const themes=h_flex().gap(4);
    for (const [id,label] of [["match","Current"],["light","Light"],["dark","Dark"]]) themes.child(button("export-theme-"+id,label,cx=>view.preference("exportPalette",id,cx),colors,{selected:view.exportPalette===id}));
    menu.child(themes);
    menu.child(div().text_size(12).text_color(colors.muted).child("Export background"));
    const backgrounds = h_flex().gap(4);
    for (const [value, label] of [[true, "Canvas color"], [false, "Transparent"]]) {
      backgrounds.child(button(`export-background-${value ? "canvas" : "transparent"}`, label, cx => {
        view.exportBackground = value; cx.notify();
      }, colors, { selected: view.exportBackground === value }).flex_1());
    }
    menu.child(backgrounds);
    if (view.exportBackground && view.background!=="plain") menu.child(button("export-paper","Include canvas pattern",cx=>{view.exportPaper=!view.exportPaper;cx.notify();},colors,{selected:view.exportPaper}));
    const scales=h_flex().gap(4).items_center().child(div().text_size(12).child("PNG"));
    for (const n of [1,2,4]) scales.child(button("scale-"+n,n+"×",cx=>{view.exportScale=n;cx.notify();},colors,{selected:view.exportScale===n}));
    menu.child(scales);
    for (const [format, label] of [["svg", "SVG · editable vector"], ["png", "PNG · "+view.exportScale+"× resolution"], ["pdf", "PDF · vector document"]]) menu.child(button("export-"+format, label,
      cx => cx.spawn(async cx => view.exportFile(format, cx)), colors).w_full());
    menu.child(div().text_size(12).text_color(colors.muted).child("SVG, PNG and PDF keep the canvas layout, theme and routes."));
    return menu;
  }
  return null;
}
